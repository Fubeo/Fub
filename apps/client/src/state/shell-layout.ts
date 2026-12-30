// Applica un layout validato alla shell live con teardown corretto
// (F22): per ogni documento non più guardato da nessuna tab, `release`
// (flush+draft+close) invece di `close` nudo — il dirty non si perde, la
// bozza resta recuperabile via `recoverDrafts`. Le view uscite si smontano
// per pane. Il layout corrente non si tocca finché il nuovo non è pronto:
// prima si calcola (con fallback), poi si pubblica con `setLayout`, poi si
// disegna, e alla fine si lasciano le sessioni. Nessuna sessione duplicata: `(vault,doc)` resta unica. Una
// sessione si lascia solo da `releaseSession`, che sa delle schede della
// lavagna che ci scrivono (N6 T96).
import { releaseSession } from "./card-writes";
import { panes, pane, panesWithDoc, setLayout, type Layout } from "./layout";
import { mayLeave } from "./leave-pane";
import { vaultVisit } from "./store";

/// I documenti di adesso che `next` non mostra.
function unwatchedIn(next: Layout): string[] {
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
  return current;
}

/// Pubblica il layout e ridisegna i pannelli che dipendono da esso. Il
/// disegno vero resta di `panels/document.ts` via segnale `layout`. `false` se
/// una scheda che se ne andrebbe tiene del testo non confermato: resta tutto
/// com'è, e la scheda lo dice (`leave-pane.ts`).
///
/// Fra il sì e il cambio non si aspetta niente: ciò che si batte dopo sta già
/// nella disposizione nuova. I documenti che nessuno guarda più si lasciano alla
/// fine, quando le loro superfici hanno consegnato ciò che tenevano.
///
/// Se mentre si aspetta il sì si apre un altro vault, `next` non è sua: `false`.
export async function applyShellLayout(next: Layout): Promise<boolean> {
  const visit = vaultVisit();
  const may = mayLeave((l) => setLayout(next, l));
  if (may !== true && !await may) return false;
  if (vaultVisit() !== visit) return false;
  const unwatched = unwatchedIn(next);
  setLayout(next);
  const doc = await import("./document-controller");
  try {
    await doc.synchronize();
  } finally {
    // Intanto uno si può essere riaperto.
    for (const id of unwatched) if (panesWithDoc(id).length === 0) await releaseSession(id);
  }
  await doc.publishContext();
  return true;
}
