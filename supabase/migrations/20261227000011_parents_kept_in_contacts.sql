-- A parent stays our client after a child leaves. Whichever way a parent's number or email reaches a learner's
-- record, it is also kept in Contacts with the child's name, school and class. Nothing here removes a contact,
-- the first answer stays, only empty places are filled, and saving a learner is never stopped by this.

create or replace function public.keep_parent_in_contacts(p_name text, p_phone text, p_email text, p_learner uuid, p_child text, p_school text, p_class text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_child jsonb;
  v_row customer_contact_book%rowtype;
  v_children jsonb;
  v_at int;
begin
  -- The same number format the app uses: 234 and ten digits.
  v_phone := case when v_phone ~ '^0\d{10}$' then '234' || substr(v_phone, 2) when v_phone ~ '^\d{10}$' then '234' || v_phone
                  when length(v_phone) between 11 and 15 then v_phone end;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or v_email like '%@rillcod.com' or v_email like '%@noemail.local' then v_email := null; end if;
  if v_phone is null and v_email is null then return null; end if;
  if v_name ~* '^(parent|guardian|unknown|n/?a|none)$' then v_name := null; end if;
  v_child := jsonb_strip_nulls(jsonb_build_object('name', nullif(btrim(coalesce(p_child, '')), ''), 'school', p_school, 'class', p_class, 'learner_id', p_learner));

  if v_email is not null then
    select * into v_row from customer_contact_book where lower(btrim(email)) = v_email order by updated_at desc limit 1;
  end if;
  if v_row.id is null and v_phone is not null then
    select * into v_row from customer_contact_book
      where phone in (v_phone, '0' || substr(v_phone, 4), substr(v_phone, 4), '+' || v_phone) order by updated_at desc limit 1;
  end if;

  if v_row.id is null then
    insert into customer_contact_book (full_name, email, phone, role, source, last_channel, school_name, class_name, metadata, confirmed_at)
    values (coalesce(v_name, 'Parent'), v_email, v_phone, 'parent', 'portal_registration', 'learner_record', p_school, p_class,
            jsonb_build_object('children', case when v_child ? 'name' then jsonb_build_array(v_child) else '[]'::jsonb end), now())
    returning id into v_row.id;
    return v_row.id;
  end if;

  v_children := case when jsonb_typeof(v_row.metadata -> 'children') = 'array' then v_row.metadata -> 'children' else '[]'::jsonb end;
  if v_child ? 'name' then
    select (o - 1)::int into v_at from jsonb_array_elements(v_children) with ordinality e(c, o)
      where (p_learner is not null and c ->> 'learner_id' = p_learner::text)
         or (not (c ? 'learner_id' and p_learner is not null) and lower(btrim(c ->> 'name')) = lower(v_child ->> 'name'))
      order by (c ->> 'learner_id' = p_learner::text) desc nulls last limit 1;
    -- What was said first wins; the new child line only fills what is empty.
    if v_at is null then v_children := v_children || v_child;
    else v_children := jsonb_set(v_children, array[v_at::text], v_child || jsonb_strip_nulls(v_children -> v_at)); end if;
  end if;
  if v_email is not null and exists (select 1 from customer_contact_book where id <> v_row.id and lower(btrim(email)) = v_email) then v_email := null; end if;
  if v_phone is not null and exists (select 1 from customer_contact_book where id <> v_row.id and phone = v_phone) then v_phone := null; end if;
  update customer_contact_book set
    full_name = case when full_name is null or full_name ~* '^\s*(parent|guardian|unknown|)\s*$' then coalesce(v_name, full_name) else full_name end,
    email = coalesce(nullif(btrim(email), ''), v_email), phone = coalesce(nullif(btrim(phone), ''), v_phone),
    school_name = coalesce(school_name, p_school), class_name = coalesce(class_name, p_class),
    role = case when role in ('external', 'lead') then 'parent' else role end,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('children', v_children), updated_at = now()
    where id = v_row.id;
  return v_row.id;
end $$;

create or replace function public.learner_parent_to_contacts() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  begin
    perform keep_parent_in_contacts(new.parent_name, new.parent_phone, new.parent_email, new.user_id, new.full_name, new.school_name, new.grade_level);
  exception when others then
    raise warning 'parent not kept in contacts for learner %: %', new.id, sqlerrm;
  end;
  return null;
end $$;

revoke all on function public.keep_parent_in_contacts(text, text, text, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.learner_parent_to_contacts() from public, anon, authenticated;
grant execute on function public.keep_parent_in_contacts(text, text, text, uuid, text, text, text) to service_role;

drop trigger if exists trg_learner_parent_to_contacts on public.students;
create trigger trg_learner_parent_to_contacts after insert or update of parent_name, parent_phone, parent_email, user_id on public.students
  for each row when (coalesce(new.parent_phone, '') <> '' or coalesce(new.parent_email, '') <> '')
  execute function public.learner_parent_to_contacts();

-- Parents already on learners' records.
select count(public.keep_parent_in_contacts(parent_name, parent_phone, parent_email, user_id, full_name, school_name, grade_level))
  from (select * from public.students where coalesce(parent_phone, '') <> '' or coalesce(parent_email, '') <> '' order by created_at, id) s;
