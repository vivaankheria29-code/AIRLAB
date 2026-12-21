import { revealTitle } from './glass-motion.js';
import { ModernUI } from './modern-ui.js';
import * as THREE from 'three';
import { LibraryAirLab } from './libraryui.js';
import { AirLab } from './app.js';
import { loadModel, disposeModel } from './library.js';

const SUBJECTS=['Anatomy','Biology','Chemistry','Physics','Space'];
const belongs=(e,s)=>(e.groups||[]).some(([c,g])=>s==='Anatomy'?c==='human'&&g!=='cells':s==='Biology'?['plants','animals','environment'].includes(c)||(c==='human'&&g==='cells'):s==='Chemistry'?c==='chemistry':c==='physics'&&(s==='Space'?['solar_system','spacecraft'].includes(g):!['solar_system','spacecraft'].includes(g)));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

export class GalleryAirLab extends LibraryAirLab {
  constructor(scene,dom,catalogue){
    super(scene,dom,catalogue);
    this.galleryReady=true;this.subject='Anatomy';this.catalogueOpen=false;this.previewToken=0;this.galleryOffset=new THREE.Vector3();
    this.gallery=document.createElement('section');this.gallery.id='gallery';this.gallery.setAttribute('aria-label','Science model gallery');
    this.gallery.innerHTML=`<div class="gallery-heading"><h1>AIRLAB</h1><p>SCIENCE MODEL LIBRARY</p></div><nav class="gallery-subjects" aria-label="Science subjects">${SUBJECTS.map(s=>`<button data-gallery="subject:${s}">${s}</button>`).join('')}</nav><div class="gallery-caption"><p class="gallery-index"></p><h2 class="gallery-title"></h2></div><button class="gallery-prev" data-gallery="previous" aria-label="Previous model">‹</button><button class="gallery-next" data-gallery="next" aria-label="Next model">›</button><button class="gallery-explore" data-gallery="explore">▶ &nbsp; EXPLORE MODEL</button><div class="gallery-utilities"><button data-gallery="tools">Library tools</button></div><p class="gallery-message" role="status" aria-live="polite"></p>`;
    dom.library.parentElement.append(this.gallery);
    this.closeTools=document.createElement('button');this.closeTools.id='gallery-close-tools';this.closeTools.textContent='Back to gallery';dom.library.append(this.closeTools);
    this.closeTools.onclick=()=>{this.catalogueOpen=false;this.renderLibrary();this.selectPreview(this.galleryEntry);};
    this.gallery.addEventListener('click',e=>{const b=e.target.closest('[data-gallery]');if(b)this.galleryAction(b.dataset.gallery);});
    this.ui=new ModernUI(this);this.renderLibrary();this.chooseSubject('Anatomy');
  }
  get showcasing(){return this.galleryReady&&this.libraryOpen&&!this.catalogueOpen;}
  chooseSubject(subject){this.subject=subject;this.refreshGallery(null);}
  refreshGallery(current=this.galleryEntry?.id){const subject=this.subject;this.galleryEntries=this.catalogue.allEntries().filter(e=>belongs(e,subject)&&this.catalogue.available(e)&&(!this.readyOnly||this.catalogue.isCached(e)));this.galleryIndex=Math.max(0,this.galleryEntries.findIndex(e=>e.id===current));this.choosePreview();}
  choosePreview(){this.galleryEntry=this.galleryEntries[this.galleryIndex];this.galleryOffset.set(0,0,0);this.prevPair=null;this.zoomControl.reset();this.manip=null;this.renderGallery();this.selectPreview(this.galleryEntry);}
  async selectPreview(entry){
    const token=++this.previewToken;this.gallery.classList.add('switching');
    if(this.previewReady&&!matchMedia('(prefers-reduced-motion: reduce)').matches){this.switchOutAt=performance.now()/1000;await new Promise(resolve=>setTimeout(resolve,140));if(token!==this.previewToken)return;}this.previewReady=false;this.switchOutAt=null;
    if(!entry){this.gallery.classList.remove('switching');this.setGalleryMessage('No models in this category. Open Library tools to search.');return;}
    this.setGalleryMessage(entry.download==='builtin'?'':'Loading interactive model…');
    try{
      let index=entry.download==='builtin'?this.scene.models.findIndex(m=>m.id===entry.model):this.scene.models.findIndex(m=>m.id===entry.id);
      if(index<0){
        const bytes=await this.catalogue.obtain(entry,f=>{if(token===this.previewToken)this.setGalleryMessage(f?`Loading model ${Math.round(f*100)}%…`:'Downloading model…');});
        if(token!==this.previewToken)return;
        const model=await loadModel(bytes,entry);
        if(token!==this.previewToken){disposeModel(model);return;}
        const old=this.scene.models[this.importSlot];if(old){if(this.scene.index===this.importSlot)this.scene.switch(0);disposeModel(old);}
        this.scene.models[this.importSlot]=model;this.notes[model.id]??=[];index=this.importSlot;
      }
      if(token!==this.previewToken)return;
      const s=this.scene;s.switch(index);s.roll=0;s.updateMatrices();s.group.position.set(0,0,0);s.group.rotation.set(0,0,0);s.group.scale.setScalar(1);s.group.updateMatrixWorld(true);
      const box=new THREE.Box3().setFromObject(s.group),size=box.getSize(new THREE.Vector3());
      this.previewCenter=box.getCenter(new THREE.Vector3());this.previewScale=2.5/Math.max(size.x,size.y,size.z,.01);
      s.pitch=s.model.view?.[0]??-.5;s.yaw=s.model.view?.[1]??-.35;s.zoom=s.model.zoom??1;s.snap();s.selected=null;
      this.previewReady=true;this.previewStart=performance.now()/1000;this.gallery.classList.remove('switching');this.setGalleryMessage('');
    }catch(error){if(token===this.previewToken){if(entry.id.startsWith('featured:')&&this.galleryEntries.length>1){
        this.galleryIndex=(this.galleryIndex+1)%this.galleryEntries.length;
        console.warn('Featured model unavailable',error);this.choosePreview();return;
      }
      this.setGalleryMessage(`${error.message||'Model could not load.'} Use Library tools for download options.`);this.gallery.classList.remove('switching');}}
  }
  setGalleryMessage(text){this.gallery.querySelector('.gallery-message').textContent=text;}
  renderGallery(){
    const nav=this.gallery.querySelector('.gallery-subjects');
    const previous=nav.querySelector('.selected');
    const next=nav.querySelector('[data-gallery="subject:'+this.subject+'"]');
    if(previous&&next&&previous!==next&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const highlight=document.createElement('i');
      highlight.className='gliding-highlight';
      highlight.setAttribute('aria-hidden','true');
      nav.append(highlight);
      const box=b=>({left:b.offsetLeft+'px',top:b.offsetTop+'px',width:b.offsetWidth+'px',height:b.offsetHeight+'px'});
      const slide=highlight.animate([{...box(previous),opacity:.6},{...box(next),opacity:0}],{duration:420,easing:'cubic-bezier(.2,.7,.25,1)'});
      slide.onfinish=slide.oncancel=()=>highlight.remove();
    }
    this.gallery.querySelector('.gallery-index').textContent=`${String(this.galleryIndex+1).padStart(2,'0')} / ${this.subject.toUpperCase()}`;
    const title=this.galleryEntry?.name.replace(/\s*-\s*AirLab cutaway/i,'')||'Discover science',h=this.gallery.querySelector('.gallery-title');h.textContent=title;revealTitle(h);h.style.fontSize=title.length>35?'42px':title.length>22?'65px':title.length>14?'88px':'116px';
    for(const b of this.gallery.querySelectorAll('[data-gallery^="subject:"]')){const active=b.dataset.gallery===`subject:${this.subject}`;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));}
  }
  renderLibrary(){
    if(!this.galleryReady)return super.renderLibrary();
    if(!this.libraryOpen)this.catalogueOpen=false;
    const stage=this.dom.library.parentElement;stage.classList.toggle('gallery-open',this.showcasing);stage.classList.toggle('library-open',this.libraryOpen);
    this.gallery.hidden=!this.showcasing;this.dom.library.hidden=true;this.closeTools.hidden=!this.catalogueOpen;
    this.dom.camera.classList.toggle('gallery-camera',this.showcasing);this.dom.camera.classList.toggle('gallery-camera-visible',this.showcasing&&!!this.showCamera);this.dom.camera.classList.toggle('modern-camera-visible',!this.libraryOpen&&!!this.showCamera);
    if(this.libraryOpen&&this.catalogueOpen){stage.classList.remove('gallery-open');this.gallery.hidden=true;}
    this.ui?.syncMode();
    if(!this.libraryOpen){this.scene.camera.aspect=1280/720;this.scene.renderer.domElement.style.height='';document.getElementById('cursor').style.height='';this.scene.group.visible=true;this.scene.group.position.set(0,0,0);this.scene.camera.setViewOffset(1280,720,30,-8,1280,720);}
    dispatchEvent(new Event('airlab-layout'));
  }
  openLibrary(){this.catalogueOpen=false;super.openLibrary();this.refreshGallery();this.gallery.querySelector('.selected')?.focus({preventScroll:true});}
  galleryAction(action){
    if(this.exploreAt)return;
    if(action.startsWith('subject:'))return this.chooseSubject(action.slice(8));
    if(action==='next'||action==='previous'){const count=this.galleryEntries.length;if(count>1){this.galleryIndex=(this.galleryIndex+(action==='next'?1:-1)+count)%count;this.choosePreview();}return;}
    if(action==='hands'){this.dom.onHands?.();return;}
    if(action==='camera'){this.showCamera=!this.showCamera;this.renderLibrary();this.gallery.querySelector('[data-gallery="camera"]').setAttribute('aria-expanded',String(this.showCamera));return;}
    if(action==='tools'){this.previewToken++;
      const pair=this.galleryEntry?.groups?.[0];
      if(pair&&(this.category!==pair[0]||this.group!==pair[1]))this.chooseGroup(...pair);
      this.catalogueOpen=true;this.scene.group.visible=true;this.renderLibrary();return;}
    if(action==='explore'&&this.previewReady&&!this.gallery.classList.contains('switching')&&!this.exploreAt){this.exploreAt=performance.now()/1000;this.gallery.classList.add('exploring');}
  }
  activate(id){if(id.startsWith('modern:')){const action=id.slice(7);if(action==='camera'){dispatchEvent(new Event('airlab-settings'));}else {if(action==='tutor'){if(this.ui.opened&&this.ui.kind==='tutor')this.ui.close();else this.ui.open('tutor');}else this.ui.open('workspace',action==='tools'?'notes':action);}return;}if(id.startsWith('gallery:'))return this.galleryAction(id.slice(8));super.activate(id);}
  galleryButtons(){const stage=this.gallery.parentElement.getBoundingClientRect(),scale=stage.width/1280;return [...this.gallery.querySelectorAll('[data-gallery]')].filter(e=>!e.disabled).map(el=>{const r=el.getBoundingClientRect();return {id:'gallery:'+el.dataset.gallery,box:[(r.left-stage.left)/scale,(r.top-stage.top)/scale*720/this.gallery.parentElement.clientHeight,r.width/scale,r.height/scale*720/this.gallery.parentElement.clientHeight],el};});}
  update(hands,now){
    if(this.ui?.modal)return;
    if(!this.showcasing){
      this.buttons=this.gestureDOMHandled?[]:this.ui.workspaceButtons();
      this.scene.freeRotation=true;
      this.scene.onBimanual=(a,b,time)=>{const angle=Math.atan2(b[1]-a[1],b[0]-a[0]),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];if(this.workspacePair&&time-this.workspacePair.time<.25){this.scene.roll+=Math.atan2(Math.sin(angle-this.workspacePair.angle),Math.cos(angle-this.workspacePair.angle));this.scene.translation.x=clamp(this.scene.translation.x+(mid[0]-this.workspacePair.mid[0])*.005,-2.5,2.5);this.scene.translation.y=clamp(this.scene.translation.y-(mid[1]-this.workspacePair.mid[1])*.005,-2.5,2.5);}this.workspacePair={angle,mid,time};};
      super.update(hands,now);this.scene.freeRotation=false;this.scene.onBimanual=null;if(hands.filter(h=>h.pinch).length<2)this.workspacePair=null;return;
    }
    const swipe=this.swipe.update(hands,now,!this.manip&&!this.mouseDown);if(swipe){this.galleryAction(swipe==='left'?'next':'previous');this.cursor=null;return;}
    const buttons=this.buttons,mode=this.mode;this.buttons=this.gestureDOMHandled?[]:this.galleryButtons();this.mode='Explore';this.scene.freeRotation=true;
    this.scene.onBimanual=(a,b,time)=>{const angle=Math.atan2(b[1]-a[1],b[0]-a[0]),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];if(this.prevPair&&time-this.prevPair.time<.25){this.scene.roll+=Math.atan2(Math.sin(angle-this.prevPair.angle),Math.cos(angle-this.prevPair.angle));this.galleryOffset.x+=(mid[0]-this.prevPair.mid[0])*.005;this.galleryOffset.y-=(mid[1]-this.prevPair.mid[1])*.005;}this.prevPair={angle,mid,time};};
    AirLab.prototype.update.call(this,hands,now);this.buttons=buttons;this.mode=mode;this.scene.freeRotation=false;this.scene.onBimanual=null;
    if(hands.filter(h=>h.pinch).length<2)this.prevPair=null;this.galleryInteracting=hands.some(h=>h.pinch);if(hands.length)this.lastInteraction=now;
  }
  mouse(type,x,y,wheel=0){
    if(!this.showcasing){this.buttons=this.ui.workspaceButtons();return super.mouse(type,x,y,wheel);}
    if(type==='down'){this.mouseDown=true;this.mouseLast=[x,y];this.scene.held=true;this.scene.touch();}
    if(type==='move'&&this.mouseDown){this.scene.dragRotate((x-this.mouseLast[0])*.008,(y-this.mouseLast[1])*.007,true);this.mouseLast=[x,y];}
    if(type==='up'){this.mouseDown=false;this.scene.held=false;}if(type==='wheel')this.scene.zoom=clamp(this.scene.zoom*Math.exp(-wheel*.001),.55,2.2);this.lastInteraction=performance.now()/1000;
  }
  galleryTouch(type,id,x,y){
    this.touchPoints??=new Map();const before=[...this.touchPoints.values()];
    if(type==='down')this.touchPoints.set(id,[x,y]);
    else if(type==='up'){this.touchPoints.delete(id);this.mouseDown=false;return;}
    else if(this.touchPoints.has(id))this.touchPoints.set(id,[x,y]);
    const after=[...this.touchPoints.values()];
    if(type==='move'&&before.length===2&&after.length===2){
      const distance=p=>Math.hypot(p[1][0]-p[0][0],p[1][1]-p[0][1]),angle=p=>Math.atan2(p[1][1]-p[0][1],p[1][0]-p[0][0]);
      this.scene.zoom=clamp(this.scene.zoom*distance(after)/Math.max(1,distance(before)),.55,2.2);
      this.scene.roll+=Math.atan2(Math.sin(angle(after)-angle(before)),Math.cos(angle(after)-angle(before)));
      this.galleryOffset.x+=((after[0][0]+after[1][0])-(before[0][0]+before[1][0]))*.0025;
      this.galleryOffset.y-=((after[0][1]+after[1][1])-(before[0][1]+before[1][1]))*.0025;
    }else if(type==='move'&&before.length===1&&after.length===1){this.scene.yaw+=(after[0][0]-before[0][0])*.008;this.scene.pitch+=(after[0][1]-before[0][1])*.007;}
    this.mouseDown=after.length>0;this.lastInteraction=performance.now()/1000;
  }
  key(key){
    if(this.ui?.opened){if(key==='escape')this.ui.close();return;}
    if(!this.showcasing)return super.key(key);
    if(['arrowleft','arrowright','back','forward'].includes(key))return this.galleryAction(key==='arrowright'||key==='forward'?'next':'previous');
    if(key==='enter')return this.galleryAction('explore');if(key==='/'){this.galleryAction('tools');this.ui.root.querySelector('input[type=search]')?.focus();return;}if(key==='h')return this.dom.onHands?.();
    if(key==='r'){this.scene.resetPose();this.scene.roll=0;this.galleryOffset.set(0,0,0);}
  }
  frame(dt,now,overlay,cursorCtx){
    this.ui?.frame();
    // Keep the last WebGL frame while tools own input. No GPU work or raycasts behind them.
    if(this.ui?.modal)return;
    if(!this.showcasing){this.buttons=this.ui.workspaceButtons();
      // Slide the model left so the tutor drawer never covers it.
      const drawer=this.ui.opened&&this.ui.kind==='tutor'?this.ui.root.querySelector('.modern-dialog').getBoundingClientRect():null,stage=this.gallery.parentElement.getBoundingClientRect();
      const target=drawer&&drawer.top<stage.top+stage.height*.4?(stage.right-drawer.left)/2*1280/stage.width:0;
      this.tutorShift=(this.tutorShift||0)+(target-(this.tutorShift||0))*Math.min(1,dt*8);if(Math.abs(target-this.tutorShift)<.5)this.tutorShift=target;
      this.scene.camera.setViewOffset(1280,720,30+this.tutorShift,-8,1280,720);
      return super.frame(dt,now,overlay,cursorCtx);}
    overlay.clearRect(0,0,1280,720);const s=this.scene;s.group.visible=this.previewReady;
    if(this.previewReady){
      const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches,idle=!this.mouseDown&&!this.galleryInteracting&&now-(this.lastInteraction||0)>.3;
      if(idle&&!reduced)s.yaw+=dt*.1;s.tick(dt);s.updateMatrices();const height=this.gallery.parentElement.clientHeight,portrait=height>1280;s.camera.aspect=1280/height;s.camera.setViewOffset(1280,height,0,portrait?-height*.025:-96,1280,height);
      s.renderer.domElement.style.height=height+'px';document.getElementById('cursor').style.height=height+'px';
      const renderSize=s.renderer.getSize(new THREE.Vector2());if(renderSize.y!==height)s.renderer.setSize(1280,height,false);
      const t=reduced?1:clamp((now-this.previewStart)/.76,0,1);
      const exit=this.exploreAt?(reduced?1:clamp((now-this.exploreAt)/.38,0,1)):0;
      const out=this.switchOutAt&&!reduced?clamp((now-this.switchOutAt)/.14,0,1):0;
      const settle=(1-t)**3;
      const tall=['featured:dna','featured:caffeine','featured:mars'].includes(s.model.id)||s.model.id.startsWith('featured:molecule:');
      const framing=portrait?(tall?.68:.72):(tall?.75:.88);
      const factor=this.previewScale*framing*s.zoom*(1-settle*.28+Math.sin(t*Math.PI)*.045+exit*exit*.2)*(1-out*.15);
      s.group.rotation.y+=settle*.78-out*.18;
      s.group.rotation.z+=settle*.08;
      s.group.scale.setScalar(factor);s.group.position.copy(this.previewCenter).applyQuaternion(s.group.quaternion).multiplyScalar(-factor).add(this.galleryOffset);if(idle&&!reduced)s.group.position.y+=Math.sin(now*.8)*.035;
      s.group.updateMatrixWorld(true);s.renderer.render(s.three,s.camera);
      if(this.exploreAt&&exit>=1){this.exploreAt=null;this.gallery.classList.remove('exploring');if(s.model.id.startsWith('featured:')&&innerWidth<innerHeight)s.zoom=1.42;
        this.afterSwitch(s.model.id==='featured:mars'?'Choose Cutaway to see inside Mars.':'Select a part to inspect it.');this.ui.workbench.querySelector('button').focus({preventScroll:true});this.selection.reset();this.manip=null;}
    }else s.renderer.clear();
    this.drawCursor(cursorCtx);for(const b of this.galleryButtons()){b.el.classList.toggle('gesture-hover',this.hover===b.id);b.el.style.setProperty('--hold',`${this.hover===b.id?this.hoverProgress*100:0}%`);}
    this.gallery.querySelector('[data-gallery="explore"]').disabled=!this.previewReady||this.gallery.classList.contains('switching');
    for(const button of this.gallery.querySelectorAll('.gallery-prev,.gallery-next'))button.disabled=this.galleryEntries.length<2;
  }
}
