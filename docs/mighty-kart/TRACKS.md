# Mighty Kart: building a track

What a track author needs to know, written by the people who built each part of the game. Read NOTES.md first for the
axes (y up, yaw 0 faces +z, yaw grows turning LEFT, lat is metres LEFT of the centre line, a map is drawn with +x right and
+z DOWN the page) and PROPS.md for the scenery list. Every claim here was true when the second round of work ended; the
tools (scripts/cart/track.mjs, tour.mjs, props-sheet.mjs) are the final word.

## The rules: jumps, gaps, hills, items (game/sim)

**Placing a ramp**
`ramps: [{ at, power?, gap?, lat? }]`. `at` is the lip as a fraction of the lap; the wedge runs back from it.

| Power | Wedge |
| --- | --- |
| under 0.7 | 6 m |
| 0.7 to 1.2 | 7.5 m |
| 1.3 to 1.8 | 9 m |
| 1.9 and over | 10.5 m |

- Find a place first: `node scripts/cart/track.mjs <id> --quick --where 1` (or `--where 0.6`, or `--where 1:14` for a 14 m gap). It lists the stretches where that ramp passes, about 20 s a track.
- Try without editing: `--ramps 0.3:1:0,0.62:1.2:14` (narrow: `at:power:gap:lat0:lat1`).
- Check for real: `node scripts/cart/track.mjs <id> --race --map out.png`. Any ERROR under a ramp fails the track.

**Power (Basic / Deluxe / Mighty)**

| Power | In the air | Flies | Peak | Mighty with a boost |
| --- | --- | --- | --- | --- |
| 0.6 | 0.69 s | 17 / 21 / 25 m | 2.3 m | 39 m |
| 0.8 | 0.82 s | 20 / 25 / 29 m | 2.9 m | 37 m |
| 1 | 0.95 s | 24 / 29 / 34 m | 3.7 m | 43 m |
| 1.2 | 1.08 s | 27 / 33 / 38 m | 4.6 m | 48 m |
| 1.4 | 1.21 s | 30 / 37 / 43 m | 5.6 m | 54 m |
| 1.6 | 1.34 s | 34 / 41 / 48 m | 6.8 m | 60 m |

- Range is 0.4 to 2.2 (2.2 is 1.7 s and 11 m up: too much for most places).
- These hold on a steady climb or descent as well as on the level: the lip throws a kart against the slope it stands on.
- Where the slope changes under the flight (a ramp just before a brow or a dip), the flight runs longer or shorter. The tool prints the real figures.

**Where it can go**
- A straight or a gentle bend, about 75 m radius or more, from the wedge to the end of the flight. Smaller ramps fit more places.
- The tool refuses a ramp when a kart is carried more than 30% of the half-width sideways in the air, or a kart in a side lane lands within 0.6 m of the edge.
- Keep clear from 4.5 m before the wedge to the boosted Mighty figure above plus 9 m (about 52 m past the lip at power 1):
  - no tunnel roof anywhere in it;
  - no wall starting or stopping in it (a wall along the whole stretch is fine);
  - no animal, gust or dust devil;
  - no other ramp. The next ramp's wedge needs 24 m of run-up after that stretch.
- No bridge under the wedge or the gap.
- The grid (last 30 m before the line) cannot stand on a wedge or a gap; flying over the line is fine.
- No unrailed drop (`drops`) beside a flight: a kart askew comes down off the edge. The tool refuses it.

**Gaps**
`gap` is metres of missing road after the lip, 30 at most. The ground beside the road is gone too, out to the fence, so nobody drives round: a kart that tries falls and is rescued. Every kart that reaches the lip is thrown across at 18 to 24 m/s or more.

| Gap | Flies like power |
| --- | --- |
| up to 10 m | as asked (0.7 at the least) |
| 14 m | 1.1 (0.9 if you asked for 0.6) |
| 18 m | 1.2 |
| 22 m | 1.5 |
| 26 m | 1.7 |
| 30 m | 2.0 (9 m up, 58 m at Mighty) |

- A long gap makes the flight bigger than `power` asks. For a normal-looking jump keep gaps to 18 m or less.
- A gap ramp is always the full width (`lat` is ignored).
- A gap ramp fits in more places than a plain one: over a gap the kart's nose is held to the road's line.
- A gap on a descent flies about a tenth longer than on the level.
- A rescue sets a kart down 24 m before the wedge on the centre line. Keep that run-up straight and free of obstacles.
- No boost strip in a gap.

