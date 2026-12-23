-- The class register of a finished term is a record, not a working list.
--
-- Until now it held no class name (renaming a class renamed its past), was
-- deleted with the class, and could be changed by moving a learner today.
-- A term is finished once a later term has started, so the last term stays
-- open through the holiday.

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;
create table if not exists backup.class_term_rosters_20261224 as select * from public.class_term_rosters;

alter table public.class_term_rosters add column if not exists class_name text;
comment on column public.class_term_rosters.class_name is
  'Name of the class in this term. Follows a rename until the term is finished, then never changes.';

-- Live screens take a learner's most recently updated row as the current one, so
-- filling in or correcting history must not make an old row look new.
drop trigger if exists set_class_term_rosters_updated_at on public.class_term_rosters;
create trigger set_class_term_rosters_updated_at before update on public.class_term_rosters
  for each row when (coalesce(current_setting('app.register_correction', true), '') <> 'on')
  execute function public.set_updated_at();

select set_config('app.register_correction', 'on', false);
update public.class_term_rosters r
   set class_name = regexp_replace(btrim(c.name), '\s+', ' ', 'g')
  from public.classes c
 where c.id = r.class_id and r.class_name is null;
select set_config('app.register_correction', '', false);

-- A deleted class leaves its past lists behind.
alter table public.class_term_rosters alter column class_id drop not null;
alter table public.class_term_rosters drop constraint if exists class_term_rosters_class_id_fkey;
alter table public.class_term_rosters add constraint class_term_rosters_class_id_fkey
  foreign key (class_id) references public.classes(id) on delete set null;

create or replace function public.academic_term_finished(p_term_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.academic_terms t
    join public.academic_terms later on later.start_date > t.start_date and later.start_date <= current_date
    where t.id = p_term_id
  )
$$;

create or replace function public.keep_finished_term_register()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_fix boolean := coalesce(current_setting('app.register_correction', true), '') = 'on';
  v_name text;
  v_live uuid;
  v_end date;
begin
  if new.class_id is not null then
    select regexp_replace(btrim(name), '\s+', ' ', 'g') into v_name from public.classes where id = new.class_id;
  end if;

  if tg_op = 'INSERT' then
    new.class_name := coalesce(nullif(btrim(new.class_name), ''), v_name);
    if v_fix or new.term_id is null or not public.academic_term_finished(new.term_id) then return new; end if;
    -- Everyday work on a class still stamped with an old term belongs to the live one.
    select id into v_live from public.academic_terms where start_date <= current_date order by start_date desc limit 1;
    update public.class_term_rosters
       set status = new.status, ended_at = new.ended_at, reinstated_at = new.reinstated_at, updated_by = new.updated_by
     where class_id = new.class_id and student_id = new.student_id and term_id = v_live;
    if found then return null; end if;
    new.term_id := v_live;
    new.class_name := v_name;
    return new;
  end if;

  if v_fix or old.term_id is null or not public.academic_term_finished(old.term_id) then
    if new.class_id is distinct from old.class_id and v_name is not null then new.class_name := v_name; end if;
    return new;
  end if;

  -- Finished term: who, when and which class stay as they were. Status may still
  -- change, because live screens read it; the leaving date tells the two apart.
  new.student_id := old.student_id;
  new.started_at := old.started_at;
  if new.term_id is not null then new.term_id := old.term_id; end if;
  if new.class_id is distinct from old.class_id and v_name is not null then
    new.class_name := v_name; -- two copies of one class were merged
  else
    new.class_name := old.class_name;
  end if;
  select end_date into v_end from public.academic_terms where id = old.term_id;
  if old.ended_at is not null and old.ended_at::date <= v_end then new.ended_at := old.ended_at; end if;
  return new;
end $$;

drop trigger if exists keep_finished_term_register on public.class_term_rosters;
create trigger keep_finished_term_register before insert or update on public.class_term_rosters
  for each row execute function public.keep_finished_term_register();

create or replace function public.class_change_keeps_register()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    delete from public.class_term_rosters
     where class_id = old.id and (term_id is null or not public.academic_term_finished(term_id));
    update public.class_term_rosters set status = 'completed' where class_id = old.id and status = 'active';
    return old;
  end if;
  update public.class_term_rosters
     set class_name = regexp_replace(btrim(new.name), '\s+', ' ', 'g')
   where class_id = new.id and (term_id is null or not public.academic_term_finished(term_id));
  return new;
