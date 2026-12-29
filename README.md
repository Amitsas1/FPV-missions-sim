# FPV Missions

## Graphics branch playtest

Fly north through the square, follow Market Street past the stalls and houses,
then turn left with the road toward the terraced fields. This is a rendering
study on the existing flyable map. Walls with buildings you can enter keep
their real openings. Shop signs and windows on solid blocks are decorative.

Select **Preview village** from the initial desktop help screen or open
`?view=overview&stats`. Keys 1–4 switch between the panorama, market,
homes, fields, shopfronts, hillside rooftops, pickup, side yard and parked hatchback. H toggles the frame counter and Enter returns to flight.
The fixed cameras use the live renderer and no flight HUD. The counter
averages 60 frames after 12 warm-up frames, with no dynamic resolution
scaling in these views. Flight still uses adaptive resolution. The branch
check captures an earlier sample on a software renderer for smoke testing.

Throughout the town, some houses step back on the top floor to form
terraces. Eaves, ridge positions, tile finishes and parapet heights vary by
building ID. Roofs that would interfere with existing routes retain their
old profile. The new terraces and rooftop shades have collision geometry.

High and Ultra add masonry reveals, signs, nearby fruit and scanned stone
props around Market Street (200 m square centred on x=0, z=-80). The
workshop steps have matching solid geometry. The signs, produce, window
trim and other small decorations are visual only. Lighting, road materials,
vehicle trim and tree changes also affect the rest of the map. See
[material credits](public/village/CREDITS.md) and [models](public/models/CREDITS.md).

For a self-contained desktop build, run npm ci, then
`npm install --prefix tools --no-save --package-lock=false esbuild@0.21.5` and
`node tools/offline.mjs`. Open dist/FPV-Market.html in a desktop browser.


A browser FPV drone game prototype: fly a 5-inch quad around a small town centre with a real
RC radio (EdgeTX over USB), an Xbox or PlayStation controller, or on-screen touch sticks.

Status: early prototype, built step by step. See the build order in the project plan.

## The village and its land

A Lebanese mountain village on a spring afternoon, laid out like a real one: about 320 houses clustered
round a village square on a long green hillside, strung along winding roads and lanes, each turned at its
own angle and standing at its own height on the slope, with stone retaining walls where the ground steps.
Further out the houses thin to a few scattered over the farm terraces (flat steps held up by dry-stone
walls). Behind, to the north, a big snowy mountain range about 5 km away fades into blue haze. The land
is about 2 × 2 km to fly over; you fly into the ground and the terrace walls just as into walls.

**The houses**, in the village's own styles:

- **Old stone houses:** sandstone blocks with lighter corner stones, a red hip roof with overhanging
  eaves, the triple-arched window with a small iron balcony over the arched front door, and arched
  windows with green, blue-grey or brown shutters.
- **Tiled houses:** plastered walls under a red hip roof, some with shutters.
- **Flat-roofed concrete houses** (the most common): white, cream, beige or peach plaster, balconies
  along the front (a solid wall or an iron railing), the odd awning and air conditioner, and on the roof
  a parapet, a stair hut, black, white or blue water tanks and rows of solar panels tilted to the south.
- **Unfinished houses:** bare concrete, with columns and their steel bars sticking out of the roof,
  waiting for the next floor.

No two quite alike: each has its own colour shade, size, roof pitch and clutter, and the walls are
dirtier near the ground, with damp patches and rain streaks. Roofs, balconies, railings, tanks, panels
and huts are all solid: you can land on a roof or clip a railing.

**Trees** (about 5,300): olive groves on the terraces, tall cypresses along the roads and on the square,
umbrella pines and oaks in clumps on the outer slopes, and bushes in the gardens. A trunk is solid like a
wall. The leaves are soft: flying into them slows the quad hard and knocks it about, the more the deeper
you go. Entering the leaves faster than twice the crash speed is a crash (Normal: about 35 km/h; Easy
never).

You start on the south side of the square, facing north. Around you:

- **The village square** (44 × 44 m) with a fountain, the **meeting hall** on the north side (a dome, and a tall
  minaret, about 36 m, on its front corner: the tallest thing in the village), two **arcades**
  to fly under on the west side, and the **bell tower** in the north-east corner: go in at the bottom
  door, zig-zag up the shaft through the holes in two wooden landings, past the bell, and out through the
  belfry.
