import * as THREE from 'three/webgpu';
import { attribute, mix, vec3, normalWorld, cameraPosition, positionWorld, reflect, smoothstep, texture, uv } from 'three/tsl';
import { type CarKind, SHAPES, CAR_TRIM } from '../world/town/cars';

// Packed red channel carries road dust, green carries a tiny stamped
// registration. Coordinates are baked in vehicle space to travel with it.
function surfaceDetail() {
  const size=128, pixels=new Uint8Array(size*size*4);
  let seed=6729;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const grain=Array.from({length:16*16},()=>random());
  const at=(x:number,y:number)=>grain[(x&15)+16*(y&15)];
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const a=x>>3, b=y>>3, u=(x&7)/8, v=(y&7)/8;
    const stain=(at(a,b)*(1-u)+at(a+1,b)*u)*(1-v)+(at(a,b+1)*(1-u)+at(a+1,b+1)*u)*v;
    const o=(x+y*size)*4;
    pixels[o]=Math.round(255*(0.49*stain+0.51*random()));
    pixels[o+1]=pixels[o+3]=255;
  }
  const digits=['111001111100111','101101111001001','111001010010010','111100111101111','010110010010111','111001111001111','111101111101111'];
  digits.forEach((digit,i)=>{
    for(let y=0;y<5;y++) for(let x=0;x<3;x++) if(digit[x+3*y]==='1') {
      for(let j=0;j<4;j++) for(let k=0;k<4;k++)
        pixels[4*((69-y*4+j)*size+11+i*16+x*4+k)+1]=14;
    }
  });
  const map=new THREE.DataTexture(pixels,size,size);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=map.needsUpdate=true;
  return map;
}

// Each body style is shared across the fleet. Only paint and pose vary by
// instance. Encode surface properties per vertex so glass, rubber, metal
// and dusty paint share a draw call without sharing their highlights.
export function vehicleMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  const finish = attribute('finish', 'vec3');
  const paint = attribute('lacquer', 'vec3');
  const detail = texture(surfaceDetail(),uv());
  const grime = attribute('wear','vec2');
  const dirt = detail.r.mul(grime.x);
  const base = attribute('tint', 'vec3').mul(mix(vec3(1), paint, finish.z));
  m.colorNode = mix(base,vec3(0.21,0.161,0.108),dirt).mul(mix(1,detail.g,grime.y));
  // Windows: a dim cabin behind them (lighter low down, where the seats and
  // the dashboard catch some light), and more of the sky the flatter we look at them.
  const look = positionWorld.sub(cameraPosition).normalize();
  const ray = reflect(look,normalWorld);
  const bend = look.dot(normalWorld).abs().oneMinus().pow(4).mul(0.55).add(0.05);
  const hills = smoothstep(0.02,0.16,ray.y);
  const sky = mix(vec3(0.10,0.095,0.08),mix(vec3(0.52,0.58,0.64),vec3(0.16,0.26,0.44),smoothstep(0.1,0.8,ray.y)),hills);
  const cabin = mix(vec3(0.03,0.027,0.023),vec3(0.008,0.009,0.01),smoothstep(-0.25,0.12,look.y.negate()));
  m.emissiveNode = cabin.add(sky.mul(bend)).mul(attribute('glazing','float'));
  m.roughnessNode = finish.x.add(dirt.mul(0.28));
  m.metalnessNode = finish.y;
  return m;
}

type Point = number[];
type Surface = [number, number, number, number?];
const coat: Surface = [0xfdfbf6,0.3,0.22,1];
const sill: Surface = [0xafa395,0.65,0.08,0.76];
const seal: Surface = [0x15181b,0.66,0];
const rubber: Surface = [0x383636,0.91,0];
const trim: Surface = [CAR_TRIM.bumper,0.53,0.12];
const steel: Surface = [0xbdbbb4,0.31,0.61];
const glass: Surface = [0x161a1b,0.09,0];
const lens: Surface = [0xe6e9e3,0.16,0.37];
const red: Surface = [0xb72013,0.22,0.19];
const amber: Surface = [0xed8926,0.27,0.13];
const sides = [-1,1];

class Panels {
  private xyz: number[] = [];
  private shades: number[] = [];
  private finish: number[] = [];
  private wear: number[] = [];
  private uv: number[] = [];
  private glazing: number[] = [];
  private indices: number[] = [];
  /** For each corner: its panel's direction times its area, and what it is made of. */
  private facing: { n: THREE.Vector3; mat: Surface }[] = [];

