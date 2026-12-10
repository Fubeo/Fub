// La superficie ricca: la famiglia dei documenti di videoscrittura (Word oggi;
// ODT e RTF con i loro codec e la stessa superficie).
//
// Questo modulo resta piccolo e si carica con la shell; il motore, con
// ProseMirror, si carica quando la prima superficie si monta. Fino ad allora
// la superficie tiene il buffer com'è arrivato, le sue azioni sono note ma
// spente, e niente si perde: un caricamento fallito lo dice e lascia il
// documento intatto.
//
// La superficie mostra perché un documento non si scrive (revisioni
// tracciate, protezione, un documento che non tornerebbe identico): il motivo
// lo misura il core all'apertura, e qui diventa una frase.
import type { EditorSurface, PaperFit, SurfaceMountContext, SurfaceMode, SurfaceStandingState, SurfaceStatusItem } from "../core/registry";
import { ACTION_UNAVAILABLE, type EditorActionState, type SurfaceEditorActions } from "../core/editor-actions";
import type { EditorChange } from "../core/text-operation";
import type { ProofPorts } from "../core/proof-ports";
import { onLanguage, t, type Key } from "../../i18n/strings";
import type { RichEngine } from "./engine";
import type { RichRibbon } from "./ribbon";
import type { RichSide } from "./side";
import { menuBelow, type SurfaceMenu, type SurfaceMenuEntry, type SurfaceMenuItem, type SurfaceMiniBar } from "../core/editor-menu";
import { clipboardSupports, readClipboard, writeClipboardData, writeClipboardText } from "../../platform/clipboard";
import { iconEl } from "../../ui/icons";
import { closeContextMenu } from "../../ui/menu";
import { focusZone } from "../../ui/a11y";
import type { DrawingImagePort } from "../canvas/surface";
import { relativeRef } from "../../rules/mirrored";
import { RICH_FAMILY, RICH_FORMATS, RICH_OWNER, RICH_PROFILE } from "../core/component-surfaces";
import { adaptedPaper, shownLook, type Look } from "../../theme/content-look";
import type { Paper } from "../../theme/adapt";

// Proprietario, famiglia, profilo e formati stanno nel modulo leggero dei
// descrittori, che la shell legge all'avvio senza caricare i documenti.
export { RICH_FAMILY, RICH_FORMATS, RICH_OWNER, RICH_PROFILE };
/// Le modalità del documento, come in Word: Pagina (il foglio del file),
/// Scrittura (la colonna della nota, vestita dal tema) e Lettura (la carta,
/// senza barra e senza cursore). Pagina conserva l'id di quando era l'unica.
export const RICH_PAGE_MODE = "document";
export const RICH_WRITING_MODE = "writing";
export const RICH_READING_MODE = "reading";
/// Pagina e Lettura mostrano il file sulla sua carta, o adattato a quella del
/// tema; Scrittura è del tema, e del file tiene struttura ed enfasi. Figure
/// e frasi sono quelle del simulatore (`sheet.js` 199); la barra del
/// documento tiene le sue (`rc-mode-*`).
export const RICH_MODES: readonly SurfaceMode[] = [
  { id: "document", label: () => t("mode.page"), description: () => t("rich.mode.page.desc"), presentation: "surface", contextMode: "live_preview", looks: ["file", "adattato"], icon: "page" },
  { id: "writing", label: () => t("mode.writing"), description: () => t("rich.mode.writing.desc"), presentation: "surface", contextMode: "live_preview", looks: ["tema"], icon: "pencil" },
  { id: "reading", label: () => t("mode.reading"), description: () => t("rich.mode.reading.desc"), presentation: "surface", contextMode: "reading", looks: ["file", "adattato"], icon: "owl", toggle: false },
];
/// Sotto questa larghezza (px) la vista è stretta: la carta le sta dentro, e
/// il pannello del documento è un foglio che sale dal basso.
export const NARROW_PX = 600;

/// I formati che scrivono commenti nuovi e registrano le modifiche: il codec
/// ODT non li scrive ancora.
export const RICH_REVIEW_FORMATS: ReadonlySet<string> = new Set(["docx"]);

