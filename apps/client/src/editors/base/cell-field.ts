// Le celle di una Base in cui si sta scrivendo, dette a chi porta via la pagina
// (`state/open-fields.ts`): ciò che scrivono va in altre note, e la sessione del
// `.base` non ne sa niente.
import { declareField } from "../../state/open-fields";
import type { Teardown } from "../../ui/lifetime";
import type { BaseExpected } from "./data";

/// Una cella in modifica (`cellDrafts`): il testo del campo, la proprietà
/// letta al primo tasto, e dove è arrivata. `editing` si scrive alla
/// conferma (Invio, Tab, un clic fuori, la Base chiusa); `writing` è partita;
/// `conflict` aspetta la scelta fra il testo scritto e quello sul disco.
export interface CellDraft {
  readonly doc: string;
  readonly column: string;
  text: string;
  expected: BaseExpected;
  state: "editing" | "writing" | "conflict";
}

export interface CellPorts {
  /// La Base di cui si parla nell'avviso.
  name(): string;
  /// La superficie della Base.
  at(): Node;
  readonly drafts: Map<string, CellDraft>;
  /// Il testo è quello che la nota ha già.
  same(draft: CellDraft): boolean;
  /// Fa partire le scritture che aspettano il passaggio del fuoco.
  deliver(): void;
  confirm(key: string): Promise<void>;
  /// La frase di una cella che aspetta la scelta.
  waiting(draft: CellDraft): string;
}

export interface CellField {
  /// Tiene il conto di una scrittura in volo, che torna la ragione se fallisce.
  track(write: Promise<string | null>): Promise<void>;
  /// Si scrive per chi sta per chiudere: un testo rifiutato resta nella cella.
  readonly committing: boolean;
  readonly stop: Teardown;
}

export function declareCells(ports: CellPorts): CellField {
  const writes = new Set<Promise<string | null>>();
  let last: Promise<string | null> | null = null;
  let committing = false;
  const typing = (): [string, CellDraft][] =>
    [...ports.drafts].filter(([, draft]) => draft.state !== "editing" || !ports.same(draft));
  const stop = declareField({
    name: ports.name,
    at: ports.at,
    holds: () => writes.size > 0 || typing().length > 0,
    text: () => {
      const open = typing().filter(([, draft]) => draft.state !== "writing");
      return open.length === 0 ? null : JSON.stringify(open.map(([key, draft]) => [key, draft.text]));
    },
    mark: () => last,
    // Una cella in conflitto dice da sé la scelta da fare.
    explained: () => typing().some(([, draft]) => draft.state === "conflict"),
    commit: async () => {
      committing = true;
      try {
        ports.deliver();
        for (const [key, draft] of typing()) {
          if (draft.state !== "editing") continue;
          draft.state = "writing";
          void ports.confirm(key);
        }
        const failed = (await Promise.all(writes)).find((reason) => reason !== null);
        if (failed) throw new Error(failed);
        const conflict = typing().find(([, draft]) => draft.state === "conflict");
        if (conflict) throw new Error(ports.waiting(conflict[1]));
      } finally {
        committing = false;
      }
    },
  });
  return {
    track: async (write) => {
      writes.add(write);
      last = write;
      try {
        await write;
      } finally {
        writes.delete(write);
      }
    },
    get committing() {
      return committing;
    },
    stop,
  };
}
