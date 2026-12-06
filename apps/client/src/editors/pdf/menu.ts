// Menu del tasto destro della nuova vista PDF (T12).
// Esportato anche per i test e per `ui/menu-cases.ts` senza richiedere DOM della vista.
import { t } from "../../i18n/strings";
import { shellOpenWith } from "../../state/external-editors";
import { notify } from "../../ui/notify";
import type { SurfaceMenu, SurfaceMenuItem } from "../core/editor-menu";
import type { SurfacePoint } from "../core/registry";
import { openWithItem, type MediaSurfaceDeps } from "../media/media-surface";

export const PDF_OUTLINE_LIMIT = 80;

export interface PdfOutlineMenuRow {
  readonly title: string;
  readonly page: number;
  readonly depth: number;
  readonly go: () => void;
}

export interface PdfAnnotateActions {
  readonly canEdit: boolean;
  readonly hasSidecar: boolean;
  enterEditMode(): void;
  openInCanvas(): Promise<void>;
}

export interface PdfMenuSource {
  pageAt(at: SurfacePoint | null): number;
  selection(): string | null;
  outline(): readonly PdfOutlineMenuRow[] | null;
  annotationsShown(): boolean;
  toggleAnnotations(): void;
  annotate?(): PdfAnnotateActions | null;
}

export function pdfMenu(
  source: PdfMenuSource,
  at: SurfacePoint | null,
  id: string,
  deps: MediaSurfaceDeps,
): SurfaceMenu {
  const copy = (text: string): void => {
    if (!deps.copyText) return;
    void deps.copyText(text).then(
      () => notify(t("editor_menu.copied"), "info"),
      () => notify(t("editor_menu.copy_failed"), "guasto"),
    );
  };

  const page = source.pageAt(at);
  const context: SurfaceMenuItem[] = [];

  // 1. Con una selezione: «Copia» e «Cita»
  const selected = source.selection()?.trim() ?? "";
  if (selected && deps.copyText) {
    context.push(
      { id: "media.pdf.copy", label: t("editor_menu.copy"), run: () => copy(selected) },
      { id: "media.pdf.quote", label: t("media_menu.pdf.quote"), run: () => copy(`${selected}\n\n[[${id}#page=${page}]]`) },
    );
  }

  // 2. «Copia il link della pagina»
  if (deps.copyText) {
    context.push({
      id: "media.pdf.copy_link",
      label: t("media.pdf.copy_link"),
      run: () => copy(`${id}#page=${page}`),
    });
  }

  // 3. «Sommario» (sottomenu fino a PDF_OUTLINE_LIMIT, solo se presente)
  const outline = source.outline();
  if (outline && outline.length > 0) {
    context.push({
      id: "media.pdf.outline",
      label: t("media.pdf.outline"),
      items: outline.slice(0, PDF_OUTLINE_LIMIT).map((row, idx): SurfaceMenuItem => ({
        id: `media.pdf.outline.${idx}`,
        label: row.depth > 0 ? `${"  ".repeat(Math.min(row.depth, 4))}${row.title}` : row.title,
        run: row.go,
      })),
    });
  }

  // 4. «Mostra le annotazioni» (voce spuntabile, scelta D7)
  context.push({
    id: "pdf.menu.show_annotations",
    label: t("pdf.menu.show_annotations"),
    checked: source.annotationsShown(),
    run: () => source.toggleAnnotations(),
  });

  // 5. «Annota» (porta in Modifica nella vista, T24) e «Apri nella lavagna» (se esiste già un .fubann)
  const annotateActions = source.annotate ? source.annotate() : null;
  if (annotateActions) {
    if (annotateActions.canEdit) {
      context.push({
        id: "media.pdf.annotate",
        label: t("media.pdf.annotate"),
        run: () => annotateActions.enterEditMode(),
      });
    }
    if (annotateActions.hasSidecar) {
      context.push({
        id: "pdf.menu.open_in_canvas",
        label: t("pdf.menu.open_in_canvas"),
        run: () => void annotateActions.openInCanvas().catch(() => {}),
      });
    }
  } else if (deps.annotate?.available()) {
    context.push({
      id: "media.pdf.annotate",
      label: t("media.pdf.annotate"),
      run: () => void deps.annotate!.run(id).catch(() => {}),
    });
  }

  // 6. «Copia per incorporare»
  if (deps.copyText) {
    context.push({
      id: "media.copy_embed",
      label: t("media_menu.copy_embed"),
      run: () => copy(`![[${id}]]`),
    });
  }

  // 7. Coda: «Apri con un'altra app» e «Mostra nella cartella»
  const tail: (SurfaceMenuItem | string)[] = [];
  if (deps.openExternal) {
    tail.push(openWithItem(id, deps.openExternal, deps.openWith ?? shellOpenWith));
  }
  tail.push("shell.explorer.reveal");

  return {
    target: { kind: "page", ref: id },
    context,
    note: { kind: "file", id },
    tail,
  };
}
