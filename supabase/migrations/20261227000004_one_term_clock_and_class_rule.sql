-- Every learner must have a class: a new result without one is refused, in plain words.
create or replace function public.place_result_in_its_term()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.student_id is null then return new; end if;

  if new.school_id is null then
    select c.school_id into new.school_id from public.classes c where c.id = new.class_id;
    if new.school_id is null then
      -- The school written on the result, when exactly one school has that name.
      select (array_agg(s.id))[1] into new.school_id from public.schools s
      where lower(btrim(s.name)) = lower(btrim(new.school_name)) having count(*) = 1;
    end if;
    if new.school_id is null then
      select u.school_id into new.school_id from public.portal_users u where u.id = new.student_id;
    end if;
  end if;

  -- A learner with a result was there that term. The class is joined only on its exact
  -- name in that school; otherwise the old class name is kept as it was written.
  if new.term_id is not null and public.academic_term_finished(new.term_id)
     and (new.class_id is not null or btrim(coalesce(new.section_class, '')) <> '')
     and not exists (select 1 from public.class_term_rosters x where x.student_id = new.student_id and x.term_id = new.term_id) then
    perform set_config('app.register_correction', 'on', true);
    insert into public.class_term_rosters (student_id, term_id, school_id, class_id, class_name, status, started_at, ended_at, notes)
    select new.student_id, new.term_id, new.school_id,
      coalesce(new.class_id, (select (array_agg(c.id))[1] from public.classes c
        where c.school_id = new.school_id
          and lower(regexp_replace(c.name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(new.section_class, '[^a-zA-Z0-9]', '', 'g'))
        having count(*) = 1)),
      nullif(regexp_replace(btrim(new.section_class), '\s+', ' ', 'g'), ''), 'completed', t.start_date, t.end_date,
      'Added with the learner''s result for this term'
    from public.academic_terms t where t.id = new.term_id
    on conflict do nothing;
    perform set_config('app.register_correction', '', true);
  end if;

  if new.class_id is null then new.class_id := public.class_in_term(new.student_id, new.term_id); end if;
  if tg_op = 'INSERT' and new.class_id is null then
    raise exception using errcode = '23514',
      message = 'This learner was not in a class that term, so the result cannot be saved.',
      hint = 'Put the learner in their class first, then save the result again.';
  end if;
  return new;
end;
$$;

-- One clock for terms. A term runs until the next one starts, holidays included. This
-- used to turn by the month, so on 1 January it named a term the other rules said had
-- not begun, and results for it were refused until the 8th.
create or replace function public.live_academic_term_id(p_now date default current_date)
returns uuid language sql stable set search_path = public as $$
  select id from public.academic_terms where start_date <= p_now order by start_date desc limit 1;
$$;
