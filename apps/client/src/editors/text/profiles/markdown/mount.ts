import type { EmbedContent, RenderedDocument } from "../../../../host/contract";
import { renderEmbed } from "../../../../host/query";
import { errorText } from "../../../../host/errors";
import { onLanguage, t } from "../../../../i18n/strings";
import { highlightMarkdownCode } from "./highlight-code";
import { openLifetime, type Lifetime, type Teardown } from "../../../../ui/lifetime";
import { mountMermaidBlocks, type DiagramLookOverride } from "../../../../ui/mermaid";
import type { DiagramLight } from "../../../../ui/mermaid-styles";
import { mountMathBlocks } from "./math";
import { on } from "../../../../state/store";
import { refreshTaskDues } from "./day-turn";
import { claimQueryBlocks, embedTasksBlocks, fillQueryBlock, markTaskDues } from "./query-block";
import { craftPlaceholder, showEmbeddedCraft } from "../../../craft/figure";
import { hydrateVaultMedia, scenePlaceholder, showEmbeddedDrawing, showRemoteImages, vaultImageSource } from "./media";
import { lazyPart } from "../../../../ui/lazy-part";
import { mediaKindOfId, mimeOfId } from "../../../media/media-types";
import { EMBED_ARRIVAL } from "./reading-anchor";
import { embedHeightKey, rememberEmbedHeight, rememberedEmbedHeight } from "./embed-heights";
import type { MarkdownResources, NativeMarkdownContent } from "../../../../ui/markdown-resources";
import type { FenceEdit } from "./render-types";
import { isMathInfo } from "./render";
import { mountTree, unmountTree } from "../../../../ui/node";
import { notify } from "../../../../ui/notify";
import { attachTooltip } from "../../../../ui/tooltip";
import { Race, type Expected } from "../../../../ui/race";
import { isAllowedLink, sanitizeMarkdownHtml, setSanitizedHtml } from "../../../../ui/sanitize";
import { clipboardSupports, writeClipboardData, writeClipboardText } from "../../../../platform/clipboard";
import { pngOf } from "../../../core/png";
import { showContextMenu, type MenuItem } from "../../../../ui/menu";
import { openWebLink } from "../../../../ui/web-viewer";
import { routeHref } from "./link-syntax";
import { renderedLinkGesture, type WikilinkGesture } from "./link-gesture";

export interface MarkdownMountOptions {
  readonly documentId?: string;
  readonly resources?: MarkdownResources;
  /**
   * The click on a wikilink. `gesture` is the click read with the rule of
   * `open-link.ts` (Alt asks for the peek, any other click is the opening
   * click): the host decides what it means.
   */
  readonly openWikilink?: (page: string, heading?: string, block?: string, gesture?: WikilinkGesture) => void | Promise<void>;
  /** The click on a link to a vault document (`[text](note.md)`), like `openWikilink`. */
  readonly openPath?: (path: string, from?: string, gesture?: WikilinkGesture) => void | Promise<void>;
  /**
   * Opens the document a figure shows (a Craft file, a PDF) with the gesture.
   * Unlike `openWikilink` it never creates a note: a file that is gone is a
   * failure the figure reports. Without it a figure opens nothing (print).
   */
  readonly openFigure?: (doc: string) => void | Promise<void>;
  readonly navigateFragment?: (id: string) => boolean;
  readonly searchTag?: (tag: string) => void;
  /** UTF-16 offset of the task symbol in the current, LF-normalized buffer. */
  readonly toggleTask?: (sourceOffset: number) => void;
  readonly openSource?: (sourceOffset: number) => void;
  /** Rewrites part of a fenced block (a diagram's own style) in the buffer. */
  readonly editFence?: FenceEdit;
  /**
   * Downloads a remote image to the vault and relinks it in the buffer: the
   * explicit gesture that a blocked remote image offers. Without it, the image
   * only says why it is not shown.
   */
  readonly importRemoteImage?: (url: string) => Promise<void>;
  /**
   * The fence infos the vault declares, for HTML from a renderer that does not
   * mark them (the host's): without it a `mermaid` fence stays code.
   */
  readonly declaredFences?: ReadonlySet<string>;
  /** Draws every diagram in one light, whatever the theme (print is paper). */
  readonly diagramAppearance?: DiagramLight;
  /**
   * The look imposed on each diagram of this document, by its position among
   * the document's diagrams (from 0); `null` for a diagram of a transcluded
   * note. The PDF export uses it (`export/vectors.ts`); the note is untouched.
   */
  readonly diagramLook?: (index: number | null) => DiagramLookOverride | null;
  /**
   * What the right click on a rendered vault image can do besides copying:
   * open it in the viewer, open it with another app, show it in the
   * explorer. `imageMenu: false` leaves the right click to whoever hosts the
   * render (the Live has its own image menu).
   */
  readonly imageActions?: {
    open?(id: string): void;
    show?(id: string, where: "app" | "explorer"): void;
  };
  readonly imageMenu?: boolean;
  /**
   * Alla chiusura la resa resta nel contenitore, ferma: si spengono
   * ascoltatori, componenti e lavoro in volo, ma i nodi non si tolgono. Serve
   * a chi mostra l'ultima immagine di una resa che non vive più (la scheda di
   * nota ferma della lavagna). Senza, la chiusura svuota il contenitore.
   */
  readonly keepOnTeardown?: boolean;
  /**
   * La trasclusione viva (E14, `transclusion.ts`): riceve ogni nota riportata
   * al primo livello appena resa nel suo posto, con la vita della resa e
   * `hold`, che rimanda le rese nuove finché chi la tiene non la lascia (una
   * persona sta scrivendo lì dentro). Le note riportate dentro una nota
   * riportata non la ricevono: si scrive un livello solo.
   */
  readonly transclude?: TranscludeSlot;
  /**
   * Le schede affiancate (T42, `live-cards.ts`): riceve ogni embed da solo nel
   * suo paragrafo dentro una colonna di `[!columns]`, appena reso, con la vita
   * della resa. Se lo prende (`true`) al suo posto c'è una scheda viva, e la
   * resa non lo idrata. Le note riportate non la ricevono.
   */
  readonly liveCard?: (slot: HTMLElement, life: Lifetime) => boolean;
  /**
   * I valori di cella nel testo (T53, `cell-value.ts`): riceve ogni embed reso
   * che una scheda non ha preso, con la vita della resa. Se lo prende (`true`)
   * l'embed è il valore della cella che nomina, testo come il resto, e la resa
   * non lo idrata. Le note riportate non la ricevono.
   */
  readonly cellValue?: (slot: HTMLElement, life: Lifetime) => boolean;
}

