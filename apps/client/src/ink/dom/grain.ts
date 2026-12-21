// Grana deterministica della matita (48x48 px, portata da `PLAN-ui/src/ink-core.js` righe 170-190, T20).
// Sempre uguale fra esecuzioni così le foto visive non cambiano.
export const GRAIN_SIZE = 48;

/// Genera la matrice di alpha `[0..255]` della grana della matita (48x48, deterministica).
export function grainAlphaTable(): Uint8Array {
  let seed = 0x9e3779b9;
  const rnd = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const noise = new Float64Array(GRAIN_SIZE * GRAIN_SIZE);
  for (let i = 0; i < noise.length; i++) noise[i] = rnd();

  const alpha = new Uint8Array(GRAIN_SIZE * GRAIN_SIZE);
  for (let y = 0; y < GRAIN_SIZE; y++) {
    for (let x = 0; x < GRAIN_SIZE; x++) {
      const v =
        (noise[y * GRAIN_SIZE + x]! * 2 +
          noise[y * GRAIN_SIZE + ((x + 1) % GRAIN_SIZE)]! +
          noise[y * GRAIN_SIZE + ((x + GRAIN_SIZE - 1) % GRAIN_SIZE)]!) /
        4;
      alpha[y * GRAIN_SIZE + x] = Math.round(255 * (0.55 + 0.4 * v));
    }
  }
  return alpha;
}

const canvasMemo = new Map<string, HTMLCanvasElement>();

export function inkGrainCanvas(color: string): HTMLCanvasElement | null {
  const existing = canvasMemo.get(color);
  if (existing) return existing;
  if (typeof document === "undefined") return null;

  const cv = document.createElement("canvas");
  cv.width = GRAIN_SIZE;
  cv.height = GRAIN_SIZE;
  const ctx = cv.getContext("2d");
  if (!ctx) return null;

  const probe = document.createElement("canvas").getContext("2d");
  let r = 0;
  let g = 0;
  let b = 0;
  if (probe) {
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    const d = probe.getImageData(0, 0, 1, 1).data;
    r = d[0] ?? 0;
    g = d[1] ?? 0;
    b = d[2] ?? 0;
  }

  const img = ctx.createImageData(GRAIN_SIZE, GRAIN_SIZE);
  const alpha = grainAlphaTable();
  for (let i = 0; i < alpha.length; i++) {
    const o = i * 4;
    img.data[o] = r;
    img.data[o + 1] = g;
    img.data[o + 2] = b;
    img.data[o + 3] = alpha[i]!;
  }
  ctx.putImageData(img, 0, 0);
  canvasMemo.set(color, cv);
  return cv;
}

/// Imposta `--ink-grain` su `:root` via CSSOM una volta sola, la prima volta che serve.
export function ensureInkGrainVar(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.style.getPropertyValue("--ink-grain")) return;
  const cv = inkGrainCanvas("#000000");
  if (!cv) return;
  try {
    const url = cv.toDataURL();
    if (url) root.style.setProperty("--ink-grain", `url(${url})`);
  } catch {
    // Ambienti headless senza implementazione completa di toDataURL
  }
}

const PATTERN_NS = "http://www.w3.org/2000/svg";
/// Il lato del motivo della grana, in unità del disegno: la grana è la stessa a ogni zoom.
const PATTERN_SIDE = 24;
const patternMemo = new Map<string, SVGPatternElement>();
let patternHost: SVGSVGElement | null = null;

/// Il riempimento della matita `color` in un disegno SVG: un motivo con la sua
/// grana, uno per colore, in un disegno nascosto della pagina. Dove la grana
/// non si può disegnare resta il colore pieno.
export function inkGrainFill(color: string): string {
  let pattern = patternMemo.get(color);
  if (!pattern) {
    let url = "";
    try {
      url = inkGrainCanvas(color)?.toDataURL() ?? "";
    } catch {
      // Ambienti headless senza `toDataURL`
    }
    if (!url.startsWith("data:image/")) return color;
    pattern = document.createElementNS(PATTERN_NS, "pattern");
    const image = document.createElementNS(PATTERN_NS, "image");
    for (const [name, value] of Object.entries({ id: `ink-grana-${patternMemo.size}`, patternUnits: "userSpaceOnUse", width: PATTERN_SIDE, height: PATTERN_SIDE })) pattern.setAttribute(name, String(value));
    for (const [name, value] of Object.entries({ href: url, width: PATTERN_SIDE, height: PATTERN_SIDE, preserveAspectRatio: "none" })) image.setAttribute(name, String(value));
    pattern.append(image);
    patternMemo.set(color, pattern);
  }
  if (!patternHost) {
    patternHost = document.createElementNS(PATTERN_NS, "svg");
    patternHost.setAttribute("aria-hidden", "true");
    patternHost.setAttribute("width", "0");
    patternHost.setAttribute("height", "0");
    patternHost.style.position = "absolute";
  }
  if (!patternHost.isConnected) document.body.append(patternHost);
  if (pattern.parentNode !== patternHost) patternHost.append(pattern);
  return `url(#${pattern.id})`;
}
