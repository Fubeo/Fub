// Le miniature dei documenti per le schede (T23), sopra l'host vero: legge il
// pacchetto con una chiave d'apertura sua, che chiude subito dopo, e dipinge
// la prima pagina nel worker del motore. Il motore, il pittore e i caratteri
// si scaricano alla prima miniatura: la scheda e la lavagna non li pagano.
import { api } from "../../host/ipc";
import { openVaultRoot } from "../../state/store";
import { newOpenKey } from "../../state/open-key";
import type { DocThumbs, ThumbPackage } from "./thumb";

/// Il nome dell'errore che riporta la scheda alla resa in continuo: lo stesso
/// di `ThumbUnavailable`, che qui non si importa per non tirarsi dietro il motore.
const UNAVAILABLE = "ThumbUnavailable";

async function readThumbPackage(path: string): Promise<ThumbPackage> {
  const open = newOpenKey();
  const vault = openVaultRoot() ?? undefined;
  try {
    const read = await api.readPackage(path, open, vault);
    return { bytes: read.bytes, revision: read.revision, lang: read.meta.lang };
  } finally {
    // La chiave è solo di questa lettura: l'host dimentica le sue cache.
    void api.documentClosed(open, vault).catch(() => undefined);
  }
}

async function loadThumbs(): Promise<DocThumbs> {
  const [{ createDocThumbs, createThumbRenderer }, { createDocWorkerPort }, { hostRendition }] = await Promise.all([
    import("./thumb"),
    import("./engine/load"),
    import("./paint/rendition"),
  ]);
  const renderer = createThumbRenderer({ port: () => createDocWorkerPort(), rendition: hostRendition(api) });
  return createDocThumbs({ read: readThumbPackage, render: renderer.render });
}

/// Le miniature della finestra, caricate alla prima richiesta. Se il codice
/// non si scarica, la scheda mostra il documento come senza l'editor nuovo, e
/// la volta dopo si riprova.
export function lazyDocThumbs(load: () => Promise<DocThumbs> = loadThumbs): DocThumbs {
  let loading: Promise<DocThumbs> | null = null;
  return {
    async show(path, target, life, visible) {
      // Prima si aspetta che la scheda si veda: una lavagna che non mostra
      // documenti non scarica il motore.
      if (!(await visible)) return;
      loading ??= load().catch((error: unknown) => {
        loading = null;
        const unavailable = new Error(`documenti: le miniature non si caricano (${String(error)})`);
        unavailable.name = UNAVAILABLE;
        throw unavailable;
      });
      const thumbs = await loading;
      return thumbs.show(path, target, life, Promise.resolve(true));
    },
  };
}
