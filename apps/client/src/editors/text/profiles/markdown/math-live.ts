// Le formule della Live (C6, T60). Con `mai` una formula resta resa anche col
// cursore accanto, e di serie si modifica toccandola (E27): un clic, o → e ←
// che ci entrano, aprono sotto la formula in riga un riquadro di 392 px con la
// formula grande e il cursore dentro, e mentre si scrive cambia anche quella
// nella frase; un blocco `$$` toccato si modifica sul posto, col bordo
// d'accento. Il LaTeX non si vede (`math/`). Sotto la formula, in riga e a
// blocco, la tavolozza dei simboli (`math/palette.ts`, T62).
//
// Con «Mostra il LaTeX» (`editor.math.source`, T63) lo stesso riquadro ha
// sotto la formula il campo del suo LaTeX, con gli aiuti scelti
// (`editor.math.help`); i tre puntini del riquadro cambiano le due preferenze
// e le scrivono nelle Impostazioni. Coi tasti di Vim resta il comportamento di
// prima: il riquadro col TeX e l'anteprima, il blocco `$$` che torna sorgente
// con la resa sotto. Con `elemento` la sorgente si vede col cursore dentro e
// l'anteprima sta in un riquadro sopra la riga, senza prendere il fuoco. Lo
// stesso campo visuale si apre lo stesso, chiesto (`math-open.ts`): «Modifica»
// sulla resa, il tasto destro, il comando, le voci «Formula».
//
// «Posto» nei tre puntini e il tasto destro (T65) passano una formula da riga
// a blocco e indietro (`math/place.ts`), e la riaprono nel posto nuovo.
import { syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, type Extension, Facet, Prec, type StateCommand, StateField, type Transaction } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { errorText } from "../../../../host/errors";
import { writeClipboardText } from "../../../../platform/clipboard";
import { api } from "../../../../host/ipc";
import { openPopover, type PopoverHandle, type PopoverMotion, textField, type VirtualAnchor } from "../../../../kit";
import { openLifetime, type Lifetime, type Teardown } from "../../../../ui/lifetime";
import { ariaBinding, displayBinding } from "../../../../ui/commands";
import { iconEl } from "../../../../ui/icons";
import { notify } from "../../../../ui/notify";
import { liveReveal, MATH_HELP_SETTING, MATH_SOURCE_SETTING, mathDollar, mathHelp, mathSource } from "../../live-reveal";
import { keepButtonKeys } from "./button-keys";
import { lazyPart } from "../../../../ui/lazy-part";
import { mountMathBlocks } from "./math";
import { FieldSpan } from "./math/field-span";
import type { LeaveReason, MathEditor, MathEditorOptions, MathPreferences, MathStart } from "./math/editor";
import { unwrapFormula } from "./math/paste";
import { toBlock, toInline } from "./math/place";
import { writtenTex } from "./math/written-tex";
import { textApartFromMath } from "./math-apart";
import {
  blockFormulaOpen, blockTexRange, EDIT_FORMULA_CHORD, mathOpenable, mathTouchable, openableFormula, openFormula,
  openFormulaField, requestFormula, setOpenFormula,
} from "./math-open";
import { formulaAt } from "./menu";
import { revealHeld } from "./reveal-hold";
import { liveStrings } from "./strings";

export { blockTexRange, EDIT_FORMULA_CHORD, mathTouchable } from "./math-open";

/// Il riquadro che modifica una formula, con la tavolozza: arriva con un
/// `import()` (`math-editing.ts`), fuori dal ponte dei documenti. La Live lo
/// chiede a thread libero appena monta, e al passaggio del puntatore su una
/// formula; un gesto che arriva prima aspetta il modulo e non si perde.
export const mathEditing = lazyPart(() => import("./math-editing"));

