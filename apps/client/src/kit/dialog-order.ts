// L'ordine dei pulsanti di ogni finestra di dialogo di Fub, deciso qui e
// soltanto qui (UX-038).
//
// La via d'uscita sicura sta a sinistra, l'azione che conferma o distrugge
// all'estremo destro: è l'ordine delle finestre del sistema su Linux e su
// macOS, e chi passa da una finestra all'altra trova l'azione sempre nello
// stesso posto. Prima «Salva ricerca» metteva OK a sinistra e «Modifiche non
// salvate» lo metteva a destra: un clic d'abitudine confermava senza leggere.
//
// Lo spendono il dialogo del kit (`kit/dialog.ts`) e la riga delle azioni
// della `.modale` della shell (`ui/dialogs.ts`, `ui/palette.ts`): chi chiama
// elenca le azioni nell'ordine che vuole, e la finestra le dispone. L'ordine
// del DOM è quello che si vede, così Tab le percorre da sinistra a destra.
//
// Un modulo senza dipendenze: lo leggono il kit e `ui/` senza cicli.

/// La specie di un'azione, come quella dei pulsanti del kit.
export type DialogActionRole = "primary" | "normal" | "danger" | undefined;

/// Un'azione che conferma o distrugge: va in fondo alla riga.
export function commits(kind: DialogActionRole): boolean {
  return kind === "primary" || kind === "danger";
}

/// Le azioni nell'ordine della finestra: prima quelle che non confermano niente
/// (Annulla, Chiudi, Tienila aperta), poi quelle che confermano; dentro ogni
/// gruppo resta l'ordine di chi chiama.
export function inDialogOrder<T>(actions: readonly T[], kindOf: (action: T) => DialogActionRole): T[] {
  return [...actions.filter((action) => !commits(kindOf(action))), ...actions.filter((action) => commits(kindOf(action)))];
}

/// La specie di un pulsante della `.modale` dalla sua classe.
export function buttonRole(button: Element): DialogActionRole {
  if (button.classList.contains("danger")) return "danger";
  if (button.classList.contains("primary")) return "primary";
  return "normal";
}

/// Mette i pulsanti di una riga della `.modale` nell'ordine della finestra,
/// leggendo la specie dalla classe (`primary`, `danger`).
export function placeActions(row: HTMLElement, buttons: readonly HTMLElement[]): void {
  row.append(...inDialogOrder(buttons, buttonRole));
}
