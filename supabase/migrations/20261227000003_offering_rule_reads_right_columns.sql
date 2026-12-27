-- The shared rule that ties a record to its programme read a column results do not have, so it
-- broke before the real check could speak. It does not allow a result without a class: that is
-- refused by 20261227000004 and 20261227000006.
CREATE OR REPLACE FUNCTION public.bind_record_to_academic_offering()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_offering uuid; v_period uuid;
  v_plan uuid := nullif(to_jsonb(new)->>'lesson_plan_id', '')::uuid; -- results have no such column
begin
  if new.class_id is not null then
    select academic_offering_id,offering_period_id into v_offering,v_period from public.classes where id=new.class_id;
  elsif v_plan is not null then
    select academic_offering_id,offering_period_id into v_offering,v_period from public.lesson_plans where id=v_plan;
  end if;
  if new.academic_offering_id is not null and v_offering is not null and new.academic_offering_id<>v_offering then
    raise exception using message='Academic offering does not match the selected class.',
      hint='Keep school-term and special-programme work in their own class or cohort.';
  end if;
  new.academic_offering_id:=coalesce(new.academic_offering_id,v_offering);
  new.offering_period_id:=coalesce(new.offering_period_id,v_period);
  return new;
end;
$function$;
