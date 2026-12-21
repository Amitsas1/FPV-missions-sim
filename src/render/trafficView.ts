import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOPED_COLOURS as C, type MopedLook } from '../world/town/moped';
import type { Traffic, Vehicle } from '../world/town/traffic';

// Bake each rider, chassis, fork and helmet into a single geometry. Wheels
// stay separate so the spokes can turn at the actual speed of the bike.
function parts() {
  const all: THREE.BufferGeometry[] = [];
  const add=(g:THREE.BufferGeometry,c:number)=>{
    const tint = new THREE.Color(c);
    const data=new Float32Array(g.getAttribute('position').count*3);
    for(let i=0;i<data.length;i+=3) tint.toArray(data,i);
    g.setAttribute('color',new THREE.BufferAttribute(data,3));
    all.push(g);
  };
  const oval=(x:number,y:number,z:number,w:number,h:number,d:number,c:number,angle=0)=>
    add(new THREE.SphereGeometry(1,12,8).scale(w,h,d).rotateX(angle).translate(x,y,z),c);
  const tube=(a:number[],b:number[],r:number,c:number)=>{
    const u=new THREE.Vector3().fromArray(a), v=new THREE.Vector3().fromArray(b);
    const g=new THREE.CylinderGeometry(r,r,u.distanceTo(v),9);
    const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),v.clone().sub(u).normalize());
    const mid=u.lerp(v,0.5);
    add(g.applyQuaternion(q).translate(mid.x,mid.y,mid.z),c);
  };
  return {add,oval,tube,finish:()=>mergeGeometries(all)};
}

function bike(look:MopedLook) {
  const {oval,tube,finish}=parts();
  oval(0,0.56,-0.42,0.22,0.212,0.48,look.paint);
  oval(0,0.76,-0.39,0.213,0.089,0.412,C.dark);
  oval(0,0.34,0.02,0.21,0.065,0.46,C.dark);
  oval(0,0.67,0.45,0.238,0.36,0.092,look.paint,-0.19);
  oval(0,1,0.424,0.2,0.128,0.155,look.paint);
  oval(0,1,0.54,0.108,0.085,0.06,C.light);
  oval(0,0.65,-0.83,0.126,0.052,0.061,0xb92713);
  tube([-0.338,1,0.4],[0.338,1,0.4],0.024,C.dark);
  for(const k of [-1,1]) {
    tube([k*0.09,0.24,0.62],[k*0.09,1,0.4],0.026,0x929699);
    tube([k*0.082,0.24,-0.6],[k*0.082,0.4,-0.18],0.049,C.dark);
    tube([k*0.19,1,0.42],[k*0.29,1.2,0.43],0.012,C.dark);
    oval(k*0.29,1.2,0.43,0.07,0.048,0.022,C.dark);
    tube([k*0.096,0.86,-0.315],[k*0.153,0.76,0.16],0.102,C.trousers);
    tube([k*0.153,0.76,0.16],[k*0.14,0.45,0.056],0.071,C.trousers);
    oval(k*0.14,0.43,0.124,0.072,0.054,0.139,C.dark);
    tube([k*0.149,1.29,-0.141],[k*0.231,1.04,0.074],0.077,look.jacket);
    tube([k*0.231,1.04,0.074],[k*0.267,1.024,0.36],0.059,look.jacket);
    oval(k*0.267,1.023,0.397,0.053,0.049,0.067,C.dark);
  }
  oval(0,1.115,-0.218,0.214,0.363,0.157,look.jacket,0.285);
  oval(0,1.538,-0.086,0.151,0.177,0.173,look.helmet);
  oval(0,1.548,0.013,0.148,0.092,0.108,0x182328);
  return finish();
}

function wheel() {
  const {add,tube,finish}=parts();
  add(new THREE.TorusGeometry(0.188,0.052,8,20).rotateY(Math.PI/2),C.tyre);
  add(new THREE.TorusGeometry(0.14,0.015,6,18).rotateY(Math.PI/2),0x9d9f9b);
  for(let i=0;i<5;i++) {
    const a=i*Math.PI/5;
    const y=0.14*Math.cos(a),z=0.14*Math.sin(a);
    tube([0,y,z],[0,-y,-z],0.009,0x939391);
  }
  tube([-0.083,0,0],[0.083,0,0],0.048,C.dark);
  return finish();
}

export class Scooters {
  readonly group=new THREE.Group();
  private riders: {v:Vehicle; bike:THREE.Mesh}[]=[];
  constructor(traffic:Traffic) {
    const mat=new THREE.MeshStandardNodeMaterial({vertexColors:true,roughness:0.52});
    const rim=wheel();
    for(const v of traffic.vehicles) if(v.spec.moped) {
      const body=new THREE.Mesh(bike(v.spec.moped),mat);
      body.castShadow=body.receiveShadow=true;
      for(const z of [-0.6,0.62]) {
        const tyre=new THREE.Mesh(rim,mat);
        tyre.position.set(0,0.24,z);
        tyre.castShadow=tyre.receiveShadow=true;
        body.add(tyre);
      }
      this.riders.push({v,bike:body});
      this.group.add(body);
    }
  }
  update() {
    for (const {v,bike} of this.riders) {
      bike.position.set(v.x,v.y,v.z);
      bike.rotation.set(-v.pitch,v.yaw,0,'YXZ');
      for(const wheel of bike.children) wheel.rotation.x=v.s/0.24;
    }
  }
}
