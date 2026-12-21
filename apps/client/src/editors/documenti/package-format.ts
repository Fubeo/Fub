// Quali file si aprono a pacchetto con l'editor dei documenti: chi deve sapere
// se un file è un documento chiede qui. Il modulo è minuscolo di proposito: lo
// legge anche la shell, che non deve tirarsi dietro l'editor.

/**
 * Il formato con cui l'editor dei documenti apre `id` a pacchetto, o `null` se
 * non è un documento. Un documento aperto a pacchetto non ha la sessione di
 * testo: lo legge, lo salva e lo mette in bozza la sessione del pacchetto
 * (`state/document-session-package.ts`).
 */
export function packageFormatOf(id: string): string | null {
  const name = (id.split("#")[0] ?? id).toLowerCase();
  return /\.(docx|odt|rtf|doc|dot)$/.exec(name)?.[1] ?? null;
}