- **Four roads leave the square:** Market street climbs north and becomes a farm track; the wide Main
  road runs east and zig-zags up towards the mountain; the Old lane winds south down the terraces; the
  Valley road heads west and down the valley. **Lanes** branch off them through the village, between
  houses at different levels.
- **Buildings you can fly into:** the meeting hall, the café on the square, the Market shop, the Main road
  shop, the Lane house and the Village house. The five houses are two storeys each, furnished like real
  Lebanese homes and shops, and everything you see in them is solid:
  - **Lane house:** a salon behind three arches, a kitchen, bedrooms, a bathroom, and a stone-vaulted cellar with olive jars.
  - **Village house:** a room of floor sofas, a salon, a big kitchen, a piano upstairs, and a cross-vaulted cellar with a workbench and a copper still.
  - **Café:** a bar, marble tables and a kitchen; upstairs a billiard room; under it a wine cellar with a beamed ceiling.
  - **Market shop:** a grocer's with full shelves and a store room; a flat upstairs; under it a stock room.
  - **Main road shop:** a bakery with a wood-fired oven; a flat and a half-built room upstairs, with a stair up the outside wall. No cellar.

  A proper staircase with a railing joins the floors, wide enough to fly up. Doors and windows stand
  open: fly in at the front, out over a balcony, down the stairs, and out through the cellar's own door,
  up the stone passage behind the house. The **meeting hall** is one big open room, its floor covered wall to wall in rows of prayer rugs
  (burgundy, brown, green and yellow), with two rows of columns to slalom, chandeliers and a plant in each corner; its round-topped windows are coloured glass (solid), and
  its doors are arched.
- **24 ordinary houses with a room standing open**, all over the village: a bedroom, a salon, a kitchen, a
  room with a dining table, two half-finished building sites. Each is lightly furnished round a bed or a
  table, so there is room to fly, and has at least two ways in and out: an open door, windows, or a balcony
  door upstairs. What stands in them is solid. The rest of the house is shut.
- **The parking garage** on the Main road at the east edge of the village, its entrance on the road:
  three open decks on a grid of columns, parked cars, and a ramp up to each level. Climb all the ramps
  and fly off the open roof.
- **The mess of a real village:** small boxy cars (hatchbacks, saloons, pickups, vans, now and then one
  under a cover) parked on the gravel at the road edge; concrete power poles along the roads with sagging wires from
  pole to pole and down to the houses; green dumpsters with rubbish bags, rows of bins; gas bottles,
  barrels, old tyres, cement bags and sacks against the house walls; rubble at the road edges; satellite
  dishes and washing lines on the flat roofs; café tables and plastic chairs on the square, and benches.
  **Wires and washing are like branches:** flying into them slows and shakes the quad, and it only
  crashes if it hits them fast. Everything else is solid.
