-- Saved progress of the "who did not open this email" check. Only the deal-email function reads it.
create table if not exists public.crm_deal_opens (
  property_id bigint primary key references public.crm_properties(id) on delete cascade,
  send_key text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.crm_deal_opens enable row level security;
