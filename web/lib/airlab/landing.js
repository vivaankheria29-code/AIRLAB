import { TubeLiquid } from './liquid.js';
import { LandingClouds } from './clouds.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AirLab } from './app.js';
import { GesturePointer, DwellSelection, SmoothZoom } from './tracking.js';

export class Landing {
  constructor(renderer, toggleHands, launch) {
    window.__landing=this; this.renderer = renderer; this.oldToneMapping=renderer.toneMapping; renderer.toneMapping=THREE.ACESFilmicToneMapping; this.active = true; this.interacting = false;
    this.root = document.createElement('section'); this.root.id = 'landing';
    this.root.innerHTML = `<h1 class="landing-title">AIRLAB</h1><canvas class="landing-canvas" aria-label="Interactive glass test tube with blue liquid. Enable hands to interact."></canvas><nav class="landing-nav"><button type="button" class="landing-brand" aria-label="Reset test tube">airlab</button><button class="landing-launch">Launch AIRLAB</button></nav><p class="landing-error" role="status"></p>`;
    document.body.append(this.root); document.body.classList.add('landing-active');
    this.canvas = this.root.querySelector('canvas');
    // A second canvas receives the existing renderer's output; no second WebGL context.
    this.ctx = this.canvas.getContext('2d');
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#145783');const sky=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshBasicMaterial({color:0x145783,toneMapped:false}));sky.position.z=-4;this.scene.add(sky);this.skyMesh=sky;
    this.camera = new THREE.PerspectiveCamera(38, innerWidth/innerHeight,.1,40); this.camera.position.z=7;
    const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room,.03); this.scene.environment=this.environment.texture; room.dispose(); pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0xffffff,0x26618a,3)); const sun=new THREE.DirectionalLight(0xffead7,5);sun.position.set(-3,5,4);this.scene.add(sun);
    this.group = new THREE.Group(); this.scene.add(this.group);this.liquid=new TubeLiquid(this.group);
    this.pose={yaw:0,pitch:.38,zoom:1,roll:-Math.PI/6,targetExplode:0,freeRotation:true,pick:()=>null,resetPose:()=>this.reset()};
    this.reset();
    this.pose.onBimanual=(a,b,now)=>{const angle=Math.atan2(b[1]-a[1],b[0]-a[0]),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];if(this.bimanual&&now-this.bimanual.time<.25){let delta=angle-this.bimanual.angle;delta=Math.atan2(Math.sin(delta),Math.cos(delta));this.pose.roll+=delta;this.position.x+=(mid[0]-this.bimanual.mid[0])*.006;this.position.y-=(mid[1]-this.bimanual.mid[1])*.006;}this.bimanual={angle,mid,time:now};};
    // Reuse the application's complete gesture arbitration and smoothing without constructing another tracker.
    this.controls=Object.assign(Object.create(AirLab.prototype),{scene:this.pose,mode:'Explore',prevPinches:new Set(),pointer:new GesturePointer(),selection:new DwellSelection(),zoomControl:new SmoothZoom(),buttons:[],finishStroke(){},handsOn:false});
    const title=document.createElement('canvas'); title.width=2048;title.height=512;const tc=title.getContext('2d');tc.fillStyle='#fff';tc.textAlign='center';tc.textBaseline='middle';tc.font='900 430px Arial';tc.fillText('AIRLAB',1024,270,2000);
    this.titleTexture=new THREE.CanvasTexture(title);this.title=new THREE.Mesh(new THREE.PlaneGeometry(8,2),new THREE.MeshBasicMaterial({map:this.titleTexture,alphaTest:.5,depthWrite:true,toneMapped:false}));this.title.position.z=-1;this.scene.add(this.title);
    this.cloudEffect = new LandingClouds();
    new GLTFLoader().load('/public/models/test-tube.glb',g=>{if(!this.active){g.scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});return;}g.scene.traverse(o=>{if(o.isMesh){o.material.dispose();o.material=new THREE.MeshPhysicalMaterial({color:0xffffff,metalness:0,roughness:.075,transmission:1,thickness:.045,ior:1.46,envMapIntensity:1.2,clearcoat:1,side:THREE.FrontSide});}});this.group.add(g.scene);},undefined,e=>{this.root.querySelector('.landing-error').textContent='The 3D model could not load. Reload to try again.';console.error(e);});
    this.root.querySelector('.landing-launch').onclick=()=>{if(!this.active)return;this.active=false;this.root.inert=true;this.root.classList.add('leaving');document.body.classList.remove('landing-active');launch();document.querySelector('.gallery-subjects .selected')?.focus({preventScroll:true});setTimeout(()=>this.dispose(),650);};
    this.root.querySelector('.landing-brand').onclick=e=>{e.preventDefault();this.reset();};
    this.points=new Map();this.canvas.style.touchAction='none';
    this.canvas.onpointerdown=e=>{this.canvas.setPointerCapture(e.pointerId);this.points.set(e.pointerId,[e.clientX,e.clientY]);this.interacting=true;};
    this.canvas.onpointermove=e=>{const old=this.points.get(e.pointerId);if(!old)return;const before=[...this.points.values()];this.points.set(e.pointerId,[e.clientX,e.clientY]);const after=[...this.points.values()];if(after.length===2){const dist=p=>Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1]);const angle=p=>Math.atan2(p[1][1]-p[0][1],p[1][0]-p[0][0]);this.pose.zoom=THREE.MathUtils.clamp(this.pose.zoom*dist(after)/Math.max(1,dist(before)),.55,2.2);this.pose.roll+=angle(after)-angle(before);}else if(e.shiftKey||e.buttons===2){this.position.x+=(e.clientX-old[0])*.006;this.position.y-=(e.clientY-old[1])*.006;}else{this.pose.yaw+=(e.clientX-old[0])*.008;this.pose.pitch+=(e.clientY-old[1])*.007;}};
    const release=e=>{this.points.delete(e.pointerId);this.interacting=this.points.size>0;};this.canvas.onpointerup=release;this.canvas.onpointercancel=release;this.canvas.onlostpointercapture=release;this.canvas.oncontextmenu=e=>e.preventDefault();this.canvas.ondblclick=()=>this.reset();
    this.canvas.onwheel=e=>{e.preventDefault();this.pose.zoom=THREE.MathUtils.clamp(this.pose.zoom*Math.exp(-e.deltaY*.001),.55,2.2);};
    this.key=e=>{if(this.active&&e.key.toLowerCase()==='r')this.reset();};addEventListener('keydown',this.key);
  }
  reset(){Object.assign(this.pose,{yaw:0,pitch:.38,zoom:1,roll:-Math.PI/6});this.position=new THREE.Vector3();this.liquid?.reset();}
  update(hands,now,on){this.controls.handsOn=on;this.controls.update(hands,now);this.handActive=hands.some(h=>h.pinch);if(hands.filter(h=>h.pinch).length<2)this.bimanual=null;}
  frame(now,app){
    const r=this.renderer,w=innerWidth,h=innerHeight,ratio=Math.min(devicePixelRatio||1,window.__spatial?.pixelRatioMax||1.25),cw=Math.round(w*ratio),ch=Math.round(h*ratio);
    if(this.canvas.width!==cw||this.canvas.height!==ch){this.canvas.width=cw;this.canvas.height=ch;}
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
    const spatial=window.__spatial,passthrough=spatial?.mode==='passthrough'&&app.handsOn;
    if(passthrough){
      this.videoTexture??=new THREE.VideoTexture(spatial.video);this.videoTexture.colorSpace=THREE.SRGBColorSpace;
      const videoAspect=(spatial.video.videoWidth||640)/(spatial.video.videoHeight||480),aspect=w/h,cropX=Math.min(1,aspect/videoAspect),cropY=Math.min(1,videoAspect/aspect);
      this.videoTexture.repeat.set(-cropX,cropY);this.videoTexture.offset.set(.5+cropX/2,.5-cropY/2);
      this.skyMesh.material.map=this.videoTexture;this.skyMesh.material.color.set(0xffffff);
      const height=2*Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2))*11;this.skyMesh.scale.set(height*aspect/100,height/100,1);
      this.scene.background=null;
    }else{this.skyMesh.material.map=null;this.skyMesh.material.color.set(0x145783);this.skyMesh.scale.setScalar(1);this.scene.background=new THREE.Color(0x145783);}
    if(this.lastPassthrough!==passthrough){this.skyMesh.material.needsUpdate=true;this.lastPassthrough=passthrough;}

    const quiet=matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.firstFrame??=now;
    const intro=quiet||this.interacting||this.handActive?0:Math.max(0,1-(now-this.firstFrame)/1.35)**3;
    this.title.scale.setScalar(Math.min(1,.65*w/h)*(1-.18*intro));
    this.title.position.y=-intro*.55;this.title.visible=true;
    this.group.rotation.set(this.pose.pitch,this.pose.yaw,this.pose.roll);this.group.scale.setScalar(this.pose.zoom*(Math.min(1,1.26*w/h)));this.group.position.copy(this.position);
    this.group.rotation.z+=intro*.64;
    this.group.position.y+=intro*1.45;
    if(!this.interacting&&!this.handActive&&!quiet){this.group.position.y+=Math.sin(now*.65)*.055;this.group.rotation.y+=Math.sin(now*.22)*.08;}
    this.group.updateMatrixWorld();this.liquid.update(this.group,now);
    const size=r.getSize(new THREE.Vector2());if(size.x!==w||size.y!==h||r.getPixelRatio()!==ratio){r.setPixelRatio(ratio);r.setSize(w,h,false);}r.render(this.scene,this.camera);if(!passthrough)this.cloudEffect.render(r,now,w,h);this.ctx.drawImage(r.domElement,0,0,cw,ch);
  }
  dispose(){this.renderer.toneMapping=this.oldToneMapping;removeEventListener('keydown',this.key);this.scene.traverse(o=>{o.geometry?.dispose();for(const m of [].concat(o.material||[]))m.dispose();});this.videoTexture?.dispose();this.liquid.dispose();this.cloudEffect.dispose();this.environment.dispose();this.titleTexture.dispose();this.root.remove();}
}