end $$;

drop trigger if exists class_delete_keeps_register on public.classes;
create trigger class_delete_keeps_register before delete on public.classes
  for each row execute function public.class_change_keeps_register();
drop trigger if exists class_rename_updates_register on public.classes;
create trigger class_rename_updates_register after update of name on public.classes
  for each row when (old.name is distinct from new.name) execute function public.class_change_keeps_register();

-- The one door for putting a finished term's list right.
-- 'add' places learners in the class for that term and takes them off any class in
-- p_move_from; 'remove' says they were never in it. Rows are kept so it can be undone.
create or replace function public.correct_term_register(
  p_actor_id uuid, p_class_id uuid, p_term_id uuid, p_student_ids uuid[], p_action text, p_move_from uuid[] default '{}'
) returns integer language plpgsql security definer set search_path = public as $$
declare
  v_term public.academic_terms%rowtype;
  v_class public.classes%rowtype;
  v_name text;
  v_count integer := 0;
begin
  if p_action not in ('add', 'remove') then raise exception 'UNKNOWN_ACTION'; end if;
  select * into v_term from public.academic_terms where id = p_term_id;
  select * into v_class from public.classes where id = p_class_id;
  if v_term.id is null or v_class.id is null then raise exception 'NOT_FOUND'; end if;
  if not public.academic_term_finished(p_term_id) then raise exception 'TERM_STILL_OPEN'; end if;
  perform set_config('app.register_correction', 'on', true);

  if p_action = 'add' then
    select class_name into v_name from public.class_term_rosters
     where class_id = p_class_id and term_id = p_term_id and class_name is not null
     group by class_name order by count(*) desc limit 1;
    v_name := coalesce(v_name, regexp_replace(btrim(v_class.name), '\s+', ' ', 'g'));

    update public.class_term_rosters
       set status = 'withdrawn', ended_at = started_at, updated_by = p_actor_id
     where term_id = p_term_id and student_id = any(p_student_ids)
       and id = any(coalesce(p_move_from, '{}'));

    update public.class_term_rosters
       set status = 'completed', class_name = v_name, updated_by = p_actor_id,
           started_at = least(started_at, v_term.start_date::timestamptz), ended_at = v_term.end_date::timestamptz
     where class_id = p_class_id and term_id = p_term_id and student_id = any(p_student_ids);
    get diagnostics v_count = row_count;

    insert into public.class_term_rosters
      (class_id, class_name, student_id, term_id, school_id, program_id, status, started_at, ended_at, updated_at, created_by, updated_by)
    select p_class_id, v_name, s.id, p_term_id, v_class.school_id, v_class.program_id, 'completed',
           v_term.start_date::timestamptz, v_term.end_date::timestamptz, v_term.end_date::timestamptz, p_actor_id, p_actor_id
      from public.portal_users s
     where s.id = any(p_student_ids) and s.role = 'student'
       and not exists (select 1 from public.class_term_rosters r
                        where r.class_id = p_class_id and r.term_id = p_term_id and r.student_id = s.id);
    v_count := v_count + (select count(*) from public.class_term_rosters r
                           where r.class_id = p_class_id and r.term_id = p_term_id
                             and r.student_id = any(p_student_ids) and r.created_at = now())::integer;
  else
    update public.class_term_rosters
       set status = 'withdrawn', ended_at = started_at, updated_by = p_actor_id
     where class_id = p_class_id and term_id = p_term_id and student_id = any(p_student_ids);
    get diagnostics v_count = row_count;
  end if;
  perform set_config('app.register_correction', '', true);
  return v_count;
end $$;

revoke all on function public.correct_term_register(uuid, uuid, uuid, uuid[], text, uuid[]) from public, anon, authenticated;
grant execute on function public.correct_term_register(uuid, uuid, uuid, uuid[], text, uuid[]) to service_role;
revoke all on function public.academic_term_finished(uuid) from public, anon;
grant execute on function public.academic_term_finished(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
