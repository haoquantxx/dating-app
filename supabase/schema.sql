-- MutualGrid (Dating App) — Supabase PostgreSQL Schema with strict Row Level Security
-- Enforce mutual visibility, free likes, gated message requests, permanent blocks, and subscriptions.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  age int not null check (age >= 18 and age <= 99),
  city text not null default '',
  body_type text not null default 'average',
  bio text not null default '',
  looking_for text[] not null default array['Dating'],
  prefs jsonb not null default '{"minAge":21,"maxAge":38,"maxDistanceKm":25,"lookingFor":["Dating"],"bodyTypes":[]}'::jsonb,
  music_tracks text[] not null default '{}',
  vibe_tags text[] not null default '{}',
  vibe_matching_enabled boolean not null default true,
  opt_in_tags text[] not null default '{}',
  quiet_mode boolean not null default false,
  available_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text,
  status text not null default 'inactive',
  updated_at timestamptz not null default now()
);

create table if not exists public.user_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id)
);

create table if not exists public.likes (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references auth.users(id) on delete cascade,
  to_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (from_user_id, to_user_id)
);

create table if not exists public.message_requests (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references auth.users(id) on delete cascade,
  to_user_id uuid not null references auth.users(id) on delete cascade,
  opener_message text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.message_requests(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.moderation_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  job_type text not null,
  status text not null default 'queued',
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bug_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  title text not null,
  description text not null,
  page text not null default '/dashboard.html',
  created_at timestamptz not null default now()
);

-- Enable AND Force Row Level Security on every table
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.subscriptions enable row level security;
alter table public.subscriptions force row level security;
alter table public.user_blocks enable row level security;
alter table public.user_blocks force row level security;
alter table public.likes enable row level security;
alter table public.likes force row level security;
alter table public.message_requests enable row level security;
alter table public.message_requests force row level security;
alter table public.messages enable row level security;
alter table public.messages force row level security;
alter table public.moderation_jobs enable row level security;
alter table public.moderation_jobs force row level security;
alter table public.bug_reports enable row level security;
alter table public.bug_reports force row level security;

-- Policies
create policy "profiles_own_manage" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "subscriptions_own_read" on public.subscriptions
  for select using (auth.uid() = user_id);

create policy "user_blocks_own_manage" on public.user_blocks
  for all using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);

create policy "likes_participants_read" on public.likes
  for select using (auth.uid() = from_user_id or auth.uid() = to_user_id);

create policy "likes_sender_insert" on public.likes
  for insert with check (auth.uid() = from_user_id);

create policy "message_requests_participants" on public.message_requests
  for all using (auth.uid() = from_user_id or auth.uid() = to_user_id)
  with check (auth.uid() = from_user_id or auth.uid() = to_user_id);

create policy "messages_participants_read" on public.messages
  for select using (auth.uid() = sender_id or auth.uid() = recipient_id);

create policy "messages_sender_insert" on public.messages
  for insert with check (auth.uid() = sender_id);

create policy "moderation_jobs_own_read" on public.moderation_jobs
  for select using (auth.uid() = user_id);

create policy "bug_reports_insert" on public.bug_reports
  for insert with check (auth.uid() = user_id or user_id is null);
