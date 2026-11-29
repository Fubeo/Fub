// Il gergo del codice che non arriva a chi scrive.
//
// Ogni voce è una parola che nel codice è giusta e nell'interfaccia no, con la
// parola da usare al suo posto. È il glossario e insieme il guard:
// `gergo.test.ts` cerca queste parole nei testi italiani del catalogo, così una
// frase nuova che le riporta dentro non passa.
//
// Si guarda il testo che si legge: i segnaposto (`{view}`) sono nomi di
// argomenti, non parole, e restano fuori dal confronto.

export interface Gergo {
  /// Come si riconosce, a parola intera e senza badare alle maiuscole.
  readonly parola: RegExp;
  /// Che cosa si scrive invece.
  readonly invece: string;
}

export const GERGO: readonly Gergo[] = [
  { parola: /\bwatcher\b/i, invece: "«le modifiche fatte fuori da Fub»" },
  { parola: /\bsnapshot\b/i, invece: "«copia completa»" },
  { parola: /\bkernel\b/i, invece: "«il vault», o niente: chi scrive non vede il nucleo" },
  { parola: /\bshell\b/i, invece: "«la finestra»" },
  { parola: /\bbuffer\b/i, invece: "«il testo che è in Fub»" },
  { parola: /\bdrain\w*/i, invece: "«mettere in salvo le modifiche»" },
  { parola: /\bview\b/i, invece: "«vista»" },
  { parola: /\brender\w*/i, invece: "«disegnare», «resa»" },
  { parola: /\bscocca\b/i, invece: "«cornice»" },
  { parola: /\boklch\b/i, invece: "«tinta»" },
  { parola: /\bpayload\b/i, invece: "«contenuto»" },
  { parola: /\bruntime\b/i, invece: "«attivo», «stato dei componenti»" },
  // Maiuscolo: l'estensione `.wasm` di un file è un nome che si legge sul disco.
  { parola: /\bWASM\b/, invece: "«componenti», «motore dei componenti»" },
  { parola: /\bABI\b/, invece: "«versione del contratto»" },
  { parola: /\bfeed\b/i, invece: "«catalogo»" },
  // Il formato legge e scrive il file: chi scrive non vede né l'uno né l'altra.
  { parola: /\bcodec\b/i, invece: "«il formato»" },
  { parola: /\bproiezion[ei]\b/i, invece: "«come Fub legge il documento»" },
  // Una revisione si dice per quello che è, non col suo numero interno.
  { parola: /\br\d+\b/, invece: "«versione», con la data" },
  // Il menu dice «Nota da un modello…»: il dialogo e i suoi campi non lo
  // chiamano in un altro modo (UX-6201).
  { parola: /\btemplates?\b/i, invece: "«modello»" },
  // Un campo vuoto si spiega a parole, non con un'uguaglianza.
  { parola: /\bvuoto\s*=/i, invece: "«Come il sistema», «tutto il vault»: il valore che vale" },
];

/// Le parole di gergo in un testo, nell'ordine del glossario.
export function gergoIn(text: string): Gergo[] {
  const read = text.replace(/\{[^}]*\}/g, " ");
  return GERGO.filter((voce) => voce.parola.test(read));
}
