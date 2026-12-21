// The four built-in teaching models, ported from airlab_models.py.
// Same shapes, positions, colours and descriptions. Schematic, not anatomy scans.

// A mesh is { positions: Float32Array (xyz), normals: Float32Array, indices: Uint32Array }.

const linspace = (a, b, n) => Array.from({ length: n }, (_, i) => (n === 1 ? a : a + (b - a) * i / (n - 1)));
const norm = v => Math.hypot(v[0], v[1], v[2]);
const normalize = v => { const l = Math.max(norm(v), 1e-9); return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// Seeded random numbers, so the ribosomes land in the same places every visit.
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mesh(pos, nrm, idx) {
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nrm), indices: Uint32Array.from(idx) };
}

// Superellipsoid: exponent 1 is an ellipsoid, below 1 is boxier.
export function ellipsoid(scale = [1, 1, 1], exponent = 1, rings = 22, sides = 40) {
  const pos = [], nrm = [], idx = [];
  for (const phi of linspace(0, Math.PI, rings + 1)) {
    for (const theta of linspace(0, 2 * Math.PI, sides + 1)) {
      const xyz = [Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta)];
      const p = xyz.map((v, k) => Math.sign(v) * Math.abs(v) ** exponent * scale[k]);
      const n = p.map((v, k) => Math.sign(v) * Math.max(Math.abs(v / scale[k]), 1e-8) ** (2 / exponent - 1) / scale[k]);
      const l = Math.max(norm(n), 1e-8);
      pos.push(...p); nrm.push(n[0] / l, n[1] / l, n[2] / l);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) {
    const a = j * (sides + 1) + i, b = a + sides + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return mesh(pos, nrm, idx);
}

// A tube along a path. Ends stay open, like the vessels and airways they show.
export function tube(path, radius = 0.08, sides = 12) {
  const pos = [], nrm = [], idx = [];
  path.forEach((p, i) => {
    const dir = normalize(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(0, i - 1)]));
    const helper = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = normalize(cross(dir, helper)), v = cross(dir, u);
    for (let k = 0; k < sides; k++) {
      const t = 2 * Math.PI * k / sides;
      const n = [0, 1, 2].map(c => Math.cos(t) * u[c] + Math.sin(t) * v[c]);
      pos.push(p[0] + radius * n[0], p[1] + radius * n[1], p[2] + radius * n[2]); nrm.push(...n);
    }
    if (i) for (let k = 0; k < sides; k++) {
      const a = (i - 1) * sides + k, b = (i - 1) * sides + (k + 1) % sides, c = i * sides + k, d = i * sides + (k + 1) % sides;
      idx.push(a, c, b, b, c, d);
    }
  });
  return mesh(pos, nrm, idx);
}

export function shifted(m, o) {
  const p = Float32Array.from(m.positions);
  for (let i = 0; i < p.length; i += 3) { p[i] += o[0]; p[i + 1] += o[1]; p[i + 2] += o[2]; }
  return { positions: p, normals: Float32Array.from(m.normals), indices: Uint32Array.from(m.indices) };
}

export function combine(...meshes) {
  const pos = [], nrm = [], idx = []; let n = 0;
  for (const m of meshes) {
    pos.push(...m.positions); nrm.push(...m.normals);
    for (const i of m.indices) idx.push(i + n);
    n += m.positions.length / 3;
  }
  return mesh(pos, nrm, idx);
}

export function ring(radius = 0.28, thickness = 0.045) {
  return tube(linspace(0, 2 * Math.PI, 45).map(t => [radius * Math.cos(t), 0, radius * Math.sin(t)]), thickness);
}

function mitochondrion() {
  const folds = linspace(-0.23, 0.23, 5).map(x => tube([[x, -0.09, 0.13], [x + 0.035, 0, 0.175], [x, 0.09, 0.13]], 0.025, 8));
  return combine(ellipsoid([0.35, 0.16, 0.15]), ...folds);
}