- **Street life:** five cars and two mopeds (riders in helmets) drive slowly (25–40 km/h) round a loop:
  in along the Main road, round the fountain on the square, out along the Valley road and back, keeping
  to the right-hand lane. They slow for bends, keep their distance, and turn round at each far end with
  a three-point turn. **A car is like a wall that moves:** only a hard hit crashes, and the car's own
  speed counts as well as yours (a car at 36 km/h driving into a hovering quad is a crash on Normal; a
  slow one just pushes it along). They don't swerve for a flying quad, but they wait behind one sitting
  in their lane (landed, crashed or disarmed). Market stalls with striped awnings and crates of fruit line
  Market street, and strings of light bulbs (switched off: it's day) hang over the café terrace and the
  north half of the square.
- **Delivery drones:** six big, heavy quadcopters (about 1 m across, white with orange stripes, a small
  cardboard parcel hanging under each) fly loops through the streets and round the houses, 4–9 m up,
  in free flight and every mission. They never change direction quickly: every bend has a speed limit
  (no faster than about 37° of turn a second), they speed up and brake gently, and their top speed is
  25 km/h. You can change that top speed in Settings → Missions → "Delivery drones' top speed", from
  20 to 60 km/h in steps of 5. Their loops and bends stay the same, so faster drones also turn faster
  and brake harder (at 60 km/h, up to about 90° of turn a second). Now and then one stops for 3 s and sinks a little to deliver its parcel. Like the cars, **a
  delivery drone is a wall that moves**: a hard hit crashes (its speed counts too: one flying into you at
  full speed is a crash on Normal), a light touch pushes you away, and they don't swerve. They give way to
  each other at crossings and queue behind each other, and their loops never meet head-on. In the
  parcel game (below) you grab their parcels; in "Catch the delivery" they come in one by one and you
  catch them before they deliver.

**The look.** Photo textures (free CC0 ones from ambientCG, see `public/textures/CREDITS.md`) on every
surface: plaster and sandstone on the houses, stone on the meeting hall and tower, clay roof tiles, cobbles on the square and
streets, asphalt on the Main road and concrete in the garage. Each house keeps its
own plaster colour, with rain streaks and patches where it has peeled. The sky is a photographed one, and it
also lights everything (bluer from above, brighter towards the sun; car paint reflects it). The sun casts sharp
shadows around you and simpler ones across the whole village. Terraces, plots and roads are held up by drystone
walls, and the mountain, valley and sea are baked pictures on a real relief (`tools/landscape/`). In the houses
you can fly into, the light is worked out beforehand with Blender's Cycles (sky through the windows, light thrown back by
the floor and walls, the lamps), so rooms have soft shadows and cost no more to draw than a wall outside; only the sun
on the floor is live. Rooms are darker
than the street, and the camera adjusts when you fly in or out of a building, like a real FPV camera
(about half a second). Settings → Quality: **Low** (the phone default) uses smaller textures, no bump
maps, softer shadows, a simpler ground and modelled trees only within 80 m; **High** uses sharper textures with bump maps,
blades of grass near you and modelled trees within 150 m (further off, trees are pictures that turn to you); **Ultra** (computers only: a phone set to Ultra gets High) adds soft
shading in corners and creases, where the sky's light doesn't reach (ambient occlusion: it draws the
near scene twice, so it needs a good graphics card). Furniture is drawn within 30 m on Low and 50 m on
High and Ultra, the other small things in the five big houses within 60 m and 120 m (in the ordinary ones 35 m and 60 m), the outdoor props within 55 m and 85 m.
The shadow, tree and model detail, and the insides of the houses, change on the next page load. The models (about 2 MB, free CC0 models from Poly Haven, see `public/models/CREDITS.md`)
load after the village; until then plain boxes stand in for them.

**Crashes.** Scraping along a wall or skidding on the floor is fine: the quad bounces off. It only
crashes when it hits something hard, straight on (Settings → Crashes: Easy never crashes, Normal above
about 17 km/h, Hard above about 13 km/h), or lies upside down for a moment. To carry on from just
before the crash: press R, B on the gamepad, tap RESET on the phone, or flip the radio's arm switch off
and on. The quad is put down on the floor straight below that spot (the ground, a floor inside, or a roof),
never left in the air; if the ground there slopes, on the nearest level patch within 5 m that it can see
from there, so it doesn't slide or roll away. Indoors that is the storey you were flying on (or, if you had
only just come up the stairs, the hall below), never the cellar at the bottom of the stairwell; and if the way
ahead is blocked, the quad is turned to where it can fly off. Sitting disarmed, it grips the ground like a real quad on grass
(slopes up to about 30°). To go back to the start: Shift+R, hold B, or hold RESET.

**The OSD** is laid out like Betaflight's: flight mode (AIR / ACRO / ANGL), height, g-force and speed top left,
the craft name top centre, the battery top right, the FLY and ON timers bottom left, and side bars with an
artificial horizon around the crosshair. Flying with a controller or a radio, two small boxes at the bottom
centre show where your sticks are, laid out as on the controller (Mode 2: throttle and yaw on the left; Mode 1
swaps throttle and pitch); throttle off is the bottom of its box. Settings → Controller → Show sticks on screen
turns them off. The battery is a 1300 mAh 6S LiPo: the current comes from how fast
the motors spin (about 12 A in a hover, over 100 A on a full-throttle punch), and the voltage per cell sags
under load and recovers when you let off, more as the pack empties. It warns LOW BATTERY below 3.5 V a cell
and LAND NOW below 3.3 V. Going back to the start puts in a fresh pack; continuing after a crash keeps
the one you have. Settings → Battery drains off: the pack never runs down and never warns (amps and sag
still show). As the pack runs down the motors get weaker, like a real quad on a tired pack: hover takes more
throttle and punches have less in them. When it is flat (or collapses under a hard punch near the end) the
power cuts, the quad drops and crashes on whatever it hits first (BATTERY DEAD); continuing puts in a fresh
pack. In FPV view the two front props show at the edges of the picture, as a blur while they spin.

