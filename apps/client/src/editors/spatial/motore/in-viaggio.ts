// Le scritture di un disegno già chieste al motore e non ancora entrate nel
// documento: il nome di una tavola confermato, un comando, un gesto finito. Chi
// chiude, ricarica o salva le aspetta come quelle di un foglio
// (`WritesInFlight`, `state/document-session-held.ts`).

import { t as testo } from "../../../i18n/strings";
import type { WritesInFlight } from "../../../state/document-session-contract";
import { t } from "../strings";
import { motivoDelRifiuto } from "./rifiuto";
import type { RispostaMotore } from "./sessione";

/// Finisce una scrittura: con `motivo` non è entrata, e chi aspetta lo sa.
export type FineScrittura = (motivo?: string | null) => void;

export class InViaggio implements WritesInFlight {
  readonly #aperte = new Set<Promise<string | null>>();
  #segno = 0;

  /// Una scrittura parte. Resta in viaggio fino a un giro dopo la sua fine: chi
  /// riceve la risposta del motore la scrive nel documento in quel giro.
  parte(): FineScrittura {
    this.#segno++;
    let risolvi: (motivo: string | null) => void = () => {};
    const scrittura = new Promise<string | null>((resolve) => { risolvi = resolve; });
    this.#aperte.add(scrittura);
    let finita = false;
    return (motivo = null) => {
      if (finita) return;
      finita = true;
      setTimeout(() => {
        this.#aperte.delete(scrittura);
        risolvi(motivo);
      }, 0);
    };
  }

  /// `lavoro` è una scrittura; `motivo` dice dalla risposta perché non è entrata.
  segue<T>(lavoro: Promise<T>, motivo: (risposta: T) => string | null = () => null): Promise<T> {
    const finisci = this.parte();
    lavoro.then((risposta) => finisci(motivo(risposta)), () => finisci(testo("document.held_lost")));
    return lavoro;
  }

  /// C'è del testo nuovo che il motore tiene ancora aperto (`mark`).
  scritto(): void {
    this.#segno++;
  }

  any(): boolean {
    return this.#aperte.size > 0;
  }

  async landed(): Promise<void> {
    let perche: string | null = null;
    while (this.#aperte.size > 0) {
      for (const motivo of await Promise.all(this.#aperte)) perche ??= motivo;
    }
    if (perche !== null) throw new Error(perche);
  }

  mark(): string {
    return String(this.#segno);
  }
}

/// Perché la risposta a un comando non cambia il disegno, da dire a chi chiude;
/// `null` se è andato, o se non c'era niente da cambiare.
export function motivoDellaRisposta(risposta: RispostaMotore): string | null {
  if (risposta === null || ("kind" in risposta && risposta.kind === "assente")) return testo("document.held_lost");
  if ("kind" in risposta) return perduta(risposta.message);
  const motivo = risposta.refused === null ? null : motivoDelRifiuto(risposta.refused);
  return motivo === null ? null : perduta(t(motivo));
}

/// La frase di una scrittura rifiutata per `motivo`, che nessun campo tiene più.
export const perduta = (motivo: string): string => testo("document.held_lost_why", { reason: motivo.replace(/\.$/, "") });
