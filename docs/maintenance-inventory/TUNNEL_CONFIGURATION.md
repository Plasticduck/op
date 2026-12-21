# Tunnel Configuration

Maintenance > Tunnel Configuration (`/app/tunnel-configuration`), built 2026-12-10. Each
site lays out its tunnel on the blank 150 ft express tunnel template by dragging
equipment onto it. The sheet copies Kevan's template: a title block, a top view and a
side view each with the 150 ft dimension line and 5 ft ruler, and the project / date /
sheet footer. The equipment comes from the express tunnel rendering he shared. It is a
layout only: nothing links to machines yet. The layouts are kept so Maintenance
Inventory can use them later (see the last section).

## Using it

- **Who:** Admins, managers and technicians have it in the nav and can change layouts.
  Anyone else the super admin grants it to can view a site's layouts but not save
  (`accessNotes.ts` says so in the access editor).
- Pick a site, then a tunnel. **Add tunnel** is for a site with more than one car wash
  (up to 9 per site). The name and length (40 to 400 ft, 150 by default) are per tunnel.
- **Place:** drag a piece from the palette onto either view (mouse or pen), or click it
  and then click the tunnel (that is also how touch screens place, since a finger
  scrolls the palette). A faint copy shows where it will land.
- **Change:** drag to move (the side view moves along the tunnel only), the handles on
  the picked piece stretch it, arrow keys nudge (Shift: 5 ft, Alt: a tenth), Delete
  removes, Ctrl+D duplicates, Ctrl+Z / Ctrl+Y undo and redo, Ctrl+S saves. The bar above
  the sheet edits the picked piece's name, start, length, width and height, and adds a
  copy on the other side of the tunnel for side pieces.
- **Use the standard layout** fills the template with a standard express tunnel in the
  rendering's order (prep, entrance, wash, rinse and protect, dryers, exit, the equipment
  room and vacuums on the passenger side). On a tunnel that isn't 150 ft, everything past
  the entrance moves in proportion.
- Names: a name that fits goes inside its piece; pieces in the tunnel get a callout
  outside the wall, and a wall to wall or center piece whose name doesn't fit above the
  tunnel gets it below; a name that would still overlap another is left off (it's in the
  tooltip and the list). The picked piece's name always shows. **Zoom** (Fit, 150%, 200%) helps
  on a laptop.
- Leaving or switching site or tunnel with unsaved changes asks first.

## Placement rules (`layout.ts`)

Feet, in the Maintenance Inventory drawing's frame: x along the tunnel from the entrance,
y across it from the centerline, driver's side negative (drawn on top), x/y the center,
w along, h across, z the height the side view draws. Each palette piece has a place:

| place | pieces | rule |
|---|---|---|
| across | arches, photo eyes, sensor, dryers | spans wall to wall: y = 0, h = tunnel width |
| center | top brushes, mitter curtain | hangs over the middle: y = 0 |
| wall | brushes, wraps, conveyor, rollers, tire shine | inside the tunnel; its side comes from where it's dropped, and a name ending DS / PS follows it |
| free | prep, pay, equipment room, vacuums, areas, text | anywhere on the sheet (side `outside`) |

The sheet has 20 ft before the entrance and after the exit, 20 ft beside the driver's
side and 34 ft beside the passenger side. The side view shows what stands in the
tunnel's footprint, seen from the passenger side, driver's side pieces fainter.

## Data

`tunnel_configurations` (migration 0284): one row per site and tunnel number
(`unique (location_id, tunnel_no)`), with `name`, `length_ft`, `width_ft` (16, not
editable yet), `notes` (unused so far), and `items`, a jsonb array of
`{ id, preset, kind, label, x_ft, y_ft, w_ft, h_ft, z_ft, side }` (at most 400). A save
sends the whole layout with the version it started from (`.eq('version', v)`); a
trigger bumps the version and sets `updated_by` / `updated_at`, and keeps the row's
company, site and creator. A save that matches no row means someone else saved first:
the page says so and offers Reload. RLS: anyone at the site reads
(`auth_has_location`); writes need `auth_is_manager_plus()` (which includes
technicians, migration 0043). Items are read through `cleanItems`, which drops anything
malformed.

## Code

`src/features/maintenance/tunnelconfig/`:

- `TunnelConfigurationPage.tsx`: site and tunnel, loading, saving, the unsaved-changes
  guards, keyboard, placing from the palette.
- `TunnelSheet.tsx`: the template with both views (SVG in feet), moving and resizing.
- `catalog.tsx`: the palette (`PRESETS`), each piece's top and side drawing, and the
  standard layout. Top drawings reuse `inventory/tunnel/shapes.tsx` where the kind has
  one.
- `layout.ts`: types, sheet size, placement, names, `cleanItems`. `labels.ts`: where
  names go. `useLayoutEditor.ts`: undo and redo. `EquipmentPalette.tsx`,
  `ItemInspector.tsx`, `EquipmentList.tsx`, `svgPoint.ts`.
- Queries: `src/lib/queries/tunnelConfigurations.ts`.

## From a site's measurement form (`scripts/tunnel-forms`)

Sites send in a "Tunnel Equipment Measurements" form: how far each piece starts from the
front of the tunnel, negative before it. `build.mjs` turns one into the same tunnel in
both places, this page and Maintenance Inventory's Tunnel tab:

```bash
node scripts/tunnel-forms/build.mjs scripts/tunnel-forms/mw13.json > scripts/tunnel-forms/mw13.sql
```

- For another site, copy `mw13.json` and fill in its numbers as written on the form
  (`"16 ft 3 in"`, `"-8 ft 2 in"`), without the names of the people on it.
- Every piece starts exactly at the form's number (the Start box here). The rest isn't on
  the form: sizes and places across the tunnel are the standard drawing's, and
  `length_ft` and `conveyor_end_ft` are set in the JSON. MW13's 150 and 130 ft are
  placeholders until someone measures them. Equipment the form doesn't list (dryers,
  roller down, equipment room, vacuums) is left off.
- The SQL is one transaction. It stops, changing nothing, if the site already has a
  tunnel 1 in either place, links each shape to the site's machine of that type (machines
  before components, retired ones skipped), and ends by listing what it saved.

## Taking it into Maintenance Inventory

The frame, units and width match the Tunnel tab's drawings, so a layout becomes an
`mi_tunnel_save` call almost field for field:

```ts
miTunnel.save({
  location_id, tunnel_no, name, length_ft, width_ft, zones: [],
  items: items.map((i, k) => ({
    kind: i.kind, label: i.label, x_ft: i.x_ft, y_ft: i.y_ft, w_ft: i.w_ft, h_ft: i.h_ft,
    rotation: 0, side: i.side, zone: null, match_type: null, asset_id: null, sort_order: k,
    props: { preset: i.preset, z_ft: i.z_ft },
  })),
})
```

- Text pieces are kind `label` and areas `room`, as there.
- Kinds the Tunnel tab has no drawing for yet: `pay_station`, `gate_arm`,
  `wheel_blaster`, `mitter`, `vac_station`. `shapeFor` draws them as plain equipment
  until `shapes.tsx` (and a 3D builder) gets them, or map them to `equipment`.
- Linking shapes to machines (`asset_id`, `match_type`) is the Tunnel tab's job, as is
  writing: `mi_tunnel_save` needs Maintenance Inventory access (`mi_members`), which
  most people building layouts here don't have.

Not built: printing or a PDF of the sheet, live updates while someone else edits,
editing the tunnel width.
