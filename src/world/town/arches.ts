import { box } from '../collision';
import { type Built, addPoly } from './built';
import type { Axis } from './meshData';

/**
 * Round-topped openings in a wall that runs along axis `s`, with its
 * thickness along axis `d` (from d0 to d1), in a building's own coordinates.
 * The wall itself gets a plain rectangular hole; these fill its top corners.
 */
export interface ArchWall {
  s: Axis;
  d: Axis;
  d0: number;
  d1: number;
}

/** The point s along the wall, y up, d through it. */
function at(w: ArchWall, s: number, y: number, d: number): number[] {
  const p = [0, y, 0];
  p[w.s] = s;
  p[w.d] = d;
  return p;
}

/** The direction (s, y, d) as a world-axis vector. */
function dir(w: ArchWall, s: number, y: number, d: number): number[] {
  return at(w, s, y, d);
}

/** Points round the top half of the arch, from the left spring to the right. */
function arc(r: number, steps: number): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = Math.PI - (Math.PI * i) / steps;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
}

/** How many layers of collision boxes follow each curved corner of an arch. */
export const ARCH_LAYERS = 5;

/**
 * Fills the top corners of the rectangular hole s0..s1 (top at `top`) so it
 * becomes a round arch springing from top − half its width: both faces of
 * the wall, the curved underside, and collision boxes that follow the curve
 * (each layer's inner edge is where the curve is half-way up the layer).
 */
export function archHead(out: Built, w: ArchWall, s0: number, s1: number, top: number, colour: number, steps = 8, /** Draws only the wall's face on this side: -1 at d0, 1 at d1 (the rooms draw the rest). */ only?: -1 | 1): void {
  const r = (s1 - s0) / 2;
  const sc = (s0 + s1) / 2;
  const spring = top - r;
  const pts = arc(r, steps);
  const half = steps / 2;
  for (const [corner, from, to] of [
    [s0, 0, half],
    [s1, half, steps],
  ] as const) {
    for (const [d, sign] of [
      [w.d0, -1],
      [w.d1, 1],
    ] as const) {
      if (only && only !== sign) continue;
      // the wall face between the corner and the curve, as a fan from the corner
      for (let i = from; i < to; i++) {
        const [a0, b0] = pts[i];
        const [a1, b1] = pts[i + 1];
        addPoly(out, [at(w, corner, top, d), at(w, sc + a0, spring + b0, d), at(w, sc + a1, spring + b1, d)], dir(w, 0, 0, sign), colour);
      }
    }
    // the curved underside, facing in towards the arch's centre
    for (let i = from; !only && i < to; i++) {
      const [a0, b0] = pts[i];
      const [a1, b1] = pts[i + 1];
      const ma = (a0 + a1) / 2;
      const mb = (b0 + b1) / 2;
      addPoly(
        out,
        [at(w, sc + a0, spring + b0, w.d0), at(w, sc + a1, spring + b1, w.d0), at(w, sc + a1, spring + b1, w.d1), at(w, sc + a0, spring + b0, w.d1)],
        dir(w, -ma, -mb, 0),
        colour,
      );
    }
  }
  archSolids(out, w, s0, s1, top, colour);
}

/** What is solid of the corners over an arch: layers of boxes. */
export function archSolids(out: Built, w: ArchWall, s0: number, s1: number, top: number, colour: number): void {
  const r = (s1 - s0) / 2;
  const sc = (s0 + s1) / 2;
  const spring = top - r;
  for (let k = 0; k < ARCH_LAYERS; k++) {
    const y0 = spring + (r * k) / ARCH_LAYERS;
    const y1 = spring + (r * (k + 1)) / ARCH_LAYERS;
    const ym = (y0 + y1) / 2 - spring;
    const hw = Math.sqrt(Math.max(0, r * r - ym * ym));
    for (const [a, b] of [
      [s0, sc - hw],
      [sc + hw, s1],
    ]) {
      const lo = at(w, a, y0, w.d0);
      const hi = at(w, b, y1, w.d1);
      out.parts.push({ b: box(lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]), colour, solid: true, drawn: false });
    }
  }
}

