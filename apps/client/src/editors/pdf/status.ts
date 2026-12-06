// Voci della riga di stato sotto il foglio PDF con conteggio annotazioni O(1) (T5, T14).
import { onLanguage, t } from "../../i18n/strings";
import type { Lifetime } from "../../ui/lifetime";
import type { SurfaceStatus, SurfaceStatusItem } from "../core/registry";
import type { AnnotationStore } from "./annotations";
import type { PdfViewState } from "./state";

export function formatPdfStatusText(page: number, totalPages: number, annotationCount: number): string {
  if (annotationCount <= 0) {
    return t("pdf.status.page_only", { n: page, total: totalPages });
  }
  if (annotationCount === 1) {
    return t("pdf.status.page_ann.one", { n: page, total: totalPages, count: 1 });
  }
  return t("pdf.status.page_ann.other", { n: page, total: totalPages, count: annotationCount });
}

export function createPdfStatus(
  state: PdfViewState,
  store?: Pick<AnnotationStore, "count"> | null,
  life?: Lifetime,
): SurfaceStatus {
  const countOf = (): number => store?.count() ?? state.annotations?.store.count() ?? 0;

  const computeText = (): string | null => {
    if (state.doc.state !== "ready" || state.doc.pageCount <= 0) return null;
    const current = Math.min(state.doc.pageCount, Math.max(1, state.cur + 1));
    return formatPdfStatusText(current, state.doc.pageCount, countOf());
  };

  const listeners = new Set<() => void>();
  let lastText = computeText();

  const maybeNotify = (): void => {
    const next = computeText();
    if (next === lastText) return;
    lastText = next;
    for (const listener of [...listeners]) listener();
  };

  const stops = [
    state.onEvent("page", maybeNotify),
    state.onEvent("ann", maybeNotify),
    state.onEvent("state", maybeNotify),
    onLanguage(maybeNotify),
  ];

  const teardown = (): void => {
    for (const stop of stops) stop();
    listeners.clear();
  };
  life?.add(teardown);

  return {
    counts: false,
    items(): readonly SurfaceStatusItem[] {
      const text = computeText();
      return text === null ? [] : [{ id: "page", text }];
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!life && listeners.size === 0) {
          // Quando chiamato senza Lifetime condivisa (es. da surface.ts), lascia comunque i listener interni attivi finché serve.
        }
      };
    },
  };
}
