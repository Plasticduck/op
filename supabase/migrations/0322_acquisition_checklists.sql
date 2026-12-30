-- Acquisitions: the playbook is for taking over a wash we've bought (Kevan, 2026-12-30), and
-- each acquisition gets its own copy to check off, with dates counted from Day 1.
--
-- The playbook (acquisition_playbook, 0321) is the master. acquisition_start() copies its
-- steps, targets and risks into a new acquisition; changing the master later doesn't touch
-- acquisitions already under way. The playbook's text is loaded straight into the database.
--
-- Anyone with the page works an acquisition: checks steps off, adds steps and notes, sets who
-- and when, fills in the scorecard and risks. Starting one, its details (name, Day 1, done,
-- removed) and the playbook itself take auth_can_edit_acquisitions().

create or replace function public.auth_has_acquisitions()
returns boolean language sql stable security definer set search_path = public as $$
  select public.auth_is_super_admin() or public.auth_page_granted('/app/acquisitions')
$$;
revoke execute on function public.auth_has_acquisitions() from public, anon;
grant execute on function public.auth_has_acquisitions() to authenticated;

-- A phase's part of the timeline ("First 90 days"). Its sections now also carry
-- kind ('steps' | 'review' | 'notes'), from, to (days, Day 1 = the takeover), owner, milestone.
alter table public.acquisition_playbook
  add column stage text not null default '' check (length(stage) <= 60);

create or replace function public.acquisition_playbook_track()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.updated_at := now();
    new.updated_by := auth.uid();
    return new;
  end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from public.accounts where id = old.account_id) then
      insert into public.acquisition_playbook_history (phase_id, account_id, deleted, was, changed_by)
      values (old.id, old.account_id, true, to_jsonb(old), auth.uid());
    end if;
    return old;
  end if;
  new.account_id := old.account_id;
  if (new.title, new.stage, new.purpose, new.led_by, new.timing, new.sections, new.questions)
     is distinct from (old.title, old.stage, old.purpose, old.led_by, old.timing, old.sections, old.questions) then
    insert into public.acquisition_playbook_history (phase_id, account_id, deleted, was, changed_by)
    values (old.id, old.account_id, false, to_jsonb(old), auth.uid());
    new.updated_at := clock_timestamp();
    new.updated_by := auth.uid();
  else
    new.updated_at := old.updated_at;
    new.updated_by := old.updated_by;
  end if;
  return new;
end $$;

-- The master scorecard targets and risks, one row per company.
create table public.acquisition_playbook_guide (
  account_id uuid primary key default public.auth_account_id() references public.accounts(id) on delete cascade,
  targets jsonb not null default '[]'::jsonb check (jsonb_typeof(targets) = 'array'),
  risks jsonb not null default '[]'::jsonb check (jsonb_typeof(risks) = 'array')
);

create table public.acquisitions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null default public.auth_account_id() references public.accounts(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  town text not null default '' check (length(town) <= 100),
  old_name text not null default '' check (length(old_name) <= 100),
  manager text not null default '' check (length(manager) <= 100),
  day_one date,
  done boolean not null default false,
  scorecard jsonb not null default '[]'::jsonb check (jsonb_typeof(scorecard) = 'array'),
  risks jsonb not null default '[]'::jsonb check (jsonb_typeof(risks) = 'array'),
  created_at timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null,
  -- Removed on the page, kept here.
  removed_at timestamptz,
  unique (id, account_id)
);

create table public.acquisition_groups (
  id uuid primary key default gen_random_uuid(),
  acquisition_id uuid not null,
  account_id uuid not null,
  phase int not null,
  phase_title text not null,
  phase_stage text not null default '',
  phase_purpose text not null default '',
  sort int not null,
  kind text not null check (kind in ('steps', 'review', 'notes')),
  title text not null check (length(btrim(title)) between 1 and 100),
  day_from int check (day_from between -365 and 1000),
  day_to int check (day_to between -365 and 1000),
  owner text not null default '' check (length(owner) <= 120),
  milestone text not null default '' check (length(milestone) <= 120),
  -- What a 'notes' group says. The others have acquisition_steps.
  notes jsonb not null default '[]'::jsonb check (jsonb_typeof(notes) = 'array'),
  foreign key (acquisition_id, account_id) references public.acquisitions(id, account_id) on delete cascade,
  unique (id, acquisition_id, account_id)
);
create index acquisition_groups_order on public.acquisition_groups (acquisition_id, phase, sort);

