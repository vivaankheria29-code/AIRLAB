import * as T from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const surface=(color,metalness=.06,roughness=.32)=>new T.MeshStandardMaterial({color,metalness,roughness});
const ball=(p,r,n=64)=>new T.SphereGeometry(r,n,n/2).translate(...p);
function rod(a,b,r,n=24){
  const dir=b.clone().sub(a), mid=a.clone().lerp(b,.5);
  return new T.CylinderGeometry(r,r,dir.length(),n).applyQuaternion(new T.Quaternion().setFromUnitVectors(vec(0,1),dir.normalize())).translate(...mid);
}
function part(id,name,description,geometry,material,spread,anchor){
  const g=Array.isArray(geometry)?mergeGeometries(geometry):geometry;
  if(!g.attributes.normal)g.computeVertexNormals();
  g.computeBoundingBox();
  const center=g.boundingBox.getCenter(vec());
  g.translate(-center.x,-center.y,-center.z);
  const positions=g.attributes.position.array;
  return {id,name,description,color:material.color.clone().convertLinearToSRGB().toArray(),
    object:new T.Mesh(g,material),center:center.toArray(),spread,anchor:anchor.clone().sub(center).toArray(),
    mesh:{positions,indices:g.index?.array??Uint32Array.from({length:positions.length/3},(_,i)=>i)}};
}

async function cortex(bytes){
  await MeshoptDecoder.ready;
  let offset=0;
  const parts=[-1,1].map(sign=>{
    const header=new DataView(bytes.buffer,bytes.byteOffset+offset,16);
    const [v,f,a,b]=[0,4,8,12].map(i=>header.getUint32(i,true));
    offset+=16;
    if(v>200000||f>1200000||offset+a+b>bytes.length)throw Error('Invalid cortical mesh');
    const data=new Int16Array(v*4),indices=new Uint32Array(f);
    MeshoptDecoder.decodeGltfBuffer(new Uint8Array(data.buffer),v,8,bytes.subarray(offset,offset+a),'ATTRIBUTES');
    offset+=a;
    MeshoptDecoder.decodeGltfBuffer(new Uint8Array(indices.buffer),f,4,bytes.subarray(offset,offset+b),'TRIANGLES');
    offset+=b;
    const positions=new Float32Array(3*v);
    for(let i=0;i<v;i++){
      positions[3*i]=data[i*4]/16384;
      positions[3*i+1]=data[i*4+2]/16384;
      positions[3*i+2]=-(data[i*4+1]/256+15)/64;
    }
    const g=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(positions,3)).setIndex(new T.BufferAttribute(indices,1));
    g.computeVertexNormals();
    // Darken recessed folds using the signed curvature of adjacent faces.
    const normals=g.attributes.normal.array,shade=new Float32Array(v),count=new Uint16Array(v);
    for(let i=0;i<f;i++){
      const x=indices[i],y=indices[i%3===2?i-2:i+1];
      let dot=0,len=0;
      for(let k=0;k<3;k++){const delta=positions[3*y+k]-positions[3*x+k];dot+=delta*normals[3*x+k];len+=delta*delta;}
      shade[x]+=dot/Math.max(Math.sqrt(len),1e-6);count[x]++;
    }
    const colors=new Float32Array(v*3);
    for(let i=0;i<v;i++)colors.fill(T.MathUtils.clamp(.8-2.3*shade[i]/(count[i]||1),.26,1),3*i,3*i+3);
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    const mat=surface(sign<0?0xf9a58c:0xf58687,0,.51);mat.vertexColors=true;mat.side=T.DoubleSide;
    const side=sign<0?'Left':'Right';
    return part(side,side+' hemisphere','The folded outer surface of the '+side.toLowerCase()+' cerebral hemisphere. The grooves are sulci and the ridges are gyri.',g,mat,[sign*.6,0,0],vec(sign*.64,.42,.58));
  });
  return {parts,view:[.51,-.76],question:'Find the right cerebral hemisphere.',answer:'Right'};
}

