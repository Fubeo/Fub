// Le superfici del disegno e delle annotazioni caricate quando servono. Il
// codice dell'editor e della scena è grande quanto la shell, e chi non apre un
// disegno non deve scaricarlo: la shell monta subito questo involucro, che ha gli stessi modi e
// lo stesso contratto, e la superficie vera arriva con un `import()`.
//
// Finché non arriva l'involucro tiene ciò che la shell gli dice — il testo, la
// modalità, la sola lettura, il fuoco, un rimando — e lo consegna alla
// superficie appena montata, nello stesso ordine in cui la shell l'avrebbe
// detto a lei. Se il caricamento fallisce il riquadro lo dice, e il testo resta
// della sessione: «Apri come sorgente» lo mostra comunque.

import { errorText } from "../../host/errors";
import { t } from "../../i18n/strings";
import { notify } from "../../ui/notify";
import type { EditorSelections, EditorSurface, SelectedText, SurfaceLocation, SurfaceMountContext } from "../core/registry";
import type { SurfaceExport, SurfaceMode } from "../core/registry";
import { PDF_EXPORTS, PDF_MODES, PDF_PROFILE, VECTOR_EXPORTS, VECTOR_MODES, VECTOR_PROFILE } from "./modes";
import type { PdfSurfaceOptions } from "./pdf/surface";
import type { VectorSurface, VectorSurfaceOptions } from "./surface";
import type { EditorChange } from "../core/text-operation";
import type { DrawingImagePort } from "../canvas/surface";
import type { VaultFontPort } from "./fonts/vault";
import type { PdfPorts } from "./pdf/surface";
import { docTitle, withSourceMode, type DrawingLink, type SvgSourceModule } from "./vector-source";

type SurfaceModule = typeof import("./surface");
type PdfSurfaceModule = typeof import("./pdf/surface");


/// Ciò che la shell dà a un disegno o alle annotazioni di un PDF.
export interface DrawingSurfaceCallbacks {
  readonly onChange: (paneId: string, change: EditorChange) => void;
  readonly onSelectionChange: (paneId: string) => void;
  readonly onOpenPath?: (path: string, from?: string) => void | Promise<void>;
  /** The vault document a drawing's link goes to, chosen by the user: `from` is the drawing, `current` the `href` of the link being changed. */
  readonly onPickDrawingLink?: (from: string, current: string | null) => Promise<string | null>;
  /** The vault images of drawing `from`, resolved by the shell. */
  readonly drawingImages?: DrawingImagePort;
  /** The vault's font files, listed and read by the shell, that a drawing's text can use. */
  readonly drawingFonts?: VaultFontPort;
  /** Where annotations read their PDF: without it the pages are blank. */
  readonly pdf?: PdfPorts;
  /** Runs a shell command, like the export window a drawing's «Export» opens. */
  readonly shellCommand?: (id: string) => void;
}

