// Turns a site's filled-in "Tunnel Equipment Measurements" form into its tunnel, in both
// places: Tunnel Configuration (tunnel_configurations) and Maintenance Inventory's Tunnel
// tab (mi_tunnel_layouts / mi_tunnel_items), from the same numbers so they agree.
//
//   node scripts/tunnel-forms/build.mjs scripts/tunnel-forms/mw13.json > mw13.sql
//
// The SQL runs in one transaction, refuses to touch a site that already has a tunnel in
// either place, and links each shape to the site's machine of that type.
//
// The form gives one number per piece: how far from the tunnel's front it starts (before
// the front is negative). So every piece starts exactly there, which is the Start box on
// Tunnel Configuration. How long a piece is and where it stands across the tunnel are not
// on the form: those are the standard drawing's.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ACCOUNT = '54f3e299-1f61-4ed2-9921-3d02160b72e6' // Mighty Wash
const WIDTH = 16

export function feet(text) {
  const m = /^\s*(-?)\s*(\d+)\s*ft(?:\s+(\d+)\s*in)?\s*$/.exec(text)
  if (!m || Number(m[3] ?? 0) >= 12) throw new Error(`Not a distance: ${JSON.stringify(text)}`)
  return (m[1] ? -1 : 1) * (Number(m[2]) + Number(m[3] ?? 0) / 12)
}

const round = (v) => Math.round(v * 100) / 100