/// Una nota riportata, come la trasclusione viva la riceve: il documento che
/// la resa ha risolto e il riferimento scritto nella nota.
export interface TranscludedEmbed {
  readonly doc: string;
  readonly page: string;
  readonly heading: string | null;
  readonly block: string | null;
}

/// Rimanda le rese nuove della nota che ospita la trasclusione finché il
/// disposer non è chiamato; una resa rimandata si fa allora.
export type HoldRender = () => () => void;

export type TranscludeSlot = (slot: HTMLElement, embed: TranscludedEmbed, life: Lifetime, hold: HoldRender) => void;

const MAX_EMBED_DEPTH = 5;
const mounts = new WeakMap<HTMLElement, Teardown>();
/// L'involucro che scorre attorno a ogni tabella resa (`skin/document-blocks.css`).
const TABLE_SCROLL = "markdown-table-scroll";


function hydrateAllowedHtml(container: HTMLElement): void {
  for (const block of container.querySelectorAll<HTMLElement>(".block-html-allowed[data-md-raw-html]")) {
    const source = block.dataset.mdRawHtml ?? "";
    block.removeAttribute("data-md-raw-html");
    const fragment = sanitizeMarkdownHtml(source);
    if (fragment.childNodes.length > 0) block.replaceChildren(fragment);
  }
}
/// La regola di `renderCodeNode` applicata all'HTML di un altro renderer: la
/// resa dell'host non conosce le dichiarazioni del vault, quindi un recinto
/// dichiarato si marca qui, e una formula dichiarata diventa formula.
function markDeclaredFences(container: HTMLElement, declared: ReadonlySet<string>): void {
  for (const code of container.querySelectorAll<HTMLElement>("pre > code")) {
    const pre = code.parentElement!;
    if (pre.hasAttribute("data-declared-fence") || pre.closest("[data-ui-slot]")) continue;
    const language = Array.from(code.classList).find((name) => name.startsWith("language-"));
    const info = language?.slice("language-".length).toLowerCase() ?? "";
    if (info === "" || !declared.has(info)) continue;
    const tex = code.textContent ?? "";
    if (isMathInfo(info) && tex.trim() !== "") {
      const formula = document.createElement("div");
      formula.className = "math-block";
      formula.dataset.tex = tex;
      formula.textContent = tex;
      pre.replaceWith(formula);
      continue;
    }
    pre.setAttribute("data-declared-fence", "");
  }
}

