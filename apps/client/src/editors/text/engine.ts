import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  StateEffect,
  Text,
  Transaction,
  type Extension,
  type StateCommand,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
  type Command,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import {
  bracketMatching,
  foldAll,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxTree,
  unfoldAll,
} from "@codemirror/language";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  moveCompletionSelection,
} from "@codemirror/autocomplete";
import { clipboardNeedsFocus } from "./clipboard-focus";
import { selectionColumnFit } from "./selection-fit";
import {
  defaultKeymap,
  history as nativeHistory,
  historyKeymap,
  indentWithTab,
  redo as nativeRedo,
  undo as nativeUndo,
  undoDepth,
  redoDepth,
} from "@codemirror/commands";
import { highlightSelectionMatches, openSearchPanel } from "@codemirror/search";
import type { SyntaxNode } from "@lezer/common";
import { vim } from "@replit/codemirror-vim";
import { insertedLineBreaks, openedFrom, sourceEffect, sourceOffset, sourceText } from "./line-breaks";
import { vimLines } from "./vim-lines";
import { lintKeymap } from "@codemirror/lint";
import { currentTheme as getCurrentTheme, type Theme } from "../../theme/theme";
import { byteToNormalizedCharIndices, charToByteIndices } from "../../rules/offsets";
import { onLanguage, t } from "../../i18n/strings";
import { editorPhrases } from "./phrases";
import { settings } from "../../host/query";
import { api } from "../../host/ipc";
import { errorText } from "../../host/errors";
import { showContextMenu } from "../../ui/menu";
import { notify } from "../../ui/notify";
import { onEvent } from "../../state/kernel";
import type { Teardown } from "../../ui/lifetime";
import { editorTheme } from "./theme";
import { keepEditorStylesSteady } from "./steady-styles";
import { HistoryFootprints } from "./history-footprints";
import { smartLists } from "./smart-lists";
import { propertiesDisplay, propertiesDisplayOf, type PropertiesDisplay } from "./properties-display";
import { liveGuide, liveReveal, MATH_DOLLAR_SETTING, MATH_HELP_SETTING, MATH_SOURCE_SETTING, mathClassic, mathDollar, mathHelp, mathHelpOf, mathSource, revealPolicyOf, type MathHelp, type RevealPolicy } from "./live-reveal";
import { pasteHtml } from "./paste-html";
import { indentGuides } from "./indent-guides";
import { searchKeys } from "./search-keys";
import { softCursor } from "./soft-cursor";
import { typewriter } from "./typewriter";
import { cursorBlock, refreshCursorBlock } from "./cursor-block";
import { concentrating, onConcentration } from "../../state/concentration";
import { EDITOR_TAB_FOCUS_KEY } from "../core/tab-exit";
import { tabExitOnEscape, tabMovesFocus, vimOwnsEscape } from "./tab-exit";
import { pageNonce } from "../../ui/stylesheets";
import {
  operationFromText,
  tryApplyOperation,
  type DocumentUpdate,
  type EditorChange,
  type TextEdit,
  type TextOperation,
} from "../core/text-operation";
import type { EditorSelections } from "../core/registry";

/// Ancoraggio di scroll che non tocca selezione né cronologia.
export interface ScrollAnchor {
  readonly offset: number;
  readonly top: number;
}

/// Dove sta il cursore principale, per le scorciatoie a carattere di un
/// profilo (la palette slash). Il motore non sa quali costrutti di una
/// grammatica siano testo letterale: dà i nomi dei nodi e il profilo decide.
export interface CursorContext {
  /// La selezione principale è vuota.
  readonly empty: boolean;
  /// La riga del cursore fino al cursore.
  readonly lineBefore: string;
  /// I nomi dei nodi dell'albero sintattico che contengono il cursore, dal
  /// più interno.
  readonly nodes: readonly string[];
  /// La posizione del cursore, per `insertAt`.
  readonly head: number;
}

export interface TextEngineOptions {
  onChange(change: EditorChange): void;
  onSelectionChange(): void;
  readonly extensions?: () => Extension;
  readonly theme?: Theme;
  /// Un campo incorporato in un'altra superficie (la barra delle formule,
  /// l'editor di una cella) non è un documento: ha una disposizione fissa,
  /// senza margine dei numeri, vim né controllo ortografico, e non legge le
  /// preferenze di scrittura `editor.*`.
  readonly field?: boolean;
}
// Mirrors the core machine settings read by every mounted text surface.
export const EDITOR_SPELLCHECK_KEY = "editor.spellcheck";
export const EDITOR_VIM_KEY = "editor.vim";
export const EDITOR_LINE_NUMBERS_KEY = "editor.line-numbers";
export const EDITOR_LINE_WRAP_KEY = "editor.line-wrap";
export const EDITOR_INDENT_KEY = "editor.indent";
export const EDITOR_CLOSE_BRACKETS_KEY = "editor.close-brackets";
export const EDITOR_FOLD_GUTTER_KEY = "editor.fold-gutter";
export const EDITOR_SMART_LISTS_KEY = "editor.smart-lists";
export const EDITOR_PASTE_HTML_KEY = "editor.paste-html";
export const EDITOR_INDENT_GUIDES_KEY = "editor.indent-guides";
export const EDITOR_CURSOR_BLINK_KEY = "editor.cursor-blink";
export const EDITOR_SOFT_CURSOR_KEY = "editor.soft-cursor";
export const EDITOR_TYPEWRITER_KEY = "editor.typewriter";
export const EDITOR_RTL_KEY = "editor.rtl";
export const EDITOR_PROPERTIES_KEY = "editor.properties";
export const EDITOR_LIVE_REVEAL_KEY = "editor.live-reveal";
export const EDITOR_LIVE_GUIDE_KEY = "editor.live-guide";
export const EDITOR_MATH_SOURCE_KEY = MATH_SOURCE_SETTING;
export const EDITOR_MATH_HELP_KEY = MATH_HELP_SETTING;
export const EDITOR_MATH_DOLLAR_KEY = MATH_DOLLAR_SETTING;
const INPUT_KEYS = new Set([
  EDITOR_SPELLCHECK_KEY,
  EDITOR_VIM_KEY,
  EDITOR_LINE_NUMBERS_KEY,
  EDITOR_LINE_WRAP_KEY,
  EDITOR_INDENT_KEY,
  EDITOR_CLOSE_BRACKETS_KEY,
  EDITOR_FOLD_GUTTER_KEY,
  EDITOR_SMART_LISTS_KEY,
  EDITOR_PASTE_HTML_KEY,
  EDITOR_INDENT_GUIDES_KEY,
  EDITOR_CURSOR_BLINK_KEY,
  EDITOR_SOFT_CURSOR_KEY,
  EDITOR_TYPEWRITER_KEY,
  EDITOR_RTL_KEY,
  EDITOR_PROPERTIES_KEY,
  EDITOR_LIVE_REVEAL_KEY,
  EDITOR_LIVE_GUIDE_KEY,
  EDITOR_MATH_SOURCE_KEY,
  EDITOR_MATH_HELP_KEY,
  EDITOR_MATH_DOLLAR_KEY,
  EDITOR_TAB_FOCUS_KEY,
]);

