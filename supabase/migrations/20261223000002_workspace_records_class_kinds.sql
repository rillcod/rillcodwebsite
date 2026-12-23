-- Class lists, the class PDF bank and the pass-around waiting list are kept in the
-- workspace store that already exists, instead of in a second table of the same shape.
-- Nothing is moved or changed: three more kinds are allowed.
-- Keys are 'class:<class id>:<kind>:<own key>', so they never meet a finance key.
ALTER TABLE public.finance_workspace_records
  DROP CONSTRAINT IF EXISTS finance_workspace_records_kind_check;
ALTER TABLE public.finance_workspace_records
  ADD CONSTRAINT finance_workspace_records_kind_check CHECK (kind = ANY (ARRAY[
    'sbs_register',
    'sbs_register_legacy',
    'sbs_pricing',
    'settlement_config',
    'settlement_template',
    'manual_receipts',
    'class_list_layout',
    'class_list_document',
    'class_intake_entry'
  ]));
