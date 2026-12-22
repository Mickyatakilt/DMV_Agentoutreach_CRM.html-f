alter table public.crm_properties add column if not exists email_fields jsonb not null default '{}'::jsonb;

create table if not exists public.crm_deal_offers (
  id bigint generated always as identity primary key,
  property_id bigint not null references public.crm_properties(id) on delete cascade,
  name text not null, amount text not null, phone text not null default '', email text not null default '',
  message text not null default '', created_at timestamptz not null default now());
alter table public.crm_deal_offers enable row level security;
create policy deal_offers_read on public.crm_deal_offers for select to authenticated using (exists (select 1 from public.app_users u where lower(u.email)=lower(auth.jwt()->>'email') and not coalesce(u.disabled,false) and u.role in ('admin','team')));
create policy deal_offers_delete on public.crm_deal_offers for delete to authenticated using (exists (select 1 from public.app_users u where lower(u.email)=lower(auth.jwt()->>'email') and not coalesce(u.disabled,false) and u.is_owner));
create index if not exists crm_deal_offers_prop on public.crm_deal_offers(property_id, created_at desc);

create table if not exists public.crm_deal_sends (
  id bigint generated always as identity primary key,
  property_id bigint not null references public.crm_properties(id) on delete cascade,
  kind text not null check (kind in ('test','send')),
  campaign_id text not null default '', content_hash text not null,
  recipient_count integer, created_at timestamptz not null default now());
alter table public.crm_deal_sends enable row level security;
create policy deal_sends_read on public.crm_deal_sends for select to authenticated using (exists (select 1 from public.app_users u where lower(u.email)=lower(auth.jwt()->>'email') and not coalesce(u.disabled,false) and u.role in ('admin','team')));
-- one real send per exact email, even on a double click (writes happen only in the deal-email function)
create unique index if not exists crm_deal_sends_once on public.crm_deal_sends(property_id, content_hash) where kind='send';
