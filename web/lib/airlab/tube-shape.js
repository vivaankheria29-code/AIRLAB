import * as THREE from 'three';

// A classic round-bottom test tube: straight walls, hemispherical base and a
// beaded lip. The liquid sits just inside the inner glass wall.
export const BOTTOM_Y = -1.72;
export const RIM_Y = 2.2;
export const INNER_RADIUS = .34;
export const OUTER_RADIUS = .372;
const LIP_RADIUS = .034;
const LIQUID_RADIUS = .337;

export function liquidRadius(y) {
  if (y < BOTTOM_Y) return Math.sqrt(Math.max(0, LIQUID_RADIUS ** 2 - (y - BOTTOM_Y) ** 2));
  return LIQUID_RADIUS;
}
export const LIQUID_BOTTOM = BOTTOM_Y - LIQUID_RADIUS;
export const RIM_RADIUS = LIQUID_RADIUS;

// One closed lathe profile (outer wall up, over the lip, inner wall down) gives
// the glass real thickness so refraction reads correctly from every angle.
export function createTubeGeometry() {
  const profile = [];
  for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI / 2; profile.push(new THREE.Vector2(OUTER_RADIUS * Math.sin(a), BOTTOM_Y - OUTER_RADIUS * Math.cos(a))); }
  const lipY = RIM_Y - LIP_RADIUS * .5;
  // The bead is centred over the wall, rolling outward and back over the top.
  const cx = (OUTER_RADIUS + INNER_RADIUS) / 2 + .01;
  profile.push(new THREE.Vector2(OUTER_RADIUS, lipY - LIP_RADIUS * 1.6));
  for (let i = 0; i <= 24; i++) { const a = -Math.PI * .5 + i / 24 * Math.PI * 1.5; profile.push(new THREE.Vector2(cx + LIP_RADIUS * Math.cos(a), lipY + LIP_RADIUS * Math.sin(a))); }
  profile.push(new THREE.Vector2(INNER_RADIUS, lipY - LIP_RADIUS * .2));
  for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI / 2; profile.push(new THREE.Vector2(INNER_RADIUS * Math.cos(a), BOTTOM_Y - INNER_RADIUS * Math.sin(a))); }
  return new THREE.LatheGeometry(profile, 72);
}