/// Il riquadro della formula entra come `.pop.in` del prototipo (`popin`,
/// righe 470-471: 140 ms, da 4 px sopra e al 98% dall'angolo in alto a
/// sinistra, `.pop` riga 469) e se ne va di colpo (`closePop`, riga 2579).
const MATH_POPOVER_MOTION: PopoverMotion = { from: { opacity: 0, y: -4, scale: 0.98 }, duration: 140, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", instantExit: true, origin: "corner" };
type MathEditing = typeof import("./math-editing");

/// Una formula in riga come la mostra la Live: dove sta, quanto sono lunghi i
/// suoi dollari, e il TeX.
export interface LiveFormula {
  readonly from: number;
  readonly to: number;
  readonly tex: string;
}

/// Chi sa dove sono le formule della vista (il plugin della Live).
export type FormulaLookup = (view: EditorView, pos: number, side: -1 | 0 | 1) => LiveFormula | null;

/// La lunghezza dei dollari d'apertura di una formula.
export function dollarsOf(state: EditorState, formula: LiveFormula): number {
  return state.doc.sliceString(formula.from, formula.from + 2) === "$$" && state.doc.sliceString(formula.to - 2, formula.to) === "$$"
    && formula.to - formula.from >= 4 ? 2 : 1;
}

/// Il TeX di un blocco `$$`, senza dollari e senza `^id`.
export function blockTex(source: string): string {
  const trimmed = source.trim().replace(/\s+\^[\w-]+$/, "");
  return trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length >= 4 ? trimmed.slice(2, -2).trim() : trimmed;
}

/// Il blocco `$$` che si sta scrivendo a mano nella nota, dall'inizio della
/// sua riga: finché il cursore ci resta dentro si scrive come testo, con la
/// chiusura `$$` e tutto, invece di passare a metà parola alla formula da
/// toccare, che prenderebbe i tasti come scrittura di formule (IMP-719). Il
/// blocco si disegna quando il cursore ne esce.
const typedBlock = StateField.define<number | null>({
  create: () => null,
  update(value, transaction) {
    const { state } = transaction;
    let at = value;
    if (at !== null && transaction.docChanged) at = transaction.changes.mapPos(at, 1);
    if (transaction.docChanged && transaction.isUserEvent("input.type")) {
      let dollar = false;
      transaction.changes.iterChanges((_fa, _ta, _fb, _tb, inserted) => {
        if (inserted.toString().includes("$")) dollar = true;
      });
      const line = state.doc.lineAt(state.selection.main.head);
      if (dollar && /^[ \t]*\$\$/.test(line.text)) at ??= line.from;
    }
    if (at === null) return null;
    const { head } = state.selection.main;
    if (state.selection.ranges.length > 1 || head < at) return null;
    const range = blockTexRange(state, at);
    const close = range ? state.doc.sliceString(range.to).indexOf("$$") : -1;
    const end = range && close >= 0 ? range.to + close + 2 : state.doc.lineAt(at).to;
    return head <= end ? at : null;
  },
});

/// Il blocco `$$` che comincia in `from` si sta scrivendo a mano: resta testo.
export function typingMathBlock(state: EditorState, from: number): boolean {
  const at = state.field(typedBlock, false);
  return at !== undefined && at !== null && state.doc.lineAt(from).from === at;
}

/// Annulla e Ripeti di questa vista: la formula torna quella di un altro
/// momento perché lo si è chiesto, e non c'è niente da dire.
const byHistory = (transaction: Transaction): boolean => transaction.isUserEvent("undo") || transaction.isUserEvent("redo");

/// La formula del campo è cambiata, o è stata tolta, da un altro riquadro o dal
/// disco: nella nota resta quella di là, e il TeX che si stava scrivendo si può
/// copiare. Senza niente di scritto non c'è niente da dire.
function tellLost(tex: string): void {
  const typed = tex.trim();
  if (!typed) return;
  queueMicrotask(() => notify(liveStrings.t("live.math.lost"), "info", {
    label: liveStrings.t("live.math.lost_copy"),
    hint: liveStrings.t("live.math.lost_hint"),
    run: () => writeClipboardText(typed),
  }));
}

/// Il segno della formula in riga che si sta modificando, nella frase.
const EDITING_CLASS = "cm-fub-math-on";

/// Chi trova le formule in riga: lo dà la Live.
const formulaLookup = Facet.define<FormulaLookup, FormulaLookup | null>({
  combine: (values) => values[0] ?? null,
});

/// Dove sta «Modifica» del blocco che comincia in `from`
/// (`MathBlockLiveWidget`); `null` dove il campo visuale non si apre.
export function blockEditPlace(state: EditorState, from: number): "line" | "corner" | null {
  const range = mathOpenable(state) ? blockTexRange(state, from) : null;
  return range && (/^\s*?\n/.test(state.doc.sliceString(range.to, range.to + 200)) ? "line" : "corner");
}

/// Un blocco `$$` toccato si modifica sul posto, senza il suo LaTeX: con `mai`
/// sempre (T60), altrimenti quando lo si è chiesto. Mentre lo si scrive a mano
/// è testo.
export function mathEditedInPlace(state: EditorState, from: number): boolean {
  if (!mathOpenable(state) || !(blockFormulaOpen(state, from) || (mathTouchable(state) && !typingMathBlock(state, from)))) return false;
  return blockTexRange(state, from) !== null;
}

/// Le due preferenze delle formule nella vista.
function preferencesOf(state: EditorState): MathPreferences {
  return { source: state.facet(mathSource), help: state.facet(mathHelp) };
}

function inTableRow(state: EditorState, pos: number): boolean {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "Table" || node.name === "TableRow" || node.name === "TableCell") return true;
  }
  return /^\s*\|/.test(state.doc.lineAt(pos).text);
}

function preview(tex: string, display: boolean): { element: HTMLElement; teardown: Teardown } {
  const holder = document.createElement(display ? "div" : "span");
  holder.className = "cm-fub-math-preview";
  const formula = document.createElement(display ? "div" : "span");
  formula.className = display ? "math-block" : "math-inline";
  formula.dataset.tex = tex;
  formula.textContent = tex;
  holder.append(formula);
  return { element: holder, teardown: mountMathBlocks(holder) };
}

/// L'anteprima di un riquadro: si rifà a ogni TeX nuovo, e chiude la vecchia.
class Preview {
  readonly element = document.createElement("div");
  private teardown: Teardown | null = null;
  private tex: string | null = null;
  constructor(life: Lifetime) {
    this.element.className = "cm-fub-math-popover-preview";
    life.add(() => this.teardown?.());
  }
  show(tex: string): void {
    if (tex === this.tex) return;
    this.tex = tex;
    this.teardown?.();
    const made = preview(tex, false);
    this.teardown = made.teardown;
    this.element.replaceChildren(made.element);
  }
}

/// «Modifica» sulla resa di una formula col LaTeX a vista: apre il campo
/// visuale. Il fuoco resta nella nota finché il campo non lo prende, così la
/// pressione non chiude niente e non sposta la riga.
function editButton(life: Lifetime, open: () => void, back: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cm-fub-math-edit";
  const pen = iconEl("pen");
  if (pen) button.append(pen);
  button.append(liveStrings.t("live.math.edit_button"));
  button.setAttribute("aria-label", liveStrings.t("live.math.menu.edit"));
  button.title = `${liveStrings.t("live.math.menu.edit")} (${displayBinding(EDIT_FORMULA_CHORD)})`;
  const keys = ariaBinding(EDIT_FORMULA_CHORD);
  if (keys) button.setAttribute("aria-keyshortcuts", keys);
  life.listen(button, "mousedown", (event) => event.preventDefault());
  life.listen(button, "click", open);
  life.listen(button, "keydown", (event) => {
    // Esc torna al testo, senza portare via niente.
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    back();
  });
  keepButtonKeys(button, life);
  return button;
}

// ── Il riquadro col TeX, con «Mostra il LaTeX» ───────────────────────────────