**Narrow ramps**
`lat: [a, b]`, from -1 (right edge) to 1 (left). Only a kart whose middle is inside flies; beside it the kart drives on.
- The high side of the wedge is a wall a kart slides along. The low side (under 0.7 m) can be mounted from beside.
- Leave 3.4 m or more of road on one side, or CPU racers all take the ramp.
- Better CPU racers take it more often (30% to 90%).

**Rewards and items**
- Every lip gives a small boost. The hop button on the wedge or just after the lip is a trick: a bigger boost on landing.
- The button held through the flight lands a steering kart in a drift.
- An item row placed up to about two thirds of the Deluxe flight past a lip hangs in the air on the flight path. The tool notes it, or refuses it if one class passes more than 2.4 m off it.
- Beside a narrow ramp the boxes stay on the ground.
- A boost strip under a flight is wasted; the tool notes it.

**Hills**
- A kart loses 4.5% of top speed per 10% of climb and gains the same going down, counted up to 30%.
- The tool notes slopes over 20% and fails a track over 35%.
- A crest throws a kart only when the slope falls away fast. As a guide, +12% to -12% inside about 7 m at Deluxe; faster classes need less. Smooth hills, even at 30%, do not throw anyone.
- The tool lists every crest that throws a kart, per class, with time, distance and height. For a dependable jump use a ramp.
- No crest in a tunnel: the simulation has no ceiling. The tool notes one that throws a kart over 2 m up under a roof.
- No crest in the last few metres before a ramp: the kart must be on the wedge, or within 1.2 m above it, to be thrown.

## The road and the land (game/render/coursemesh.ts)

WHAT IS FLAT. Road half-width hw, then the run-off at exactly road height out to hw + margin + 2.5 m (margin defaults to 16), then a 3.5 m bank, then relief. Props with |off| <= margin + 2 stand on the flat (not beside a gap or on the drop side of a cliff: see "What the tracks taught" at the end). heightAt gives the surface you see (never lower than 0.25 m under water).

HILLS. Give points a y: the land follows the road (it blends nearby road heights), so a climb sits on rising ground with banks and cuttings made for you (tried with climbs to 28 m: fine). theme.hills and hillScale only shape the far land. Keep two stretches with a big height difference at least 55-60 m apart centre to centre; closer than that each run-off is cut at the line halfway between and a kart can drive off its edge into the air.

WATER. `water: { y }` is the surface height. Keep every road at least 0.8 m above it.

RIVER. `river: { points: [[x, z], ...], width }`, needs `water` (without it you get a dry wash 5 m deep). The water's edge is width/2 from the line (it wanders about 14 percent either way), 2.6 m deep in the middle; banks climb over 1.5 x the height of the land above the water (5 to 45 m). Run the first and last points 400+ m past the track so the ends are in the haze.
LINING IT UP WITH A BRIDGE. Land that carries road and run-off is never cut, so a river drawn across plain road is dammed by it and looks wrong: every crossing must be in `bridges` or be a ramp's `gap`. Put a river point at the middle of the bridge (node scripts/cart/track.mjs <id> --map shows lap tenths; in the viewer window.__cartView.course.at(course.indexAt(frac), 0, out) gives x, z). Make the bridge at least river width + 2 x max(3, 1.2 x (deck height - water y)) long: 44 m of river under a deck 12 m above water wants a bridge of about 73 m. Shorter and the river is pinched at the abutments. Cross roughly square.
NO RIVER DRAWN? A bridge or gap with nothing under it gets a gorge by itself, square to the road through its middle: a river if the track has `water`, else a dry canyon (floor 12 m under a bridge, 15 m under a gap). CHANGED: it is straight only for the first 35 m or so each side of the crossing, then wanders like a creek (up to about 50 m off its line far out), until other road is in its way or the horizon. So do not place props by guessing where a straight ditch would be: look at the bird's-eye picture, or draw a `river` when you need it in an exact place. Two crossings that face each other (within 600 m, each within about 45 degrees of square to the line between them, no road between) share one river, which bows up to about 25 m between them. Waco works this way today. A gap's creek that meets a river joins it like a tributary.

