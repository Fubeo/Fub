// I campi dell'albero in cui si scrive un nome: la rinomina in posto e la
// cartella nuova (`explorer-entries.ts`).
//
// Il nome di una voce mentre lo si cambia è detto a chi porta via la pagina
// (`state/open-fields.ts`): un clic altrove lo scrive, e chiudendo Fub pure. Un
// nome rifiutato riapre il campo col testo e la ragione (`reopenRename`): chi
// chiude si ferma lì.
//
// L'albero si ridisegna da solo, anche mentre si scrive (un file arrivato, la
// risposta di un'altra cartella): il campo è lo stesso nodo prima e dopo, col
// testo, la scelta, il fuoco e la ragione (`keepFields`).
import { t } from "../i18n/strings";
import { declareField } from "../state/open-fields";
import type { Teardown } from "../ui/lifetime";

export interface RenameField {
  readonly input: HTMLInputElement;
  /// Il nome di prima, che dice di quale voce si parla.
  readonly name: string;
  /// Perché il nome scritto non è andato bene, se il campo si è riaperto.
  readonly problem?: string;
  /// Il campo aspetta ancora una risposta.
  open(): boolean;
  /// Come un clic altrove su `next`.
  confirm(next?: EventTarget | null): Promise<void>;
}

let held: RenameField | null = null;
let confirmHeld: () => Promise<void> = () => Promise.resolve();
const writes = new Map<Promise<void>, string>();
let last: Promise<void> | null = null;
let release: Teardown | null = null;

function typed(): RenameField | null {
  if (!held?.open() || !held.input.isConnected) return null;
  const next = held.input.value.trim();
  return next !== "" && next !== held.name ? held : null;
}

/// Il campo aperto adesso (uno alla volta). Rende la conferma da agganciare
/// agli eventi: la sua scrittura conta finché non è arrivata.
export function holdRename(field: RenameField): (next?: EventTarget | null) => Promise<void> {
  const confirm = async (next?: EventTarget | null): Promise<void> => {
    if (!field.open()) return;
    const write = field.confirm(next);
    writes.set(write, field.name);
    last = write;
    try {
      await write;
    } finally {
      writes.delete(write);
    }
  };
  held = field;
  release ??= declareField({
    name: () => typed()?.name ?? [...writes.values()][0] ?? "",
    at: () => typed()?.input ?? null,
    holds: () => writes.size > 0 || typed() !== null,
    text: () => typed()?.input.value ?? null,
    mark: () => last,
    commit: async () => {
      if (typed()) void confirmHeld();
      await Promise.all(writes.keys());
      const refused = typed();
      if (refused) throw new Error(refused.problem ?? t("document.held_refused"));
    },
  });
  confirmHeld = confirm;
  return confirm;
}

/// Un campo aperto nell'albero, che un ridisegno rimette al suo posto.
export interface TreeField {
  readonly input: HTMLInputElement;
  /// Rimette il campo nell'albero appena ridisegnato; `false` se il suo posto
  /// non c'è più.
  put(): boolean;
  /// Il posto non c'è più: ciò che si era scritto si dice, e il campo si chiude.
  lost(): void;
}

const inTree = new Set<TreeField>();
let moving = false;

export function keepInTree(field: TreeField): Teardown {
  inTree.add(field);
  return () => inTree.delete(field);
}

/// Se un campo che perde il fuoco è stato lasciato davvero: non per un ridisegno,
/// e non perché si è passati a un'altra finestra, dove il nome resta a metà e al
/// ritorno è ancora lì.
export function leftByHand(): boolean {
  return !moving && document.hasFocus();
}

/// Ridisegna l'albero con `draw` tenendo i campi aperti.
export function keepFields(draw: () => void): void {
  const open = [...inTree].filter(({ input }) => input.isConnected);
  const at = open.find(({ input }) => input === document.activeElement)?.input;
  const picked = at ? [at.selectionStart, at.selectionEnd, at.selectionDirection] as const : null;
  const gone: TreeField[] = [];
  moving = open.length > 0;
  try {
    draw();
    for (const field of open) {
      // Un gruppo che si sta chiudendo (`inert`) sparisce fra un attimo.
      const there = field.input.isConnected && !field.input.closest("[inert]");
      if (!there && !field.put()) gone.push(field);
    }
    if (at?.isConnected && document.activeElement !== at) {
      at.focus({ preventScroll: true });
      at.setSelectionRange(picked![0], picked![1], picked![2] ?? undefined);
    }
  } finally {
    moving = false;
  }
  for (const field of gone) field.lost();
}

let problemCount = 0;
/// La frase di ogni campo che ne ha una.
const problems = new WeakMap<HTMLInputElement, HTMLElement>();

/// La frase del nome rifiutato, da rimettere accanto al campo.
export function problemOf(input: HTMLInputElement): HTMLElement | null {
  return problems.get(input) ?? null;
}

/// Il perché di un nome rifiutato, sotto `anchor`, finché non si riprende a
/// scrivere in `input`. `described`: l'id che descrive già il campo. Torna chi
/// lo toglie prima.
export function showNameProblem(input: HTMLInputElement, anchor: HTMLElement, problem: string, described: string | null = null): () => void {
  const note = document.createElement("div");
  note.className = "tree-rename-problem";
  note.id = `rinomina-${++problemCount}`;
  note.setAttribute("role", "alert");
  note.textContent = problem;
  anchor.after(note);
  problems.set(input, note);
  input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-describedby", described ? `${note.id} ${described}` : note.id);
  const clear = (): void => {
    input.removeEventListener("input", clear);
    note.remove();
    problems.delete(input);
    input.removeAttribute("aria-invalid");
    if (described) input.setAttribute("aria-describedby", described);
    else input.removeAttribute("aria-describedby");
  };
  input.addEventListener("input", clear);
  return clear;
}