function editSource(view: EditorView, formula: LiveFormula, anchor: Element, owner: Lifetime): InlineSession {
  const life = openLifetime();
  const place = new FieldSpan(formula.from, formula.to, formula.tex, dollarsOf(view.state, formula));
  const content = document.createElement("div");
  content.className = "cm-fub-math-popover";
  const shown = new Preview(life);
  const leave = () => {
    popover.close();
    const at = Math.min(place.to, view.state.doc.length);
    view.dispatch({ selection: { anchor: at }, scrollIntoView: true, userEvent: "select" });
    view.focus();
  };
  const field = textField({
    label: liveStrings.t("live.math.source"),
    labelHidden: true,
    value: formula.tex,
    onInput: (tex) => {
      if (view.state.readOnly) return;
      // Uno spazio prima del dollaro di chiusura farebbe del TeX testo (`$x $`).
      const spec = place.write(writtenTex(tex));
      if (spec) view.dispatch(spec);
      shown.show(tex);
    },
    onSubmit: leave,
    lifetime: life,
  });
  field.input.classList.add("cm-fub-math-field");
  field.input.spellcheck = false;
  // Una formula incollata coi suoi delimitatori entra senza (T65).
  life.listen(field.input, "paste", (event) => {
    const unwrapped = unwrapFormula(event.clipboardData?.getData("text/plain") ?? "");
    if (!unwrapped || field.input.readOnly) return;
    event.preventDefault();
    const input = field.input;
    input.setRangeText(unwrapped.tex, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  if (view.state.readOnly) field.input.readOnly = true;
  shown.show(formula.tex);
  content.append(field.element, shown.element);
  const popover = openPopover({
    anchor,
    content,
    label: liveStrings.t("live.math.title"),
    className: "cm-fub-math-popover-surface",
    lifetime: owner,
    onClose: (reason) => {
      life.close();
      if (reason === "escape") {
        const at = Math.min(place.to, view.state.doc.length);
        view.dispatch({ selection: { anchor: at }, userEvent: "select" });
        view.focus();
      }
    },
  });
  field.input.focus();
  field.input.select();
  return { popover, mark() {}, follow: (transaction) => followOrClose(view, popover, place, transaction, () => field.input.value === formula.tex ? "" : field.input.value, owner) };
}

/// Il campo segue la nota; se la formula non è più la sua si chiude, e il fuoco
/// torna al testo.
function followOrClose(view: EditorView, popover: PopoverHandle, place: FieldSpan, transaction: Transaction, typed: () => string, owner: Lifetime): void {
  if (popover.closed || place.follow(transaction)) return;
  place.lose();
  if (!byHistory(transaction)) tellLost(typed());
  const focused = popover.element.contains(view.dom.ownerDocument.activeElement);
  popover.close();
  if (focused) queueMicrotask(() => {
    if (owner.closed) return;
    // Chi sta ancora battendo non deve finire nel TeX di un altro: il cursore va
    // dopo la formula, come a ogni chiusura.
    const { head } = view.state.selection.main;
    const formula = formulaAt(view.state, head);
    if (formula && formula.from < head && head < formula.to) view.dispatch({ selection: { anchor: formula.to }, userEvent: "select" });
    view.focus();
  });
}

// ── La formula in riga toccata ───────────────────────────────────────────────

/// Il riquadro aperto su una formula in riga.
interface InlineSession {
  readonly popover: PopoverHandle;
  /// Segue la nota; se la formula non è più la sua si chiude.
  follow(transaction: Transaction): void;
  /// Segna nella frase la formula che si modifica: il suo disegno si rifà a
  /// ogni TeX nuovo, e il segno con lui.
  mark(): void;
}

/// `quiet`: la formula nata dal dollaro scritto (`editor.math.dollar`), come
/// la regola del prototipo: senza tavolozza, e chiusa vuota il dollaro torna
/// testo, perché chi l'ha scritto voleva forse soltanto un dollaro.
function editInline(parts: MathEditing, view: EditorView, plugin: MathPlugin, formula: LiveFormula, start: MathStart, owner: Lifetime, quiet = false): InlineSession {
  const life = openLifetime();
  const dollars = dollarsOf(view.state, formula);
  // Dove sta la formula nella nota. Vuota non c'è, e una nuova comincia così.
  const place = new FieldSpan(formula.from, formula.to, formula.tex, dollars);
  const anchor: VirtualAnchor = {
    getBoundingClientRect() {
      const a = view.coordsAtPos(place.from, 1);
      const b = place.empty ? a : view.coordsAtPos(place.to, -1) ?? a;
      if (!a || !b) return { left: 0, top: 0, width: 0, height: 0 };
      const left = Math.min(a.left, b.left);
      const top = Math.min(a.top, b.top);
      return { left, top, width: Math.max(a.right, b.right) - left, height: Math.max(a.bottom, b.bottom) - top };
    },
  };
  const write = (tex: string) => {
    if (view.state.readOnly) return;
    // Uno spazio prima del dollaro di chiusura farebbe del TeX testo (`$x $`).
    const spec = place.write(writtenTex(tex));
    if (!spec) return;
    view.dispatch(spec);
    popover.reposition();
  };
  const leave = (reason: LeaveReason) => {
    popover.close();
    const at = Math.min(reason === "before" ? place.from : place.to, view.state.doc.length);
    view.dispatch({ selection: { anchor: at }, effects: setOpenFormula.of(null), scrollIntoView: true, userEvent: "select" });
    view.focus();
  };
  const editor = new parts.MathEditor({
    tex: formula.tex,
    display: false,
    start,
    inTable: inTableRow(view.state, formula.from),
    ...plugin.editorOptions(),
    ...(formulaAt(view.state, formula.from)?.plain ? { onPlace: () => void plugin.place(place.from, true) } : {}),
    onChange: write,
    onLeave: leave,
    lifetime: life,
  });
  plugin.adopt(editor, life);
  if (!quiet) parts.attachPalette(editor, life);
  const popover = openPopover({
    anchor,
    content: editor.element,
    label: liveStrings.t("live.math.title"),
    className: "cm-fub-mx-popover",
    align: "center",
    autoFocus: false,
    dismissOnEscape: false,
    motion: MATH_POPOVER_MOTION,
    lifetime: owner,
    onClose: () => {
      life.close();
      marked?.classList.remove(EDITING_CLASS);
      marked = null;
      // Fuori dall'aggiornamento della vista, che può essere quello che chiude.
      if (quiet && place.empty && !place.lost) queueMicrotask(() => {
        const { from } = place;
        if (owner.closed || view.state.readOnly || from > view.state.doc.length) return;
        view.dispatch({ changes: { from, insert: "$" }, selection: { anchor: from + 1 }, userEvent: "input" });
      });
    },
  });
  // La formula nella frase si ridisegna dopo il TeX nuovo, quando KaTeX la
  // disegna: cambia misura dopo il `reposition()` di `write`, senza che
  // niente scorra né che il riquadro cambi misura, e il riquadro centrato su
  // di lei resterebbe spostato di mezza differenza. Il suo disegno lo dice
  // con `markdown-resize` (`math.ts`).
  life.listen(view.contentDOM, "markdown-resize", () => popover.reposition());
  let marked: HTMLElement | null = null;
  const mark = () => {
    if (life.closed) return;
    let found: HTMLElement | null = null;
    if (!place.empty) {
      for (const element of view.contentDOM.querySelectorAll<HTMLElement>(".cm-fub-math")) {
        if (view.posAtDOM(element) === place.from) {
          found = element;
          break;
        }
      }
    }
    if (found === marked) return;
    marked?.classList.remove(EDITING_CLASS);
    found?.classList.add(EDITING_CLASS);
    marked = found;
  };
  mark();
  editor.focus();
  return {
    popover,
    mark,
    follow: (transaction) => followOrClose(view, popover, place, transaction, () => editor.tex === formula.tex ? "" : editor.tex, owner),
  };
}

// ── Il blocco `$$` toccato ───────────────────────────────────────────────────

const blockMounts = new WeakMap<HTMLElement, Teardown>();

/// Un blocco aperto nel campo: il TeX che la nota ha per opera sua, e quello
/// scritto nel campo da quando è aperto (vuoto se non lo si è toccato).
interface BlockField { written: string; typed: () => string }
const blockFields = new WeakMap<HTMLElement, BlockField>();

const texAt = (state: EditorState, from: number): string | null => {
  const range = blockTexRange(state, from);
  return range && state.doc.sliceString(range.from, range.to);
};

/// Sotto il sorgente di un blocco `$$` col cursore dentro, la sua resa;
/// `edit` dove il campo visuale lo sa aprire: allora c'è il pulsante
/// «Modifica», senza un posto suo. Sta in fondo alla riga del `$$` che chiude,
/// di solito vuota (`line`); se la formula è scritta su quella riga, nell'angolo
/// della resa (`corner`).
export class MathBlockLiveWidget extends WidgetType {
  constructor(readonly tex: string, readonly edit: "line" | "corner" | null = null) { super(); }
  get estimatedHeight(): number { return 64; }
  eq(other: MathBlockLiveWidget): boolean { return other.tex === this.tex && other.edit === this.edit; }
  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement("div");
    root.className = "cm-fub-math-live markdown-rendered";
    root.contentEditable = "false";
    root.setAttribute("aria-label", liveStrings.t("live.math.preview"));
    root.setAttribute("role", "group");
    const life = openLifetime();
    const made = preview(this.tex, true);
    life.add(made.teardown);
    root.append(made.element);
    if (this.edit) {
      root.dataset.edit = this.edit;
      // Il widget sta alla fine del blocco: il suo posto lo dice la vista.
      root.prepend(editButton(life, () => void editFormulaAt(view, view.posAtDOM(root)), () => view.focus()));
    }
    blockMounts.set(root, () => life.close());
    return root;
  }
  destroy(root: HTMLElement): void {
    blockMounts.get(root)?.();
    blockMounts.delete(root);
  }
  ignoreEvent(): boolean { return true; }
}

/// Un blocco `$$` col cursore dentro, di serie: la formula si modifica sul
/// posto, col bordo d'accento. `from` è l'inizio della sua riga: lo stesso
/// blocco resta lo stesso riquadro mentre si scrive.
export class MathBlockEditWidget extends WidgetType {
  constructor(readonly from: number, readonly tex: string) { super(); }
  get estimatedHeight(): number { return 96; }
  eq(other: MathBlockEditWidget): boolean { return other.from === this.from && other.tex === this.tex; }
  /// Il riquadro resta finché la nota ha il TeX che ha scritto lui. Un TeX
  /// arrivato da altrove, o con un Annulla, ne apre uno nuovo da quello.
  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const now = texAt(view.state, this.from);
    if (blockFields.get(dom)?.written === now) return true;
    const plugin = view.plugin(mathPlugin);
    if (plugin && dom.contains(dom.ownerDocument.activeElement)) plugin.entryFocus = true;
    return false;
  }
  /// I bordi della formula, non del riquadro: l'aria intorno è padding del
  /// riquadro (CodeMirror la misura), e il velo della selezione di blocchi
  /// copre ciò che si vede. Un filo all'inizio (`pos` 0) o alla fine, come
  /// CodeMirror fa per un widget di blocco.
  coordsAt(dom: HTMLElement, pos: number): { left: number; right: number; top: number; bottom: number } | null {
    const shown = dom.firstElementChild;
    if (!shown) return null;
    const box = shown.getBoundingClientRect();
    const x = pos === 0 ? box.left : box.right;
    return { left: x, right: x, top: box.top, bottom: box.bottom };
  }
  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement("div");
    root.className = "cm-fub-mx-block";
    root.contentEditable = "false";
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", liveStrings.t("live.math.title"));
    const plugin = view.plugin(mathPlugin);
    const life = openLifetime();
    const field: BlockField = { written: texAt(view.state, this.from) ?? this.tex, typed: () => "" };
    blockFields.set(root, field);
    blockMounts.set(root, () => {
      plugin?.blockGone(field.typed());
      life.close();
    });
    if (!plugin) return root;
    // Da dove si entra, e se il fuoco va nella formula: si decide adesso,
    // anche per un riquadro che aspetta il suo codice. Il fuoco va nella
    // formula quando ci arriva dalla nota (un clic, le frecce); una selezione
    // messa da fuori, a nota ferma, non lo ruba.
    const start = plugin.takeEntry(this.from);
    const focus = view.hasFocus || plugin.entryFocus;
    const placeable = formulaAt(view.state, this.from)?.plain === true;
    plugin.entryFocus = false;
    const mount = (parts: MathEditing, tex: string): void => {
      const editor = new parts.MathEditor({
        tex,
        display: true,
        start,
        ...plugin.editorOptions(),
        ...(placeable ? { onPlace: () => void (root.isConnected && plugin.place(view.posAtDOM(root), false)) } : {}),
        onChange: (next) => plugin.writeBlock(root, next),
        onLeave: (reason) => plugin.leaveBlock(root, reason, editor.tex !== tex),
        lifetime: life,
      });
      field.typed = () => (editor.tex === tex ? "" : editor.tex);
      plugin.adopt(editor, life);
      parts.attachPalette(editor, life);
      root.replaceChildren(editor.element);
      if (focus) {
        queueMicrotask(() => {
          if (!life.closed && root.isConnected) editor.focus();
        });
      }
    };
    const parts = mathEditing.current();
    if (parts) {
      mount(parts, this.tex);
      return root;
    }
    // Il codice del riquadro non è ancora arrivato: intanto, al suo posto,
    // la formula resa com'era, e il riquadro appena arriva, col TeX di allora.
    const shown = preview(this.tex, true);
    root.append(shown.element);
    life.add(shown.teardown);
    mathEditing.run((loaded) => {
      shown.teardown();
      mount(loaded, (root.isConnected ? texAt(view.state, view.posAtDOM(root)) : null) ?? this.tex);
    }, () => !life.closed && root.isConnected);
    return root;
  }
  destroy(root: HTMLElement): void {
    blockMounts.get(root)?.();
    blockMounts.delete(root);
  }
  ignoreEvent(): boolean { return true; }
}

