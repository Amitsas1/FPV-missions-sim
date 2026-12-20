import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Balloon, HUNT } from '../game/balloons';
import { DottedLine } from './dottedLine';

/** Party colours, one per balloon. */
export const BALLOON_COLOURS = [0xff2b3a, 0xffcf1f, 0x1f7bff, 0x2fd34a, 0xff4fb4, 0xff8a1f, 0x9b4dff, 0x1fd6e0, 0xffffff, 0xe0ff3a];

const ROPE = 8; // points on each string
const SHREDS = 14; // bits of rubber when one pops
const SHRED_LIFE = 0.9;
const STRING_FALLS = 1.6; // s a popped balloon's string takes to fall and vanish

/** A balloon of radius 1: a little taller than wide, narrower at the bottom, and a knot. */
function balloonGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI;
    const y = -Math.cos(a);
    const narrow = 0.8 + 0.2 * ((1 + y) / 2);
    pts.push(new THREE.Vector2(Math.max(1e-3, Math.sin(a) * narrow), y * 1.12));
  }
  const body = new THREE.LatheGeometry(pts, 20);
  const knot = new THREE.CylinderGeometry(0.03, 0.11, 0.14, 8);
  knot.translate(0, -1.17, 0);
  const parts = [body, knot].map((g) => {
    const q = g.index ? g.toNonIndexed() : g;
    q.deleteAttribute('uv');
    q.computeVertexNormals();
    return q;
  });
  return mergeGeometries(parts);
}

/** A string: points from the knot down, moved like a light rope (Verlet). */
class Rope {
  readonly p: THREE.Vector3[] = [];
  readonly old: THREE.Vector3[] = [];
  loose = false;
  fallen = 0;

  constructor(
    top: THREE.Vector3,
    readonly length: number,
  ) {
    for (let i = 0; i < ROPE; i++) {
      const v = top.clone();
      v.y -= (i / (ROPE - 1)) * length;
      this.p.push(v);
      this.old.push(v.clone());
    }
  }

  step(dt: number, top: THREE.Vector3 | null, t: number): void {
    const seg = this.length / (ROPE - 1);
    const g = this.loose ? 9.8 : 2.5; // a held string mostly hangs; a loose one falls
    for (let i = 0; i < ROPE; i++) {
      const p = this.p[i];
      const o = this.old[i];
      const vx = (p.x - o.x) * 0.96;
      const vy = (p.y - o.y) * 0.96;
      const vz = (p.z - o.z) * 0.96;
      o.copy(p);
      // a breath of wind so the strings never hang dead still
      p.x += vx + Math.sin(t * 1.7 + i) * 0.02 * dt;
      p.y += vy - g * dt * dt;
      p.z += vz + Math.cos(t * 1.3 + i) * 0.02 * dt;
    }
    for (let k = 0; k < 4; k++) {
      if (top) this.p[0].copy(top);
      for (let i = 0; i + 1 < ROPE; i++) {
        const a = this.p[i];
        const b = this.p[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const f = (d - seg) / d;
        const wa = i === 0 && top ? 0 : 0.5;
        const wb = 1 - wa;
        a.x += dx * f * wa;
        a.y += dy * f * wa;
        a.z += dz * f * wa;
        b.x -= dx * f * wb;
        b.y -= dy * f * wb;
        b.z -= dz * f * wb;
      }
    }
  }
}

type Shred = { p: THREE.Vector3; v: THREE.Vector3; spin: THREE.Vector3; r: THREE.Euler; life: number; size: number; colour: number };

/**
 * Draws a balloon hunt: the balloons (one draw call), their strings (one),
 * the bits when one pops, a short flash, and the hint's dotted line.
 */
export class BalloonView {
  readonly group = new THREE.Group();
  /** The hint's dotted line (shows through walls). */
  readonly line = new DottedLine(0xffd23a, true);
  private readonly mesh: THREE.InstancedMesh;
  private readonly strings: THREE.LineSegments;
  private readonly ropes: Rope[];
  private readonly shredMesh: THREE.InstancedMesh;
  private readonly shreds: Shred[] = [];
  private readonly flash: THREE.Mesh;
  private readonly flashMat: THREE.MeshBasicNodeMaterial;
  private flashT = 1;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  private readonly c = new THREE.Color();
  private time = 0;

