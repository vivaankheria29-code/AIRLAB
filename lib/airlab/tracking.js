// Hand tracking in the browser, ported from airlab_tracking.py and airlab_controls.py.
// The camera picture and hand points never leave this device.
import { W, H } from './scene.js';

// Reach box: the part of the camera picture (fractions) that maps to the whole screen,
// so the bottom toolbar is reachable with the whole hand still in view.
export const REACH_X = [0.10, 0.90];
export const REACH_Y = [0.06, 0.72];
export const screenPoint = (x, y) => [
  (x - REACH_X[0]) / (REACH_X[1] - REACH_X[0]) * W,
  (y - REACH_Y[0]) / (REACH_Y[1] - REACH_Y[0]) * H,
];

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Adaptive low-pass filter: steady when you move slowly, fast when you move fast. */
export class OneEuro {
  constructor(minCutoff = 1.6, beta = 0.015, dCutoff = 1) { this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.reset(); }
  reset() { this.t = null; this.x = null; this.dx = 0; }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (this.t === null) { this.t = t; this.x = x; this.dx = 0; return x; }
    const dt = Math.max(t - this.t, 1e-3);
    const d = (x - this.x) / dt;
    const ad = OneEuro.alpha(this.dCutoff, dt);
    this.dx = ad * d + (1 - ad) * this.dx;
    const a = OneEuro.alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt);
    this.x = a * x + (1 - a) * this.x; this.t = t;
    return this.x;
  }
}

/**
 * Centered Gaussian smoothing over a stroke's samples. Unlike a live filter it looks both
 * ways, so it removes hand jitter without dragging the ink behind the hand. The window
 * shrinks at the ends, so the first and last points stay exactly where they were.
 */
export function steadyInk(points, sigma = 1.25) {
  const r = Math.ceil(sigma * 2.5), w = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-((k - r) ** 2) / (2 * sigma * sigma)));
  return points.map((p, i) => {
    const m = Math.min(r, i, points.length - 1 - i), out = p.map(() => 0); let total = 0;
    for (let k = -m; k <= m; k++) { const q = points[i + k], wk = w[k + r]; total += wk; for (let j = 0; j < out.length; j++) out[j] += q[j] * wk; }
    return out.map(v => v / total);
  });
}

/** Smooth a stroke with bounded quadratic curves, keeping both ends. */
export function smoothInk(points) {
  if (points.length < 3) return points.map(p => [...p]);
  const mid = points.slice(0, -1).map((p, i) => p.map((v, k) => (v + points[i + 1][k]) / 2));
  const out = [[...points[0]]];
  for (let i = 0; i < mid.length - 1; i++) {
    for (let s = 0; s < 5; s++) {
      const t = s / 4;
      out.push(mid[i].map((v, k) => (1 - t) ** 2 * v + 2 * (1 - t) * t * points[i + 1][k] + t * t * mid[i + 1][k]));
    }
  }
  out.push([...points[points.length - 1]]);
  return out;
}

// ---- user settings: sensitivity (how far the hand moves) and smoothing ----

const SETTINGS_KEY = 'airlab-hand-settings';
/** 1..10. Sensitivity 5 and smoothing 5 are the defaults. */
export const handSettings = { sensitivity: 5, smoothing: 5 };
try { Object.assign(handSettings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* keep defaults */ }

/** Change settings (any subset), apply them and remember them on this device. */
export function setHandSettings(patch) {
  for (const k of ['sensitivity', 'smoothing']) if (k in patch) handSettings[k] = clamp(Math.round(+patch[k] || 5), 1, 10);
  applyReach();
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(handSettings)); } catch { /* private mode: keep in memory */ }
}

// Higher sensitivity = a smaller reach box = less hand movement to cross the screen.
function applyReach() {
  const s = handSettings.sensitivity;
  const k = s <= 5 ? 1 + (5 - s) * 0.05 : 0.88 ** (s - 5);  // 1.2x box at 1, 0.53x at 10
  const w = 0.80 * k, h = 0.66 * k, cx = 0.5, cy = clamp(0.39, h / 2 + 0.02, 0.98 - h / 2);
  REACH_X[0] = cx - w / 2; REACH_X[1] = cx + w / 2;
  REACH_Y[0] = cy - h / 2; REACH_Y[1] = cy + h / 2;
}
applyReach();

// Smoothing 1 follows every twitch, 10 is very calm. The filter still speeds up for fast moves.
const smoothingCutoff = () => 6 * 0.75 ** (handSettings.smoothing - 1);

// ---- reading gestures from the 21 landmarks ----

