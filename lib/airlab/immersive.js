import { GesturePointer, DwellSelection, HAND_EDGES, screenPoint, handSettings, setHandSettings } from './tracking.js';

export const POSE_EDGES=[[0,1],[1,2],[2,3],[0,4],[4,5],[5,6],[9,10],[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,29],[29,31],[28,30],[30,32]];
export function coverPoint(point,videoWidth,videoHeight,width,height){const scale=Math.max(width/videoWidth,height/videoHeight);return [point.x*videoWidth*scale-(videoWidth*scale-width)/2,point.y*videoHeight*scale-(videoHeight*scale-height)/2];}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const handSVG='<svg viewBox="0 0 40 44" aria-hidden="true"><path d="M14 25V7c0-5 7-5 7 0v13-6c0-4 6-4 6 0v7-4c0-4 6-4 6 0v7-2c0-4 6-4 6 0v9c0 9-5 13-13 13-7 0-11-4-14-9l-7-10c-3-4 2-8 5-5l4 5Z"/></svg>';

export class SpatialInterface {
  constructor(app,video,toggleCamera){
    this.app=app;this.video=video;this.toggleCamera=toggleCamera;this.mode='sky';this.showHands=true;this.showPose=false;this.handHz=30;this.poseHz=8;this.pixelRatioMax=1.25;
    this.pointer=new GesturePointer();this.selection=new DwellSelection();this.previousPinches=new Set();this.targetIds=new WeakMap();this.nextId=1;this.handFrames=new Map();this.poseFrames=[];this.lastHandTime=-Infinity;this.lastPoseTime=-Infinity;this.cursor=[640,360];this.locked=false;this.cooldown=0;
    try{const saved=JSON.parse(localStorage.getItem('airlab-spatial-settings')||'{}');for(const key of ['showHands','showPose'])if(typeof saved[key]==='boolean')this[key]=saved[key];}catch{}
    video.className='spatial-video';document.body.prepend(video);video.setAttribute('aria-hidden','true');
    this.canvas=document.createElement('canvas');this.canvas.id='spatial-landmarks';this.canvas.setAttribute('aria-hidden','true');document.body.append(this.canvas);this.ctx=this.canvas.getContext('2d');
    this.handCursor=document.getElementById('spatial-hand-cursor')||document.createElement('div');this.handCursor.id='spatial-hand-cursor';this.handCursor.innerHTML=handSVG+'<svg class="spatial-progress" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/></svg><span></span>';this.handCursor.setAttribute('aria-hidden','true');document.body.append(this.handCursor);
    this.toolbar=document.createElement('nav');this.toolbar.id='spatial-toolbar';this.toolbar.setAttribute('aria-label','Environment and camera');this.toolbar.innerHTML='<button id="spatial-camera" type="button">Enable hands</button><button id="spatial-mode" type="button" aria-label="Sky / Passthrough" aria-pressed="false">Sky / Passthrough</button><button id="spatial-settings-open" type="button">Settings</button><span id="spatial-status" role="status" aria-live="polite">Camera off</span>';document.body.append(this.toolbar);
    this.toolbar.querySelector('#spatial-camera').onclick=()=>toggleCamera();this.toolbar.querySelector('#spatial-mode').onclick=()=>this.toggleEnvironment();this.toolbar.querySelector('#spatial-settings-open').onclick=()=>this.openSettings();
    this.settings=document.createElement('section');this.settings.id='spatial-settings';this.settings.hidden=true;this.settings.setAttribute('role','dialog');this.settings.setAttribute('aria-modal','true');this.settings.setAttribute('aria-label','Tracking and environment settings');
    this.settings.innerHTML='<header><h2>Hands & environment</h2><button data-close>Close</button></header><p class="spatial-note">Camera footage stays on your device. No recording or uploads.</p><div class="spatial-setting"><label>Hand skeleton</label><button data-setting="showHands"></button></div><div class="spatial-setting"><label>Body skeleton</label><button data-setting="showPose"></button></div><div class="spatial-setting"><label>Hand detection rate</label><button data-rate="handHz" data-step="-5">Less</button><output data-output="handHz"></output><button data-rate="handHz" data-step="5">More</button></div><div class="spatial-setting"><label>Body detection rate</label><button data-rate="poseHz" data-step="-1">Less</button><output data-output="poseHz"></output><button data-rate="poseHz" data-step="1">More</button></div><div class="spatial-setting"><label>Sky hand-only reach</label><button data-hand="sensitivity" data-step="-1">Less</button><output data-output="sensitivity"></output><button data-hand="sensitivity" data-step="1">More</button></div><div class="spatial-setting"><label>Hand smoothing</label><button data-hand="smoothing" data-step="-1">Less</button><output data-output="smoothing"></output><button data-hand="smoothing" data-step="1">More</button></div><div class="spatial-setting"><label>Graphics quality</label><button data-quality="1">Low</button><button data-quality="1.25">Balanced</button><button data-quality="2">High</button></div><div class="spatial-actions"><button data-calibrate>Reset calibration</button><button data-reset-model>Reset model</button><button data-tools>Search & offline models</button></div><p class="spatial-note">Passthrough and body overlays follow the mirrored camera exactly. Sensitivity changes the reach area in hand-only Sky Mode.</p><p class="spatial-feedback" role="status"></p>';
    for(const row of this.settings.querySelectorAll('.spatial-setting')){
      const name=row.querySelector('label').textContent;
      for(const b of row.querySelectorAll('button'))b.setAttribute('aria-label',b.dataset.setting?name:name+' '+b.textContent);
    }
    this.settings.onkeydown=e=>{
      if(e.key!=='Tab')return;
      const buttons=[...this.settings.querySelectorAll('button:enabled')];
      if(e.shiftKey&&e.target===buttons[0]){e.preventDefault();buttons.at(-1).focus();}
      else if(!e.shiftKey&&e.target===buttons.at(-1)){e.preventDefault();buttons[0].focus();}
    };
    document.body.append(this.settings);this.settings.querySelector('[data-close]').onclick=()=>this.closeSettings();
    for(const button of this.settings.querySelectorAll('[data-setting]'))button.onclick=()=>{const key=button.dataset.setting;this[key]=!this[key];this.save();this.syncSettings();if(key==='showPose'){this.pointer=new GesturePointer();this.selection.reset();this.blockedPoint=null;dispatchEvent(new CustomEvent('airlab-pose',{detail:this.showPose}));}};
    for(const button of this.settings.querySelectorAll('[data-rate]'))button.onclick=()=>{const key=button.dataset.rate;this[key]=clamp(this[key]+Number(button.dataset.step),key==='handHz'?15:3,key==='handHz'?45:12);this.syncSettings();};
    for(const button of this.settings.querySelectorAll('[data-hand]'))button.onclick=()=>{const key=button.dataset.hand;setHandSettings({[key]:handSettings[key]+Number(button.dataset.step)});this.syncSettings();};
    for(const button of this.settings.querySelectorAll('[data-quality]'))button.onclick=()=>{this.pixelRatioMax=Number(button.dataset.quality);dispatchEvent(new Event('airlab-layout'));this.syncSettings();};
    this.settings.querySelector('[data-calibrate]').onclick=()=>{setHandSettings({sensitivity:5,smoothing:5});this.pointer=new GesturePointer();this.selection.reset();dispatchEvent(new Event('airlab-calibrate'));this.syncSettings();};
    this.settings.querySelector('[data-reset-model]').onclick=()=>{dispatchEvent(new Event('airlab-reset-model'));this.closeSettings();};
    this.settings.querySelector('[data-tools]').onclick=()=>{this.closeSettings();dispatchEvent(new Event('airlab-library-tools'));};
    addEventListener('airlab-settings',()=>this.openSettings());addEventListener('keydown',e=>{if(e.key==='Escape'&&!this.settings.hidden){e.stopImmediatePropagation();this.closeSettings();}});
    this.keyboard=document.createElement('section');this.keyboard.id='spatial-keyboard';this.keyboard.hidden=true;this.keyboard.setAttribute('aria-label','Gesture text entry');document.body.append(this.keyboard);
    for(const key of '1234567890QWERTYUIOPASDFGHJKLZXCVBNM'.split('').concat(['-','.','Space','Backspace','Submit','Done'])){const b=document.createElement('button');b.type='button';b.textContent=key;b.onpointerdown=e=>e.preventDefault();b.onclick=()=>this.typeKey(key);this.keyboard.append(b);}
    document.addEventListener('focusin',e=>{if(this.app.handsOn&&e.target.matches('input[type=search],input[type=text],input:not([type])')&&!e.target.disabled){this.textInput=e.target;this.keyboard.hidden=false;
      requestAnimationFrame(()=>{if(!this.keyboard.hidden)this.textInput?.scrollIntoView({block:'nearest'});});}});
    this.syncSettings();this.render(performance.now()/1000);
  }
  save(){try{localStorage.setItem('airlab-spatial-settings',JSON.stringify({showHands:this.showHands,showPose:this.showPose}));}catch{}}
  syncSettings(){for(const key of ['showHands','showPose']){const button=this.settings.querySelector(`[data-setting=${key}]`);button.textContent=this[key]?'On':'Off';button.setAttribute('aria-pressed',String(this[key]));}for(const key of ['handHz','poseHz','sensitivity','smoothing'])this.settings.querySelector(`[data-output=${key}]`).textContent=key in handSettings?handSettings[key]:this[key];for(const b of this.settings.querySelectorAll('[data-quality]'))b.setAttribute('aria-pressed',String(Number(b.dataset.quality)===this.pixelRatioMax));}
  openSettings(){this.previousFocus=document.activeElement;this.settings.hidden=false;this.syncSettings();this.settings.querySelector('[data-close]').focus();}
  closeSettings(){this.settings.hidden=true;this.dismissInput();this.previousFocus?.focus?.();}
  typeKey(key){const input=this.textInput;if(!input?.isConnected){this.keyboard.hidden=true;return;}if(key==='Done'){this.keyboard.hidden=true;input.blur();return;}if(key==='Submit'){this.keyboard.hidden=true;input.form?.requestSubmit();return;}if(key==='Backspace')input.value=input.value.slice(0,-1);else if(input.maxLength<0||input.value.length<input.maxLength)input.value+=key==='Space'?' ':key.toLowerCase();input.dispatchEvent(new Event('input',{bubbles:true}));}
  async toggleEnvironment(){if(this.mode==='sky'&&!this.app.handsOn){await this.toggleCamera();if(!this.app.handsOn)return;}this.setMode(this.mode==='sky'?'passthrough':'sky');}
  setMode(mode){this.mode=mode;document.body.classList.toggle('passthrough-mode',mode==='passthrough');this.toolbar.querySelector('#spatial-mode').setAttribute('aria-pressed',String(mode==='passthrough'));this.pointer=new GesturePointer();this.selection.reset();this.locked=false;}
  screenPoint(point){if(this.mode==='sky'&&!this.showPose)return screenPoint(point.x,point.y);const [x,y]=coverPoint(point,this.video.videoWidth||640,this.video.videoHeight||480,innerWidth,innerHeight);return [x/innerWidth*1280,y/innerHeight*720];}
  viewportPoint(point){const [x,y]=this.screenPoint(point);return [x/1280*innerWidth,y/720*innerHeight];}
  receiveHands(hands,now){this.hands=hands;if(hands.length){this.lastHandTime=now;for(const hand of hands)this.handFrames.set(hand.key,{points:hand.landmarks.map(p=>this.viewportPoint(p)),seen:now,display:this.handFrames.get(hand.key)?.display});}this.lastHands=hands;}
  receivePose(result,now){this.lastPoseTime=now;this.poseFrames=(result.landmarks||[]).map((points,i)=>({points:points.map(p=>((p.visibility??1)>=.55&&(p.presence??1)>=.55&&Number.isFinite(p.x)&&Number.isFinite(p.y))?this.viewportPoint({x:1-p.x,y:p.y}):null),display:this.poseFrames[i]?.display}));}
  clear(){this.hands=[];this.lastHandTime=-Infinity;this.handFrames.clear();this.poseFrames=[];this.selection.reset();this.previousPinches.clear();this.blockedPoint=null;this.locked=false;this.options?.remove();this.options=null;this.keyboard.hidden=true;this.setHover(null);this.app.cursor=null;this.setMode('sky');}
  dismissInput(){
    this.scrollDrag=null;this.keyboard.hidden=true;this.textInput=null;
    this.options?.remove();this.options=null;this.setHover(null);
    this.selection.reset();
  }
  targetAt(point){
    const x=point[0]/1280*innerWidth,y=point[1]/720*innerHeight;if(x<0||y<0||x>innerWidth||y>innerHeight)return null;
    const target=document.elementFromPoint(x,y)?.closest('button,a[href],select,input[type=search],input[type=text],input:not([type])');
    if(!target||target.disabled)return null;
    if(this.options)return this.options.contains(target)?target:null;
    if(this.keyboard.contains(target))return target;
    if(!this.settings.hidden)return this.settings.contains(target)?target:null;
    if(this.app.ui.modal&&!this.app.ui.root.contains(target))return null;
    return target;
  }
  targetId(target){const scope=this.options?.contains(target)?'options':this.settings.contains(target)?'settings':this.keyboard.contains(target)?'keyboard':this.app.ui.root.contains(target)?'tools-'+this.app.ui.kind+'-'+this.app.ui.tab:'app';const d=target.dataset,key=d.entry||d.part||d.tab||d.gallery||d.action||d.setting||(d.rate?d.rate+':'+d.step:null)||(d.hand?d.hand+':'+d.step:null)||d.quality||target.id||target.getAttribute('aria-label')||target.textContent.trim();return scope+':'+key;}
  routeHands(hands,now){
    if(!hands.length){this.scrollDrag=null;this.selection.miss(now);this.previousPinches.clear();this.locked=false;this.blockedPoint=null;this.setHover(null);return false;}
    const tools=this.app.ui.opened||!this.settings.hidden;
    const hand=hands.find(h=>h.key===this.pointer.owner)||hands[0];
    this.cursor=this.pointer.update(hand,now,tools?.055:.15);const pinches=new Set(hands.filter(h=>h.pinch).map(h=>h.key)),rising=hand.pinch&&!this.previousPinches.has(hand.key);this.previousPinches=pinches;
    const target=this.targetAt(this.cursor),modalOpen=!this.settings.hidden||this.app.ui.modal||!!this.options||!this.keyboard.hidden;
    if(!tools||!hand.pinch||pinches.size!==1||this.scrollDrag?.owner!==hand.key)this.scrollDrag=null;
    if(tools&&rising&&!target&&pinches.size===1){
      const [x,y]=this.cursor;
      let panel=document.elementFromPoint(x*innerWidth/1280,y*innerHeight/720)
        ?.closest('.modern-structures,#tutor-log,.modern-dialog,#spatial-settings,#spatial-options');
      if(panel&&panel.scrollHeight<=panel.clientHeight)panel=panel.closest('.modern-dialog');
      if(panel&&panel.scrollHeight>panel.clientHeight){
        this.scrollDrag={panel,owner:hand.key,start:y,top:panel.scrollTop};
        this.selection.reset();this.blockedPoint=null;this.setHover(null);
      }
    }
    if(this.scrollDrag){
      const {panel,start,top}=this.scrollDrag;
      panel.scrollTop=top+(start-this.cursor[1])*innerHeight/720;
      this.locked=true;return true;
    }
    if(!pinches.size)this.locked=false;else if(pinches.size>=2||!target)this.locked=true;
    if(this.locked){this.selection.miss(now);this.setHover(null);return modalOpen;}
    const id=target?this.targetId(target):null;
    // Rearm on a distinct control or a deliberate release, never by holding still.
    if(this.blockedPoint){
      const moved=Math.hypot(this.cursor[0]-this.blockedPoint[0],this.cursor[1]-this.blockedPoint[1]);
      if((!hand.pointing&&!hand.pinch)||moved>(tools?12:26)||(tools&&rising&&id===this.firedId)){
        this.blockedPoint=null;this.selection.reset();
      }else{this.setHover(target);return true;}
    }
    if(target&&(hand.pointing||hand.pinch)){
      this.setHover(target);
      if(now<this.cooldown&&(!tools||id===this.firedId))return true;
      const fire=this.selection.update(id,hand.pointing,rising,now,hand.key,tools?.21:.32);
      if(fire){
        this.firedId=id;this.cooldown=now+(tools?.09:.2);this.blockedPoint=[...this.cursor];
        this.handCursor.classList.add('selected');setTimeout(()=>this.handCursor.classList.remove('selected'),150);
        if(target.tagName==='SELECT')this.showOptions(target);
        else{target.focus({preventScroll:true});target.click();}
      }
      return true;
    }
    this.selection.miss(now);this.setHover(null);return modalOpen;
  }
  showOptions(select){this.options?.remove();this.options=document.createElement('div');this.options.id='spatial-options';for(const option of select.options){const button=document.createElement('button');button.textContent=option.text;button.onclick=()=>{select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));this.options.remove();this.options=null;};this.options.append(button);}const close=document.createElement('button');close.textContent='Cancel';close.onclick=()=>{this.options.remove();this.options=null;};this.options.append(close);document.body.append(this.options);}
  setHover(target){if(this.hoverTarget!==target){this.hoverTarget?.classList.remove('spatial-hover');this.hoverTarget=target;target?.classList.add('spatial-hover');}}
  drawSet(frame,edges,alpha,dt,hand){const ctx=this.ctx;frame.display??=frame.points.map(p=>p?[...p]:null);const gain=1-Math.exp(-dt*(hand?25:12));frame.display=frame.points.map((p,i)=>!p?null:!frame.display[i]?[...p]:frame.display[i].map((v,k)=>v+(p[k]-v)*gain));const p=frame.display;ctx.strokeStyle=`rgba(205,246,255,${alpha})`;ctx.fillStyle=`rgba(235,252,255,${alpha})`;ctx.lineWidth=hand?1.5:1;ctx.beginPath();for(const [a,b] of edges)if(p[a]&&p[b]){ctx.moveTo(...p[a]);ctx.lineTo(...p[b]);}ctx.stroke();p.forEach((point,i)=>{if(!point)return;ctx.beginPath();ctx.arc(...point,hand&&[4,8,12,16,20].includes(i)?3.5:1.8,0,Math.PI*2);ctx.fill();});}
  render(now){
    const dt=Math.min(.1,Math.max(.001,now-(this.lastFrame||now-.016)));this.lastFrame=now;const ratio=Math.min(devicePixelRatio||1,1.5),width=Math.round(innerWidth*ratio),height=Math.round(innerHeight*ratio);if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}const ctx=this.ctx;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,innerWidth,innerHeight);
    if(this.showHands)for(const [key,frame] of this.handFrames){const age=now-frame.seen,alpha=clamp(1-(age-.12)/.2,0,1)*.72;if(!alpha){this.handFrames.delete(key);continue;}this.drawSet(frame,HAND_EDGES,alpha,dt,true);}
    if(this.showPose&&now-this.lastPoseTime<.5)for(const frame of this.poseFrames)this.drawSet(frame,POSE_EDGES,.28*clamp(1-(now-this.lastPoseTime-.2)/.3,0,1),dt,false);
    const active=this.app.handsOn&&now-this.lastHandTime<.25&&(this.hands?.length||0)>0;this.handCursor.classList.toggle('inactive',!active);this.handCursor.classList.toggle('grabbing',active&&this.locked);if(active)this.handCursor.style.transform=`translate3d(${this.cursor[0]/1280*innerWidth}px,${this.cursor[1]/720*innerHeight}px,0)`;
    else if(this.handCursor.style.transform)this.handCursor.style.removeProperty('transform');
    const hint=this.handCursor.querySelector('span'),label=active?'':this.app.handsOn?'Hand out of view':'Enable hands';
    if(hint.textContent!==label)hint.textContent=label;
    const progress=active&&this.hoverTarget?this.selection.progress:active&&String(this.app.hover).startsWith('surface:')?this.app.hoverProgress:0;this.handCursor.querySelector('circle').style.strokeDashoffset=176*(1-progress);
    const selected=this.app.scene.model.id+':'+this.app.scene.selected;if(selected!==this.lastSelected&&this.app.scene.selected){this.handCursor.classList.add('selected');setTimeout(()=>this.handCursor.classList.remove('selected'),180);}this.lastSelected=selected;
    const camera=this.toolbar.querySelector('#spatial-camera');camera.disabled=this.app.handsLoading&&!this.video.srcObject;const caption=this.app.handsLoading?(this.video.srcObject?'Stop camera':'Starting camera…'):this.app.handsOn?'Camera off':'Enable hands';
    if(camera.textContent!==caption)camera.textContent=caption;
    const status=this.app.handsLoading?(this.video.srcObject?'Camera active · loading hand tracking':'Loading hand tracking'):this.app.handsOn?(active?'Camera active · hands tracked':'Camera active · waiting for hands'):'Camera off';if(this.toolbar.querySelector('#spatial-status').textContent!==status)this.toolbar.querySelector('#spatial-status').textContent=status;
    document.body.classList.toggle('hands-tracked',!!active);if(this.textInput&&!this.textInput.isConnected){this.textInput=null;this.keyboard.hidden=true;}
  }
}
