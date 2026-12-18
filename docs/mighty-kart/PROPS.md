# Mighty Kart: the scenery catalogue

Every prop a track can place, for whoever dresses a track. 152 for every track: the plain-named
first set (`'windmill'`), the towns (`'town.diner'`) and the trackside and country
(`'side.grandstand'`). Then 143 more that each track and the arenas built for themselves
(`'waco.mammoth_dig'`): see "Each track's own landmarks".
Sizes and triangle counts below were measured, not estimated: `props-sheet.mjs --table`.

`game/...` means `src/features/it/cart/game/...`. Commands run from `op/`.

## Placing a prop

In a track's file (`PropDef`, `game/types.ts`):

```ts
props: [
  { kind: 'town.diner', at: 0.31, off: 18, text: 'CACTUS CAFE' },
  { kind: 'side.powerline', at: 0.4, off: -12, count: 9, step: 0.012 },
  { kind: 'side.arrow_right', at: 0.55, off: 6, seed: 1 },
]
```

| Field | What it does |
| --- | --- |
| `at` | Where along the lap, 0..1 from the start line. |
| `off` | Metres from the road's EDGE to the prop's origin. Positive is the left of the direction of travel, negative the right. |
| `count`, `step` | Repeat it `count` times, `step` of a lap apart. Each repeat gets `seed + 0, 1, 2 ...`. A lap fraction is `metres / lap length`: `node scripts/cart/track.mjs <id>` prints the length. |
| `turn` | Radians added to "facing the road". Positive turns it to its own left (anticlockwise seen from above). It turns the whole prop, the faces that meet the cars included: leave it out on signs, arrow boards, gantries and anything else whose row says it faces the cars. |
| `scale` | Multiplies the whole prop about its origin: size, words, and for the ones that travel (blimp, train, crop duster, balloon) how far they go. Costs nothing. Sizes below are at 1. |
| `text` | Words for it. Capitals. What it names is in each prop's row. `'A\|B'` gives several names where a row says so, `'A\nB'` a second line. |
| `seed` | Re-rolls whatever varies (paint, awnings, which shop names). Some props read it as a choice: their row says so. Without it a prop still varies with where it stands. Poles and pylons use it to know their place in a run: see "Wires". |

A prop's own space: its origin on the ground, y up, **+z toward the road**. Looking at it from the
road, its +x is to your right. On the LEFT of the road its +x runs with the cars; on the RIGHT,
against them. Builders get this as `c.flow` (1 or -1) and never have to care which side they are on.

Three ways props stand, named in the tables:

- **behind** (every `town.` building): the origin is the middle of the building's FRONT edge,
  awnings and steps included, and the building runs back from it. `off` is the clear gap between
  the road and the building. Its width is centred on the origin.
- **on** (most `side.` props and all plain-named ones): the origin is the prop's middle.
  `front` in the tables is how far it reaches toward the road from there.
- **spans** (banners, gantries, the overpass): it reads the road's width and reaches right across:
  near post at the origin, far post `off` beyond the far edge. `off` is the gap from the road's
  edge to the post, 1.5 to 8. They work only on a track, not in an arena (there they assume a road
  18 m wide).

**How far from the road.** A kart can drive 16 m off the road's edge wherever there is no wall or
cliff, and scenery does not stop it. So:

- Furniture a kart may clip without it looking wrong (signs, cones, bales, rails, flags): `off` 1.5 to 6.
- Anything solid-looking a kart should not pass through (buildings, stands, towers, parked
  cars): `off` 17 or more, or behind a wall. `front + 17` for the ones that stand **on** their origin.
- Landmarks (water towers, masts, stadium, office towers): 30 to 120. They are tall: they read from far off.
- Never less than `front + 1`, or it overhangs the road.

**Hills.** A prop is stood at ONE height: the land's under its origin (within 18 m of the road's
edge, the road's own height beside it; beyond that the land's, which rolls). It is never bent to
the ground. So on a slope one end of a long prop is low and the other high:

- Buildings, stands, towers, bins, water towers, buttes, billboards and the overpass's piers all
  run 3 m on DOWN into the ground (`FOOT` in the kit). Where the land falls away under one you see
  foundation or longer legs, never daylight; where it rises the building is dug in. A fall of up
  to 3 m across a prop is safe. The rule of thumb: a prop's longest side times the slope must stay
  under 3 m (a 34 m motel wants land that climbs less than 1 in 11 along it).
- Flat things have no footing and want LEVEL land: `town.stadium` (136 x 103), `town.car_lot`,
  `side.parked_row`, `side.vacuum_bay`, `side.wash_queue`, `side.pay_kiosk`, `town.gas_station`
  (its pumps), `cotton`, `side.pivot` (118 m), `side.corral`, and the ramps of `town.overpass`.
  The safest place for them is beside a level stretch of road, their origin 17 to 18 m out.
- `side.train` and `side.rail_track` are 300 m and 60 m of dead level line. On rolling land the
  line stands on an embankment where the ground drops and is buried where it rises: lay it along
  a level straight.
- To see what a prop does on a slope before you place it: `props-sheet.mjs --only <name> --slope 0.12`.

**Words face the right way by themselves.** Signs a driver must read (speed limit, guide sign,
distance board, city limit, route shield, mile marker, stop, warning) turn to meet the cars
whichever side they stand on. Arrow boards and chevrons face the road, swung 26 degrees to meet
the cars: stand them on the OUTSIDE of a bend. Building signs face the road. A water tower's
name is painted twice, on the road side swung 35 degrees to meet the cars (a driver sees a tower
from up the road long before he is level with it) and again on the far side. Nothing is ever
mirror-written: sign faces are one-sided, and a board read from both sides has two faces. Every
sign's posts stand behind its face.

**Dusk.** In the themes where the sun is low (`oilpatch`, `cavern`, `lot`) windows light up, signs
glow, pumps and kiosks show lit screens. Nothing to set: it follows the track's theme.

**Snow.** Under a theme whose weather is `snow`, the kit whitens roofs by itself: `roof`, `hip` and
`gable` take snow for their roof colour, `walls` lays a white slab on any block 2.4 m or taller, and
`vehicle` whitens roofs and trailer tops (`snowy` in `propkit.ts`, set from the theme before every
builder runs). A landmark with a roof of its own shape still adds its own snow, as Dalhart's do.

