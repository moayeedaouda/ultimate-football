-- Ultimate Football – nya funktioner: TV-guide, nyhetscentral, skador, övergångar, egna elvor,
-- utökade favoriter och notistyper. Samma principer som 0001: källa + tidsstämpel på allt.

-- ---------------------------------------------------------------------------
-- TV och streaming
-- ---------------------------------------------------------------------------
create table if not exists public.tv_channels (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('tv', 'streaming')),
  -- Endast verifierat av redaktionen; annars 'unknown'.
  access text not null default 'unknown' check (access in ('free', 'subscription', 'unknown')),
  url text check (url is null or url like 'https://%'),
  logo text,
  updated_at timestamptz not null default now()
);

-- Redaktionellt verifierade sändningar. Källänk är obligatorisk – utan den kan raden inte sparas.
create table if not exists public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  fixture_id text references public.fixtures(id) on delete set null,
  home text not null,
  away text not null,
  kickoff timestamptz not null,
  channel_id text not null references public.tv_channels(id),
  broadcast_start timestamptz,
  studio_start timestamptz,
  commentators text[] not null default '{}',
  presenters text[] not null default '{}',
  experts text[] not null default '{}',
  url text check (url is null or url like 'https://%'),
  source_name text not null,
  source_url text not null check (source_url like 'https://%'),
  verified_at timestamptz not null,
  verified_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists broadcasts_kickoff_idx on public.broadcasts (kickoff);

-- ---------------------------------------------------------------------------
-- Nyhetscentral
-- ---------------------------------------------------------------------------
create table if not exists public.news_sources (
  id text primary key,
  name text not null,
  url text not null check (url like 'https://%'),
  kind text not null check (kind in ('official', 'media', 'agency')),
  -- Licens/tillstånd att visa rubrik, kort utdrag och länk. Bilder bara om allow_images.
  licensed boolean not null default false,
  allow_images boolean not null default false,
  license_note text,
  language text,
  created_at timestamptz not null default now()
);

create table if not exists public.news_items (
  id text primary key,
  source_id text not null references public.news_sources(id) on delete cascade,
  url text not null,
  title text not null,
  -- Max 280 tecken – aldrig hela artikeln.
  summary text check (summary is null or char_length(summary) <= 300),
  image text,
  published_at timestamptz not null,
  updated_at timestamptz,
  status text not null check (status in ('confirmed', 'report', 'rumour')),
  status_reason text,
  categories text[] not null default '{}',
  tags text[] not null default '{}',
  cluster_id text,
  fetched_at timestamptz not null default now()
);
create index if not exists news_items_published_idx on public.news_items (published_at desc);
create index if not exists news_items_tags_idx on public.news_items using gin (tags);
create index if not exists news_items_cluster_idx on public.news_items (cluster_id);

-- ---------------------------------------------------------------------------
-- Skador/tillgänglighet och övergångar
-- ---------------------------------------------------------------------------
create table if not exists public.availability (
  id text primary key,
  player_id text not null,
  player_name text not null,
  team_id text,
  status text not null check (status in ('injured', 'reported', 'doubtful', 'suspended', 'back-training', 'back-squad')),
  type text,
  reason text,
  since timestamptz,
  expected_return date,
  fixture_id text,
  source_name text not null,
  source_kind text not null check (source_kind in ('provider', 'official', 'media', 'derived')),
  source_url text,
  updated_at timestamptz not null default now(),
  -- En rapporterad (media) uppgift får aldrig märkas som bekräftad skada.
  constraint reported_is_media check (status <> 'reported' or source_kind = 'media')
);
create index if not exists availability_team_idx on public.availability (team_id);

create table if not exists public.transfers (
  id text primary key,
  player_id text not null,
  player_name text not null,
  from_team_id text,
  to_team_id text,
  date date,
  type text,
  status text not null check (status in ('confirmed', 'rumour')),
  source_name text not null,
  source_kind text not null check (source_kind in ('provider', 'official', 'media')),
  source_url text,
  fetched_at timestamptz not null default now(),
  constraint rumour_from_media check (status <> 'rumour' or source_kind = 'media')
);
create index if not exists transfers_to_idx on public.transfers (to_team_id, date desc);

alter table public.players add column if not exists birth_place text;
create index if not exists players_birthday_idx on public.players ((extract(month from birth_date)), (extract(day from birth_date)));

-- ---------------------------------------------------------------------------
-- Användardata: egna elvor, utökade favoriter, notistyper
-- ---------------------------------------------------------------------------
create table if not exists public.user_lineups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) <= 80),
  kind text not null check (kind in ('dream', 'league', 'club', 'national', 'season', 'rating', 'week', 'month')),
  formation text not null,
  players jsonb not null default '{}',
  scope jsonb,
  -- Delningslänk: slumpad slug, endast om användaren väljer att dela.
  share_slug text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.follows drop constraint if exists follows_entity_type_check;
alter table public.follows add constraint follows_entity_type_check check (entity_type in ('team', 'player', 'competition', 'country', 'national_team'));

create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  types jsonb not null default '{}',
  overrides jsonb not null default '{}',
  quiet_hours jsonb,
  updated_at timestamptz not null default now()
);

-- RLS
alter table public.tv_channels enable row level security;
alter table public.broadcasts enable row level security;
alter table public.news_sources enable row level security;
alter table public.news_items enable row level security;
alter table public.availability enable row level security;
alter table public.transfers enable row level security;
alter table public.user_lineups enable row level security;
alter table public.notification_settings enable row level security;

create policy "public read tv_channels" on public.tv_channels for select using (true);
create policy "public read broadcasts" on public.broadcasts for select using (true);
create policy "public read licensed sources" on public.news_sources for select using (licensed);
create policy "public read news" on public.news_items for select using (exists (select 1 from public.news_sources s where s.id = source_id and s.licensed));
create policy "public read availability" on public.availability for select using (true);
create policy "public read transfers" on public.transfers for select using (true);
create policy "own lineups" on public.user_lineups for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "shared lineups readable" on public.user_lineups for select using (share_slug is not null);
create policy "own notification settings" on public.notification_settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Radera all egen data inkluderar nu även elvor och notisinställningar.
create or replace function public.delete_my_data() returns void
language sql security invoker as $$
  delete from public.follows where user_id = auth.uid();
  delete from public.recent_searches where user_id = auth.uid();
  delete from public.devices where user_id = auth.uid();
  delete from public.user_lineups where user_id = auth.uid();
  delete from public.notification_settings where user_id = auth.uid();
  delete from public.profiles where id = auth.uid();
$$;
