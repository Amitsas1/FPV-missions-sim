# FPV Missions

A browser FPV drone game prototype: fly a 5-inch quad around a small town centre with a real
RC radio (EdgeTX over USB), an Xbox or PlayStation controller, or on-screen touch sticks.

Status: early prototype, built step by step. See the build order in the project plan.

## Fly it (keyboard, for now)

| Key | Action |
| --- | --- |
| W / S | throttle up / down (stays where you leave it; hover is about 35%) |
| A / D | yaw left / right |
| Arrow keys | pitch and roll |
| Enter or Space | arm / disarm (only arms with throttle at zero) |
| R | reset to the start |
| M | switch Acro / Angle mode (starts in Angle) |
| C | FPV / chase camera |
| H | hide the help |

## Code map

- `src/flight/` — the flight model and flight controller. No Three.js, fully unit-tested.
  All feel settings live in `src/flight/config.ts`.
- `src/game/drone.ts` — one drone: flight model + arming + crashes (player and, later, bots).
- `src/world/` — collision boxes and the temporary test area.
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