// Face-averaged normals that keep the original outward direction.
function recomputeNormals(m) {
  const p = m.positions, old = m.normals, n = new Float32Array(p.length);
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    const A = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]], B = [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]], C = [p[c * 3], p[c * 3 + 1], p[c * 3 + 2]];
    let f = cross(sub(B, A), sub(C, A));
    if (f[0] * old[a * 3] + f[1] * old[a * 3 + 1] + f[2] * old[a * 3 + 2] < 0) f = f.map(v => -v);
    for (const v of [a, b, c]) { n[v * 3] += f[0]; n[v * 3 + 1] += f[1]; n[v * 3 + 2] += f[2]; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.max(Math.hypot(n[i], n[i + 1], n[i + 2]), 1e-8); n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return { positions: p, normals: n, indices: m.indices };
}

function builder() {
  const parts = [];
  const add = (id, name, description, color, center, spread, m, shell = false) =>
    parts.push({ id, name, description, color, center, spread, mesh: m, shell });
  return [parts, add];
}

function cell(plant) {
  const [parts, add] = builder();
  if (plant) add('wall', 'Cell wall', 'A cellulose-rich layer that supports and protects the cell.', [.25, .66, .43], [0, 0, 0], [0, 0, -.35], ellipsoid([1.58, 1.2, .83], .34), true);
  add('membrane', 'Cell membrane', 'A selective boundary controlling movement into and out of the cell.', [.28, .78, .70], [0, 0, 0], [0, 0, -.16], ellipsoid([1.48, 1.1, .75], plant ? .4 : 1), true);
  add('cytoplasm', 'Cytoplasm', 'Contains the cytosol and organelles; many cellular reactions occur here.', [.18, .40, .45], [0, 0, 0], [0, 0, -.05], ellipsoid([1.39, 1.02, .67], plant ? .45 : 1), true);
  if (plant) add('vacuole', 'Central vacuole', 'Stores water and solutes and helps maintain turgor pressure.', [.32, .63, .85], [.45, -.03, .1], [.52, -.14, .25], ellipsoid([.69, .73, .48]));
  const nucleus = plant ? [-.65, .22, .18] : [-.35, .17, .1];
  add('nucleus', 'Nucleus', "Houses most of the cell's DNA inside a nuclear envelope.", [.61, .43, .88], nucleus, [-.46, .3, .35], ellipsoid([.43, .43, .38]), true);
  add('nucleolus', 'Nucleolus', 'A region inside the nucleus where ribosomal subunits are assembled.', [.92, .57, .85], [nucleus[0] + .08, nucleus[1] + .02, nucleus[2] + .10], [-.45, .35, .7], ellipsoid([.14, .14, .13]));
  add('mitochondria', 'Mitochondria', "Produce much of the cell's ATP through aerobic respiration.", [.99, .59, .27], [-.55, -.59, .25], [-.55, -.45, .3], combine(mitochondrion(), shifted(mitochondrion(), [.35, .12, -.15])));
  if (plant) {
    const chloros = [];
    for (const c of [[-1.02, -.2, .2], [.86, .7, .15], [.95, -.75, .18]]) {
      chloros.push(shifted(ellipsoid([.25, .12, .13]), c));
      for (const dx of [-.1, 0, .1]) chloros.push(shifted(ellipsoid([.045, .08, .025]), [c[0] + dx, c[1], c[2] + .12]));
    }
    add('chloroplasts', 'Chloroplasts', 'Use light energy in photosynthesis. Both plant and animal cells have mitochondria.', [.47, .84, .30], [0, 0, 0], [.4, .4, .5], combine(...chloros));
  } else {
    add('lysosome', 'Lysosome', 'Breaks down macromolecules and worn-out cell components.', [.96, .72, .30], [.85, -.27, .25], [.5, -.4, .35], ellipsoid([.19, .19, .19]));
  }
  const stacks = [];
  for (let i = 0; i < 4; i++) stacks.push(tube(linspace(-.32, .32, 20).map(x => [x, .15 * Math.cos(x * 5) + i * .09, 0]), .035));
  add('golgi', 'Golgi apparatus', 'Modifies, sorts and packages proteins and lipids.', [.96, .43, .48], plant ? [.1, -.73, .43] : [.45, .55, .4], [.4, .36, .6], combine(...stacks));
  const er = [];
  for (let i = 0; i < 4; i++) er.push(tube(linspace(-.33, .33, 26).map(x => [x, .07 * Math.sin(x * 17) + i * .1, 0]), .026));
  add('er', 'Endoplasmic reticulum', 'Rough ER supports protein processing; smooth ER participates in lipid synthesis.', [.44, .67, .97], [-.35, .65, .1], [-.2, .55, .15], combine(...er));
  const rand = mulberry32(14), beads = [];
  for (let i = 0; i < 22; i++) {
    const p = [-1 + 2 * rand(), -.7 + 1.4 * rand(), .4 + .15 * rand()];
    beads.push(shifted(ellipsoid([.035, .035, .035], 1, 5, 8), p));
  }
  add('ribosomes', 'Ribosomes', 'Build proteins by translating messenger RNA.', [.98, .88, .58], [0, 0, 0], [0, .1, .8], combine(...beads));
  return {
    id: plant ? 'plant' : 'animal', name: plant ? 'Plant cell' : 'Animal cell',
    subtitle: 'Organelles / structure & function',
    question: "Find the organelle that produces much of the cell's ATP.", answer: 'mitochondria', parts, zoom: 1,
  };
}

