// Il `.fubann` di un PDF per il visore (spostato da `editors/core/bootstrap.ts`, T5):
// legge il testo con la porta delle risorse (un file che non c'è è `null`) e
// ascolta i cambi dagli eventi dei documenti e dei file.
import { isErrorKind } from "../../host/errors";
import { onEvent } from "../../state/kernel";
import type { MediaSurfaceDeps, PdfAnnotationsPort } from "../media/media-surface";
import { readAllResource } from "../media/resource-port";

export function pdfAnnotationsPort(media: MediaSurfaceDeps): PdfAnnotationsPort {
  return {
    available: () => media.annotate?.available() ?? false,
    read: async (id) => {
      try {
        const { bytes } = await readAllResource(media.transport, id);
        return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
      } catch (error) {
        if (isErrorKind(error, "not_found")) return null;
        throw error;
      }
    },
    watch: (id, changed) => {
      const touches = (...ids: string[]): void => {
        if (ids.includes(id)) changed();
      };
      const stops = [
        onEvent("document_changed", (e) => touches(e.id)),
        onEvent("entry_changed", (e) => touches(e.id)),
        onEvent("document_removed", (e) => touches(e.id)),
        onEvent("entry_removed", (e) => touches(e.id)),
        onEvent("document_renamed", (e) => touches(e.from, e.to)),
        onEvent("entry_renamed", (e) => touches(e.from, e.to)),
        onEvent("vault_opened", changed),
        onEvent("overflow", changed),
      ];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