**Beside a gap or a cliff.** A prop within the run-off (margin + 2 m of the road's edge) at a place
inside a jump's gap is not drawn at all: the ground it would stand on is gone. One meant for the
canyon goes further out than that, where it stands on the canyon's floor. On the drop side of a
cliff (`drops`), a prop more than 0.7 m off the road stands at the land's height at the cliff's
foot, and is skipped where that is under water; within about 4 m of the edge it may sit inside the
cliff's face. To stand something at road height on a cliff road, keep a shelf of plain ground
between two `drops` stretches (Waco's lookout does). Props beside a bridge stand at road height.
Scattered props (`scatter`) are never planted under water.

## What it costs

Measured on the sheet (see "Looking at them"), by day: a building with many windows is a few triangles more at dusk. Budget for a frame: about 220 draw calls and
330,000 triangles. A track with no props runs near 150,000 triangles and 35 draw calls.

- **Triangles.** The table's number, times how many you place. The course is cut into 150 m
  squares and the camera draws only the squares in front of it, so a frame pays for what is in
  view, not for the whole track. A long straight lined with buildings is the worst case: keep any
  one view under about 60,000 triangles of props. One of every prop in this catalogue down one
  street is 43,000.
- **Draw calls.** Still shapes cost one a square, in view. All words and painted faces on the
  whole track share sheets (one call a sheet; a town of forty signs fits one or two). All Mighty
  Wash logos are one call. Everything that flutters or bobs (flags, bunting, crowds, the tube man)
  is one call for each 150 m square in view that has any, and is not drawn at all behind the
  camera. Lamps and lit windows are one call. Only the props marked **+N draw** add calls
  of their own: the ones with a part that truly travels or turns.
- **The same words twice are painted once.** Twenty `SPEED LIMIT 55` signs cost one small patch
  of a sheet. Forty different shop names cost forty.

Heavy ones to place sparingly: `side.grandstand` (1,794), `side.train` (1,150), `town.car_lot`
(1,122), `grandstand` (1,090), `cotton` (924), `side.corral` (874), `town.courthouse` (846),
`town.coop` (788), `side.bleachers` (720), `side.vacuum_bay` (720), `town.drive_in` (708),
`side.pivot` (694), `town.stadium` (676), `town.storefront_row` (668).

## The towns: `town.`

All stand **behind** their origin (see above). Size is width along the road x depth back from
the road x height, metres. `off` 17 or more unless the road is walled.

### Main street

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `town.storefront` | One brick shopfront: glass and a door, a sign band, an awning, windows upstairs (one or two floors), a cornice. | 8 to 10.5 x 12.6 x 6 to 9 | The shop's name (default one of twenty: HARDWARE, CAFE, BOOTS ...) | brick, floors, awning, name | 162 |
| `town.storefront_row` | Four of them sharing walls: a block of main street. | 32.6 x 12.6 x 9.2 | `'HARDWARE\|CAFE\|DRUGS\|BOOTS'`, left to right as you face them; fewer names are topped up | each shop's look | 668 |
| `town.theater` | An old picture house: stepped brick front, a blade sign with the name down it, a lit marquee, ticket booth, poster cases. | 13 x 20.7 x 14.8 | Its name, six letters at most on the blade (default RITZ) | paint, accent | 240 |
| `town.hotel` | Six floors of brick on a stone ground floor, its name in tall letters on the roof, a water tank behind them. | 17.8 x 17.4 x 29.4 | Its name: the roof reads `<text>` over `HOTEL` (default PLAINS) | brick, stone | 582 |
| `town.bank` | A stone bank with a temple front: four columns, the name on the frieze, a drive-through lane on its left. | 18.5 x 19 x 10.6 | Its whole name (default FIRST STATE BANK) | stone | 424 |
| `town.office_tower` | An office tower, 45 to 75 m: podium, shaft, plant and a mast with a red lamp. | 15 to 20 x 17 x 58 to 88 | Optional: words on its crown | style: stone piers and glass, a glass slab with white bands, or setbacks under a crown: `seed` 0, 1, 2 steps through them from whichever its place gives | 180 to 470 |
| `town.office_block` | Four to six floors of ribbon windows, a canopy over the door. | 24.4 x 18.2 x 15.6 to 22.8 | Optional: a nameplate over the door | skin, floors | 132 (190 at dusk) |

### Civic

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `town.courthouse` | The county courthouse: three floors of stone, a columned porch with a pediment, a square clock tower (a clock on every side) under an eight-sided drum, a dome and a lantern. A flagpole. | 28.8 x 23 x 30.5 | The county: the porch reads `<text>` over `COURTHOUSE` (default COUNTY) | stone or brick, roof | 846 |
| `town.church` | A white country church: gabled nave, a tower over the door, steeple and cross, coloured windows. | 9.8 x 20.5 x 22 | none | paint, roof | 214 |
| `town.school` | Two floors of brick and tall windows, a stone doorway with its name, the gym beside it, a flagpole, a school bus out front. | 50 x 23.3 x 11.6 | Its name (default HIGH SCHOOL) | brick | 570 |
| `town.fire_station` | Three red doors, the middle one open with the engine's nose in it, a hose tower, a flagpole, a concrete apron. | 18.9 x 21.2 x 13.3 | Its name (default FIRE DEPT) | brick | 264 |
| `town.gazebo` | The bandstand on the square: eight posts, a pointed roof, a lamp inside. | 8.4 x 8.6 x 7.3 | none | roof | 366 |
| `town.depot` | A railroad depot: long and low under a wide hipped roof, the agent's bay, the station's name on both ends and on the roof. A baggage cart. Pairs with `side.train`. | 30 x 13.4 x 7 | The station (town) name (default MIGHTY WASH) | paint, trim | 300 |
| `town.stadium` | A Friday-night football stadium: field and running track, the home stand full of fans with its press box, the visitors' stand seen from behind, goal posts, a scoreboard, four light towers, a ticket booth. Needs flat land. | 136 x 103 x 32 | The team: HOME OF THE `<text>`, on the press box and the scoreboard (default BULLDOGS) | team colour | 676 |
| `town.welcome_sign` | A town's welcome sign on stone piers, read from both sides: WELCOME TO, the name, HOME OF MIGHTY WASH. | 12.2 x 1.8 x 5.2 | The town (default MIGHTY WASH) | stone, board | 188 |

### The highway strip

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `town.gas_station` | A canopy over two pump islands (four pumps), the store behind, a tall price sign at the end the cars come from. | 20.3 x 19.5 x 9.8 | The brand, on the canopy and the price sign (default STAR FUEL) | brand colour | 408 |
| `town.diner` | A streamlined metal diner: rounded ends, a ribbon of windows, its name in tall letters on the roof. | 21.4 x 9.7 x 6.6 | Its name (default CACTUS CAFE) | stripe colour | 342 |
| `town.drive_in` | A drive-in: the kitchen under a slanted sign, a canopy over three stalls each side, menu posts, three cars pulled in. | 33 x 9.1 x 6.1 | Its name (default SODA STOP) | colour | 708 |
| `town.motel` | A motor court: six rooms under a walkway roof, the office at one end, a tall arrow sign with a VACANCY lamp, two cars. | 33.9 x 16 x 12.7 | Its name on the sign (default PLAINSMAN) | paint, door colour | 614 |
| `town.strip_mall` | Six shops under one walkway, a tower at the end, a tenant sign by the road. | 55 x 14.9 x 10.6 | `'PLAZA NAME'` or `'PLAZA\|SHOP\|SHOP\|...'` (default SUNSET PLAZA and six of twelve shop names) | stucco, sign colours | 284 |
| `town.car_lot` | A used car lot: six cars and pickups, strings of fluttering pennants on lamp poles, the office, a tall sign. Needs flat land. | 34.1 x 20.3 x 10.5 | Its name (default BIG COUNTRY AUTO) | which cars, colours | 1,122 |

### Houses

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `town.house_ranch` | A long, low ranch house under a hip roof, a garage at one end. | 18.4 x 11.7 x 5.3 | none | brick or stucco, roof, which end the garage is | 108 |
| `town.house_bungalow` | A bungalow: gable to the street, a deep porch on tapered posts, a chimney. | 10.3 x 13.5 x 6.3 | none | siding, roof | 240 |
| `town.house_two_story` | A two-storey farmhouse: a porch right across the front, a brick chimney, a lean-to behind. | 10.8 x 14 x 9.6 | none | siding, roof | 254 |
| `town.house_adobe` | An adobe house: soft parapets, vigas, a turquoise door under a little portal, a lower wing. | 16 x 11.4 x 5.3 | none | adobe, woodwork | 264 |
| `town.mobile_home` | A single-wide, side on to the road: skirting, a deck and steps, an awning, a propane tank, an aerial. | 17 x 6.1 x 6 | none | paint, stripe | 246 |

The plain `house` (below) is a sixth kind.

### Farm town

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `town.feed_store` | A tin shed behind a tall painted false front, a loading dock under a roof with sacks, a bale and a drum on it. | 17.1 x 22.6 x 8.7 | Its name, large on the false front (default FEED & SEED) | tin, front colour | 296 |
| `town.coop` | The farmers' co-op: a tall tin headhouse lettered CO-OP, three steel bins fed from its top, the office with its sign, the scale. | 45.1 x 12.6 x 30.9 | The name on the office (default FARMERS CO-OP) | tin | 788 |
| `town.grain_bins` | Three corrugated bins of different sizes and an auger. | 23.2 x 10.6 x 13.9 | none | none | 584 |
| `town.warehouse` | A tin warehouse: three roll-up doors, its name on a coloured band, lamps over the doors. | 26.6 x 19.7 x 8.5 | Its name (default SUPPLY CO) | tin, band | 178 |

### New Mexico

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `town.adobe_shop` | A trading post in adobe: a long portal on round posts, a stepped parapet with its name, vigas, turquoise woodwork, chile ristras, pots. | 15.6 x 13.3 x 6.9 | Its name on the parapet (default TRADING POST) | adobe, woodwork | 496 |
| `town.pueblo` | Three tiers of adobe rooms stepping back, vigas, ladders between them, an oven and firewood out front. | 20.2 x 15.5 x 10 | none | adobe | 548 |
| `town.mission` | An adobe mission church: two bell towers under little domes, a stepped gable and cross, buttresses, a walled yard. | 16 x 24.2 x 13.4 | none | adobe or whitewash | 456 |

`town.house_adobe` belongs with these.

### On the skyline

These stand **on** their origin (their middle). Give them room: `off` 30 or more.

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `town.water_tower_ball` | A modern water tower: a ball on a single flared stem, a red lamp on top. | 15 x 15 x 40 | The town, painted round the ball on the road side and the far side (default MIGHTY WASH) | paint, lettering | 446 |
| `town.water_tower_legs` | The classic: a banded tank on six braced legs, a catwalk, a riser. | 14.4 x 14.5 x 32.4 | The town, round the tank (default MIGHTY WASH) | paint, lettering | 600 |
| `town.water_tower_stand` | A standpipe: one tall painted cylinder. | 11.2 x 11.2 x 31.9 | The town, near the top (default MIGHTY WASH) | paint, lettering | 426 |
| `town.water_tower_old` | An old tin tank under a witch's-hat roof on a four-legged tower. | 7.2 x 7.2 x 19.3 | Optional: the town | tin | 468 |
| `town.radio_mast` | A guyed mast in red and white bands, 90 m, a lamp on top that blinks, a transmitter hut. Its six guys reach 46 m out. | mast 1.5 x 1.5 x 91; guys 71 x 81 | none | when it blinks | 404, +1 draw while lit |
| `town.overpass` | **Spans.** A highway overpass across the road: deck on abutments and columns, a 30 m banked approach each side, a pickup and a car crossing, lamps, a green guide sign on its rail facing the cars below. Clearance 6.6 m. Karts can drive through its abutments unless the road is walled there. | 18 wide; 62 + twice (`off` + half the road) long; 14.8 | The sign's words (default LOOP 289) | vehicle colours | 586 |

The plain `watertower`, `tower`, `elevator`, `silo` and `derrick` (below) belong on a skyline too.

## Trackside and country: `side.`

They stand **on** their origin unless marked.

### Crowds and race buildings

`off` 17 or more for the buildings; the spectators and marshal can stand at 6 to 10 behind a rail.

| Name | What | Size (front) | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.grandstand` | **Behind**, but its roof overhangs 1.3 m toward the road. The big covered stand: five tiers of fans who bob on their own beat, a cantilever roof, ad boards along its foot, wind screens, three flags. | 29.2 x 10.4 x 12.8 | On the roof's edge (the logo three times if none) | roof colour, ads | 1,794 |
| `side.bleachers` | **Behind.** Open aluminium bleachers, four rows of fans. | 12.2 x 4.3 x 4 | none | none | 720 |
| `side.crowd_bank` | **Behind.** A grass bank of fans painted flat, ad boards along its foot. For the far side of the track: from close it is a picture. | 36 x 9.3 x 4.6 | none | ads | 66 |
| `side.spectators` | **Behind.** Nine fans on their feet behind a rope, jumping. | 10.2 x 2.7 x 1.8 | none | none | 372 |
| `side.pit_building` | **Behind**, its roof overhanging 0.7 m. Six numbered garages (some open), a glass lounge and balcony above, a roof with three flags. | 39.2 x 13 x 12.1 | Over the lounge (the logo if none) | colour, which garages are open | 458 |
| `side.timing_tower` | **Behind**, its cabin overhanging 1.1 m. Race control: a 14 m tower, a glass cabin on top, a board up its side showing places 1 to 6 to the cars as they come, a mast. | 8.6 x 8.6 x 22.9 | The track's name under the cabin (the logo if none) | none | 154 |
| `side.camera_tower` | A scaffold with a television camera and its operator, aimed up the road. | 2.8 x 2.8 x 7.9 (1.4) | none | operator | 296 |
| `side.marshal_post` | **Behind.** A marshal's hut on a plinth and a marshal waving a flag. | 3.6 x 2.7 x 3.2 | none | the flag: 0 yellow, 1 green, 2 blue, 3 chequered | 98 |
| `side.podium` | **Behind.** Three numbered steps, a backdrop of logos and sponsors, a trophy. | 8.8 x 2.4 x 4.6 | none | none | 148 |
| `side.tent` | **Behind.** A pop-up tent, a table and somebody behind it. | 4 x 4.2 x 3.8 | Optional: on its valance | its colour (five) | 162 |
| `side.food_truck` | A food truck with its hatch open, a menu board, two customers. | 8.1 x 4 x 3.8 (1.4) | Its name (default one of TACOS, BARBECUE, SNO CONES, KETTLE CORN, BURRITOS) | colour | 204 |
| `side.jumbotron` | **Behind.** A big screen on a truss, the logo under it. | 14.8 x 2.2 x 13.6 | What it shows, over LAP 2 OF 3 (default MIGHTY KART) | none | 144 |

### Across the road

All **span**: place with `off` 1.5 to 8 on either side. Clearance 6 m or more.

| Name | What | Height | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.banner` | A cloth banner on two poles, read from both ways. | 9.7 | Its words (default MIGHTY KART) | colour | 176 |
| `side.start_gantry` | The start and finish gantry: two steel towers with chequered flags, a truss, the race's name with a logo each end, a chequered band, five green start lamps facing the cars. | 12.2 | Its words (default MIGHTY KART) | none | 628 |
| `side.arch_inflatable` | An inflatable arch in Mighty Wash red and blue, guyed and with its blowers. | 9.4 | On its crown (the logo if none) | none | 344 |
| `side.guide_gantry` | An overhead highway sign bridge: two green panels over the lanes, facing the cars. | 9.4 | `'MIDLAND\|ODESSA'`: the first is on the driver's left (default MIGHTY WASH and NEXT RIGHT) | none | 184 |
| `side.bunting` | Two strings of fluttering pennants zigzagging across the road on four poles. 8 m along the road. | 8 | none | none | 202 |
| `side.traffic_light` | A signal on a mast arm reaching over the near half of the road, a street lamp on its pole. | 7.6 | Optional: the street, on a green blade | 0 green, 1 amber, 2 red | 120 |
| `side.traffic_signal_span` | Three signals hung on a wire between two timber poles, the Texas way. | 8.6 | none | 0 green, 1 amber, 2 red | 156 |

`side.pennant_line` (below) runs along the road, not across it.

### Signs

`off` 2 to 5. One-sided: they face the cars (see "Words face the right way").

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.arrow_left` | A big board of three chevrons pointing the driver LEFT. For the outside of a left-hand bend (the right of the road: negative `off`). | 7.4 x 2.3, top at 3.8 | none | 0 black on yellow, 1 red on white | 50 |
| `side.arrow_right` | The same, pointing RIGHT. For the outside of a right-hand bend (positive `off`). | 7.4 x 2.3 | none | 0 black on yellow, 1 red on white | 50 |
| `side.chevron_left`, `side.chevron_right` | One chevron on a post. Place a run round a bend with `count`. | 1.3 x 1.5, top at 2.8 | none | none | 26 |
| `side.distance_board` | A braking board. | 1.5 x 1.2, top at 2.6 | The number (default 100) | none | 26 |
| `side.speed_limit` | SPEED LIMIT and a number. | 1.2 x 1.6, top at 3.8 | The number (default 55) | none | 26 |
| `side.warning_sign` | A yellow diamond. | 2 x 2, top at 4.1 | A word or two, `\n` between lines (default CURVE). JUMP, SLOW, CATTLE\nGUARD ... | none | 16 |
| `side.stop_sign` | A stop sign. | 1.5 x 1.5, top at 3.5 | none | none | 16 |
| `side.guide_sign` | A green highway sign on two posts: towns and miles. | 5.4 x 1.7 or 2.6, top at 5 | One or two lines: `'LUBBOCK 12\nSLATON 28'` (default MIGHTY WASH 1) | none | 38 |
| `side.city_limit` | A white city limit sign. | 2.6 x 1.3, top at 3.3 | `'HOBBS\nPOP 40,508'`, or just the name (CITY LIMIT is added) | none | 26 |
| `side.route_shield` | A number on a white shield. | 1.3 x 1.3, top at 3.5 | The number (default 84) | none | 16 |
| `side.mile_marker` | A small green mile post. | 0.5 x 0.9, top at 2.1 | The mile (default 289) | none | 26 |
| `side.historical_marker` | A grey roadside historical marker. | 1.2 x 1.2, top at 3 | Its first line; EST. 2019 under it (default MIGHTY WASH) | none | 54 |
| `side.sponsor_board` | A trackside advertising board, low and long, facing the road. Place a run with `count`, 8.4 m apart: without text every other one is the logo and the rest take the game's own sponsors in turn (SUDS CUP, MAXX WAX, BUBBLES SODA, TILLY'S TOWING, DUSTY'S DINER, SUNNY SPEED SHOP, MUDDY'S MUD FLAPS, FOAM & SHINE, WASH CLUB). | 8.2 x 1.3 x 1.8 | Optional: its words | even: the logo; odd: a sponsor | 74 |
| `side.railroad_crossing` | A crossbuck, two red lamps that flash in turn, the gate arm standing up. Faces the cars. | 2.4 across, 6.6 tall | none | none | 232, +2 draw (one lit at a time) |
| `side.mailbox` | A mailbox on a post, its flag up. | 0.2 x 0.5 x 1.5 | none | colour | 36 |

The plain `sign` (yellow, any words, facing the road) and `billboard` are below.

### Barriers and track furniture

Made to be placed in runs with `count`. The length is along the road: set `step` to that many
metres of the lap. On a bend the pieces meet at their middles, so keep runs to gentle curves or
shorten the step.

| Name | What | Length x depth x height | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.tyre_stack` | A wall of tyres: six stacks with painted bands. | 5.4 x 1.2 x 1.5 | none | which colours lead | 288 |
| `side.hay_bales` | Square bales stacked as a barrier. | 4.6 x 0.8 x 1.7 | none | the stack | 96 |
| `side.cones` | Five traffic cones in a line, 1.8 m apart. | 7.6 x 0.5 x 0.8 | none | none | 130 |
| `side.guard_rail` | Steel guard rail on four posts, two reflectors. | 8 x 0.3 x 0.9 | none | none | 76 |
| `side.catch_fence` | A concrete wall with a painted stripe, topped with mesh catch fencing on cranked posts. | 8 x 0.8 x 4.5 | none | stripe red or white | 90 |
| `side.barrier` | Four barrier blocks. | 8 x 0.6 x 0.9 | none | 0 red and white, 1 orange and white, 2 plain concrete, 3 blue and white | 96 |
| `side.pennant_line` | 24 m of fluttering pennants on three poles, along the road. | 24.2 x 0.2 x 5.2 | none | none | 150 |
| `side.flag_row` | Five tall feather banners in red, white and blue, 3 m apart. | 13 x 0.2 x 5.2 | none | none | 130 |
| `side.floodlight` | A floodlight mast, twelve lamps aimed at the road. | 4 x 1.2 x 22.3 | none | none | 72 |
| `side.street_lamp` | A street lamp with two arms, one over the road. | 0.5 x 5 x 9 | none | none | 80 |
| `side.pit_gear` | Pit lane clutter: a tool chest, a stack of tyres, fuel drums on a pallet, a jack. | 4.9 x 1.6 x 1.1 | none | none | 300 |
| `side.flagpole` | A 13 m flagpole and a 4.2 m flag that waves. | 4.7 x 0.8 x 13.3 | Which flag: `TX`, `NM`, `US`, `MW` (default) or `CHECKER` | none | 82 |
| `side.windsock` | An orange and white windsock on a pole. | 3 x 1 x 6.7 | none | none | 116 |

### The car wash

| Name | What | Size (front) | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.tube_man` | An inflatable tube man, flailing: arms, a face, streamers. | 4.4 x 1.2 x 7.1 (0.6) | none | his colour: red, blue, yellow | 232 |
| `side.wash_pylon` | The Mighty Wash pylon: a tall roadside sign, the real logo on both faces, UNLIMITED WASH CLUB, a lit price board, FREE VACUUMS. Its faces look up and down the road. | 1.2 x 9 x 15 (4.5) | The price board (default EXPRESS $10) | none | 148 |
| `side.pay_kiosk` | **Behind.** The pay lane: two pay stations with lit screens under a roof, gate arms, bollards, PAY HERE. | 12.4 x 3.1 x 4.1 | none | none | 356 |
| `side.wash_queue` | Four cars nose to tail waiting for the wash, pointing the way the track runs, cones along the lane, a WASH ENTRANCE sign at its mouth. | 24.9 x 3.7 x 3.7 (1) | none | which cars, colours | 648 |
| `side.vacuum_bay` | **Behind.** Three vacuum stalls: arched booms with hoses, shade sails, canisters, two cars being cleaned, FREE VACUUMS. | 14 x 6.4 x 5 | none | which cars | 720 |

The plain `vacuum` (one boom) is below.

### Vehicles

Parked along the road, pointing the way the track runs (`turn: Math.PI` to face them back).
`off` 17 or more unless you mean them to be driven through.

| Name | What | Length x width x height | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.car` | A sedan. | 4.6 x 1.8 x 1.5 | none | paint (twelve) | 128 |
| `side.pickup` | A pickup. | 5.6 x 2 x 1.8 | none | paint | 132 |
| `side.suv` | A wagon. | 4.8 x 2 x 1.7 | none | paint | 128 |
| `side.van` | A box van. | 5.7 x 2 x 2.1 | none | paint | 94 |
| `side.bus` | A yellow school bus. | 10.6 x 2.4 x 2.7 | none | none | 126 |
| `side.tractor` | A farm tractor with a cab. | 4.1 x 2.6 x 3.2 | none | 0 green, 1 red, 2 blue, 3 yellow | 282 |
| `side.semi` | A big rig: the Mighty Wash logo on both sides of its trailer. | 20.1 x 2.6 x 4.8 | Optional: words on the trailer instead of the logo | the tractor's colour | 398 |
| `side.parked_row` | **Behind.** Six painted bays, nose to the road, most of them taken. Needs flat land. | 19.6 x 6.4 x 2.1 | none | which cars, colours | 498 |

### Ranch and farm

| Name | What | Size (front) | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.pivot` | A centre-pivot irrigation rig: the pivot at the origin, four 27 m spans on wheeled towers and an end boom, running along the road. `off` 20 or more; needs flat land. `turn` swings it. | 118 x 5.2 x 5.2 (2.6) | none | even: it runs toward +x, odd: toward -x | 694 |
| `side.stock_tank` | A galvanised stock tank of water with a float, a salt lick, trodden mud round it. | 8.5 x 7.5 x 1 (3.8) | none | none | 170 |
| `side.hay_stack` | Round bales stacked three and two, one rolled off. | 6 x 5.5 x 3.3 (1) | none | straw | 288 |
| `side.cotton_module` | **Behind.** Two long bricks of picked cotton under coloured tarps, loose bolls on the turnrow. | 21 x 3.4 x 2.5 | none | tarps | 172 |
| `side.ranch_gate` | A ranch gate: two tall posts and a beam, the ranch's name hanging from it (read from both sides), pipe fence wings, a cattle guard, a caliche road running 23 m back. | 22.2 x 24.1 x 6.6 (1.1) | The ranch (default ROCKING M) | even: timber, odd: iron | 248 |
| `side.corral` | **Behind.** Working pens of pipe fence, a loading chute, four head of cattle, a water tub. | 20.5 x 11.2 x 2.9 | none | the cattle | 874 |
| `side.powerline` | A wooden power pole. Place a run with `count`: each strings three wires back to the pole before it in the run (6 to 110 m away). Every third carries a transformer. | 0.4 x 3 x 10.3 (1.5) | none | its place in the run; `seed % 3 == 1`: a transformer | 84 with its wires |
| `side.pylon` | A steel transmission tower, 34 m, a red lamp on top. A run of them is strung with four conductors, each back to the one before (up to 420 m). | 8.6 x 15.2 x 34.5 (7.6) | none | its place in the run | 348 with its wires |

**Wires.** `side.powerline`, `side.pylon` and the plain `pole` string themselves, and only along
their own run: a pole is wired back to the one placed just before it when its seed is that one's
plus one, which is exactly what `count` and `step` give. So two separate runs never join, however
close they stand, and a single pole has no wires.

- A run: `{ kind: 'side.powerline', at: 0.4, off: -12, count: 9, step: 0.012 }`. Poles 30 to 60 m
  apart, pylons 150 to 300.
- Poles placed one by one (round a corner, across a gap) are strung by listing them one after
  another with seeds that count up: `seed: 0`, `seed: 1`, `seed: 2`.
- To carry a run on in a second entry (say on the other side of a bridge), give the second entry
  `seed:` the first one's `count`.
- The wire is a straight sag between two poles. Round the OUTSIDE of a bend it cuts the corner
  toward the road: with poles 40 m apart on a 60 m bend that is 3 m, so keep them 6 m or more out.

The plain `windmill`, `barn`, `cattle`, `cotton`, `haybale`, `fence` and `pole` are below.

### The railroad

| Name | What | Size | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.rail_track` | 60 m of track along the road: ballast, ties, rails. Place a run 60 m apart. | 60 x 3.4 x 0.5 | none | none | 76 |
| `side.train` | A freight train that runs back and forth along its own 300 m of track: an engine and five cars (boxcar, hopper, tank car, gondola, container flat), out and back in 50 seconds. The track lies 4 m behind the origin, along the road. `off` 20 or more on a straight; needs flat land. | 300 x 3.4; the train 90 x 3 x 5.3 | The railroad's name on the boxcar (default WEST TEXAS & PACIFIC) | livery, which cars | 1,150, +2 draw |

`side.railroad_crossing` is with the signs, `town.depot` with the civic buildings.

### In the sky

They circle or drift round where they are placed, so `off` hardly matters: put the origin where
the middle of the circle should be. Each is seen from all over the track.

| Name | What | Where it goes | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `side.blimp` | A 34 m blimp, the Mighty Wash logo on both flanks. | Circles 150 m out, 80 m up, once in 140 seconds | none | where on the circle it starts | 356, +2 draw |
| `side.crop_duster` | A crop duster, banked into its turn. | Circles 70 m out, 16 m up, once in 17 seconds | none | paint (yellow, white, red) | 226, +1 draw |
| `side.balloon` | A hot-air balloon, striped. | Drifts within 14 m of its origin, 29 to 47 m up | none | its stripes (five sets) | 332, +1 draw |

## The first set: plain names

In `game/render/props.ts`. All stand **on** their origin (their middle), facing the road. The ones
marked * were rebuilt in this round under the same names: tracks that place them need no change.

| Name | What | Size (front) | text | seed | Triangles |
| --- | --- | --- | --- | --- | --- |
| `billboard` * | A roadside billboard on braced legs, lit from its catwalk. | 11 x 4.5 x 10.5 (1.8) | Its words; none or MIGHTY WASH shows the logo | none | 156 |
| `watertower` * | The classic four-legged water tower, braced. | 10 x 10.2 x 25.3 (5.1) | The town, round the tank (default MIGHTY WASH) | none | 520 |
| `fence` | 3.4 m of three-rail fence along the road. | 3.4 x 0.2 x 1.3 | none | none | 48 |
| `pole` * | A power pole. A run of them is strung with two wires, like `side.powerline` (see "Wires"). | 0.4 x 2.6 x 9.5 (1.3) | none | its place in the run | 60 with its wires |
| `sign` * | A yellow sign on a post, facing the road. | 3.2 x 0.2 x 3.7 | Its words (default SLOW) | none | 26 |
| `grandstand` * | A covered stand: five tiers of fans who bob, a roof on three columns. Smaller than `side.grandstand`. | 18.8 x 9.4 x 9.4 (2.4) | On the roof's edge (three logos if none) | none | 1,090 |
| `tirewall` * | Two stacks of three tyres, the middle one painted white or red. Place a run 2.3 m apart. | 2.3 x 1.2 x 0.9 | none | none | 240 |
| `arch` * | A feather banner on a 7 m pole, fluttering toward the road. | 0.2 x 2.4 x 7 (2.3) | none | odd red, even blue | 48 |
| `cone` | One traffic cone. | 0.5 x 0.5 x 0.8 | none | none | 60 |
| `lamp` | A lamp post, its arm over the road. | 0.5 x 2.1 x 7 (1.9) | none | none | 48 |
| `windmill` | A farm windmill, its wheel turning, a stock tank beside it. | 7.2 x 5.3 x 12.4 (2.8) | none | speed | 404, +1 draw |
| `cotton` | A patch of seven cotton rows running 26 m back from the road. | 19.5 x 26 x 1.1 (0) | none | none | 924 |
| `elevator` | A concrete grain elevator: four silos, a headhouse, an office. | 24.1 x 6.6 x 33.5 (3.3) | none | none | 400 |
| `barn` * | A red barn, white trim, crossed doors both ends, a silo at its side. | 13.6 x 13 x 10.4 (6.5) | none | the red | 260 |
| `haybale` | One round bale. | 1.4 x 1.6 x 1.7 | none | none | 80 |
| `mound` | A prairie dog mound, sometimes with a prairie dog on watch. | 3 x 2.9 x 1.4 | none | none | 128 |
| `pumpjack` | A pumpjack, nodding. | 1.6 x 7.7 x 5.3 (4.5) | none | odd red, even yellow | 132, +1 draw |
| `tank` | A tank battery: three oil tanks and a walkway. | 14 x 6.4 x 5.7 (3.2) | none | none | 276 |
| `derrick` | A red and white drilling derrick. | 12.5 x 7 x 31.9 (3.5) | none | none | 168 |
| `tower` | A plain glass tower, 34 to 60 m. Windows lit at dusk. | 9 to 14 square (5 to 7) | none | none | 204 |
| `yucca` | A yucca in bloom. | 1.5 x 1.6 x 3.1 | none | none | 188 |
| `pricklypear` | A prickly pear with fruit. | 1.8 x 0.6 x 2.1 | none | none | 180 |
| `mesquite` * | A mesquite: thin leaning stems, a low lacy crown. | 4 x 3.8 x 3 | none | none | 128 |
| `rock` | Two rocks in the theme's stone. | 3.1 x 3.2 x 1.1 | none | none | 40 |
| `butte` | A butte, 14 to 26 m tall and 30 to 54 m across its foot, by where it stands. | 29 x 29.5 x 20.3 (14.6) | none | none | 140 |
| `skull` | A longhorn skull on a post. | 2 x 0.4 x 2.1 | none | none | 56 |
| `oak` * | A live oak: a short thick trunk, heavy limbs, a wide dark crown. | 11 x 10.8 x 8.3 (5.3) | none | none | 248 |
| `bluebonnets` | A 7 m patch of bluebonnets. | 7 x 6.8 x 0.9 | none | none | 320 |
| `silo` | A steel silo. | 5.2 x 4.8 x 14.5 | none | none | 140 |
| `stalagmite` | Three stalagmites. | 2.1 x 1.4 x 3.9 | none | none | 32 |
| `crystal` | A cluster of glowing crystals. | 1.6 x 1.6 x 1.8 | none | none | 50 |
| `lantern` | A lantern on a post. | 1.1 x 0.4 x 2.5 | none | none | 48 |
| `turbine` | A wind turbine, turning. | 27.6 x 5.5 x 54.3 (2.8) | none | speed | 144, +1 draw |
| `pine` * | A pine in four skirts; snow on its boughs where the theme is snow. | 4.4 x 4.4 x 7.9 | none | none | 80 (136 in snow) |
| `snowdrift` | A snowdrift. | 6.8 x 6.8 x 1 | none | none | 80 |
| `cattle` * | Four head of cattle, Herefords and black Angus, within 9 x 7 m. | 8.5 x 5.9 x 1.7 | none | none | 480 |
| `house` * | A small frame house: a gable to the road, a porch, a chimney. | 9 x 9.4 x 6.3 (5.4) | none | none | 152 |
| `shop` * | A single-storey shop: glass to the road, a striped awning. | 13.6 x 9.7 x 5.6 (5.6) | Optional: its sign | none | 150 |
| `vacuum` | One car wash vacuum boom under a red shade. | 5 x 3.4 x 4 | none | none | 132 |

`bridge` and `cavemouth` are names the course itself builds: placing them does nothing.

## Each track's own landmarks

Every track has a file of its own in `game/render/props/`, placed as `<file>.<name>`. They are built for
one place on one track and say so in their notes (taken from each builder's own comment, which is the
last word). Another track may use them. Size is width along the road x depth x height in metres, measured
at scale 1 with `props-sheet.mjs --set <file> --table`; `front` is how far it reaches toward the road from
its origin.

### Lubbock, WINDMILL CANYON: `lubbock.`

- **`lubbock.windmill`** (7 x 6.1 x 12.1 m, front 2.5, 530 triangles, +1 draw, moves). A farm windmill, its wheel turning. seed picks which: steel or timber tower, how tall, how wide a wheel, the vane's paint; every third has a stock tank at its foot. Stands on its origin, the wheel toward the road. 10 to 17 m at scale 1.
- **`lubbock.university`** (77.4 x 22 x 31.8 m, front 2, 1,132 triangles, sways). The university's main hall, Spanish Renaissance in buff brick under red tile: a long three-storey block between gabled end pavilions, a carved stone portal and twin bell towers. Stands BEHIND its origin. 64 x 22 x 31 m. text is the name over the door (default UNIVERSITY).
- **`lubbock.cotton_field`** (56 x 46 x 1.4 m, front 0, 204 triangles). A cotton field ready to strip: sixteen rows running back from the road, white with bolls, on a bed of red dirt. Stands BEHIND its origin. 56 x 46 m, 210 triangles. seed 1: half as deep.
- **`lubbock.round_modules`** (13.6 x 2.4 x 2.3 m, front -0.4, 400 triangles). Round modules staged at the field's edge: six rolls of picked cotton in bright wrap. Stands BEHIND its origin. 15 x 3 x 2.4 m. seed: yellow or pink wrap.
- **`lubbock.gin`** (49.3 x 20.4 x 14.9 m, front -0.6, 924 triangles). The cotton gin: a long tin shed, the press room beside it, cyclones on a stand piped to the roof, the module feeder with a module going in, bales on the dock, a burr pile and a pickup. Stands BEHIND its origin. 52 x 20 x 15 m. text is the name on the shed (default CANYON RIM GIN).
- **`lubbock.bluff`** (33.9 x 8.1 x 0.2 m, front 2.8, 512 triangles). A ledge of the canyon's wall: red beds under a pale cap of caliche, broken into blocks, a lower bench in front of it. Stands ON its origin with its TOP at the origin's height and its face toward +z, and runs 11 m down: stand it where the land falls away in front (just past a rim's run-off, turned by PI to face the canyon) and the slope shows as much of it as it clears. 32 x 12 m.
- **`lubbock.cottonwood`** (9.6 x 6.4 x 13.3 m, front 3.2, 106 triangles). A cottonwood of the canyon floor: a pale leaning trunk, two limbs, a tall bright crown. Stands ON its origin. 9 x 9 x 13 m at scale 1, 96 triangles.
- **`lubbock.dog_town`** (34.6 x 14.7 x 7.2 m, front 0.1, 894 triangles, sways). The prairie dog town: a patch of bare ground behind a low rock wall, a dozen mounds, dogs that pop up and down in their holes and sentries that stand watch, and the town's sign on two posts. Stands BEHIND its origin. 34 x 15 x 6 m. text is the sign (default PRAIRIE DOG TOWN).
- **`lubbock.big_dog`** (4 x 4.6 x 7.5 m, front 2, 594 triangles). The big prairie dog: a roadside statue in a cowboy hat, standing on a stone plinth with a name plate. Stands ON its origin, facing the road. 4 x 4 x 8 m at scale 1. text is the plate (default DUSTY'S COUSINS).
- **`lubbock.dust_wall`** (560 x 0 x 116 m, front 0, 2 triangles). A dust storm coming: a brown wall of boiling cloud across the horizon, as they roll in off the plains in spring. Stands ON its origin, its face to the road. 560 x 120 m, painted the way the sky's own clouds are: put it 300 m or more from the road. 2 triangles.
- **`lubbock.edge_post`** (0.2 x 0.2 x 1.1 m, front 0.1, 26 triangles). A marker post for a road's open edge: white, a red band, a reflector toward the cars. Stands ON its origin. 1.1 m. Place a run with count.
- **`lubbock.elm`** (5.2 x 5.4 x 9 m, front 2.7, 60 triangles). A shade elm, the yard and windbreak tree of the plains towns. Stands ON its origin. 6 x 6 x 9 m, 52 triangles. Place a run with count for a windbreak.
- **`lubbock.harvest`** (34 x 15.7 x 5.6 m, front -0.4, 1,250 triangles). Stripping time at the turnrow: a cotton stripper nosing out of the rows with its basket full, a tractor and boll buggy tipping into the module builder, a finished module under its tarp and two hands. Stands BEHIND its origin. 34 x 18 x 5.6 m. text is the name on the module builder (default RIM ROCK FARMS).
- **`lubbock.dock`** (7.9 x 19.5 x 3.6 m, front 14.9, 280 triangles). A fishing dock on a canyon lake: a plank walk out from the bank to a square deck on posts, a rowboat tied up, somebody fishing off the end and a cooler. Stands ON its origin, which is the middle of the deck: put the origin a few metres out in the water and the walk runs back toward the road into the bank. 6 x 17 x 3 m above the water.

### Midland, PUMPJACK PARKWAY: `midland.`

- **`midland.stadium`** (145.1 x 112.9 x 34.1 m, front 2.4, 736 triangles). The Friday-night stadium (town.stadium, text the team) on a terrace of packed caliche 1.8 m high: the land beyond a road's run-off rolls a metre or two, and a field laid flat on it is half buried. Steps up from the road at the gate.
- **`midland.rig`** (46 x 37.6 x 55 m, front 0.1, 2,358 triangles, +1 draw, moves). The drilling rig: a 40 m mast over its substructure on a raised caliche pad, the doghouse, the V-door and catwalk with pipe racked either side, mud tanks and pumps, generators, the crew's trailer, a light plant. Strip lights up every leg of the mast and a red lamp on the crown. text is the rig's name on the sign by the road.
- **`midland.flare`** (16.7 x 21.5 x 37.2 m, front 9.5, 344 triangles, +1 draw, moves). A flare stack: a guyed pipe 28 m tall and the flame on its tip, burning. One draw call for the flame.
- **`midland.pipe_yard`** (36 x 22.5 x 11.4 m, front 1.5, 1,170 triangles). A pipe yard on a caliche pad: five stacks of casing and drill pipe, the office with its sign, a forklift with a lift of pipe, a yard light. text is the yard's name.
- **`midland.pipe_rack`** (4.4 x 53.8 x 11.3 m, front 49.9, 570 triangles). Plant pipework carried over the road on two steel bents: four lines on a trussed rack, each turning down into the ground beyond the road, lamps under it, and a sign hung on the side the cars come from. text is the sign. Clear of the road by 7.4 m. Needs the road.
- **`midland.crusher`** (33.6 x 16.3 x 10.3 m, front 8.1, 558 triangles). A caliche plant: the feed hopper and crusher, a screen tower, conveyors out to two white stockpiles, a wheel loader. text goes on the tower.
- **`midland.bench`** (27.5 x 26.4 x 11.9 m, front 2.1, 132 triangles). Twenty-seven metres of quarry wall: three benches of pale caliche stepping up and back, drill streaks down their faces, spoil heaped behind. For runs round a pit, 12 m of the lap apart on the outside of a bend, 26 on a straight.
- **`midland.rail_cut`** (12 x 156 x 15.4 m, front 101, 1,014 triangles, sways). The railroad down in the cut that a jump's gap or a bridge crosses: ballast, two tracks, and seven freight cars (sand hoppers, tank cars) that creep back and forth along one of them. Place it at the middle of the crossing with off 19: beyond the run-off (nothing is stood beside a gap), out in the cut, which runs square to the road. It stands on the cut's floor and runs under the road from there. An even seed adds the piers of an overpass that is not finished yet (a gap's floor is 15 m under the road).
- **`midland.crane`** (15 x 21.9 x 37.7 m, front 16.2, 590 triangles, sways). A crawler crane, its lattice boom leaning toward the road and a concrete bridge girder swinging on its hook.
- **`midland.tall_tower`** (25 x 24 x 125.6 m, front 0, 178 triangles, +1 draw, moves). The tallest tower of the Tall City: a dark glass shaft between pale stone fins on a stone podium, a setback crown with its name in lights and a mast. text is the name on the crown.
- **`midland.frac_tanks`** (27.3 x 16.3 x 5.1 m, front 0.7, 722 triangles). Five red frac tanks side by side on a caliche pad, their manifold along the front, a water hauler backed up to them.

### Hobbs, STATE LINE DASH: `hobbs.`

- **`hobbs.state_line`** (6.2 x 51.4 x 19.5 m, front 48.7, 484 triangles, sways). The state line. SPANS the road (off 5 to 8): two adobe pylons with vigas and a turquoise band, and between them a board the whole road wide, 10.6 m clear. The cars coming read WELCOME TO NEW MEXICO, LAND OF ENCHANTMENT; the back reads WELCOME TO TEXAS. text 'TX' swaps the two. A yellow line is painted across the road under it.
- **`hobbs.texas_sign`** (7.2 x 9.8 x 8.3 m, front 4.9, 54 triangles). WELCOME TO TEXAS, for the side of the road (off 17 or more): a board in the flag's colours on a stone wall, a star standing on it, turned to meet the cars. Stands ON its origin.
- **`hobbs.bluff`** (92.2 x 66.5 x 32.9 m, front 30.6, 470 triangles). A headland of the caprock's edge: red beds under a white caliche cap, a pale band between, a talus apron at its foot. Its top stands at one height above the sea whatever ground it is on (text: that height in metres, default 32), so a row of them down a hill keeps its bands level and grows taller as the road drops. About 44 m along the road and 26 m deep. Stands ON its origin: off 34 or more beside road a kart can leave.
- **`hobbs.pinnacle`** (17.1 x 18 x 16.4 m, front 8.4, 294 triangles). An outlier the caprock left behind: a column of the red beds under a cap of caliche wider than its neck, two lesser spires at its foot. 16 m tall, 9 m across the ground. Stands ON its origin, and wants a wall between it and the road: the inside of a hairpin.
- **`hobbs.dune`** (16.9 x 13.4 x 3.2 m, front 6.7, 212 triangles). A red sand dune of the shinnery country, low and wide, scrub oak in clumps on it. 8 to 12 m across.
- **`hobbs.soaptree`** (2.9 x 2.9 x 6.1 m, front 1.4, 168 triangles). A soaptree yucca, New Mexico's flower: a shaggy trunk, one or two heads of blades, a tall stalk of cream bells. 4 to 6 m.
- **`hobbs.glider`** (7.9 x 15.4 x 2.1 m, front 7.7, 170 triangles). A sailplane tied down on the grass, one wingtip on the ground, its nose the way the cars go. seed: its trim. Stands ON its origin: off 22 or more.
- **`hobbs.tug`** (9.9 x 11 x 3.5 m, front 5.5, 282 triangles). The tow plane on the ground between flights: a yellow high-wing tug with a red tail, chocked, its nose the way the cars go, a coil of tow rope by its wheel. 9 x 11 x 3.5 m. Stands ON its origin: off 18 or more.
- **`hobbs.tow`** (40.8 x 11.2 x 3.2 m, front 5.6, 364 triangles, +1 draw, moves). A tow overhead: a yellow tug hauling a sailplane on a rope, circling 115 m out and 46 m up round where it is placed, once in about 50 seconds. One draw call.
- **`hobbs.hangar`** (54.6 x 31.4 x 15.6 m, front 0.7, 382 triangles). The air base's hangar, as the army left it in 1942: tin walls under a bowstring roof, tall sliding doors standing open on the dark inside, lean-to offices down both sides, its name across the gable (text, default HOBBS ARMY AIR FIELD). 54 x 30 x 13 m. Stands BEHIND its origin: off 20 or more.
- **`hobbs.control_tower`** (6 x 6 x 16.8 m, front 3, 390 triangles). The air base's control tower: a timber frame with a boarded stair, a railed walk, a glass cab with its panes leaning out, a strip of orange and white squares, a beacon and a mast. 17 m. text is on the walk's skirt (default HOBBS TOWER). Stands ON its origin: off 20 or more.
- **`hobbs.runway`** (11 x 15.6 x 0 m, front 30.8, 2 triangles). The runway's paint, laid flat on the road: place at off 2 to 4 on a LEVEL straight. text picks it: 'KEYS' the threshold's bars, 'AIM' the two aiming blocks, 'LIGHTS' a run of edge lamps down both sides for 60 m, 'APRON' 18 m of concrete from the road's edge back across the run-off on the prop's own side, anything else a runway's number ('9', '27', '9R').
- **`hobbs.roadrunner`** (16 x 4.6 x 13 m, front 2.3, 782 triangles). A roadrunner three storeys tall on a stone plinth, at full stretch the way the cars go: the town's roadside giant. text is on the plinth (default HOBBS). 16 x 4.6 x 13 m. Stands ON its origin: off 20 or more.

### Waco, BRAZOS BLUFF RUN: `waco.`

- **`waco.mammoth`** (17.2 x 6.2 x 8.3 m, front 3.1, 674 triangles). The skeleton on a limestone plinth, side on to the road with its tusks toward the cars. `text` is the plaque.
- **`waco.mammoth_dig`** (41.5 x 24.1 x 21 m, front 4.9, 1,462 triangles, sways). The mammoth dig: a limestone and glass hall open to the road, a mounted Columbian mammoth standing over the bone bed inside, two great tusks arching over its forecourt and a painted mammoth walking along its roof. Stands BEHIND its origin, 37 m wide, 18 deep, 21 to the top of the roof sign. `text` is the name on its beam.
- **`waco.dig_pit`** (14.5 x 9.6 x 4.7 m, front 4.1, 378 triangles). Where the bones came out of the creek bank: an open pit under a shade canopy, tusks and ribs half out of the clay, two diggers.
- **`waco.silos`** (45.1 x 15.4 x 42.3 m, front 7.4, 704 triangles). The two old grain silos downtown: rusted steel 36 m tall, a headhouse across their tops, the brick mill beside them. Stands ON the silos' middle. `text`: 'BRAZOS|FEED CO', one name a silo.
- **`waco.lookout`** (18.4 x 16.7 x 21.6 m, front 7.2, 974 triangles, sways). The lookout on the bluff: a crag of white limestone with a walled terrace on top, a stone shelter under a tile roof, a telescope, the Texas flag. Its origin is at road height near the terrace's middle. Stand it 17.9 m off the road (the last of the level run-off) where a cliff road keeps a shelf of ground between two drops: the terrace then reaches from 11 m off the road out to 27 m on its crag, and everything solid on it is 17 m out or more.
- **`waco.bluff_posts`** (6.2 x 0.4 x 1.1 m, front 0.2, 72 triangles). Three limestone posts along a cliff edge, 2.9 m apart: place a run 8.7 m apart. They mark the edge and stop nobody.
- **`waco.ledge`** (10.8 x 6 x 2.5 m, front 3, 48 triangles). A ledge of layered white limestone breaking out of the hillside, about 9 m long and 2.6 high.
- **`waco.paintbrush`** (6.4 x 5.6 x 0.8 m, front 2.8, 26 triangles). A patch of Indian paintbrush, 6 m across, a few bluebonnets among it.
- **`waco.verge`** (8.1 x 5.2 x 0.8 m, front 2.6, 30 triangles). A spring verge: bluebonnets with paintbrush, a daisy and a primrose or two among them, a strip 8 m along the road and 4 m deep. Place a run 8 to 14 m apart. 30 triangles.
- **`waco.pecan`** (8.7 x 6.4 x 12.7 m, front 3.3, 100 triangles). A pecan of the river bottoms: a tall straight trunk and a high, open crown. 13 m.
- **`waco.flood_gauge`** (0.3 x 0.6 x 3.4 m, front 0.3, 14 triangles). A flood gauge at a low water crossing: a white post marked in feet, its face toward the cars.
- **`waco.picnic`** (15 x 8.6 x 5.3 m, front 0.5, 360 triangles). A park picnic shelter: timber posts under a shingle roof, two tables, a barrel smoker with its stack, a family.
- **`waco.zoo`** (26.5 x 16.7 x 9.4 m, front 1, 1,058 triangles). The park zoo's giraffe yard beside the road: a level sand yard behind a stone wall and rail, three giraffes (their heads are above the oaks' lower limbs: seen from a long way down the road), a thatched barn, a feeding deck with visitors, and a tall ZOO sign toward the cars. Stands BEHIND its origin, 27 m along the road and 17 deep. `text` is the name on its sign.
- **`waco.deer`** (6.7 x 4.1 x 2.2 m, front 2.2, 216 triangles). Three white-tailed deer grazing, one with its head up. Stand them on a lawn 17 m or more off the road. About 170 triangles.
- **`waco.park_gate`** (2.2 x 49.4 x 9.1 m, front 47.7, 180 triangles). The park's gate. SPANS: a limestone pier each side of the road, a timber beam across, the park's name hanging from it and read from both ways. `text` is the name.
- **`waco.kayaks`** (8.7 x 5.2 x 1.3 m, front 2.2, 124 triangles, sways). Two kayaks out on the water, bobbing. Place it in the river: its origin is at the surface.
- **`waco.riverboat`** (5.4 x 20.9 x 9.5 m, front 9.5, 458 triangles, +2 draw, moves). A little sternwheel riverboat that cruises a long oval on the river: 18 m of boat, out to 96 m from its origin along the prop's own -z and back in 80 seconds. Stand its origin in the river, the river running away from the road. One draw call, and one for its name.

### Carlsbad, CAVERN PLUNGE: `carlsbad.`

- **`carlsbad.natural_entrance`** (315.2 x 141 x 103.7 m, front 98.7, 3,946 triangles, +2 draw, moves). The cavern's natural entrance: a cliff of bedded limestone across the road with the cave's mouth through it, fangs of stone under its lip, and the evening bat flight spiralling up out of it and away toward the river. It spans the road: place it a few metres before a cave tunnel begins, with `off` 2 to 6. seed 1 is the plain way out at the far end: lower, no bats. Three draw calls for the bats (two turning columns and the stream that leaves).
- **`carlsbad.amphitheater`** (32.6 x 16.8 x 3.7 m, front 8.6, 1,156 triangles, sways). The bat flight amphitheatre: banks of stone benches in an arc, full of people watching the sky, a ranger at the front, lamps and a sign. Its open side looks along +z (at the road): `turn` it to look at the cave's mouth. 31 x 15 x 7.
- **`carlsbad.overlook`** (18.2 x 9.1 x 4.1 m, front 3, 760 triangles, sways). A rim overlook for the outside of a bend: a masonry terrace with a parapet round the far side, a stone ramada roofed on timber vigas, coin telescopes, a pickup, people looking out over the valley and two watching the race. Stands on its origin, the open side to the road: behind a wall or barrier, or at `off` 20. 18 x 9 x 4.
- **`carlsbad.park_sign`** (3.6 x 5.4 x 2.9 m, front 2.7, 26 triangles). A brown park sign on a masonry foot, turned to meet the cars. text is its words (one or two lines).
- **`carlsbad.flume`** (203.2 x 19.6 x 20.3 m, front 9.8, 1,990 triangles). The old concrete flume that carries the irrigation canal over the Pecos: four tall arches, the trough along the top, and a string of coloured lights the length of it. It runs along the prop's x (so beside a bridge it crosses the same river) and stands on the water wherever its origin lands: its heights are measured from the river, world height 0. 139 x 7 x 21.
- **`carlsbad.headframe`** (87.4 x 67.7 x 31.9 m, front 9.2, 908 triangles). A potash mine out on the flats: the headframe over the shaft with its two sheave wheels, the hoist house, the mill and its conveyor, and the pale hill of tailings behind. text is the name on the hoist house. 86 x 60 x 31.
- **`carlsbad.reef`** (56 x 24.9 x 16.4 m, front 14.3, 746 triangles). A stretch of the reef's escarpment: four towers of bedded limestone side by side along the prop's x, on a skirt of fallen rock. seed changes their heights. 52 x 22 x 14 to 24.
- **`carlsbad.prow`** (82.8 x 51.6 x 52 m, front 25.8, 947 triangles). The prow at the end of the reef: one great sheer buttress on a long apron, a lower shoulder beside it. 60 x 44 x 52.
- **`carlsbad.boulder`** (3.8 x 3.4 x 1.2 m, front 1.7, 60 triangles). Boulders of the reef's limestone fallen by the road: two or three together. seed changes them.
- **`carlsbad.trail_rail`** (8 x 0.5 x 1.1 m, front 0.1, 42 triangles). Eight metres of the cave trail's handrail along the road, and a low lamp. For runs: `step` 8 m. 36 triangles.
- **`carlsbad.formation`** (2.8 x 1.9 x 4.2 m, front 1, 60 triangles). Something the cave has grown, for the floor beside the road (`off` 0.8 to 2). seed picks: 0 tall stalagmites, 1 a popcorn dome, 2 a drapery lit from behind, 3 two columns into the wall, 4 a bed of glowing crystal. Each has its own lamp. 60 to 110 triangles.
- **`carlsbad.pool`** (7.2 x 2.5 x 1.9 m, front 1, 46 triangles). A still green pool behind a rimstone dam, lit from under the water, a few small stalagmites round it. `off` 1 to 1.6. 7 x 2.4.
- **`carlsbad.chandelier`** (15.8 x 15.2 x 4.7 m, front 30.8, 214 triangles). A chandelier of stalactites over the road, soda straws among them lit from inside. Stands at the road's edge (`off` 0.5 to 2) and hangs over its middle. seed picks the light: amber, green, violet. About 90 triangles.
- **`carlsbad.string_lights`** (0.4 x 0.4 x 5.7 m, front 0.2, 20 triangles). A post of the riverwalk's string lights. Place a run with `count` and `step` (8 to 16 m apart): each strings its bulbs back to the post before it in the run, as power poles do. About 90 triangles a post with its string.
- **`carlsbad.ocotillo`** (2.5 x 3.1 x 5.4 m, front 1.4, 120 triangles). An ocotillo: a spray of long thorny canes from one root, a flame of red flowers at the tips. 5 m.
- **`carlsbad.sotol`** (2.3 x 2.4 x 4.5 m, front 1.2, 98 triangles). A sotol: a round head of narrow grey leaves and a tall flower stalk. 4.5 m.
- **`carlsbad.cholla`** (1.9 x 1.6 x 2.4 m, front 0.9, 112 triangles). A tree cholla: a woody trunk and jointed arms, yellow fruit at their ends. 2.4 m.
- **`carlsbad.creosote`** (2.1 x 2.2 x 1.8 m, front 1.1, 58 triangles). A creosote bush: thin dark stems under a loose olive crown. The commonest thing in this desert. 2 m.
- **`carlsbad.cottonwood`** (10.7 x 11 x 13.6 m, front 5.6, 216 triangles). A cottonwood of the river bottom: a pale furrowed trunk, heavy limbs, a tall crown gone gold. 13 m.

### Big Spring, SCENIC MOUNTAIN: `bigspring.`

- **`bigspring.hotel`** (26.8 x 22.6 x 64.1 m, front -0.1, 484 triangles). The tall hotel: fifteen storeys of buff brick from the 1930s on a stone ground floor, stepping back to a crown with the name in red letters on the roof, read from all four sides. It dwarfs the rest of downtown. 26 x 21 x 62 m. text is its name (default CROSSROADS).
- **`bigspring.refinery`** (65.7 x 40.1 x 61.3 m, front -1, 2,134 triangles, sways). The refinery: three fractionating columns, the cracker in its steel frame, a heater and its stack, two pressure spheres, a pipe rack along the front with the company's board, and a flare that burns. The road runs round it. 62 x 36 x 60 m. text is the name on the board.
- **`bigspring.tank_farm`** (62 x 20.9 x 12.3 m, front 0.7, 760 triangles). Three storage tanks behind an earth bund: floating-roof tanks in white and cream, a stair up each, the company's name round the middle one. 62 x 22 x 13 m. text is the name.
- **`bigspring.pipe_bridge`** (5 x 48 x 14.9 m, front 47, 588 triangles). A pipe bridge over the road: two braced steel towers and a truss carrying four lines across, two of them jumping up in an expansion loop over the middle, all four running down into the ground at each end. A yellow board hangs on it facing the cars. Clear under it: 9.8 m. text is the board's words. Spans: place with `off` 2 to 8.
- **`bigspring.freight`** (44.5 x 3 x 4.5 m, front 1.5, 408 triangles). Three freight cars standing on a siding: a boxcar, a tank car and a covered hopper, coupled. Stands ON its origin, its length along the road, on the rails of a `side.rail_track` placed at the same spot. 44 x 3 x 5.3 m. text is the railroad's name on the boxcar; seed re-orders and repaints.
- **`bigspring.mesa`** (153 x 105.7 x 35.9 m, front 50.1, 504 triangles). A limestone-capped mesa for the middle distance: a long flat-topped bluff, red talus under a band of cliff and a pale cap, juniper dotted up its slopes. Stands ON its origin, its length along the road. About 150 x 80 x 38 m; seed re-rolls its shape. Give it room: `off` 60 or more.
- **`bigspring.bluff`** (27.4 x 12.4 x 13.1 m, front 0.1, 192 triangles). A length of bluff beside the road, where the mountain road is cut into the slope: a talus apron, two ledges of red rock and a cap of pale limestone, a juniper holding on up top. Stands BEHIND its origin; 27 m along the road, 12 deep, 8 to 13 m tall (seed). Made for runs: `count` with `step` 26 m of the lap. Its rock runs 6 m into the ground, for the slope of a climb.
- **`bigspring.juniper`** (4.2 x 3.9 x 2.9 m, front 1.7, 88 triangles). A redberry juniper: a low, dense, dark cedar on a twisted trunk. 4 x 4 x 3.4 m.
- **`bigspring.cholla`** (2.3 x 2 x 2.5 m, front 1.2, 126 triangles). A tree cholla: jointed arms on a short trunk, pale with spines, magenta blooms at the tips. 2.4 x 2.4 x 2.6 m.
- **`bigspring.park_sign`** (8.2 x 5.4 x 3.2 m, front 2.7, 62 triangles). A park sign in the old style: two stone piers and a routed timber board. text is its words (default the state park's).
- **`bigspring.lookout`** (27.2 x 20.3 x 10.7 m, front 1.6, 1,034 triangles, sways). The lookout on the summit: a shelter of limestone piers and heavy timber under a low hipped roof, built in the 1930s, a chimney at one end, a stone wall along its front, two telescopes, the state flag, visitors at the wall and their pickups parked behind. A board gives the mountain's name and height to the cars as they come. 22 x 20 x 11 m. text is the board's words.
- **`bigspring.spring`** (32.8 x 31 x 11 m, front -0.6, 784 triangles, sways). The big spring: a pool of clear water in a basin of limestone under a ledged bluff, the water running from a crack in the rock, cottonwoods over it, a rail and a stone marker out front. 34 x 30 x 12 m. text is the marker's words.
- **`bigspring.amphitheatre`** (41.6 x 27.9 x 8.9 m, front 1.3, 902 triangles). The stone amphitheatre: six curved rows of limestone seats climbing a bank round a stage, a stone wall behind the top row, a few people on the seats. Seen from the road you look past the stage up the rows. 40 x 24 x 7 m. text is the board's words.
- **`bigspring.cottonwood`** (7.6 x 6.2 x 10.6 m, front 3.1, 78 triangles). A cottonwood standing alone, for the park's shade: 9 to 12 m tall (seed). Stands ON its origin.
- **`bigspring.picnic`** (8 x 6.2 x 4.6 m, front 3.1, 224 triangles). A picnic shelter as the park was given in the 1930s: four limestone piers under a low timber roof, a stone table and its benches, a cooler, somebody come to watch the race. Stands ON its origin. 8 x 6.2 x 4.5 m.

### Sweetwater, TURBINE TWISTER: `sweetwater.`

- **`sweetwater.blade_gate`** (16 x 55 x 81.1 m, front 19.9, 424 triangles, +1 draw, moves). A big turbine standing by the road with its rotor square across it, facing the cars: stood 18 m or more from the edge, its blades sweep over the road 17 m up and more. 48 m to the hub, 34 m blades. About 250 triangles and one draw call (the rotor).
- **`sweetwater.blade_truck`** (74 x 6 x 4.8 m, front 3.2, 778 triangles, sways). A turbine blade on its way up to the ridge: a tractor and a steerable dolly carrying it along the road, an escort pickup ahead and one behind with OVERSIZE LOAD on its tailgate. 62 m long along the road, nose the way the cars go: wants level ground. About 600 triangles.
- **`sweetwater.blade_monument`** (6.8 x 6.8 x 26.3 m, front 3.4, 126 triangles). A retired blade stood on end as the town's monument, 25 m. About 60 triangles.
- **`sweetwater.laydown`** (46 x 26 x 24.5 m, front 0, 856 triangles). The wind farm's laydown yard: three blades on their cradles, two tower sections, a crawler crane with its boom up, the site office and a crew truck, on a caliche pad. **Behind** its origin: 46 wide, 26 deep, the boom 24 m tall. Wants level ground. About 330 triangles.
- **`sweetwater.substation`** (34.2 x 22.2 x 9.9 m, front -0.4, 862 triangles). The substation where the farm's lines gather: a fenced gravel yard, two transformers, the steel bus gantries with their insulators, a control house. **Behind** its origin: 34 wide, 22 deep, 11 m tall. About 300 triangles.
- **`sweetwater.rattler`** (15.7 x 15.8 x 15 m, front 7.9, 1,346 triangles, sways). The roundup's giant rattlesnake: a western diamondback coiled on a stone drum, reared up with its mouth open and its rattle going. 15 m tall, 16 m across. About 1,000 triangles.
- **`sweetwater.coliseum`** (53 x 37.2 x 14.8 m, front 0.6, 358 triangles). The county coliseum, home of the roundup: a long hall under a bow roof, a lobby with three doors, the roundup's banner over them. **Behind** its origin: 54 wide, 37 deep, 15 tall.
- **`sweetwater.hangar`** (46.1 x 27.2 x 13.5 m, front -0.4, 350 triangles). A wartime hangar: corrugated walls under a bow roof, its doors rolled open on a trainer's nose, a lean-to office. **Behind** its origin: 46 wide, 28 deep, 13.5 tall.
- **`sweetwater.trainer`** (12.6 x 9.9 x 3.5 m, front 3.8, 382 triangles). A silver advanced trainer parked on the apron, nose toward the road (the track's `turn` swings it): a radial engine, a long greenhouse canopy, yellow wingtips. 12.6 m span. About 170 triangles.
- **`sweetwater.control_tower`** (9 x 8 x 15.2 m, front 4, 386 triangles). The field's control tower, the wartime kind: a clapboard block, a second floor set back, a glass cab under a red roof, a walkway round it, steps up the side. 8 square, 15 m tall.
- **`sweetwater.runway_light`** (0.2 x 0.2 x 0.6 m, front 0.1, 24 triangles). A runway edge light on a stub: `seed` even white, odd blue. 24 triangles.
- **`sweetwater.quarry_wall`** (30.6 x 31.7 x 18.2 m, front 2.6, 276 triangles). 30 m of the pit's wall: three white benches stepping back and up 13 m. **Behind** its origin; made for runs round the pit (overlap them on the outside of a bend), `scale` for where the road is climbing out. About 250 triangles.
- **`sweetwater.red_bank`** (30.6 x 31.7 x 18.2 m, front 2.6, 228 triangles). The same in the red beds of the breaks, grass and cedar on top: the sides of a gully. **Behind** its origin.
- **`sweetwater.boulder`** (5.3 x 5.2 x 1.8 m, front 2.6, 40 triangles). Red sandstone boulders, 5 m across. 40 to 60 triangles.
- **`sweetwater.big_boulder`** (9.1 x 9.2 x 3.1 m, front 4.6, 40 triangles). The same fallen from a gully's wall, 9 m across and 4 m tall.
- **`sweetwater.mesa`** (53.1 x 51 x 30.5 m, front 25.1, 540 triangles). A mesa of the Callahan Divide: red talus, a cliff band, a pale caprock ledge, grass and cedar on its flat top. 19 to 29 m tall, 50 to 95 m across its foot. About 330 triangles.
- **`sweetwater.gyp_floor`** (26 x 15.5 x 0.6 m, front 0, 26 triangles). The pit's floor: 26 m of white gypsum laid over the run-off, 15.5 m back from its origin, with a haul road's tracks in it. **Behind** its origin; only for a LEVEL stretch of road.
- **`sweetwater.gyp_yard`** (40 x 40 x 0 m, front 20, 80 triangles). The middle of the pit's floor: a white disc 40 m across, for the inside of the hairpin where the straight slabs of `gyp_floor` would lap onto the road. Stands ON its origin, on level land.
- **`sweetwater.gyp_pile`** (32.3 x 15.3 x 9.3 m, front 8.5, 350 triangles). Stockpiles of crushed gypsum under a stacker conveyor, and a wheel loader working them. 30 m across, 9 m tall. About 230 triangles.
- **`sweetwater.haul_truck`** (9.5 x 4.6 x 5.9 m, front 2.3, 390 triangles). A quarry haul truck, loaded: nose the way the cars go. 9.6 m long, 5.6 m tall. About 130 triangles.
- **`sweetwater.gypsum_plant`** (84 x 42 x 40.8 m, front 2, 1,154 triangles, sways). The wallboard plant: a long board shed with its docks, the mill tower, three silos, two stacks breathing steam, a belt climbing from the stockpile, pallets of board in the yard. **Behind** its origin: 66 wide, 28 deep, 36 tall. About 560 triangles.
- **`sweetwater.cedar`** (4.4 x 3.8 x 5.5 m, front 1.9, 80 triangles). A cedar (the redberry juniper of the Callahan Divide): a dark, round-shouldered bush of a tree, 4 to 6 m. About 80 triangles.

### Dalhart, PANHANDLE BLIZZARD: `dalhart.`

- **`dalhart.rail_line`** (109.4 x 687.4 x 27 m, front 493.4, 1,748 triangles, +2 draw, moves). The freight line, all of it: a girder bridge that carries it over the road where this prop stands (spans: place with `off` 1.5 to 4 where the road runs square to the line and 8 m or so below it), the fill either side, the track running 500 m out each way, the planked grade crossing where it meets the road again in town, and a grain train that shuttles along it and over the bridge. text is the railroad's name. Two draw calls of its own (the train, its name).
- **`dalhart.elevator_row`** (96.8 x 18.1 x 51.8 m, front 12.3, 1,550 triangles, sways). The concrete grain elevator beside the tracks: nine silos under a gallery with one tall letter on each of seven of them (text, default DALHART), the workhouse at one end, a grain dryer steaming at the other, a grain truck and pickups on the apron. Stands ON its origin, 80 m long: `off` 24 or more.
- **`dalhart.feed_pens`** (68.2 x 33.3 x 12 m, front 2.8, 2,582 triangles, sways). Feed yard pens: a block of four pens 64 m along the road and 28 m back, trodden dark in the snow, cable fence, the concrete feed bunk along the road with a row of cattle at it, mounds, a steel windbreak along the back, the yard's sign at the end the cars come from. Stands BEHIND its origin on a pad: `off` 19 or more. text is the yard's name.
- **`dalhart.feed_mill`** (43.5 x 17.3 x 55.1 m, front 6.9, 1,340 triangles, sways). The feed mill: a tin tower with its leg and spouts, four hopper-bottomed bins, the steam flaker's stack rolling steam, a feed truck loading. Stands ON its origin: `off` 24 or more. text is its name.
- **`dalhart.loading_chute`** (39.9 x 11.6 x 12.5 m, front -0.2, 1,642 triangles, sways). The shipping pens: a cattle truck backed to the loading chute, steers going up the ramp, the crowding pen behind, the scale house and a yard light. Stands BEHIND its origin, the truck along the road: `off` 17 or more, level land. text is what the trailer says.
- **`dalhart.hay_barn`** (21.6 x 11.6 x 9.6 m, front -0.4, 1,052 triangles). The hay barn: an open pole barn under a tin roof, round bales stacked three high in it, the loader tractor carrying one out. Stands BEHIND its origin, 21 m along the road and 11 back: `off` 17 or more. text is on its gable board.
- **`dalhart.bait_shop`** (22.5 x 7.2 x 9.2 m, front -0.1, 592 triangles, sways). The bait shop on the lake shore: a timber shack with a false front, a stove going, a porch, snowmobiles and an upturned boat outside, pennants strung to poles either side. Stands BEHIND its origin, 20 m along the road: `off` 17 or more. text is its name.
- **`dalhart.empty_saddle`** (6.5 x 4.5 x 7.8 m, front 2.3, 320 triangles). The Empty Saddle monument: a riderless horse, saddled, on a stone pier where the highways meet. About 7 m tall at scale 1. Stands ON its origin, side on to the road.
- **`dalhart.spillway`** (27.8 x 5.8 x 7.1 m, front 3.3, 618 triangles). The spillway of the dam: a concrete weir across the creek, piers under a steel walkway, gate hoists, and the overflow frozen where it fell. Stands IN the creek, its downstream face to the road: place it on the creek's line, `off` about 19 beside the jump. 22 m across.
- **`dalhart.lake_ice`** (636.1 x 96 x 9.1 m, front 105, 2,778 triangles, sways). The lake frozen over, and the creek below the dam with it: a sheet of ice laid just over the water (the banks hide its rim), swept and drifted, with a rink cleared on it, skaters, a burn barrel, and a camp of ice-fishing shacks with a pickup driven out to them. It finds the lake by itself (see LAKE and CREEK above): place it once, anywhere near.
- **`dalhart.elm`** (6.9 x 8.3 x 9.2 m, front 3.8, 142 triangles). A bare elm of a shelterbelt, 7 to 11 m, snow in its fork. About 125 triangles.
- **`dalhart.snow_fence`** (14 x 9 x 1.8 m, front 2.8, 164 triangles). 12 m of slatted snow fence along the road, a drift piled in its lee. About 60 triangles.

### The battle arenas: `arena.`

- **`arena.wash_exit`** (26.3 x 51.7 x 24.2 m, front 4.7, 1,808 triangles, sways). The exit end of the wash tunnel, standing 6 m into the lot from its north wall: the mouth lit in every colour, the lobby to one side and the sign tower at the other, and the tunnel's long hall running off behind. The block is 26 x 6 m.
- **`arena.canopy`** (17 x 9 x 5.9 m, front 4.5, 572 triangles). A vacuum canopy to drive under, 17 x 9 m: a roof with a lit soffit on two columns 10 m apart (the columns, 1.3 m square with their vacuums, are the arena's blocks).
- **`arena.lamp_island`** (4.6 x 2.4 x 9 m, front 1.2, 146 triangles). A lamp island, 2.4 m square: a kerb with hazard stripes, a bed of gravel, a two-armed lamp. seed 1 leaves the lamp off for whatever else stands there.
- **`arena.pylon_island`** (10 x 4.4 x 1.9 m, front 2.2, 160 triangles). The island the pylon sign stands on, 10 x 4.4 m against the south wall: a kerb, a bed, lights on the sign.
- **`arena.parked_trio`** (7 x 4.9 x 1.7 m, front 2.5, 424 triangles). Three cars parked side by side with their noses to the wall, 7.6 x 4.8 m. One has its brake lights on.
- **`arena.vac_car`** (2 x 4.6 x 1.5 m, front 2.3, 148 triangles). One car at the vacuums, its nose along +z: 2.2 x 4.8 m.
- **`arena.vend_station`** (9.2 x 3.3 x 3.7 m, front 1.7, 168 triangles). The vending wall, 9 x 3.2 m against a wall: three lit machines and the mat cleaner under a roof.
- **`arena.air_station`** (9 x 3.2 x 3.1 m, front 1.6, 220 triangles). The air and water station, 9 x 3.2 m against a wall: the attendant's booth, the air tower, towel bins, cones.
- **`arena.mud_corner`** (14.2 x 14.3 x 5.4 m, front 6.1, 2,460 triangles). A corner of the pit, 11 m square: a bank of mud slumped against the quarry behind a retaining wall. Its open corner is at the prop's (+x, +z). seed picks what the wall is made of and what is stuck in the mud.
- **`arena.muddy_throne`** (30.7 x 22.9 x 21.2 m, front 3.9, 3,736 triangles, sways). Muddy's seat, the block 18 x 7 m against the north wall, and Muddy over it: a glob of mud 19 m high in a niche of the quarry, crowned with a tyre, a board in one fist and a wash brush in the other. His eyes are lit.
- **`arena.drain_pipe`** (3.4 x 17.5 x 5.4 m, front 3.5, 280 triangles, sways). A drain out of the quarry wall, the block 3.4 x 6 m: a concrete pipe on cradles, its mouth at the prop's +z, sludge running out of it.
- **`arena.junk_gate`** (15.4 x 3.8 x 11.8 m, front 2.3, 1,058 triangles, sways). The gate at the foot of the haul road, the block 10 x 4 m: wrecked cars stacked across the way in, and Muddy's board hung over them between two poles.
- **`arena.tyre_tower`** (3.2 x 2.4 x 6.4 m, front 1.2, 216 triangles, sways). A tower of tractor tyres, 2.4 m across, with Muddy's flag in it (seed 1: a fire on top instead).
- **`arena.wreck`** (2.1 x 3.6 x 1.6 m, front 1.8, 294 triangles). A wrecked kart sunk in the mud, 2.2 x 3.6 m, its nose along +z.
- **`arena.mud_sign`** (3.4 x 0.3 x 3.6 m, front 0.1, 24 triangles). One of Muddy's boards on two crooked posts, 3.2 m wide. text is what it says; seed its paint.
- **`arena.drum_fire`** (0.8 x 0.8 x 2.4 m, front 0.4, 190 triangles, sways). An oil drum with a fire in it.
- **`arena.excavator`** (3.4 x 10.4 x 6.6 m, front 7.9, 172 triangles). The quarry's old excavator, left where it stopped: tracks, a cab, the boom reaching out along +z.
- **`arena.junk_car`** (2 x 4.6 x 1.2 m, front 2.3, 148 triangles). A car the quarry kept: rusted, on its rims, mud over its hood. seed picks which and how rusty.
- **`arena.cliff_pipe`** (2 x 7 x 0.9 m, front 3.1, 212 triangles, sways). A drain in the top of the quarry's upper face: stands on the rim with its mouth out over the face at +z, and pours down the 10 m to the bench.
- **`arena.rim_fence`** (20.5 x 0.3 x 2 m, front 0.1, 112 triangles). 20 m of what fences the quarry's rim, along the prop's x: crooked posts, two wires, a board.

## Looking at them

The prop sheet is `dev/cart.html?view=props` (`game/dev/propsheet.ts` lists its options): every
prop in a cell of its own with its name, size, triangles and what it costs.

| What | Command |
| --- | --- |
| Photograph every page of the sheet | `node scripts/cart/serve.mjs --port <p> -- node scripts/cart/props-sheet.mjs --port <p> --out <dir>` |
| Only some | add `--set town` (or `side`, `base`, or your track's file: `--set waco`), `--only town.diner,oak`, `--match water` |
| At dusk | add `--theme oilpatch` (any theme's name) |
| Your own words, another seed, the other side of the road | add `--text "MY TOWN"`, `--seed 3`, `--side -1` |
| From another angle | add `--az -60 --el 20` (degrees round from the front, and up) |
| On a hillside | add `--slope 0.12` (the ground tilted under each prop: what shows where the land falls away) |
| As in a battle arena (no road) | add `--noroad` |
| Measure every prop (the numbers in this file) | add `--table props.json` |
| As a driver meets them | add `--street`: the props stand down both sides of a straight road in one sink, as on a track, photographed from a kart every `--stride` metres, with each frame's draw calls and triangles. `--repeat 5 --gap 40` stands each five times in a row (wires, rails). |

It exits 1 if any prop warns or throws, so it is also the check that a new prop builds clean. A
track's own props (`game/render/props/<track>.ts`) show up on the sheet by themselves: `--set <track>`.

## Building your own: the kit

A track's landmarks go in `game/render/props/<track>.ts` as `PropBuilder`s. `game/render/propkit.ts`
is what they are built with; its comments say what each thing costs. The parts worth knowing:

**What the builder is handed (`PropCtx`, `c`).**

| | |
| --- | --- |
| `c.b`, `c.glow` | Still lit shapes, and shapes that glow whatever the light. Already placed and turned: add shapes in the prop's own space. |
| `c.text`, `c.seed`, `c.scale`, `c.theme`, `c.road` | What the track gave. `c.road` is `{ halfW, off, side }` or null in an arena. |
| `c.r(k)` | A repeatable number 0..1, different for each `k`. Never `Math.random`. `pick(c, list, k)` chooses from a list with it. |
| `c.dusk` | The sun is low: light the windows. `glass(c, k)` and `windows(...)` already do. |
| `c.flow` | 1 if the cars drive toward the prop's +x, -1 toward -x. A face they must read: `ry = -c.flow * Math.PI / 2`. |
| `c.sign(text, w, h, x, y, z, opts)` | Words on a face, on the course's shared sheet: no draw call, no texture of its own. `opts`: `bg`, `fg`, `border`, `sub` (a small second line), `ry` (which way it faces), `rx` (leaned back), `px` (sharper: 96, 128). `bg: 'none'` leaves the letters standing alone. |
| `c.art(key, pw, ph, paint, w, h, x, y, z, ry, rx)` | A face you paint yourself on a canvas, once per `key` (a clock, a chevron, a football field). |
| `c.band(text, r, w, h, x, y, z, opts)` | Words bent round a tank of radius `r`. |
| `c.logo(w, x, y, z, ry)` | The Mighty Wash logo, `w` wide and `w / 2.71` tall. Every logo on a track is one draw call. |
| `c.sway(build, how)` | Shapes that flutter or bob in the shader: no draw call of their own. `flag`, `bunting`, `crowd` are built on it. |
| `c.part(build)` | A mesh of its own for something that travels or turns: one draw call each. Position it with `c.world(...)`. `c.animate(fn)` runs every frame: allocate nothing in it. |
| `c.signPart`, `c.logoPart` | Words or the logo to hang on a part (`part.add(m)`), reading right from both sides. |
| `c.memo` | Notes shared by the whole course, for props that link to the last of their kind (`strung`). |

**Shapes** (first argument a batch: `c.b`, `c.glow`, or a part's): `sbox` (a box shaded darker
toward its foot, 12 triangles), `plane` (a flat patch seen from its front, 2: what windows, doors
and trim are made of), `cap` (a box with no back or underside, 8), `prism` (a gable, 8), `wedge`
(a ramp, an awning, a lean-to roof, 8), `frustum` (a block that narrows upward, 12 to 16), `hip`
(a hip roof, 8), `gable` (a whole pitched roof with its end walls, 32), `dome` (70), `tube` (a bar
between two points, 8), `wire` (a drooping wire, 24), `pennant` (1). And `Batch`'s own `box`, `cyl`,
`cone`, `ball`, `sphere`.

**Building blocks:** `walls(b, w, h, d, tint, x, z, y)` makes a block and hands back its four
faces; then on a face `windows`, `door`, `awning`, `cornice`, `fplane`, `fbox` put things at
`(u along the wall, v up)`. A block that stands on the ground (`y` 0) runs `FOOT` (3 m) on down
into it, for slopes (see "Hills"); `footed(b, w, h, d, x, z, tint)` is the same for a plinth, a
slab or a pier, and anything else heavy that touches the ground should start below it too (a
cylinder 3 m longer and 1.5 m lower costs nothing). `vehicle(c, kind, x, z, ry)` parks a car,
pickup, suv, van, bus, semi or tractor. `person`, `cow`, `tiers` + `crowd`, `flag`, `bunting`,
`lightTower`, `beacon` (a lamp that blinks), `strung` (wires back to the prop before it in a run:
see "Wires"), `tone(tint, 0.8)` (a shade darker). `props/town.ts` and `props/side.ts` are 150
worked examples.

**Rules that keep a track fast**

- Words go through `c.sign`, never `c.words` + `c.panel` (a texture and a draw call each).
- Things that move a little go through `c.sway`, never `c.part`.
- A flat patch (`plane`) where only one side is seen, not a box.
- A post goes BEHIND the face it carries, never through it: a sign's words are the first thing a
  driver looks at.
- Count: a typical building here is 150 to 450 triangles; a landmark may spend 800.
- `Batch.quad` takes its corners as they are and ignores where the prop stands: use `plane`.
