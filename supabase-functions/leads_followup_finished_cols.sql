-- "Follow-Ups Done" tab for OUR follow-ups (Dec 4 2026). Additive: 3 text columns on leads, default ''.
-- MUST be applied BEFORE the matching CRM page is deployed (the page now sends these columns on every lead save).
alter table public.leads
  add column if not exists fu_finished_at text not null default '',
  add column if not exists fu_finished_date text not null default '',
  add column if not exists fu_finished_by text not null default '';