// CPK-style element styles: [name, color, radius at caffeine scale, spread direction].
const ELEMENTS={
  C:['Carbon',0x354059,.205,[-.45,.28,0]],N:['Nitrogen',0x376eff,.2,[0,.46,.36]],O:['Oxygen',0xff383a,.19,[.48,.16,0]],
  H:['Hydrogen',0xfaffff,.137,[0,-.55,0]],P:['Phosphorus',0xff8c1a,.23,[.3,-.3,.4]],S:['Sulfur',0xffd23f,.23,[-.3,-.3,.4]],
  FE:['Iron',0xd9783a,.26,[0,0,.6]],CL:['Chlorine',0x3fd16b,.22,[.4,.4,-.3]],F:['Fluorine',0x9be870,.17,[-.4,.4,-.3]],
};
// Rotate points onto their principal axes: longest along x, second along y, thinnest toward the
// camera, so flat rings face the viewer and long chains lie horizontally.
function principalAxes(points){
  const c=points.reduce((a,p)=>a.add(p),vec()).divideScalar(points.length);
  const m=[[0,0,0],[0,0,0],[0,0,0]];
  for(const p of points){const d=[p.x-c.x,p.y-c.y,p.z-c.z];for(let i=0;i<3;i++)for(let j=0;j<3;j++)m[i][j]+=d[i]*d[j];}
  const axes=[];
  for(let n=0;n<2;n++){
    let v=[1,.7,.3];
    for(let it=0;it<100;it++){
      let w=[0,1,2].map(i=>m[i][0]*v[0]+m[i][1]*v[1]+m[i][2]*v[2]);
      for(const a of axes){const d=w[0]*a.x+w[1]*a.y+w[2]*a.z;w=[w[0]-d*a.x,w[1]-d*a.y,w[2]-d*a.z];}
      const l=Math.hypot(...w)||1;v=w.map(x=>x/l);
    }
    axes.push(vec(...v));
  }
  axes.push(axes[0].clone().cross(axes[1]).normalize());
  return points.map(p=>{const d=p.clone().sub(c);return vec(d.dot(axes[0]),d.dot(axes[1]),d.dot(axes[2]));});
}
// Ball-and-stick molecule from ideal coordinates ({atoms:[[el,x,y,z]], bonds:[[i,j,order]]}, 1-based).
function molecule({atoms,bonds},entry){
  const label=(entry?.name||'molecule').toLowerCase();
  const positions=principalAxes(atoms.map(([,x,y,z])=>vec(x,y,z)));
  const box=new T.Box3().setFromPoints(positions),center=box.getCenter(vec()),size=box.getSize(vec());
  // Fill a wide frame: long molecules span the width, compact ones the height.
  const scale=Math.min(3.3/size.x,2.3/Math.max(size.y,.01));
  positions.forEach(p=>p.sub(center).multiplyScalar(scale));
  // Radii were tuned for caffeine (~.43 scale); keep atoms in proportion for larger or smaller molecules.
  const k=Math.min(1.25,Math.max(.62,scale/.43));
  const parts=[],counts={};
  for(const [el] of atoms)counts[el]=(counts[el]||0)+1;
  for(const el of Object.keys(ELEMENTS).filter(e=>counts[e])){
    const [name,color,r,spread]=ELEMENTS[el],points=positions.filter((_,i)=>atoms[i][0]===el);
    parts.push(part(el,name,`${points.length} ${name.toLowerCase()} atom${points.length>1?'s':''} in each ${label} molecule.`,points.map(p=>ball(p,r*k,96)),surface(color,el==='FE'?.6:.12,.21),spread,points[0]));
  }
  const links=[];
  for(const [i,j,order] of bonds){
    const a=positions[i-1],b=positions[j-1],offset=b.clone().sub(a).cross(vec(0,0,1)).normalize().multiplyScalar(.055*k);
    const lanes=order===3?[-1.4,0,1.4]:order===2?[-1,1]:[0];
    for(const sign of lanes)links.push(rod(a.clone().addScaledVector(offset,sign),b.clone().addScaledVector(offset,sign),(order>1?.032:.05)*k,36));
  }
  parts.push(part('bonds','Covalent bonds','Paired rods show double bonds in this representation.',links,surface(0xbfd9ea,.52,.25),[0,0,-.55],positions[bonds[0][0]-1].clone().lerp(positions[bonds[0][1]-1],.5)));
  // Ask about the rarest non-hydrogen element present.
  const target=Object.keys(counts).filter(e=>e!=='H'&&ELEMENTS[e]).sort((a,b)=>counts[a]-counts[b])[0]||'C';
  const [tname]=ELEMENTS[target];
  return {parts,view:[.19,-.25],question:`Find the ${tname.toLowerCase()} atom${counts[target]>1?'s':''}.`,answer:target};
}

