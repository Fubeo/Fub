// La superficie media: una EditorSurface vera per immagini, audio e video.
// (I PDF stanno nella vista dedicata `editors/pdf/surface.ts`, T12/T13.)
//
// Si monta dal registro (famiglia `viewer`, vedi integrazione a Main): il
// documento che arriva qui è l'id di un allegato, non testo. Legge il
// descrittore e i byte dalla porta, monta la view giusta, rilascia tutto al
// teardown (handle chiuso, blob revocati, listener staccati). La sorgente
// binaria non passa dal buffer di testo; la modalità slide spetta al reso.
import type { EditorSurface, SurfaceMode, SurfaceMountContext, SurfacePoint, SurfaceStatusItem } from "../core/registry";
import type { SurfaceMenu, SurfaceMenuItem } from "../core/editor-menu";
import { pngOf } from "../core/png";
import { clipboardSupports, writeClipboardData } from "../../platform/clipboard";
import { notify } from "../../ui/notify";
import type { Lifetime } from "../../ui/lifetime";
import { openLifetime } from "../../ui/lifetime";
import { onLanguage, t, type Key } from "../../i18n/strings";
import { errorText } from "../../host/errors";
import { MEDIA_MAX_INLINE_BYTES, mediaKindOfId, type MediaKind, type ResourceDescriptor } from "./media-types";
import { openResourcePort, type ResourcePort, type ResourceTransport } from "./resource-port";
import { decodeImage, mountImageView, type DecodedImage, type ImageView } from "./image-view";
import { ZOOM_STEP } from "./zoom-view";
import { mountAudioView, mountVideoView } from "./player-view";
import type { PdfAnnotationHost } from "../pdf/annotation-session";
import { pdfIdWithoutFragment } from "./pdf-ids";
import { vaultLink } from "./vault-link";
import type { PdfEngineLoader } from "./pdf-engine";
import { openWithChoices, shellOpenWith, type OpenWithHost } from "../../state/external-editors";
import { readShotData } from "./exif";
import { createMediaPanels, type MediaFacts, type MediaNotesPort } from "./panels";

export interface MediaSurfaceDeps {
  transport: ResourceTransport;
  /// L'URL `fub-asset:` con cui audio e video oltre il tetto si leggono in
  /// streaming: la forma dipende dalla piattaforma e la sa l'host.
  assetUrl: (handle: string) => string;
  pdfLoader?: PdfEngineLoader;
  /// L'app predefinita del sistema: «Apri con un'altra app» c'è solo con lei.
  openExternal?: (id: string) => void | Promise<void>;
  /// Le app Craft di «Apri con» (N7): con almeno una installata la voce
  /// diventa un sottomenu. Senza, quelle della shell principale.
  openWith?: OpenWithHost;
  copyText?: (text: string) => Promise<void>;
  /// «Annota» sul PDF: entra in Modifica nella vista PDF o apre le annotazioni
  /// nella lavagna (`pdf.annotate`).
  annotate?: {
    available(): boolean;
    run(pdf: string): Promise<void>;
    /// Crea il file `.fubann` accanto al PDF senza aprire un'altra scheda, nel
    /// vault del gesto anche se intanto se n'è aperto un altro.
    create?(pdf: string, vault?: string): Promise<void>;
    enterEditMode?(paneId: string): void;
    watch?(changed: () => void): () => void;
  };
  /// I dati di LightCraft sotto una foto (N7): mostra in fondo a `root` la
  /// riga dell'XMP accanto a `doc`, finché `life` è vivo. Senza, la foto è
  /// sola; con, la riga arriva dopo la foto, che non la aspetta.
  photoData?: { show(root: HTMLElement, doc: string, life: Lifetime): void };
  /// Le annotazioni del PDF mostrato (`X.pdf.fubann` accanto a `X.pdf`).
  annotations?: PdfAnnotationsPort;
  /// Accesso alla collezione delle sessioni documento per lo store vivo delle
  /// annotazioni della nuova vista PDF (T17). Senza, lo store resta in sola lettura.
  annotationHost?: PdfAnnotationHost;
  /// Le note che mostrano o citano il file, per «Nelle note» della barra
  /// destra. Senza, il riquadro dice che l'indice non risponde.
  notes?: MediaNotesPort;
}

