// Writes the rooms of the houses you can fly into, and what stands round
// them, for bake.py:
//   node tools/houses/export.mjs <folder> [full|open]
// full: the five that are open from top to bottom; open: the ordinary ones
// with a room or two (see RoomSet in townRooms.ts)
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { shapeOf } from './model.mjs';

const out = process.argv[2] ?? 'house-data';
const set = process.argv[3] ?? 'full';
mkdirSync(out, { recursive: true });
const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error' });
const load = (f) => vite.ssrLoadModule(`/src/${f}.ts`);
const { townWorld } = await load('world/town/townWorld');
const { townRooms } = await load('world/town/townRooms');
const { STUFF, PAGES, spotsOf, lightPlace, roomsKey } = await load('world/town/rooms');
const { MeshData } = await load('world/town/meshData');
const { placePoint, placeDir } = await load('world/town/place');
const { SUN_DIRECTION, LIGHT } = await load('render/sky');
const { FURNITURE, isOutdoor } = await load('world/town/furniture');
const { surfaceOf } = await load('render/surfaces');
const { trunkOf, canopyOf } = await load('world/town/trees');

const lin = (h) => [16, 8, 0].map((s) => (((h >> s) & 255) / 255 + 0.055) / 1.055).map((c) => (c < 0.0932 ? (c * 1.055 - 0.055) / 12.92 : c ** 2.4));
const { layout, land, pieces, trees } = townWorld();
const { houses, atlas } = townRooms(pieces, set);
const bin = (name, a) => writeFileSync(`${out}/${name}`, Buffer.from(a.buffer, a.byteOffset, a.byteLength));

const list = [];
let first = 0;
for (const [i, h] of houses.entries()) {
  const at = (p) => placePoint(h.place, p[0], p[1], p[2]);
  // the rooms: corners, each triangle's own colour and layer, and where it lies on the picture of the light
  const [pos, uv, mat, tris] = [[], [], [], [[], []]];
  let v = 0;
  for (const f of h.mesh.faces) {
    const s = STUFF[f.finish.stuff];
    // (where on its page a printed thing is: its colour is taken from there)
    const mid = [0, 1].map((k) => f.uv.reduce((q, p) => q + p[k], 0) / f.uv.length);
    f.points.forEach((p, k) => {
      pos.push(...at(p));
      if (f.chart === null) uv.push(0, 0);
      else {
        const [x, y] = lightPlace(atlas, i, f.chart, f.st[k]);
        uv.push(x, 1 - y);
      }
    });
    for (let k = 1; k + 1 < f.points.length; k++) {
      tris[f.chart === null ? 1 : 0].push(v, v + k, v + k + 1);
      mat.push([f.chart === null ? 1 : 0, ...lin(f.finish.colour), s.layer, f.finish.stuff === 'glow' ? 1 : 0, ...mid]);
    }
    v += f.points.length;
  }
  bin(`${h.id}-pos.bin`, new Float32Array(pos));
  bin(`${h.id}-uv.bin`, new Float32Array(uv));
  bin(`${h.id}-chart.bin`, new Uint32Array(tris[0]));
  bin(`${h.id}-loose.bin`, new Uint32Array(tris[1]));
  bin(`${h.id}-chart-mat.bin`, new Float32Array(mat.filter((m) => !m[0]).flatMap((m) => m.slice(1))));
  bin(`${h.id}-loose-mat.bin`, new Float32Array(mat.filter((m) => m[0]).flatMap((m) => m.slice(1))));
  const { spots } = spotsOf(h.mesh);
  bin(`${h.id}-spots.bin`, new Float32Array(spots.flatMap(([p, n]) => [...at(p), ...placeDir(h.place, n[0], n[1], n[2])])));

  // everything drawn near it, as it blocks and throws back light
  const c = h.place;
  const near = pieces.filter((q) => {
    const s = q.spec;
    if (!s) return q.place ? Math.hypot(q.place.x - c.x, q.place.z - c.z) < 22 : true;
    return Math.hypot((q.place?.x ?? 0) - c.x, (q.place?.z ?? 0) - c.z) < 36;
  });
  const data = new MeshData(lin, (hex) => ({ surface: 0, tile: surfaceOf(hex).tile }));
  const boxes = [];
  for (const { built, place } of near) {
    data.place = place;
    for (const p of built.parts) if (p.drawn && !p.furniture) data.box(p.b, p.colour, p.covered);
    for (const w of built.walls) data.wall(w);
    for (const r of built.ramps) data.ramp(r);
    for (const q of built.polys) data.polygon(q.points, q.outward, q.colour, q.curve);
    if (built === h.built) for (const m of built.models) if (!isOutdoor(m.kind)) boxes.push({ kind: m.kind, file: FURNITURE[m.kind].file, box: [m.box.min.x, m.box.min.y, m.box.min.z, m.box.max.x, m.box.max.y, m.box.max.z], yaw: m.yaw, at: [c.x, c.y, c.z], turn: c.yaw });
  }
  const g = data.grouped();
  bin(`${h.id}-town.bin`, new Float32Array(g.positions));
  bin(`${h.id}-town-colour.bin`, new Float32Array(g.colours));
  // the land round it, half a metre apart near the house, and the trees
  const R = 60, step = 0.5, n = (2 * R) / step + 1;
  const ground = new Float32Array(n * n);
  for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) ground[q * n + p] = land.height(c.x - R + p * step, c.z - R + q * step);
  bin(`${h.id}-ground.bin`, ground);
  const leafy = trees.filter((t) => Math.hypot(t.x - c.x, t.z - c.z) < 40).map((t) => [trunkOf(t), canopyOf(t)]).map(([t, k]) => ({ trunk: t && [t.min.x, t.min.y, t.min.z, t.max.x, t.max.y, t.max.z], leaves: [k.x, k.y, k.z, k.rx, k.ry] }));
  const portals = h.mesh.portals.map((p) => ({ at: at(p.at), u: placeDir(h.place, ...p.u), v: placeDir(h.place, ...p.v), into: placeDir(h.place, ...p.into) }));
  list.push({ id: h.id, place: c, portals, lamps: h.mesh.lamps.map((l) => ({ at: at(l.at), power: l.power, colour: lin(l.colour), past: l.past })), spots: spots.length, first, ground: { n, step, x: c.x - R, z: c.z - R }, pits: land.pits.map((p) => ({ ...p })), trees: leafy, furniture: boxes });
  first += spots.length;
}
for (const file of new Set(list.flatMap((h) => h.furniture.map((m) => m.file)))) {
  const { points, index } = await shapeOf(`public/models/${file}.glb`);
  bin(`model-${file}-pos.bin`, points);
  bin(`model-${file}-index.bin`, index);
}
const charts = houses.flatMap((h, i) => h.mesh.charts.map(([w, d], k) => [...atlas.places[i][k], Math.ceil(w * atlas.density) + 1, Math.ceil(d * atlas.density) + 1]));
writeFileSync(`${out}/houses.json`, JSON.stringify({ name: set === 'full' ? 'rooms' : 'open', pages: PAGES.map((p) => [STUFF[p].layer, p]), charts, key: roomsKey(houses.map((h) => h.mesh)), atlas: { width: atlas.width, height: atlas.height, density: atlas.density }, spots: first, houses: list, sun: SUN_DIRECTION.toArray(), light: { sky: LIGHT.sky, sun: LIGHT.sun, sunColour: lin(LIGHT.sunColour), bounce: LIGHT.bounce } }));
console.log(`${houses.length} houses, ${first} spots, ${atlas.density.toFixed(1)} points a metre, ${out}`);
await vite.close();
process.exit(0);
