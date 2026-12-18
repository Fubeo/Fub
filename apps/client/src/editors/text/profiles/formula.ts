import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  completionKeymap,
  completionStatus,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { StreamLanguage, type StreamParser, type StringStream } from "@codemirror/language";
import { EditorSelection, EditorState, Prec, Transaction, type Extension } from "@codemirror/state";
import { Decoration, keymap, ViewPlugin, type DecorationSet, type EditorView, type KeyBinding, type ViewUpdate } from "@codemirror/view";
import { tags } from "@lezer/highlight";

export type FormulaTokenKind =
  | "operator"
  | "number"
  | "string"
  | "reference"
  | "function"
  | "identifier"
  | "punctuation"
  | "unknown";

export interface FormulaToken {
  readonly kind: FormulaTokenKind;
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_.]*/;
const NUMBER_PATTERN = /^(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/;
const REFERENCE_PATTERN =
  /^(?:(?:'[^']*(?:''[^']*)*'|[A-Za-z_][A-Za-z0-9_.]*)!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?![A-Za-z0-9_])/;
const OPERATOR_PATTERN = /^(?:<=|>=|<>|==|!=|&&|\|\||[+\-*/^%=<>&])/;
const PUNCTUATION_PATTERN = /^(?:[(),;:{}\[\]]|!)/;

function identifierIsFunction(input: string, end: number): boolean {
  return /^\s*\(/.test(input.slice(end));
}

function consumeString(input: string, start: number): number {
  let index = start + 1;
  while (index < input.length) {
    if (input[index] !== '"') {
      index += 1;
      continue;
    }
    if (input[index + 1] === '"') {
      index += 2;
      continue;
    }
    return index + 1;
  }
  return index;
}

function token(kind: FormulaTokenKind, input: string, from: number, to: number): FormulaToken {
  return { kind, from, to, text: input.slice(from, to) };
}

/** Tokenizes the formula lexicon without evaluating or resolving any value. */
export function tokenizeFormula(input: string): readonly FormulaToken[] {
  const tokens: FormulaToken[] = [];
  let index = 0;

  while (index < input.length) {
    const character = input[index];
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }

    if (character === '"') {
      const end = consumeString(input, index);
      tokens.push(token("string", input, index, end));
      index = end;
      continue;
    }

    const reference = input.slice(index).match(REFERENCE_PATTERN)?.[0];
    if (reference) {
      const end = index + reference.length;
      tokens.push(token("reference", input, index, end));
      index = end;
      continue;
    }

    const number = input.slice(index).match(NUMBER_PATTERN)?.[0];
    if (number) {
      const end = index + number.length;
      tokens.push(token("number", input, index, end));
      index = end;
      continue;
    }

    const operator = input.slice(index).match(OPERATOR_PATTERN)?.[0];
    if (operator) {
      const end = index + operator.length;
      tokens.push(token("operator", input, index, end));
      index = end;
      continue;
    }

    const identifier = input.slice(index).match(IDENTIFIER_PATTERN)?.[0];
    if (identifier) {
      const end = index + identifier.length;
      tokens.push(token(identifierIsFunction(input, end) ? "function" : "identifier", input, index, end));
      index = end;
      continue;
    }

    const punctuation = input.slice(index).match(PUNCTUATION_PATTERN)?.[0];
    if (punctuation) {
      const end = index + punctuation.length;
      tokens.push(token("punctuation", input, index, end));
      index = end;
      continue;
    }

    tokens.push(token("unknown", input, index, index + 1));
    index += 1;
  }

  return tokens;
}

/// Dove una formula aspetta un operando al cursore `at`: dopo `=`, un
/// operatore, `(`, `,` o `;`, e prima della fine, di un operatore, di `)`,
/// `,` o `;`. Lì un clic, un trascinamento o le frecce scrivono un
/// riferimento, come nei fogli di calcolo; altrove confermano.
export function operandSlot(text: string, at: number): { readonly from: number; readonly to: number } | null {
  if (!text.startsWith("=") || at < 1 || at > text.length) return null;
  const tokens = tokenizeFormula(text);
  if (tokens.some((item) => item.from < at && at < item.to)) return null;
  const preceding = tokens.filter((item) => item.to <= at);
  const before = preceding[preceding.length - 1];
  const after = tokens.find((item) => item.from >= at);
  const opens = before !== undefined && (before.kind === "operator" || (before.kind === "punctuation" && "(,;".includes(before.text)));
  const closes = after === undefined || after.kind === "operator" || (after.kind === "punctuation" && "),;".includes(after.text));
  return opens && closes ? { from: at, to: at } : null;
}

/// Il riferimento che il cursore `at` tocca, o `null`.
export function referenceAt(text: string, at: number): FormulaToken | null {
  if (!text.startsWith("=")) return null;
  return tokenizeFormula(text).find((item) => item.kind === "reference" && item.from <= at && at <= item.to) ?? null;
}

/// F4: `A1` → `$A$1` → `A$1` → `$A1` → `A1`, per ogni capo di un
/// intervallo, col foglio davanti com'è.
export function cycleReference(reference: string): string {
  const bang = reference.lastIndexOf("!");
  const sheet = bang >= 0 ? reference.slice(0, bang + 1) : "";
  const cycle = (cell: string): string => {
    const match = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(cell);
    if (!match) return cell;
    const [, column, letters, row, digits] = match;
    const next = column && row ? ["", "$"] : !column && row ? ["$", ""] : column && !row ? ["", ""] : ["$", "$"];
    return `${next[0]}${letters}${next[1]}${digits}`;
  };
  return sheet + reference.slice(bang + 1).split(":").map(cycle).join(":");
}

/// I colori dei riferimenti: tanti quanti i colori degli autori del tema.
export const FORMULA_REFERENCE_COLORS = 6;

export interface FormulaReference extends FormulaToken {
  /// Il colore, da 0: lo stesso riferimento (senza `$`) ha lo stesso colore.
  readonly color: number;
}

/// I riferimenti di una formula, nell'ordine, ognuno col suo colore.
export function formulaReferences(text: string): readonly FormulaReference[] {
  if (!text.startsWith("=")) return [];
  const colors = new Map<string, number>();
  return tokenizeFormula(text)
    .filter((item) => item.kind === "reference")
    .map((item) => {
      const key = item.text.replace(/\$/g, "").toUpperCase();
      if (!colors.has(key)) colors.set(key, colors.size % FORMULA_REFERENCE_COLORS);
      return { ...item, color: colors.get(key)! };
    });
}

function referenceDecorations(view: EditorView): DecorationSet {
  return Decoration.set(formulaReferences(view.state.doc.toString()).map((reference) =>
    Decoration.mark({ class: `cm-formula-ref cm-formula-ref-${reference.color + 1}` }).range(reference.from, reference.to)));
}

/// Ogni riferimento ha il colore del suo contorno sulla griglia.
const referenceColors = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = referenceDecorations(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged) this.decorations = referenceDecorations(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/// F4 sul riferimento al cursore alterna i `$`, e il cursore va alla sua fine.
/// In sola lettura il testo resta com'è, e `refused` dice perché.
function absoluteReference(view: EditorView, refused?: () => void): boolean {
  const text = view.state.doc.toString();
  const reference = referenceAt(text, view.state.selection.main.head);
  if (!reference) return false;
  if (view.state.readOnly) {
    refused?.();
    return true;
  }
  const next = cycleReference(reference.text);
  view.dispatch({
    changes: { from: reference.from, to: reference.to, insert: next },
    selection: { anchor: reference.from + next.length },
    userEvent: "input",
  });
  return true;
}

export interface FormulaParserState {
  inString: boolean;
  /// Un valore semplice — testo, numero — non è una formula: per il provider
  /// del foglio la formula è l'input che comincia con «=», e si colora solo lei.
  plain: boolean;
}

function streamString(stream: StringStream, state: FormulaParserState): string {
  state.inString = true;
  stream.next();
  while (!stream.eol()) {
    const character = stream.next();
    if (character !== '"') continue;
    if (stream.peek() === '"') {
      stream.next();
      continue;
    }
    state.inString = false;
    break;
  }
  return "formulaString";
}

const formulaParser: StreamParser<FormulaParserState> = {
  name: "fub-formula",
  startState: () => ({ inString: false, plain: false }),
  copyState: (state) => ({ inString: state.inString, plain: state.plain }),
  token(stream, state) {
    if (stream.sol() && !state.inString) state.plain = !stream.string.startsWith("=");
    if (state.plain) {
      stream.skipToEnd();
      return null;
    }
    if (state.inString) {
      while (!stream.eol()) {
        const character = stream.next();
        if (character !== '"') continue;
        if (stream.peek() === '"') {
          stream.next();
          continue;
        }
        state.inString = false;
        break;
      }
      return "formulaString";
    }
    if (stream.eatSpace()) return null;
    if (stream.peek() === '"') return streamString(stream, state);
    if (stream.match(REFERENCE_PATTERN)) return "formulaReference";
    if (stream.match(NUMBER_PATTERN)) return "formulaNumber";
    if (stream.match(OPERATOR_PATTERN)) return "formulaOperator";

    const identifier = stream.match(IDENTIFIER_PATTERN);
    if (identifier) return stream.match(/^\s*\(/, false) ? "formulaFunction" : "formulaIdentifier";
    if (stream.match(PUNCTUATION_PATTERN)) return "formulaPunctuation";

    stream.next();
    return "formulaUnknown";
  },
  tokenTable: {
    formulaOperator: tags.operator,
    formulaNumber: tags.number,
    formulaString: tags.string,
    formulaReference: tags.variableName,
    formulaFunction: tags.function(tags.variableName),
    formulaIdentifier: tags.variableName,
    formulaPunctuation: tags.punctuation,
    formulaUnknown: tags.invalid,
  },
};

/** The non-authoritative lexical language mounted by FormulaProfile. */
export const formulaLanguage = StreamLanguage.define(formulaParser);

export interface FormulaCompletionItem {
  readonly label: string;
  readonly detail?: string;
}

export type FormulaCompletionValues = readonly (string | FormulaCompletionItem)[];
export type FormulaCompletionProvider = (
  prefix: string,
) => FormulaCompletionValues | Promise<FormulaCompletionValues>;
export type FormulaCompletionSource = FormulaCompletionValues | FormulaCompletionProvider;

export interface FormulaCompletionSources {
  readonly functions?: FormulaCompletionSource;
  readonly sheets?: FormulaCompletionSource;
  readonly names?: FormulaCompletionSource;
}

function completionValues(
  source: FormulaCompletionSource | undefined,
  prefix: string,
): Promise<FormulaCompletionValues> {
  if (!source) return Promise.resolve([]);
  return Promise.resolve(typeof source === "function" ? source(prefix) : source);
}

function completionOptions(
  values: FormulaCompletionValues,
  type: "function" | "sheet" | "name",
): Completion[] {
  return values.map((value) => {
    const item = typeof value === "string" ? { label: value } : value;
    return {
      label: item.label,
      ...(item.detail ? { detail: item.detail } : {}),
      type: type === "function" ? "function" : "variable",
    };
  });
}

function insideString(text: string): boolean {
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '"') continue;
    if (text[index + 1] === '"') {
      index += 1;
      continue;
    }
    inString = !inString;
  }
  return inString;
}

function completionContext(context: CompletionContext): { from: number; query: string } | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  if (insideString(before)) return null;

  const match = before.match(/[A-Za-z_][A-Za-z0-9_.]*$/);
  if (!match) {
    return context.explicit ? { from: context.pos, query: "" } : null;
  }
  return { from: context.pos - match[0].length, query: match[0] };
}

/** Completion source for injected function, sheet, and name values. */
export function formulaCompletionSource(sources: FormulaCompletionSources): CompletionSource {
  return async (context): Promise<CompletionResult | null> => {
    const match = completionContext(context);
    if (!match) return null;

    const [functions, sheets, names] = await Promise.all([
      completionValues(sources.functions, match.query),
      completionValues(sources.sheets, match.query),
      completionValues(sources.names, match.query),
    ]);
    const options = [
      ...completionOptions(functions, "function"),
      ...completionOptions(sheets, "sheet"),
      ...completionOptions(names, "name"),
    ];
    if (options.length === 0) return null;
    return {
      from: match.from,
      to: context.pos,
      options,
      validFor: /^[A-Za-z_][A-Za-z0-9_.]*$/,
    };
  };
}

/** Mounts the profile-local completion source, without a workbook or host dependency. */
export function formulaCompletions(sources: FormulaCompletionSources = {}): Extension {
  return autocompletion({
    override: [formulaCompletionSource(sources)],
    activateOnTyping: true,
    defaultKeymap: false,
  });
}

function withoutLineBreaks(text: string): string {
  return text.replace(/\r\n?|\n/g, "");
}

function withoutLineBreaksOffset(text: string, offset: number): number {
  return withoutLineBreaks(text.slice(0, offset)).length;
}

function singleLineExtension(): Extension {
  return EditorState.transactionFilter.of((transaction) => {
    if (!transaction.docChanged) return transaction;
    const next = transaction.newDoc.toString();
    if (!/[\r\n]/.test(next)) return transaction;
    const sanitized = withoutLineBreaks(next);
    const selection = transaction.newSelection;
    const ranges = selection.ranges.map((range) =>
      EditorSelection.range(
        withoutLineBreaksOffset(next, range.from),
        withoutLineBreaksOffset(next, range.to),
      ),
    );
    const userEvent = transaction.annotation(Transaction.userEvent);
    return {
      changes: { from: 0, to: transaction.startState.doc.length, insert: sanitized },
      selection: EditorSelection.create(ranges, selection.mainIndex),
      ...(userEvent ? { annotations: Transaction.userEvent.of(userEvent) } : {}),
      filter: false,
    };
  });
}

/// Dove va chi conferma: Invio e Maiusc+Invio, Tab e Maiusc+Tab, le frecce in
/// «Inserisci»; `fill` è Ctrl+Invio, che scrive in tutta la selezione.
export type FormulaMove = "down" | "up" | "right" | "left" | "fill";

export interface FormulaProfileCallbacks {
  /// `arrow` quando a confermare è stata una freccia: non comincia una serie
  /// di Tab. Falso se non c'era niente da confermare: Tab e Maiusc+Tab allora
  /// lasciano il campo, come da ogni campo, invece di tenerci la tastiera.
  readonly commit?: (value: string, move: FormulaMove, arrow?: boolean) => boolean | void;
  readonly cancel?: (value: string) => void;
  /// Se le frecce confermano e spostano, come nel modo «Inserisci» dei fogli
  /// di calcolo; altrimenti («Modifica», o senza) muovono il cursore.
  readonly arrowsCommit?: () => boolean;
  /// F2 alterna «Inserisci» e «Modifica».
  readonly toggleMode?: () => void;
  /// Le frecce (con Maiuscolo, `extend`) dove la formula aspetta un
  /// operando: vero se hanno puntato un riferimento.
  readonly point?: (move: "down" | "up" | "right" | "left", extend: boolean) => boolean;
  /// Un tasto che cambierebbe il testo (Alt+Invio, F4) in un campo in sola
  /// lettura: il testo resta com'è (CodeMirror ferma la tastiera, non i
  /// comandi), e chi monta il campo dice perché.
  readonly refused?: () => void;
}

export interface FormulaProfileOptions {
  readonly singleLine?: boolean;
  readonly completions?: FormulaCompletionSources;
  readonly callbacks?: FormulaProfileCallbacks;
  readonly onCommit?: (value: string, move: FormulaMove, arrow?: boolean) => void;
  readonly onCancel?: (value: string) => void;
}

export interface FormulaProfile {
  /** Produces the complete formula extension for the TextEngine profile seam. */
  extensions(): Extension;
}

const formulaCompletionKeymap = completionKeymap.filter(
  ({ key }) => key !== "Enter" && key !== "Escape",
);

function formulaKeyBindings(options: FormulaProfileOptions): readonly KeyBinding[] {
  const commit = options.callbacks?.commit ?? options.onCommit;
  const cancel = options.callbacks?.cancel ?? options.onCancel;
  const arrowsCommit = options.callbacks?.arrowsCommit;
  const toggleMode = options.callbacks?.toggleMode;
  const point = options.callbacks?.point;
  const refused = options.callbacks?.refused;
  const singleLine = options.singleLine ?? true;
  const confirm = (move: FormulaMove) => (view: EditorView) => {
    closeCompletion(view);
    commit?.(view.state.doc.toString(), move);
    return true;
  };
  // In «Inserisci» una freccia conferma e sposta; con un suggerimento aperto
  // lo percorre, e in «Modifica» muove il cursore.
  const arrow = (move: "down" | "up" | "right" | "left") => (view: EditorView) => {
    if (completionStatus(view.state) === "active" || !arrowsCommit?.()) return false;
    if (point?.(move, false)) return true;
    commit?.(view.state.doc.toString(), move, true);
    return true;
  };
  // Con Maiuscolo le frecce allargano il riferimento puntato; senza un
  // riferimento da puntare scelgono il testo.
  const extend = (move: "down" | "up" | "right" | "left") => (view: EditorView) =>
    completionStatus(view.state) !== "active" && arrowsCommit?.() === true && point?.(move, true) === true;
  return [
    {
      key: "Enter",
      run: (view) => {
        if (completionStatus(view.state) === "active") {
          acceptCompletion(view);
          return true;
        }
        commit?.(view.state.doc.toString(), "down");
        return true;
      },
    },
    { key: "Shift-Enter", run: confirm("up") },
    { key: "Mod-Enter", run: confirm("fill") },
    // Alt+Invio va a capo nella cella, come nei fogli di calcolo.
    {
      key: "Alt-Enter",
      run: (view) => {
        if (singleLine) return true;
        if (view.state.readOnly) {
          refused?.();
          return true;
        }
        view.dispatch(view.state.replaceSelection(view.state.lineBreak), { scrollIntoView: true, userEvent: "input" });
        return true;
      },
    },
    {
      key: "Escape",
      run: (view) => {
        closeCompletion(view);
        cancel?.(view.state.doc.toString());
        return true;
      },
    },
    {
      key: "Tab",
      run: (view) => {
        if (completionStatus(view.state) === "active") {
          acceptCompletion(view);
          return true;
        }
        // In sola lettura non c'è niente da confermare: Tab esce dal campo.
        if (!commit || view.state.readOnly) return false;
        return commit(view.state.doc.toString(), "right") !== false;
      },
    },
    {
      key: "Shift-Tab",
      run: (view) => {
        if (!commit || view.state.readOnly) return false;
        closeCompletion(view);
        return commit(view.state.doc.toString(), "left") !== false;
      },
    },
    { key: "F4", run: (view) => absoluteReference(view, refused) },
    {
      key: "F2",
      run: () => {
        if (!toggleMode) return false;
        toggleMode();
        return true;
      },
    },
    ...formulaCompletionKeymap,
    { key: "ArrowDown", run: arrow("down") },
    { key: "ArrowUp", run: arrow("up") },
    { key: "ArrowRight", run: arrow("right") },
    { key: "ArrowLeft", run: arrow("left") },
    { key: "Shift-ArrowDown", run: extend("down") },
    { key: "Shift-ArrowUp", run: extend("up") },
    { key: "Shift-ArrowRight", run: extend("right") },
    { key: "Shift-ArrowLeft", run: extend("left") },
  ];
}

function formulaKeymap(options: FormulaProfileOptions): Extension {
  return Prec.highest(keymap.of(formulaKeyBindings(options)));
}

/**
 * Creates a formula profile. It owns only formula syntax, local completions,
 * and explicit editing decisions; document state and history remain in TextEngine.
 */
export function createFormulaProfile(options: FormulaProfileOptions = {}): FormulaProfile {
  const singleLine = options.singleLine ?? true;
  return {
    extensions() {
      return [
        formulaLanguage,
        formulaCompletions(options.completions),
        formulaKeymap(options),
        // Precedenza alta: il segno sta dentro quello della sintassi, e il
        // colore del riferimento vince.
        Prec.highest(referenceColors),
        ...(singleLine ? [singleLineExtension()] : []),
      ];
    },
  };
}
