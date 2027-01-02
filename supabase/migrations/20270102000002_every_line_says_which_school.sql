-- The activity list could not be asked "what happened at this school", because a line never said which school it was about.
-- It is named about_school, not school_id, so wiping a closed school does not take the record of it away.
alter table public.audit_logs add column if not exists about_school uuid;
create index if not exists idx_audit_logs_about_school on public.audit_logs (about_school, created_at desc) where about_school is not null;

create or replace function public.audit_school_of(p_record uuid, p_resource text, p_new jsonb, p_old jsonb)
returns uuid language plpgsql stable security definer set search_path to 'public' as $$
declare
  c_uuid constant text := '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$';
  v_id uuid; v_out uuid; v_text text;
begin
  foreach v_text in array array[p_new->>'school_id', p_old->>'school_id'] loop
    if v_text ~ c_uuid then select id into v_out from schools where id = v_text::uuid; end if;
    if v_out is not null then return v_out; end if;
  end loop;
  foreach v_text in array array[p_new->>'to_class_id', p_new->>'class_id', p_record::text, p_resource, p_new->>'student_id', p_new->>'session_id', p_new->>'lesson_id', p_new->>'exam_id'] loop
    if v_text is null or v_text !~ c_uuid then continue; end if;
    v_id := v_text::uuid;
    select x.s into v_out from (
      select id s from schools where id = v_id
      union all select school_id from classes where id = v_id
      union all select school_id from portal_users where id = v_id
      union all select school_id from students where id = v_id
      union all select school_id from student_progress_reports where id = v_id
      union all select school_id from invoices where id = v_id
      union all select k.school_id from class_sessions d join classes k on k.id = d.class_id where d.id = v_id
      union all select school_id from lessons where id = v_id
      union all select school_id from cbt_exams where id = v_id
    ) x where x.s is not null limit 1;
    if v_out is not null then return v_out; end if;
  end loop;
  return null;
end $$;
revoke all on function public.audit_school_of(uuid, text, jsonb, jsonb) from public, anon, authenticated;

-- Who is asking. The server signs in with its own key, so it says which signed-in person it is working for.
-- Only the server is believed about that: a browser sending the same words is not.
create or replace function public.audit_actor() returns uuid language plpgsql stable security definer set search_path to 'public' as $$
declare v_who text; v_id uuid;
begin
  if auth.uid() is not null then return auth.uid(); end if;
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') <> 'service_role' then return null; end if;
  v_who := nullif(current_setting('request.headers', true), '')::jsonb->>'x-rillcod-actor';
  if v_who is null or v_who !~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$' then return null; end if;
  select id into v_id from portal_users where id = v_who::uuid;
  return v_id;
exception when others then return null;
end $$;
revoke all on function public.audit_actor() from public, anon, authenticated;

create or replace function public.audit_say_school() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.user_id is null then new.user_id := coalesce(new.actor_id, audit_actor()); end if;
  if new.actor_id is null then new.actor_id := new.user_id; end if;
  if new.about_school is null then
    begin
      new.about_school := audit_school_of(new.record_id, new.resource_id, new.new_values, new.old_values);
    -- Writing the record matters more than the label on it.
    exception when others then new.about_school := null;
    end;
  end if;
  return new;
end $$;
revoke all on function public.audit_say_school() from public, anon, authenticated;
drop trigger if exists audit_logs_say_school on public.audit_logs;
create trigger audit_logs_say_school before insert on public.audit_logs for each row execute function public.audit_say_school();

-- The lines already saved get the same label. Nothing else on them changes.
update public.audit_logs set about_school = public.audit_school_of(record_id, resource_id, new_values, old_values) where about_school is null;
