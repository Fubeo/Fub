// L'elenco delle funzioni del vassoio (`xlFnPop` di `PLAN-ui/src/xlsx-ops.js`):
// tutte per categoria da «Inserisci funzione», o quelle di una categoria dalle
// sue voci di Formule. Una voce comincia la formula nella cella attiva
// (`writeFormula`), come il menu delle funzioni del nastro: dentro una cella
// già aperta la funzione va al cursore, mentre `formulas.insertFunction` del
// provider apre la cella solo quando non se ne sta scrivendo una.
import { officeList, officeListbox, officePop, officePopOff, type OfficeListEntry, type OfficeListItem } from "../../../kit/office-bar";
import { functionInfos } from "../dialogs/function";
import { readResult } from "../dialogs/result";
import { t as dialogT, type DialogKey } from "../dialogs/strings";
import { functionLabel, functionTexts } from "../funzioni";
import { FUNCTIONS } from "../comandi/tabs/base";
import { editing, toGrid, where, type TrayPop } from "./pop-comune";
import type { TrayContext } from "./sezioni";
import { t } from "./strings";

/** Le categorie nell'ordine della finestra Inserisci funzione (`dialogs/function.ts`). */
const CATEGORY_ORDER: readonly (readonly [string, DialogKey])[] = [
  ["Financial", "grid.dialog.function.financial"],
  ["DateTime", "grid.dialog.function.datetime"],
  ["MathTrig", "grid.dialog.function.mathtrig"],
  ["Statistical", "grid.dialog.function.statistical"],
  ["Lookup", "grid.dialog.function.lookup"],
  ["Database", "grid.dialog.function.database"],
  ["Text", "grid.dialog.function.text"],
  ["Logical", "grid.dialog.function.logical"],
  ["Information", "grid.dialog.function.information"],
  ["Engineering", "grid.dialog.function.engineering"],
  ["Compatibility", "grid.dialog.function.compatibility"],
  ["Web", "grid.dialog.function.web"],
  ["Cube", "grid.dialog.function.cube"],
];

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Le voci dell'elenco: con una categoria le sue funzioni, senza tutte sotto
 * il titoletto della loro. `null` se la lettura non è riuscita.
 */
export async function functionList(ctx: TrayContext, category?: string): Promise<OfficeListEntry[] | null> {
  const [raw, texts] = await Promise.all([
    ctx.engine.query(FUNCTIONS, JSON.stringify(category ? { category } : {})),
    functionTexts(),
  ]);
  const result = readResult(raw);
  if (result === null) return null;
  const infos = functionInfos(result).map((each) => ({ ...each, name: functionLabel(each.name), description: texts.description(each) }));
  const item = (name: string, description: string): OfficeListItem => ({
    html: `<code>${escape(name)}</code>`,
    d: description || undefined,
    run: () => {
      if (!ctx.life.closed) ctx.engine.writeFormula(`${name}(`);
    },
  });
  const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);
  if (category) return [...infos].sort(byName).map((each) => item(each.name, each.description));
  const entries: OfficeListEntry[] = [];
  const known = new Set(CATEGORY_ORDER.map(([id]) => id));
  const groups: (readonly [string, string])[] = [
    ...CATEGORY_ORDER.map(([id, key]) => [id, dialogT(key)] as const),
    // Una categoria che la finestra non conosce resta in fondo, col suo nome.
    ...[...new Set(infos.map((each) => each.category))].filter((id) => !known.has(id)).map((id) => [id, id] as const),
  ];
  for (const [id, label] of groups) {
    const mine = infos.filter((each) => each.category === id).sort(byName);
    if (mine.length === 0) continue;
    entries.push({ h: label }, ...mine.map((each) => item(each.name, each.description)));
  }
  return entries;
}

/**
 * L'elenco come `officeList`, ma senza prendere il fuoco: mentre si scrive una
 * cella il fuoco resta all'editor, che a fuoco perso conferma la cella. Il
 * clic non lo sposta (come i pulsanti della barra della formula).
 */
function quietList(ctx: TrayContext, anchor: HTMLElement, items: readonly OfficeListEntry[], label: string, back: () => void): HTMLElement | null {
  return officePop(
    anchor,
    (el) => {
      const doc = el.ownerDocument;
      el.classList.add("of-list");
      el.style.width = "348px";
      const list = officeListbox(el, label);
      el.addEventListener("mousedown", (e) => e.preventDefault());
      items.forEach((it) => {
        if (it === "-") {
          list.append(doc.createElement("hr"));
          return;
        }
        if ("h" in it) {
          const h = doc.createElement("div");
          h.className = "of-lh";
          h.textContent = it.h;
          list.append(h);
          return;
        }
        const b = doc.createElement("button");
        b.type = "button";
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", "false");
        b.className = "of-opt";
        b.tabIndex = -1;
        const ot = doc.createElement("span");
        ot.className = "of-ot";
        if (it.html) ot.innerHTML = it.html;
        else ot.textContent = it.t ?? "";
        b.append(ot);
        if (it.d) {
          const s = doc.createElement("small");
          s.textContent = it.d;
          b.append(s);
        }
        b.addEventListener("click", () => {
          officePopOff();
          it.run?.();
        });
        list.append(b);
      });
    },
    { cls: "xl-fnl", label, focus: false, back, lifetime: ctx.life },
  );
}

/** Il riquadro delle funzioni: `category` per una sola categoria. */
export const functionsPop =
  (category?: string, label?: string): TrayPop =>
  async (ctx, anchor) => {
    const writing = editing(ctx);
    const cell = where(ctx);
    const entries = await functionList(ctx, category);
    if (ctx.life.closed || !anchor.isConnected) return null;
    // Come `commentPop`: intanto si è andati altrove o si è cominciato a
    // scrivere, e il riquadro prenderebbe il fuoco a chi scrive.
    if (where(ctx) !== cell || (!writing && editing(ctx))) return null;
    const title = label ?? t("i-fn");
    const list: readonly OfficeListEntry[] =
      entries === null ? [{ t: t("fn.failed") }] : entries.length === 0 ? [{ t: t("fn.empty") }] : entries;
    const back = toGrid(ctx);
    if (editing(ctx)) return quietList(ctx, anchor, list, title, back);
    return officeList(anchor, list, { label: title, w: 348, cls: "xl-fnl", keep: true, back });
  };
