-- Mighty Kart (IT > Mighty Kart): the company leaderboard. Two boards: the fastest three-lap
-- race on each track, and the best Grand Prix (most points, then the least time) in each cup.
-- At the end of a Grand Prix the player types a name, arcade style, and the game posts the
-- cup's result with the time of each of its races. As with Super Mighty Maxx (0260) the office
-- PC may be signed in as someone else, so the board shows the typed name; user_id is kept so an
-- Admin can see who posted what. Read and written by whoever can open the game (owner, manager,
-- technician, or a super admin grant of the page); Admins remove entries. Rows are never edited.

create table public.cart_scores (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null default public.auth_account_id() references public.accounts(id) on delete cascade,
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  -- 1 to 12 characters, capitals, digits, space, dot, hyphen, apostrophe; no doubled or edge
  -- spaces; and the same word list Super Mighty Maxx's board uses (maxx_name_ok, 0260).
  name text not null check (
    name ~ '^[A-Z0-9.''-]([A-Z0-9 .''-]{0,10}[A-Z0-9.''-])?$'
    and name !~ '  '
    and public.maxx_name_ok(name)
  ),
  kind text not null check (kind in ('race', 'cup')),
  -- A track for a race, a cup for a Grand Prix.
  course text not null,
  -- 0 Basic Wash, 1 Deluxe Wash, 2 Mighty Wash.
  speed_class smallint not null check (speed_class between 0 and 2),
  racer text not null check (racer in ('maxx', 'tilly', 'bubbles', 'dusty', 'sunny', 'muddy')),
  -- The race's time, or the cup's four race times added up. No lap of any track takes under
  -- fifteen seconds, so a three-lap race under forty-five is not a race.
  ms integer not null check (ms between 45000 and 3600000),
  -- Grand Prix points (four races, ten for a win); 0 for a single race.
  points integer not null default 0 check (points between 0 and 40),
  created_at timestamptz not null default now(),
  constraint cart_scores_course_check check (
    (kind = 'race' and course in ('lubbock', 'midland', 'hobbs', 'waco', 'carlsbad', 'bigspring', 'sweetwater', 'dalhart'))
    or (kind = 'cup' and course in ('suds', 'shine'))
  ),
  constraint cart_scores_points_check check (kind = 'cup' or points = 0)
);
create index cart_scores_race_idx on public.cart_scores (account_id, kind, course, ms);
create index cart_scores_cup_idx on public.cart_scores (account_id, kind, course, points desc, ms);

-- A Grand Prix posts five rows at once (four races and the cup) and takes ten minutes to play,
-- so more than three of those in two minutes is a script, not a player.
create or replace function public.cart_scores_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- The time is the server's, whatever the client sent.
  new.created_at := now();
  if (select count(*) from public.cart_scores
      where user_id = new.user_id and created_at > now() - interval '2 minutes') >= 15 then
    raise exception 'cart_scores: too many scores in a row' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger cart_scores_guard before insert on public.cart_scores
  for each row execute function public.cart_scores_guard();

alter table public.cart_scores enable row level security;

create policy cart_scores_select on public.cart_scores for select
  using (account_id = auth_account_id()
         and (auth_role() in ('owner', 'manager', 'technician') or auth_page_granted('/app/mighty-kart')));

create policy cart_scores_insert on public.cart_scores for insert
  with check (account_id = auth_account_id()
              and user_id = auth.uid()
              and (auth_role() in ('owner', 'manager', 'technician') or auth_page_granted('/app/mighty-kart')));

create policy cart_scores_delete on public.cart_scores for delete
  using (account_id = auth_account_id() and (auth_role() = 'owner' or auth_is_super_admin()));
