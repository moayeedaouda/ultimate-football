-- Fansens röster ("Vem vinner?"). En röst per anonym enhet och match; kan ändras fram till avspark
-- (kontrolleras av servern). Inga personuppgifter: device_id är appens slumpade id. Raderas via
-- DELETE /devices/:id ("Radera mina data") även om enheten aldrig registrerat push.
create table if not exists public.match_votes (
  fixture_id text not null,
  device_id text not null check (device_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  choice text not null check (choice in ('home', 'draw', 'away')),
  updated_at timestamptz not null default now(),
  primary key (fixture_id, device_id)
);

alter table public.match_votes enable row level security;
-- Inga policies för anon/authenticated: endast servern (service role) läser och skriver.

create or replace view public.match_vote_totals as
  select fixture_id, choice, count(*)::int as votes
  from public.match_votes
  group by fixture_id, choice;