/// Come il visore PDF legge le annotazioni di un PDF: con le porte di lettura
/// dell'host e gli eventi dei documenti che la shell ha già.
export interface PdfAnnotationsPort {
  /// Vero se il vault serve le annotazioni (la feature `draw`).
  available(): boolean;
  /// Il testo intero di `id`, BOM compreso; `null` se il file non c'è.
  read(id: string): Promise<string | null>;
  /// `changed` quando `id` si salva, nasce, sparisce o cambia nome; mai per
  /// tasto. Restituisce lo smontaggio.
  watch(id: string, changed: () => void): () => void;
}

const MEDIA_MODES: SurfaceMode[] = [
  { id: "view", label: () => t("mode.reading"), presentation: "surface", contextMode: "reading", looks: ["file"] },
];

/** La view per una specie: kind -> profilo montato. `other` è il fallback. */
export function profileForKind(kind: MediaKind): string {
  switch (kind) {
    case "image":
      return "media-image";
    case "audio":
      return "media-audio";
    case "video":
      return "media-video";
    case "pdf":
      return "media-pdf";
    default:
      return "bytes-read-only";
  }
}

/**
 * Monta la superficie media dentro `context.parent`. Legge descrittore e byte
 * dalla porta; in errore mostra specie, dimensione quando nota, e ragione —
 * mai un riquadro vuoto e mai un viewer del browser.
 */