## Fly it

| Key | Action |
| --- | --- |
| W / S | throttle up / down (stays where you leave it; hover is about 35%) |
| A / D | yaw left / right |
| Arrow keys | pitch and roll |
| Enter or Space | arm / disarm (only arms with throttle at zero) |
| R | continue from just before the crash |
| Shift+R | back to the start |
| M | switch Acro / Angle mode (starts in Angle) |
| C | FPV / chase camera |
| Esc or P | settings (pauses the game) |
| G | hint (balloon hunt) |
| H | hide the help |

**Xbox / PlayStation controller** (Mode 2 by default): left stick throttle + yaw, right stick pitch + roll.
A/✕ arm, B/○ continue from the crash (hold: back to the start), X/□ Acro/Angle, Y/△ camera, LB/RB hint (balloon hunt),
Menu/Options settings.
The browser only shows a controller after you move a stick or press a button.

**RC radio (EdgeTX / OpenTX over USB):** set the radio to USB Joystick mode, plug it in, move a stick,
then Esc → **Calibrate radio**. The wizard asks you to move each stick in turn and flip your arm switch
(or skip it and arm with the sticks: throttle down + yaw right). The calibration is saved per radio.
Radios use Betaflight's default rates; keyboard and gamepad use softer ones (both changeable in settings).
In a balloon hunt, flip any spare switch (not a stick or the arm switch) for a hint.
iPhone and iPad cannot use radios over USB.

**Phone (landscape):** left thumb throttle + yaw (the throttle stays where you leave it), right thumb pitch + roll.
Tap ARM to arm. ⛶ goes fullscreen and locks landscape (Android); ⚙ opens settings, where you can change
the stick size and position. A radio or controller plugged in over USB-C takes over and hides the sticks.
For an app icon: Chrome menu → *Add to Home screen* (Safari: Share → *Add to Home Screen*).
The screen stays on while armed. Graphics are set to Low on phones; the resolution drops a little
when the frame rate falls and comes back when it recovers.

**Rates** (Esc → Rates): Betaflight "Actual" rates per axis — *Centre* (sensitivity near the middle),
*Max rate* (spin speed at full stick) and *Expo* — plus the Angle-mode max tilt. The radio has its own set;
keyboard, gamepad and touch share another. The graph shows the curves, and dots on it follow your sticks live.
"Start from" loads the Soft or Betaflight default set. Changes apply straight away.

All settings (rates, stick mode, gamepad throttle style, camera uptilt and FOV, graphics, touch sticks)
are saved in the browser.

## Gate race

Esc → **Missions** → **Gate race** → pick a track and press **Start**. Three tracks, each 3 laps:

| Track | Gates | Where |
| --- | --- | --- |
| Easy · Square and roofs | 9 | big gates round the village square and over the roofs |
| Medium · Streets and traffic | 22 | down the streets, under the wires, past the moving cars |
| Hard · Through the buildings | 25 | small gates through the café, the meeting hall, the parking garage and up the bell tower |

- The quad waits at the start. **Arm** to start the 3-2-1 countdown; the clock starts at GO.
- The next gate glows yellow (the one after it faintly white). A **dotted yellow line** runs from the
  quad along the track to the next gate, and a yellow arrow at the screen's edge points to it when it is
  off screen. Settings → Missions → *Line to the next gate* turns the line off.
- Gate 1 is the start and finish line. The top of the screen shows the lap, the next gate and the lap clock;
  at each gate you see how far ahead (green, minus) or behind (red, plus) your best lap you are.
- **Missed a gate?** If you fly past one, it turns orange and says GO BACK: fly back and through it
  the right way. Later gates don't count until you do.
