-- When a contract ends the office switches the school off. Until now that only hid its name: the classes,
-- the children's accounts, the owner's login and the weekly reminders all carried on.
-- Now switching a school off closes them together, whichever page it was done from. Nothing is deleted:
-- names, results, invoices and what is still owed stay. Switching it on again brings back exactly what was closed.

create or replace function public.close_school(p_school uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v jsonb;
begin
  select jsonb_build_object(
    'classes', coalesce((select jsonb_agg(c.id) from classes c where c.school_id = p_school and c.status in ('active', 'scheduled')), '[]'),
    -- A child who now sits in a class of another school is that school's.
    'people', coalesce((select jsonb_agg(u.id) from portal_users u left join classes c on c.id = u.class_id
       where u.school_id = p_school and u.role in ('student', 'school') and u.is_active and u.is_deleted is not true
         and (c.id is null or c.school_id is not distinct from p_school)), '[]'),
    'teachers', coalesce((select jsonb_agg(to_jsonb(t)) from teacher_schools t where t.school_id = p_school), '[]'),
    'homes', coalesce((select jsonb_agg(u.id) from portal_users u where u.school_id = p_school and u.role = 'teacher'
       and exists (select 1 from teacher_schools t where t.teacher_id = u.id and t.school_id <> p_school)), '[]'),
    'reminders', coalesce((select jsonb_object_agg(f.id, f.payload->'remind') from finance_workspace_records f where f.school_id = p_school and f.kind = 'sbs_pricing' and f.payload ? 'remind'), '{}'),
    'forms', coalesce((select jsonb_agg(f.id) from consent_forms f where f.school_id = p_school and f.is_public), '[]'),
    'links', coalesce((select jsonb_agg(to_jsonb(l)) from join_links l where l.school_id = p_school), '[]'),
    'enrolling', (select s.public_enrollment_open from schools s where s.id = p_school)
  ) into v;

  update classes set status = 'completed', updated_at = now() where id in (select value::uuid from jsonb_array_elements_text(v->'classes'));
  update portal_users set is_active = false where id in (select value::uuid from jsonb_array_elements_text(v->'people'));
  update portal_users u set school_id = (select t.school_id from teacher_schools t where t.teacher_id = u.id and t.school_id <> p_school order by t.is_primary desc nulls last, t.assigned_at limit 1)
   where u.id in (select value::uuid from jsonb_array_elements_text(v->'homes'));
  delete from teacher_schools where school_id = p_school;
  update finance_workspace_records set payload = payload - 'remind' where id::text in (select jsonb_object_keys(v->'reminders'));
  update consent_forms set is_public = false where id in (select value::uuid from jsonb_array_elements_text(v->'forms'));
  delete from join_links where school_id = p_school;
  update schools set public_enrollment_open = false where id = p_school and public_enrollment_open;
  insert into audit_logs (action, resource_type, resource_id, table_name, record_id, new_values) values ('school_closed', 'school', p_school, 'schools', p_school, v);
  return v;
end $$;

create or replace function public.reopen_school(p_school uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v jsonb; v_id uuid;
begin
  select a.new_values into v from audit_logs a where a.action = 'school_closed' and a.resource_id::text = p_school::text order by a.created_at desc limit 1;
  if v is null then return; end if;
  insert into teacher_schools select (jsonb_populate_record(null::teacher_schools, t)).* from jsonb_array_elements(v->'teachers') t
   where exists (select 1 from portal_users u where u.id = (t->>'teacher_id')::uuid and u.is_deleted is not true) on conflict do nothing;
  update portal_users set school_id = p_school where id in (select value::uuid from jsonb_array_elements_text(v->'homes'));
  for v_id in select value::uuid from jsonb_array_elements_text(v->'classes') loop
    begin
      update classes set status = 'active', updated_at = now() where id = v_id and status = 'completed';
    exception when others then
      -- Its teacher has gone. It stays closed until somebody chooses a teacher, and the rest still opens.
      raise warning 'reopen_school class %: %', v_id, sqlerrm;
    end;
  end loop;
  update portal_users set is_active = true where id in (select value::uuid from jsonb_array_elements_text(v->'people')) and is_deleted is not true;
  update finance_workspace_records f set payload = f.payload || jsonb_build_object('remind', r.value) from jsonb_each(v->'reminders') r where f.id::text = r.key;
  update consent_forms set is_public = true where id in (select value::uuid from jsonb_array_elements_text(v->'forms'));
  insert into join_links select (jsonb_populate_record(null::join_links, l)).* from jsonb_array_elements(v->'links') l on conflict do nothing;
  if (v->>'enrolling')::boolean then update schools set public_enrollment_open = true where id = p_school; end if;
end $$;
revoke all on function public.close_school(uuid), public.reopen_school(uuid) from public, anon, authenticated;

create or replace function public.school_switched() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_was boolean := old.is_active is distinct from false and old.is_deleted is not true;
        v_now boolean := new.is_active is distinct from false and new.is_deleted is not true;
begin
  if v_was and not v_now then perform close_school(new.id);
  elsif v_now and not v_was then perform reopen_school(new.id);
  end if;
  return null;
end $$;
revoke all on function public.school_switched() from public, anon, authenticated;
drop trigger if exists zz_school_switched on public.schools;
create trigger zz_school_switched after update of is_active, is_deleted on public.schools for each row execute function public.school_switched();

-- Schools switched off before today.
select public.close_school(s.id) from public.schools s where s.is_active is false or s.is_deleted;
