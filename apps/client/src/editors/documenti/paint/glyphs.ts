// Le lettere di una pagina (piano dell'editor Word, T19): una voce `g` della
// lista del ponte (`engine/display.ts`) su Canvas2D. Il motore ha già messo
// ogni lettera al suo posto; qui ogni gruppo si scrive con `fillText` dove il
// motore l'ha messo, col carattere fatto dagli stessi byte del motore
// (`fonts/faces.ts`), così le lettere cadono dove le ha misurate lui. Un
// carattere che la finestra non ha ancora si scrive col nome della famiglia
// e il ripiego del sistema: i gruppi restano al loro posto, cambia solo il
// disegno delle lettere.

import type { DisplayGlyphs } from "../engine/display";

/**
 * Il nome del `FontFace` registrato per una faccia del motore, o `null` se
 * la finestra non l'ha (`fonts/faces.ts`, `resolve`).
 */
export type FaceName = (family: string, bold: boolean, italic: boolean) => string | null;

/** Dal peso 600 in su la faccia è grassetta, come per il motore (`word.rs`). */
export const BOLD_WEIGHT = 600;

/**
 * L'inclinazione del corsivo finto, quella del motore (`wordart.rs`): la x
 * si sposta di 0,21 per ogni unità sopra la linea di base.
 */
export const SYNTH_ITALIC_SKEW = -0.21;

/**
 * Il grassetto finto ripassa il contorno con un tratto di 1/24 della misura,
 * come l'ingrossamento di FreeType: mezzo tratto per lato.
 */
export const SYNTH_BOLD_STROKE = 1 / 24;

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
  const bold = item.w >= BOLD_WEIGHT;
  const style = item.i ? "italic" : "normal";
  const name = faceName(item.f, bold, item.i);
  // Il `FontFace` è registrato con questi descrittori: chiederne altri
  // farebbe ingrossare o inclinare dal browser una faccia che lo è già.
  if (name !== null) return `${style} ${bold ? 700 : 400} ${item.z}px "${name}"`;
  const weight = Math.round(Math.min(1000, Math.max(1, item.w)));
  const family = quotedFamily(item.f);
  return `${style} ${weight} ${item.z}px ${family === null ? "" : `${family}, `}sans-serif`;
}

/** Vero se il gruppo non lascia segni: vuoto o fatto di spazi. */
function blank(text: string): boolean {
  return text === "" || text === " " || /^\s+$/.test(text);
}

/** Scrive una voce di lettere: un `fillText` per gruppo, nell'ordine. */
export function paintGlyphs(ctx: CanvasRenderingContext2D, item: DisplayGlyphs, faceName: FaceName, state: GlyphState): void {
  if (!(item.z > 0) || item.cl.length === 0) return;
  const font = glyphFont(item, faceName);
  if (state.font !== font) {
    ctx.font = font;
    state.font = font;
  }
  ctx.globalAlpha = item.a;
  ctx.fillStyle = item.c;
  const bold = item.sb === true;
  if (bold) {
    ctx.strokeStyle = item.c;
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

/** Il nome di una faccia dal registro dei caratteri del documento. */
export function faceNameFrom(registry: { resolve(key: { family: string; bold: boolean; italic: boolean }): string | null }): FaceName {
  return (family, bold, italic) => registry.resolve({ family, bold, italic });
}
