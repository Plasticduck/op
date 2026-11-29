-- Super Mighty Maxx (IT > Super Mighty Maxx): the company leaderboard. At the end of a run
-- (game over, beating the game, or ending the run from the map) a player whose score makes the
-- board types a name, arcade style. The office PC may be signed in as someone else, so the board
-- shows the typed name, not the login; user_id is kept so an Admin can see who posted what.
-- Read and written by whoever can open the game (owner, manager, technician, or a super admin
-- grant of the page); Admins remove entries. Rows are never edited.

-- The board hangs in a corporate office: names are checked here as well as in the game
-- (src/features/it/maxx/game/engine/names.ts keeps the same lists; a test compares them).
-- Digits read as the letters they stand for, and spaces or dots between letters do not hide a
-- word. Short words that are also parts of real names (Hancock, Sexton, Cassidy) are refused
-- only as a whole word, never inside one.
create or replace function public.maxx_name_ok(p_name text) returns boolean
language plpgsql immutable set search_path = public as $$
declare
  t text := translate(upper(coalesce(p_name, '')), '0134578', 'OIEASTB');
  letters text := regexp_replace(t, '[^A-Z]', '', 'g');
  words text[] := regexp_split_to_array(btrim(regexp_replace(t, '[^A-Z]+', ' ', 'g')), ' ');
  whole text[] := array[
    'ASS', 'ASSES', 'ARSE', 'DICK', 'DICKS', 'COCK', 'COCKS', 'CUM', 'TIT', 'TITS', 'TITTY',
    'BOOB', 'BOOBS', 'ANUS', 'RAPE', 'SEX', 'SEXY', 'NAZI', 'NAZIS', 'CHINK', 'SPIC', 'KIKE',
    'GOOK', 'WOP', 'FAG', 'FAGS', 'HOE', 'HOES', 'CRAP', 'TWAT', 'PRICK', 'JAP', 'DYKE',
    'TRANNY', 'HOMO', 'NEGRO', 'COON', 'POOP', 'DAMN'
  ];
begin
  if p_name ~ '1488' then return false; end if;
  if letters ~ '(FUCK|SHIT|CUNT|NIGG|FAGG|FAGOT|WHORE|SLUT|BITCH|BASTARD|ASSHOLE|DILDO|PENIS|VAGINA|PUSSY|COCKSUCK|MOTHERF|RETARD|RAPIST|PORN|JIZZ|WANK|BOLLOCK|BLOWJOB|HANDJOB|DICKHEAD|PISS|HITLER|KKK)' then
    return false;
  end if;
  if letters = any (whole) or words && whole then return false; end if;
  return true;
end $$;

create table public.maxx_scores (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null default public.auth_account_id() references public.accounts(id) on delete cascade,
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  -- 1 to 12 characters, capitals, digits, space, dot, hyphen, apostrophe; no doubled or edge spaces.
  name text not null check (
    name ~ '^[A-Z0-9.''-]([A-Z0-9 .''-]{0,10}[A-Z0-9.''-])?$'
    and name !~ '  '
    and public.maxx_name_ok(name)
  ),
  score integer not null check (score between 1 and 9999999),
  -- The furthest level the run reached ('mw01'..'mw08', or 'rivals' for a run spent there).
  level text not null check (level ~ '^(mw0[1-8]|rivals)$'),
  -- The run beat MW08.
  finished boolean not null default false,
  -- Time spent playing levels in the run.
  seconds integer not null default 0 check (seconds between 0 and 86400),
  created_at timestamptz not null default now()
);
create index maxx_scores_board_idx on public.maxx_scores (account_id, score desc, created_at);
create index maxx_scores_recent_idx on public.maxx_scores (account_id, created_at desc);

-- A run takes minutes, so a burst of posts is a script, not a player. A few in a row are allowed:
-- the game sends scores it could not send earlier one after another.
create or replace function public.maxx_scores_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.maxx_scores
      where user_id = new.user_id and created_at > now() - interval '2 minutes') >= 6 then
    raise exception 'maxx_scores: too many scores in a row' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger maxx_scores_guard before insert on public.maxx_scores
  for each row execute function public.maxx_scores_guard();

alter table public.maxx_scores enable row level security;

create policy maxx_scores_select on public.maxx_scores for select
  using (account_id = auth_account_id()
         and (auth_role() in ('owner', 'manager', 'technician') or auth_page_granted('/app/super-mighty-maxx')));

create policy maxx_scores_insert on public.maxx_scores for insert
  with check (account_id = auth_account_id()
              and user_id = auth.uid()
              and (auth_role() in ('owner', 'manager', 'technician') or auth_page_granted('/app/super-mighty-maxx')));

create policy maxx_scores_delete on public.maxx_scores for delete
  using (account_id = auth_account_id() and (auth_role() = 'owner' or auth_is_super_admin()));

-- The Dashboard card and the game's board refresh when a score lands.
do $$
begin
  begin
    alter publication supabase_realtime add table public.maxx_scores;
  exception when duplicate_object then null;
  end;
end $$;
