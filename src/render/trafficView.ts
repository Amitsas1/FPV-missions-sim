import * as THREE from 'three/webgpu';
import { emptyBuilt } from '../world/town/built';
import { addCar } from '../world/town/cars';
import { type Look, MeshData } from '../world/town/meshData';
import { addMoped } from '../world/town/moped';
import type { Traffic } from '../world/town/traffic';

/**
 * Draws the traffic: every vehicle's triangles in one geometry (one draw
 * call per surface, like the town), built once in each vehicle's own frame
 * and moved to where the vehicles are every frame.
 */
export class TrafficView {
  readonly mesh: THREE.Mesh;
  private readonly local: Float32Array;
  private readonly localNormals: Float32Array;
  /** Which vehicle each vertex belongs to. */
  private readonly owner: Uint8Array;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;

  constructor(
    private readonly traffic: Traffic,
    materials: THREE.Material[],
    rgb: (hex: number) => [number, number, number],
    look: (hex: number) => Look,
  ) {
    // each vehicle on its own, its triangles sorted by surface
    const parts = traffic.vehicles.map(({ spec }) => {
      const built = emptyBuilt();
      if (spec.kind === 'moped') addMoped(built, spec.moped!, 0, 0, 0);
      else addCar(built, spec.kind, spec.paint, 0, 0, 0, 0, true);
      const data = new MeshData(rgb, look);
      for (const p of built.parts) if (p.drawn) data.box(p.b, p.colour);
      for (const q of built.polys) data.polygon(q.points, q.outward, q.colour);
      return data.grouped();
    });
    // then all of them together, surface by surface
    const surfaces = [...new Set(parts.flatMap((g) => g.groups.map((x) => x.surface)))].sort((a, b) => a - b);
    const verts = parts.reduce((n, g) => n + g.positions.length / 3, 0);
    this.local = new Float32Array(verts * 3);
    this.localNormals = new Float32Array(verts * 3);
    this.owner = new Uint8Array(verts);
    const colours = new Float32Array(verts * 3);
    const uvs = new Float32Array(verts * 2);
    const geometry = new THREE.BufferGeometry();
    let at = 0;
    for (const surface of surfaces) {
      const start = at;
      parts.forEach((g, vi) => {
        for (const group of g.groups) {
          if (group.surface !== surface) continue;
          for (let k = group.start; k < group.start + group.count; k++, at++) {
            for (let c = 0; c < 3; c++) {
              this.local[at * 3 + c] = g.positions[k * 3 + c];
              this.localNormals[at * 3 + c] = g.normals[k * 3 + c];
              colours[at * 3 + c] = g.colours[k * 3 + c];
            }
            uvs[at * 2] = g.uvs[k * 2];
            uvs[at * 2 + 1] = g.uvs[k * 2 + 1];
            this.owner[at] = vi;
          }
        }
      });
      geometry.addGroup(start, at - start, surface);
    }
    this.position = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.normal = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.normal.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', this.normal);
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.mesh = new THREE.Mesh(geometry, materials);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    // the vehicles go all over: never skip drawing them for being out of an old bounding box
    this.mesh.frustumCulled = false;
    this.update();
  }

  /** Move every vehicle's triangles to where it is now. */
  update(): void {
    const vs = this.traffic.vehicles;
    // per vehicle: its turn (yaw) and nose-up tilt (pitch), as a 3×3 matrix, and where it is
    const m = new Float64Array(vs.length * 12);
    vs.forEach((v, i) => {
      const cy = Math.cos(v.yaw);
      const sy = Math.sin(v.yaw);
      const cp = Math.cos(v.pitch);
      const sp = Math.sin(v.pitch);
      // pitch: own +z (the front) goes up; then yaw: world x = lx·cos + lz·sin, world z = −lx·sin + lz·cos
      // local (x, y, z) → tilted (x, y·cp + z·sp, −y·sp + z·cp) → turned
      const o = i * 12;
      m.set([cy, -sp * sy, cp * sy, 0, cp, sp, -sy, -sp * cy, cp * cy, v.x, v.y, v.z], o);
    });
    const pos = this.position.array as Float32Array;
    const nrm = this.normal.array as Float32Array;
    const L = this.local;
    const N = this.localNormals;
    for (let k = 0; k < this.owner.length; k++) {
      const o = this.owner[k] * 12;
      const j = k * 3;
      const x = L[j];
      const y = L[j + 1];
      const z = L[j + 2];
      pos[j] = m[o + 9] + m[o] * x + m[o + 1] * y + m[o + 2] * z;
      pos[j + 1] = m[o + 10] + m[o + 3] * x + m[o + 4] * y + m[o + 5] * z;
      pos[j + 2] = m[o + 11] + m[o + 6] * x + m[o + 7] * y + m[o + 8] * z;
      const nx = N[j];
      const ny = N[j + 1];
      const nz = N[j + 2];
      nrm[j] = m[o] * nx + m[o + 1] * ny + m[o + 2] * nz;
      nrm[j + 1] = m[o + 3] * nx + m[o + 4] * ny + m[o + 5] * nz;
      nrm[j + 2] = m[o + 6] * nx + m[o + 7] * ny + m[o + 8] * nz;
    }
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }
}
