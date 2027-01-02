import type { Theme } from "../../theme/theme";
import type { Look } from "../../theme/content-look";
import type { SourceKind } from "../../host/enums.generated";
import type { PaneMode, SelectionSet, Span, SyntaxForm } from "../../host/contract";
import type { DocumentUpdate, EditorChange } from "./text-operation";
import type { CommitOutcome, RefusedText, WritesInFlight } from "../../state/document-session-contract";
import type { SurfaceEditorActions } from "./editor-actions";
import type { SurfaceMenu, SurfaceMenuEntry, SurfaceMiniBar } from "./editor-menu";

/**
 * The family of a surface: a name its registration owns, one owner at a time.
 * The shell registers `text`, `grid`, `structured`, `canvas`, `viewer` and
 * `error`; another owner names its own family.
 */
export type SurfaceFamily = string;

export interface SurfaceOverride {
  readonly family: SurfaceFamily;
  readonly profile?: string;
}

export interface SurfaceRequest {
  readonly formatId: string | null;
  readonly sourceKind: SourceKind;
  /** Optional vault id for source-family profile selection (e.g. local media). */
  readonly documentId?: string;
  /**
   * The name ending the document's content declares when its name does not
   * (a note with `excalidraw-plugin` in its header is an `.excalidraw.md`).
   * It counts like the name's own ending, after it.
   */
  readonly contentSuffix?: string;
  readonly override?: SurfaceOverride;
}

export interface SurfaceMode {
  readonly id: string;
  readonly label: () => string;
  readonly presentation: "surface" | "rendered";
  /**
   * What a provider learns of this mode from the session context: the source
   * as stored, a rendering the user edits, or a rendering without a caret.
   */
  readonly contextMode: PaneMode;
  /**
   * Who owns the look of the content in this mode, the default first: the
   * theme (`tema`), the file on its own paper (`file`), or the file's tints on
   * the theme's paper (`adattato`). Every mode declares it.
   */
  readonly looks: readonly Look[];
  /**
   * The figure of the mode in the mode menu and on the pane's button: a name
   * `icon()` of `ui/icons.ts` can draw. Without it, or when the set doesn't
   * know the name, the mode takes the figure of its role (`state/mode-menu.ts`).
   */
  readonly icon?: string;
  /**
   * One line under the label in the mode menu that says what the mode is
   * for. Without it the menu shows the label alone.
   */
  readonly description?: () => string;
  /**
   * `false` when `Mod-e` never switches to this mode, as in the simulator,
   * where only some families carry the «Ctrl E» hint (`sheet.js` `MODES`):
   * the Sorgente of a Base or of a script is reached from the menu alone.
   */
  readonly toggle?: false;
  /**
   * Ids this mode answers to besides its own: modes the surface no longer
   * declares because they merged into this one (the Markdown `blocks`, now
   * inside Scrittura). A saved pane or a command that names one gets this
   * mode; the menu never lists them.
   */
  readonly formerIds?: readonly string[];
}

export interface SurfaceMountContext {
  readonly paneId: string;
  readonly documentId: string;
  readonly parent: HTMLElement;
  readonly formatId?: string | null;
  readonly revision?: string;
  /** Detail of a rejected document, displayed only by the inert error surface. */
  readonly errorReason?: string;
  /**
   * The mount was born from a user gesture that opened the document (a click
   * or Enter on a tree row, a search result, a link in a note). Absent means
   * `false`: a remount, a restored tab or a tab that only takes focus never
   * carries it.
   */
  readonly gesture?: boolean;
  /**
   * The page the opening asks for, 1-based: a link to `x.pdf#page=3` in a
   * note. Only a paged viewer reads it; beyond the last page it shows the
   * last one. Like `gesture`, only the mount the opening gives birth to (or
   * brings back on its tab) carries it.
   */
  readonly page?: number;
  /**
   * The surface is mounted inside a board card (N6 T42): it keeps only what
   * writes the document's content (a sheet's values and formulas) and leaves
   * out its own bars, tabs, dialogs and structure commands. Absent means
   * `false`: a pane always mounts the whole editor.
   */
  readonly compact?: boolean;
  /**
   * Escape belongs to the host, which leaves the surface with it (a board
   * card, compact or not): the surface keeps Escape only to close what it has
   * open (a menu, a selection of blocks) and gives it no meaning of its own.
   * Absent means `false`: in a pane Escape is the surface's.
   */
  readonly escapeLeaves?: boolean;
  /**
   * The text is not a page (a board's text card, whose text lives in the
   * `.canvas`): the surface leaves out what belongs to a page — the title
   * taken from the file name, the properties, the icon, the cover and the
   * subpages — and shows the body alone. Absent means `false`.
   */
  readonly pageless?: boolean;
  /**
   * The surface lives inside a card of another document's pane (a board
   * card): the shell's current document is the host's, not this surface's.
   * The surface still answers its own editor gestures (the slash menu with
   * the editor's actions), but never hands the shell a command that acts on
   * "the current document": it would reach the host. Absent means `false`.
   */
  readonly hosted?: boolean;
}

/** A selected range, in UTF-8 bytes of the document source, with its text. */
export interface EditorRange {
  start: number;
  end: number;
  text: string;
}

export interface EditorSelections {
  primary: EditorRange;
  secondary: EditorRange[];
}

/**
 * What a structured surface has selected (canvas cards, a range of cells), as
 * the text of each item. The items are not byte ranges of the source, so the
 * context publishes them floating: the text is true, coordinates there are
 * none.
 */
export interface SelectedText {
  primary: string;
  secondary: string[];
}

/// Le selezioni che un riquadro pubblica, cioè ciò che il contesto dice al
/// kernel. Una superficie di testo dà
/// intervalli del sorgente: ancorati a buffer pulito, fluttuanti a buffer
/// sporco. Il buffer è UNO, e il suo stato decide per tutte le selezioni
/// insieme: è la ragione per cui il caso si sceglie qui, una volta, e non
/// dentro ogni selezione (decisione 0093). Una superficie strutturata (tela,
/// foglio) sceglie elementi e non intervalli: il loro testo viaggia sempre
/// senza coordinate. `null` quando la superficie non dice niente.
export function selectionSetOf(
  surface: Pick<EditorSurface, "selections" | "selectedText"> | undefined,
  dirty: boolean,
): SelectionSet | null {
  const sel = surface?.selections?.();
  if (sel === undefined) {
    const items = surface?.selectedText?.() ?? null;
    if (!items) return null;
    return {
      kind: "floating",
      value: { primary: { text: items.primary }, secondary: items.secondary.map((text) => ({ text })) },
    };
  }
  return dirty
    ? {
        kind: "floating",
        value: {
          primary: { text: sel.primary.text },
          secondary: sel.secondary.map((s) => ({ text: s.text })),
        },
      }
    : {
        kind: "anchored",
        value: {
          primary: { span: { start: sel.primary.start, end: sel.primary.end }, text: sel.primary.text },
          secondary: sel.secondary.map((s) => ({
            span: { start: s.start, end: s.end },
            text: s.text,
          })),
        },
      };
}

