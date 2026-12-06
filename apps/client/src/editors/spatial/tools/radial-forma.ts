// Geometria pura del menu radiale v30c (Piano 8 T17), copiata fedelmente da
// `PLAN-ui/sorgenti/svg-v28.js` (413–441 e `svrOpen`). Nessun DOM.

export const SVR_G = {
  hub: 22,
  r0: 27,
  r1: 84,
  r2: 90,
  r3: 116,
  ic: 55.5,
  oc: 103,
  lift: 3,
  stepL: 12.4,
  stepR: 14,
  sp: 4,
} as const;

export type RadialDirection = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const SVR_DIRS: readonly RadialDirection[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

export const SVR_EASE_IN = "cubic-bezier(0.32,0,0.67,0)";
export const SVR_EXPO = "cubic-bezier(0.16,1,0.3,1)";
export const SVR_FAST = "cubic-bezier(0.2,0,0.4,1)";

export function svrRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/// Punto in coordinate SVG (0° in alto, senso orario).
export function svrPos(angleDeg: number, radius: number): readonly [number, number] {
  const rad = svrRad(angleDeg);
  return [radius * Math.sin(rad), -radius * Math.cos(rad)];
}

export function svrF(n: number): number {
  return Math.round(n * 100) / 100;
}

export function svrPt(p: readonly [number, number]): string {
  return `${svrF(p[0])} ${svrF(p[1])}`;
}

export function svrLoc(angleDeg: number, x: number, y: number): readonly [number, number] {
  const a = svrRad(angleDeg);
  const s = Math.sin(a);
  const c = Math.cos(a);
  return [x * c + y * s, x * s - y * c];
}

/// Fetta d'anello con angoli arrotondati tangenti ai lati e agli archi (`svg-v28.js` 425–434).
export function svrTile(
  r0: number,
  r1: number,
  a0: number,
  a1: number,
  g: number,
  ro: number,
  ri: number,
): string {
  const d = g / 2;
  const fo = (() => {
    const cx = d + ro;
    const cy = Math.sqrt(Math.max(0, (r1 - ro) ** 2 - cx * cx));
    const k = r1 / (r1 - ro);
    return { L: [d, cy] as const, C: [cx * k, cy * k] as const };
  })();
  const fi = (() => {
    const cx = d + ri;
    const cy = Math.sqrt(Math.max(0, (r0 + ri) ** 2 - cx * cx));
    const k = r0 / (r0 + ri);
    return { L: [d, cy] as const, C: [cx * k, cy * k] as const };
  })();
  const m = (p: readonly [number, number]): readonly [number, number] => [-p[0], p[1]];
  return (
    `M${svrPt(svrLoc(a0, fi.L[0], fi.L[1]))}`
    + `L${svrPt(svrLoc(a0, fo.L[0], fo.L[1]))}`
    + `A${ro} ${ro} 0 0 1 ${svrPt(svrLoc(a0, fo.C[0], fo.C[1]))}`
    + `A${r1} ${r1} 0 0 1 ${svrPt(svrLoc(a1, m(fo.C)[0], m(fo.C)[1]))}`
    + `A${ro} ${ro} 0 0 1 ${svrPt(svrLoc(a1, m(fo.L)[0], m(fo.L)[1]))}`
    + `L${svrPt(svrLoc(a1, m(fi.L)[0], m(fi.L)[1]))}`
    + `A${ri} ${ri} 0 0 1 ${svrPt(svrLoc(a1, m(fi.C)[0], m(fi.C)[1]))}`
    + `A${r0} ${r0} 0 0 0 ${svrPt(svrLoc(a0, fi.C[0], fi.C[1]))}`
    + `A${ri} ${ri} 0 0 1 ${svrPt(svrLoc(a0, fi.L[0], fi.L[1]))}Z`
  );
}

/// Anello completo (`evenodd`) fra `r0` e `r1`.
export function svrDonut(r0: number, r1: number): string {
  return `M${r1} 0A${r1} ${r1} 0 1 1 ${-r1} 0A${r1} ${r1} 0 1 1 ${r1} 0ZM${r0} 0A${r0} ${r0} 0 1 0 ${-r0} 0A${r0} ${r0} 0 1 0 ${r0} 0Z`;
}

/// Vero se l'angolo `a` (in gradi) cade nell'arco `[s0, s1]` modulo 360°.
export function svrAngIn(a: number, s0: number, s1: number): boolean {
  const x = (((a - s0) % 360) + 360) % 360;
  return x <= (((s1 - s0) % 360) + 360) % 360;
}

/// Diametro del pallino dello spessore nell'arco destro: cresce come la punta, mai oltre 13 px.
export function svrDot(width: number): number {
  return Math.min(13, 2.5 + Math.sqrt(Math.max(0, width)) * 2.6);
}

/// Angolo (in gradi, 0° in alto, senso orario) di ciascuna delle 8 direzioni cardinali.
export function svrWhere(dir: RadialDirection): number {
  return SVR_DIRS.indexOf(dir) * 45;
}

/// Regola di apertura del radiale dentro la vista (`svrOpen` di `svg-v28.js`):
/// x fra 130 e larghezza − 130 se la vista è larga almeno 270 px, altrimenti al centro;
/// y fra 165 e altezza − 125 se alta almeno 300 px, altrimenti al centro.
export function svrClampCenter(
  x: number,
  y: number,
  viewWidth: number,
  viewHeight: number,
): readonly [number, number] {
  const cx = viewWidth >= 270 ? Math.max(130, Math.min(viewWidth - 130, x)) : viewWidth / 2;
  const cy = viewHeight >= 300 ? Math.max(165, Math.min(viewHeight - 125, y)) : viewHeight / 2;
  return [cx, cy];
}
