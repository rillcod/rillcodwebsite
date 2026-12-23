-- Finance Document Center workspace records.
--
-- Until now the SBS (manual collection) registers, the per-school pricing, the
-- Split & Settlement inputs and the manual receipt ledger lived ONLY in each
-- browser's localStorage. Nothing reached the database: a second admin, a
-- second device or a cleared browser saw an empty register.
--
-- One row = one working record, keyed by the same record_key the client uses
-- (e.g. rillcod_manual_collection_sheet_<school>_<year>_T<term>). Every insert,
-- update, delete and restore is copied into finance_workspace_revisions by a
-- trigger, so history and restore never depend on the client remembering.

CREATE TABLE IF NOT EXISTS public.finance_workspace_records (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_key    text NOT NULL,
  school_id     uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  kind          text NOT NULL,
  academic_year text,
  term_number   text,
  section       text,
  payload       jsonb NOT NULL,
  row_count     integer NOT NULL DEFAULT 0,
  total_amount  numeric NOT NULL DEFAULT 0,
  revision      integer NOT NULL DEFAULT 1,
  created_by    uuid REFERENCES public.portal_users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid REFERENCES public.portal_users(id) ON DELETE SET NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  deleted_by    uuid REFERENCES public.portal_users(id) ON DELETE SET NULL,
  CONSTRAINT finance_workspace_records_kind_check CHECK (kind = ANY (ARRAY[
    'sbs_register',
    'sbs_register_legacy',
    'sbs_pricing',
    'settlement_config',
    'settlement_template',
    'manual_receipts'
  ])),
  CONSTRAINT finance_workspace_records_term_check CHECK (term_number IS NULL OR term_number = ANY (ARRAY['1','2','3'])),
  CONSTRAINT finance_workspace_records_year_check CHECK (academic_year IS NULL OR academic_year ~ '^\d{4}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS finance_workspace_records_key_uidx
  ON public.finance_workspace_records (record_key);
CREATE INDEX IF NOT EXISTS finance_workspace_records_school_idx
  ON public.finance_workspace_records (school_id, kind, academic_year, term_number);
CREATE INDEX IF NOT EXISTS idx_finance_workspace_records_created_by ON public.finance_workspace_records (created_by);
CREATE INDEX IF NOT EXISTS idx_finance_workspace_records_updated_by ON public.finance_workspace_records (updated_by);
CREATE INDEX IF NOT EXISTS idx_finance_workspace_records_deleted_by ON public.finance_workspace_records (deleted_by);

CREATE TABLE IF NOT EXISTS public.finance_workspace_revisions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id   uuid NOT NULL REFERENCES public.finance_workspace_records(id) ON DELETE CASCADE,
  revision    integer NOT NULL,
  action      text NOT NULL CHECK (action = ANY (ARRAY['create','update','delete','restore'])),
  payload     jsonb NOT NULL,
  row_count   integer NOT NULL DEFAULT 0,
  total_amount numeric NOT NULL DEFAULT 0,
  changed_by  uuid REFERENCES public.portal_users(id) ON DELETE SET NULL,
  changed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS finance_workspace_revisions_record_rev_uidx
  ON public.finance_workspace_revisions (record_id, revision);
CREATE INDEX IF NOT EXISTS idx_finance_workspace_revisions_changed_by ON public.finance_workspace_revisions (changed_by);

CREATE OR REPLACE FUNCTION public.finance_workspace_record_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_action text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'create';
  ELSIF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    v_action := 'delete';
  ELSIF NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL THEN
    v_action := 'restore';
  ELSIF NEW.payload IS NOT DISTINCT FROM OLD.payload THEN
    RETURN NEW; -- metadata-only touch: nothing worth a history row
  ELSE
    v_action := 'update';
  END IF;

  INSERT INTO public.finance_workspace_revisions
    (record_id, revision, action, payload, row_count, total_amount, changed_by, changed_at)
  VALUES
    (NEW.id, NEW.revision, v_action, NEW.payload, NEW.row_count, NEW.total_amount,
     COALESCE(CASE WHEN v_action = 'delete' THEN NEW.deleted_by END, NEW.updated_by, NEW.created_by),
     now())
  ON CONFLICT (record_id, revision) DO UPDATE
    SET action = EXCLUDED.action,
        payload = EXCLUDED.payload,
        row_count = EXCLUDED.row_count,
        total_amount = EXCLUDED.total_amount,
        changed_by = EXCLUDED.changed_by,
        changed_at = EXCLUDED.changed_at;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS finance_workspace_record_history_trg ON public.finance_workspace_records;
CREATE TRIGGER finance_workspace_record_history_trg
  AFTER INSERT OR UPDATE ON public.finance_workspace_records
  FOR EACH ROW EXECUTE FUNCTION public.finance_workspace_record_history();

-- Access goes through /api/finance/workspace (service role, school-scoped in code).
-- RLS stays on so the anon/authenticated keys cannot read money data directly.
ALTER TABLE public.finance_workspace_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_workspace_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS finance_workspace_records_admin_all ON public.finance_workspace_records;
CREATE POLICY finance_workspace_records_admin_all ON public.finance_workspace_records
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.portal_users pu WHERE pu.id = auth.uid() AND pu.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.portal_users pu WHERE pu.id = auth.uid() AND pu.role = 'admin'));

DROP POLICY IF EXISTS finance_workspace_revisions_admin_read ON public.finance_workspace_revisions;
CREATE POLICY finance_workspace_revisions_admin_read ON public.finance_workspace_revisions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.portal_users pu WHERE pu.id = auth.uid() AND pu.role = 'admin'));

REVOKE ALL ON TABLE public.finance_workspace_records FROM anon;
REVOKE ALL ON TABLE public.finance_workspace_revisions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.finance_workspace_records TO authenticated;
GRANT SELECT ON TABLE public.finance_workspace_revisions TO authenticated;
GRANT ALL ON TABLE public.finance_workspace_records TO service_role;
GRANT ALL ON TABLE public.finance_workspace_revisions TO service_role;
