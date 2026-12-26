-- Class teams last one school term. progress is what they are making and the steps ticked: {"kind":"film","done":["story"]}.
ALTER TABLE public.project_groups ADD COLUMN IF NOT EXISTS progress jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.project_groups ADD COLUMN IF NOT EXISTS term_id uuid REFERENCES public.academic_terms(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_project_groups_class_term ON public.project_groups (class_id, term_id) WHERE class_id IS NOT NULL;
