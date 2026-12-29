interface V {
  x: number;
  y: number;
  z: number;
}

/** Further than this a point of the way is not looked for: the line goes to where the way in starts, m. */
const SIGHT = 25;

/**
 * The hint for a balloon indoors: from the quad at `p` onto the way in (`way`, from outside the
 * door to the balloon), and along it. It joins the way at the furthest point the quad could fly
 * straight to, so it never points through a wall or into the ground beside the door.
 * `clear`: is there nothing solid between two places? Not `seen`: no part of the way can be
 * reached like that, and the line starts at the way's beginning.
 */
export function hintWay<T extends V>(p: T, way: readonly T[], clear: (a: V, b: V) => boolean): { line: T[]; seen: boolean } {
  for (let i = way.length - 1; i >= 0; i--) {
    const q = way[i];
    if (Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < SIGHT && clear(p, q)) return { line: [p, ...way.slice(i)], seen: true };
  }
  return { line: [p, ...way], seen: false };
}