function dna(rows){
  const groups=new Map(),paths={A:[],B:[]};
  const atoms=rows.map(([chain,index,base,name,x,y,z])=>{
    const p=vec(x-15,z-10,21-y).multiplyScalar(.067).applyAxisAngle(vec(0,0,1),-.54);
    if(name==='P'||name==="O5'"&&!paths[chain].length||name==="O3'"&&(index===12||index===24))paths[chain].push(p);
    const key=name.includes("'")||['P','OP1','OP2'].includes(name)?'strand'+chain:base;
    if(!groups.has(key))groups.set(key,{pieces:[],anchor:p});
    groups.get(key).pieces.push(ball(p,name==='P'?.081:.046,22));
    return {chain,index,key,p};
  });
  for(let i=0;i<atoms.length;i++){
    const a=atoms[i];
    for(let j=i+1;j<Math.min(i+36,atoms.length);j++){
      const b=atoms[j];
      if(a.chain!==b.chain||a.p.distanceTo(b.p)>.116)continue;
      const mid=a.p.clone().lerp(b.p,.5);
      for(const atom of [a,b])groups.get(atom.key).pieces.push(rod(atom.p,mid,.032,12));
    }
  }
  for(const [chain,points] of Object.entries(paths)){
    const path=new T.CatmullRomCurve3(points);
    groups.get('strand'+chain).pieces.push(new T.TubeGeometry(path,192,.068,20,false));
  }
  const defs={
    strandA:['Backbone A',0x20d6ec,[-.68,0,0]],strandB:['Backbone B',0xffae37,[.68,0,0]],
    A:['Adenine',0x86e981,[-.28,.45,0]],T:['Thymine',0xef579a,[.28,-.45,0]],
    G:['Guanine',0xb99aff,[0,0,.58]],C:['Cytosine',0xff7552,[0,0,-.58]]
  };
  const parts=Array.from(groups,([key,{pieces,anchor}])=>{
    const [name,color,spread]=defs[key],partner={A:'thymine',T:'adenine',C:'guanine',G:'cytosine'}[key];
    return part(key,name,partner?name+' pairs with '+partner+' in this DNA double helix.':'Alternating sugar and phosphate groups form the outer chain of this strand.',pieces,surface(color,.09,.29),spread,anchor);
  });
  return {parts,view:[.08,-.14],question:'Which base pairs with adenine?',answer:'T'};
}