PONDS. `ponds: [[x, z, radius], ...]`, needs `water`. Keep the centre at least radius + hw + margin + 12 m from any road or the road's land pushes into it.

BRIDGES. Over 50 m long they get stone towers and cables. Deck is the road plus a 1.1 m sidewalk each side; piers about every 22 m.

JUMPS. `ramps: [{ at, power, gap, lat }]`. Wedge length 5 + 2.5 x power m, lip height 0.9 + 0.7 x power m. The face is four yellow arrowheads across, pointing ahead. Full-width ramps get arrow boards on poles 1.3 m outside the road; a narrow one (`lat`) gets cones. JUMP is painted 9 m before the wedge (left out if a boost strip is there: keep strips and other ramps out of that stretch anyway). With a `gap`, road, shoulder and run-off are gone across it on both sides (the whole width, not just the asphalt): do not place props within the gap's length either side, and do not put another stretch of road in the canyon's way within about 60 m. The track checker refuses a ramp in a sharp bend, under a roof, on a bridge, by a wall end or too near another. Try one without touching a file: tour.mjs <track> --ramps at:power:gap.

ICE, MUD, OIL (`patches`). NEW LOOK: each draws as a textured spill 0.25 m wider than its `lat` range each side, with ragged sides, its last 4.5 m at each end a little narrower. The texture repeats every 6 m. Make a patch at least 12 m long (about 0.014 of a 900 m lap) so it reaches full width; the slowed area in the rules is still the whole rectangle.

DROPS. The cliff face starts 0.7 m outside the road's edge on that side and falls about 17 m (to a lake when the track has water); the far side climbs back 50 to 170 m out. No run-off and no kerb on that side. From a kart the drop shows mostly as a missing verge: put it on the outside of a bend, or where the road looks across it, to sell the height.

WALLS. Open-air walls draw as 1 m barriers 0.5 m outside the road with MIGHTY WASH and chevron boards (checked both ways round). No kerb is drawn on a walled side.

CAVES. The hill is about 77 m wide (hw + margin + 14.5 each side) and 15 m tall, with a rock face at each mouth. Keep other road 45 m or more from a cave's centre line. Inside, the floor reaches hw + 2.4 m each side: props at |off| up to about 2 are inside the bore; anything further out along a cave is buried in the hill.

WASH TUNNEL. All seven stations need 30 m or more (0.012 to 0.055 of a 900 m lap is fine; shorter and every second station is dropped). A pole sign stands 4.5 m before the entrance, 9 m off the road on one side: leave that spot clear. The gantry's legs stand at hw + 2.6 either side of the start line.

AUTOMATIC PAINT AND KERBS. Kerbs: inside of any bend tighter than about 77 m radius, outside too under about 33 m. Turn arrows 22 m before bends tighter than 50 m, straight arrows every 70 m or so of straight, tyre marks into each such bend, drains every 55 m. None of it is drawn in tunnels, on bridges, over gaps, near boost strips or ramps, or on the last 36 m before the line (the grid).

THEME COLOURS USED. ground, ground2 (land), shoulder (gravel; mixed toward grey stone in green themes), road, roadLine (edge lines; the centre dashes are yellow), curbA, curbB (kerbs and barrier boards), water, fog. Rock is the theme's own `rock` where it names one (Waco's white limestone), else pale stone in green themes, grey under snow, the ground's own red or tan elsewhere. Loose boulders (the 'rock' prop) take the theme's `boulder` pair where it has one, else the horizon tints `near` and `far`: give a new green or dusk theme a `boulder`, or its rocks come out green or purple. CHANGED: the snow ground now really is the theme's near-white (it rendered grey before, a painting bug), and every other ground is a shade cleaner: judge snow-track props against a bright ground.

NEW IN textures.ts for anyone building meshes: patchTexture('ice' | 'mud' | 'oil') (u across the spill, v along, 6 m a repeat, alpha-cut sides); rampTexture is now 256 x 128 with four arrowheads across u; groundTexture sets userData.mean (its average colour). Painting your own: fade a gradient to the SAME colour at alpha 0, never to 'rgba(0,0,0,0)', or pale colours go grey. Already there: mixHex, gravelTexture, rockTexture, waterTexture, paintTexture with PAINT and paintCell, barrierTexture, washWallTexture, washFloorTexture, foamTexture, washSignTexture with WASH_SIGNS and washSignCell, bannerTexture, flagTexture. In batch.ts: Strip (a ribbon built ring by ring, vertices [x, y, z, u, v, r, g, b]) and Quads (loose textured quads with their own corner of a sheet).

