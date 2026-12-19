import * as THREE from 'three';

// A single connected surface follows the recent ballistic history of the pour.
export class PourStream {
  constructor() {
    this.rings=64;this.sides=10;this.history=[];
    this.geometry=new THREE.BufferGeometry();
    this.positions=new Float32Array((this.rings+1)*(this.sides+1)*3);
    this.geometry.setAttribute('position',new THREE.BufferAttribute(this.positions,3).setUsage(THREE.DynamicDrawUsage));
    const indices=[];
    for(let i=0;i<this.rings;i++)for(let j=0;j<this.sides;j++){const a=i*(this.sides+1)+j,b=a+this.sides+1;indices.push(a,b,a+1,a+1,b,b+1);}
    this.geometry.setIndex(indices);
    this.mesh=new THREE.Mesh(this.geometry,new THREE.MeshPhysicalMaterial({color:0x008bff,roughness:.13,clearcoat:1,envMapIntensity:.8,side:THREE.DoubleSide}));
    this.mesh.frustumCulled=false;this.mesh.visible=false;
  }
  reset(){this.history=[];this.mesh.visible=false;this.lastEmission=null;}
  update(parent,now,dt,emission){
    if(!this.mesh.parent&&parent)parent.add(this.mesh);
    for(const h of this.history){h.p.addScaledVector(h.v,dt);h.p.y-=4.905*dt*dt;h.v.y-=9.81*dt;}
    this.history=this.history.filter(h=>now-h.born<.85);
    if(emission){
      if(this.lastEmission===null||now-this.lastEmission>.15)this.history=[];
      this.history.unshift({p:emission.origin.clone(),v:emission.velocity.clone(),born:now,radius:emission.radius,speed:Math.max(.2,emission.velocity.length())});
      this.lastEmission=now;
    }
    if(this.history.length<2){this.mesh.visible=false;return;}
    this.mesh.visible=true;
    const curve=new THREE.CatmullRomCurve3(this.history.map(h=>h.p),false,'centripetal');
    let previousU=null;
    for(let i=0;i<=this.rings;i++){
      const t=i/this.rings,center=curve.getPoint(t),tangent=curve.getTangent(t).normalize();
      const u=previousU?previousU.clone().addScaledVector(tangent,-previousU.dot(tangent)).normalize():new THREE.Vector3(Math.abs(tangent.y)<.9?0:1,Math.abs(tangent.y)<.9?1:0,0).cross(tangent).normalize();
      if(u.lengthSq()<.1)u.set(0,0,1).cross(tangent).normalize();
      const v=tangent.clone().cross(u);previousU=u;
      const f=t*(this.history.length-1),a=this.history[Math.floor(f)],b=this.history[Math.min(this.history.length-1,Math.ceil(f))],blend=f-Math.floor(f);
      const age=now-THREE.MathUtils.lerp(a.born,b.born,blend);
      const radius=THREE.MathUtils.lerp(a.radius,b.radius,blend)*Math.sqrt(THREE.MathUtils.lerp(a.speed,b.speed,blend)/Math.max(.2,THREE.MathUtils.lerp(a.v.length(),b.v.length(),blend)))*Math.min(1,Math.max(0,(.85-age)/.18))*Math.min(1,(1-t)*18+.02);
      for(let j=0;j<=this.sides;j++){const angle=j/this.sides*Math.PI*2,p=center.clone().addScaledVector(u,Math.cos(angle)*radius).addScaledVector(v,Math.sin(angle)*radius);this.positions.set(p.toArray(),(i*(this.sides+1)+j)*3);}
    }
    this.geometry.attributes.position.needsUpdate=true;this.geometry.computeVertexNormals();
  }
  dispose(){this.mesh.removeFromParent();this.history=[];}
}