/// Come si dispone il testo: numeri di riga (visibili solo in Sorgente, Live
/// nasconde il margine), a capo, e l'unità di rientro. I default sono quelli
/// che la superficie aveva prima che fossero impostazioni.
interface LayoutPreferences {
  readonly lineNumbers: boolean;
  readonly lineWrap: boolean;
  readonly indent: string;
  /// Chiude da sé parentesi, virgolette e simboli; e il margine con le frecce
  /// per piegare. Due interruttori della pagina Editor, di questa macchina.
  readonly closeBrackets: boolean;
  readonly foldGutter: boolean;
  /// `Invio` che continua gli elenchi.
  readonly smartLists: boolean;
  /// L'HTML incollato diventa Markdown.
  readonly pasteHtml: boolean;
  /// Righe di rientro nel margine sinistro del testo.
  readonly indentGuides: boolean;
  /// Il cursore lampeggia. Di serie sta fermo: un segno che si accende e si
  /// spegne accanto al testo è moto dentro il foglio.
  readonly cursorBlink: boolean;
  /// Nei Blocchi il cursore scivola fra due posizioni (N13). Di serie salta.
  readonly softCursor: boolean;
  /// La macchina da scrivere: la riga del cursore resta a metà del foglio
  /// (`typewriter.ts`). Spenta di serie.
  readonly typewriter: boolean;
  /// Il testo va da destra a sinistra.
  readonly rtl: boolean;
  /// Come Live mostra il frontmatter (`properties-display.ts`).
  readonly properties: PropertiesDisplay;
  /// Quanto della sintassi si vede in Live (`live-reveal.ts`).
  readonly reveal: RevealPolicy;
  /// La guida della Live: stile in sospeso e chiusura in grigio.
  readonly guide: boolean;
  /// Le formule mostrano il loro LaTeX invece di toccarsi (T60).
  readonly mathSource: boolean;
  /// Quanto aiuta il campo del LaTeX (T63).
  readonly mathHelp: MathHelp;
  /// Il dollaro scritto apre una formula in riga (spento di serie).
  readonly mathDollar: boolean;
  /// Tab e Maiusc+Tab spostano il fuoco invece di rientrare (`tab-exit.ts`).
  readonly tabFocus: boolean;
}
const DEFAULT_LAYOUT: LayoutPreferences = {
  lineNumbers: true,
  lineWrap: true,
  indent: "2",
  closeBrackets: true,
  foldGutter: true,
  smartLists: true,
  pasteHtml: true,
  indentGuides: false,
  cursorBlink: false,
  softCursor: false,
  typewriter: false,
  rtl: false,
  properties: "visible",
  reveal: "elemento",
  guide: true,
  mathSource: false,
  mathHelp: "piene",
  mathDollar: false,
  tabFocus: false,
};
// Un campo è una riga sola che non si piega: niente numeri e niente margine
// delle pieghe, che lascerebbe una striscia vuota a sinistra del testo.
/// Le preferenze d'ingresso lette dall'ultima vista: la vista nuova parte da
/// queste invece che dai valori di serie, così chi ha cambiato un'impostazione
/// non vede la nota disegnata prima in un modo e poi nell'altro. La rilettura
/// asincrona resta e corregge, se nel frattempo qualcosa è cambiato.
interface InputPreferences {
  readonly layout: LayoutPreferences;
  readonly vim: boolean;
  readonly spellcheck: boolean;
}
let lastInput: InputPreferences | null = null;

function sameLayout(a: LayoutPreferences, b: LayoutPreferences): boolean {
  return a.lineNumbers === b.lineNumbers
      && a.lineWrap === b.lineWrap
      && a.indent === b.indent
      && a.closeBrackets === b.closeBrackets
      && a.foldGutter === b.foldGutter
      && a.smartLists === b.smartLists
      && a.pasteHtml === b.pasteHtml
      && a.indentGuides === b.indentGuides
      && a.cursorBlink === b.cursorBlink
      && a.softCursor === b.softCursor
      && a.typewriter === b.typewriter
      && a.rtl === b.rtl
      && a.properties === b.properties
      && a.reveal === b.reveal
      && a.guide === b.guide
      && a.mathSource === b.mathSource
      && a.mathHelp === b.mathHelp
      && a.mathDollar === b.mathDollar
      && a.tabFocus === b.tabFocus;
}

const FIELD_LAYOUT: LayoutPreferences = { ...DEFAULT_LAYOUT, lineNumbers: false, foldGutter: false };

/// Il segno di piega: «⌄» dove la riga si può piegare, «›» dove è piegata.
/// La pelle lo tiene nascosto finché non si passa sul margine, tranne quando
/// la riga è piegata: è lì che c'è qualcosa da riaprire.
function foldMarker(open: boolean): HTMLElement {
  const marker = document.createElement("span");
  marker.dataset.fold = open ? "open" : "folded";
  marker.title = t(open ? "editor.cm.fold_line" : "editor.cm.unfold_line");
  marker.textContent = open ? "⌄" : "›";
  return marker;
}

/// Vim, e il suo Esc. In modo normale, senza niente in sospeso, Vim lascia
/// passare Esc; in concentrazione la shell ne uscirebbe a ogni Esc dato per
/// abitudine. Con Vim acceso, Esc nell'editor resta di Vim: lo prende qui
/// per ultimo, e si esce dalla concentrazione con «Esci» nella banda o col
/// comando (T24).
function vimInput(): Extension {
  return [vim(), vimLines(), vimOwnsEscape.of(true), Prec.lowest(keymap.of([{ key: "Escape", run: () => concentrating() }]))];
}

