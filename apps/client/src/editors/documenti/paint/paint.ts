// Il pittore di una pagina (piano dell'editor Word, T19): la lista di disegno
// del ponte (`engine/display.ts`) su una tela Canvas2D, una voce dopo l'altra
// nell'ordine della lista, come `dxPaint` del prototipo
// (`PLAN-ui/src/docx-paint.js`). Gli strati (riempimenti, bordi, ciò che sta
// dietro al testo, il testo, gli oggetti, l'inchiostro) li ha già messi in
// fila il motore: qui non si riordina niente.
//
// Le coordinate della lista sono punti della pagina, con la y in giù: chi
// chiama mette nella tela la trasformazione dalla pagina ai pixel (lo zoom,
// la densità dello schermo, il tassello: `tiles.ts`). La carta resta carta in
// ogni luce: i colori sono quelli del file (la notte la decidono i modi).

import type { DisplayImage, DisplayInk, DisplayItem, DisplayRect, PageDisplay } from "../engine/display";
import { boundsOfAll, itemBounds, touches, type Bounds } from "./bounds";
import { paintGlyphs, type FaceName, type GlyphState } from "./glyphs";
import type { ImageState } from "./images";
import { inkJoins, type InkPainter } from "./ink";

export interface PaintEnv {
  /** Il carattere registrato di una faccia del motore (`fonts/faces.ts`). */
  readonly faceName: FaceName;
  /** Lo stato di una parte immagine (`images.ts`). */
  readonly image: (part: string) => ImageState;
  readonly ink: InkPainter;
  /** La scritta della cornice di un'immagine che non si mostra. */
  readonly imageNotShown: string;
}

/** I colori della cornice di un'immagine che non si mostra: carta, sempre. */
const MISSING = { fill: "#f3f3f1", line: "#9a9a96", text: "#5f5f5b" } as const;

/** Dipinge la cornice al posto di un'immagine rotta o non leggibile. */
function paintMissingImage(ctx: CanvasRenderingContext2D, [x, y, w, h]: DisplayRect, label: string): void {
  if (!(w > 0 && h > 0)) return;
  ctx.globalAlpha = 1;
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

function paintImage(ctx: CanvasRenderingContext2D, item: DisplayImage, env: PaintEnv): void {
  const state = env.image(item.m);
  if (state.kind === "pending") return;
  const [x, y, w, h] = item.r;
  if (state.kind === "broken") {
    paintMissingImage(ctx, item.r, env.imageNotShown);
    return;
  }
  if (!(w > 0 && h > 0)) return;
  ctx.globalAlpha = 1;
  ctx.drawImage(state.image, x, y, w, h);
}

/**
 * Fin dove arriva la fila di tratti pieni dello stesso colore che comincia in
 * `from`: si dipingono insieme (`InkPainter.paintRun`).
 */
function inkRunEnd(items: readonly DisplayItem[], from: number): number {
  const first = items[from] as DisplayInk;
  if (!inkJoins(first)) return from + 1;
  let to = from + 1;
  for (; to < items.length; to++) {
    const next = items[to]!;
    if (next.k !== "i" || !inkJoins(next) || next.c !== first.c) break;
  }
  return to;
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
): void {
  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    if (item.k === "i") {
      const to = inkRunEnd(items, index);
      const run = items.slice(index, to) as DisplayInk[];
      index = to - 1;
      // La fila si dipinge intera in ogni tassello che tocca: il suo tracciato
      // è uno, ricordato, e la tela lascia da sé ciò che cade fuori.
      if (cull === null || touches(boundsOfAll(run), cull)) env.ink.paintRun(ctx, run);
      continue;
    }
    if (cull !== null && !touches(itemBounds(item), cull)) continue;
    switch (item.k) {
      case "g":
        paintGlyphs(ctx, item, env.faceName, glyphs);
        break;
      case "f": {
        const [x, y, w, h] = item.r;
        ctx.globalAlpha = item.a;
        ctx.fillStyle = item.c;
        ctx.fillRect(x, y, w, h);
        break;
      }
      case "l": {
        const [x0, y0, x1, y1] = item.p;
        ctx.globalAlpha = item.a;
        ctx.strokeStyle = item.c;
        ctx.lineWidth = item.w;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        break;
      }
      case "m":
        paintImage(ctx, item, env);
        break;
      case "t": {
        const font = glyphs.font;
        ctx.save();
        ctx.transform(...item.m);
        paintItems(ctx, item.d, env, glyphs);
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
        paintItems(ctx, item.d, env, glyphs, cull);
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
  paintItems(ctx, page.d, env, { font: "" }, cull);
  ctx.restore();
}
