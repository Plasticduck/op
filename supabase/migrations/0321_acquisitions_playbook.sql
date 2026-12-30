-- Acquisitions (Operations - Admin, /app/acquisitions). First thing on it: the playbook for
-- buying an existing wash, one row per phase, edited on the page.
--
-- Kept here and not in the code, whose files can be read without signing in: it will come to
-- say what we pay and what we walk away from. Only the super admin and people they grant the
-- page read it; the super admin, and Admins with the page, change it.

create or replace function public.auth_can_edit_acquisitions()
returns boolean language sql stable security definer set search_path = public as $$
  select public.auth_is_super_admin()
      or (public.auth_role() = 'owner' and public.auth_page_granted('/app/acquisitions'))
$$;
revoke execute on function public.auth_can_edit_acquisitions() from public, anon;
grant execute on function public.auth_can_edit_acquisitions() to authenticated;

create table public.acquisition_playbook (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null default public.auth_account_id() references public.accounts(id) on delete cascade,
  -- Fractions let one phase move between two others without touching them.
  sort double precision not null,
  title text not null check (length(btrim(title)) between 1 and 100),
  purpose text not null default '' check (length(purpose) <= 1000),
  led_by text not null default '' check (length(led_by) <= 120),
  timing text not null default '' check (length(timing) <= 120),
  -- [{ "title": "Financial", "items": ["..."] }]
  sections jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  -- What nobody has decided yet: ["..."]
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null
);
create index acquisition_playbook_order on public.acquisition_playbook (account_id, sort);

-- Every earlier version, so a bad edit or a deleted phase can be brought back. Nothing in the
-- app reads it.
create table public.acquisition_playbook_history (
  id bigint generated always as identity primary key,
  phase_id uuid not null,
  account_id uuid not null references public.accounts(id) on delete cascade,
  deleted boolean not null,
  was jsonb not null,
  changed_at timestamptz not null default now(),
  changed_by uuid
);

create or replace function public.acquisition_playbook_track()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.updated_at := now();
    new.updated_by := auth.uid();
    return new;
  end if;
  if tg_op = 'DELETE' then
    -- The whole account going away takes its history with it.
    if exists (select 1 from public.accounts where id = old.account_id) then
      insert into public.acquisition_playbook_history (phase_id, account_id, deleted, was, changed_by)
      values (old.id, old.account_id, true, to_jsonb(old), auth.uid());
    end if;
    return old;
  end if;
  new.account_id := old.account_id;
  -- Moving a phase isn't an edit to it.
  if (new.title, new.purpose, new.led_by, new.timing, new.sections, new.questions)
     is distinct from (old.title, old.purpose, old.led_by, old.timing, old.sections, old.questions) then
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
revoke execute on function public.acquisition_playbook_track() from public, anon, authenticated;
create trigger acquisition_playbook_track
  before insert or update or delete on public.acquisition_playbook
  for each row execute function public.acquisition_playbook_track();

alter table public.acquisition_playbook enable row level security;
alter table public.acquisition_playbook_history enable row level security;
revoke all on public.acquisition_playbook_history from anon, authenticated;

create policy acquisition_playbook_select on public.acquisition_playbook
  for select to authenticated
  using (
    account_id = (select public.auth_account_id())
    and ((select public.auth_is_super_admin()) or (select public.auth_page_granted('/app/acquisitions')))
  );
create policy acquisition_playbook_insert on public.acquisition_playbook
  for insert to authenticated
  with check (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_acquisitions()));
create policy acquisition_playbook_update on public.acquisition_playbook
  for update to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_acquisitions()))
  with check (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_acquisitions()));
create policy acquisition_playbook_delete on public.acquisition_playbook
  for delete to authenticated
  using (account_id = (select public.auth_account_id()) and (select public.auth_can_edit_acquisitions()));