/** Coloured glass, as seen from inside (it glows with the sun behind it). */
export const STAINED_GLASS = [0x1f3f8f, 0x9a2722, 0xc48a2a, 0x2f6e3c, 0x55306f, 0x24707e] as const;
/** The same glass seen from outside: dark, with only a hint of its colour. */
export const STAINED_OUTSIDE = [0x2a3550, 0x4a2a28, 0x4d3f28, 0x2b3d2e, 0x392f45, 0x283d42] as const;
/** The lead between the panes. */
export const LEAD = 0x2a2826;

/**
 * A round-topped window of coloured glass filling the hole s0..s1, y0..top
 * (the arch head is added separately): small panes in lead, a fan of panes
 * in the arch, glowing on the inside face. `inside` is the sign of d that
 * points into the building. Solid: you cannot fly through it.
 */
export function stainedGlass(out: Built, w: ArchWall, s0: number, s1: number, y0: number, top: number, inside: 1 | -1, pick: () => number): void {
  const r = (s1 - s0) / 2;
  const sc = (s0 + s1) / 2;
  const spring = top - r;
  const mid = (w.d0 + w.d1) / 2;
  const lo = at(w, s0, y0, mid - 0.03);
  const hi = at(w, s1, top, mid + 0.03);
  out.parts.push({ b: box(Math.min(lo[0], hi[0]), lo[1], Math.min(lo[2], hi[2]), Math.max(lo[0], hi[0]), hi[1], Math.max(lo[2], hi[2])), colour: LEAD, solid: true, drawn: false });

  const outline = [at(w, s0, y0, 0), at(w, s1, y0, 0), ...arc(r, 8).reverse().map(([a, b]) => at(w, sc + a, spring + b, 0))];
  // the same pattern on both faces
  const seed = pick();
  // both faces: a dark lead backing, and panes in front of it
  for (const sign of [1, -1] as const) {
    const d = mid + sign * 0.01;
    const pd = mid + sign * 0.014;
    const glow = sign === inside;
    const colours = glow ? STAINED_GLASS : STAINED_OUTSIDE;
    const facing = dir(w, 0, 0, sign);
    const on = (p: number[], dd: number): number[] => {
      const q = [...p];
      q[w.d] = dd;
      return q;
    };
    addPoly(out, outline.map((p) => on(p, d)), facing, LEAD);
    // panes below the arch: a grid, each pane inset to leave a lead line
    const cols = Math.max(2, Math.round((s1 - s0) / 0.32));
    const rows = Math.max(2, Math.round((spring - y0) / 0.42));
    const pw = (s1 - s0) / cols;
    const ph = (spring - y0) / rows;
    const e = 0.025;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        // a pattern that is the same on both faces, mirrored about the middle
        // (the glowing inside panes go in the main mesh, which has the glass material)
        const m = Math.min(i, cols - 1 - i);
        // (blue 0, red 1, amber 2, green 3, purple 4, teal 5): a red and amber border, mostly blue inside, a few jewels
        const k = m === 0 ? (j % 2 ? 1 : 2) : (j + m) % 4 === 0 ? (seed > 0.5 ? 3 : 4) : j % 3 === 0 ? 5 : 0;
        const c = colours[k];
        const a = s0 + i * pw + e;
        const b = s0 + (i + 1) * pw - e;
        const ya = y0 + j * ph + e;
        const yb = y0 + (j + 1) * ph - e;
        addPoly(out, [at(w, a, ya, pd), at(w, b, ya, pd), at(w, b, yb, pd), at(w, a, yb, pd)], facing, c, !glow);
      }
    }
    // the arch head: a fan of panes round a small round centre
    const fan = arc(r - e * 2, 6);
    for (let i = 0; i < 6; i++) {
      const [a0, b0] = fan[i];
      const [a1, b1] = fan[i + 1];
      const k = 0.16 / r;
      const c = colours[i === 0 || i === 5 ? 1 : i === 1 || i === 4 ? 0 : 2];
      addPoly(
        out,
        [at(w, sc + a0 * k, spring + e + b0 * k, pd), at(w, sc + a0, spring + e + b0 * 0.98, pd), at(w, sc + a1, spring + e + b1 * 0.98, pd), at(w, sc + a1 * k, spring + e + b1 * k, pd)],
        facing,
        c,
        !glow,
      );
    }
  }
}
