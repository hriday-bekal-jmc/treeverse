-- TreeVerse schema (spec §8). Tables only; security in 0200, write paths in 0300, realtime in 0400.
-- Conventions:
--  * every event-owned row carries event_id; composite FKs (x_id, event_id) make cross-event references impossible.
--  * user-owned rows reference memberships(event_id, user_id) ON DELETE CASCADE, so deleting a membership
--    (privacy deletion) or an auth user removes their event data in one place.
--  * secrets (invites, locked content, answer keys, receipts, audit, rate limits) live in schema `private`,
--    which is not exposed through the Data API.

create schema if not exists private;

-- ───────────────────────── identity ─────────────────────────

create table public.profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 24),
  locale       text not null default 'en' check (locale in ('en', 'ja')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ───────────────────────── events ─────────────────────────

create table public.events (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,47}$'),
  title_i18n      jsonb not null check (jsonb_typeof(title_i18n) = 'object' and title_i18n ? 'en'),
  timezone        text not null default 'Asia/Tokyo',
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  -- 'paused' = admin pause: reads + privacy deletion allowed, new writes refused (spec §13)
  status          text not null default 'draft' check (status in ('draft', 'live', 'paused', 'archived')),
  active_model_id uuid,
  settings        jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  revision        integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.memberships (
  event_id           uuid not null references public.events (id) on delete restrict,
  user_id            uuid not null references auth.users (id) on delete cascade,
  role               text not null default 'member' check (role in ('member', 'moderator', 'admin')),
  status             text not null default 'active' check (status in ('active', 'suspended')),
  public_alias       text not null check (char_length(btrim(public_alias)) between 2 and 24),
  leaderboard_opt_in boolean not null default false,
  joined_at          timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id, event_id, status);

create table private.invites (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events (id) on delete restrict,
  token_hash bytea not null unique, -- sha256 of the raw token; raw token is never stored
  expires_at timestamptz,
  max_uses   integer check (max_uses > 0),
  uses       integer not null default 0,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);

-- ───────────────────────── tree assets ─────────────────────────

create table public.tree_models (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete restrict,
  version     text not null check (version ~ '^[A-Za-z0-9._-]{1,40}$'),
  low_path    text,
  high_path   text,
  poster_path text,
  proxy_path  text,
  checksum    text,
  bounds      jsonb,
  -- 'procedural' = built-in demo tree, no stored assets
  status      text not null default 'uploaded' check (status in ('uploaded', 'validated', 'published', 'retired')),
  is_procedural boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (event_id, version),
  unique (id, event_id)
);

alter table public.events
  add constraint events_active_model_fk
  foreign key (active_model_id, id) references public.tree_models (id, event_id)
  deferrable initially deferred;

create table public.anchors (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null,
  model_id   uuid not null,
  key        text not null check (key ~ '^[a-z0-9_-]{1,24}$'),
  position   double precision[] not null check (array_length(position, 1) = 3),
  normal     double precision[] not null check (array_length(normal, 1) = 3),
  size_class text not null check (size_class in ('sm', 'md', 'lg')),
  region     text not null check (region in ('front', 'right', 'back', 'left')),
  band       text not null check (band in ('low', 'mid', 'high')),
  enabled    boolean not null default true,
  -- capacity is always 1 (spec): enforced by ornaments_one_per_anchor
  foreign key (model_id, event_id) references public.tree_models (id, event_id) on delete cascade,
  unique (model_id, key),
  unique (id, model_id, event_id)
);

create table public.ornament_catalog (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events (id) on delete restrict,
  key           text not null check (key ~ '^[a-z0-9_-]{1,40}$'),
  geometry_key  text not null,
  label_i18n    jsonb not null check (label_i18n ? 'en'),
  color_options text[] not null check (cardinality(color_options) between 1 and 12),
  size_class    text not null default 'md' check (size_class in ('sm', 'md', 'lg')),
  unlock_type   text not null default 'starter' check (unlock_type in ('starter', 'earned', 'admin')),
  enabled       boolean not null default true,
  unique (event_id, key),
  unique (id, event_id)
);

create table public.ornament_entitlements (
  event_id   uuid not null,
  user_id    uuid not null,
  catalog_id uuid not null,
  source_key text not null,
  granted_at timestamptz not null default now(),
  primary key (event_id, user_id, catalog_id, source_key),
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade,
  foreign key (catalog_id, event_id) references public.ornament_catalog (id, event_id) on delete cascade
);

-- ───────────────────────── shared tree ─────────────────────────

create table public.ornaments (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null,
  model_id   uuid not null,
  anchor_id  uuid,                -- null when 'unplaced' after a model migration
  catalog_id uuid not null,
  user_id    uuid not null,
  color      text not null,
  status     text not null default 'active' check (status in ('active', 'removed', 'hidden', 'unplaced')),
  revision   integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'active' or anchor_id is not null),
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade,
  foreign key (anchor_id, model_id, event_id) references public.anchors (id, model_id, event_id),
  foreign key (catalog_id, event_id) references public.ornament_catalog (id, event_id),
  unique (id, event_id)
);
create unique index ornaments_one_per_anchor on public.ornaments (model_id, anchor_id) where status = 'active';
create index ornaments_event_idx on public.ornaments (event_id, status, model_id);
create index ornaments_user_idx on public.ornaments (event_id, user_id);

