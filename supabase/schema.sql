-- ============================================================
-- Daily Habit + Study Tracker — Supabase schema
-- Run this whole file once in Supabase Dashboard > SQL Editor
-- ============================================================

-- 1. PROFILES (extends auth.users with a username)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;

create policy "Users can view their own profile"
  on public.profiles for select using (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update using (auth.uid() = id);

-- Auto-create a profile row whenever someone signs up
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, username)
  values (new.id, new.raw_user_meta_data ->> 'username');
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Lookup function so people can log in with a username instead of an email.
-- Returns only the email for an exact username match — nothing else.
create or replace function public.get_email_by_username(uname text)
returns text as $$
  select u.email::text
  from auth.users u
  join public.profiles p on p.id = u.id
  where p.username = uname
  limit 1;
$$ language sql security definer;

grant execute on function public.get_email_by_username(text) to anon, authenticated;

-- 2. HABITS
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  icon text default 'ti-checkbox',
  time_label text default '',
  created_at timestamptz default now()
);
alter table public.habits enable row level security;
create policy "Users manage their own habits" on public.habits
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. HABIT LOGS (one row per habit per day)
create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null references public.habits(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null default current_date,
  completed boolean default false,
  unique (habit_id, log_date)
);
alter table public.habit_logs enable row level security;
create policy "Users manage their own habit logs" on public.habit_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4. SUBJECTS (for the lecture tracker)
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  total_lectures int not null default 0,
  created_at timestamptz default now()
);
alter table public.subjects enable row level security;
create policy "Users manage their own subjects" on public.subjects
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. LECTURES
create table if not exists public.lectures (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  lecture_number int not null,
  completed boolean default false
);
alter table public.lectures enable row level security;
create policy "Users manage their own lectures" on public.lectures
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 6. STUDY SESSIONS (each saved timer block, full or pomodoro)
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  session_date date not null default current_date,
  duration_seconds int not null,
  mode text default 'full',
  created_at timestamptz default now()
);
alter table public.study_sessions enable row level security;
create policy "Users manage their own study sessions" on public.study_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 7. DAILY QUOTES (one per day, editable by the user)
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quote_date date not null default current_date,
  text text not null,
  unique (user_id, quote_date)
);
alter table public.quotes enable row level security;
create policy "Users manage their own quotes" on public.quotes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
