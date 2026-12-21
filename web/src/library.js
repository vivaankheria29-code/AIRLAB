// The science model library: catalogue, online search, downloads and glTF import.
// Ported from airlab_catalog.py and airlab_import.py.
import { buildFeatured } from './featured.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadLabels, modelDomain, wholeLabel, partLabel, UNNAMED_DESCRIPTION } from './labels.js';

export const MAX_DOWNLOAD = 60 * 1024 * 1024;
const MAX_EXPANDED = 180 * 1024 * 1024;
const MAX_PARTS = 400;
const CACHE = 'airlab-models-v1';

export const CATEGORIES = [
  ['plants', 'Plants', [['plant_cells', 'Plant cells', 'plant cell'], ['leaves', 'Leaves', 'leaf anatomy'], ['flowers', 'Flowers', 'flower anatomy'], ['roots', 'Roots', 'plant roots']]],
  ['human', 'Human Body', [['cells', 'Cells', 'human cell'], ['organs', 'Organs', 'human organs'], ['heart', 'Heart', 'human heart anatomy'], ['lungs', 'Lungs', 'human lungs'], ['brain', 'Brain', 'human brain'], ['skeleton', 'Bones & skeleton', 'human skeleton']]],
  ['animals', 'Animals', [['animal_cells', 'Animal cells', 'animal cell'], ['anatomy', 'Animal anatomy', 'animal anatomy'], ['insects', 'Insects', 'insect'], ['marine', 'Marine life', 'coral']]],
  ['environment', 'Environment', [['water_cycle', 'Water cycle', 'water cycle'], ['volcanoes', 'Volcanoes', 'volcano cross section'], ['ecosystems', 'Ecosystems', 'ecosystem'], ['rocks', 'Rocks & fossils', 'fossil']]],
  ['chemistry', 'Chemistry', [['atoms', 'Atoms', 'atomic structure'], ['particles', 'Protons & electrons', 'proton electron neutron'], ['molecules', 'Molecules', 'molecule'], ['crystals', 'Crystals', 'crystal structure']]],
  ['physics', 'Physics & Space', [['solar_system', 'Solar system', 'solar system'], ['spacecraft', 'Spacecraft', 'spacecraft'], ['electricity', 'Electricity', 'electric circuit'], ['machines', 'Mechanics', 'mechanical gear']]],
];

const cleanLabel = (v, limit = 180) => String(v ?? '').replace(/<[^>]+>/g, '').replace(/\n/g, ' ').slice(0, limit);

function relevant(m, query) {
  const name = String(m.name || '').toLowerCase();
  const text = (name + ' ' + (m.tags || []).map(t => t.name || '').join(' ')).toLowerCase();
  const any = words => words.some(w => text.includes(w));
  const checks = {
    'plant cell': () => name.includes('plant') && name.includes('cell'),
    'animal cell': () => text.includes('animal') && text.includes('cell'),
    'human cell': () => text.includes('cell') && any(['human', 'blood', 'neuron', 'nerve', 'stem', 'animal']),
    'leaf anatomy': () => any(['leaf', 'leaves']),
    'human heart anatomy': () => text.includes('heart') && any(['human', 'anatom', 'organ', 'cardiac', 'medical']),
    'human organs': () => any(['heart', 'lung', 'kidney', 'liver', 'brain', 'organ', 'intestin', 'stomach']),
    'water cycle': () => text.includes('water') && text.includes('cycle'),
    'atomic structure': () => any(['atom', 'electron', 'proton', 'neutron']),
    'proton electron neutron': () => ['electron', 'proton', 'neutron'].some(w => new RegExp(`\\b${w}s?\\b`).test(text)),
    'solar system': () => any(['solar', 'planet', 'sun', 'orbit']),
  };
  return (checks[query.toLowerCase()] || (() => true))();
}

export class Catalogue {
  constructor() { this.seed = []; this.saved = []; this.cached = new Set(); }

