import * as THREE from 'three';

// A classic round-bottom test tube: straight walls, hemispherical base and a
// small rolled lip. The liquid sits just inside the inner glass wall.
export const BOTTOM_Y = -1.51;
export const RIM_Y = 1.78;
const INNER_RADIUS = .34, OUTER_RADIUS = .372, LIP_RADIUS = .028;

export function liquidRadius(y) {
  const r = .337;
  if (y < BOTTOM_Y) return Math.sqrt(Math.max(0, r ** 2 - (y - BOTTOM_Y) ** 2));
  return r;
}
export const RIM_RADIUS = liquidRadius(RIM_Y);

// One closed lathe profile (outer wall up, over the lip, inner wall down) gives
// the glass real thickness so refraction reads correctly from every angle.
export function createTubeGeometry() {
  const profile = [];
  for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI / 2; profile.push(new THREE.Vector2(OUTER_RADIUS * Math.sin(a), BOTTOM_Y - OUTER_RADIUS * Math.cos(a))); }
  const lipY = RIM_Y - .005;
  for (let i = 0; i <= 20; i++) { const a = -Math.PI / 2 + i / 20 * Math.PI * 1.5; profile.push(new THREE.Vector2(OUTER_RADIUS + LIP_RADIUS * Math.cos(a), lipY + LIP_RADIUS * Math.sin(a))); }
  profile.push(new THREE.Vector2(INNER_RADIUS, lipY - .01));
  for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI / 2; profile.push(new THREE.Vector2(INNER_RADIUS * Math.cos(a), BOTTOM_Y - INNER_RADIUS * Math.sin(a))); }
  return new THREE.LatheGeometry(profile, 72);
}
