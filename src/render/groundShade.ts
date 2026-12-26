import * as THREE from 'three/webgpu';
import type { Terrain } from '../world/terrain';

/**
 * Height of the ground as it is drawn: asphalt lies 6 cm and the square's
 * paving 3 cm above the land (landscape.ts, townLook.ts), thinning out at the edges.
 */
export function drawnGround(land: Terrain, x: number, z: number): number {
  const ramp = THREE.MathUtils.smoothstep;
  const road = 0.06 - 0.02 * ramp(land.roadGap(x, z), 0, 0.5) - 0.04 * ramp(land.roadGap(x, z), 0.5, 1.4);
  const square = 1 - ramp(Math.max(Math.abs(x), Math.abs(z)), 23.6, 25);
  return land.surface(x, z) + road + (0.03 - road) * square;
}

/** Corners across and along a patch. */
const [NX, NZ] = [11, 17];
/** How far a patch reaches past the middle, in widths and lengths. */
const [RX, RZ] = [0.66, 0.54];

/** Something that stands on the ground: where (its matrix), and its width and length, metres. */
export interface Standing {
  at: THREE.Matrix4;
  width: number;
  length: number;
  /** Where the tyres touch: from the middle, how far aside and at which z. */
  tyres?: { x: number; z: readonly number[] };
}

/**
 * The soft shade under vehicles, darkest between the wheels: one mesh whose
 * patches lie on the ground, bumps and all.
 */
export class GroundShade {
  readonly mesh: THREE.Mesh;
  private readonly place: THREE.BufferAttribute;
  private readonly p = new THREE.Vector3();

  constructor(private readonly things: Standing[], private readonly land: Terrain, strength = 0.8) {
    const count = things.length * NX * NZ;
    const colour = new Float32Array(count * 4);
    const index: number[] = [];
    things.forEach(({ width, length, tyres }, c) => {
      for (let i = 0; i < NX; i++) {
        for (let j = 0; j < NZ; j++) {
          const at = (c * NX + i) * NZ + j;
          const [u, v] = [(2 * i) / (NX - 1) - 1, (2 * j) / (NZ - 1) - 1];
          const dark = Math.max(0, 1 - Math.abs(u) ** 3) * Math.max(0, 1 - Math.abs(v) ** 6);
          // almost black where a tyre stands
          const touch = (tyres?.z ?? []).reduce((most, z) => Math.max(most, Math.exp(-(((Math.abs(u) * width * RX - tyres!.x) / 0.2) ** 2) - ((v * length * RZ - z) / 0.3) ** 2)), 0);
          colour.set([0.012, 0.011, 0.012, Math.max(strength * dark, 0.93 * touch)], at * 4);
          if (i < NX - 1 && j < NZ - 1) index.push(at, at + 1, at + NZ, at + NZ, at + 1, at + NZ + 1);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    this.place = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    g.setAttribute('position', this.place);
    g.setAttribute('color', new THREE.BufferAttribute(colour, 4));
    g.setIndex(index);
    const material = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    things.forEach((_, c) => this.lay(c));
  }

  /** Lays one patch on the ground where its owner stands now. */
  lay(c: number): void {
    const { at, width, length } = this.things[c];
    const { p, place } = this;
    for (let i = 0; i < NX; i++) {
      for (let j = 0; j < NZ; j++) {
        p.set(((2 * i) / (NX - 1) - 1) * width * RX, 0.015, ((2 * j) / (NZ - 1) - 1) * length * RZ).applyMatrix4(at);
        // on the road's own bumps, but not down off a garage deck
        const ground = drawnGround(this.land, p.x, p.z);
        if (Math.abs(ground - p.y) < 0.3) p.y = ground + 0.012;
        place.setXYZ((c * NX + i) * NZ + j, p.x, p.y, p.z);
      }
    }
    place.needsUpdate = true;
  }
}