// ── Il plugin ────────────────────────────────────────────────────────────────

class MathPlugin {
  readonly life = openLifetime();
  editing: PopoverHandle | null = null;
  inline: InlineSession | null = null;
  hovering: { popover: PopoverHandle; preview: Preview; from: number } | null = null;
  /// Dove è caduto l'ultimo clic su un blocco `$$` reso: il cursore va lì.
  private click: { x: number; y: number; at: number } | null = null;
  /// Il cursore della nota prima di entrare in un blocco: da sopra si entra
  /// all'inizio della formula, da sotto alla fine.
  private lastHead = 0;
  /// Il prossimo blocco aperto prende il fuoco anche se la nota non lo ha.
  entryFocus = false;
  /// L'ultima modifica della nota nell'aggiornamento in corso.
  private lastEdit: Transaction | null = null;
  /// Le formule aperte adesso: cambiano con le preferenze.
  private readonly editors = new Set<MathEditor>();
  /// Le preferenze come le vede la vista (le Impostazioni).
  private preferences: MathPreferences;
  /// L'ultima scrittura dai tre puntini: una risposta vecchia non disfa una
  /// scelta nuova.
  private writes = 0;
  /// Una formula in riga toccata prima che il codice del riquadro arrivasse:
  /// si apre appena arriva, se il cursore non è andato altrove.
  private queued: { from: number; readonly start: MathStart } | null = null;

