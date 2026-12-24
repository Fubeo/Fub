// Il callout (D1). La testata `[!tipo]±titolo` la leggono una volta sola la
// Lettura (`render.ts`) e la Live: qui c'è la sua espressione. In Live, col
// cursore dentro, il callout resta lo stesso riquadro: le righe hanno la sua
// carta e il suo filo, l'icona del tipo sta dov'era ed è il pulsante che apre
// i tipi, `+`/`-` sono la freccia della ripiegatura. Con `elemento` `> [!tip]`
// torna a vista col cursore sulla riga del titolo.
import type { EditorState, Extension, StateCommand, TransactionSpec } from "@codemirror/state";
import { EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import { createList, openPopover, type PopoverHandle } from "../../../../kit";
import { openLifetime } from "../../../../ui/lifetime";
import { t } from "../../../../i18n/strings";
import { liveStrings } from "./strings";
import { calloutHead } from "./callout-head";
import { listItem } from "../../../../rules/syntax";
import { withLineBreaks } from "../../line-breaks";

/// Il nome di un tipo come si legge, nella lingua dell'interfaccia (#136): il
/// file tiene la parola di Obsidian (`[!tip]`), la pastiglia dice «Consiglio».
/// Un tipo che il catalogo non conosce si legge com'è, con la maiuscola.
export function calloutName(type: string): string {
  const key = `slash.callout.${type.toLowerCase()}`;
  const said = t(key as Parameters<typeof t>[0]);
  if (said !== key) return said;
  return type ? type[0]!.toUpperCase() + type.slice(1) : type;
}

/// I tipi che si scelgono dalla pastiglia e dalla barra, nell'ordine del
/// prototipo; il tipo che il riquadro ha già, se è un altro, resta in cima
/// perché si veda quale è. Gli altri tipi di Obsidian si scrivono a mano.
export const CALLOUT_CHOICES = ["tip", "note", "warning", "question", "success"] as const;

export function calloutChoices(current: string): string[] {
  const now = current.toLowerCase();
  return (CALLOUT_CHOICES as readonly string[]).includes(now) || !now ? [...CALLOUT_CHOICES] : [now, ...CALLOUT_CHOICES];
}

const ATTR_TYPE = "data-fub-callout";

/// L'icona del tipo, in testa alla prima riga e fuori dal testo: il pulsante
/// che apre i tipi (il disegno è della pelle, lo stesso del riquadro a
/// riposo); con la ripiegatura, la freccia davanti al titolo.
export class CalloutTypeWidget extends WidgetType {
  constructor(readonly type: string, readonly fold: "+" | "-" | null, readonly still = false) { super(); }
  eq(other: CalloutTypeWidget): boolean { return other.type === this.type && other.fold === this.fold && other.still === this.still; }
  toDOM(): HTMLElement {
    const holder = document.createElement("span");
    holder.className = "cm-fub-callout-head";
    // Fuori dal riquadro è un'immagine: a riposo il foglio non ha pulsanti.
    if (this.still) {
      const image = document.createElement("span");
      image.className = "cm-fub-callout-type";
      image.setAttribute("aria-hidden", "true");
      holder.append(image);
      return holder;
    }
    const icon = document.createElement("button");
    icon.type = "button";
    icon.className = "cm-fub-callout-type";
    icon.setAttribute(ATTR_TYPE, this.type);
    icon.setAttribute("aria-haspopup", "menu");
    icon.setAttribute("aria-label", liveStrings.t("live.callout.type", { type: calloutName(this.type) }));
    icon.title = icon.getAttribute("aria-label")!;
    holder.append(icon);
    if (this.fold) {
      const arrow = document.createElement("button");
      arrow.type = "button";
      arrow.className = "cm-fub-callout-fold";
      arrow.setAttribute("aria-expanded", String(this.fold === "+"));
      arrow.setAttribute("aria-label", liveStrings.t(this.fold === "+" ? "live.callout.fold.open" : "live.callout.fold.closed"));
      arrow.textContent = this.fold === "+" ? "▾" : "▸";
      holder.append(arrow);
    }
    return holder;
  }
  // I tasti restano ai pulsanti, che con Invio e Spazio fanno il loro clic.
  ignoreEvent(event: Event): boolean { return event instanceof KeyboardEvent; }
}

/// Al posto di `[!tipo]` in un riquadro senza titolo: il nome del tipo, come
/// lo scrive la resa. Le colonne (K3) non sono un tipo da cambiare: il loro
/// nome soltanto, come l'etichetta di ogni colonna.
export class CalloutNameWidget extends WidgetType {
  constructor(readonly type: string) { super(); }
  eq(other: CalloutNameWidget): boolean { return other.type === this.type; }
  toDOM(): HTMLElement {
    const name = document.createElement("span");
    const columns = this.type === "columns";
    name.className = columns ? "cm-fub-column-label" : "cm-fub-callout-title";
    name.textContent = columns ? liveStrings.t("live.columns") : this.type.charAt(0).toUpperCase() + this.type.slice(1);
    return name;
  }
  ignoreEvent(): boolean { return false; }
}

/// La testata del callout che sta sulla riga di `pos`, in posizioni del documento.
function headAt(state: EditorState, pos: number) {
  const line = state.doc.lineAt(pos);
  const head = calloutHead(line.text);
  return head ? { line, head } : null;
}

/// Il tipo nuovo: si riscrivono soltanto i byte fra `[!` e `]`.
export function setCalloutType(state: EditorState, pos: number, type: string) {
  const found = headAt(state, pos);
  if (!found) return null;
  const { line, head } = found;
  return { changes: { from: line.from + head.typeText.from, to: line.from + head.typeText.to, insert: type }, userEvent: "input" } as const;
}

/// La ripiegatura nuova: `+` aperto, `-` chiuso.
export function toggleCalloutFold(state: EditorState, pos: number) {
  const found = headAt(state, pos);
  if (!found?.head.fold) return null;
  const at = found.line.from + found.head.mark.to - 1;
  return { changes: { from: at, to: at + 1, insert: found.head.fold === "+" ? "-" : "+" }, userEvent: "input" } as const;
}

// ── Le colonne con le schede (T42) ─────────────────────────────────────────
// Le schede affiancate sono le colonne di K3 (`blocks/columns.ts` le fa, col
// menu del blocco e con «Accanto»). Qui c'è soltanto ciò che serve quando una
// scheda dentro una colonna se ne va: la sua colonna sparisce, e con una
// colonna sola rimasta il riquadro torna il suo contenuto.

const COLUMNS_LINE = /^>[ \t]?\[!columns\][ \t]*$/i;
const COLUMN_LINE = /^>[ \t]?>[ \t]?\[!column\][ \t]*$/i;
/// Il prefisso di una riga dentro una colonna: `> > ` (o `> >` vuota).
const COLUMN_PREFIX = /^>[ \t]?>[ \t]?/;
/// Una riga del riquadro senza niente: stacca un pezzo dal dopo.
const BARE_QUOTE = /^>[ \t]*$/;

interface Column {
  readonly from: number;
  /// La fine dell'ultima riga del suo testo (della testata, se non ne ha).
  to: number;
  /// Le sue righe, testata compresa: quelle in mezzo che non hanno il
  /// prefisso di una colonna sono del riquadro.
  readonly lines: { readonly from: number; readonly to: number; readonly text: string }[];
}

/// Le colonne del `[!columns]` che contiene `pos`, e dove sta il riquadro: un
/// altro `[!columns]` attaccato sotto non è suo. `null` fuori da un
/// `[!columns]`.
export function columnsAround(state: EditorState, pos: number): { from: number; to: number; columns: Column[] } | null {
  const doc = state.doc;
  let head = doc.lineAt(pos);
  while (!COLUMNS_LINE.test(head.text)) {
    if (head.number === 1 || !head.text.startsWith(">")) return null;
    head = doc.line(head.number - 1);
  }
  let last = head;
  const columns: Column[] = [];
  while (last.number < doc.lines) {
    const line = doc.line(last.number + 1);
    if (!line.text.startsWith(">") || COLUMNS_LINE.test(line.text)) break;
    last = line;
    if (COLUMN_LINE.test(line.text)) columns.push({ from: line.from, to: line.to, lines: [line] });
    // `>` da sola stacca una colonna dalla dopo: non è del suo testo.
    else if (columns.length && COLUMN_PREFIX.test(line.text)) {
      const current = columns[columns.length - 1]!;
      current.lines.push(line);
      current.to = line.to;
    }
  }
  return pos > last.to ? null : { from: head.from, to: last.to, columns };
}

/// Toglie la colonna che contiene `pos`: se ne vanno soltanto le sue righe e
/// una `>` che la staccava dalle vicine, il resto non si tocca. Se nel riquadro
/// resta una colonna e nient'altro, il riquadro diventa il suo testo; se non
/// resta niente, se ne va. Un passo d'annullamento; `null` fuori da una colonna.
export function removeColumnAt(state: EditorState, pos: number): TransactionSpec | null {
  const found = columnsAround(state, pos);
  const gone = found?.columns.find((column) => pos >= column.from && pos <= column.to);
  if (!found || !gone) return null;
  const spec = { userEvent: "delete.block", scrollIntoView: true } as const;
  const doc = state.doc;
  const rest = found.columns.filter((column) => column !== gone);
  const owned = new Set(found.columns.flatMap((column) => column.lines.map((line) => line.from)));
  let others = false;
  for (let line = doc.lineAt(found.from); line.to < found.to;) {
    line = doc.line(line.number + 1);
    if (!owned.has(line.from) && !BARE_QUOTE.test(line.text)) others = true;
  }
  if (rest.length <= 1 && !others) {
    const lines = rest[0]?.lines.slice(1).map((line) => line.text.replace(COLUMN_PREFIX, "")) ?? [];
    return { ...spec, changes: { from: found.from, to: found.to, insert: withLineBreaks(state, lines.join("\n")) }, selection: { anchor: found.from } };
  }
  // Ogni riga se ne va con l'a capo che la precede: la testata del riquadro
  // sta sempre sopra.
  const cut = gone.lines.map((line) => ({ from: line.from - 1, to: line.to }));
  const before = doc.lineAt(gone.from - 1);
  const after = gone.to < found.to ? doc.lineAt(gone.to + 1) : null;
  if (before.from > found.from && BARE_QUOTE.test(before.text)) cut.unshift({ from: before.from - 1, to: before.to });
  else if (after && BARE_QUOTE.test(after.text)) cut.push({ from: after.from - 1, to: after.to });
  return { ...spec, changes: cut, selection: { anchor: found.from } };
}

/// Tab e Maiusc+Tab in una colonna (UX-611): il cursore va in fondo al testo
/// della colonna dopo (`dir` 1) o di quella prima (`dir` -1), per continuare
/// a scrivere lì. Su una voce d'elenco il Tab resta dell'elenco, che la
/// rientra; oltre l'ultima colonna (o prima della prima), con una selezione
/// su più righe o con più cursori, `false`: il tasto fa quello che fa fuori
/// dalle colonne. Una colonna senza righe di testo ne riceve una, `> > `.
export function moveToColumn(dir: 1 | -1): StateCommand {
  return ({ state, dispatch }) => {
    if (state.selection.ranges.length !== 1) return false;
    const { from, to, head } = state.selection.main;
    if (state.doc.lineAt(from).number !== state.doc.lineAt(to).number) return false;
    const item = listItem(state.doc.lineAt(head).text);
    if (item && item.kind !== "quote") return false;
    const found = columnsAround(state, head);
    if (!found || found.columns.length === 0) return false;
    let current = -1;
    found.columns.forEach((column, index) => {
      if (column.from <= head) current = index;
    });
    // Sulla riga `>` che stacca una colonna dalla dopo si è ancora «dopo» la
    // colonna sopra: Maiusc+Tab torna a quella, non alla precedente.
    const inside = current >= 0 && head <= found.columns[current]!.to;
    const goal = dir === 1 ? current + 1 : inside ? current - 1 : current;
    const column = found.columns[goal];
    if (!column) return false;
    const empty = state.doc.lineAt(column.to).from === column.from;
    if (empty && !state.readOnly) {
      const insert = "\n> > ";
      dispatch(state.update({ changes: { from: column.to, insert: withLineBreaks(state, insert) }, selection: { anchor: column.to + insert.length }, scrollIntoView: true, userEvent: "input" }));
    } else {
      dispatch(state.update({ selection: { anchor: column.to }, scrollIntoView: true, userEvent: "select" }));
    }
    return true;
  };
}

/// I gesti della testata: il menu dei tipi e la freccia.
export function calloutGestures(): Extension {
  return ViewPlugin.fromClass(
    class {
      menu: PopoverHandle | null = null;
      readonly life = openLifetime();
      constructor(readonly view: EditorView) {}
      open(button: HTMLElement): void {
        this.menu?.close();
        const view = this.view;
        const at = view.posAtDOM(button);
        const current = (button.getAttribute(ATTR_TYPE) ?? "").toLowerCase();
        const choices = calloutChoices(current);
        const list = document.createElement("div");
        list.className = "cm-fub-callout-menu";
        list.setAttribute("aria-label", liveStrings.t("live.callout.types"));
        const life = openLifetime();
        const handle = createList<string>({
          container: list,
          role: "menu",
          items: choices,
          key: (type) => type,
          render: (type, row) => {
            row.textContent = calloutName(type);
            row.setAttribute("role", "menuitemradio");
            row.setAttribute("aria-checked", String(type === current));
          },
          onActivate: (type) => {
            popover.close();
            const spec = setCalloutType(view.state, at, type);
            if (spec && !view.state.readOnly) view.dispatch(spec);
            view.focus();
          },
          focus: "roving",
          lifetime: life,
        });
        if (choices.includes(current)) handle.setActive(current);
        const popover = openPopover({
          anchor: button,
          content: list,
          role: "presentation",
          className: "cm-fub-callout-popover",
          lifetime: this.life,
          onClose: () => {
            life.close();
            if (this.menu === popover) this.menu = null;
            button.setAttribute("aria-expanded", "false");
          },
        });
        button.setAttribute("aria-expanded", "true");
        this.menu = popover;
      }
      destroy(): void { this.life.close(); }
    },
    {
      eventHandlers: {
        mousedown(event) {
          if ((event.target as Element | null)?.closest?.("button.cm-fub-callout-type, .cm-fub-callout-fold")) event.preventDefault();
        },
        click(event, view) {
          const target = event.target as Element | null;
          const pill = target?.closest?.<HTMLElement>("button.cm-fub-callout-type");
          if (pill) {
            event.preventDefault();
            this.open(pill);
            return true;
          }
          const fold = target?.closest?.<HTMLElement>(".cm-fub-callout-fold");
          if (!fold) return false;
          event.preventDefault();
          const spec = view.state.readOnly ? null : toggleCalloutFold(view.state, view.posAtDOM(fold));
          if (spec) view.dispatch(spec);
          return true;
        },
      },
    },
  );
}
