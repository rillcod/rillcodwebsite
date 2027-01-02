-- 305 of the 444 doors that change something wrote nothing down. The record is now kept by the tables themselves,
-- so a change is caught whichever door it came through, and a new door cannot forget.
-- One line for one save, however many rows it touched. A failure here never stops the save.
--   argument 1: the columns worth a line when they change
--   argument 2: 'people' writes only what a signed-in person did, 'no_add' leaves out new rows, '' writes everything
create or replace function public.audit_table_change() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  c_cols constant text[] := string_to_array(tg_argv[0], ',');
  v_who uuid; v_n int; v_os jsonb[]; v_ns jsonb[]; v_first jsonb; v_was jsonb; v_names jsonb; v_cols text[]; v_schools uuid[]; v_old jsonb; v_new jsonb; v_word text; v_ids jsonb;
begin
  v_who := audit_actor();
  if tg_argv[1] = 'people' and v_who is null then return null; end if;
  if tg_op = 'INSERT' then
    if tg_argv[1] = 'no_add' then return null; end if;
    v_word := 'added';
    select array_agg(null::jsonb), array_agg(to_jsonb(x)) into v_os, v_ns from new_rows x;
  elsif tg_op = 'DELETE' then
    v_word := 'removed';
    select array_agg(to_jsonb(x)), array_agg(to_jsonb(x)) into v_os, v_ns from old_rows x;
  else
    v_word := 'changed';
    select array_agg(a.j), array_agg(b.j) into v_os, v_ns
      from (select to_jsonb(x) j from old_rows x) a join (select to_jsonb(x) j from new_rows x) b
        on coalesce(a.j->>'id', a.j->>'key') = coalesce(b.j->>'id', b.j->>'key')
     where exists (select 1 from unnest(c_cols) c where a.j->c is distinct from b.j->c);
  end if;

  v_n := coalesce(array_length(v_ns, 1), 0);
  if v_n = 0 then return null; end if;
  v_was := v_os[1]; v_first := v_ns[1];
  select jsonb_agg(w) into v_names from (select coalesce(n->>'full_name', n->>'student_name', n->>'title', n->>'name', n->>'invoice_number', n->>'receipt_number', n->>'reference', n->>'key', n->>'setting_key') w from unnest(v_os, v_ns) r(o, n) limit 40) q where w is not null;
  select jsonb_agg(w) into v_ids from (select coalesce(n->>'student_id', n->>'user_id', n->>'portal_user_id', n->>'id') w from unnest(v_os, v_ns) r(o, n) limit 200) q where w is not null;
  select array_agg(distinct (n->>'school_id')::uuid) into v_schools from unnest(v_os, v_ns) r(o, n) where n ? 'school_id' and n->>'school_id' is not null;
  if tg_op = 'UPDATE' then
    select array_agg(c) into v_cols from unnest(c_cols) c where exists (select 1 from unnest(v_os, v_ns) r(o, n) where o->c is distinct from n->c);
    if v_n = 1 then
      -- Settings can hold keys, so what they hold is never copied. Long writing is named, not copied.
      select jsonb_object_agg(c, case when c in ('value', 'setting_value') or jsonb_typeof(v_was->c) in ('object', 'array') or length(v_was->>c) > 200 then '"(not shown)"'::jsonb else v_was->c end),
             jsonb_object_agg(c, case when c in ('value', 'setting_value') or jsonb_typeof(v_first->c) in ('object', 'array') or length(v_first->>c) > 200 then '"(not shown)"'::jsonb else v_first->c end)
        into v_old, v_new from unnest(v_cols) c;
    end if;
  end if;

  insert into audit_logs (user_id, actor_id, action, table_name, record_id, resource_type, resource_id, about_school, old_values, new_values, created_at)
  values (v_who, v_who, tg_table_name || '.' || v_word, tg_table_name,
    case when v_n = 1 and v_first->>'id' ~ '^[0-9a-fA-F-]{36}$' then (v_first->>'id')::uuid end,
    tg_table_name, case when v_n = 1 then coalesce(v_first->>'id', v_first->>'key') end,
    case when array_length(v_schools, 1) = 1 then v_schools[1] end, v_old,
    coalesce(v_new, '{}') || jsonb_strip_nulls(jsonb_build_object('rows', v_n, 'fields', to_jsonb(v_cols), 'names', v_names, 'record_ids', v_ids,
      'student_id', case when v_n = 1 then coalesce(v_first->>'user_id', v_first->>'student_id', v_first->>'portal_user_id') end,
      'class_id', case when (select count(distinct n->>'class_id') from unnest(v_os, v_ns) r(o, n)) = 1 then v_first->>'class_id' end,
      'session_id', v_first->>'session_id', 'lesson_id', v_first->>'lesson_id', 'exam_id', v_first->>'exam_id')),
    now());
  return null;
exception when others then
  return null;
end $$;
revoke all on function public.audit_table_change() from public, anon, authenticated;