## The sky and the painted horizon (game/render/backdrop.ts, skypaint.ts, themes.ts)

The backdrop already supplies the far country, so 3D props need not repeat it beyond the fog: elevators, water towers, pumpjacks, derricks, turbines, mesas, mountains and town skylines are painted on the horizon, standing up to about 12 degrees above eye level. Anything you place nearer than fogFar draws in front of it.

Where the painted landmarks are, in degrees from the sun's bearing (the sun's bearing is atan2(sunDir.x, sunDir.z); "right" is to your right as you face the sun):
- Lubbock: town 118 right.
- Midland: Tall City 40 right; gas plants with flares (now flame shapes) 64 left and 128 right.
- Hobbs: blue ranges centred 150 left and 46 right.
- Waco: tall tower and town 96 right; two silos 52 left.
- Carlsbad: the Guadalupe reef's cliff 62 left of the sunset, its back running 104 degrees to the right of that; a thin moon 40 right, lit side toward the sunset.
- Big Spring: lone peak 72 right; thunderstorm with rain and lightning 112 left (the painted mesas are low for about 30 degrees round it, so do not expect tall painted mesas there); refinery about 34 left.
- Dalhart: freight train 60 right.
- Arenas: towns 60 right and 120 left; a full moon 152 round from the sunset.

Theme fields the sky reads:
- `sky` (SkySpec, themes.ts): scene, sunAlt (how high the sun is DRAWN; the light still comes from sunDir), sunSize, glow and glowSpan, cloudLit, cloudBody, cloudShade, cloudAway, drift (degrees a second), dusk, stars, moon, haze.
- `clouds`: how many cumulus (clouds / 8) on plains, mesa, river and windfarm, and the count of dusk heaps on cavern and lot.
- `fog`: the haze colour of the sky's foot and of every band. Change it and the sky follows, but look at the horizon afterwards.
- `skyTop`, `skyMid`, `skyLow`, `far`, `near`, `sun`, `sunDir`, `ground`, `caveFog`. On the snow theme `skyTop` is no longer shown: the dome above the cloud band takes the cloud deck's colour.
- `cloud` and `horizon` are not read by the sky.

A new theme needs three things: a `sky` in themes.ts, a `case` in both paintClouds and paintHorizon (skypaint.ts), and an entry in LIFE (backdrop.ts).

Limits:
- The dome hangs 1,500 m out, so the camera's far plane must stay above about 1,600.
- buildBackdrop's signature and the Backdrop interface are unchanged.
- The sky costs 7 to 9 draw calls and about 2,000 triangles in every frame; count that in your budget.
- Backdrop meshes use renderOrder -30 to -2; keep world objects at 0 or above.
- The painted horizon sits at eye level. From a stretch of track well above the surrounding land, a strip of plain fog colour shows between the land's rim and the painted horizon (a few degrees tall from 60 m up). Keep high ground ringed by nearer scenery, or wait for the coursemesh change in the requests.
- dispose() now empties the sky's canvases; nothing outside backdrop.ts should hold on to them.

## Scenery (game/render/props*, see PROPS.md for every name)

Read docs/mighty-kart/PROPS.md first: every name with size, facing, text, seed, triangles, distance from the road, and the new "Hills" and "Wires" sections.

CONVENTIONS
- A prop's +z faces the road; seen from the road its +x is to your right. `off` is metres from the road's EDGE (positive left of travel, negative right).
- `town.` buildings stand BEHIND their origin (origin = middle of the front edge), so `off` is the clear gap to the building. Most `side.` and all plain-named props stand ON their origin.
- Karts can drive 16 m off the road and pass through scenery: solid-looking things at `off` 17 or more (or behind a wall); small furniture 1.5 to 6; landmarks 30 to 120.
- Signs a driver reads turn to face oncoming cars on either side by themselves; their posts are behind them. Arrow boards and chevrons go on the OUTSIDE of a bend (arrow_left on the right of the road, negative `off`). Do not give these a `turn`: it turns the face too.
- Water tower names are swung to meet the cars by themselves.
- Spanning props read the road's width: place with `off` 1.5 to 8.
- `text`: capitals. Several names with '|' ('HARDWARE|CAFE|DRUGS|BOOTS'), a second line with '\n'.
- Dusk themes (oilpatch, cavern, lot) light windows and signs automatically.