export function mountMediaSurface(
  profile: string,
  context: SurfaceMountContext,
  deps: MediaSurfaceDeps,
): EditorSurface {
  const life = openLifetime();
  const root = document.createElement("div");
  root.className = `document-surface document-surface-viewer media-surface media-${profile}`;
  root.tabIndex = 0;
  root.setAttribute("role", "document");
  context.parent.replaceChildren(root);

  const status = document.createElement("p");
  status.setAttribute("role", "status");
  root.append(status);
  let active = true;
  let pendingPort: ResourcePort | null = null;
  // La view montata, per il menu del tasto destro.
  let mounted: Mounted = null;

  // Ciò che la barra destra mostra del file: arriva con il descrittore e si
  // completa quando il lettore sa misure e durata.
  let facts: MediaFacts | null = null;
  const factListeners = new Set<() => void>();
  function setFacts(next: MediaFacts): void {
    if (!active) return;
    facts = next;
    for (const listener of [...factListeners]) listener();
  }
  function trackPlayer(element: HTMLElement): void {
    const player = element.querySelector<HTMLMediaElement>("audio, video");
    if (!player) return;
    life.listen(player, "loadedmetadata", () => {
      if (!facts) return;
      const video = player instanceof HTMLVideoElement && player.videoWidth > 0;
      setFacts({
        ...facts,
        duration: Number.isFinite(player.duration) ? player.duration : null,
        ...(video ? { width: player.videoWidth, height: player.videoHeight } : {}),
      });
    });
    life.listen(player, "error", () => {
      if (facts) setFacts({ ...facts, failed: true });
    });
  }

  function message(key: Key): void {
    if (!active) return;
    status.textContent = t(key);
  }
  life.add(onLanguage(() => message("viewer.unavailable")));

  async function load(): Promise<void> {
    const bareId = pdfIdWithoutFragment(context.documentId);
    const kind: MediaKind = mediaKindOfId(bareId);
    const expected = profileForKind(kind);
    if (profile !== expected && profile !== "bytes-read-only") {
      message("viewer.unavailable");
      return;
    }
    let port: ResourcePort | null = null;
    try {
      status.textContent = t("viewer.unavailable");
      port = await openResourcePort(deps.transport, bareId);
      pendingPort = port;
      if (!active) return;
      const descriptor = port.descriptor;
      const mediaKind = kind === "image" || kind === "audio" || kind === "video" ? kind : null;
      if (mediaKind) setFacts({ kind: mediaKind, format: formatOf(descriptor.id), bytes: descriptor.len });
      if ((kind === "audio" || kind === "video") && descriptor.len > MEDIA_MAX_INLINE_BYTES) {
        const view = kind === "audio"
          ? mountAudioView(descriptor, deps.assetUrl(descriptor.handle), life, deps.openExternal ? () => deps.openExternal!(descriptor.id) : undefined)
          : mountVideoView(descriptor, deps.assetUrl(descriptor.handle), life, deps.openExternal ? () => deps.openExternal!(descriptor.id) : undefined);
        root.append(view.element);
        mounted = { kind, element: view.element };
        trackPlayer(view.element);
        const streamPort = port;
        life.add(() => void streamPort.close().catch(() => {}));
        pendingPort = null;
        port = null;
      } else {
        const bytes = await port.readAll();
        if (!active) return;
        mounted = mountBytes(descriptor, bytes, life, deps, root);
        if (mounted && facts) {
          if (mounted.kind === "image") {
            const decoded = mounted.decoded;
            setFacts({ ...facts, format: decoded?.format ?? facts.format, width: decoded?.width, height: decoded?.height, shot: readShotData(bytes) });
            const img = mounted.element.querySelector("img");
            if (img) life.listen(img, "load", () => {
              if (facts && img.naturalWidth > 0) setFacts({ ...facts, width: img.naturalWidth, height: img.naturalHeight });
            });
          } else trackPlayer(mounted.element);
        }
      }
      status.remove();
      showPhotoData();
    } catch (error) {
      if (!active) return;
      status.textContent = t("viewer.show_failed", { reason: errorText(error) });
      if (facts) setFacts({ ...facts, failed: true });
      // Una foto che la vista non sa mostrare (un TIFF, un HEIC) ha la sua
      // frase, e sotto i dati del suo XMP.
      showPhotoData();
    } finally {
      if (pendingPort === port) pendingPort = null;
      await port?.close().catch(() => {});
    }
  }

  // La riga dei dati di LightCraft, dopo la foto o dopo la frase che dice
  // perché non si vede: soltanto per una foto, e una volta.
  let photoShown = false;
  function showPhotoData(): void {
    if (photoShown || !active || profile !== "media-image" || !deps.photoData) return;
    photoShown = true;
    deps.photoData.show(root, pdfIdWithoutFragment(context.documentId), life);
  }

  void load().catch(() => {});

  return {
    family: "viewer",
    profile,
    surfaceId: context.paneId,
    modes: MEDIA_MODES,
    setMode(next: string) {
      if (next !== "view") throw new Error(`unknown media mode ${next}`);
      root.dataset.mode = next;
    },
    focus() {
      root.focus();
    },
    panels: createMediaPanels(
      {
        documentId: pdfIdWithoutFragment(context.documentId),
        facts: () => facts,
        onFacts(listener) {
          factListeners.add(listener);
          return () => factListeners.delete(listener);
        },
        ...(deps.notes ? { notes: deps.notes } : {}),
      },
    ),
    contextMenu: (at) => mediaMenu(mounted, at, pdfIdWithoutFragment(context.documentId), deps),
    status: {
      counts: false,
      items: (): readonly SurfaceStatusItem[] => [],
      subscribe: () => () => {},
    },
    setTheme(theme) {
      root.dataset.theme = theme;
    },
    destroy() {
      if (!active) return;
      active = false;
      void pendingPort?.close().catch(() => {});
      life.close();
      root.remove();
    },
  };
}

function mountBytes(
  descriptor: ResourceDescriptor,
  bytes: Uint8Array,
  life: Lifetime,
  deps: MediaSurfaceDeps,
  root: HTMLElement,
): Mounted {
  const kind: MediaKind = mediaKindOfId(descriptor.id);
  const openExternal = deps.openExternal ? () => deps.openExternal!(descriptor.id) : undefined;
  switch (kind) {
    case "image": {
      const image = decodeImage(descriptor, bytes);
      const view = mountImageView(image, descriptor.id, life);
      root.append(view.element);
      return { kind, element: view.element, image: view, decoded: image };
    }
    case "audio": {
      const view = mountAudioView(descriptor, bytes, life, openExternal);
      root.append(view.element);
      return { kind, element: view.element };
    }
    case "video": {
      const view = mountVideoView(descriptor, bytes, life, openExternal);
      root.append(view.element);
      return { kind, element: view.element };
    }
    default: {
      const box = document.createElement("div");
      box.className = "media-error";
      box.setAttribute("role", "alert");
      const title = document.createElement("p");
      title.textContent = `${descriptor.id} (${descriptor.mime})`;
      const reason = document.createElement("p");
      reason.textContent = t("viewer.unavailable");
      box.append(title, reason);
      root.append(box);
      return null;
    }
  }
}

