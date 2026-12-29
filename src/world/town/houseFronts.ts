import { type Built, addPoly } from './built';
import { CELLAR } from './cellar';
import type { HousePlan } from './housePlans';
import { type Face, HOUSE_COLOURS as C, awningCloth, cooler, hipRoof, houseRandom, parapet, roofClutter, wallBox, wallFaces } from './houses';
import { type FaceHole, TRIM, colonnette, moulding, quoins, surround } from './houseStones';
import { type BuildingSpec, ROOF_PALE, ROOF_TERRACOTTA, type Side } from './layout';

/** The band of render round the foot of a house, sloping off at the top; the course of stone between its floors; what carries the eaves; the stones on top of a parapet. */
export const FOOT = [[0.03, 0.5], [0, 0.54]] as const;
export const COURSE = [[0, -0.12], [0.035, -0.12], [0.035, -0.055], [0.075, -0.03], [0.075, 0.03], [0, 0.055]] as const;
export const CORNICE = [[0, -0.4], [0.03, -0.4], [0.03, -0.34], [0.05, -0.31], [0.05, -0.27], [0.13, -0.2], [0.13, -0.14]] as const;
const COPING = [[0.015, 0.55], [0.055, 0.55], [0.055, 0.615], [0.04, 0.635], [-0.225, 0.635], [-0.24, 0.615], [-0.24, 0.55], [-0.2, 0.55]] as const;
/** How far the tiles reach over the walls. */
export const EAVES = 0.45;

/** What is left of s0..s1 between y0 and y1 once the openings (and `gap` round them) are cut out. */
export function between(s0: number, s1: number, y0: number, y1: number, holes: readonly Pick<FaceHole, 's0' | 's1' | 'y0' | 'y1' | 'shutter'>[], gap: number): [number, number][] {
  let runs: [number, number][] = [[s0, s1]];
  for (const h of holes) {
    if (h.y0 - gap >= y1 || h.y1 + gap <= y0) continue;
    const [a, b] = [h.s0 - gap - h.shutter, h.s1 + gap + h.shutter];
    runs = runs.flatMap(([p, q]): [number, number][] => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]]));
  }
  return runs.filter(([p, q]) => q - p > 0.06);
}

/** The shop window that gets an awning, if a house has one that is clear of its balcony: [from a, to a, height of its top]. */
export function awningOf(plan: HousePlan): [number, number, number] | null {
  const o = plan.openings.find((h) => h.wall === 'F' && h.kind === 'hatch' && plan.balcony[0] > h.s + h.w / 2 + 0.3);
  return o ? [o.s - o.w / 2 - 0.25, o.s + o.w / 2 + 0.25, o.y1] : null;
}

/**
 * The plasterer's and mason's work on the outside of a house with rooms, so
 * it belongs with the houses next to it: stone round every opening, a band
 * of render round the foot, a course of stone between the floors, dressed
 * corner stones and a cornice on the old (red-roofed) houses, coolers and a
 * shop's awning.
 */
