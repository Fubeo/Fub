// Le lettere di una pagina (piano dell'editor Word, T19): una voce `g` della
// lista del ponte (`engine/display.ts`) su Canvas2D. Il motore ha già messo
// ogni lettera al suo posto; qui ogni gruppo si scrive con `fillText` dove il
// motore l'ha messo, col carattere fatto dagli stessi byte del motore
// (`fonts/broker.ts`, `fonts/faces.ts`), così le lettere cadono dove le ha
// misurate lui. Un carattere che la finestra non ha ancora si scrive col nome
// della famiglia e il ripiego del sistema: i gruppi restano al loro posto,
// cambia solo il disegno delle lettere.

import type { DisplayGlyphs, DisplayOutline } from "../engine/display";
import { faceWeight } from "../fonts/faces";

/**
 * Il nome del `FontFace` registrato per la faccia di una voce (`fi`), o
 * `null` se la finestra non l'ha ancora (`fonts/broker.ts`, `faceName`).
 */
export type FaceName = (item: DisplayGlyphs) => string | null;

/**
 * L'inclinazione del corsivo finto, quella del motore (`wordart.rs`): la x
 * si sposta di 0,21 per ogni unità sopra la linea di base.
 */
export const SYNTH_ITALIC_SKEW = -0.21;

/**
 * Il grassetto finto ripassa il contorno con un tratto di 0,03 della misura,
 * quello del motore (`wordart.rs`, `embolden`).
 */
export const SYNTH_BOLD_STROKE = 0.03;

/** Il nome più lungo di una famiglia che entra nella stringa `font`. */
const MAX_FAMILY = 128;

/** Lo stato della tela che le voci si passano: l'ultima `font` scritta. */
export interface GlyphState {
  font: string;
}

/** Una famiglia fra virgolette per `font`, senza ciò che la romperebbe. */
function quotedFamily(family: string): string | null {
  let kept = "";
  for (const ch of family) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch !== '"' && ch !== "\\" && code >= 0x20 && code !== 0x7f) kept += ch;
  }
  const clean = kept.trim().slice(0, MAX_FAMILY);
  return clean === "" ? null : `"${clean}"`;
}

/** La stringa `font` di Canvas2D per una voce di lettere. */
export function glyphFont(item: DisplayGlyphs, faceName: FaceName): string {
  const style = item.i ? "italic" : "normal";
  const weight = faceWeight(item.w);
  const name = faceName(item);
  // Il `FontFace` è registrato con lo stesso peso e stile: chiederne altri
  // farebbe ingrossare o inclinare dal browser una faccia che lo è già.
  if (name !== null) return `${style} ${weight} ${item.z}px "${name}"`;
  const family = quotedFamily(item.f);
  return `${style} ${weight} ${item.z}px ${family === null ? "" : `${family}, `}sans-serif`;
}

/** Vero se il gruppo non lascia segni: vuoto o fatto di spazi. */
function blank(text: string): boolean {
  return text === "" || text === " " || /^\s+$/.test(text);
}

/** Scrive una voce di lettere: un `fillText` per gruppo, nell'ordine. */
export function paintGlyphs(
  ctx: CanvasRenderingContext2D,
  item: DisplayGlyphs,
  faceName: FaceName,
  state: GlyphState,
  /** Il colore da scrivere: quello del file, o quello della carta scura. */
  color: string = item.c,
  /** Quanto è forte lo strato in cui sta. */
  strength = 1,
): void {
  if (!(item.z > 0) || item.cl.length === 0) return;
  const font = glyphFont(item, faceName);
  if (state.font !== font) {
    ctx.font = font;
    state.font = font;
  }
  ctx.globalAlpha = item.a * strength;
  ctx.fillStyle = color;
  const bold = item.sb === true;
  if (bold) {
    ctx.strokeStyle = color;
    ctx.lineWidth = item.z * SYNTH_BOLD_STROKE;
    ctx.lineJoin = "round";
  }
  const xs = item.xs ?? 1;
  const skew = item.si === true ? SYNTH_ITALIC_SKEW : 0;
  const plain = xs === 1 && skew === 0;
  for (const [x, y, text] of item.cl) {
    if (blank(text)) continue;
    if (plain) {
      ctx.fillText(text, x, y);
      if (bold) ctx.strokeText(text, x, y);
      continue;
    }
    // La scala e l'inclinazione partono dalla penna della lettera, sulla
    // linea di base: la lettera dopo resta dove il motore l'ha messa.
    ctx.save();
    ctx.transform(xs, 0, skew, 1, x, y);
    ctx.fillText(text, 0, 0);
    if (bold) ctx.strokeText(text, 0, 0);
    ctx.restore();
  }
}

/** I contorni pronti, per voce della lista: ogni tassello ridipinge la stessa. */
const outlines = new WeakMap<DisplayOutline, Path2D>();

/** Dipinge una lettera data come contorno, dove la sua matrice la mette. */
export function paintOutline(
  ctx: CanvasRenderingContext2D,
  item: DisplayOutline,
  color: string = item.c,
  /** Il tracciato di Canvas2D dal contorno; le prove ne danno uno finto. */
  makePath: (d: string) => Path2D = (d) => new Path2D(d),
): void {
  let path = outlines.get(item);
  if (path === undefined) {
    path = makePath(item.p);
    outlines.set(item, path);
  }
  ctx.save();
  ctx.transform(...item.m);
  ctx.globalAlpha = item.a;
  ctx.fillStyle = color;
  ctx.fill(path);
  if (item.sb === true && item.m[3] !== 0) {
    // Il tratto è in punti, la tela qui è nelle unità della faccia.
    ctx.strokeStyle = color;
    ctx.lineWidth = (item.z * SYNTH_BOLD_STROKE) / Math.abs(item.m[3]);
    ctx.lineJoin = "round";
    ctx.stroke(path);
  }
  ctx.restore();
}