/// Gli id delle azioni che la superficie esegue, noti prima che il motore
/// arrivi: la barra disegna i pulsanti subito, spenti finché non scrive.
export const RICH_ACTION_IDS: ReadonlySet<string> = new Set([
  "text.undo",
  "text.redo",
  "markdown.paragraph",
  "markdown.heading.1",
  "markdown.heading.2",
  "markdown.heading.3",
  "markdown.heading.4",
  "markdown.heading.5",
  "markdown.heading.6",
  "markdown.bold",
  "markdown.italic",
  "markdown.strikethrough",
  "markdown.highlight",
  "rich.underline",
  "rich.superscript",
  "rich.subscript",
  "rich.caps",
  "rich.small_caps",
  "rich.font.grow",
  "rich.font.shrink",
  "markdown.clear",
  "markdown.list.bullet",
  "markdown.list.ordered",
  "markdown.list.indent",
  "markdown.list.dedent",
  "markdown.quote",
  "rich.align.left",
  "rich.align.center",
  "rich.align.right",
  "rich.align.justify",
  "rich.indent.increase",
  "rich.indent.decrease",
  "rich.line.1",
  "rich.line.1.15",
  "rich.line.1.5",
  "rich.line.2",
  "rich.line.2.5",
  "rich.line.3",
  "rich.break.page",
  "rich.break.column",
  "rich.link",
  "rich.link.remove",
  "rich.find",
  "rich.rev.previous",
  "rich.rev.next",
  "rich.rev.accept",
  "rich.rev.reject",
  "rich.rev.accept_all",
  "rich.rev.reject_all",
  "rich.comment",
  "markdown.table.row.before",
  "markdown.table.row.after",
  "markdown.table.row.up",
  "markdown.table.row.down",
  "markdown.table.row.delete",
  "markdown.table",
  "markdown.table.column.before",
  "markdown.table.column.after",
  "markdown.table.column.left",
  "markdown.table.column.right",
  "markdown.table.column.delete",
  "rich.table.merge",
  "rich.table.split",
]);

export const RICH_CHORDS: Readonly<Record<string, string>> = {
  "text.undo": "Mod-z",
  "text.redo": "Mod-Shift-z",
  "markdown.bold": "Mod-b",
  "markdown.italic": "Mod-i",
  "markdown.strikethrough": "Mod-Shift-x",
  "rich.underline": "Mod-u",
  "rich.superscript": "Mod-Shift-=",
  "rich.subscript": "Mod-=",
  "rich.caps": "Mod-Shift-a",
  "rich.small_caps": "Mod-Shift-k",
  "rich.font.grow": "Mod-]",
  "rich.font.shrink": "Mod-[",
  "markdown.list.bullet": "Mod-Shift-8",
  "markdown.list.ordered": "Mod-Shift-7",
  "markdown.list.indent": "Tab",
  "markdown.list.dedent": "Shift-Tab",
  "rich.align.left": "Mod-l",
  // Come in Word e nel simulatore (`docx-cmd.js`): in un documento `Mod-e`
  // centra, e Lettura non si raggiunge con `Mod-e` (`toggle: false`).
  "rich.align.center": "Mod-e",
  "rich.align.right": "Mod-r",
  "rich.align.justify": "Mod-j",
  "rich.indent.increase": "Mod-m",
  "rich.indent.decrease": "Mod-Shift-m",
  "rich.line.1": "Mod-1",
  "rich.line.1.5": "Mod-5",
  "rich.line.2": "Mod-2",
  "rich.break.page": "Mod-Enter",
  "rich.break.column": "Mod-Shift-Enter",
  "rich.link": "Mod-k",
  "rich.find": "Mod-h",
  "rich.comment": "Mod-Alt-m",
  "markdown.table.row.before": "Mod-Alt-Shift-ArrowUp",
  "markdown.table.row.after": "Mod-Alt-Shift-ArrowDown",
  "markdown.table.row.up": "Mod-Alt-ArrowUp",
  "markdown.table.row.down": "Mod-Alt-ArrowDown",
  "markdown.table.row.delete": "Mod-Alt-Backspace",
  "markdown.table.column.before": "Mod-Alt-Shift-ArrowLeft",
  "markdown.table.column.after": "Mod-Alt-Shift-ArrowRight",
  "markdown.table.column.left": "Mod-Alt-ArrowLeft",
  "markdown.table.column.right": "Mod-Alt-ArrowRight",
  "markdown.table.column.delete": "Mod-Alt-Shift-Backspace",
};

