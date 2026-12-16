-- IT > Subscriptions (0291): the sites a subscription can cover, for anyone with the page.
--
-- HQ (Kevan, 2026-12-16): a subscription can cover HQ like any site. It's the account's
-- hidden "Corporate" location (it_scope 'corporate', migration 0204), shown as HQ, so it
-- goes in subs_services.location_ids with the rest and needs no new column.
--
-- Managers only see the sites they're on (locations RLS), so a manager granted the page
-- saw part of the list. This returns every active site, and HQ, to anyone who can open
-- Subscriptions; names only.

create or replace function public.subs_sites() returns table (id uuid, name text, hq boolean)
language sql stable security definer set search_path = public as $$
  select l.id, case when l.it_scope = 'corporate' then 'HQ' else l.name end, l.it_scope is not distinct from 'corporate'
  from public.locations l
  where l.account_id = public.auth_account_id()
    and public.subs_reader()
    and ((not l.archived and l.it_scope is null) or l.it_scope = 'corporate')
  order by (l.it_scope is not distinct from 'corporate') desc, l.name
$$;
revoke execute on function public.subs_sites() from public, anon;
grant execute on function public.subs_sites() to authenticated;