function sourceNumber(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

/** Finds source-backed content without counting hidden Markdown markers. */
export function sourceElementAt(container: HTMLElement, offset: number): HTMLElement | null {
  if (!Number.isSafeInteger(offset) || offset < 0) return null;
  let containing: { element: HTMLElement; from: number; to: number } | undefined;
  let next: { element: HTMLElement; from: number } | undefined;
  let previous: { element: HTMLElement; from: number } | undefined;
  for (const element of container.querySelectorAll<HTMLElement>("[data-md-from][data-md-to]")) {
    // Transclusions and provider components have their own coordinate spaces.
    if (element.parentElement?.closest(".embed-loaded") || element.closest("[data-ui-slot]")) continue;
    const from = sourceNumber(element.dataset.mdFrom);
    const to = sourceNumber(element.dataset.mdTo);
    if (from === null || to === null || to < from) continue;
    if (from <= offset && offset < to) {
      if (!containing || to - from < containing.to - containing.from) containing = { element, from, to };
    } else if (from > offset) {
      if (!next || from < next.from) next = { element, from };
    } else if (!previous || from > previous.from) previous = { element, from };
  }
  return (containing ?? next ?? previous)?.element ?? null;
}

function wireContent(container: HTMLElement, options: MarkdownMountOptions, life: Lifetime): void {
  for (const table of container.querySelectorAll<HTMLTableElement>("table")) {
    if (table.closest("[data-ui-slot]")) continue;
    table.tabIndex = 0;
    // La tabella è larga quanto la colonna del testo e non va a capo nelle
    // celle: l'involucro scorre in orizzontale quando il contenuto non ci sta.
    // La tabella resta focalizzabile, così le frecce lo fanno scorrere.
    if (!table.parentElement?.classList.contains(TABLE_SCROLL)) {
      const scroll = document.createElement("div");
      scroll.className = TABLE_SCROLL;
      table.replaceWith(scroll);
      scroll.append(table);
    }
  }
  const codeLabels: { pre: HTMLElement; button: HTMLButtonElement | null }[] = [];
  for (const pre of container.querySelectorAll<HTMLElement>("pre")) {
    if (pre.closest("[data-ui-slot]")) continue;
    pre.tabIndex = 0;
    pre.setAttribute("role", "document");
    pre.dataset.i18nLabel = "preview.code_block";
    const code = pre.querySelector("code");
    let button: HTMLButtonElement | null = null;
    if (code) {
      const text = code.textContent ?? "";
      button = document.createElement("button");
      button.type = "button";
      button.className = "markdown-code-copy";
      pre.append(button);
      life.listen(button, "click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void writeClipboardText(text).then(
          () => { if (!life.closed) notify(t("preview.code_copied")); },
          (error: unknown) => {
            if (!life.closed) notify(t("preview.copy_failed", { reason: errorText(error) }), "guasto");
          },
        );
      });
    }
    codeLabels.push({ pre, button });
  }
  const tasks = Array.from(container.querySelectorAll<HTMLInputElement>(
    'input[type="checkbox"][data-md-task]:not([data-ui-slot] input)',
  ));
  for (const task of tasks) {
    const offset = sourceNumber(task.dataset.mdTask);
    const symbol = task.parentElement?.dataset.task;
    task.indeterminate = !!symbol && symbol !== "x" && symbol !== "X";
    task.disabled = !options.toggleTask || offset === null;
    if (!task.disabled && offset !== null) {
      life.listen(task, "mousedown", (event) => { event.preventDefault(); });
      life.listen(task, "click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const currentOffset = sourceNumber(task.dataset.mdTask);
        if (currentOffset !== null) options.toggleTask?.(currentOffset);
      });
    }
  }
  const labels = () => {
    for (const { pre, button } of codeLabels) {
      pre.setAttribute("aria-label", t("preview.code_block"));
      if (button) button.textContent = t("preview.copy_code");
    }
    for (const task of tasks) {
      const key = task.checked ? "editor.task.completed" : "editor.task.pending";
      task.dataset.i18nLabel = key;
      task.setAttribute("aria-label", t(key));
    }
  };
  labels();
  if (codeLabels.length || tasks.length) life.add(onLanguage(labels));

  for (const tag of container.querySelectorAll<HTMLElement>(".tag[data-tag]")) {
    if (tag.closest("[data-ui-slot]") || !options.searchTag) continue;
    tag.tabIndex = 0;
    tag.setAttribute("role", "link");
    life.listen(tag, "keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      tag.click();
    });
  }
  // La lightbox arriva con un `import()`: il puntatore su un'immagine del
  // vault la chiede, prima del clic.
  life.listen(container, "pointerover", (event) => {
    if (!lightbox.current() && event.target instanceof Element && event.target.closest("img[data-vault-id]")) {
      void lightbox.load().catch(() => {});
    }
  });
  life.listen(container, "click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest("[data-ui-slot]")) return;
    const tag = target.closest<HTMLElement>(".tag[data-tag]");
    if (tag && options.searchTag) {
      event.preventDefault();
      options.searchTag(tag.dataset.tag ?? "");
      return;
    }
    const link = target.closest<HTMLAnchorElement>("a");
    // Un'immagine del vault fuori da un link si apre a tutta finestra.
    const picture = link ? null : target.closest<HTMLImageElement>("img[data-vault-id]");
    if (picture) {
      event.preventDefault();
      const id = picture.dataset.vaultId!;
      const label = picture.alt || id;
      lightbox.run(({ openLightbox }) => openLightbox({
        source: vaultImageSource(id),
        label,
        caption: id,
        backdrop: "checker",
        vector: mimeOfId(id) === "image/svg+xml",
      }), () => !life.closed);
      return;
    }
    if (!link) return;
    const gesture = renderedLinkGesture(event);
    const openPath = (path: string): void => {
      if (options.openPath) void Promise.resolve().then(() => options.openPath?.(path, options.documentId, gesture)).catch((error: unknown) => {
        if (life.closed) return;
        link.classList.add("unresolved");
        notify(t("preview.open_failed", { page: path, reason: errorText(error) }), "guasto");
      });
    };
    if (link.classList.contains("internal-path")) {
      event.preventDefault();
      openPath(link.dataset.path ?? "");
      return;
    }
    if (link.classList.contains("wikilink") && options.openWikilink) {
      event.preventDefault();
      const page = link.dataset.wikilinkPage ?? "";
      void Promise.resolve().then(() => options.openWikilink?.(page, link.dataset.wikilinkHeading, link.dataset.wikilinkBlock, gesture))
        .catch((error: unknown) => {
          if (life.closed) return;
          link.classList.add("unresolved");
          notify(t("preview.open_failed", { page, reason: errorText(error) }), "guasto");
        });
      return;
    }
    const href = link.getAttribute("href");
    if (!href || !isAllowedLink(href)) {
      event.preventDefault();
      return;
    }
    if (href.startsWith("#")) {
      event.preventDefault();
      if (link.dataset.mdAnchor && options.navigateFragment?.(link.dataset.mdAnchor)) return;
      const scope = container.closest<HTMLElement>(".embed-loaded, .pane-preview, .cm-editor") ?? container;
      const embeddedScope = scope.closest(".embed-loaded");
      const destination = Array.from(scope.querySelectorAll<HTMLElement>("[id]"))
        .find((element) => element.id === href.slice(1)
          && element.closest(".embed-loaded") === embeddedScope);
      if (destination) {
        event.preventDefault();
        destination.scrollIntoView({ block: "start" });
      }
      return;
    }
    // Nessun link naviga la webview: la shell è una pagina sola, e seguirne uno
    // la scaricherebbe con i buffer, le bozze in volo e la storia di ogni
    // riquadro. Un indirizzo web va al visore o al browser (lo decide il
    // visore, con l'Alt per forzarlo), un altro schema al sistema, uno
    // relativo è un documento del vault.
    event.preventDefault();
    const route = routeHref(href);
    if (route.kind === "web") openWebLink(href, event.altKey);
    else if (route.kind === "path") openPath(route.path);
    else window.open(href, "_blank", "noopener,noreferrer");
  });
}

