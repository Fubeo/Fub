// La tabella di «Avanzate» (T59), nella parte «Scheda» dell'ispettore: i campi
// del nodo grezzo (`raw-node.ts`) come righe da scrivere a mano. Un valore si
// prende con Invio o lasciando il campo; se la scelta cambia prima, l'ispettore
// lo conferma sulla scheda di prima. Le righe seguono i campi del nodo sul
// posto: un campo che arriva o se ne va non tocca quello che si sta scrivendo.
// In sola lettura i campi si leggono e si copiano.

import { t } from "../../../i18n/strings";
import { composingKey } from "../../../kit/ime";
import { identifier } from "../../../ui/a11y";
import type { Lifetime } from "../../../ui/lifetime";
import { DROP_MIN_SIZE } from "../drop-layout";
import type { CanvasNode } from "../model";
import { rawFields, setRawField, type RawField, type RawLock, type RawProblem } from "./raw-node";
import type { Draft } from "./drafts";
import { typedText, type TypedText } from "./typed-text";

/** Il nome di un problema del nodo grezzo, per chi legge. */
function rawProblemText(problem: RawProblem): string {
  switch (problem) {
    case "json":
      return t("canvas.inspector.raw.problem.json");
    case "number":
      return t("canvas.inspector.raw.problem.number");
    case "text":
      return t("canvas.inspector.raw.problem.text");
    case "small":
      return t("canvas.inspector.raw.problem.small", { min: String(DROP_MIN_SIZE) });
    case "id":
      return t("canvas.inspector.raw.problem.id");
    case "type":
      return t("canvas.inspector.raw.problem.type");
    case "ink":
      return t("canvas.inspector.raw.problem.ink");
    case "shape":
      return t("canvas.inspector.raw.problem.shape");
  }
}

/** Ciò che la tabella chiede all'ispettore. */
export interface RawTablePort {
  readOnly(): boolean;
  /** Il nodo `id` com'è nella lavagna, o niente se non c'è più. */
  node(id: string): CanvasNode | undefined;
  /** Scrive il nodo al posto di quello con lo stesso id, in un commit; falso se la lavagna non l'ha preso. */
  write(node: CanvasNode): boolean;
}

/** La tabella di «Avanzate»: i campi del nodo, ognuno col suo JSON, scritto a mano. */
export interface RawTable {
  readonly element: HTMLElement;
  /** La stessa scheda com'è adesso: i campi che non si stanno scrivendo si rileggono. */
  sync(node: CanvasNode): void;
  /**
   * Conferma i valori scritti e non confermati, in un commit solo: rende le parole di
   * quelli che non si sono presi, che restano scritti.
   */
  confirm(): string[];
  /** I valori scritti e non confermati, per la scheda che la tabella mostra. */
  drafts(): Draft[];
}

/** Una riga della tabella; senza `input` il campo non si scrive a mano. */
interface RawRow {
  readonly element: HTMLTableRowElement;
  readonly input: HTMLInputElement | null;
  /** Il testo messo o confermato; `null` se il campo si legge e basta. */
  readonly typed: TypedText | null;
  /** Perché il valore scritto non si legge, finché resta nel campo. */
  problem: string | null;
}

