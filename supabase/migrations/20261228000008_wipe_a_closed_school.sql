-- Wiping a closed school removes all of it, as if it had never been here: people, classes, results, money,
-- lessons, messages and every mention in the logs. Only a closed school can be wiped, and only an admin can ask.
--
-- p_really = false does the whole thing and then undoes it, so the office sees exactly what would go.
--
-- What stays: anybody who also belongs to another school (a teacher, a parent with a child elsewhere, a learner
-- now in another school's class), and lessons that other schools copied from this one.
create or replace function public.wipe_school(p_school uuid, p_really boolean default false, p_copy boolean default false)
returns jsonb language plpgsql security definer
set search_path to 'public' set statement_timeout to '100s' as $$
declare
  v_name text; r record; n bigint; v_more bigint; v_out jsonb; v_counts jsonb := '{}'; v_rows jsonb := '{}'; v_one jsonb;
  v_words text[]; v_money jsonb; v_people uuid[];
  c_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  -- These are never pulled in by a link. They go only when they are this school's own.
  c_own constant text[] := array['schools', 'portal_users', 'students', 'classes', 'programs', 'courses', 'academic_terms'];
  c_person constant text[] := array['student_id', 'portal_user_id', 'user_id', 'holder_id', 'member_id', 'participant_id', 'profile_id',
    'account_id', 'child_id', 'student_user_id', 'subject_student_id', 'enrollee_id', 'parent_id'];
  c_logs constant text[] := array['audit_logs', 'crm_pipeline', 'crm_interactions', 'notifications', 'card_audit_logs', 'cron_run_history',
    'payment_transactions', 'customer_contact_book', 'communication_delivery_log', 'newsletter_delivery'];
begin
  select s.name into v_name from schools s where s.id = p_school and (s.is_active is false or s.is_deleted) for update;
  if v_name is null then raise exception 'SCHOOL_NOT_CLOSED' using hint = 'Close the school first.'; end if;

  begin
    drop table if exists pg_temp.gone, pg_temp.links;
    create temp table gone (tbl text, id uuid, primary key (id, tbl)) on commit drop;
    set local session_replication_role = replica;

    -- People who also belong somewhere else go there.
    update portal_users u set school_id = c.school_id from classes c
     where u.school_id = p_school and u.role = 'student' and c.id = u.class_id and c.school_id is distinct from p_school and c.school_id is not null;
    update students s set school_id = u.school_id from portal_users u where s.user_id = u.id and s.school_id = p_school and u.school_id is distinct from p_school and u.school_id is not null;
    update portal_users u set school_id = (select t.school_id from teacher_schools t where t.teacher_id = u.id and t.school_id <> p_school order by t.is_primary desc nulls last limit 1)
     where u.school_id = p_school and u.role in ('teacher', 'admin');
    update portal_users u set school_id = k.school_id
      from (select distinct on (l.parent_id) l.parent_id, s.school_id from parent_student_links l join students s on s.id = l.student_id
             where s.school_id is distinct from p_school order by l.parent_id, l.created_at) k
     where u.school_id = p_school and u.role = 'parent' and k.parent_id = u.id;
    update portal_users u set school_name = (select s.name from schools s where s.id = u.school_id) where u.school_id is distinct from p_school and u.school_name = v_name;
    update students u set school_name = (select s.name from schools s where s.id = u.school_id) where u.school_id is distinct from p_school and u.school_name = v_name;
    update programs p set school_id = null where p.school_id = p_school and exists (select 1 from classes c where c.program_id = p.id and c.school_id <> p_school);
    update courses p set school_id = null where p.school_id = p_school and exists (select 1 from classes c where c.current_course_id = p.id and c.school_id <> p_school);

    -- Everything marked with this school.
    insert into gone values ('schools', p_school);
    for r in select c.table_name t from information_schema.columns c join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
              join information_schema.columns i on i.table_schema = c.table_schema and i.table_name = c.table_name and i.column_name = 'id' and i.data_type = 'uuid'
              where c.table_schema = 'public' and c.column_name = 'school_id' loop
      execute format('insert into gone select %L, id from public.%I where school_id = $1 on conflict do nothing', r.t, r.t) using p_school;
    end loop;
    insert into gone select 'students', s.id from students s join gone g on g.tbl = 'portal_users' and g.id = s.user_id on conflict do nothing;
    select coalesce(array_agg(g.id), '{}') into v_people from gone g where g.tbl = 'portal_users';

    select jsonb_build_object(
      'owed', coalesce(sum(i.amount) filter (where lower(i.status) not in ('paid', 'cancelled', 'void', 'draft')), 0),
      'unpaid', count(*) filter (where lower(i.status) not in ('paid', 'cancelled', 'void', 'draft')),
      'paid', count(*) filter (where lower(i.status) = 'paid'), 'currency', coalesce(max(i.currency), 'NGN'),
      'published', (select count(*) from student_progress_reports p join gone g on g.tbl = 'student_progress_reports' and g.id = p.id where p.is_published))
      into v_money from invoices i where i.school_id = p_school;

    -- Lessons and work copied from here stay with the schools that copied them, and keep sharing with each other.
    for r in select unnest(array['lessons', 'assignments']) t loop
      execute format('with heir as (select distinct on (x.shared_master_id) x.shared_master_id m, x.id from public.%I x join gone g on g.tbl = %L and g.id = x.shared_master_id
        where not exists (select 1 from gone o where o.tbl = %L and o.id = x.id) order by x.shared_master_id, x.created_at, x.id)
        update public.%I x set shared_master_id = nullif(h.id, x.id), metadata = x.metadata - ''copied_from_content_id'' from heir h
        where x.shared_master_id = h.m and not exists (select 1 from gone o where o.tbl = %L and o.id = x.id)', r.t, r.t, r.t, r.t, r.t);
    end loop;
    update flashcard_decks x set metadata = x.metadata - 'copied_from_content_id' from gone g where g.tbl = 'flashcard_decks' and g.id::text = x.metadata->>'copied_from_content_id' and x.school_id is distinct from p_school;

    -- Everything that hangs from those.
    create temp table links on commit drop as
      select ch.relname::text t, a.attname::text c, pa.relname::text p, a.attnotnull nn,
        exists (select 1 from pg_attribute i where i.attrelid = ch.oid and i.attname = 'id' and i.atttypid = 'uuid'::regtype) has_id,
        ch.relname <> all(c_own) and (con.confdeltype = 'c' or a.attnotnull or (pa.relname in ('portal_users', 'students') and a.attname = any(c_person))) goes
      from pg_constraint con join pg_class ch on ch.oid = con.conrelid join pg_class pa on pa.oid = con.confrelid
      join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
      join pg_attribute pk on pk.attrelid = con.confrelid and pk.attnum = con.confkey[1] and pk.attname = 'id' and pk.atttypid = 'uuid'::regtype
      where con.contype = 'f' and con.connamespace = 'public'::regnamespace and pa.relnamespace = 'public'::regnamespace and array_length(con.conkey, 1) = 1;
    loop
      v_more := 0;
      for r in select * from links l where l.goes and l.has_id and exists (select 1 from gone g where g.tbl = l.p) loop
        execute format('insert into gone select %L, x.id from public.%I x join gone g on g.tbl = %L and g.id = x.%I on conflict do nothing', r.t, r.t, r.p, r.c);
        get diagnostics n = row_count; v_more := v_more + n;
      end loop;
      exit when v_more = 0;
    end loop;

    -- Names to look for in the logs. A name inside another school's name, or shared by another class, is left alone.
    select coalesce(array_agg('%' || replace(replace(w, '\', '\\'), '%', '\%') || '%'), '{}') into v_words from (
      select v_name w where not exists (select 1 from schools s where s.id <> p_school and s.name ilike '%' || v_name || '%')
      union select c.name from classes c where c.school_id = p_school and length(c.name) > 12
        and not exists (select 1 from classes o where o.school_id is distinct from p_school and o.name ilike '%' || c.name || '%')) q;

    -- An address-book entry of somebody who stays only loses this school's name.
    update customer_contact_book b set school_name = null, metadata = replace(b.metadata::text, to_json(v_name)::text, '""')::jsonb
     where (b.school_name = v_name or b.metadata::text ilike '%' || v_name || '%')
       and exists (select 1 from portal_users u where (u.id = b.user_id or (b.email is not null and lower(u.email) = lower(b.email))) and u.id <> all(v_people));

    for r in select unnest(c_logs) t loop
      execute format('insert into gone select %L, x.id from public.%I x where (x::text ilike any ($1)
          or exists (select 1 from regexp_matches(x::text, %L, ''g'') m join gone g on g.id = m[1]::uuid)) %s on conflict do nothing',
        r.t, r.t, '(' || c_uuid || ')',
        case when r.t = 'customer_contact_book' then 'and not exists (select 1 from portal_users u where (u.id = x.user_id or (x.email is not null and lower(u.email) = lower(x.email))) and u.id <> all($2))' else 'and $2 is not null' end)
        using v_words, v_people;
    end loop;

    -- Count, copy, then remove.
    for r in select g.tbl t, count(*) c from gone g group by 1 order by 1 loop
      if p_copy then
        execute format('select jsonb_agg(to_jsonb(x)) from public.%I x join gone g on g.tbl = %L and g.id = x.id', r.t, r.t) into v_one;
        v_rows := v_rows || jsonb_build_object(r.t, coalesce(v_one, '[]'));
      end if;
    end loop;
    for r in select * from links l where exists (select 1 from gone g where g.tbl = l.p) loop
      if r.goes and not r.has_id then
        execute format('delete from public.%I x using gone g where g.tbl = %L and g.id = x.%I', r.t, r.p, r.c);
      elsif not r.goes and not r.nn then
        execute format('update public.%I x set %I = null from gone g where g.tbl = %L and g.id = x.%I%s', r.t, r.c, r.p, r.c,
          case when r.has_id then format(' and not exists (select 1 from gone o where o.tbl = %L and o.id = x.id)', r.t) else '' end);
      end if;
    end loop;
    for r in select distinct g.tbl t from gone g loop
      execute format('delete from public.%I x using gone g where g.tbl = %L and g.id = x.id', r.t, r.t);
      get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object(r.t, n);
    end loop;
    for r in select c.table_name t, c.column_name k, c.is_nullable = 'YES' free from information_schema.columns c join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
              where c.table_schema = 'public' and c.column_name in ('school_id', 'school_name') loop
      if r.k = 'school_id' then execute format('delete from public.%I where school_id = $1', r.t) using p_school;
      elsif not exists (select 1 from schools s where upper(trim(s.name)) = upper(trim(v_name))) then
        execute format('update public.%I set school_name = %s where upper(trim(school_name)) = upper(trim($1))', r.t, case when r.free then 'null' else '''''' end) using v_name;
      end if;
    end loop;

    -- Nothing may be left pointing at what has gone.
    for r in select * from links l where exists (select 1 from gone g where g.tbl = l.p) loop
      execute format('select count(*) from public.%I x join gone g on g.tbl = %L and g.id = x.%I', r.t, r.p, r.c) into n;
      if n > 0 then raise exception 'WIPE_INCOMPLETE %.% still has % rows', r.t, r.c, n; end if;
    end loop;

    set local session_replication_role = default;
    delete from auth.users where id = any(v_people);
    perform nextval('public.accountability_changes');
    v_out := jsonb_build_object('school', v_name, 'counts', v_counts, 'money', v_money, 'really', p_really) || case when p_copy then jsonb_build_object('rows', v_rows) else '{}'::jsonb end;
    if not p_really then raise exception 'ONLY_LOOKING'; end if;
  exception when others then
    if sqlerrm <> 'ONLY_LOOKING' then raise; end if;
  end;
  return v_out;
end $$;
revoke all on function public.wipe_school(uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.wipe_school(uuid, boolean, boolean) to service_role;
