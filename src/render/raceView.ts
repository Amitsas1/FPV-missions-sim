import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BANNER_DROP, type Gate, GATE_CLOTH, GATE_PAINT, WOOD } from '../game/track';

/** The next gate glows this colour (red-orange once it has been missed); the one after, white. */
const NEXT = 0xffd23a;
const MISSED = 0xff5a2a;
const AFTER = 0xffffff;
/** The dotted line to the next gate. */
const LINE = { colour: 0xffd23a, spacing: 1.2, max: 140, from: 2.2, reach: 160, drop: 0.6, rise: 6 };

type V = { x: number; y: number; z: number };

/**
 * Draws a race: the gates (painted wood and festival cloth, two draw calls
 * for all of them), a glowing outline in the next gate and a fainter one in
 * the gate after, the dotted line from the quad to the next gate, and the
 * best-lap ghost.
 */
export class RaceView {
  readonly group = new THREE.Group();
  private readonly outlines: THREE.BufferGeometry[];
  private readonly next: THREE.Mesh;
  private readonly after: THREE.Mesh;
  private readonly nextMat: THREE.MeshBasicNodeMaterial;
  private readonly dots: THREE.InstancedMesh;
  readonly ghost: THREE.Group;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private time = 0;

  constructor(
    private readonly gates: Gate[],
    /** Height of the floor under each gate's posts (see trackCheck.gateFloor). */
    floors: ((across: number) => number)[],
  ) {
    const wood: THREE.BufferGeometry[] = [];
    const cloth: THREE.BufferGeometry[] = [];
    gates.forEach((g, i) => buildGate(g, floors[i], wood, cloth));
    const woodMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 });
    const clothMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    const woodMesh = new THREE.Mesh(mergeGeometries(wood), woodMat);
    woodMesh.castShadow = true;
    woodMesh.receiveShadow = true;
    const clothMesh = new THREE.Mesh(mergeGeometries(cloth), clothMat);
    clothMesh.castShadow = true;
    this.group.add(woodMesh, clothMesh);
    for (const g of [...wood, ...cloth]) g.dispose();

    // the glowing outline inside each gate's opening
    this.outlines = gates.map(outline);
    this.nextMat = new THREE.MeshBasicNodeMaterial({ color: NEXT, transparent: true, depthWrite: false });
    this.nextMat.toneMapped = false;
    const afterMat = new THREE.MeshBasicNodeMaterial({ color: AFTER, transparent: true, opacity: 0.35, depthWrite: false });
    afterMat.toneMapped = false;
    this.next = new THREE.Mesh(this.outlines[0], this.nextMat);
    this.after = new THREE.Mesh(this.outlines[1 % gates.length], afterMat);
    this.next.frustumCulled = this.after.frustumCulled = false;
    this.group.add(this.next, this.after);

    // the dotted line: small glowing balls, sized so they look the same size near and far
    const dotMat = new THREE.MeshBasicNodeMaterial({ color: LINE.colour, transparent: true, opacity: 0.85, depthWrite: false });
    dotMat.toneMapped = false;
    this.dots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), dotMat, LINE.max);
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    this.group.add(this.dots);

    this.ghost = ghostMesh();
    this.ghost.visible = false;
    this.group.add(this.ghost);
  }

  /** Light up the next gate (and the one after); `missed`: it was flown past. */
  setNext(index: number | null, missed: boolean): void {
    this.next.visible = index !== null;
    this.after.visible = index !== null && this.gates.length > 1;
    if (index === null) return;
    this.next.geometry = this.outlines[index];
    this.after.geometry = this.outlines[(index + 1) % this.gates.length];
    this.nextMat.color.setHex(missed ? MISSED : NEXT);
  }

  /** Pulse the highlight. */
  update(dt: number): void {
    this.time += dt;
    this.nextMat.opacity = 0.7 + 0.3 * Math.sin(this.time * 6);
  }

  /**
   * The dotted line from the quad at `p` to the next gate, along the
   * track's line (round corners, up stairs), or nothing for null.
   * `path` is the leg into the next gate, from the gate before.
   */
  setLine(p: V | null, gate: Gate | null, path: V[], camera: THREE.Vector3): void {
    if (!p || !gate) {
      this.dots.count = 0;
      return;
    }
    const pts = linePoints(p, gate, path);
    // seen from the quad, a line that starts at the quad is end-on: one dot
    // behind the crosshair. So it runs a little below the flying line, like a
    // runway's centre line, and rises into the middle of the gate at the end.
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
        this.dots.setMatrixAt(n++, this.m);
      }
      carry = d - len;
      done += len;
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
  }

  setLineVisible(visible: boolean): void {
    this.dots.visible = visible;
  }

  /** Put the ghost at a pose (null hides it). */
  setGhost(pose: { p: V; q: { x: number; y: number; z: number; w: number } } | null): void {
    this.ghost.visible = pose !== null;
    if (!pose) return;
    this.ghost.position.set(pose.p.x, pose.p.y, pose.p.z);
    this.ghost.quaternion.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    for (const g of this.outlines) g.dispose();
  }
}

