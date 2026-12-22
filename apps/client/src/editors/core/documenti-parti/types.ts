// La forma di una parte dell'editor dei documenti, montata nella shell: ciò che la shell dà, e come si carica.
import type { DxPart } from "../../documenti/context";
import type { DocShellPorts } from "../../documenti/ports";
import type { PackageEngine, PackageSessions } from "../../../state/document-session-package";
import type { Look } from "../../../theme/content-look";

export interface DocumentiMountOptions {
  readonly requestMode?: (paneId: string, mode: string) => void;
  readonly requestLook?: (paneId: string, look: Look) => void;
  /** Il testo scelto in un riquadro è cambiato: la shell rilegge `selectedText`. */
  readonly onSelectionChange?: (paneId: string) => void;
  /** Apre un documento del vault: la copia `.docx` appena salvata. */
  readonly openDocument?: (id: string) => void | Promise<void>;
  /** L'avviso di una parte: la parola aggiunta al dizionario, l'immagine non letta. */
  readonly notify?: (message: string, tone?: "info" | "guasto") => void;
  /** Le immagini e i disegni del vault, le note e le pagine dei link. */
  readonly ports?: DocShellPorts;
}

/** Ciò che l'editor montato dà alle parti, oltre alle scelte della shell. */
export interface DocumentiHost {
  readonly sessions: Pick<PackageSessions<PackageEngine>, "createCopy">;
}

/** Carica il codice di una parte; ciò che torna vale per tutti i riquadri, e ogni riquadro la monta per sé. */
export type DocumentiPart = (options: DocumentiMountOptions, host: DocumentiHost) => Promise<DxPart>;
