-- Every change of a class's teacher is noted, whichever page or job made it.
-- Until now nothing was kept, so nobody could say who had a class before.
create or replace function public.note_class_teacher_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.audit_logs(user_id, actor_id, action, table_name, record_id, old_values, new_values, resource_type, resource_id, created_at)
  values (auth.uid(), auth.uid(), 'class.teacher_changed', 'classes', new.id,
    jsonb_build_object('name', old.name, 'teacher_id', old.teacher_id),
    jsonb_build_object('name', new.name, 'teacher_id', new.teacher_id), 'class', new.id, now());
  return new;
exception when others then
  -- A note that could not be written must never stop the change itself.
  return new;
end;
$$;

revoke all on function public.note_class_teacher_change() from public, anon, authenticated;

drop trigger if exists note_class_teacher_change on public.classes;
create trigger note_class_teacher_change
  after update of teacher_id on public.classes
  for each row
  when (old.teacher_id is distinct from new.teacher_id)
  execute function public.note_class_teacher_change();