do $$
declare r record;
begin
  for r in select * from (values
    ('attendance', 'status,notes,needs_help', ''),
    ('class_sessions', 'session_date,start_time,end_time,status,topic,title,is_active,location', ''),
    ('classes', 'name,teacher_id,school_id,status,schedule,start_date,end_date,max_students,current_course_id', ''),
    ('timetables', 'title,section,is_active', ''),
    ('timetable_slots', 'day_of_week,start_time,end_time,class_id,teacher_id,subject,room', ''),
    ('portal_users', 'full_name,email,phone,role,school_id,class_id,grade,class_arm,is_active,is_deleted,enrollment_type,gender,date_of_birth,primary_teacher_id', ''),
    ('students', 'full_name,parent_name,parent_phone,parent_email,status,is_active,is_deleted,medical_conditions,allergies', ''),
    ('class_term_rosters', 'status,class_id,term_id,billing_status', ''),
    ('enrollments', 'status,program_id,grade', 'people'),
    ('student_transfer_requests', 'status', ''),
    ('parent_student_links', 'parent_id,student_id,verified_by_parent_at', ''),
    ('teacher_schools', 'teacher_id,school_id,is_primary', ''),
    ('schools', 'name,status,is_active,is_deleted,contact_person,phone,email,address,student_count,rillcod_quota_percent,commission_rate,enrollment_types,sessions_per_week,programme_standing,public_enrollment_open', ''),
    ('academic_terms', 'term_label,academic_year,start_date,end_date,is_current', ''),
    ('programs', 'name,price,is_active,visible_to_students,visible_to_teachers', ''),
    ('courses', 'title,description,is_active,is_locked,program_id', ''),
    ('course_curricula', 'content,is_visible_to_school', 'people'),
    ('lesson_plans', 'status,plan_data,objectives,activities,staff_notes', 'people'),
    ('lessons', 'title,content,content_layout,lesson_notes,status,video_url,session_date', 'people'),
    ('lesson_materials', 'title,file_url,is_public', 'people'),
    ('content_library', 'title,is_active,is_approved', 'people'),
    ('flashcard_decks', 'title,description,is_public', 'people'),
    ('assignments', 'title,instructions,questions,due_date,is_active,max_points', 'people'),
    ('assignment_submissions', 'grade,feedback,graded_by', 'no_add'),
    ('project_groups', 'name,group_score,group_feedback,is_graded', 'people'),
    ('showcase_items', 'title,is_published,is_pinned', 'people'),
    ('cbt_exams', 'title,is_active,start_date,end_date,duration_minutes,passing_score', ''),
    ('cbt_questions', 'question_text,options,correct_answer,points', 'people'),
    ('student_progress_reports', 'theory_score,practical_score,attendance_score,participation_score,overall_score,overall_grade,teacher_id,term_id,class_id,course_id', 'no_add'),
    ('certificates', 'certificate_number,pdf_url', 'no_add'),
    ('live_sessions', 'title,scheduled_at,duration_minutes,status,class_id,school_id,host_id', ''),
    ('live_session_series', 'title,weekdays,start_time,starts_on,ends_on,is_active', ''),
    ('announcements', 'title,content,status,is_active,target_audience', ''),
    ('newsletters', 'title,content,status,web_at', ''),
    ('whatsapp_groups', 'name,link,status,class_id', ''),
    ('consent_forms', 'title,body,due_date,is_public', ''),
    ('form_leads', 'status,matched_student_id,matched_school_id', 'no_add'),
    ('prospective_students', 'status,is_active,is_deleted,school_id', ''),
    ('customer_contact_book', 'full_name,phone,email,role', 'people'),
    ('special_program_pages', 'title,content,is_published,is_featured,online_fee,onsite_fee,registration_deadline', ''),
    ('partnership_agreements', 'status,document_html,valid_until', ''),
    ('invoices', 'amount,original_amount,amount_paid,status,due_date,items', ''),
    ('payment_transactions', 'payment_status,amount,refund_reason', ''),
    ('receipts', 'amount,receipt_number', ''),
    ('billing_cycles', 'status,amount_due,due_date', ''),
    ('instalment_plans', 'status,total_amount', ''),
    ('subscriptions', 'status,amount,price_per_student', ''),
    ('files', 'filename', 'people'),
    ('feedback', 'status', 'people'),
    ('app_settings', 'value', 'people'),
    ('system_settings', 'setting_value', 'people')
  ) t(tbl, cols, mode) loop
    -- A column name that is not there would be compared as nothing and never noticed, so it stops here instead.
    if exists (select 1 from unnest(string_to_array(r.cols, ',')) c where not exists (select 1 from information_schema.columns i where i.table_schema = 'public' and i.table_name = r.tbl and i.column_name = c)) then
      raise exception 'audit: % has no column named in %', r.tbl, r.cols;
    end if;
    execute format('drop trigger if exists audit_added on public.%1$I; drop trigger if exists audit_changed on public.%1$I; drop trigger if exists audit_removed on public.%1$I;', r.tbl);
    if r.mode <> 'no_add' then
      execute format('create trigger audit_added after insert on public.%I referencing new table as new_rows for each statement execute function public.audit_table_change(%L, %L)', r.tbl, r.cols, r.mode);
    end if;
    execute format('create trigger audit_changed after update on public.%I referencing old table as old_rows new table as new_rows for each statement execute function public.audit_table_change(%L, %L)', r.tbl, r.cols, r.mode);
    execute format('create trigger audit_removed after delete on public.%I referencing old table as old_rows for each statement execute function public.audit_table_change(%L, %L)', r.tbl, r.cols, r.mode);
  end loop;
end $$;