/**
 * The document text a surface edits: the session's buffer, as this surface
 * holds it. A surface that shows the document some other way (the bytes of a
 * media file, a message) has no buffer, and fakes none.
 */
export interface SurfaceBuffer {
  setDoc(text: string): void;
  syncDoc(update: DocumentUpdate | string): void;
  /**
   * Whether this surface can read `text` as its document. Asked before a
   * change made on a stale text is merged into the current one: a merge the
   * surface cannot read would leave the document broken. Without it any text
   * is good, as for a note.
   */
  reads?(text: string): boolean;
  getDoc(): string;
  /**
   * The whole document with the text this surface still holds back (a board
   * card being typed, before its pause) inside; `null` when nothing is held
   * back. It reaches the recovery drafts, never the file.
   */
  pendingText?(): string | null;
  /**
   * What the person has typed and the surface still keeps, as typed (the open
   * cell of a sheet); `null` when there is none. A host that must take the
   * surface away says it in its notice.
   */
  openText?(): string | null;
  /**
   * Calls `listener` each time something the person wrote is refused and the
   * surface no longer keeps it. While the surface is in front it says so
   * itself; whoever put it out of sight says the text (`Leaving`), also one
   * refused just before, which nobody had the time to read. The returned
   * disposer stops the calls.
   */
  watchRefused?(listener: (refused: RefusedText) => void): () => void;
  /**
   * Records the held-back text now, as the end of its pause would. A surface
   * whose record reaches the document through an asynchronous step (a grid
   * cell confirmed by its provider) returns the promise of that step: the
   * session waits for it before it saves, reads the disk or closes. With
   * `keepOpen` the person is still writing (a save, a changed file): a surface
   * that can leaves the field open.
   */
  commitPending?(keepOpen?: boolean): CommitOutcome | Promise<CommitOutcome>;
  /**
   * Calls `listener` each time the held-back text changes, with whether some
   * is left. The call does no other work: the session asks `pendingText` only
   * when it writes a draft. The returned disposer stops the calls.
   */
  watchPending?(listener: (pending: boolean) => void): () => void;
  /** Confirmed writes the host has not accepted yet (see `WritesInFlight`). */
  readonly inFlight?: WritesInFlight;
}

/**
 * A place in the document, in the model's currency: UTF-8 byte offsets of the
 * source (`Span`). Each surface reads it its own way: a text profile moves the
 * cursor there, the canvas selects the card whose source holds it.
 */
export interface SurfaceLocation {
  readonly span: Span;
}

/**
 * Another vault entry, to refer to from inside the document. The surface
 * writes it in the document's own syntax: the shell says what, never how.
 */
export type SurfaceReference =
  /** A resource just deposited, as a URL relative to the document. */
  | { readonly kind: "attachment"; readonly link: string }
  /**
   * A note. Without `link`, by the name the vault's link preference resolves to
   * it; with `link`, the vault wants path links: `link` is the URL from the
   * document and `name` the note's title.
   */
  | { readonly kind: "note"; readonly name: string; readonly link?: string }
  /** A web page, from a dropped `.webloc` or `.url` shortcut. */
  | { readonly kind: "web"; readonly title: string; readonly url: string };

/**
 * A point inside the document that a link can name: a heading by its text, or
 * a block by its id (`[[Note#Heading]]`, `[[Note#^id]]`).
 */
export type SurfaceAnchor =
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "block"; readonly id: string };

/** A point on screen, in client coordinates: where something was dropped. */
export interface SurfacePoint {
  readonly x: number;
  readonly y: number;
}

/** A rectangle on screen, in client coordinates. */
export interface SurfaceRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * A place outside the document's column where something carried out of it (a
 * block in hand) can be dropped, as the shell offers it: the editor says what
 * the drop does there, the shell only where the place is and what it is called.
 *
 * - `place`: a row of a declared view that names a place of a document (a
 *   heading of the Structure): its span, in UTF-8 bytes of the source the view
 *   was drawn from, and the row's words.
 * - `note`: a row that names a whole note of the same vault (a note of the
 *   drawer's tree): dropped there, the block goes to that note («Sposta in»,
 *   T32). The note may be the document itself.
 * - `board`: a whiteboard of the same vault open beside (a pane showing a
 *   `.canvas`): dropped there, the block becomes a card of it («Porta su una
 *   lavagna», T48).
 */
export type SurfaceDropOffer = SurfacePlaceOffer | SurfaceNoteOffer | SurfaceBoardOffer;

/** What every offer has: where it is on screen and how it shows the pointer over it. */
interface SurfaceDropRow {
  /** The visible part of the row, measured when the offers were asked for. */
  readonly rect: SurfaceRect;
  /** The pointer, with something in hand, is over the place (or leaves it): the shell shows it. */
  hover(on: boolean): void;
}

/** A place of the document itself: see `SurfaceDropOffer`. */
export interface SurfacePlaceOffer extends SurfaceDropRow {
  readonly kind: "place";
  /** The document the place belongs to, in the vault `vault`. */
  readonly document: SurfaceDropDocument;
  readonly span: Span;
  readonly title: string;
}

/** A note of the same vault: see `SurfaceDropOffer`. */
export interface SurfaceNoteOffer extends SurfaceDropRow {
  readonly kind: "note";
  /** The note the row names, in the vault `vault`. */
  readonly document: SurfaceDropDocument;
  /** Its name as the row shows it. */
  readonly title: string;
}

/** A whiteboard open beside, in the same vault: see `SurfaceDropOffer`. */
export interface SurfaceBoardOffer extends SurfaceDropRow {
  readonly kind: "board";
  /** The whiteboard the pane shows, in the vault `vault`. */
  readonly document: SurfaceDropDocument;
  /** Its name as the pane's tab shows it. */
  readonly title: string;
}

/**
 * A document in a vault: the same path in two vaults is two documents.
 * `vault` is the vault root the view or the surface was mounted in
 * (`undefined`: the one open when no root is known, as `vaultArg` reads it).
 */
export interface SurfaceDropDocument {
  readonly documentId: string;
  readonly vault: string | undefined;
}

/** Who offers drop places: the shell, for the views it draws. */
export interface SurfaceDropOffers {
  /**
   * The places of `document` that can be seen now, measured now. Asked when
   * something leaves the column and again when the shell says they changed
   * (`dropOffersChanged`) or the window scrolls; never per frame.
   */
  offers(document: SurfaceDropDocument): readonly SurfaceDropOffer[];
}

const dropOfferSources = new Set<SurfaceDropOffers>();
const dropOfferWatchers = new Set<() => void>();

/**
 * Registers a source of drop places outside the document's column: the shell
 * calls it, the editor asks `dropOffers`, and neither imports the other's DOM.
 * The returned disposer takes the source back.
 */
export function offerDropTargets(source: SurfaceDropOffers): () => void {
  dropOfferSources.add(source);
  dropOffersChanged();
  return () => {
    dropOfferSources.delete(source);
    dropOffersChanged();
  };
}