  constructor(readonly view: EditorView) {
    this.lastHead = view.state.selection.main.head;
    this.preferences = preferencesOf(view.state);
    if (mathTouchable(view.state)) mathEditing.warm();
    // Un Tab che esce dal testo passa prima da «Modifica», se c'è: nell'ordine
    // della pagina sarebbe in fondo. Dopo l'ascoltatore di CodeMirror, che un
    // Tab del testo (il rientro) lo ha già preso, e prima di `tab-exit.ts`.
    this.life.listen(view.contentDOM, "keydown", (event) => {
      if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.defaultPrevented || event.target !== view.contentDOM) return;
      const button = (this.hovering?.popover.element ?? view.contentDOM).querySelector<HTMLElement>(".cm-fub-math-edit");
      if (!button?.isConnected) return;
      event.preventDefault();
      button.focus();
    });
  }

  /// Le opzioni comuni delle formule aperte in questa vista.
  editorOptions(): Pick<MathEditorOptions, "preferences" | "onPreferences" | "tell"> {
    return {
      preferences: this.preferences,
      onPreferences: (next) => this.choose(next),
      tell: (message) => notify(message),
    };
  }

  adopt(editor: MathEditor, life: Lifetime): void {
    this.editors.add(editor);
    life.add(() => this.editors.delete(editor));
  }

  /// Una scelta dai tre puntini: vale subito in tutte le formule aperte, e
  /// si scrive nelle Impostazioni, che la rimandano a ogni vista. Se la
  /// scrittura non riesce, la scelta di prima torna e lo si dice.
  private choose(next: MathPreferences): void {
    const before = this.preferences;
    this.apply(next);
    const write = ++this.writes;
    const writes: Promise<void>[] = [];
    if (next.source !== before.source) writes.push(api.setSetting(MATH_SOURCE_SETTING, next.source));
    if (next.help !== before.help) writes.push(api.setSetting(MATH_HELP_SETTING, next.help));
    void Promise.all(writes).catch((error: unknown) => {
      if (this.life.closed) return;
      if (write === this.writes) this.apply(preferencesOf(this.view.state));
      notify(liveStrings.t("live.math.options.failed", { reason: errorText(error) }), "guasto");
    });
  }

  private apply(next: MathPreferences): void {
    this.preferences = next;
    for (const editor of this.editors) editor.configure(next);
  }

  /// Un blocco aperto se n'è andato dalla vista: se glielo ha tolto qualcun
  /// altro, il TeX che ci si scriveva si può copiare.
  blockGone(typed: string): void {
    const tex = writtenTex(typed);
    if (!tex || this.life.closed || !this.lastEdit || byHistory(this.lastEdit)) return;
    const note = this.view.state.doc.toString();
    for (let at = note.indexOf(tex); at >= 0; at = note.indexOf(tex, at + 1)) {
      if (note.slice(0, at).trimEnd().endsWith("$$") && note.slice(at + tex.length).trimStart().startsWith("$$")) return;
    }
    tellLost(tex);
  }

  update(update: ViewUpdate): void {
    this.lastEdit = null;
    const before = preferencesOf(update.startState);
    const after = preferencesOf(update.state);
    if (before.source !== after.source || before.help !== after.help) this.apply(after);
    if (mathTouchable(update.state)) mathEditing.warm();
    if (update.focusChanged) queueMicrotask(() => this.settleOpen());
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        // Fuori dall'aggiornamento: aprire manda un'altra transazione.
        if (effect.is(requestFormula)) queueMicrotask(() => void (this.life.closed || this.request(effect.value)));
      }
      this.inline?.follow(transaction);
      if (transaction.docChanged) this.lastEdit = transaction;
      if (this.queued) {
        // Il cursore spostato da chi scrive vale più del tocco di prima.
        if (transaction.isUserEvent("select")) this.queued = null;
        else if (transaction.docChanged) this.queued.from = transaction.changes.mapPos(this.queued.from, 1);
      }
    }
    if (update.selectionSet) this.lastHead = update.startState.selection.main.head;
    if (update.docChanged || update.selectionSet || update.focusChanged) {
      // Fuori dal ciclo di aggiornamento: il riquadro misura la vista.
      queueMicrotask(() => this.follow());
    }
    if (this.inline && (update.docChanged || update.viewportChanged)) {
      // Il disegno della formula nella frase è nuovo dopo l'aggiornamento.
      const inline = this.inline;
      queueMicrotask(() => inline.mark());
    }
  }

  takeEntry(from: number): MathStart {
    const click = this.click;
    this.click = null;
    if (click && click.at === from) return { x: click.x, y: click.y };
    return this.lastHead <= from ? "start" : "end";
  }

  noteClick(x: number, y: number, at: number): void {
    this.click = { x, y, at };
  }

  /// Con `elemento`, l'anteprima segue la formula che ha il cursore.
  follow(): void {
    const view = this.view;
    if (this.life.closed) return;
    const state = view.state;
    const lookup = state.facet(formulaLookup);
    const focused = view.hasFocus || (this.hovering?.popover.element.contains(view.dom.ownerDocument.activeElement) ?? false);
    const formula = lookup && state.facet(liveReveal) === "elemento" && focused && !openFormula(state) && state.selection.ranges.length === 1
      ? lookup(view, state.selection.main.head, 0) : null;
    if (!formula) {
      this.hovering?.popover.close();
      this.hovering = null;
      return;
    }
    if (this.hovering && this.hovering.from === formula.from) {
      this.hovering.preview.show(formula.tex);
      return;
    }
    this.hovering?.popover.close();
    const node = view.domAtPos(formula.from).node;
    const anchor = node instanceof Element ? node : node.parentElement;
    if (!anchor) return;
    const editable = mathOpenable(state);
    if (editable) mathEditing.warm();
    const at = formula.from;
    const opened = hoverPreview(formula, anchor, this.life, editable ? { open: () => void this.request(at), back: () => view.focus() } : null);
    this.hovering = { ...opened, from: formula.from };
  }

  /// Apre la formula chiesta con un gesto suo (`math-open.ts`): finché il campo
  /// c'è si vede disegnata, anche dove il cursore ne mostrerebbe il LaTeX.
  request(pos: number): boolean {
    const view = this.view;
    const found = openableFormula(view.state, pos);
    if (!found) return false;
    if (found.block) {
      if (blockFormulaOpen(view.state, found.from)) return true;
      this.entryFocus = true;
      this.click = null;
      view.dispatch({ selection: { anchor: found.from }, effects: setOpenFormula.of(found), scrollIntoView: true, userEvent: "select" });
      return true;
    }
    view.dispatch({ selection: view.state.selection, effects: setOpenFormula.of(found) });
    const live = view.state.facet(formulaLookup)?.(view, found.from, 1);
    if (!live || live.from !== found.from) {
      view.dispatch({ selection: view.state.selection, effects: setOpenFormula.of(null) });
      return false;
    }
    this.open(live, null, "end");
    return true;
  }

  /// Un campo chiuso con un gesto altrove lascia la formula disegnata, perché
  /// il clic cada dove si è visto; tornato il fuoco nella nota senza un clic,
  /// il cursore che la tocca ne mostra di nuovo il LaTeX.
  private settleOpen(): void {
    const { view } = this;
    const open = openFormula(view.state);
    if (this.life.closed || !open || open.block || !view.hasFocus || revealHeld(view.state)) return;
    if (this.queued || (this.editing && !this.editing.closed)) return;
    view.dispatch({ selection: view.state.selection, effects: setOpenFormula.of(null) });
  }

  open(formula: LiveFormula, anchor: Element | null, start: MathStart): void {
    this.editing?.close();
    this.inline = null;
    this.queued = null;
    const view = this.view;
    if (mathOpenable(view.state)) {
      const parts = mathEditing.current();
      if (!parts) {
        this.wait(formula, start);
        return;
      }
      const session = editInline(parts, view, this, formula, start, this.life);
      this.inline = session;
      this.editing = session.popover;
      return;
    }
    const target = anchor ?? (() => {
      const node = view.domAtPos(formula.from).node;
      return node instanceof Element ? node : node.parentElement;
    })();
    if (!target) return;
    this.inline = editSource(view, formula, target, this.life);
    this.editing = this.inline.popover;
  }

  /// Il tocco su una formula in riga quando il codice del riquadro non c'è
  /// ancora: la formula si apre appena arriva, ritrovata dov'è adesso.
  private wait(formula: LiveFormula, start: MathStart): void {
    const queued = { from: formula.from, start };
    this.queued = queued;
    mathEditing.run(() => {
      if (this.queued !== queued) return;
      this.queued = null;
      const found = this.view.state.facet(formulaLookup)?.(this.view, queued.from, 1);
      if (found && found.from === queued.from) this.open(found, null, queued.start);
    }, () => !this.life.closed);
  }

  /// Una formula in riga nuova in `at`, vuota, col campo a fuoco: «Formula in
  /// riga» del «/» e il dollaro scritto (`quiet`). Nella nota entra al primo
  /// TeX scritto.
  openEmpty(at: number, quiet: boolean): void {
    this.editing?.close();
    this.inline = null;
    this.queued = null;
    if (!mathTouchable(this.view.state)) {
      this.view.dispatch({ selection: this.view.state.selection, effects: setOpenFormula.of({ from: at, to: at, block: false }) });
    }
    const parts = mathEditing.current();
    if (!parts) {
      const queued = { from: at, start: "end" as MathStart };
      this.queued = queued;
      mathEditing.run(() => {
        if (this.queued !== queued) return;
        this.queued = null;
        this.openEmpty(queued.from, quiet);
      }, () => !this.life.closed);
      return;
    }
    const session = editInline(parts, this.view, this, { from: at, to: at, tex: "" }, "end", this.life, quiet);
    this.inline = session;
    this.editing = session.popover;
  }

  /// Il TeX nuovo di un blocco aperto: soltanto i byte fra i dollari.
  writeBlock(root: HTMLElement, tex: string): void {
    const view = this.view;
    if (view.state.readOnly || !root.isConnected) return;
    const range = blockTexRange(view.state, view.posAtDOM(root));
    if (!range) return;
    const text = writtenTex(tex);
    const now = view.state.doc.sliceString(range.from, range.to);
    if (now === text) return;
    // Il TeX che c'è non è quello del campo: lo ha cambiato qualcun altro.
    const field = blockFields.get(root);
    if (now !== field?.written) return;
    field.written = text;
    // Il blocco vuoto del «/» è `$$\n$$`: il TeX va su una riga sua, e
    // tornando vuoto la riga se ne va, perché `$$\n\n$$` sono due paragrafi.
    const { doc } = view.state;
    const ownLine = range.from > 0 && doc.sliceString(range.from - 1, range.from) === "\n";
    const closing = ownLine && doc.sliceString(range.to, range.to + 2) === "$$";
    const lined = ownLine && doc.sliceString(range.to, range.to + 3) === "\n$$";
    const changes = closing && range.from === range.to
      ? { from: range.from, insert: `${text}\n` }
      : lined && !text ? { from: range.from, to: range.to + 1, insert: "" } : { from: range.from, to: range.to, insert: text };
    view.dispatch({ changes, userEvent: "input" });
  }

  /// Il cursore esce da un blocco aperto: sopra, sulla riga prima; altrimenti
  /// sulla riga dopo. Un blocco in fondo alla nota ne prende una nuova, perché
  /// il cursore abbia dove stare.
  leaveBlock(root: HTMLElement, reason: LeaveReason, changed: boolean): void {
    const view = this.view;
    if (!root.isConnected) return;
    const from = view.posAtDOM(root);
    const range = blockTexRange(view.state, from);
    const close = range ? view.state.doc.sliceString(range.to).indexOf("$$") : -1;
    const end = range && close >= 0 ? view.state.doc.lineAt(range.to + close + 2).to : view.state.doc.lineAt(from).to;
    // Coi segni al cursore c'è dove stare anche in fondo alla nota: alla fine
    // del blocco. La riga nuova nasce solo se la formula è cambiata, o se la si
    // è chiusa coi `$$` per andare avanti: aperta e chiusa, il file resta com'è.
    const stay = !changed && reason !== "close" && !mathTouchable(view.state);
    const effects = setOpenFormula.of(null);
    if (reason === "before" || reason === "up") {
      if (from === 0 && !stay) return;
      view.dispatch({ selection: { anchor: Math.max(0, from - 1) }, effects, scrollIntoView: true, userEvent: "select" });
    } else if (stay && end >= view.state.doc.length) {
      view.dispatch({ selection: { anchor: end }, effects, scrollIntoView: true, userEvent: "select" });
    } else if (end >= view.state.doc.length
      // Chiuso scrivendo `$$`: si continua a scrivere, e una riga che c'è già
      // non va presa (il testo le finirebbe davanti): ne nasce una vuota.
      || (reason === "close" && view.state.doc.lineAt(end + 1).length > 0)) {
      view.dispatch({ changes: { from: end, insert: "\n" }, selection: { anchor: end + 1 }, effects, scrollIntoView: true, userEvent: "input" });
    } else {
      view.dispatch({ selection: { anchor: end + 1 }, effects, scrollIntoView: true, userEvent: "select" });
    }
    view.focus();
  }

  /// «Posto»: la formula in `at` passa da riga a blocco o indietro, con un
  /// passo d'annullamento, e si riapre nel posto nuovo.
  place(at: number, display: boolean): boolean {
    const view = this.view;
    if (view.state.readOnly || this.life.closed) return false;
    const formula = formulaAt(view.state, at);
    if (!formula) return false;
    const change = display ? toBlock(view.state, formula) : toInline(formula);
    if (!change) return false;
    this.editing?.close();
    this.editing = null;
    this.inline = null;
    if (display) {
      // Il blocco si apre toccandolo: il cursore va al suo inizio, e la
      // formula prende il fuoco.
      this.entryFocus = true;
      this.click = null;
      view.dispatch({ changes: change.changes, selection: { anchor: change.at }, effects: setOpenFormula.of({ from: change.at, to: change.at, block: true }), scrollIntoView: true, userEvent: "input" });
      return true;
    }
    const end = change.at + change.changes.insert.length;
    view.dispatch({ changes: change.changes, selection: { anchor: end }, scrollIntoView: true, userEvent: "input" });
    view.focus();
    queueMicrotask(() => {
      if (this.life.closed) return;
      this.request(change.at);
    });
    return true;
  }

  destroy(): void { this.life.close(); }
}

