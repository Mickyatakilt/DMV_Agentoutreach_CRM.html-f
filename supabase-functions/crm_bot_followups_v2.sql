-- Bot Follow-Ups v2: add Realtor + Seller bots next to the Listing bot (Dec 4 2026). ADDITIVE: new table + new helper + 2 new functions.
-- The existing crm_bot_followups / crm_bot_followup_action (used by the live CRM page) are NOT touched.
-- Realtor/Seller contacts are matched by phone number (last 10 digits) to the Tasks tab (jv_leads), else to DMV/Nationwide leads, else shown without a link.

create table if not exists public.bot_fu_review (
  source text not null,
  contact_id text not null,
  reviewed_at timestamptz not null default now(),
  action text,
  reviewed_by text,
  primary key (source, contact_id)
);
alter table public.bot_fu_review enable row level security;   -- no policies: only the functions below touch it

create or replace function public.bot_fu_d10(p text) returns text language sql immutable as $$
  select case when length(regexp_replace(coalesce(p,''),'\D','','g')) >= 10 then right(regexp_replace(coalesce(p,''),'\D','','g'),10) end
$$;

-- hide the old backlog (finished more than 7 days ago) so the Finished tab does not open with a flood
insert into public.bot_fu_review(source, contact_id, action, reviewed_by)
  select 'realtor', contact_id, 'backlog', 'system' from public.realtor_hot_leads
   where status in ('closed','handed_off','replied') and updated_at < now() - interval '7 days'
on conflict do nothing;
insert into public.bot_fu_review(source, contact_id, action, reviewed_by)
  select 'seller_chase', contact_id, 'backlog', 'system' from public.bot_interest_chase
   where status = 'handed_off' and coalesce(handed_off_at, updated_at) < now() - interval '7 days'
on conflict do nothing;
insert into public.bot_fu_review(source, contact_id, action, reviewed_by)
  select 'seller_call', contact_id, 'backlog', 'system' from public.bot_followups
   where status <> 'pending' and created_at < now() - interval '7 days'
on conflict do nothing;