function enhanceContent(
  container: HTMLElement,
  parts: RenderedDocument["parts"],
  options: MarkdownMountOptions,
  life: Lifetime,
): void {
  if (parts.length) {
    const slots = new Map(Array.from(container.querySelectorAll<HTMLElement>("[data-ui-slot]"),
      (element) => [element.dataset.uiSlot, element] as const));
    for (const part of parts) {
      const slot = slots.get(String(part.slot));
      if (!slot) continue;
      slot.dataset.kind = part.kind;
      mountTree(slot, part.node, async () => {}, { container: options.documentId ?? null });
      life.add(() => unmountTree(slot));
    }
  }
  life.add(mountMermaidBlocks(container, {
    revealSource: options.openSource,
    editFence: options.editFence,
    appearance: options.diagramAppearance,
    look: options.diagramLook && ((index) => options.diagramLook?.(index) ?? null),
  }));
  life.add(mountMathBlocks(container));
  markTaskDues(container);
  life.add(on("today", () => refreshTaskDues(container)));
  wireContent(container, options, life);
  wireFootnotePreviews(container, life);
  if (options.imageMenu !== false) wireImageMenu(container, life, options.imageActions);
  showRemoteImages(container, life, options.importRemoteImage);
  life.add(highlightMarkdownCode(container));
}