-- The bones: a general outline for Mighty Wash to rewrite. Who, how long and how much are left
-- for them to decide. Loaded once; the page is the source from then on.
insert into public.acquisition_playbook (account_id, sort, title, purpose, sections, questions)
select a.id, p.sort, p.title, p.purpose, p.sections, p.questions
from public.accounts a
cross join (values
(1, 'What we''re looking for',
 'Agree on what we want to buy before looking at any one deal, so it''s easy to say no quickly.',
 $j$[{"title":"Write down","items":["Markets we want, in order","Type of wash, and whether we would convert it","Smallest lot, tunnel length and stacking room we would take","Cars and members a month we want to see","Price range, and the return we need","Deal breakers"]},
 {"title":"Before moving on","items":["The list is written down and approved","Everyone who looks for deals has a copy"]}]$j$::jsonb,
 $j$["Which markets come first?","How much can we spend, and where does the money come from?","What return does a deal have to meet?","Who has the final yes?"]$j$::jsonb),
(2, 'Finding deals',
 'Hear about washes early, and keep track of every one.',
 $j$[{"title":"Where deals come from","items":["Owners we already know","Brokers","Equipment and chemical vendors, who often hear first","Calls and letters to owners in the markets we want","Market Explorer and CoreNav Map in Operator"]},
 {"title":"First call with the owner","items":["Why are they selling, and when?","One site or more?","Do they own the land or lease it?","Make and age of the equipment","Asking price, and how they got to it","Is anyone else talking to them?"]},
 {"title":"For every lead","items":["Write down the owner, address, where it came from and the next step","Sign an NDA before asking for financials","Save the files on the Development page, under Prospects"]}]$j$::jsonb,
 $j$["Who makes the first call?","Where do we keep the list of leads?","Do we have a standard NDA?"]$j$::jsonb),
(3, 'First look',
 'Decide whether a deal is worth real time before spending real money.',
 $j$[{"title":"Ask the seller for","items":["Profit and loss for the last three years and this year so far","Cars and sales by month","Members by plan, with prices and cancellations","Lease or deed","Equipment list with ages"]},
 {"title":"Check the market","items":["Traffic count, access and how easy it is to see from the road","People and income nearby","Competitors, including ones being built","How much it overlaps our own sites"]},
 {"title":"Visit the site","items":["Go through as a customer, on a busy day and a slow day","Wash quality, line, speed and staff","Photos of the lot, tunnel, pay lanes and vacuums"]},
 {"title":"Before moving on","items":["It fits what we're looking for, or we know why we're making an exception","We chose to go on or pass, and wrote down why"]}]$j$::jsonb,
 $j$["How close to our own sites is too close?","Who does the site visit?"]$j$::jsonb),
(4, 'Price and offer',
 'Work out what the wash is worth to us, then put an offer in writing.',
 $j$[{"title":"Work out the value","items":["Take out owner pay, family payroll and one-time costs to see true earnings","Value the land and building apart from the business","Subtract repairs, new equipment and rebranding","Run a low, expected and high case with our prices and labor","Compare it with other deals we've seen"]},
 {"title":"The letter of intent covers","items":["Price, and how it's paid","What's included: land, building, equipment, members, name","Whether we buy the assets or the company","Time for due diligence, with no other buyers during it","Deposit, and when we can no longer get it back","Seller's non-compete, and help after closing"]},
 {"title":"Before moving on","items":["Our attorney has read the letter","The offer is approved","The seller has signed"]}]$j$::jsonb,
 $j$["Do we buy assets only, or would we buy a company?","Do we want to own the land, or is a lease fine?","Which attorney and accountant do we use?","How much deposit are we comfortable with?"]$j$::jsonb),
(5, 'Due diligence',
 'Prove what the seller told us, and find what they didn''t, while we can still walk away.',
 $j$[{"title":"Financial","items":["Match sales reports to bank deposits and tax returns","Match car counts to the tunnel controller","Utilities, chemicals and payroll by month","Debts and liens"]},
 {"title":"Members and customers","items":["Paying members by plan, apart from free and on hold","Failed cards and cancellations by month","Prepaid washes and gift cards we would have to honor","Whether members' cards can be moved to FlexWash"]},
 {"title":"Property","items":["Title and survey","Environmental report","Water, sewer and reclaim permits","Zoning and sign rules","Lease terms, and the landlord's approval","Property tax after the sale"]},
 {"title":"Equipment and building","items":["Inspection with our maintenance team","Age and life left on each machine","Repair list with costs","Tunnel measurements for Tunnel Configuration","Pay stations, gates, cameras and internet"]},
 {"title":"People","items":["Employees with pay, hours and time off owed","Who we want to keep","Injury and wage claims"]},
 {"title":"Legal and contracts","items":["Vendor contracts we would take over or cancel","Lawsuits and insurance claims","Licenses and permits"]},
 {"title":"Before moving on","items":["Every problem has an answer: fix it, change the price or walk away","The value is updated with what we found"]}]$j$::jsonb,
 $j$["Who is in charge of each part?","Which inspectors do we use?","What would make us walk away?"]$j$::jsonb),
(6, 'Closing',
 'Sign, pay and take the keys with nothing left open.',
 $j$[{"title":"Money and paperwork","items":["Purchase agreement final and signed","Money ready, and wire instructions confirmed by phone","Title insurance","Our insurance starts on closing day","Proof from the state that the seller owes no back taxes","Licenses and permits in our name"]},
 {"title":"Accounts to move","items":["Power, water, gas, internet and trash","Bank and card processing","Vendors we're keeping"]},
 {"title":"Closing day at the site","items":["Walk the site and check that everything we bought is there","Count cash, chemicals and supplies","Get keys, alarm codes and passwords, then change them","Read the meters","Split the day's sales the way the agreement says"]}]$j$::jsonb,
 $j$["Which of our companies buys it?","Who is at the site on closing day?"]$j$::jsonb),
(7, 'Making it a Mighty Wash',
 'Move the site, its team and its members over without losing them.',
 $j$[{"title":"Our systems","items":["Add the site to Operator, its region and the maps","FlexWash set up, and members moved","Team in iSolved","Location in QuickBooks","Cameras","Store login"]},
 {"title":"The site","items":["Repairs that can't wait","Signs and menu","Wash packages and prices","Chemicals","Uniforms"]},
 {"title":"The team","items":["Meet everyone on the first day","Offers to the people we're keeping","General Manager and Regional Manager named","Mighty Wash Academy training"]},
 {"title":"Customers","items":["Tell members what changes and what doesn't","Honor gift cards and prepaid washes","Take over the Google listing"]}]$j$::jsonb,
 $j$["Do we rebrand right away or later?","Do members keep their price, and for how long?","Does the site stay open while we switch?"]$j$::jsonb),
(8, 'First 100 days',
 'Check that the wash is doing what we paid for, and fix it fast if it isn''t.',
 $j$[{"title":"Watch every week","items":["Cars and sales against what we expected","Members kept, lost and joined","Labor hours against the labor plan","Downtime and repairs"]},
 {"title":"Get done","items":["First Site Audit","The rest of the repair list","Regular check-ins with the General Manager and Regional Manager"]},
 {"title":"Look back","items":["Compare the real numbers with the ones we bought on","Write down what we'd do differently, and update this playbook"]}]$j$::jsonb,
 $j$["What number tells us the deal is working?","Who reports on it, and to whom?"]$j$::jsonb)
) as p(sort, title, purpose, sections, questions)
where a.id = '54f3e299-1f61-4ed2-9921-3d02160b72e6';
