// La riga di nota in cima al menu ⋯ di un riquadro: com'è il documento
// adesso, come `statsText` del simulatore (`sheet.js` 175, `menus.js` 11).
// Il simulatore toglie parole e salvataggio dalla riga sotto il foglio e li
// dice qui, in grigio, prima dei gesti: «1.234 parole · Salvato».
//
// Le voci di stato della superficie (`SurfaceStatus`) vengono qui tutte:
// quelle da leggere nella nota; quelle che si possono premere (lo zoom di una
// lavagna, il conteggio che apre i dettagli) diventano voci del menu, una
// volta sola, così nessun gesto che stava sotto il foglio va perso.

import type { SurfaceStatus } from "../editors/core/registry";
import { resolvedLanguage, t } from "../i18n/strings";
import { documentSessions } from "../state/document-session";
import type { MenuItem } from "../ui/menu";
import { graphPaneOf } from "./graph-pane";

/// Il conto del grafo per la nota del suo menu ⋯, «34 note · 44 collegamenti»
/// (`graphCount` del simulatore): vuoto finché non è arrivato.
export function graphCountText(paneId: string): string {
  const count = graphPaneOf(paneId)?.state().count ?? null;
  if (!count) return "";
  const fmt = new Intl.NumberFormat(resolvedLanguage());
  return t("grafo.count.summary", { notes: fmt.format(count.notes), links: fmt.format(count.links) });
}

/// Il testo delle viste `status_bar` (le parole, i collegamenti, le
/// proprietà del nucleo, quelle dei plugin): sotto il foglio non si vedono
/// più, e la nota le dice una dopo l'altra, come `statsText` del simulatore.
function statusViewsText(): string[] {
  const host = document.getElementById("views-status");
  if (!host) return [];
  return [...host.children]
    .map((view) => (view.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter((text) => text !== "");
}

const READ_ONLY = /\.(pdf|png|jpe?g|gif|webp|avif|bmp|ico|tiff?)$/i;

/// La parola del salvataggio per la nota: «Salvataggio…» mentre scrive,
/// «Salvato» quando ha scritto, nulla senza un documento aperto.
function savedWord(doc: string | null | undefined): string {
  // Come il simulatore, niente parola per ciò che Fub non scrive: un PDF,
  // un'immagine.
  if (!doc || READ_ONLY.test(doc)) return "";
  const state = documentSessions.get(doc)?.saveState() ?? null;
  if (state === null) return "";
  if (state === "fallito" || state === "conflitto") return t("finestra.status.failed");
  if (state === "non_salvato" || state === "in_corso") return t("finestra.status.saving");
  return t("finestra.status.saved");
}

/// La nota e le voci da premere, da mettere in testa al menu ⋯. Vuoto se non
/// c'è nulla da dire.
export function paneStatsItems(doc: string | null | undefined, status: SurfaceStatus | null | undefined, extra = ""): MenuItem[] {
  const list = status?.items() ?? [];
  // Le voci da premere diventano voci del menu e non si ripetono nella nota.
  const said = list.filter((item) => item.open === undefined);
  const text = [extra, ...said.map((item) => item.text), ...(doc ? statusViewsText() : []), savedWord(doc)].filter((part) => part !== "").join(" · ");
  const acts: MenuItem[] = list
    .filter((item) => item.open !== undefined)
    // Il nome della voce è il testo breve della riga («100%», «3 oggetti»):
    // il suggerimento è una frase per il tooltip («Un clic apre…») e qui
    // diventa la spiegazione sotto il nome.
    .map((item) => ({ label: item.text, ...(item.hint ? { description: item.hint } : {}), run: () => item.open?.() }));
  const out: MenuItem[] = [];
  if (text !== "") out.push({ label: text, note: true });
  out.push(...acts);
  return out;
}