function cradle({radius:r,length,angle}){
  const parts=[],frame=[],strings=[],feet=[],balls=[];
  const base=new RoundedBoxGeometry(3.22,.19,1.45,12,.078).translate(0,-.98,0);
  parts.push(part('plinth','Base','The weighted base keeps the frame stationary.',base,surface(0x17304c,.5,.22),[0,-.44,0],vec(1,-.92,.71)));
  for(const z of [-.51,.51]){
    const path=new T.CurvePath();
    path.add(new T.LineCurve3(vec(-1.39,-.9,z),vec(-1.39,.68,z)));
    path.add(new T.QuadraticBezierCurve3(vec(-1.39,.68,z),vec(-1.39,.93,z),vec(-1.14,.93,z)));
    path.add(new T.LineCurve3(vec(-1.14,.93,z),vec(1.14,.93,z)));
    path.add(new T.QuadraticBezierCurve3(vec(1.14,.93,z),vec(1.39,.93,z),vec(1.39,.68,z)));
    path.add(new T.LineCurve3(vec(1.39,.68,z),vec(1.39,-.9,z)));
    frame.push(new T.TubeGeometry(path,192,.049,32,false));
    for(const x of [-1.39,1.39])feet.push(new T.CylinderGeometry(.085,.115,.12,64).translate(x,-.83,z));
  }
  for(let i=-2;i<=2;i++){
    const a=i===-2?angle:0,x=2*i*r;
    const p=vec(x-length*Math.sin(a),.93-length*Math.cos(a),0);
    balls.push(ball(p,r,144));
    for(const z of [-.51,.51]){
      strings.push(rod(vec(x,.93,z),p,.007,12));
      feet.push(new T.CylinderGeometry(.067,.067,.069,64).rotateZ(Math.PI/2).translate(x,.93,z));
    }
  }
  parts.push(part('frame','Frame','The two rails keep each pair of wires at a fixed height.',frame,surface(0xd5eaff,.89,.16),[0,.48,0],vec(1.39,.26,.51)),
    part('mounts','Mounts','The brass collars locate the suspension points and secure the rails.',feet,surface(0xf8b352,.78,.23),[0,.22,.34],vec(.45,.93,.51)),
    part('wires','Suspension wires','Two wires constrain each ball to swing in the same plane.',strings,surface(0xf8fcff,.16,.33),[0,.15,-.38],vec(0,.39,.31)),
    part('raised','Raised ball','Lifting this ball stores gravitational potential energy. It gains speed on the way down.',balls.shift(),surface(0xfab548,.85,.15),[-.48,0,0],vec(-1.68,-.16,.2)),
    part('row','Resting balls','During impact, the touching spheres transfer momentum and energy along the row.',balls,surface(0xe3f0ff,.9,.13),[.5,0,0],vec(.45,-.43,.2)));
  return {parts,view:[.26,.49],question:'Find the ball with the most gravitational potential energy.',answer:'raised'};
}

async function mars(bytes){
  const url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
  let map;
  try {map=await new T.TextureLoader().loadAsync(url);}finally{URL.revokeObjectURL(url);}
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const mat=surface(0xffffff,0,.91);mat.map=map;
  const front=part('front','Surface','Viking imagery reveals contrasts between bright dust and darker terrain. Use Cutaway to see the interior.',new T.SphereGeometry(1.3,224,224,0,Math.PI),mat,[0,0,.76],vec(.6,.2,1.12));
  front.shell=true;
  const rear=part('rear','Far hemisphere','The other half of the same surface map. Rotate the globe to inspect it.',new T.SphereGeometry(1.3,224,224,Math.PI,Math.PI),mat.clone(),[0,0,-.76],vec(-.8,.3,-.97));
  const ring=(a,b)=>new T.RingGeometry(a,b,256,8);
  const parts=[front,rear,
    part('crust','Crust','The thin rocky outer layer, enlarged here for visibility.',ring(1.215,1.3),surface(0x853620),[0,0,-.34],vec(-1.25,0,0)),
    part('mantle','Mantle','A layer of silicate rock surrounds the core.',ring(.66,1.215),surface(0xec7135),[0,0,0],vec(.84,.24,0)),
    part('core','Core','The metallic center of Mars. The layers are schematic.',new T.CircleGeometry(.66,256),surface(0xffc24b),[0,0,.38],vec(0,0,0))];
  for(const layer of parts.slice(2))layer.interior=true;
  return {parts,view:[.17,-.28],question:'Use Cutaway to find the metallic center.',answer:'core'};
}

export async function buildFeatured(bytes,entry){
  // featured:<type> or featured:<type>:<name>, e.g. featured:molecule:glucose.
  const type=entry.id.split(':')[1];
  const build={dna,caffeine:molecule,molecule,cortex,cradle,mars}[type];
  if(!build)throw new Error(`Unknown featured model type: ${type}`);
  const model=await build(type==='mars'||type==='cortex'?bytes:JSON.parse(new TextDecoder().decode(bytes)),entry);
  const triangles=model.parts.reduce((sum,p)=>sum+p.mesh.indices.length/3,0);
  return {...model,id:entry.id,name:entry.name,subtitle:entry.description,attribution:entry,zoom:1,triangles};
}
