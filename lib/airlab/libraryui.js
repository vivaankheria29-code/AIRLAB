// The science model library screen and the workspace around imported models.
// Ported from airlab_library_ui.py: same layout, same point-and-hold / pinch-drag gestures.
import { AirLab } from './app.js';
import { CATEGORIES, loadModel, disposeModel } from './library.js';
import { stickyHit, SwipeDetector } from './tracking.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };

export class LibraryAirLab extends AirLab {
  constructor(scene, dom, catalogue) {
    super(scene, dom);
    this.importSlot = scene.models.length; this.catalogue = catalogue; this.libraryOpen = true; this.partScroll = 0; this.autoRotate = false; this.readyOnly = false; this.handsActive = false;
    this.provider = catalogue.sketchfab ? 'Sketchfab' : 'Smithsonian'; this.items = []; this.itemScroll = 0; this.chosen = null; this.nextCursor = null; this.query = 'plant cell';
    this.job = null; this.generation = 0; this.libraryDrag = null; this.uiLatched = null;
    this.libraryMessage = 'Choose a subject, then a model. Online results are supplied by their credited providers.';
    this.swipe = new SwipeDetector(); this.pages = []; this.pageIndex = -1; this.restoring = null; this.swipeFlash = null;
    this.chooseGroup('plants', 'plant_cells');
    this.rebuildButtons();
  }

  // ---------- page history: swipe left = back, swipe right = forward ----------
  // A page is a library list (subject + group) or an open model, recorded as you move around.
  currentPage() {
    return this.libraryOpen ? { key: `library:${this.category}:${this.group}`, library: true, category: this.category, group: this.group }
      : { key: `model:${this.scene.model.id}`, library: false, id: this.scene.model.id, name: this.scene.model.name };
  }

  trackPage(now) {
    const page = this.currentPage();
    if (this.restoring) {
      if (page.key === this.restoring.key || now > this.restoring.until || (!this.job && now > this.restoring.started + 0.3)) this.restoring = null;
      else return;
    }
    if (this.pages[this.pageIndex]?.key === page.key) return;
    this.pages = this.pages.slice(0, this.pageIndex + 1); this.pages.push(page);
    if (this.pages.length > 50) this.pages.shift();
    this.pageIndex = this.pages.length - 1;
  }

  navigate(step, now = performance.now() / 1000) {
    const index = this.pageIndex + step, page = this.pages[index];
    const word = step < 0 ? 'Back' : 'Forward';
    this.swipeFlash = { dir: step < 0 ? 'left' : 'right', until: now + 0.7, ok: !!page };
    if (!page) { this.setMessage(step < 0 ? 'Nothing to go back to yet.' : 'Nothing to go forward to.'); return false; }
    this.finishStroke(); this.manip = null; this.zoomControl.reset(); this.selection.reset(); this.libraryDrag = null;
    this.pageIndex = index; this.restoring = { key: page.key, from: this.currentPage().key, until: now + 20, started: now };
    if (page.library) {
      this.libraryOpen = true; this.hover = null; this.uiLatched = null;
      if (page.category !== this.category || page.group !== this.group) this.chooseGroup(page.category, page.group); else this.renderLibrary();
      this.setMessage(`${word}: ${this.groupName(page)} in the library.`);
      return true;
    }
    const slot = this.scene.models.findIndex(m => m?.id === page.id);
    if (slot >= 0) { this.scene.switch(slot); this.afterSwitch(`${word}: ${page.name}.`); return true; }
    const entry = this.catalogue.allEntries().find(e => e.id === page.id) || (this.items || []).find(e => e.id === page.id);
    if (!entry) { this.restoring = null; this.setMessage(`${page.name} is no longer available.`); return false; }
    this.setMessage(`${word}: loading ${page.name}...`); this.loadEntry(entry);
    return true;
  }

  groupName(page) {
    const cat = CATEGORIES.find(c => c[0] === page.category);
    return cat?.[2].find(g => g[0] === page.group)?.[1] || cat?.[1] || 'models';
  }

  setMessage(text) { this.message = text; this.libraryMessage = text; if (this.dom.libMessage) this.dom.libMessage.textContent = text; }

