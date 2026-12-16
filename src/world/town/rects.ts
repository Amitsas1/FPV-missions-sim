/** A rectangle in a wall or slab's own 2D coordinates: s along it, t across (up for walls). */
export interface Rect {
  s0: number;
  s1: number;
  t0: number;
  t1: number;
}

/** Holes cut down to the part inside `outer`; holes that miss it are dropped. */
export function clipHoles(outer: Rect, holes: Rect[]): Rect[] {
  return holes
    .map((h) => ({
      s0: Math.max(outer.s0, h.s0),
      s1: Math.min(outer.s1, h.s1),
      t0: Math.max(outer.t0, h.t0),
      t1: Math.min(outer.t1, h.t1),
    }))
    .filter((h) => h.s1 > h.s0 && h.t1 > h.t0);
}

/**
 * A rectangle with holes cut out → a few solid rectangles covering the rest.
 * Splits into vertical strips at every hole edge, keeps what the holes do
 * not cover in each strip, then joins neighbouring strips that match.
 */
export function cutHoles(outer: Rect, holes: Rect[]): Rect[] {
  const inside = clipHoles(outer, holes);
  const cuts = [...new Set([outer.s0, outer.s1, ...inside.flatMap((h) => [h.s0, h.s1])])].sort((p, q) => p - q);

  const out: Rect[] = [];
  let open: Rect[] = []; // rectangles from the previous strip that can still grow sideways
  for (let i = 0; i + 1 < cuts.length; i++) {
    const s0 = cuts[i];
    const s1 = cuts[i + 1];
    // solid spans in this strip: the full height minus every hole covering the strip
    const covering = inside.filter((h) => h.s0 <= s0 && h.s1 >= s1).sort((p, q) => p.t0 - q.t0);
    const spans: [number, number][] = [];
    let t = outer.t0;
    for (const h of covering) {
      if (h.t0 > t) spans.push([t, h.t0]);
      t = Math.max(t, h.t1);
    }
    if (t < outer.t1) spans.push([t, outer.t1]);

    const next: Rect[] = [];
    for (const [t0, t1] of spans) {
      const grow = open.find((r) => r.t0 === t0 && r.t1 === t1 && r.s1 === s0);
      if (grow) {
        grow.s1 = s1;
        next.push(grow);
      } else {
        const r = { s0, s1, t0, t1 };
        out.push(r);
        next.push(r);
      }
    }
    open = next;
  }
  return out;
}