/**
 * Where the line to the next gate runs: from the quad onto the track's line
 * a little ahead of the nearest point on it, then along it into the gate.
 * Past the gate (you missed it), round to its front first.
 */
export function linePoints(p: V, gate: Gate, path: V[]): V[] {
  const front = (d: number): V => {
    const [x, y, z] = gate.point(0, 0, -d);
    return { x, y, z };
  };
  const centre = { x: gate.x, y: gate.y, z: gate.z };
  const along = gate.along(p);
  const across = (p.x - gate.x) * gate.ax + (p.z - gate.z) * gate.az;
  if (along > -0.5 && along < 12 && Math.abs(across) < gate.w / 2 + 10) {
    // behind the gate or level with it: come round to the front
    const [sx, , sz] = gate.point(0, 0, 0);
    const side = (p.x - sx) * gate.ax + (p.z - sz) * gate.az >= 0 ? 1 : -1;
    const [ox, oy, oz] = gate.point(side * (gate.w / 2 + 1.5), 0, Math.min(along, 6));
    const out = along > 0.5 ? [{ x: ox, y: oy, z: oz }] : [];
    return [p, ...out, front(3), centre];
  }
  const line = [...path, centre];
  // the nearest point on the line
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
  return [p, centre];
}

// ------------------------------------------------------------------ geometry

/** The gate's frame: x across (right), y up from the opening's centre, z back towards where you come from. */
function gateMatrix(g: Gate): THREE.Matrix4 {
  return new THREE.Matrix4()
    .makeBasis(new THREE.Vector3(g.ax, 0, g.az), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-g.nx, 0, -g.nz))
    .setPosition(g.x, g.y, g.z);
}

function coloured(geo: THREE.BufferGeometry, hex: number, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.applyMatrix4(m);
  return g;
}

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

/** Part of a ring in the gate's plane, centred `cy` up, from angle a0 to a1 (0 = right, anticlockwise). */
function arc(r: number, tube: number, cy: number, a0: number, a1: number, segs: number): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, 6, segs, a1 - a0);
  g.rotateZ(a0);
  g.translate(0, cy, 0);
  return g;
}

function buildGate(g: Gate, floor: (across: number) => number, wood: THREE.BufferGeometry[], cloth: THREE.BufferGeometry[]): void {
  const m = gateMatrix(g);
  const paint = GATE_PAINT[g.paint % GATE_PAINT.length];
  const cl = GATE_CLOTH[g.paint % GATE_CLOTH.length];
  const stripe = 0xf4efe2;
  const hw = g.w / 2;
  const hh = g.h / 2;
  const t = WOOD;
  const W = (geo: THREE.BufferGeometry, hex = paint) => wood.push(coloured(geo, hex, m));
  const C = (geo: THREE.BufferGeometry, hex = cl) => cloth.push(coloured(geo, hex, m));
  const foot = (across: number) => (g.def.hang ? 0 : floor(across) - g.y);
  const post = (across: number, top: number, size = t) => {
    const bottom = foot(across);
    if (top > bottom) W(box(across - size / 2, bottom, -size / 2, across + size / 2, top, size / 2));
  };
  /** A small triangular pennant hanging below a point. */
  const pennant = (x: number, y: number, hex: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([x - 0.12, y, 0, x + 0.12, y, 0, x, y - 0.26, 0], 3));
    geo.computeVertexNormals();
    C(geo, hex);
  };
  /** A rope as a thin box from a to b (in the gate's frame). */
  const rope = (a: number[], b: number[]) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const geo = new THREE.BoxGeometry(0.02, len, 0.02);
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    geo.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    W(geo, 0xcdbb94);
  };
  const bunting = (x0: number, x1: number, y: number) => {
    rope([x0, y, 0], [x1, y, 0]);
    const n = Math.max(2, Math.round((x1 - x0) / 0.4));
    for (let i = 1; i < n; i++) pennant(x0 + ((x1 - x0) * i) / n, y - 0.02, GATE_CLOTH[(g.paint + i) % GATE_CLOTH.length]);
  };

  switch (g.style) {
    case 'hoop': {
      W(arc(hw + t / 2, t / 2, 0, 0, Math.PI * 2, 40));
      if (g.def.hang) rope([0, hw + t, 0], [0, hw + 4, 0]);
      else post(0, -hw - t / 2);
      // ribbons tied on either side
      for (const s of [-1, 1]) {
        const x = s * (hw + t / 2) * Math.cos(0.5);
        const y = -(hw + t / 2) * Math.sin(0.5);
        C(box(x - 0.04, y - 0.7, -0.01, x + 0.04, y, 0.01));
      }
      // a cloth wrapped round the top
      C(arc(hw + t / 2, t / 2 + 0.02, 0, Math.PI / 2 - 0.25, Math.PI / 2 + 0.25, 6));
      break;
    }
    case 'arch': {
      const spring = hh - hw;
      post(-hw - t / 2, spring);
      post(hw + t / 2, spring);
      W(arc(hw + t / 2, t / 2, spring, 0, Math.PI, 24));
      // cloth wound round the posts, like at a village feast
      for (const s of [-1, 1]) for (let y = foot(s * (hw + t / 2)) + 0.4; y < spring - 0.2; y += 0.5) C(box(s * (hw + t / 2) - t / 2 - 0.015, y, -t / 2 - 0.015, s * (hw + t / 2) + t / 2 + 0.015, y + 0.18, t / 2 + 0.015));
      bunting(-hw - t / 2, hw + t / 2, spring);
      break;
    }
    case 'banner': {
      const top = hh + 0.25;
      post(-hw - 0.045, top, 0.09);
      post(hw + 0.045, top, 0.09);
      rope([-hw - 0.045, top - 0.05, 0], [hw + 0.045, top - 0.05, 0]);
      C(box(-hw, hh, -0.015, hw, hh + BANNER_DROP, 0.015));
      C(box(-hw + 0.02, hh + BANNER_DROP * 0.42, -0.02, hw - 0.02, hh + BANNER_DROP * 0.58, 0.02), stripe);
      for (let x = -hw + 0.25; x < hw - 0.1; x += 0.5) pennant(x, hh, GATE_CLOTH[(g.paint + 2) % GATE_CLOTH.length]);
      break;
    }
    default: {
      post(-hw - t / 2, hh + t);
      post(hw + t / 2, hh + t);
      W(box(-hw - t, hh, -t / 2, hw + t, hh + t, t / 2));
      // a festival cloth along the top of the beam, with a pale stripe
      const ch = Math.min(0.5, g.h * 0.18);
      C(box(-hw - t, hh + t, -0.02, hw + t, hh + t + ch, 0.02));
      C(box(-hw - t + 0.02, hh + t + ch * 0.4, -0.03, hw + t - 0.02, hh + t + ch * 0.6, 0.03), stripe);
      bunting(-hw, hw, hh - 0.01);
    }
  }
}

