create extension if not exists pgcrypto;

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount text not null,
  type text not null check (type in ('income', 'expense')),
  category text not null,
  date date not null,
  note text,
  is_recurring boolean not null default false,
  recurrence_interval text check (recurrence_interval in ('weekly', 'monthly') or recurrence_interval is null),
  created_at timestamptz not null default now()
);

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  limit_amount text not null,
  month int not null check (month between 1 and 12),
  year int not null,
  created_at timestamptz not null default now(),
  unique (user_id, category, month, year)
);

create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  target_amount text not null,
  current_amount text not null default '0',
  deadline date,
  is_complete boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  value text not null,
  type text not null default 'asset',
  created_at timestamptz not null default now()
);

create table if not exists public.liabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  amount text not null,
  type text not null default 'liability',
  created_at timestamptz not null default now()
);

create table if not exists public.user_security (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.savings_goals enable row level security;
alter table public.assets enable row level security;
alter table public.liabilities enable row level security;
alter table public.user_security enable row level security;

create policy "Users can read own transactions" on public.transactions for select using (auth.uid() = user_id);
create policy "Users can insert own transactions" on public.transactions for insert with check (auth.uid() = user_id);
create policy "Users can update own transactions" on public.transactions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own transactions" on public.transactions for delete using (auth.uid() = user_id);

create policy "Users can read own budgets" on public.budgets for select using (auth.uid() = user_id);
create policy "Users can insert own budgets" on public.budgets for insert with check (auth.uid() = user_id);
create policy "Users can update own budgets" on public.budgets for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own budgets" on public.budgets for delete using (auth.uid() = user_id);

create policy "Users can read own savings goals" on public.savings_goals for select using (auth.uid() = user_id);
create policy "Users can insert own savings goals" on public.savings_goals for insert with check (auth.uid() = user_id);
create policy "Users can update own savings goals" on public.savings_goals for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own savings goals" on public.savings_goals for delete using (auth.uid() = user_id);

create policy "Users can read own assets" on public.assets for select using (auth.uid() = user_id);
create policy "Users can insert own assets" on public.assets for insert with check (auth.uid() = user_id);
create policy "Users can update own assets" on public.assets for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own assets" on public.assets for delete using (auth.uid() = user_id);

create policy "Users can read own liabilities" on public.liabilities for select using (auth.uid() = user_id);
create policy "Users can insert own liabilities" on public.liabilities for insert with check (auth.uid() = user_id);
create policy "Users can update own liabilities" on public.liabilities for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own liabilities" on public.liabilities for delete using (auth.uid() = user_id);

create policy "Users can read own security row" on public.user_security for select using (auth.uid() = user_id);
create policy "Users can insert own security row" on public.user_security for insert with check (auth.uid() = user_id);
create policy "Users can update own security row" on public.user_security for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own security row" on public.user_security for delete using (auth.uid() = user_id);
