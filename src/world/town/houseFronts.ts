import type { Built } from './built';
import type { HousePlan } from './housePlans';
import { type Face, HOUSE_COLOURS as C, awningCloth, cooler, cylinder, hipRoof, houseRandom, ledge, parapet, roofClutter, wallBox, wallFaces, wallRect } from './houses';
import { type BuildingSpec, ROOF_PALE, ROOF_TERRACOTTA, type Side } from './layout';
import { addPoly } from './built';

/** An opening as it looks on its outside face: along the wall seen from outside, and up. */
export interface FaceHole {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
  /** How far folded shutters reach either side. */
  shutter: number;
}

/** What is left of s0..s1 between y0 and y1 once the openings (and `gap` round them) are cut out. */
function between(s0: number, s1: number, y0: number, y1: number, holes: readonly FaceHole[], gap: number): [number, number][] {
  let runs: [number, number][] = [[s0, s1]];
  for (const h of holes) {
    if (h.y0 - gap >= y1 || h.y1 + gap <= y0) continue;
    const [a, b] = [h.s0 - gap - h.shutter, h.s1 + gap + h.shutter];
    runs = runs.flatMap(([p, q]): [number, number][] => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]]));
  }
  return runs.filter(([p, q]) => q - p > 0.06);
}

/**
 * The plasterer's and mason's work on the outside of a house with rooms, so
 * it belongs with the houses next to it: a band of render round the foot, a
 * course of stone between the floors, dressed corner stones on the old
 * (red-roofed) houses, coolers, a rainwater pipe and a shop's awning.
 */
export function dressHouse(out: Built, spec: BuildingSpec, holes: Record<Side, FaceHole[]>, plan: HousePlan): void {
  const old = spec.roof === ROOF_TERRACOTTA;
  const fh = spec.floorHeight;
  const h = spec.floors * fh;
  const rand = houseRandom(`${spec.id}/dress`);
  const faces = wallFaces(spec.x0, spec.z0, spec.x1, spec.z1);
  const trim = 0.12; // the stone round the openings
  for (const f of faces) {
    const cut = holes[f.side];
    for (const [a, b] of between(-0.02, f.len + 0.02, -0.2, 0.55, cut, trim)) {
      addPoly(out, [f.at(a, -0.2, 0.02), f.at(b, -0.2, 0.02), f.at(b, 0.55, 0.02), f.at(a, 0.55, 0.02)], f.out, C.dressed);
    }
    // the course between the floors stops at the balcony
    const kept = f.side === 's' ? [...cut, { s0: plan.balcony[0], s1: plan.balcony[1], y0: fh - 0.2, y1: fh + 0.1, shutter: 0 }] : cut;
    for (const [a, b] of between(-0.05, f.len + 0.05, fh - 0.12, fh + 0.05, kept, trim)) {
      ledge(out, f, a, b, fh - 0.03, fh + 0.05, 0.075, C.dressed);
      wallRect(out, f, a, b, fh - 0.12, fh - 0.03, 0.04, C.dressed);
      addPoly(out, [f.at(a, fh - 0.03, 0), f.at(b, fh - 0.03, 0), f.at(b, fh - 0.03, 0.075), f.at(a, fh - 0.03, 0.075)], [0, -1, 0], C.dressed, true);
    }
    if (old) quoins(out, f, h, fh, cut);
  }
  coolers(out, faces, holes, plan, fh, rand);
  // rainwater pipes down the back corners
  const back = faces[2];
  for (const s of [0.18, back.len - 0.18]) {
    if (holes.n.some((o) => s > o.s0 - 0.7 && s < o.s1 + 0.7)) continue;
    const [x, , z] = back.at(s, 0, 0.09);
    cylinder(out, x, 0, z, 0.045, h - 0.1, C.ac, 8);
  }
  // the grocer's window has an awning
  const window = holes.s.find((o) => o.s1 - o.s0 > 2.4 && o.y0 > 0.3);
  if (window && plan.balcony[0] > window.s1 + 0.3) {
    const [a, b] = [window.s0 - 0.25, window.s1 + 0.25];
    awningCloth(out, faces[0], a, b, window.y1 + 0.42, 0.03, window.y1 + 0.02, 1.0, C.awning[2]);
    out.parts.push({ b: wallBox(faces[0], a, b, window.y1 - 0.02, window.y1 + 0.42, 0, 1.0), colour: C.awning[2], solid: true, drawn: false });
  }
}

/** Dressed corner stones, a long one and a short one by turns. */
function quoins(out: Built, f: Face, h: number, fh: number, holes: readonly FaceHole[]): void {
  const n = Math.round((h - 0.55) / 0.41);
  const tall = (h - 0.55) / n;
  for (let i = 0; i < n; i++) {
    const [y0, y1] = [0.55 + i * tall + 0.012, 0.55 + (i + 1) * tall - 0.012];
    if (y1 > fh - 0.12 && y0 < fh + 0.05) continue; // the stone course
    // (a stone that is long on one face is short round the corner)
    const long = (i + (f.side === 'n' || f.side === 's' ? 0 : 1)) % 2 === 0 ? 0.56 : 0.34;
    for (const [a, b] of between(-0.026, long, y0, y1, holes, 0.14)) if (a < 0) wallRect(out, f, a, b, y0, y1, 0.026, C.dressed);
    for (const [a, b] of between(f.len - long, f.len + 0.026, y0, y1, holes, 0.14)) if (b > f.len) wallRect(out, f, a, b, y0, y1, 0.026, C.dressed);
  }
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
export function houseTop(out: Built, spec: BuildingSpec): void {
  const { x0, z0, x1, z1 } = spec;
  const h = spec.floors * spec.floorHeight;
  if (spec.roof === ROOF_TERRACOTTA) {
    const pitch = 21 + houseRandom(`${spec.id}/pitch`)() * 4;
    hipRoof(out, x0, z0, x1, z1, h, 0.45, (pitch * Math.PI) / 180, spec.roof, C.dressed);
    return;
  }
  const rim = 0.1;
  addPoly(out, [[x0 + rim, h + 0.02, z0 + rim], [x1 - rim, h + 0.02, z0 + rim], [x1 - rim, h + 0.02, z1 - rim], [x0 + rim, h + 0.02, z1 - rim]], [0, 1, 0], ROOF_PALE);
  const t = 0.2;
  for (const face of wallFaces(x0, z0, x1, z1)) {
    const full = face.side === 'n' || face.side === 's';
    const inset = full ? 0 : t;
    parapet(out, face, inset, face.len - inset, h, 0.62, t, spec.colour, full);
  }
  roofClutter(out, spec, x0 + t, z0 + t, x1 - t, z1 - t, h, houseRandom(spec.id), spec.colour);
}
