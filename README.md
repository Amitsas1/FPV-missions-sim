# FPV Missions

A browser FPV drone game prototype: fly a 5-inch quad around a small town centre with a real
RC radio (EdgeTX over USB), an Xbox or PlayStation controller, or on-screen touch sticks.

Status: early prototype, built step by step. See the build order in the project plan.

## Run it

- `npm install`
- `npm run dev` — local development server
- `npm test` — unit tests
- `npm run build` — production build in `dist/`

Every push to `main` is built and published to GitHub Pages by `.github/workflows/deploy.yml`.

## Debug flags (add to the link)

- `?webgl=1` — force the WebGL 2 backend instead of WebGPU
- `?debug=0` — hide the performance readout
