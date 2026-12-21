// Shared inner dimensions for the flared GLB opening and its liquid volume.
export const RIM_Y = 1.78;
export function liquidRadius(y) {
  if(y < -1.51)return Math.sqrt(Math.max(0,.337**2-(y+1.51)**2));
  const t=Math.max(0,Math.min(1,(y-.9)/.88));
  return .337*(1+.65*t*t*(3-2*t));
}
export const RIM_RADIUS=liquidRadius(RIM_Y);
