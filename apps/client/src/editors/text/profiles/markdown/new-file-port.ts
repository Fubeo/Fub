// La porta con cui il «/» fa nascere una Base o una lavagna accanto alla nota
// (E12, T47): passa dal registro dei comandi, come la palette e i menu
// «Nuovo» (UX-046). Il nome proposto, la cartella, il testo del file, il
// rifiuto di un nome preso e l'annullamento sono del comando; qui restano la
// domanda del nome e il link che lo trova.
import type { CommandOutcome } from "../../../../host/contract";
import { api } from "../../../../host/ipc";
import { resolvedReference } from "../../../../host/query";
import { promptText } from "../../../../ui/dialogs";
import type { LiveCardBoards } from "./live-cards";
import type { NewBasePort } from "./slash";
import { liveStrings } from "./strings";

/// Il comando che fa nascere ciascun tipo di file.
const CREATE_COMMAND = { base: "base.create", canvas: "canvas.create" } as const;

/// Ciò che la porta chiede alla superficie: la nota di adesso (una rinomina
/// la cambia), il suo vault, se si scrive ancora, come dire un guasto.
export interface NewFileHost {
  readonly note: () => string;
  readonly vault?: string | null;
  readonly writable: () => boolean;
  readonly notify: (message: string) => void;
}

/// Il file che l'esito nomina: il primo documento del piano in simulazione,
/// quello da aprire applicato. Un esito senza è un guasto del comando.
function namedDoc(command: string, outcome: CommandOutcome): string {
  const effect = outcome.effect;
  const doc = effect.kind === "plan" ? effect.docs[0] : effect.kind === "navigate" ? effect.doc : undefined;
  if (doc === undefined) throw new Error(`${command}: l'esito non nomina il file`);
  return doc;
}

export function newFilePort(kind: keyof typeof CREATE_COMMAND, host: NewFileHost): NewBasePort {
  const command = CREATE_COMMAND[kind];
  return {
    note: host.note(),
    propose: async (folder) => namedDoc(command, await api.invokeCommand(command, { folder }, "dry_run", host.vault)),
    create: async (folder, name, extra) =>
      namedDoc(command, await api.invokeCommand(command, { ...extra, folder, name }, "apply", host.vault)),
    resolve: async (page) => (await resolvedReference({ kind: "wiki", value: { page } }, host.note()))?.doc ?? null,
    ask: (proposal, taken) => promptText({
      title: liveStrings.t(kind === "base" ? "base.new.title" : "canvas.new.title"),
      label: taken !== null
        ? liveStrings.t("base.new.taken", { name: taken })
        : liveStrings.t(kind === "base" ? "base.new.name" : "canvas.new.name"),
      value: proposal,
      okLabel: liveStrings.t("base.new.create"),
    }),
    writable: host.writable,
    notify: host.notify,
  };
}

/// Le porte di «Annota» (T49): la sua lavagna nasce col testo della scheda
/// che annota, che `canvas.create` non sa scrivere (fa nascere soltanto una
/// lavagna vuota), e resta una scrittura del client che non prende il posto
/// di un file.
export function annotationBoards(host: NewFileHost): LiveCardBoards {
  return {
    taken: async (file) =>
      (await resolvedReference({ kind: "wiki", value: { page: file } }, host.note()).catch(() => null)) !== null,
    create: async (id, text) => {
      await api.resourceWrite(id, new TextEncoder().encode(text), null, host.vault);
    },
  };
}
