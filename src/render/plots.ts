import * as THREE from 'three/webgpu';
import type { BuildingSpec } from '../world/town/layout';
import { TREE_SHAPES, type Tree } from '../world/town/trees';

// Red = contact shade, green = crop rows, blue = tilled earth.
// One shared ground mask instead of thousands of decals.
export const PLOT_SIZE = 1024;
export function groundMask(buildings: BuildingSpec[], trees: Tree[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / PLOT_SIZE, canvas.height / PLOT_SIZE);
  ctx.translate(PLOT_SIZE / 2, PLOT_SIZE / 2);

  // Irrigated plots by the upper bend of Market Street, in metres.
  for (const [x, z, w, h, angle] of [
    [-127, -286, 23, 18, -0.19], [-102, -287, 20, 20, -0.09],
    [-96, -311, 25, 18, 0.07], [-83, -268, 33, 13, 0.18],
    [-172, -271, 19, 9, 0.1], [-178, -321, 36, 13, -0.08],
    [-154, -362, 20, 30, 0.21], [-102, -399, 35, 16, -0.14],
  ]) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(angle);
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#ffff00';
    for (let i = 1; i < h - 1; i += 1.65) {
      ctx.fillRect(-w / 2 + 0.5, i - h / 2, w - 1, 0.95);
    }
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'multiply';
  for (const b of buildings) {
    if (!b.place) continue;
    ctx.save();
    ctx.translate(b.place.x, b.place.z);
    ctx.rotate(-b.place.yaw);
    ctx.fillStyle = '#ceffff';
    for (const pad of [2.3, 1.4, 0.8, 0.25]) {
      ctx.fillRect(b.x0 - pad, b.z0 - pad, b.x1 - b.x0 + 2 * pad, b.z1 - b.z0 + 2 * pad);
    }
    ctx.restore();
  }
  for (const t of trees) {
    if (Math.max(Math.abs(t.x), Math.abs(t.z)) > PLOT_SIZE / 2 - 14) continue;
    const r = TREE_SHAPES[t.kind].rx * t.scale * 1.4;
    const shade = ctx.createRadialGradient(t.x, t.z, 0, t.x, t.z, r);
    shade.addColorStop(0, '#48ffff');
    shade.addColorStop(1, '#ffffff');
    ctx.fillStyle = shade;
    ctx.fillRect(t.x - r, t.z - r, r * 2, r * 2);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  return map;
}