export function dressHouse(out: Built, spec: BuildingSpec, holes: Record<Side, FaceHole[]>, plan: HousePlan): void {
  const old = spec.roof === ROOF_TERRACOTTA;
  const fh = spec.floorHeight;
  const h = spec.floors * fh;
  const rand = houseRandom(`${spec.id}/dress`);
  const chips = houseRandom(`${spec.id}/stones`);
  const faces = wallFaces(spec.x0, spec.z0, spec.x1, spec.z1);
  for (const f of faces) {
    const cut = holes[f.side];
    for (const o of cut) {
      const near = Math.min(1, ...cut.filter((q) => q !== o && q.round && q.y1 === o.y1).map((q) => Math.max(q.s0 - o.s1, o.s0 - q.s1)));
      surround(out, f, o, near, chips);
      const next = o.round && cut.find((q) => q.round && q.y1 === o.y1 && q.s0 > o.s1 && q.s0 - o.s1 < 0.3);
      if (next) colonnette(out, f, (o.s1 + next.s0) / 2, Math.max(o.y0, next.y0), o.y1 - Math.max(o.s1 - o.s0, next.s1 - next.s0) / 2 + 0.02);
    }
    const run = (a: number, b: number, y0: number, y1: number, profile: Parameters<typeof moulding>[4], openings: Parameters<typeof between>[4]): void => {
      for (const [p, q] of between(a, b, y0, y1, openings, TRIM.wide)) moulding(out, f, p, q, profile, C.dressed, [p === a, q === b]);
    };
    // (below the ground it leaves the way down to the cellar's door free)
    const way = cellarWay(spec, f);
    for (const [p, q] of between(0, f.len, -0.2, 0, [...cut, ...way], TRIM.wide)) moulding(out, f, p, q, [[0.03, -0.2], [0.03, 0]], C.dressed, [p === 0, q === f.len]);
    run(0, f.len, 0, 0.54, [[0.03, 0], ...FOOT], cut);
    // the course between the floors stops at the balcony
    const course = COURSE.map(([d, y]) => [d, fh + y] as const);
    run(0, f.len, fh - 0.12, fh + 0.05, course, f.side === 's' ? [...cut, { s0: plan.balcony[0], s1: plan.balcony[1], y0: fh - 0.2, y1: fh + 0.1, shutter: -TRIM.wide }] : cut);
    if (old) {
      moulding(out, f, 0, f.len, CORNICE.map(([d, y]) => [d, h + y]), C.dressed, [true, true]);
      const clear = (a: number, b: number, y0: number, y1: number): boolean => between(a, b, y0, y1, cut, 0.14).some(([p, q]) => p === a && q === b);
      quoins(out, f, 0.54, fh - 0.12, clear, chips);
      quoins(out, f, fh + 0.055, h - 0.4, clear, chips);
    } else moulding(out, f, 0, f.len, COURSE.map(([d, y]) => [d, h + y]), C.dressed, [true, true]);
  }
  coolers(out, faces, holes, plan, fh, rand);
  const awning = awningOf(plan);
  if (awning) {
    const [a, b, y] = awning;
    awningCloth(out, faces[0], a, b, y + 0.42, 0.03, y + 0.02, 1.0, C.awning[2]);
    // (solid in strips that follow the cloth)
    const top = [0.42, 0.28, 0.14, 0.08, 0.02];
    for (let i = 0; i < 4; i++) out.parts.push({ b: wallBox(faces[0], a, b, y + top[i + 1] - 0.04, y + top[i], i * 0.25, (i + 1) * 0.25), colour: C.awning[2], solid: true, drawn: false });
  }
}

/** Where the way down to a cellar's door leaves one side of the house. */
function cellarWay(spec: BuildingSpec, f: Face): Parameters<typeof between>[4] {
  const c = spec.cellar;
  if (!c || f.side !== ({ F: 's', B: 'n', L: 'w', R: 'e' } as const)[c.side]) return [];
  const s = c.side === 'R' ? c.at : f.len - c.at;
  const half = CELLAR.passage / 2;
  return [{ s0: s - half, s1: s + half, y0: c.floor, y1: 0, shutter: -TRIM.wide }];
}

/** A cooler under one window upstairs on each side wall. */
function coolers(out: Built, faces: Face[], holes: Record<Side, FaceHole[]>, plan: HousePlan, fh: number, rand: () => number): void {
  for (const f of faces) {
    if (f.side === 's' || (f.side === 'e' && plan.outsideStair !== undefined)) continue;
    const up = holes[f.side].filter((o) => o.y0 > fh + 0.7 && o.s1 - o.s0 < 1.6);
    if (up.length === 0 || (f.side === 'n' && rand() < 0.5)) continue;
    const o = up[Math.floor(rand() * up.length)];
    cooler(out, f, (o.s0 + o.s1) / 2, o.y0 - 0.8, C);
  }
}

