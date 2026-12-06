// Due testi a confronto, prima di scegliere quale tenere.
//
// Il banner di conflitto chiedeva «il mio o quello su disco?» senza far vedere
// né l'uno né l'altro. Qui c'è la vista minima che serve a rispondere: un diff
// per righe, con le righe tolte e aggiunte segnate, in una modale della shell.
// Non è un editor di fusione: si guarda, poi si sceglie dal banner.
import { t } from "../i18n/strings";
import { openFrame } from "./dialogs";

export type DiffLine = { kind: "same" | "mine" | "theirs"; text: string };

export type SequenceOp<T> =
  | { kind: "same"; a: T; b: T }
  | { kind: "del"; value: T }
  | { kind: "add"; value: T };

/// Oltre questa misura il confronto costa troppo (è quadratico):
/// `alignSequences` rende `null` e `diffLines` mostra i due testi interi senza allinearli.
export const MAX_CELLS = 4_000_000;

/// Allinea due sequenze con la più lunga sottosequenza comune (LCS).
/// Rende `null` se `a.length * b.length > MAX_CELLS`.
export function alignSequences<T>(
  a: readonly T[],
  b: readonly T[],
  equals: (x: T, y: T) => boolean = (x, y) => x === y,
): SequenceOp<T>[] | null {
  if (a.length * b.length > MAX_CELLS) return null;
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = equals(a[i]!, b[j]!)
        ? table[(i + 1) * width + j + 1]! + 1
        : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }
  const out: SequenceOp<T>[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (equals(a[i]!, b[j]!)) {
      out.push({ kind: "same", a: a[i]!, b: b[j]! });
      i++;
      j++;
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) {
      out.push({ kind: "del", value: a[i++]! });
    } else {
      out.push({ kind: "add", value: b[j++]! });
    }
  }
  while (i < a.length) out.push({ kind: "del", value: a[i++]! });
  while (j < b.length) out.push({ kind: "add", value: b[j++]! });
  return out;
}

/// Il diff per righe fra il testo su disco (`theirs`) e il mio (`mine`): la
/// più lunga sottosequenza comune, poi le righe che restano da una parte sola.
export function diffLines(theirs: string, mine: string): DiffLine[] {
  const a = theirs.split("\n");
  const b = mine.split("\n");
  const aligned = alignSequences(a, b);
  if (aligned === null) {
    return [
      ...a.map((text) => ({ kind: "theirs" as const, text })),
      ...b.map((text) => ({ kind: "mine" as const, text })),
    ];
  }
  return aligned.map((op) =>
    op.kind === "same"
      ? { kind: "same", text: op.a }
      : op.kind === "del"
        ? { kind: "theirs", text: op.value }
        : { kind: "mine", text: op.value },
  );
}

/// Apre il confronto. Si chiude con Esc, col bottone o cliccando fuori: è la
/// finestra comune della shell (`openFrame`), con le sue regole del fuoco e
/// del clic fuori, letto da `pointerdown` perché il tocco che la apre non la
/// richiuda.
export function openCompare(title: string, theirs: string, mine: string): void {
  const frame = openFrame(title, () => {});
  frame.box.classList.add("compare-box");
  const legend = document.createElement("p");
  legend.className = "palette-desc";
  legend.textContent = t("compare.legend");
  const list = document.createElement("ol");
  list.className = "plain-list compare-lines";
  for (const line of diffLines(theirs, mine)) {
    const row = document.createElement("li");
    row.className = "compare-line";
    row.dataset.side = line.kind;
    const sign = line.kind === "mine" ? "+" : line.kind === "theirs" ? "−" : " ";
    row.textContent = `${sign} ${line.text}`;
    if (line.kind !== "same") {
      row.setAttribute("aria-label", `${t(line.kind === "mine" ? "compare.mine" : "compare.theirs")}: ${line.text}`);
    }
    list.append(row);
  }
  const actions = document.createElement("div");
  actions.className = "palette-actions";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = t("app.close");
  close.addEventListener("click", () => frame.close());
  actions.append(close);
  frame.box.append(legend, list, actions);
  close.focus();
}
