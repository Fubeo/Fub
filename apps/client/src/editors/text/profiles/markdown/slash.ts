// Il menu «/» nel testo: si scrive «/tit» nella nota e il pannello dei
// blocchi e dei comandi si filtra mentre si scrive. Scelta una voce, «/tit»
// sparisce e la voce si esegue; con Esc il pannello si chiude e il testo resta
// com'è (come nel prototipo), e un altro «/» battuto subito dopo il «/»
// lasciato riapre il pannello su quello, senza scrivere «//».
//
// Il pannello è della shell (`panels/slash/panel.ts`), disegnato coi pezzi
// del kit; qui stanno il riconoscimento del contesto, puro sul testo, e lo
// stato: uno `StateField` con dove sta il «/» e ciò che si è scritto dopo. Il
// campo dà un tooltip di CodeMirror (`showTooltip`) che posa il pannello dove
// dice `slashPlacement` (sotto la riga, accorciato; sopra solo se sotto non
// c'è il minimo, e mai fuori dall'area del documento), e un keymap a precedenza alta passa
// al pannello i tasti mentre è aperto. Restano qui anche i completamenti che
// una voce riapre dopo di sé quando la si esegue senza il suo passo: il tipo
// di riquadro e il linguaggio di un blocco di codice.
import { startCompletion, type Completion, type CompletionSource } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Facet,
  Prec,
  StateEffect,
  StateField,
  EditorState,
  type Extension,
  type StateCommand,
  type Transaction,
} from "@codemirror/state";
import { EditorView, keymap, showTooltip, ViewPlugin, type Tooltip, type TooltipView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import type { SlashChoice, SlashPanel, SlashPanelEvents, SlashPlace } from "../../../core/editor-menu";
import { errorText } from "../../../../host/errors";
import { openLifetime } from "../../../../ui/lifetime";
import { liveStrings } from "./strings";
import { notify, withCode } from "../../../../ui/notify";
import { openInlineFormula, openingMathBlock } from "./math-live";

/// Ciò che il pannello dice all'editor; il resto glielo aggiunge la superficie.
export type SlashPanelCore = Pick<SlashPanelEvents, "choose" | "dismiss" | "active">;
import type { ContextMatch } from "./completions";
import { loadDiagramTemplates, MARKDOWN_ACTIONS, markdownActionState } from "./actions";
import { closeFenceEnter } from "./commands";
import { CALLOUT_TYPES, CODE_LANGUAGES } from "./kinds";
import { reminderTaskAt, reminderTimeOf, writeReminder, type ReminderTime } from "./task-reminder";
import { composingKey } from "../../../../kit/ime";
import { withLineBreaks } from "../../line-breaks";
import { commandFor, placedApart } from "./slash-place";
import { tableAt } from "./menu";

export { CALLOUT_TYPES, CODE_LANGUAGES };

/// Quanto si scrive dopo il «/» prima che smetta di essere una ricerca.
export const SLASH_QUERY_MAX = 32;

/// I nodi Markdown dentro cui una battuta resta testo: codice, formula, link,
/// URL, HTML, commento e frontmatter.
const LITERAL_NODE = /code|url|link|math|html|comment|frontmatter/i;

/// Il cursore sta dove un carattere è testo letterale: dentro uno di quei
/// nodi, o in un wikilink ancora da chiudere, che un nodo non ce l'ha ancora.
export function cursorIsLiteral(cursor: { readonly nodes: readonly string[]; readonly lineBefore: string }): boolean {
  if (cursor.nodes.some((name) => LITERAL_NODE.test(name))) return true;
  return cursor.lineBefore.lastIndexOf("[[") > cursor.lineBefore.lastIndexOf("]]");
}

/// Il «/» comincia una parola: a inizio riga, dopo uno spazio o subito dopo il
/// tag di un colore (la coppia di «/Colore», che la Live non mostra). Poi al
/// più `SLASH_QUERY_MAX` caratteri, senza un altro «/», senza cominciare con
/// uno spazio e senza due spazi di fila: «/titolo 2» cerca ancora, «e/o»,
/// «24/09» e gli URL non aprono niente.
const COLOR_TAG = `<(?:span|mark)\\s+class\\s*=\\s*(?:"[^"<>]*"|'[^'<>]*')\\s*>`;
const SLASH = new RegExp(`(?:^|\\s|(${COLOR_TAG}))\\/((?! )(?:[^\\s/]| (?! )){0,${SLASH_QUERY_MAX}})$`, "iu");

/// Il «/» aperto prima del cursore: `from` nel testo passato, `query` dopo;
/// `tag` se viene dopo un tag di colore, che è HTML: il nodo è quello dopo.
export function slashContext(before: string): (ContextMatch & { tag?: true }) | null {
  const match = SLASH.exec(before);
  if (!match) return null;
  return { from: before.length - match[2]!.length - 1, query: match[2]!, ...(match[1] ? { tag: true } : {}) };
}

/// Il pannello e il modo di eseguire una scelta: la superficie li dà al
/// profilo.
export interface SlashMenuSource {
  /// Il «/» può aprire il pannello adesso: acceso, in scrittura, sul
  /// documento del riquadro. Altrimenti resta testo.
  enabled(): boolean;
  /// Un pannello nuovo, per un'apertura; `transform` quando agisce sulla
  /// selezione.
  panel(events: SlashPanelCore, transform: boolean): SlashPanel;
  /// L'editor sta in una scheda della lavagna: un contenitore trasformato
  /// dallo zoom della tela e tagliato ai bordi della scheda, in un riquadro
  /// che mostra un altro documento. Il pannello non è un tooltip di
  /// CodeMirror, dentro l'editor, ma galleggia sopra la finestra
  /// (`document.body`), alla sua misura, posato dal cursore con la regola di
  /// `slashPlacement` e con la finestra come area; e non c'è la palette di
  /// tutti i comandi (Ctrl+/), che agirebbe sul documento del riquadro.
  /// Assente: il tooltip e la palette.
  readonly hosted?: boolean;
  /// Esegue la scelta: `from..to` è il «/query» da togliere; `transform`
  /// quando agisce sulla selezione, che resta dov'è.
  choose(view: EditorView, choice: SlashChoice, from: number, to: number, transform: boolean): void;
}

/// Il menu della superficie: uno solo per editor.
const slashMenu = Facet.define<SlashMenuSource, SlashMenuSource | null>({ combine: (values) => values[0] ?? null });

/// Un «/» aperto: dove sta, ciò che si è scritto dopo, e il tooltip che lo
/// mostra, lo stesso finché il «/» resta lì.
interface SlashOpen {
  readonly from: number;
  readonly query: string;
  readonly tooltip: Tooltip;
  /// Il «/» su una selezione («Trasforma»): niente «/» nel testo, e la query
  /// la tiene il pannello.
  readonly transform: boolean;
}

interface SlashValue {
  readonly open: SlashOpen | null;
  /// Il «/» che Esc ha lasciato come testo: finché resta lì, il pannello non
  /// si riapre da sé scrivendo dopo.
  readonly dismissed: number | null;
}

/// Apre il pannello sul «/» che sta in `pos` (il «+» della maniglia).
const openSlash = StateEffect.define<number>();
/// Apre «Trasforma» sulla selezione.
const openTransform = StateEffect.define<null>();
/// Chiude il pannello; con `dismiss` il «/query» resta testo anche scrivendo
/// dopo.
const closeSlash = StateEffect.define<{ readonly dismiss: boolean }>();

/// Un «/» battuto subito dopo il «/» che Esc ha lasciato (niente scritto
/// dopo) chiede di nuovo il menu: il tasto riapre il pannello su quel «/»
/// invece di scrivere «//», che non aprirebbe niente (un «/» comincia una
/// parola). Chi vuole proprio «//» lo scrive col pannello aperto: il secondo
/// «/» chiude il pannello e resta testo.
const reopenDismissed = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("input.type") || tr.isUserEvent("input.type.compose")) return tr;
  const value = tr.startState.field(slashField, false);
  if (!value || value.open || value.dismissed === null || !tr.startState.facet(slashMenu)?.enabled()) return tr;
  const at = value.dismissed + 1;
  const start = tr.startState.selection;
  if (start.ranges.length !== 1 || !start.main.empty || start.main.head !== at) return tr;
  let onlySlash = true;
  let count = 0;
  tr.changes.iterChanges((from, to, _fromB, _toB, text) => {
    count++;
    if (from !== at || to !== at || text.toString() !== "/") onlySlash = false;
  });
  if (count !== 1 || !onlySlash) return tr;
  return { selection: EditorSelection.cursor(at), effects: openSlash.of(value.dismissed), userEvent: "input.type", scrollIntoView: true };
});