/** The roof of a house with rooms: tiles on the old ones, on the others a flat roof with a wall round it. */
export function houseTop(out: Built, spec: BuildingSpec, chimney?: readonly [number, number]): void {
  const { x0, z0, x1, z1 } = spec;
  const h = spec.floors * spec.floorHeight;
  if (spec.roof === ROOF_TERRACOTTA) {
    const pitch = ((21 + houseRandom(`${spec.id}/pitch`)() * 4) * Math.PI) / 180;
    const top = hipRoof(out, x0, z0, x1, z1, h, EAVES, pitch, spec.roof, C.dressed);
    ridges(out, [x0 - EAVES, x1 + EAVES], [z0 - EAVES, z1 + EAVES], h, top, spec.roof);
    return;
  }
  const rim = 0.1;
  addPoly(out, [[x0 + rim, h + 0.02, z0 + rim], [x1 - rim, h + 0.02, z0 + rim], [x1 - rim, h + 0.02, z1 - rim], [x0 + rim, h + 0.02, z1 - rim]], [0, 1, 0], ROOF_PALE);
  const t = 0.2;
  for (const face of wallFaces(x0, z0, x1, z1)) {
    const full = face.side === 'n' || face.side === 's';
    const inset = full ? 0 : t;
    parapet(out, face, inset, face.len - inset, h, 0.62, t, spec.colour, full);
    moulding(out, face, 0, face.len, COPING.map(([d, y]) => [d, h + y]), C.bare, [true, true]);
  }
  roofClutter(out, spec, x0 + t, z0 + t, x1 - t, z1 - t, h, houseRandom(spec.id), spec.colour, chimney ? [{ x0: x0 + chimney[0] - 0.9, x1: x0 + chimney[0] + 0.9, z0: z1 - chimney[1] - 0.9, z1: z1 - chimney[1] + 0.9 }] : []);
}

/** Round tiles, one lapped over the next, along the ridge of a hip roof and down its four corners. */
function ridges(out: Built, [x0, x1]: [number, number], [z0, z1]: [number, number], y: number, top: number, colour: number): void {
  const run = Math.min(x1 - x0, z1 - z0) / 2;
  const long = x1 - x0 >= z1 - z0;
  const mid = [(x0 + x1) / 2, (z0 + z1) / 2];
  const [p, q] = long ? [[x0 + run, top, mid[1]], [x1 - run, top, mid[1]]] : [[mid[0], top, z0 + run], [mid[0], top, z1 - run]];
  for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) caps(out, [x, y, z], (long ? x : z) < (long ? mid[0] : mid[1]) ? p : q, colour);
  caps(out, p, q, colour);
}

function caps(out: Built, from: number[], to: number[], colour: number): void {
  const d = to.map((v, i) => v - from[i]);
  const len = Math.hypot(d[0], d[1], d[2]);
  if (len < 0.3) return;
  const way = d.map((v) => v / len);
  const flat = Math.hypot(way[0], way[2]);
  const side = [-way[2] / flat, 0, way[0] / flat];
  // straight off the ridge: up, leaning back down the slope
  const up = [(-way[0] * way[1]) / flat, flat, (-way[2] * way[1]) / flat];
  const n = Math.ceil(len / 0.42);
  const bends = 3;
  for (let i = 0; i < n; i++) {
    const [a, b] = [(len * i) / n, Math.min(len, (len * (i + 1)) / n + 0.03)];
    const turn = (k: number): number[] => [0, 1, 2].map((j) => side[j] * Math.cos((Math.PI * k) / bends) + up[j] * Math.sin((Math.PI * k) / bends));
    // (its low end is wider and lies over the narrow end of the one below)
    const at = (k: number, t: number, r: number): number[] => from.map((v, j) => v + way[j] * t + turn(k)[j] * r - up[j] * 0.015);
    const uv = (k: number, t: number): [number, number] => [0.1 * i + 0.015 + (0.07 * k) / bends, t];
    for (let k = 0; k < bends; k++) {
      addPoly(out, [at(k, a, 0.12), at(k + 1, a, 0.12), at(k + 1, b, 0.098), at(k, b, 0.098)], turn(k + 0.5), colour, false, {
        normals: [turn(k), turn(k + 1), turn(k + 1), turn(k)],
        uvs: [uv(k, a), uv(k + 1, a), uv(k + 1, b), uv(k, b)],
      });
    }
    // (closed at its low end, or you would look in under the lowest one)
    addPoly(out, Array.from({ length: bends + 1 }, (_, k) => at(k, a, 0.12)), way.map((v) => -v), colour);
  }
}
