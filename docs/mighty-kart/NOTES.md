# Mighty Kart: notes for whoever works on it next

A kart racer under IT (`/app/mighty-kart`, Mighty Wash only, the same roles and `mighty_wash`
flag as Super Mighty Maxx). Six racers from the Mighty Friends cartoon, eight tracks that are
Mighty Wash sites, car wash power-ups, Grand Prix and Battle against CPU racers, and PLAY
TOGETHER for up to four people on one Wi-Fi. Built 2026-12-17 for Kevan.

It plays like the kart racers of the mid-90s (a grid, three laps, cups of four, a hop and a
drift with a boost, item boxes weighted by place, CPU racers on a rubber band, flat character
art on 3D tracks) and copies none of them: the items, tracks, music, names and look are its own.
Keep it that way.

`game/...` below means `src/features/it/cart/game/...`. Commands run from `op/`.

## Where things are

| Path | What |
| --- | --- |
| `MightyCartPage.tsx` | The route. Hands the game the leaderboard (once migration 0300 is applied) and the Supabase link-up for PLAY TOGETHER. |
| `CartGame.tsx`, `ui/`, `cart.css` | The React layer: host, menus (`Menus.tsx`), HUD (`Hud.tsx`), lobby, touch buttons. Sized in em from the stage's height. |
| `game/app.ts` | The game without React: the loop, the screens, a Grand Prix's bookkeeping, sound triggers, what the HUD shows. |
| `game/types.ts`, `tuning.ts`, `roster.ts` | The shared shapes; every gameplay number; the racers' names and bars. |
| `game/sim/` | The simulation. No DOM, no three.js: it runs in Node. `course.ts` (a track or arena as ground to drive on), `kart.ts` (driving), `race.ts` (items, hazards, laps, places, the end), `ai.ts` (CPU racers). |
| `game/tracks/` | One file a track, `arenas.ts`, and `index.ts` with the cups. |
| `game/render/` | three.js. `view.ts` (scene, camera, light), `coursemesh.ts` (road, wash tunnel, caves, bridges, land), `props.ts` (scenery), `themes.ts` (each region's sky and ground), `kartview.ts` (karts and drivers), `entityview.ts`, `particles.ts`, `textures.ts` (every texture is painted on a canvas), `art.ts` (the character atlases). |
| `game/art/` | Generated: `atlas/*.webp` and `chars.ts`, cut from the sheets by `scripts/cart/cut-sprites.mjs`. Never edit by hand. |
| `game/audio/` | Synthesized music and effects (Web Audio, no files). `types.ts` is the contract. |
| `game/net/` | PLAY TOGETHER: `session.ts` (rooms, WebRTC, who decides what), `types.ts`. |
| `game/dev/` | The dev page's harness. Not in the production build. |
| `scripts/cart/` | Tests and tools (below). `source/*.png` are the character sheets as Kevan sent them: never modify. |
| `src/lib/queries/cartScores.ts`, `cartNet.ts` | The leaderboard's table and the Realtime channels. |

## Commands

| What | Command |
| --- | --- |
| Typecheck the game | `npx tsc -p scripts/cart/tsconfig.json` |
| The rules (70 checks, on test ovals built inside it) | `node scripts/cart/test.mjs [--only <text>]` |
| A track's numbers, ramps, hills, a map, a CPU race | `node scripts/cart/track.mjs <id\|all> [--race] [--class 0\|1\|2] [--map out.png] [--quick] [--ramps at:power:gap[:lat0:lat1],...] [--where power[:gap]]` |
| A whole track in pictures, with frame costs | `node scripts/cart/serve.mjs --port <p> -- node scripts/cart/tour.mjs <track> --port <p> --out <dir> [--n 10] [--at ..] [--look ..] [--ramps ..] [--arena]` |
| The scenery library in pictures | `node scripts/cart/serve.mjs --port <p> -- node scripts/cart/props-sheet.mjs --port <p> --out <dir> [--set town\|side\|base\|<track>] [--street] [--table f.json] [--slope 0.12] [--noroad]` |
| CPU battles in each arena | `node scripts/cart/battle.mjs [arena\|all]` |
| PLAY TOGETHER, two pages over real WebRTC (33 checks) | `node scripts/cart/serve.mjs --port 5332 -- node scripts/cart/net-check.mjs --port 5332 [--mode battle] [--out <dir>]` |
| Every song and effect, by numbers | `node scripts/cart/audio-check.mjs` (about five minutes; `--mix` adds each instrument alone, about ten more) |
| The songs as written: do they compile, any wrong notes | `node scripts/cart/song-lint.mjs [--only title,hobbs] [--all]` |
| Hear the songs, jingles and effects | `node scripts/cart/serve.mjs --port 5331`, then `http://localhost:5331/dev/cart-audio.html` |
| A dev server | `node scripts/cart/serve.mjs --port <port>` (never plain `npx vite`) |
| A picture of the dev page | `node scripts/cart/serve.mjs --port <p> -- node scripts/cart/shot.mjs --port <p> --out x.png --q "<query>"` |
| Cut the character sheets again | `node scripts/cart/cut-sprites.mjs [--review <dir>]` |

The dev page is `http://localhost:<port>/dev/cart.html`, no sign-in. `?view=1&track=waco&cam=chase`
shows a bare track with six CPU karts (`game/dev/viewer.ts` lists its options). Without `view=1`
it is the whole game on a stand-in leaderboard; `game/dev/game.tsx` lists its options, among them
`go=start,mode:gp,class:1,char:tilly,cup:suds,skip` to walk the menus and `manual=1` to stop the
clock until `window.__cart.step(n)`. `window.__cart` is the `CartApp`, `window.__cartNet` the
network session.

## How the simulation is laid out

- 60 ticks a second, fixed. The renderer blends between the last two ticks.
- Axes: y up; heading 0 faces +z and grows turning left; across a track `lat` is metres left of
  the centre line. `types.ts` says this at its top; everything follows it.
- A track is a closed line of control points with a width. `buildTrackCourse` samples it every
  1.5 m and answers two questions for any point: what is the ground there (`sample`), and where
  may a kart not go (`constrain`). Walls, cliff edges (`drops`), bridges, roofed stretches and
  patches of ice, mud and oil are flags on the samples.
- A kart keeps a hint of the sample it is nearest, and only searches near it. That is what lets
  two stretches of road pass close to each other; `track.mjs` reports the closest approach and
  refuses under 6 m.
- `Kart.fx` is a set of bits for the one-off things that happened this tick (a hop, a hit). The
  app plays the sounds and particles for them and then clears them; the simulation never does.

## Adding a track

1. A file in `game/tracks/` like the others; an entry in `tracks/index.ts` and in a cup; a
   `TrackId` in `types.ts`; a `SongId` and a song if it needs its own; a `ThemeId` and a theme
   in `render/themes.ts` if its part of the country is new.
2. `node scripts/cart/track.mjs <id> --race --map out.png` and look at the map: white ticks
   are tenths of the lap (the `at` of every feature is a fraction of the lap from the start line).
3. Every track starts through its site's wash tunnel: `tunnels: [{ from: 0.012, to: 0.055, kind: 'wash' }]`.
4. Make the scenery say where it is, with landmarks of its own in `game/render/props/<id>.ts`
   (`docs/mighty-kart/PROPS.md` lists them all). The existing ones: Lubbock (Yellow House Canyon,
   windmills, the university, cotton and its gin, a prairie dog town), Midland (pumpjacks at
   sundown, the Tall City, a caliche pit, Friday night lights), Hobbs (the state line, the old air
   base and its gliders, the caprock breaks), Waco (the Brazos and its suspension bridge, the white
   bluff and lookout, the zoo, the mammoth dig, the old silos, live oaks and bluebonnets), Carlsbad
   (the caverns' natural entrance and its bats, the cave itself, the flume), Big Spring (Scenic
   Mountain, the refinery, mesas and cliffs), Sweetwater (the wind farm, the gypsum pit, Avenger
   Field, rattlesnakes), Dalhart (the freight line and grade crossing, the elevator row, frozen
   Lake Rita Blanca, the feed yard, the Empty Saddle).
5. Add the track to the leaderboard's table in a new migration (the `cart_scores_course_check`
   constraint lists the tracks by id): a race on a track the table does not know is refused.