create table public.acquisition_steps (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  acquisition_id uuid not null,
  account_id uuid not null default public.auth_account_id(),
  sort int not null,
  text text not null check (length(btrim(text)) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'done', 'skipped')),
  note text not null default '' check (length(note) <= 4000),
  marked_at timestamptz,
  marked_by uuid references public.users(id) on delete set null,
  foreign key (group_id, acquisition_id, account_id)
    references public.acquisition_groups(id, acquisition_id, account_id) on delete cascade
);
create index acquisition_steps_order on public.acquisition_steps (acquisition_id, group_id, sort);

-- Who checked a step off, and when, come from the login and not from what the page sends.
create or replace function public.acquisition_steps_stamp()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.marked_at := case when new.status = 'open' then null else now() end;
    new.marked_by := case when new.status = 'open' then null else auth.uid() end;
  else
    new.marked_at := old.marked_at;
    new.marked_by := old.marked_by;
  end if;
  return new;
end $$;
create trigger acquisition_steps_stamp before insert or update on public.acquisition_steps
  for each row execute function public.acquisition_steps_stamp();

-- Everyone with the page fills in the scorecard and risks; the rest of the row is the editors'.
create or replace function public.acquisitions_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and not public.auth_can_edit_acquisitions()
     and (to_jsonb(new) - 'scorecard' - 'risks') is distinct from (to_jsonb(old) - 'scorecard' - 'risks') then
    raise exception 'Only an Admin with this page can change that.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger acquisitions_guard before update on public.acquisitions
  for each row execute function public.acquisitions_guard();
revoke execute on function public.acquisition_steps_stamp(), public.acquisitions_guard() from public, anon, authenticated;

alter table public.acquisition_playbook_guide enable row level security;
alter table public.acquisitions enable row level security;
alter table public.acquisition_groups enable row level security;
alter table public.acquisition_steps enable row level security;

create policy acquisition_playbook_guide_select on public.acquisition_playbook_guide for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()));
create policy acquisition_playbook_guide_insert on public.acquisition_playbook_guide for insert to authenticated
  with check (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_acquisitions()));
create policy acquisition_playbook_guide_update on public.acquisition_playbook_guide for update to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_acquisitions()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_acquisitions()));

-- New acquisitions and their groups come only from acquisition_start().
create policy acquisitions_select on public.acquisitions for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()));
create policy acquisitions_update on public.acquisitions for update to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()));
create policy acquisition_groups_select on public.acquisition_groups for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()));
create policy acquisition_groups_update on public.acquisition_groups for update to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()));
create policy acquisition_steps_all on public.acquisition_steps for all to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_has_acquisitions()));

create or replace function public.acquisition_start(p_name text, p_town text, p_old_name text, p_manager text, p_day_one date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  acct uuid := public.auth_account_id();
  acq uuid;
  p record; s record; grp uuid;
begin
  if acct is null or not public.auth_can_edit_acquisitions() then
    raise exception 'Only an Admin with this page can start an acquisition.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.acquisition_playbook where account_id = acct) then
    raise exception 'The playbook is empty. Add its phases first.';
  end if;
  insert into public.acquisitions (account_id, name, town, old_name, manager, day_one, created_by, scorecard, risks)
  values (acct, btrim(p_name), btrim(coalesce(p_town, '')), btrim(coalesce(p_old_name, '')), btrim(coalesce(p_manager, '')), p_day_one, auth.uid(),
    coalesce((select targets from public.acquisition_playbook_guide where account_id = acct), '[]'),
    coalesce((select risks from public.acquisition_playbook_guide where account_id = acct), '[]'))
  returning id into acq;
  for p in select row_number() over (order by sort)::int as n, * from public.acquisition_playbook where account_id = acct loop
    for s in select ord::int as n, v from jsonb_array_elements(p.sections) with ordinality x(v, ord) loop
      insert into public.acquisition_groups (acquisition_id, account_id, phase, phase_title, phase_stage, phase_purpose, sort, kind, title, day_from, day_to, owner, milestone, notes)
      values (acq, acct, p.n, p.title, p.stage, p.purpose, s.n, coalesce(s.v->>'kind', 'steps'), s.v->>'title',
        (s.v->>'from')::int, (s.v->>'to')::int, coalesce(s.v->>'owner', ''), coalesce(s.v->>'milestone', ''),
        case when s.v->>'kind' = 'notes' then s.v->'items' else '[]'::jsonb end)
      returning id into grp;
      if coalesce(s.v->>'kind', 'steps') <> 'notes' then
        insert into public.acquisition_steps (group_id, acquisition_id, account_id, sort, text)
        select grp, acq, acct, ord::int, t from jsonb_array_elements_text(s.v->'items') with ordinality y(t, ord);
      end if;
    end loop;
  end loop;
  return acq;
end $$;
revoke execute on function public.acquisition_start(text, text, text, text, date) from public, anon;
grant execute on function public.acquisition_start(text, text, text, text, date) to authenticated;
