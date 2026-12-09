// La concentrazione della shell del computer: l'attributo che la pelle legge,
// il bottone «Esci dalla concentrazione» nella banda ed Esc. Sta fuori da
// `desktop-shell.ts`, che la monta e la chiama dai suoi comandi.
import { t, onLanguage } from "./i18n/strings";
import { escapeLeavesConcentration, setConcentrating } from "./state/concentration";
import { focusEditor } from "./state/document-controller";
import { notify } from "./ui/notify";
import type { Lifetime } from "./ui/lifetime";

/// Come si esce dalla concentrazione lo si dice una volta per finestra: chi
/// l'ha letto lo sa, e ripeterlo a ogni ingresso riempirebbe le notifiche della
/// stessa istruzione.
let focusHinted = false;

/// La scrittura senza cornice: cassetti, ispettore, linguette e barra di
/// formato escono di scena, il binario e la barra del titolo si attenuano e
/// tornano al passaggio (un pannello chiesto dal binario fa uscire dalla
/// concentrazione); lo stesso comando, Esc o «Esci dalla concentrazione» nella banda
/// li rimettono. Lo stato lo legge anche chi sta sotto la shell
/// (`state/concentration.ts`); la pelle legge `data-focus-mode`.
export function toggleFocusMode(force?: boolean): void {
  const app = document.getElementById("app");
  if (!app) return;
  const on = force ?? !app.hasAttribute("data-focus-mode");
  app.toggleAttribute("data-focus-mode", on);
  setConcentrating(on);
  const exit = document.getElementById(FOCUS_EXIT_ID);
  if (exit) {
    // Il bottone che sparisce non si porta via il fuoco: torna al testo.
    if (!on && exit === document.activeElement) focusEditor();
    exit.hidden = !on;
  }
  if (on && !focusHinted) {
    focusHinted = true;
    notify(t("shell.focus_on"), "info");
  }
}

const FOCUS_EXIT_ID = "status-focus-exit";

/// «Esci dalla concentrazione», in testa alla parte destra della banda, e Esc.
/// Esc esce soltanto se nessuno l'ha già preso: un menu, un dialogo, la
/// sbirciata, un completamento o il «/» lo chiudono in cattura o nell'editor
/// con `preventDefault`, e la concentrazione aspetta il prossimo. Con Vim
/// acceso Esc resta di Vim, che lo prende sempre. Il tasto Esc dei Blocchi
/// in concentrazione non seleziona il blocco (`blocks/selection.ts`).
export function mountConcentration(lifetime: Lifetime): void {
  const end = document.getElementById("status-end");
  if (end) {
    const exit = document.createElement("button");
    exit.type = "button";
    exit.id = FOCUS_EXIT_ID;
    exit.className = "status-item status-item--button status-focus-exit";
    exit.hidden = !document.getElementById("app")?.hasAttribute("data-focus-mode");
    const label = (): void => {
      exit.textContent = t("shell.focus_exit");
    };
    label();
    lifetime.add(onLanguage(label));
    lifetime.listen(exit, "click", () => toggleFocusMode(false));
    end.prepend(exit);
    lifetime.add(() => exit.remove());
  }
  lifetime.listen(document, "keydown", (event: KeyboardEvent) => {
    if (!escapeLeavesConcentration(event)) return;
    event.preventDefault();
    toggleFocusMode(false);
  });
  lifetime.add(() => setConcentrating(false));
}
