// Le voci «Immagine» e «Disegno» di Inserisci (T27, `dxInsertImg`, `dxInsertObj` e il menu del disegno di
// `PLAN-ui/src/docx-bar.js`). I file li sceglie e li legge la shell (`../ports.ts`); un'immagine nasce col
// testo che le gira attorno, un disegno del vault nella riga, a 220 punti di larghezza e al più 320 di altezza.
import { officeList, type OfficeListEntry } from "../../../kit/office-bar";
import { notify } from "../../../ui/notify";
import { relativeRef } from "../../../rules/mirrored";
import { BLANK_PNG, browserPng, drawingSize } from "../objects/drawing-svg";
import type { DxPartContext } from "../context";
import type { DocPos, DocSelection } from "../engine/protocol";
import { dataOf, PASTE_PICTURE_MAX } from "../input/clipboard";
import { OBJECT_LEN } from "../object-at";
import type { DocShellPorts } from "../ports";
import { barText as t } from "./strings";
import { placeLost, skipped } from "../engine/client";

/** Il disegno più grande che si legge dal vault. */
export const DRAWING_MAX = 16 * 1024 * 1024;
/** Quanti disegni mostra il menu; gli altri si scelgono in un elenco che si filtra. */
export const DRAWINGS_SHOWN = 8;

export interface MediaDeps {
  /** Il documento si può ancora cambiare. */
  editable(): boolean;
  alive(): boolean;
  back(): void;
  /** Il documento è cambiato: lo stato si rilegge. */
  changed(): void;
}

export interface DocMedia {
  readonly picture: (() => void) | null;
  readonly drawing: ((button: HTMLElement) => void) | null;
}

/** L'oggetto che finisce dove sta il cursore, scelto. */
function objectBefore(end: DocPos): DocSelection {
  return { anchor: { ...end, off: end.off - OBJECT_LEN }, focus: end };
}

/** La misura con cui entra un disegno di `w` per `h`. */
export function drawingBox(size: { readonly w: number; readonly h: number } | null): { w: number; h: number } {
  const ratio = size ? size.h / size.w : 3 / 4;
  const h = Math.max(1, Math.round(220 * ratio));
  return h > 320 ? { w: Math.max(1, Math.round(320 / ratio)), h: 320 } : { w: 220, h };
}

const from = (doc: string, id: string): string => {
  const ref = relativeRef(doc, id);
  return ref.startsWith(".") ? ref : `./${ref}`;
};

export function createMedia(ctx: DxPartContext, ports: DocShellPorts, deps: MediaDeps): DocMedia {
  const { images, drawings } = ports;
  const read = async (id: string, limit: number): Promise<Blob | null> => {
    const doc = ctx.file.id();
    return (await images?.read(from(doc, id), doc, limit)) ?? null;
  };
  const guard = (what: Promise<void>, message: string): void => {
    what.catch((error: unknown) => {
      console.warn("documenti: l'oggetto del vault non è entrato", error);
      if (deps.alive() && !placeLost(error)) notify(message, "guasto");
    }).finally(() => {
      if (deps.alive()) deps.changed();
    });
  };

  const picture = async (): Promise<void> => {
    const id = await images!.pick(ctx.file.id());
    if (!deps.alive()) return;
    deps.back();
    if (id === null || !deps.editable()) return;
    const blob = await read(id, PASTE_PICTURE_MAX);
    if (!deps.alive()) return;
    if (!blob) return void notify(t("img.unreadable"), "guasto");
    const data = await dataOf(blob);
    if (!deps.editable()) return;
    let end: DocPos | null = null;
    const placed = ctx.doc.cmd("insert.picture", { data }).then(({ selection }) => {
      end = selection.focus;
    });
    // Nel corpo il testo le gira attorno; in una cella, in una nota o in una casella sta nella riga, come nel simulatore.
    // In fila subito: un tasto premuto intanto non sta in mezzo.
    const wrapped = ctx.doc.cmd("arrange.wrap", { wrap: "square" }, {
      join: true,
      onlyIf: placed.then(() => true, () => false),
      selection: () => (end?.story === "body" && end.path.length === 1 && end.off >= OBJECT_LEN ? objectBefore(end) : null),
    });
    const [, floating] = await Promise.all([placed, wrapped.then(() => true, (error: unknown) => {
      if (!skipped(error)) throw error;
      return false;
    })]);
    // Nella riga l'immagine va col testo: non si trascina.
    if (deps.alive()) notify(t(floating ? "img.done" : "img.done.line"));
  };

  const put = async (id: string): Promise<void> => {
    const svg = await (await read(id, DRAWING_MAX))?.text();
    if (!deps.alive()) return;
    const size = svg === undefined ? null : drawingSize(svg);
    if (svg === undefined || size === null) return void notify(t("draw.unreadable"), "guasto");
    if (!deps.editable()) return;
    const alt = id.slice(id.lastIndexOf("/") + 1).replace(/\.svg$/i, "");
    // Il PNG, per chi non legge l'SVG, si prepara nella fila dei comandi: un tasto premuto intanto non gli passa avanti.
    const png = browserPng(svg).catch(() => null).then((data) => data ?? BLANK_PNG);
    await ctx.doc.setDrawing(png.then((data) => ({ svg, png: data, ...drawingBox(size), alt })));
  };

  const drawing = async (button: HTMLElement): Promise<void> => {
    const all = await drawings!.list();
    if (!deps.alive()) return;
    const insert = (id: string): void => {
      deps.back();
      guard(put(id), t("draw.failed"));
    };
    const others = async (): Promise<void> => {
      const id = await drawings!.pick();
      if (!deps.alive()) return;
      deps.back();
      if (id !== null) await put(id);
    };
    const entries: OfficeListEntry[] = [
      { h: t(all.length > 0 ? "draw.vault" : "draw.none") },
      ...all.slice(0, DRAWINGS_SHOWN).map((one): OfficeListEntry => ({ t: one.name, run: () => insert(one.id) })),
      ...(all.length > DRAWINGS_SHOWN ? [{ t: t("draw.others"), d: String(all.length - DRAWINGS_SHOWN), run: () => guard(others(), t("draw.failed")) }] : []),
      "-",
      { t: t("draw.new"), d: t("draw.new.d"), run: () => ctx.bus.emit("drawing:new") },
    ];
    officeList(button, entries, { label: t("draw"), back: deps.back });
  };

  return {
    picture: images ? () => guard(picture(), t("img.failed")) : null,
    drawing: images && drawings ? (button) => guard(drawing(button), t("draw.failed")) : null,
  };
}
