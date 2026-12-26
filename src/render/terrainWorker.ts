import { type Pad, type RoadPath, Terrain } from '../world/terrain';
import { buildChunk } from './terrainChunk';

/** Builds land pieces off the main thread, so flying never stutters while they are made. */
let land: Terrain | null = null;

self.onmessage = (e: MessageEvent) => {
  const msg = e.data as
    | { type: 'init'; seed: number; pads: Pad[]; roads: RoadPath[] }
    | { type: 'build'; id: string; x0: number; z0: number; size: number };
  if (msg.type === 'init') {
    land = new Terrain(msg.seed, msg.pads, msg.roads);
    return;
  }
  if (!land) return;
  const d = buildChunk(land, msg.x0, msg.z0, msg.size);
  (self as unknown as Worker).postMessage({ id: msg.id, ...d }, [d.positions, d.normals, d.colours, d.ground, d.laid, d.band, ...(d.index ? [d.index] : [])].map((a) => a.buffer));
};
