import { PourStream } from './pour-stream.js';
import { liquidRadius, RIM_Y, RIM_RADIUS, BOTTOM_Y, LIQUID_BOTTOM, OUTER_RADIUS } from './tube-shape.js';
import * as THREE from 'three';

// A clipped, closed liquid volume. Its free surface is a damped spring in WORLD
// space, so turning the glass leaves the water level (it lags, overshoots and
// settles) instead of rotating with the tube. The surface height preserves volume.
const FILL=.36, GRAVITY=14, SAMPLE_COUNT=7000;
let seed=1;const random=()=>(seed=(seed*16807)%2147483647)/2147483647;
export class TubeLiquid {
  constructor(group) {
    const profile=[];
    for(let i=0;i<=12;i++){const a=i/12*Math.PI/2;profile.push(new THREE.Vector2(RIM_RADIUS*Math.sin(a),BOTTOM_Y-RIM_RADIUS*Math.cos(a)));}
    for(let y=BOTTOM_Y+.1;y<RIM_Y;y+=.08)profile.push(new THREE.Vector2(liquidRadius(y),y));
    profile.push(new THREE.Vector2(RIM_RADIUS,RIM_Y),new THREE.Vector2(0,RIM_Y));
    const lathe=new THREE.LatheGeometry(profile,48);
    const source=lathe.toNonIndexed();lathe.dispose();
    this.source=source;this.vertices=source.attributes.position;this.normals=source.attributes.normal;
    this.geometry=new THREE.BufferGeometry();
    this.positions=new Float32Array(this.vertices.count*9);this.normalData=new Float32Array(this.vertices.count*9);
    this.geometry.setAttribute('position',new THREE.BufferAttribute(this.positions,3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal',new THREE.BufferAttribute(this.normalData,3).setUsage(THREE.DynamicDrawUsage));
    this.mesh=new THREE.Mesh(this.geometry,new THREE.MeshPhysicalMaterial({color:0x008bff,roughness:.18,metalness:0,clearcoat:1,clearcoatRoughness:.1,envMapIntensity:.8}));
    this.mesh.frustumCulled=false;group.add(this.mesh);
    this.normal=new THREE.Vector3(0,1,0);this.worldNormal=new THREE.Vector3(0,1,0);this.velocity=new THREE.Vector3();this.previousPosition=new THREE.Vector3();this.previousVelocity=new THREE.Vector3();
    this.samples=[];
    // Scattered (not gridded) samples make the level respond smoothly to tilt.
    seed=7;while(this.samples.length<SAMPLE_COUNT){const y=LIQUID_BOTTOM+random()*(RIM_Y-LIQUID_BOTTOM),x=(random()*2-1)*RIM_RADIUS,z=(random()*2-1)*RIM_RADIUS,radius=liquidRadius(y);if(x*x+z*z<radius*radius)this.samples.push(new THREE.Vector3(x,y,z));}
    this.stream=new PourStream();
    this.previousRotation=new THREE.Quaternion();this.angularVelocity=new THREE.Vector3();this.waveEnergy=0;
    this.totalVolume=Math.PI*RIM_RADIUS**2*(RIM_Y-BOTTOM_Y)+2/3*Math.PI*RIM_RADIUS**3;this.reset();
  }
  reset(){this.lastTime=null;this.velocity.set(0,0,0);this.initialized=false;this.fill=FILL;this.lastSpill=null;this.waveEnergy=0;this.stream.reset();this.angularVelocity?.set(0,0,0);}
  update(group,now){
    const elapsed=Math.max(0,Math.min(.1,now-(this.lastTime??now-1/60)));this.lastTime=now;
    const dt=Math.max(.0001,elapsed),inverse=group.quaternion.clone().invert();
    if(!this.initialized){this.worldNormal.set(0,1,0);this.previousPosition.copy(group.position);this.previousVelocity.set(0,0,0);this.previousRotation.copy(group.quaternion);this.initialized=true;}
    const finite=v=>Number.isFinite(v.x+v.y+v.z);
    if(!finite(group.position)||!Number.isFinite(group.quaternion.w+group.quaternion.x+group.quaternion.y+group.quaternion.z)){this.mesh.visible=false;return;}
    const movement=group.position.clone().sub(this.previousPosition).divideScalar(dt);
    if(!finite(movement))movement.set(0,0,0);
    const acceleration=movement.clone().sub(this.previousVelocity).divideScalar(dt).clampLength(0,30);if(!finite(acceleration))acceleration.set(0,0,0);
    const delta=group.quaternion.clone().multiply(this.previousRotation.clone().invert());
    if(delta.w<0){delta.x*=-1;delta.y*=-1;delta.z*=-1;delta.w*=-1;}
    const angle=2*Math.acos(THREE.MathUtils.clamp(delta.w,-1,1)),sine=Math.sqrt(Math.max(0,1-delta.w*delta.w));
    this.angularVelocity.set(delta.x,delta.y,delta.z).multiplyScalar(sine>.0001?angle/(sine*dt):0).clampLength(0,20);if(!finite(this.angularVelocity))this.angularVelocity.set(0,0,0);
    // Effective gravity includes translation inertia. Integrate the damped slosh
    // spring in small substeps so fast gestures and slow frames remain stable.
    // A narrow tube sloshes quickly and lightly damped (~1.6 Hz, ζ≈0.2).
    const target=new THREE.Vector3(0,GRAVITY,0).addScaledVector(acceleration,.6).normalize();
    const steps=Math.max(1,Math.ceil(dt/(1/240))),step=dt/steps;
    for(let i=0;i<steps;i++){
      this.velocity.addScaledVector(target.clone().sub(this.worldNormal),100*step).multiplyScalar(Math.exp(-4*step));
      this.velocity.addScaledVector(this.worldNormal,-this.velocity.dot(this.worldNormal));
      this.worldNormal.addScaledVector(this.velocity,step).normalize();
    }
    if(!Number.isFinite(this.worldNormal.x+this.worldNormal.y+this.worldNormal.z)){this.worldNormal.set(0,1,0);this.velocity.set(0,0,0);}
    this.normal.copy(this.worldNormal).applyQuaternion(inverse).normalize();
    const excitation=acceleration.length()*.0012+this.angularVelocity.length()*.004+this.velocity.length()*.006;
    this.waveEnergy=Math.min(.065,this.waveEnergy*Math.exp(-2*dt)+excitation*dt*8);
    this.previousPosition.copy(group.position);this.previousVelocity.copy(movement);this.previousRotation.copy(group.quaternion);
    // The lowest point of the open rim sets how much liquid the tilted tube holds.
    const n=this.normal, radial=Math.hypot(n.x,n.z);
    const rimHeight=RIM_Y*n.y-RIM_RADIUS*radial;
    let retained=0;for(const sample of this.samples)if(sample.dot(n)<=rimHeight)retained++;
    const capacity=retained/this.samples.length;
    // Once the tube is set upright again, it quietly tops itself back up.
    if(this.lastSpill!==null&&now-this.lastSpill>1.4&&capacity>FILL+.02){this.fill=Math.min(FILL,this.fill+dt*.22);if(this.fill>=FILL)this.lastSpill=null;}
    // Hydrostatic head drives the outflow (Torricelli), rather than a fixed drain.
    let headLow=-2.6,headHigh=2.6;
    for(let i=0;i<10;i++){const mid=(headLow+headHigh)/2;let count=0;for(const p of this.samples)if(p.dot(n)<mid)count++;if(count/this.samples.length<this.fill)headLow=mid;else headHigh=mid;}
    const head=Math.max(0,(headLow+headHigh)/2-rimHeight);
    let emission=null;
    if(this.fill>capacity+.002){
      const exitSpeed=Math.max(1.1,Math.sqrt(2*GRAVITY*head));
      const wetArea=Math.PI*RIM_RADIUS**2*Math.min(1,head/(2*RIM_RADIUS));
      const lost=Math.min(this.fill-capacity,.62*wetArea*exitSpeed*dt/this.totalVolume);
      this.fill=Math.max(capacity,this.fill-lost);
      this.lastSpill=now;
      // Water leaves over the lowest point of the lip, sheeting along the tube axis.
      const side=radial>.001?new THREE.Vector3(-n.x/radial,0,-n.z/radial):new THREE.Vector3(1,0,0);
      const lip=side.clone().multiplyScalar(OUTER_RADIUS+.01).setY(RIM_Y+.03);
      const origin=group.localToWorld(lip);
      const outward=new THREE.Vector3(0,1,0).addScaledVector(side,.18).normalize().multiplyScalar(exitSpeed*group.scale.x).applyQuaternion(group.quaternion);
      outward.add(movement).add(this.angularVelocity.clone().cross(origin.clone().sub(group.position)));
      const flow=lost*this.totalVolume/dt;
      if(lost>0&&Number.isFinite(origin.x+outward.x))emission={origin,velocity:outward,gravity:GRAVITY*group.scale.x,radius:THREE.MathUtils.clamp(.55*Math.sqrt(flow/(Math.PI*exitSpeed)),.014,.075)*group.scale.x};
    }
    this.stream.update(group.parent,now,dt,emission);
    this.mesh.visible=this.fill>.001;
    // Preserve the remaining volume as the surface sloshes.
    let low=-2.6,high=2.6;
    for(let i=0;i<11;i++){const mid=(low+high)/2;let below=0;for(const p of this.samples)if(p.dot(this.normal)<mid)below++;if(below/this.samples.length<this.fill)low=mid;else high=mid;}
    const level=(low+high)/2,edge=[];let count=0;
    const emit=(p,normal)=>{this.positions.set(p.toArray(),count*3);this.normalData.set(normal.toArray(),count*3);count++;};
    const point=i=>({p:new THREE.Vector3().fromBufferAttribute(this.vertices,i),n:new THREE.Vector3().fromBufferAttribute(this.normals,i)});
    for(let i=0;i<this.vertices.count;i+=3){const triangle=[point(i),point(i+1),point(i+2)],polygon=[];
      for(let j=0;j<3;j++){const a=triangle[j],b=triangle[(j+1)%3],da=a.p.dot(n)-level,db=b.p.dot(n)-level;if(da<=0)polygon.push(a);if((da<0)!==(db<0)){const t=da/(da-db),v={p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize()};polygon.push(v);edge.push(v.p);}}
      for(let j=1;j<polygon.length-1;j++)for(const v of [polygon[0],polygon[j],polygon[j+1]])emit(v.p,v.n);
    }
    if(edge.length>2){const center=edge.reduce((s,p)=>s.add(p),new THREE.Vector3()).divideScalar(edge.length);const u=new THREE.Vector3(Math.abs(n.y)<.9?0:1,Math.abs(n.y)<.9?1:0,0).cross(n).normalize(),v=n.clone().cross(u);
      edge.sort((a,b)=>Math.atan2(a.clone().sub(center).dot(v),a.clone().sub(center).dot(u))-Math.atan2(b.clone().sub(center).dot(v),b.clone().sub(center).dot(u)));
      // Subdivide the free surface into a continuous wave patch. The envelope
      // is zero at the glass wall, keeping the liquid volume sealed there.
      const radius=Math.max(.05,...edge.map(p=>p.distanceTo(center)));
      const amplitude=this.waveEnergy;
      const wave=(boundary,r)=>{
        const p=center.clone().lerp(boundary,r),offset=p.clone().sub(center),x=offset.dot(u),z=offset.dot(v),k=5.5/radius;
        const sx=Math.sin(k*x)*Math.cos(now*7.2),sz=Math.sin(k*z)*Math.sin(now*9.1);
        const height=amplitude*(1-r*r)*(sx+.55*sz);
        p.addScaledVector(n,height);
        const dx=amplitude*((1-r*r)*k*Math.cos(k*x)*Math.cos(now*7.2)-2*x/(radius*radius)*(sx+.55*sz));
        const dz=amplitude*((1-r*r)*k*.55*Math.cos(k*z)*Math.sin(now*9.1)-2*z/(radius*radius)*(sx+.55*sz));
        return {p,n:n.clone().addScaledVector(u,-dx).addScaledVector(v,-dz).normalize()};
      };
      for(let i=0;i<edge.length;i++)for(let ring=0;ring<5;ring++){
        const a=wave(edge[i],ring/5),b=wave(edge[(i+1)%edge.length],ring/5),c=wave(edge[i],(ring+1)/5),d=wave(edge[(i+1)%edge.length],(ring+1)/5);
        for(const vertex of ring===0?[a,c,d]:[a,c,d,a,d,b])emit(vertex.p,vertex.n);
      }
    }
    // A single non-finite vertex would poison the glass's transmission pass
    // (it renders black), so never hand the GPU a bad frame.
    for(let i=0;i<count*3;i++)if(!Number.isFinite(this.positions[i])||!Number.isFinite(this.normalData[i])){count=0;break;}
    this.geometry.setDrawRange(0,count);this.geometry.attributes.position.needsUpdate=true;this.geometry.attributes.normal.needsUpdate=true;
  }
  dispose(){this.source.dispose();this.stream.dispose();}
}
