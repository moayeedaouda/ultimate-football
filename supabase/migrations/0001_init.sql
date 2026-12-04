-- Ultimate Football – databasschema (Supabase/PostgreSQL)
--
-- Två delar:
--  1) Användardata (favoriter, notisinställningar, enheter) – skyddas med Row Level Security.
--  2) Fotbollsdata-cache/historik (tävlingar, lag, spelare, matcher, händelser) – normaliserad
--     modell som speglar @ufa/core-typerna; skrivs endast av servern (service role).

create extension if not exists pg_trgm;

-- ============ 1. Användardata ============

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  language text not null default 'sv' check (language in ('sv', 'en')),
  theme text not null default 'system' check (theme in ('system', 'dark', 'light')),
  home_layout jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.follows (
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null check (entity_type in ('team', 'player', 'competition')),
  entity_id text not null,          -- prefixat leverantörs-id, t.ex. 'af:375'
  entity_name text not null,
  entity_image text,
  created_at timestamptz not null default now(),
  primary key (user_id, entity_type, entity_id)
);

create table if not exists public.recent_searches (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  query text not null check (length(query) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists recent_searches_user_idx on public.recent_searches (user_id, created_at desc);

-- Enheter för push. id är ett anonymt, slumpat enhets-id; user_id är valfritt (inloggning ej krav).
create table if not exists public.devices (
  id text primary key check (id ~ '^[a-zA-Z0-9-]{8,64}$'),
  user_id uuid references auth.users(id) on delete cascade,
  push_token text not null,
  platform text not null check (platform in ('ios', 'android', 'web')),
  prefs jsonb not null,
  updated_at timestamptz not null default now()
);
create unique index if not exists devices_token_idx on public.devices (push_token);

alter table public.profiles enable row level security;
alter table public.follows enable row level security;
alter table public.recent_searches enable row level security;
alter table public.devices enable row level security;

create policy "own profile" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "own follows" on public.follows for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own searches" on public.recent_searches for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own devices" on public.devices for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Användaren kan radera all sin sparade information i ett anrop.
create or replace function public.delete_my_data() returns void
language sql security invoker as $$
  delete from public.follows where user_id = auth.uid();
  delete from public.recent_searches where user_id = auth.uid();
  delete from public.devices where user_id = auth.uid();
  delete from public.profiles where id = auth.uid();
$$;

-- ============ 2. Fotbollsdata (servern skriver, alla får läsa) ============

create table if not exists public.competitions (
  id text primary key,
  name text not null,
  country text,
  type text not null check (type in ('league', 'cup', 'international')),
  provider_ids jsonb not null default '{}'::jsonb,
  women boolean not null default false,
  youth boolean not null default false
);

create table if not exists public.teams (
  id text primary key,              -- prefixat leverantörs-id
  name text not null,
  short_name text,
  logo text,
  country text,
  founded int,
  venue jsonb,
  source text not null,
  updated_at timestamptz not null default now()
);
create index if not exists teams_name_trgm on public.teams using gin (name gin_trgm_ops);

create table if not exists public.players (
  id text primary key,
  name text not null,
  birth_date date,
  nationality text,
  position text check (position in ('GK', 'DF', 'MF', 'FW')),
  height_cm int,
  foot text,
  photo text,                       -- endast licensierade bilder från leverantören
  team_id text references public.teams(id),
  source text not null,
  updated_at timestamptz not null default now()
);
create index if not exists players_name_trgm on public.players using gin (name gin_trgm_ops);

create table if not exists public.fixtures (
  id text primary key,
  competition_id text not null,
  season text not null,
  round text,
  kickoff timestamptz not null,
  time_known boolean not null default true,
  status text not null,
  minute int,
  home_team_id text not null,
  away_team_id text not null,
  home_score int,
  away_score int,
  halftime jsonb,
  penalties jsonb,
  venue text,
  referee text,
  source text not null,
  fetched_at timestamptz not null default now()
);
create index if not exists fixtures_comp_season_idx on public.fixtures (competition_id, season, kickoff);
create index if not exists fixtures_kickoff_idx on public.fixtures (kickoff);
create index if not exists fixtures_home_idx on public.fixtures (home_team_id, kickoff desc);
create index if not exists fixtures_away_idx on public.fixtures (away_team_id, kickoff desc);

create table if not exists public.match_events (
  id text primary key,
  fixture_id text not null references public.fixtures(id) on delete cascade,
  minute int not null,
  extra_minute int,
  type text not null,
  team_id text not null,
  player_id text,
  player_name text,
  related_id text,
  related_name text,
  detail text
);
create index if not exists match_events_fixture_idx on public.match_events (fixture_id, minute);

create table if not exists public.match_stats (
  fixture_id text primary key references public.fixtures(id) on delete cascade,
  home jsonb not null,
  away jsonb not null,
  source text not null
);

create table if not exists public.player_season_stats (
  player_id text not null,
  competition_id text not null,
  season text not null,
  team_id text,
  stats jsonb not null,
  source text not null,
  updated_at timestamptz not null default now(),
  primary key (player_id, competition_id, season)
);

-- Prognosmodellens valideringsresultat (för transparens och uppföljning över tid).
create table if not exists public.model_validations (
  id bigint generated always as identity primary key,
  competition_id text not null,
  run_at timestamptz not null default now(),
  matches int not null,
  model_rps double precision not null,
  baseline_rps double precision not null,
  model_log_loss double precision not null,
  validated boolean not null,
  details jsonb not null
);

do $$
declare t text;
begin
  foreach t in array array['competitions','teams','players','fixtures','match_events','match_stats','player_season_stats','model_validations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('create policy "public read" on public.%I for select using (true)', t);
  end loop;
end $$;

-- Realtid för liveuppdateringar (klienter kan prenumerera på fixtures/match_events).
alter publication supabase_realtime add table public.fixtures, public.match_events;