  // Convex panel, with optional occlusion factors along the perimeter.
  face(points: Point[], normal: Point, mat: Surface, light?: number[]) {
    const start = this.xyz.length/3;
    const c = new THREE.Color(mat[0]);
    const p = points.map(a=>new THREE.Vector3().fromArray(a));
    const n = p[1].sub(p[0]).cross(p[2].sub(p[0]));
    const flip = n.dot(new THREE.Vector3().fromArray(normal)) < 0;
    const whole = new THREE.Vector3();
    const from = (i: number): THREE.Vector3 => new THREE.Vector3().fromArray(points[i]).sub(new THREE.Vector3().fromArray(points[0]));
    for (let i=1;i+1<points.length;i++) whole.add(from(i).cross(from(i+1)));
    if (flip) whole.negate();
    points.forEach((v,i)=>{
      this.facing.push({ n: whole, mat });
      this.xyz.push(...v);
      const k = light?.[i] ?? 1;
      this.shades.push(c.r*k,c.g*k,c.b*k);
      const plate = mat[0]===CAR_TRIM.plate;
      const dust = mat===sill?0.53:mat===coat?0.065+0.45*Math.max(0,1.02-v[1])**2:mat===rubber?0.081:0;
      this.wear.push(dust,plate?1:0);
      if (plate) this.uv.push(i===0||i===3?0:1,i<2?0.354:0.586);
      else this.uv.push((v[0]+v[2])*1.23,v[1]*1.54+v[2]*0.73);
      this.glazing.push(mat === glass ? 1 : mat===steel ? 0.16 : 0);
      this.finish.push(mat[1],mat[2],mat[3]??0);
      if (i>=2) this.indices.push(start,start+i-(flip?0:1),start+i-(flip?1:0));
    });
  }

  box(x:number,y:number,z:number,w:number,h:number,d:number,mat:Surface) {
    const a=x-w/2, b=x+w/2, l=y-h/2, t=y+h/2, c=z-d/2, f=z+d/2;
    for (const s of sides) {
      const u=s>0?b:a, v=s>0?f:c, k=s>0?t:l;
      this.face([[u,l,c],[u,l,f],[u,t,f],[u,t,c]],[s,0,0],mat);
      this.face([[a,l,v],[b,l,v],[b,t,v],[a,t,v]],[0,0,s],mat);
      this.face([[a,k,c],[b,k,c],[b,k,f],[a,k,f]],[0,s,0],mat);
    }
  }

  /** Panels of the same stuff that meet at less than about 50 degrees shade into each other, like pressed steel. */
  private rounded(): number[] {
    const at = new Map<string, number[]>();
    const key = (i: number): string => [0,1,2].map(k=>Math.round(this.xyz[i*3+k]*500)).join();
    this.facing.forEach((_,i)=>{ const k=key(i), list=at.get(k); if (list) list.push(i); else at.set(k,[i]); });
    const out: number[] = [];
    this.facing.forEach(({n,mat},i)=>{
      const sum = new THREE.Vector3();
      const own = n.clone().normalize();
      for (const j of at.get(key(i))!) {
        const o = this.facing[j];
        if (o.mat === mat && o.n.clone().normalize().dot(own) > 0.62) sum.add(o.n);
      }
      sum.normalize();
      out.push(sum.x,sum.y,sum.z);
    });
    return out;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('tint',new THREE.Float32BufferAttribute(this.shades,3));
    g.setAttribute('finish',new THREE.Float32BufferAttribute(this.finish,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setAttribute('wear',new THREE.Float32BufferAttribute(this.wear,2));
    g.setAttribute('glazing',new THREE.Float32BufferAttribute(this.glazing,1));
    g.setIndex(this.indices);
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.rounded(),3));
    return g;
  }
}