/// La superficie di un disegno (`vector`) o delle annotazioni di un PDF
/// (`pdf`) della famiglia `canvas`. La registra la shell da sé, senza la
/// lavagna: i disegni sono un componente (`fub.draw`), la lavagna un altro.
export function mountDrawingSurface(
  profile: string,
  context: SurfaceMountContext,
  callbacks: DrawingSurfaceCallbacks,
): EditorSurface {
  if (profile === VECTOR_PROFILE) {
    // I collegamenti di un disegno sono percorsi relativi al disegno: la shell
    // li risolve da lì, come quelli di una nota.
    const openPath = callbacks.onOpenPath;
    const pickLink = callbacks.onPickDrawingLink;
    const shellCommand = callbacks.shellCommand;
    const images = callbacks.drawingImages;
    const pickImage = images?.pick;
    // Il nome del disegno adesso: rinominato, resta montato (`followRename`).
    let doc = context.documentId;
    const surface = mountVectorSurfaceLazily(context, {
      onChange: (change) => callbacks.onChange(context.paneId, change),
      onSelectionChange: () => callbacks.onSelectionChange(context.paneId),
      onOpenPath: openPath === undefined ? undefined : async (path) => {
        await openPath(path, doc);
      },
      onPickLink: pickLink === undefined ? undefined : (current) => pickLink(doc, current),
      // Le immagini, come i collegamenti, si risolvono dal disegno.
      images: images === undefined ? undefined : {
        url: (path, life) => images.url(path, doc, life),
        read: (path, limit) => images.read(path, doc, limit),
        pick: pickImage === undefined ? undefined : () => pickImage(doc),
      },
      vaultFonts: callbacks.drawingFonts,
      // «Esporta» apre la finestra dello Scrittoio.
      onExport: shellCommand === undefined ? undefined : () => shellCommand("shell.doc.export"),
      // Tab nel Completo nasconde anche i pannelli, che stanno nell'ispettore.
      onToggleInspector: shellCommand === undefined ? undefined : () => shellCommand("shell.inspector.toggle"),
      // «Mostra» nell'avviso di un testo rotto porta alla Sorgente, che una
      // scheda non ha.
      onShowSource: shellCommand === undefined || context.compact === true || context.hosted === true ? undefined : () => shellCommand("shell.mode.source"),
      // «Sorgente accanto» del vassoio: il testo del file in un riquadro a destra.
      onSourceBeside: shellCommand === undefined || context.compact === true || context.hosted === true ? undefined : () => shellCommand("shell.doc.source.side"),
    });
    const follow = surface.followRename;
    surface.followRename = (to) => {
      doc = to;
      follow?.(to);
    };
    return surface;
  }
  if (profile === PDF_PROFILE) {
    return mountPdfSurfaceLazily(context, {
      onChange: (change) => callbacks.onChange(context.paneId, change),
      onSelectionChange: () => callbacks.onSelectionChange(context.paneId),
      pdf: callbacks.pdf,
    });
  }
  throw new Error(`drawing surface profile ${profile} is not registered`);
}

/// Il disegno in un riquadro ha anche «Sorgente», il testo del file
/// (`vector-source.ts`); in una scheda resta a Visualizzazione e Modifica.
export function mountVectorSurfaceLazily(
  context: SurfaceMountContext,
  options: VectorSurfaceOptions,
  load: () => Promise<SurfaceModule> = () => import("./surface"),
  loadSource?: () => Promise<SvgSourceModule>,
): EditorSurface {
  // Il disegno montato, per «Sorgente»: un testo scritto è un suo passo, e
  // annulla e ripeti sono i suoi. Prima che il disegno arrivi, niente.
  let drawn: VectorSurface | null = null;
  const mountInner = (at: SurfaceMountContext): EditorSurface =>
    lazily(at, VECTOR_PROFILE, VECTOR_MODES, VECTOR_EXPORTS, async () => {
      const module = await load();
      return (documentId) => (drawn = module.mountVectorSurface({ ...at, documentId }, options));
    });
  const drawing: DrawingLink = {
    write: (text) => drawn?.drawing.write(text) ?? false,
    history: (step) => drawn?.drawing.history(step) ?? false,
    good: () => drawn?.drawing.good() ?? null,
    keeps: () => drawn?.drawing.keeps() ?? false,
    editable: () => drawn?.drawing.editable() ?? false,
  };
  // Una scheda (compatta) o una superficie ospitata non ha un riquadro suo:
  // «Sorgente» cambierebbe la modalità di chi la ospita.
  if (context.compact === true || context.hosted === true) return mountInner(context);
  return withSourceMode(context, mountInner, { onChange: options.onChange, onSelectionChange: options.onSelectionChange, drawing }, loadSource);
}

export function mountPdfSurfaceLazily(
  context: SurfaceMountContext,
  options: PdfSurfaceOptions,
  load: () => Promise<PdfSurfaceModule> = () => import("./pdf/surface"),
): EditorSurface {
  return lazily(context, PDF_PROFILE, PDF_MODES, PDF_EXPORTS, async () => {
    const module = await load();
    return () => module.mountPdfSurface(context, options);
  });
}

