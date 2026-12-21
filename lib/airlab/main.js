import { AppSky } from './app-sky.js';
import { Landing } from './landing.js';
import { Scene, W, H } from './scene.js';
import { buildModels } from './models.js';
import { GalleryAirLab } from './gallery.js';
import { Catalogue } from './library.js';
import { Hands, startHands, startPose } from './tracking.js';
import { SpatialInterface } from './immersive.js';

// Started once from components/AirLab.tsx after the page shell has rendered.
// The lab drives its own DOM (by element id) exactly as the static site did.
let booted=null;
export function bootAirLab(){
  booted??=run();
  return booted;
}

async function run(){
  const $=id=>document.getElementById(id),stage=$('stage');
  function toast(text,ms=6000){let node=$('toast');if(!node){node=document.createElement('div');node.id='toast';node.setAttribute('role','status');document.body.append(node);}node.textContent=text;node.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>node.hidden=true,ms);}
  let scene;
  try{scene=new Scene($('gl'),buildModels());}catch(error){throw new Error('AIRLAB needs WebGL. Please use a browser and graphics driver with WebGL support.',{cause:error});}
  const catalogue=new Catalogue();await catalogue.init();
  const app=new GalleryAirLab(scene,{buttons:$('buttons'),inspector:$('inspector'),challenge:$('challenge'),message:$('message'),status:$('status'),mode:$('mode'),modelName:$('model-name'),subtitle:$('subtitle'),onHands:()=>toggleHands(),legend:$('legend'),camera:$('camera'),wsTitle:$('ws-title'),disclaimer:$('disclaimer'),attribution:$('attribution'),library:$('library'),libButtons:$('lib-buttons'),libDetail:$('lib-detail'),libCount:$('lib-count'),libMessage:$('lib-message'),libSearch:$('lib-search')},catalogue);
  app.gestureDOMHandled=true;
  const overlay=$('overlay').getContext('2d'),cursorCtx=$('cursor').getContext('2d'),video=$('video'),reader=new Hands();
  let recognizer=null,stream=null,pose=null,poseLoading=false,cameraGeneration=0,poseGeneration=0,lastVideoTime=-1,lastPoseVideoTime=-1,nextDetection=0,nextPose=0,lastInference=0,lastHands=[];
  const spatial=new SpatialInterface(app,video,toggleHands);window.__spatial=spatial;
  let appSky;
  const landing=new Landing(scene.renderer,toggleHands,()=>{app.update([],performance.now()/1000);appSky=new AppSky();fit();});
  let scale=1;
  function fit(){const portrait=app.showcasing&&innerHeight>innerWidth;scale=portrait?innerWidth/W:Math.min(innerWidth/W,innerHeight/H);const height=portrait?innerHeight/scale:H;stage.style.setProperty('--screen-height',innerHeight/scale+'px');stage.style.height=height+'px';stage.style.transform=`translate(${(innerWidth-W*scale)/2}px, ${(innerHeight-height*scale)/2}px) scale(${scale})`;const ratio=Math.min(spatial.pixelRatioMax,Math.max(.9,scale*(devicePixelRatio||1)));scene.setSize(Math.min(spatial.pixelRatioMax,scale*(devicePixelRatio||1)));for(const [canvas,ctx]of[[$('overlay'),overlay],[$('cursor'),cursorCtx]]){canvas.width=Math.round(W*ratio);canvas.height=Math.round(H*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);}}
  addEventListener('resize',fit);addEventListener('airlab-layout',fit);fit();

  // Accessible pointer and touch fallback; all controls also accept hand dwell/pinch.
  const stagePoint=e=>{const r=stage.getBoundingClientRect();return[(e.clientX-r.left)/scale,(e.clientY-r.top)/scale];};
  stage.addEventListener('pointerdown',e=>{if(e.target.closest('input,select,button,option,#tutor-log'))return;stage.setPointerCapture(e.pointerId);if(app.showcasing&&e.pointerType==='touch')app.galleryTouch('down',e.pointerId,...stagePoint(e));else app.mouse('down',...stagePoint(e));});
  stage.addEventListener('pointermove',e=>{if(app.showcasing&&e.pointerType==='touch')app.galleryTouch('move',e.pointerId,...stagePoint(e));else app.mouse('move',...stagePoint(e));});
  const release=e=>{if(app.showcasing&&e.pointerType==='touch')app.galleryTouch('up',e.pointerId,...stagePoint(e));else app.mouse('up',...stagePoint(e));};stage.addEventListener('pointerup',release);stage.addEventListener('pointercancel',release);
  stage.addEventListener('wheel',e=>{if(e.target.closest('#tutor'))return;e.preventDefault();app.mouse('wheel',...stagePoint(e),e.deltaY);},{passive:false});
  addEventListener('keydown',e=>{if(landing.active||!spatial.settings.hidden||e.defaultPrevented||e.target.closest('button,a')&&['Enter',' '].includes(e.key)||/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==='/')e.preventDefault();app.key(e.key.toLowerCase());});

  function stopCamera(){cameraGeneration++;poseGeneration++;stream?.getTracks().forEach(track=>track.stop());video.srcObject?.getTracks().forEach(track=>track.stop());recognizer?.close();pose?.close();recognizer=stream=pose=null;video.srcObject=null;app.handsOn=app.handsLoading=false;poseLoading=false;lastHands=[];reader.tracks=[];spatial.clear();app.update([],performance.now()/1000);if(landing.active)landing.update([],performance.now()/1000,false);app.message='Camera off.';}
  async function toggleHands(){
    if(app.handsLoading){if(video.srcObject)stopCamera();return;}
    if(app.handsOn){stopCamera();return;}
    const generation=++cameraGeneration;app.handsLoading=true;
    try{const opened=await startHands(video);if(generation!==cameraGeneration){opened.stream.getTracks().forEach(track=>track.stop());opened.recognizer.close();return;}recognizer=opened.recognizer;stream=opened.stream;app.handsOn=true;lastVideoTime=-1;nextDetection=0;lastInference=performance.now()/1000;for(const track of stream.getTracks())track.addEventListener('ended',()=>{if(generation===cameraGeneration)stopCamera();},{once:true});app.message='Hands ready.';if(spatial.showPose)ensurePose();}
    catch(error){if(generation===cameraGeneration){stopCamera();toast(error.message||'Hand tracking could not start.');}}
    finally{if(generation===cameraGeneration)app.handsLoading=false;}
  }
  async function ensurePose(){
    if(!app.handsOn||!spatial.showPose||pose||poseLoading)return;
    const generation=++poseGeneration;poseLoading=true;spatial.settings.querySelector('.spatial-feedback').textContent='Loading body tracking…';
    try{const detector=await startPose();if(generation!==poseGeneration||!app.handsOn||!spatial.showPose){detector.close();return;}pose=detector;lastPoseVideoTime=-1;nextPose=0;spatial.settings.querySelector('.spatial-feedback').textContent='Body tracking ready.';}
    catch(error){if(generation===poseGeneration){spatial.settings.querySelector('.spatial-feedback').textContent='Body tracking could not load. Toggle it off and on to retry.';console.warn('Pose tracking unavailable:',error);}}
    finally{if(generation===poseGeneration)poseLoading=false;}
  }
  addEventListener('airlab-pose',()=>{if(spatial.showPose)ensurePose();else{poseGeneration++;pose?.close();pose=null;poseLoading=false;spatial.poseFrames=[];}});
  addEventListener('airlab-calibrate',()=>{reader.tracks=[];app.zoomControl.reset();app.manip=null;});
  addEventListener('airlab-reset-model',()=>{if(landing.active)landing.reset();else{app.activate('reset');app.galleryOffset.set(0,0,0);}});
  addEventListener('airlab-library-tools',()=>{if(landing.active)landing.root.querySelector('.landing-launch').click();app.libraryOpen=true;app.galleryAction('tools');});
  addEventListener('pagehide',e=>{stopCamera();app.finishStroke();if(!e.persisted)appSky?.dispose();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){dispatchHands([],performance.now()/1000);spatial.receiveHands([],performance.now()/1000);}else{lastVideoTime=lastPoseVideoTime=-1;nextDetection=nextPose=0;}});

  function toStageHands(hands){const r=stage.getBoundingClientRect(),point=p=>[(p[0]/W*innerWidth-r.left)/r.width*W,(p[1]/H*innerHeight-r.top)/r.height*H];return hands.map(hand=>({...hand,tip:point(hand.tip),pinchPoint:point(hand.pinchPoint),nib:point(hand.nib),palm:point(hand.palm)}));}
  function dispatchHands(hands,now){
    spatial.receiveHands(hands,now);const consumed=spatial.routeHands(hands,now);
    if(app.ui.modal||!spatial.settings.hidden)return;
    if(landing.active)landing.update(consumed?[]:hands,now,app.handsOn);
    else app.update(consumed?[]:toStageHands(hands),now);
  }
  let last=performance.now();
  function loop(time){
    const now=time/1000,dt=Math.min(.1,(time-last)/1000);last=time;
    if(!document.hidden){
      if(app.handsOn&&recognizer&&video.readyState>=2){
        if(video.currentTime!==lastVideoTime&&now>=nextDetection){lastVideoTime=video.currentTime;const begin=performance.now();try{const result=recognizer.recognizeForVideo(video,time);lastHands=reader.read(result,app.strokeOwner,true,now,p=>spatial.screenPoint(p),app.ui.modal||!spatial.settings.hidden);if(spatial.mode==='passthrough')lastHands=lastHands.filter(h=>h.tip[0]>=0&&h.tip[0]<=W&&h.tip[1]>=0&&h.tip[1]<=H);dispatchHands(lastHands,now);lastInference=now;}catch(error){console.warn('Hand tracking frame skipped:',error);}nextDetection=now+Math.max(1/spatial.handHz,(performance.now()-begin)/1000*1.3);}
        if(now-lastInference>.3){lastHands=[];dispatchHands([],now);}
        if(pose&&spatial.showPose&&video.currentTime!==lastPoseVideoTime&&now>=nextPose){lastPoseVideoTime=video.currentTime;const begin=performance.now();try{spatial.receivePose(pose.detectForVideo(video,time),now);}catch(error){console.warn('Pose frame skipped:',error);}nextPose=now+Math.max(1/(dt>.045?Math.min(4,spatial.poseHz):spatial.poseHz),(performance.now()-begin)/1000*3);}
      }
      if(spatial.settings.hidden){
        if(landing.active)landing.frame(now,app);
        else{appSky?.render(now);app.frame(dt,now,overlay,cursorCtx);}
      }
      spatial.render(now);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  // Hands and camera are on by default; the camera button still turns them off.
  toggleHands();
  window.__airlab={app,scene,spatial,landing,dispatchHands,stopCamera,toggleHands,ensurePose,toStageHands};
  return window.__airlab;
}
