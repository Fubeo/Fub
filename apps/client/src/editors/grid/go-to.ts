// «Vai a»: la regola che la finestra di Ctrl+G/F5 e la casella del nome
// condividono. Il riferimento lo risolve il provider (`edit.goTo`: una cella,
// un intervallo, `Foglio2!A1:C3`, un nome o una tabella); qui c'è solo come
// si legge ciò che una persona ha scritto, perché le due strade non dicano
// cose diverse sullo stesso testo.

/// Il comando del catalogo che porta la selezione a un riferimento.
export const GO_TO_COMMAND = "edit.goTo";

/// Il riferimento da chiedere al provider, o `null` se non c'è niente da
/// chiedere. Gli spazi attorno non contano, e un «=» davanti (chi copia da una
/// formula) si toglie, come in Excel.
export function goToReference(text: string): string | null {
  const reference = text.trim().replace(/^=/, "").trim();
  return reference ? reference : null;
}

/// I parametri di `edit.goTo` per un riferimento già letto.
export function goToParams(reference: string): { reference: string } {
  return { reference };
}
