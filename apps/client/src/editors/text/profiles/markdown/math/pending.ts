// Il comando che si scrive per nome nella formula che si tocca, dalla `\` al
// cursore, un segno alla volta. La maggior parte finisce col suo nome
// (`\alpha`); qui sta che cosa fanno quelli che vogliono altro per dire quale
// sono: il delimitatore di `\left` e `\right`, l'ambiente di `\begin` e
// `\end`, il grado di `\sqrt[3]`. Così in nota va ciò che si è scritto, e non
// il primo pezzo del catalogo che comincia allo stesso modo.
import { finishCommand, insertSymbol, type MathState, type Outcome, pendingName } from "./edit";
import { enclosing, mapFormula } from "./points";
import { commandName, SYMBOLS } from "./symbols";

/// `reads` dice se una formula si legge; `inTable` se sta in una cella della nota.
export interface PendingRules {
  readonly reads: (tex: string) => boolean;
  readonly inTable?: boolean;
}

/// Che cosa fa il segno scritto col comando in sospeso: `more` lo allunga,
/// `stay` non fa niente, `end` lo finisce e poi vale come sempre; un esito
/// quando il segno stesso lo finisce.
export type PendingStep = "more" | "stay" | "end" | Outcome;

/// Il delimitatore che chiude un altro; gli altri si chiudono con sé stessi
/// (`|`, `.`, `/`). `]a, b[` è un intervallo aperto.
const CLOSES: Readonly<Record<string, string>> = {
  "(": ")", ")": "(", "[": "]", "]": "[", "<": ">", "\\{": "\\}", "\\langle": "\\rangle", "\\lvert": "\\rvert",
  "\\lVert": "\\rVert", "\\lfloor": "\\rfloor", "\\lceil": "\\rceil", "\\lbrace": "\\rbrace", "\\lbrack": "\\rbrack",
};
const DELIMITERS = "()[]|./<>";

/// Un ambiente che vuole prima le sue colonne: `\begin{array}{cc}`.
const COLUMNS = /^\\begin\{d?array\}/;

const after = (state: MathState) => state.tex.slice(state.caret);
const typedAt = (state: MathState, from: number) => state.tex.slice(from, state.caret);

/// Salta `closing` (con uno spazio davanti) se è lì che il cursore sta, e ci
/// mette `text` al suo posto: ciò che si scrive a mano è già in nota.
function over(state: MathState, from: number, closing: RegExp, text: string, reads: PendingRules["reads"]): Outcome | null {
  const found = closing.exec(after(state));
  if (!found) return null;
  const head = state.tex.slice(0, from) + text;
  const tex = head + after(state).slice(found[0].length);
  return reads(tex) ? { kind: "edit", state: { tex, caret: head.length } } : null;
}

/// `\left` o `\right` col suo delimitatore: il primo mette anche quello che
/// chiude, il secondo prende il posto di quello che c'è già.
function side(state: MathState, from: number, command: string, mark: string, { reads, inTable }: PendingRules): Outcome | null {
  const safe = (text: string) => (inTable ? text.replace(/\\\|/g, "\\Vert ").replace(/\|/g, "\\vert ") : text);
  if (command === "\\right") return over(state, from, /^\s*\\right(?![a-zA-Z])\s*(?:\\[a-zA-Z]+ ?|\\.|.)/, `\\right${safe(mark)}`, reads);
  const outcome = insertSymbol(state, `\\left${safe(mark)}§\\right${safe(CLOSES[mark] ?? mark)}`, from, reads);
  return outcome.kind === "edit" ? outcome : null;
}

/// `\begin{nome}` mette anche la sua `\end`, col cursore in mezzo; `\end{nome}`
/// scritto davanti a quella la scavalca.
function environment(state: MathState, from: number, text: string, reads: PendingRules["reads"]): Outcome | null {
  const name = /^\\(?:begin|end)\{([a-zA-Z]+\*?)\}/.exec(text)?.[1];
  if (!name) return null;
  const end = `\\end{${name}}`;
  if (text.startsWith("\\end")) return over(state, from, new RegExp(`^\\s*\\\\end\\{${name.replace("*", "\\*")}\\}`), end, reads);
  const outcome = insertSymbol(state, `${text}§${end}`, from, reads);
  return outcome.kind === "edit" ? outcome : null;
}