// One piece. type is the machine it stands for (equipment.type, from MaintainX); nth picks
// the second machine of a type that has two. suggest names a type without linking it.
export function build(form) {
  const d = form.distances
  const pieces = []
  const add = (preset, kind, label, start, w, h, z, y, side, more = {}) => pieces.push({ preset, kind, label, start: feet(start), w, h, z, y, side, ...more })
  const pair = (preset, kind, label, start, w, h, z, y, types) => {
    add(preset, kind, label.replace('#', 'DS'), start, w, h, z, -y, 'ds', { type: types[0] })
    add(preset, kind, label.replace('#', 'PS'), start, w, h, z, y, 'ps', { type: types[1] })
  }
  const arch = (preset, label, start, more = {}) => add(preset, more.kind ?? 'arch', label, start, more.w ?? 1.5, WIDTH, 12, 0, 'both', more)

  // The conveyor goes first, so everything else is drawn on top of it.
  const from = feet(d.conveyor)
  add('conveyor', 'conveyor', 'Conveyor', d.conveyor, form.conveyor_end_ft - from, 1.6, 0.8, -3, 'ds', { type: 'Chain' })
  // Its rollers lead onto the conveyor, so it is drawn up to where the conveyor starts.
  add('correlator', 'correlator', 'Correlator', d.correlator, from - feet(d.correlator), 3, 0.6, -3, 'ds')
  // The conveyor's entrance door is 3 ft in from its end (three/models/conveyorParts.ts
  // doorInset), and the roller up is centered on it.
  add('roller_up', 'roller_up', 'Roller Up', d.roller_up, 2 * (from + 3 - feet(d.roller_up)), 3, 1, -3, 'ds', { type: 'Roller Up Assembly' })
  // Beside the lane, bug spray outside of the guns, so two at one distance both show.
  for (const [side, s] of [['ds', -1], ['ps', 1]]) {
    const S = side.toUpperCase()
    add('prep_guns', 'prep_unit', `Prep Guns ${S}`, d.prep_guns[side], 4, 3, 6, s * 11.2, 'outside', { type: 'Prep Gun Unit' })
    add('bug_prep', 'prep_unit', `Bug Spray ${S}`, d.bug_spray[side], 5, 3.5, 5, s * 16, 'outside', { type: 'Bug Prep Unit' })
  }
  add('photo_eyes', 'photo_eye', 'Photo Eyes', d.photo_eyes, 1, WIDTH, 5, 0, 'both', { type: 'Photo Eyes (Entrance)' })
  arch('presoak_arch', 'Presoak Arch', d.presoak_arch)
  d.top_brushes.forEach((at, k) => add('top_brush', 'top_brush', `Top Brush ${k + 1}`, at, 3.5, 13, 13, 0, 'center', { type: `Top Brush ${k + 1}` }))
  pair('wheel_brush', 'wheel_brush', 'Wheel Boss #', d.wheel_boss, 4, 2.2, 2, 6.3, ['Wheel Boss DS', 'Wheel Boss PS'])
  d.short_brushes.forEach((at, k) => add('short_brush', 'short_brush', `Short Brush ${k + 1}`, at, 2.5, 9, 12, 0, 'center', { type: 'Short Brush', nth: k + 1 }))
  d.wraps.forEach((at, k) => pair('wrap', 'wrap', `Wrap # ${k + 1}`, at, 5, 5, 8, 4.6, [`Wrap Driver Side ${k + 1}`, `Wrap Passenger Side ${k + 1}`]))
  // Arches the form puts within a foot of each other are drawn thin enough to stand apart.
  // At the very same distance the second goes right behind the first.
  arch('foam_arch', 'Triple Foam Arch', d.triple_foam_arch, { w: 0.75 })
  const shared = feet(d.ceramic_arch) === feet(d.triple_foam_arch)
  arch('protect_arch', 'Ceramic Arch', d.ceramic_arch, { w: 0.75, shift: shared ? 0.75 : 0 })
  arch('hp_arch', 'High-Pressure Arch', d.high_pressure_arch, { kind: 'blaster', type: 'High Pressure Blaster', w: 0.8 })
  arch('rinse_arch', 'Rinse Arch', d.rinse_arch, { suggest: 'R.O. Rinse' })
  arch('protect_arch', 'Graphene Arch', d.graphene_arch)
  arch('protect_arch', 'Wax Arch', d.wax_arch)
  arch('spot_free_arch', 'Spot-Free Rinse Arch', d.spot_free_arch, { type: 'Spot Free Rinse' })
  // MacNeil's Gloss Boss is a tire shine applicator.
  pair('tire_shine', 'tire_shine', 'Gloss Boss #', d.gloss_boss, 3, 1.6, 1.5, 6.6, ['Gloss Boss DS', 'Gloss Boss PS'])

  // Zones run from one measured piece to the next one that starts a new stage.
  const end = Math.ceil(Math.max(...pieces.filter((p) => p.kind !== 'conveyor').map((p) => p.start + p.w))) + 1
  const cuts = [['Prep', -20], ['Entrance', Math.floor(from)], ['Wash', Math.floor(feet(d.top_brushes[0])) - 1], ['Rinse and protect', Math.floor(feet(d.high_pressure_arch)) - 1], ['Dryers', end], [null, form.length_ft]]
  const zones = cuts.slice(0, -1).map(([name, x], k) => ({ name, x_from: x, x_to: cuts[k + 1][1] }))
  const zoneAt = (x) => zones.find((z) => x >= z.x_from && x < z.x_to)?.name ?? null

  const placed = pieces.map((p) => ({ ...p, w: round(p.w), x: round(p.start + (p.shift ?? 0) + round(p.w) / 2) }))
  return {
    config: placed.map((p) => ({
      id: `form-${p.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, preset: p.preset, kind: p.kind, label: p.label,
      x_ft: p.x, y_ft: p.y, w_ft: p.w, h_ft: p.h, z_ft: p.z, side: p.side,
    })),
    zones,
    drawing: placed.map((p, k) => ({
      kind: p.kind, label: p.label, x_ft: p.x, y_ft: p.y, w_ft: p.w, h_ft: p.h, rotation: 0, side: p.side,
      zone: p.kind === 'conveyor' ? null : p.side === 'outside' ? 'Prep' : zoneAt(p.x), match_type: p.type ?? p.suggest ?? null, link: !!p.type, nth: p.nth ?? 1,
      sort_order: k, props: { preset: p.preset, z_ft: p.z },
    })),
  }
}

export function sql(form) {
  const { config, zones, drawing } = build(form)
  const site = Number(form.site)
  const mw = `MW${String(site).padStart(2, '0')}`
  const note = `From ${mw}'s Tunnel Equipment Measurements form, ${form.measured_on}.`
  return `-- ${mw}: its tunnel from the Tunnel Equipment Measurements form of ${form.measured_on}, in
-- Tunnel Configuration and in Maintenance Inventory. Made by scripts/tunnel-forms/build.mjs.
-- It stops, changing nothing, if ${mw} already has a tunnel in either place.
begin;

do $do$
declare
  acct constant uuid := '${ACCOUNT}';
  v_site uuid;
  v_layout uuid;
  v_asset uuid;
  it jsonb;
begin
  begin
    select id into strict v_site from public.locations
    where account_id = acct and not archived and name ~ '[0-9]' and substring(name from '[0-9]+')::int = ${site};
  exception
    when no_data_found then raise exception 'No site numbered ${site}.';
    when too_many_rows then raise exception 'More than one site is numbered ${site}.';
  end;
  if exists (select 1 from public.tunnel_configurations where location_id = v_site and tunnel_no = 1) then
    raise exception '${mw} already has a saved Tunnel Configuration. Nothing was changed.';
  end if;
  if exists (select 1 from public.mi_tunnel_layouts where location_id = v_site and tunnel_no = 1) then
    raise exception '${mw} already has a tunnel drawing in Maintenance Inventory. Nothing was changed.';
  end if;

  insert into public.tunnel_configurations (account_id, location_id, tunnel_no, name, length_ft, width_ft, notes, items)
  values (acct, v_site, 1, 'Tunnel 1', ${form.length_ft}, ${WIDTH}, $t$${note}$t$, $j$${JSON.stringify(config)}$j$::jsonb);

  insert into public.mi_tunnel_layouts (account_id, location_id, tunnel_no, name, is_template, length_ft, width_ft, zones)
  values (acct, v_site, 1, 'Tunnel', false, ${form.length_ft}, ${WIDTH}, $j$${JSON.stringify(zones)}$j$::jsonb)
  returning id into v_layout;

  for it in select value from jsonb_array_elements($j$${JSON.stringify(drawing)}$j$::jsonb) loop
    v_asset := null;
    if (it ->> 'link')::boolean then
      -- As mi_tunnel_apply does: a machine before a component, by name.
      select e.id into v_asset from public.equipment e
      where e.account_id = acct and e.location_id = v_site and e.status <> 'retired' and lower(e.type) = lower(it ->> 'match_type')
      order by e.parent_asset_id is not null, e.name
      offset (it ->> 'nth')::int - 1 limit 1;
    end if;
    insert into public.mi_tunnel_items (layout_id, account_id, kind, label, x_ft, y_ft, w_ft, h_ft, rotation, side, zone, match_type, asset_id, sort_order, props)
    values (v_layout, acct, it ->> 'kind', it ->> 'label', (it ->> 'x_ft')::numeric, (it ->> 'y_ft')::numeric, (it ->> 'w_ft')::numeric, (it ->> 'h_ft')::numeric,
      (it ->> 'rotation')::smallint, it ->> 'side', it ->> 'zone', it ->> 'match_type', v_asset, (it ->> 'sort_order')::int, it -> 'props');
  end loop;

  -- Each machine's history says it went on the drawing, as a save in the app does.
  insert into public.mi_equipment_events (account_id, location_id, equipment_id, action, actor_name, note)
  select distinct acct, v_site, i.asset_id, 'diagram_linked', 'Operator', $t$${note}$t$
  from public.mi_tunnel_items i where i.layout_id = v_layout and i.asset_id is not null;
end
$do$;

commit;

-- What was saved: every piece, where it starts, and the machine it is linked to.
select i.label, i.x_ft - i.w_ft / 2 as starts_ft, i.zone, e.name as machine
from public.mi_tunnel_items i
join public.mi_tunnel_layouts l on l.id = i.layout_id
join public.locations s on s.id = l.location_id
left join public.equipment e on e.id = i.asset_id
where s.account_id = '${ACCOUNT}' and not s.archived and s.name ~ '[0-9]' and substring(s.name from '[0-9]+')::int = ${site} and l.tunnel_no = 1
order by i.x_ft - i.w_ft / 2, i.y_ft;
`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(sql(JSON.parse(readFileSync(process.argv[2], 'utf8'))))
}
