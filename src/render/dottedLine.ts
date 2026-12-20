import * as THREE from 'three/webgpu';

type V = { x: number; y: number; z: number };

/** The dotted guide line (to the next gate, or a hint to a balloon). */
const LINE = { colour: 0xffd23a, spacing: 1.2, max: 140, from: 2.2, reach: 160, drop: 0.6, rise: 6 };

/**
 * A line of small glowing balls along a path, sized so they look the same
 * size near and far. Seen from the quad, a line that starts at the quad is
 * end-on (one dot behind the crosshair), so it runs a little below the path,
 * like a runway's centre line, and rises into the end of it over the last metres.
 */
export class DottedLine {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(colour = LINE.colour, throughWalls = false) {
    const mat = new THREE.MeshBasicNodeMaterial({ color: colour, transparent: true, opacity: 0.85, depthWrite: false });
    mat.toneMapped = false;
    // a hint can show through walls: you need to know which way, even if a house is in the way
    if (throughWalls) mat.depthTest = false;
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat, LINE.max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    if (throughWalls) this.mesh.renderOrder = 10;
  }

  /** Draw the dots along pts (from the quad to the end), or none for null. */
  set(pts: V[] | null, camera: THREE.Vector3): void {
    if (!pts || pts.length < 2) {
      this.mesh.count = 0;
      return;
    }
    let total = 0;
    for (let i = 0; i + 1 < pts.length; i++) total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y, pts[i + 1].z - pts[i].z);
    let n = 0;
    let done = 0;
    let carry = LINE.from;
    for (let i = 0; i + 1 < pts.length && n < LINE.max; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      let d = carry;
      for (; d < len && n < LINE.max; d += LINE.spacing) {
        const t = d / len;
        const left = total - done - d;
        const drop = LINE.drop * Math.min(1, left / LINE.rise);
        this.v.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - drop, a.z + (b.z - a.z) * t);
        const dist = this.v.distanceTo(camera);
        if (dist > LINE.reach) break;
        const r = 0.05 + dist * 0.0065;
        this.m.compose(this.v, this.q, this.s.set(r, r, r));
        this.mesh.setMatrixAt(n++, this.m);
      }
      carry = d - len;
      done += len;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * From the quad at p onto a path: join it a few metres ahead of the nearest
 * point on it, then follow it to its end.
 */
export function followLine(p: V, line: V[]): V[] {
  const end = line[line.length - 1];
  let best = Infinity;
  let bi = 0;
  let bt = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const l2 = dx * dx + dy * dy + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2));
    const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y, a.z + dz * t - p.z);
    if (d < best) {
      best = d;
      bi = i;
      bt = t;
    }
  }
  // join it a few metres ahead of there
  let ahead = Math.min(6, 2 + best * 0.5);
  let i = bi;
  let t = bt;
  for (; i + 1 < line.length; i++, t = 0) {
    const a = line[i];
    const b = line[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const left = len * (1 - t);
    if (left >= ahead) {
      const tt = t + ahead / len;
      return [p, { x: a.x + (b.x - a.x) * tt, y: a.y + (b.y - a.y) * tt, z: a.z + (b.z - a.z) * tt }, ...line.slice(i + 1)];
    }
    ahead -= left;
  }
  return [p, end];
}
