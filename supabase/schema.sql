-- Execute no Supabase: SQL Editor > New query > cole este arquivo > Run.

create table if not exists public.categories (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  kind text not null,
  sort_order integer not null default 0,
  archived boolean not null default false,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid not null,
  date date not null,
  description text not null default '',
  amount numeric(14, 2) not null,
  op text,
  paid boolean,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);

create table if not exists public.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  saldo_inicial numeric(14, 2) not null default 0,
  reserva_minima numeric(14, 2) not null default 0,
  updated_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);

-- Ajustes para quem criou as tabelas com uma versão anterior deste arquivo.
alter table public.transactions add column if not exists op text;
alter table public.transactions add column if not exists paid boolean;
alter table public.settings add column if not exists reserva_minima numeric(14, 2) not null default 0;
alter table public.categories drop constraint if exists categories_kind_check;
alter table public.categories add constraint categories_kind_check
  check (kind in ('renda', 'fixa', 'extra', 'variavel', 'investimento'));
alter table public.transactions drop constraint if exists transactions_op_check;
alter table public.transactions add constraint transactions_op_check
  check (op is null or op in ('aporte', 'resgate', 'rendimento'));

create index if not exists categories_user_synced on public.categories (user_id, synced_at);
create index if not exists transactions_user_synced on public.transactions (user_id, synced_at);

-- synced_at é definido pelo servidor (base do pull incremental) e a gravação
-- mais antiga nunca sobrescreve a mais nova (última gravação vence).
create or replace function public.sync_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'user_id não pode ser alterado';
    end if;
    if new.updated_at < old.updated_at then
      new := old;
    end if;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists categories_sync_guard on public.categories;
create trigger categories_sync_guard before insert or update on public.categories
  for each row execute function public.sync_guard();

drop trigger if exists transactions_sync_guard on public.transactions;
create trigger transactions_sync_guard before insert or update on public.transactions
  for each row execute function public.sync_guard();

drop trigger if exists settings_sync_guard on public.settings;
create trigger settings_sync_guard before insert or update on public.settings
  for each row execute function public.sync_guard();

-- Cada usuário só enxerga e altera os próprios dados.
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.settings enable row level security;

drop policy if exists "own categories" on public.categories;
create policy "own categories" on public.categories
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own transactions" on public.transactions;
create policy "own transactions" on public.transactions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Projetos novos do Supabase não expõem tabelas automaticamente à API.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.categories, public.transactions, public.settings to authenticated;