/**
 * The drop places every source offers for `document` now: its own places
 * (same document, same vault), the notes of its vault and the whiteboards of
 * its vault open beside. A source that throws
 * offers nothing: a gesture never breaks for a place it can't reach.
 */
export function dropOffers(document: SurfaceDropDocument): SurfaceDropOffer[] {
  const out: SurfaceDropOffer[] = [];
  for (const source of [...dropOfferSources]) {
    try {
      for (const offer of source.offers(document)) {
        if (offer.document.vault !== document.vault) continue;
        const own = offer.document.documentId === document.documentId;
        if (offer.kind === "board" ? !own : offer.kind === "note" || own) out.push(offer);
      }
    } catch {
      // Una sorgente guasta non toglie le altre.
    }
  }
  return out;
}

/**
 * The shell redrew rows that offer places (or took them away): whoever holds
 * offers from before measures them again. Watchers run synchronously; one
 * that throws doesn't stop the others.
 */
export function dropOffersChanged(): void {
  for (const watcher of [...dropOfferWatchers]) {
    try {
      watcher();
    } catch {
      // Un osservatore guasto non toglie gli altri.
    }
  }
}

/** Listens for `dropOffersChanged`, while something is out of the column; the disposer stops it. */
export function watchDropOffers(watcher: () => void): () => void {
  dropOfferWatchers.add(watcher);
  return () => {
    dropOfferWatchers.delete(watcher);
  };
}

/**
 * An export the document offers as one of its own gestures: a target the host
 * registers (`ExportTarget.id`) and the options it runs with. The words are
 * functions because the language can change while the surface is mounted.
 */
export interface SurfaceExport {
  readonly target: string;
  /** What the menu and the chooser call it. */
  label(): string;
  /** What comes out, in one line. */
  detail(): string;
  /** The target's options, in the language of now: a file name suffix, say. */
  options?(): Record<string, unknown>;
}

/**
 * A surface's own export window: the user chooses there what goes out and how,
 * with a preview, and the shell offers it in place of its chooser.
 */
export interface SurfaceExportWindow {
  /** Whether the window can open now: not while the document is unreadable, say. */
  available(): boolean;
  /** Opens the window; the export to run, or `null` when the user closes it. */
  open(): Promise<SurfaceExport | null>;
}

/** How a page fits its pane: to the pane's width, or whole in view. */
export type PaperFit = "width" | "page";

/**
 * The page of a document can be fitted to its pane. The band of the frame
 * offers the fits while the surface shows a page; `null` is the real size.
 */
export interface SurfacePaperFit {
  /** The fits on offer now: none in a mode without a page. */
  offers(): readonly PaperFit[];
  current(): PaperFit | null;
  set(fit: PaperFit | null): void;
  /** Called when the offers or the current fit change, as when the page arrives. */
  subscribe(listener: () => void): () => void;
}

/** A fact about the document that the status band shows while the surface has the focus. */
export interface SurfaceStatusItem {
  /** Stable within the surface: the band keeps the element across redraws. */
  readonly id: string;
  readonly text: string;
  /** Said by the tooltip; with `open`, what a click does. */
  readonly hint?: string;
  /** A click opens more about it: the band draws a button. */
  readonly open?: () => void;
  /**
   * With `open`: the click acts in place (resets the zoom, frames the copies)
   * and opens nothing, so the band's button leaves the focus in the document.
   * Without it the click opens something, which takes the focus.
   */
  readonly inPlace?: boolean;
  /**
   * A sign that switches on, as Track changes: when it appears while the
   * document keeps the focus, it enters with one beat. Never on a redraw.
   */
  readonly beat?: boolean;
}

/**
 * The surface's own entries in the status band: page, words, language. A
 * surface that `counts` its words is the one source for them, and the declared
 * word count steps aside while it has the focus.
 */
export interface SurfaceStatus {
  readonly counts: boolean;
  items(): readonly SurfaceStatusItem[];
  /**
   * The surface could not read the document as it is now, and says so in its
   * place: the shell then never calls it «Salvato» (`shownSaveState`). False in
   * a mode that shows the text as written. Without it, the document was read.
   */
  unreadable?(): boolean;
  /** Called when an item or `unreadable` may have changed: an edit, the selection, the mode. */
  subscribe(listener: () => void): () => void;
}

/**
 * The cell a grid surface has active, as data: its A1 name and what it holds
 * as written (the formula, or the value as typed). A host that does not show
 * the surface's own formula bar (a board card, N6 T42) shows these instead.
 */
export interface SurfaceActiveCell {
  readonly name: string;
  readonly formula: string;
  /**
   * The sheet of the active cell, by name, and the selected range around it
   * in A1 (`B2:C4`, or the cell alone): «Estrai» of a sheet card in a note
   * writes them as the part of a new embed (T49). Absent when the surface
   * can't tell.
   */
  readonly sheet?: string;
  readonly range?: string;
}

export interface SurfaceActiveCellSource {
  /** The active cell now; `null` before a workbook is shown. */
  read(): SurfaceActiveCell | null;
  /** Called when the active cell or what it holds may have changed. */
  subscribe(listener: () => void): () => void;
  /**
   * Moves the active cell to `cell` of the sheet named `sheet` without writing
   * anything (a sheet card in a note lands on its range, T43). `false` when
   * the surface can't.
   */
  select?(sheet: string, cell: string): boolean;
  /**
   * Opens `cell` of the sheet named `sheet` for writing, once that sheet and
   * that cell are really shown; opens nothing if the surface can't get there.
   * `false` when the surface can't even try.
   */
  openCell?(sheet: string, cell: string): boolean;
}

/**
 * The cells a surface has selected, as it shows them: the status band sums
 * them in the shell, with no IPC (E24). A Markdown table, a Base and a sheet
 * card give the same port, so the same selection gives the same number.
 */
export interface SurfaceCellSelection {
  /** The BCP 47 tag the shown numbers are written in: `it`, `en-US`. */
  readonly locale: string;
  /**
   * Each selected cell once, header rows excluded: a number the format already
   * types as one, or the text the cell shows. Read once per selection change,
   * never per keystroke.
   */
  values(): Iterable<string | number>;
}

export interface SurfaceCellSelectionSource {
  /** The selection now; `null` with no cells or a single cell selected. */
  read(): SurfaceCellSelection | null;
  /** Called when the selection or the selected values may have changed. */
  subscribe(listener: () => void): () => void;
}

/**
 * How far the document can be written, as the chip by its path says it.
 * `reduced` and `stopped` say that it is written with fewer means than usual:
 * a drawing without its engine, switched off (or not in this build) or
 * stopped by an error, draws with the simple tools.
 */
export type SurfaceStandingKind = "writes" | "closed" | "body" | "readonly" | "reduced" | "stopped";

/** A gesture the standing offers: going to a place, finding, recording. */
export interface SurfaceStandingAction {
  readonly label: string;
  run(): void;
}

/** A place the popover lists: with `run`, a «Vai» goes there. */
export interface SurfaceStandingPlace {
  readonly label: string;
  run?(): void;
}