/// Il «/» aperto alla posizione `pos`, letto sullo stato: dove comincia, la
/// query, e se il punto è testo letterale.
function slashAt(state: EditorState, pos: number): { from: number; query: string } | null {
  const line = state.doc.lineAt(pos);
  const before = state.doc.sliceString(line.from, pos);
  const match = slashContext(before);
  if (!match) return null;
  const from = line.from + match.from;
  const nodes: string[] = [];
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, match.tag ? 1 : -1); node; node = node.parent) {
    nodes.push(node.name);
  }
  if (cursorIsLiteral({ nodes, lineBefore: before.slice(0, match.from) })) return null;
  return { from, query: match.query };
}

const LIST_MARK = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/;

/// Il genere di una riga, per i Suggeriti.
function kindOf(text: string): SlashPlace["above"] {
  if (/^#{1,6}\s/.test(text)) return "heading";
  if (/^\s*[-*+]\s+\[.\](?=\s|$)/.test(text)) return "task";
  if (LIST_MARK.test(text)) return "list";
  if (/^\s*>/.test(text)) return "quote";
  return "paragraph";
}

/// Dove si scrive il «/» in `from..to`: la riga vuota o col testo, il blocco
/// sopra, l'elenco.
export function slashPlace(state: EditorState, from: number, to: number): SlashPlace {
  const line = state.doc.lineAt(from);
  const rest = (state.doc.sliceString(line.from, from) + state.doc.sliceString(to, line.to)).replace(LIST_MARK, "").replace(/^\s*>\s?/, "");
  let above: SlashPlace["above"] = null;
  for (let n = line.number - 1; n >= 1; n--) {
    const text = state.doc.line(n).text;
    if (text.trim() === "") continue;
    above = kindOf(text);
    break;
  }
  return { line: rest.trim() === "" ? "empty" : "after-text", above, inList: LIST_MARK.test(line.text) };
}

// Il lato lo sceglie `slashPlacement`, non CodeMirror: la sua regola apre
// sopra appena sotto non c'è l'altezza intera, anche fino in cima alla
// finestra. Qui il tooltip resta sempre sotto, e il pannello si sposta dopo.
function tooltipAt(from: number): Tooltip {
  return { pos: from, above: false, strictSide: true, create: (view) => slashTooltip(view) };
}

/// Quanto può accorciarsi il pannello prima di aprirsi sopra la riga (px):
/// le tessere, il titolo di un gruppo, tre righe e il disegno in fondo.
export const SLASH_MIN_HEIGHT = 300;
/// Lo stacco fra la riga e il pannello (px), sopra come sotto.
export const SLASH_GAP = 8;

/// Dove sta il pannello del «/», in coordinate della finestra.
export interface SlashPlacement {
  readonly above: boolean;
  readonly top: number;
  readonly height: number;
}

/// La regola di posizione del pannello: sotto la riga, accorciato se serve
/// (l'elenco scorre dentro) fino a `min`. Soltanto se sotto non c'è neanche
/// `min` si apre sopra, e sopra non va mai oltre `bounds.top`, il bordo alto
/// dell'area del documento: testata, barra degli strumenti e barra della
/// finestra restano scoperte. Se nessuno dei due lati ha `min`, prende il
/// lato più alto e ci sta dentro.
export function slashPlacement(
  caret: { readonly top: number; readonly bottom: number },
  natural: number,
  bounds: { readonly top: number; readonly bottom: number },
  min = SLASH_MIN_HEIGHT,
  gap = SLASH_GAP,
): SlashPlacement {
  const want = Math.max(0, natural);
  const below = Math.max(0, bounds.bottom - (caret.bottom + gap));
  const above = Math.max(0, caret.top - gap - bounds.top);
  const floor = Math.min(min, want);
  const goAbove = below < floor && above > below;
  const height = Math.min(want, goAbove ? above : below);
  return goAbove
    ? { above: true, top: caret.top - gap - height, height }
    : { above: false, top: caret.bottom + gap, height };
}

/// La selezione che «Trasforma» guarda, finché resta quella.
function transformOf(value: SlashValue, tr: Transaction): SlashValue {
  if (!tr.docChanged && !tr.selection) return value;
  return { open: null, dismissed: value.dismissed };
}

const slashField = StateField.define<SlashValue>({
  create: () => ({ open: null, dismissed: null }),
  update(value, tr) {
    let dismissed = value.dismissed;
    if (dismissed !== null && tr.docChanged) {
      const at = tr.changes.mapPos(dismissed, 1, 1);
      // Il «/» cancellato porta via anche la scelta di lasciarlo.
      dismissed = at === null || at < 0 || tr.newDoc.sliceString(at, at + 1) !== "/" ? null : at;
    }
    let explicit: number | null = null;
    for (const effect of tr.effects) {
      if (effect.is(closeSlash)) {
        if (effect.value.dismiss && value.open && !value.open.transform) dismissed = tr.changes.mapPos(value.open.from, 1);
        return { open: null, dismissed };
      }
      if (effect.is(openSlash)) explicit = effect.value;
      if (effect.is(openTransform)) {
        const main = tr.state.selection.main;
        if (main.empty || !tr.state.facet(slashMenu)?.enabled()) return { open: null, dismissed };
        return { open: { from: main.from, query: "", tooltip: tooltipAt(main.from), transform: true }, dismissed };
      }
    }
    if (value.open?.transform) return transformOf(value, tr);
    const was = value.open;
    if (!was && explicit === null && !tr.isUserEvent("input.type")) return dismissed === value.dismissed ? value : { open: null, dismissed };
    if (!was && explicit === null && !tr.state.facet(slashMenu)?.enabled()) return { open: null, dismissed };
    if (explicit !== null && !tr.state.facet(slashMenu)?.enabled()) return { open: null, dismissed };
    const main = tr.state.selection.main;
    const at = main.empty && tr.state.selection.ranges.length === 1 ? slashAt(tr.state, main.head) : null;
    if (!at || (explicit === null && at.from === dismissed) || (explicit !== null && at.from !== explicit)) return { open: null, dismissed };
    // Riaperto a mano sul «/» lasciato da Esc: non è più lasciato.
    if (at.from === dismissed) dismissed = null;
    const mapped = was ? tr.changes.mapPos(was.from, 1) : null;
    if (was && mapped === at.from) {
      return was.query === at.query && mapped === was.from ? value : { open: { ...was, from: at.from, query: at.query }, dismissed };
    }
    // Un «/» nuovo, o lo stesso spostato da una modifica prima: un tooltip
    // nuovo, perché CodeMirror lo riconosce dall'identità.
    if (was && mapped !== at.from && explicit === null && !tr.isUserEvent("input.type")) return { open: null, dismissed };
    return { open: { from: at.from, query: at.query, tooltip: tooltipAt(at.from), transform: false }, dismissed };
  },
  provide: (field) => [
    showTooltip.compute([field, slashMenu], (state) =>
      state.facet(slashMenu)?.hosted ? null : state.field(field).open?.tooltip ?? null),
    // Finché il pannello è aperto l'editor dice che ha un elenco che completa,
    // come il completamento di CodeMirror: resta una casella di testo a più
    // righe (`aria-multiline`), che il ruolo combobox non ammette.
    EditorView.contentAttributes.from(field, (value): Record<string, string> =>
      value.open ? { "aria-haspopup": "listbox", "aria-autocomplete": "list" } : {}),
  ],
});

/// Il «/» aperto adesso, o `null`.
export function openSlashMenu(state: EditorState): { from: number; query: string; transform: boolean } | null {
  const open = state.field(slashField, false)?.open;
  return open ? { from: open.from, query: open.query, transform: open.transform } : null;
}

/// I pannelli aperti, per editor: il keymap passa loro i tasti.
const panels = new WeakMap<EditorView, SlashPanel>();

/// Dove il pannello si misura: dentro l'editor, come tooltip di CodeMirror
/// (la scala dell'editor, l'area del documento), o sopra la finestra
/// (`hosted`: niente scala, la finestra come area).
interface SlashFrame {
  readonly scale: () => number;
  readonly area: () => { readonly top: number; readonly bottom: number };
}

function tooltipFrame(view: EditorView): SlashFrame {
  return { scale: () => view.scaleY, area: () => view.scrollDOM.getBoundingClientRect() };
}

const WINDOW_FRAME: SlashFrame = { scale: () => 1, area: () => ({ top: 0, bottom: window.innerHeight }) };

function slashTooltip(view: EditorView, frame: SlashFrame = tooltipFrame(view)): TooltipView {
  const menu = view.state.facet(slashMenu)!;
  // Il passo «Diagramma» mette un modello: che ci sia quando lo si sceglie.
  void loadDiagramTemplates();
  const current = () => view.state.field(slashField, false)?.open ?? null;
  let placed = false;
  // L'altezza del pannello secondo il CSS, prima che `positioned` lo accorci.
  let natural = 0;
  // L'ultimo `top` scritto da CodeMirror: il pannello a `caret.bottom +
  // SLASH_GAP`, nella sua unità (fixed o absolute). Non si ricava dal
  // rettangolo del pannello, che l'entrata e l'uscita trasformano.
  let cmTop = NaN;
  const events: SlashPanelCore = {
    choose(choice) {
      const open = current();
      if (!open) return;
      const to = open.transform ? open.from : open.from + 1 + open.query.length;
      view.dispatch({ effects: closeSlash.of({ dismiss: false }) });
      // Il fuoco prima della voce: una che apre un suo campo (la formula) lo tiene.
      view.focus();
      // Diventata di sola lettura col pannello aperto, la nota resta com'è.
      if (!view.state.readOnly) menu.choose(view, choice, open.from, to, open.transform);
    },
    dismiss() {
      view.dispatch({ effects: closeSlash.of({ dismiss: true }) });
      view.focus();
    },
    active(id) {
      if (id) view.contentDOM.setAttribute("aria-activedescendant", id);
      else view.contentDOM.removeAttribute("aria-activedescendant");
    },
  };
  const panel = menu.panel(events, current()?.transform ?? false);
  let seen = "";
  const refresh = () => {
    const open = current();
    if (!open) return;
    if (open.transform) {
      if (seen === "") panel.update("", slashPlace(view.state, open.from, open.from));
      seen = "transform";
      return;
    }
    const place = slashPlace(view.state, open.from, open.from + 1 + open.query.length);
    const key = `${open.query}\u0000${place.line}\u0000${place.above}\u0000${place.inList}`;
    if (key === seen) return;
    seen = key;
    panel.update(open.query, place);
  };
  return {
    dom: panel.dom,
    offset: { x: -16, y: SLASH_GAP },
    // L'altezza la decide `slashPlacement`: CodeMirror non la tocca.
    resize: false,
    mount() {
      panels.set(view, panel);
      view.contentDOM.setAttribute("aria-controls", panel.listId);
      refresh();
    },
    update(update) {
      if (update.docChanged || update.selectionSet) refresh();
    },
    positioned() {
      // Qui CodeMirror sta scrivendo la sua misura (il pannello sotto la
      // riga, alto quanto il CSS) e non lascia leggere il layout: la riga e
      // l'area del documento si leggono nella misura che segue, che sposta e
      // accorcia il pannello secondo `slashPlacement`. Le due misure possono
      // finire nello stesso giro di CodeMirror, in un ordine o nell'altro:
      // la nostra non conta su ciò che l'altra ha appena scritto.
      const open = current();
      const first = !placed;
      placed = true;
      cmTop = parseFloat(panel.dom.style.top);
      view.requestMeasure({
        key: panel,
        read: () => {
          const dom = panel.dom;
          const caret = open ? view.coordsAtPos(open.from) : null;
          if (!caret || dom.classList.contains("is-sheet")) return { caret: null, caretX: 0, bounds: null };
          const area = frame.area();
          // L'altezza naturale è quella del CSS, letta solo quando nessuno
          // l'ha accorciata qui: un'altezza scritta da noi non è naturale.
          if (!dom.style.height) natural = parseFloat(getComputedStyle(dom).height) || natural;
          return {
            caret,
            caretX: first ? caret.left - dom.getBoundingClientRect().left : 0,
            // Uno stacco anche dai bordi dell'area, come dalla riga.
            bounds: { top: Math.max(area.top, 0) + SLASH_GAP, bottom: Math.min(area.bottom, window.innerHeight) - SLASH_GAP },
          };
        },
        write: ({ caret, caretX, bounds }) => {
          const dom = panel.dom;
          let above = dom.classList.contains("cm-tooltip-above");
          // CodeMirror nasconde il pannello quando la riga esce dall'area
          // (lo manda a -10000 px): resta nascosto finché non la rimisura.
          const hidden = parseFloat(dom.style.top) <= -10000;
          if (caret && bounds && !hidden) {
            const place = slashPlacement(caret, natural, bounds);
            // Si parte dal `top` di CodeMirror, non da quello che c'è: se è
            // già il nostro, spostarlo di nuovo lo sposterebbe due volte.
            const scale = frame.scale();
            if (Number.isFinite(cmTop)) dom.style.top = `${cmTop + (place.top - (caret.bottom + SLASH_GAP)) / scale}px`;
            dom.style.height = place.height < natural ? `${place.height / scale}px` : "";
            dom.classList.toggle("cm-tooltip-above", place.above);
            dom.classList.toggle("cm-tooltip-below", !place.above);
            above = place.above;
          }
          panel.placed(above, caretX);
          // Il foglio del dito (lo decide `placed` la prima volta) sta in
          // fondo alla finestra con l'altezza del suo CSS.
          if (dom.classList.contains("is-sheet")) dom.style.removeProperty("height");
        },
      });
    },
    destroy() {
      if (panels.get(view) === panel) panels.delete(view);
      view.contentDOM.removeAttribute("aria-controls");
      view.contentDOM.removeAttribute("aria-activedescendant");
      panel.close();
    },
  };
}

/// Il pannello del «/» porta alla palette di tutti i comandi (Ctrl+/): non
/// nell'editor di una scheda della lavagna (`hosted`).
export function slashPaletteHere(state: EditorState): boolean {
  return state.facet(slashMenu)?.hosted !== true;
}

/// Il «/» può aprire il pannello in questo editor, adesso.
export function slashAvailable(state: EditorState): boolean {
  return state.facet(slashMenu)?.enabled() ?? false;
}

/// Apre il pannello su un «/» appena scritto in `pos` (il «+» della
/// maniglia, che mette un blocco vuoto e ci scrive il «/»).
export function openSlashAt(view: EditorView, pos: number): boolean {
  if (!view.state.facet(slashMenu)?.enabled()) return false;
  view.dispatch({ effects: openSlash.of(pos) });
  return openSlashMenu(view.state) !== null;
}

/// Apre «Trasforma» sulla selezione: il «/» premuto con del testo scelto.
export function openSlashTransform(view: EditorView): boolean {
  if (view.state.selection.main.empty || !view.state.facet(slashMenu)?.enabled()) return false;
  view.dispatch({ effects: openTransform.of(null) });
  return openSlashMenu(view.state) !== null;
}

/// Chiude il pannello quando il «/» se ne va, **prima** che CodeMirror tolga
/// il tooltip: l'uscita parte dal pannello ancora al suo posto, con le righe
/// che stavano entrando. Sta prima del campo, così il suo aggiornamento
/// precede quello dei tooltip.
const closeBeforeRemoval = ViewPlugin.define((view) => ({
  update(update) {
    const was = update.startState.field(slashField, false)?.open ?? null;
    const now = update.state.field(slashField, false)?.open ?? null;
    if (was && was.tooltip !== now?.tooltip) panels.get(view)?.close();
  },
}));

/// Lo stacco del pannello galleggiante dai bordi della finestra (px).
const FLOAT_MARGIN = 8;

/// Il pannello sopra la finestra (`hosted`): fa ciò che CodeMirror fa per
/// un tooltip, ma fuori dall'editor, così né lo zoom né il taglio della
/// scheda lo toccano. Nasce e se ne va col «/» aperto (lo stesso oggetto del
/// tooltip), si riposa a ogni modifica, cambio di cursore o di misura
/// dell'editor o del pannello, e quando la finestra cambia misura.
const floatingPanel = ViewPlugin.define((view) => {
  let shown: { readonly tooltip: Tooltip; readonly view: TooltipView } | null = null;
  const place = (): void => {
    const current = shown;
    if (!current) return;
    view.requestMeasure({
      key: floatingPanel,
      read: () => {
        const open = view.state.field(slashField, false)?.open ?? null;
        const caret = open && open.tooltip === current.tooltip ? view.coordsAtPos(open.from) : null;
        return { caret, width: current.view.dom.getBoundingClientRect().width };
      },
      write: ({ caret, width }) => {
        if (shown !== current) return;
        const dom = current.view.dom;
        if (!caret) {
          // Il cursore non si vede: come CodeMirror, il pannello va fuori.
          dom.style.top = "-10000px";
          return;
        }
        const offset = current.view.offset ?? { x: 0, y: 0 };
        const left = Math.max(FLOAT_MARGIN, Math.min(caret.left + offset.x, window.innerWidth - width - FLOAT_MARGIN));
        dom.style.left = `${left}px`;
        dom.style.top = `${caret.bottom + offset.y}px`;
        current.view.positioned?.({ top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight });
      },
    });
  };
  // Il pannello che cambia misura (le voci arrivano, un passo si apre) si
  // riposa, come fa CodeMirror coi suoi tooltip.
  let resize: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") resize = new ResizeObserver(() => place());
  const hide = (): void => {
    const current = shown;
    if (!current) return;
    shown = null;
    resize?.disconnect();
    current.view.destroy?.();
    current.view.dom.remove();
  };
  const sync = (): void => {
    const open = view.state.field(slashField, false)?.open ?? null;
    if (shown && shown.tooltip !== open?.tooltip) hide();
    if (!open || shown) return;
    const tooltipView = slashTooltip(view, WINDOW_FRAME);
    const dom = tooltipView.dom;
    dom.classList.add("cm-tooltip", "cm-tooltip-below");
    dom.style.position = "fixed";
    dom.style.top = "-10000px";
    dom.style.left = "0px";
    document.body.append(dom);
    shown = { tooltip: open.tooltip, view: tooltipView };
    tooltipView.mount?.(view);
    resize?.observe(dom);
    place();
  };
  // La finestra che cambia misura lo riposa; la Vita la chiude con il plugin.
  const lifetime = openLifetime();
  lifetime.listen(window, "resize", () => place());
  let destroyed = false;
  // Il «/» già aperto quando il plugin nasce (una riconfigurazione).
  queueMicrotask(() => {
    if (!destroyed) sync();
  });
  return {
    update(update) {
      sync();
      if (!shown) return;
      shown.view.update?.(update);
      if (update.docChanged || update.selectionSet || update.geometryChanged || update.viewportChanged) place();
    },
    destroy() {
      destroyed = true;
      lifetime.close();
      hide();
      resize?.disconnect();
    },
  };
});

/// Il «/» nel testo: il campo, il tooltip e i tasti del pannello.
export function slashMenuExtension(menu: SlashMenuSource): Extension {
  return [
    slashMenu.of(menu),
    closeBeforeRemoval,
    slashField,
    reopenDismissed,
    ...(menu.hosted ? [floatingPanel] : []),
    Prec.highest(keymap.of([{
      any: (view, event) => {
        const panel = panels.get(view);
        if (!panel || !openSlashMenu(view.state) || composingKey(event)) return false;
        return panel.key(event);
      },
    }])),
  ];
}

/// Toglie `from..to` ed esegue `command` sul testo che resta, in una sola
/// transazione: un Annulla riporta il «/query» com'era. `false` se il comando
/// non ha fatto niente; il «/query» se ne va comunque.
export function removeThenRun(view: EditorView, from: number, to: number, command: StateCommand): boolean {
  const removal = { changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: "input.complete" };
  const removed = view.state.update(removal);
  let next: Transaction | null = null;
  const ran = command({ state: removed.state, dispatch: (tr) => { next = tr; } });
  const after = next as Transaction | null;
  if (!ran || !after) {
    view.dispatch(removal);
    return false;
  }
  view.dispatch(removal, {
    changes: after.changes,
    ...(after.selection ? { selection: after.selection } : {}),
    effects: after.effects,
    scrollIntoView: true,
    sequential: true,
  });
  return true;
}

/// Le azioni che fanno un blocco: dopo del testo nasce un blocco nuovo sotto,
/// invece di trasformare la riga. Le altre entrano nel testo dov'è il «/».
const BLOCK_ACTIONS = new Set([
  "markdown.paragraph", "markdown.heading.1", "markdown.heading.2", "markdown.heading.3",
  "markdown.heading.4", "markdown.heading.5", "markdown.heading.6", "markdown.list.bullet",
  "markdown.list.ordered", "markdown.list.task", "markdown.quote", "markdown.callout",
  "markdown.details", "markdown.columns", "markdown.table", "markdown.rule", "markdown.codeblock",
  "markdown.mathblock", "markdown.diagram", "markdown.toc", "markdown.linkcard",
]);

/// `command` su una riga nuova sotto quella del cursore: la riga perde gli
/// spazi in coda, e la nuova comincia a colonna 0, fuori da elenchi e citazioni.
/// Da una tabella si va sotto tutta la tabella, con una riga vuota in mezzo:
/// attaccata sarebbe una riga sua, e fra due righe la spezzerebbe.
function onNewLineBelow(command: StateCommand): StateCommand {
  return ({ state, dispatch }) => {
    const line = state.doc.lineAt(state.selection.main.head);
    const tail = /\s*$/.exec(line.text)![0].length;
    const table = tableAt(state, line.from);
    const last = table ? state.doc.lineAt(table.to) : line;
    const close = last.number < state.doc.lines && state.doc.line(last.number + 1).text.trim() !== "";
    const split = state.update({
      changes: [
        { from: line.to - tail, to: line.to },
        { from: last.to, insert: state.lineBreak.repeat(table ? (close ? 3 : 2) : 1) },
      ],
      // Un a capo vale una posizione, qualunque sia il separatore.
      selection: EditorSelection.cursor(last.to - tail + (table ? 2 : 1)),
    });
    let next: Transaction | null = null;
    if (!command({ state: split.state, dispatch: (tr) => { next = tr; } })) return false;
    // «Testo» sulla riga nuova non ha altro da scrivere: la riga basta.
    const after = (next as Transaction | null) ?? split;
    dispatch(state.update({
      changes: after === split ? split.changes : split.changes.compose(after.changes),
      ...(after.selection ? { selection: after.selection } : {}),
      effects: after.effects,
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  };
}

/// Le voci che, scelte, lo dicono con un avviso, come `apply()` del prototipo
/// (PLAN-ui/editor.html, «al posto della riga vuota» / «sotto il testo»): i
/// blocchi di testo, gli elenchi, il riquadro, il ripiegabile e il codice.
/// Il prototipo non ha i titoli 4–6 né l'elenco numerato: qui li hanno, come
/// i loro fratelli.
const TOLD_ACTIONS = new Set([
  "markdown.paragraph", "markdown.heading.1", "markdown.heading.2", "markdown.heading.3",
  "markdown.heading.4", "markdown.heading.5", "markdown.heading.6", "markdown.quote",
  "markdown.list.task", "markdown.list.bullet", "markdown.list.ordered", "markdown.callout",
  "markdown.details", "markdown.codeblock",
]);

/// Ciò che l'avviso di una voce scelta nomina: il nome della voce e la sua
/// scorciatoia Markdown, se ne ha una.
export interface SlashTold {
  readonly label: string;
  readonly hint: string | null;
}

/// L'avviso dopo una voce: dove è andato il blocco e, in codice, come si
/// scrive senza menu. `below`: sotto il testo della riga, o al posto di quella vuota.
function tellSlashDone(told: SlashTold, below: boolean): void {
  const { t } = liveStrings, hint = told.hint?.trim();
  const done = t(below ? "live.slash.done.below" : "live.slash.done.empty", { label: told.label });
  notify(hint ? withCode((marks) => t("live.slash.done.keys", { done, hint: marks.hint }), { hint }) : done);
}

/// Esegue dal «/» l'azione dell'editor `id`: toglie «/query», applica
/// l'azione nella stessa transazione e, per le voci eseguite senza il loro
/// passo, riapre il completamento dove serve — le note dopo `[[` e `![[`, i
/// modelli nel recinto `mermaid`, il tipo del riquadro, il linguaggio del
/// codice. `params` sono gli argomenti del passo o del comando rapido;
/// `below` (⇧↵) mette il blocco sotto anche su una riga vuota. `told`: la voce
/// scelta, per l'avviso dei blocchi di testo (`TOLD_ACTIONS`). «Formula in
/// riga» apre una formula vuota col campo a fuoco, e un blocco di formula
/// appena nato il campo del suo LaTeX.
export function runSlashAction(
  view: EditorView,
  id: string,
  from: number,
  to: number,
  params: Readonly<Record<string, unknown>> = {},
  below = false,
  told?: SlashTold,
): boolean {
  const action = MARKDOWN_ACTIONS.get(id);
  const given = Object.keys(params).length > 0;
  if (id === "markdown.math" && !given && action) {
    view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: "input.complete" });
    return openInlineFormula(view) || (markdownActionState(action, view.state).enabled && action.run(view));
  }
  const base = action ? (given ? action.withParams?.(params) ?? null : action.run) : null;
  if (!action || !base) {
    view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: "input.complete" });
    return false;
  }
  let lineStart = view.state.doc.lineAt(from).from;
  const line = view.state.doc.lineAt(from);
  const left = view.state.doc.sliceString(line.from, from) + view.state.doc.sliceString(to, line.to);
  const fitted = below || slashPlace(view.state, from, to).line === "after-text" ? "below" : commandFor(id, base, left);
  if (fitted === "done") {
    view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: "input.complete" });
    return true;
  }
  const under = BLOCK_ACTIONS.has(id) && fitted === "below";
  const table = under ? tableAt(view.state, lineStart) : null;
  const tableEnd = table && view.state.doc.lineAt(table.to).number;
  const placed = under ? onNewLineBelow(placedApart(id, base)) : fitted === "below" ? base : fitted;
  const command = id === "markdown.mathblock" && !given ? openingMathBlock(view, placed) : placed;
  const ran = removeThenRun(view, from, to, (target) =>
    markdownActionState(action, target.state).enabled && command(target));
  // Il blocco è sotto la riga vuota che lo stacca dalla tabella.
  if (ran && tableEnd !== null) lineStart = view.state.doc.line(tableEnd + 1).from;
  if (ran && told && TOLD_ACTIONS.has(id)) tellSlashDone(told, under);
  if (!ran || given) return ran;
  if (id === "markdown.callout" || id === "markdown.codeblock") {
    // Il tipo e il linguaggio stanno sulla prima riga del blocco, che comincia
    // dove cominciava la riga del «/», o sulla riga dopo se è nato sotto; una
    // riga vuota può staccarlo da una citazione sopra (`slash-place.ts`).
    const { doc } = view.state;
    let head = doc.line(doc.lineAt(lineStart).number + (under ? 1 : 0));
    while (head.text.trim() === "" && head.number < doc.lines) head = doc.line(head.number + 1);
    const at = id === "markdown.callout"
      ? (() => {
          const open = head.text.indexOf("[!");
          const close = open < 0 ? -1 : head.text.indexOf("]", open);
          return close < 0 ? null : head.from + close;
        })()
      : /^[\s>]*(?:(?:[-*+]|\d{1,9}[.)])\s+)?(?:`{3,}|~{3,})/.test(head.text) ? head.to : null;
    if (at === null) return true;
    view.dispatch({ selection: EditorSelection.cursor(at) });
  } else if (id !== "markdown.wikilink" && id !== "markdown.embed" && id !== "markdown.diagram" && id !== "markdown.mention" && id !== "markdown.date") {
    return true;
  }
  startCompletion(view);
  return true;
}

// ── La Base dal «/» ──────────────────────────────────────────────────────────
//
// «Base» (E12) crea `Nome.base` accanto alla nota, con una vista Tabella
// sulle note della cartella, e scrive `![[Nome.base#Tabella]]` al posto della
// riga del «/». Il file nasce prima: se non nasce, la nota non cambia, e il
// «/base» resta dov'era. Poi l'embed entra in una transazione sola, che un
// Annulla toglie lasciando il file, come un allegato.

/// L'azione «Base» del «/»: lo stesso id di `BASE_ENTRY` in
/// `panels/slash/entries.ts`, che la mette nel menu.
export const BASE_ACTION = "markdown.base";

/// L'azione «Lavagna» del «/» (E25, T47): crea `Nome.canvas` accanto alla
/// nota, vuota, scrive `![[Nome.canvas]]` al posto della riga del «/» e apre
/// la zona lavagna già attiva. Lo stesso id di `CANVAS_ENTRY` in
/// `panels/slash/entries.ts`.
export const CANVAS_ACTION = "markdown.canvas";

/// L'azione «Blocco di un'altra nota» del «/» (E14, T30): sceglie una nota e
/// un suo blocco, gli dà l'id se manca e scrive qui la sua trasclusione, il
/// blocco sincronizzato (`blocks/sync-to.ts`). Lo stesso id di
/// `SYNC_BLOCK_ENTRY` in `panels/slash/entries.ts`.
export const SYNC_BLOCK_ACTION = "markdown.syncblock";

// ── Il promemoria dal «/» e dalla barra ─────────────────────────────────────

/// L'azione «Promemoria» (E10, T36): lo stesso id di `REMINDER_ENTRY` in
/// `panels/slash/entries.ts` e della voce del gruppo «Compito» della barra
/// (`block-groups.ts`). Con `{date, time}` («/promemoria venerdì 9») scrive
/// il promemoria; senza, apre la scelta del giorno e dell'ora.
export const REMINDER_ACTION = "markdown.reminder";

/// L'azione «Scadenza» del gruppo «Compito» della barra e di «Cambia la
/// data…» nel menu della scadenza (#134): apre la scelta del giorno, che
/// scrive `📅 AAAA-MM-GG` sul compito (`due-picker.ts`).
export const DUE_ACTION = "markdown.due";

/// Gli argomenti dell'azione, se sono un promemoria scritto bene.
export function reminderParams(params: Readonly<Record<string, unknown>>): ReminderTime | null {
  const date = params["date"];
  const time = params["time"];
  if (typeof date !== "string" || typeof time !== "string") return null;
  return reminderTimeOf(`${date} ${time}`);
}

/// Toglie il «/…» fra `from` e `to`, fa della riga un compito se non lo è
/// (come «Lista di cose da fare») e, con `when`, ci scrive il promemoria:
/// una modifica sola, un passo d'annullamento. Restituisce la posizione del
/// compito, per aprirci sopra la scelta; `null` se lì non può esserci un
/// compito (sola lettura, un blocco di codice), e allora toglie soltanto il
/// «/…».
export function reminderHere(view: EditorView, from: number, to: number, when: ReminderTime | null): number | null {
  if (view.state.readOnly) return null;
  const removal = view.state.update({ changes: { from, to }, selection: EditorSelection.cursor(from) });
  let state = removal.state;
  let changes = removal.changes;
  if (!reminderTaskAt(state, from)) {
    let made: Transaction | null = null;
    const toggle = MARKDOWN_ACTIONS.get("markdown.list.task");
    const ran = toggle && markdownActionState(toggle, state).enabled
      && toggle.run({ state, dispatch: (tr) => { made = tr; } });
    const task = made as Transaction | null;
    if (!ran || !task) {
      if (from < to) view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: "input.complete" });
      return null;
    }
    state = task.state;
    changes = changes.compose(task.changes);
  }
  const at = changes.mapPos(from, 1);
  const found = reminderTaskAt(state, at);
  if (!found) return null;
  const spec = when ? writeReminder(state, found, when) : null;
  if (spec) {
    const written = state.update(spec);
    changes = changes.compose(written.changes);
    state = written.state;
  }
  const cursor = when ? state.doc.lineAt(changes.mapPos(from, 1)).to : changes.mapPos(from, 1);
  view.dispatch({
    changes,
    selection: EditorSelection.cursor(Math.min(cursor, state.doc.length)),
    scrollIntoView: true,
    userEvent: "input.complete",
  });
  return view.state.doc.lineAt(Math.min(changes.mapPos(from, 1), view.state.doc.length)).from;
}

/// Un nome di file non supera 255 byte, `.base` compreso.
const BASE_FILE_BYTES = 255;

/// Ciò che serve per creare dal «/» la Base o la lavagna: la superficie lo dà
/// col registro dei comandi (`base.create`, `canvas.create`), i test con un
/// finto. Il nome proposto, la cartella e il testo del file sono del comando,
/// gli stessi della palette e dei menu «Nuovo» (UX-046).
export interface NewBasePort {
  /// La nota: il file nasce nella sua cartella.
  readonly note: string;
  /// Il file che il comando farebbe nascere in `folder` senza un nome (la
  /// sua simulazione): il nome da proporre.
  propose(folder: string): Promise<string>;
  /// Fa nascere il file `name` (con l'estensione) in `folder` col comando,
  /// con gli argomenti in più del tipo (`extra`): l'id del file nato. Un nome
  /// preso rifiuta con `already_exists`, e non scrive niente.
  create(folder: string, name: string, extra: Readonly<Record<string, string>>): Promise<string>;
  /// Il documento che un wikilink a `page` raggiunge dalla nota, o `null`.
  resolve(page: string): Promise<string | null>;
  /// Chiede il nome, con `proposal` già scritto; `taken` è il nome appena
  /// rifiutato perché c'era già. `null` se l'utente rinuncia.
  ask(proposal: string, taken: string | null): Promise<string | null>;
  /// La nota si può ancora scrivere (aperta, non in sola lettura).
  writable(): boolean;
  /// Dice all'utente che cosa non è andato.
  notify(message: string, tone?: "info" | "guasto"): void;
}

/// Il nome di una Base come lo scrive l'utente, pulito: senza `.base` e
/// senza i caratteri che romperebbero il link (`# | ^ [ ]`) o il nome del
/// file su un sistema (`/ \ : * ? " < >`). Vuoto se non resta niente. Con
/// `extension` lo stesso per un altro file nato dal «/» (`canvas`, T47).
export function baseStem(name: string, extension = "base"): string {
  return name
    .replace(new RegExp(`\\.${extension}\\s*$`, "i"), "")
    .replace(/[\\/#|^[\]:*?"<>\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");
}

/// `stem` accorciato perché il file stia in 255 byte con `.extension`.
export function baseName(stem: string, extension = "base"): string {
  const encoder = new TextEncoder();
  const room = BASE_FILE_BYTES - encoder.encode(`.${extension}`).byteLength;
  let kept = "";
  let used = 0;
  for (const char of stem) {
    const width = encoder.encode(char).byteLength;
    if (used + width > room) break;
    used += width;
    kept += char;
  }
  return kept.trimEnd();
}

/// L'embed della vista `view` della Base `name`.
export function baseEmbed(name: string, view: string): string {
  return `![[${name}.base#${view}]]`;
}

/// Dove va l'embed, e dove il cursore, togliendo `from..to` (il «/query»,
/// vuoto se la Base arriva da un menu): da solo sulla riga, se la riga ha
/// soltanto il «/»; altrimenti in un paragrafo nuovo sotto. Sempre staccato
/// da una riga vuota dal testo intorno, perché sia un blocco suo. Il cursore
/// va oltre la Base, perché in Live la si veda e non il suo sorgente: al
/// testo che segue o, in fondo alla nota, su una riga nuova dove scrivere.
/// `embed` è dove comincia l'embed, nel testo dopo la modifica.
export function baseInsertion(state: EditorState, from: number, to: number, embed: string): { from: number; to: number; insert: string; cursor: number; embed: number } {
  const line = state.doc.lineAt(from);
  const end = Math.max(to, from);
  const rest = state.doc.sliceString(line.from, from) + state.doc.sliceString(end, line.to);
  // I conti con "\n", che è una posizione; nella nota entra coi suoi a capo.
  const br = "\n";
  // Le righe vuote dopo la riga diventano una sola, quella che stacca la Base.
  let until = line.to;
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const next = state.doc.line(n);
    if (next.text.trim() !== "") break;
    until = next.to;
  }
  const last = until === state.doc.length;
  const prev = line.number > 1 ? state.doc.line(line.number - 1).text : null;
  const kept = rest.trim() === "" ? "" : rest.replace(/\s+$/, "");
  const head = kept !== "" ? `${kept}${br}${br}` : prev !== null && prev.trim() !== "" ? br : "";
  // In fondo alla nota la riga dove scrivere; altrimenti la riga vuota prima
  // del testo che segue, che resta dov'è.
  const insert = `${head}${embed}${br}${last ? br : ""}`;
  return { from: line.from, to: until, insert: withLineBreaks(state, insert), cursor: line.from + insert.length + (last ? 0 : br.length), embed: line.from + head.length };
}

/// Lo scorrimento dopo un embed scritto dal «/» (la Base, il blocco
/// sincronizzato): si guarda dove l'embed comincia, non il cursore oltre lui.
/// L'altezza dell'embed arriva quando la sua resa è pronta, e uno scorrimento
/// al cursore misurato prima o dopo lasciava la nota ferma oppure la portava
/// in fondo all'embed, secondo chi arrivava primo. La riga prima dell'embed è
/// testo: la sua altezza c'è già.
export function revealEmbed(embed: number): StateEffect<unknown> {
  return EditorView.scrollIntoView(Math.max(0, embed - 1), { y: "nearest" });
}

/// Le Basi in attesa del nome o del file: dove sta il loro «/query», seguito
/// attraverso le modifiche che arrivano nel frattempo.
const trackBase = StateEffect.define<{ readonly id: number; readonly from: number; readonly to: number } | { readonly id: number; readonly drop: true }>();
const pendingBases = StateField.define<ReadonlyMap<number, { readonly from: number; readonly to: number }>>({
  create: () => new Map(),
  update(value, tr) {
    let next = value;
    if (tr.docChanged && value.size > 0) {
      next = new Map([...value].map(([id, range]) => {
        const from = tr.changes.mapPos(range.from, 1);
        return [id, { from, to: Math.max(from, tr.changes.mapPos(range.to, -1)) }];
      }));
    }
    for (const effect of tr.effects) {
      if (!effect.is(trackBase)) continue;
      const copy = new Map(next);
      if ("drop" in effect.value) copy.delete(effect.value.id);
      else copy.set(effect.value.id, { from: effect.value.from, to: effect.value.to });
      next = copy;
    }
    return next;
  },
});

let baseIds = 0;

/// Un «/query» seguito mentre un gesto del «/» aspetta l'host (la Base, il
/// blocco di un'altra nota): `range` dice dove sta adesso, `drop` smette di
/// seguirlo. Su un editor chiuso CodeMirror aggiorna soltanto lo stato.
export interface TrackedSlash {
  range(): { readonly from: number; readonly to: number } | null;
  drop(): void;
}

export function trackSlashRange(view: EditorView, from: number, to: number): TrackedSlash {
  const id = ++baseIds;
  if (view.state.field(pendingBases, false) === undefined) {
    view.dispatch({ effects: StateEffect.appendConfig.of(pendingBases) });
  }
  view.dispatch({ effects: trackBase.of({ id, from, to }) });
  return {
    range: () => view.state.field(pendingBases, false)?.get(id) ?? null,
    drop: () => view.dispatch({ effects: trackBase.of({ id, drop: true }) }),
  };
}

function alreadyExists(error: unknown): boolean {
  return typeof error === "object" && error !== null && "kind" in error && (error as { kind: unknown }).kind === "already_exists";
}

/// Il nome di un file senza cartella né estensione: «Libri/Base 1.base» è
/// «Base 1».
function stemOf(doc: string, extension: string): string {
  const name = doc.slice(doc.lastIndexOf("/") + 1);
  return name.toLowerCase().endsWith(`.${extension}`) ? name.slice(0, -extension.length - 1) : name;
}

/// La pagina con cui l'embed nomina il file nato: il nome nudo se dalla nota
/// raggiunge proprio lui, altrimenti il path, perché un omonimo più vicino
/// alla radice (o un indice che non lo sa ancora) non prenda il suo posto.
async function linkPage(port: NewBasePort, doc: string, extension: string): Promise<string> {
  const stem = stemOf(doc, extension);
  const reached = await port.resolve(`${stem}.${extension}`).catch(() => null);
  return reached === doc ? stem : doc.slice(0, doc.length - extension.length - 1);
}

/// Ciò che distingue un file nato dal «/» da un altro: la Base (E12) e la
/// lavagna (T47) passano dallo stesso gesto.
interface NewFileKind {
  /// L'estensione, senza punto.
  readonly extension: string;
  /// Gli argomenti del comando oltre al nome e alla cartella.
  readonly extra: Readonly<Record<string, string>>;
  /// L'embed del file nominato da `page` (senza estensione).
  embed(page: string): string;
  /// Le frasi per l'errore e per il file rimasto senza embed.
  failed(name: string, reason: string): string;
  orphan(name: string): string;
}

/// Il gesto comune: propone il nome che il comando darebbe, lo chiede, fa
/// nascere il file col comando nella cartella della nota e scrive l'embed al
/// posto di `from..to`. L'inizio della riga dell'embed scritto, o `null` se
/// l'embed non è entrato nella nota.
async function createFileHere(view: EditorView, from: number, to: number, port: NewBasePort, kind: NewFileKind): Promise<number | null> {
  const { extension } = kind;
  const tracked = trackSlashRange(view, from, to);
  try {
    const cut = port.note.lastIndexOf("/");
    const folder = cut < 0 ? "" : port.note.slice(0, cut);
    let proposal = stemOf(await port.propose(folder), extension);
    let taken: string | null = null;
    for (;;) {
      const answer = await port.ask(proposal, taken);
      if (answer === null || !port.writable()) return null;
      const name = baseName(baseStem(answer, extension) || proposal, extension);
      let doc: string;
      try {
        // Con l'estensione scritta: «Spesa.md» diventa «Spesa.md.base», il
        // nome che l'utente ha scritto, e non un altro formato.
        doc = await port.create(folder, `${name}.${extension}`, kind.extra);
      } catch (error) {
        if (!alreadyExists(error)) {
          port.notify(kind.failed(name, errorText(error)));
          return null;
        }
        // Il nome c'è già nella cartella: il comando propone il primo libero.
        taken = name;
        proposal = stemOf(await port.propose(folder), extension);
        continue;
      }
      const page = await linkPage(port, doc, extension);
      const range = tracked.range();
      if (!range || !port.writable()) {
        port.notify(kind.orphan(stemOf(doc, extension)));
        return null;
      }
      const embed = kind.embed(page);
      const at = baseInsertion(view.state, range.from, range.to, embed);
      view.dispatch({
        changes: { from: at.from, to: at.to, insert: at.insert },
        selection: EditorSelection.cursor(at.cursor),
        effects: revealEmbed(at.embed),
        userEvent: "input.complete",
      });
      view.focus();
      // L'embed sta dopo ciò che restava della riga del «/».
      return view.state.doc.lineAt(Math.min(at.embed, view.state.doc.length)).from;
    }
  } finally {
    // Anche su un editor già chiuso: CodeMirror allora aggiorna solo lo stato.
    tracked.drop();
  }
}

/// Crea la Base dal «/» (o da un menu, con `from === to` sul cursore) con
/// `base.create`, la strada della palette e dei menu «Nuovo»: chiede il nome,
/// fa nascere il file accanto alla nota e scrive l'embed al posto di
/// `from..to`. La vista ha il nome che l'embed nomina, detto al comando.
/// `true` se l'embed è entrato nella nota. Non tiene ferma la finestra:
/// aspetta il nome e l'host, e intanto la nota resta scrivibile.
export async function createBaseHere(view: EditorView, from: number, to: number, port: NewBasePort): Promise<boolean> {
  const viewName = liveStrings.t("base.new.view");
  const line = await createFileHere(view, from, to, port, {
    extension: "base",
    extra: { view: viewName },
    embed: (page) => baseEmbed(page, viewName),
    failed: (name, reason) => liveStrings.t("base.new.failed", { name, reason }),
    orphan: (name) => liveStrings.t("base.new.orphan", { name }),
  });
  return line !== null;
}

/// L'embed della lavagna `name`.
export function canvasEmbed(name: string): string {
  return `![[${name}.canvas]]`;
}

/// Crea la lavagna dal «/» (T47) come la Base, con `canvas.create`: chiede il
/// nome, fa nascere la lavagna vuota accanto alla nota, scrive l'embed al
/// posto di `from..to`. L'inizio della riga dell'embed, per attivarne la
/// scheda, o `null` se l'embed non è entrato nella nota.
export async function createCanvasHere(view: EditorView, from: number, to: number, port: NewBasePort): Promise<number | null> {
  return createFileHere(view, from, to, port, {
    extension: "canvas",
    extra: {},
    embed: canvasEmbed,
    failed: (name, reason) => liveStrings.t("canvas.new.failed", { name, reason }),
    orphan: (name) => liveStrings.t("canvas.new.orphan", { name }),
  });
}

// ── I completamenti che una voce riapre ──────────────────────────────────────

/// Il tipo di un callout che si sta scrivendo: `> [!` e la parola fino al
/// cursore, con la `]` dopo o ancora da scrivere.
export function calloutTypeContext(before: string): ContextMatch | null {
  const match = /^([\s>]*>\s*\[!)([A-Za-z-]*)$/.exec(before);
  return match ? { from: match[1]!.length, query: match[2]! } : null;
}

/// Dopo un callout appena scritto il tipo è scelto (`note`), ed è il
/// completamento a proporre gli altri. Il cursore poi va nel corpo.
export function calloutTypeSource(): CompletionSource {
  return (ctx) => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const match = calloutTypeContext(ctx.state.doc.sliceString(line.from, ctx.pos));
    if (!match || (match.query === "" && !ctx.explicit)) return null;
    const from = line.from + match.from;
    const word = /^[A-Za-z-]*/.exec(ctx.state.doc.sliceString(ctx.pos, line.to))![0];
    const query = ctx.explicit ? "" : match.query.toLowerCase();
    const options = CALLOUT_TYPES.filter((type) => type.startsWith(query)).map((type): Completion => ({
      label: type,
      type: "keyword",
      apply: (view, _completion, at, to) => {
        const next = view.state.doc.lineAt(at).number < view.state.doc.lines ? view.state.doc.line(view.state.doc.lineAt(at).number + 1) : null;
        const body = next && /^\s*>/.test(next.text) ? next.to - (to - at) + type.length : null;
        view.dispatch({
          changes: { from: at, to, insert: type },
          selection: EditorSelection.cursor(body ?? at + type.length),
          userEvent: "input.complete",
        });
      },
    }));
    if (options.length === 0) return null;
    return { from, to: ctx.pos + word.length, options, filter: false };
  };
}

/// Il linguaggio di un recinto: la riga d'apertura, fino al cursore, e niente
/// dopo.
export function codeLanguageContext(before: string, after: string): ContextMatch | null {
  const match = /^([\s>]*(?:`{3,}|~{3,}))([\w+#.-]*)$/.exec(before);
  if (!match || after.trim() !== "") return null;
  return { from: match[1]!.length, query: match[2]! };
}

/// Il linguaggio si sceglie sulla riga d'apertura di un recinto; scelto, il
/// cursore scende nel corpo.
export function codeLanguageSource(): CompletionSource {
  return (ctx) => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const match = codeLanguageContext(ctx.state.doc.sliceString(line.from, ctx.pos), ctx.state.doc.sliceString(ctx.pos, line.to));
    if (!match || (match.query === "" && !ctx.explicit)) return null;
    // Una riga di chiusura non sceglie un linguaggio: serve un recinto aperto
    // che cominci qui.
    let node: SyntaxNode | null = syntaxTree(ctx.state).resolveInner(ctx.pos, -1);
    while (node && node.name !== "FencedCode") node = node.parent;
    if (!node || ctx.state.doc.lineAt(node.from).number !== line.number) return null;
    const query = match.query.toLowerCase();
    const options = CODE_LANGUAGES.filter((language) => language.startsWith(query)).map((language): Completion => ({
      label: language,
      type: "keyword",
      apply: (view, _completion, from, to) => {
        // Scelto il linguaggio si scende nel corpo come con Invio, che con il
        // menu aperto è il tasto della scelta: un recinto ancora senza
        // chiusura la riceve (`closeFenceEnter`), in un passo d'annullamento
        // solo. Prima il cursore restava in fondo all'apertura, e ciò che si
        // scriveva dopo si attaccava al linguaggio (IMP-6107).
        const chosen = view.state.update({ changes: { from, to, insert: language } });
        const end = chosen.state.doc.lineAt(from).to;
        const entered: Transaction[] = [];
        // Il cursore in fondo all'apertura è soltanto il punto da cui
        // `closeFenceEnter` parte: senza filtri, perché quello dei recinti
        // nascosti (`code-block.ts`) lo porterebbe nel corpo, alla riga dopo,
        // e a metà nota il recinto restava senza chiusura e Invio si mangiava
        // la riga vuota sotto.
        closeFenceEnter({ state: chosen.state.update({ selection: EditorSelection.cursor(end), filter: false }).state, dispatch: (tr) => entered.push(tr) });
        const opened = entered[0] ?? null;
        const here = chosen.state.doc.lineAt(from);
        const below = here.number < chosen.state.doc.lines ? chosen.state.doc.line(here.number + 1).from : end;
        view.dispatch({
          changes: opened ? chosen.changes.compose(opened.changes) : chosen.changes,
          selection: opened ? opened.selection : EditorSelection.cursor(below),
          scrollIntoView: true,
          userEvent: "input.complete",
        });
      },
    }));
    if (options.length === 0) return null;
    return { from: line.from + match.from, to: ctx.pos, options, filter: false };
  };
}