HILLS (new)
- A prop stands at ONE height, the land's under its origin (within 18 m of the road's edge, the road's own height). It is not bent to the ground.
- Buildings, stands, towers, bins, buttes and billboards run 3 m into the ground, so a fall of up to 3 m across one shows foundation, not air. Rule: longest side times slope under 3 m.
- These want LEVEL land: town.stadium, town.car_lot, town.gas_station, side.parked_row, side.vacuum_bay, side.wash_queue, side.pay_kiosk, cotton, side.pivot, side.corral, town.overpass (its ramps), side.train and side.rail_track (dead level lines: lay them along a level straight).
- Try one on a slope first: `props-sheet.mjs --only <name> --slope 0.12`.

WIRES (changed)
- `side.powerline`, `side.pylon` and `pole` string only along their own run: place with `count` + `step` (poles 30 to 60 m apart, pylons 150 to 300). Two runs never join. A single pole has no wires.
- Poles placed one by one: list them in order with `seed: 0`, `seed: 1`, `seed: 2`. To carry a run on in a second entry, give it `seed:` the first entry's `count`.
- Round the outside of a bend the wire cuts the corner: keep poles 6 m or more out.

NAMES
town (main street): storefront, storefront_row, theater, hotel, bank, office_tower, office_block
town (civic): courthouse, church, school, fire_station, gazebo, depot, stadium, welcome_sign
town (highway strip): gas_station, diner, drive_in, motel, strip_mall, car_lot
town (houses): house_ranch, house_bungalow, house_two_story, house_adobe, mobile_home
town (farm): feed_store, coop, grain_bins, warehouse
town (New Mexico): adobe_shop, pueblo, mission
town (skyline): water_tower_ball, water_tower_legs, water_tower_stand, water_tower_old, radio_mast, overpass (spans)
side (crowds, race buildings): grandstand, bleachers, crowd_bank, spectators, pit_building, timing_tower, camera_tower, marshal_post, podium, tent, food_truck, jumbotron
side (across the road, all span): banner, start_gantry, arch_inflatable, guide_gantry, bunting, traffic_light, traffic_signal_span
side (signs): arrow_left, arrow_right, chevron_left, chevron_right, distance_board, speed_limit, warning_sign, stop_sign, guide_sign, city_limit, route_shield, mile_marker, historical_marker, sponsor_board, railroad_crossing, mailbox
side (barriers, furniture; made for runs with count/step): tyre_stack (5.4 m), hay_bales (4.6), cones (7.6), guard_rail (8), catch_fence (8), barrier (8), pennant_line (24), flag_row (13), floodlight, street_lamp, pit_gear, flagpole (text TX|NM|US|MW|CHECKER), windsock
side (car wash): tube_man, wash_pylon, pay_kiosk, wash_queue, vacuum_bay
side (vehicles): car, pickup, suv, van, bus, tractor, semi, parked_row
side (ranch, farm): pivot, stock_tank, hay_stack, cotton_module, ranch_gate, corral, powerline, pylon
side (railroad): rail_track (60 m pieces), train (300 m of its own track, 4 m behind its origin)
side (sky): blimp, crop_duster, balloon
plain names (unchanged names; * rebuilt): billboard*, watertower*, fence, pole*, sign*, grandstand*, tirewall*, arch*, cone, lamp, windmill, cotton, elevator, barn*, haybale, mound, pumpjack, tank, derrick, tower, yucca, pricklypear, mesquite*, rock, butte, skull, oak*, bluebonnets, silo, stalagmite, crystal, lantern, turbine, pine*, snowdrift, cattle*, house*, shop*, vacuum

COST
- A frame's budget is about 220 draw calls and 330,000 triangles; a bare track runs near 150,000 and 35 to 50. Scenery is drawn per 150 m square in view. Keep any one view under about 60,000 triangles of props (one of every prop down one street is 43,000).
- Typical building 150 to 450 triangles. Heavy: side.grandstand 1,794, side.train 1,150, town.car_lot 1,122, grandstand 1,090, cotton 924, side.corral 874, town.courthouse 846. tirewall is now 240.
- Draw calls: one per 150 m square in view for still shapes, one more per square in view that has flags or crowds, one per sheet of words, one for all logos, one for lamps and lit windows. Only these add calls of their own: side.train +2, side.blimp +2, side.railroad_crossing +2, side.crop_duster +1, side.balloon +1, town.radio_mast +1, windmill +1, pumpjack +1, turbine +1.
- The same words twice are painted once; forty different shop names cost forty patches of a sheet.