/** A glowing line just inside the opening's edge. */
function outline(g: Gate): THREE.BufferGeometry {
  const hw = g.w / 2;
  const hh = g.h / 2;
  // thicker on big gates so it reads from far away
  const k = Math.min(0.12, Math.max(0.05, Math.min(g.w, g.h) * 0.018));
  const parts: THREE.BufferGeometry[] = [];
  if (g.style === 'hoop') {
    parts.push(arc(hw - k, k, 0, 0, Math.PI * 2, 48));
  } else if (g.style === 'arch') {
    const spring = hh - hw;
    parts.push(box(-hw + k, -hh, -k, -hw + 3 * k, spring, k), box(hw - 3 * k, -hh, -k, hw - k, spring, k));
    parts.push(arc(hw - 2 * k, k, spring, 0, Math.PI, 24), box(-hw + k, -hh, -k, hw - k, -hh + 2 * k, k));
  } else {
    parts.push(box(-hw + k, -hh, -k, -hw + 3 * k, hh, k), box(hw - 3 * k, -hh, -k, hw - k, hh, k));
    parts.push(box(-hw + k, hh - 2 * k, -k, hw - k, hh, k), box(-hw + k, -hh, -k, hw - k, -hh + 2 * k, k));
  }
  const flat = parts.map((p) => {
    const q = p.index ? p.toNonIndexed() : p;
    q.deleteAttribute('uv');
    return q;
  });
  const geo = mergeGeometries(flat);
  geo.applyMatrix4(gateMatrix(g));
  return geo;
}

/** The best-lap ghost: a see-through quad in a faint glow, easy to spot in the distance. */
function ghostMesh(): THREE.Group {
  const group = new THREE.Group();
  const parts = [box(-0.03, 0, -0.07, 0.03, 0.04, 0.07)];
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const arm = box(-0.009, 0, -0.115, 0.009, 0.008, 0.115);
    arm.rotateY(a);
    parts.push(arm);
  }
  const d = 0.08;
  for (const [x, z] of [[d, -d], [d, d], [-d, d], [-d, -d]]) {
    const disc = new THREE.CylinderGeometry(0.064, 0.064, 0.006, 16);
    disc.translate(x, 0.028, z);
    parts.push(disc);
  }
  const flat = parts.map((p) => {
    const q = p.index ? p.toNonIndexed() : p;
    q.deleteAttribute('uv');
    return q;
  });
  const mat = new THREE.MeshBasicNodeMaterial({ color: 0x2ec4ff, transparent: true, opacity: 0.85, depthWrite: false });
  mat.toneMapped = false;
  group.add(new THREE.Mesh(mergeGeometries(flat), mat));
  const glowMat = new THREE.MeshBasicNodeMaterial({ color: 0x2ec4ff, transparent: true, opacity: 0.22, depthWrite: false });
  glowMat.toneMapped = false;
  group.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 2), glowMat));
  group.traverse((o) => (o.frustumCulled = false));
  return group;
}