function layoutExtensions(layout: LayoutPreferences): Extension {
  const unit = layout.indent === "tab" ? "\t" : layout.indent === "4" ? "    " : "  ";
  return [
    layout.lineNumbers ? lineNumbers() : [],
    layout.lineWrap ? EditorView.lineWrapping : [],
    indentUnit.of(unit),
    layout.foldGutter ? foldGutter({ markerDOM: foldMarker }) : [],
    smartLists.of(layout.smartLists),
    pasteHtml.of(layout.pasteHtml),
    propertiesDisplay.of(layout.properties),
    liveReveal.of(layout.reveal),
    liveGuide.of(layout.guide),
    mathSource.of(layout.mathSource),
    mathHelp.of(layout.mathHelp),
    mathDollar.of(layout.mathDollar),
    tabMovesFocus.of(layout.tabFocus),
    layout.indentGuides ? indentGuides : [],
    // Il facet tiene la cadenza più breve fra quelle dichiarate: lo zero vince
    // sui 1200 ms di `drawSelection()`, e un'animazione di zero ms non spegne
    // mai il cursore.
    layout.cursorBlink ? [] : drawSelection({ cursorBlinkRate: 0 }),
    softCursor.of(layout.softCursor),
    typewriter.of(layout.typewriter),
    // Sopra il `dir: "auto"` di sempre, che altrimenti vince: un documento che
    // comincia in latino (il frontmatter) partirebbe da sinistra.
    layout.rtl ? Prec.highest(EditorView.contentAttributes.of({ dir: "rtl" })) : [],
    layout.closeBrackets ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : [],
  ];
}

/// Quanti passi tiene la storia di una superficie di testo. Quella di
/// CodeMirror ne tiene 100 (`minDepth`) se non le si dice altro, e oltre butta
/// via i più vecchi senza dirlo: dopo molti tasti lenti l'annulla non tornava
/// più al testo aperto, e il salvataggio portava sul disco lo stato a metà.
/// Diecimila come la storia dei documenti Word (`RICH_HISTORY_DEPTH`): ore di
/// scrittura un gesto alla volta; un passo tiene soltanto le modifiche
/// inverse e le selezioni, non una copia del testo.
export const TEXT_HISTORY_DEPTH = 10_000;

type ApplyOrigin = "user" | "sync" | "undo" | "redo" | "replace";

export class TextEngine {
  private readonly profile = new Compartment();
  private readonly theme = new Compartment();
  private readonly readOnly = new Compartment();
  private readonly historyCompartment = new Compartment();
  private readonly vimCompartment = new Compartment();
  private readonly spellcheckCompartment = new Compartment();
  private readonly layoutCompartment = new Compartment();
  private readonly phrasesCompartment = new Compartment();
  private readonly nativeHistoryExtension = nativeHistory({
    minDepth: TEXT_HISTORY_DEPTH,
    newGroupDelay: 500,
  });
  private readonly originAnnotation = Annotation.define<ApplyOrigin>();
  private readonly footprints = new HistoryFootprints();
  private readonly options: TextEngineOptions;
  private readonly listener: Extension;
  private readonly stopLanguage: Teardown;
  private readonly stopSettings: Teardown;
  private readonly stopGutterMenu: Teardown;
  private readonly stopConcentration: Teardown;
  private settingsGeneration = 0;
  private vimEnabled = false;
  private spellcheckEnabled = true;
  private appliedVim = false;
  private appliedSpellcheck = true;
  private layout: LayoutPreferences = DEFAULT_LAYOUT;
  private appliedLayout: LayoutPreferences = DEFAULT_LAYOUT;
  private pendingInput = false;
  private applyOrigin: ApplyOrigin = "user";
  private readOnlyEnabled = false;
  private disposed = false;
  private scrollFrame: number | null = null;
  private scrollEpoch = 0;
  private currentTheme: Theme;
  private view: EditorView;

  public constructor(parent: HTMLElement, options: TextEngineOptions) {
    this.options = options;
    if (options.field === true) {
      this.layout = this.appliedLayout = FIELD_LAYOUT;
      this.spellcheckEnabled = this.appliedSpellcheck = false;
    } else if (lastInput) {
      this.layout = this.appliedLayout = lastInput.layout;
      this.vimEnabled = this.appliedVim = lastInput.vim;
      this.spellcheckEnabled = this.appliedSpellcheck = lastInput.spellcheck;
    }
    this.currentTheme = options.theme ?? getCurrentTheme();
    this.listener = EditorView.updateListener.of((update) => this.handleUpdate(update));
    this.view = new EditorView({
      parent,
      state: EditorState.create({ extensions: this.extensions() }),
    });
    keepEditorStylesSteady(this.view);
    if (this.appliedLayout.tabFocus) this.view.setTabFocusMode(true);
    // Il solo controllo da raggiungere con Tab è lo scroller, mentre il
    // contenteditable interno resta la destinazione per il fuoco dell'editor.
    this.view.contentDOM.tabIndex = -1;
    this.view.scrollDOM.tabIndex = 0;
    this.view.scrollDOM.setAttribute("role", "document");
    if (options.field === true) {
      this.stopSettings = this.stopGutterMenu = this.stopConcentration = () => {};
    } else {
      // La concentrazione accende il blocco del cursore (`cursor-block.ts`):
      // entrando e uscendo lo si dice a questa vista, che lo ridisegna.
      this.stopConcentration = onConcentration(() => {
        if (!this.disposed) this.view.dispatch({ effects: refreshCursorBlock.of(null) });
      });
      // Il margine sta fuori dal contenteditable, dove CodeMirror non ascolta.
      const gutterMenu = (event: MouseEvent) => this.gutterMenu(event);
      this.view.dom.addEventListener("contextmenu", gutterMenu);
      this.stopGutterMenu = () => this.view.dom.removeEventListener("contextmenu", gutterMenu);
      this.stopSettings = onEvent("setting_changed", (event) => {
        if (INPUT_KEYS.has(event.key)) void this.loadInputPreferences();
      });
      void this.loadInputPreferences();
    }
    this.stopLanguage = onLanguage(() => {
      this.updateAccessibleLabels();
      if (!this.disposed) this.view.dispatch({ effects: this.phrasesCompartment.reconfigure(editorPhrases()) });
    });
    this.updateAccessibleLabels();
  }
  public setDoc(text: string): void {
    if (this.disposed) return;
    this.applyOrigin = "replace";
    try {
      this.view.setState(
        EditorState.create({ doc: text, extensions: [this.extensions(this.lineSeparator(text)), openedFrom(text, this.lineSeparator(text) ?? "\n")] }),
      );
      this.footprints.reset();
    } finally {
      this.applyOrigin = "user";
    }
    this.options.onSelectionChange();
  }

