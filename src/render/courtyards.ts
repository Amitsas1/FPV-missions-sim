import * as THREE from 'three/webgpu';
import type { Terrain } from '../world/terrain';
import { houseRandom } from '../world/town/houses';
import { placePoint } from '../world/town/place';
import type { Yard } from '../world/town/yards';
import type { FurniturePiece } from './furniture';

// Patched concrete in the shelter of the return walls. Sample the actual
// triangles under each paving stone so the perimeter can follow uneven dirt.
export function courtyards(yards:Yard[],land:Terrain,props:FurniturePiece[],material:THREE.Material) {
  const xyz:number[]=[],uv:number[]=[],rgb:number[]=[];
  for(const yard of yards) {
    if(!yard.paving) continue;
    const rng=houseRandom(yard.house+'/pavers');
    const {half:r,depth:d,returnX:x0}=yard.paving;
    const l=-r;
    const nx=Math.ceil((r-l)/0.71), nz=Math.ceil(d/0.71);
    const point=(u:number,v:number):number[]=>{
      const [x,,z]=placePoint(yard.place,u,0,v);
      return [x,land.surface(x,z)+0.023,z];
    };
    const base=rng()*0.23+0.43;
    for(let i=0;i<nx;i++) for(let j=0;j<nz;j++) {
      if (rng()<0.07 || ((i===0 || i===nx-1) && rng()<0.31)) continue;
      const a=l+(r-l)*i/nx+0.022, b=l+(r-l)*(i+1)/nx-0.013;
      const c=0.46+(d-0.46)*j/nz, e=0.46+(d-0.46)*(j+1)/nz-0.018;
      const p=[point(a,c),point(a,e),point(b,e),point(b,c)];
      const shade=base*(0.73+rng()*0.4);
      // the slab is flat and the dirt is not: lay it high enough that no bump comes through it
      let lift=0;
      for(let s=0;s<=4;s++) for(let t=0;t<=4;t++) {
        const y=point(a+(b-a)*s/4,c+(e-c)*t/4)[1];
        // (its two triangles share the corners 0 and 2)
        const flat=t>=s ? p[0][1]+(p[1][1]-p[0][1])*t/4+(p[2][1]-p[1][1])*s/4 : p[0][1]+(p[3][1]-p[0][1])*s/4+(p[2][1]-p[3][1])*t/4;
        lift=Math.max(lift,y-flat);
      }
      if(lift>0.12) continue; // (where the ground is that rough, the slab is long gone)
      for(const q of p) q[1]+=lift;
      // its edges, down into the dirt
      for(let k=0;k<4;k++) {
        const [q,w]=[p[k],p[(k+1)%4]];
        for(const [x,y,z] of [q,[q[0],q[1]-0.16,q[2]],w,w,[q[0],q[1]-0.16,q[2]],[w[0],w[1]-0.16,w[2]]]) {
          xyz.push(x,y,z);
          uv.push((x+z)*0.46,y*0.46);
          rgb.push(shade*0.8,shade*0.71,shade*0.6);
        }
      }
      for(const k of [0,1,2,0,2,3]) {
        const [x,y,z]=p[k];
        xyz.push(x,y,z);
        uv.push(x*0.46,z*0.46);
        const t=shade*(k===1||k===2?0.95:1)*(j===nz-1?0.75:1);
        rgb.push(t,t*0.889,t*0.74);
      }
    }
    const side=x0>0?1:-1;
    const count=1+Math.floor(rng()*4);
    for(let i=0;i<count;i++) {
      const u=x0-side*(0.49+i*0.48);
      const [x,y,z]=point(u,d-0.46-rng()*0.11);
      const size=0.32+rng()*0.12;
      const bag=rng()<0.49;
      props.push({kind:bag?'cementBag':'rock',x,y:y-0.036,z,
        size: [size,bag?0.146:size*0.46,size*1.24],yaw:yard.place.yaw+rng()*0.7});
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  const mesh=new THREE.Mesh(g,material);
  mesh.receiveShadow=true;
  return mesh;
}
