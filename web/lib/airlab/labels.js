// Science names for the meshes inside downloaded models (data: part_labels.json,
// built by tools/build-part-labels.mjs).
let data = null;

export async function loadLabels() {
  if (data) return data;
  try {
    const raw = await (await fetch('part_labels.json', { cache: 'no-cache' })).json();
    const compile = list => list.map(r => ({ ...r, rx: new RegExp(r.re) }));
    data = {
      generic: new Set(raw.generic),
      domains: raw.domains.map(d => ({ domain: d.domain, rx: new RegExp(d.re) })),
      glossary: compile(raw.glossary), whole: compile(raw.whole),
      models: Object.fromEntries(Object.entries(raw.models).map(([k, v]) => [k, compile(v)])),
    };
  } catch (err) {
    console.warn('Part labels unavailable', err);
    data = { generic: new Set(), domains: [], glossary: [], whole: [], models: {} };
  }
  return data;
}

/** Lower-case, split at capitals and trailing numbers, keep only a-z and 0-9. */
export function normalise(value) {
  return String(value ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d+)(?=$|[^A-Za-z0-9])/g, '$1 $2')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function modelDomain(entry) {
  const text = normalise([entry.name, ...(entry.groups || []).flat()].join(' '));
  return data?.domains.find(d => d.rx.test(text))?.domain || 'body';
}

/** The label for a whole model (single-piece models, and the largest piece when none are named). */
export function wholeLabel(entry) {
  const title = String(entry.name || 'Model').toLowerCase().replace(/[^a-z0-9.]+/g, ' ');
  const hit = data?.whole.find(r => r.rx.test(title));
  if (hit) return { name: hit.name, description: hit.description };
  const name = String(entry.name || 'Model').replace(/[_|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return { name, description: `A 3D model from ${entry.provider || 'an online library'}. Its creator did not name its parts, so AirLab shows it as one object.` };
}

/**
 * Name one mesh. candidates: [mesh name, ...material names, ...parent names], most specific first.
 * Returns {name, description} or null when the piece can't be identified.
 */
export function partLabel(entry, domain, candidates) {
  const parts = candidates.map(normalise).filter(Boolean);
  const path = parts.join(' | ');
  for (const r of data?.models[entry.id] || []) if (r.rx.test(path)) return r.name ? { name: r.name, description: r.description } : null;
  for (const text of parts) {
    const hit = data?.glossary.find(r => (!r.domains || r.domains.includes(domain)) && r.rx.test(text));
    if (hit) return { name: hit.name, description: hit.description };
  }
  // A readable name the glossary doesn't know: keep the creator's words, minus software junk.
  const words = (parts[0] || '').split(' ').filter(w => w.length > 2 && /^[a-z]+$/.test(w) && !data?.generic.has(w));
  if (words.length && words.join('').length >= 4) {
    const name = words.slice(0, 4).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    return { name, description: 'This is the name the model\'s creator gave this piece. AirLab has not checked it.' };
  }
  return null;
}

export const UNNAMED_DESCRIPTION = 'The model\'s creator did not name this piece, so AirLab can\'t say which structure it is. Compare its shape and colour with a labelled diagram.';
