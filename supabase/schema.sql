-- Intense Gaming — Idempotent Supabase PostgreSQL Schema
-- Run this script once in your Supabase Dashboard -> SQL Editor.

create extension if not exists "pgcrypto";

-- 1. PROFILES
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  username text unique not null,
  role text not null default 'reader',
  status text not null default 'active',
  exp integer not null default 50,
  level integer not null default 1,
  badges jsonb not null default '["First Blood"]'::jsonb,
  avatar_url text,
  bio text,
  last_login_date date,
  login_streak integer not null default 0,
  articles_read integer not null default 0,
  votes_cast integer not null default 0,
  comments_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists role text not null default 'reader';
alter table public.profiles add column if not exists status text not null default 'active';
alter table public.profiles add column if not exists exp integer not null default 50;
alter table public.profiles add column if not exists level integer not null default 1;
alter table public.profiles add column if not exists badges jsonb not null default '["First Blood"]'::jsonb;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists last_login_date date;
alter table public.profiles add column if not exists login_streak integer not null default 0;
alter table public.profiles add column if not exists articles_read integer not null default 0;
alter table public.profiles add column if not exists votes_cast integer not null default 0;
alter table public.profiles add column if not exists comments_count integer not null default 0;
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- 2. ARTICLES
create table if not exists public.articles (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  excerpt text not null default '',
  content_html text not null default '<p></p>',
  cover_image text,
  category text not null default 'GAMING',
  author_id text,
  author_name text not null default 'Redaksi Intense',
  author_role text not null default 'Editorial Team',
  status text not null default 'Draft',
  revision_note text,
  scheduled_at timestamptz,
  published_at timestamptz,
  editor_score numeric(3,1),
  community_score numeric(3,1) not null default 0,
  community_votes integer not null default 0,
  is_hero boolean not null default false,
  tags jsonb not null default '[]'::jsonb,
  views integer not null default 0,
  avg_read_seconds integer not null default 0,
  read_completions integer not null default 0,
  seo_title text,
  seo_description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.articles add column if not exists author_id text;
alter table public.articles add column if not exists author_role text not null default 'Editorial Team';
alter table public.articles add column if not exists revision_note text;
alter table public.articles add column if not exists scheduled_at timestamptz;
alter table public.articles add column if not exists published_at timestamptz;
alter table public.articles add column if not exists editor_score numeric(3,1);
alter table public.articles add column if not exists community_score numeric(3,1) not null default 0;
alter table public.articles add column if not exists community_votes integer not null default 0;
alter table public.articles add column if not exists is_hero boolean not null default false;
alter table public.articles add column if not exists tags jsonb not null default '[]'::jsonb;
alter table public.articles add column if not exists views integer not null default 0;
alter table public.articles add column if not exists avg_read_seconds integer not null default 0;
alter table public.articles add column if not exists read_completions integer not null default 0;
alter table public.articles add column if not exists seo_title text;
alter table public.articles add column if not exists seo_description text;
alter table public.articles add column if not exists created_at timestamptz not null default now();
alter table public.articles add column if not exists updated_at timestamptz not null default now();

-- 3. EDITORIAL REVIEW COMMENTS (Google Docs / M365 Inline Highlight & Thread)
create table if not exists public.article_review_comments (
  id uuid primary key default gen_random_uuid(),
  article_id text not null,
  thread_id text not null,
  highlight_id text not null,
  quote_text text not null default '',
  comment_text text not null,
  author_id text not null,
  author_name text not null,
  author_role text not null default 'editor',
  parent_id uuid,
  status text not null default 'open',
  resolved_by text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_review_comments_article on public.article_review_comments(article_id, created_at);

-- 4. PUBLIC READER COMMENTS (Anti-Spam Protected)
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  article_slug text not null,
  user_id text not null,
  author_name text not null,
  author_level integer not null default 1,
  author_role text not null default 'reader',
  content text not null,
  is_flagged boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_comments_slug on public.comments(article_slug, created_at desc);

-- 5. COMMUNITY SCORE VOTES (1 vote per user per article)
create table if not exists public.article_votes (
  id uuid primary key default gen_random_uuid(),
  article_slug text not null,
  user_id text not null,
  score integer not null check (score >= 1 and score <= 10),
  created_at timestamptz not null default now(),
  unique(article_slug, user_id)
);

-- 6. READER EXP LOGS
create table if not exists public.exp_logs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  action text not null,
  amount integer not null,
  reference_key text,
  created_at timestamptz not null default now()
);

create index if not exists idx_exp_logs_user on public.exp_logs(user_id, created_at desc);

-- 7. DAILY ARTICLE ANALYTICS
create table if not exists public.article_analytics_daily (
  id uuid primary key default gen_random_uuid(),
  article_slug text not null,
  category text not null default 'GAMING',
  date date not null default current_date,
  views integer not null default 0,
  total_read_seconds integer not null default 0,
  completions integer not null default 0,
  unique(article_slug, date)
);

create index if not exists idx_analytics_date on public.article_analytics_daily(date desc);

-- 8. DEALS & SEASONAL SALE EVENTS
create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  store text not null,
  title text not null,
  genre text not null default 'Game Deal',
  discount text not null,
  is_free boolean not null default false,
  original_price text not null default '-',
  final_price text not null default 'Rp 0',
  valid_until text not null default '',
  ends_at timestamptz,
  image text,
  store_url text not null,
  source text not null default 'manual',
  external_id text,
  created_at timestamptz not null default now(),
  unique(source, external_id)
);

alter table public.deals add column if not exists ends_at timestamptz;
alter table public.deals add column if not exists source text not null default 'manual';
alter table public.deals add column if not exists external_id text;

create table if not exists public.sale_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  store text not null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  event_url text not null,
  badge_text text not null default 'EVENT SALE',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 9. BOOKMARKS ("Baca Nanti")
create table if not exists public.bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  article_slug text not null,
  created_at timestamptz not null default now(),
  unique(user_id, article_slug)
);

-- 10. AUDIT LOGS (CMS Governance)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id text not null,
  actor_name text not null,
  actor_role text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created on public.audit_logs(created_at desc);

-- 11. SITE SETTINGS / ANNOUNCEMENTS (e.g., Breaking News Ticker)
create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Seed default Supabase Storage bucket if missing
insert into storage.buckets (id, name, public)
values ('intense-media', 'intense-media', true)
on conflict (id) do nothing;