/** What the chip says and what its popover explains. */
export interface SurfaceStandingState {
  readonly kind: SurfaceStandingKind;
  /** The chip's own words: «Si scrive», «2 parti chiuse». */
  readonly text: string;
  readonly title: string;
  readonly body: string;
  /** Where the rule comes from, or where the file is saved. */
  readonly source?: string;
  /**
   * Why the document is not fully written, in one sentence («Perché chi l'ha
   * scritto lo ha protetto…»). The chip says it after its title in the
   * tooltip, which is also its accessible description, and in its arrival
   * announcement: with the ribbon folded, the chip is the only place left.
   */
  readonly reason?: string;
  /** The places that stay as the file has them, each with its «Vai». */
  readonly places?: readonly SurfaceStandingPlace[];
  /**
   * With a question («Che cosa manca?»), the places start folded behind a
   * button that asks it; without one, they are listed as they are.
   */
  readonly placesAsk?: string;
  readonly actions?: readonly SurfaceStandingAction[];
  /** Changes are being tracked: the chip shows «Registra» next to itself. */
  readonly recording: boolean;
  /** What tracking means, said by the «Registra» sign. */
  readonly recordingHint?: string;
}

/**
 * The document says how far it can be written: the shell draws the chip next
 * to the path and its popover. `null` while there is nothing to say yet, as
 * before the editor arrives or when the document cannot be read.
 */
export interface SurfaceStanding {
  current(): SurfaceStandingState | null;
  /** Called when the standing may have changed: an edit, the mode, tracking. */
  subscribe(listener: () => void): () => void;
}

/** Uno spazio di lavoro del disegno, come lo mostra il menu della banda. */
export interface SurfaceWorkspaceChoice {
  /** L'id che la scelta scrive nelle impostazioni (`draw.workspace`). */
  readonly id: string;
  /** Il nome, già tradotto. */
  readonly name: string;
  /** Una riga che dice che cos'è, a destra del nome, già tradotta. */
  readonly description?: string;
  /** Lo spazio base, i preset del Disegno completo o quelli salvati: il menu separa i gruppi. */
  readonly group: "base" | "completo" | "salvato";
  /** Vero se lo spazio si può scegliere adesso. */
  readonly enabled: boolean;
  /** Perché non si può scegliere, già tradotto: il menu lo dice. */
  readonly reason?: string;
}

/** Una voce in fondo al menu dello spazio: ripristina, salva, gestisci. */
export interface SurfaceWorkspaceAction {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly enabled: boolean;
  run(): void;
}

/**
 * Lo spazio di lavoro del disegno: la banda mostra quello in uso accanto alla
 * modalità, e il menu offre gli spazi e le azioni. Scegliere uno spazio lo
 * scrive nel vault, e chi lo mostra lo rilegge con `subscribe`.
 */
export interface SurfaceWorkspace {
  /** Lo spazio in uso adesso, quello che la banda scrive. */
  current(): SurfaceWorkspaceChoice;
  /** Gli spazi del menu, nell'ordine in cui si mostrano. */
  choices(): readonly SurfaceWorkspaceChoice[];
  /** Le voci in fondo al menu, nell'ordine in cui si mostrano. */
  actions(): readonly SurfaceWorkspaceAction[];
  /** Sceglie lo spazio `id`; uno spento o sconosciuto non fa niente. */
  choose(id: string): void;
  /** Chiamata quando lo spazio, gli spazi o le azioni possono essere cambiati. */
  subscribe(listener: () => void): () => void;
}

/** A tab the document brings to the side panel, next to the declared views. */
export interface SurfacePanel {
  /** Stable within the surface: the panel keeps its tab across rebuilds. */
  readonly id: string;
  title(): string;
  /** A shell icon name, as the declared views use. */
  readonly icon: string;
  /** Draws the panel into `host`; returns its teardown. */
  mount(host: HTMLElement): () => void;
}

/**
 * The tabs of the document (comments, revisions, properties). They follow the
 * pane in focus and leave with the document.
 */
export interface SurfacePanels {
  /** The tabs on offer now: none before the editor is ready. */
  list(): readonly SurfacePanel[];
  /** Called when the list may have changed. */
  subscribe(listener: () => void): () => void;
  /**
   * The surface asks to bring one of its tabs into view, as when its bar
   * opens Comments: the shell shows the panel and selects the tab.
   */
  onShow(listener: (id: string) => void): () => void;
  /**
   * Declared views (by id) that these tabs stand in for, or that say nothing
   * about this document: the inspector leaves them out while the surface is
   * in focus, as a drawing does with the outline of headings.
   */
  readonly covers?: readonly string[];
}

/** A document held by its own surface (`EditorSurface.holding`). */
export interface SurfaceHolding {
  /** The document now: it follows a rename. */
  id(): string;
  /** The file is gone, or its session closed: nothing written here is saved. */
  closed(): boolean;
  /** Why the file itself cannot be written, in the language of the app; `null` when it can. */
  readOnlyWhy(): string | null;
  /** Any of the three may have changed. */
  subscribe(listener: () => void): () => void;
}

/**
 * A mounted shell-owned surface. No DOM or CodeMirror value crosses its
 * boundary. Past the first five members everything is a capability: the shell
 * offers a gesture where the mounted surface declares it, and never asks which
 * family or profile it is.
 */
