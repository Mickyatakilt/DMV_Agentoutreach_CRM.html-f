-- Lets signed-in team members (not recipients, not disabled) READ the FB text queue for FB Messages > Sent.
-- Read only: no insert/update/delete policy is added. Applied Dec 28 2026.
create policy fb_bot_queue_team_read on public.fb_bot_queue for select to authenticated
  using (exists (select 1 from public.app_users u where u.id = auth.uid() and not coalesce(u.disabled,false) and u.role is distinct from 'recipient'));

-- Same for the text bot's replies, only the ones to people the FB scrape texted.
create policy bot_outbox_team_read_fb on public.bot_outbox for select to authenticated
  using (status = 'sent'
    and exists (select 1 from public.app_users u where u.id = auth.uid() and not coalesce(u.disabled,false) and u.role is distinct from 'recipient')
    and contact_id in (select q.contact_id from public.fb_bot_queue q where q.status = 'sent' and q.contact_id is not null));

-- Delete from the Sent list = hide. Send records are never removed (they stop the same person being texted again).
create table public.fb_sent_hidden (
  id bigint generated always as identity primary key,
  key text not null,
  hidden_by text,
  hidden_at timestamptz not null default now()
);
alter table public.fb_sent_hidden enable row level security;
create policy fb_sent_hidden_team_read on public.fb_sent_hidden for select to authenticated
  using (exists (select 1 from public.app_users u where u.id = auth.uid() and not coalesce(u.disabled,false) and u.role is distinct from 'recipient'));
create policy fb_sent_hidden_team_add on public.fb_sent_hidden for insert to authenticated
  with check (exists (select 1 from public.app_users u where u.id = auth.uid() and not coalesce(u.disabled,false) and u.role is distinct from 'recipient'));
grant select, insert on public.fb_sent_hidden to authenticated;