/// Il richiamo di una nota a piè di pagina mostra la nota al passaggio e al
/// fuoco, senza scorrere fino in fondo. Un incorporamento ha le sue note: il
/// richiamo cerca soltanto fra quelle del suo stesso documento.
function wireFootnotePreviews(container: HTMLElement, life: Lifetime): void {
  const notes = Array.from(container.querySelectorAll<HTMLElement>(".block-footnote-definition[id]"));
  if (notes.length === 0) return;
  for (const ref of container.querySelectorAll<HTMLAnchorElement>("a.footnote-ref")) {
    const id = ref.getAttribute("href")?.slice(1);
    const scope = ref.closest(".embed-loaded");
    const note = notes.find((each) => each.id === id && each.closest(".embed-loaded") === scope);
    const text = note ? footnoteText(note) : "";
    if (text) life.add(attachTooltip(ref, text));
  }
}

/// Il tasto destro su un'immagine resa: aprirla, copiarla negli appunti come
/// PNG, copiarne il link, e per un'immagine del vault passarla al sistema. Un
/// incorporamento dentro l'altro risponde per primo, e il menu esterno non si
/// apre sopra il suo.
function wireImageMenu(container: HTMLElement, life: Lifetime, actions: MarkdownMountOptions["imageActions"]): void {
  life.listen(container, "contextmenu", (event) => {
    if (event.defaultPrevented) return;
    const target = event.target instanceof Element ? event.target : null;
    const picture = target?.closest<HTMLImageElement>("img");
    if (!picture || !container.contains(picture) || picture.closest("[data-ui-slot]")) return;
    event.preventDefault();
    const id = picture.dataset.vaultId;
    const copyable = clipboardSupports("image/png") && Boolean(picture.currentSrc || picture.src);
    const name = id ? id.slice(id.lastIndexOf("/") + 1) : picture.alt || undefined;
    const items: MenuItem[] = [
      ...(id && actions?.open ? [{ label: t("editor_menu.image.open"), run: () => actions.open!(id) }] : []),
      ...(copyable ? [{
        label: t("editor_menu.image.copy"),
        run: () => {
          // La promessa dei byte entra subito negli appunti, dentro il gesto:
          // alcuni motori non lasciano scrivere dopo.
          const png = pngOf(picture);
          png.catch(() => undefined);
          void writeClipboardData({ "image/png": png }).then(
            () => notify(t("preview.image.copied"), "info"),
            () => notify(t("preview.image.copy_failed"), "guasto"),
          );
        },
      }] : []),
      ...(id ? [{
        label: t("tabmenu.copy_path"),
        run: () => {
          void writeClipboardText(id).then(
            () => notify(t("tabmenu.path_copied", { path: id }), "info"),
            () => notify(t("tabmenu.copy_failed"), "guasto"),
          );
        },
      }] : []),
      ...(id && actions?.show ? [
        { label: t("editor_menu.open_outside"), separator: true, run: () => actions.show!(id, "app") },
        { label: t("editor_menu.reveal"), run: () => actions.show!(id, "explorer") },
      ] : []),
    ];
    if (items.length === 0) return;
    showContextMenu(event, items, { header: { icon: "fmt-image", kind: t("editor_menu.head.image"), ...(name ? { name } : {}) } });
  });
}

/// Il testo di una nota come si legge: senza il numero davanti e senza i
/// ritorni ai richiami.
export function footnoteText(note: HTMLElement): string {
  const copy = note.cloneNode(true) as HTMLElement;
  for (const back of copy.querySelectorAll(".footnote-backref")) back.remove();
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim().replace(/^\d+\.\s*/, "");
}

function mountContent(
  container: HTMLElement,
  rendered: RenderedDocument,
  options: MarkdownMountOptions,
  life: Lifetime,
): void {
  setSanitizedHtml(container, rendered.html);
  hydrateAllowedHtml(container);
  if (options.declaredFences) markDeclaredFences(container, options.declaredFences);
  enhanceContent(container, rendered.parts, options, life);
}

/** A host render (the print projection) mounted like Reading. */
export interface RenderedDocumentMount {
  /** Settles when embeds and vault media are hydrated, or never will be. */
  readonly ready: Promise<void>;
  dispose(): void;
}

/// Monta una resa dell'host come la Lettura: le parti dei renderer, i
/// diagrammi, le formule, le note trascluse e i media del vault, ognuno col
/// suo lease. Niente di interattivo: chi la usa (la stampa) non ha un buffer
/// in cui scrivere.
/// L'immagine a tutta finestra (`ui/lightbox.ts`): arriva con un `import()`
/// al primo passaggio del puntatore su un'immagine, fuori dal ponte dei
/// documenti.
const lightbox = lazyPart(() => import("../../../../ui/lightbox"));