create table public.wishes (
  id                uuid primary key default gen_random_uuid(),
  event_id          uuid not null,
  ornament_id       uuid unique,
  user_id           uuid not null,
  -- API enforces 240 grapheme clusters; DB caps code points (an emoji grapheme can be several)
  body              text not null check (char_length(btrim(body)) between 1 and 600),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'removed')),
  revision          integer not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  moderated_at      timestamptz,
  moderated_by      uuid references auth.users (id) on delete set null,
  moderation_reason text check (char_length(moderation_reason) <= 300),
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade,
  foreign key (ornament_id, event_id) references public.ornaments (id, event_id) on delete cascade,
  unique (id, event_id)
);
create index wishes_feed_idx on public.wishes (event_id, status, created_at desc, id);
create index wishes_user_idx on public.wishes (event_id, user_id);

create table public.reactions (
  event_id   uuid not null,
  wish_id    uuid not null,
  user_id    uuid not null,
  type       text not null check (type in ('heart', 'star', 'snowflake')),
  created_at timestamptz not null default now(),
  primary key (wish_id, user_id, type),
  foreign key (wish_id, event_id) references public.wishes (id, event_id) on delete cascade,
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade
);

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null,
  wish_id     uuid not null,
  reporter_id uuid not null,
  reason      text not null check (reason in ('spam', 'offensive', 'personal_info', 'other')),
  note        text check (char_length(note) <= 500),
  status      text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (wish_id, reporter_id),
  foreign key (wish_id, event_id) references public.wishes (id, event_id) on delete cascade,
  foreign key (event_id, reporter_id) references public.memberships (event_id, user_id) on delete cascade
);
create index reports_queue_idx on public.reports (event_id, status, created_at);

-- ───────────────────────── advent + challenges ─────────────────────────

create table public.advent_days (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references public.events (id) on delete restrict,
  day_no          integer not null check (day_no between 1 and 25),
  unlock_at       timestamptz not null,
  close_at        timestamptz,
  type            text not null check (type in ('reveal', 'quiz', 'riddle', 'hunt', 'cosmetic', 'game', 'story', 'finale')),
  teaser_i18n     jsonb not null default '{}',      -- public, safe before unlock
  content_version integer not null default 1,
  enabled         boolean not null default true,
  unique (event_id, day_no),
  unique (id, event_id),
  check (close_at is null or close_at > unlock_at)
);

create table private.advent_content (
  day_id        uuid not null references public.advent_days (id) on delete cascade,
  version       integer not null,
  content_i18n  jsonb not null default '{}',
  payload       jsonb not null default '{}',
  reward_config jsonb not null default '{}',  -- {"points":10,"collectible":"clue_1","catalog":"key"}
  primary key (day_id, version)
);

create table public.day_claims (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null,
  day_id          uuid not null,
  user_id         uuid not null,
  content_version integer not null,
  opened_at       timestamptz not null default now(),
  unique (event_id, day_id, user_id),
  foreign key (day_id, event_id) references public.advent_days (id, event_id),
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade
);
create index day_claims_user_idx on public.day_claims (event_id, user_id);