YOUR OWN LANDMARKS (props/<track>.ts): build with game/render/propkit.ts. Use `c.sign` / `c.art` / `c.band` / `c.logo` for words and pictures (never `c.words` + `c.panel`: a texture and a draw call each), `c.sway` for anything that flutters or bobs (never `c.part`), `plane` for flat patches, `walls` + `windows` / `door` / `awning` / `cornice` for buildings, `vehicle`, `person`, `crowd`, `flag`, `bunting`, `lightTower`, `beacon`, `strung`. `walls` at ground level already runs 3 m into the ground; use `footed(b, w, h, d, x, z, tint)` for plinths, slabs and piers, and start any other heavy thing that touches the ground 3 m below it. `c.flow` is 1 or -1 for which way the cars pass; a face they must read uses `ry = -c.flow * Math.PI / 2`, and its post goes behind it. `c.dusk` says the sun is low. Do not use `Batch.quad` in a prop: it ignores where the prop stands.

LOOKING: `node scripts/cart/serve.mjs --port <p> -- node scripts/cart/props-sheet.mjs --port <p> --out <dir> --set <town|side|base|yourtrack>` photographs the sheet and exits 1 if a prop warns; add `--street` to see them from a kart with frame costs, `--theme oilpatch` for dusk, `--slope 0.12` for a hillside, `--noroad` for an arena, `--text`, `--seed`, `--side -1`. Your own track's props appear on the sheet by themselves.

## Cameras, hazards as drawn, particles (game/render/view.ts, kartview.ts, entityview.ts)

**Intro camera (changed).** Two scenic shots, then the swoop.
- **Fly-in** toward a feature, taken in this order: each ramp's lip, 14 samples into the first bridge, each cave tunnel's entrance. The camera flies above the road from 87 m to 48 m before the place, 8 m up dropping to 5.2 m, inside 0.8 of the half-width.
- **Pan** past a landmark from the track's `props` list (never `scatter`). Worth: 3 for a prop named `<trackId>.<name>`; 2 for watertower, elevator, barn, windmill, derrick, pumpjack, tower, turbine, butte, silo, cavemouth, grandstand, billboard, tank; 1.5 for `town.*`; all times `scale` (capped at 2). The highest worth wins, nearer the road on a tie. It must stand 5 to 80 m from the road's edge.
- The pan camera flies on the far side of the road (0.6 of the half-width) from 69 m to 24 m before the landmark, 5 m rising to 8.5 m, looking mostly at a point 5 m above the ground at the landmark.
- Either kind is skipped if it sits in the first 9% or last 4% of the lap, or if any sample over the approach is roofed (48 samples for a pan, 60 for a fly-in). The two shots must be at least 14% of the lap apart.
- With no feature and no landmark it falls back to plain road at 34%, 67%, 50%, 80%, 20% of the lap.
- Anything spanning the road lower than about 9 m on those approaches is in the camera's way.
- To choose a track's opening picture: name the landmark `<trackId>.<name>` and leave 70 m of open road before it.
- **Last shot.** Starts 24 m from the player's grid slot on the kart's right, a little behind level with it, 9.5 m up, never further out than the road's edge plus 16 m, and swings in behind. Keep that side of the grid clear of tall scenery within 16 m of the edge.

**Chase camera (unchanged).** 6 m behind and 2.6 m above the kart (2.3 m under a roof), back to about 8 m on a boost or in the air. Arches and signs over the road need about 3.5 m of clearance.

**Title-screen cameras.** Posts stand at the road's edge plus 4.5 m (2.4 to 6 m up), plus 0.9 m (0.5 m up) and plus 9 m (12 m up), with ground height from `meshes.heightAt`. They never stand in or look into a roofed stretch. Finish cameras stay within the edge plus 2.5 m. Item boxes beside a finish straight can block the alongside finish shot.

