-- CINEMATECA · tabla de sincronización para Supabase.
-- Ejecutar una vez en: Supabase → SQL Editor → New query → pegar → Run.

create table if not exists public.cinemateca_items (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  uid        text        not null,
  data       jsonb       not null,
  updated_at bigint      not null,
  deleted    boolean     not null default false,
  changed_at timestamptz not null default now(),
  primary key (user_id, uid)
);

create index if not exists cinemateca_items_changed on public.cinemateca_items (user_id, changed_at);

-- changed_at lo fija el servidor en cada escritura: es el cursor de sincronización.
create or replace function public.cinemateca_touch() returns trigger language plpgsql as $$
begin
  new.changed_at := now();
  return new;
end $$;

drop trigger if exists cinemateca_touch on public.cinemateca_items;
create trigger cinemateca_touch before insert or update on public.cinemateca_items
  for each row execute function public.cinemateca_touch();

-- Permiso para usuarios con sesión iniciada (los proyectos nuevos de Supabase pueden no darlo solos).
grant select, insert, update on public.cinemateca_items to authenticated;

-- Cada usuario sólo puede ver y modificar sus propias filas.
alter table public.cinemateca_items enable row level security;

drop policy if exists "own rows select" on public.cinemateca_items;
drop policy if exists "own rows insert" on public.cinemateca_items;
drop policy if exists "own rows update" on public.cinemateca_items;
create policy "own rows select" on public.cinemateca_items for select using (auth.uid() = user_id);
create policy "own rows insert" on public.cinemateca_items for insert with check (auth.uid() = user_id);
create policy "own rows update" on public.cinemateca_items for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