// Local +z points forwards. Ring sections narrow at the sills and taper
// round the nose. The pickup bed is open down to its actual load floor.
export function bodyGeometry(kind: CarKind, near: boolean): THREE.BufferGeometry {
  const s = SHAPES[kind], mesh = new Panels();
  const w=s.W/2, l=s.L/2, low=s.body[0][1]-0.055;
  const pickup=kind==='pickup', van=kind==='van';
  const h=s.cabin[0][1], top=s.cabin[1][1];
  const f=s.cabin[0][0], back=Math.max(s.cabin[3][0],-l+0.14);
  const hood = h - (van?0.03:0.105);
  const ring = (width:number,depth:number,front:number,rear:number,cut:number) => [
    [-width+cut,front,depth],[width-cut,front,depth],[width,front,depth-cut],
    [width,rear,-depth+cut],[width-cut,rear,-depth],[-width+cut,rear,-depth],
    [-width,rear,-depth+cut],[-width,front,depth-cut],
  ];
  const base=ring(w-0.066,l-0.06,low,low,0.17);
  const belt=ring(w,l,low+0.18,low+0.18,0.15);
  const shoulder=ring(w,l-0.018,hood-0.08,h-0.075,0.15);
  const rim=ring(w-0.056,l-0.055,hood,h,0.07);
  const band=(a:Point[],b:Point[],mat:Surface,shade:number)=>{
    for (let i=0;i<8;i++) {
      const j=(i+1)%8;
      mesh.face([a[i],a[j],b[j],b[i]],[a[i][0]+a[j][0],0,a[i][2]+a[j][2]],mat,[shade,shade,1,1]);
    }
  };
  band(base,belt,sill,0.33);
  band(belt,shoulder,coat,0.72);
  band(shoulder,rim,coat,0.92);
  mesh.face(base,[0,-1,0],seal);
  const up=[0,1,0], roofW=w-0.18;
  const deck=(a:number,b:number,ya:number,yb:number,x0:number,x1:number,mat:Surface) =>
    mesh.face([[x0,ya,a],[x1,ya,a],[x1,yb,b],[x0,yb,b]],up,mat);
  const width=w-0.056;
  mesh.face([rim[7],rim[0],rim[1],rim[2],[width,h,f],[-width,h,f]],up,coat);
  if (!pickup) {
    mesh.face([rim[3],rim[4],rim[5],rim[6],[-width,h,back],[width,h,back]],up,coat);
  } else {
    const a=-l+0.22, b=back-0.09, inner=w-0.15, floor=h-0.373;
    deck(a,b,floor,floor,-inner,inner,[0x47413b,0.77,0]);
    mesh.face([rim[3],rim[4],rim[5],rim[6],[-width,h,a],[width,h,a]],up,coat);
    deck(b,back,h,h,-width,width,coat);
    for (const k of sides) {
      const u=k*inner;
      deck(a,b,h,h,u,k*width,coat);
      mesh.face([[u,floor,a],[u,h,a],[u,h,b],[u,floor,b]],[-k,0,0],trim,[0.32,1,1,0.32]);
      const v=k>0?b:a;
      mesh.face([[-inner,floor,v],[inner,floor,v],[inner,h,v],[-inner,h,v]],[0,0,-k],trim,[0.32,0.32,1,1]);
    }
    if (near) for (let j=-4;j<=4;j++) deck(a,b,floor+0.008,floor+0.008,j*0.152-0.022,j*0.152+0.022,trim);
  }
  if (near) for (const side of sides) {
    // Raised bonnet creases and paired wipers against the lower seal.
    const a=side*width*0.71, b=side*width*0.82;
    mesh.face([[a,h+0.012,f],[a+0.029,h+0.005,f],[b+0.029,hood+0.005,l-0.15],[b,hood+0.012,l-0.15]],up,coat,[1.27,0.62,0.62,1.27]);
    const wiper=(x:number,t:number)=>[x,h+t*(top-h),f+t*(s.cabin[1][0]-f)+0.027];
    const u=side*0.34;
    mesh.face([wiper(u-0.272,0.075),wiper(u+0.272,0.134),wiper(u+0.272,0.154),wiper(u-0.272,0.095)],[0,1,1],seal);
  }
  // Sloped pillars, black ceramic surrounds and inset side glazing.
  const lean = (y:number) => width-(width-roofW)*(y-h)/(top-h);
  const rf=s.cabin[1][0], rb=s.cabin[2][0];
  for (const k of sides) {
    const a=k>0?f:back, b=k>0?rf:rb;
    const windshield=(lo:number,hi:number,margin:number,d:number,mat:Surface) => {
      const at=(t:number,side:number)=>{
        const y=h+(top-h)*t;
        return [side*(lean(y)-margin),y,a+(b-a)*t+d*k];
      };
      mesh.face([at(lo,-1),at(lo,1),at(hi,1),at(hi,-1)],[0,0.6,k],mat,[0.48,0.48,1.32,1.32]);
    };
    windshield(0,1,0,0,coat);
    if (!van || k===1) {
      if (near) windshield(0.032,0.968,0.055,0.009,seal);
      windshield(0.072,0.935,0.077,0.017,glass);
    } else if (near) {
      const door=(x:number,y:number)=>[x,y,back+(rb-back)*(y-h)/(top-h)-0.012];
      mesh.face([door(-0.012,h),door(0.012,h),door(0.012,top),door(-0.012,top)],[0,0,-1],seal);
    }
    const nx=[k,0,0];
    mesh.face([[k*width,h,f],[k*roofW,top,rf],[k*roofW,top,rb],[k*width,h,back]],nx,coat);
    // Fill the shoulder above the sloping waistline.
    mesh.face([rim[k>0?3:6],[k*width,h,f],rim[k>0?2:7]],nx,coat);
    if (near) {
      const u=k*(width+0.006);
      mesh.face([[u,h,back+0.065],[u,h,f-0.057],[u,h+0.031,f-0.116],[u,h+0.031,back+0.087]],nx,trim);
    }
    for (const window of s.windows) {
      const outline=(inset:number,d:number,mat:Surface) => {
        const centre=(window[0][0]+window[2][0])/2;
        const pts=window.map(([z,y])=>{
          const v=y+((top+h)/2-y)*inset;
          return [k*(lean(v)+d),v,z+(centre-z)*inset];
        });
        mesh.face(pts,nx,mat,[0.48,1.4,1.4,0.48]);
      };
      if (near) outline(-0.062,0.008,seal);
      outline(0,0.013,glass);
    }
    if (!near) continue;
    const panel=(a:number,b:number,y:number,t:number,d:number,mat:Surface)=>{
      const x=k*(w+d);
      mesh.face([[x,y,a],[x,y,b],[x,t,b],[x,t,a]],nx,mat);
    };
    const [rear,front]=s.axles;
    panel(rear+s.wheelR,front-s.wheelR,low+0.06,low+0.123,0.008,trim);
    // A narrow crease catches the light just above the protective strip.
    const z0=rear+s.wheelR+0.056, z1=front-s.wheelR-0.056;
    const crease=low+0.237;
    panel(z0,z1,crease,crease+0.041,0.012,trim);
    panel(z0,z1,crease+0.041,crease+0.052,0.014,steel);
    if(pickup) {
      mesh.box(k*(w+0.047),low-0.032,0,0.149,0.064,1.92,trim);
      mesh.box(k*(w+0.116),low-0.018,0,0.012,0.025,1.9,steel);
      mesh.box(k*(width-0.04),h+0.022,(back-l+0.19)/2,0.082,0.046,l+back-0.19,trim);
    }
    const joints = van ? [f-0.67,0.48,-1.12] : [f+0.05,...s.windows.map(win=>win[2][0]-0.025)];
    for(const a of joints) panel(a,a+0.014,low+0.124,h-0.119,0.006,trim);
    for (const win of s.windows) mesh.box(k*(w+0.015),h-0.154,win[2][0]+0.125,0.034,0.037,0.17,steel);
    mesh.box(k*(w+0.013),h+0.049,f-0.32,0.135,0.044,0.06,seal);
    // The door mirror: a rounded shell, narrower towards the front, with its glass set in at the back.
    const pod=(t:number,z:number):Point[]=>([[-0.09,-0.03],[-0.06,-0.058],[0.07,-0.058],[0.094,-0.022],[0.086,0.046],[0.05,0.06],[-0.08,0.05]] as const)
      .map(([x,y])=>[k*(w+0.118+x*t),h+0.101+y*t,f+z]);
    const [back0,front0]=[pod(1,-0.365),pod(0.6,-0.262)];
    back0.forEach((q,i)=>{
      const j=(i+1)%back0.length, m=[(q[0]+back0[j][0])/2-k*(w+0.118),(q[1]+back0[j][1])/2-h-0.101,0.03];
      mesh.face([q,back0[j],front0[j],front0[i]],m,trim);
    });
    mesh.face(front0,[0,0,1],trim);
    mesh.face(back0,[0,0,-1],trim);
    mesh.face(pod(0.84,-0.367),[0,0,-1],steel);
    if (van) {
      panel(-1.96,0.45,h-0.16,h-0.112,0.014,trim);
      const cargo=(z:number,y:number)=>[k*(lean(y)+0.009),y,z];
      mesh.face([cargo(-2,h+0.12),cargo(0.4,h+0.12),cargo(0.4,top-0.125),cargo(-2,top-0.125)],nx,coat,[0.72,0.72,0.95,0.95]);
    }
    // Rounded fender lips and recessed wheel wells.
    for(const z of s.axles) {
      const arc=(i:number,r:number,d:number)=>[k*(w+d),s.wheelR+Math.sin(i*Math.PI/12)*r,z+Math.cos(i*Math.PI/12)*r];
      for(let i=0;i<12;i++) {
        const r=s.wheelR+0.036;
        mesh.face([[k*(w+0.004),s.wheelR,z],arc(i,r,0.005),arc(i+1,r,0.005)],nx,seal);
        mesh.face([arc(i,r,0.021),arc(i+1,r,0.021),arc(i+1,r+0.046,0.007),arc(i,r+0.046,0.007)],nx,pickup?trim:coat);
      }
    }
  }
  deck(rb,rf,top+0.032,top+0.032,-roofW+0.068,roofW-0.068,coat);
  for (const k of sides) {
    mesh.face([[k*roofW,top,rb],[k*roofW,top,rf],[k*(roofW-0.068),top+0.032,rf],[k*(roofW-0.068),top+0.032,rb]],up,coat);
    const v=k>0?rf:rb;
    mesh.face([[-roofW,top,v],[roofW,top,v],[roofW-0.068,top+0.032,v],[-roofW+0.068,top+0.032,v]],[0,0,k],coat);
    const z=k*l;
    const face=(x:number,y:number,dx:number,dy:number,d:number,mat:Surface) =>
      mesh.face([[x-dx,y-dy,z+k*d],[x+dx,y-dy,z+k*d],[x+dx,y+dy,z+k*d],[x-dx,y+dy,z+k*d]],[0,0,k],mat);
    const beam= k>0?hood-0.17:h-0.198;
    face(0,low+0.148,w-0.15,0.057,0.008,trim);
    if (k>0) face(0,beam,0.383,0.099,0.008,seal);
    for(const side of sides) {
      const x=side*(w-0.292);
      face(x,beam,0.155,0.084,0.009,trim);
      face(x,beam,0.144,0.072,0.014,k>0?lens:red);
      if (near) {
        face(x+side*0.112,beam,0.029,0.068,0.02,amber);
        face(x-side*0.052,beam-0.038,0.082,0.016,0.02,k>0?steel:lens);
      }
    }
    if (!near) continue;
    if (k>0) {
      for(let i=-1;i<=1;i++) face(0,beam+i*0.052,0.374,0.009,0.014,steel);
      face(0,beam,0.033,0.039,0.021,steel);
    }
    const y=low+0.211;
    face(0,y,0.244,0.069,0.014,seal);
    face(0,y,0.23,0.057,0.019,[CAR_TRIM.plate,0.36,0.1]);
    for (const side of sides) {
      face(side*0.206,y,0.006,0.007,0.023,steel);
      // Recessed reflector and a lower air intake below the front grille.
      if (k>0) {
        const x=side*(w-0.314);
        face(x,beam+0.016,0.083,0.044,0.018,steel);
        face(x,beam+0.016,0.066,0.031,0.023,lens);
        face(side*0.438,low+0.15,0.115,0.038,0.012,seal);
      }
    }
    if (kind==='hatchback' || van) mesh.box(k*(roofW-0.094),top+0.05,(rf+rb)/2,0.043,0.054,rf-rb-0.11,trim);
  }
  return mesh.geometry();
}

