// Applica un layout validato alla shell live con teardown corretto
// (F22): per ogni documento non più guardato da nessuna tab, `release`
// (flush+draft+close) invece di `close` nudo — il dirty non si perde, la
// bozza resta recuperabile via `recoverDrafts`. Le view uscite si smontano
// per pane. Il layout corrente non si tocca finché il nuovo non è pronto:
// prima si calcola (con fallback), poi si pubblica con `setLayout`, poi si
// disegna. Nessuna sessione duplicata: `(vault,doc)` resta unica. Una
// sessione si lascia solo da `releaseSession`, che sa delle schede della
// lavagna che ci scrivono (N6 T96).
import { releaseSession } from "./card-writes";
import { panes, pane, panesWithDoc, setLayout, type Layout } from "./layout";
import { mayLeave } from "./leave-pane";

async function releaseUnwatched(next: Layout): Promise<void> {
  const wanted = new Set<string>();
  for (const paneState of Object.values(next.panes)) {
    for (const tab of paneState.tabs) {
      if (tab.k === "doc") wanted.add(tab.doc);
    }
  }
  const current: string[] = [];
  for (const id of panes()) {
    const p = pane(id);
    if (!p) continue;
    for (const tab of p.tabs) {
      if (tab.k === "doc" && !wanted.has(tab.doc)) {
        if (!current.includes(tab.doc)) current.push(tab.doc);
      }
    }
  }
  for (const id of current) {
    if (panesWithDoc(id, next).length > 0) continue;
    await releaseSession(id);
  }
}

/// Pubblica il layout e ridisegna i pannelli che dipendono da esso. Il
/// disegno vero resta di `panels/document.ts` via segnale `layout`. `false` se
/// una scheda che se ne andrebbe tiene del testo non confermato: resta tutto
/// com'è, e la scheda lo dice (`leave-pane.ts`).
export async function applyShellLayout(next: Layout): Promise<boolean> {
  const may = mayLeave((l) => setLayout(next, l));
  if (may !== true && !await may) return false;
  await releaseUnwatched(next);
  setLayout(next);
  const doc = await import("./document-controller");
  await doc.synchronize();
  await doc.publishContext();
  return true;
}