  async init() {
    const response = await fetch('catalogue.json');
    this.sketchfab = response.headers.get('X-Sketchfab-Enabled') === 'true';
    this.seed = (await response.json()).items;
    try { this.saved = JSON.parse(localStorage.getItem('airlab-saved-catalogue') || '[]'); } catch { this.saved = []; }
    try {
      const cache = await caches.open(CACHE);
      for (const req of await cache.keys()) this.cached.add(decodeURIComponent(new URL(req.url).pathname.split('/').pop()));
    } catch { /* Cache Storage unavailable (private mode): downloads still work */ }
  }

  allEntries() {
    const entries = new Map(this.seed.map(e => [e.id, { ...e }]));
    for (const e of this.saved) {
      const old = entries.get(e.id);
      const groups = old ? [...old.groups, ...e.groups].filter((g, i, a) => a.findIndex(h => h.join() === g.join()) === i) : e.groups;
      entries.set(e.id, { ...e, groups });
    }
    return [...entries.values()];
  }

  initial(category, group) { return this.allEntries().filter(e => (e.groups || []).some(g => g[0] === category && g[1] === group)); }

  remember(items, category, group) {
    const entries = new Map(this.saved.map(e => [e.id, e]));
    for (const item of items) {
      const groups = [...(entries.get(item.id)?.groups || item.groups || [])];
      if (!groups.some(g => g[0] === category && g[1] === group)) groups.push([category, group]);
      entries.set(item.id, { ...item, groups });
    }
    this.saved = [...entries.values()].slice(-600);
    try { localStorage.setItem('airlab-saved-catalogue', JSON.stringify(this.saved)); } catch { /* storage full: keep in memory */ }
  }

  async search(provider, query, cursor = null) {
    if (provider === 'Smithsonian') {
      const start = +(cursor || 0);
      const url = 'https://3d-api.si.edu/api/v1.0/content/file/search?' + new URLSearchParams({ q: query, file_type: 'glb', file_quality: 'Low', rows: 24, start });
      const data = await (await fetch(url)).json();
      const items = [], seen = new Set();
      for (const row of data.rows || []) {
        const c = row.content || {}, uid = c.model_url || row.url, file = c.uri || '';
        if (!uid || seen.has(uid) || !file.endsWith('.glb')) continue;
        seen.add(uid);
        items.push({ id: 'smithsonian:' + uid, uid, name: cleanLabel(row.title), provider: 'Smithsonian',
          source: 'https://3d-api.si.edu/api/v1.0/content/file/search?' + new URLSearchParams({ model_url: uid }),
          author: 'Smithsonian Institution', license: 'Open Access / CC0', license_url: 'https://www.si.edu/openaccess',
          description: 'Museum scan from the Smithsonian Open Access 3D API. Usually a surface model, not internal anatomy.',
          download: 'direct', download_url: file, thumbnail: '', triangles: null });
      }
      return { items, cursor: start + 24 < +(data.rowCount || 0) ? start + 24 : null };
    }
    const params = { type: 'models', q: query, downloadable: 'true', count: 24, max_face_count: 300000 };
    if (cursor) params.cursor = cursor;
    const data = await (await fetch('https://api.sketchfab.com/v3/search?' + new URLSearchParams(params))).json();
    const items = [];
    const slugs = { 'CC Attribution': 'by', 'CC Attribution-ShareAlike': 'by-sa', 'CC Attribution-NonCommercial': 'by-nc', 'CC Attribution-NonCommercial-ShareAlike': 'by-nc-sa', 'CC0 Public Domain': 'cc0' };
    for (const m of data.results || []) {
      if (!relevant(m, query)) continue;
      const license = m.license || {}, slug = license.slug || slugs[license.label] || '';
      // No-derivatives and paid licences are left out of a reusable teaching catalogue.
      if (!['by', 'by-sa', 'by-nc', 'by-nc-sa', 'cc0'].includes(slug)) continue;
      const images = m.thumbnails?.images || [];
      const thumb = images.length ? images.reduce((a, b) => Math.abs((b.width || 0) - 320) < Math.abs((a.width || 0) - 320) ? b : a).url : '';
      items.push({ id: 'sketchfab:' + m.uid, uid: m.uid, name: cleanLabel(m.name), provider: 'Sketchfab', source: m.viewerUrl,
        author: cleanLabel(m.user?.displayName || m.user?.username), license: license.label || 'Unknown',
        license_url: license.url || (slug === 'cc0' ? 'https://creativecommons.org/publicdomain/zero/1.0/' : `https://creativecommons.org/licenses/${slug}/4.0/`),
        description: 'Community model. Inspect its accuracy and available mesh parts before teaching.',
        triangles: m.faceCount || 0, thumbnail: thumb, animated: (m.animationCount || 0) > 0, download: 'account' });
    }
    return { items, cursor: data.cursors?.next || null };
  }

