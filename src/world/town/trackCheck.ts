import { type Gate, makeGates, type TrackDef } from '../../game/track';
import { type AABB, CollisionWorld, type Contact, toWorld } from '../collision';
import type { Route } from './traffic';

/**
 * Where a gate's posts stand: dropped from the bottom of the opening onto
 * whatever is below (the ground, a roof, a room's floor). The game and the
 * tests both use this, so the gates stand where they were checked.
 */
export function gateFloor(world: CollisionWorld, g: Gate): (across: number) => number {
  const r = 0.05;
  return (across) => {
    const [x, , z] = g.point(across, 0);
    return world.floorBelow({ x, y: g.y - g.h / 2, z }, r) - r;
  };
}

/** Every gate's wood, standing on the town. */
export function gateSolids(world: CollisionWorld, gates: Gate[]): AABB[][] {
  return gates.map((g) => g.solids(gateFloor(world, g)));
}

type P = { x: number; y: number; z: number };
const R_LEG = 0.3;

/** The racing line: from the start to gate 0, then gate to gate (through each one's `via` points), back to gate 0. */
export function trackLegs(track: TrackDef, gates: Gate[] = makeGates(track)): { to: number; points: P[] }[] {
  const out: { to: number; points: P[] }[] = [];
  const n = gates.length;
  const pt = (a: [number, number, number]): P => ({ x: a[0], y: a[1], z: a[2] });
  const s = track.start;
  out.push({ to: 0, points: [{ x: s.x, y: s.y + 0.6, z: s.z }, pt(gates[0].point(0, 0, -0.4))] });
  for (let i = 0; i < n; i++) {
    const to = (i + 1) % n;
    const via = (gates[to].def.via ?? []).map(pt);
    out.push({ to, points: [pt(gates[i].point(0, 0, 0.4)), ...via, pt(gates[to].point(0, 0, -0.4))] });
  }
  return out;
}

/**
 * Problems with a track in this town (an empty list if it is good):
 *  - each gate's opening is clear, and its wood isn't inside anything
 *  - the line from gate to gate (through the via points) is clear for a quad
 *    with room to spare, and out of the leaves and wires
 *  - the line arrives at each gate from the front
 *  - the traffic can pass every gate
 */
export function checkTrack(track: TrackDef, world: CollisionWorld, route?: Route): string[] {
  const gates = makeGates(track);
  const solids = gateSolids(world, gates);
  const problems: string[] = [];
  const out: Contact[] = [];
  // just the gates (its flat ground far below everything)
  const gateWorld = new CollisionWorld(solids.flat(), -1e6);
  const hitsTown = (p: P, r: number): boolean => world.sphereContacts(p, r, out, false) > 0;
  const hitsGate = (p: P, r: number): boolean => gateWorld.sphereContacts(p, r, out, false) > 0;

  gates.forEach((g, i) => {
    const name = `gate ${i + 1}`;
    // the opening
    const hw = g.w / 2 - 0.2;
    const hh = g.h / 2 - 0.2;
    for (let a = -hw; a <= hw + 1e-9; a += Math.max(0.2, hw / 4)) {
      for (let u = -hh; u <= hh + 1e-9; u += Math.max(0.2, hh / 4)) {
        if (!g.inOpening(a, u)) continue;
        for (const along of [-0.3, 0, 0.3]) {
          const [x, y, z] = g.point(a, u, along);
          const p = { x, y, z };
          if (hitsTown(p, 0.11)) problems.push(`${name}: opening blocked at (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`);
          else if (world.foliageAt(p) > 0) problems.push(`${name}: leaves or a wire in the opening at (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`);
        }
      }
    }
    // the wood stands free (its foot may touch what it stands on)
    for (const b of solids[i]) {
      const step = 0.2;
      for (let lx = b.min.x; lx <= b.max.x + 1e-9; lx += Math.max(step, (b.max.x - b.min.x) / 2)) {
        for (let ly = b.min.y + 0.15; ly <= b.max.y + 1e-9; ly += step) {
          for (let lz = b.min.z; lz <= b.max.z + 1e-9; lz += Math.max(step, b.max.z - b.min.z)) {
            const w = b.turn ? toWorld(b.turn, lx, lz) : { x: lx, z: lz };
            if (hitsTown({ x: w.x, y: ly, z: w.z }, 0.02)) {
              problems.push(`${name}: its wood is inside something at (${w.x.toFixed(1)}, ${ly.toFixed(1)}, ${w.z.toFixed(1)})`);
              lx = ly = lz = Infinity;
            }
          }
        }
      }
    }
    // posts no taller than a village carpenter would make
    const lowest = Math.min(...solids[i].map((b) => b.min.y));
    if (g.y - g.h / 2 - lowest > 12) problems.push(`${name}: its posts are ${(g.y - g.h / 2 - lowest).toFixed(1)} m long`);
  });

  for (const leg of trackLegs(track, gates)) {
    const name = leg.to === 0 ? 'to the finish' : `to gate ${leg.to + 1}`;
    const pts = leg.points;
    let bad = false;
    for (let k = 0; k + 1 < pts.length && !bad; k++) {
      const [a, b] = [pts[k], pts[k + 1]];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.1));
      for (let j = 0; j <= steps && !bad; j++) {
        const t = j / steps;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
        const where = `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
        if (hitsTown(p, R_LEG)) problems.push(`${name}: blocked at ${where}`);
        else if (hitsGate(p, R_LEG)) problems.push(`${name}: a gate's wood is in the way at ${where}`);
        else if (world.foliageAt(p) > 0) problems.push(`${name}: through leaves or a wire at ${where}`);
        else continue;
        bad = true;
      }
    }
    // arrive from the front: the last stretch heads through the gate
    const g = gates[leg.to];
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len > 0.5 && ((b.x - a.x) * g.nx + (b.z - a.z) * g.nz) / len < 0.5) problems.push(`${name}: arrives from the side or behind`);
  }

  // the traffic still fits through (or past) every gate
  if (route) {
    for (let s = 0; s < route.n; s++) {
      const x = route.x[s];
      const z = route.z[s];
      const near = gates.some((g) => Math.hypot(x - g.x, z - g.z) < g.w / 2 + 8);
      if (!near) continue;
      const cx = Math.cos(route.yaw[s]);
      const sx = -Math.sin(route.yaw[s]);
      for (const off of [-1, 0, 1]) {
        for (const up of [0.5, 1.3, 2.2]) {
          const p = { x: x + cx * off, y: route.y[s] + up, z: z + sx * off };
          if (hitsGate(p, 0.35)) {
            problems.push(`traffic: a gate is in the cars' way at (${x.toFixed(1)}, ${z.toFixed(1)})`);
            s = route.n;
            break;
          }
        }
        if (s >= route.n) break;
      }
    }
  }
  return problems;
}
