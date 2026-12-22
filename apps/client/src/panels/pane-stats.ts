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
import { shownSaveState, type SaveState } from "../state/saving";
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

/// Le righe della vista delle statistiche che dicono che non c'è niente da
/// contare (un PDF, un file che non si legge, nessuna nota): sotto il foglio
/// erano un'informazione, nella nota sarebbero rumore. Il nucleo le marca con
/// la loro chiave (`fub-features/src/stats.rs`).
const STATS_VIEW = "stats";
const NOTHING_TO_COUNT = ["not_text", "unreadable", "no_doc"];

/// Il testo delle viste `status_bar` (le parole, i plugin): sotto il foglio
/// non si vedono più, e la nota le dice una dopo l'altra, come `statsText`
/// del simulatore. Si legge solo il contenuto (`.declared-view`), non il
/// titolo del pannello che la pelle nascondeva; un pannello chiuso non dice
/// niente, come prima; le voci da premere (un bottone, un link) in una nota non
/// si premono, e diventano gesti del menu (`statusViewsActs`). `counts` è
/// `SurfaceStatus.counts`: la superficie conta da sé, e le parole del nucleo
/// si fanno da parte come facevano sotto il foglio.
function statusViewsText(counts: boolean): string[] {
  const host = document.getElementById("views-status");
  if (!host) return [];
  const out: string[] = [];
  for (const view of host.querySelectorAll<HTMLElement>(".declared-view")) {
    if (view.hidden) continue;
    const stats = view.dataset.viewId === STATS_VIEW;
    if (stats && counts) continue;
    const leaves = [...view.querySelectorAll<HTMLElement>("*")].filter((el) =>
      el.childElementCount === 0
      && el.closest("button, a, [role=button], input, select, textarea") === null
      && !(stats && NOTHING_TO_COUNT.some((key) => el.closest(`[data-key="${key}"]`) !== null)));
    for (const leaf of leaves) {
      const text = (leaf.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text !== "") out.push(text);
    }
  }
  return out;
}

/// Le voci da premere delle viste `status_bar` (un bottone, un link di un
/// plugin): sotto il foglio non si vedono più, e senza questi gesti non si
/// raggiungerebbero da nessuna parte. Il gesto preme la voce vera, così
/// l'azione passa dalla stessa strada della vista (`view_action`). Una voce
/// spenta, senza nome o in un pannello chiuso non c'è.
function statusViewsActs(): MenuItem[] {
  const host = document.getElementById("views-status");
  if (!host) return [];
  const out: MenuItem[] = [];
  for (const view of host.querySelectorAll<HTMLElement>(".declared-view")) {
    if (view.hidden) continue;
    for (const control of view.querySelectorAll<HTMLElement>("button, a[href], [role=button]")) {
      if (control.matches(":disabled, [aria-disabled=true]")) continue;
      const label = (control.getAttribute("aria-label") ?? control.textContent ?? "").replace(/\s+/g, " ").trim();
      if (label === "") continue;
      const hint = control.getAttribute("title");
      out.push({ label, ...(hint ? { description: hint } : {}), run: () => control.click() });
    }
  }
  return out;
}

/// Sul telefono la banda sotto il foglio (`#status-band`) c'è ancora e dice
/// già tutto (le voci della superficie, le parole, il salvataggio): il menu
/// non ripete niente, come prima della nota.
function bandSays(): boolean {
  const band = document.getElementById("status-band");
  return band !== null && !band.hidden && band.getClientRects().length > 0;
}

const READ_ONLY = /\.(pdf|png|jpe?g|gif|webp|avif|bmp|ico|tiff?)$/i;

/// Lo stato del salvataggio da dire di `doc`, che la superficie con `status`
/// mostra: la stessa regola (`shownSaveState`) nella nota del menu ⋯, in
/// `#save-state` e in `.status-save`. `null` è nessuna parola. La domanda va
/// alla collezione (`saveState`), che conosce anche i documenti a pacchetto:
/// `get` di un Word non trova niente.
export function paneSaveState(doc: string, status: SurfaceStatus | null | undefined): SaveState | null {
  return shownSaveState(documentSessions.saveState(doc), status?.unreadable?.() ?? false);
}

/// Segue lo stato della superficie che `statusOf` dà adesso, per chi ridisegna
/// il salvataggio: `follow` si chiama a ogni ridisegno e cambia ascolto solo se
/// è cambiata la superficie.
export function surfaceStatusFollower(draw: () => void): { follow(status: SurfaceStatus | null): void; stop(): void } {
  let heard: SurfaceStatus | null = null;
  let stopHearing: (() => void) | null = null;
  const follow = (status: SurfaceStatus | null): void => {
    if (status === heard) return;
    stopHearing?.();
    heard = status;
    stopHearing = status?.subscribe(draw) ?? null;
  };
  return { follow, stop: () => follow(null) };
}

/// La parola del salvataggio per la nota: «Salvataggio…» mentre scrive,
/// «Salvato» quando ha scritto, nulla senza un documento aperto o per un file
/// che non si è potuto leggere.
function savedWord(doc: string | null | undefined, status: SurfaceStatus | null | undefined): string {
  // Come il simulatore, niente parola per ciò che Fub non scrive: un PDF,
  // un'immagine.
  if (!doc || READ_ONLY.test(doc)) return "";
  const state = paneSaveState(doc, status);
  if (state === null) return "";
  if (state === "fallito" || state === "conflitto") return t("finestra.status.failed");
  if (state === "non_salvato" || state === "in_corso") return t("finestra.status.saving");
  return t("finestra.status.saved");
}

/// La nota e le voci da premere, da mettere in testa al menu ⋯. Vuoto se non
/// c'è nulla da dire.
///
/// `views` dice se `#views-status` parla di `doc`: le viste seguono il
/// riquadro a fuoco, e chi preme ⋯ su un altro riquadro gli dà il fuoco solo
/// in quel momento, prima che il nucleo le abbia ridisegnate. Allora la nota
/// direbbe le parole dell'altro documento: meglio tacerle.
export function paneStatsItems(doc: string | null | undefined, status: SurfaceStatus | null | undefined, extra = "", views = true): MenuItem[] {
  if (bandSays()) return [];
  const list = status?.items() ?? [];
  // Le voci da premere diventano voci del menu e non si ripetono nella nota.
  const said = list.filter((item) => item.open === undefined);
  const text = [extra, ...said.map((item) => item.text), ...(doc && views && !READ_ONLY.test(doc) ? statusViewsText(status?.counts === true) : []), savedWord(doc, status)].filter((part) => part !== "").join(" · ");
  const acts: MenuItem[] = list
    .filter((item) => item.open !== undefined)
    // Il nome della voce è il testo breve della riga («100%», «3 oggetti»):
    // il suggerimento è una frase per il tooltip («Un clic apre…») e qui
    // diventa la spiegazione sotto il nome.
    .map((item) => ({ label: item.text, ...(item.hint ? { description: item.hint } : {}), run: () => item.open?.() }));
  if (doc && views && !READ_ONLY.test(doc)) acts.push(...statusViewsActs());
  const out: MenuItem[] = [];
  if (text !== "") out.push({ label: text, note: true });
  out.push(...acts);
  return out;
}