  // Download (or reuse from this browser's cache) the raw bytes of a model.
  async obtain(entry, progress) {
    const key = new Request(`/airlab-cache/${encodeURIComponent(entry.id)}`, { method: 'GET' });
    let cache = null;
    try { cache = await caches.open(CACHE); const hit = await cache.match(key); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch { cache = null; }
    let url;
    if (entry.provider === 'Sketchfab') {
      const reply = await fetch('/api/download?' + new URLSearchParams({ uid: entry.uid }));
      const data = await reply.json().catch(() => ({}));
      if (!reply.ok) throw new Error(data.error || `Download service error (HTTP ${reply.status}).`);
      url = data.url;
    } else {
      url = entry.download_url || '';
      // NIH 3D has no CORS headers, so it goes through this site's /nih proxy.
      if (url.startsWith('https://3d.nih.gov/api/')) url = '/nih/' + url.slice('https://3d.nih.gov/api/'.length);
    }
    if (!url) throw new Error('This entry has no download.');
    const bytes = await fetchBytes(url, progress);
    try { if (cache) { await cache.put(key, new Response(bytes)); this.cached.add(entry.id); } } catch { /* quota: fine, just not saved */ }
    return bytes;
  }

  available(entry) { return entry.provider !== 'Sketchfab' || this.sketchfab || this.isCached(entry); }

  isCached(entry) { return entry.download === 'builtin' || this.cached.has(entry.id); }
}

async function fetchBytes(url, progress) {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(`The model host returned HTTP ${reply.status}.`);
  const total = +reply.headers.get('Content-Length') || 0;
  if (total > MAX_DOWNLOAD) throw new Error('This model is over the 60 MB download limit.');
  const reader = reply.body.getReader(), chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > MAX_DOWNLOAD) { reader.cancel(); throw new Error('This model is over the 60 MB download limit.'); }
    chunks.push(value); progress?.(total ? got / total : null, got);
  }
  const out = new Uint8Array(got); let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

// ---------- turning glTF bytes into AirLab parts ----------