- **Crashing** doesn't stop the race: continue (R / B / RESET / arm switch) and the clock keeps running.
  Shift+R (hold B, hold RESET) starts the race again.
- **Best-lap ghost:** your best lap is replayed by a see-through quad, so you can race yourself
  (Settings → Missions → *Best-lap ghost* hides it).
- Best lap, best race and the ghost are saved in the browser, per track. *Leave* goes back to free flight.

The tracks are JSON files in `public/missions/` (one gate per line: position, the way it faces, width,
height and style: frame, arch, hoop or banner).

## Balloon hunt

Esc → **Missions** → **Balloon hunt** → **Easy** or **Hard** → **Start**. Arm to start the 3-2-1 countdown.
Ten balloons are hidden round the village, a different ten every time (from 45 places). Fly into one to pop it.

| | Easy | Hard |
| --- | --- | --- |
| Balloons | big (about 1 m) | small (about half that) |
| Where | all outdoors: streets, roofs, under arches, high over the lanes | four inside: in the rooms, cellars and upstairs of the five houses, the garage, bell tower and meeting hall |
| Wind | they only bob | the outdoor ones drift on their strings |
| Help | a marker with the distance over every balloon on screen, and an arrow to the nearest when none is | nothing, unless you take a hint |
| Clock | counts up until all 10 are popped | 4 minutes; the score is how many you popped, then the time left |

- **Hint:** G (keyboard), LB/RB (controller), HINT (phone) or any spare switch (radio). A dotted yellow line
  shows the way to the nearest balloon for 5 seconds (through walls, and in through the door for one inside),
  and costs 10 seconds.
- **Crashing** doesn't stop the clock: continue as usual. Shift+R (hold B, hold RESET) starts a new hunt.
- The best score per level is saved in the browser. Pops make a sound (made in code;
  Settings → Missions → *Sounds* turns it off).

The places are in `public/missions/balloons.json` (each with its height; those inside also have the way in).

## Grab the parcels

Esc → **Missions** → **Grab the parcels** → **Easy** or **Hard** → **Start**. Arm to start the 3-2-1 countdown.
Touch a delivery drone, or the parcel under it, to grab its parcel: a point. While it still has its parcel,
touching it never crashes you, however fast: it just bumps you off. Without its parcel the drone flies on
until it finds somewhere to land (flat ground or a roof, room above, away from the traffic and the start),
lands and waits there, and a landed drone is solid again. When the round ends they all take off with new
parcels and fly on.

| | Easy | Hard |
| --- | --- | --- |
| Goal | as many of the 6 as you can in 3 minutes | all 6, as fast as you can |
| Score | parcels, then how soon you got the last one | the time for all 6 |

- An orange marker with the distance floats over every drone that still has a parcel; when none is on
  screen, an arrow points to the nearest.
- **Crashing** doesn't stop the clock: continue as usual. Shift+R (hold B, hold RESET) starts a new round.
- The best score per level is saved in the browser.

## Catch the delivery

Esc → **Missions** → **Catch the delivery** → **Easy** or **Hard** → **Start**. Arm to start the 3-2-1
countdown. The streets are cleared of the usual delivery drones, then **5 delivery drones come in one at a
time, 10 s apart** (the first at GO). Each one glides in from high over the edge of the village, drops into
a street, and flies round looking for its delivery address, which you don't know. After a secret
**20–40 s** of searching it lands at the next good spot (a doorstep, a yard or a flat roof) to deliver,
and once delivered it is **gone**.

- **Catch** one by touching it or its parcel before it lands: a point. Touching one that still has its
  parcel never crashes you, it just bumps you off; a caught drone lands nearby and stays there.
- The round ends when all 5 are caught or delivered. **Score:** how many you caught, then how soon you
  caught the last one. The best per level is saved in the browser.
- **Easy:** an orange marker with the distance over every drone still searching, and an arrow to the
  nearest when none is on screen. **Hard:** no markers or arrows: find them yourself.
- "NEXT DRONE IN …" counts down to the next one; "DELIVERED: ONE GOT AWAY" tells you when you missed one.
- They fly at the **Delivery drones' top speed** setting (Settings → Missions), so faster is harder.
- **Crashing** doesn't stop the clock: continue as usual. Shift+R (hold B, hold RESET) starts a new round.

