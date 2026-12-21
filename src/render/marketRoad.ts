import * as THREE from 'three/webgpu';
import { houseRandom } from '../world/town/houses';
import type { RoadPath } from '../world/terrain';
import { createClutter } from '../world/town/clutter';

// One unique wear mask for the 200 m square. Shift the top edge to z=-180.
// White outside the square so the same material works on all the outlying lanes.
export function roadWear(roads: readonly RoadPath[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(c.width / 200, c.height / 200);
  ctx.translate(100, 180);
  ctx.beginPath();
  ctx.rect(-99, -179, 198, 198);
  ctx.clip();
  const rand = houseRandom('market-paving');
  function split(x: number, y: number, angle: number, steps: number, width: number) {
    ctx.lineWidth = width;
    ctx.strokeStyle = 'rgba(36,29,25,0.74)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let i = 0; i < steps; i++) {
      const a = angle + 1.65 * (rand() - 0.5);
      x += Math.cos(a) * 0.21;
      y += Math.sin(a) * 0.21;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (const road of roads) {
    const hw = road.halfWidth;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i];
      if (Math.abs(a.x) > 99 || Math.abs(a.z + 80) > 99) continue;
      ctx.save();
      ctx.translate(a.x, a.z);
      ctx.rotate(Math.atan2(b.z - a.z, b.x - a.x));
      const len = Math.hypot(b.z - a.z, b.x - a.x);
      for (const s of [-1, 1]) {
        const edge = s * hw;
        for (const width of [0.72, 0.32, 0.12]) {
          ctx.fillStyle = 'rgba(79,63,44,0.13)';
          ctx.fillRect(-0.03, edge - width / 2, len + 0.06, width);
        }
        for (let k = 0; k < 35; k++) {
          ctx.fillStyle = rand() < 0.5 ? '#433e35a0' : '#f7f0d599';
          ctx.fillRect(rand() * len, edge + (rand() - 0.5) * 0.85, rand() * 0.19, rand() * 0.12);
        }
      }
      const d = (rand() - 0.5) * hw;
      if (rand() < 0.18) {
        ctx.fillStyle = 'rgba(75,69,68,0.48)';
        ctx.fillRect(0, d - 0.42, 0.52 + rand() * 2.2, 0.58 + rand() * 0.87);
      }
      if (rand() < 0.53) {
        const angle = rand() * Math.PI;
        split(0, d, angle, 10, 0.065);
        split(0, d, angle + 2.9, 7, 0.052);
        split(0, d, angle - 1.3, 5, 0.04);
      }
      ctx.restore();
    }
  }
  for (const { x, z, r, what } of createClutter().spots) {
    if (Math.abs(x) > 98 || Math.abs(z + 80) > 98) continue;
    const radius = what === 'pole' ? 0.55 : r * 1.25;
    const g = ctx.createRadialGradient(x, z, 0, x, z, radius);
    g.addColorStop(0, '#302a24');
    g.addColorStop(0.52, '#675e5655');
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, z - radius, radius * 2, radius * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.anisotropy = 4;
  return t;
}