export function mountRenderedDocument(
  container: HTMLElement,
  rendered: RenderedDocument,
  options: Pick<MarkdownMountOptions, "documentId" | "declaredFences" | "diagramAppearance" | "diagramLook" | "resources">,
): RenderedDocumentMount {
  const life = openLifetime();
  const race = new Race();
  const mountOptions: MarkdownMountOptions = { ...options };
  mountContent(container, rendered, mountOptions, life);
  const documentId = options.documentId;
  const ready = documentId
    ? race.last((expected) => Promise.all([
      hydrateEmbeds(container, new Set([JSON.stringify([documentId, null, null])]), new Map(), expected, mountOptions, life, null),
      hydrateVaultMedia(container, documentId, expected, life),
    ])).then(() => undefined, () => undefined)
    : Promise.resolve();
  return {
    ready,
    dispose: () => {
      race.cancel();
      life.close();
      container.replaceChildren();
    },
  };
}

async function hydrateEmbeds(
  container: HTMLElement,
  chain: ReadonlySet<string>,
  memo: Map<string, Promise<EmbedContent>>,
  expected: Expected,
  options: MarkdownMountOptions,
  life: Lifetime,
  hold: HoldRender | null,
): Promise<void> {
  await expected(Promise.all(Array.from(container.querySelectorAll<HTMLElement>(".embed[data-embed-page]")).map(async (slot) => {
    const page = slot.dataset.embedPage || options.documentId;
    if (!page) return;
    // Il valore di una cella (T53) non si trasclude: lo tiene `cellValue`.
    if (slot.dataset.cellValue) return;
    // Un media non è una nota da trascludere: lo idrata `hydrateVaultMedia`.
    if (slot.dataset.embedPage && mediaKindOfId(slot.dataset.embedPage) !== "other") return;
    if (chain.size > MAX_EMBED_DEPTH) {
      slot.classList.add("embed-too-deep");
      slot.dataset.embedNote = t("markdown.embed_too_deep");
      return;
    }
    const heading = slot.dataset.embedHeading ?? null;
    const block = slot.dataset.embedBlock ?? null;
    const key = JSON.stringify([page, heading, block]);
    // Il posto tiene l'altezza che la nota riportata aveva l'ultima volta a
    // questa larghezza (UX-019), finché il contenuto non arriva. Scrittura e
    // Lettura la vestono in modo diverso: ognuna ricorda la sua.
    const place = slot.closest(".cm-content") ? "scrittura" : "lettura";
    const reserve = embedHeightKey(place, options.documentId, page, heading, block, slot.getBoundingClientRect().width);
    const reserved = rememberedEmbedHeight(reserve);
    slot.dataset.embedPending = "";
    if (reserved !== null) slot.style.setProperty("--embed-reserve", `${reserved}px`);
    let requested = memo.get(key);
    if (!requested) {
      requested = options.resources
        ? options.resources.embed(page, heading, block)
        : renderEmbed(page, heading, block);
      memo.set(key, requested);
    }
    let content: EmbedContent | null;
    try {
      content = await expected(requested.catch(() => null));
      // Il posto sta per prendere la sua altezza: Scrittura e Lettura tengono
      // fermo il punto di lettura (UX-019, `reading-anchor.ts`).
      slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    } finally {
      delete slot.dataset.embedPending;
      slot.style.removeProperty("--embed-reserve");
    }
    if (!content) {
      slot.classList.add("unresolved");
      // Un blocco sincronizzato il cui blocco non c'è più (T30): lo dice al
      // posto del link scritto, che resta nella didascalia.
      if (block) {
        slot.classList.add("embed-missing");
        slot.textContent = t("markdown.embed_block_missing");
      }
      return;
    }
    const identity = JSON.stringify([content.doc_id, heading, block]);
    if (chain.has(identity)) {
      slot.classList.add("embed-cycle");
      slot.dataset.embedNote = t("markdown.embed_cycle");
      return;
    }
    // Un disegno nominato senza estensione (`![[disegno]]`) torna come il
    // segnaposto del suo formato: vale la specie del media, come per
    // `![[disegno.svg]]` che non passa nemmeno di qui.
    const drawing = mediaKindOfId(content.doc_id) === "image" ? scenePlaceholder(content.html) : null;
    if (drawing?.doc === content.doc_id) {
      await expected(showEmbeddedDrawing(container, slot, drawing, expected, life));
      return;
    }
    // Un file Craft (`![[logo.vectorcraft]]`) torna come il segnaposto del
    // suo formato: diventa la sua anteprima, e un clic lo apre nella sua
    // scheda. L'app non parte mai da una nota.
    const craft = craftPlaceholder(content.html);
    if (craft && craft.doc === content.doc_id) {
      const open = opener(options, life);
      await expected(showEmbeddedCraft(container, slot, craft, life, open ? { open } : {}));
      return;
    }
    // Embedded offsets never mutate the containing note.
    const embeddedOptions: MarkdownMountOptions = {
      ...options,
      documentId: content.doc_id,
      toggleTask: undefined,
      openSource: undefined,
      editFence: undefined,
      importRemoteImage: undefined,
      navigateFragment: undefined,
      // Si scrive un livello solo: una nota riportata dentro questa resta da leggere.
      transclude: undefined,
      liveCard: undefined,
      cellValue: undefined,
      // A diagram of the transcluded note is not one of this note's blocks.
      diagramLook: options.diagramLook && (() => options.diagramLook?.(null) ?? null),
      openWikilink: (page, heading, block, gesture) => options.openWikilink?.(page || content.doc_id, heading, block, gesture),
      openPath: (path, from = content.doc_id, gesture) => options.openPath?.(path, from, gesture),
    };
    mountContent(slot, content, embeddedOptions, life);
    slot.classList.add("embed-loaded");
    // La scheda di un link (`link-card.ts`) risolve i percorsi da questa nota.
    slot.dataset.linksFrom = content.doc_id;
    if (options.transclude && hold) {
      try {
        options.transclude(slot, { doc: content.doc_id, page, heading, block }, life, hold);
      } catch (error) {
        console.error(error);
      }
    }
    container.dispatchEvent(new Event("markdown-resize", { bubbles: true }));
    await expected(Promise.all([
      hydrateEmbeds(slot, new Set([...chain, identity]), memo, expected, embeddedOptions, life, null),
      hydrateVaultMedia(slot, content.doc_id, expected, life, undefined, opener(embeddedOptions, life)),
    ]));
    if (!life.closed) rememberEmbedHeight(reserve, slot.getBoundingClientRect().height);
  })));
}

