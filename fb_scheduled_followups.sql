-- FB Messages > Sent messages > Scheduled. Read only: lists what the Facebook bots have lined up.
-- The Marketplace rules mirror mp_followup_tick and the DMV rules mirror the dmv-followup function;
-- if either bot's rules change, change this too.
-- Earliest moment at or after t that falls inside a New York sending window.
create or replace function public.fb_ny_window(t timestamptz, opens time) returns timestamptz
language sql stable as $w$
  select (case when n::time < opens then n::date + opens when n::time >= time '19:00' then n::date + 1 + opens else n end) at time zone 'America/New_York'
    from (select greatest(t, now()) at time zone 'America/New_York' as n) x
$w$;

create or replace function public.fb_scheduled_followups()
returns table(key text, src text, region text, due_at timestamptz, name text, phone text, listing_id text,
              title text, location text, url text, thread_url text, what text, message text, held text)
language plpgsql stable security definer set search_path to 'public','pg_temp' as $f$
declare s public.mp_settings; a public.dmv_autotext; mphold text := ''; mpstop text := ''; dmvhold text := ''; bothold text := '';
begin
  if not exists (select 1 from app_users u where u.id = auth.uid() and not coalesce(u.disabled,false) and u.role is distinct from 'recipient') then
    raise exception 'No active account';
  end if;
  select * into s from mp_settings where id = 1;
  select * into a from dmv_autotext where id = 1;
  mphold := case
    when coalesce(s.paused,false) then 'Marketplace messages are paused'
    when coalesce(s.reply_mode,'draft') = 'off' then 'Marketplace replies are off'
    else '' end;
  -- the safety stop only stops new follow-ups being written, not replies already approved
  mpstop := case when mphold <> '' then mphold
    when exists (select 1 from bot_alerts b where b.kind='mp_safety_stop' and b.created_at > now() - interval '12 hours') then 'Marketplace safety stop'
    when not coalesce(s.followup_auto_send,false) then 'Auto-send is off, it will wait for your OK'
    else '' end;
  bothold := case
    when exists (select 1 from app_config c where c.key='bot_enabled' and c.value='off') then 'The text bot is switched off'
    when coalesce((select c.value from app_config c where c.key='bot_mode'),'dry') <> 'live' then 'The text bot is in test mode'
    else '' end;
  dmvhold := case
    when not coalesce(a.enabled,false) then 'DMV auto-text is off'
    when exists (select 1 from app_config c where c.key='fb_bot_enabled' and c.value='off') then 'The text bot is switched off'
    else bothold end;

  -- 1) texts already in the send line
  return query
  select 'q:'||q.id, 'scrape'::text, coalesce(f.region,''), fb_ny_window(q.send_at, time '09:30'), q.name, q.phone, null::text, null::text, null::text, null::text, null::text,
         'First text, waiting to send'::text, q.message,
         case when exists (select 1 from app_config c where c.key='fb_bot_enabled' and c.value='off') then 'The text bot is switched off' else bothold end
    from fb_bot_queue q left join fb_scrape_files f on f.id = q.file_id
   where q.status in ('pending','ready','sending');

  -- 2) bot texts lined up for people the scrape texted
  return query
  select 'b:'||o.id, 'scrape'::text, coalesce(f.region,''), o.send_at, o.name, o.phone, null, null, null, null, null,
         'Bot text, waiting to send'::text, o.message,
         case when bothold <> '' then bothold when exists (select 1 from bot_contacts c where c.contact_id=o.contact_id and c.paused) then 'This contact is paused' else '' end
    from bot_outbox o
    join lateral (select q.file_id from fb_bot_queue q where q.contact_id = o.contact_id and q.status='sent' order by q.id desc limit 1) q on true
    left join fb_scrape_files f on f.id = q.file_id
   where o.status = 'pending';

  -- 3) "what day and time" follow-up to people the scrape texted
  return query
  select 'bf:'||b.id, 'scrape'::text, coalesce(f.region,''), fb_ny_window(b.due_at, time '09:30'), b.name, b.phone, null, null, null, null, null,
         '24 hour follow-up'::text, 'Hi, just checking to see if there is a good day/time to get on a quick call.'::text, bothold
    from bot_followups b
    join lateral (select q.file_id from fb_bot_queue q where q.contact_id = b.contact_id and q.status='sent' order by q.id desc limit 1) q on true
    left join fb_scrape_files f on f.id = q.file_id
   where b.status = 'pending' and b.due_at >= now() - interval '3 days'
     and not exists (select 1 from bot_contacts c where c.contact_id=b.contact_id and c.paused)
     and not exists (select 1 from bot_replies r where r.contact_id=b.contact_id and r.created_at > b.due_at - interval '24 hours' and coalesce(r.incoming,'') <> '');

  -- 4) DMV 48 hour follow-up, sent in the 10am New York hour, Monday to Saturday
  return query
  select 'dmv:'||p.phone, 'scrape'::text, 'dmv'::text, slot.at, p.name, p.phone, null, null, null, null, null,
         '48 hour follow-up'::text,
         a.followups[(right(p.phone,4)::int % cardinality(a.followups)) + 1], dmvhold
    from dmv_people p
    join lateral (
      select (d::date + time '10:00') at time zone 'America/New_York' as at
        from generate_series((now() at time zone 'America/New_York')::date, (now() at time zone 'America/New_York')::date + 8, interval '1 day') d
       where extract(dow from d) <> 0
         and ((d::date + time '11:00') at time zone 'America/New_York') > greatest(p.last_texted_at + interval '47 hours', now())
       order by d limit 1) slot on true
   where p.contact_id is not null and p.replied_at is null and p.stop_reason is null and p.followup_sent_at is null
     and slot.at <= p.last_texted_at + interval '10 days'
     and not exists (select 1 from blocked_phones k where k.phone = p.phone);

  -- 4b) DMV repeat: a number that shows up again 15+ days after our last text
  return query
  select 'dmvr:'||p.phone, 'scrape'::text, 'dmv'::text,
         fb_ny_window(now(), time '10:00'), p.name, p.phone, null, null, null, null, null,
         'Repeat first text, sent in the 10am New York hour'::text,
         a.messages[((right(p.phone,4)::int + 1) % cardinality(a.messages)) + 1], dmvhold
    from dmv_people p
   where p.contact_id is not null and p.replied_at is null and p.stop_reason is null
     and p.last_texted_at <= now() - interval '15 days' and p.last_seen >= now() - interval '7 days'
     and p.last_seen >= p.last_texted_at + interval '15 days'
     and not exists (select 1 from blocked_phones k where k.phone = p.phone);

  -- 4c) DMV first texts not in the send line yet (same tests as dmv_autotext_run, so many a day)
  return query
  select 'dmvn:'||u.phone, 'scrape'::text, 'dmv'::text,
         ((day.d + time '10:00') at time zone 'America/New_York'), u.name, u.phone, null, null, null, null, null,
         'First text, not in the send line yet'::text, null::text, dmvhold
    from (select p.phone, p.name, row_number() over (order by p.first_seen, p.phone) n
            from dmv_people p
           where p.last_texted_at is null and p.replied_at is null and p.stop_reason is null and p.file_id is not null and p.phone ~ '^[2-9]'
             and not exists (select 1 from blocked_phones b where b.phone = p.phone)
             and not exists (select 1 from fb_bot_queue q where q.phone = p.phone)
             and not exists (select 1 from d4d_bot_queue q where q.phone = p.phone and q.status in ('pending','sending','sent','failed'))
             and not exists (select 1 from bot_contacts c where c.phone = '+1' || p.phone)
             and not exists (select 1 from bot_outbox o where o.phone = '+1' || p.phone)) u
    join lateral (
      select x.d from (
        select g::date d, row_number() over (order by g) i
          from generate_series((now() at time zone 'America/New_York')::date, (now() at time zone 'America/New_York')::date + 120, interval '1 day') g
         where extract(dow from g) <> 0
           and (g::date > (now() at time zone 'America/New_York')::date
                or (extract(hour from now() at time zone 'America/New_York') < 11 and a.last_run is distinct from g::date))) x
       where x.i = (u.n - 1) / greatest(a.daily_cap,1) + 1) day on true;

  -- 4d) Marketplace first messages waiting for the Mac
  return query
  select 'o:'||o.id, 'mp'::text, ''::text, o.created_at, l.seller_name, null::text, l.listing_id, l.title, l.location, l.url, l.thread_url,
         'First message, waiting to send'::text, o.body, mphold
    from mp_outbox o join mp_listings l on l.listing_id = o.listing_id
   where o.status in ('pending','sending');

  -- 5) Marketplace replies / follow-ups written and not sent yet
  return query
  select 'd:'||d.id, 'mp'::text, ''::text, d.created_at, l.seller_name, null::text, l.listing_id, l.title, l.location, l.url, l.thread_url,
         (case when d.status='draft' then 'Waiting for your OK' else 'Waiting to send' end)::text, d.draft,
         case when d.status='draft' then 'Waiting for your OK' else mphold end
    from mp_reply_drafts d join mp_listings l on l.listing_id = d.listing_id
   where d.status in ('approved','sending') or (d.status='draft' and d.engine='followup');

  -- 6) Marketplace follow-ups not written yet (same tests as mp_followup_tick)
  if coalesce(s.followup_on,true) then
    return query
    with c as (
      select l.listing_id lid, l.seller_name sn, l.title t, l.location loc, l.url u, l.thread_url tu, l.seller_type st,
             o.direction dir, o.seen_at lastout, i.lastin,
             (select count(*) from mp_reply_drafts d where d.listing_id=l.listing_id and d.last_in_id < 0 and d.created_at > coalesce(i.lastin, now() - interval '100 days')) cnt
        from mp_listings l
        join lateral (select m.direction, m.seen_at from mp_messages m where m.listing_id=l.listing_id order by m.id desc limit 1) o on true
        join lateral (select max(m.seen_at) lastin from mp_messages m where m.listing_id=l.listing_id and m.direction='in') i on i.lastin is not null
       where l.status='contacted' and l.seller_type in ('Wholesaler','Seller','Agent')
    ), e as (
      select c.*, (c.lastout + case when c.cnt = 0 then interval '2 days' else interval '3 days' end) raw
        from c
       where c.dir = 'out' and c.cnt < case when c.st='Agent' then 1 else 2 end
         and not mp_chat_taken_over(c.lid)
         and not exists (select 1 from mp_reply_drafts d where d.listing_id=c.lid and d.status in ('draft','approved','sending'))
    ), n as (
      select e.*, (greatest(e.raw, now()) at time zone 'America/New_York') ny from e
    )
    select 'mpf:'||n.lid, 'mp'::text, ''::text,
           (case when extract(hour from n.ny) < 9 then n.ny::date + time '09:00'
                 when extract(hour from n.ny) >= 19 then n.ny::date + 1 + time '09:00'
                 else n.ny end) at time zone 'America/New_York',
           n.sn, null::text, n.lid, n.t, n.loc, n.u, n.tu,
           ('Follow-up '||(n.cnt+1)||' of '||case when n.st='Agent' then 1 else 2 end||' ('||n.st||')')::text,
           null::text, mpstop
      from n;
  end if;
end $f$;
revoke all on function public.fb_scheduled_followups() from public, anon;
grant execute on function public.fb_scheduled_followups() to authenticated;
revoke all on function public.fb_ny_window(timestamptz, time) from public, anon;
grant execute on function public.fb_ny_window(timestamptz, time) to authenticated;
