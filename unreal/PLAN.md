# FPV Missions in Unreal Engine 5 — plan

This branch (`Unreal-FPV-missions`) builds an Unreal Engine 5 version of the browser game in
this repo. The web game stays where it is and stays the source of truth for how the quad feels
and how the village is laid out.

## Decisions

- Runs on a Windows PC with a gaming graphics card.
- Purpose: the best-looking PC sim, with a Steam release later. No phones, no VR.
- Village: export the existing village exactly, light it with Unreal, then upgrade materials,
  trees and props step by step.
- Every step is compiled and flown on the PC as it is written.
- Missions to design for: gates and time trials, search and inspect, chase and intercept.
  (The web game has no missions yet, so these are new work.)
- All game logic in C++ (text that diffs and reviews well), no Blueprint logic.

## Set up once on the PC

Step by step, with exact settings: [`SETUP.md`](SETUP.md).

1. Epic Games Launcher → Unreal Engine 5.8 (Windows target only).
2. Visual Studio 2022 Community with the "Game development with C++" workload.
3. Git for Windows and Node.js LTS (Node runs the village exporter and the web tests).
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

### 3. The village

- `tools/export-world.ts` (Node) runs the existing generator (`createVillage` in
  `src/world/town/layout.ts`, `townPieces` in `buildingGen.ts`, `createClutter`, `MeshData`,
  terrain heights) and writes a world pack: height grid, mesh buffers per surface, collision
  boxes, soft zones, tree, furniture and prop instances, indoor zones, spawn. The pack is
  generated, not committed.
- In Unreal the drone's collision uses the ported core collision (identical feel, repeatable).
  The picture is built from the mesh buffers by an editor command and baked to static meshes
  (Nanite); the land is built from the height grid.
- Look: Lumen, virtual shadow maps, sky atmosphere, clouds, auto exposure; materials from the
  same CC0 ambientCG sources at higher resolution; then better trees and props.

### Missions

Data-driven from the start: mission definitions as data, a mission subsystem, and objective
types Gate, ReachPlace and Follow/Intercept, with a timer and scoring. Computer-flown drones
reuse the core `Drone` with an autopilot that outputs sticks; cars follow the road paths from
`src/world/town/roads.ts`. Named buildings already exist in the layout (`BuildingSpec.name`).

## Layout of this branch

- `unreal/FPVMissions/` — `.uproject`, `Source/FpvCore`, `Source/FPVMissions`, `Config/`, `Content/`
- `unreal/core-tests/` — CMake project and golden traces
- `tools/golden-traces.ts`, `tools/export-world.ts`
- Unreal entries in `.gitignore`; Git LFS only once binary assets appear
- The web code is not changed (the exporter imports it)

## Milestones (each compiled and run on the PC before the next)

1. **Handshake:** an empty C++ project that compiles headless, one automation test that passes,
   and a screenshot. Proves the build-test-look loop.
2. **It flies:** the core port and golden traces; a plain quad over a flat test floor with
   keyboard and gamepad; cameras; OSD; battery; crashes.
3. **The village:** exporter and loader; collision identical; first lit screenshots.
4. **Radio:** RawInput and the calibration wizard; settings and the rates editor.
5. **Look upgrade:** materials, trees, props, interior lighting.
6. **Missions:** gates and time trials first, then search and inspect, then chase and intercept.
7. **Steam prep:** menus, packaging, Steamworks.

## How each step is checked

- Any machine / CI: `cmake --build` and `ctest` for `FpvCore` against the golden traces;
  `npm test` stays green; the exporter is covered by vitest.
- PC: `Build.bat FPVMissionsEditor Win64 Development -project=…`;
  `UnrealEditor-Cmd.exe … -ExecCmds="Automation RunTests FPV; Quit" -unattended -nullrhi`;
  a scripted flight in `-game` mode that saves screenshots, compared with the web version;
  then a flight by hand.
