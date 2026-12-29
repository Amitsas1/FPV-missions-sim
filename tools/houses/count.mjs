// How much each house draws: node tools/houses/count.mjs
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error' });
const { townWorld } = await vite.ssrLoadModule('/src/world/town/townWorld.ts');
const { townRooms } = await vite.ssrLoadModule('/src/world/town/townRooms.ts');
const { missing } = await vite.ssrLoadModule('/src/world/town/houseFurniture.ts');
const { spotsOf } = await vite.ssrLoadModule('/src/world/town/rooms.ts');
const { pieces } = townWorld();
const { houses, atlas } = townRooms(pieces);
for (const h of houses) {
  const n = { shell: 0, front: 0, fit: 0 };
  for (const f of h.mesh.faces) n[f.layer] += f.points.length - 2;
  console.log(h.id.padEnd(5), `shell ${n.shell}, fronts ${n.front}, small ${n.fit} triangles, ${h.mesh.charts.length} charts, ${spotsOf(h.mesh).spots.length} spots, ${h.built.parts.filter((p) => p.solid).length} solids`);
}
console.log(`light: ${atlas.density.toFixed(1)} points a metre`);
if (missing.size) console.log('no such piece:', [...missing].join(', '));
await vite.close();
process.exit(0);
