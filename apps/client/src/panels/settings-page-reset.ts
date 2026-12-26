// «Ripristina gruppo» in testa alla pagina, come `[data-set-reset]` del
// simulatore: riporta subito ai predefiniti le voci della pagina che hanno un
// valore scelto, e l'avviso che lo dice porta «Annulla». Niente domanda di
// conferma: il gesto si disfa, e la domanda sarebbe un passo in più ogni volta.
// «Ripristina gruppo» di una sola sezione, con la conferma, resta in
// `settings-form.ts`.
import { api } from "../host/ipc";
import { errorText } from "../host/errors";
import { settings } from "../host/query";
import type { SettingEntry } from "../host/contract";
import { plural, t } from "../i18n/strings";
import { vaultVisit } from "../state/store";
import { notify } from "../ui/notify";
import { icon } from "../ui/icons";
import { setTooltip } from "../ui/tooltip";
import { write } from "./settings";
import { settleRows } from "./settings-writes";

/// Il pulsante, o `null` se la pagina non ha voci cambiate. `rows`: tutte le voci
/// della pagina.
export function pageResetButton(
  pageTitle: string,
  changed: readonly SettingEntry[],
  rows: readonly SettingEntry[] = changed,
): HTMLButtonElement | null {
  if (changed.length === 0) return null;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "settings-btn settings-btn-quiet settings-page-reset";
  button.innerHTML = icon("impostazioni-ripristina");
  button.append(t("settings.group.reset"));
  setTooltip(button, t("settings.group.reset.hint", { group: pageTitle }));
  button.addEventListener("click", () => void resetPage(pageTitle, changed, rows));
  return button;
}

function visitOver(visit: number | null): boolean {
  return visit === null || visit !== vaultVisit();
}

async function resetPage(pageTitle: string, changed: readonly SettingEntry[], rows: readonly SettingEntry[]): Promise<void> {
  const visit = vaultVisit();
  const before = changed.map((entry) => ({ key: entry.spec.key, value: entry.value }));
  // Solo le voci davvero ripristinate: se una scrittura fallisce, `write` lo
  // dice con l'errore, e l'avviso di riuscita (e il suo «Annulla») conta
  // soltanto quelle andate prima.
  const done: typeof before = [];
  await write(async () => {
    for (const entry of before) {
      // Se il vault cambia a metà, le voci rimaste non si azzerano in quello nuovo.
      if (visitOver(visit)) return;
      await api.resetSetting(entry.key);
      settleRows([entry.key]);
      done.push(entry);
    }
    // Le altre erano già di serie: un loro testo rifiutato finisce lo stesso.
    settleRows(rows.map((entry) => entry.spec.key));
  });
  if (done.length === 0) return;
  notify(
    plural(done.length, "settings.page.reset.done.one", "settings.page.reset.done", { page: pageTitle }),
    "info",
    {
      label: t("app.undo"),
      hint: t("settings.page.reset.undo", { page: pageTitle }),
      run: () => undoReset(done, visit),
    },
  );
}

/// Rimette i valori di prima, ma solo alle voci ancora al predefinito: una
/// voce cambiata di nuovo dopo il ripristino tiene la scelta più recente.
async function undoReset(
  before: readonly { key: string; value: SettingEntry["value"] }[],
  visit: number | null,
): Promise<void> {
  if (visitOver(visit)) {
    notify(t("commands.undo_failed", { reason: t("undo.other_vault") }), "guasto");
    return;
  }
  let entries: SettingEntry[];
  try {
    entries = await settings();
  } catch (error) {
    notify(t("commands.undo_failed", { reason: errorText(error) }), "guasto");
    return;
  }
  if (visitOver(visit)) {
    notify(t("commands.undo_failed", { reason: t("undo.other_vault") }), "guasto");
    return;
  }
  const now = new Map(entries.map((entry) => [entry.spec.key, entry]));
  await write(async () => {
    for (const { key, value } of before) {
      if (now.get(key)?.source !== "default") continue;
      // Se il vault cambia durante le scritture, non si toccano le voci del nuovo.
      if (visitOver(visit)) {
        notify(t("commands.undo_failed", { reason: t("undo.other_vault") }), "guasto");
        return;
      }
      await api.setSetting(key, value);
      settleRows([key]);
    }
  });
}