**Hazards as drawn.**
- A cow grazes while it rests, 7 m beyond the road's edge on whichever side it last walked to, at its `at`. Keep both spots flat and clear of props, walls and drops.
- A rattler's coil sits 0.4 m inside the road's edge on its `lat` side. It rattles and rears from 32% to 50% of its cycle, then strikes up to 4.2 m across; the neck winds about 0.2 m either side.
- A dust devil is about 7.5 m tall, 1.2 m wide at its foot and about 5.3 m wide at the top, with a skirt of dust about 2 m out along the ground.
- Bats come as a leader and two followers. A snowman leaves a pile while it is down. Tumbleweeds and bats are hidden while they rest.

**Item boxes.** A 1.24 m crate at box height plus 1.5 m. Its shadow goes on the ground found by `course.sample` and is hidden over a hole, so boxes hung in a jump's flight path look right (seen on a test jump with a gap on Big Spring).

**What karts and animals throw up, by ground.**
- Dust in the theme's `ground` colour on shoulder and off-road; cows and tumbleweeds use the same colour.
- White powder and chunks when `theme.weather` is `'snow'`.
- Brown clods on `'mud'`.
- Water drops and bubbles inside a `'wash'` tunnel.
- Glints on `'ice'`, where no skid marks are laid.

**Particles for scenery.** `view.particles.emit(kind, x, y, z, vx, vy, vz, life, size, 0xRRGGBB, opts?)` with opts `{ grow, gravity, drag, spin }`. Pass a constant opts object, never a fresh literal each frame. The pool holds 1,500 for the whole game. In a cave, particles that cover (smoke, dust, stars, bubbles) are dimmed to half; the ones that add light (spark, glint, flame, ring) are not.

**Budget left.** My side costs about 32,000 triangles for six racers and roughly 25 to 45 draw calls in a busy frame. The worst frames I measured on today's tracks were 97 calls (Sweetwater) and 192,388 triangles (Waco), against 220 and 330,000.

## What the HUD takes from a track (ui/Hud.tsx)

- **Map:** drawn from `course.px` / `course.pz` fitted to a square, +x right and +z down (not mirrored), with a red start bar and a gold arrow from `course.tx[0]` / `tz[0]`. Nothing per track is needed. A very long, thin track draws small in its short direction.
- **Arenas:** the map draws `halfW` / `halfD`, blocks (gold), patches (mud brown, oil black, ice pale) and `itemBoxes` (small blue dots).
- **Name card:** shows `where` (site and city), the track's title, and "<CUP NAME>  RACE n OF 4" in a Grand Prix. Titles over about 16 characters wrap to a second line on an upright phone (about 20 on a wide screen); over about 30 would run to three lines.
- **Corners the HUD occupies on a desktop:** item window top left with the running order under it down the left edge, lap plate and clock top middle, map top right, place bottom left, speed bottom right, drift bar bottom middle. Start lights hang top middle during the countdown.
- **On a phone held sideways:** the steering pad covers the bottom left and the buttons the bottom right, with place and speed moved inboard of them. Scenery meant to be seen at the start should not rely on the bottom corners.
- **Six racers are assumed:** the running order column is laid out for exactly six rows.
- **Speed:** shown as `kart.speed * 2.237`, labelled MPH.

## What the menus take from a track (ui/Menus.tsx)

