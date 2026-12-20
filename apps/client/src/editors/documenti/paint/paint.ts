// Il pittore di una pagina (piano dell'editor Word, T19): la lista di disegno
// del ponte (`engine/display.ts`) su una tela Canvas2D, una voce dopo l'altra
// nell'ordine della lista, come `dxPaint` del prototipo
// (`PLAN-ui/src/docx-paint.js`). Gli strati (riempimenti, bordi, ciò che sta
// dietro al testo, il testo, gli oggetti, l'inchiostro) li ha già messi in
// fila il motore: qui non si riordina niente.
//
// Le coordinate della lista sono punti della pagina, con la y in giù: chi
// chiama mette nella tela la trasformazione dalla pagina ai pixel (lo zoom,
// la densità dello schermo, il tassello: `tiles.ts`). Di giorno i colori sono
// quelli del file; di notte, con la carta adattata, `tone` li porta sulla
// carta scura (`views/night.ts`, T28): il testo col suo contrasto, i fondi
// come fondi, le righe come testo grande.

import type { DisplayImage, DisplayItem, DisplayRect, PageDisplay } from "../engine/display";
import { itemBounds, touches, type Bounds } from "./bounds";
import { paintGlyphs, paintOutline, type FaceName, type GlyphState } from "./glyphs";
import type { ImageState } from "./images";
import type { InkPainter } from "./ink";
import { textUse, type Adapter } from "../../../theme/adapt";

export interface PaintEnv {
  /** Il carattere registrato di una faccia del motore (`fonts/faces.ts`). */
  readonly faceName: FaceName;
  /** Lo stato di una parte immagine (`images.ts`). */
  readonly image: (part: string) => ImageState;
  readonly ink: InkPainter;
  /** La scritta della cornice di un'immagine che non si mostra. */
  readonly imageNotShown: string;
  /** Il tracciato di Canvas2D dal contorno di una lettera; le prove ne danno uno finto. */
  readonly path?: (d: string) => Path2D;
  /** La carta scura della notte: porta lì i colori del file. `null` o assente, i colori del file. */
  readonly tone?: Adapter | null;
  /** Dove si scrive: il testo, di serie, o l'intestazione e il piè di pagina. L'altro strato si sbiadisce. */
  readonly writing?: DxStory;
}

/** I due strati di una pagina: il testo, e l'intestazione col piè di pagina. */
export type DxStory = "body" | "header";

/** Quanto è forte ogni strato, secondo dove si scrive (`dxPaint` del prototipo). */
export const LAYER_STRENGTH: Readonly<Record<DxStory, Readonly<Record<DxStory, number>>>> = {
  body: { header: 0.55, body: 1 },
  header: { header: 1, body: 0.42 },
};

/** Il peso da cui una voce di lettere è in grassetto, per il contrasto. */
const BOLD_WEIGHT = 600;

/** I colori della cornice di un'immagine che non si mostra: carta, sempre. */
const MISSING = { fill: "#f3f3f1", line: "#9a9a96", text: "#5f5f5b" } as const;

/** Dipinge la cornice al posto di un'immagine rotta o non leggibile. */
function paintMissingImage(ctx: CanvasRenderingContext2D, [x, y, w, h]: DisplayRect, label: string, strength: number): void {
  if (!(w > 0 && h > 0)) return;
  ctx.globalAlpha = strength;
  ctx.fillStyle = MISSING.fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = MISSING.line;
  ctx.lineWidth = 0.75;
  ctx.setLineDash([3, 2]);
  ctx.strokeRect(x + 0.375, y + 0.375, Math.max(0, w - 0.75), Math.max(0, h - 0.75));
  ctx.setLineDash([]);
  if (w < 48 || h < 14 || label === "") return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = MISSING.text;
  ctx.font = "400 8px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, x + w / 2, y + h / 2 + 3, w - 8);
  // `restore` rimette anche il carattere di prima, quello che le lettere sanno.
  ctx.restore();
}

function paintImage(ctx: CanvasRenderingContext2D, item: DisplayImage, env: PaintEnv, strength: number): void {
  const state = env.image(item.m);
  if (state.kind === "pending") return;
  const [x, y, w, h] = item.r;
  if (state.kind === "broken") {
    paintMissingImage(ctx, item.r, env.imageNotShown, strength);
    return;
  }
  if (!(w > 0 && h > 0)) return;
  ctx.globalAlpha = strength;
  ctx.drawImage(state.image, x, y, w, h);
}

/**
 * Dipinge le voci in ordine; i gruppi salvano e rimettono lo stato della tela.
 * Con `cull` (in punti, nelle coordinate di `items`) salta le voci che non lo
 * toccano.
 */
export function paintItems(
  ctx: CanvasRenderingContext2D,
  items: readonly DisplayItem[],
  env: PaintEnv,
  glyphs: GlyphState,
  cull: Bounds | null = null,
  /** Quanto è forte lo strato delle voci. */
  strength = 1,
): void {
  for (const item of items) {
    if (cull !== null && !touches(itemBounds(item), cull)) continue;
    switch (item.k) {
      case "g":
        paintGlyphs(ctx, item, env.faceName, glyphs, env.tone ? env.tone.color(item.c, textUse(item.z, item.sb === true || item.w >= BOLD_WEIGHT)) : item.c, strength);
        break;
      case "o":
        paintOutline(ctx, item, env.tone ? env.tone.color(item.c, textUse(item.z, item.sb === true)) : item.c, env.path);
        break;
      case "f": {
        const [x, y, w, h] = item.r;
        ctx.globalAlpha = item.a * strength;
        ctx.fillStyle = env.tone ? env.tone.color(item.c, "fill") : item.c;
        ctx.fillRect(x, y, w, h);
        break;
      }
      case "l": {
        const [x0, y0, x1, y1] = item.p;
        ctx.globalAlpha = item.a * strength;
        ctx.strokeStyle = env.tone ? env.tone.color(item.c, "large") : item.c;
        ctx.lineWidth = item.w;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        break;
      }
      case "i":
        env.ink.paint(ctx, item, env.tone ?? null, strength);
        break;
      case "m":
        paintImage(ctx, item, env, strength);
        break;
      case "t": {
        const font = glyphs.font;
        ctx.save();
        ctx.transform(...item.m);
        paintItems(ctx, item.d, env, glyphs, null, strength);
        ctx.restore();
        glyphs.font = font;
        break;
      }
      case "x": {
        const font = glyphs.font;
        const [x, y, w, h] = item.r;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        paintItems(ctx, item.d, env, glyphs, cull, strength);
        ctx.restore();
        glyphs.font = font;
        break;
      }
    }
  }
}

/**
 * Dipinge la pagina sulla tela, con la trasformazione che la tela ha già.
 * Non pulisce: la tela la pulisce chi la prepara. Con `cull` (in punti della
 * pagina) dipinge solo le voci che lo toccano: un tassello.
 */
export function paintPage(ctx: CanvasRenderingContext2D, page: PageDisplay, env: PaintEnv, cull: Bounds | null = null): void {
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.direction = "ltr";
  ctx.lineCap = "butt";
  ctx.globalCompositeOperation = "source-over";
  // La `font` della tela non si conosce: la prima voce di lettere la scrive.
  const glyphs: GlyphState = { font: "" };
  const strength = LAYER_STRENGTH[env.writing ?? "body"];
  const hf = page.hf ?? 0;
  if (hf > 0) paintItems(ctx, page.d.slice(0, hf), env, glyphs, cull, strength.header);
  paintItems(ctx, hf > 0 ? page.d.slice(hf) : page.d, env, glyphs, cull, strength.body);
  ctx.restore();
}