  public syncDoc(update: DocumentUpdate | string): void {
    if (this.disposed) return;
    const requested = typeof update === "string" ? { text: update, operation: null } : update;
    const separator = this.view.state.lineBreak;
    const normalizedText = requested.text.replace(/\r\n?/g, "\n");
    const current = this.view.state.doc.toString();
    const changed = current !== normalizedText;
    const source = sourceEffect(
      this.view.state,
      requested.text,
      separator === "\n" ? normalizedText : normalizedText.split("\n").join(separator),
      changed,
    );
    if (!changed) {
      // Le stesse parole con altri a capo: cambiano solo le posizioni nel file.
      if (source) this.view.dispatch({ effects: source });
      return;
    }

    let operation: TextOperation;
    if (requested.operation) {
      const candidate = tryApplyOperation(current, requested.operation);
      operation =
        candidate.kind === "applied" && candidate.text === normalizedText
          ? requested.operation
          : operationFromText(current, normalizedText);
    } else {
      operation = operationFromText(current, normalizedText);
    }
    const applied = tryApplyOperation(current, operation);
    if (applied.kind !== "applied" || applied.text !== normalizedText) return;

    const spec = {
      changes: this.operationChanges(operation, separator),
      annotations: [
        this.originAnnotation.of("sync"),
        Transaction.addToHistory.of(false),
        Transaction.remote.of(true),
      ],
      effects: source ?? [],
      userEvent: "sync",
      // Profile filters shape local input, not the session's authoritative text.
      filter: false,
    };
    let transaction: Transaction;
    try {
      transaction = this.view.state.update(spec);
    } catch {
      this.footprints.markUnknown();
      return;
    }
    if (!this.isAuthoritativeSync(transaction, normalizedText)) {
      this.footprints.markUnknown();
      return;
    }

    const unsafe = this.footprints.unknown || this.footprints.overlaps(transaction.changes);
    if (unsafe && !this.resetNativeHistory()) return;
    if (unsafe) {
      try {
        transaction = this.view.state.update(spec);
      } catch {
        this.footprints.markUnknown();
        return;
      }
      if (!this.isAuthoritativeSync(transaction, normalizedText)) {
        this.footprints.markUnknown();
        return;
      }
    }

    this.applyOrigin = "sync";
    try {
      this.view.dispatch(transaction);
    } catch {
      this.footprints.markUnknown();
    } finally {
      this.applyOrigin = "user";
    }
  }

  public undo(): boolean {
    return this.runHistory("undo");
  }

  public redo(): boolean {
    return this.runHistory("redo");
  }

  public getDoc(): string {
    return sourceText(this.view.state);
  }

  /// Apre la barra trova/sostituisci di CodeMirror, la stessa di `Mod-f` nel
  /// testo, e ci porta il fuoco: vale anche in sola lettura, dove sostituire
  /// non c'è.
  public openFind(): boolean {
    if (this.disposed) return false;
    this.view.focus();
    return openSearchPanel(this.view);
  }

  public focus(): void {
    if (!this.disposed) this.view.focus();
  }

