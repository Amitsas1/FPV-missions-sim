import * as THREE from 'three/webgpu';
import { inMarket, Produce, relief, streetProps } from './marketFront';
import { describe, expect, it } from 'vitest';
import { createVillage } from '../world/town/layout';
import { district } from '../world/town/houses';
import { roadGeometry } from './landscape';

describe('Village demo', () => {
  const { layout } = createVillage();

  it('keeps enterable buildings clear and includes all three districts', () => {
    const regions = new Set(layout.buildings.map(district));
    expect(regions).toEqual(new Set(['market', 'homes', 'farm', null]));
    for (const b of layout.buildings.filter(b => b.kind !== 'block')) expect(district(b)).toBeNull();
  });

  it('does not bridge roads or run off the end of the widened road vertex rows', () => {
    const g = roadGeometry(layout.roads);
    const segments = layout.roads.reduce((n, road) => n + road.points.length - 1, 0);
    expect(g.index!.count).toBe(segments * 6 * 6);
    expect(g.getAttribute('position').count).toBe((segments + layout.roads.length) * 7);
    expect(g.index!.array.every(n => n < g.getAttribute('position').count)).toBe(true);
  });
});

describe('Market Street detail', () => {
  it('extends shoulder stones beyond the market while keeping the road clear', () => {
    const { layout, land } = createVillage();
    const props = streetProps(layout.buildings, land);
    expect(inMarket(-100, -180)).toBe(true);
    expect(inMarket(100, 20)).toBe(true);
    expect(inMarket(0, 20.01)).toBe(false);
    const rocks = props.filter(p=>p.kind==='rock');
      expect(rocks.filter(p=>inMarket(p.x,p.z)).length).toBeGreaterThan(10);
      expect(rocks.filter(p=>!inMarket(p.x,p.z)).length).toBeGreaterThan(10);
    for (const p of props) {
      expect(land.roadGap(p.x,p.z)).toBeGreaterThan(0);
      expect(p.size.every(n => n > 0)).toBe(true);
      if (p.kind === 'rock') {
          expect(Math.hypot(p.x,p.z)).toBeLessThanOrEqual(328);
          expect(land.roadGap(p.x,p.z)).toBeGreaterThanOrEqual(p.size[0]*0.65);
        }
    }
  });

  it('keeps mirrored panels in their atlas cell and recesses the windows', () => {
    for (let tile = 0; tile < 10; tile++) for (const flip of [true, false]) {
      const depths = new Set<number>();
      relief(tile, flip, 6, points => {
        for (const [x,h,d] of points) {
          // (the band over a floor's joint stands 1.2% higher: still inside the cell's margin)
          expect(x >= 0 && x <= 1 && h >= 0 && h <= 1.0121).toBe(true);
          depths.add(d);
        }
      }, [true, true]);
      expect(depths.has(0.104) && depths.has(0.165)).toBe(true);
    }
  });

  it('culls individual fruit once the drone leaves the market', () => {
    const fruit = new Produce();
    fruit.update(new THREE.Vector3(3, 5, -39));
    expect(fruit.mesh.count).toBeGreaterThan(100);
    fruit.update(new THREE.Vector3(0, 95, -39));
    expect(fruit.mesh.count).toBe(0);
  });
});