const mathPlugin = ViewPlugin.fromClass(MathPlugin);

/// «Modifica» dal tasto destro e dalla resa: la formula in `pos` si apre nel
/// campo visuale. Dove non può (Sorgente, Vim, un blocco in una citazione o in
/// un elenco) il suo TeX si sceglie nella nota.
export function editFormulaAt(view: EditorView, pos: number): boolean {
  const formula = formulaAt(view.state, pos);
  if (!formula) return false;
  const plugin = view.plugin(mathPlugin);
  if (plugin?.request(pos)) return true;
  if (plugin && !formula.block && view.state.facet(liveReveal) === "mai") {
    // Coi tasti di Vim, il riquadro col TeX.
    const live = view.state.facet(formulaLookup)?.(view, formula.from, 1);
    if (live && live.from === formula.from) {
      plugin.open(live, null, "end");
      return true;
    }
  }
  view.dispatch({
    selection: { anchor: formula.from + formula.dollars, head: formula.to - formula.dollars },
    scrollIntoView: true,
    userEvent: "select",
  });
  view.focus();
  return true;
}

/// «Formula in riga» del «/» e di Inserisci: una formula in riga vuota nel
/// cursore, col campo a fuoco. Così il dollaro scritto (`quiet`), ma soltanto
/// con `mai`: coi segni a vista il dollaro battuto a mano è testo. Dove il
/// campo non si apre (Sorgente, Vim, sola lettura) non fa niente.
export function openInlineFormula(view: EditorView, quiet = false): boolean {
  const plugin = view.plugin(mathPlugin);
  const { main } = view.state.selection;
  if (!plugin || !(quiet ? mathTouchable : mathOpenable)(view.state) || !main.empty || view.state.selection.ranges.length > 1) return false;
  plugin.openEmpty(main.head, quiet);
  return true;
}