let loader = null;
function gltfLoader() {
  if (loader) return loader;
  const manager = new THREE.LoadingManager();
  loader = new GLTFLoader(manager);
  const draco = new DRACOLoader(); draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
  loader.setDRACOLoader(draco); loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

export async function parse(bytes) {
  const L = gltfLoader();
  const magic = String.fromCharCode(...bytes.slice(0, 4));
  if (magic === 'glTF') return L.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('The provider returned no supported 3D scene.');
  const { unzipSync } = await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');
  let expanded = 0;
  const files = unzipSync(bytes, { filter: f => { expanded += f.originalSize; if (expanded > MAX_EXPANDED) throw new Error('The unpacked model is too large.'); return !f.name.endsWith('/'); } });
  const names = Object.keys(files);
  const scene = names.find(n => /(^|\/)scene\.(glb|gltf)$/i.test(n)) || names.find(n => /\.glb$/i.test(n)) || names.find(n => /\.gltf$/i.test(n));
  if (!scene) throw new Error('The archive has no GLB or glTF scene.');
  if (scene.toLowerCase().endsWith('.glb')) { const b = files[scene]; return L.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), ''); }
  // Serve the archive's own buffers and textures from memory; nothing outside the archive is fetched.
  const base = scene.includes('/') ? scene.slice(0, scene.lastIndexOf('/') + 1) : '';
  const urls = new Map();
  for (const n of names) urls.set(n, URL.createObjectURL(new Blob([files[n]])));
  L.manager.setURLModifier(url => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const path = decodeURIComponent(url.replace(/^\.\//, ''));
    return urls.get(base + path) || urls.get(path) || 'data:,';
  });
  try { return await L.parseAsync(new TextDecoder().decode(files[scene]), ''); }
  finally { L.manager.setURLModifier(undefined); setTimeout(() => urls.forEach(u => URL.revokeObjectURL(u)), 30000); }
}

/** Build an AirLab model from downloaded glTF bytes. Every mesh node becomes a selectable part. */
export async function loadModel(bytes, entry) {
  if (entry.id.startsWith('featured:')) return buildFeatured(bytes,entry);
  const [gltf] = await Promise.all([parse(bytes), loadLabels()]);
  const domain = modelDomain(entry), whole = wholeLabel(entry);
  const root = gltf.scene; root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty() || ![...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite)) throw new Error('This asset contains no measurable 3D geometry.');
  const center = box.getCenter(new THREE.Vector3()), extent = Math.max(...box.getSize(new THREE.Vector3()).toArray());
  if (extent < 1e-9) throw new Error('This model has no measurable size.');
  const scale = 2.35 / extent;
  const meshes = []; let skinned = false;
  // Optional catalogue list of mesh-name patterns to leave out (e.g. stray eye meshes on a skull).
  const skip = (entry.skip_meshes || []).map(p => new RegExp(p, 'i'));
  root.traverse(o => { if ((o.isMesh || o.isPoints || o.isLine) && !skip.some(r => r.test(o.name || ''))) { meshes.push(o); if (o.isSkinnedMesh) skinned = true; } });
  if (!meshes.length) throw new Error('This asset contains no triangle meshes.');
  const triangles = meshes.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0);
  const parts = [];
  const base = { shell: false };

  if (skinned || meshes.length > MAX_PARTS) {
    // Rigged or very busy scenes stay whole: shown in their rest pose as one part.
    const inner = new THREE.Group(); inner.add(root); inner.position.copy(center).negate();
    const holder = new THREE.Group(); holder.add(inner); holder.scale.setScalar(scale);
    const outer = new THREE.Group(); outer.add(holder);
    parts.push({ ...base, id: 'whole', ...whole, color: [.72, .78, .81], center: [0, 0, 0], spread: [0, 0, 0],
      object: outer, mesh: { positions: new Float32Array(3), indices: new Uint32Array(0) } });
  } else {
    meshes.forEach((m, index) => {
      if (!m.isMesh) return;
      const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
      g.translate(-center.x, -center.y, -center.z); g.scale(scale, scale, scale);
      g.computeBoundingBox();
      const anchor = g.boundingBox.getCenter(new THREE.Vector3());
      g.translate(-anchor.x, -anchor.y, -anchor.z);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (m.matrixWorld.determinant() < 0) flipWinding(g);
      const materials = (Array.isArray(m.material) ? m.material : [m.material]).map(x => { const c = x.clone(); c.side = THREE.DoubleSide; return c; });
      // Single-colour atlas models: tint each part so neighbouring structures can be told apart.
      if (entry.palette === 'parts') for (const x of materials) if (x.color) { x.color.set(PART_PALETTE[index % PART_PALETTE.length]); x.map = null; }
      const mesh = new THREE.Mesh(g, Array.isArray(m.material) ? materials : materials[0]);
      const c = materials[0]?.color ? materials[0].color.clone().convertLinearToSRGB().toArray() : [.72, .78, .81];
      let direction = anchor.clone(); const len = direction.length();
      if (len < .01) { const a = index * 2.39996; direction.set(Math.cos(a), Math.sin(a), .25); } else direction.divideScalar(len);
      const ancestors = []; for (let p = m.parent; p && p !== root && ancestors.length < 4; p = p.parent) if (p.name) ancestors.push(p.name);
      let label = partLabel(entry, domain, [m.name, ...materials.map(x => x.name), ...ancestors]);
      // Curated atlas models name every piece precisely; keep those names instead of the broad glossary term.
      if (entry.part_names === 'mesh' && m.name) label = { name: atlasName(m.name), description: label?.description || '' };
      const positions = g.attributes.position.array;
      const indices = g.index ? g.index.array : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i);
      parts.push({ ...base, id: `node_${index}`, name: cleanLabel(label?.name, 80), description: label?.description || '', unnamed: !label, color: c, center: anchor.toArray(), spread: direction.multiplyScalar(meshes.length > 1 ? .65 : 0).toArray(),
        object: mesh, mesh: { positions, indices }, triangles: indices.length / 3 });
    });
    if (!parts.length) throw new Error('This asset contains no triangle meshes.');
    if (parts.length === 1 || parts.every(p => p.unnamed)) {
      // One solid piece, or nothing named: the largest piece carries the model's own label.
      const largest = parts.reduce((a, b) => (b.triangles > a.triangles ? b : a));
      Object.assign(largest, whole, { unnamed: false });
    }
    let n = 0;
    for (const p of parts) if (p.unnamed) Object.assign(p, { name: `Unnamed piece ${++n}`, description: UNNAMED_DESCRIPTION });
  }
  const model = { id: entry.id, name: entry.name, subtitle: 'Imported model / labels checked by AirLab', question: '', answer: '', parts, zoom: entry.zoom ?? 1, imported: true,
    ...(entry.view ? { view: entry.view } : {}), // optional [pitch, yaw] starting angle from the catalogue
    animated: (gltf.animations || []).length > 0, triangles: Math.round(triangles),
    attribution: Object.fromEntries(['name', 'provider', 'source', 'author', 'license', 'license_url'].map(k => [k, entry[k] || ''])) };
  return model;
}