/// Apre la scheda di un documento dal clic su una figura (un file Craft, un
/// PDF), e dice da sé se non ci riesce; `undefined` dove la nota non apre
/// niente (la stampa). Non passa da `openWikilink`: un bersaglio che non
/// risolve là crea una nota, e un clic su una figura non scrive nel vault.
function opener(options: MarkdownMountOptions, life: Lifetime): ((doc: string) => Promise<void>) | undefined {
  const openFigure = options.openFigure;
  if (!openFigure) return undefined;
  return (doc) => Promise.resolve().then(() => openFigure(doc)).catch((error: unknown) => {
    if (!life.closed) notify(t("preview.open_failed", { page: doc, reason: errorText(error) }), "guasto");
  });
}

/** Shared Live/Reading mount: sanitization precedes every component and fetch. */
export function mountMarkdown(
  container: HTMLElement,
  html: string,
  options: MarkdownMountOptions = {},
): Teardown {
  mounts.get(container)?.();
  const life = openLifetime();
  let contentLife: Lifetime | undefined;
  let contentRace: Race | undefined;
  let firstFrom: number | null = null;
  let nativeUses: NativeMarkdownContent[] = [];
  let hasEmbeds = false;
  /// Le trasclusioni in cui si scrive tengono ferma la resa di adesso: una
  /// resa nuova le smonterebbe sotto le dita. Quella rimandata si fa quando
  /// l'ultima lascia.
  let gate = { holds: 0, stale: false };
  const dispose = () => {
    contentRace?.cancel();
    contentLife?.close();
    life.close();
    if (mounts.get(container) === dispose) {
      mounts.delete(container);
      if (!options.keepOnTeardown) container.replaceChildren();
    }
  };
  mounts.set(container, dispose);

  function render(): void {
    const currentFrom = sourceNumber(container.querySelector<HTMLElement>("[data-md-from]")?.dataset.mdFrom);
    const delta = firstFrom !== null && currentFrom !== null ? currentFrom - firstFrom : 0;
    contentRace?.cancel();
    contentLife?.close();
    const mountedLife = contentLife = openLifetime();
    const mountedRace = contentRace = new Race();
    const mountedGate = gate = { holds: 0, stale: false };
    const hold: HoldRender = () => {
      if (mountedLife.closed) return () => {};
      mountedGate.holds += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        mountedGate.holds -= 1;
        if (mountedGate.holds > 0 || !mountedGate.stale) return;
        mountedGate.stale = false;
        // Fuori dal disposer che lascia: chi lascia può farlo mentre smonta.
        queueMicrotask(() => {
          if (!life.closed && !mountedLife.closed && gate === mountedGate && mountedGate.holds === 0) render();
        });
      };
    };
    // Chi ospita la resa ci mette in cima cose sue (la testata della Lettura,
    // `data-md-pinned`): una resa rifatta da sé le rimette dov'erano, con i
    // loro ascoltatori. Non sono della resa, e i passi qui sotto non le vedono.
    const pinned = [...container.querySelectorAll<HTMLElement>(":scope > [data-md-pinned]")];
    setSanitizedHtml(container, html);
    hydrateAllowedHtml(container);
    if (firstFrom === null) {
      firstFrom = sourceNumber(container.querySelector<HTMLElement>("[data-md-from]")?.dataset.mdFrom);
    }
    if (delta) {
      for (const element of container.querySelectorAll<HTMLElement>("[data-md-from], [data-md-to], [data-md-task]")) {
        for (const key of ["mdFrom", "mdTo", "mdTask"] as const) {
          const value = sourceNumber(element.dataset[key]);
          if (value !== null) element.dataset[key] = String(value + delta);
        }
      }
    }
    nativeUses = [];
    const parts: RenderedDocument["parts"] = [];
    if (options.resources) {
      for (const element of container.querySelectorAll<HTMLElement>("[data-md-from][data-md-to]")) {
        if (!container.contains(element)) continue;
        const from = sourceNumber(element.dataset.mdFrom);
        const to = sourceNumber(element.dataset.mdTo);
        if (from === null || to === null) continue;
        const rendered = options.resources.match(from, to);
        if (!rendered) continue;
        const replacement = document.createElement("div");
        replacement.appendChild(rendered.createFragment());
        replacement.dataset.mdFrom = String(from);
        replacement.dataset.mdTo = String(to);
        if (element.id) replacement.id = element.id;
        element.replaceWith(replacement);
        nativeUses.push(rendered);
        for (const part of rendered.parts) parts.push(part);
      }
    }
    const queries = claimQueryBlocks(container);
    embedTasksBlocks(container, mountedLife);
    enhanceContent(container, parts, options, mountedLife);
    if (options.liveCard) {
      for (const slot of container.querySelectorAll<HTMLElement>(".fub-column > p > .embed[data-embed-page]")) {
        try {
          options.liveCard(slot, mountedLife);
        } catch (error) {
          console.error(error);
        }
      }
    }
    if (options.cellValue) {
      for (const slot of container.querySelectorAll<HTMLElement>(".embed[data-embed-page]")) {
        try {
          options.cellValue(slot, mountedLife);
        } catch (error) {
          console.error(error);
        }
      }
    }
    hasEmbeds = !!container.querySelector(".embed[data-embed-page]:not([data-cell-value])");
    const hasImages = !!container.querySelector("img[data-vault-src]");
    const documentId = options.documentId;
    if (queries.length > 0 || (documentId && (hasEmbeds || hasImages))) {
      void mountedRace.last((expected) => Promise.all([
        ...(documentId && (hasEmbeds || hasImages)
          ? [
            hydrateEmbeds(container, new Set([JSON.stringify([documentId, null, null])]), new Map(), expected, options, mountedLife, hold),
            hydrateVaultMedia(container, documentId, expected, mountedLife, undefined, opener(options, mountedLife)),
          ]
          : []),
        ...queries.map(({ block, query }) => fillQueryBlock(block, query, expected, mountedLife, documentId)),
      ])).catch((error: unknown) => {
        if (!mountedLife.closed) notify(t("preview.embed_failed", { reason: errorText(error) }), "guasto");
      });
    }
    container.prepend(...pinned);
    container.dispatchEvent(new Event("markdown-resize", { bubbles: true }));
  }

  render();
  if (options.resources) {
    life.add(options.resources.subscribe((change) => {
      if (life.closed) return;
      const projected: NativeMarkdownContent[] = [];
      for (const element of container.querySelectorAll<HTMLElement>("[data-md-from][data-md-to]")) {
        if (element.parentElement?.closest(".embed-loaded") || element.closest("[data-ui-slot]")) continue;
        const from = sourceNumber(element.dataset.mdFrom);
        const to = sourceNumber(element.dataset.mdTo);
        if (from === null || to === null) continue;
        const rendered = options.resources!.match(from, to);
        if (rendered) projected.push(rendered);
      }
      const same = projected.length === nativeUses.length
        && projected.every((rendered, index) => rendered === nativeUses[index]);
      if (!same || (change === "embeds" && hasEmbeds)) {
        if (gate.holds > 0) gate.stale = true;
        else render();
      }
    }));
  }
  return dispose;
}
