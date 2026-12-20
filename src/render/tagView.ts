import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three/webgpu';
import type { Drone } from '../game/drone';
import { type RingPose, TAG, type Tagger } from '../game/ringTag';

/** The player's colour first, then one for each bot. */
export const TAG_COLOURS = [0xff9e2c, 0x35c9ff, 0xff4fa3, 0x7be05a, 0xb98bff, 0xffe14a, 0x22e0c4, 0xff5a4a];

/** Pass the ring: the ring's colour while nobody has it. */
export const FREE_RING = 0xffffff;

/** A bot quad as one shape: dark frame (vertex colour) and parts in its own colour (white, tinted per bot). */
function quadGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, c: number): THREE.BufferGeometry => {
    const g2 = g.index ? g.toNonIndexed() : g;
    const n = g2.getAttribute('position').count;
    const col = new Float32Array(n * 3).fill(c);
    g2.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g2.deleteAttribute('uv');
    return g2;
  };
  const dark = 0.12;
  const body = new THREE.BoxGeometry(0.07, 0.04, 0.14);
  body.translate(0, 0.02, 0);
  parts.push(paint(body, dark));
  // a coloured canopy on top, so you can tell them apart
  const top = new THREE.BoxGeometry(0.05, 0.025, 0.09);
  top.translate(0, 0.05, 0.01);
  parts.push(paint(top, 1));
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const arm = new THREE.BoxGeometry(0.018, 0.008, 0.24);
    arm.rotateY(angle);
    parts.push(paint(arm, dark));
  }
  const d = 0.08;
  for (const [x, z] of [[d, -d], [d, d], [-d, d], [-d, -d]]) {
    const prop = new THREE.CylinderGeometry(0.064, 0.064, 0.006, 16);
    prop.translate(x, 0.028, z);
    parts.push(paint(prop, 1));
  }
  return mergeGeometries(parts);
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q0 = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _zero = new THREE.Vector3(0, 0, 0);
const _z = new THREE.Vector3(0, 0, 1);
const _n = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * Ring tag drawn: the bots' quads (one instanced shape) and everyone's ring
 * (one instanced torus), bright when it can be scored, dim when dark.
 */
export class TagView {
  readonly group = new THREE.Group();
  private readonly quads: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;

  constructor(private readonly bots: number) {
    const quadMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 });
    this.quads = new THREE.InstancedMesh(quadGeometry(), quadMat, Math.max(1, bots));
    this.quads.castShadow = true;
    this.quads.frustumCulled = false;
    for (let k = 0; k < bots; k++) this.quads.setColorAt(k, _c.setHex(TAG_COLOURS[k + 1]));
    this.quads.count = bots;
    this.group.add(this.quads);

    const ringMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
    this.rings = new THREE.InstancedMesh(new THREE.TorusGeometry(TAG.radius, 0.045, 8, 48), ringMat, bots + 1);
    this.rings.frustumCulled = false;
    this.group.add(this.rings);
  }

  /**
   * Draw the bots between their last two physics steps (`alpha` 0..1) and
   * everyone's ring. Your own ring is left out while the camera is right by
   * it (the chase view sits just about where it trails).
   */
  update(drones: Drone[], players: Tagger[], live: (i: number) => boolean, alpha: number, eye: THREE.Vector3): void {
    this.drawQuads(drones, alpha);
    players.forEach((pl, i) => {
      const colour = TAG_COLOURS[i % TAG_COLOURS.length];
      this.drawRing(i, pl.trail.ring, colour, live(i), i === 0, eye);
    });
    this.rings.count = players.length;
    this.ringsChanged();
  }

  /**
   * Pass the ring: the bots and the one ring, in its holder's colour (white
   * while it floats), dim while it can't be taken. `mine`: you carry it
   * (it is left out while the camera is right by it).
   */
  updatePass(drones: Drone[], ring: RingPose, colour: number, live: boolean, mine: boolean, alpha: number, eye: THREE.Vector3): void {
    this.drawQuads(drones, alpha);
    this.drawRing(0, ring, colour, live, mine, eye);
    this.rings.count = 1;
    this.ringsChanged();
  }

  /** The bots between their last two physics steps (`alpha` 0..1). */
  private drawQuads(drones: Drone[], alpha: number): void {
    for (let k = 0; k < this.bots; k++) {
      const d = drones[k];
      const s = d.state;
      const pp = d.prevP;
      _p.set(pp.x + (s.p.x - pp.x) * alpha, pp.y + (s.p.y - pp.y) * alpha, pp.z + (s.p.z - pp.z) * alpha);
      _q0.set(d.prevQ.x, d.prevQ.y, d.prevQ.z, d.prevQ.w);
      _q.set(s.q.x, s.q.y, s.q.z, s.q.w);
      _q.slerpQuaternions(_q0, _q, alpha);
      _m.compose(_p, _q, _s);
      this.quads.setMatrixAt(k, _m);
    }
    this.quads.instanceMatrix.needsUpdate = true;
  }

  private drawRing(i: number, r: RingPose, colour: number, live: boolean, yours: boolean, eye: THREE.Vector3): void {
    _p.set(r.c.x, r.c.y, r.c.z);
    _n.set(r.n.x, r.n.y, r.n.z);
    _q.setFromUnitVectors(_z, _n);
    _m.compose(_p, _q, yours && _p.distanceTo(eye) < 4 ? _zero : _s);
    this.rings.setMatrixAt(i, _m);
    _c.setHex(colour);
    if (!live) _c.multiplyScalar(0.22);
    this.rings.setColorAt(i, _c);
  }

  private ringsChanged(): void {
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.quads.geometry.dispose();
    (this.quads.material as THREE.Material).dispose();
    this.rings.geometry.dispose();
    (this.rings.material as THREE.Material).dispose();
    this.quads.dispose();
    this.rings.dispose();
  }
}
