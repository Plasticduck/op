-- Mighty Friends (IT, Kevan 2026-12-16): "the hub for the Mighty Wash Cartoon". Each episode
-- is a row here; its video, poster and scene stills are in the private `mighty-friends`
-- bucket at <account_id>/epNN/... Seen by the people who see the page: Admins, managers and
-- technicians (the IT section's roles), or anyone the super admin grants /app/mighty-friends.
-- The page only shows for Mighty Wash (Sidebar flag mighty_wash). Episodes are added here for
-- now; there is no upload on the page.

create or replace function public.mf_viewer() returns boolean
language sql stable security definer set search_path = public as $$
  select public.auth_is_super_admin() or coalesce(
    (select pa.allowed from public.page_access pa
     where pa.account_id = public.auth_account_id()
       and pa.page = '/app/mighty-friends'
       and (pa.user_id = auth.uid() or pa.perm_role = public.auth_perm_role())
     order by (pa.user_id is not null) desc
     limit 1),
    public.auth_role() in ('owner', 'manager', 'technician'))
$$;
revoke execute on function public.mf_viewer() from public, anon;

create table public.mf_episodes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  number integer not null check (number >= 1),
  title text not null check (length(btrim(title)) between 1 and 200),
  description text,
  video_path text not null,
  poster_path text,
  -- A wide picture for the top of the page.
  hero_path text,
  duration_seconds numeric(8, 2),
  -- Moments to jump to: [{ "t": seconds, "path": "<still in the bucket>" }].
  scenes jsonb not null default '[]'::jsonb,
  is_test boolean not null default false,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (account_id, number)
);

alter table public.mf_episodes enable row level security;
create policy mf_episodes_read on public.mf_episodes for select to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.mf_viewer()));

insert into storage.buckets (id, name, public)
values ('mighty-friends', 'mighty-friends', false)
on conflict (id) do nothing;

create policy mighty_friends_read on storage.objects for select to authenticated using (
  bucket_id = 'mighty-friends'
  and (storage.foldername(name))[1] = (select public.auth_account_id())::text
  and (select public.mf_viewer()));

-- Episode 1, the test episode Kevan sent (4:23, 1080p). Its files are uploaded to the paths below.
insert into public.mf_episodes (account_id, number, title, description, video_path, poster_path, hero_path, duration_seconds, scenes, is_test, published_at)
select a.id, 1, 'Mighty Maxx Test Episode', 'The first Mighty Friends episode, posted as a test.',
  a.id || '/ep01/mighty-maxx-test-episode.mp4',
  a.id || '/ep01/poster.jpg',
  a.id || '/ep01/hero-maxx.jpg',
  263.08,
  jsonb_build_array(
    jsonb_build_object('t', 10.5, 'path', a.id || '/ep01/scene-01.jpg'),
    jsonb_build_object('t', 31.6, 'path', a.id || '/ep01/scene-02.jpg'),
    jsonb_build_object('t', 65.8, 'path', a.id || '/ep01/scene-03.jpg'),
    jsonb_build_object('t', 105.2, 'path', a.id || '/ep01/scene-04.jpg'),
    jsonb_build_object('t', 144.7, 'path', a.id || '/ep01/scene-05.jpg'),
    jsonb_build_object('t', 184.2, 'path', a.id || '/ep01/scene-06.jpg'),
    jsonb_build_object('t', 223.6, 'path', a.id || '/ep01/scene-07.jpg')),
  true, '2026-12-16T12:00:00-06:00'
from public.accounts a
where a.id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
on conflict (account_id, number) do nothing;
