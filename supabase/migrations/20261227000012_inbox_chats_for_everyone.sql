-- The Inbox: everyone can write to the office, and nobody can read another person's messages.

-- 1. A person with no phone number can still have a chat inside the app.
alter table public.whatsapp_conversations alter column phone_number drop not null;

-- 2. When this person last opened their own chat with the office, so new replies can be shown as new.
alter table public.whatsapp_conversations add column if not exists user_seen_at timestamptz;
update public.whatsapp_conversations set user_seen_at = now() where portal_user_id is not null and user_seen_at is null;

-- 3. One office chat for each person. A number already used by another chat is left there:
--    typing a number into a profile is no proof, and must never open somebody else's messages.
create or replace function public.get_or_create_inbox_conversation(p_portal_user_id uuid, p_contact_name text, p_phone_number text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_conversation public.whatsapp_conversations%rowtype;
  v_created boolean := false;
  v_phone text := nullif(regexp_replace(coalesce(p_phone_number, ''), '\D', '', 'g'), '');
begin
  perform pg_advisory_xact_lock(hashtextextended(p_portal_user_id::text, 0));
  select * into v_conversation from public.whatsapp_conversations
  where portal_user_id = p_portal_user_id order by created_at asc limit 1;

  if v_phone is not null and exists (select 1 from public.whatsapp_conversations where phone_number = v_phone and id is distinct from v_conversation.id) then
    v_phone := null;
  end if;

  if v_conversation.id is null then
    insert into public.whatsapp_conversations (portal_user_id, contact_name, phone_number, last_message_at, last_message_preview, unread_count, user_seen_at)
    values (p_portal_user_id, left(coalesce(nullif(trim(p_contact_name), ''), 'User'), 100), v_phone, now(), '', 0, now())
    returning * into v_conversation;
    v_created := true;
  elsif v_conversation.phone_number is null and v_phone is not null then
    update public.whatsapp_conversations set phone_number = v_phone where id = v_conversation.id returning * into v_conversation;
  end if;
  return jsonb_build_object('conversation', to_jsonb(v_conversation), 'created', v_created);
end;
$function$;
revoke all on function public.get_or_create_inbox_conversation(uuid, text, text) from public, anon, authenticated;
grant execute on function public.get_or_create_inbox_conversation(uuid, text, text) to service_role;

-- 4. These let any teacher or school read every parent's messages straight from the browser.
--    The app reads them only through the server, which checks who is asking.
drop policy if exists "Staff can view WA messages" on public.whatsapp_messages;
drop policy if exists "Staff view WA conversations" on public.whatsapp_conversations;
drop policy if exists "Staff insert WA conversations" on public.whatsapp_conversations;
drop policy if exists "Staff update WA conversations" on public.whatsapp_conversations;
