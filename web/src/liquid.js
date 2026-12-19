import { PourStream } from './pour-stream.js';
import { liquidRadius, RIM_Y, RIM_RADIUS } from './tube-shape.js';
import * as THREE from 'three';

// A clipped, closed liquid volume follows gravity in tube space. A damped spring
// adds inertia after rotation/translation; the surface height preserves the fill.
export class TubeLiquid {
  constructor(group) {
    const profile=[];
    for(let i=0;i<=12;i++){const a=i/12*Math.PI/2;profile.push(new THREE.Vector2(.337*Math.sin(a),-1.51-.337*Math.cos(a)));}
    for(let y=-1.4;y<RIM_Y;y+=.08)profile.push(new THREE.Vector2(liquidRadius(y),y));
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
    this.normal=new THREE.Vector3(0,1,0);this.velocity=new THREE.Vector3();this.previousPosition=new THREE.Vector3();this.previousVelocity=new THREE.Vector3();
    this.samples=[];
    for(let y=-1.82;y<1.78;y+=.075){const radius=liquidRadius(y);for(let x=-.55;x<=.55;x+=.075)for(let z=-.55;z<=.55;z+=.075)if(x*x+z*z<radius*radius)this.samples.push(new THREE.Vector3(x,y,z));}
    this.stream=new PourStream();
    this.previousRotation=new THREE.Quaternion();this.angularVelocity=new THREE.Vector3();this.waveEnergy=0;
    this.totalVolume=this.samples.length*.075**3;this.reset();
  }
  reset(){this.lastTime=null;this.velocity.set(0,0,0);this.initialized=false;this.fill=.43;this.refillAt=null;this.spillCooldown=0;this.waveEnergy=0;this.stream.reset();this.angularVelocity?.set(0,0,0);}
  update(group,now){
    const elapsed=Math.max(0,Math.min(.1,now-(this.lastTime??now-1/60)));this.lastTime=now;
    const dt=Math.max(.0001,elapsed),inverse=group.quaternion.clone().invert();
    if(!this.initialized){this.normal.copy(new THREE.Vector3(0,1,0).applyQuaternion(inverse));this.previousPosition.copy(group.position);this.previousVelocity.set(0,0,0);this.previousRotation.copy(group.quaternion);this.initialized=true;}
    const movement=group.position.clone().sub(this.previousPosition).divideScalar(dt);
    const acceleration=movement.clone().sub(this.previousVelocity).divideScalar(dt).clampLength(0,30);
    const delta=group.quaternion.clone().multiply(this.previousRotation.clone().invert());
    if(delta.w<0){delta.x*=-1;delta.y*=-1;delta.z*=-1;delta.w*=-1;}
    const angle=2*Math.acos(THREE.MathUtils.clamp(delta.w,-1,1)),sine=Math.sqrt(Math.max(0,1-delta.w*delta.w));
    this.angularVelocity.set(delta.x,delta.y,delta.z).multiplyScalar(sine>.0001?angle/(sine*dt):0).clampLength(0,20);
    // Effective gravity includes translation inertia. Integrate the damped slosh
    // spring in small substeps so fast gestures and slow frames remain stable.
    const target=new THREE.Vector3(0,9.81,0).add(acceleration).normalize().applyQuaternion(inverse);
    const steps=Math.max(1,Math.ceil(dt/(1/120))),step=dt/steps;
    for(let i=0;i<steps;i++){
      this.velocity.addScaledVector(target.clone().sub(this.normal),42*step).multiplyScalar(Math.exp(-3.4*step));
      this.normal.addScaledVector(this.velocity,step).normalize();
    }
    const excitation=acceleration.length()*.0012+this.angularVelocity.length()*.004+this.velocity.length()*.006;
    this.waveEnergy=Math.min(.065,this.waveEnergy*Math.exp(-2*dt)+excitation*dt*8);
    this.previousPosition.copy(group.position);this.previousVelocity.copy(movement);this.previousRotation.copy(group.quaternion);
    // The lowest point of the open rim sets how much liquid the tilted tube holds.
    const n=this.normal, radial=Math.hypot(n.x,n.z);
    const rimHeight=RIM_Y*n.y-RIM_RADIUS*radial;
    let retained=0;for(const sample of this.samples)if(sample.dot(n)<=rimHeight)retained++;
    const capacity=retained/this.samples.length;
    if(this.refillAt!==null && now>=this.refillAt){this.fill=.43;this.refillAt=null;this.spillCooldown=now+.8;}
    // Hydrostatic head drives the outflow (Torricelli), rather than a fixed drain.
    let headLow=-2.2,headHigh=2.2;
    for(let i=0;i<10;i++){const mid=(headLow+headHigh)/2;let count=0;for(const p of this.samples)if(p.dot(n)<mid)count++;if(count/this.samples.length<this.fill)headLow=mid;else headHigh=mid;}
    const head=Math.max(0,(headLow+headHigh)/2-rimHeight);
    let emission=null;
    if(now>=this.spillCooldown && this.fill>capacity+.002){
      const exitSpeed=Math.sqrt(2*9.81*head);
      const wetArea=Math.PI*RIM_RADIUS**2*Math.min(1,head/(2*RIM_RADIUS));
      const lost=Math.min(this.fill-capacity,.62*wetArea*exitSpeed*dt/this.totalVolume);
      this.fill=Math.max(capacity,this.fill-lost);
      if(this.refillAt===null)this.refillAt=now+2;
      const lip=new THREE.Vector3(radial>.001?-RIM_RADIUS*n.x/radial:0,1.82,radial>.001?-RIM_RADIUS*n.z/radial:0);
      const origin=group.localToWorld(lip);
      const outward=new THREE.Vector3(0,exitSpeed,0).applyQuaternion(group.quaternion);
      outward.add(movement).add(this.angularVelocity.clone().cross(origin.clone().sub(group.position)));
      if(lost>0)emission={origin,velocity:outward,radius:THREE.MathUtils.clamp(Math.sqrt((lost*this.totalVolume/dt)/(Math.PI*Math.max(.2,exitSpeed))),.015,.13)*group.scale.x};
    }
    this.stream.update(group.parent,now,dt,emission);
    this.mesh.visible=this.fill>.001;
    // Preserve the remaining volume as the surface sloshes.
    let low=-2.1,high=2.1;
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
    this.geometry.setDrawRange(0,count);this.geometry.attributes.position.needsUpdate=true;this.geometry.attributes.normal.needsUpdate=true;
  }
  dispose(){this.source.dispose();this.stream.dispose();}
}
