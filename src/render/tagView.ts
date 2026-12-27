import * as THREE from 'three/webgpu';
import type { Drone } from '../game/drone';
import { type RingPose, TAG, type Tagger } from '../game/ringTag';
import { Quads } from './droneMesh';
import type { Look } from './models';

/** The player's colour first, then one for each bot. */
export const TAG_COLOURS = [0xff9e2c, 0x35c9ff, 0xff4fa3, 0x7be05a, 0xb98bff, 0xffe14a, 0x22e0c4, 0xff5a4a];

/** Pass the ring: the ring's colour while nobody has it. */
export const FREE_RING = 0xffffff;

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
 * Ring tag drawn: the bots' quads and everyone's ring
 * (one instanced torus), bright when it can be scored, dim when dark.
 */
export class TagView {
  readonly group = new THREE.Group();
  private readonly quads: Quads;
  private readonly looks: Look[];
  private time = 0;
  private readonly rings: THREE.InstancedMesh;

  constructor(private readonly bots: number, low = false) {
    this.quads = new Quads(Math.max(1, bots), low);
    this.looks = Array.from({ length: bots }, (_, k) => ({ paint: new THREE.Color(TAG_COLOURS[k + 1]), age: 0.1, plate: k }));
    this.group.add(this.quads.group);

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
    this.drawQuads(drones, alpha, eye);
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
    this.drawQuads(drones, alpha, eye);
    this.drawRing(0, ring, colour, live, mine, eye);
    this.rings.count = 1;
    this.ringsChanged();
  }

  /** The bots between their last two physics steps (`alpha` 0..1). */
  private drawQuads(drones: Drone[], alpha: number, eye: THREE.Vector3): void {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - this.time);
    this.time = now;
    this.quads.start();
    for (let k = 0; k < this.bots; k++) {
      const d = drones[k];
      const s = d.state;
      const pp = d.prevP;
      _p.set(pp.x + (s.p.x - pp.x) * alpha, pp.y + (s.p.y - pp.y) * alpha, pp.z + (s.p.z - pp.z) * alpha);
      _q0.set(d.prevQ.x, d.prevQ.y, d.prevQ.z, d.prevQ.w);
      _q.set(s.q.x, s.q.y, s.q.z, s.q.w);
      _q.slerpQuaternions(_q0, _q, alpha);
      _m.compose(_p, _q, _s);
      this.quads.add(k, _m, this.looks[k], s.motor, _p.distanceTo(eye), dt);
    }
    this.quads.done();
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
    this.rings.geometry.dispose();
    (this.rings.material as THREE.Material).dispose();
    this.quads.dispose();
    this.rings.dispose();
  }
}