export interface EditorSurface {
  readonly family: SurfaceFamily;
  readonly profile: string;
  readonly surfaceId: string;
  readonly modes: readonly SurfaceMode[];
  /**
   * The mode a pane opens this surface in when it remembers none for its
   * family; the first declared one when absent.
   */
  readonly defaultMode?: string;
  /**
   * The pane remembers the chosen mode per document, in memory, instead of
   * per family in its saved state: every other document of the family opens
   * in `defaultMode` (the spreadsheet: one sheet put in View leaves the others
   * in Edit, as in the simulator). A surface that opens in a reading mode
   * remembers per document without declaring it.
   */
  readonly modePerDocument?: boolean;
  /**
   * Shows `mode`. A surface that may not take it at once (a sheet still
   * checking a formula) calls `kept` with the mode it stays in when it ends
   * up not changing: only the latest call's `kept`, at most once.
   */
  setMode(mode: string, kept?: (mode: string) => void): void;
  /** The document text, when this surface edits it. */
  readonly buffer?: SurfaceBuffer;
  /**
   * The document changed its path (a rename or a move, from this window or
   * from outside) and kept its extension: the surface stays mounted and from
   * now on reads by `documentId` what it read by the old path (images and
   * links relative to the document). Its text, cursor, selection, scroll,
   * focus and local undo do not change. Without it the pane remounts the
   * surface on the new path; a text surface that reads its identity from the
   * document session follows without it.
   */
  followRename?(documentId: string): void;
  /**
   * The pane may keep this surface aside while another tab is shown, hidden
   * and detached from the document session, and show it again as it was
   * (selection, scroll, local undo): what changed meanwhile arrives with
   * `buffer.syncDoc`. Opt-in, for a surface that listens to nothing outside
   * its own element while hidden and that names its document in every
   * change it emits (`SurfaceBootstrapOptions.onChange`), so a change that
   * lands after the pane moved on still reaches its own document. `weight`
   * counts against the pane's budget of kept surfaces: 1 for a surface that
   * is only DOM, more for one that also holds a session in the host. The
   * Markdown and plain-text surfaces are kept without declaring it.
   */
  readonly parking?: { readonly weight: number };
  focus?(): void;
  /**
   * Opens the surface's own find bar, the one its editor offers inside the
   * text, and moves focus there. `false` where the current mode has none:
   * the shell then searches the note on its own.
   */
  find?(): boolean;
  /**
   * F6 inside the pane: moves the focus to the surface's next own zone (its
   * bar, its page) in the direction of `step`. From outside the surface it
   * enters at the first zone, or at the last one going back. `false` when no
   * zone is left that way, and the shell moves on to its own.
   */
  zone?(step: 1 | -1): boolean;
  /**
   * The surface keeps a history of its own places: a board's view jumps (T56).
   * Back and Forward ask the focused surface first, and the pane's own history
   * only when it answers `false` (nothing to go back to, or no history here).
   */
  readonly jumps?: { back(): boolean; forward(): boolean };
  /**
   * One step of the surface's own undo history, without moving the focus:
   * Ctrl+Z pressed on a button or a tab of a panel bound to this document
   * (find and replace, revisions, the inspector) while the focus is out of the
   * page (`ui/off-sheet-keys.ts`). `false` when there was nothing to undo or
   * the document cannot be written. A surface without it leaves those keys
   * alone, and so does `null`: the current mode has no history of its own
   * (the Script page of a `.js` file, whose history is the Source's).
   */
  history?(step: "undo" | "redo"): boolean | null;
  /**
   * The surface draws its own bar of commands (the document ribbon): the
   * shell's format bar then stays out of the way, while the selection
   * bubble and the `fub.editor.action` commands keep working.
   */
  readonly ownBar?: boolean;
  /**
   * The surface shows its own small bar beside the chosen text: the shell's
   * selection bubble then never does, whatever the settings say.
   */
  readonly ownMiniBar?: boolean;
  /** The page fits the pane, to its width or whole. */
  readonly paperFit?: SurfacePaperFit;
  /** The document's own tabs in the side panel. */
  readonly panels?: SurfacePanels;
  /** The document's entries in the status band. */
  readonly status?: SurfaceStatus;
  /**
   * The active cell of a grid: for a host that hides the formula bar, and to
   * land on a cell when the shell opens the sheet at one (T53).
   */
  readonly activeCell?: SurfaceActiveCellSource;
  /** The cells selected in a table or a Base, for the sum in the status band. */
  readonly cellSelection?: SurfaceCellSelectionSource;
  /** How far the document can be written, by its path. */
  readonly standing?: SurfaceStanding;
  /** The drawing's workspace: the band shows it next to the mode (T7). */
  readonly workspace?: SurfaceWorkspace;
  /**
   * Brings the view to a place in the document. `false` when this surface
   * cannot get there, so that the shell says it instead of doing nothing.
   */
  reveal?(location: SurfaceLocation): boolean;
  /**
   * Goes to page `page` (1-based) of a paged document already shown: a link
   * to `x.pdf#page=3` followed while its tab is the active one. A surface
   * without pages leaves it out.
   */
  showPage?(page: number): void;
  selections?(): EditorSelections | undefined;
  /**
   * A surface without text ranges says what it has selected here instead of
   * `selections`; `null` when nothing is.
   */
  selectedText?(): SelectedText | null;
  /**
   * The surface holds its document itself, with no text session of the shell:
   * a package (`.docx`) edited in its engine. A card that writes in it asks
   * here what it asks the text session of any other document.
   */
  readonly holding?: SurfaceHolding;
  setReadOnly?(readOnly: boolean): void;
  /// Montata in una scheda (`SurfaceMountContext.compact`), la scheda va a
  /// tutta pagina (`true`) o ne torna: la superficie offre il resto dei suoi
  /// strumenti, o torna a quelli della scheda (T46). Assente: la superficie
  /// è la stessa a ogni misura.
  setFullPage?(full: boolean): void;
  setTheme?(theme: Theme): void;
  /** The syntax the vault declares for this document (tags, wikilinks, ...). */
  setSyntaxForms?(forms: readonly SyntaxForm[]): void;
  /**
   * Writes references to other vault entries into the document, at the point
   * where they were dropped or else at the cursor. It is a user edit: it goes
   * to the session and into the local history. `false` when the surface cannot
   * write now (read-only, closed).
   */
  insertReferences?(references: readonly SurfaceReference[], at?: SurfacePoint): boolean;
  /**
   * Puts the cursor under `at` (client coordinates), as a click in the text
   * would, without focusing. `false`, changing nothing, when the point is not
   * on the editable text (outside the editor, or in a reading mode).
   */
  caretAt?(at: SurfacePoint): boolean;
  /** Mounts the document rendered for a presentation into `host`; returns its teardown. */
  mountPresentation?(host: HTMLElement): () => void;
  /**
   * The document has a print rendering worth offering. The core draws it from
   * the format's provider (`IndexQuery::RenderPrint`): a surface whose format
   * has no provider, or nothing to print, does not declare it.
   */
  readonly printable?: boolean;
  /**
   * The exports this document offers, in the order the chooser lists them.
   * The core runs one on the saved document and hands the file to the
   * activity panel, from which the user saves it where they choose.
   */
  readonly exports?: readonly SurfaceExport[];
  /**
   * The window the shell opens for «Esporta…» while it is available; the
   * chooser of `exports` otherwise.
   */
  readonly exportWindow?: SurfaceExportWindow;
  /**
   * The writing gestures this surface runs on its own text — bold, heading 2,
   * a table row — by the stable id the formatting bar and the
   * `fub.editor.action` intent name (`editor-actions.ts`). Only ids and
   * booleans cross it.
   */
  readonly editorActions?: SurfaceEditorActions;
  /**
   * The heading or block under the cursor, for «copy link to this point».
   * A block without an id receives one, written as a user edit; `null` where
   * there is nothing to link to, or when the id cannot be written now.
   */
  anchorHere?(): SurfaceAnchor | null;
  /**
   * The scroll position in document terms, for panes that scroll together
   * (two linked panes on the same document, Source beside Reading). Without
   * it the pane scrolls on its own.
   */
  readonly scrollLink?: SurfaceScrollLink;
  /**
   * What the right button offers at `at` (client coordinates), or at the
   * cursor when `at` is `null` (the Menu key, Shift+F10). The shell composes
   * the sections and draws the menu (`editor-menu.ts`); `null` leaves the
   * platform's own menu.
   */
  contextMenu?(at: SurfacePoint | null): SurfaceMenu | null;
  /**
   * The group of the block at `at`, or under the cursor when `at` is `null`,
   * for the format bar: its name («Compito») and the gestures of that block
   * (a due date, the language of a code block). `null` where there is no
   * such block: plain text, the cursor between two blocks, a selection over
   * more than one block. The shell draws it next to the fixed buttons
   * (`panels/format-bar.ts`), and asks again after a short pause when the
   * actions change, never at each keystroke. The surface declares the group:
   * no field of `CommandSpec` says it, and a plugin's command stays in the
   * general bar.
   */
  blockGroup?(at: SurfacePoint | null): SurfaceBlockGroup | null;
  /**
   * The mini toolbar for a surface with controls of its own (a Word document,
   * a sheet); without it the shell narrows the formatting bar.
   */
  miniBar?(): SurfaceMiniBar | null;
  /**
   * The commands this surface adds to the command palette while its pane has
   * the focus (a sheet's catalog commands). Read each time the palette opens;
   * an entry with `unavailable` is shown with that reason and not run.
   */
  paletteCommands?(): readonly SurfacePaletteCommand[];
  destroy(): void;
}

