// Il nome di un vault nella scheda dei vault conosciuti, e il modo di cambiarlo.
//
// Il nome è del registro di macchina (`set_vault_look`), non della cartella:
// rinominare qui non sposta niente sul disco, e un nome vuoto torna a essere
// quello della cartella. L'icona resta quella che era: l'aspetto si scrive
// intero, e chi rinomina non la sceglie.
import type { KnownVault } from "../host/contract";
import { t } from "../i18n/strings";
import { keepsFocus, staysOpen } from "../kit/held-outside";
import { composingKey } from "../kit/ime";
import { declareUnsent } from "../state/open-fields";
import { openLifetime, type Lifetime } from "../ui/lifetime";

/// L'etichetta col nome e il pulsante «Rinomina»: il pulsante mette al posto
/// del nome un campo, e solo Invio salva. Uscire dal campo lascia
/// com'era, ed è anche ciò che succede con Esc: nella modale delle
/// impostazioni Esc la chiude prima che il campo lo veda, e il fuoco che se ne
/// va non deve scrivere un nome a metà. `save` riceve il nome già ripulito,
/// `""` per la cartella.
///
/// Un nome battuto e non confermato però non sparisce per un clic fuori o un
/// Tab: il campo resta, col fuoco e l'avviso, come un riquadro
/// (`kit/held-outside.ts`). Quando `owner` si chiude (la linguetta o la modale
/// delle Impostazioni), il campo si richiude come Esc ma senza spostare il
/// fuoco, così l'ascoltatore sulla finestra non resta appeso.
export function vaultNameEditor(
  vault: KnownVault,
  folder: string,
  id: string,
  save: (name: string) => void,
  owner: Lifetime | null = null,
): { label: HTMLElement; rename: HTMLButtonElement } {
  const label = document.createElement("div");
  label.className = "setting-label";
  const shown = document.createElement("span");
  shown.textContent = vault.name || folder;
  label.append(vault.icon ? `${vault.icon} ` : "", shown);

  const rename = document.createElement("button");
  rename.type = "button";
  rename.className = "link-button";
  rename.textContent = t("settings.vault.rename");
  rename.addEventListener("click", () => {
    if (owner?.closed) return;
    const name = document.createElement("label");
    name.className = "sr-only";
    name.htmlFor = id;
    name.textContent = t("settings.vault.name");
    const input = document.createElement("input");
    input.type = "text";
    input.id = id;
    // Il campo sta al posto del nome dentro l'etichetta, con la sua voce;
    // l'icona, che qui non si cambia, resta.
    input.className = "setting-input setting-label-edit";
    input.value = vault.name || folder;
    input.placeholder = folder;
    input.maxLength = 120;
    let done = false;
    // Il fuoco che se ne va non salva: chi chiude Fub si ferma sul nome scritto.
    const undeclare = declareUnsent({
      name: () => vault.name || folder,
      field: () => input,
      holds: () => input.value.trim() !== (vault.name || folder),
      gesture: "confirm",
    });
    const finish = (keep: boolean, refocus = true) => {
      if (done) return;
      done = true;
      undeclare();
      own.close();
      name.remove();
      input.replaceWith(shown);
      rename.style.visibility = "";
      if (!keep) {
        if (refocus) rename.focus();
        return;
      }
      const next = input.value.trim();
      const chosen = next === folder ? "" : next;
      if (chosen !== vault.name) save(chosen);
      else rename.focus();
    };
    input.addEventListener("keydown", (event) => {
      if (composingKey(event)) return;
      if (event.key === "Enter") {
        event.preventDefault();
        finish(true);
      }
    });
    const own = openLifetime();
    // Esc lascia il campo e non chiude le Impostazioni, che lo ascoltano in
    // cattura sul documento: qui arriva prima, dalla finestra.
    own.listen(window, "keydown", (event) => {
      if (event.target !== input || event.key !== "Escape" || composingKey(event)) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }, { capture: true });
    own.listen(window, "pointerdown", (event) => {
      if (event.target !== input) staysOpen(input, event);
    }, { capture: true });
    input.addEventListener("blur", (event) => {
      if (!keepsFocus(own, input, event.relatedTarget, () => finish(false))) finish(false);
    });
    shown.replaceWith(name, input);
    // Tiene il suo posto: i pulsanti sotto e accanto non si spostano.
    rename.style.visibility = "hidden";
    input.focus();
    input.select();
    owner?.add(() => finish(false, false));
  });
  return { label, rename };
}
