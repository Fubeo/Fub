// «Salva una copia .docx»: il documento com'è adesso in un file nuovo accanto
// all'originale, che non si tocca. Un file che c'è già non si sovrascrive
// mai: il nome prende ` (2)`, ` (3)`… finché l'host lo trova libero.
import { DocumentPackageFailure } from "../../../host/contract-documents";
import { nameFault } from "../../../rules/mirrored";
import { nameFaultText } from "../../../ui/name-fault";
import { docStateText } from "./strings";

/** Crea il file `id` coi byte dati; rifiuta con `exists` se c'è già. */
export type CreateCopy = (id: string, bytes: Uint8Array) => Promise<void>;

/** Un nome che non si può usare, con la frase che lo spiega. */
export class CopyNameError extends Error {}

const MAX_COPIES = 999;

/** L'id dell'`n`-esima copia: la cartella e il nome dell'originale, con `.docx`. */
export function copyId(id: string, n: number): string {
  const slash = id.lastIndexOf("/") + 1;
  const name = id.slice(slash);
  const dot = name.lastIndexOf(".");
  const stem = [...(dot > 0 ? name.slice(0, dot) : name)];
  const tail = n === 1 ? ".docx" : ` (${n}).docx`;
  // Un nome troppo lungo si accorcia un carattere alla volta, mai a metà.
  for (;;) {
    const path = `${id.slice(0, slash)}${stem.join("").trimEnd()}${tail}`;
    const fault = nameFault(path, "new");
    if (fault === null) return path;
    if (fault !== "too-long" || stem.length <= 1) throw new CopyNameError(nameFaultText(fault));
    stem.pop();
  }
}

/** Scrive la copia e ne dice l'id. */
export async function saveCopy(id: string, bytes: Uint8Array, create: CreateCopy): Promise<string> {
  for (let n = 1; n <= MAX_COPIES; n++) {
    const path = copyId(id, n);
    try {
      await create(path, bytes);
      return path;
    } catch (error) {
      if (!(error instanceof DocumentPackageFailure && error.detail.kind === "exists")) throw error;
    }
  }
  throw new CopyNameError(docStateText("copyNoName"));
}