/**
 * The group of a block in the format bar. `items` are entries as in the
 * editor menu (`editor-menu.ts`): an id the shell resolves (an editor action
 * the surface knows, a command), or an item with its own name and gesture.
 * Items are read again when they are used, so a gesture always acts on the
 * block where the cursor is then; the shell redraws the group only when what
 * it shows changes. In read-only mode the surface leaves out what writes.
 */
export interface SurfaceBlockGroup {
  /** The kind of block, stable: `task`, `callout`, `table`, `code`... */
  readonly id: string;
  /** The name the bar shows before the gestures, in the UI language. */
  readonly label: string;
  readonly items: readonly SurfaceMenuEntry[];
  /**
   * What the block is writing now, shown after the name as a sheet's formula
   * bar (the active cell of a sheet card in a note, T43). `null`: nothing yet
   * (the slot stays); absent: the group has no such slot. Its text is updated
   * in place, without redrawing the group.
   */
  readonly context?: { readonly cell: string; readonly formula: string } | null;
}

/** A command a surface offers to the command palette. */
export interface SurfacePaletteCommand {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** The group the palette shows beside the title («Foglio»). */
  readonly group: string;
  /** Why it cannot run now, or `null` when it can. */
  readonly unavailable: string | null;
  run(): void;
}

/**
 * Where a surface is scrolled, in the coordinates every mode of the same
 * document shares: the source offset (UTF-16, LF-normalized) of the first
 * visible block, and that block's distance in pixels from the top.
 */
export interface SurfaceScrollPoint {
  readonly offset: number;
  readonly top: number;
}

export interface SurfaceScrollLink {
  /** The first visible block, or `null` when nothing is laid out. */
  point(): SurfaceScrollPoint | null;
  /** Scrolls to `point` without telling this surface's own listeners. */
  follow(point: SurfaceScrollPoint): void;
  /** Called when the user scrolls the surface; returns the disposer. */
  onScroll(listener: () => void): () => void;
}

/** A surface that edits the document text: what a text-backed format mounts. */
export type BufferedSurface = EditorSurface & { readonly buffer: SurfaceBuffer };

export interface SurfaceFactory {
  mount(profile: string, context: SurfaceMountContext): EditorSurface;
}

/**
 * A factory whose code arrives with an `import()`: the editor of a component
 * that may be switched off. The registry knows its family, profiles and
 * formats from the registration alone, and asks for the code only when a
 * document needs it (`load`); `mount` stays synchronous and refuses a factory
 * that has not arrived.
 */
export interface LazySurfaceFactory {
  load(): Promise<SurfaceFactory>;
}

export interface SurfaceRegistration {
  readonly owner: string;
  readonly family: SurfaceFamily;
  readonly defaultProfile: string;
  /** Every profile a binding or explicit override may select for this family. */
  readonly profiles?: readonly string[];
  readonly factory: SurfaceFactory | LazySurfaceFactory;
  readonly formats?: Readonly<Record<string, string>>;
  readonly sources?: Readonly<Partial<Record<SourceKind, string>>>;
  /**
   * Profile by name ending, for a kind of file that lives inside another
   * format: `{ ".excalidraw.md": "exv" }` shows that note as a drawing while
   * its `formatId` stays `markdown` (index and search unchanged). Checked
   * before the format binding, case-insensitive, on `documentId`; when the
   * owner unregisters, the format binding takes the file back.
   */
  readonly suffixes?: Readonly<Record<string, string>>;
  /**
   * Select a registered profile when the source binding alone is too broad, or
   * `null` when this binding does not show the requested document.
   */
  readonly selectSourceProfile?: (request: SurfaceRequest, fallback: string) => string | null;
  /**
   * The source view of a profile, by profile: the surface that shows the same
   * document as the text it is stored in, which the user may open in a tab in
   * place of this one («Apri come sorgente»). Opt-in: a profile without an
   * entry offers none. The view names a family, not a factory, so it may be
   * owned by someone else and registered later; the shell offers it only
   * while it resolves (`sourceView`).
   */
  readonly sourceViews?: Readonly<Record<string, SurfaceOverride>>;
}

/** A source view that resolves now: a registered family and one of its profiles. */
export interface SourceView {
  readonly family: SurfaceFamily;
  readonly profile: string;
}

export interface ResolvedSurface {
  readonly owner: string;
  readonly family: SurfaceFamily;
  readonly profile: string;
}

/**
 * One registration. A family may hold several, all of the same owner and
 * with profiles that do not overlap: the parts of an editor that different
 * components switch on (the board and the drawings in `canvas`, the PDF
 * profile of the viewer), each registered and unregistered on its own.
 */
interface RegistrationRecord extends SurfaceRegistration {
  readonly profileSet: ReadonlySet<string>;
  readonly formats: Readonly<Record<string, string>>;
  readonly sources: Readonly<Partial<Record<SourceKind, string>>>;
  readonly suffixes: Readonly<Record<string, string>>;
  readonly sourceViews: Readonly<Record<string, SurfaceOverride>>;
  /** The factory once its code has arrived; the factory itself when it is not lazy. */
  loaded: SurfaceFactory | null;
  loading: Promise<SurfaceFactory> | null;
}

interface Binding {
  readonly registration: RegistrationRecord;
  readonly profile: string;
}

interface MountedSurface {
  readonly registration: RegistrationRecord;
  readonly surface: EditorSurface;
  active: boolean;
}

export class SurfaceRegistrationConflict extends Error {
  constructor(
    readonly key: string,
    readonly existingOwner: string,
    readonly incomingOwner: string,
  ) {
    super(`surface registration ${key} is owned by ${existingOwner}, not ${incomingOwner}`);
    this.name = "SurfaceRegistrationConflict";
  }
}

function required(label: string, value: string): string {
  const normalized = value.trim();
  if (!normalized) throw new TypeError(`${label} must not be empty`);
  return normalized;
}

function isLazy(factory: SurfaceFactory | LazySurfaceFactory): factory is LazySurfaceFactory {
  return typeof (factory as Partial<LazySurfaceFactory>).load === "function";
}