/// `command`, che fa un blocco `$$` (dal «/», da Inserisci): se nasce vuoto si
/// apre col campo a fuoco, come nel prototipo. La riga vuota in mezzo se ne va,
/// `$$\n\n$$` sono due paragrafi mentre `$$\n$$` è una formula vuota, e tutto è
/// un passo solo: un Annulla toglie il blocco, un Ripeti lo rimette com'era.
/// Dove il campo non si apre (Sorgente, Vim) il blocco resta com'è, col cursore
/// dove si scrive il TeX.
export function openingMathBlock(view: EditorView, command: StateCommand): StateCommand {
  return ({ state, dispatch }) => command({
    state,
    dispatch(transaction) {
      const after = transaction.state;
      const { main } = after.selection;
      const line = after.doc.lineAt(main.head);
      const plugin = view.plugin(mathPlugin);
      const born = plugin && mathOpenable(after) && main.empty && line.length === 0 && line.number > 1 && line.number < after.doc.lines
        && [line.number - 1, line.number + 1].every((n) => after.doc.line(n).text.trim() === "$$");
      if (!born) {
        dispatch(transaction);
        return;
      }
      const open = after.doc.line(line.number - 1);
      const blank = after.changes({ from: open.to, to: line.to });
      plugin.entryFocus = true;
      dispatch(state.update({
        changes: transaction.changes.compose(blank),
        selection: EditorSelection.cursor(open.from),
        effects: [...transaction.effects.map((effect) => effect.map(blank)!), setOpenFormula.of({ from: open.from, to: open.to, block: true })],
        scrollIntoView: true, userEvent: "input",
      }));
    },
  });
}