  /** Big arrow that briefly shows a swipe was understood. */
  drawSwipeFlash(ctx, now) {
    const f = this.swipeFlash; if (!f || now > f.until) return;
    const a = Math.min(1, (f.until - now) / 0.35), x = f.dir === 'left' ? 150 : 1130, y = 360, s = f.dir === 'left' ? -1 : 1;
    ctx.save(); ctx.globalAlpha = 0.85 * a;
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(x, y, 62, 0, 7); ctx.fill();
    ctx.strokeStyle = f.ok ? '#6D50FC' : '#a0a5bd'; ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x - 28 * s, y); ctx.lineTo(x + 26 * s, y); ctx.moveTo(x + 4 * s, y - 24); ctx.lineTo(x + 28 * s, y); ctx.lineTo(x + 4 * s, y + 24); ctx.stroke();
    ctx.fillStyle = '#2f3350'; ctx.font = '14px "Didact Gothic", system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(f.ok ? (s < 0 ? 'Back' : 'Forward') : 'No page', x, y + 88);
    ctx.restore();
  }

  // ---------- workspace ----------
  buttonList() {
    let b = super.buttonList().filter(x => !x.id.startsWith('model:') && !x.id.startsWith('part:') && x.id !== 'labels');
    b.push({ id: 'browse', box: [28, 83, 206, 47], label: 'Browse models', cls: 'browse' });
    b.push({ id: 'auto_rotate', box: [770, 78, 225, 40], label: this.autoRotate ? 'Stop rotation' : 'Auto rotate' });
    b.push({ id: 'labels', box: [1010, 78, 230, 40], label: this.showLabels ? 'Labels: on' : 'Labels: off' });
    const parts = this.scene.model.parts;
    this.partScroll = Math.min(this.partScroll || 0, Math.max(0, parts.length - 10));
    parts.slice(this.partScroll, this.partScroll + 10).forEach((p, i) => b.push({ id: `part:${p.id}`, box: [35, 193 + i * 31, 203, 27], label: p.name.slice(0, 26), part: p }));
    if (parts.length > 10) b.push({ id: 'parts_up', box: [35, 518, 97, 33], label: 'Up' }, { id: 'parts_down', box: [141, 518, 97, 33], label: 'Down' });
    if (!this.scene.model.question) b = b.filter(x => x.id !== 'challenge');
    return b;
  }

  activate(id) {
    if (id === 'auto_rotate') { this.autoRotate = !this.autoRotate; this.rebuildButtons(); return; }
    if (id === 'browse') { this.finishStroke(); this.manip = null; this.zoomControl.reset(); this.selection.reset(); this.openLibrary(); return; }
    if (id.startsWith('parts_')) {
      this.partScroll = clamp(this.partScroll + (id === 'parts_up' ? -8 : 8), 0, Math.max(0, this.scene.model.parts.length - 10)); this.rebuildButtons(); return;
    }
    if (this.scene.model.imported) {
      if (id === 'cut') { this.message = 'This asset has no prepared cutaway. Surface geometry cannot create missing anatomy.'; return; }
      if (id === 'explode' && this.scene.model.parts.length === 1) { this.message = 'One mesh: rotate, zoom and annotate. No separate parts are supplied.'; return; }
    }
    if (id.startsWith('model:')) { super.activate(id); this.partScroll = 0; this.rebuildButtons(); return; }
    super.activate(id);
  }

  // ---------- library ----------
  openLibrary() { this.libraryOpen = true; this.hover = null; this.uiLatched = null; this.renderLibrary(); }

  chooseGroup(category, group) {
    this.generation++; this.category = category; this.group = group; this.itemScroll = 0; this.nextCursor = null;
    const groups = CATEGORIES.find(c => c[0] === category)[2];
    this.searchDraft = null; this.query = groups.find(g => g[0] === group)[2];
    this.items = this.catalogue.initial(category, group);
    if (this.readyOnly) this.items = this.items.filter(e => this.catalogue.isCached(e));
    this.chosen = this.items[0]?.id ?? null;
    this.libraryMessage = `${this.items.length} starter entries. Search online for more models in this topic.`;
    this.hover = null; this.libraryDrag = null;
    this.renderLibrary();
  }

  selectedEntry() { return this.items.find(i => i.id === this.chosen) || null; }

  libraryButtons() {
    const busy = !!this.job;
    const b = [
      { id: 'lib:close', box: [1090, 25, 163, 42], label: 'Return to model' },
      { id: 'lib:download_all', box: [565, 25, 220, 42], label: this.bulk ? 'Stop downloads' : 'Download all' },
      { id: 'lib:ready', box: [800, 25, 270, 42], label: this.readyOnly ? 'Show all models' : 'Show ready offline' },
      { id: 'lib:search', box: [264, 153, 448, 42], label: 'Search: ' + this.query.slice(0, 38) },
      { id: 'lib:fetch', box: [726, 153, 134, 42], label: busy && this.job.kind !== 'load' ? 'Searching…' : 'Search online' },
      { id: 'lib:provider', box: [872, 153, 157, 42], label: this.provider },
      { id: 'lib:more', box: [1041, 153, 210, 42], label: 'More online results' },
    ];
    CATEGORIES.forEach(([id, label], i) => b.push({ id: 'cat:' + id, box: [24, 139 + i * 76, 216, 64], label }));
    const groups = CATEGORIES.find(c => c[0] === this.category)[2], width = Math.min(185, Math.floor(974 / groups.length));
    groups.forEach(([id, label], i) => b.push({ id: 'group:' + id, box: [265 + i * width, 88, width - 10, 44], label, cls: 'small' }));
    this.items.slice(this.itemScroll, this.itemScroll + 4).forEach((e, i) => b.push({ id: 'entry:' + e.id, box: [265, 216 + i * 94, 700, 84], label: '', cls: 'entry', render: node => this.renderEntry(node, e) }));
    b.push({ id: 'lib:up', box: [265, 606, 136, 39], label: 'Scroll up' }, { id: 'lib:down', box: [414, 606, 136, 39], label: 'Scroll down' },
      { id: 'lib:load', box: [987, 492, 264, 45], label: busy && this.job.kind === 'load' ? 'Loading…' : 'Load selected model', cls: 'primary' },
      { id: 'lib:source', box: [987, 550, 264, 39], label: 'View source & license' });
    return b;
  }

  renderEntry(node, e) {
    const thumb = el('div', null, 'thumb');
    if (e.thumbnail) { const img = new Image(); img.referrerPolicy = 'no-referrer'; img.loading = 'lazy'; img.alt = ''; img.src = e.thumbnail; img.onerror = () => img.remove(); thumb.append(img); }
    thumb.append(el('em', '3D'));
    const badge = this.catalogue.isCached(e) ? 'READY OFFLINE / 3D' : e.download === 'account' ? 'ACCOUNT FOR DOWNLOAD' : 'ONLINE DOWNLOAD';
    node.append(thumb, el('strong', e.name.slice(0, 55)), el('small', `${e.provider} / ${e.author || ''}`.slice(0, 73)),
      el('u', badge + (e.animated ? ' / STATIC' : '') + '  |  ' + (e.license || '').slice(0, 42)));
  }

  renderLibrary() {
    const d = this.dom; if (!d.library) return;
    d.library.hidden = !this.libraryOpen;
    d.library.parentElement.classList.toggle('library-open', this.libraryOpen);
    d.camera?.classList.toggle('in-library', !!this.libraryOpen);
    if (!this.libraryOpen) return;
    this.libButtons = this.libraryButtons();
    this.renderButtons(d.libButtons, this.libButtons);
    const e = this.selectedEntry(); d.libDetail.replaceChildren();
    if (e) d.libDetail.append(el('h2', e.name), el('p', e.description || ''), el('p', 'By ' + (e.author || 'Unknown'), 'mint'), el('p', e.license || '', 'muted'),
      ...(e.triangles ? [el('p', `${Number(e.triangles).toLocaleString()} triangles`, 'muted')] : []));
    else d.libDetail.append(el('p', 'No starter models in this topic yet. Select Search online to find them.', 'muted'));
    const shown = Math.min(this.items.length, this.itemScroll + 4);
    d.libCount.textContent = `${this.items.length ? this.itemScroll + 1 : 0}-${shown} of ${this.items.length} loaded entries`;
    d.libMessage.textContent = this.libraryMessage;
  }

  scrollLibrary(amount) {
    const last = Math.max(0, this.items.length - 1);
    const next = clamp(this.itemScroll + amount, 0, Math.floor(last / 4) * 4);
    if (next !== this.itemScroll) { this.itemScroll = next; this.chosen = this.items[next]?.id; this.hover = null; this.uiLatched = null; this.renderLibrary(); }
  }

  editSearch() {
    const input = this.dom.libSearch; input.hidden = false; input.value = this.query; input.focus(); input.select();
    input.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { input.hidden = true; input.blur(); }
      if (ev.key === 'Enter') {
        input.hidden = true; input.blur();
        this.query = input.value.trim().slice(0, 100) || this.query; this.generation++; this.nextCursor = null;
        this.runSearch(null);
      }
    };
    input.onblur = () => { input.hidden = true; };
  }

  async runSearch(cursor) {
    if (this.job) { this.libraryMessage = 'One request is already running. You can keep browsing.'; this.renderLibrary(); return; }
    const generation = this.generation, kind = cursor ? 'more' : 'search';
    this.job = { kind }; this.libraryMessage = 'Searching online…'; this.renderLibrary();
    try {
      const result = await this.catalogue.search(this.provider, this.query, cursor);
      if (generation !== this.generation) return;
      // Keep bundled and non-Sketchfab starter entries when a topic is refreshed.
      const originals = kind === 'more' ? this.items : this.catalogue.initial(this.category, this.group).filter(e => e.provider !== 'Sketchfab');
      const seen = new Set(originals.map(e => e.id));
      this.items = [...originals, ...result.items.filter(e => !seen.has(e.id))];
      this.catalogue.remember(result.items, this.category, this.group);
      if (this.readyOnly) this.items = this.items.filter(e => this.catalogue.isCached(e));
      this.nextCursor = result.cursor; this.itemScroll = kind === 'more' ? Math.floor(Math.max(0, Math.min(originals.length, this.items.length - 1)) / 4) * 4 : 0; this.chosen = this.items[this.itemScroll]?.id;
      if (!this.items.some(e => e.id === this.chosen)) this.chosen = this.items[0]?.id ?? null;
      this.libraryMessage = `Online results loaded. ${this.items.length} models; source categories are search matches, not expert review.`;
    } catch {
      if (generation !== this.generation) return;
      this.libraryMessage = 'Provider request failed. Check your internet connection, or use a built-in or saved model.';
    } finally { this.job = null; this.renderLibrary(); }
  }

  async loadEntry(entry) {
    if (entry.download === 'builtin') {
      this.autoRotate = false;
      const index = this.scene.models.findIndex(m => m.id === entry.model);
      this.scene.switch(index); this.afterSwitch('New model ready. Point at a part.'); return;
    }
    if (this.job) { this.libraryMessage = 'One request is already running. You can keep browsing.'; this.renderLibrary(); return; }
    const generation = this.generation; this.job = { kind: 'load' };
    this.libraryMessage = 'Loading model…'; this.renderLibrary();
    try {
      const bytes = await this.catalogue.obtain(entry, (fraction, got) => {
        this.libraryMessage = `Downloading ${entry.name.slice(0, 50)}: ${fraction ? Math.round(fraction * 100) + '% / ' : ''}${(got / 1048576).toFixed(1)} MB`;
        this.dom.libMessage.textContent = this.libraryMessage;
      });
      this.libraryMessage = 'Building the 3D model…'; this.dom.libMessage.textContent = this.libraryMessage;
      await new Promise(r => setTimeout(r, 30));
      const model = await loadModel(bytes, entry);
      this.job = null;
      if (generation !== this.generation || !this.catalogueOpen || this.chosen !== entry.id) { disposeModel(model); this.renderLibrary(); return; }
      this.installModel(model);
    } catch (e) {
      this.job = null;
      if (generation !== this.generation) { this.renderLibrary(); return; }
      this.libraryMessage = ('Download failed: ' + (e?.message || 'unknown error')).slice(0, 220);
      this.renderLibrary();
    }
  }

  installModel(model) {
    this.finishStroke(); this.zoomControl.reset(); this.selection.reset(); this.autoRotate = false;
    // Keep one downloaded model in memory; notes are kept for every model id.
    const old = this.scene.models[this.importSlot];
    if (old && old !== model) { if (this.scene.index === this.importSlot) this.scene.switch(0); disposeModel(old); }
    this.scene.models[this.importSlot] = model; this.notes[model.id] ??= [];
    this.scene.switch(this.importSlot);
    this.afterSwitch(`Loaded ${model.parts.length} part${model.parts.length === 1 ? "" : "s"}. ` + (model.animated ? 'Animation is not played in AirLab.' : 'Rotate, zoom, select and annotate.'));
  }

  afterSwitch(message) {
    this.partScroll = 0; this.mode = 'Explore'; this.challenge = false; this.completed = false;
    this.libraryOpen = false; this.libraryDrag = null; this.hover = null; this.uiLatched = null;
    this.message = message; this.rebuildButtons(); this.renderLibrary();
  }

  // Download every catalogue model into this browser, checking each one opens (like --download-all).
  async downloadAll() {
    if (this.bulk) { this.bulk.stop = true; this.libraryMessage = 'Stopping after the current model…'; this.renderLibrary(); return; }
    if (this.job) { this.libraryMessage = 'Wait for the current request before Download all.'; this.renderLibrary(); return; }
    const entries = this.catalogue.allEntries().filter(e => e.download !== 'builtin' && this.catalogue.available(e));
    const bulk = this.bulk = { stop: false, processed: 0, ready: 0, failed: 0, total: entries.length };
    this.renderLibrary();
    for (const e of entries) {
      if (bulk.stop) break;
      const fresh = !this.catalogue.isCached(e);
      bulk.current = e.name; this.showBulk();
      try { const m = await loadModel(await this.catalogue.obtain(e), e); disposeModel(m); if (this.catalogue.isCached(e)) bulk.ready++; else bulk.failed++; }
      catch { bulk.failed++; }
      bulk.processed++; this.showBulk();
      if (fresh) await new Promise(r => setTimeout(r, 500));
    }
    this.bulk = null;
    const state = bulk.stop ? 'Stopped' : bulk.failed ? 'Some models need attention' : 'All models ready';
    this.libraryMessage = `${state}: ${bulk.ready + this.importSlot}/${bulk.total + this.importSlot} ready, ${bulk.failed} failed. Models are saved in this browser.`;
    if (this.readyOnly) this.chooseGroup(this.category, this.group); else this.renderLibrary();
  }

  showBulk() {
    const b = this.bulk;
    this.libraryMessage = `Downloading: ${b.processed}/${b.total} checked | ${b.ready} ready | ${b.failed} failed | ${(b.current || '').slice(0, 60)}`;
    this.dom.libMessage.textContent = this.libraryMessage;
  }

  libraryAction(id) {
    if (id === 'lib:download_all') { this.downloadAll(); return; }
    if (id === 'lib:ready') { this.readyOnly = !this.readyOnly; this.chooseGroup(this.category, this.group); return; }
    if (id.startsWith('cat:')) { const c = id.slice(4); this.chooseGroup(c, CATEGORIES.find(x => x[0] === c)[2][0][0]); return; }
    if (id.startsWith('group:')) { this.chooseGroup(this.category, id.slice(6)); return; }
    if (id.startsWith('entry:')) { this.chosen = id.slice(6); this.renderLibrary(); return; }
    if (id === 'lib:close') { this.libraryOpen = false; this.hover = null; this.uiLatched = null; this.renderLibrary(); return; }
    if (id === 'lib:up') { this.scrollLibrary(-3); return; }
    if (id === 'lib:down') { this.scrollLibrary(3); return; }
    if (id === 'lib:search') { this.editSearch(); return; }
    if (id === 'lib:provider') { this.generation++; this.provider = this.provider === 'Sketchfab' ? 'Smithsonian' : 'Sketchfab'; this.nextCursor = null; this.renderLibrary(); return; }
    if (id === 'lib:fetch') { this.generation++; this.nextCursor = null; this.runSearch(null); return; }
    if (id === 'lib:more') {
      if (this.nextCursor == null) { this.libraryMessage = 'Search online first; more results appear when the provider has another page.'; this.renderLibrary(); return; }
      this.runSearch(this.nextCursor); return;
    }
    const entry = this.selectedEntry();
    if (!entry) { this.libraryMessage = 'Select a model in the list first.'; this.renderLibrary(); return; }
    if (id === 'lib:source') {
      if (entry.source) window.open(entry.source, '_blank', 'noopener');
      else { this.libraryMessage = 'This teaching model is built into AirLab.'; this.renderLibrary(); }
      return;
    }
    if (id === 'lib:load') this.loadEntry(entry);
  }

  libraryHit(p) { return p ? (this.libButtons || []).find(b => b.box[0] <= p[0] && p[0] <= b.box[0] + b.box[2] && b.box[1] <= p[1] && p[1] <= b.box[1] + b.box[3])?.id ?? null : null; }

  // ---------- gestures ----------
  update(hands, now) {
    this.handsActive = hands.length > 0;
    // Swipe one open hand left = back, right = forward. Off while writing, dragging or rotating.
    const swipe = this.swipe.update(hands, now, this.mode !== 'Write' && this.mode !== 'Erase' && !this.stroke && !this.libraryDrag);
    if (swipe) { this.navigate(swipe === 'left' ? -1 : 1, now); this.cursor = null; return; }
    if (!this.libraryOpen) {
      super.update(hands, now);
      if (this.scene.model.imported) { this.scene.open = false; if (this.scene.model.parts.length === 1) this.scene.targetExplode = 0; }
      return;
    }
    if (!hands.length) {
      this.selection.miss(now); this.cursor = null; this.prevPinches = new Set(); this.libraryDrag = null;
      if (this.selection.target === null) { this.hover = null; this.uiLatched = null; }
      if (this.handsOn) this.inputStatus = 'Waiting for hands';
      return;
    }
    const h = hands.find(v => v.key === this.pointer.owner) || [...hands].sort((a, b) => a.key.localeCompare(b.key))[0];
    this.cursor = this.pointer.update(h, now);
    const target = stickyHit(this.cursor, this.libButtons || [], this.selection.target);
    const pinched = new Set(hands.filter(v => v.pinch).map(v => v.key)), rising = new Set([...pinched].filter(k => !this.prevPinches.has(k)));
    this.prevPinches = pinched;
    // Pinch and drag in the model list scrolls; a pinch released without dragging picks the card.
    if (h.pinch && 265 < this.cursor[0] && this.cursor[0] < 965 && 211 < this.cursor[1] && this.cursor[1] < 596) {
      this.selection.miss(now); this.inputStatus = 'Pinch and drag: scroll the list';
      if (!this.libraryDrag) { if (!rising.has(h.key)) return; this.libraryDrag = { key: h.key, y: h.tip[1], start: this.itemScroll, original: target, moved: false }; }
      else if (this.libraryDrag.key === h.key) {
        const delta = this.libraryDrag.y - h.tip[1]; this.libraryDrag.moved ||= Math.abs(delta) > 24;
        const next = clamp(this.libraryDrag.start + Math.trunc(delta / 55), 0, Math.max(0, this.items.length - 4));
        if (next !== this.itemScroll) { this.itemScroll = next; this.renderLibrary(); }
      }
      return;
    }
    if (this.libraryDrag) {
      const drag = this.libraryDrag; this.libraryDrag = null;
      if (drag.key === h.key && !h.pinch && !drag.moved && Math.abs(drag.y - h.tip[1]) < 22 && drag.original && target === drag.original) {
        this.libraryAction(drag.original); this.selection.update(drag.original, false, true, now, h.key);
      }
      this.hover = null; return;
    }
    if (target && (h.pointing || h.pinch)) {
      this.inputStatus = 'Point and hold: choose';
      const fire = this.selection.update(target, h.pointing, rising.has(h.key), now, h.key);
      this.hover = target; this.hoverProgress = this.selection.progress;
      if (fire) { this.libraryAction(target); this.uiLatched = target; }
    } else { this.selection.miss(now); this.hover = null; this.uiLatched = null; this.hoverProgress = 0; this.inputStatus = 'Point at a control and hold'; }
  }

  // ---------- mouse and keys ----------
  mouse(type, x, y, wheel = 0) {
    if (!this.libraryOpen) {
      if (type === 'down' && this.buttonAt([x, y]) !== 'auto_rotate') this.autoRotate = false;
      if (type === 'wheel' && x < 253) {
        const next = clamp(this.partScroll + (wheel < 0 ? -3 : 3), 0, Math.max(0, this.scene.model.parts.length - 10));
        if (next !== this.partScroll) { this.partScroll = next; this.rebuildButtons(); }
        return;
      }
      super.mouse(type, x, y, wheel); return;
    }
    if (!this.handsOn) this.cursor = [x, y];
    if (type === 'wheel') this.scrollLibrary(wheel < 0 ? -3 : 3);
    else if (type === 'move' && !this.handsOn) this.hover = this.libraryHit([x, y]);
    else if (type === 'down') { const t = this.libraryHit([x, y]); if (t) this.libraryAction(t); }
  }

  key(k) {
    if (k === 'back' || k === 'forward' || k === '[' || k === ']') { this.navigate(k === 'back' || k === '[' ? -1 : 1); return; }
    if (k === 'b') { this.activate('browse'); return; }
    if (this.libraryOpen) {
      if (k === 'j' || k === 'arrowdown') this.scrollLibrary(3);
      else if (k === 'k' || k === 'arrowup') this.scrollLibrary(-3);
      else if (k === '/') this.editSearch();
      else if (k === 'escape') this.libraryAction('lib:close');
      else if (k === 'h') this.dom.onHands?.();
      return;
    }
    if (k === 'a') { this.activate('auto_rotate'); return; }
    super.key(k);
  }

  // ---------- drawing ----------
  frame(dt, now, overlay, cursorCtx) {
    this.trackPage(now);
    if (this.libraryOpen) {
      this.drawCursor(cursorCtx, true); this.drawSwipeFlash(cursorCtx, now);
      for (const b of this.libButtons || []) {
        const active = b.id === 'cat:' + this.category || b.id === 'group:' + this.group || b.id === 'entry:' + this.chosen;
        b.el.classList.toggle('active', active); b.el.classList.toggle('hover', b.id === this.hover);
        b.bar.style.width = b.id === this.hover && this.handsOn ? `${this.hoverProgress * 100}%` : '0';
      }
      this.dom.status.textContent = this.inputStatus;
      return;
    }
    const s = this.scene;
    if (this.autoRotate && this.mode === 'Explore' && !this.handsActive && !this.mouseDown && !this.stroke) s.yaw += Math.min(Math.max(dt, 0), 0.1) * 0.45;
    if (s.model.imported) s.open = false;
    super.frame(dt, now, overlay, cursorCtx); this.drawSwipeFlash(cursorCtx, now);
    for (const b of this.buttons) if (b.id === 'auto_rotate') b.el.classList.toggle('active', this.autoRotate);
    const d = this.dom;
    d.wsTitle.textContent = s.model.name.slice(0, 60);
    d.disclaimer.textContent = s.model.imported ? 'IMPORTED MODEL / LABELS CHECKED BY AIRLAB' : 'SIMPLIFIED TEACHING MODEL / NOT TO SCALE';
    const a = s.model.attribution;
    d.attribution.hidden = !a;
    const key = a ? a.provider + a.author + a.license : '';
    if (a && d.attribution.dataset.key !== key) {
      d.attribution.dataset.key = key; d.attribution.replaceChildren(el('b', a.provider), el('span', a.author), el('span', a.license));
    }
  }
}
