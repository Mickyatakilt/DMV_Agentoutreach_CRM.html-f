-- Bot Follow-Ups + Follow-Up Finished tabs (Listing bot first). NOT YET APPLIED to production (Dec 4 2026).
-- Additive only: 3 new nullable columns on listing_followups + 2 new functions. Nothing existing is changed.
-- Note: the bot-listing-followup edge function never touches these columns.

alter table public.listing_followups
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_action text,
  add column if not exists reviewed_by text;

-- hide the old backlog (finished more than 7 days ago) from the new Finished tab
update public.listing_followups set reviewed_at = now(), review_action = 'backlog'
 where status in ('closed','handed_off') and reviewed_at is null and updated_at < now() - interval '7 days';

-- Read rows for the two tabs. Owner (Mike) sees all; everyone else only leads assigned to them (Biruk = his own).
create or replace function public.crm_bot_followups(p_view text default 'active')
returns table(contact_id text, lead_id bigint, lead_name text, address text, phone text, marketing_type text,
  assigned_to text, nationwide text, lead_status text, kind text, stage int, plan text, status text,
  due_at timestamptz, closed_reason text, channel text, next_step text, needs_human boolean, human_reason text, updated_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare me public.app_users;
begin
  select * into me from public.app_users where id = auth.uid() and not disabled;
  if me.id is null then raise exception 'No active account'; end if;
  return query
  select f.contact_id::text, l.id::bigint, l.name::text, coalesce(nullif(l.address,''), f.address)::text, coalesce(nullif(l.phone,''), f.phone)::text,
         coalesce(l.marketing_type,'')::text, coalesce(l.assigned_to,'')::text, coalesce(l.nationwide,'')::text, coalesce(l.status,'')::text,
         f.kind::text, f.stage::int, f.plan::text, f.status::text, f.due_at, coalesce(f.closed_reason,'')::text,
         case when f.plan = 'v2' and f.kind = 'noreply' then 'both' else 'sms' end,
         case
           when f.status <> 'waiting' then ''
           when f.plan = 'v2' and f.kind = 'noreply' and f.stage = 1 then 'Follow-up text'
           when f.plan = 'v2' and f.kind = 'noreply' and f.stage = 2 then 'Email #1'
           when f.plan = 'v2' and f.kind = 'noreply' and f.stage = 3 then 'Email #2'
           when f.plan = 'v2' and f.kind = 'noreply' and f.stage >= 4 then 'Mark for our Follow-Up'
           when f.stage >= 2 then 'Hand off to a person'
           when f.kind = 'noflex' then 'Check-back text'
           else 'Follow-up text' end,
         (f.status = 'handed_off' or f.closed_reason ilike 'agent replied%' or f.closed_reason ilike '%second no%'),
         case when f.status = 'handed_off' then 'No reply, bot is out of follow-ups'
              when f.closed_reason ilike 'agent replied%' then 'Agent replied'
              when f.closed_reason ilike '%second no%' then 'Agent said no twice'
              else '' end,
         f.updated_at
    from public.listing_followups f
    join public.leads l on l.id = coalesce(f.lead_id, f.nw_lead_id) and coalesce(l.deleted,false) = false
   where ((p_view = 'active' and f.status = 'waiting')
       or (p_view = 'finished' and f.status in ('closed','handed_off') and f.reviewed_at is null))
     and (me.is_owner or coalesce(l.assigned_to,'') = me.name)
   order by f.due_at asc;
end $$;

-- Buttons on the Finished tab: delete | to_followups | requeue | dead
create or replace function public.crm_bot_followup_action(p_contact_id text, p_action text, p_days int default 1)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.app_users; f public.listing_followups; lid bigint; lead public.leads;
        nowiso text := to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS"Z"');
        nyd text := to_char(now() at time zone 'America/New_York','YYYY-MM-DD'); note text;
begin
  select * into me from public.app_users where id = auth.uid() and not disabled;
  if me.id is null then raise exception 'No active account'; end if;
  select * into f from public.listing_followups where contact_id = p_contact_id;
  if f.contact_id is null then raise exception 'Follow-up not found'; end if;
  lid := coalesce(f.lead_id, f.nw_lead_id);
  select * into lead from public.leads where id = lid;
  if lead.id is null then raise exception 'Lead not found'; end if;
  if not (me.is_owner or coalesce(lead.assigned_to,'') = me.name) then raise exception 'Not your lead'; end if;
  if p_action not in ('delete','to_followups','requeue','dead') then raise exception 'Bad action'; end if;
  if f.status = 'waiting' then raise exception 'This follow-up is still running'; end if;

  if p_action = 'to_followups' then
    update public.leads set follow_up_date = nyd, bot_fu_bot = '', bot_fu_due = '', bot_fu_label = '',
           updated_at = now(), updated_by = me.name where id = lid;
    note := 'Moved from Bot Follow-Up Finished to our Follow-Ups (' || me.name || ').';
  elsif p_action = 'dead' then
    update public.leads set status = 'Pass', follow_up_date = '', bot_fu_bot = '', bot_fu_due = '', bot_fu_label = '',
           updated_at = now(), updated_by = me.name where id = lid;
    note := 'Marked Pass / not interested from Bot Follow-Up Finished (' || me.name || ').';
  elsif p_action = 'requeue' then
    update public.listing_followups set status = 'waiting', stage = 1, due_at = now() + make_interval(days => greatest(coalesce(p_days,1),1)),
           armed_at = now(), closed_reason = '', dry_logged_stage = 0, updated_at = now()
     where contact_id = p_contact_id;
    update public.bot_contacts set paused = false, paused_reason = '', updated_at = now() where contact_id = p_contact_id;
    note := 'Re-queued to the Listing bot from Bot Follow-Up Finished (' || me.name || ').';
  end if;

  if note is not null then
    update public.leads set activity_log = coalesce(activity_log,'[]'::jsonb)
      || jsonb_build_array(jsonb_build_object('at', nowiso, 'by', me.name, 'note', note, 'type', 'Bot Follow-Up')) where id = lid;
  end if;
  if p_action <> 'requeue' then
    update public.listing_followups set reviewed_at = now(), review_action = p_action, reviewed_by = me.name where contact_id = p_contact_id;
  else
    update public.listing_followups set reviewed_at = null, review_action = 'requeued', reviewed_by = me.name where contact_id = p_contact_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.crm_bot_followups(text) from public, anon;
revoke all on function public.crm_bot_followup_action(text,text,int) from public, anon;
grant execute on function public.crm_bot_followups(text) to authenticated;
grant execute on function public.crm_bot_followup_action(text,text,int) to authenticated;
