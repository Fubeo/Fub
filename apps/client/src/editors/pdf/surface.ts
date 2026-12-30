// Superficie EditorSurface della nuova vista PDF nella cornice (T5, T12).
import { t } from "../../i18n/strings";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { lazyPart } from "../../ui/lazy-part";
import type {
  EditorSurface,
  SurfaceMode,
  SurfaceMountContext,
  SurfaceScrollLink,
  SurfaceStatus,
} from "../core/registry";
import type { MediaSurfaceDeps } from "../media/media-surface";
import { pdfIdWithoutFragment, pdfPageFromFragment } from "../media/pdf-ids";
import { openResourcePort } from "../media/resource-port";
import { createAnnotationSession, type PdfAnnotationSession } from "./annotation-session";
import { forgetPdfDoc, openPdfDoc, type PdfDoc } from "./doc";
import { findFocus } from "./find";
import { pageAt } from "./layout";
import { announceStoreNotices } from "./marks";
import { sha256, type PdfFacts } from "../spatial/pdf/pages";
import { pdfMenu } from "./menu";
import { createPdfPanels } from "./outline";
import { retoneAll } from "./paper";
import { createPdfStatus } from "./status";
import type { PdfModeId } from "./state";
import type { PdfViewHandle } from "./view";

const pdfViewModule = lazyPart(() => import("./view"));

/// Chi salva un PDF lo scrive spesso in più volte: si rilegge quando si ferma.
const RELOAD_MS = 300;

/// Quanto di una pagina deve spuntare dal basso perché conti come raggiunta
/// (`legato.js`, `rpVisit`).
const READ_EDGE = 40;

/// Le modalità del PDF nella cornice: «Visualizzazione» e «Modifica» (T25).
export const PDF_MODES: readonly SurfaceMode[] = [
  {
    id: "view",
    label: () => t("pdf.mode.view"),
    presentation: "surface",
    contextMode: "reading",
    looks: ["file"],
    icon: "owl",
    description: () => t("pdf.mode.view.desc"),
  },
  {
    id: "edit",
    label: () => t("pdf.mode.edit"),
    presentation: "surface",
    contextMode: "live_preview",
    looks: ["file"],
    icon: "pencil",
    description: () => t("pdf.mode.edit.desc"),
  },
];

/// Contratto delle pagine lette per il piano del margine (`piano/cornice-margine` T9/T14/T18).
export interface PdfSurfacePages {
  current(): number;
  /// La pagina più lontana in vista adesso, al bordo basso del foglio: in vista
  /// ridotta l'ultima pagina non arriva mai a essere quella corrente. `0` finché
  /// le pagine non sono disposte.
  furthest(): number;
  total(): number;
  subscribe(listener: () => void): () => void;
}

export type PdfEditorSurface = EditorSurface & {
  readonly pages: PdfSurfacePages;
  showPage(page: number): void;
};

/// Aspetta che il documento sia pronto, o che non si sia aperto.
function settled(doc: PdfDoc): Promise<void> {
  return new Promise((resolve) => {
    if (doc.state !== "loading") {
      resolve();
      return;
    }
    const stop = doc.subscribe((event) => {
      if (event !== "state") return;
      stop();
      resolve();
    });
  });
}

function titleOfId(id: string): string {
  const bare = pdfIdWithoutFragment(id);
  const slash = bare.lastIndexOf("/");
  return slash >= 0 ? bare.slice(slash + 1) : bare;
}

