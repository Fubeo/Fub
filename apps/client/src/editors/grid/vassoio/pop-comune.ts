// Ciò che i riquadri del vassoio del foglio (`pop-*.ts`) hanno in comune: il
// ritorno del fuoco alla griglia (`xlBack` del simulatore), lo stato di un
// comando letto dal motore, il comando dato come lo dà una voce del vassoio.
import { officePopNow, officePopOff } from "../../../kit/office-bar";
import { t as shellT } from "../../../i18n/strings";
import { perche } from "../motivi";
import { commandUnavailable } from "../palette/commands";
import type { TrayContext } from "./sezioni";

/**
 * Un riquadro del vassoio: lo apre sotto `anchor` e restituisce il suo
 * elemento, o `null` se non si apre. Chi legge prima dal motore lo apre
 * quando la risposta arriva.
 */
export type TrayPop = (ctx: TrayContext, anchor: HTMLElement) => HTMLElement | null | Promise<HTMLElement | null>;

/** Dove si lavora: il foglio e la cella attiva. */
export const where = (ctx: TrayContext): string => {
  // Come nel motore: senza una cella attiva sua, è quella da cui la
  // selezione è partita, non quella a cui è arrivata.
  const { focus, anchor, active } = ctx.engine.selection();
  const { row, column } = active ?? anchor ?? focus;
  return `${ctx.engine.activeSheetId?.() ?? ""}!${row},${column}`;
};

/** Il riquadro aperto da ogni vassoio, con la cella di quando si è aperto. */
const watched = new WeakMap<TrayContext, { readonly el: HTMLElement; readonly at: string }>();

/** Apre un riquadro, da una voce della barra o del menu, anche dopo una lettura dal motore. */
export function openTrayPop(ctx: TrayContext, fn: TrayPop, anchor: HTMLElement): void {
  const at = where(ctx);
  void Promise.resolve(fn(ctx, anchor)).then((el) => {
    if (el && !ctx.life.closed) watched.set(ctx, { el, at });
  });
}

/** Il riquadro parla della cella di prima: cambiata la cella, si chiude. */
export function closeStalePop(ctx: TrayContext): void {
  const now = watched.get(ctx);
  if (!now) return;
  const open = officePopNow() === now.el;
  if (open && where(ctx) === now.at) return;
  if (open) officePopOff();
  watched.delete(ctx);
}

/** Il fuoco torna alla griglia; non più dopo la fine del vassoio. */
export const toGrid =
  (ctx: TrayContext) =>
  (): void => {
    if (!ctx.life.closed) ctx.engine.focus();
  };

/** La cartella serve il comando `id` e adesso si può dare. */
export function usable(ctx: TrayContext, id: string): boolean {
  const state = ctx.engine.commands().find((each) => each.id === id);
  return state !== undefined && commandUnavailable(id, state, ctx.engine.writable?.() ?? true) === null;
}

/**
 * Si sta scrivendo una cella. Allora il riquadro non prende il fuoco: lo
 * toglierebbe all'editor della cella, che a fuoco perso la conferma.
 */
export const editing = (ctx: TrayContext): boolean => (ctx.engine.editMode?.() ?? "ready") !== "ready";

/** Dà il comando `id` come una voce del vassoio (`TrayContext.give`). */
export function give(ctx: TrayContext, id: string, params: Readonly<Record<string, unknown>> = {}): void {
  if (!ctx.life.closed) ctx.give(id, JSON.stringify(params));
}

/**
 * Dà il comando `id` e dice com'è andato: `null` se è entrato, se no la
 * ragione. Per ciò che si è scritto in un riquadro, che resta finché il
 * comando non è entrato.
 */
export async function ask(ctx: TrayContext, id: string, params: Readonly<Record<string, unknown>>): Promise<string | null> {
  const run = await ctx.engine.run?.(id, JSON.stringify(params));
  if (run?.ok) return null;
  return (run && perche(run)) ?? shellT("grid.comment.lost");
}

/** Il perché senza il punto finale: la barra lo dice come «Nome: perché.». */
export const bare = (reason: string): string => reason.replace(/[.。]\s*$/, "");

/** Un pulsante del riquadro, col nome per chi legge lo schermo. */
export function button(doc: Document, cls: string, label?: string): HTMLButtonElement {
  const b = doc.createElement("button");
  b.type = "button";
  b.className = cls;
  if (label !== undefined) b.setAttribute("aria-label", label);
  return b;
}

/** Un elemento col suo testo, mai come HTML. */
export function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
