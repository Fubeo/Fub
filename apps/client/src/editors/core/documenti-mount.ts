// L'editor dei documenti nella shell: la fabbrica del registro per i formati di
// un documento. Carica la superficie (`documenti/surface.ts`), il motore nel
// suo worker e le parti, e dà alla collezione delle sessioni quelle dei
// pacchetti. Un documento non ha una sessione di testo: la shell lo apre a
// pacchetto (`packageFormatOf`), e la sessione del pacchetto
// (`state/document-session-package.ts`) lo salva.
//
// Nella scheda di una nota la stessa superficie si monta compatta
// (`context.compact`).
import type { SurfaceFactory } from "./registry";
import type { DxPart, DxState } from "../documenti/context";
import type { DocumentiMountOptions } from "./documenti-parti/types";

export async function documentiFactory(options: DocumentiMountOptions = {}): Promise<SurfaceFactory> {
  const [{ mountDocumentiSurface }, { createDocWorkerPort }, { DocEngine }, { PackageSessions }, { documentSessions }, { api }, { openVaultRoot }, { hostSystemFonts }, { hostRendition }, { PARTS }] = await Promise.all([
    import("../documenti/surface"),
    import("../documenti/engine/load"),
    import("../documenti/engine/shared"),
    import("../../state/document-session-package"),
    import("../../state/document-session"),
    import("../../host/ipc"),
    import("../../state/store"),
    import("../documenti/fonts/system"),
    import("../documenti/paint/rendition"),
    import("./documenti-parti"),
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
  // Le parti del documento (`documenti-parti/`), caricate una volta per tutti i riquadri.
  const parts = await Promise.all(PARTS.map((load) => load(options, { sessions })));
  return {
    mount(profile, context) {
      // Se il file non si è aperto lo sa lo stato delle parti (`broken`): la
      // shell lo legge da `status`, e non lo dice «Salvato».
      let file: DxState | null = null;
      const reading: DxPart = {
        name: "reading",
        mount(ctx) {
          file = ctx.state;
          return () => {};
        },
      };
      const surface = mountDocumentiSurface(profile, context, {
        sessions,
        parts: [...parts, reading],
        ...(options.requestMode ? { requestMode: (mode: string) => options.requestMode!(context.paneId, mode) } : {}),
        ...(options.onSelectionChange ? { onSelectionChange: () => options.onSelectionChange!(context.paneId) } : {}),
        ...(options.requestLook ? { requestLook: (look) => options.requestLook!(context.paneId, look) } : {}),
      });
      if (surface.status) Object.assign(surface.status, { unreadable: () => file?.get().broken ?? false });
      return surface;
    },
  };
}
