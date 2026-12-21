import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { CAR_KINDS, SHAPES } from '../world/town/cars';
import { townWorld } from '../world/town/townWorld';
import { Traffic, villageRoute } from '../world/town/traffic';
import { Fleet } from './fleet';
import { bodyGeometry, wheelGeometry } from './vehicle';

describe('street vehicles', () => {
  it('keeps the detailed bodies within mirror clearance and the distant models inexpensive', () => {
    for (const kind of CAR_KINDS) {
      const s=SHAPES[kind];
      for (const close of [false,true]) {
        const g=bodyGeometry(kind,close);
        g.computeBoundingBox();
        const size=g.boundingBox!.getSize(new Vector3());
        expect(size.z).toBeCloseTo(s.L,1);
        expect(size.x).toBeLessThan(s.W+0.43);
        expect(g.getAttribute('tint').count).toBe(g.getAttribute('position').count);
        expect(g.index!.count/3).toBeLessThan(close?600:140);
        const n=g.getAttribute('normal');
        expect(Array.from(n.array).every(Number.isFinite)).toBe(true);
      }
    }
    for (const near of [false,true]) {
      const g=wheelGeometry(near);
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeCloseTo(-1);
      expect(g.boundingBox!.max.y).toBeCloseTo(1);
    }
  });

  it('keeps four wheels per car when the camera switches detail levels', () => {
    const {pieces,land}=townWorld();
    const traffic=new Traffic(villageRoute());
    const fleet=new Fleet(pieces,traffic,land,74);
    const count=pieces.reduce((n,p)=>n+(p.built.cars?.length??0),0)+traffic.vehicles.filter(v=>v.spec.kind!=='moped').length;
    expect(count).toBeGreaterThan(40);
    for (const camera of [new Vector3(),new Vector3(1000,1000,1000)]) {
      fleet.update(camera);
      // One body, four wheels and a contact shadow per car.
      const instances=fleet.group.children.reduce((n,mesh)=>n+('count' in mesh?Number(mesh.count):0),0);
      expect(instances).toBe(count*6);
    }
  });

  it('keeps solid extensions and wall posts out of road shoulders', () => {
    const {courts,land}=townWorld();
    expect(courts.filter(c=>c.kind==='shed').length).toBeGreaterThan(20);
    expect(courts.filter(c=>c.kind==='wall').length).toBeGreaterThan(50);
    for (const {place,built} of courts) for (const {b} of built.parts) {
      for (const u of [b.min.x,b.max.x]) for (const v of [b.min.z,b.max.z]) {
        const x=place.x+u*Math.cos(place.yaw)+v*Math.sin(place.yaw);
        const z=place.z+v*Math.cos(place.yaw)-u*Math.sin(place.yaw);
        expect(land.roadGap(x,z)).toBeGreaterThan(0.15);
      }
    }
  });
});
