import * as THREE from 'three/webgpu';
import type { TownPiece } from '../world/town/buildingGen';
import type { Built } from '../world/town/built';
import { roomsKey, spotsOf } from '../world/town/rooms';
import LIGHT from '../world/town/roomsLight.json';
import { townRooms } from '../world/town/townRooms';
import { placePoint } from '../world/town/place';
import { LIGHT_TOP, RoomSheet, paneMaterial, pixels, roomGeometry, roomMaterial } from './roomLook';

/** The small things in the rooms are drawn only this near the camera, metres (High, Low). */
const FITTINGS = { high: 48, low: 30 };

/**
 * The insides of the houses you can fly into: two meshes each, the rooms
 * themselves (always drawn, as they show through the windows) and the
 * small things in them (only from near). All share one material.
 */
export class RoomsView {
  readonly group = new THREE.Group();
  private readonly fittings: { mesh: THREE.Mesh; x: number; y: number; z: number }[] = [];
  private readonly range: number;
  /** The light the 3D models in each house stand in (from above, and at the front), once it has loaded; none if it is out of date. */
  readonly lit: Promise<Map<Built, [THREE.Color, THREE.Color][]>>;

  constructor(pieces: readonly TownPiece[], low: boolean) {
    this.range = low ? FITTINGS.low : FITTINGS.high;
    const { houses, atlas } = townRooms(pieces);
    const sheet = new RoomSheet(low ? 256 : 512);
    const light = new THREE.Texture();
    light.flipY = false;
    light.generateMipmaps = false;
    light.minFilter = light.magFilter = THREE.LinearFilter;
    const material = roomMaterial(sheet.map, light, low);
    const fresh = LIGHT.key === roomsKey(houses.map((h) => h.mesh));
    if (!fresh) console.warn('The light in the houses is out of date: run tools/houses/export.mjs and bake.py.');
    this.group.add(shades(pieces), glazing(houses));
    this.lit = Promise.all([sheet.load(), pixels('textures/rooms-light.webp'), pixels('textures/rooms-spots.webp')])
      .then(([, lit, glims]) => {
        light.image = lightCanvas(lit, atlas.width, atlas.height);
        light.needsUpdate = true;
        const stood = new Map<Built, [THREE.Color, THREE.Color][]>();
        let first = 0;
        let chart = 0;
        for (const [i, h] of houses.entries()) {
          const { spots, of } = spotsOf(h.mesh);
          const all = h.mesh.faces.map((face, k) => ({ face, spots: of[k] }));
          for (const layer of ['shell', 'fit'] as const) {
            const faces = all.filter((q) => q.face.layer === layer);
            if (!faces.length) continue;
            const mesh = new THREE.Mesh(roomGeometry(h.mesh, faces, atlas, i, fresh ? glims : null, first, fresh ? LIGHT.gains.slice(chart, chart + h.mesh.charts.length) : null), material);
            mesh.position.set(h.place.x, h.place.y, h.place.z);
            mesh.rotation.y = h.place.yaw;
            mesh.receiveShadow = true;
            mesh.castShadow = layer === 'fit' && !low;
            this.group.add(mesh);
            if (layer === 'fit') this.fittings.push({ mesh, x: h.place.x, y: h.place.y + 2, z: h.place.z });
          }
          if (fresh) {
            const read = (i: number): THREE.Color => {
              const at = (first + spots.length - h.mesh.stands.length + i) * 4;
              const [r, g, b] = [0, 1, 2].map((k) => (glims[at + k] / 255) ** 2 * LIGHT_TOP);
              return new THREE.Color(r, g, b);
            };
            stood.set(h.built, h.mesh.stands.flatMap((_, i) => (i % 2 ? [] : [[read(i), read(i + 1)] as [THREE.Color, THREE.Color]])));
          }
          first += spots.length;
          chart += h.mesh.charts.length;
        }
        return stood;
      })
      .catch((err) => {
        console.warn('The rooms did not load.', err);
        return new Map<Built, [THREE.Color, THREE.Color][]>();
      });
  }

  update(camera: THREE.Vector3): void {
    for (const f of this.fittings) f.mesh.visible = Math.hypot(camera.x - f.x, camera.y - f.y, camera.z - f.z) < this.range;
  }
}

/** All the window panes of these houses, in one mesh. */
function glazing(houses: ReturnType<typeof townRooms>['houses']): THREE.Mesh {
  const at: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (const { mesh, place } of houses) {
    const o = placePoint(place, 0, 0, 0);
    for (const { points, out } of mesh.panes) {
      const n = at.length / 3;
      const d = placePoint(place, out[0], 0, out[1]);
      for (const p of points) {
        at.push(...placePoint(place, p[0], p[1], p[2]));
        normal.push(d[0] - o[0], 0, d[2] - o[2]);
      }
      for (let i = 1; i + 1 < points.length; i++) index.push(n, n + i, n + i + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  const m = new THREE.Mesh(g, paneMaterial());
  m.renderOrder = 2;
  return m;
}

/**
 * The walls and floors of these houses as thick as they are, seen by the sun
 * alone: their two faces are drawn apart, and light would creep in at the corners.
 */
function shades(pieces: readonly TownPiece[]): THREE.Mesh {
  const at: number[] = [];
  const index: number[] = [];
  for (const { built, place } of pieces) {
    for (const { b, shade } of built.parts) {
      if (!shade) continue;
      const n = at.length / 3;
      for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) for (const x of [b.min.x, b.max.x]) at.push(...placePoint(place, x, y, z));
      for (const q of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) index.push(n + q[0], n + q[1], n + q[2], n + q[0], n + q[2], n + q[3]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  return mesh;
}

function lightCanvas(data: Uint8ClampedArray, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  if (data.length === width * height * 4) (canvas.getContext('2d') as CanvasRenderingContext2D).putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return canvas;
}
