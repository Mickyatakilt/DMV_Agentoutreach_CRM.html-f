-- D4D Board: seller replies sorted into hot / warm / unknown / no. NOT APPLIED YET.
create table if not exists d4d_reply_class (
  lead_id bigint primary key,
  category text not null check (category in ('hot','warm','cold','unknown','no')),
  source text not null default 'ai',
  reason text,
  reply_at timestamptz,          -- newest reply this label was based on
  updated_at timestamptz not null default now()
);
alter table d4d_reply_class enable row level security;  -- reached only through the functions below

-- newest seller reply per texted D4D lead
create index if not exists ghl_messages_contact_dir_date on ghl_messages (contact_id, direction, date_added desc);
create index if not exists bot_outbox_contact on bot_outbox (contact_id);
create index if not exists bot_replies_contact_created on bot_replies (contact_id, created_at);
create index if not exists bot_replies_phone10 on bot_replies ((right(regexp_replace(phone,'\D','','g'),10)), created_at) where coalesce(incoming,'')<>'';
create or replace function d4d_latest_replies() returns table(lead_id bigint, incoming text, at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  with c as (
    select q.lead_id, q.contact_id, right(regexp_replace(q.phone,'\D','','g'),10) p, min(q.sent_at) first_sent
    from d4d_bot_queue q where q.status='sent' and q.kind<>'handoff' group by 1,2,3),
  m as (
    select c.lead_id, r.incoming, r.created_at from c join bot_replies r
      on r.contact_id=c.contact_id and r.created_at>=c.first_sent where coalesce(r.incoming,'')<>''
    union all
    select c.lead_id, r.incoming, r.created_at from c join bot_replies r
      on right(regexp_replace(r.phone,'\D','','g'),10)=c.p and r.created_at>=c.first_sent where coalesce(r.incoming,'')<>'')
  select distinct on (m.lead_id) m.lead_id, m.incoming, m.created_at from m order by m.lead_id, m.created_at desc;
$$;

-- when did WE last text this seller: team texts and bot follow-ups count; the bot's instant answers do not (a person still has to act)
create or replace function d4d_last_out(p_lead_id bigint) returns timestamptz
language sql stable security definer set search_path to 'public' as $$
  with ids as (select distinct contact_id from d4d_bot_queue where lead_id=p_lead_id and coalesce(contact_id,'')<>'')
  select max(m.date_added) from ghl_messages m join ids on ids.contact_id=m.contact_id
  where m.direction='outbound'
    and not exists (select 1 from bot_outbox o where o.contact_id=m.contact_id and o.status='sent'
        and o.message not like 'Hi, just following up%' and abs(extract(epoch from (m.date_added-o.sent_at)))<120);
$$;

create or replace function d4d_board_replies(lead_ids bigint[]) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_object_agg(i.id::text, jsonb_build_object('category', k.category, 'source', k.source, 'text', r.incoming, 'at', r.at,
      'since', greatest(r.at, case when k.source='person' then k.updated_at end), 'out', d4d_last_out(i.id))), '{}'::jsonb)
  from unnest(lead_ids) i(id)
  left join d4d_latest_replies() r on r.lead_id=i.id
  left join d4d_reply_class k on k.lead_id=i.id
  where r.lead_id is not null or k.lead_id is not null or d4d_last_out(i.id) is not null;
$$;

-- Cold = no automatic texts at all: drop queued ones and pause the bots for this seller. Leaving Cold lifts only that pause.
create or replace function d4d_cold_texts(p_lead_id bigint, p_category text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare ids text[];
begin
  select coalesce(array_agg(distinct contact_id),'{}') into ids from d4d_bot_queue where lead_id=p_lead_id and coalesce(contact_id,'')<>'';
  if p_category='cold' then
    if not exists (select 1 from leads where id=p_lead_id and coalesce(follow_up_date::text,'')<>'') then
      raise exception 'a Cold lead needs a follow-up date';
    end if;
    update d4d_bot_queue set status='cancelled', note='moved to Cold - lead status' where lead_id=p_lead_id and status='pending';
    update bot_outbox set status='cancelled', note='moved to Cold' where contact_id=any(ids) and status='pending';
    insert into bot_contacts(contact_id,paused,paused_reason,updated_at)
      select unnest(ids), true, 'D4D cold: no auto-reply', now()
      on conflict (contact_id) do update set paused=true, updated_at=now(),
        paused_reason=case
          when bot_contacts.paused and coalesce(bot_contacts.paused_reason,'') ~* '(opt-?out|dnd|^D4D cold)' then bot_contacts.paused_reason
          when bot_contacts.paused then 'D4D cold: no auto-reply | was: '||coalesce(bot_contacts.paused_reason,'')
          else 'D4D cold: no auto-reply' end;
  else
    update bot_contacts set paused=(paused_reason like '%| was: %'), paused_reason=nullif(split_part(paused_reason,'| was: ',2),''), updated_at=now()
      where contact_id=any(ids) and paused_reason like 'D4D cold%';
  end if;
end $$;
revoke all on function d4d_cold_texts(bigint,text) from public, anon, authenticated;

create or replace function d4d_set_reply_class(p_lead_id bigint, p_category text) returns void
language sql security definer set search_path to 'public' as $$
  select d4d_cold_texts(p_lead_id, p_category);
  delete from d4d_reply_class where lead_id=p_lead_id and p_category='clear';
  insert into d4d_reply_class(lead_id,category,source,reason,reply_at,updated_at)
  select p_lead_id,p_category,'person',null,now(),now() where p_category<>'clear'
  on conflict (lead_id) do update set category=excluded.category, source='person', reason=null, reply_at=now(), updated_at=now();
$$;

-- replies not labelled yet, or newer than the label
create or replace function d4d_replies_to_sort() returns table(lead_id bigint, incoming text, at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select r.lead_id, r.incoming, r.at from d4d_latest_replies() r
  left join d4d_reply_class k on k.lead_id=r.lead_id
  where k.lead_id is null or r.at > k.reply_at
  limit 40;
$$;

revoke all on function d4d_last_out(bigint), d4d_latest_replies(), d4d_board_replies(bigint[]), d4d_set_reply_class(bigint,text), d4d_replies_to_sort() from public, anon, authenticated;
grant execute on function d4d_board_replies(bigint[]), d4d_set_reply_class(bigint,text) to authenticated;
grant execute on function d4d_replies_to_sort() to service_role;

-- Timer: sort new replies every 5 minutes (run AFTER the d4d-reply-sort function is deployed)
select cron.schedule('d4d-reply-sort', '*/5 * * * *', $job$
  select net.http_get('https://jwctfsapxrdzznjaaufo.supabase.co/functions/v1/d4d-reply-sort?secret=' || (select value from app_config where key='bot_webhook_secret'))
$job$);