export function mountPdfSurface(
  context: SurfaceMountContext,
  deps: MediaSurfaceDeps,
): PdfEditorSurface {
  const life = openLifetime();
  const root = document.createElement("div");
  root.className = "document-surface document-surface-viewer media-surface media-media-pdf";
  root.tabIndex = 0;
  root.setAttribute("role", "document");
  context.parent.replaceChildren(root);

  const bareId = pdfIdWithoutFragment(context.documentId);
  const title = titleOfId(context.documentId);
  let active = true;
  let doc: PdfDoc | null = null;
  let view: PdfViewHandle | null = null;
  // Ciò che ascolta la vista montata: se la vista si rifà, se ne va con lei.
  let viewLife: Lifetime | null = null;
  let pdfStatus: SurfaceStatus | null = null;
  let annotations: PdfAnnotationSession | null = null;
  // Le misure delle pagine restano a vista chiusa: un segno che aspettava il suo
  // file vi entra dopo, con la misura della sua pagina.
  let sizes: PdfDoc["pages"] = [];
  // Il blocco della shell (file prestato, in attesa di eliminazione): la
  // Modifica resta scelta, ma nessun segno nuovo arriva al `.fubann`.
  let locked = false;
  /// La versione del PDF che la vista mostra; `null` finché non è pronta.
  let facts: PdfFacts | null = null;
  /// Gli avvisi delle annotazioni già detti, finché valgono.
  let told: ReadonlySet<string> = new Set();
  let wantedPage: number | null = context.page ?? pdfPageFromFragment(context.documentId);
  let currentMode: PdfModeId = "view";
  let annotationsVisible = true;

  const statusListeners = new Set<() => void>();
  const pageListeners = new Set<() => void>();
  const scrollListeners = new Set<() => void>();
  const viewReadyListeners = new Set<() => void>();
  let followingScroll = false;

  const emitStatus = (): void => {
    for (const l of [...statusListeners]) l();
  };
  const emitPages = (): void => {
    for (const l of [...pageListeners]) l();
  };
  const emitViewReady = (): void => {
    for (const l of [...viewReadyListeners]) l();
  };

  const panels = createPdfPanels(
    {
      getState: () => view?.state ?? null,
      onReady(listener) {
        viewReadyListeners.add(listener);
        return () => viewReadyListeners.delete(listener);
      },
    },
    life,
  );

  type ViewModule = Awaited<ReturnType<typeof pdfViewModule.load>>;

  /// Mette `nextDoc` nella vista (la monta la prima volta) e libera quello di prima.
  function present(mod: ViewModule, nextDoc: PdfDoc): void {
    const prevDoc = doc;
    doc = nextDoc;
    if (view && view.state.annotations === annotations) {
      view.setDoc(nextDoc);
    } else {
      // Gli strumenti e i segni si legano alle annotazioni quando la vista
      // nasce: una nata senza (la prima lettura fallita) si rifà.
      const hadFocus = view !== null && root.contains(document.activeElement);
      if (view?.state.laid) wantedPage = view.state.cur + 1;
      view?.destroy();
      viewLife?.close();
      const mountedLife = openLifetime();
      viewLife = mountedLife;
      view = mod.mountPdfView(root, {
        title,
        documentId: bareId,
        doc: nextDoc,
        annotations,
        openExternal: deps.openExternal ? () => deps.openExternal!(bareId) : null,
        retry: () => void load(),
        initialPage: wantedPage,
      });
      view.setMode(currentMode);
      pdfStatus = createPdfStatus(view.state, null, mountedLife);
      mountedLife.add(pdfStatus.subscribe(emitStatus));
      mountedLife.add(
        view.state.onEvent("page", () => {
          emitPages();
          if (!followingScroll) {
            for (const l of [...scrollListeners]) l();
          }
        }),
      );
      mountedLife.add(view.state.onEvent("state", emitPages));
      mountedLife.add(view.state.onEvent("layout", emitPages));
      // La pagina al bordo basso cambia anche senza che cambi quella corrente.
      mountedLife.listen(view.state.els.scroll, "scroll", emitPages, { passive: true });
      if (hadFocus) view.focus();
    }
    prevDoc?.release();
    emitStatus();
    emitPages();
    emitViewReady();
  }

  /// Il file non si legge: una sessione già fallita con quel motivo, così la
  /// vista mostra la scheda d'errore con «Riprova» e «Apri fuori».
  function showReadFailure(error: unknown): void {
    const gen = loadGen;
    void pdfViewModule.load().then(
      (mod) => {
        if (!active || gen !== loadGen) return;
        const nextDoc = openPdfDoc(bareId, () => Promise.reject(error instanceof Error ? error : new Error(String(error))));
        present(mod, nextDoc);
      },
      () => {},
    );
  }

  /// Un attributo sul contenitore, non lo stile di ogni pagina: così valgono
  /// anche le pagine montate dopo scorrendo e lo sfondo dei segni di altre app.
  function showAnnotations(shown: boolean): void {
    annotationsVisible = shown;
    if (shown) delete root.dataset.segni;
    else root.dataset.segni = "nascosti";
  }

  function enterMode(next: PdfModeId): void {
    // Con i segni nascosti si scriverebbe senza vedere ciò che si scrive.
    if (next === "edit" && currentMode !== "edit") showAnnotations(true);
    currentMode = next;
    view?.setMode(next);
  }

  function tellNotices(): void {
    if (!active || !annotations) return;
    const action = deps.annotate?.available()
      ? { label: t("pdf.menu.open_in_canvas"), run: () => deps.annotate!.run(bareId).catch(() => {}) }
      : undefined;
    told = announceStoreNotices(annotations.store, told, action);
  }

  /// `shown`, letto dai byte di impronta `digest`, è pronto: da qui i segni si
  /// legano a questa versione, e se le annotazioni ne nominano un'altra si dice.
  function learnFacts(shown: PdfDoc, digest: string | null): void {
    const ready = (): boolean => {
      if (shown.state !== "ready") return false;
      if (active && doc === shown) {
        facts = digest === null ? null : { digest, pages: shown.pageCount };
        tellNotices();
      }
      return true;
    };
    if (ready()) return;
    // Uno con la password è pronto solo dopo che la si è data.
    const stop = shown.subscribe(() => {
      if (ready()) stop();
    });
  }

  let loadGen = 0;

  /// `changed`: il file è cambiato sul disco e la vista mostra quello di
  /// prima. Se ora non si legge (tolto, spostato, a metà di un salvataggio)
  /// resta quello di prima, invece di una scheda d'errore.
  async function load(changed = false): Promise<void> {
    const gen = ++loadGen;
    void pdfViewModule.load().catch(() => {});
    let port = null;
    try {
      port = await openResourcePort(deps.transport, bareId);
      if (!active || gen !== loadGen) return;
      const bytes = await port.readAll();
      if (!active || gen !== loadGen) return;

      const mod = await pdfViewModule.load();
      if (!active || gen !== loadGen) return;

      const loader = deps.pdfLoader;
      if (!loader) return;
      // Prima del lettore, che può tenersi i byte.
      const digest = await sha256(bytes).catch(() => null);
      if (!active || gen !== loadGen) return;
      const nextDoc = openPdfDoc(bareId, () => loader(bytes));
      // Le pagine di prima restano finché le nuove non sono pronte.
      if (changed) await settled(nextDoc);
      if (!active || gen !== loadGen) {
        nextDoc.release();
        return;
      }
      // A metà di un salvataggio il file si legge ma non è un PDF: le pagine
      // buone restano, il prossimo cambio sul disco riprova. Uno che ora chiede
      // la password è invece un file intero, e la chiede.
      if (changed && doc?.state === "ready" && nextDoc.state === "failed") {
        nextDoc.release();
        return;
      }

      if (!annotations && (deps.annotationHost || deps.annotations)) {
        const initialSource = deps.annotations
          ? await deps.annotations.read(`${bareId}.fubann`).catch(() => null)
          : null;
        if (!active || gen !== loadGen) {
          nextDoc.release();
          return;
        }
        if (initialSource !== null || deps.annotationHost) {
          annotations = createAnnotationSession({
            pdfId: bareId,
            host: deps.annotationHost,
            initialSource,
            pageSize: (p) => doc?.pages[p - 1] ?? sizes[p - 1] ?? [595, 842],
            createFile: deps.annotate?.create,
            pdfFacts: () => facts,
          });
          life.add(annotations.store.subscribe(tellNotices));
          annotations.store.setLocked(locked);
          await annotations.open().catch(() => {});
          // Prima di lasciare il posto a una lettura più nuova: quella trova la
          // sessione già aperta, e nessuno lo direbbe più.
          tellNotices();
          if (!active || gen !== loadGen) {
            // La sessione resta alla lettura che ha preso il posto di questa;
            // a superficie chiusa l'ha già sciolta `destroy`.
            nextDoc.release();
            return;
          }
        }
      }

      facts = null;
      present(mod, nextDoc);
      learnFacts(nextDoc, digest);
    } catch (error) {
      if (!active || gen !== loadGen || (changed && view)) return;
      // Il file non si legge: la vista lo dice, con «Riprova», invece di
      // restare a caricare per sempre.
      showReadFailure(error);
    } finally {
      await port?.close().catch(() => {});
    }
  }

  void load();

  let reloadTimer: ReturnType<typeof setTimeout> | null = null;
  const stopWatch = deps.annotations?.watch(bareId, () => {
    // Subito e non dopo l'attesa: un altro riquadro che lo apre intanto non
    // deve ricevere le pagine vecchie.
    forgetPdfDoc(bareId);
    if (reloadTimer !== null) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      void load(true);
    }, RELOAD_MS);
  });
  if (stopWatch) life.add(stopWatch);
  // Le annotazioni nate dopo l'apertura, da un altro riquadro o dal segno di una
  // scheda chiusa poco fa, compaiono qui.
  const stopBirth = deps.annotations?.watch(`${bareId}.fubann`, () => void annotations?.open());
  if (stopBirth) life.add(stopBirth);
  life.add(() => {
    if (reloadTimer !== null) clearTimeout(reloadTimer);
  });

  const scrollLink: SurfaceScrollLink = {
    point() {
      if (!view || !view.state.laid) return null;
      return { offset: view.state.cur, top: view.state.els.scroll.scrollTop };
    },
    follow(point) {
      if (!view || !view.state.laid) return;
      followingScroll = true;
      try {
        view.showPage(point.offset + 1);
      } finally {
        followingScroll = false;
      }
    },
    onScroll(listener) {
      scrollListeners.add(listener);
      return () => {
        scrollListeners.delete(listener);
      };
    },
  };

  const pages: PdfSurfacePages = {
    current: () => (view ? view.state.cur + 1 : 1),
    furthest() {
      if (!view?.state.laid) return 0;
      const { layout, els, ch } = view.state;
      return pageAt(layout, els.scroll.scrollTop + Math.max(0, ch - READ_EDGE)) + 1;
    },
    total: () => doc?.pageCount ?? 0,
    subscribe(listener) {
      pageListeners.add(listener);
      return () => {
        pageListeners.delete(listener);
      };
    },
  };

  return {
    family: "viewer",
    profile: "media-pdf",
    surfaceId: context.paneId,
    modes: PDF_MODES,
    panels,
    pages,
    scrollLink,
    status: {
      counts: false,
      items() {
        return pdfStatus ? pdfStatus.items() : [];
      },
      subscribe(listener) {
        statusListeners.add(listener);
        return () => {
          statusListeners.delete(listener);
        };
      },
    },
    focus() {
      if (view) view.focus();
      else root.focus({ preventScroll: true });
    },
    setTheme() {
      retoneAll();
    },
    setReadOnly(next: boolean) {
      locked = next;
      annotations?.store.setLocked(next);
    },
    setMode(mode: string) {
      enterMode(mode === "edit" ? "edit" : "view");
    },
    showPage(page: number) {
      wantedPage = page;
      view?.showPage(page);
    },
    find() {
      return view ? findFocus(view.state) : false;
    },
    contextMenu(at) {
      return pdfMenu(
        {
          pageAt(point) {
            if (!view || !view.state.laid) return view ? view.state.cur + 1 : 1;
            if (!point) return view.state.cur + 1;
            const rect = view.state.els.scroll.getBoundingClientRect();
            const y = point.y - rect.top + view.state.els.scroll.scrollTop;
            return pageAt(view.state.layout, y) + 1;
          },
          selection() {
            const sel = typeof window !== "undefined" ? window.getSelection() : null;
            if (!sel || sel.isCollapsed || !root.contains(sel.anchorNode)) return null;
            return sel.toString().trim() || null;
          },
          annotationsShown: () => annotationsVisible,
          toggleAnnotations() {
            showAnnotations(!annotationsVisible);
          },
          annotate() {
            if (!deps.annotate?.available()) return null;
            const store = annotations?.store ?? null;
            const canEdit = !locked && Boolean(store?.writable()) && currentMode !== "edit";
            const hasSidecar = Boolean(store && (store.count() > 0 || store.text().trim().length > 0));
            return {
              canEdit,
              hasSidecar,
              enterEditMode() {
                if (deps.annotate?.enterEditMode) deps.annotate.enterEditMode(context.paneId);
                else enterMode("edit");
              },
              openInCanvas: () => deps.annotate!.run(bareId),
            };
          },
        },
        at,
        bareId,
        deps,
      );
    },
    destroy() {
      if (!active) return;
      active = false;
      loadGen += 1;
      view?.destroy();
      view = null;
      viewLife?.close();
      sizes = doc?.pages ?? [];
      doc?.release();
      doc = null;
      annotations?.dispose();
      annotations = null;
      life.close();
      root.remove();
    },
  };
}