/// Il segno `ch` col comando che comincia in `from`.
export function pendingStep(state: MathState, from: number, ch: string, rules: PendingRules): PendingStep {
  if (/[a-zA-Z]/.test(ch)) return "more";
  const typed = typedAt(state, from);
  if (typed === "\\") {
    // Una `\` seguita da un segno: un simbolo come `\{` o `\,`.
    const caret = state.caret + 1;
    const tex = state.tex.slice(0, state.caret) + ch + after(state);
    return rules.reads(tex) ? { kind: "edit", state: { tex, caret } } : "stay";
  }
  const sided = /^(\\left|\\right)(\\?)$/.exec(typed);
  if (sided) {
    if (ch === "\\" && !sided[2]) return "more";
    if ((sided[2] ? "{}|" : DELIMITERS).includes(ch)) return side(state, from, sided[1]!, sided[2] + ch, rules) ?? "end";
    return "end";
  }
  if (/^\\(?:begin|end)$/.test(typed) && ch === "{") return "more";
  if (/^\\(?:begin|end)\{[a-zA-Z]*\*?$/.test(typed)) {
    if (ch === "*") return "more";
    if (ch !== "}") return "end";
    return COLUMNS.test(`${typed}}`) ? "more" : environment(state, from, `${typed}}`, rules.reads) ?? "end";
  }
  if (COLUMNS.test(typed)) {
    if (typed.endsWith("}") ? ch === "{" : ch === "|") return "more";
    return ch === "}" ? environment(state, from, `${typed}}`, rules.reads) ?? "end" : "end";
  }
  // Il grado della radice non è un posto del cursore: entra scritto tutto.
  if ((typed === "\\sqrt" && ch === "[") || /^\\sqrt\[[^\]{}$]*$/.test(typed)) {
    if (ch !== "]") return "{}$".includes(ch) ? "end" : "more";
    const outcome = insertSymbol(state, `${typed}]{§}`, from, rules.reads);
    return outcome.kind === "edit" ? outcome : "end";
  }
  return "end";
}

/// Il cursore sta in una cella, fuori da ogni pezzo che c'è dentro.
export function inCell(state: MathState): boolean {
  return enclosing(mapFormula(state.tex), state.caret)?.atom.kind === "env";
}

/// La `&` scritta in un ambiente messo a mano divide le celle, dove la formula
/// si legge ancora: `null` altrove, e lì è un segno.
export function handCell(state: MathState, reads: PendingRules["reads"]): MathState | null {
  if (!inCell(state)) return null;
  const cell = { tex: `${state.tex.slice(0, state.caret)}&${after(state)}`, caret: state.caret + 1 };
  return reads(cell.tex) ? cell : null;
}

/// Finisce il comando davanti a `next` (vuoto se non è un segno a finirlo):
/// `null` se resta in sospeso, perché non lo conosco o gli manca qualcosa. Un
/// pezzo del catalogo entra coi suoi spazi vuoti (`\sum` è `\sum_{}^{}`), se
/// quel comando è soltanto suo e il segno dopo non ne scrive gli argomenti.
export function finishPending(state: MathState, from: number, next: string, rules: PendingRules): Outcome | null {
  const sided = /^(\\left|\\right)(\\[a-zA-Z]+)$/.exec(typedAt(state, from));
  if (sided) return side(state, from, sided[1]!, sided[2]!, rules);
  const name = pendingName(state, from);
  if (name === null) return null;
  if (name && !"{[(|".includes(next || " ")) {
    const own = SYMBOLS.filter((symbol) => commandName(symbol) === `\\${name}`);
    const outcome = own.length === 1 ? insertSymbol(state, own[0]!.template, from, rules.reads, { inTable: rules.inTable }) : null;
    if (outcome && outcome.kind !== "none") return outcome;
  }
  return finishCommand(state, from, rules.reads);
}