The ways in are in `src/world/town/deliveryEntries.json` (3 for each loop, made once by a generator and
checked by the tests): from each one the drone glides down a straight, clear slope onto its loop, then
follows the loop like the usual delivery drones, so it never flies into a wall or meets another head-on.

## Ring tag

Esc → **Missions** → **Ring tag** → pick one of the two games → **Start**. Pick the bots first, a little
further down: **Ring tag bots** (Rookie, Pilot, Ace or Custom) and **How many bots** (1–7, 3 to begin with).
Everyone starts on the village square; arm to start the 3-2-1 countdown. The bots wait for GO too.

### Everyone trails a ring

- Every quad trails a ring 2.5 m behind it, along the path it flew. **Fly through someone else's ring:**
  +1 for you, −1 for them. Fly through it yourself: a ring sweeping over a hovering quad doesn't count.
- A ring that was just flown through goes **dark** for 3 seconds (it can't be scored again yet). After a
  crash, your ring is dark until 3 seconds after you continue. Scoring lights your own ring again.
- **5 minutes**, most points wins. The scoreboard is down the right; the results show at the end.
- A small **green flash** round the edge of the screen when you score, **red** when someone scores on you.
- The bots fly the same quad as you, in Angle mode, through the same village (outdoors), and follow your
  **Crashes** setting: they crash too, then go on after 2 seconds. Each has its colour and name over it.
- Shift+R (hold B, hold RESET) starts a new round.

| | Rookie | Pilot | Ace |
| --- | --- | --- | --- |
| Top speed | 7 m/s | 11 m/s | 16 m/s |
| Tilt | 25° | 35° | 50° |
| Reaction | 0.35 s | 0.2 s | 0.08 s |
| Runs away when chased | often | sometimes | seldom |

### Pass the ring

- There is **one ring**. At GO it floats over the fountain, white: **fly through it to take it**.
- Whoever has it trails it 2.5 m behind them, in their colour, and scores **a point for every second** they
  carry it. **Fly through the holder's ring to take it from them.**
- A new holder **can't lose it for 2 seconds** (the ring is dim meanwhile).
- **Crash with the ring and you drop it:** it hangs where it was, white again, until someone flies through it
  (you too, once you continue).
- The bots only fly outdoors, so **indoors the holder scores for 3 seconds and no more** (NO POINTS INDOORS)
  until it is out again: flying through a house is fine, hiding in its cellar (or on the way down to its door)
  isn't. After 10 seconds in there it loses the ring, which goes back over the fountain, and so does a ring
  dropped indoors.
- A marker shows the ring with its distance when it's on the screen, and a yellow **arrow** at the edge
  points to it when it isn't. ◆ marks who has it, by their name and on the scoreboard.
- **Green flash** when you take the ring, **red** when someone takes it from you. 5 minutes, most points wins.
- A bot carrying the ring flies at 80% of its top speed (as if looking back over its shoulder), or a bot of
  the same level could never catch it. Your quad is never slowed. In tests 3 bots of one level pass it
  about 20–30 times in 5 minutes, and each holds it for a fair share.

### Custom bots

Ring tag bots → **Custom** shows four sliders (both games):

- **Top speed:** 40–110% of your quad, where 100% is 20 m/s (72 km/h), about how fast a good pilot flies
  through the village. Rookie is about 35%, Pilot 55%, Ace 80%.
- **Agility:** how hard they tilt to turn, stop and climb, and how close they aim (0% like a Rookie, 100%
  sharper than an Ace).
- **Aggression:** hide (0%: mostly dodge) to hunt (100%: mostly chase). In the first game it is how seldom
  they run away; in pass the ring, how far away they still go straight for the ring (shy bots close in slowly).
- **Reaction time:** 0.1–1 s before they notice where their target went.

The bots find their way with a map of the village (`public/missions/nav.json`): about 7,000 waypoints
over the streets and roofs, every link between them checked clear of walls, leaves and wires.

## Code map

- `src/flight/` — the flight model and flight controller. No Three.js, fully unit-tested.
  All feel settings live in `src/flight/config.ts`.
- `src/game/drone.ts` — one drone: flight model + arming + crashes (the player and every bot).
- `src/world/terrain.ts` — the land as a height function (hillside, terraces, the mountain, the village
  shelf and the roads carved in), and the drone's sphere against its 1 m triangles. `src/world/noise.ts`:
  the noise it is made from. `src/world/town/roads.ts`: the roads, the lanes and the village square.
- `src/world/` — collision boxes (which can be turned to any angle) and the soft places: trees' leaves,
  wires and washing (`Foliage`). `src/world/town/`: `layout.ts` (the
  village as data: where every building stands, its angle, height and level plot), `place.ts` (turning
  and raising a building onto its plot),
  `buildingGen.ts` (buildings → walls with door and window holes, floors, roofs), `houses.ts` (the
  village houses' styles: walls, windows, hip roofs, balconies, the roof clutter, the meeting hall's dome and minaret),
  `trees.ts` (where the trees grow, their trunks and canopies), `clutter.ts` (where the parked cars,
  power poles and wires, bins, junk, rubble, café terrace, benches, market stalls and string lights
  go), `cars.ts` and `moped.ts` (the cars and mopeds, built in code), `traffic.ts` (the traffic's loop,
  its three-point turns, and how the vehicles drive: speed limits, keeping their distance, waiting for a
  landed quad; the cars are moving solid boxes in the collision world), `deliveries.ts` (the delivery
  drones: their slow-turning flight, stops and giving way, losing their parcel and landing; their loops are
  in `deliveries.json`, made once from the bots' waypoint map and checked by the tests),
  `housePlans.ts` (the five houses you can fly into, as data: every opening, wall, lamp and piece of furniture),
  `openRooms.ts` (the ordinary houses with a room open, as data) and `openHouse.ts` (which builds them, walls, frames and all), `outerWall.ts` (walls with openings),
  `houseRooms.ts`, `roomJoinery.ts` and `cellarRooms.ts` (their rooms, stairs, doors and cellars), `houseOutsides.ts`, `houseFronts.ts` and
  `houseSigns.ts` (balconies, roofs, corner stones, shop signs), `pieces/` (the furniture drawn in code, about 90 pieces), `rooms.ts` (what all of
  that is made of, and where its light is kept), `interiors.ts` (the meeting hall's inside and the ceilings' colours),
  `furniture.ts` (the furniture and outdoor prop models and their sizes), `arches.ts` (round-topped openings and the
  meeting hall's coloured glass), `garage.ts` (the parking garage),
  `frame.ts` (a building's own front/back coordinates), `built.ts` (boxes, walls and ramps),
  `meshData.ts` (walls, ramps and flat shapes → triangles with texture coordinates), `townScene.ts`
  (draws it all as one mesh, one draw call per surface, plus a plain mesh for the small details, and the
  wires as thin lines). `src/world/zones.ts`: indoor spaces and the camera's auto-exposure.
- `src/render/surfaces.ts` — what every town colour is made of (plaster, stone, roof tiles…) and the texture
  size in metres. `src/render/townLook.ts` — materials, textures, sky, sun, shadows and haze; the picture
  is drawn in two passes (the far mountains, then everything near; on Ultra with corner shading). `src/render/terrainView.ts`: the land
  near you in pieces, finer close by, built in a background worker (`terrainWorker.ts`, `terrainChunk.ts`).
  `src/render/landscape.ts`: the far mountains and the road surfaces. `src/render/trees.ts`: the trees'
  shapes, drawn instanced (one draw call per kind), detailed near you and simple far away.
  `src/render/furniture.ts`: loads the furniture and prop models and draws the pieces near you, instanced.
  `src/render/roomsView.ts` and `roomLook.ts`: the insides of the houses, three draw calls for each of the five big ones and three for all the ordinary ones together (the rooms, what shows
  on the outside, the small things near you), plus one for all the glass, one for the soft dark where furniture stands on the floor
  and one for the walls' shadows. They are built from the plans alone; their pictures and ready-made light go on when they
  have loaded, which the game waits for (15 s at most), so a lost download leaves plain grey or plain light, never a hollow house.
  `src/render/softEdge.ts`: how the edges of the sun's shadows are smoothed.
  `src/render/models.ts`: loads the cars, scooters, people and drones (four levels of detail each) and holds
  their paint, glass, lamps and spinning propellers. `src/render/fleet.ts` draws the parked cars,
  `src/render/trafficView.ts` the moving ones with their drivers and riders, `src/render/droneMesh.ts` the racing quads.
  `src/render/deliveryView.ts`: the delivery drones and their parcels, instanced.
- `public/textures/` — the baked textures and their credits; `tools/bake-textures.sh` made them, and
  `tools/make-wear.py` drew the worn plaster and `tools/trees/` grew the trees. `tools/houses/` made the rooms' surfaces (`stuff.py`), printed things (`prints/`) and light:
  after any change to a room or its furniture run `node tools/houses/export.mjs <folder>` (add `open` for the ordinary houses), then `tools/houses/bake.py` with Blender's Python
  (until then the rooms fall back to plain light, and the console says so). `public/models/` — the furniture and prop models and their credits, and the
  vehicles and drones (`models.bin`, `models-close.bin`), which `tools/vehicles/` made: `build.py make <kind>`, then `build.py pack`.
- `src/game/` race code: `track.ts` (gates from the JSON files, their shapes and solid parts, and whether a
  path went through one), `gateRace.ts` (the race rules: countdown, laps, splits, missed gates),
  `ghost.ts` (recording the best lap 50 times a second, and packing it small for saving),
  `raceRecords.ts` (best times saved in the browser). `src/raceMode.ts` puts a race in the village;
  `src/render/raceView.ts` draws the gates, the glow, the dotted line and the ghost;
  `src/world/town/trackCheck.ts` checks a track can be flown (used by the tests).
- Balloon hunt: `src/game/balloons.ts` (picking the 10, how they bob and drift, popping, the clock, hints and
  scores), `src/huntMode.ts` (a hunt in the village), `src/render/balloonView.ts` (the balloons, their
  strings, the pop), `src/render/dottedLine.ts` (the dotted guide line, shared with the gate race),
  `src/ui/sound.ts` (the pop sound), `src/world/town/spotCheck.ts` (checks every balloon place has room
  and can be reached; used by the tests).
- `src/world/town/wayFlight.ts` flies the ways through the houses with the real flight model and small
  mistakes (used by the tests).
- Grab the parcels: `src/game/parcels.ts` (the rounds, grabbing, the clock and scores), `src/parcelMode.ts`
  (a round in the village: touches, markers, results); the drones themselves are `src/world/town/deliveries.ts`.
- Catch the delivery: `src/game/chase.ts` (the round: 5 drones 10 s apart, caught or delivered, scores),
  `src/chaseMode.ts` (a round in the village: sending the drones in, catches, deliveries, markers, results);
  the drones' ways in, searching and landing are in `src/world/town/deliveries.ts`.
- Ring tag: `src/game/ringTag.ts` (the trailing ring, flying through one, scores, dark rings, the
  round), `src/tagMode.ts` (a game in the village), `src/render/tagView.ts` (the bots' quads and the
  rings). The bots, in `src/game/bots/`: `navGraph.ts` (the waypoint map: nearest waypoint, shortest
  way), `navRules.ts` (how the map was made, checked by its tests), `autopilot.ts` (turns "fly this way at
  this speed" into stick positions, on the real flight model), `bot.ts` (one bot: finds its way, cuts
  corners it can see past, brakes for walls and leaves, continues after a crash; Rookie, Pilot, Ace),
  `tagBrain.ts` (chase a ring from behind, or run), `passBrain.ts` (pass the ring: run with it, or line up
  and fly through it). Pass the ring's rules: `src/game/passRing.ts`.
- `src/render/`, `src/ui/`, `src/input/` — drawing, on-screen display, controls.

## Run it

- `npm install`
- `npm run dev` — local development server
- `npm test` — unit tests
- `npm run build` — production build in `dist/`

Every push to `main` is built and published to GitHub Pages by `.github/workflows/deploy.yml`.

## Debug flags (add to the link)

- `?webgl=1` — force the WebGL 2 backend instead of WebGPU
- `?debug=0` — hide the performance readout
- `?debug=1` — also exposes `fpv.config` and `fpv.drone` in the browser console for live tweaking