## Adding a racer

All six have a sheet (Muddy's came on 2026-12-18; until then `render/art.ts` painted him). To add a seventh:

1. Put the sheet in `scripts/cart/source/<id>.png` in the same layout as the others (top row:
   front, three-quarter, side and back, the two middle ones facing screen-right; bottom row: four
   expressions).
2. Add the character to `cut-sprites.mjs` (its hip line, and anything it needs by hand), run it,
   and look at the review sheets.
3. Add the id to `ArtCharId`, and add stats (`tuning.ts` `STATS`), a roster entry, a driver
   height (`kartview.ts`) and a height for the menus (`TALL` in `ui/Menus.tsx`).

Muddy's sheet needed three things by hand, all in his `CHARS` entry: its backdrop is a wall over a
lighter floor (`floor`); the wet shine on him is the colour of a shadow, so shadows are only taken
off in the rows they lie in (`shadows`), or the cut ate into his shoulder; and his tail curls into
a loop with backdrop inside (`open`). A sheet of something glossy will want the same.

A sheet with a three-quarter view from behind would be worth having for every racer: it is the
one angle the sheets lack, so a kart seen from behind and to one side shows the plain back.
`Views.back34` is already read when present.

## PLAY TOGETHER

- A guest first tries a direct link to the host: WebRTC data channels with **no STUN or TURN
  servers**. That only opens where the network lets two of its devices reach each other.
- **Where it cannot, the game goes through the server** (added 2026-12-18, after Kevan and a
  coworker on one office network could see each other's room and every join timed out). A guest
  whose direct link has not opened in 4 s (`DIRECT_MS`) asks the host for the other road, and the
  same game messages then travel over the room's Realtime channel (`RelayLink` in
  `net/session.ts`): ten reports a second instead of twenty, one broadcast from the host for all
  guests on that road. It also means two sites can play each other. Why the direct link fails in
  offices: client isolation, and Chrome hiding each device's address behind an mDNS name that the
  other can only look up where the network passes multicast.
- What the server road costs: about 20 Realtime messages a second for two players (sent and
  delivered both count), some 4,000 for a three-minute race; four players about 160 a second.
  Other karts are a little less smooth on it, most of all at the start of a jump (a report is
  about a tenth of a second old when it lands).
- Supabase Realtime otherwise carries only the few messages that set a link up
  (`cart-room:<account>:<code>`) and a presence list of open rooms (`cart-lobby:<account>`).
  Nothing is stored.
- Checked by `net-check.mjs` four ways: direct, `--relay` (server road from the start),
  `--block` (the direct link tried and failing, as in an office) and `--net supabase` (the page's
  real channel; start the server with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set).
  All of it on one machine: two real devices on an office network is still Kevan's to try.
- Each player's machine drives its own kart. The host's machine runs everything else (CPU karts,
  items, hazards, hits, laps, places) and is the only one that decides a hit. A guest sends its
  kart twenty times a second and gets the whole race back as often.
- The host leaving ends the room. A guest leaving mid-race hands its kart to a CPU driver.
- There is no leaderboard posting from PLAY TOGETHER.

## The leaderboard

Migration `0300_cart_scores.sql`: table `cart_scores`. After a Grand Prix the player types a name
(arcade style, as in Super Mighty Maxx, for the shared office PC) and the game posts the cup's
result and each race's time. Names pass the same word list as Maxx's board (`maxx_name_ok`).
Until the migration is applied the page finds no table and the game runs with no board at all:
no LEADERBOARD button, no name entry. After applying it, regenerate `database.types.ts` and
swap the narrow client view in `cartScores.ts` for `supabase.from('cart_scores')`.

## Not checked by a person yet

Everything above was tested by scripts and headless Chrome. Nobody has yet:

- driven it by hand, so the feel of the steering, the drift and the difficulty of each class are
  tuned by numbers only (`tuning.ts`; the CPU racers' pace is `aiPace`, `aiClassPace` and the band);
- heard the music or the effects (the audio worker's own list of what to listen for first: the
  bass against the tune, Lubbock's shuffle, the final-lap tempo change, the engine under the music);
- used a real Xbox controller, a real phone, or two real devices on one Wi-Fi.

## Second round (Kevan's first play, 2026-12-17)

Kevan played the first build and asked for: a proper item roulette you can watch shuffle; the
map and the boost strips the right way round (both were mirrored: fixed); far richer tracks
(elevation, jumps, detailed backdrops and skies, buildings); the name Mighty Kart; and a UI much
closer to a real kart racer's. What changed in the code's layout for that round:

- **The name.** People see "Mighty Kart" and the route is `/app/mighty-kart`. The code's folder,
  its identifiers and the leaderboard's table keep "cart", its first name.
- **Handedness, once and for all.** y is up, a heading of 0 faces +z and grows turning LEFT, and a
  kart's left is +x when it faces +z. So a true view from above with +x to the right has +z going
  DOWN the page. Any map drawn with +z up is a mirror image. Textures: a canvas's top row is v = 1.
- **Two more documents.** `docs/mighty-kart/TRACKS.md` is everything a track author needs (ramps,
  gaps, hills, rivers, caves, cameras, limits), written by the people who built each part.
  `docs/mighty-kart/PROPS.md` lists every scenery piece with its size, cost and placing.
- **Jumps.** `TrackDef.ramps` (`RampDef`): a wedge across the road that throws karts into the air,
  with an optional `gap` of missing road beyond it. `Course.ramps` (`RampSpot`: `lipY`, `vy`,
  `vyGap`, `vMin`, `air`, `reach[3]`) and the `GAP` sample flag are built in `sim/course.ts`, which
  also exports `rampFlight`, `rampHeightAt`, `rampThrow`, `rampLift`, `rampArc` (level road only)
  and `GAP_RAMP_PAD`. A ramp throws a kart against the slope it stands on, so `power` means the
  same on a hill. Every kart that reaches a gap ramp's lip is carried across (a speed floor, the
  nose held to the road, a last-resort hold): the tests prove it over about 1,500 jumps. A rescue
  never sets a kart down on a wedge or in a gap (`rescueSpot` in `sim/kart.ts`). The hop button on
  the wedge or just after the lip is a trick (a boost on landing); held through the flight while
  steering it lands the kart in a drift. New `Kart` fields: `jump`, `jumpV`, `trick`, `rampOn`,
  `slope`; new FX bits `jump` and `trick`; `GroundSample.ramp`; `BoxSpot.lift` for an item row
  hanging in a flight path. `game/sim/survey.ts` is the ramp and hill checker behind `track.mjs`
  (the game never loads it).
- **Hills.** Top speed changes 4.5% per 10% of slope, counted up to 30%. `track.mjs` notes slopes
  over 20% and fails a track over 35%.
- **The land** (`render/coursemesh.ts`) is a height field that follows the road, with rivers
  (`TrackDef.river`), `ponds`, gorges under bridges and gaps (which wander like a creek), cliffs at
  `drops` and drawn ramps. `render/batch.ts` has `Strip` (a ribbon built ring by ring) and `Quads`.
  Painting a texture: fade a canvas gradient to the SAME colour at alpha 0, never to
  `rgba(0,0,0,0)` (`clear()` in `render/textures.ts`): that bug once made Dalhart's snow grey.
- **Props in files of their own.** `render/propkit.ts` is what a prop is built with (`PropCtx`,
  `PropBuilder`). `render/props.ts` holds the first shared set (plain names: 'windmill').
  `render/props/<file>.ts` each export `PROPS`; a track places one as `'<file>.<name>'`
  ('town.gas_station', 'waco.suspension_tower'). `town` and `side` are for every track; each track
  has a file of its own for its landmarks. Still scenery is one mesh per 150 m square (`solidAt`
  in propkit.ts), swaying scenery likewise. A prop is stood at one height and ground-level blocks
  run 3 m into the ground (`FOOT`). Poles string wires only along their own run (consecutive seeds).
- **The sky** is `render/backdrop.ts` (`buildBackdrop`: dome, sun or moon, drifting clouds, three
  horizon bands that lag the camera, birds, turbine blades, lamps, flares, lightning, a dust devil,
  the cave veil) and `render/skypaint.ts` (every picture in it, painted on canvases). Each theme
  has a `sky` (`SkySpec` in `themes.ts`). A new theme needs a `sky`, a `case` in `paintClouds` and
  in `paintHorizon`, and an entry in `LIFE` in backdrop.ts. Pictures with soft edges go through
  `picture()` and `flat()` in backdrop.ts (premultiplied, turned to linear light in the shader
  after filtering); the usual texture route puts a bright line round every soft edge. Bearings on
  the painted horizon are degrees to the RIGHT of the sun as you face it; a moon's lit side must
  face the sun.
- **Karts, track things and effects.** `render/particles.ts` is one pool in one draw call (kinds:
  puff smoke spark streak bubble flake star glint splat drop chunk confetti flame ring foam shard)
  and also holds `SkidMarks` and `InstPool` (one shape drawn many times, refilled each frame).
  Karts' wheels, shadows, shields, flames and balloons, and every track thing, are drawn through
  `InstPool`. `entityview.ts` exports `itemModels()`, the 3D item models shared by held items and
  track entities; they copy the HUD icons' look (`render/icons.ts`), so change both together.
  `Particles` and `SkidMarks` each have a `light` setter the view drives from the cave's darkness.
  `View.capture` reads the tick's 'hit' events to pick how a kart tumbles (`TUMBLE` in
  `kartview.ts`). The rattler's warning in `entityview.ts` recomputes the hazard's clock from
  `race.tick`, its period and phase: if `placeHazard` in `sim/race.ts` changes the rattler's
  timing, the view must change with it.
- **Name tags** in PLAY TOGETHER are drawn only for a kart whose `control` is 'remote' and whose
  `name` differs from `SHORT_NAME[char]`: on a guest every other kart is 'remote', CPU ones
  included, so the character's own short name is what marks a CPU.
- **The intro camera** opens on the track's best roadside landmark from its `props` list (a prop
  named `<trackId>.<name>` ranks highest; 5 to 80 m from the road's edge, between 9% and 96% of the
  lap, about 70 m of unroofed road before it), then flies in to a jump, bridge or cave mouth.