/// L'involucro di una superficie del profilo `profile`: `load` dà la
/// funzione che la monta, col nome che il documento ha in quel momento. I modi e gli export sono quelli del profilo, e ci
/// sono già prima che la superficie arrivi.
function lazily(
  context: SurfaceMountContext,
  profile: string,
  modes: readonly SurfaceMode[],
  exports: readonly SurfaceExport[],
  load: () => Promise<(documentId: string) => EditorSurface>,
): EditorSurface {
  const pending = document.createElement("div");
  pending.className = "vector-pending";
  // Raggiungibile col fuoco come il resto del riquadro, anche prima.
  pending.tabIndex = -1;
  pending.setAttribute("aria-busy", "true");
  const notice = document.createElement("div");
  notice.className = "vector-notice";
  notice.hidden = true;
  const noticeText = document.createElement("p");
  noticeText.className = "vector-notice-text";
  notice.append(noticeText);
  pending.append(notice);
  context.parent.append(pending);

  let surface: EditorSurface | null = null;
  /// Il nome del documento adesso: rinominato prima che la superficie arrivi,
  /// lei nasce con quello nuovo.
  let doc = context.documentId;
  let destroyed = false;
  let text: string | null = null;
  let mode = "draw";
  let readOnly = false;
  /// La scheda a tutta pagina (T46), per la superficie che arriva.
  let fullPage = false;
  let reveal: SurfaceLocation | null = null;
  /// Chi segue le schede dell'ispettore: le tiene l'involucro, e passano alla
  /// superficie quando arriva.
  const panelListeners = new Set<() => void>();
  const pendingListeners = new Set<(on: boolean) => void>();
  const panelReveals = new Set<(id: string) => void>();
  /// Chi segue la banda di stato, allo stesso modo.
  const statusListeners = new Set<() => void>();
  /// Chi segue il chip dello stato del documento, allo stesso modo.
  const standingListeners = new Set<() => void>();
  let stopPanels: (() => void) | null = null;

  const settle = (mount: (documentId: string) => EditorSurface): void => {
    if (destroyed) return;
    const focused = pending.contains(document.activeElement);
    pending.remove();
    const mounted = mount(doc);
    surface = mounted;
    const unsubscribeList = mounted.panels?.subscribe(() => {
      for (const listener of [...panelListeners]) listener();
    });
    const offShow = mounted.panels?.onShow((id) => {
      for (const listener of [...panelReveals]) listener(id);
    });
    const unsubscribeStatus = mounted.status?.subscribe(() => {
      for (const listener of [...statusListeners]) listener();
    });
    const unsubscribeStanding = mounted.standing?.subscribe(() => {
      for (const listener of [...standingListeners]) listener();
    });
    const unsubscribePending = mounted.buffer?.watchPending?.((on) => {
      for (const listener of [...pendingListeners]) listener(on);
    });
    stopPanels = () => {
      unsubscribePending?.();
      unsubscribeList?.();
      offShow?.();
      unsubscribeStatus?.();
      unsubscribeStanding?.();
    };
    if (text !== null) mounted.buffer?.setDoc(text);
    if (mode !== "draw") mounted.setMode(mode);
    if (readOnly) mounted.setReadOnly?.(true);
    if (fullPage) mounted.setFullPage?.(true);
    if (focused) mounted.focus?.();
    for (const listener of [...panelListeners]) listener();
    for (const listener of [...statusListeners]) listener();
    for (const listener of [...standingListeners]) listener();
    if (reveal !== null && !mounted.reveal?.(reveal)) {
      // La shell ha già avuto il suo sì: il no lo dice la superficie, con le
      // stesse parole.
      notify(t("document.reveal_unavailable", { doc: docTitle(doc) }), "info");
    }
    reveal = null;
  };

  const fail = (error: unknown): void => {
    if (destroyed) return;
    pending.removeAttribute("aria-busy");
    noticeText.textContent = t("vector.unavailable", { reason: errorText(error), command: t("commands.doc.source.open") });
    notice.hidden = false;
    notify(errorText(error), "guasto");
  };

  void load().then(settle).catch(fail);

  return {
    family: "canvas",
    profile,
    surfaceId: context.paneId,
    modes,
    defaultMode: "read",
    exports,
    // La finestra «Esporta» della superficie, quando c'è: prima che arrivi
    // non si apre, e «Esporta…» offre la scelta fra gli export.
    exportWindow: {
      available: () => surface?.exportWindow?.available() ?? false,
      open: () => surface?.exportWindow?.open() ?? Promise.resolve(null),
    },
    setMode(next) {
      if (surface !== null) return surface.setMode(next);
      if (!modes.some((known) => known.id === next)) throw new RangeError(`surface mode ${next} is not supported`);
      mode = next;
    },
    buffer: {
      setDoc: (next) => {
        if (surface !== null) return surface.buffer?.setDoc(next);
        text = next;
      },
      syncDoc: (update) => {
        if (surface !== null) return surface.buffer?.syncDoc(update);
        text = typeof update === "string" ? update : update.text;
      },
      reads: (next) => surface?.buffer?.reads?.(next) ?? true,
      getDoc: () => surface?.buffer?.getDoc() ?? text ?? "",
      pendingText: () => surface?.buffer?.pendingText?.() ?? null,
      commitPending: () => surface?.buffer?.commitPending?.(),
      inFlight: {
        any: () => surface?.buffer?.inFlight?.any() ?? false,
        landed: () => surface?.buffer?.inFlight?.landed() ?? Promise.resolve(),
        mark: () => surface?.buffer?.inFlight?.mark() ?? "",
      },
      watchPending(listener) {
        pendingListeners.add(listener);
        return () => pendingListeners.delete(listener);
      },
    },
    focus: () => {
      if (surface !== null) surface.focus?.();
      else pending.focus({ preventScroll: true });
    },
    reveal: (location) => {
      if (surface !== null) return surface.reveal?.(location) ?? false;
      reveal = location;
      return true;
    },
    // Le schede della superficie, quando c'è: nessuna prima.
    panels: {
      list: () => surface?.panels?.list() ?? [],
      subscribe(listener) {
        panelListeners.add(listener);
        return () => panelListeners.delete(listener);
      },
      onShow(listener) {
        panelReveals.add(listener);
        return () => panelReveals.delete(listener);
      },
      get covers() {
        return surface?.panels?.covers;
      },
    },
    // La banda di stato della superficie, quando c'è: prima, niente.
    status: {
      get counts() {
        return surface?.status?.counts ?? false;
      },
      items: () => surface?.status?.items() ?? [],
      unreadable: () => surface?.status?.unreadable?.() ?? false,
      subscribe(listener) {
        statusListeners.add(listener);
        return () => statusListeners.delete(listener);
      },
    },
    // Lo spazio di lavoro nella banda (T7): quello della superficie vera, quando
    // c'è; prima, niente, e il bottone non si vede.
    get workspace() {
      return surface?.workspace;
    },
    // Il chip dello stato del documento, quando la superficie ne ha uno: prima,
    // niente da dire.
    standing: {
      current: () => surface?.standing?.current() ?? null,
      subscribe(listener) {
        standingListeners.add(listener);
        return () => standingListeners.delete(listener);
      },
    },
    selections: (): EditorSelections | undefined => surface?.selections?.(),
    selectedText: (): SelectedText | null => surface?.selectedText?.() ?? null,
    setReadOnly: (next) => {
      if (surface !== null) surface.setReadOnly?.(next);
      else readOnly = next;
    },
    // Il disegno segue il suo file rinominato; le annotazioni di un PDF no, e
    // la shell le rimonta.
    ...(profile === VECTOR_PROFILE
      ? {
          followRename: (to: string) => {
            doc = to;
            surface?.followRename?.(to);
          },
        }
      : {}),
    // In una scheda (T46) «A tutta pagina» passa alla superficie, o aspetta
    // che arrivi.
    ...(context.compact === true && profile === VECTOR_PROFILE
      ? {
          setFullPage: (full: boolean) => {
            fullPage = full;
            surface?.setFullPage?.(full);
          },
        }
      : {}),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      stopPanels?.();
      stopPanels = null;
      panelListeners.clear();
      pendingListeners.clear();
      panelReveals.clear();
      statusListeners.clear();
      standingListeners.clear();
      surface?.destroy();
      surface = null;
      pending.remove();
    },
  };
}
