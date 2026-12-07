// Aiuti della barra della formula: cache delle funzioni del motore, chiusura
// parentesi, firma con argomento attivo in grassetto e verifica alla conferma
// (`PLAN.md` Piano 7 T39, `PLAN-ui/src/xlsx-edit.js` 113–114, 156–175).

import { motionLevel } from "../../moto";
import { formulaAidText } from "./formula-aiuti-strings";

export interface FormulaFunctionSpec {
  readonly name: string;
  readonly category: string;
  readonly signature: string;
  readonly description: string;
}

export interface ActiveFormulaCall {
  readonly name: string;
  readonly argIndex: number;
}

export interface ParsedSignature {
  readonly head: string;
  readonly args: readonly string[];
  readonly sep: string;
  readonly tail: string;
}

export interface FormulaEvalResult {
  readonly ok: boolean;
  readonly message?: string;
}

export interface FormulaAidDeps {
  readonly loadFunctions: () => Promise<readonly FormulaFunctionSpec[]>;
  readonly evaluateFormula: (formula: string, cell: string) => Promise<FormulaEvalResult>;
  readonly timeoutMs?: number;
}

export interface FormulaAidSession {
  getFunctions(): Promise<readonly FormulaFunctionSpec[]>;
  cachedFunctions(): readonly FormulaFunctionSpec[] | null;
  validateOnCommit(
    formula: string,
    cell: string,
    currentText: () => string,
  ): Promise<{ readonly allowCommit: boolean; readonly formula: string; readonly error: string | null }>;
}

