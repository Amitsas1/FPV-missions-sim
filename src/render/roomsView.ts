import * as THREE from 'three/webgpu';
import type { TownPiece } from '../world/town/buildingGen';
import type { Built } from '../world/town/built';
import { type Layer, roomsKey, spotIds } from '../world/town/rooms';
import LIGHT from '../world/town/roomsLight.json';
import { townRooms } from '../world/town/townRooms';
import { placePoint } from '../world/town/place';
import { SHADE_LAYER } from './villageShadow';
import { FOOT_BLUR, LIGHT_TOP, RoomSheet, footMaterial, lightUp, paneMaterial, pixels, roomGeometry, roomMaterial } from './roomLook';

/**
 * How near the camera each part of a house is drawn, metres (High, Low). The
 * rooms show through the windows from anywhere, and the railings and doors on
 * the outside from as far as you can tell them apart.
 */
const SEEN: Record<Layer, { high: number; low: number }> = {
  shell: { high: Infinity, low: Infinity },
  front: { high: 280, low: 200 },
  fit: { high: 120, low: 60 },
};
/** They throw live shadows only this near, metres: a chair's is lost in its room beyond, and so is the soft dark at its feet. */
const SHADED: Record<Layer, number> = { shell: 0, front: 60, fit: 25 };
/** Once drawn, a part stays this much further, so hovering at the limit does not make it blink, metres. */
const LINGER = 2;

/** The light the 3D models in a house stand in: from above, and at the front. */
type Stood = Map<Built, [THREE.Color, THREE.Color][]>;
type Houses = ReturnType<typeof townRooms>['houses'];

/**
 * The insides of the houses you can fly into: a mesh for each part of each
 * house (see Layer), all in one material, and one mesh for all their glass.
 *
 * They are built from the plans alone, one house after the other, so whatever
 * happens to a download there is never a hole where a house should be: its
 * pictures and its light go on when they come.
 */
export class RoomsView {
  readonly group = new THREE.Group();
  private readonly feet: THREE.Mesh;
  /** The plain walls and floors that keep the sun out of the rooms. */
  readonly shades: THREE.Mesh;
  private readonly parts: { mesh: THREE.Mesh; x: number; y: number; z: number; range: number; shaded: number }[] = [];
  /** The light the 3D models in each house stand in, once it has loaded; none if it is out of date. */
  readonly lit: Promise<Stood>;
  /** The rooms are there, with their pictures and their light (or it is certain that some will not come). */
  readonly ready: Promise<unknown>;

  /** (Uses the rooms up: `pieces` can be drawn once only. See build.) */
  constructor(pieces: readonly TownPiece[], private readonly low: boolean) {
    const { houses, atlas } = townRooms(pieces);
    const sheet = new RoomSheet(low ? 256 : 512);
    // (black until the light comes: see roomGeometry)
    const canvas = document.createElement('canvas');
    canvas.width = atlas.width;
    canvas.height = atlas.height;
    const picture = canvas.getContext('2d') as CanvasRenderingContext2D;
    picture.fillRect(0, 0, atlas.width, atlas.height);
    const light = new THREE.CanvasTexture(canvas);
    light.flipY = false;
    light.generateMipmaps = false;
    light.minFilter = light.magFilter = THREE.LinearFilter;
    this.feet = footmarks(houses);
    this.shades = shades(pieces);
    this.group.add(this.shades, glazing(houses), this.feet);

    const fresh = LIGHT.key === roomsKey(houses.map((h) => h.mesh));
    // (named after the rooms they belong to: a browser never pairs these with the light of older ones it has kept)
    const come = fresh ? Promise.all(['light', 'spots'].map((n) => pixels(`textures/rooms-${n}.webp?v=${LIGHT.key}`))) : Promise.resolve(null);
    come.catch(() => null); // (dealt with below, once the houses stand)
    const built = this.build(houses, atlas, roomMaterial(sheet.map, light, low));
    this.lit = built.then(async ({ spots, charts, stands }) => {
      const got = await come.catch((err: unknown) => {
        console.warn('The light in the houses did not load: they stay in plain light.', err);
        return undefined;
      });
      const stood: Stood = new Map();
      if (got === undefined) return stood;
      // the light is laid out by counting: one spot more or less, and all of it would lie on the wrong things
      if (!got || spots !== LIGHT.spots || charts !== LIGHT.gains.length || got[1].length < spots * 4 || got[0].length !== atlas.width * atlas.height * 4) {
        console.warn('The light in the houses is out of date: run tools/houses/export.mjs and bake.py.');
        return stood;
      }
      const [lit, glims] = got;
      picture.putImageData(new ImageData(new Uint8ClampedArray(lit), atlas.width, atlas.height), 0, 0);
      light.needsUpdate = true;
      for (const { mesh } of this.parts) lightUp(mesh.geometry, glims, LIGHT.gains);
      const read = (spot: number): THREE.Color => {
        const [r, g, b] = [0, 1, 2].map((k) => (glims[spot * 4 + k] / 255) ** 2 * LIGHT_TOP);
        return new THREE.Color(r, g, b);
      };
      for (const { of, first, count } of stands) stood.set(of, Array.from({ length: count / 2 }, (_, i) => [read(first + i * 2), read(first + i * 2 + 1)]));
      return stood;
    });
    this.ready = Promise.all([sheet.load(), this.lit]);
  }