// Unit wheel, outside towards +x. Rotate about x by distance / radius.
// The outer bevel, brake drum and stamped spokes have distinct finishes.
export function wheelGeometry(near:boolean): THREE.BufferGeometry {
  const mesh = new Panels(), count = near ? 20 : 8;
  const point = (i:number,r:number,x:number) => {
    const a=i*2*Math.PI/count;
    return [x,r*Math.cos(a),r*Math.sin(a)];
  };
  const band = (x:number,r:number,u:number,t:number,mat:Surface,radial=false) => {
    for(let i=0;i<count;i++) {
      const normal=radial ? point(i+0.5,1,0) : [1,0,0];
      mesh.face([point(i,r,x),point(i+1,r,x),point(i+1,t,u),point(i,t,u)],normal,mat);
    }
  };
  const disc = (r:number,x:number,mat:Surface,sign=1) =>
    mesh.face(Array.from({length:count},(_,i)=>point(i,r,x)),[sign,0,0],mat);
  band(-0.59,1,0,1,rubber,true);
  disc(1,-0.59,seal,-1);
  if (!near) {
    disc(1,0,rubber);
    disc(0.56,0.03,steel);
  } else {
    band(0,1,0.075,0.86,rubber);
    band(0.075,0.86,0.04,0.61,rubber);
    band(0.04,0.61,0.08,0.53,steel);
    disc(0.535,0.044,trim);
    for(let i=0;i<count;i+=2) {
      mesh.face([point(i,0.51,0.08),point(i+1,0.51,0.08),point(i+1.5,0.18,0.1),point(i,0.18,0.1)],[1,0,0],steel);
    }
    disc(0.215,0.105,steel);
    disc(0.114,0.113,trim);
  }
  return mesh.geometry();
}