create or replace function public.crm_bot_followups_v2(p_view text default 'active')
returns table(bot text, source text, contact_id text, record_kind text, record_id bigint, lead_name text, address text, phone text,
  marketing_type text, assigned_to text, nationwide text, lead_status text, status text, kind text, stage int, due_at timestamptz,
  closed_reason text, channel text, next_step text, needs_human boolean, human_reason text, updated_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare me public.app_users;
begin
  select * into me from public.app_users where id = auth.uid() and not disabled;
  if me.id is null then raise exception 'No active account'; end if;
  return query
  with raw as (
    -- ===== Listing bot =====
    select 'Listing'::text b, 'listing'::text src, f.contact_id::text cid, 'lead'::text rk, l.id::bigint rid,
           l.name::text nm, coalesce(nullif(l.address,''), f.address)::text ad, coalesce(nullif(l.phone,''), f.phone)::text ph,
           coalesce(l.marketing_type,'')::text mk, coalesce(l.assigned_to,'')::text asg, coalesce(l.nationwide,'')::text nw, coalesce(l.status,'')::text ls,
           f.status::text st, f.kind::text kd, f.stage::int sg, f.due_at du, coalesce(f.closed_reason,'')::text cr,
           (case when f.plan = 'v2' and f.kind = 'noreply' then 'both' else 'sms' end)::text ch,
           (case
              when f.status <> 'waiting' then ''
              when f.plan = 'v2' and f.kind = 'noreply' and f.stage = 1 then 'Follow-up text'
              when f.plan = 'v2' and f.kind = 'noreply' and f.stage = 2 then 'Email #1'
              when f.plan = 'v2' and f.kind = 'noreply' and f.stage = 3 then 'Email #2'
              when f.plan = 'v2' and f.kind = 'noreply' and f.stage >= 4 then 'Mark for our Follow-Up'
              when f.stage >= 2 then 'Hand off to a person'
              when f.kind = 'noflex' then 'Check-back text'
              else 'Follow-up text' end)::text ns,
           (f.status = 'handed_off' or f.closed_reason ilike 'agent replied%' or f.closed_reason ilike '%second no%') nh,
           (case when f.status = 'handed_off' then 'No reply, bot is out of follow-ups'
                 when f.closed_reason ilike 'agent replied%' then 'Agent replied'
                 when f.closed_reason ilike '%second no%' then 'Agent said no twice'
                 else '' end)::text hr,
           f.updated_at upd,
           (case when f.status = 'waiting' then 'active' when f.status in ('closed','handed_off') and f.reviewed_at is null then 'finished' else 'skip' end)::text vw
      from public.listing_followups f
      join public.leads l on l.id = coalesce(f.lead_id, f.nw_lead_id) and coalesce(l.deleted,false) = false
    union all
    -- ===== Realtor bot (hot-lead timer: 24h text, 48h hand-off) =====
    select 'Realtor', 'realtor', h.contact_id::text,
           case when mt.id is not null then 'task' when ml.id is not null then 'lead' else '' end,
           coalesce(mt.id, ml.id)::bigint,
           coalesce(mt.nm, ml.nm, h.name)::text, coalesce(mt.ad, ml.ad, '')::text, h.phone::text,
           ''::text, ''::text, coalesce(ml.nw,'')::text, ''::text,
           h.status::text, null::text, null::int,
           (case when h.status = 'waiting' then h.ask_at + interval '24 hours' else h.ask_at + interval '48 hours' end),
           coalesce(h.closed_reason,'')::text, 'sms'::text,
           (case when h.status = 'waiting' then 'Follow-up text (24h)' when h.status = 'followup_sent' then 'Hand off to a person (48h)' else '' end)::text,
           (h.status in ('handed_off','replied')),
           (case when h.status = 'handed_off' then 'No reply 48h after we asked for property details'
                 when h.status = 'replied' then 'Agent replied' else '' end)::text,
           h.updated_at,
           (case when h.status in ('waiting','followup_sent') then 'active'
                 when h.status in ('closed','handed_off','replied') and not exists (select 1 from public.bot_fu_review r where r.source='realtor' and r.contact_id=h.contact_id) then 'finished'
                 else 'skip' end)::text
      from public.realtor_hot_leads h
      left join lateral (select j.id, j.name nm, j.location ad from public.jv_leads j
                          where coalesce(j.deleted,false)=false and public.bot_fu_d10(h.phone) is not null and public.bot_fu_d10(j.phone) = public.bot_fu_d10(h.phone)
                          order by j.id desc limit 1) mt on true
      left join lateral (select l.id, l.name nm, l.address ad, l.nationwide nw from public.leads l
                          where coalesce(l.deleted,false)=false and public.bot_fu_d10(h.phone) is not null and public.bot_fu_d10(l.phone) = public.bot_fu_d10(h.phone)
                          order by l.id desc limit 1) ml on mt.id is null
    union all
    -- ===== Seller bot: call day/time follow-up =====
    select 'Seller', 'seller_call', s.contact_id::text,
           case when mt.id is not null then 'task' when ml.id is not null then 'lead' else '' end,
           coalesce(mt.id, ml.id)::bigint,
           coalesce(mt.nm, ml.nm, s.name)::text, coalesce(mt.ad, ml.ad, '')::text, s.phone::text,
           ''::text, ''::text, coalesce(ml.nw,'')::text, ''::text,
           s.status::text, null::text, null::int, s.due_at,
           coalesce(s.note,'')::text, 'sms'::text,
           (case when s.status = 'pending' then 'Follow-up text: good day/time to call' else '' end)::text,
           (s.status = 'skipped' and coalesce(s.note,'') ilike '%replied%'),
           (case when s.status = 'skipped' and coalesce(s.note,'') ilike '%replied%' then 'Seller replied' else '' end)::text,
           s.created_at,
           (case when s.status = 'pending' then 'active'
                 when s.status <> 'pending' and not exists (select 1 from public.bot_fu_review r where r.source='seller_call' and r.contact_id=s.contact_id) then 'finished'
                 else 'skip' end)::text
      from public.bot_followups s
      left join lateral (select j.id, j.name nm, j.location ad from public.jv_leads j
                          where coalesce(j.deleted,false)=false and public.bot_fu_d10(s.phone) is not null and public.bot_fu_d10(j.phone) = public.bot_fu_d10(s.phone)
                          order by j.id desc limit 1) mt on true
      left join lateral (select l.id, l.name nm, l.address ad, l.nationwide nw from public.leads l
                          where coalesce(l.deleted,false)=false and public.bot_fu_d10(s.phone) is not null and public.bot_fu_d10(l.phone) = public.bot_fu_d10(s.phone)
                          order by l.id desc limit 1) ml on mt.id is null
    union all
    -- ===== Seller bot: interest chase (24h text, 48h hand-off) =====
    select 'Seller', 'seller_chase', c.contact_id::text,
           case when mt.id is not null then 'task' when ml.id is not null then 'lead' else '' end,
           coalesce(mt.id, ml.id)::bigint,
           coalesce(mt.nm, ml.nm, c.name)::text, coalesce(nullif(c.address,''), mt.ad, ml.ad, '')::text, c.phone::text,
           ''::text, ''::text, coalesce(ml.nw,'')::text, ''::text,
           c.status::text, null::text, null::int,
           (case when c.status in ('watching','followup_queued') then c.anchor_at + interval '24 hours'
                 else greatest(c.anchor_at + interval '48 hours', coalesce(c.followup_sent_at, c.anchor_at) + interval '12 hours') end),
           coalesce(c.note,'')::text, 'sms'::text,
           (case when c.status in ('watching','followup_queued') then 'Follow-up text (24h)'
                 when c.status in ('followup_sent','followup_failed') then 'Hand off to a person (48h)' else '' end)::text,
           (c.status = 'handed_off'),
           (case when c.status = 'handed_off' then 'Interested seller went quiet for 48h' else '' end)::text,
           c.updated_at,
           (case when c.status in ('watching','followup_queued','followup_sent','followup_failed') then 'active'
                 when c.status = 'handed_off' and not exists (select 1 from public.bot_fu_review r where r.source='seller_chase' and r.contact_id=c.contact_id) then 'finished'
                 else 'skip' end)::text
      from public.bot_interest_chase c
      left join lateral (select j.id, j.name nm, j.location ad from public.jv_leads j
                          where coalesce(j.deleted,false)=false and public.bot_fu_d10(c.phone) is not null and public.bot_fu_d10(j.phone) = public.bot_fu_d10(c.phone)
                          order by j.id desc limit 1) mt on true
      left join lateral (select l.id, l.name nm, l.address ad, l.nationwide nw from public.leads l
                          where coalesce(l.deleted,false)=false and public.bot_fu_d10(c.phone) is not null and public.bot_fu_d10(l.phone) = public.bot_fu_d10(c.phone)
                          order by l.id desc limit 1) ml on mt.id is null
  )
  select raw.b, raw.src, raw.cid, raw.rk, raw.rid, raw.nm, raw.ad, raw.ph, raw.mk, raw.asg, raw.nw, raw.ls, raw.st, raw.kd, raw.sg,
         raw.du, raw.cr, raw.ch, raw.ns, raw.nh, raw.hr, raw.upd
    from raw
   where raw.vw = p_view
     and ((raw.src = 'listing' and (me.is_owner or raw.asg = me.name))
       or (raw.src <> 'listing' and (me.is_owner or me.role = 'admin')))
   order by raw.du asc;
end $$;

-- Buttons for the non-Listing bots. Listing keeps using crm_bot_followup_action.
-- to_followups = "Handled": set a follow-up date of today on the matched Task/lead and leave the bot lists.
-- remove = just take it off the Finished list (the CRM trashes the task/lead itself first when Delete is pressed).
create or replace function public.crm_bot_followup_action_v2(p_source text, p_contact_id text, p_action text, p_days int default 1)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.app_users; ph text; d10 text; jid bigint; lid bigint; note text;
        nowiso text := to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS"Z"');
        nyd text := to_char(now() at time zone 'America/New_York','YYYY-MM-DD');
begin
  select * into me from public.app_users where id = auth.uid() and not disabled;
  if me.id is null then raise exception 'No active account'; end if;
  if p_source = 'listing' then return public.crm_bot_followup_action(p_contact_id, p_action, p_days); end if;
  if not (me.is_owner or me.role = 'admin') then raise exception 'Not allowed'; end if;
  if p_source not in ('realtor','seller_call','seller_chase') then raise exception 'Bad source'; end if;
  if p_action not in ('to_followups','remove') then raise exception 'Bad action'; end if;

  if p_action = 'to_followups' then
    select case p_source when 'realtor' then (select h.phone from public.realtor_hot_leads h where h.contact_id = p_contact_id)
                         when 'seller_call' then (select s.phone from public.bot_followups s where s.contact_id = p_contact_id order by s.id desc limit 1)
                         else (select c.phone from public.bot_interest_chase c where c.contact_id = p_contact_id) end into ph;
    d10 := public.bot_fu_d10(ph);
    if d10 is not null then
      select j.id into jid from public.jv_leads j where coalesce(j.deleted,false)=false and public.bot_fu_d10(j.phone) = d10 order by j.id desc limit 1;
      if jid is null then select l.id into lid from public.leads l where coalesce(l.deleted,false)=false and public.bot_fu_d10(l.phone) = d10 order by l.id desc limit 1; end if;
    end if;
    note := 'Marked Handled from Bot Follow-Ups (' || me.name || '): moved to our Follow-Ups.';
    if jid is not null then
      update public.jv_leads set follow_up_date = nyd,
             activity_log = coalesce(activity_log,'[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', nowiso, 'by', me.name, 'note', note, 'type', 'Bot Follow-Up'))
       where id = jid;
    elsif lid is not null then
      update public.leads set follow_up_date = nyd, updated_at = now(), updated_by = me.name,
             activity_log = coalesce(activity_log,'[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', nowiso, 'by', me.name, 'note', note, 'type', 'Bot Follow-Up'))
       where id = lid;
    else
      raise exception 'No matching Task or lead for this contact';
    end if;
  end if;

  insert into public.bot_fu_review(source, contact_id, action, reviewed_by) values (p_source, p_contact_id, p_action, me.name)
  on conflict (source, contact_id) do update set reviewed_at = now(), action = excluded.action, reviewed_by = excluded.reviewed_by;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.crm_bot_followups_v2(text) from public, anon;
revoke all on function public.crm_bot_followup_action_v2(text,text,text,int) from public, anon;
grant execute on function public.crm_bot_followups_v2(text) to authenticated;
grant execute on function public.crm_bot_followup_action_v2(text,text,text,int) to authenticated;
