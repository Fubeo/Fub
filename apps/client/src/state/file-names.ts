// Ciò che la finestra ricorda di ogni file per nome (il punto di lettura, le
// pagine lette di un PDF) segue il file quando il nome cambia. La regola è una,
// qui: chi ricorda dice soltanto che cosa fare di una voce che si sposta.
//
// Una cartella rinominata è un evento per ogni file che contiene, quindi non c'è
// un caso a parte. Un vault che si apre può dire le rinomine fatte a Fub chiuso
// prima che la sua memoria sia letta: si tengono da parte e si applicano a lettura
// finita, e non toccano mai la memoria del vault che si sta lasciando.
import type { KernelNotice } from "../host/contract";
import type { Lifetime } from "../ui/lifetime";
import { onAnyEvent } from "./kernel";
import { state } from "./store";

export interface FileMemory {
  moved(from: string, to: string): void;
  /// Il file non c'è più. Chi non lo dichiara tiene la voce.
  removed?(id: string): void;
}

export class FileNames {
  readonly #memory: FileMemory;
  #reading = false;
  #early: KernelNotice[] = [];

  constructor(memory: FileMemory) {
    this.#memory = memory;
  }

  mount(lifetime: Lifetime): void {
    lifetime.add(onAnyEvent((notice) => {
      const { type } = notice.event;
      if (type !== "document_renamed" && type !== "entry_renamed" && type !== "document_removed" && type !== "entry_removed") return;
      if (this.#reading || (notice.vault !== undefined && notice.vault !== state.vaultRoot)) this.#early.push(notice);
      else this.#apply(notice);
    }));
  }

  /// Si comincia a leggere la memoria del vault aperto (`state.vaultRoot`).
  reading(): void {
    this.#reading = true;
  }

  /// La memoria è letta: valgono anche i fatti arrivati prima. Quelli di un altro
  /// vault si scordano.
  read(): void {
    this.#reading = false;
    const early = this.#early;
    this.#early = [];
    for (const notice of early) if (notice.vault === undefined || notice.vault === state.vaultRoot) this.#apply(notice);
  }

  #apply({ event }: KernelNotice): void {
    if (event.type === "document_renamed" || event.type === "entry_renamed") {
      if (event.from !== event.to) this.#memory.moved(event.from, event.to);
    } else if (event.type === "document_removed" || event.type === "entry_removed") this.#memory.removed?.(event.id);
  }
}