/// Dopo quanto silenzio (ms) un altro tentativo in un blocco chiuso torna a
/// dirlo.
export const CLOSED_QUIET_MS = 4000;

/// L'immagine più pesante che un documento accoglie, come il codec.
export const RICH_IMAGE_LIMIT = 16 * 1024 * 1024;

export interface RichSurfaceCallbacks {
  readonly onChange: (paneId: string, change: EditorChange) => void;
  readonly onSelectionChange: (paneId: string) => void;
  readonly proof?: { readonly ports: ProofPorts; readonly notify?: (message: string) => void };
  /// Le immagini del vault, per inserirne una nel documento.
  readonly images?: DrawingImagePort;
  /// Un comando della shell che la barra offre (lo zoom): come darlo, o
  /// `null` se la shell non lo dà.
  readonly shellCommand?: (id: string) => (() => void) | null;
  /// Chiede alla shell un'altra modalità, o un altro aspetto della carta: la
  /// scelta la ricorda il riquadro, e torna con `setMode` e con la classe
  /// `look-*` del contenitore.
  readonly requestMode?: (mode: string) => void;
  readonly requestLook?: (look: Look) => void;
  /// Per i test: il modulo del motore. Di solito è `import("./engine")`.
  readonly loadEngine?: () => Promise<typeof import("./engine")>;
}