const px = (lm, i) => [lm[i].x * W, lm[i].y * H];
const d = (lm, i, j) => dist(px(lm, i), px(lm, j));
// 3D distance (MediaPipe z is in the same scale as x). Turning the hand sideways shrinks 2D
// lengths but not 3D ones, so the pinch ratio holds steady as the wrist rolls while writing.
const d3 = (lm, i, j) => Math.hypot((lm[i].x - lm[j].x) * W, (lm[i].y - lm[j].y) * H, ((lm[i].z ?? 0) - (lm[j].z ?? 0)) * W);
function fingerUp(lm, tip, pip, ratio = 1.1) {
  const w = px(lm, 0);
  return dist(px(lm, tip), w) > dist(px(lm, pip), w) * ratio;
}
function isPointing(lm, penDown) {
  const others = [[12, 10], [16, 14], [20, 18]].filter(([t, p]) => fingerUp(lm, t, p, 1.1)).length;
  return penDown ? fingerUp(lm, 8, 6, 1.0) && others <= 1 : fingerUp(lm, 8, 6, 1.1) && others === 0;
}

/** A yes/no that only changes after it has read the new value for a few frames in a row. */
class Steady {
  constructor(on = 2, off = 2) { this.on = on; this.off = off; this.value = false; this.count = 0; }
  update(raw) {
    if (raw === this.value) this.count = 0;
    else if (++this.count >= (raw ? this.on : this.off)) { this.value = raw; this.count = 0; }
    return this.value;
  }
}

/** One hand followed from frame to frame: smoothed landmarks and steady gestures. */
class Track {
  constructor(id) {
    this.id = id; this.seen = -100; this.wrist = null; this.pinchRaw = false;
    this.filters = Array.from({ length: 42 }, () => new OneEuro());
    // A pinch must hold 2 frames to start and 3 to end, so a drag never drops mid-way.
    this.pinch = new Steady(2, 3); this.pointing = new Steady(2, 2); this.palm = new Steady(3, 3);
  }
  smooth(lm, now, tools=false) {
    const cutoff = smoothingCutoff();
    return lm.map((p, i) => {
      const fx = this.filters[2 * i], fy = this.filters[2 * i + 1];
      const pointer=tools&&i===8;
      fx.minCutoff = fy.minCutoff = pointer ? cutoff*1.55 : cutoff;
      fx.beta = fy.beta = pointer ? .035 : .02;
      return { x: fx.filter(p.x * W, now) / W, y: fy.filter(p.y * H, now) / H, z: p.z };
    });
  }
}

export class Hands {
  constructor() { this.tracks = []; this.nextId = 1; }

  /** Match each detected hand to the nearest hand from the last frames, so keys never swap. */
  match(wrists, now) {
    const free = this.tracks.filter(t => now - t.seen < 0.5);
    return wrists.map(w => {
      let best = null, bestD = 0.25; // a fraction of the picture
      for (const t of free) { const dd = Math.hypot(t.wrist[0] - w[0], t.wrist[1] - w[1]); if (dd < bestD) { best = t; bestD = dd; } }
      if (best) { free.splice(free.indexOf(best), 1); if (now - best.seen > 0.25) best.filters.forEach(f => f.reset()); return best; }
      const t = new Track('hand' + this.nextId++); this.tracks.push(t); return t;
    });
  }

  /** MediaPipe result -> hand records in screen pixels. `mirror` flips x like a mirror. */
  read(result, penKey = null, mirror = true, now = performance.now() / 1000, mapPoint = null, tools = false) {
    const raws = (result.landmarks || []).map(raw => raw.map(p => ({ x: mirror ? 1 - p.x : p.x, y: p.y, z: p.z })));
    const tracks = this.match(raws.map(lm => [lm[0].x, lm[0].y]), now);
    const hands = raws.map((raw, index) => {
      const track = tracks[index]; track.seen = now; track.wrist = [raw[0].x, raw[0].y];
      const lm = track.smooth(raw, now, tools), label = track.id;
      const point = i => mapPoint ? mapPoint(lm[i]) : screenPoint(lm[i].x, lm[i].y);
      const palm = Math.max(d3(lm, 5, 17), d3(lm, 0, 9), 20);
      const ratio = d3(lm, 4, 8) / palm;
      // The hand holding the pen lets go only on a clear release, and a dropped frame or two
      // never splits a stroke.
      const pen = label === penKey;
      track.pinchRaw = ratio < (track.pinchRaw ? (pen ? 0.55 : 0.47) : 0.30);
      track.pinch.off = pen ? 4 : 3;
      const pinch = track.pinch.update(track.pinchRaw);
      const [index_, middle, ringUp, pinky] = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([t, p]) => fingerUp(lm, t, p));
      const top = result.gestures?.[index]?.[0];
      const open = (index_ && middle && ringUp && pinky) || (top?.score > 0.7 && top.categoryName === 'Open_Palm');
      const gesture = track.palm.update(open && !pinch) ? 'Open_Palm' : null;
      const pointing = track.pointing.update(isPointing(lm, label === penKey) && !pinch);
      const tip = point(8), thumb = point(4);
      // The pen nib: midway between thumb and index tips, from the unsmoothed landmarks.
      // Fingers close toward each other, so this point barely moves as the pinch starts or ends.
      const rawPoint = i => mapPoint ? mapPoint(raw[i]) : screenPoint(raw[i].x, raw[i].y), rt = rawPoint(8), rb = rawPoint(4);
      return {
        key: label, tip, pinchPoint: [(tip[0] + thumb[0]) / 2, (tip[1] + thumb[1]) / 2], palm: point(9),
        nib: [(rt[0] + rb[0]) / 2, (rt[1] + rb[1]) / 2], pinchRaw: track.pinchRaw,
        pinch, pointing, gesture, fingerSpan: ratio, zoomPose: !middle && !ringUp && !pinky, landmarks: lm,
      };
    });
    this.tracks = this.tracks.filter(t => now - t.seen < 1);
    return hands;
  }
}