- **The HUD** (`ui/Hud.tsx`, `ui/hud.css`) sizes itself from the stage, not from CartGame's unit
  (`fitStage`): 34em tall, or a 22em layout (`data-size="s"`) on a stage too small for that (an
  upright phone). A touch screen held sideways always gets the 34em layout, rearranged in hud.css
  to clear the buttons, with the running order's row height computed from the space above the
  steering pad (`orderRow`, which repeats the steering pad's size from hud.css: change both
  together). Classes are `mh-*`, the touch buttons' `mt-*`. It reads the player's kart straight
  from `app.race` for the item window, laps, place, speed and drift. The roulette reel is a canvas
  drawn from `itemCanvas()` in `render/icons.ts`. Held upright, the touch layer paints a dashboard
  panel under the picture with a YOU HOLD card (`ui/Touch.tsx`).
- **The menus** use `mk-*` classes; `cart.css` keeps only the shared `mc-` names (`.mc-stage`,
  `.mc-canvas`, `.mc-layer`, `.mc-out`, `.mc-face`, `.mc-tag`, keyframes `mc-pop`, `mc-blink`,
  `mc-bob`, the `--mc-*` variables). Fonts: `src/features/it/cart/fonts/` holds Titan One
  (display) and Fredoka (text), both SIL OFL 1.1 with their licence texts, exposed as
  `--mc-display` and `--mc-text` on `.mc-stage`. The stage sets `data-shape='wide'` (34em tall, 58em
  or more across) or `'tall'` (30em or more across, 48em or more tall); a phone inside Operator's
  own bars gets the tall minimum, about 36 x 48 em, and every tall screen must fit 48 em (only HOW
  TO PLAY scrolls). `COVERED` in `game/app.ts` lists the screens behind which the race is neither
  simulated nor drawn: a new screen with an opaque backdrop must be added there. Once a press
  changes the screen, the rest of that frame's presses are dropped. Menus highlight on pointer
  MOVE, never for a finger; on the racer and cup screens a finger's first tap highlights and the
  second, or the prompt bar's OK button, picks (`byFinger()` in `ui/nav.ts`). Results ignore
  presses for 0.7 s and the podium for 1.5 s (`useArmed` in `ui/Menus.tsx`): a script that drives
  them with real presses must wait.