export function mountRichSurface(profile: string, context: SurfaceMountContext, callbacks: RichSurfaceCallbacks): EditorSurface {
  if (profile !== RICH_PROFILE) throw new Error(`rich surface profile ${profile} is not registered`);
  const parent = context.parent;
  /// Il percorso del documento: cambia con una rinomina (`followRename`), che
  /// non rimonta la pagina.
  let documentId = context.documentId;
  parent.replaceChildren();
  const root = document.createElement("div");
  root.className = "rich-surface";
  /// Dentro una scheda (`SurfaceMountContext.compact`, T44) il documento è
  /// una colonna: in Scrittura, senza la carta, senza la barra multifunzione
  /// e senza il pulsante del pannello. Si scrive lo stesso testo con le
  /// stesse azioni; stili e impaginazione restano del file.
  const compact = context.compact === true;
  if (compact) root.dataset.compact = "true";
  const notice = document.createElement("p");
  notice.className = "rich-notice";
  notice.setAttribute("role", "status");
  notice.hidden = true;
  const page = document.createElement("div");
  page.className = "rich-page";
  page.setAttribute("aria-busy", "true");
  // Raggiungibile col fuoco già mentre il motore arriva, come il segnaposto
  // delle superfici spaziali (`spatial/lazy.ts`): un clic sul foglio lo
  // prende, e il testo lo eredita col motore. Senza, il clic lasciava il
  // fuoco al riquadro e le battute dopo l'arrivo si perdevano (IMP-723).
  page.tabIndex = -1;
  root.append(notice, page);
  parent.append(root);

  let engine: RichEngine | null = null;
  // Il fuoco chiesto prima che il motore arrivasse (una scheda che si attiva
  // col primo clic): lo prende appena c'è, se il fuoco sta ancora dove stava
  // allora. Esc o un clic altrove nel frattempo lo hanno spostato: resta lì.
  let focusAsked: { readonly holder: Element | null } | null = null;
  // La barra multifunzione arriva col motore; la mini-barra è la sua.
  let ribbon: RichRibbon | null = null;
  // Il pannello del documento arriva anche lui col motore.
  let side: RichSide | null = null;
  let statusOf: (() => readonly SurfaceStatusItem[]) | null = null;
  let standingOf: (() => SurfaceStandingState | null) | null = null;
  const reveals = new Set<(viewId: string) => void>();
  let pending: string | null = null;
  let readOnly = false;
  let mode = compact ? RICH_WRITING_MODE : RICH_PAGE_MODE;
  /// In Lettura il documento non si scrive, qualunque cosa dica il file.
  const locked = () => readOnly || mode === RICH_READING_MODE;
  let closed = false;
  let stopEngine: (() => void) | null = null;
  let stopMargin: () => void = () => {};
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  let opener: HTMLButtonElement | null = null;
  function countComments(): void {
    if (!opener || !side) return;
    const count = String(side.comments());
    const shown = opener.lastElementChild!;
    if (shown.textContent === count) return;
    shown.textContent = count;
    opener.setAttribute("aria-label", t("rich.side.open", { count }));
  }

  let failed = false;
  // Sola lettura, parti chiuse, solo il testo e la registrazione li dice il
  // chip accanto al percorso (`standing`); qui resta soltanto ciò che lascia
  // il documento senza un editor.
  function showNotice(): void {
    const intake = engine?.intake();
    let text = failed ? t("rich.unavailable") : "";
    if (intake?.kind === "invalid") text = t("rich.invalid");
    notice.textContent = text;
    notice.hidden = text === "";
    root.dataset.readonly = String(!(engine?.editable() ?? false));
  }

  /// L'immagine scelta nel vault, letta dal documento come un suo link.
  function pickImage(): (() => Promise<Blob | "unreadable" | null>) | undefined {
    const images = callbacks.images;
    const pick = images?.pick;
    if (!images || !pick) return undefined;
    return async () => {
      const doc = await pick(documentId);
      if (doc === null) return null;
      // Il nome di adesso: durante la scelta il documento può aver cambiato nome.
      const from = documentId;
      const ref = relativeRef(from, doc);
      const blob = await images.read(ref.startsWith(".") ? ref : `./${ref}`, from, RICH_IMAGE_LIMIT);
      return blob ?? "unreadable";
    };
  }

  const load = callbacks.loadEngine ?? (() => import("./engine"));
  load().then(
    ({ RichEngine, followCommentMargin, mountRichRibbon, mountRichSide, richStanding, richStatus }) => {
      if (closed) return;
      page.removeAttribute("aria-busy");
      engine = new RichEngine(page, {
        label: () => t("rich.label"),
        onChange: (change) => callbacks.onChange(context.paneId, change),
        onSelectionChange: () => callbacks.onSelectionChange(context.paneId),
        proof: callbacks.proof,
        onClosedWrite: warnClosed,
        ...(context.escapeLeaves === true ? { escapeLeaves: true } : {}),
      });
      const ribbonHost = document.createElement("div");
      ribbonHost.className = "rich-ribbon-host";
      root.insertBefore(ribbonHost, page);
      const media = { pickImage: pickImage(), review: RICH_REVIEW_FORMATS.has(context.formatId ?? ""), ...(context.formatId ? { format: context.formatId } : {}) };
      side = mountRichSide(engine, media, (viewId) => {
        for (const listener of [...reveals]) listener(viewId);
      });
      statusOf = richStatus(engine, side);
      ribbon = mountRichRibbon(
        engine,
        (id) => RICH_CHORDS[id] ?? null,
        media,
        {
          host: ribbonHost,
          side,
          shell: (id) => callbacks.shellCommand?.(id) ?? null,
          display: {
            mode: () => mode,
            setMode: (next) => callbacks.requestMode?.(next),
            look,
            setLook: (next) => callbacks.requestLook?.(next),
          },
        },
      );
      root.insertBefore(ribbon.findBar, page);
      const found = ribbon;
      const threads = side;
      standingOf = richStanding(engine, {
        ...(context.formatId ? { format: context.formatId } : {}),
        review: media.review,
        find: () => found.find(false),
        // Dentro una scheda il pannello non c'è: il chip non offre i commenti.
        ...(compact ? {} : { comments: { count: () => threads.comments(), show: () => void threads.show("comments") } }),
      });
      // Nello stretto il pannello è un foglio che sale dal basso: lo apre
      // questo pulsante, col numero dei commenti. Altrove non si vede.
      const opened = side;
      opener = document.createElement("button");
      opener.type = "button";
      opener.className = "rich-side-open";
      const mark = iconEl("rc-comments");
      if (mark) opener.append(mark);
      opener.append(document.createElement("span"));
      opener.addEventListener("click", () => opened.show("comments"));
      if (!compact) root.append(opener);
      // I commenti a margine della pagina, se l'impostazione li vuole; in una
      // scheda la pagina non ha posto, e restano nel pannello.
      if (!compact) {
        const live = engine;
        stopMargin = followCommentMargin((on) => live.setCommentMargin(on));
      }
      engine.followView([parent, root], ribbonHost);
      stopEngine = engine.subscribe(() => {
        showNotice();
        countComments();
        notify();
      });
      countComments();
      engine.setReadOnly(locked());
      engine.setPaper(paper());
      applyFit();
      ribbonHost.hidden = compact || mode === RICH_READING_MODE;
      if (pending !== null) engine.setDoc(pending);
      pending = null;
      const held = document.activeElement === page;
      if (held || (focusAsked !== null && document.activeElement === focusAsked.holder)) engine.focus();
      focusAsked = null;
      showNotice();
      notify();
    },
    () => {
      if (closed) return;
      page.removeAttribute("aria-busy");
      // Senza motore non c'è dove scrivere: il foglio esce dal giro del fuoco.
      page.removeAttribute("tabindex");
      failed = true;
      showNotice();
    },
  );
  const stopLanguage = onLanguage(() => {
    showNotice();
    if (opener) opener.setAttribute("aria-label", t("rich.side.open", { count: opener.lastElementChild?.textContent ?? "0" }));
    engine?.refresh();
  });

  const modes = RICH_MODES;

  /// L'aspetto che il contenitore mostra adesso: lo decide la shell, con la
  /// classe `look-*`.
  const look = (): Look | null => shownLook(parent);
  /// La carta del tema, quando l'aspetto è adattato: i colori del file ci si
  /// portano sopra (`tints.ts`). Negli altri aspetti, nessuna.
  const paper = (): Paper | null => adaptedPaper(parent, page);
  // In Pagina la carta si adatta alla vista, larga quanto lei o intera; negli
  // altri modi è la carta vera.
  // Una vista più stretta di `NARROW_PX` tiene la carta larga quanto lei,
  // finché chi legge non sceglie altro.
  let fit: PaperFit | null = null;
  const fitNow = (): PaperFit | null => fit ?? (page.clientWidth > 0 && page.clientWidth < NARROW_PX ? "width" : null);
  let fitted: PaperFit | null = null;
  const applyFit = (moved = false) => {
    fitted = fitNow();
    engine?.fitPaper(mode === RICH_PAGE_MODE ? fitted : null, { width: page.clientWidth, height: page.clientHeight }, moved);
  };
  let fitting: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    fitting = new ResizeObserver(() => {
      if (fitted !== null || fitNow() !== null) applyFit();
    });
    fitting.observe(page);
  }

  // La barra dice l'aspetto, e la carta lo segue, quando la shell lo cambia.
  const looks = new MutationObserver(() => {
    engine?.setPaper(paper());
    ribbon?.refresh();
  });
  looks.observe(parent, { attributes: true, attributeFilter: ["class"] });

  // Esc, in Lettura, torna a Pagina.
  const leaveReading = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || mode !== RICH_READING_MODE || event.defaultPrevented || !callbacks.requestMode) return;
    event.preventDefault();
    callbacks.requestMode(RICH_PAGE_MODE);
  };
  root.addEventListener("keydown", leaveReading);

  const editable = () => !closed && !!engine?.editable();
  const editorActions: SurfaceEditorActions = {
    has: (id) => RICH_ACTION_IDS.has(id),
    editable,
    state(id): EditorActionState {
      if (!engine || !editable() || !RICH_ACTION_IDS.has(id)) return ACTION_UNAVAILABLE;
      return engine.actionState(id);
    },
    run: (id) => !!engine && editable() && engine.run(id),
    chord: (id) => RICH_CHORDS[id] ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    selectionBox: () => (editable() ? engine?.selectionBox() ?? null : null),
  };

  const tell = (message: string) => callbacks.proof?.notify?.(message);

  // Una battuta in un blocco chiuso non entra (`closed.ts`): lo si dice con
  // un avviso, uno solo finché chi scrive ci riprova senza fermarsi.
  let closedTriedAt = Number.NEGATIVE_INFINITY;
  function warnClosed(): void {
    const now = Date.now();
    const quiet = now - closedTriedAt > CLOSED_QUIET_MS;
    closedTriedAt = now;
    if (quiet) tell(t("rich.locked.refused"));
  }

  /// Una voce per un'azione del motore, col nome della striscia: le azioni
  /// `rich.*` non le dichiara un comando, e la striscia le mostra comunque.
  const action = (id: string, icon?: string): SurfaceMenuItem => {
    const state = editorActions.state(id);
    return {
      id,
      label: t(id as Key),
      icon,
      chord: RICH_CHORDS[id] ?? null,
      enabled: state.enabled,
      ...(state.active === null ? {} : { checked: state.active }),
      run: () => void editorActions.run(id),
    };
  };

  const copy = (text: string) =>
    void writeClipboardText(text).then(
      () => tell(t("editor_menu.copied")),
      () => tell(t("editor_menu.copy_failed")),
    );

  /// Copia la selezione come Mod-c, HTML compreso dove gli appunti lo
  /// accettano; con «Taglia» la toglie soltanto dopo averla scritta.
  const copySelection = (cut: boolean): void => {
    const content = engine?.clipboardContent();
    if (!content) return;
    const write = clipboardSupports("text/html")
      ? writeClipboardData({
          "text/plain": new Blob([content.text], { type: "text/plain" }),
          "text/html": new Blob([content.html], { type: "text/html" }),
        })
      : writeClipboardText(content.text);
    void write.then(
      () => {
        if (cut && !closed) engine?.deleteSelection();
      },
      () => tell(t("editor_menu.copy_failed")),
    );
  };

  /// Incolla dagli appunti, per lo stesso filtro dell'incolla del browser.
  const pasteClipboard = (plain: boolean): void => {
    void readClipboard().then(async (entries) => {
      let text: string | null = null;
      let html: string | null = null;
      for (const entry of entries) {
        if (text === null && entry.types.includes("text/plain")) text = await (await entry.getType("text/plain")).text();
        if (!plain && html === null && entry.types.includes("text/html")) html = await (await entry.getType("text/html")).text();
      }
      if (closed || (text === null && html === null)) return;
      engine?.pasteContent(text ?? "", plain ? null : html);
    }).catch(() => tell(t("editor_menu.paste_failed")));
  };

  /// Il menu del tasto destro: ciò che sta al cursore (un link, una
  /// revisione, una tabella), gli appunti, il carattere e il paragrafo,
  /// cosa inserire, trova e sostituisci. Le parole segnate dal correttore
  /// hanno il loro menu (`proof.ts`), che ferma questo.
  function contextMenu(at: { x: number; y: number } | null): SurfaceMenu | null {
    if (!engine) return null;
    if (at) {
      const element = document.elementFromPoint(at.x, at.y);
      if (!element || !page.contains(element)) return null;
      if (engine.pointAt(at.x, at.y) === null) return null;
    }
    const writable = editable();
    const hasSelection = engine.selectedText() !== null;
    const target = engine.menuTarget();
    const context: SurfaceMenuEntry[] = [];
    if (target.href !== null) {
      const href = target.href;
      context.push(
        { id: "rich.link.copy", label: t("editor_menu.link.copy_url"), run: () => copy(href) },
        { ...action("rich.link"), label: t("editor_menu.rich.link_edit") },
        action("rich.link.remove"),
      );
    }
    if (target.revision) context.push(action("rich.rev.accept"), action("rich.rev.reject"), action("rich.rev.next"), action("rich.rev.previous"));
    if (target.table) {
      context.push({
        id: "rich.table.menu",
        label: t("editor_menu.table"),
        icon: "fmt-table",
        items: [
          "markdown.table.row.before",
          "markdown.table.row.after",
          "markdown.table.row.delete",
          "markdown.table.column.before",
          "markdown.table.column.after",
          "markdown.table.column.delete",
          action("rich.table.merge"),
          action("rich.table.split"),
        ],
      });
    }
    const box = engine.selectionBox();
    return {
      target: { kind: target.href !== null ? "link" : target.table ? "table" : hasSelection ? "selection" : "text" },
      at: box ? menuBelow(box) : undefined,
      context,
      clipboard: {
        offers: { cut: writable && hasSelection, copy: hasSelection, paste: writable, "paste-plain": writable, "select-all": true },
        run(op) {
          if (op === "select-all") engine?.selectAll();
          else if (op === "paste" || op === "paste-plain") pasteClipboard(op === "paste-plain");
          else copySelection(op === "cut");
        },
      },
      format: writable
        ? [
            "markdown.bold",
            "markdown.italic",
            action("rich.underline"),
            "markdown.strikethrough",
            action("rich.superscript"),
            action("rich.subscript"),
            action("rich.caps"),
            action("rich.small_caps"),
            "markdown.clear",
          ]
        : [],
      transform: writable
        ? ["markdown.paragraph", "markdown.heading.1", "markdown.heading.2", "markdown.heading.3", "markdown.quote", "markdown.list.bullet", "markdown.list.ordered"]
        : [],
      edit: writable
        ? [
            {
              id: "rich.align.menu",
              label: t("editor_menu.rich.align"),
              items: [action("rich.align.left"), action("rich.align.center"), action("rich.align.right"), action("rich.align.justify")],
            },
            {
              id: "rich.indent.menu",
              label: t("editor_menu.rich.indent"),
              items: [action("rich.indent.increase"), action("rich.indent.decrease")],
            },
          ]
        : [],
      insert: writable
        ? [action("rich.link"), "markdown.table", action("rich.break.page"), action("rich.break.column"), action("rich.comment")]
        : [],
      tail: [action("rich.find")],
      miniBar: writable,
    };
  }

  /// La mini-barra: quella della barra multifunzione, col carattere e
  /// l'enfasi. Un gesto chiude il menu, che parlerebbe dello stato di prima.
  const miniBar: SurfaceMiniBar = {
    mount(host) {
      if (!ribbon) return () => {};
      const remove = ribbon.mountMini(host);
      // Un pulsante agisce subito; una tendina, quando cambia.
      const done = (event: Event) => {
        if (event.type === "change" || (event.target as Element | null)?.closest("button")) queueMicrotask(closeContextMenu);
      };
      host.addEventListener("click", done);
      host.addEventListener("change", done);
      return () => {
        host.removeEventListener("click", done);
        host.removeEventListener("change", done);
        remove();
      };
    },
  };

  return {
    family: RICH_FAMILY,
    profile: RICH_PROFILE,
    surfaceId: context.paneId,
    modes,
    ...(compact ? { defaultMode: RICH_WRITING_MODE } : {}),
    setMode(next) {
      if (!modes.some((each) => each.id === next)) throw new Error(`rich surface mode ${next} is not registered`);
      mode = next;
      parent.dataset.surfaceMode = next;
      root.dataset.mode = next;
      if (engine) {
        // La barra si ritira in Lettura: resta la carta.
        const host = root.querySelector<HTMLElement>(":scope > .rich-ribbon-host");
        if (host) host.hidden = compact || next === RICH_READING_MODE;
        if (next === RICH_READING_MODE) ribbon?.closeFind();
        engine.setReadOnly(locked());
        applyFit();
      }
      ribbon?.refresh();
      showNotice();
      notify();
    },
    buffer: {
      setDoc(text) {
        if (engine) engine.setDoc(text);
        else pending = text;
      },
      syncDoc(update) {
        const text = typeof update === "string" ? update : update.text;
        if (engine) engine.syncDoc(update);
        else pending = text;
      },
      getDoc: () => (engine ? engine.getDoc() : pending ?? ""),
    },
    // Una rinomina con la stessa estensione è lo stesso documento: la pagina
    // resta col suo fuoco, cursore e annulla; cambia solo da dove si leggono
    // le immagini scelte nel vault. Le battute arrivano alla shell per
    // riquadro, non per nome.
    followRename(next) {
      documentId = next;
    },
    focus: () => {
      if (engine) engine.focus();
      else focusAsked = { holder: document.activeElement };
    },
    // La barra multifunzione è della superficie: la barra di formattazione
    // della shell non si mostra sopra.
    ownBar: true,
    paperFit: {
      offers: (): readonly PaperFit[] => (engine && mode === RICH_PAGE_MODE ? ["width", "page"] : []),
      current: () => fit,
      set(next) {
        fit = next;
        applyFit(true);
        notify();
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    // Commenti, Revisioni e Proprietà nell'ispettore, quando il motore c'è.
    panels: {
      // Le schede del file prendono il posto di quelle della nota che qui
      // non dicono niente: le proprietà le dice «Proprietà del documento»,
      // le note a piè di pagina stanno nella pagina. Quindici icone non
      // entrano nella colonna (UX-034); la struttura resta, coi titoli.
      covers: ["footnotes", "properties"],
      list: () => side?.panels ?? [],
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onShow(listener) {
        reveals.add(listener);
        return () => reveals.delete(listener);
      },
    },
    // Il foglio, le parole, la lingua e «Registra» nella banda di stato: le
    // parole sono quelle del Conteggio, e quelle della banda si fanno da parte.
    status: {
      counts: true,
      items: () => statusOf?.() ?? [],
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    // Si scrive tutto, in parte o per niente: il chip accanto al percorso.
    standing: {
      current: () => (closed ? null : standingOf?.() ?? null),
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    // F6: la barra, la ricerca se è aperta, poi il foglio. Il resto del giro
    // (il pannello, la banda) è della shell.
    zone(step) {
      if (!engine || !ribbon) return false;
      const zones = [root.querySelector<HTMLElement>(":scope > .rich-ribbon-host"), ribbon.findBar, page].filter(
        (zone): zone is HTMLElement => zone !== null && !zone.hidden,
      );
      const at = zones.findIndex((zone) => zone.contains(document.activeElement));
      const next = at < 0 ? (step > 0 ? 0 : zones.length - 1) : at + step;
      const target = zones[next];
      if (!target) return false;
      if (target === page) engine.focus();
      // Un documento in sola lettura non prende il fuoco nel testo: lo prende
      // il foglio, o il giro si fermerebbe sulla barra.
      if (target !== page || !page.contains(document.activeElement)) focusZone(target);
      return true;
    },
    // Ctrl+F: la barra di ricerca del documento, non quella della shell.
    find() {
      if (!ribbon) return false;
      ribbon.find(false);
      return true;
    },
    // Le selezioni non sono intervalli del sorgente (il sorgente è la
    // proiezione): il contesto riceve il testo, senza coordinate.
    selectedText() {
      const text = engine?.selectedText();
      return text ? { primary: text, secondary: [] } : null;
    },
    setReadOnly(next) {
      readOnly = next;
      engine?.setReadOnly(locked());
      showNotice();
      notify();
    },
    setTheme(theme) {
      root.dataset.theme = theme;
      engine?.setPaper(paper());
    },
    editorActions,
    history: (step) => !!engine && editable() && engine.history(step),
    contextMenu,
    miniBar: () => (editable() ? miniBar : null),
    destroy() {
      if (closed) return;
      closed = true;
      looks.disconnect();
      fitting?.disconnect();
      root.removeEventListener("keydown", leaveReading);
      stopLanguage();
      stopMargin();
      stopEngine?.();
      ribbon?.destroy();
      ribbon = null;
      side?.destroy();
      side = null;
      statusOf = null;
      // La shell rilegge le schede: non ce ne sono più.
      notify();
      listeners.clear();
      reveals.clear();
      engine?.destroy();
      engine = null;
      root.remove();
    },
  };
}