create table public.challenges (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events (id) on delete restrict,
  day_id           uuid,
  type             text not null check (type in ('quiz', 'riddle', 'hunt', 'deduction')),
  public_config    jsonb not null default '{}',   -- question + opaque option ids, never the answer
  unlock_at        timestamptz not null,
  close_at         timestamptz,
  max_attempts     integer not null default 3 check (max_attempts between 1 and 20),
  cooldown_seconds integer not null default 0 check (cooldown_seconds >= 0),
  reward_points    integer not null default 0 check (reward_points between 0 and 1000),
  reward_collectible text,
  version          integer not null default 1,
  foreign key (day_id, event_id) references public.advent_days (id, event_id),
  unique (id, event_id)
);

create table private.challenge_secrets (
  challenge_id      uuid primary key references public.challenges (id) on delete cascade,
  answer_config     jsonb not null,   -- {"choice":"opt_b"} | {"hotspots":["h1","h2"]}
  validation_config jsonb not null default '{}'
);

create table public.challenge_attempts (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null,
  challenge_id    uuid not null,
  user_id         uuid not null,
  idempotency_key uuid not null,
  attempt_no      integer not null,
  answer          jsonb not null check (pg_column_size(answer) <= 2000), -- own-only via RLS; deduction is scored at reveal
  result          text not null check (result in ('correct', 'incorrect', 'submitted')),
  submitted_at    timestamptz not null default now(),
  unique (challenge_id, user_id, idempotency_key),
  unique (challenge_id, user_id, attempt_no),
  foreign key (challenge_id, event_id) references public.challenges (id, event_id),
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade
);
create index challenge_attempts_idx on public.challenge_attempts (challenge_id, user_id, submitted_at);

create table public.challenge_completions (
  event_id     uuid not null,
  challenge_id uuid not null,
  user_id      uuid not null,
  attempt_id   uuid not null references public.challenge_attempts (id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (event_id, challenge_id, user_id),
  foreign key (challenge_id, event_id) references public.challenges (id, event_id),
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade
);

-- ───────────────────────── rewards ─────────────────────────

create table public.point_ledger (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null,
  user_id     uuid not null,
  award_key   text not null,     -- deterministic: 'day:3:open', 'challenge:<id>', 'first_wish'
  delta       integer not null check (delta between -1000 and 1000),
  source_type text not null,
  source_id   uuid,
  created_at  timestamptz not null default now(),
  unique (event_id, user_id, award_key),
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade
);
create index point_ledger_user_idx on public.point_ledger (event_id, user_id);

create table public.collectibles (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events (id) on delete restrict,
  key           text not null check (key ~ '^[a-z0-9_-]{1,40}$'),
  type          text not null check (type in ('clue', 'badge', 'cosmetic')),
  metadata_i18n jsonb not null default '{}',
  asset_path    text,
  unique (event_id, key),
  unique (id, event_id)
);

create table public.user_collectibles (
  event_id       uuid not null,
  user_id        uuid not null,
  collectible_id uuid not null,
  earned_at      timestamptz not null default now(),
  primary key (event_id, user_id, collectible_id),
  foreign key (collectible_id, event_id) references public.collectibles (id, event_id) on delete cascade,
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade
);

-- ───────────────────────── private ops ─────────────────────────

create table private.mutation_receipts (
  event_id     uuid not null,
  user_id      uuid not null,
  operation    text not null,
  key          uuid not null,
  payload_hash bytea not null,
  result       jsonb not null,
  created_at   timestamptz not null default now(),
  primary key (event_id, user_id, operation, key),
  foreign key (event_id, user_id) references public.memberships (event_id, user_id) on delete cascade
);

create table private.audit_log (
  id                bigint generated always as identity primary key,
  event_id          uuid,
  actor_id          uuid,
  action            text not null,
  target_type       text,
  target_id         text,
  redacted_metadata jsonb not null default '{}',
  created_at        timestamptz not null default now()
);
create index audit_log_event_idx on private.audit_log (event_id, created_at);

-- durable fixed-window rate limiter (function memory is not shared across Vercel instances)
create table private.rate_limits (
  user_id      uuid not null,
  bucket       text not null,
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (user_id, bucket, window_start)
);
