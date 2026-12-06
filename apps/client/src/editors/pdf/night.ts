// Ritintura di notte per tessera PDF (portata verbatim da `night()` di `PLAN-ui/pdf-motore.js`, T8).
// I grigi si ritingono fra `paper` e `ink`; i colori saturi (es. foto) vengono ruotati nella luminosità
// senza invertire le tinte.
export type RgbTriple = readonly [number, number, number];

/// Ritinge in-place un buffer RGBA (`Uint8ClampedArray`) verso carta e inchiostro di notte.
export function tintNightPixels(data: Uint8ClampedArray, paper: RgbTriple, ink: RgbTriple): void {
  const kr = (ink[0] - paper[0]) / 255;
  const kg = (ink[1] - paper[1]) / 255;
  const kb = (ink[2] - paper[2]) / 255;
  for (let k = 0; k < data.length; k += 4) {
    const r = 255 - data[k]!;
    const g = 255 - data[k + 1]!;
    const b = 255 - data[k + 2]!;
    if (r === g && g === b) {
      data[k] = paper[0] + r * kr;
      data[k + 1] = paper[1] + r * kg;
      data[k + 2] = paper[2] + r * kb;
      continue;
    }
    const R = -0.574 * r + 1.43 * g + 0.144 * b;
    const G = 0.426 * r + 0.43 * g + 0.144 * b;
    const B = 0.426 * r + 1.43 * g - 0.856 * b;
    data[k] = paper[0] + Math.min(255, Math.max(0, R)) * kr;
    data[k + 1] = paper[1] + Math.min(255, Math.max(0, G)) * kg;
    data[k + 2] = paper[2] + Math.min(255, Math.max(0, B)) * kb;
  }
}

/// Applica la ritintura di notte su un contesto 2D (canvas o OffscreenCanvas).
export function night(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  paper: RgbTriple,
  ink: RgbTriple,
): void {
  if (w <= 0 || h <= 0) return;
  const img = ctx.getImageData(0, 0, w, h);
  tintNightPixels(img.data, paper, ink);
  ctx.putImageData(img, 0, 0);
}
