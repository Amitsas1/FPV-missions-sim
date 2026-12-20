import { HUNT, type SpotDef } from '../../game/balloons';
import type { AABB, CollisionWorld, Contact } from '../collision';
import { isInside } from '../zones';
import type { Route } from './traffic';

type P = { x: number; y: number; z: number };

/** Room round an outdoor balloon: its size, Hard's drift, the bob, and a margin to fly in. */
export const OUTSIDE_ROOM = HUNT.radius.easy + HUNT.bob + 0.6;
/** Room round an indoor balloon (they don't drift). */
export const INSIDE_ROOM = HUNT.radius.hard + HUNT.bob + 0.1;

/**
 * Problems with the balloon spots in this town (an empty list if they are good):
 *  - room round each balloon and its string, out of the leaves and wires
 *  - outdoor spots outdoors, clear of the traffic; indoor spots inside
 *  - the way in to an indoor spot starts outside and is clear for a quad
 *  - spots not on top of each other
 */
export function checkSpots(spots: SpotDef[], world: CollisionWorld, zones: AABB[], route?: Route): string[] {
  const problems: string[] = [];
  const out: Contact[] = [];
  const hits = (p: P, r: number): boolean => world.sphereContacts(p, r, out, false) > 0;
  const leafy = (p: P, r: number): boolean => {
    for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]) {
      if (world.foliageAt({ x: p.x + dx * r, y: p.y + dy * r, z: p.z + dz * r }) > 0) return true;
    }
    return false;
  };
  spots.forEach((s, i) => {
    const name = `spot ${i + 1} (${s.name ?? ''} ${s.x}, ${s.y}, ${s.z})`;
    const room = s.inside ? INSIDE_ROOM : OUTSIDE_ROOM;
    const string = s.inside ? HUNT.string.inside : HUNT.string.outside;
    if (hits(s, room)) problems.push(`${name}: not enough room`);
    if (leafy(s, room)) problems.push(`${name}: in leaves or a wire`);
    if (hits({ x: s.x, y: s.y - string, z: s.z }, 0.05)) problems.push(`${name}: its string hangs into something`);
    if (isInside(zones, s) !== !!s.inside) problems.push(`${name}: ${s.inside ? 'should be inside' : 'should be outside'}`);
    if (!s.inside && route) {
      for (let k = 0; k < route.n; k++) {
        if (Math.hypot(route.x[k] - s.x, route.z[k] - s.z) < 4 && s.y < route.y[k] + 5) {
          problems.push(`${name}: over the traffic`);
          break;
        }
      }
    }
    if (s.inside) {
      const way = [...(s.via ?? []).map(([x, y, z]) => ({ x, y, z })), s];
      if (way.length < 2) problems.push(`${name}: no way in`);
      else if (isInside(zones, way[0])) problems.push(`${name}: the way in starts inside`);
      for (let k = 0; k + 1 < way.length; k++) {
        const [a, b] = [way[k], way[k + 1]];
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.1));
        for (let j = 0; j <= n; j++) {
          const p = { x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n, z: a.z + ((b.z - a.z) * j) / n };
          if (hits(p, 0.3) || world.foliageAt(p) > 0) {
            problems.push(`${name}: the way in is blocked at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`);
            k = way.length;
            break;
          }
        }
      }
    }
    for (let j = 0; j < i; j++) {
      const q = spots[j];
      if (Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z) < 5) problems.push(`${name}: on top of spot ${j + 1}`);
    }
  });
  return problems;
}
