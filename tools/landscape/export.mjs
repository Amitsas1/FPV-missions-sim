// Writes the village's land, trees, houses and roads for bake.py:
//   node tools/landscape/export.mjs <folder>
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'land-data';
mkdirSync(out, { recursive: true });
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { createVillage } = await vite.ssrLoadModule('/src/world/town/layout.ts');
const { layout, land, trees } = createVillage();

// the near land on a 2 m grid: height, and how trodden it is
const R = 1100, STEP = 2, N = (2 * R) / STEP + 1;
const near = new Float32Array(N * N), dust = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  near[j * N + i] = land.height(-R + i * STEP, -R + j * STEP);
  dust[j * N + i] = land.dust(-R + i * STEP, -R + j * STEP);
}
// how much of each 2 m square is steep terrace wall (from heights 1 m apart)
const F = 2 * (N - 1) + 3, fine = new Float32Array(F * F), wall = new Float32Array(N * N);
for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) fine[j * F + i] = land.height(-R - 1 + i, -R - 1 + j);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  let s = 0;
  for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
    const c = (2 * j + b) * F + 2 * i + a;
    const g = Math.hypot(fine[c + 1] - fine[c], fine[c + F] - fine[c]);
    s += Math.min(1, Math.max(0, (g - 0.55) / 0.5)) / 4;
  }
  wall[j * N + i] = s;
}
// the natural hillside, further out
const M = 1024, HALF = 12000, shape = new Float32Array(M * M);
for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) shape[j * M + i] = land.shape(-HALF + ((i + 0.5) * 2 * HALF) / M, -HALF + ((j + 0.5) * 2 * HALF) / M);
const bin = (name, a) => writeFileSync(`${out}/${name}.bin`, Buffer.from(a.buffer));
bin('near', near);
bin('dust', dust);
bin('wall', wall);
bin('shape', shape);
writeFileSync(`${out}/village.json`, JSON.stringify({
  trees: trees.map((t) => [t.kind, t.x, t.z, t.scale]),
  buildings: layout.buildings.map((b) => ({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, place: b.place ?? null, floors: b.floors })),
  roads: land.roads.map((r) => ({ w: r.halfWidth, s: r.shoulder, p: r.points.map((p) => [p.x, p.z]) })),
}));
console.log('trees', trees.length, 'houses', layout.buildings.length);
await vite.close();
