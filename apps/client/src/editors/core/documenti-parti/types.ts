// La forma di una parte dell'editor dei documenti, montata nella shell: ciò che la shell dà, e come si carica.
import type { DxPart } from "../../documenti/context";
import type { Look } from "../../../theme/content-look";

export interface DocumentiMountOptions {
  readonly requestMode?: (paneId: string, mode: string) => void;
  readonly requestLook?: (paneId: string, look: Look) => void;
  /** L'avviso del correttore: la parola aggiunta al dizionario, o il suo errore. */
  readonly notify?: (message: string) => void;
  /** Per le prove: la bandiera senza leggere l'indirizzo. */
  readonly enabled?: boolean;
}

/** Carica il codice di una parte; ciò che torna vale per tutti i riquadri, e ogni riquadro la monta per sé. */
export type DocumentiPart = (options: DocumentiMountOptions) => Promise<DxPart>;
