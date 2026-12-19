// Quale editor dei documenti si monta (piano dell'editor Word, T21): quello di
// prima (`rich/surface.ts`) o, con la bandiera di sviluppo `?documenti=wordcraft`
// (`documenti/flag.ts`), quello nuovo (`documenti/surface.ts`). Stesso
// proprietario, famiglia, profilo e formati, e i modi di sempre; senza la
// bandiera il modulo nuovo non si carica. Con la bandiera il documento non ha
// una sessione di testo: la shell lo apre a pacchetto (`opensAsPackage`), e
// la sessione del pacchetto (`state/document-session-package.ts`) salva.
//
// Nella scheda di una lavagna (compatta, ospitata o senza pagina) resta
// l'editor di prima: il nuovo non ha ancora la sua versione per le schede.
import type { SurfaceFactory } from "./registry";
import type { Look } from "../../theme/content-look";
import { editorDocumentiNuovo } from "../documenti/flag";
import { mount as mountInput } from "../documenti/input";

export interface DocumentiMountOptions {
  readonly requestMode?: (paneId: string, mode: string) => void;
  readonly requestLook?: (paneId: string, look: Look) => void;
  /** Apre un documento del vault: la copia `.docx` appena salvata. */
  readonly openDocument?: (id: string) => void | Promise<void>;
  /** Per le prove: la bandiera senza leggere l'indirizzo. */
  readonly enabled?: boolean;
}

export async function documentiFactory(legacy: SurfaceFactory, options: DocumentiMountOptions = {}): Promise<SurfaceFactory> {
  if (!(options.enabled ?? editorDocumentiNuovo())) return legacy;
  const [{ mountDocumentiSurface }, { createDocWorkerPort }, { DocEngine }, { PackageSessions }, { documentSessions }, { api }, { openVaultRoot }, { hostSystemFonts }, { hostRendition }, side, states, { newOpenKey }] = await Promise.all([
    import("../documenti/surface"),
    import("../documenti/engine/load"),
    import("../documenti/engine/shared"),
    import("../../state/document-session-package"),
    import("../../state/document-session"),
    import("../../host/ipc"),
    import("../../state/store"),
    import("../documenti/fonts/system"),
    import("../documenti/paint/rendition"),
    import("../documenti/side"),
    import("../documenti/states"),
    import("../../state/open-key"),
  ]);
  // Una sessione del pacchetto per documento, con un motore suo; la
  // collezione delle sessioni la interroga accanto alle sessioni di testo.
  const system = hostSystemFonts(api);
  const rendition = hostRendition(api);
  const sessions = new PackageSessions({
    port: {
      readPackage: api.readPackage,
      writePackage: api.writePackage,
      saveDraft: api.saveDocumentDraft,
      readDraftPackage: api.readDraftPackage,
      discardDraft: api.discardDraft,
      documentClosed: api.documentClosed,
    },
    vault: () => openVaultRoot() ?? null,
    engine: ({ crashed }) => new DocEngine({ port: () => createDocWorkerPort(), crashed, system, rendition }),
  });
  documentSessions.attachPackages(sessions);
  // Le fasce delle parti conservate già lette, per tutti i riquadri.
  const dismissed = new Set<string>();
  const createCopy = async (id: string, bytes: Uint8Array): Promise<void> => {
    const vault = openVaultRoot();
    await api.writePackage({ id, base: "0", ...(vault ? { vault } : {}), open: newOpenKey(), create: true }, bytes);
  };
  return {
    mount(profile, context) {
      if (context.compact || context.hosted || context.pageless) return legacy.mount(profile, context);
      return mountDocumentiSurface(profile, context, {
        sessions,
        // Le parti del documento: scrivere e scegliere (T24), i pannelli
        // dell'ispettore (T29), gli stati del file (T25).
        parts: [
          { name: "input", mount: mountInput },
          { name: "side", mount: (ctx) => side.mount(ctx) },
          {
            name: "states",
            mount: (ctx) => states.mount(ctx, { createCopy, dismissed, ...(options.openDocument ? { openDocument: options.openDocument } : {}) }),
          },
        ],
        ...(options.requestMode ? { requestMode: (mode: string) => options.requestMode!(context.paneId, mode) } : {}),
        ...(options.requestLook ? { requestLook: (look: Look) => options.requestLook!(context.paneId, look) } : {}),
      });
    },
  };
}