Nothing in game/tracks, game/sim or game/render was touched. What the menus read from a track, so keep these right when you rebuild one:
- TrackDef.points (x, z): the cup screen, the standings' NEXT UP card, the leaderboard pager and the PLAY TOGETHER room draw each track's outline from the closed Catmull-Rom spline through points (trackOutline in ui/nav.ts; I checked it is the same formula course.ts uses for its centre line today), with +x right and +z DOWN the page, a red bar at points[0] for the start line and a gold arrow toward the second sample. Move the start line or reverse a track and the little map follows by itself. If course.ts ever stops being a plain Catmull-Rom through points, trackOutline must change with it. Ramps, gaps, rivers and elevation do not show on these maps.
- TrackDef.width sets the outline's stroke width (minimum 3.2 of 100 map units). TrackDef.site, city, state, title show on the cup card as 'RACE n · MW01', 'LUBBOCK, TX', 'COTTON ROW RUN'; title also shows in the prompt bar on results and standings. Keep title short: SCENIC MOUNTAIN CLIMB, the longest today, fits; much longer is cut with an ellipsis on a phone.
- ArenaDef: halfW, halfD, blocks, patches (mud brown, oil black, ice pale blue) and itemBoxes (gold diamonds) are drawn on the arena card (arenaPlan in ui/nav.ts), same way up. title and blurb show on the card; blurb has room for two lines.
- CUPS in tracks/index.ts: the cup screen assumes four tracks a cup ('RACE n OF 4' and 'four races' are written out in ui/Menus.tsx; on a phone four cards are all that fit the 48 em minimum) and has colours and trophy emblems for the ids 'suds' and 'shine' only (CUP_TONE in Menus.tsx, the emblem in bits.tsx Trophy). A third cup needs an entry in both, and the cup list will need a look on a phone.
- The attract race behind the title cycles through TRACKS in order, starting at each track's start line: a good-looking start area is the title screen's backdrop, and the first thing a player sees.
- While a menu with its own backdrop is up (mode, class, char, cup, arena, lobby, podium, entry, boards, options, howto) the race is not stepped or drawn (COVERED in game/app.ts). If you test a track through the game page and not the viewer, that is why nothing moves behind those screens.

## What the tracks taught (the eight rebuilds, 2026-12-17)

Things the track builders found out the hard way. Each is true of the code as it stands.

- A DROP CANNOT BE RAILED. A `drops` side overrides a wall on the same side (`constrain` in sim/course.ts returns for a DROP side before it looks at WALL). A cliff road is always open on its cliff side, so keep drops on stretches CPU karts take cleanly, and check with `track.mjs <id> --race` that nobody falls.
- A PROP BESIDE A GAP IS NOT DRAWN. Anything within margin + 2 m of the road's edge at a sample inside a jump's gap is skipped. A prop for the canyon goes further out, where it stands on the canyon floor.
- A PROP ON A CLIFF'S DROP SIDE, more than 0.7 m off the road, stands at the land's height at the cliff's foot, and is skipped where that is under water. To stand a lookout at road height, leave a shelf of plain ground between two drop stretches and put it there (Waco, 17.9 m off the road).
- A RIVER WITH NO WATER is a dry wash 5 m deep. It serves a ramp's gap as a canyon (the automatic 15 m gorge is then not made) and it may end inside the lap. Hobbs keeps its arroyo out of town this way.
- WATER BESIDE A ROAD IS HIDDEN BY THE ROAD'S OWN RUN-OFF. For a road H metres above the water, roughly the first 26.5 x (H + 2.6) / 2.6 m from the centre line cannot be seen from a kart. Keep a shore road within about 1 m of the water's height, or point the road at the lake down a descent. Dalhart does both.
- THE LAND FOLLOWS THE ROAD. Land far from the road takes a regional average of road heights, so a pit is a broad bowl and a ridge is a plateau: the height shows on the climb, not as a view. Walls of rock away from the road are props (the bluff, bench and crag builders in the tracks' own files).
- ONE DUST DEVIL IS A LOT. A single 'dustdevil' on an open straight hit CPU karts about 10 times in a 3-lap race at every class, against 1 to 3 for all a track's other hazards together. Carlsbad dropped its one.
- A RAMP UNDER A ROOF IS LEGAL but the chase camera does not rise for it, so the kart rides up toward the top of the picture.
- SCATTER DOES NOT KNOW WHERE PROPS STAND. A scattered tree can land against a building, on a field or in a street. Keep scatter's `near` beyond your town rows (Waco uses 34 m), and hand-place brush where a stretch has a field or a street beside it (Midland).
- THE START GANTRY COUNTS DOWN. Its three lamps are worked by `View.startLamps` (render/view.ts) with the same thresholds as the sounds in game/app.ts and the HUD: phaseT under 30 dark, under 90 one, under 150 two, else three; green while racing and raceTick is 60 or less. Change all three together.
- AN ARENA'S BLOCKS CARRY THEIR LOOK. `ArenaBlock.look` is an 'arena.<name>' prop the size of the block, stood on its middle (`turn`, `seed`, `text` go to the prop; 'none' is drawn by a neighbour). The layout rules that keep CPU drivers moving are at the top of game/tracks/arenas.ts. `node scripts/cart/battle.mjs all --runs 10` counts wall knocks and rescues: after any change to an arena or to `stepBattle` in sim/ai.ts, rescues should stay near zero.
