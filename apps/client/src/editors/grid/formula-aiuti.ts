// Aiuti della barra della formula: cache delle funzioni del motore, chiusura
// delle parentesi e verifica alla conferma (`PLAN.md` Piano 7 T39,
// `PLAN-ui/src/xlsx-edit.js`, `xlCommit`). La firma e i riquadri sono del
// profilo (`text/profiles/formula-firma.ts`).

import { motionLevel } from "../../moto";
import { formulaAidText } from "./formula-aiuti-strings";

export interface FormulaFunctionSpec {
  readonly name: string;
  readonly category: string;
  readonly signature: string;
  readonly description: string;
}

/// Che cosa dice il motore di una formula: si legge, o no. Il suo messaggio è
/// in inglese e non arriva fin qui.
export interface FormulaEvalResult {
  readonly ok: boolean;
}

export interface FormulaAidDeps {
  /// L'elenco delle funzioni del motore; rigetta se non arriva.
  readonly loadFunctions: () => Promise<readonly FormulaFunctionSpec[]>;
  /// Prova la formula come se stesse nella cella; rigetta se non si può dire.
  readonly evaluateFormula: (formula: string, cell: string) => Promise<FormulaEvalResult>;
  readonly timeoutMs?: number;
}

export interface FormulaCheck {
  readonly allowCommit: boolean;
  /// La formula con le parentesi chiuse e i decimali del file.
  readonly formula: string;
  readonly error: string | null;
}

export interface FormulaAidSession {
  getFunctions(): Promise<readonly FormulaFunctionSpec[]>;
  /// Prova `formula` prima di confermarla nella cella `cell`. Solo un rifiuto
  /// del motore la ferma: un motore lento o muto non tiene in ostaggio ciò
  /// che si è scritto. `decimal` dice quale separatore nominare nell'errore.
  validateOnCommit(formula: string, cell: string, decimal: "." | ","): Promise<FormulaCheck>;
}

/// Chiude le parentesi tonde rimaste aperte in una formula (ignorando quelle
/// dentro i testi tra virgolette, i nomi di foglio tra apici e le parentesi
/// quadre), come `xlCommit` e Excel.
export function closeOpenParens(formula: string): string {
  if (!formula.startsWith("=")) return formula;
  let depth = 0;
  /// Il segno che chiude il testo o il nome in cui si è. Uno raddoppiato si
  /// chiude e si riapre: dentro non c'è niente da contare.
  let quote: string | null = null;
  /// Quante quadre sono aperte. Lì dentro ci sono nomi di colonna, e
  /// l'apostrofo protegge il segno che segue (`T[a'#b]`).
  let square = 0;
  for (let i = 0; i < formula.length; i++) {
    const ch = formula[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === "[") square += 1;
    else if (square > 0) {
      if (ch === "'") i += 1;
      else if (ch === "]") square -= 1;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
  }
  return depth > 0 ? `${formula}${")".repeat(depth)}` : formula;
}

/// Un numero con la virgola, intero: non la fine di un riferimento (`A1,5`) né
/// l'inizio di un intervallo di righe.
const COMMA_NUMBER = /(?<![\p{L}\p{N}_$.,:!'\\])\d+,\d+(?:[eE][+-]?\d+)?(?![\p{L}\p{N}_.,:])/uy;

/// La formula coi numeri come li vuole il file: dove la lingua scrive i
/// decimali con la virgola, `=A1*1,22` diventa `=A1*1.22`. Fra gli argomenti di
/// una funzione e in una matrice la virgola resta: è anche il separatore che la
/// barra mostra (`=SUM(1,2)`), e non si indovina. `unsure` dice se lì c'è un
/// numero così.
export function fileDecimals(formula: string, decimal: "." | ","): { readonly formula: string; readonly unsure: boolean } {
  if (decimal !== "," || !formula.startsWith("=")) return { formula, unsure: false };
  /// Le parentesi aperte: vero se dentro la virgola separa.
  const open: boolean[] = [];
  let quote: string | null = null;
  let square = 0;
  let out = "";
  let unsure = false;
  for (let i = 0; i < formula.length; i++) {
    const ch = formula[i]!;
    out += ch;
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === "[") square += 1;
    else if (square > 0) {
      if (ch === "'") out += formula[++i] ?? "";
      else if (ch === "]") square -= 1;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") open.push(true);
    else if (ch === "(") open.push(/[\p{L}\p{N}_.)]\s*$/u.test(formula.slice(0, i)));
    else if (ch === ")" || ch === "}") open.pop();
    else {
      COMMA_NUMBER.lastIndex = i;
      const number = COMMA_NUMBER.exec(formula)?.[0];
      if (number === undefined) continue;
      const separates = open[open.length - 1] ?? false;
      unsure ||= separates;
      out = out.slice(0, -1) + (separates ? number : number.replace(",", "."));
      i += number.length - 1;
    }
  }
  return { formula: out, unsure };
}

/// Il campo che trema quando la formula non si legge, come il simulatore
/// (`xlCommit`): 220 ms, fermo col moto ridotto.
export function shakeField(target: HTMLElement): void {
  if (motionLevel() !== "full" || typeof target.animate !== "function") return;
  target.animate(
    [{ translate: "0" }, { translate: "-4px" }, { translate: "4px" }, { translate: "-2px" }, { translate: "0" }],
    { duration: 220 },
  );
}

/// Perché la formula non si legge. Il separatore da nominare è quello che la
/// persona usa: quello che ha scritto, o quello della sua lingua.
function refusalText(formula: string, decimal: "." | ",", unsure: boolean): string {
  if (unsure && formula.includes(";")) return formulaAidText("syntaxErrorDecimal");
  const semicolon = formula.includes(";") || (decimal === "," && !formula.includes(","));
  return formulaAidText(semicolon ? "syntaxErrorSemi" : "syntaxError");
}

export function createFormulaAidSession(deps: FormulaAidDeps): FormulaAidSession {
  let cached: readonly FormulaFunctionSpec[] | null = null;
  let inFlight: Promise<readonly FormulaFunctionSpec[]> | null = null;
  const timeoutMs = deps.timeoutMs ?? 1000;

  return {
    getFunctions() {
      if (cached !== null) return Promise.resolve(cached);
      inFlight ??= deps
        .loadFunctions()
        .then((list) => (cached = list))
        .finally(() => {
          inFlight = null;
        });
      return inFlight;
    },
    async validateOnCommit(raw, cell, decimal) {
      const { formula, unsure } = fileDecimals(closeOpenParens(raw), decimal);
      const allowed: FormulaCheck = { allowCommit: true, formula, error: null };
      if (!formula.startsWith("=")) return allowed;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race<FormulaEvalResult>([
          deps.evaluateFormula(formula, cell),
          new Promise((resolve) => {
            timer = setTimeout(() => resolve({ ok: true }), timeoutMs);
          }),
        ]);
        return result.ok ? allowed : { allowCommit: false, formula, error: refusalText(formula, decimal, unsure) };
      } catch {
        return allowed;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
