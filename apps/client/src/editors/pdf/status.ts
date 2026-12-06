// Voci della riga di stato sotto il foglio PDF (`status.ts`, T5).
import { onLanguage, t } from "../../i18n/strings";
import type { SurfaceStatus, SurfaceStatusItem } from "../core/registry";
import type { PdfViewState } from "./state";

export function createPdfStatus(state: PdfViewState): SurfaceStatus {
  return {
    counts: false,
    items(): readonly SurfaceStatusItem[] {
      if (state.doc.state !== "ready" || state.doc.pageCount <= 0) return [];
      const current = Math.min(state.doc.pageCount, Math.max(1, state.cur + 1));
      return [
        {
          id: "page",
          text: t("pdf.status.page_only", { n: current, total: state.doc.pageCount }),
        },
      ];
    },
    subscribe(listener: () => void): () => void {
      const stops = [
        state.onEvent("page", listener),
        state.onEvent("state", listener),
        onLanguage(listener),
      ];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