- **Looking at a track.** `scripts/cart/tour.mjs <track> --port <p> --out <dir>` takes a view from
  above and the driver's view round the lap in one go; `--look`, `--at`, `--ramps`, `--arena`.
  The viewer (`game/dev/viewer.ts`) has `goto`, `look`, `free`, `camera('bird')` on
  `window.__cartView`, and `ramps=` in the address to try jumps without touching a track's file.
  On the dev page `window.__cartGo('win:2,next')` runs `go=` steps later (steps `quit`,
  `press:<nav>`, `wait:<ms>`, `win:<place>`). `shot.mjs` with `quiet=1` needs
  `--ready "window.__cart && window.__cart.ui.screen==='title'"` (no race is drawn behind the title).

## Third pass (the eight tracks rebuilt, 2026-12-17)

Every track and both arenas were rebuilt on the second round's engine, each with its own landmark
props, 3 or 4 jumps and 20 to 36 m of relief. `TRACKS.md` ends with what the builders learned;
`PROPS.md` lists the 143 props they made. What changed in the code's layout:

- **The start gantry counts down.** `CourseMeshes.lamps(lit, go)` and `View.startLamps`
  (`render/view.ts`) work three lamps on the gantry with the HUD's and the sounds' thresholds
  (phaseT under 30 dark, under 90 one, under 150 two, else three; green while racing and raceTick
  is 60 or less). The same numbers are in `sounds()` in `game/app.ts` and in the HUD: change all three.