// ---- turning hands into a cursor and selections ----

export class GesturePointer {
  constructor() { this.owner = null; this.lastSeen = -100; this.point = null; this.pinched = false; this.holdUntil = -1; }
  update(hand, now, holdSeconds=.15) {
    // Clamp to the screen: overshooting the edge still lands on edge buttons.
    const raw = [clamp(hand.tip[0], 0, W - 1), clamp(hand.tip[1], 0, H - 1)];
    const same = hand.key === this.owner && now - this.lastSeen < 0.25;
    // Closing a pinch pulls the fingertip; hold the cursor still for a moment so the click lands where you aimed.
    if (hand.pinch && !this.pinched && same && this.point && dist(raw, this.point) < 80) this.holdUntil = now + holdSeconds;
    this.pinched = hand.pinch; this.owner = hand.key; this.lastSeen = now;
    if (same && hand.pinch && now < this.holdUntil && this.point) return [...this.point];
    this.point = raw;
    return [...this.point];
  }
}

export function stickyHit(point, buttons, previous = null, margin = 9) {
  if (!point) return null;
  const [x, y] = point;
  for (const b of buttons) {
    const [a, top, w, h] = b.box;
    if (b.id === previous && a - margin <= x && x <= a + w + margin && top - margin <= y && y <= top + h + margin) return b.id;
  }
  return buttons.find(b => b.box[0] <= x && x <= b.box[0] + b.box[2] && b.box[1] <= y && y <= b.box[1] + b.box[3])?.id ?? null;
}

export class DwellSelection {
  constructor() { this.reset(); }
  reset() { this.target = null; this.elapsed = 0; this.progress = 0; this.latched = null; this.owner = null; this.lastSeen = -100; this.lastTime = null; this.paused = false; }
  miss(now) { this.paused = true; if (now - this.lastSeen > 0.22) this.reset(); }
  update(target, pointing, pinchRise, now, owner, duration = 0.32) {
    if (owner !== this.owner || now - this.lastSeen > 0.22) this.reset();
    const dt = this.lastTime === null || this.paused ? 0 : clamp(now - this.lastTime, 0, 0.18);
    this.lastTime = now; this.paused = false; this.owner = owner;
    if (target === null) { this.miss(now); return false; }
    this.lastSeen = now;
    if (target !== this.target) { this.target = target; this.elapsed = 0; this.progress = 0; this.latched = null; }
    else if (pointing) this.elapsed += dt;
    this.progress = Math.min(1, this.elapsed / duration);
    const fire = this.latched !== target && (pinchRise || (pointing && this.progress >= 1));
    if (fire) this.latched = target;
    return fire;
  }
}

export class SmoothZoom {
  constructor() { this.reset(); }
  reset() { this.signature = null; this.last = -100; this.anchor = null; this.startZoom = 1; this.filter = new OneEuro(2.0, 0.025); }
  update(signature, distance, zoom, now) {
    if (!Number.isFinite(distance) || distance <= 0) { this.reset(); return zoom; }
    if (signature !== this.signature || now - this.last > 0.25) {
      this.reset(); this.signature = signature; this.last = now; this.anchor = distance; this.startZoom = zoom; this.filter.filter(distance, now); return zoom;
    }
    const dt = clamp(now - this.last, 0, 0.15); this.last = now;
    let ratio = this.filter.filter(distance, now) / this.anchor;
    if (Math.abs(Math.log(ratio)) < 0.025) ratio = 1;
    const target = clamp(this.startZoom * ratio, 0.55, 2.2);
    const step = clamp(Math.log(target / zoom) * (1 - Math.exp(-dt * 14)), -dt * 2.5, dt * 2.5);
    return clamp(zoom * Math.exp(step), 0.55, 2.2);
  }
}

