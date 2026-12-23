// Le licenze e gli avvisi di terzi, letti dalla scheda «Informazioni» senza
// rete: un file che la build mette accanto al client
// (`packaging/licenze/licenze.mjs`).
import { fetchLocal } from "../editors/core/local-fetch";
import { t } from "../i18n/strings";
import { showText } from "../ui/dialogs";
import { notify } from "../ui/notify";

export const LICENCES_URL = "licenze.txt";
/// La prima riga del file. Dove il file manca, Vite e Tauri possono rispondere
/// con `index.html`: senza questo confronto si leggerebbe quello.
export const LICENCES_TITLE = "Fub: licenze e avvisi / licences and notices";

/// Il testo, o `null` se questa build non lo porta (quella di sviluppo).
export async function readLicences(): Promise<string | null> {
  try {
    const answer = await fetchLocal(LICENCES_URL);
    if (!answer.ok) return null;
    const text = await answer.text();
    return text.startsWith(LICENCES_TITLE) ? text : null;
  } catch {
    return null;
  }
}

/// Apre il testo in una finestra; se manca lo dice, con dove trovarlo.
export async function openLicences(): Promise<void> {
  const text = await readLicences();
  if (text === null) notify(t("about.notices_missing"));
  else showText(t("about.notices"), text);
}