function heart() {
  const [parts, add] = builder();
  // Schematic envelope, deliberately not a diagnostic anatomical model.
  const env = ellipsoid([1.02, 1.18, .66], 1, 30, 48);
  const p = Float32Array.from(env.positions);
  for (let i = 0; i < p.length; i += 3) { const y = p[i + 1]; p[i] *= .74 + .26 * (y + 1.18) / 2.36; p[i] += .18 * -y; }
  add('muscle', 'Heart muscle', 'The myocardium contracts to pump blood through the circulation.', [.73, .22, .33], [0, -.04, 0], [0, 0, -.35], recomputeNormals({ positions: p, normals: env.normals, indices: env.indices }), true);
  add('ra', 'Right atrium', 'Receives blood returning from the body through the venae cavae.', [.30, .57, .92], [-.43, .43, .05], [-.4, .38, .3], ellipsoid([.35, .34, .38]));
  add('rv', 'Right ventricle', 'Pumps blood toward the lungs through the pulmonary trunk.', [.35, .66, .91], [-.35, -.42, .04], [-.44, -.4, .35], ellipsoid([.37, .48, .39]));
  add('la', 'Left atrium', 'Receives oxygenated blood returning from the lungs through pulmonary veins.', [.97, .44, .49], [.43, .43, -.04], [.4, .38, .3], ellipsoid([.33, .31, .34]));
  add('lv', 'Left ventricle', 'Pumps blood into the aorta for distribution to the body.', [.94, .30, .40], [.38, -.43, 0], [.44, -.4, .35], ellipsoid([.4, .52, .39]));
  add('septum', 'Septum', 'Separates the right and left sides of the heart.', [.96, .67, .55], [0, -.12, .02], [0, -.3, .55], ellipsoid([.08, .76, .32]));
  add('tricuspid', 'Tricuspid valve', 'Helps prevent backflow from the right ventricle into the right atrium.', [.95, .85, .65], [-.39, .08, .15], [-.55, 0, .6], ring(.24));
  add('mitral', 'Mitral valve', 'Helps prevent backflow from the left ventricle into the left atrium.', [.97, .79, .56], [.4, .07, .12], [.55, 0, .6], ring(.23));
  add('aorta', 'Aorta', 'Carries blood from the left ventricle into systemic circulation.', [.94, .35, .34], [.2, .86, 0], [.2, .5, .2], tube([[0, -.3, 0], [0, .15, 0], [.1, .5, 0], [.4, .58, 0], [.63, .4, -.1], [.63, 0, -.2]], .14, 20));
  add('pulmonary', 'Pulmonary trunk', 'Carries blood from the right ventricle toward the lungs.', [.39, .61, .97], [-.18, .77, .25], [-.3, .5, .45], combine(tube([[0, -.3, 0], [0, .3, 0], [-.4, .46, 0]], .12), tube([[0, .25, 0], [.38, .45, 0]], .095)));
  add('vena', 'Venae cavae', 'Return systemic venous blood to the right atrium.', [.41, .54, .87], [-.78, .22, -.14], [-.55, .1, .05], tube([[0, -.8, 0], [0, .15, 0], [0, .95, 0]], .12));
  add('pv', 'Pulmonary veins', 'Return blood from the lungs to the left atrium.', [.93, .50, .57], [.77, .43, -.15], [.65, .15, .05], combine(tube([[-.2, 0, 0], [.2, .18, 0]], .09), tube([[-.2, 0, 0], [.25, -.15, 0]], .09)));
  return { id: 'heart', name: 'Human heart', subtitle: 'Schematic / patient right is screen left', question: 'Find the chamber that pumps blood to the body.', answer: 'lv', parts, zoom: .82 };
}

