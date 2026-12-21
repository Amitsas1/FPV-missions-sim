import { box } from '../collision';
import type { Terrain } from '../terrain';
import { addBox, addPoly, emptyBuilt } from './built';
import type { TownPiece } from './buildingGen';
import type { Spot } from './clutter';
import { HOUSE_COLOURS as H, houseRandom } from './houses';
import { type TownLayout, footprintOf } from './layout';
import { type Place, placePoint } from './place';
import { Buildings, type Tree, trunkOf } from './trees';

// Keep the baked navigation graph clear where it skims a gable.
const clearPlots = new Set(['h331','h728','h349','h321','h306','h734','h376']);

export interface Yard extends TownPiece {
  place: Place;
  house: string;
  kind: 'wall' | 'shed';
  paving?: { half: number; depth: number; returnX: number };
}

// A lean-to or a short return wall can occupy the side of a residential plot.
// Work in a local frame with +z pointing away from the house, allowing both
// gable ends and the street side to share the same building rules.
export function yards(layout: TownLayout, land: Terrain, trees: Tree[], spots: Spot[]): Yard[] {
  const result: Yard[] = [];
  const occupied: {x:number; z:number; r:number}[] = [...spots];
  for (const t of trees) {
    const trunk = trunkOf(t);
    if (trunk) occupied.push({ x: t.x, z: t.z, r: (trunk.max.x - trunk.min.x) / 2 });
  }
  const prints = layout.buildings.map(b=>footprintOf(b));
  const others = new Buildings(prints);
  const doors = new Buildings(layout.buildings.filter(b => b.kind !== 'block').map(footprintOf));
  for (const [index,b] of layout.buildings.entries()) {
    if (b.kind !== 'block' || !b.place || clearPlots.has(b.id)) continue;
    const p = b.place;
    if (Math.abs(p.x) < 24 && p.z < 23 && p.z > -112) continue;
    const rng = houseRandom(b.id + '/yard');
    if (rng() < 0.11) continue;
    const side = rng() < 0.5 ? 1 : -1;
    const nearby = occupied.filter(s => Math.abs(s.x - p.x) < 22 && Math.abs(s.z - p.z) < 22);
    for (const face of (rng() < 0.55 ? [0,side,-side,0] : [side,-side,0,0])) {
      const shed = face !== 0 && rng() < 0.53;
      const half = face === 0 ? b.x1 : b.z1;
      const length = Math.min(half * 1.56, shed ? 2.55 + rng()*2.1 : 2.45 + rng()*3.98);
      const depth = shed ? 1.48 + rng()*1.25 : 1.62 + rng()*1.94;
      const offset = (half - length/2 - 0.25) * (rng() < 0.5 ? -1 : 1);
      const [x,y,z] = placePoint(p, face ? face*b.x1 : offset, 0, face ? -face*offset : b.z1);
      const skew = shed ? 0 : (rng()-0.5)*0.31;
      const place = {x,y,z,yaw:p.yaw+face*Math.PI/2+skew};
      const l = length/2;
      const samples: {x:number; z:number; h:number}[] = [];
      // Reject a whole plot if even one strip encroaches on the verge,
      // an entrance, a parked vehicle, an existing wall or a steep drop.
      const free = (u: number, v: number) => {
        const [px,,pz] = placePoint(place,u,0,v);
        const h = land.surface(px,pz) - y;
        if (h < -0.7 || h > 0.49 || land.roadGap(px,pz) < 0.65 || others.gap(px,pz,prints[index]) < 0.7 || doors.gap(px,pz) < 3.8) return false;
        if (nearby.some(s => Math.hypot(s.x-px,s.z-pz) < s.r + 0.58)) return false;
        samples.push({x:px,z:pz,h});
        return true;
      };
      const n = Math.ceil(length/0.6);
      const m = Math.ceil(depth/0.6);
      let ok = true;
      for (let i=0; ok && i<=n; i++) for (let j=0; ok && j<=m; j++) {
        const u = -l + length*i/n;
        const v = depth*j/m;
        if (shed || j===m || i===0 || i===n) ok = free(u,v);
      }
      if (!ok) continue;
      const built = emptyBuilt();
      let paving: Yard['paving'];
      const colour = rng()<0.38 ? H.sandstone[Math.floor(rng()*3)] : rng()<0.55 ? H.bare : H.worn;
      const bottom = Math.min(...samples.map(s=>s.h)) - 0.19;
      if (shed) {
        const h = 2.05 + rng()*0.43;
        const metal = rng()<0.48 ? H.dishBack : H.rebar;
        const door = H.shutter[Math.floor(rng()*4)];
        addBox(built,box(-l,bottom,-0.02,l,h,depth),colour);
        // Sloping sheet roof with overlapping ribs and a shadowed fascia.
        const roof = (u:number,v:number,rise=0) => [u,h+0.31-0.25*v/depth+rise,v];
        for (let i=0;i<n;i++) {
          const a = -l-0.13 + (length+0.26)*i/n, c = a+(length+0.26)/n;
          const end = depth+0.22+rng()*0.06;
          addPoly(built,[roof(a,0),roof(c,0),roof(c,end),roof(a,end)],[0,1,0],metal);
          addPoly(built,[roof(a,0,0.028),roof(a+0.045,0),roof(a+0.045,end),roof(a,end,0.028)],[0,1,0],H.worn,true);
        }
        for (const s of [-1,1]) addPoly(built,[[s*l,h,0],roof(s*l,0),roof(s*l,depth),[s*l,h,depth]],[s,0,0],colour);
        addBox(built,box(-l-0.1,h-0.08,depth-0.03,l+0.1,h+0.035,depth+0.21),H.riser);
        const a = (rng()-0.5)*(length-1.62);
        const front = (x0:number,x1:number,lo:number,hi:number,d:number,c:number) =>
          addPoly(built,[[x0,lo,d],[x1,lo,d],[x1,hi,d],[x0,hi,d]],[0,0,1],c,true);
        front(a-0.74,a+0.74,bottom,h-0.09,depth+0.012,H.iron);
        for (const s of [-1,1]) {
          const u = a+s*0.35;
          front(u-0.34,u+0.34,bottom,h-0.15,depth+0.024,door);
          for (const k of [0.29,h-0.42]) front(u-0.34,u+0.34,k,k+0.065,depth+0.034,H.riser);
        }
      } else {
        const h = 0.56 + rng()*0.64;
        const cap = rng()<0.52 ? H.dressed : H.riser;
        const split = l*(rng()*0.74-0.37);
        const run = (a:number,c:number,top:number) => {
          addBox(built,box(a,bottom,depth-0.115,c,top,depth+0.115),colour);
          addBox(built,box(a,top,depth-0.148,c,top+0.078,depth+0.148),cap);
        };
        const height = (u:number,v:number) => {
          const [px,,pz] = placePoint(place,u,0,v);
          return land.surface(px,pz)-y;
        };
        const left = h+height(-l*0.6,depth), right = h+height(l*0.6,depth)+(rng()-0.5)*0.35;
        run(-l,split,left);
        run(split,l,right);
        const u = rng()<0.5 ? -l : l;
        paving = { half: l, depth: depth-0.115, returnX: u };
        const near = Math.max(0.72,depth*(0.35+rng()*0.47));
        const top = h+height(u,(depth+near)/2)-0.14;
        addBox(built,box(u-0.11,bottom,near,u+0.11,top,depth-0.115),colour);
        const end = -u, post = (end>0?right:left)+0.23;
        addBox(built,box(end-0.17,bottom,depth-0.17,end+0.17,post,depth+0.17),H.bare);
        addBox(built,box(end-0.205,post,depth-0.205,end+0.205,post+0.09,depth+0.205),cap);
      }
      for (const sample of samples) occupied.push({ ...sample, r:0.28 });
      result.push({house:b.id, kind:shed?'shed':'wall', built, place, paving, spec:null});
      break;
    }
  }
  return result;
}