/** Owns family bindings and every instance mounted through those bindings. */
export class DocumentSurfaceRegistry {
  /** The parts of each family, in registration order: the first one's default profile is the family's. */
  readonly #families = new Map<SurfaceFamily, RegistrationRecord[]>();
  readonly #formats = new Map<string, Binding>();
  readonly #sources = new Map<SourceKind, Binding>();
  readonly #suffixes = new Map<string, Binding>();
  readonly #mounted = new Set<MountedSurface>();

  register(registration: SurfaceRegistration): () => void {
    const owner = required("surface owner", registration.owner);
    const family = registration.family;
    const defaultProfile = required("surface default profile", registration.defaultProfile);
    const profiles = new Set<string>([defaultProfile]);
    for (const profile of registration.profiles ?? []) {
      profiles.add(required("surface profile", profile));
    }
    const formats = Object.fromEntries(
      Object.entries(registration.formats ?? {}).map(([format, profile]) => [
        required("format id", format),
        required(`profile for format ${format}`, profile),
      ]),
    );
    const sources = Object.fromEntries(
      Object.entries(registration.sources ?? {}).map(([source, profile]) => [
        source,
        required(`profile for source ${source}`, profile),
      ]),
    ) as Partial<Record<SourceKind, string>>;
    const suffixes = Object.fromEntries(
      Object.entries(registration.suffixes ?? {}).map(([suffix, profile]) => [
        required("name suffix", suffix).toLowerCase(),
        required(`profile for suffix ${suffix}`, profile),
      ]),
    );
    const sourceViews = Object.fromEntries(
      Object.entries(registration.sourceViews ?? {}).map(([profile, view]) => {
        const own = required("source view profile", profile);
        if (!profiles.has(own)) throw new TypeError(`source view of unregistered profile ${own}`);
        const target: SurfaceOverride = {
          family: required(`source view family of ${own}`, view.family),
          ...(view.profile === undefined ? {} : { profile: required(`source view profile of ${own}`, view.profile) }),
        };
        // A profile is not a view of itself: the command would remount the
        // same surface and call it something else.
        if (target.family === family && (target.profile ?? defaultProfile) === own) {
          throw new TypeError(`profile ${own} names itself as its source view`);
        }
        return [own, target];
      }),
    );
    for (const [binding, profile] of [
      ...Object.entries(formats).map(([key, value]) => [`format:${key}`, value] as const),
      ...Object.entries(sources).map(([key, value]) => [`source:${key}`, value] as const),
      ...Object.entries(suffixes).map(([key, value]) => [`suffix:${key}`, value] as const),
    ]) {
      if (!profiles.has(profile)) {
        throw new TypeError(`surface binding ${binding} selects unregistered profile ${profile}`);
      }
    }

    const parts = this.#families.get(family) ?? [];
    const occupiedFamily = parts[0];
    if (occupiedFamily && occupiedFamily.owner !== owner) {
      throw new SurfaceRegistrationConflict(`family:${family}`, occupiedFamily.owner, owner);
    }
    for (const profile of profiles) {
      if (parts.some((part) => part.profileSet.has(profile))) {
        throw new SurfaceRegistrationConflict(`profile:${family}/${profile}`, owner, owner);
      }
    }
    for (const format of Object.keys(formats)) {
      const occupied = this.#formats.get(format);
      if (occupied) {
        throw new SurfaceRegistrationConflict(`format:${format}`, occupied.registration.owner, owner);
      }
    }
    for (const source of Object.keys(sources) as SourceKind[]) {
      const occupied = this.#sources.get(source);
      if (occupied) {
        throw new SurfaceRegistrationConflict(`source:${source}`, occupied.registration.owner, owner);
      }
    }
    for (const suffix of Object.keys(suffixes)) {
      const occupied = this.#suffixes.get(suffix);
      if (occupied) {
        throw new SurfaceRegistrationConflict(`suffix:${suffix}`, occupied.registration.owner, owner);
      }
    }

    const record: RegistrationRecord = {
      owner,
      family,
      defaultProfile,
      profileSet: profiles,
      factory: registration.factory,
      formats,
      sources,
      suffixes,
      selectSourceProfile: registration.selectSourceProfile,
      sourceViews,
      loaded: isLazy(registration.factory) ? null : registration.factory,
      loading: null,
    };
    this.#families.set(family, [...parts, record]);
    for (const [format, profile] of Object.entries(formats)) {
      this.#formats.set(format, { registration: record, profile });
    }
    for (const [source, profile] of Object.entries(sources) as [SourceKind, string][]) {
      this.#sources.set(source, { registration: record, profile });
    }
    for (const [suffix, profile] of Object.entries(suffixes)) {
      this.#suffixes.set(suffix, { registration: record, profile });
    }

    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.#unregister(record);
    };
  }

  resolve(request: SurfaceRequest): ResolvedSurface | null {
    const binding = this.#binding(request);
    return binding ? this.#resolved(binding.registration, binding.profile) : null;
  }

  /**
   * Brings in the code of the surface `request` resolves to, when it comes
   * with an `import()`: after it, `mount` of the same request does not wait.
   * A surface already here, or no surface at all, resolves at once; a failed
   * import rejects, and the next call tries again.
   */
  async load(request: SurfaceRequest): Promise<void> {
    const binding = this.#binding(request);
    if (!binding) return;
    const record = binding.registration;
    if (record.loaded) return;
    const factory = record.factory;
    if (!isLazy(factory)) return;
    record.loading ??= factory.load().then(
      (loaded) => {
        record.loaded = loaded;
        return loaded;
      },
      (error: unknown) => {
        record.loading = null;
        throw error;
      },
    );
    await record.loading;
  }

  /**
   * Whether `mount` of `request` can run now, without `load` first: its
   * surface is already here, or there is no surface (and `mount` throws).
   */
  isLoaded(request: SurfaceRequest): boolean {
    const binding = this.#binding(request);
    return !binding || !!binding.registration.loaded;
  }

  /** The registration and profile `request` resolves to now. */
  #binding(request: SurfaceRequest): Binding | null {
    if (request.override) {
      const parts = this.#families.get(request.override.family);
      if (parts?.length) {
        const profile = request.override.profile ?? parts[0]!.defaultProfile;
        const part = this.#part(request.override.family, profile);
        if (part) return { registration: part, profile };
      }
    }
    const bySuffix = this.#suffixBinding(request.documentId) ?? this.#suffixBinding(request.contentSuffix);
    if (bySuffix) return bySuffix;
    if (request.formatId) {
      const exact = this.#formats.get(request.formatId);
      if (exact) return exact;
    }
    const source = this.#sources.get(request.sourceKind);
    const profile = source ? this.#sourceProfile(source, request) : null;
    if (source && profile !== null) {
      return { registration: this.#part(source.registration.family, profile)!, profile };
    }
    const error = this.#families.get("error")?.[0];
    return error ? { registration: error, profile: error.defaultProfile } : null;
  }

  /** The binding whose name ending `documentId` has (longest first), if any. */
  #suffixBinding(documentId: string | undefined): Binding | null {
    if (!documentId || this.#suffixes.size === 0) return null;
    const hash = documentId.indexOf("#");
    const name = (hash < 0 ? documentId : documentId.slice(0, hash)).toLowerCase();
    let best: [string, Binding] | null = null;
    for (const entry of this.#suffixes) {
      if (name.endsWith(entry[0]) && (!best || entry[0].length > best[0].length)) best = entry;
    }
    return best?.[1] ?? null;
  }

  /** The part of `family` that registered `profile`. */
  #part(family: SurfaceFamily, profile: string): RegistrationRecord | undefined {
    return this.#families.get(family)?.find((part) => part.profileSet.has(profile));
  }

  /**
   * The source view the document's own surface declares, with its profile
   * spelled out, or `null` when it declares none or the view does not resolve
   * now (its family unregistered, its profile unknown there). The request's
   * override is ignored: the view belongs to the surface the document gets
   * without one, so a tab already showing it can still name the way back.
   */
  sourceView(request: SurfaceRequest): SourceView | null {
    const natural = this.#binding({ ...request, override: undefined });
    const view = natural ? natural.registration.sourceViews[natural.profile] : undefined;
    if (!view) return null;
    const profile = view.profile ?? this.#families.get(view.family)?.[0]?.defaultProfile;
    if (profile === undefined || !this.#part(view.family, profile)) return null;
    return { family: view.family, profile };
  }

  /**
   * Whether a document can be shown from its bytes, without reading it as
   * text. The owner of the `bytes` source binding decides from the id alone:
   * it is the only place that classifies such a file, and the shell asks here
   * instead of guessing from the extension.
   */
  showsBytes(documentId: string): boolean {
    const source = this.#sources.get("bytes");
    return !!source && this.#sourceProfile(source, { formatId: null, sourceKind: "bytes", documentId }) !== null;
  }

  /**
   * Whether a file that no vault format serves opens in a pane at all: from
   * its bytes (an image, a PDF), or as text in a profile the `text` owner
   * chose for it (an SVG) rather than the generic one any text would get.
   * The explorer asks here; a file only the generic profile would take stays
   * one the shell does not offer to open.
   */
  opensWithoutFormat(documentId: string): boolean {
    if (this.showsBytes(documentId)) return true;
    const text = this.#sources.get("text");
    if (!text) return false;
    const profile = this.#sourceProfile(text, { formatId: null, sourceKind: "text", documentId });
    return profile !== null && profile !== text.profile;
  }

  /**
   * The profile the source binding selects, among every profile its family
   * registers now: the owner of a binding may choose a profile another part
   * of its family brought.
   */
  #sourceProfile(source: Binding, request: SurfaceRequest): string | null {
    const selected = source.registration.selectSourceProfile;
    const profile = selected ? selected(request, source.profile) : source.profile;
    if (profile !== null && !this.#part(source.registration.family, profile)) {
      throw new Error(`surface owner ${source.registration.owner} selected unregistered profile ${profile}`);
    }
    return profile;
  }

  mount(request: SurfaceRequest, context: SurfaceMountContext): EditorSurface {
    const binding = this.#binding(request);
    if (!binding) {
      throw new Error(
        `no surface for format ${request.formatId ?? "unknown"} and source ${request.sourceKind}`,
      );
    }
    const resolved = this.#resolved(binding.registration, binding.profile);
    const registration = binding.registration;
    const factory = registration.loaded;
    if (!factory) {
      throw new Error(`surface ${resolved.owner} for ${resolved.family}/${resolved.profile} is not loaded`);
    }
    const surface = factory.mount(resolved.profile, context);
    if (surface.family !== resolved.family || surface.profile !== resolved.profile) {
      surface.destroy();
      throw new Error(
        `surface factory ${resolved.owner} returned ${surface.family}/${surface.profile}, expected ${resolved.family}/${resolved.profile}`,
      );
    }
    const modeIds = new Set<string>();
    for (const mode of surface.modes) {
      const id = required("surface mode id", mode.id);
      if (modeIds.has(id)) {
        surface.destroy();
        throw new Error(`surface ${surface.surfaceId} declares mode ${id} more than once`);
      }
      modeIds.add(id);
    }
    if (modeIds.size === 0) {
      surface.destroy();
      throw new Error(`surface ${surface.surfaceId} declares no modes`);
    }
    // The family may have been unregistered while the factory ran.
    if (!this.#families.get(registration.family)?.includes(registration)) {
      surface.destroy();
      throw new Error(`surface family ${resolved.family} was unregistered before mount`);
    }
    const mounted: MountedSurface = { registration, surface, active: true };
    this.#mounted.add(mounted);
    return this.#ownedSurface(mounted);
  }

  #resolved(registration: RegistrationRecord, profile: string): ResolvedSurface {
    return {
      owner: registration.owner,
      family: registration.family,
      profile,
    };
  }

  #ownedSurface(mounted: MountedSurface): EditorSurface {
    const registry = this;
    return new Proxy(mounted.surface, {
      get(target, property, receiver) {
        if (property !== "destroy") return Reflect.get(target, property, receiver);
        return () => {
          if (!mounted.active) return;
          mounted.active = false;
          registry.#mounted.delete(mounted);
          target.destroy();
        };
      },
    });
  }

  #unregister(registration: RegistrationRecord): void {
    const parts = this.#families.get(registration.family)?.filter((part) => part !== registration) ?? [];
    if (parts.length) this.#families.set(registration.family, parts);
    else this.#families.delete(registration.family);
    for (const format of Object.keys(registration.formats)) {
      if (this.#formats.get(format)?.registration === registration) this.#formats.delete(format);
    }
    for (const source of Object.keys(registration.sources) as SourceKind[]) {
      if (this.#sources.get(source)?.registration === registration) this.#sources.delete(source);
    }
    for (const suffix of Object.keys(registration.suffixes)) {
      if (this.#suffixes.get(suffix)?.registration === registration) this.#suffixes.delete(suffix);
    }

    const failures: unknown[] = [];
    for (const mounted of [...this.#mounted]) {
      if (mounted.registration !== registration) continue;
      this.#mounted.delete(mounted);
      mounted.active = false;
      try {
        mounted.surface.destroy();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) throw new AggregateError(failures, `failed to destroy surfaces owned by ${registration.owner}`);
  }
}

export interface SurfaceCallbacks {
  /// `documentId`: the document of the surface that wrote, from a surface
  /// that may be kept aside (`EditorSurface.parking`): its change belongs to
  /// that document even when the pane already shows another one.
  onChange(paneId: string, change: EditorChange, documentId?: string): void;
  onSelectionChange(paneId: string): void;
  /// Una superficie montata che scopre dopo, da sola, di non poter tenere il
  /// testo (una lavagna rotta che arriva mentre il nucleo si carica): il
  /// riquadro passa alla superficie d'errore, come quando `setDoc` lancia.
  onFail?(paneId: string, error: unknown): void;
}