const PART_PALETTE = ['#e8746b', '#f2a65a', '#f6d67a', '#9fd39b', '#6cc3c9', '#7aa6e8', '#a891e0', '#e48fb9', '#d9b38c', '#8fd1b4', '#f08f7f', '#b7c96b'];

// 'VH_M_left_posetrior_basal_bronchopulmonary_segment' -> 'Left posterior basal bronchopulmonary segment'
const ATLAS_TYPOS = { pareital: 'parietal', posetrior: 'posterior' };
function atlasName(raw) {
  let words = raw.replace(/^VH_[FM]_/i, '').replace(/[_.]+/g, ' ').trim().split(/\s+/);
  let side = '';
  if (/^[LR]$/.test(words.at(-1) || '')) side = words.pop() === 'L' ? ' (left)' : ' (right)';
  else if (/^[a-z]$/.test(words.at(-1) || '') && /^[LR]$/.test(words.at(-2) || '')) { words.pop(); side = words.pop() === 'L' ? ' (left)' : ' (right)'; }
  words = words.map(w => ATLAS_TYPOS[w.toLowerCase()] || w.toLowerCase());
  const text = words.join(' ').replace(/^(\w)/, c => c.toUpperCase());
  return text + side;
}

function flipWinding(g) {
  if (!g.index) return;
  const a = g.index.array;
  for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
}

export function disposeModel(model) {
  for (const p of model?.parts || []) p.object?.traverse(o => {
    o.geometry?.dispose();
    for (const m of [].concat(o.material || [])) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
  });
}