export function rawTable(dom: Document, life: Lifetime, port: RawTablePort, node: CanvasNode): RawTable {
  let current = node;
  const rows = new Map<string, RawRow>();
  /// Una riga che si sposta perde il fuoco: non è chi scrive che conferma.
  let arranging = false;

  const table = dom.createElement("table");
  table.className = "canvas-inspector-raw";
  const error = dom.createElement("p");
  error.className = "canvas-inspector-note";
  error.setAttribute("aria-live", "polite");
  error.hidden = true;
  /// L'avviso resta finché una riga è da correggere: `first`, se ha un
  /// problema, è quella appena confermata.
  const show = (first?: RawRow): void => {
    const message = first?.problem ?? [...rows.values()].find((row) => row.problem !== null)?.problem ?? null;
    if (error.textContent !== (message ?? "")) error.textContent = message ?? "";
    error.hidden = message === null;
  };
  const mark = (row: RawRow, problem: string | null): void => {
    row.problem = problem;
    if (problem === null) row.input?.removeAttribute("aria-invalid");
    else row.input?.setAttribute("aria-invalid", "true");
  };
  const fieldProblem = (key: string, problem: RawProblem): string =>
    t("canvas.inspector.raw.field_problem", { field: key, problem: rawProblemText(problem) });

  const dirty = (row: RawRow): boolean => row.input !== null && row.typed !== null && row.typed.dirty(row.input.value);

  const differs = (row: RawRow): boolean => row.input !== null && row.typed !== null && row.typed.differs(row.input.value);

  /// Conferma i campi che dicono altro da ciò che gli si era messo, in un
  /// commit solo; rende quelli che non si leggono, con le parole di che cosa
  /// non va. Un campo da correggere non trattiene gli altri.
  const commit = (entries: readonly (readonly [string, RawRow])[]): RawRow[] => {
    const now = port.readOnly() ? undefined : port.node(current.id);
    if (now === undefined) return [];
    const problems: RawRow[] = [];
    const good: { entry: readonly [string, RawRow]; typed: TypedText; text: string }[] = [];
    let next = now;
    for (const entry of entries) {
      const [key, row] = entry;
      const { input, typed } = row;
      if (input === null || typed === null) continue;
      mark(row, null);
      if (!dirty(row)) continue;
      const edited = setRawField(next, key, input.value);
      if ("problem" in edited) {
        mark(row, fieldProblem(key, edited.problem));
        problems.push(row);
        continue;
      }
      next = edited.node;
      good.push({ entry, typed, text: input.value });
    }
    // Confermati solo se la lavagna li ha presi: rifiutati, restano scritti.
    if (good.length > 0 && port.write(next)) {
      for (const { typed, text } of good) typed.shows(now.id, true, text);
    } else if (good.length > 1) {
      // Rifiutati insieme: uno per volta, così uno solo non trattiene gli altri.
      for (const { entry } of good) commit([entry]);
    }
    show(problems[0]);
    return problems;
  };

  const rowOf = (key: string, lock: RawLock | null): RawRow => {
    const element = dom.createElement("tr");
    element.dataset.key = key;
    const head = dom.createElement("th");
    head.scope = "row";
    const id = identifier("canvas-inspector-raw");
    const name = dom.createElement("label");
    name.htmlFor = id;
    name.textContent = key;
    head.append(name);
    const cell = dom.createElement("td");
    element.append(head, cell);
    if (lock === "ink" || lock === "shape") {
      element.dataset.locked = "";
      cell.textContent = t(lock === "ink" ? "canvas.inspector.ink_locked" : "canvas.inspector.shape_locked");
      return { element, input: null, typed: null, problem: null };
    }
    const input = dom.createElement("input");
    input.type = "text";
    input.id = id;
    input.spellcheck = false;
    input.autocomplete = "off";
    cell.append(input);
    // `id` e `type` si leggono e si copiano, non si scrivono.
    return { element, input, typed: lock === null ? typedText() : null, problem: null };
  };

  /// Mette le righe nell'ordine dei campi, muovendo solo quelle fuori posto.
  /// La riga di un campo che non c'è più se ne va, se non vi si sta scrivendo.
  const arrange = (fields: readonly RawField[]): void => {
    const active = dom.activeElement;
    const typing = [...rows.values()].find((row) => row.input !== null && row.input === active)?.input ?? null;
    const caret = typing === null ? null : ([typing.selectionStart, typing.selectionEnd] as const);
    const wanted = new Set(fields.map((field) => field.key));
    arranging = true;
    try {
      for (const [key, row] of rows) {
        if (wanted.has(key) || differs(row)) continue;
        rows.delete(key);
        row.element.remove();
      }
      let at = table.firstElementChild as HTMLElement | null;
      for (const { key, lock } of fields) {
        while (at !== null && !wanted.has(at.dataset.key!)) at = at.nextElementSibling as HTMLElement | null;
        const row = rows.get(key) ?? rowOf(key, lock);
        rows.set(key, row);
        if (row.element === at) at = at.nextElementSibling as HTMLElement | null;
        else table.insertBefore(row.element, at);
      }
      if (typing !== null && typing.isConnected && dom.activeElement !== typing) {
        typing.focus({ preventScroll: true });
        typing.setSelectionRange(caret![0], caret![1]);
      }
    } finally {
      arranging = false;
    }
  };

  const sync = (next: CanvasNode): void => {
    current = next;
    const fields = rawFields(next);
    arrange(fields);
    const readOnly = port.readOnly();
    for (const { key, text } of fields) {
      const row = rows.get(key)!;
      const { input, typed } = row;
      if (input === null) continue;
      input.readOnly = typed === null || readOnly;
      // Il campo che si sta scrivendo, o da correggere, resta di chi scrive,
      // anche se la lavagna si ferma prima di averlo preso.
      const kept = differs(row);
      if (!kept) {
        if (input.value !== text) input.value = text;
        mark(row, null);
      }
      typed?.shows(next.id, !readOnly, kept ? undefined : text);
    }
    show();
  };

  /// La riga di un ascolto della tabella: le righe vengono e vanno, gli
  /// ascolti sono uno solo per tutte.
  const rowAt = (target: EventTarget | null): readonly [string, RawRow] | null =>
    [...rows].find(([, row]) => row.input !== null && row.input === target) ?? null;
  life.listen(table, "change", (event) => {
    const at = arranging ? null : rowAt(event.target);
    if (at !== null) commit([at]);
  }, { capture: true });
  life.listen(table, "keydown", (event) => {
    const at = composingKey(event) ? null : rowAt(event.target);
    if (at === null || at[1].typed === null) return;
    const row = at[1];
    if (event.key === "Enter") {
      event.preventDefault();
      commit([at]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      row.typed!.shows(current.id, !port.readOnly(), row.input!.value);
      sync(current);
    }
  }, { capture: true });

  const wrap = dom.createElement("div");
  const note = dom.createElement("p");
  note.className = "canvas-inspector-note";
  note.textContent = t("canvas.inspector.raw_note");
  wrap.append(table, error, note);
  sync(node);

  return {
    element: wrap,
    sync,
    // Un campo svuotato non ha testo da perdere.
    confirm: () => commit([...rows].filter(([, row]) => dirty(row)))
      .filter(({ input }) => input!.value.trim() !== "")
      .map(({ problem }) => problem!),
    drafts: () => [...rows].filter(([, row]) => dirty(row) && row.input!.value.trim() !== "").map(([key, row]): Draft => {
      const text = row.input!.value;
      return {
        kind: "node",
        ids: [current.id],
        change: (now) => {
          const edited = setRawField(now, key, text);
          return "problem" in edited ? fieldProblem(key, edited.problem) : edited.node;
        },
      };
    }),
  };
}
