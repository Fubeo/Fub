// La firma della funzione in cui sta il cursore e i riquadri `.xl-hint` che il
// profilo della formula mostra sotto il campo (`PLAN-ui/src/xlsx-edit.js`,
// `xlHint`). Solo testo e DOM: CodeMirror lo monta `formula.ts`.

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

/// Una funzione di cui si conosce la firma, come la dà il motore:
/// `IF(test, then, else)`.
export interface FormulaSignature {
  readonly signature: string;
  readonly description?: string;
}

/// Un nome di funzione, anche italiano (`TIR.COST`, `PIÙ`).
export const FUNCTION_NAME_PATTERN = "[A-Za-zÀ-ÿ_][\\wÀ-ÿ.]*";

const NAME_BEFORE = new RegExp(`(${FUNCTION_NAME_PATTERN})\\s*$`);

/// Il nome di un foglio fra apici, col suo `!`.
const SHEET_NAME = /^'(?:[^']|'')*'!/;

/// Trova la funzione e l'indice (0-based) dell'argomento in cui si trova
/// `cursorPos` dentro una formula che inizia con `=`, ignorando stringhe e
/// chiamate annidate chiuse. Il nome di un foglio fra apici e una matrice
/// costante (`{1;2}`) sono una cosa sola: i loro separatori non contano.
export function activeCallAtCursor(formula: string, cursorPos: number): ActiveFormulaCall | null {
  if (!formula.startsWith("=")) return null;
  const end = Math.max(0, Math.min(cursorPos, formula.length));
  const stack: { name: string; argIndex: number }[] = [];
  let inQuotes = false;
  let inArray = false;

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
    if (ch === "'") {
      const sheet = SHEET_NAME.exec(formula.slice(i))?.[0];
      if (sheet) i += sheet.length - 1;
      continue;
    }
    if (ch === "{" || ch === "}") inArray = ch === "{";
    if (inArray) continue;
    if (ch === "(") {
      const before = formula.slice(1, i);
      const match = NAME_BEFORE.exec(before);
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

const REPEATED = /^(?:…|\.\.\.)$/;

/// Rende il riquadro firma `.xl-hint > .xl-sig` con l'argomento attivo in `<b>`.
export function renderSignatureHint(
  doc: Document,
  spec: FormulaSignature,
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
    // I puntini finali ripetono l'argomento che li precede: è lui quello che
    // si sta scrivendo, non loro.
    const last = parsed.args.length - 1;
    const clamped = Math.min(argIndex, last > 0 && REPEATED.test(parsed.args[last]!) ? last - 1 : last);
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
    code.textContent = spec.signature;
  }

  const small = doc.createElement("small");
  small.textContent = spec.description ?? "";
  sig.append(code, small);
  wrap.append(sig);
  return wrap;
}

/// Rende il riquadro errore `.xl-hint > .xl-err`.
export function renderErrorHint(doc: Document, message: string): HTMLDivElement {
  const wrap = doc.createElement("div");
  wrap.className = "xl-hint";
  const err = doc.createElement("div");
  err.className = "xl-err";
  err.setAttribute("role", "alert");
  err.textContent = message;
  wrap.append(err);
  return wrap;
}