/// Chiude le parentesi tonde rimaste aperte in una formula (ignorando quelle
/// dentro stringhe tra virgolette), come `xlCommit` e Excel.
export function closeOpenParens(formula: string): string {
  if (!formula.startsWith("=")) return formula;
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < formula.length; i++) {
    const ch = formula[i]!;
    if (ch === '"') {
      if (inQuotes && formula[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (inQuotes) continue;
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
  }
  return depth > 0 ? `${formula}${")".repeat(depth)}` : formula;
}

/// Trova la funzione e l'indice (0-based) dell'argomento in cui si trova
/// `cursorPos` dentro una formula che inizia con `=`, ignorando stringhe e
/// chiamate annidate chiuse.
export function activeCallAtCursor(formula: string, cursorPos: number): ActiveFormulaCall | null {
  if (!formula.startsWith("=")) return null;
  const end = Math.max(0, Math.min(cursorPos, formula.length));
  const stack: { name: string; argIndex: number }[] = [];
  let inQuotes = false;

  for (let i = 1; i < end; i++) {
    const ch = formula[i]!;
    if (ch === '"') {
      if (inQuotes && formula[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (inQuotes) continue;
    if (ch === "(") {
      const before = formula.slice(1, i);
      const match = /([A-Za-z_][A-Za-z0-9_.]*)\s*$/.exec(before);
      stack.push({ name: match ? match[1]!.toUpperCase() : "", argIndex: 0 });
    } else if (ch === ")") {
      stack.pop();
    } else if ((ch === "," || ch === ";") && stack.length > 0) {
      stack[stack.length - 1]!.argIndex += 1;
    }
  }

  for (let k = stack.length - 1; k >= 0; k--) {
    const frame = stack[k]!;
    if (frame.name) return { name: frame.name, argIndex: frame.argIndex };
  }
  return null;
}

/// Spezza una firma del motore (es. `IF(test, then, else)` o `SE(test; vero; falso)`)
/// negli argomenti preservando il separatore del motore.
export function splitSignatureArgs(signature: string): ParsedSignature | null {
  const open = signature.indexOf("(");
  const close = signature.lastIndexOf(")");
  if (open < 1 || close <= open) return null;
  const inner = signature.slice(open + 1, close);
  const sep = inner.includes(";") ? ";" : ",";
  const args = inner.trim() === "" ? [] : inner.split(sep).map((a) => a.trim());
  return {
    head: signature.slice(0, open + 1),
    args,
    sep: `${sep} `,
    tail: signature.slice(close),
  };
}

/// Rende il riquadro firma `.xl-hint > .xl-sig` con l'argomento attivo in `<b>`.
export function renderSignatureHint(
  doc: Document,
  spec: FormulaFunctionSpec,
  argIndex: number,
): HTMLDivElement {
  const wrap = doc.createElement("div");
  wrap.className = "xl-hint";
  const sig = doc.createElement("div");
  sig.className = "xl-sig";
  const code = doc.createElement("code");

  const parsed = splitSignatureArgs(spec.signature);
  if (parsed && parsed.args.length > 0) {
    code.append(doc.createTextNode(parsed.head));
    const clamped = Math.min(argIndex, parsed.args.length - 1);
    parsed.args.forEach((arg, idx) => {
      if (idx > 0) code.append(doc.createTextNode(parsed.sep));
      if (idx === clamped) {
        const b = doc.createElement("b");
        b.textContent = arg;
        code.append(b);
      } else {
        code.append(doc.createTextNode(arg));
      }
    });
    code.append(doc.createTextNode(parsed.tail));
  } else {
    code.textContent = spec.signature || spec.name;
  }

  const small = doc.createElement("small");
  small.textContent = spec.description;
  sig.append(code, small);
  wrap.append(sig);
  return wrap;
}

/// Rende il riquadro errore `.xl-hint > .xl-err` e scuote il campo (`220 ms`,
/// spento con moto ridotto).
export function renderErrorHint(doc: Document, message: string, shakeTarget?: HTMLElement): HTMLDivElement {
  const wrap = doc.createElement("div");
  wrap.className = "xl-hint";
  const err = doc.createElement("div");
  err.className = "xl-err";
  err.setAttribute("role", "alert");
  err.textContent = message;
  wrap.append(err);

  if (shakeTarget && motionLevel() === "full" && typeof shakeTarget.animate === "function") {
    shakeTarget.animate(
      [
        { transform: "translateX(0px)" },
        { transform: "translateX(-4px)" },
        { transform: "translateX(4px)" },
        { transform: "translateX(-2px)" },
        { transform: "translateX(0px)" },
      ],
      { duration: 220, easing: "ease-out" },
    );
  }
  return wrap;
}

export function createFormulaAidSession(deps: FormulaAidDeps): FormulaAidSession {
  let cached: readonly FormulaFunctionSpec[] | null = null;
  let inFlight: Promise<readonly FormulaFunctionSpec[]> | null = null;
  let commitGen = 0;
  const timeoutMs = deps.timeoutMs ?? 1000;

  const getFunctions = (): Promise<readonly FormulaFunctionSpec[]> => {
    if (cached !== null) return Promise.resolve(cached);
    if (inFlight !== null) return inFlight;
    const req = deps
      .loadFunctions()
      .then((list) => {
        cached = list;
        return list;
      })
      .finally(() => {
        if (inFlight === req) inFlight = null;
      });
    inFlight = req;
    return req;
  };

  const validateOnCommit = async (
    rawFormula: string,
    cell: string,
    currentText: () => string,
  ): Promise<{ readonly allowCommit: boolean; readonly formula: string; readonly error: string | null }> => {
    if (!rawFormula.startsWith("=")) {
      return { allowCommit: true, formula: rawFormula, error: null };
    }
    const fixed = closeOpenParens(rawFormula);
    const gen = ++commitGen;
    const snapshot = currentText();

    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const result = await Promise.race<FormulaEvalResult | "timeout">([
        deps.evaluateFormula(fixed, cell),
        new Promise<"timeout">((resolve) => {
          timer = setTimeout(() => resolve("timeout"), timeoutMs);
        }),
      ]);
      if (timer !== null) clearTimeout(timer);

      // Risposta vecchia (testo cambiato o altro commit partito): non blocca né sovrascrive
      if (gen !== commitGen || currentText() !== snapshot) {
        return { allowCommit: true, formula: fixed, error: null };
      }
      if (result === "timeout" || result.ok) {
        return { allowCommit: true, formula: fixed, error: null };
      }
      const usesSemi = fixed.includes(";");
      return {
        allowCommit: false,
        formula: fixed,
        error: result.message || formulaAidText(usesSemi ? "syntaxErrorSemi" : "syntaxError"),
      };
    } catch {
      if (timer !== null) clearTimeout(timer);
      return { allowCommit: true, formula: fixed, error: null };
    }
  };

  return {
    getFunctions,
    cachedFunctions: () => cached,
    validateOnCommit,
  };
}
