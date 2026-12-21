import * as THREE from 'three';

// The poured water is simulated as a dense run of ballistic particles. Where
// neighbours stay close they are skinned as one smooth, continuous column;
// as the water falls and speeds up the column thins (continuity) and stretches
// until the gaps grow and it breaks into separate drops, like a real pour.
const MAX_DROPS = 2400, LIFETIME = 2.4, SIDES = 14;

export class PourStream {
  constructor() {
    this.material = new THREE.MeshPhysicalMaterial({ color: 0x1590ff, roughness: .07, metalness: 0, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.1 });
    // Continuous stream surface.
    this.positions = new Float32Array(MAX_DROPS * (SIDES + 1) * 3);
    this.normals = new Float32Array(MAX_DROPS * (SIDES + 1) * 3);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3).setUsage(THREE.DynamicDrawUsage));
    this.index = new Uint32Array(MAX_DROPS * SIDES * 6);
    this.geometry.setIndex(new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    // Detached droplets.
    this.dropGeometry = new THREE.SphereGeometry(1, 14, 10);
    this.drops = new THREE.InstancedMesh(this.dropGeometry, this.material, MAX_DROPS);
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.drops.frustumCulled = false; this.drops.count = 0;
    this.particles = []; this.last = null;
    this.matrix = new THREE.Matrix4(); this.rotation = new THREE.Quaternion(); this.scale = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0);
  }
  reset() { this.particles = []; this.last = null; this.mesh.visible = false; this.drops.count = 0; }
  spawn(origin, velocity, radius, gravity, age, pour) {
    if (this.particles.length >= MAX_DROPS) this.particles.shift();
    const jitter = new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(radius * .1);
    const v = velocity.clone().add(new THREE.Vector3(Math.random() - .5, Math.random() * .3, Math.random() - .5).multiplyScalar(velocity.length() * .014 + .008));
    const p = origin.clone().add(jitter).addScaledVector(v, age);
    p.y -= .5 * gravity * age * age; v.y -= gravity * age;
    this.particles.push({ p, v, r0: radius * (.95 + Math.random() * .1), r: radius, speed0: Math.max(.5, velocity.length()), gravity, age, pour });
  }
  update(parent, now, dt, emission) {
    if (!this.mesh.parent && parent) parent.add(this.mesh, this.drops);
    if (emission) {
      const speed = emission.velocity.length(), radius = emission.radius;
      const continuing = this.last && now - this.last.time < .1;
      if (!continuing) this.pour = (this.pour || 0) + 1;
      // Enough particles per frame that neighbours overlap at the lip.
      const count = Math.min(48, Math.max(2, Math.ceil(speed * dt / (radius * .45))));
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        const origin = continuing ? this.last.origin.clone().lerp(emission.origin, t) : emission.origin;
        const velocity = continuing ? this.last.velocity.clone().lerp(emission.velocity, t) : emission.velocity;
        this.spawn(origin, velocity, radius, emission.gravity, (1 - t) * dt, this.pour);
      }
      this.last = { origin: emission.origin.clone(), velocity: emission.velocity.clone(), time: now };
    }
    const alive = [];
    for (const d of this.particles) {
      d.v.y -= d.gravity * dt; d.v.multiplyScalar(Math.exp(-.12 * dt)); d.p.addScaledVector(d.v, dt); d.age += dt;
      if (d.age > LIFETIME || d.p.y < -9 || !Number.isFinite(d.p.x + d.p.y + d.p.z + d.v.x + d.v.y + d.v.z)) continue;
      // Faster water is thinner: r ∝ √(v₀/v).
      d.r = d.r0 * Math.max(.4, Math.sqrt(d.speed0 / Math.max(.5, d.v.length()))) * Math.min(1, (LIFETIME - d.age) / .25);
      alive.push(d);
    }
    this.particles = alive;
    // Split the ordered particles into connected runs; a gap wider than the
    // column breaks it, which is where drops pinch off.
    const runs = []; let run = [];
    for (let i = alive.length - 1; i >= 0; i--) {
      const d = alive[i], prev = run[run.length - 1];
      if (prev && (prev.pour !== d.pour || prev.p.distanceTo(d.p) > (prev.r + d.r) * 1.15)) { runs.push(run); run = []; }
      run.push(d);
    }
    if (run.length) runs.push(run);
    let vertex = 0, index = 0, dropCount = 0;
    const center = new THREE.Vector3(), tangent = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), n = new THREE.Vector3();
    for (const r of runs) {
      if (r.length < 4) {
        for (const d of r) {
          const speed = d.v.length(), stretch = 1 + Math.min(1.2, speed * .05);
          if (speed > 1e-4) this.rotation.setFromUnitVectors(this.up, tangent.copy(d.v).divideScalar(speed)); else this.rotation.identity();
          this.matrix.compose(d.p, this.rotation, this.scale.set(d.r, d.r * stretch, d.r));
          this.drops.setMatrixAt(dropCount++, this.matrix);
        }
        continue;
      }
      let previousU = null; const start = vertex;
      for (let i = 0; i < r.length; i++) {
        // Lightly smoothed centreline and a parallel-transported frame.
        const a = r[Math.max(0, i - 1)], b = r[i], c = r[Math.min(r.length - 1, i + 1)];
        center.copy(a.p).add(b.p).add(c.p).divideScalar(3);
        tangent.copy(c.p).sub(a.p);
        if (tangent.lengthSq() < 1e-10) tangent.copy(b.v);
        if (tangent.lengthSq() < 1e-10) tangent.set(0, -1, 0);
        tangent.normalize();
        if (previousU) u.copy(previousU).addScaledVector(tangent, -previousU.dot(tangent));
        if (!previousU || u.lengthSq() < 1e-6) u.set(Math.abs(tangent.y) < .9 ? 0 : 1, Math.abs(tangent.y) < .9 ? 1 : 0, 0).cross(tangent);
        u.normalize(); w.copy(tangent).cross(u); previousU = u.clone();
        // Rounded ends: taper the first and last rings of each run.
        const edge = Math.min(i, r.length - 1 - i), cap = edge >= 2 ? 1 : Math.sin((edge + 1) / 3 * Math.PI / 2);
        const radius = (a.r + 2 * b.r + c.r) / 4 * cap;
        for (let j = 0; j <= SIDES; j++) {
          const angle = j / SIDES * Math.PI * 2;
          n.copy(u).multiplyScalar(Math.cos(angle)).addScaledVector(w, Math.sin(angle));
          this.positions[vertex * 3] = center.x + n.x * radius; this.positions[vertex * 3 + 1] = center.y + n.y * radius; this.positions[vertex * 3 + 2] = center.z + n.z * radius;
          this.normals[vertex * 3] = n.x; this.normals[vertex * 3 + 1] = n.y; this.normals[vertex * 3 + 2] = n.z;
          vertex++;
        }
      }
      for (let i = 0; i < r.length - 1; i++) for (let j = 0; j < SIDES; j++) {
        const a = start + i * (SIDES + 1) + j, b = a + SIDES + 1;
        this.index[index++] = a; this.index[index++] = a + 1; this.index[index++] = b;
        this.index[index++] = a + 1; this.index[index++] = b + 1; this.index[index++] = b;
      }
    }
    for (let i = 0; i < vertex * 3; i++) if (!Number.isFinite(this.positions[i]) || !Number.isFinite(this.normals[i])) { index = 0; break; }
    this.geometry.setDrawRange(0, index);
    this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.normal.needsUpdate = true; this.geometry.index.needsUpdate = true;
    this.mesh.visible = index > 0;
    this.drops.count = dropCount; this.drops.visible = dropCount > 0; this.drops.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.drops.removeFromParent(); this.geometry.dispose(); this.dropGeometry.dispose(); this.material.dispose(); this.particles = []; }
}