- **Props beside gaps and cliffs.** `placeProps` in `render/view.ts` skips a prop within the
  run-off beside a jump's gap, stands one on a cliff's drop side at the cliff's foot, and plants
  nothing under water (placed or scattered).
- **The land's rim is haze.** The land and water shaders fade to the fog colour by distance outside
  the course's box (`rimHaze` in `render/coursemesh.ts`), and far hills taper to level by the
  land's edge. From 60 m up a band of plain fog colour still shows between the land and the foot
  of the painted horizon: it reads as haze from a kart and is the sky's to finish.
- **Rock.** `Theme.rock` is the cliff colour where a theme names one (Waco's limestone) and
  `Theme.boulder` the two tones of loose rock. Without `boulder` the 'rock' prop takes the horizon
  tints, right for red country and wrong for a green bank or a dusk sky. `Theme.horizon` is gone
  (nothing read it once the horizon became `sky.scene`).
- **Snow on roofs.** Under a snow theme the kit whitens roofs, flat-topped blocks and vehicles by
  itself (`snowy` in `render/propkit.ts`, set by `makeCtx` before every builder).
- **The HUD's model.** `HudModel` (`game/app.ts`) no longer carries the item, rank, balloons or
  drift (the HUD reads the player's kart from `app.race`); it has `hitBy`, `hitHow`, `hitSeq`,
  `trickOpen`, `trick`, `trickSeq` and `reelTravel`. Anything that happens in one tick reaches the
  HUD as a counter, never through `race.events`. `REEL_EASE` (exported from `game/app.ts`) is how
  the roulette's reel slows: the reel drawn in `ui/Hud.tsx` and its ticking sound both use it with
  `hud.reelTravel`. `ITEM_HELP` in `ui/nav.ts` is the one copy of what each item does.
- **Jumps and tricks have sounds of their own** ('jump', 'trick', 'landBig', 'trickLand' in
  `sounds()`), and a trick shows on the kart (a flourish from `TRICK` in `render/kartview.ts`, a
  ring of stars from `View.fx`). `FX.trick` no longer comes with the drift's spark.
- **Arenas.** `ArenaBlock` carries `look`, `turn`, `seed` and `text` (the prop it is drawn as, from
  `render/props/arena.ts`). The battle CPU drivers (`stepBattle` and `unstick` in `sim/ai.ts`) slow
  right down when close to a goal they are pointing away from, back out of a wedge with the wheel
  the other way (`AiState.revSteer`), look for a way round with a margin a little under their own
  radius, and count a kart as free again at half the class's top speed. Over 60 CPU battles that
  took wall knocks from 711 to 213 and rescues from 25 to 4 (`battle.mjs all --runs 10 --seed 11`
  at each class): run it again after touching either.
- **Dev tools.** The viewer takes `props=kind:at:off[:scale[:count[:step]]]` and has `intro(t)`;
  `tour.mjs` has `--props` and `--intro`; `ramps=` takes `at:power:gap:lat0:lat1` for a narrow ramp
  everywhere, the game page included (`track:at:power:gap:lat0:lat1`). `camera('bird')` frames an
  arena by its own size. `track.mjs --map` draws a half-width patch at half width. `Batch.quad`
  honours `at()`.
- **Still open.** The jump camera is tuned from stills: for about a fifth of a second past a gap's
  lip the far wall fills the lower part of the picture, and whether that reads as "where do I
  land" needs a player. A trick is one of three flourishes, the same for every racer. Inside
  Carlsbad's cave the scenery outside the hill is still drawn (about 50,000 triangles a frame that
  could be skipped). Scatter has no way to leave out a stretch. Nobody has heard the sound yet.

## The music rewritten (2026-12-18)

Kevan asked for all of the music to be upgraded to sound like it belongs in a Mario Kart game
(leaning on that style, copying no tune), and for the last lap to be slightly faster. Every
song, the Hot Wax tune and all seven jingles were written again; nothing of the first set is left
but a few phrases of Hobbs's bridge. What the style is made of here: jazz-fusion and funk bands
(horn section, slap bass, electric piano, clav), a tune that syncopates in threes against the
beat, flat-six / flat-seven / one cadences, two-fives, a second chorus that adds harmony or hands
the tune to another instrument, a bridge in a new key area, drum fills into every section, and a
colour per place the way Mario Kart gives each course its own band:

| Song | Style | Key, tempo |
| --- | --- | --- |
| title | horn fanfare (Bb, C, D) into driving fusion | D, 152 |
| menu | lounge bossa: vibes, electric piano, flute | F, 116 |
| lubbock | big-band rockabilly shuffle, twang guitar and horns in thirds | A, 176 swung |
| midland | hoedown: fiddle, banjo roll, train beat, pedal steel bridge | G, 132 |
| hobbs | surf guitar western, mariachi trumpets, castanets | D minor, 156 |
| waco | jazz-funk blues: organ, sax, clav, slap bass | G, 118 |
| carlsbad | cave groove: vibes and flute down an echo over marimba | E minor, 126 |
| bigspring | heroic rock: horns in octaves, overdriven guitar | E, 148 |
| sweetwater | calypso: steel pan, marimba, flute | F, 132 |
| dalhart | winter swing: glockenspiel, sleigh bells, plucked strings | D, 132 swung |
| battle | tight funk, horn riff, circle-of-fifths bridge | E minor, 126 |
| results | feel-good fusion, sax over electric piano | G, 120 |

**The final lap.** `CartAudio.finalLap()` (called from `sounds()` in `game/app.ts`): the song
stops, the final-lap jingle plays in the gap, and the song starts again from the top at
`FAST` (1.08: eight percent quicker) and `FAST_KEY` (one semitone up), both in `audio/song.ts`.
The semitone lift is what recent Mario Kart games do; set `FAST_KEY` to 0 for tempo alone.
`playSong(id, { fast })` on the playing song still changes tempo and key at the next bar line
without starting over (the dev page's switch does that).

**What the instruments gained** (`audio/synth.ts`): a horn section that scoops into its notes
(`brass` for tunes, `horns` for stabs), trumpet, sax, flute, a saw lead, overdriven guitar,
fiddle, banjo, accordion, harmonica, piano, plucked strings, steel pan, vibes, two more basses;
congas, timbale, agogos, splash, castanets, and a fuller kick, snare and hat. A chord is now one
filter and one envelope for all its notes (`playStack`), which is both cheaper and tighter.

**What the song format gained** (`audio/song.ts`, all described at its top): more chords
(ninths, thirteenths, sharp nine, sus, diminished seventh), `E5+C5` for a tune in harmony,
`rootless` chord voicings, `double` (octaves), a room reverb each voice sends to with `rev`,
`swing16` (a funk shuffle), and sections that are `like` another with only the changes written.
`songs/bars.ts` has the helpers for writing fills and one-bar crashes.

**Still nobody has heard it.** The numbers say every song loops without a click, none clips, they
are within 2.5 dB of each other and no written tune fights its chords (`song-lint.mjs`). Whether
they sound like Mario Kart is for ears: Kevan's first. The dev page plays every one, with a
FINAL LAP button that does what a race does.

