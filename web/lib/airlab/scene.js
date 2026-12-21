// 3D scene: rendering, rotation/zoom/separate, cutaway, picking and projection.
// Ported from airlab_scene.py. Logical screen is 1280 x 720, like the Python app.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const W = 1280, H = 720;

// The same lighting as AirLab's GLSL shader, so the models look the same.
const VERTEX = `
varying vec3 vWorld; varying vec3 vNormal; varying vec3 vLocal;
void main(){
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz; vNormal = normalize(mat3(modelMatrix) * normal); vLocal = position;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const FRAGMENT = `
uniform vec3 color; uniform bool cutaway; uniform bool selected;
varying vec3 vWorld; varying vec3 vNormal; varying vec3 vLocal;
void main(){
  if (cutaway && vLocal.z > 0.0) discard;
  vec3 N = normalize(vNormal);
  vec3 L = normalize(vec3(-.5, 1., 1.4)); vec3 V = normalize(cameraPosition - vWorld);
  if (dot(N, V) < 0.) N = -N;
  float diffuse = max(dot(N, L), 0.); float spec = pow(max(dot(N, normalize(L + V)), 0.), 42.);
  float rim = pow(1. - max(dot(N, V), 0.), 2.5);
  vec3 c = color * (.32 + .68 * diffuse) + vec3(.24) * spec + vec3(.12, .19, .20) * rim;
  if (selected) c += vec3(.12, .20, .15) + vec3(.2, .55, .35) * rim;
  gl_FragColor = vec4(c, 1.);
}`;

export class Scene {
  constructor(canvas, models) {
    this.models = models; this.index = 0;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 40);
    this.camera.position.set(0, 0, 6.2);
    // Put the model's centre at (610, 368), the middle of the workspace, as in the Python app.
    this.camera.setViewOffset(W, H, 640 - 610, 360 - 368, W, H);
    this.three = new THREE.Scene();
    this.group = new THREE.Group(); this.three.add(this.group);
    // Lights for imported models (the built-in models use their own shader lighting).
    this.three.add(new THREE.HemisphereLight(0xffffff, 0x334044, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(-2, 4, 6); this.three.add(sun);
    this.three.environment = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    this.raycaster = new THREE.Raycaster();
    this.meshes = new Map(); // part id -> THREE.Mesh for the current model
    this.selected = null; this.open = true;
    this.explode = 0; this.targetExplode = 0;
    this.switch(0);
  }

  get model() { return this.models[this.index]; }
  part(id) { return this.model.parts.find(p => p.id === id); }

  switch(index) {
    this.index = index; this.selected = null;
    for (const m of this.meshes.values()) {
      this.group.remove(m);
      // Imported objects belong to their model and are reused; built-in meshes are rebuilt each time.
      if (!m.userData.part.object) { m.geometry.dispose(); m.material.dispose(); }
    }
    this.meshes.clear();
    for (const part of this.model.parts) {
      if (part.object) {
        part.object.userData.part = part;
        part.object.traverse(o => { for (const m of [].concat(o.material || [])) if (m.emissive && !m.userData.baseEmissive) m.userData.baseEmissive = m.emissive.clone(); });
        this.group.add(part.object); this.meshes.set(part.id, part.object); continue;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(part.mesh.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(part.mesh.normals, 3));
      g.setIndex(new THREE.BufferAttribute(part.mesh.indices, 1));
      g.computeBoundingSphere();
      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide,
        uniforms: { color: { value: new THREE.Color(...part.color) }, cutaway: { value: false }, selected: { value: false } },
      });
      const mesh = new THREE.Mesh(g, material); mesh.userData.part = part;
      this.group.add(mesh); this.meshes.set(part.id, mesh);
    }
    this.resetPose();
    if(this.model.id==='featured:mars') this.open=false;
    else if(this.model.parts.some(p=>p.shell)) this.open=true;
  }

  resetPose() {
    this.translation=new THREE.Vector3();this.roll = 0; this.yaw = this.model.view?.[1] ?? -0.15; this.pitch = this.model.view?.[0] ?? 0.10; this.zoom = this.model.zoom ?? 1;
    this.explode = 0; this.targetExplode = 0;
  }

  tick(dt) { this.explode += (this.targetExplode - this.explode) * (1 - Math.exp(-dt * 9)); }

  // Same matrix as Python: rotate and zoom the whole model, after moving each part into place.
  updateMatrices() {
    this.group.position.copy(this.translation);
    this.group.rotation.set(this.pitch, this.yaw, this.roll || 0, 'XYZ');
    this.group.scale.setScalar(this.zoom);
    for (const [id, mesh] of this.meshes) {
      const p = mesh.userData.part;
      mesh.position.set(...p.center.map((c, k) => c + p.spread[k] * this.explode));
      if (p.object) {
        if(p.shell) mesh.visible=!this.open;
        if(p.interior) mesh.visible=this.open;
        const on = id === this.selected;
        if (mesh.userData.lit !== on) {
          mesh.userData.lit = on;
          mesh.traverse(o => { for (const m of [].concat(o.material || [])) if (m.emissive) m.emissive.copy(on ? new THREE.Color(.10, .30, .18) : m.userData.baseEmissive); });
        }
        continue;
      }
      mesh.material.uniforms.cutaway.value = p.shell && this.open;
      mesh.material.uniforms.selected.value = id === this.selected;
    }
    this.group.updateMatrixWorld(true);
  }

  render() { this.updateMatrices(); this.renderer.render(this.three, this.camera); }

  setSize(pixelRatio) {
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(W, H, false);
  }

  ndc(x, y) { return new THREE.Vector2(2 * x / W - 1, 1 - 2 * y / H); }

  // Which part is under the screen point? Nearest visible hit; cut-away halves don't count.
  pick(x, y) {
    this.updateMatrices();
    this.raycaster.setFromCamera(this.ndc(x, y), this.camera);
    for (const hit of this.raycaster.intersectObjects([...this.meshes.values()], true)) {
      let o = hit.object; while (o && !o.userData.part) o = o.parent;
      if (!o) continue;
      const part = o.userData.part;
      if (!o.visible) continue;
      if (part.shell && this.open && o.worldToLocal(hit.point.clone()).z > 0) continue;
      return part.id;
    }
    return null;
  }

  // Part-local 3D points -> screen pixels (and whether each is in front of the camera).
  project(points, partId) {
    const mesh = this.meshes.get(partId); if (!mesh) return [];
    return points.map(p => {
      const v = new THREE.Vector3(...p).applyMatrix4(mesh.matrixWorld);
      const inFront = v.clone().applyMatrix4(this.camera.matrixWorldInverse).z < -0.1;
      v.project(this.camera);
      return { x: (v.x + 1) * W / 2, y: (1 - v.y) * H / 2, ok: inFront };
    });
  }

  // A screen point -> the selected part's local space, on a camera-facing sheet in front of it.
  inkPoint(x, y, partId, plane) {
    const mesh = this.meshes.get(partId);
    this.raycaster.setFromCamera(this.ndc(x, y), this.camera);
    const { origin, direction } = this.raycaster.ray;
    if (Math.abs(direction.z) < 1e-9) return null;
    const world = origin.clone().addScaledVector(direction, (plane - origin.z) / direction.z);
    return mesh.worldToLocal(world).toArray();
  }

  partWorldZ(partId) {
    const mesh = this.meshes.get(partId);
    return new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).z;
  }
}
