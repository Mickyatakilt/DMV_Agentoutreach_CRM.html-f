-- Applied to jwctfsapxrdzznjaaufo as migration crm_need_calls.
create table public.crm_need_calls (
  kind text not null check (kind in ('lead','task','probate')),
  record_id bigint not null,
  call_date date,
  added_by text not null default '',
  created_at timestamptz not null default now(),
  primary key (kind, record_id)
);
alter table public.crm_need_calls enable row level security;
create policy authenticated_all_crm_need_calls on public.crm_need_calls for all to authenticated using (true) with check (true);
