// (the tests run in Node; the game has no Node types)
// @ts-expect-error
import { readFileSync } from 'node:fs';
// @ts-expect-error
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { type BufferGeometry, type InstancedMesh, Matrix4, type Object3D, Vector3 } from 'three/webgpu';
import { CAR_KINDS, SHAPES } from '../world/town/cars';
import { DELIVERY_SIZE } from '../world/town/deliveries';
import { MOPED_SIZE } from '../world/town/moped';
import { townWorld } from '../world/town/townWorld';
import { Traffic, villageRoute } from '../world/town/traffic';
import { Fleet } from './fleet';
import { type Models, readModels } from './models';
import { Scooters } from './trafficView';

const file = (name: string): Models => {
  const b = inflateSync(readFileSync(`public/models/${name}.bin`));
  return readModels(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
const first = file('models');
const close = file('models-close');
const all: Models = new Map([...first, ...close]);

const get = (name: string): BufferGeometry => {
  const g = all.get(name);
  if (!g) throw new Error(`no model ${name}`);
  g.computeBoundingBox();
  return g;
};
const triangles = (name: string): number => get(name).index!.count / 3;
/** How many copies are drawn of the meshes in a group. */
const drawn = (o: Object3D): number => {
  let n = 0;
  o.traverse((m) => (n += (m as InstancedMesh).isInstancedMesh ? (m as InstancedMesh).count : 0));
  return n;
};

describe('vehicle and drone models', () => {
  it('has sound geometry in every model', () => {
    expect(all.size).toBeGreaterThan(50);
    for (const [name, g] of all) {
      const n = g.getAttribute('position').count;
      for (const a of ['normal', 'tint', 'finish', 'mark']) expect(g.getAttribute(a).count, `${name} ${a}`).toBe(n);
      expect(Array.from(g.getAttribute('position').array).every(Number.isFinite), name).toBe(true);
      const way = g.getAttribute('normal');
      for (let i = 0; i < n; i += 7) expect(Math.hypot(way.getX(i), way.getY(i), way.getZ(i)), name).toBeCloseTo(1, 3);
      expect(Math.max(...g.index!.array), name).toBeLessThan(n);
    }
  });

  it('draws the cars as big as their solid boxes, at every level of detail', () => {
    for (const kind of CAR_KINDS) {
      const { L, W } = SHAPES[kind];
      for (const level of ['close', 'near', 'mid', 'far']) {
        const b = get(`${kind} ${level}`).boundingBox!;
        const size = b.getSize(new Vector3());
        expect(Math.abs(size.z - L), `${kind} ${level} length`).toBeLessThan(0.2);
        // (the mirrors stand out)
        expect(size.x, `${kind} ${level} width`).toBeGreaterThan(W - 0.12);
        expect(size.x, `${kind} ${level} width`).toBeLessThan(W + 0.43);
        expect(b.min.y).toBeGreaterThan(-0.03);
      }
    }
  });

  it('draws the scooter, the delivery drone and the quad inside their solid sizes', () => {
    for (const level of ['close', 'near', 'mid']) {
      const bike = get(`scooter ${level}`).boundingBox!;
      expect(bike.max.y).toBeLessThan(MOPED_SIZE[2] + 0.03);
      expect(bike.max.z - bike.min.z).toBeLessThan(MOPED_SIZE[0] + 0.05);
      const drone = get(`delivery ${level}`).boundingBox!;
      expect(Math.max(drone.max.x, drone.max.z, -drone.min.x, -drone.min.z)).toBeLessThan(DELIVERY_SIZE.half);
      expect(drone.max.y).toBeLessThan(DELIVERY_SIZE.top + 0.01);
      const quad = get(`quad ${level}`).boundingBox!;
      expect(Math.max(quad.max.x, -quad.min.x, -quad.min.z)).toBeLessThan(0.11);
    }
    for (const level of ['near', 'mid']) {
      const box = get(`parcel ${level}`).boundingBox!;
      expect(box.max.x).toBeLessThan(DELIVERY_SIZE.parcelHalf + 0.01);
      expect(box.min.y).toBeCloseTo(DELIVERY_SIZE.parcelBottom, 1);
    }
  });

  it('gets cheaper with distance', () => {
    const limits: [string, number][] = [['close', 26000], ['near', 15000], ['mid', 3000], ['far', 1000]];
    for (const [level, limit] of limits) for (const kind of [...CAR_KINDS, 'scooter']) expect(triangles(`${kind} ${level}`), `${kind} ${level}`).toBeLessThan(limit);
    for (const name of ['quad mid', 'delivery mid']) expect(triangles(name), name).toBeLessThan(2500);
  });
});

describe('street vehicles', () => {
  it('draws every car once, with four wheels, at every distance', () => {
    const { pieces, land } = townWorld();
    const traffic = new Traffic(villageRoute());
    const moving = traffic.vehicles.filter((v) => v.spec.kind !== 'moped');
    const parked = pieces.reduce((n, p) => n + (p.built.cars?.length ?? 0), 0);
    expect(parked + moving.length).toBeGreaterThan(40);
    for (const low of [false, true]) {
      const fleet = new Fleet(pieces, traffic, land, low, low ? first : all);
      // from very far: one simple model each, its wheels built in
      fleet.update(new Vector3(3000, 1000, 3000), 1);
      expect(drawn(fleet.group)).toBe(parked + moving.length);
      // beside a moving car: its body, glass, driver and four wheels too
      const { x, y, z } = moving[0];
      fleet.update(new Vector3(x, y + 1, z + 4), 2);
      expect(drawn(fleet.group)).toBeGreaterThan(parked + moving.length + 5);
      // nothing is drawn at a broken place
      const m = new Matrix4();
      fleet.group.traverse((o) => {
        const mesh = o as InstancedMesh;
        for (let i = 0; mesh.isInstancedMesh && i < mesh.count; i++) {
          mesh.getMatrixAt(i, m);
          expect(m.elements.every(Number.isFinite)).toBe(true);
        }
      });
    }
  });

  it('keeps the scooters on their wheels, leaning no further than their solid boxes', () => {
    const { land } = townWorld();
    const traffic = new Traffic(villageRoute());
    const scooters = new Scooters(traffic, land, false, all);
    const camera = new Vector3();
    const m = new Matrix4();
    const up = new Vector3();
    for (let i = 1; i < 600; i++) {
      traffic.step(1 / 30);
      scooters.update(camera, i / 30);
    }
    let n = 0;
    (scooters.group.children[0] as Object3D).traverse((o) => {
      const mesh = o as InstancedMesh;
      for (let i = 0; mesh.isInstancedMesh && i < mesh.count; i++, n++) {
        mesh.getMatrixAt(i, m);
        expect(up.setFromMatrixColumn(m, 1).y).toBeGreaterThan(0.95);
      }
    });
    expect(n).toBeGreaterThanOrEqual(traffic.vehicles.filter((v) => v.spec.moped).length);
  });

  it('keeps solid extensions and wall posts out of road shoulders', () => {
    const { courts, land } = townWorld();
    expect(courts.filter((c) => c.kind === 'shed').length).toBeGreaterThan(20);
    expect(courts.filter((c) => c.kind === 'wall').length).toBeGreaterThan(50);
    for (const { place, built } of courts) for (const { b } of built.parts) {
      for (const u of [b.min.x, b.max.x]) for (const v of [b.min.z, b.max.z]) {
        const x = place.x + u * Math.cos(place.yaw) + v * Math.sin(place.yaw);
        const z = place.z + v * Math.cos(place.yaw) - u * Math.sin(place.yaw);
        expect(land.roadGap(x, z)).toBeGreaterThan(0.15);
      }
    }
  });
});