// ---- camera + MediaPipe ----

// MediaPipe's WASM prints TensorFlow Lite's "INFO: Created TensorFlow Lite XNNPACK delegate"
// through console.error on the first frame. It is not an error, but Next's dev overlay shows
// every console.error as one, so drop just that line.
if (typeof window !== 'undefined' && !console.error.__airlabFiltered) {
  const original = console.error;
  const filtered = (...args) => {
    if (typeof args[0] === 'string' && args[0].startsWith('INFO: Created TensorFlow Lite')) return;
    original.apply(console, args);
  };
  filtered.__airlabFiltered = true;
  console.error = filtered;
}

// JS comes from npm; the WASM files are fetched from the same pinned version on jsDelivr.
const TASKS = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

let visionFiles;
export async function visionTasks() {
  const vision = await import('@mediapipe/tasks-vision');
  visionFiles ??= vision.FilesetResolver.forVisionTasks(`${TASKS}/wasm`).catch(error => { visionFiles = null; throw error; });
  return { vision, files: await visionFiles };
}

/** One shared camera stream. Cleanup also covers failed model downloads. */
export async function startHands(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access needs HTTPS. Open the deployed site, or use localhost on this computer.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    video.srcObject = stream; await video.play();
    const { vision, files } = await visionTasks();
    const options = delegate => ({baseOptions:{modelAssetPath:MODEL,delegate},runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.5,minHandPresenceConfidence:.5,minTrackingConfidence:.5});
    let recognizer;
    try { recognizer = await vision.GestureRecognizer.createFromOptions(files,options('GPU')); }
    catch { recognizer = await vision.GestureRecognizer.createFromOptions(files,options('CPU')); }
    return { recognizer, stream };
  } catch(error) {
    stream?.getTracks().forEach(track=>track.stop());video.srcObject=null;
    if(error.name==='NotAllowedError')throw new Error('Camera permission was denied. Allow camera access for this site, then enable hands again.');
    if(error.name==='NotFoundError')throw new Error('No camera was found. Connect one and try again.');
    throw error;
  }
}

/** Optional pose task reads the SAME video; it never opens a camera. */
export async function startPose() {
  const { vision, files } = await visionTasks();
  return vision.PoseLandmarker.createFromOptions(files,{
    baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',delegate:'CPU'},
    runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5,outputSegmentationMasks:false,
  });
}

export const HAND_EDGES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];

/**
 * A quick sideways sweep of one open hand: 'left' or 'right'.
 * Needs a big, fast, mostly horizontal move (not pinching or pointing), so normal hand
 * movement never triggers it. The hand swinging back is ignored for a moment.
 */
export class SwipeDetector {
  constructor({ distance = 320, window = 0.45, cooldown = 0.9, settle = 1.4 } = {}) {
    Object.assign(this, { distance, window, cooldown, settle });
    this.samples = []; this.key = null; this.until = -10; this.blocked = null; this.blockedUntil = -10;
  }

  reset() { this.samples = []; }

  update(hands, now, enabled = true) {
    if (!enabled || hands.length !== 1) { this.samples = []; return null; }
    const h = hands[0];
    if (h.pinch || h.pointing || h.key !== this.key || now < this.until) { this.samples = []; this.key = h.key; return null; }
    this.samples.push({ t: now, x: h.palm[0], y: h.palm[1], open: h.gesture === 'Open_Palm' });
    while (this.samples.length && now - this.samples[0].t > this.window) this.samples.shift();
    // Measure from the farthest point the hand reached in the last moment, in either direction.
    const x = h.palm[0], y = h.palm[1];
    const right = this.samples.reduce((a, b) => (b.x > a.x ? b : a)), left = this.samples.reduce((a, b) => (b.x < a.x ? b : a));
    const from = right.x - x >= x - left.x ? right : left, dx = x - from.x, dy = y - from.y;
    if (Math.abs(dx) < this.distance || Math.abs(dy) > Math.abs(dx) * 0.6 || !this.samples.some(s => s.open)) return null;
    const dir = dx < 0 ? 'left' : 'right';
    this.samples = [];
    if (dir === this.blocked && now < this.blockedUntil) return null; // the hand coming back after a swipe
    this.until = now + this.cooldown; this.blocked = dir === 'left' ? 'right' : 'left'; this.blockedUntil = now + this.settle;
    return dir;
  }
}