/// Ciò che la superficie ha montato: la specie e, per le immagini, la view
/// con cui il menu agisce.
export type Mounted = {
  readonly kind: MediaKind;
  readonly element: HTMLElement;
  readonly image?: ImageView;
  readonly decoded?: DecodedImage;
} | null;

/// Il nome breve del formato dall'estensione: `MP4`, `JPEG`.
function formatOf(id: string): string {
  const dot = id.lastIndexOf(".");
  const ext = dot > id.lastIndexOf("/") ? id.slice(dot + 1).toUpperCase() : "";
  return ext === "JPG" ? "JPEG" : ext || "—";
}

/// Il menu del tasto destro sul file mostrato. Sul lettore di audio e video
/// resta quello del sistema, che ha già velocità e ripetizione. Esportato per
/// i casi del bilancio dei menu (`ui/menu-cases.ts`).
export function mediaMenu(mounted: Mounted, at: SurfacePoint | null, id: string, deps: MediaSurfaceDeps): SurfaceMenu | null {
  if (!mounted) return null;
  const under = at ? document.elementFromPoint(at.x, at.y) : null;
  if (under instanceof HTMLMediaElement) return null;
  const copy = (text: string): void => {
    if (!deps.copyText) return;
    void deps.copyText(text).then(() => notify(t("editor_menu.copied"), "info"), () => notify(t("editor_menu.copy_failed"), "guasto"));
  };
  const context: SurfaceMenuItem[] = [];
  if (mounted.image) {
    const zoom = mounted.image.zoom;
    context.push(
      {
        id: "media.image.copy",
        label: t("preview.image.copy"),
        enabled: clipboardSupports("image/png"),
        run: () => {
          // La promessa dei byte entra subito negli appunti, dentro il gesto.
          const png = pngOf(zoom.image);
          png.catch(() => undefined);
          void writeClipboardData({ "image/png": png }).then(
            () => notify(t("preview.image.copied"), "info"),
            () => notify(t("preview.image.copy_failed"), "guasto"),
          );
        },
      },
      {
        id: "media.zoom",
        label: t("zoom.toolbar"),
        items: [
          { id: "media.zoom.fit", label: t("zoom.fit_hint"), run: () => zoom.fit() },
          { id: "media.zoom.actual", label: t("zoom.actual"), run: () => zoom.actual() },
          { id: "media.zoom.in", label: t("zoom.in"), run: () => zoom.zoom(ZOOM_STEP) },
          { id: "media.zoom.out", label: t("zoom.out"), run: () => zoom.zoom(1 / ZOOM_STEP) },
          { id: "media.zoom.rotate", label: t("zoom.rotate"), run: () => zoom.rotate() },
        ],
      },
    );
  }
  if (deps.copyText) context.push({ id: "media.copy_embed", label: t("media_menu.copy_embed"), run: () => copy(vaultLink(id, { embed: true })) });
  const tail: (SurfaceMenuItem | string)[] = [];
  if (deps.openExternal) tail.push(openWithItem(id, deps.openExternal, deps.openWith ?? shellOpenWith));
  tail.push("shell.explorer.reveal");
  return { target: { kind: "media", ref: id }, context, note: { kind: "file", id }, tail };
}

/// «Apri con un'altra app» sul file mostrato: la voce dell'app di sistema, o
/// con un'app Craft installata il sottomenu che la mette per prima, come
/// nell'albero (`panels/open-with.ts`). Le voci si chiedono all'host quando
/// il sottomenu si apre.
export function openWithItem(id: string, openExternal: (id: string) => void | Promise<void>, host: OpenWithHost): SurfaceMenuItem {
  const system = (): void => void Promise.resolve(openExternal(id)).catch(() => {});
  const item = { id: "media.open_external", label: t("media.open_external") };
  if (!host.installed()) return { ...item, run: system };
  return {
    ...item,
    load: async () => (await openWithChoices(id, system, host)).map((choice): SurfaceMenuItem => ({
      id: `media.open_with.${choice.id}`,
      label: choice.label,
      ...(choice.note === undefined ? {} : { description: choice.note }),
      ...(choice.disabled ? { enabled: false } : {}),
      run: choice.run,
    })),
  };
}
