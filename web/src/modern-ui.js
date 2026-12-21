import { CATEGORIES, loadModel, MAX_DOWNLOAD } from './library.js';
import { stickyHit } from './tracking.js';

const element=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const GROUPS={Anatomy:['human','heart'],Biology:['plants','plant_cells'],Chemistry:['chemistry','atoms'],Physics:['physics','machines'],Space:['physics','solar_system']};

export class ModernUI {
  constructor(app){
    this.app=app;this.opened=false;
    this.workbench=element('section',null,'modern-workbench');this.workbench.id='modern-workbench';
    this.workbench.innerHTML='<div class="modern-top"><button data-action="browse"><span>Gallery</span><b></b></button><h2></h2><div><button data-action="modern:tutor" class="modern-tutor-launch"><span>AI tutor</span><b></b></button><button data-action="modern:structures"><span>Structures</span><b></b></button><button data-action="modern:tools"><span>Tools</span><b></b></button></div></div><nav class="modern-dock" aria-label="Model controls"></nav><p class="modern-workspace-status" role="status"></p>';
    for(const [id,label] of [['explore','Explore'],['write','Write'],['zoom','Finger zoom'],['cut','Cutaway'],['explode','Separate'],['labels','Labels'],['reset','Reset']])this.workbench.querySelector('nav').append(this.actionButton(id,label));
    app.gallery.parentElement.append(this.workbench);
    this.workbench.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(b)app.activate(b.dataset.action);});
    this.root=element('div',null,'modern-overlay');this.root.hidden=true;
    this.root.innerHTML='<section class="modern-dialog" role="dialog" aria-modal="true" aria-labelledby="modern-title"><header><div><p>AIRLAB</p><h2 id="modern-title"></h2></div><button class="modern-close" type="button" aria-label="Close tools">Close</button></header><nav class="modern-tabs" aria-label="Tool sections"></nav><div class="modern-content"></div><p class="modern-dialog-status" role="status" aria-live="polite"></p></section>';
    document.body.append(this.root);this.root.querySelector('.modern-close').onclick=()=>this.close();
    this.root.onclick=e=>{if(e.target===this.root)this.close();};
    this.root.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close();}if(e.key==='Tab'&&this.modal){const nodes=[...this.root.querySelectorAll('button,input,select,a[href]')].filter(n=>!n.disabled&&!n.hidden&&n.getClientRects().length);const index=nodes.indexOf(document.activeElement);if(e.shiftKey&&index<=0){e.preventDefault();nodes.at(-1)?.focus();}else if(!e.shiftKey&&index===nodes.length-1){e.preventDefault();nodes[0]?.focus();}}});
    this.tutorParent=app.dom.inspector.parentElement;this.tutorHome=app.tutor.root.parentElement;
    this.syncMode();
  }
  /** The tutor opens as a side drawer: the model keeps rendering and taking input behind it. */
  get modal(){return this.opened&&this.kind!=='tutor';}
  actionButton(id,label){const b=element('button');b.type='button';b.dataset.action=id;b.append(element('span',label),element('b'));return b;}
  button(label,action){const b=element('button',label,'modern-control');b.type='button';b.onclick=action;return b;}
  syncMode(){this.workbench.hidden=this.app.libraryOpen;this.workbench.querySelector('h2').textContent=this.app.scene.model.name;document.getElementById('stage').classList.toggle('modern-workspace',!this.app.libraryOpen);if(!this.app.catalogueOpen&&this.opened&&this.kind==='library')this.close(false);if(this.app.catalogueOpen){if(!this.opened||this.kind!=='library')this.open('library');else this.render();}}
  open(kind='workspace',tab){
    if(this.opened&&this.kind!==kind)this.close(false);
    this.returnFocus=document.activeElement;this.opened=true;this.kind=kind;this.root.dataset.kind=kind;this.tab=tab||(kind==='library'?'browse':kind==='tutor'?'tutor':'structures');this.root.hidden=false;
    this.root.querySelector('.modern-dialog').setAttribute('aria-modal',String(this.modal));this.workbench.querySelector('[data-action="modern:tutor"]').setAttribute('aria-pressed',String(kind==='tutor'));
    const cursor=document.getElementById('cursor');document.body.append(cursor);cursor.classList.add('modern-full-cursor');
    this.render();this.root.querySelector('.modern-close').focus();
  }
  close(returnGallery=true){
    if(!this.opened)return;this.opened=false;this.root.hidden=true;this.workbench.querySelector('[data-action="modern:tutor"]').setAttribute('aria-pressed','false');
    this.tutorHome.append(this.app.tutor.root);this.tutorParent.append(this.app.dom.inspector);if(this.kind==='tutor'){this.app.tutorOpen=false;this.app.tutor.show(false);this.app.dom.inspector.hidden=false;}this.app.tutor.root.hidden=!this.app.tutorOpen;
    const cursor=document.getElementById('cursor');this.app.gallery.parentElement.append(cursor);cursor.classList.remove('modern-full-cursor');
    if(this.kind==='library'&&returnGallery){this.app.catalogueOpen=false;this.app.renderLibrary();this.app.selectPreview(this.app.galleryEntry);}
    this.returnFocus?.focus?.();
  }
  render(){
    if(!this.opened)return;const a=this.app;this.root.querySelector('#modern-title').textContent=this.kind==='library'?'Model library':this.kind==='tutor'?'AI tutor':'Model tools';
    const tabs=this.root.querySelector('.modern-tabs');tabs.replaceChildren();
    const names=this.kind==='library'?[['browse','Discover'],['source','Source & license'],['downloads','Downloads']]:this.kind==='tutor'?[]:[['structures','Structures'],['notes','Notes & challenges'],['source','Source & license']];
    for(const [id,label] of names){const b=this.button(label,()=>{this.tab=id;this.render();});b.setAttribute('aria-pressed',String(id===this.tab));tabs.append(b);}
    const body=this.root.querySelector('.modern-content');this.tutorHome.append(a.tutor.root);this.tutorParent.append(a.dom.inspector);body.replaceChildren();
    a.tutorOpen=this.tab==='tutor';a.dom.inspector.hidden=a.tutorOpen;if(!a.tutorOpen)a.tutor.show(false);
    if(this.tab==='browse')this.renderBrowse(body);
    else if(this.tab==='downloads')this.renderDownloads(body);
    else if(this.tab==='source')this.renderSource(body);
    else if(this.tab==='structures'){
      const list=element('div',null,'modern-structures');for(const part of a.scene.model.parts){const b=this.button(part.name,()=>{a.select(part.id);this.render();});b.setAttribute('aria-pressed',String(part.id===a.scene.selected));list.append(b);}body.append(list,a.dom.inspector);
    }else if(this.tab==='notes'){
      body.append(element('p','Notes stay in this browser and follow the selected model part.','modern-description'));
      const actions=element('div',null,'modern-action-row');for(const [id,label] of [['write','Write a note'],['label','Pin a label'],['undo','Undo note'],['save','Save notes'],['challenge','Try a challenge'],['auto_rotate','Auto rotate']])actions.append(this.button(label,()=>{a.activate(id);if(id==='write')this.close();}));body.append(actions);
    }else if(this.tab==='tutor'){
      a.tutorOpen=true;a.tutor.show(true);a.tutor.update();const actions=element('div',null,'modern-action-row tutor-actions');for(const [id,label] of [['explain','Explain'],['simple','Simpler'],['quiz','Quiz me'],['detect','Reconnect']])actions.append(this.button(label,()=>a.tutor.run(id)));body.append(actions,a.tutor.root);
    }
  }
  renderBrowse(body){
    const a=this.app,form=element('form',null,'modern-search');const input=element('input');input.type='search';input.placeholder='Search science models';input.value=a.query;input.maxLength=100;input.setAttribute('aria-label','Search science models');const provider=element('select');provider.setAttribute('aria-label','Model provider');for(const name of ['Sketchfab','Smithsonian'])provider.append(new Option(name,name));provider.value=a.provider;provider.onchange=()=>a.provider=provider.value;
    const submit=this.button('Search',()=>{});submit.type='submit';submit.onclick=null;form.append(input,provider,submit);form.onsubmit=e=>{e.preventDefault();a.query=input.value.trim()||a.query;a.generation++;a.nextCursor=null;a.runSearch(null);};body.append(form);
    const filters=element('div',null,'modern-filters'),category=element('select'),group=element('select');category.setAttribute('aria-label','Model subject');group.setAttribute('aria-label','Model topic');for(const [id,label] of CATEGORIES)category.append(new Option(label,id));category.value=a.category;for(const [id,label] of CATEGORIES.find(c=>c[0]===a.category)[2])group.append(new Option(label,id));group.value=a.group;category.onchange=()=>{const c=CATEGORIES.find(c=>c[0]===category.value);a.chooseGroup(c[0],c[2][0][0]);};group.onchange=()=>a.chooseGroup(a.category,group.value);const offline=this.button(a.readyOnly?'Ready offline only':'Show ready offline',()=>a.libraryAction('lib:ready'));offline.setAttribute('aria-pressed',String(a.readyOnly));filters.append(category,group,offline);body.append(filters);
    const list=element('div',null,'modern-results');for(const entry of a.items.slice(a.itemScroll,a.itemScroll+4)){
      const row=this.button('',()=>a.libraryAction('entry:'+entry.id));row.className='modern-result';row.setAttribute('aria-pressed',String(entry.id===a.chosen));
      if(entry.thumbnail){const image=new Image();image.src=entry.thumbnail;image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';image.onerror=()=>image.remove();row.append(image);}
      const caption=element('span');caption.append(element('strong',entry.name),element('small',`${entry.provider} · ${a.catalogue.isCached(entry)?'Ready offline':entry.download==='account'?'Account download':'Download available'}`));row.append(caption);list.append(row);
    }if(!a.items.length)list.append(element('p','No models here yet. Search online or choose another topic.'));body.append(list);
    const footer=element('div',null,'modern-action-row');footer.append(this.button('Previous',()=>a.scrollLibrary(-4)),element('span',`${Math.min(a.itemScroll+1,a.items.length)}–${Math.min(a.itemScroll+4,a.items.length)} of ${a.items.length}`),this.button('Next',()=>a.scrollLibrary(4)),this.button(a.job?'Loading…':'Explore selected',()=>a.libraryAction('lib:load')));footer.lastElementChild.disabled=!!a.job||!a.selectedEntry();body.append(footer);
  }
  renderSource(body){const a=this.app,e=this.kind==='library'?a.selectedEntry():a.scene.model.attribution;body.append(element('h3',this.kind==='library'?(e?.name||'Select a model'):a.scene.model.name));if(!e){body.append(element('p','AIRLAB teaching model. Simplified for learning; not to scale.'));return;}for(const text of [e.description,e.provider,e.author,e.license])if(text)body.append(element('p',text));const url=e.source||e.url;if(url&&/^https?:\/\//.test(url)){const link=element('a','Original source');link.href=url;link.target='_blank';link.rel='noopener noreferrer';body.append(link);}}
  renderDownloads(body){const a=this.app;body.append(element('p','Downloaded models are cached in this browser for offline use. Sketchfab downloads require the site owner’s server token.','modern-description'));const row=element('div',null,'modern-action-row');row.append(this.button(a.bulk?'Stop downloads':'Download library for offline use',()=>a.libraryAction('lib:download_all')),this.button('More online results',()=>a.libraryAction('lib:more')));body.append(row);const label=element('label','Open your own GLB, glTF or ZIP model','modern-file');const input=element('input');input.type='file';input.accept='.glb,.gltf,.zip';input.onchange=()=>this.importFile(input.files?.[0]);label.append(input);body.append(label);}
  async importFile(file){if(!file)return;const a=this.app;if(file.size>MAX_DOWNLOAD){a.libraryMessage='This file exceeds the 60 MB limit.';return;}try{a.libraryMessage='Opening model…';const entry={id:'local:'+crypto.randomUUID(),name:file.name.replace(/\.[^.]+$/,''),provider:'Your files',author:'Local import',license:'Provided by you',download:'direct',groups:[GROUPS[a.subject]||['plants','plant_cells']]};const bytes=new Uint8Array(await file.arrayBuffer());const model=await loadModel(bytes,entry);try{const cache=await caches.open('airlab-models-v1');await cache.put('/airlab-cache/'+encodeURIComponent(entry.id),new Response(bytes));a.catalogue.cached.add(entry.id);a.catalogue.remember([entry],...entry.groups[0]);}catch(error){console.warn('The model opened but could not be cached:',error);}a.installModel(model);}catch(error){a.libraryMessage=error.message||'This model could not be opened.';}}
  workspaceButtons(){const stage=this.workbench.parentElement.getBoundingClientRect(),scale=stage.width/1280;return [...this.workbench.querySelectorAll('[data-action]')].map(el=>{const r=el.getBoundingClientRect();return {id:el.dataset.action,el,span:el.querySelector('span'),bar:el.querySelector('b'),box:[(r.left-stage.left)/scale,(r.top-stage.top)/scale,r.width/scale,r.height/scale]};});}
  updateHands(hands,now){const a=this.app;if(!hands.length){a.selection.miss(now);a.cursor=null;a.hover=null;a.prevPinches=new Set();return;}const hand=hands.find(h=>h.key===a.pointer.owner)||hands[0];a.cursor=a.pointer.update(hand,now);const buttons=[...this.root.querySelectorAll('button,a[href]')].filter(b=>!b.disabled&&b.getClientRects().length).map((el,i)=>{const r=el.getBoundingClientRect();return {id:String(i),el,box:[r.left/innerWidth*1280,r.top/innerHeight*720,r.width/innerWidth*1280,r.height/innerHeight*720]};});const hit=stickyHit(a.cursor,buttons,a.selection.target),pinches=new Set(hands.filter(h=>h.pinch).map(h=>h.key)),rising=hand.pinch&&!a.prevPinches.has(hand.key);a.prevPinches=pinches;if(hit&&(hand.pointing||hand.pinch)){const fire=a.selection.update(hit,hand.pointing,rising,now,hand.key);a.hover=hit;a.hoverProgress=a.selection.progress;const b=buttons.find(b=>b.id===hit);if(fire)b.el.click();}else{a.selection.miss(now);a.hover=null;a.hoverProgress=0;}buttons.forEach(b=>{b.el.classList.toggle('gesture-hover',b.id===a.hover);b.el.style.setProperty('--hold',`${b.id===a.hover?a.hoverProgress*100:0}%`);});}
  frame(){const a=this.app;this.workbench.hidden=a.libraryOpen;this.workbench.querySelector('h2').textContent=a.scene.model.name;this.workbench.querySelector('.modern-workspace-status').textContent=a.message;this.root.querySelector('.modern-dialog-status').textContent=this.kind==='library'?a.libraryMessage:a.message;
    // Keep the tutor drawer just below the top bar.
    const top=this.opened&&this.kind==='tutor'&&innerWidth>650?Math.round(this.workbench.querySelector('.modern-top').getBoundingClientRect().bottom+14)+'px':'';if(this.root.style.paddingTop!==top)this.root.style.paddingTop=top;}
}