  /** Builds the houses' meshes, one house at a time: the page keeps answering in between. Tells how much light they want, and where that of their 3D models is. */
  private async build(houses: Houses, atlas: ReturnType<typeof townRooms>['atlas'], material: THREE.Material): Promise<{ spots: number; charts: number; stands: { of: Built; first: number; count: number }[] }> {
    const first = { spots: 0, charts: 0 };
    const stands: { of: Built; first: number; count: number }[] = [];
    for (const [i, { mesh: rooms, place, built }] of houses.entries()) {
      await new Promise((r) => setTimeout(r));
      const { count, of } = spotIds(rooms);
      const all = rooms.faces.map((face, k) => ({ face, spots: of[k] }));
      for (const layer of Object.keys(SEEN) as Layer[]) {
        const faces = all.filter((q) => q.face.layer === layer);
        if (!faces.length) continue;
        const mesh = new THREE.Mesh(roomGeometry(faces, atlas, i, first), material);
        mesh.position.set(place.x, place.y, place.z);
        mesh.rotation.y = place.yaw;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.parts.push({ mesh, x: place.x, y: place.y + 2, z: place.z, range: SEEN[layer][this.low ? 'low' : 'high'], shaded: this.low ? 0 : SHADED[layer] });
      }
      stands.push({ of: built, first: first.spots + count - rooms.stands.length, count: rooms.stands.length });
      first.spots += count;
      first.charts += rooms.charts.length;
      // (nothing reads the faces again, and those of all the houses take 180 MB)
      rooms.faces.length = 0;
    }
    return { ...first, stands };
  }

  update(camera: THREE.Vector3): void {
    this.feet.visible = false;
    for (const f of this.parts) {
      const away = Math.hypot(camera.x - f.x, camera.y - f.y, camera.z - f.z);
      f.mesh.visible = away < f.range + (f.mesh.visible ? LINGER : 0);
      f.mesh.castShadow = away < f.shaded;
      if (away < SHADED.fit) this.feet.visible = true;
    }
  }
}

/** The soft dark round everything that stands on a floor, for all the houses in one mesh. */
function footmarks(houses: Houses): THREE.Mesh {
  const at: number[] = [];
  const print: number[] = [];
  const index: number[] = [];
  for (const { mesh, place } of houses) {
    for (const [x0, x1, z0, z1, y, round] of mesh.feet) {
      const n = at.length / 3;
      const [w, d] = [(x1 - x0) / 2, (z1 - z0) / 2];
      for (const [i, j] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
        const [x, z] = [i * (w + FOOT_BLUR), j * (d + FOOT_BLUR)];
        // (just over the thickness of a rug, as many of them stand on one)
        at.push(...placePoint(place, (x0 + x1) / 2 + x, y + 0.015, (z0 + z1) / 2 + z));
        print.push(x, z, round ? -w : w, d);
      }
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('print', new THREE.Float32BufferAttribute(print, 4));
  g.setIndex(index);
  const m = new THREE.Mesh(g, footMaterial());
  m.renderOrder = 1;
  return m;
}

/** All the window panes of these houses, in one mesh. */
function glazing(houses: Houses): THREE.Mesh {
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
      // (one leaf of a pair is the other in a mirror: its corners go round the other way, and seen from its back glass mirrors the whole sky)
      const [p, q, r] = [0, 1, 2].map((i) => at.slice(3 * (n + i), 3 * (n + i) + 3));
      const [e, h] = [q, r].map((v) => [v[0] - p[0], v[1] - p[1], v[2] - p[2]]);
      const same = (e[1] * h[2] - e[2] * h[1]) * (d[0] - o[0]) + (e[0] * h[1] - e[1] * h[0]) * (d[2] - o[2]) > 0;
      for (let i = 1; i + 1 < points.length; i++) index.push(n, same ? n + i : n + i + 1, same ? n + i + 1 : n + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  const m = new THREE.Mesh(g, paneMaterial());
  // (glass in the shade must not show the sun)
  m.receiveShadow = true;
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
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
  mesh.layers.set(SHADE_LAYER);
  mesh.castShadow = true;
  return mesh;
}
