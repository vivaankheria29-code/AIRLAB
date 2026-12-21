// The AirLab workspace: buttons, part labels, notes, and gestures -> actions.
// Ported from airlab_app.py. Everything is laid out on a 1280 x 720 stage.
import { W, H } from './scene.js';
import { TutorPanel } from './tutor.js';
import { OneEuro, GesturePointer, DwellSelection, SmoothZoom, stickyHit, smoothInk, steadyInk } from './tracking.js';

const MINT = '#6D50FC', GOLD = '#00b8d4', TEXT = '#2f3350', MUTED = '#767c98', PANEL = 'rgba(255,255,255,0.92)', EDGE = '#d9dbf0', BG = '#ffffff';
const NOTES_KEY = 'airlab-notes';
const ERASER_RADIUS = 20; // stage pixels
const inWorkspace = (x, y) => 252 < x && x < 997 && 145 < y && y < 595;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const rgb = c => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`;

export class AirLab {
  constructor(scene, dom) {
    this.scene = scene; this.dom = dom;
    this.mode = 'Explore'; this.cursor = null; this.hover = null; this.hoverProgress = 0;
    this.prevPinches = new Set(); this.manip = null; this.manipTime = -100;
    this.stroke = null; this.strokeOwner = null; this.strokeTime = 0; this.lastPen = null;
    // Ink waits for the pinch to be released once after a control fires, so the pinch or point that chose Write never inks.
    this.penReady = false;
    this.pointer = new GesturePointer(); this.selection = new DwellSelection(); this.zoomControl = new SmoothZoom();
    // Only the pen cursor is filtered live; the ink itself is smoothed without lag (see pen()).
    this.filters = [new OneEuro(1.5, 0.05), new OneEuro(1.5, 0.05)];
    this.message = 'Point at a part to inspect it.'; this.challenge = false; this.completed = false;
    this.mouseDown = false; this.mouseLast = null; this.mouseCapture = false;
    this.showLabels = true; this.handsOn = false; this.handsLoading = false; this.inputStatus = 'Mouse: drag to rotate, scroll to zoom';
    this.anchors = new Map(); this.undo = [];
    this.notes = this.loadNotes();
    this.tutorOpen = false; this.tutor = new TutorPanel(this);
    this.buttons = []; this.rebuildButtons();
  }

  get annotations() { return (this.notes[this.scene.model.id] ??= []); }

  // ---------- buttons ----------
  rebuildButtons() {
    const b = this.buttonList();
    this.buttons = b; this.renderButtons(this.dom.buttons, b);
  }

  renderButtons(layer, b) {
    layer.replaceChildren();
    for (const btn of b) {
      const el = document.createElement('div'); el.className = 'btn' + (btn.part ? ' part' : '') + (btn.cls ? ' ' + btn.cls : '');
      const [x, y, width, height] = btn.box;
      if (y >= 151 && y + height <= 589 && ((x >= 24 && x + width <= 247) || (x >= 1011 && x + width <= 1256))) el.classList.add('on-panel');
      Object.assign(el.style, { left: btn.box[0] + 'px', top: btn.box[1] + 'px', width: btn.box[2] + 'px', height: btn.box[3] + 'px' });
      if (btn.part) { const dot = document.createElement('i'); dot.style.background = rgb(btn.part.color); el.append(dot); }
      if (btn.render) btn.render(el);
      const span = document.createElement('span'); span.textContent = btn.label; el.append(span);
      const bar = document.createElement('b'); el.append(bar);
      btn.el = el; btn.span = span; btn.bar = bar; layer.append(el);
    }
  }

  buttonList() {
    const b = [], s = this.scene;
    s.models.forEach((m, i) => b.push({ id: `model:${i}`, box: [267 + i * 178, 83, 165, 47], label: m.name }));
    s.model.parts.forEach((p, i) => b.push({ id: `part:${p.id}`, box: [35, 193 + i * 31, 203, 27], label: p.name, part: p }));
    [['explore', 'Explore'], ['write', 'Write'], ['label', 'Pin label'], ['cut', 'Cutaway'], ['explode', 'Separate'], ['undo', 'Undo note'], ['reset', 'Reset view'], ['save', 'Save notes']]
      .forEach(([id, label], i) => b.push({ id, box: [25 + i * 155, 613, 144, 42], label }));
    b.push({ id: 'challenge', box: [1026, 530, 214, 39], label: this.challenge ? 'Exit challenge' : 'Try a challenge' });
    b.push({ id: 'zoom', box: [565, 25, 210, 42], label: 'Finger zoom' });
    b.push({ id: 'labels', box: [1010, 83, 230, 40], label: this.showLabels ? 'Labels: on' : 'Labels: off' });
    // Right panel tabs: the part inspector, or the AI tutor (local Ollama).
    b.push({ id: 'tab:inspector', box: [1021, 161, 110, 28], label: 'Part inspector', cls: 'tab' },
      { id: 'tab:tutor', box: [1136, 161, 110, 28], label: 'AI tutor', cls: 'tab' });
    if (this.tutorOpen) b.push(...this.tutor.buttons());
    return b;
  }

  buttonAt(p) { return p ? this.buttons.find(b => b.box[0] <= p[0] && p[0] <= b.box[0] + b.box[2] && b.box[1] <= p[1] && p[1] <= b.box[1] + b.box[3])?.id ?? null : null; }

  activate(id) {
    this.finishStroke(); this.manip = null; this.zoomControl.reset(); this.penReady = false;
    const s = this.scene;
    if (id.startsWith('model:')) {
      s.switch(+id.split(':')[1]); this.mode = 'Explore'; this.challenge = false; this.completed = false;
      this.message = 'New model ready. Point at a part.';
    } else if (id.startsWith('part:')) this.select(id.slice(5));
    else if (id === 'erase') {
      this.mode = 'Erase';
      this.message = this.annotations.length ? 'Pinch and touch a stroke to erase it. With the mouse, drag over it.' : 'Nothing written on this model yet.';
    }
    else if (['explore', 'write', 'zoom'].includes(id)) {
      this.mode = id[0].toUpperCase() + id.slice(1);
      if (id === 'write') { s.explode = s.targetExplode; this.message = 'Pinch thumb and index to write; let go to lift the pen. With the mouse, drag to write.'; }
      else if (id === 'zoom') this.message = 'Keep other fingers curled. Spread thumb + index to zoom in; bring them together to zoom out.';
      else this.message = 'Pinch and move to rotate. With the mouse, drag.';
    } else if (id === 'labels') { this.showLabels = !this.showLabels; this.message = this.showLabels ? 'Part labels shown.' : 'Part labels hidden.'; }
    else if (id === 'hands') { this.dom.onHands?.(); return; }
    else if (id.startsWith('tab:')) {
      this.tutorOpen = id === 'tab:tutor'; this.tutor.show(this.tutorOpen);
      this.dom.inspector.hidden = this.tutorOpen; this.dom.camera?.classList.toggle('tutor', this.tutorOpen);
      this.message = this.tutorOpen ? 'AI tutor: select a part, then hold Explain, Simpler or Quiz me.' : 'Point at a part to inspect it.';
    } else if (id.startsWith('tutor:')) { this.tutor.run(id.slice(6)); return; }
    else if (id === 'cut' && s.model.parts.some(p=>p.shell)) {
      s.open = !s.open;
      if(s.model.id==='featured:mars'){
        s.yaw=s.open?-.78:-.28; s.pitch=.17;
        if(s.selected && (s.part(s.selected)?.interior || s.part(s.selected)?.shell))s.selected=null;
      }
    }
    else if (id === 'explode') { s.targetExplode = s.targetExplode > 0.5 ? 0 : 1; if (s.targetExplode) s.open = true; }
    else if (id === 'reset') { s.resetPose(); this.clearNotes(); this.message = 'View reset and notes cleared. Undo note brings them back.'; }
    else if (id === 'undo') this.message = this.undoNote() ? 'Last note removed.' : 'No note to undo on this model.';
    else if (id === 'label') {
      if (!s.selected) this.message = 'Select a part first.';
      else if (this.annotations.length >= 500) { this.message = 'Note limit reached. Undo a note first.'; return; }
      else { this.addNote({ kind: 'label', part: s.selected, points: [[0, 0, 0]] }); this.message = 'Part label attached.'; }
    } else if (id === 'save') { this.saveNotes(); this.message = 'Notes saved in this browser.'; }
    else if (id === 'challenge') { this.challenge = !this.challenge; this.completed = false; this.message = 'Point to your answer.'; }
    this.rebuildButtons();
  }

  select(id) {
    const s = this.scene; s.selected = id;
    if (this.challenge) {
      this.completed = id === s.model.answer;
      this.message = this.completed ? 'Correct! Explain how its structure helps its function.' : 'Not yet. Read the part description and try again.';
    } else this.message = `Selected ${s.part(id).name}. Choose Write to attach notes.`;
  }

  // ---------- notes (saved in this browser) ----------
  loadNotes() {
    const clean = Object.fromEntries(this.scene.models.map(m => [m.id, []]));
    try {
      const data = JSON.parse(localStorage.getItem(NOTES_KEY) || 'null');
      if (data?.format !== 'airlab-notes' || data.version !== 1) return clean;
      const builtin = new Map(this.scene.models.map(m => [m.id, new Set(m.parts.map(p => p.id))]));
      for (const [id, notes] of Object.entries(data.models || {}).slice(0, 300)) {
        if (!Array.isArray(notes) || id.length > 200) continue;
        const known = builtin.get(id);
        clean[id] ??= [];
        for (const n of notes.slice(0, 500)) {
          const ok = (n.kind === 'ink' || n.kind === 'label') && typeof n.part === 'string' && (!known || known.has(n.part)) && Array.isArray(n.points) && n.points.length >= 1 && n.points.length <= 1800
            && n.points.every(p => Array.isArray(p) && p.length === 3 && p.every(v => Number.isFinite(v) && Math.abs(v) <= 30));
          if (ok) clean[id].push({ kind: n.kind, part: n.part, points: n.points });
        }
      }
    } catch { /* unreadable notes: start fresh, never crash */ }
    return clean;
  }
  saveNotes() {
    try { localStorage.setItem(NOTES_KEY, JSON.stringify({ format: 'airlab-notes', version: 1, models: this.notes })); }
    catch { this.message = 'Could not save notes in this browser.'; }
  }
  addNote(note) {
    this.undo.push([this.scene.model.id, JSON.parse(JSON.stringify(this.annotations))]);
    this.undo = this.undo.slice(-30); this.annotations.push(note); this.saveNotes();
  }
  /** Removes every note on the current model in one undoable step; returns false when there was nothing to clear. */
  clearNotes() {
    if (!this.annotations.length) return false;
    this.undo.push([this.scene.model.id, this.annotations]);
    this.undo = this.undo.slice(-30); this.notes[this.scene.model.id] = []; this.saveNotes();
    return true;
  }
  undoNote() {
    for (let i = this.undo.length - 1; i >= 0; i--) {
      const [key, notes] = this.undo[i];
      if (key === this.scene.model.id) { this.notes[key] = notes; this.undo.splice(i, 1); this.saveNotes(); return true; }
    }
    return false;
  }

  /** Removes every note the eraser touches: a whole stroke, or a pinned label. One eraser drag is one undo step. */
  eraseAt(point) {
    const s = this.scene, r = ERASER_RADIUS, [ex, ey] = point;
    const segNear = (a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
      const t = len ? clamp(((ex - a.x) * dx + (ey - a.y) * dy) / len, 0, 1) : 0;
      return Math.hypot(a.x + dx * t - ex, a.y + dy * t - ey) <= r;
    };
    const touched = note => {
      const pts = s.part(note.part) && note.points.length ? s.project(note.points, note.part) : null;
      // Notes that are not on screen cannot be under the eraser.
      if (!pts || !pts.every(p => p.ok)) return false;
      return pts.length === 1 ? segNear(pts[0], pts[0]) : pts.some((p, i) => i && segNear(pts[i - 1], p));
    };
    const out = this.annotations.filter(n => !touched(n)), changed = out.length !== this.annotations.length;
    if (!changed) return false;
    if (!this.erasing) { this.undo.push([s.model.id, this.annotations]); this.undo = this.undo.slice(-30); this.erasing = true; }
    this.notes[s.model.id] = out;
    return true;
  }
  endErase() { if (this.erasing) { this.erasing = false; this.saveNotes(); } }

  finishStroke() {
    this.endErase();
    if (this.stroke && this.stroke.points.length >= 2) {
      let pts = smoothInk(this.stroke.points);
      if (pts.length > 1800) pts = Array.from({ length: 1800 }, (_, i) => pts[Math.round(i * (pts.length - 1) / 1799)]);
      this.addNote({ kind: 'ink', part: this.stroke.part, points: pts });
    }
    this.stroke = null; this.strokeOwner = null; this.lastPen = null;
  }

  /** Pen cursor: the nib, lightly filtered so it sits still when the hand does. */
  penCursor(hand, now) { return hand.nib.map((v, k) => clamp(this.filters[k].filter(v, now), 0, k ? H - 1 : W - 1)); }

  pen(point, owner, now) {
    const s = this.scene;
    // A long gap or a distant reappearance starts a new stroke rather than bridging empty space.
    if (this.stroke && (owner !== this.strokeOwner || now - this.strokeTime > 0.30 || dist(point, this.lastPen) > 105)) this.finishStroke();
    if (!this.stroke) {
      if (this.annotations.length >= 500) { this.message = 'Note limit reached. Undo a note first.'; return; }
      s.updateMatrices();
      // Ink sticks to whatever part you start writing on; on empty space it goes to the selected
      // part, or else the model's first part, so it still turns and moves with the model.
      const part = s.pick(...point) || s.selected || s.model.parts.find(p => s.meshes.has(p.id))?.id;
      if (!part) return;
      this.stroke = { part, raw: [], points: [], plane: s.partWorldZ(part) + 0.3 }; this.strokeOwner = owner; this.lastPen = null;
    }
    // Keep raw samples (skipping ones that barely moved, so a still hand doesn't pile up jitter)
    // and smooth the whole stroke both ways: clean lines with no lag behind the hand.
    if (!this.lastPen || dist(point, this.lastPen) >= 1.5) {
      const local = s.inkPoint(point[0], point[1], this.stroke.part, this.stroke.plane);
      if (local) { this.stroke.raw.push(local); this.stroke.points = steadyInk(this.stroke.raw); this.lastPen = point; }
    }
    this.strokeTime = now;
    if (this.stroke.raw.length >= 600) this.finishStroke();
  }

  // ---------- hands: one action per update, checked in priority order ----------
  update(hands, now) {
    const s = this.scene;
    const pinches = new Set(hands.filter(h => h.pinch).map(h => h.key));
    const rising = new Set([...pinches].filter(k => !this.prevPinches.has(k))); this.prevPinches = pinches;
    if (!hands.length) {
      this.selection.miss(now); this.zoomControl.reset(); this.cursor = null; this.manip = null;
      if (this.handsOn) this.inputStatus = 'Waiting for hands';
      if (this.selection.target === null) { this.hover = null; this.hoverProgress = 0; }
      if (this.stroke && now - this.strokeTime > 0.30) this.finishStroke();
      return;
    }
    hands = [...hands].sort((a, b) => a.key.localeCompare(b.key));
    const owner = this.strokeOwner || this.pointer.owner;
    const hand = hands.find(h => h.key === owner) || hands[0];
    this.cursor = this.pointer.update(hand, now);
    const button = stickyHit(this.cursor, this.buttons, this.selection.target);
    if (button && (hand.pointing || hand.pinch) && hands.filter(h => h.pinch).length < 2) {
      this.manip = null; this.inputStatus = 'Selecting a control'; this.zoomControl.reset();
      if (this.stroke) this.finishStroke();
      const fire = this.selection.update(button, hand.pointing, rising.has(hand.key), now, hand.key);
      this.hover = button; this.hoverProgress = this.selection.progress;
      if (fire) this.activate(button);
      return;
    }
    if (this.mode === 'Erase') {
      this.selection.miss(now); this.manip = null; this.hover = null; this.hoverProgress = 0;
      if (!hand.pinch) this.penReady = true;
      if (hand.pinch && this.penReady && inWorkspace(...this.cursor)) { this.eraseAt(this.cursor); this.inputStatus = 'Erasing'; }
      else { this.endErase(); this.inputStatus = this.penReady ? 'Eraser up: pinch to erase' : 'Let go, then pinch to erase'; }
      return;
    }
    if (this.mode === 'Write') {
      this.selection.miss(now); this.manip = null; this.inputStatus = 'Air pen active';
      if (this.stroke && !hands.some(h => h.key === this.strokeOwner)) { if (now - this.strokeTime <= 0.30) return; this.finishStroke(); }
      // Pinch thumb and index together to put the pen down; let go to lift it. The cursor
      // shows the nib (between the two fingertips), which is exactly where ink lands.
      this.cursor = this.penCursor(hand, now);
      if (!hand.pinch) this.penReady = true;
      if (hand.pinch && this.penReady && inWorkspace(...hand.nib)) {
        // While the fingers are already parting (release not yet confirmed), add no ink: no tails.
        if (hand.pinchRaw) this.pen(hand.nib, hand.key, now);
        this.inputStatus = 'Writing';
      } else { this.finishStroke(); this.inputStatus = this.penReady ? 'Pen up: pinch to write' : 'Let go, then pinch to write'; }
      this.hover = null; this.hoverProgress = 0; return;
    }
    this.finishStroke();
    const pinched = hands.filter(h => h.pinch), palms = hands.filter(h => h.gesture === 'Open_Palm');
    if (this.mode === 'Zoom' && pinched.length < 2) {
      this.selection.miss(now); this.manip = null; this.hover = null; this.hoverProgress = 0;
      if (hands.length === 1 && hand.zoomPose && inWorkspace(...this.cursor)) {
        s.zoom = this.zoomControl.update(`fingers:${hand.key}`, clamp(hand.fingerSpan, 0.12, 2), s.zoom, now);
        this.inputStatus = `Finger zoom: ${s.zoom.toFixed(2)}x`;
      } else { this.zoomControl.reset(); this.inputStatus = 'Thumb + index in model area'; }
      return;
    }
    if (pinched.length >= 2) {
      this.selection.miss(now);
      const [a, b] = pinched;
      s.onBimanual?.(a.pinchPoint, b.pinchPoint, now);
      s.zoom = this.zoomControl.update(`zoom:${a.key}:${b.key}`, Math.max(dist(a.pinchPoint, b.pinchPoint), 50), s.zoom, now);
      this.manip = null; this.manipTime = now; this.inputStatus = 'Two pinches: zoom'; this.hover = null; return;
    }
    this.zoomControl.reset();
    if (palms.length >= 2) {
      this.selection.miss(now);
      const [a, b] = palms, d = dist(a.palm, b.palm), sig = `separate:${a.key}:${b.key}`;
      if (this.manip && this.manip.sig === sig && now - this.manipTime < 0.25) { s.targetExplode = clamp(this.manip.amount + (d - this.manip.start) / 320, 0, 1); s.open = true; }
      else this.manip = { sig, start: d, amount: s.targetExplode };
      this.manipTime = now; this.inputStatus = 'Two open hands: separate'; this.hover = null; return;
    }
    if (pinched.length === 1) {
      this.selection.miss(now);
      const h = pinched[0], sig = `rotate:${h.key}`, p = h.pinchPoint;
      if (this.manip && this.manip.sig === sig && now - this.manipTime < 0.25) {
        const dx = p[0] - this.manip.point[0], dy = p[1] - this.manip.point[1];
        if (Math.hypot(dx, dy) < 110) s.dragRotate(dx * 0.008, dy * 0.007);
      }
      s.touch(); this.manip = { sig, point: [...p] }; this.manipTime = now; this.hover = null; this.inputStatus = 'Pinch and drag: rotate'; return;
    }
    this.manip = null; this.inputStatus = 'Point and hold: inspect';
    if (hand.pointing && inWorkspace(...hand.tip)) {
      const hit = s.pick(...this.cursor), target = hit ? 'surface:' + hit : null;
      const fire = this.selection.update(target, true, false, now, hand.key, 0.28);
      this.hover = target; this.hoverProgress = this.selection.progress;
      if (hit && fire && s.selected !== hit) this.select(hit);
    } else { this.selection.miss(now); this.hover = null; this.hoverProgress = 0; }
  }

  // ---------- mouse ----------
  mouse(type, x, y, wheel = 0) {
    const now = performance.now() / 1000, s = this.scene;
    if (!this.handsOn) this.cursor = [x, y];
    const button = this.buttonAt([x, y]);
    if (type === 'down') {
      this.mouseCapture = !!button;
      if (button) { this.activate(button); return; }
      if (!inWorkspace(x, y)) return;
      this.mouseDown = true; this.mouseLast = [x, y];
      if (this.mode === 'Write') this.pen([x, y], 'mouse', now);
      else if (this.mode === 'Erase') this.eraseAt([x, y]);
      else { s.held = true; s.touch(); const hit = s.pick(x, y); if (hit) this.select(hit); }
    } else if (type === 'move') {
      this.hover = this.handsOn ? this.hover : button;
      if (!this.mouseDown || this.mouseCapture) return;
      if (this.mode === 'Write') { if (inWorkspace(x, y)) this.pen([x, y], 'mouse', now); }
      else if (this.mode === 'Erase') { if (inWorkspace(x, y)) this.eraseAt([x, y]); }
      else s.dragRotate((x - this.mouseLast[0]) * 0.008, (y - this.mouseLast[1]) * 0.007, false);
      this.mouseLast = [x, y];
    } else if (type === 'up') { this.mouseDown = false; this.mouseCapture = false; s.held = false; this.finishStroke(); }
    // Trackpads send many small steps and wheels a few big ones; both glide (see Scene.tick).
    else if (type === 'wheel' && inWorkspace(x, y)) s.nudgeZoom(Math.exp(-clamp(wheel, -120, 120) * 0.0018));
  }

  key(k) {
    const map = { w: 'write', e: 'explore', x: 'cut', o: 'explode', l: 'label', z: 'undo', r: 'reset', s: 'save', n: 'labels', h: 'hands' };
    if (map[k]) this.activate(map[k]);
    else if (k >= '1' && k <= '4') this.activate('model:' + (+k - 1));
  }

  // ---------- drawing ----------
  labelAnchor(part, shellIndex) {
    const key = part.id + '|' + this.scene.model.id;
    if (!this.anchors.has(key)) {
      const p = part.mesh.positions, n = p.length / 3;
      let best = [0, 0, 0];
      if (part.anchor) return {point:part.anchor,size:1};
      if (part.shell) {
        const a = [100, 130, 60, 155, 30][shellIndex % 5] * Math.PI / 180; let top = -Infinity;
        for (let i = 0; i < n; i++) { const sc = p[i * 3] * Math.cos(a) + p[i * 3 + 1] * Math.sin(a) - 2 * Math.abs(p[i * 3 + 2]); if (sc > top) { top = sc; best = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]; } }
      } else {
        // Nearest triangle centre to the middle: always on a real piece, even for scattered parts.
        const mean = [0, 1, 2].map(k => { let s = 0; for (let i = 0; i < n; i++) s += p[i * 3 + k]; return s / n; });
        let near = Infinity; const idx = part.mesh.indices;
        for (let t = 0; t < idx.length; t += 3) {
          const c = [0, 1, 2].map(k => (p[idx[t] * 3 + k] + p[idx[t + 1] * 3 + k] + p[idx[t + 2] * 3 + k]) / 3);
          const d2 = (c[0] - mean[0]) ** 2 + (c[1] - mean[1]) ** 2 + (c[2] - mean[2]) ** 2;
          if (d2 < near) { near = d2; best = c; }
        }
      }
      let size = 0;
      for (let k = 0; k < 3; k++) { let lo = Infinity, hi = -Infinity; for (let i = k; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } if (hi > lo) size = Math.max(size, hi - lo); }
      if (part.object && !part.mesh.indices.length) size = 1;
      this.anchors.set(key, { point: best, size });
      if (this.anchors.size > 800) this.anchors.clear();
    }
    return this.anchors.get(key);
  }

  drawPartLabels(ctx) {
    const s = this.scene;
    // Labels would give the answer away during a challenge.
    if (!this.showLabels || (this.challenge && !this.completed)) return;
    const compact = innerWidth < 800;
    const [leftX, rightX, top, bottom, gap] = compact ? [20,1260,55,680,57] : [262, 990, 208, 556, 25];
    const capacity = Math.floor((bottom - top) / gap) + 1;
    let items = [], shells = 0;
    const best = new Map();
    for (const part of s.model.parts) {
      if(part.object && !part.object.visible) continue;
      const anchor = this.labelAnchor(part, shells); if (part.shell) shells++;
      // Unnamed pieces get no floating label; repeated names (137 ribosomes) get one, on the largest.
      if (part.unnamed && part.id !== s.selected) continue;
      const [q] = s.project([anchor.point], part.id);
      if (!q.ok || !(leftX < q.x && q.x < rightX && 150 < q.y && q.y < 590)) continue;
      const item = { part, x: q.x, y: q.y, size: anchor.size, selected: part.id === s.selected };
      const seen = best.get(part.name);
      if (!seen || item.selected || (!seen.selected && item.size > seen.size)) best.set(part.name, item);
    }
    items = [...best.values()];
    if (items.length > 2 * capacity) items = items.sort((a, b) => (b.selected - a.selected) || (b.size - a.size)).slice(0, 2 * capacity);
    items.sort((a, b) => a.x - b.x);
    const middle = (leftX + rightX) / 2;
    const left = items.filter(i => i.x < middle), right = items.filter(i => i.x >= middle);
    while (left.length > capacity) right.unshift(left.pop());
    while (right.length > capacity) left.push(right.shift());
    ctx.font = compact ? '500 37px Arial' : '14px Arial'; ctx.textBaseline = 'alphabetic';
    for (const [side, group] of [['left', left], ['right', right]]) {
      group.sort((a, b) => a.y - b.y);
      const slots = group.map(i => clamp(i.y, top, bottom));
      for (let k = 1; k < slots.length; k++) slots[k] = Math.max(slots[k], slots[k - 1] + gap);
      if (slots.length && slots.at(-1) > bottom) { slots[slots.length - 1] = bottom; for (let k = slots.length - 2; k >= 0; k--) slots[k] = Math.min(slots[k], slots[k + 1] - gap); }
      group.forEach((item, k) => {
        const ly = Math.round(slots[k]), full = item.part.name;
        let name = full;
        const limit = compact ? 330 : 194;
        if (ctx.measureText(name).width > limit) {
          let end = Math.min(40, full.length);
          while (end > 1 && ctx.measureText(full.slice(0,end)+'…').width > limit) end--;
          name = full.slice(0,end)+'…';
        }
        const tw = ctx.measureText(name).width;
        const bx = side === 'left' ? leftX : rightX - tw - 12, edge = side === 'left' ? bx + tw + 12 : bx, elbow = side === 'left' ? edge + 14 : edge - 14;
        ctx.strokeStyle = item.selected ? MINT : '#a3a8c6'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(item.x, item.y); ctx.lineTo(elbow, ly - 5); ctx.lineTo(edge, ly - 5); ctx.stroke();
        ctx.fillStyle = BG; ctx.beginPath(); ctx.arc(item.x, item.y, 4, 0, 7); ctx.fill();
        ctx.fillStyle = rgb(item.part.color); ctx.beginPath(); ctx.arc(item.x, item.y, 3, 0, 7); ctx.fill();
        const y = ly - (compact ? 36 : 16), height = compact ? 48 : 21;
        ctx.fillStyle = PANEL; ctx.fillRect(bx, y, tw + 12, height);
        ctx.strokeStyle = item.selected ? MINT : EDGE; ctx.strokeRect(bx + .5, y + .5, tw + 11, height - 1);
        ctx.fillStyle = item.selected ? MINT : TEXT; ctx.fillText(name, bx + 6, ly);
      });
    }
  }

  drawNotes(ctx) {
    const s = this.scene;
    // The live stroke is drawn with the same curve smoothing it gets when saved, so it never jumps on release.
    const notes = [...this.annotations, ...(this.stroke ? [{ ...this.stroke, kind: 'ink', points: smoothInk(this.stroke.points) }] : [])];
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const note of notes) {
      if (!s.part(note.part) || !note.points.length) continue;
      const pts = s.project(note.points, note.part);
      if (!pts.every(p => p.ok)) continue;
      if (note.kind === 'ink' && pts.length > 1) {
        for (const [color, width] of [['rgba(255,255,255,0.9)', 7], [MINT, 3]]) {
          ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
          pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
        }
      } else if (note.kind === 'label') {
        const { x, y } = pts[0], tx = clamp(x + 38, 265, 815), ty = clamp(y - 38, 165, 570), name = s.part(note.part).name;
        ctx.strokeStyle = MINT; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.font = '14px "Didact Gothic", system-ui, sans-serif'; const w = ctx.measureText(name).width + 20;
        ctx.fillStyle = PANEL; ctx.fillRect(tx - 5, ty - 20, w, 29); ctx.fillStyle = MINT; ctx.fillText(name, tx + 3, ty);
      }
    }
    if (this.mode === 'Erase' && this.cursor && inWorkspace(...this.cursor)) {
      const [x, y] = this.handsOn && this.cursorView ? this.cursorView : this.cursor;
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, ERASER_RADIUS, 0, 7); ctx.fill(); ctx.stroke();
    }
    if (s.selected) {
      const [p] = s.project([[0, 0, 0]], s.selected);
      if (p?.ok && inWorkspace(p.x, p.y)) { ctx.strokeStyle = MINT; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, 7); ctx.stroke(); }
    }
  }

  drawCursor(ctx) {
    ctx.clearRect(0, 0, W, H);
    if (!this.cursor || !this.handsOn) { this.cursorView = null; return; } // the normal mouse pointer is enough
    // Tracking updates ~30 times a second; glide the drawn cursor between updates so it never steps.
    const t = performance.now() / 1000, dt = Math.min(0.1, t - (this.cursorViewTime ?? t)); this.cursorViewTime = t;
    const v = this.cursorView, k = 1 - Math.exp(-dt * 28);
    this.cursorView = !v || Math.hypot(this.cursor[0] - v[0], this.cursor[1] - v[1]) > 300 ? [...this.cursor]
      : [v[0] + (this.cursor[0] - v[0]) * k, v[1] + (this.cursor[1] - v[1]) * k];
    const [x, y] = this.cursorView;
    ctx.strokeStyle = MINT; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 11, 0, 7); ctx.stroke();
    ctx.fillStyle = TEXT; ctx.beginPath(); ctx.arc(x, y, 2, 0, 7); ctx.fill();
    if (this.hover && this.hoverProgress > 0) {
      ctx.strokeStyle = GOLD; ctx.beginPath(); ctx.arc(x, y, 17, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * this.hoverProgress); ctx.stroke();
    }
  }

  frame(dt, now, overlay, cursorCtx) {
    const s = this.scene, d = this.dom;
    s.tick(dt); s.render();
    overlay.clearRect(0, 0, W, H);
    overlay.save(); overlay.beginPath(); if (innerWidth < 800) overlay.rect(0,0,W,H); else overlay.rect(253, 144, 745, 452); overlay.clip();
    this.drawPartLabels(overlay); this.drawNotes(overlay);
    overlay.restore();
    this.drawCursor(cursorCtx);
    // Buttons: active state, hover and the hold-progress bar.
    for (const b of this.buttons) {
      const active = b.id === `model:${s.index}` || b.id === `part:${s.selected}` || b.id === this.mode.toLowerCase()
        || (b.id === 'cut' && s.open) || (b.id === 'explode' && s.targetExplode > 0.5) || (b.id === 'labels' && this.showLabels)
        || (b.id === 'tab:tutor' && this.tutorOpen) || (b.id === 'tab:inspector' && !this.tutorOpen);
      b.el.classList.toggle('active', active); b.el.classList.toggle('hover', b.id === this.hover);
      b.bar.style.width = b.id === this.hover && this.handsOn ? `${this.hoverProgress * 100}%` : '0';
      if (b.id === 'cut' || b.id === 'explode') {
        const unavailable = b.id === 'cut' ? !s.model.parts.some(p=>p.shell) : s.model.parts.length === 1;
        b.el.disabled = unavailable;
        b.el.classList.toggle('disabled', unavailable);
        if (unavailable) b.el.classList.remove('active');
        const label = b.id === 'cut' ? (unavailable ? 'No cutaway' : 'Cutaway') : (unavailable ? 'One mesh' : 'Separate');
        if (b.span.textContent !== label) b.span.textContent = label;
      }
      if (b.part) b.span.textContent = this.challenge && !this.completed && s.selected !== b.part.id ? `Structure ${s.model.parts.indexOf(b.part) + 1}` : b.part.name;
    }
    d.mode.textContent = `01 / ${this.mode.toUpperCase()}`;
    d.modelName.textContent = s.model.name.toUpperCase(); d.subtitle.textContent = s.model.subtitle;
    this.drawLegend();
    this.updateInspector();
  }

  updateInspector() {
    const s=this.scene,d=this.dom;
    const part = s.selected && s.part(s.selected);
    const key = `${s.model.id}|${s.selected}|${this.annotations.length}`;
    if (this.tutorOpen) this.tutor.update();
    if (key === this.inspectorKey) { d.message.textContent = this.message; d.status.textContent = this.inputStatus; this.drawChallenge(); return; }
    this.inspectorKey = key; d.inspector.innerHTML = '';
    if (part) {
      const count = this.annotations.filter(n => n.part === part.id).length;
      d.inspector.append(el('h2', part.name), el('p', part.description, 'text'), el('p', `${count} attached note${count === 1 ? '' : 's'}`, 'mint count'),
        el('p', 'Choose Write, then draw in the central workspace. Notes follow this part.', 'muted hint'));
    } else d.inspector.append(el('h2', 'Reach into the model.'), el('p', 'Point and hold on a visible structure, or select a name in the list.', 'muted gap'),
      el('p', s.model.imported ? 'Labels are checked by AirLab. Parts the creator did not build cannot be revealed.' : s.model.parts.some(p=>p.shell) ? 'Cutaway reveals the inside. Separate spreads the parts apart.' : 'Select a part to learn about it. Separate spreads the parts apart.', 'muted'));
    d.message.textContent = this.message; d.status.textContent = this.inputStatus;
    this.drawChallenge();
  }

  drawLegend() {
    const erase = this.mode === 'Erase', write = erase || this.mode === 'Write', key = erase ? 'erase' : write ? 'write' : 'explore';
    if (this.legendKey === key) return;
    this.legendKey = key;
    const items = write
      ? [['pinch', 28], [erase ? 'Erase' : 'Write', 56], ['palm', 145], ['Let go / move', 174], ...(erase ? [] : [['pinch', 310], ['Next word / same part', 338]])]
      : [['pinch', 28], ['Rotate', 56], ['pinch', 145], ['pinch', 166], ['Zoom', 194], ['point', 278], ['Inspect / write', 306], ['palm', 477], ['palm', 500], ['Separate', 530], ['palm', 615], ['Swipe: back / forward', 643]];
    this.dom.legend.replaceChildren(...items.map(([v, x]) => {
      const icon = ['point', 'pinch', 'palm'].includes(v), node = icon ? new Image() : el('span', v);
      if (icon) { node.src = `icons/${v}.png`; node.alt = ''; }
      node.style.left = x + 'px'; return node;
    }));
  }

  drawChallenge() {
    const d = this.dom; d.challenge.hidden = !this.challenge;
    const text = this.challenge ? `${this.completed ? 'CORRECT' : 'FIND IT'}|${this.scene.model.question}` : '';
    if (text === this.challengeText) return;
    this.challengeText = text; d.challenge.replaceChildren();
    if (this.challenge) d.challenge.append(el('b', this.completed ? 'CORRECT' : 'FIND IT'), el('span', this.scene.model.question));
  }
}

function el(tag, text, cls) { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; }
