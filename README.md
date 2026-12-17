# FPV Missions

A browser FPV drone game prototype: fly a 5-inch quad around a small town centre with a real
RC radio (EdgeTX over USB), an Xbox or PlayStation controller, or on-screen touch sticks.

Status: early prototype, built step by step. See the build order in the project plan.

## The village and its land

A Lebanese mountain village on a spring afternoon, laid out like a real one: about 320 houses clustered
round a church square on a long green hillside, strung along winding roads and lanes, each turned at its
own angle and standing at its own height on the slope, with stone retaining walls where the ground steps.
Further out the houses thin to a few scattered over the farm terraces (flat steps held up by dry-stone
walls). Behind, to the north, a big snowy mountain range about 5 km away fades into blue haze. The land
is about 2 × 2 km to fly over; you fly into the ground and the terrace walls just as into walls. (The
houses are still plain boxes for now: stone and concrete houses, solar panels, water tanks and trees
come next.)

You start on the south side of the square, facing north. Around you:

- **The church square** (44 × 44 m) with a fountain, the **church** on the north side, two **arcades**
  to fly under on the west side, and the **bell tower** in the north-east corner: go in at the bottom
  door, zig-zag up the shaft through the holes in two wooden landings, past the bell, and out through the
  belfry.
- **Four roads leave the square:** Market street climbs north and becomes a farm track; the wide Main
  road runs east and zig-zags up towards the mountain; the Old lane winds south down the terraces; the
  Valley road heads west and down the valley. **Lanes** branch off them through the village, between
  houses at different levels.
- **Buildings you can fly into:** the church, the café on the square, the Market shop, the Main road
  shop, the Lane house and the Village house. Each has a door at the front and back and windows on every
  floor. Inside are real-size rooms: a 0.9 × 2.1 m doorway between the front and back room, stairs with
  a gap beside them to fly up to the next floor, and furniture (café tables and chairs, shop shelves and
  crates, sofas, kitchens, beds). Upstairs, fly out through a balcony door. The church has pews, two rows
  of columns to slalom and an altar at the back.
- **The parking garage** on the Main road at the east edge of the village, its entrance on the road:
  three open decks on a grid of columns, parked cars, and a ramp up to each level. Climb all the ramps
  and fly off the open roof.

**The look.** Photo textures (free CC0 ones from ambientCG, see `public/textures/CREDITS.md`) on every
surface: plaster on the houses, stone on the church and tower, clay roof tiles, cobbles on the square and
streets, asphalt on the Main road, concrete in the garage and wooden floors inside. Each house keeps its
own plaster colour. The sun casts shadows around you, under a blue sky with a few clouds. Rooms are darker
than the street, and the camera adjusts when you fly in or out of a building, like a real FPV camera
(about half a second). Settings → Quality: **Low** (the phone default) uses smaller textures, no bump
maps and softer shadows; **High** uses sharper textures with bump maps. The shadow detail changes on the
next page load.

**Crashes.** Scraping along a wall or skidding on the floor is fine: the quad bounces off. It only
crashes when it hits something hard, straight on (Settings → Crashes: Easy never crashes, Normal above
about 17 km/h, Hard above about 13 km/h), or lies upside down for a moment. To carry on from just
before the crash: press R, B on the gamepad, tap RESET on the phone, or flip the radio's arm switch off
and on. To go back to the start: Shift+R, hold B, or hold RESET.

**The OSD** is laid out like Betaflight's: flight mode (AIR / ACRO / ANGL), height, g-force and speed top left,
the craft name top centre, the battery top right, the FLY and ON timers bottom left, and side bars with an
artificial horizon around the crosshair. The battery is a 1300 mAh 6S LiPo: the current comes from how fast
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
| H | hide the help |

**Xbox / PlayStation controller** (Mode 2 by default): left stick throttle + yaw, right stick pitch + roll.
A/✕ arm, B/○ continue from the crash (hold: back to the start), X/□ Acro/Angle, Y/△ camera, Menu/Options settings.
The browser only shows a controller after you move a stick or press a button.

**RC radio (EdgeTX / OpenTX over USB):** set the radio to USB Joystick mode, plug it in, move a stick,
then Esc → **Calibrate radio**. The wizard asks you to move each stick in turn and flip your arm switch
(or skip it and arm with the sticks: throttle down + yaw right). The calibration is saved per radio.
Radios use Betaflight's default rates; keyboard and gamepad use softer ones (both changeable in settings).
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

## Code map

- `src/flight/` — the flight model and flight controller. No Three.js, fully unit-tested.
  All feel settings live in `src/flight/config.ts`.
- `src/game/drone.ts` — one drone: flight model + arming + crashes (player and, later, bots).
- `src/world/terrain.ts` — the land as a height function (hillside, terraces, the mountain, the village
  shelf and the roads carved in), and the drone's sphere against its 1 m triangles. `src/world/noise.ts`:
  the noise it is made from. `src/world/town/roads.ts`: the roads, the lanes and the church square.
- `src/world/` — collision boxes (which can be turned to any angle). `src/world/town/`: `layout.ts` (the
  village as data: where every building stands, its angle, height and level plot), `place.ts` (turning
  and raising a building onto its plot),
  `buildingGen.ts` (buildings → walls with door and window holes, floors, roofs),
  `interiors.ts` (rooms, stairs and furniture), `garage.ts` (the parking garage),
  `frame.ts` (a building's own front/back coordinates), `built.ts` (boxes, walls and ramps),
  `meshData.ts` (walls and ramps → triangles with texture coordinates), `townScene.ts` (draws it all as
  one mesh, one draw call per surface). `src/world/zones.ts`: indoor spaces and the camera's auto-exposure.
- `src/render/surfaces.ts` — what every town colour is made of (plaster, stone, roof tiles…) and the texture
  size in metres. `src/render/townLook.ts` — materials, textures, sky, sun, shadows and haze; the picture
  is drawn in two passes (the far mountains, then everything near). `src/render/terrainView.ts`: the land
  near you in pieces, finer close by, built in a background worker (`terrainWorker.ts`, `terrainChunk.ts`).
  `src/render/landscape.ts`: the far mountains and the road surfaces.
- `public/textures/` — the baked textures and their credits; `tools/bake-textures.sh` made them.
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
