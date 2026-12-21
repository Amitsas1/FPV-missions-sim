import * as THREE from 'three/webgpu';
import type { Terrain } from '../world/terrain';
import type { TownPiece } from '../world/town/buildingGen';
import { CAR_KINDS, type CarKind, SHAPES } from '../world/town/cars';
import { placePoint } from '../world/town/place';
import type { Traffic, Vehicle } from '../world/town/traffic';
import { bodyGeometry, vehicleMaterial, wheelGeometry } from './vehicle';

interface Car {
  kind: CarKind;
  paint: THREE.Color;
  pose: THREE.Object3D;
  driver?: Vehicle;
}

class Batch {
  readonly mesh: THREE.InstancedMesh;
  private lacquer: THREE.InstancedBufferAttribute;

  constructor(g: THREE.BufferGeometry, mat: THREE.Material, count: number) {
    this.lacquer = new THREE.InstancedBufferAttribute(new Float32Array(3*count),3);
    g.setAttribute('lacquer',this.lacquer);
    this.mesh = new THREE.InstancedMesh(g,mat,count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  add(matrix: THREE.Matrix4, c: THREE.Color) {
    const i=this.mesh.count++;
    this.mesh.setMatrixAt(i,matrix);
    this.lacquer.setXYZ(i,c.r,c.g,c.b);
  }

  flush() {
    this.mesh.visible = this.mesh.count>0;
    this.mesh.instanceMatrix.needsUpdate = this.lacquer.needsUpdate = true;
  }
}

// Soft contact patch beneath the chassis, fading out before the tyres.
// It follows the same road gradient even outside the sun's shadow map.
function contactPatch(count:number) {
  const g = new THREE.PlaneGeometry(1,1,8,8).rotateX(-Math.PI/2);
  const p=g.getAttribute('position'), rgba=[];
  for(let i=0;i<p.count;i++) {
    const r=Math.pow(2*p.getX(i),4)+Math.pow(2*p.getZ(i),4);
    rgba.push(0.026,0.021,0.017,0.62*Math.max(0,1-r)**2);
  }
  g.setAttribute('color',new THREE.Float32BufferAttribute(rgba,4));
  const mat=new THREE.MeshBasicNodeMaterial({vertexColors:true,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
  const mesh=new THREE.InstancedMesh(g,mat,count);
  mesh.frustumCulled=false;
  return mesh;
}

// Each style uses at most two body draws, plus shared wheels and contact
// shadows. Parked cars and traffic use exactly the same level of detail.
export class Fleet {
  readonly group = new THREE.Group();
  private readonly cars: Car[] = [];
  private readonly bodies = new Map<CarKind,Batch[]>();
  private readonly wheels: Batch[];
  private readonly shadow: THREE.InstancedMesh;
  private readonly batches: Batch[] = [];
  private readonly local = new THREE.Object3D();
  private readonly transform = new THREE.Matrix4();
  private readonly white = new THREE.Color(0xffffff);

  constructor(pieces: TownPiece[],traffic:Traffic,land:Terrain,private readonly range:number) {
    const mat=vehicleMaterial();
    for(const {built,place,spec} of pieces) for(const car of built.cars??[]) {
      const pose=new THREE.Object3D();
      const [x,y,z]=placePoint(place,car.x,car.y,car.z);
      const yaw=car.yaw+(place?.yaw??0);
      pose.position.set(x,y,z);
      pose.rotation.set(0,yaw,0,'YXZ');
      if (!spec) {
        // Garage decks stay horizontal. At the kerb use axle heights
        // instead of the lowest corner of the parking space.
        const [a,b]=SHAPES[car.kind].axles;
        const ground=(u:number)=>land.surface(x+Math.sin(yaw)*u,z+Math.cos(yaw)*u);
        const slope=(ground(b)-ground(a))/(b-a);
        pose.rotation.x=-Math.atan(slope);
        pose.position.y=ground(a)-a*slope;
      }
      pose.updateMatrix();
      this.cars.push({kind:car.kind,paint:new THREE.Color(car.paint),pose});
    }
    for (const driver of traffic.vehicles) {
      const {kind,paint}=driver.spec;
      if(kind!=='moped') this.cars.push({kind,paint:new THREE.Color(paint),pose:new THREE.Object3D(),driver});
    }
    const batch=(geo:THREE.BufferGeometry,n:number)=>{
      const b=new Batch(geo,mat,n);
      this.group.add(b.mesh);
      this.batches.push(b);
      return b;
    };
    for(const kind of CAR_KINDS) {
      const n=this.cars.filter(c=>c.kind===kind).length;
      if(n) this.bodies.set(kind,[false,true].map(near=>batch(bodyGeometry(kind,near),n)));
    }
    this.wheels=[false,true].map(near=>batch(wheelGeometry(near),4*this.cars.length));
    this.shadow=contactPatch(this.cars.length);
    this.group.add(this.shadow);
  }

  update(camera:THREE.Vector3) {
    for (const b of this.batches) b.mesh.count=0;
    this.shadow.count=0;
    const t=this.local, m=this.transform;
    for(const {driver,kind,paint,pose} of this.cars) {
      if(driver) {
        pose.position.set(driver.x,driver.y,driver.z);
        pose.rotation.set(-driver.pitch,driver.yaw,0,'YXZ');
        pose.updateMatrix();
      }
      const dist=pose.position.distanceToSquared(camera);
      const lod=dist<this.range**2?1:0;
      this.bodies.get(kind)![lod].add(pose.matrix,paint);
      const {W,L,axles,wheelR:r}=SHAPES[kind];
      const angle=driver ? driver.s/r : 0;
      t.scale.setScalar(r);
      for(const side of [-1,1]) for(const z of axles) {
        t.position.set(side*(W/2+0.015),r,z);
        t.rotation.set(angle,side<0?Math.PI:0,0,'XYZ');
        t.updateMatrix();
        this.wheels[lod].add(m.multiplyMatrices(pose.matrix,t.matrix),this.white);
      }
      t.position.set(0,0.045,0);
      t.scale.set(W*1.47,1,L*1.19);
      t.rotation.set(0,0,0);
      t.updateMatrix();
      this.shadow.setMatrixAt(this.shadow.count++,m.multiplyMatrices(pose.matrix,t.matrix));
    }
    this.shadow.instanceMatrix.needsUpdate=true;
    for(const batch of this.batches) batch.flush();
  }
}