/// Un'azione dell'editor chiesta da una barra o da un menu (Inserisci): le due
/// formule nascono col campo visuale aperto quando sono vuote, come dal «/»;
/// con del testo scelto, o dentro una parola, lo racchiudono come sempre.
/// `run` esegue il comando nell'editor.
export function runWithFormula(view: EditorView, id: string, command: StateCommand, run: (command: StateCommand) => boolean): boolean {
  const { state } = view;
  const { main } = state.selection;
  if (id === "markdown.math" && main.empty && !state.wordAt(main.head) && !formulaAt(state, main.head) && openInlineFormula(view)) return true;
  return run(id === "markdown.mathblock" ? openingMathBlock(view, command) : command);
}

/// «Da riga a blocco» e «Da blocco a riga» dal tasto destro. Nella Live la
/// formula si riapre nel posto nuovo; in Sorgente cambia soltanto il testo.
export function placeFormulaAt(view: EditorView, pos: number, display: boolean): boolean {
  const plugin = view.plugin(mathPlugin);
  if (plugin && view.state.facet(liveReveal) === "mai") return plugin.place(pos, display);
  if (view.state.readOnly) return false;
  const formula = formulaAt(view.state, pos);
  const change = formula ? (display ? toBlock(view.state, formula) : toInline(formula)) : null;
  if (!change) return false;
  view.dispatch({ changes: change.changes, selection: { anchor: change.at }, scrollIntoView: true, userEvent: "input" });
  view.focus();
  return true;
}

/// Il clic su una formula. Prima degli altri gestori della Live: il clic su un
/// blocco reso altrimenti lo sceglie, e il cursore della formula non saprebbe
/// dov'è caduto.
const mathClicks = Prec.highest(EditorView.domEventHandlers({
  // Il puntatore su una formula: il riquadro che la modifica, se non è già
  // arrivato, si chiede adesso, prima del clic.
  pointerover(event) {
    if (!mathEditing.current() && event.target instanceof Element && event.target.closest(".cm-fub-math, .math-block")) {
      void mathEditing.load().catch(() => {});
    }
    return false;
  },
  mousedown(event, view) {
    const plugin = view.plugin(mathPlugin);
    if (!plugin || view.state.facet(liveReveal) !== "mai" || event.button !== 0) return false;
    const target = event.target instanceof Element ? event.target : null;
    // Un clic su un blocco `$$` reso: il cursore della formula va dove cade.
    const block = target?.closest<HTMLElement>(".math-block");
    if (block && mathTouchable(view.state) && !block.closest(".cm-fub-mx")) {
      const host = block.closest<HTMLElement>(".cm-widgetBuffer, .markdown-rendered") ?? block;
      let at: number | null = null;
      try {
        at = view.lineBlockAt(view.posAtDOM(host)).from;
      } catch {
        at = null;
      }
      if (at !== null) {
        plugin.noteClick(event.clientX, event.clientY, at);
        plugin.entryFocus = true;
        event.preventDefault();
        view.dispatch({ selection: { anchor: at }, userEvent: "select.pointer" });
        return true;
      }
    }
    const inline = target?.closest<HTMLElement>(".cm-fub-math");
    if (!inline) return false;
    const lookup = view.state.facet(formulaLookup);
    const formula = lookup?.(view, view.posAtDOM(inline), 1);
    if (!formula) return false;
    event.preventDefault();
    // Come nel prototipo (`mathInline`, F1): il riquadro si apre col cursore
    // in fondo alla formula, pronto a continuarla. Il punto del clic vale
    // dentro il riquadro aperto e sui blocchi `$$`.
    plugin.open(formula, inline, "end");
    return true;
  },
}));

function hoverPreview(formula: LiveFormula, anchor: Element, owner: Lifetime, edit: { open(): void; back(): void } | null): { popover: PopoverHandle; preview: Preview } {
  const life = openLifetime();
  const shown = new Preview(life);
  shown.show(formula.tex);
  const content = document.createElement("div");
  content.className = "cm-fub-math-hover";
  content.append(shown.element);
  if (edit) content.append(editButton(life, edit.open, edit.back));
  const popover = openPopover({
    anchor,
    content,
    placement: "top",
    ...(edit ? { label: liveStrings.t("live.math.preview") } : { role: "presentation" }),
    className: "cm-fub-math-popover-surface",
    autoFocus: false,
    returnFocus: false,
    dismissOnOutside: false,
    lifetime: owner,
    onClose: (reason) => {
      life.close();
      // Esc è del riquadro: chi stava su «Modifica» torna a scrivere.
      if (reason === "escape") edit?.back();
    },
  });
  return { popover, preview: shown };
}

/// Il dollaro che apre una formula (`editor.math.dollar`, spento di serie): la
/// regola del prototipo, un `$` scritto all'inizio della riga o dopo uno
/// spazio. Mai nel codice, in una formula o nell'HTML, dove il dollaro è
/// testo.
const dollarRule = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  if (text !== "$" || from !== to || !state.facet(mathDollar) || view.compositionStarted) return false;
  const line = state.doc.lineAt(from);
  if (from > line.from && !/\s/.test(state.doc.sliceString(from - 1, from))) return false;
  for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(from, -1); node; node = node.parent) {
    if (/Code|Math|HTML|Comment/.test(node.name)) return false;
  }
  if (state.selection.main.head !== from) return false;
  return openInlineFormula(view, true);
});

/// Le formule della Live. `lookup` trova la formula in riga in un punto.
export function mathPopovers(lookup: FormulaLookup): Extension {
  const enter = (side: -1 | 1) => (view: EditorView): boolean => {
    const state = view.state;
    if (state.facet(liveReveal) !== "mai" || state.selection.ranges.length > 1 || !state.selection.main.empty) return false;
    const head = state.selection.main.head;
    const formula = lookup(view, head, side);
    if (!formula || (side === 1 ? formula.from !== head : formula.to !== head)) return false;
    view.plugin(mathPlugin)?.open(formula, null, side === 1 ? "start" : "end");
    return true;
  };
  return [
    formulaLookup.of(lookup),
    openFormulaField,
    dollarRule,
    typedBlock,
    textApartFromMath,
    mathPlugin,
    mathClicks,
    theme,
    Prec.high(keymap.of([
      { key: "ArrowRight", run: enter(1) },
      { key: "ArrowLeft", run: enter(-1) },
    ])),
  ];
}

const theme = EditorView.baseTheme({
  // I colori sono della pelle (`document.css`, `math.css`).
  ".cm-fub-math-live": { paddingBlock: "0.5rem", textAlign: "center" },
});