  constructor(private readonly balloons: Balloon[]) {
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.25, metalness: 0 });
    this.mesh = new THREE.InstancedMesh(balloonGeometry(), mat, balloons.length);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    balloons.forEach((_, i) => this.mesh.setColorAt(i, this.c.setHex(BALLOON_COLOURS[i % BALLOON_COLOURS.length])));
    this.ropes = balloons.map((b) => new Rope(this.knot(b, new THREE.Vector3()), b.spot.inside ? HUNT.string.inside : HUNT.string.outside));

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(balloons.length * (ROPE - 1) * 2 * 3), 3));
    this.strings = new THREE.LineSegments(geo, new THREE.LineBasicNodeMaterial({ color: 0xf2f2f2 }));
    this.strings.frustumCulled = false;

    const shredGeo = new THREE.PlaneGeometry(1, 0.7);
    const shredMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, side: THREE.DoubleSide });
    this.shredMesh = new THREE.InstancedMesh(shredGeo, shredMat, SHREDS * 4);
    this.shredMesh.count = 0;
    this.shredMesh.frustumCulled = false;
    for (let i = 0; i < SHREDS * 4; i++) this.shredMesh.setColorAt(i, this.c.setHex(0xffffff));

    this.flashMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    this.flashMat.toneMapped = false;
    this.flash = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), this.flashMat);
    this.flash.visible = false;

    this.group.add(this.mesh, this.strings, this.shredMesh, this.flash, this.line.mesh);
    this.update(0);
  }

  /** Where a balloon's string is tied (under its knot). */
  private knot(b: Balloon, out: THREE.Vector3): THREE.Vector3 {
    return out.set(b.x, b.y - b.radius * 1.24, b.z);
  }

  /** A balloon popped: hide it, burst it into bits, let its string fall. */
  pop(i: number): void {
    const b = this.balloons[i];
    const colour = BALLOON_COLOURS[i % BALLOON_COLOURS.length];
    this.ropes[i].loose = true;
    for (let k = 0; k < SHREDS; k++) {
      // out in all directions, a little up
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize();
      const shred: Shred = {
        p: new THREE.Vector3(b.x, b.y, b.z).addScaledVector(dir, b.radius * 0.8),
        v: dir.multiplyScalar(2 + Math.random() * 3),
        spin: new THREE.Vector3(Math.random() * 20 - 10, Math.random() * 20 - 10, Math.random() * 20 - 10),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        life: SHRED_LIFE * (0.7 + Math.random() * 0.3),
        size: b.radius * (0.25 + Math.random() * 0.2),
        colour,
      };
      if (this.shreds.length >= SHREDS * 4) this.shreds.shift();
      this.shreds.push(shred);
    }
    this.shreds.forEach((sh, k) => this.shredMesh.setColorAt(k, this.c.setHex(sh.colour)));
    if (this.shredMesh.instanceColor) this.shredMesh.instanceColor.needsUpdate = true;
    this.flash.position.set(b.x, b.y, b.z);
    this.flash.userData.r = b.radius;
    this.flashT = 0;
  }

  /** Every frame: the balloons where they are now, strings, bits and the flash. */
  update(dt: number): void {
    this.time += dt;
    const step = Math.min(dt, 1 / 30);
    this.balloons.forEach((b, i) => {
      const rope = this.ropes[i];
      if (b.popped) {
        this.m.makeScale(0, 0, 0);
        if (rope.loose) rope.fallen += dt;
      } else {
        // a slow turn and a little lean, like a balloon on a string
        this.e.set(Math.sin(this.time * 0.9 + i) * 0.08, this.time * 0.3 + i, Math.cos(this.time * 0.7 + i) * 0.08);
        this.q.setFromEuler(this.e);
        this.m.compose(this.v.set(b.x, b.y, b.z), this.q, this.s.setScalar(b.radius));
      }
      this.mesh.setMatrixAt(i, this.m);
      if (step > 0 && rope.fallen < STRING_FALLS) rope.step(step, b.popped ? null : this.knot(b, this.v), this.time);
    });
    this.mesh.instanceMatrix.needsUpdate = true;

    // the strings
    const pos = this.strings.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    let k = 0;
    for (const rope of this.ropes) {
      const gone = rope.fallen >= STRING_FALLS;
      for (let i = 0; i + 1 < ROPE; i++) {
        for (const p of [rope.p[i], rope.p[i + 1]]) {
          arr[k++] = gone ? 0 : p.x;
          arr[k++] = gone ? -1e4 : p.y;
          arr[k++] = gone ? 0 : p.z;
        }
      }
    }
    pos.needsUpdate = true;

    // the bits of a popped balloon
    let n = 0;
    for (const sh of this.shreds) {
      sh.life -= dt;
      if (sh.life <= 0) {
        this.m.makeScale(0, 0, 0);
      } else {
        sh.v.y -= 6 * dt;
        sh.v.multiplyScalar(1 - 2.5 * dt);
        sh.p.addScaledVector(sh.v, dt);
        sh.r.x += sh.spin.x * dt;
        sh.r.y += sh.spin.y * dt;
        sh.r.z += sh.spin.z * dt;
        this.q.setFromEuler(sh.r);
        this.m.compose(sh.p, this.q, this.s.setScalar(sh.size * Math.min(1, sh.life / 0.3)));
      }
      this.shredMesh.setMatrixAt(n++, this.m);
    }
    this.shredMesh.count = n;
    this.shredMesh.instanceMatrix.needsUpdate = true;

    // the flash: a quick puff that grows and fades
    this.flashT += dt;
    const f = this.flashT / 0.15;
    this.flash.visible = f < 1;
    if (f < 1) {
      this.flash.scale.setScalar((this.flash.userData.r as number) * (1 + f * 1.5));
      this.flashMat.opacity = 0.5 * (1 - f);
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }
}
