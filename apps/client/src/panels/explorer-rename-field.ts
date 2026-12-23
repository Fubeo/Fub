// Il nome di una voce dell'albero mentre lo si cambia, detto a chi porta via la
// pagina (`state/open-fields.ts`): un clic altrove lo scrive, e chiudendo Fub
// pure. Un nome rifiutato riapre il campo col testo e la ragione
// (`reopenRename`): chi chiude si ferma lì.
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
