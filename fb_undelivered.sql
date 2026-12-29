-- "Not delivered" number on FB Messages: scrape texts from the last 7 days whose latest try did not arrive.
create table public.fb_undelivered_seen (
  message_id text not null,
  user_id uuid not null default auth.uid(),
  seen_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.fb_undelivered_seen enable row level security;
create policy fb_undelivered_seen_own on public.fb_undelivered_seen for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.fb_undelivered_seen from anon, authenticated;
grant select, insert on public.fb_undelivered_seen to authenticated;

create or replace function public.fb_undelivered()
returns table(message_id text, contact_id text, failed_at timestamptz, name text, phone text, region text, seen boolean)
language sql stable security definer set search_path = public as $$
  with fb as (
    select distinct on (q.contact_id) q.contact_id, q.name, q.phone, f.region
    from fb_bot_queue q left join fb_scrape_files f on f.id = q.file_id
    where q.status = 'sent' and q.contact_id is not null
    order by q.contact_id, q.sent_at desc
  )
  select m.id, fb.contact_id, m.date_added, fb.name, fb.phone, fb.region,
         exists(select 1 from fb_undelivered_seen s where s.message_id = m.id and s.user_id = auth.uid())
  from fb
  join lateral (
    select g.id, g.status, g.date_added from ghl_messages g
    where g.contact_id = fb.contact_id and g.direction = 'outbound' and g.msg_type = 'SMS'
    order by g.date_added desc limit 1
  ) m on m.status in ('failed','undelivered')
  where m.date_added > now() - interval '7 days'
    and not exists(select 1 from ghl_messages r where r.contact_id = fb.contact_id and r.direction = 'inbound' and r.date_added > m.date_added)
    and exists(select 1 from app_users u where u.id = auth.uid() and not coalesce(u.disabled,false) and u.role is distinct from 'recipient')
  order by m.date_added desc
$$;
revoke all on function public.fb_undelivered() from public, anon;
grant execute on function public.fb_undelivered() to authenticated;