function lungs() {
  const [parts, add] = builder();
  const right = combine(shifted(ellipsoid([.47, .52, .44]), [0, .45, 0]), shifted(ellipsoid([.49, .29, .44]), [0, -.07, 0]), shifted(ellipsoid([.52, .45, .46]), [0, -.58, 0]));
  const left = combine(shifted(ellipsoid([.41, .62, .42]), [0, .35, 0]), shifted(ellipsoid([.46, .48, .43]), [.03, -.53, 0]));
  add('right_lung', 'Right lung', 'Has three lobes. Air travels through branching airways within it.', [.92, .49, .55], [-.72, -.04, 0], [-.65, 0, -.12], right, true);
  add('left_lung', 'Left lung', 'Has two lobes and space for the heart on its medial side.', [.94, .57, .61], [.73, -.05, 0], [.65, 0, -.12], left, true);
  add('trachea', 'Trachea', 'Conducts air toward the bronchi; cartilage supports its wall.', [.65, .83, .81], [0, .83, .1], [0, .4, 0], tube([[0, -.47, 0], [0, .55, 0]], .13, 20));
  add('bronchi', 'Primary bronchi', 'Carry air from the trachea into the right and left lungs.', [.95, .78, .47], [0, .2, .08], [0, .08, .4], combine(tube([[0, .18, 0], [-.35, -.1, 0], [-.66, -.25, 0]], .105), tube([[0, .18, 0], [.35, -.12, 0], [.66, -.25, 0]], .105)));
  const branches = [], tips = [];
  for (const side of [-1, 1]) for (const y of [.48, .03, -.5]) {
    const base = [side * .55, -.02, 0], end = [side * 1.02, y, .17];
    branches.push(tube([base, [side * .78, y * .65, .1], end], .047));
    for (const dy of [-.13, .13]) { const tip = [side * 1.08, y + dy, .19]; branches.push(tube([end, tip], .023, 8)); tips.push(tip); }
  }
  add('bronchioles', 'Bronchioles', 'Small branching airways that lead toward the gas-exchange regions.', [.94, .82, .58], [0, 0, .06], [0, -.1, .65], combine(...branches));
  const sacs = [];
  for (const t of tips) for (const o of [[0, 0, 0], [.06, .06, .03], [-.06, .04, .03], [0, -.06, .04]])
    sacs.push(shifted(ellipsoid([.065, .065, .065], 1, 8, 12), [t[0] + o[0], t[1] + o[1], t[2] + o[2]]));
  add('alveoli', 'Alveoli', 'Tiny air sacs where oxygen and carbon dioxide diffuse between air and blood. Enlarged here.', [.96, .67, .51], [0, 0, .06], [0, -.15, 1], combine(...sacs));
  add('diaphragm', 'Diaphragm', 'A muscle below the lungs; contraction helps expand the chest during inhalation.', [.55, .55, .86], [0, -1.22, -.1], [0, -.42, 0], ellipsoid([1.37, .17, .65]));
  return { id: 'lungs', name: 'Human lungs', subtitle: 'Schematic / alveoli enlarged for visibility', question: 'Find the structures where gases diffuse between air and blood.', answer: 'alveoli', parts, zoom: .85 };
}


