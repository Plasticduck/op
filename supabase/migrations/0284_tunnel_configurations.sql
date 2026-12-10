-- Tunnel Configuration (Maintenance > Tunnel Configuration, /app/tunnel-configuration):
-- each site's tunnel layout, built by dragging equipment onto the blank 150 ft express
-- tunnel template. One row per site and tunnel, the whole layout saved at once.
--
-- items is an array of { id, preset, kind, label, x_ft, y_ft, w_ft, h_ft, z_ft, side }
-- in feet, in the frame the Maintenance Inventory tunnel drawings use (x along the
-- tunnel from the entrance, y across it from the centerline, driver's side negative,
-- x/y the center, w along x, h across), with kind one of that drawing's shape kinds
-- where there is one. That keeps a layout one step from becoming a mi_tunnel drawing
-- when Maintenance Inventory takes these up.

create table if not exists public.tunnel_configurations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  tunnel_no int not null default 1 check (tunnel_no between 1 and 9),
  name text not null default 'Tunnel 1' check (char_length(name) between 1 and 80),
  length_ft numeric not null default 150 check (length_ft between 40 and 400),
  width_ft numeric not null default 16 check (width_ft between 8 and 40),
  items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 400),
  notes text not null default '' check (char_length(notes) <= 2000),
  -- Bumped on every save; a save names the version it started from, so one person
  -- can't silently overwrite another's.
  version int not null default 1,
  created_by uuid default auth.uid() references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (location_id, tunnel_no)
);
create index if not exists tunnel_configurations_account on public.tunnel_configurations (account_id);

-- A row stays with its company and site; who and when come from the server.
create or replace function public.tunnel_configurations_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.account_id := old.account_id;
  new.location_id := old.location_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.version := old.version + 1;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists tunnel_configurations_touch on public.tunnel_configurations;
create trigger tunnel_configurations_touch
  before update on public.tunnel_configurations
  for each row execute function public.tunnel_configurations_touch();

alter table public.tunnel_configurations enable row level security;

-- Anyone at the site reads it; Admins, managers and technicians (auth_is_manager_plus
-- includes technicians, migration 0043) build it.
drop policy if exists tunnel_configurations_select on public.tunnel_configurations;
create policy tunnel_configurations_select on public.tunnel_configurations
  for select to authenticated
  using (account_id = (select public.auth_account_id()) and public.auth_has_location(location_id));

drop policy if exists tunnel_configurations_insert on public.tunnel_configurations;
create policy tunnel_configurations_insert on public.tunnel_configurations
  for insert to authenticated
  with check (
    account_id = (select public.auth_account_id())
    and (select public.auth_is_manager_plus())
    and public.auth_has_location(location_id)
    and exists (select 1 from public.locations l where l.id = location_id and l.account_id = tunnel_configurations.account_id)
  );

drop policy if exists tunnel_configurations_update on public.tunnel_configurations;
create policy tunnel_configurations_update on public.tunnel_configurations
  for update to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()) and public.auth_has_location(location_id))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()) and public.auth_has_location(location_id));

drop policy if exists tunnel_configurations_delete on public.tunnel_configurations;
create policy tunnel_configurations_delete on public.tunnel_configurations
  for delete to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_is_manager_plus()) and public.auth_has_location(location_id));

grant select, insert, update, delete on public.tunnel_configurations to authenticated;
