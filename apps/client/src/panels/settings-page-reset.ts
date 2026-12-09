// «Ripristina gruppo» in testa alla pagina, come `[data-set-reset]` del
// simulatore: riporta subito ai predefiniti le voci della pagina che hanno un
// valore scelto, e l'avviso che lo dice porta «Annulla». Niente domanda di
// conferma: il gesto si disfa, e la domanda sarebbe un passo in più ogni volta.
// «Ripristina gruppo» di una sola sezione, con la conferma, resta in
// `settings-form.ts`.
import { api } from "../host/ipc";
import { settings } from "../host/query";
import type { SettingEntry } from "../host/contract";
import { plural, t } from "../i18n/strings";
import { notify } from "../ui/notify";
import { icon } from "../ui/icons";
import { setTooltip } from "../ui/tooltip";
import { write } from "./settings";

/// Il pulsante, o `null` se la pagina non ha voci cambiate.
export function pageResetButton(pageTitle: string, changed: readonly SettingEntry[]): HTMLButtonElement | null {
  if (changed.length === 0) return null;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "settings-btn settings-btn-quiet settings-page-reset";
  button.innerHTML = icon("impostazioni-ripristina");
  button.append(t("settings.group.reset"));
  setTooltip(button, t("settings.group.reset.hint", { group: pageTitle }));
  button.addEventListener("click", () => void resetPage(pageTitle, changed));
  return button;
}

async function resetPage(pageTitle: string, changed: readonly SettingEntry[]): Promise<void> {
  const before = changed.map((entry) => ({ key: entry.spec.key, value: entry.value }));
  await write(async () => {
    for (const { key } of before) await api.resetSetting(key);
  });
  notify(
    plural(before.length, "settings.page.reset.done.one", "settings.page.reset.done", { page: pageTitle }),
    "info",
    {
      label: t("app.undo"),
      hint: t("settings.page.reset.undo", { page: pageTitle }),
      run: () => undoReset(before),
    },
  );
}

/// Rimette i valori di prima, ma solo alle voci ancora al predefinito: una
/// voce cambiata di nuovo dopo il ripristino tiene la scelta più recente.
async function undoReset(before: readonly { key: string; value: SettingEntry["value"] }[]): Promise<void> {
  const now = new Map((await settings().catch((): SettingEntry[] => [])).map((entry) => [entry.spec.key, entry]));
  await write(async () => {
    for (const { key, value } of before) {
      if (now.get(key)?.source === "default") await api.setSetting(key, value);
    }
  });
}
