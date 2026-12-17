// I caratteri installati nel sistema, per le famiglie che un documento chiede
// e che né il documento né i gemelli metrici hanno (piano dell'editor Word,
// T19 e T22). Li dà l'host, che li legge dove la finestra non arriva
// (`api.readFont`, `read_document_font`): per nome di famiglia e stile, mai
// per percorso. Una famiglia può avere più file (i suoi stili).

import type { DocumentAssetPort } from "../../../host/contract-documents";

export type SystemFonts = (family: string) => Promise<readonly Uint8Array[]>;

/** Nessun carattere del sistema: dove non c'è un host che li dà (le prove, il banco). */
export const systemFonts: SystemFonts = async () => [];

/** I quattro stili come li chiede il mediatore: tondo, neretto, corsivo, neretto corsivo. */
const STYLES: readonly (readonly [bold: boolean, italic: boolean])[] = [
  [false, false],
  [true, false],
  [false, true],
  [true, true],
];

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * I file della famiglia `family` che l'host trova nel sistema, nei quattro
 * stili, senza ripetere lo stesso file (una raccolta `.ttc` può rispondere per
 * più stili). Uno stile rifiutato o in errore manca e basta: il mediatore usa
 * gli altri, o il ripiego del motore.
 */
export function hostSystemFonts(port: Pick<DocumentAssetPort, "readFont">): SystemFonts {
  return async (family) => {
    const styles = await Promise.all(
      STYLES.map(([bold, italic]) => port.readFont(family, bold, italic).catch(() => null)),
    );
    const files: Uint8Array[] = [];
    for (const bytes of styles) {
      if (bytes !== null && bytes.byteLength > 0 && !files.some((file) => sameBytes(file, bytes))) files.push(bytes);
    }
    return files;
  };
}
