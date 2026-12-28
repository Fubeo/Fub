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

/// Una scrittura per voce: una che fallisce non ferma le altre. Il primo errore
/// arriva a chi chiama quando il giro è finito; `false` da `one` lo ferma.
async function writeEach<T>(entries: readonly T[], one: (entry: T) => Promise<boolean>): Promise<void> {
  const errors: unknown[] = [];
  for (const entry of entries) {
    try {
      if (!(await one(entry))) break;
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
}

async function resetPage(pageTitle: string, changed: readonly SettingEntry[], rows: readonly SettingEntry[]): Promise<void> {
  const visit = vaultVisit();
  const before = changed.map((entry) => ({ key: entry.spec.key, value: entry.value }));
  // Solo le voci davvero ripristinate: se una scrittura fallisce, `write` lo
  // dice con l'errore, e l'avviso di riuscita (e il suo «Annulla») conta
  // soltanto quelle andate.
  const done: typeof before = [];
  await write(async () => {
    await writeEach(before, async (entry) => {
      // Se il vault cambia a metà, le voci rimaste non si azzerano in quello nuovo.
      if (visitOver(visit)) return false;
      await api.resetSetting(entry.key);
      settleRows([entry.key]);
      done.push(entry);
      return true;
    });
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
    undoFailed(error, before, visit);
    return;
  }
  if (visitOver(visit)) {
    notify(t("commands.undo_failed", { reason: t("undo.other_vault") }), "guasto");
    return;
  }
  const now = new Map(entries.map((entry) => [entry.spec.key, entry]));
  await write(() =>
    writeEach(before, async ({ key, value }) => {
      if (now.get(key)?.source !== "default") return true;
      // Se il vault cambia durante le scritture, non si toccano le voci del nuovo.
      if (visitOver(visit)) {
        notify(t("commands.undo_failed", { reason: t("undo.other_vault") }), "guasto");
        return false;
      }
      await api.setSetting(key, value);
      settleRows([key]);
      return true;
    }).catch((error: unknown) => undoFailed(error, before, visit)),
  );
}

/// I valori di prima stanno solo in questo gesto: se non tornano tutti, si può
/// riprovare. Il giro dopo tocca solo le voci rimaste al predefinito.
function undoFailed(
  error: unknown,
  before: readonly { key: string; value: SettingEntry["value"] }[],
  visit: number | null,
): void {
  notify(t("commands.undo_failed", { reason: errorText(error) }), "guasto", {
    label: t("app.retry"),
    run: () => undoReset(before, visit),
  });
}