function water() {
  const [parts,add]=builder();
  add('oxygen','Oxygen','The oxygen atom shares a pair of electrons with each hydrogen.',[.96,.2,.18],[0,-.33,0],[0,-.55,0],ellipsoid([.73,.73,.73]));
  for(const sign of [-1,1]){
    const end=[sign*1.1,.52,0];
    add('hydrogen'+sign,'Hydrogen '+(sign<0?1:2),'Each hydrogen forms one bond with oxygen.',[.92,.97,1],end,[sign*.6,.45,0],ellipsoid([.45,.45,.45]));
    add('bond'+sign,'O–H bond '+(sign<0?1:2),'This rod represents a covalent bond.',[.5,.74,.86],[0,0,0],[sign*.25,.2,0],tube([[0,-.33,0],end],.13,24));
  }
  return {id:'water',name:'Water molecule',subtitle:'Ball-and-stick model',parts,question:'Find the atom bonded to both hydrogens.',answer:'oxygen',zoom:.9};
}

function pendulum(){
  const [parts,add]=builder();
  add('support','Support','The support holds the pivot in place.',[.14,.55,.8],[0,1.14,0],[0,.5,0],ellipsoid([1.2,.12,.2],.18));
  add('pivot','Pivot','The string swings around this fixed point.',[1,.55,.09],[-.55,1.1,.24],[-.5,.25,.25],ellipsoid([.16,.16,.16]));
  add('string','String','Tension pulls the bob toward the pivot.',[.85,.94,1],[0,0,0],[.3,0,0],tube([[-.55,1.1,.24],[.57,-.76,.24]],.039));
  add('bob','Bob','Gravity pulls this mass downward. Release it and it swings toward the lowest point.',[1,.39,.1],[.57,-.76,.24],[.5,-.5,0],ellipsoid([.51,.51,.51]));
  return {id:'pendulum',name:'Simple pendulum',subtitle:'Displaced from equilibrium',parts,question:'Find the mass at the end of the string.',answer:'bob',zoom:.85};
}

function saturn(){
  const [parts,add]=builder();
  add('planet','Saturn','A gas giant surrounded by rings.',[1,.76,.43],[0,0,0],[0,.65,0],ellipsoid([.93,.84,.93]));
  const ring=(r,width)=>tube(linspace(0,2*Math.PI,145).map(t=>[r*Math.cos(t),0,r*Math.sin(t)]),width,12);
  add('inner','B ring','A bright ring inside the Cassini Division.',[1,.89,.64],[0,0,0],[0,0,0],combine(...[1.12,1.2,1.28,1.36].map(r=>ring(r,.042))));
  add('outer','A ring','The Cassini Division separates this outer band from the B ring.',[.83,.76,.68],[0,0,0],[0,-.6,0],combine(...[1.51,1.58,1.65].map(r=>ring(r,.036))));
  return {id:'saturn',name:'Saturn',subtitle:'Simplified ring system',parts,question:'Find the A ring outside the gap.',answer:'outer',zoom:.8};
}

export const buildModels = () => [cell(true), cell(false), heart(), lungs(), water(), pendulum(), saturn()];