  public revealByteOffset(byteOffset: number): void {
    if (this.disposed) return;
    const text = sourceText(this.view.state);
    const pos = byteToNormalizedCharIndices(text, [byteOffset])[0];
    // Chi riapre una nota rimette prima il posto di ieri: la sua correzione, al
    // fotogramma dopo, riporterebbe lì la pagina col cursore già qui.
    this.dropScrollCorrection();
    this.view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "start" }),
    });
    this.view.focus();
  }

  public selections(): EditorSelections {
    const text = sourceText(this.view.state);
    const { ranges, mainIndex } = this.view.state.selection;
    const endpoints = new Array<number>(ranges.length * 2);
    for (let i = 0; i < ranges.length; i += 1) {
      const range = ranges[i];
      endpoints[2 * i] = sourceOffset(this.view.state, range.from);
      endpoints[2 * i + 1] = sourceOffset(this.view.state, range.to);
    }
    const byte = charToByteIndices(text, endpoints);
    const selections = ranges.map((_, i) => {
      const from = endpoints[2 * i];
      const to = endpoints[2 * i + 1];
      return {
        start: byte[2 * i],
        end: byte[2 * i + 1],
        text: text.slice(from, to),
      };
    });
    return {
      primary: selections[mainIndex],
      secondary: selections.filter((_, i) => i !== mainIndex),
    };
  }

  public cursorContext(): CursorContext {
    const { state } = this.view;
    const main = state.selection.main;
    const line = state.doc.lineAt(main.head);
    const nodes: string[] = [];
    for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(main.head, -1); node; node = node.parent) {
      nodes.push(node.name);
    }
    const before = state.doc.sliceString(line.from, main.head);
    return { empty: main.empty, lineBefore: before, nodes, head: main.head };
  }

  /// Esegue un comando del profilo come una battuta dell'utente: la stessa
  /// via della tastiera, quindi cronologia locale e sessione. Rifiuta in sola
  /// lettura e dopo `destroy`, come ogni altra scrittura del motore.
  /// Un comando che vuole la vista e non il testo, come piegare: nessuna
  /// battuta nella cronologia, e vale anche in sola lettura.
  public runViewCommand(command: Command): boolean {
    if (this.disposed) return false;
    try {
      return command(this.view);
    } catch {
      return false;
    }
  }

  public runCommand(command: StateCommand): boolean {
    if (this.disposed || this.readOnlyEnabled) return false;
    try {
      // `state` è letto a ogni accesso: un comando che scrive dopo un'attesa
      // (la spunta di un compito ricorrente) rilegge lo stato di allora.
      const view = this.view;
      return command({ get state() { return view.state; }, dispatch: (transaction) => view.dispatch(transaction) });
    } catch {
      return false;
    }
  }

  /// Legge lo stato corrente senza toccarlo: per chi chiede se un'azione è
  /// già applicata dove sta il cursore.
  public readState<T>(read: (state: EditorState) => T): T {
    return read(this.view.state);
  }

  /// Il rettangolo del testo scelto, in coordinate della finestra, o `null` se
  /// la selezione è vuota o fuori dalla porzione disegnata.
  public selectionBox(): { left: number; top: number; right: number; bottom: number } | null {
    if (this.disposed) return null;
    const { from, to, empty } = this.view.state.selection.main;
    if (empty) return null;
    const start = this.view.coordsAtPos(from, 1);
    const end = this.view.coordsAtPos(to, -1);
    if (!start || !end) return null;
    return {
      left: Math.min(start.left, end.left),
      top: Math.min(start.top, end.top),
      right: Math.max(start.right, end.right),
      bottom: Math.max(start.bottom, end.bottom),
    };
  }

  /// Il punto in cui si scrive, in coordinate della finestra: il cursore, o il
  /// testo scelto se ce n'è. Dove ancorare un menu aperto dalla tastiera.
  public anchorBox(): { left: number; top: number; right: number; bottom: number } | null {
    if (this.disposed) return null;
    const range = this.selectionBox();
    if (range) return range;
    const at = this.view.coordsAtPos(this.view.state.selection.main.head);
    return at ? { left: at.left, top: at.top, right: at.right, bottom: at.bottom } : null;
  }

  /// Quante modifiche si possono annullare e ripetere adesso.
  public historyDepth(): { readonly undo: number; readonly redo: number } {
    if (this.disposed) return { undo: 0, redo: 0 };
    return { undo: undoDepth(this.view.state), redo: redoDepth(this.view.state) };
  }

  public isReadOnly(): boolean {
    return this.readOnlyEnabled;
  }

  public destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.dropScrollCorrection();
    this.settingsGeneration += 1;
    this.stopSettings();
    this.stopGutterMenu();
    this.stopConcentration();
    this.stopLanguage();
    this.footprints.reset();
    this.view.destroy();
  }

  public setTheme(theme: Theme): void {
    if (this.disposed) return;
    this.currentTheme = theme;
    this.view.dispatch({ effects: this.theme.reconfigure(editorTheme(theme)) });
  }

  public setReadOnly(readOnly: boolean): void {
    if (this.disposed || this.readOnlyEnabled === readOnly) return;
    this.readOnlyEnabled = readOnly;
    this.view.dispatch({ effects: this.readOnly.reconfigure(EditorState.readOnly.of(readOnly)) });
  }

  public setVim(enabled: boolean): void {
    if (this.disposed || this.vimEnabled === enabled) return;
    this.vimEnabled = enabled;
    this.reconfigureInput();
  }

  public setSpellcheck(enabled: boolean): void {
    if (this.disposed || this.spellcheckEnabled === enabled) return;
    this.spellcheckEnabled = enabled;
    this.reconfigureInput();
  }

  /// Le preferenze rilette tutte insieme: una riconfigurazione sola.
  private applyInput(input: InputPreferences): void {
    if (this.disposed) return;
    lastInput = input;
    this.vimEnabled = input.vim;
    this.spellcheckEnabled = input.spellcheck;
    if (!sameLayout(input.layout, this.layout)) this.layout = input.layout;
    this.reconfigureInput();
  }

  /// Una transazione sola per tutto ciò che è cambiato: tre `dispatch` di
  /// fila rifarebbero tre volte la configurazione e il disegno.
  private reconfigureInput(): void {
    if (this.view.compositionStarted) {
      this.pendingInput = true;
      return;
    }
    this.pendingInput = false;
    const effects: StateEffect<unknown>[] = [];
    if (this.appliedVim !== this.vimEnabled) {
      this.appliedVim = this.vimEnabled;
      effects.push(this.vimCompartment.reconfigure(this.vimEnabled ? [vimInput(), mathClassic.of(true)] : []));
    }
    if (this.appliedLayout !== this.layout) {
      // Il modo di CodeMirror è della vista, non della configurazione: si
      // tocca solo quando l'impostazione cambia, così un Esc appena dato non
      // perde i suoi due secondi per un'altra preferenza riletta.
      if (this.appliedLayout.tabFocus !== this.layout.tabFocus) this.view.setTabFocusMode(this.layout.tabFocus);
      this.appliedLayout = this.layout;
      effects.push(this.layoutCompartment.reconfigure(layoutExtensions(this.layout)));
    }
    if (this.appliedSpellcheck !== this.spellcheckEnabled) {
      this.appliedSpellcheck = this.spellcheckEnabled;
      effects.push(this.spellcheckCompartment.reconfigure(EditorView.contentAttributes.of({
        spellcheck: String(this.spellcheckEnabled),
        dir: "auto",
      })));
    }
    if (effects.length > 0) this.view.dispatch({ effects });
  }

  /// Il tasto destro sul margine mostra o nasconde i numeri di riga e le
  /// frecce per piegare: le stesse impostazioni della pagina Editor, che
  /// tornano qui da `setting_changed`. Un campo non ha margine da regolare.
  private gutterMenu(event: MouseEvent): void {
    if (!(event.target instanceof Element) || !event.target.closest(".cm-gutters")) return;
    event.preventDefault();
    const toggle = (key: string, shown: boolean) => () => {
      void api.setSetting(key, !shown).catch((error: unknown) => {
        notify(t("editor.gutter.failed", { reason: errorText(error) }), "guasto");
      });
    };
    const { lineNumbers, foldGutter } = this.layout;
    showContextMenu(event, [
      {
        label: t(lineNumbers ? "editor.gutter.line_numbers.hide" : "editor.gutter.line_numbers.show"),
        run: toggle(EDITOR_LINE_NUMBERS_KEY, lineNumbers),
      },
      {
        label: t(foldGutter ? "editor.gutter.fold.hide" : "editor.gutter.fold.show"),
        run: toggle(EDITOR_FOLD_GUTTER_KEY, foldGutter),
      },
      { label: t("editor.gutter.fold_all"), separator: true, run: () => void foldAll(this.view) },
      { label: t("editor.gutter.unfold_all"), run: () => void unfoldAll(this.view) },
    ]);
  }

  private async loadInputPreferences(): Promise<void> {
    const generation = ++this.settingsGeneration;
    try {
      const entries = await settings();
      if (this.disposed || generation !== this.settingsGeneration) return;
      const value = (key: string) => entries.find((entry) => entry.spec.key === key)?.value;
      const indent = value(EDITOR_INDENT_KEY);
      const typewriterOn = value(EDITOR_TYPEWRITER_KEY) === true;
      const layout: LayoutPreferences = {
        lineNumbers: value(EDITOR_LINE_NUMBERS_KEY) !== false,
        lineWrap: value(EDITOR_LINE_WRAP_KEY) !== false,
        indent: indent === "tab" || indent === "4" ? indent : "2",
        closeBrackets: value(EDITOR_CLOSE_BRACKETS_KEY) !== false,
        foldGutter: value(EDITOR_FOLD_GUTTER_KEY) !== false,
        smartLists: value(EDITOR_SMART_LISTS_KEY) !== false,
        pasteHtml: value(EDITOR_PASTE_HTML_KEY) !== false,
        indentGuides: value(EDITOR_INDENT_GUIDES_KEY) === true,
        cursorBlink: value(EDITOR_CURSOR_BLINK_KEY) === true,
        softCursor: value(EDITOR_SOFT_CURSOR_KEY) === true,
        typewriter: typewriterOn,
        rtl: value(EDITOR_RTL_KEY) === true,
        properties: propertiesDisplayOf(value(EDITOR_PROPERTIES_KEY)),
        reveal: revealPolicyOf(value(EDITOR_LIVE_REVEAL_KEY)),
        guide: value(EDITOR_LIVE_GUIDE_KEY) !== false,
        mathSource: value(EDITOR_MATH_SOURCE_KEY) === true,
        mathHelp: mathHelpOf(value(EDITOR_MATH_HELP_KEY)),
        mathDollar: value(EDITOR_MATH_DOLLAR_KEY) === true,
        tabFocus: value(EDITOR_TAB_FOCUS_KEY) === true,
      };
      this.applyInput({ spellcheck: value(EDITOR_SPELLCHECK_KEY) !== false, vim: value(EDITOR_VIM_KEY) === true, layout });
    } catch {
      // Defaults remain available before a vault is open or when settings fail.
    }
  }


  /// Scrittura chirurgica di una superficie resa (checkbox dei task in Lettura).
  /// Gli offset sono code unit UTF-16 del documento normalizzato LF, come
  /// `EditorState.doc`; il testo originale con CRLF resta a `getDoc`/sessione.
  /// Rispetta i limiti e la sola lettura, passa da `userEvent: "input"` così
  /// resta annullabile dalla cronologia locale e diffusa come ogni battuta.
  public applyUserEdit(from: number, to: number, insert: string): boolean {
    if (this.disposed || this.readOnlyEnabled) return false;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || typeof insert !== "string") return false;
    const length = this.view.state.doc.length;
    if (from < 0 || to < from || to > length) return false;
    if (insert.includes("\r")) return false;
    this.view.dispatch({ changes: { from, to, insert: Text.of(insert.split("\n")) }, userEvent: "input" });
    return true;
  }

  /// Inserisce testo al cursore principale come battuta dell'utente, al posto
  /// di ciò che è scelto lì, e mette il cursore dopo, come incollando. Gli
  /// altri cursori restano sul loro testo. Stessa via di `applyUserEdit`
  /// (storia locale, sessione, CRLF interno), senza esporre `EditorView` oltre
  /// il confine del package.
  public insertAtCursor(text: string): boolean {
    if (this.disposed || this.readOnlyEnabled) return false;
    if (typeof text !== "string" || text.length === 0 || text.includes("\r")) return false;
    const { state } = this.view;
    const { from, to } = state.selection.main;
    const changes = state.changes({ from, to, insert: Text.of(text.split("\n")) });
    const after = EditorSelection.cursor(from + text.length);
    this.view.dispatch({ changes, selection: state.selection.map(changes).replaceRange(after), userEvent: "input" });
    return true;
  }

  /// Inserisce testo a una posizione di `cursorContext` come battuta
  /// dell'utente; il cursore che stava lì finisce dopo il testo.
  public insertAt(head: number, text: string): boolean {
    if (this.disposed || this.readOnlyEnabled || text.length === 0 || text.includes("\r")) return false;
    if (!Number.isSafeInteger(head) || head < 0 || head > this.view.state.doc.length) return false;
    const main = this.view.state.selection.main;
    this.view.dispatch({
      changes: { from: head, insert: Text.of(text.split("\n")) },
      ...(main.empty && main.head === head ? { selection: { anchor: head + text.length } } : {}),
      userEvent: "input",
    });
    return true;
  }

  /// Scrive `text` come una battuta: al posto del testo scelto, col cursore
  /// dopo.
  public typeText(text: string): boolean {
    if (this.disposed || this.readOnlyEnabled || text.length === 0) return false;
    this.view.dispatch(this.view.state.replaceSelection(text.replace(/\r\n?/gu, "\n")), { userEvent: "input" });
    return true;
  }

  /// Porta il cursore a `pos` (UTF-16 del documento normalizzato), senza
  /// toccare il testo: il tasto destro fuori dalla selezione la sposta lì,
  /// come il clic. Vale anche in sola lettura.
  public placeCursor(pos: number): boolean {
    if (this.disposed || !Number.isSafeInteger(pos) || pos < 0 || pos > this.view.state.doc.length) return false;
    this.view.dispatch({ selection: { anchor: pos }, userEvent: "select.pointer" });
    return true;
  }

  /// Sceglie tutto il testo, come Mod-a.
  public selectAll(): void {
    if (this.disposed) return;
    this.view.dispatch({ selection: { anchor: 0, head: this.view.state.doc.length }, userEvent: "select" });
  }

  /// Incolla come se arrivasse dalla tastiera: lo stesso evento `paste` che
  /// gli appunti danno a Mod-v, così valgono le stesse regole (l'HTML
  /// convertito in Markdown, le liste intelligenti). Senza `html` è il testo
  /// semplice. `false` in sola lettura o dove il motore non sa costruire
  /// l'evento, e allora il testo entra al cursore com'è.
  public paste(text: string, html: string | null): boolean {
    if (this.disposed || this.readOnlyEnabled) return false;
    try {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      if (html !== null) data.setData("text/html", html);
      const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
      this.view.contentDOM.dispatchEvent(event);
      if (event.defaultPrevented) return true;
    } catch {
      // Un motore senza `DataTransfer` costruibile: il testo, al cursore.
    }
    return text === "" ? false : this.insertAtCursor(text.replace(/\r\n?/g, "\n"));
  }

  /// Toglie il testo scelto, come una battuta: è la metà di «Taglia».
  public deleteSelection(): boolean {
    if (this.disposed || this.readOnlyEnabled || this.view.state.selection.ranges.every((range) => range.empty)) return false;
    this.view.dispatch(this.view.state.replaceSelection(""), { userEvent: "delete.cut" });
    return true;
  }

  /// La posizione del testo sotto un punto dello schermo, o `null` fuori dal
  /// testo disegnato.
  public posAtPoint(x: number, y: number): number | null {
    if (this.disposed) return null;
    return this.view.posAtCoords({ x, y });
  }

  /// Mette il cursore sotto un punto dello schermo, come un clic nel testo, e
  /// non dà il fuoco. Un punto oltre l'ultima riga vale la posizione più
  /// vicina; uno fuori dal riquadro dell'editor (la testata di una scheda
  /// della lavagna) non tocca niente e rende `false`.
  public caretAtPoint(x: number, y: number): boolean {
    if (this.disposed) return false;
    const box = this.view.scrollDOM.getBoundingClientRect();
    if (box.width === 0 || x < box.left || x > box.right || y < box.top || y > box.bottom) return false;
    const at = this.view.posAtCoords({ x, y }, false);
    this.view.dispatch({ selection: { anchor: at }, scrollIntoView: true, userEvent: "select.pointer" });
    return true;
  }

  /// Esegue un comando nel punto dello schermo dove qualcosa è stato lasciato
  /// cadere: `build` riceve la posizione del testo sotto il punto (oltre
  /// l'ultima riga vale la più vicina) e dice cosa scrivere lì, secondo le
  /// regole del formato. Il comando scritto prende il fuoco.
  public runCommandAtPoint(x: number, y: number, build: (pos: number) => StateCommand): boolean {
    if (this.disposed || this.readOnlyEnabled) return false;
    const ran = this.runCommand(build(this.view.posAtCoords({ x, y }, false)));
    if (ran) this.view.focus();
    return ran;
  }

  /// Il blocco visibile in cima, senza toccare selezione né cronologia.
  /// `top` è la distanza in pixel fra la cima del blocco e quella della vista.
  public getScrollAnchor(): ScrollAnchor {
    if (this.disposed) return { offset: 0, top: 0 };
    const top = this.view.scrollDOM.getBoundingClientRect().top;
    const block = this.view.lineBlockAtHeight(Math.max(0, top - this.view.documentTop));
    return { offset: block.from, top: this.view.documentTop + block.top - top };
  }

  /// Ascolta lo scorrimento della vista, senza esporre `EditorView`: il
  /// disposer toglie l'ascolto, e dopo `destroy` non c'è niente da ascoltare.
  public listenScroll(listener: () => void): () => void {
    if (this.disposed) return () => {};
    const scroller = this.view.scrollDOM;
    scroller.addEventListener("scroll", listener, { passive: true });
    return () => scroller.removeEventListener("scroll", listener);
  }

  /// Rimette la vista sull'ancoraggio: solo scorrimento, mai selezione o testo.
  public restoreScrollAnchor(anchor: ScrollAnchor): void {
    if (this.disposed || !Number.isSafeInteger(anchor.offset) || !Number.isFinite(anchor.top)) return;
    const doc = this.view.state.doc;
    const offset = Math.max(0, Math.min(doc.length, anchor.offset));
    this.dropScrollCorrection();
    const epoch = this.scrollEpoch;
    this.view.dispatch({ effects: EditorView.scrollIntoView(offset, { y: "start", yMargin: 0 }) });
    // CodeMirror applica scrollIntoView dopo le richieste di misura del frame.
    // La correzione in pixel deve quindi avvenire nel frame successivo.
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = null;
      if (this.disposed || epoch !== this.scrollEpoch) return;
      this.view.requestMeasure({
        key: this,
        read: (view) => {
          if (this.disposed || epoch !== this.scrollEpoch || view.state.doc !== doc || !view.dom.getClientRects().length) return null;
          const block = view.lineBlockAt(offset);
          return view.documentTop + block.top - view.scrollDOM.getBoundingClientRect().top;
        },
        write: (top, view) => {
          if (top !== null && !this.disposed && epoch === this.scrollEpoch && view.state.doc === doc) {
            view.scrollDOM.scrollTop += top - anchor.top;
          }
        },
      });
    });
  }

  /// La correzione in pixel ancora in attesa non vale più: la vista va altrove.
  private dropScrollCorrection(): void {
    this.scrollEpoch += 1;
    if (this.scrollFrame !== null) cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = null;
  }

  /// Rimpiazza soltanto l'estensione del profilo: la stessa vista conserva
  /// documento, selezione, tema e cronologia locale.
  public reconfigure(): void {
    if (this.disposed) return;
    this.view.dispatch({ effects: this.profile.reconfigure(this.profileExtensions()) });
  }

  private profileExtensions(): Extension {
    return this.options.extensions?.() ?? [];
  }
  private updateAccessibleLabels(): void {
    for (const element of [this.view.contentDOM, this.view.scrollDOM]) {
      element.dataset.i18nLabel = "editor.document";
      element.setAttribute("aria-label", t("editor.document"));
    }
    for (const checkbox of this.view.contentDOM.querySelectorAll<HTMLInputElement>(".cm-fub-checkbox")) {
      checkbox.setAttribute(
        "aria-label",
        t(checkbox.checked ? "editor.task.completed" : "editor.task.pending"),
      );
    }
  }

  private rendered(state: EditorState): string {
    return state.doc.sliceString(0, state.doc.length, state.lineBreak);
  }

  private lineSeparator(text: string): string | null {
    return text.includes("\r\n") && !/(^|[^\r])\n/.test(text) ? "\r\n" : null;
  }

  private operationFromUpdate(update: ViewUpdate): TextOperation {
    const edits: TextEdit[] = [];
    update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      edits.push({
        from: fromA,
        to: toA,
        deleted: update.startState.doc.sliceString(fromA, toA),
        inserted: inserted.toString(),
      });
    });
    return {
      beforeLength: update.startState.doc.length,
      afterLength: update.state.doc.length,
      edits,
    };
  }

  private updateOrigin(update: ViewUpdate): ApplyOrigin {
    const annotated = update.transactions
      .map((transaction) => transaction.annotation(this.originAnnotation))
      .find((value): value is ApplyOrigin => value !== undefined);
    if (annotated) return annotated;
    if (update.transactions.some((transaction) => transaction.isUserEvent("sync"))) return "sync";
    if (update.transactions.some((transaction) => transaction.isUserEvent("undo"))) return "undo";
    if (update.transactions.some((transaction) => transaction.isUserEvent("redo"))) return "redo";
    return this.applyOrigin;
  }

  private isHistoryableLocal(update: ViewUpdate): boolean {
    return update.transactions.some(
      (transaction) =>
        transaction.docChanged &&
        transaction.annotation(Transaction.addToHistory) !== false &&
        transaction.annotation(Transaction.remote) !== true,
    );
  }

  private isAuthoritativeSync(transaction: Transaction, expectedText: string): boolean {
    return transaction.docChanged &&
      transaction.newDoc.toString() === expectedText &&
      transaction.annotation(this.originAnnotation) === "sync" &&
      transaction.isUserEvent("sync") &&
      transaction.annotation(Transaction.remote) === true &&
      transaction.annotation(Transaction.addToHistory) === false;
  }

  private clearFootprintsWithoutHistory(): void {
    this.footprints.keepBranches(undoDepth(this.view.state), redoDepth(this.view.state));
  }

  private resetNativeHistory(): boolean {
    if (undoDepth(this.view.state) === 0 && redoDepth(this.view.state) === 0) {
      this.footprints.reset();
      return true;
    }
    try {
      this.view.dispatch({ effects: this.historyCompartment.reconfigure([]) });
      this.view.dispatch({ effects: this.historyCompartment.reconfigure(this.nativeHistoryExtension) });
      return true;
    } catch {
      this.footprints.markUnknown();
      return false;
    }
  }

  private operationChanges(
    operation: TextOperation,
    separator: string,
  ): Array<{ readonly from: number; readonly to: number; readonly insert: string }> {
    return operation.edits.map((edit) => ({
      from: edit.from,
      to: edit.to,
      insert: separator === "\n" ? edit.inserted : edit.inserted.split("\n").join(separator),
    }));
  }

  private runHistory(direction: "undo" | "redo"): boolean {
    if (this.disposed) return false;
    const command = direction === "undo" ? nativeUndo : nativeRedo;
    this.applyOrigin = direction;
    try {
      return command({
        state: this.view.state,
        dispatch: (transaction) => this.view.dispatch(transaction),
      });
    } catch {
      return false;
    } finally {
      this.applyOrigin = "user";
    }
  }

  private handleUpdate(update: ViewUpdate): void {
    if (this.disposed) return;
    const origin = this.updateOrigin(update);
    if (update.docChanged) {
      const operation = this.operationFromUpdate(update);
      // Anche annulla e ripeti scrivono: il comando opposto toglie proprio quel
      // testo, e con lui ciò che un altro riquadro vi avesse messo dentro.
      this.footprints.advance(update.changes, origin === "undo" || origin === "redo" ? origin
        : origin === "user" && this.isHistoryableLocal(update) ? "edit" : null);
      if (origin === "user") {
        this.options.onChange({ text: this.rendered(update.state), operation, origin: "input" });
      } else if (origin === "undo" || origin === "redo") {
        this.options.onChange({
          text: this.rendered(update.state),
          operation,
          origin,
        });
      }
    }
    this.clearFootprintsWithoutHistory();
    if (update.selectionSet || update.docChanged) this.options.onSelectionChange();
  }

  private extensions(convertLineBreaks: string | null = null): Extension {
    return [
      ...(convertLineBreaks === null ? [] : [
        EditorState.lineSeparator.of(convertLineBreaks),
        // CodeMirror divide il testo inserito solo sul separatore: gli a capo
        // nudi di ogni inserimento (appunti, Vim, comandi) diventano quelli
        // della nota, così un "\n" non resta dentro la riga (#394, #397).
        insertedLineBreaks(),
      ]),
      this.profile.of(this.profileExtensions()),
      this.phrasesCompartment.of(editorPhrases()),
      this.vimCompartment.of(this.vimEnabled ? [vimInput(), mathClassic.of(true)] : []),
      this.spellcheckCompartment.of(EditorView.contentAttributes.of({
        spellcheck: String(this.spellcheckEnabled),
        dir: "auto",
      })),
      EditorView.perLineTextDirection.of(true),
      // I fogli di CodeMirror vanno in un `<style>`: senza il nonce della
      // pagina la CSP li rifiuterebbe (`ui/stylesheets.ts`).
      EditorView.cspNonce.of(pageNonce() ?? ""),
      clipboardNeedsFocus(),
      EditorView.domEventHandlers({
        compositionend: () => {
          if (!this.pendingInput) return;
          queueMicrotask(() => {
            if (!this.disposed && this.pendingInput) this.reconfigureInput();
          });
        },
      }),
      this.readOnly.of(EditorState.readOnly.of(this.readOnlyEnabled)),
      this.historyCompartment.of(this.nativeHistoryExtension),
      this.layoutCompartment.of(layoutExtensions(this.layout)),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      drawSelection(),
      selectionColumnFit(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      autocompletion(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      // In concentrazione, il blocco del cursore; un campo non ne ha.
      this.options.field === true ? [] : cursorBlock,
      highlightSelectionMatches(),
      // La riga attiva è una `lineDecoration`: sta sopra il layer di
      // selezione in paint order e copre il rettangolo quando la selezione
      // è sulla stessa riga del cursore (1.3:1 fra `#222` e riga attiva).
      // Questo plugin spegne la riga attiva solo sulle righe che hanno una
      // selezione non vuota: altrove resta `--doc-active-line` del tema.
      // `Prec.highest` perché deve vincere sul tema dell'editor.
      Prec.highest(
        ViewPlugin.fromClass(
          class {
            decorations = Decoration.none;
            update(update: ViewUpdate): void {
              this.decorations = selectionHidesActiveLine(update.view);
            }
          },
          { decorations: (v) => v.decorations },
        ),
      ),
      keymap.of([
        // Ctrl-N/Ctrl-P scorrono i suggerimenti come nella palette; senza un
        // completamento aperto il tasto passa oltre.
        { key: "Ctrl-n", run: moveCompletionSelection(true) },
        { key: "Ctrl-p", run: moveCompletionSelection(false) },
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeys,
        ...foldKeymap,
        ...completionKeymap,
        ...lintKeymap,
      ]),
      // Un campo non indenta: Tab è di chi lo ospita (la cella conferma e va
      // a destra), e il fuoco non resta intrappolato.
      // Esc poi Tab, o l'impostazione `editor.tab-focus`, ne escono (UX-205).
      ...(this.options.field === true ? [] : [keymap.of([indentWithTab]), tabExitOnEscape]),
      this.theme.of(editorTheme(this.currentTheme)),
      this.listener,
    ];
  }
}

/// Le righe con una selezione non vuota perdono la classe `cm-activeLine`:
/// la riga attiva è una `lineDecoration` e in paint order copre il rettangolo
/// di selezione, che sta su un layer a z-index negativo. Senza selezione la
/// riga del cursore resta evidenziata come prima.
function selectionHidesActiveLine(view: EditorView): DecorationSet {
  const lines = new Set<number>();
  for (const range of view.state.selection.ranges) {
    if (range.empty) continue;
    lines.add(view.state.doc.lineAt(range.from).number);
    lines.add(view.state.doc.lineAt(range.to).number);
  }
  if (lines.size === 0) return Decoration.none;
  const hide = Decoration.line({ class: "cm-fub-no-active-line" });
  return Decoration.set(
    [...lines].map((n) => hide.range(view.state.doc.line(n).from)),
    true,
  );
}

export function createTextEngine(parent: HTMLElement, options: TextEngineOptions): TextEngine {
  return new TextEngine(parent, options);
}
