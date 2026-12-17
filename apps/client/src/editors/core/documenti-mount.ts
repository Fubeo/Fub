// Quale editor dei documenti si monta (piano dell'editor Word, T21): quello di
// prima (`rich/surface.ts`) o, con la bandiera di sviluppo `?documenti=wordcraft`
// (`documenti/flag.ts`), quello nuovo (`documenti/surface.ts`). Stesso
// proprietario, famiglia, profilo e formati: i modi e la sessione restano
// quelli di sempre, e senza la bandiera il modulo nuovo non si carica.
//
// Nella scheda di una lavagna (compatta, ospitata o senza pagina) resta
// l'editor di prima: il nuovo non ha ancora la sua versione per le schede.
import type { SurfaceFactory } from "./registry";
import type { Look } from "../../theme/content-look";
import { editorDocumentiNuovo } from "../documenti/flag";

export interface DocumentiMountOptions {
  readonly requestMode?: (paneId: string, mode: string) => void;
  readonly requestLook?: (paneId: string, look: Look) => void;
  /** Per le prove: la bandiera senza leggere l'indirizzo. */
  readonly enabled?: boolean;
}

export async function documentiFactory(legacy: SurfaceFactory, options: DocumentiMountOptions = {}): Promise<SurfaceFactory> {
  if (!(options.enabled ?? editorDocumentiNuovo())) return legacy;
  const [{ mountDocumentiSurface }, { createDocWorkerPort }, { api }, { hostSystemFonts }, { hostRendition }] = await Promise.all([
    import("../documenti/surface"),
    import("../documenti/engine/load"),
    import("../../host/ipc"),
    import("../documenti/fonts/system"),
    import("../documenti/paint/rendition"),
  ]);
  return {
    mount(profile, context) {
      if (context.compact || context.hosted || context.pageless) return legacy.mount(profile, context);
      return mountDocumentiSurface(profile, context, {
        port: () => createDocWorkerPort(),
        packages: api,
        closed: (open) => {
          void api.documentClosed(open).catch((error: unknown) => console.warn("documenti: la chiusura non è arrivata all'host", error));
        },
        system: hostSystemFonts(api),
        rendition: hostRendition(api),
        ...(options.requestMode ? { requestMode: (mode: string) => options.requestMode!(context.paneId, mode) } : {}),
        ...(options.requestLook ? { requestLook: (look: Look) => options.requestLook!(context.paneId, look) } : {}),
      });
    },
  };
}
