# FPV Missions in Unreal Engine 5 — plan

This branch (`Unreal-FPV-missions`) builds an Unreal Engine 5 version of the browser game in
this repo. The web game stays where it is and stays the source of truth for how the quad
flies. The world is new: a realistic village, not the web game's look.

## Decisions

- Runs on a Windows PC with a gaming graphics card.
- Purpose: the best-looking PC sim, with a Steam release later. No phones, no VR.
- Village: an invented village in Lebanese style that looks real (photoscanned materials,
  real-looking terrain), not a copy of the web game's low-poly village.
- Every step is compiled and flown on the PC as it is written.
- Missions to design for: gates and time trials, search and inspect, chase and intercept.
  (The web game has no missions yet, so these are new work.)
- All game logic in C++ (text that diffs and reviews well), no Blueprint logic.

## Set up once on the PC

Step by step, with exact settings: [`SETUP.md`](SETUP.md).

1. Epic Games Launcher → Unreal Engine 5.9 (Windows target only).
2. Visual Studio 2022 Community with the "Game development with C++" workload.
3. Git for Windows and Node.js LTS (Node runs the golden-trace generator and the web tests).
4. A clone of this repo on this branch, with Git signed in to GitHub so pushes work.
5. Claude Code working in that folder: either the folder shared through Remote Control
   (Claude desktop app → Settings → Claude Code → Remote Control), or a Claude Code session
   opened on the folder in the desktop app.

## Approach: three layers

### 1. `FpvCore` — the simulation as plain C++ (no Unreal includes)

A line-by-line port, in `double`, of:

- `src/flight/{math,quad,controller,rates,config}.ts`
- `src/game/{drone,battery}.ts`, `src/core/fixedStep.ts`
- `src/world/{collision,terrain,noise}.ts` (sphere against turned boxes, terrain triangles,
  soft zones for leaves and wires)

It is built two ways: as an Unreal module, and with plain CMake (any machine, GitHub Actions).

**Golden traces:** a Node script (`tools/golden-traces.ts`) runs the existing TypeScript sim
with scripted sticks and writes position, attitude, motor and battery traces. C++ tests replay
them and must match, which proves the flight physics is the same. The existing vitest cases
(`src/flight/flight.test.ts`, `src/game/*.test.ts`, `src/world/collision.test.ts`) are mirrored
as C++ tests.

### 2. Unreal game module `FPVMissions`

- `AFpvDronePawn` owns a core `Drone`, runs the 500 Hz fixed step from Tick with a time bank
  and interpolates the drawn transform. One header converts axes and units (web: +x east,
  +y up, −z north, metres → Unreal: +X north, +Y east, +Z up, centimetres).
- FPV camera (uptilt, FOV) and chase camera, from `src/render/cameraRig.ts`.
- Input: Enhanced Input for keyboard and gamepad (mappings from `src/input/standardMap.ts` and
  `keyboard.ts`). RC radio through Unreal's RawInput plugin, with the calibration ported from
  `src/input/calibration.ts`. Known risk: reports of EdgeTX radios showing no axes in RawInput;
  the fallback is a small Windows HID reader of our own.
- OSD from `src/ui/osd.ts`, drawn on the HUD canvas. Settings and rates saved with SaveGame.

### 3. The village: invented, Lebanese, realistic

A mountainside village of the kind found on Mount Lebanon: houses of cut sandstone with
triple-arched windows and red-tile pyramid roofs next to flat concrete roofs with rebar,
water tanks and solar heaters; terraces with dry-stone walls; olive groves, Aleppo pines,
cypresses and oaks; a church or mosque, a square, narrow lanes, power poles and wires.

- **Collision is the level's own.** The drone collides with whatever blocks the "Drone"
  collision channel, through `FFpvSceneWorld` (one sphere overlap per physics step, the
  way out of each touched body as the contact). So it hits exactly what is drawn, however the
  level was built. Leaves, grass and wires don't block it; they become soft zones
  (`fpv::Foliage`) placed with the trees and wires.
- **Terrain:** an invented slope and valley (a heightmap generated for it, optionally finished
  in Gaea for erosion), imported as an Unreal Landscape with an auto material: rock on steep
  slopes, terraces, dry grass and soil by slope and height.
- **Materials and plants:** Megascans on Fab (free with an Epic account; the Fab Standard
  License allows a commercial game), Megaplants for trees, Poly Haven and ambientCG (CC0)
  for gaps.
- **Houses:** a modular Lebanese house kit (walls, arches, roofs, balconies, stairs, tanks),
  modelled in Blender (scripted, so it is text in git), textured with Megascans materials;
  many variations from a few pieces. A paid kit from Fab is optional and needs the owner's OK.
- **Placement:** Unreal PCG graphs: lanes along the contours, houses on terraces, groves,
  walls, clutter, power poles and wires.
- **Look:** Lumen, virtual shadow maps, sky atmosphere, volumetric clouds, Dynamic Wind for
  foliage (experimental in 5.9), and an FPV-camera post process (lens distortion, a little
  chromatic aberration, auto exposure).

Not used: Google Photorealistic 3D Tiles (blobby at FPV height, and their terms forbid
caching or offline use) and AI-generated meshes for anything seen up close.

### Missions

Data-driven from the start: mission definitions as data, a mission subsystem, and objective
types Gate, ReachPlace and Follow/Intercept, with a timer and scoring. Computer-flown drones
reuse the core `Drone` with an autopilot that outputs sticks; cars follow the road paths from
`src/world/town/roads.ts`. Named buildings already exist in the layout (`BuildingSpec.name`).

## Layout of this branch

- `unreal/FPVMissions/` — `.uproject`, `Source/FpvCore`, `Source/FPVMissions`, `Config/`, `Content/`
- `unreal/core-tests/` — CMake project and golden traces
- `tools/golden-traces.ts`
- Unreal entries in `.gitignore`; Git LFS only once binary assets appear
- The web code is not changed

## Milestones (each compiled and run on the PC before the next)

1. **Handshake:** an empty C++ project that compiles headless, one automation test that passes,
   and a screenshot. Proves the build-test-look loop.
2. **It flies:** the core port and golden traces; a plain quad over a flat test floor with
   keyboard and gamepad; cameras; OSD; battery; crashes.
3. **The village**, in steps, each flown and screenshotted:
   1. Collision from the level itself (`FFpvSceneWorld`), checked against the box version.
   2. Terrain: heightmap, Landscape, auto material, sky and sun.
   3. Megascans and Megaplants: rocks, ground, walls, trees on the slope (owner adds them in
      the editor's Fab window with their Epic account; free).
   4. The house kit and a first street of houses.
   5. PCG village layout: lanes, terraces, groves, walls, wires, clutter.
   6. Look pass and FPV camera post process.
4. **Radio:** RawInput and the calibration wizard; settings and the rates editor.
5. **Look polish:** interiors, night and weather, performance.
6. **Missions:** gates and time trials first, then search and inspect, then chase and intercept.
7. **Steam prep:** menus, packaging, Steamworks.

## How each step is checked

- Any machine / CI: `cmake --build` and `ctest` for `FpvCore` against the golden traces;
  `npm test` stays green.
- PC: `Build.bat FPVMissionsEditor Win64 Development -project=…`;
  `UnrealEditor-Cmd.exe … -ExecCmds="Automation RunTests FPV; Quit" -unattended -nullrhi`;
  a scripted flight in `-game` mode that saves screenshots, compared with the web version;
  then a flight by hand.
