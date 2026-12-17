// La chiave di apertura di una sessione della shell (`read_document`,
// `readPackage`, `document_closed`): la usano le sessioni di testo
// (`document-session.ts`) e quelle del pacchetto (`document-session-package.ts`).

/// Una chiave di apertura nuova: un UUID, o 32 cifre esadecimali dove
/// `crypto.randomUUID` manca (una pagina servita in un contesto non sicuro,
/// come il client di prova su HTTP). Tutte e due stanno nella forma che l'host
/// accetta: da 1 a 64 fra lettere, cifre, `-` e `_`.
export function newOpenKey(): string {
  const random = globalThis.crypto;
  if (typeof random.randomUUID === "function") return random.randomUUID();
  const bytes = random.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
