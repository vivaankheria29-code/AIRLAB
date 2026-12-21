import { CATEGORIES, loadModel, disposeModel, MAX_DOWNLOAD } from './library.js';


const element=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const GROUPS={Anatomy:['human','heart'],Biology:['plants','plant_cells'],Chemistry:['chemistry','atoms'],Physics:['physics','machines'],Space:['physics','solar_system']};

export class ModernUI {
  constructor(app){
    this.app=app;this.opened=false;
    this.workbench=element('section',null,'modern-workbench');this.workbench.id='modern-workbench';
    this.workbench.innerHTML='<div class="modern-top"><button data-action="browse"><span>Gallery</span><b></b></button><h2></h2><div><button data-action="modern:tutor" class="modern-tutor-launch"><span>AI tutor</span><b></b></button><button data-action="modern:structures"><span>Structures</span><b></b></button><button data-action="modern:tools"><span>Tools</span><b></b></button></div></div><nav class="modern-dock" aria-label="Model controls"></nav><p class="modern-workspace-status" role="status"></p>';
    for(const [id,label] of [['explore','Explore'],['write','Write'],['erase','Erase'],['zoom','Finger zoom'],['cut','Cutaway'],['explode','Separate'],['labels','Labels'],['reset','Reset']])this.workbench.querySelector('nav').append(this.actionButton(id,label));
    this.eraseButton=this.workbench.querySelector('[data-action=erase]');this.eraseButton.hidden=true;app.gallery.parentElement.append(this.workbench);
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
    this.app.finishStroke();this.app.manip=null;this.app.selection.reset();
    this.app.hover=this.app.cursor=null;this.app.prevPinches.clear();
    if(this.opened&&this.kind!==kind)this.close(false);
    this.returnFocus=document.activeElement;this.opened=true;this.kind=kind;this.workbench.inert=this.modal;this.root.dataset.kind=kind;this.tab=tab||(kind==='library'?'browse':kind==='tutor'?'tutor':'structures');this.root.hidden=false;
    const dialog=this.root.querySelector('.modern-dialog');dialog.setAttribute('aria-modal',String(this.modal));this.workbench.querySelector('[data-action="modern:tutor"]').setAttribute('aria-pressed',String(kind==='tutor'));
    this.root.querySelector('.modern-dialog').scrollTop=0;
    const cursor=document.getElementById('cursor');document.body.append(cursor);cursor.classList.add('modern-full-cursor');
    this.render();const mic=kind==='tutor'&&this.root.querySelector('#tutor-mic:not([hidden])');(mic||this.root.querySelector('.modern-close')).focus({preventScroll:true});
  }
  close(returnGallery=true){
    if(!this.opened)return;this.workbench.inert=false;this.opened=false;this.root.hidden=true;this.workbench.querySelector('[data-action="modern:tutor"]').setAttribute('aria-pressed','false');
    this.tutorHome.append(this.app.tutor.root);this.tutorParent.append(this.app.dom.inspector);this.app.tutorOpen=false;this.app.tutor.show(false);this.app.dom.inspector.hidden=false;
    this.app.selection.reset();this.app.manip=null;
    window.__spatial?.dismissInput();
    const cursor=document.getElementById('cursor');this.app.gallery.parentElement.append(cursor);cursor.classList.remove('modern-full-cursor');
    if(this.kind==='library'&&returnGallery){this.app.generation++;this.app.catalogueOpen=false;this.app.renderLibrary();this.app.refreshGallery();}
    if(this.returnFocus?.getClientRects().length)this.returnFocus.focus();
    else (this.app.showcasing?this.app.gallery.querySelector('[data-gallery="tools"]'):this.workbench.querySelector('button')).focus({preventScroll:true});
  }
  render(){
    if(!this.opened)return;const a=this.app;this.root.querySelector('#modern-title').textContent=this.kind==='library'?'Model library':this.kind==='tutor'?'AI tutor':'Model tools';
    const tabs=this.root.querySelector('.modern-tabs');
    const names=this.kind==='library'?[['browse','Discover'],['source','Source & license'],['downloads','Downloads']]:this.kind==='tutor'?[]:[['structures','Structures'],['notes','Notes & challenges'],['source','Source & license']];
    if(tabs.dataset.kind!==this.kind){
      tabs.dataset.kind=this.kind;tabs.replaceChildren();
      for(const [id,label] of names){
        const button=this.button(label,()=>{
          if(this.tab===id)return;
          window.__spatial?.dismissInput();
          this.tab=id;this.render();this.root.querySelector('.modern-dialog').scrollTop=0;
        });
        button.dataset.tab=id;tabs.append(button);
      }
    }
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.tab===this.tab));
    const body=this.root.querySelector('.modern-content');this.tutorHome.append(a.tutor.root);this.tutorParent.append(a.dom.inspector);body.replaceChildren();
    a.tutorOpen=this.tab==='tutor';a.dom.inspector.hidden=a.tutorOpen;if(!a.tutorOpen)a.tutor.show(false);
    if(this.tab==='browse')this.renderBrowse(body);
    else if(this.tab==='downloads')this.renderDownloads(body);
    else if(this.tab==='source')this.renderSource(body);
    else if(this.tab==='structures'){
      const list=element('div',null,'modern-structures');
      for(const part of a.scene.model.parts){
        const b=this.button(part.name,()=>{
          if(a.scene.selected===part.id)return;
          list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
          b.setAttribute('aria-pressed','true');
          a.select(part.id);a.updateInspector();
        });
        b.dataset.part=part.id;b.setAttribute('aria-pressed',String(part.id===a.scene.selected));list.append(b);
      }
      body.append(list,a.dom.inspector);a.updateInspector();
    }else if(this.tab==='notes'){
      body.append(element('p','Notes stay in this browser and follow the selected model part.','modern-description'));
      const actions=element('div',null,'modern-action-row');for(const [id,label] of [['write','Write a note'],['label','Pin a label'],['undo','Undo note'],['save','Save notes'],['challenge','Try a challenge'],['auto_rotate','Auto rotate']])actions.append(this.button(label,()=>{a.activate(id);if((id==='write'&&a.scene.selected)||id==='challenge'||id==='auto_rotate')this.close();}));body.append(actions);
    }else if(this.tab==='tutor'){
      a.tutorOpen=true;a.tutor.show(true);a.tutor.update();const actions=element('div',null,'modern-action-row');for(const [id,label] of [['explain','Explain'],['simple','Simpler'],['quiz','Quiz me'],['detect','Reconnect']])actions.append(this.button(label,()=>a.tutor.run(id)));actions.className='modern-action-row tutor-actions';body.append(actions,a.tutor.root);
    }
  }
  renderBrowse(body){
    const a=this.app,form=element('form',null,'modern-search');const input=element('input');input.type='search';input.placeholder='Search science models';input.value=a.searchDraft??a.query;input.oninput=()=>{a.searchDraft=input.value;input.setCustomValidity('');};input.maxLength=100;input.setAttribute('aria-label','Search science models');const provider=element('select');provider.setAttribute('aria-label','Model provider');for(const name of ['Sketchfab','Smithsonian'])provider.append(new Option(name,name));provider.value=a.provider;provider.onchange=()=>{a.provider=provider.value;a.nextCursor=null;a.generation++;this.render();};
    const submit=this.button('Search',()=>{});submit.disabled=!!a.job;submit.type='submit';submit.onclick=null;form.append(input,provider,submit);form.onsubmit=e=>{e.preventDefault();if(a.job)return;
      if(!input.value.trim()){input.setCustomValidity('Enter a model or topic.');input.reportValidity();return;}
      a.query=input.value.trim();a.searchDraft=null;a.generation++;a.nextCursor=null;a.runSearch(null);};body.append(form);
    const filters=element('div',null,'modern-filters'),category=element('select'),group=element('select');category.setAttribute('aria-label','Model subject');group.setAttribute('aria-label','Model topic');for(const [id,label] of CATEGORIES)category.append(new Option(label,id));category.value=a.category;for(const [id,label] of CATEGORIES.find(c=>c[0]===a.category)[2])group.append(new Option(label,id));group.value=a.group;category.onchange=()=>{const c=CATEGORIES.find(c=>c[0]===category.value);a.chooseGroup(c[0],c[2][0][0]);};group.onchange=()=>a.chooseGroup(a.category,group.value);const offline=this.button(a.readyOnly?'Show all models':'Show ready offline',()=>a.libraryAction('lib:ready'));offline.setAttribute('aria-pressed',String(a.readyOnly));filters.append(category,group,offline);body.append(filters);
    const list=element('div',null,'modern-results');for(const entry of a.items.slice(a.itemScroll,a.itemScroll+4)){
      const row=this.button('',()=>{
        if(a.chosen===entry.id)return;
        a.chosen=entry.id;
        list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
        row.setAttribute('aria-pressed','true');syncLoad();
      });row.dataset.entry=entry.id;row.className='modern-result';row.setAttribute('aria-pressed',String(entry.id===a.chosen));
      if(entry.thumbnail){const image=new Image();image.src=entry.thumbnail;image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';image.onerror=()=>image.remove();row.append(image);}
      const caption=element('span');caption.append(element('strong',entry.name),element('small',`${entry.provider} · ${a.catalogue.isCached(entry)?'Ready offline':!a.catalogue.available(entry)?'Source only':entry.download==='account'?'Account download':'Download available'}`));row.append(caption);list.append(row);
    }if(!a.items.length)list.append(element('p','No models here yet. Search online or choose another topic.'));body.append(list);
    const footer=element('div',null,'modern-action-row');footer.append(this.button('Previous',()=>a.scrollLibrary(-4)),element('span',`${Math.min(a.itemScroll+1,a.items.length)}–${Math.min(a.itemScroll+4,a.items.length)} of ${a.items.length}`),this.button('Next',()=>a.scrollLibrary(4)),this.button(a.job?'Loading…':'Explore selected',()=>a.libraryAction('lib:load')));footer.firstElementChild.disabled=a.itemScroll===0;
    footer.children[2].disabled=a.itemScroll+4>=a.items.length;
    const load=footer.lastElementChild;
    function syncLoad(){
    const selected=a.selectedEntry(), blocked=selected&&!a.catalogue.available(selected);
    load.disabled=!!a.job||!selected;
    load.textContent=a.job?'Loading…':'Explore selected';
    load.onclick=()=>a.libraryAction('lib:load');
    if(blocked){load.textContent='View source';load.onclick=()=>{this.tab='source';this.render();};}
    }
    syncLoad();
    if(a.nextCursor!=null){const more=this.button('More online results',()=>a.libraryAction('lib:more'));more.disabled=!!a.job;footer.append(more);}
    body.append(footer);
  }
  renderSource(body){const a=this.app,e=this.kind==='library'?a.selectedEntry():a.scene.model.attribution;body.append(element('h3',this.kind==='library'?(e?.name||'Select a model'):a.scene.model.name));if(!e){body.append(element('p','AIRLAB teaching model. Simplified for learning; not to scale.'));return;}for(const text of [e.description,e.provider,e.author,e.license])if(text)body.append(element('p',text));if(e.id==='featured:cortex'){
      const license=element('a','CC BY-SA 3.0 terms');license.href='https://creativecommons.org/licenses/by-sa/3.0/';license.target='_blank';license.rel='noopener noreferrer';body.append(license,element('br'));
    }
    const url=e.source||e.url;if(url&&/^https?:\/\//.test(url)){const link=element('a','Original source');link.href=url;link.target='_blank';link.rel='noopener noreferrer';body.append(link);}}
  renderDownloads(body){const a=this.app;body.append(element('p','Downloaded models are cached in this browser for offline use. Source-only entries are excluded.','modern-description'));const row=element('div',null,'modern-action-row');row.append(this.button(a.bulk?'Stop downloads':'Download available models',()=>a.libraryAction('lib:download_all')));body.append(row);const label=element('label','Open your own GLB, glTF or ZIP model','modern-file');const input=element('input');input.type='file';input.accept='.glb,.gltf,.zip';input.onchange=()=>this.importFile(input.files?.[0]);label.append(input);body.append(label);}
  async importFile(file){if(!file)return;const a=this.app;const generation=++a.generation;if(file.size>MAX_DOWNLOAD){a.libraryMessage='This file exceeds the 60 MB limit.';return;}try{a.libraryMessage='Opening model…';const entry={id:'local:'+crypto.randomUUID(),name:file.name.replace(/\.[^.]+$/,''),provider:'Your files',author:'Local import',license:'Provided by you',download:'direct',groups:[GROUPS[a.subject]||['plants','plant_cells']]};const bytes=new Uint8Array(await file.arrayBuffer());const model=await loadModel(bytes,entry);if(generation!==a.generation||!a.catalogueOpen){disposeModel(model);return;}try{const cache=await caches.open('airlab-models-v1');await cache.put('/airlab-cache/'+encodeURIComponent(entry.id),new Response(bytes));a.catalogue.cached.add(entry.id);a.catalogue.remember([entry],...entry.groups[0]);}catch(error){console.warn('The model opened but could not be cached:',error);}if(generation===a.generation&&a.catalogueOpen)a.installModel(model);else disposeModel(model);}catch(error){a.libraryMessage=error.message||'This model could not be opened.';}}
  workspaceButtons(){const stage=this.workbench.parentElement.getBoundingClientRect(),scale=stage.width/1280;return [...this.workbench.querySelectorAll('[data-action]')].filter(el=>!el.hidden).map(el=>{const r=el.getBoundingClientRect();return {id:el.dataset.action,el,span:el.querySelector('span'),bar:el.querySelector('b'),box:[(r.left-stage.left)/scale,(r.top-stage.top)/scale,r.width/scale,r.height/scale]};});}
  frame(){const a=this.app;
    const update=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
    if(this.workbench.hidden!==a.libraryOpen)this.workbench.hidden=a.libraryOpen;
    const writing=a.mode==='Write'||a.mode==='Erase';if(this.eraseButton.hidden===writing)this.eraseButton.hidden=!writing;
    update(this.workbench.querySelector('h2'),a.scene.model.name);
    update(this.workbench.querySelector('.modern-workspace-status'),a.message);
    if(this.opened&&this.kind==='tutor'&&innerWidth>650){const top=Math.round(this.workbench.querySelector('.modern-top').getBoundingClientRect().bottom+14)+'px';if(this.root.style.paddingTop!==top)this.root.style.paddingTop=top;}
    else if(this.root.style.paddingTop)this.root.style.paddingTop='';
    if(this.opened)update(this.root.querySelector('.modern-dialog-status'),this.kind==='library'?a.libraryMessage:a.message);}
}
