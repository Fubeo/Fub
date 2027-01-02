// La superficie del disegno: il profilo `vector` della famiglia `canvas`
// (ADR 0203). Monta l'editor degli strumenti su un file .svg di FubDraw e lo
// tiene allineato alla `DocumentSession` come ogni superficie col buffer: un
// gesto esce come `{ text, operation, origin }`, e un testo che arriva da
// fuori ricostruisce la scena senza perdere annulla e ripeti.
//
// Due modalità, Disegno (`draw`, col ruolo `live_preview`) e Lettura (`read`,
// `reading`). In Lettura il documento intero è un `<img>` da un blob, e niente
// del file entra nel DOM vivo.
//
// La Lettura dice anche a parole che cosa c'è: la descrizione del disegno
// accanto all'immagine, e l'elenco degli oggetti in albero, chiuso finché non
// lo si apre e costruito soltanto allora (`describe.ts`). I collegamenti, che
// nell'immagine non si toccano, sono una riga di pulsanti che aprono le note;
// le connessioni, le linee che uniscono due oggetti, un elenco di «da dove a
// dove», con l'etichetta della linea.
//
// I collegamenti del disegno sono `a` con un `href` relativo al disegno: la
// shell sceglie la nota e la apre (`onPickLink`, `onOpenPath`), e la
// superficie scrive il riferimento come lo scrive il kernel quando lo
// riscrive dopo un rename.
//
// Le immagini del vault sono `image` con un `href` scritto allo stesso modo:
// la shell le risolve, le apre e ne sceglie una da inserire (`images`). Sul
// foglio il painter le mostra con l'URL che la shell apre; in Lettura, dove
// l'`<img>` non carica niente da fuori, entrano nell'immagine coi loro byte
// (`read-images.ts`).
//
// I file di caratteri del vault sono caratteri che i testi del disegno
// possono nominare: la shell li elenca e li legge (`vaultFonts`), e sul
// foglio, in Lettura e nell'anteprima dell'export valgono come nell'export
// (`fonts/vault.ts`). Un carattere che il disegno non può caricare lo dice un
// avviso, una volta per famiglia.
//
// Lo spazio di lavoro dell'editor è l'impostazione del vault `draw.workspace`,
// con gli strumenti della colonna in `draw.toolbar`, e la griglia l'ultima
// scelta su questa macchina (`preferences.ts`): la superficie li legge quando
// nasce, segue lo spazio finché vive, scrive quello che chi disegna sceglie
// dal menu, e ricorda la griglia. Così i suggerimenti brevi: se si mostrano,
// e quelli già visti.
//
// In Disegno il documento può non essere modificabile, e la modalità del
// riquadro non cambia per questo (`docs/product/drawing.md`):
// - un SVG estraneo è l'immagine inerte del documento intero, con «Modifica»,
//   che applica `adopt` nell'editor: l'editor c'è già, nascosto, così
//   l'adozione è un passo di annulla, e annullarla riporta all'immagine;
// - un documento in sola lettura (un DOCTYPE, una versione futura, un file
//   troppo grande) è l'immagine inerte del documento intero, col motivo;
// - un file che non si legge come scena è il motivo e basta: il testo lo
//   mostra «Apri come sorgente».

import { errorText } from "../../host/errors";
import { api } from "../../host/ipc";
import { beforeSwitchOff } from "../../state/before-switch-off";
import { documentSessions } from "../../state/document-session";
import { onLanguage, resolvedLanguage, t, type Key } from "../../i18n/strings";
import { relativeRef, resolveAgainst } from "../../rules/mirrored";
import { focusZone, identifier } from "../../ui/a11y";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { notify } from "../../ui/notify";
import type { EditorRange, EditorSelections, EditorSurface, SelectedText, SurfaceExportWindow, SurfaceMountContext } from "../core/registry";
import type { EditorChange } from "../core/text-operation";
import type { DrawingLink } from "./vector-source";
import { imageInfo, svgSize } from "../media/image-view";
import { mountZoomView, type ZoomView } from "../media/zoom-view";
import { drawPaperTone, holdPaper, onPaperChange } from "../pdf/paper";
import { countObjects, describe, keyOf, linkName, outline, sceneTargets, type GroupPieces, type LinkTargets, type OutlineNode } from "./describe";
import { familyKey } from "./fonts/faces";
import { DrawingFonts, markupFonts, vaultFontsOf, type FontNotes, type VaultFontPort } from "./fonts/vault";
import { VECTOR_EXPORTS, VECTOR_MODES, VECTOR_PROFILE } from "./modes";
import {
  currentGrid,
  currentBarra,
  currentPreciseCursors,
  currentRecentColors,
  currentSuggested,
  currentWorkspace,
  readExportMemory,
  readGrid,
  readBarra,
  readPreciseCursors,
  readRecentColors,
  readSavedPens,
  saveSavedPens,
  watchSavedPens,
  currentSavedPens,
  saveExportMemory,
  saveGrid,
  saveBarra,
  savePreciseCursors,
  saveRecentColors,
  saveSuggested,
  saveToolbar,
  saveWorkspace,
  saveSavedWorkspaces,
  switchSuggestions,
  watchWorkspace,
  watchSuggested,
  type WorkspaceChoice,
} from "./preferences";
import { createWorkspaceBand } from "./workspace-band";
import { SceneEngine } from "./scene/engine";
import { MAX_EDIT_BYTES, MAX_ELEMENTS, readScene, ReadError, type ReadOnly } from "./scene/read";
import { SourceText } from "./scene/text";
import { href as parseHref } from "./scene/values";
import { parseXml, XmlError } from "./scene/xml";
import { linkTarget, nodeOf } from "./tools/arrange";
import { bodyItems } from "./tools/body-pieces";
import { createDrawEditor, type DrawEditor, type DrawExport, type DrawImages, type DrawLinks, type DrawPlace, type SpazioSalvatoLayout } from "./tools/editor";
import { cardChrome, inspectorChrome, type InspectorChrome } from "./tools/editor/chrome/hosts";
import { exportDialog } from "./tools/export-dialog";
import { asking, type ExportAsk } from "./tools/export-plan";
import { featuresFor, type ToolId, type Workspace } from "./tools/registry";
import { DISEGNO_COMPLETO } from "./tools/editor/chrome/workspace";
import { imageDataUri, imageRefs, READ_IMAGE_BYTES, type ImageRef } from "./read-images";
import { fontSheets, picture, type FontSheets } from "./picture";
import { noteSceneChange, offerStage } from "./live/registry";
import { motoreDa, type MotoreAperto } from "./motore/gesti";
import { InViaggio } from "./motore/in-viaggio";
import { apriSessione } from "./motore/sessione";
import { cellaLivelloDi } from "./livello-corrente";
import { drawStanding, MOTORE_VETTORIALE } from "./motore/standing";
import { components, onComponents } from "../../state/components";
import { showComponent } from "../../ui/commands";
import { openHintSource } from "../core/hints";
import { drawingHints, typesHere } from "./hints";

type VectorMode = "draw" | "read";

/// Lo spazio di lavoro di un disegno in una scheda (T46): la penna, le forme e
/// il testo, coi pulsanti grandi. Il resto si trova aprendo il disegno.
const CARD_WORKSPACE: Workspace = "simple";

export interface VectorSurfaceOptions {
  onChange(change: EditorChange): void;
  onSelectionChange(): void;
  /// Apre il percorso `path` com'è scritto nel disegno, relativo al disegno o
  /// dalla radice del vault: la shell lo risolve. Lancia se non ci riesce.
  onOpenPath?(path: string): Promise<void>;
  /// Chiede il documento del vault a cui porta un collegamento; `current` è
  /// l'`href` di quello che si cambia, `null` per uno nuovo. Torna il suo
  /// `DocId`, o `null` se chi disegna rinuncia.
  onPickLink?(current: string | null): Promise<string | null>;
  /// Le immagini del vault, che la shell risolve dal disegno.
  images?: VectorImages;
  /// I caratteri dell'app per la Lettura, che da un `img` non li caricherebbe;
  /// di partenza quelli dell'app stessa.
  fonts?: FontSheets;
  /// I caratteri del vault, che la shell elenca e legge.
  vaultFonts?: VaultFontPort;
  /// Apre la finestra «Esporta» della shell.
  onExport?(): void;
  /// Mostra o nasconde l'ispettore dello Scrittoio, dove stanno i pannelli del disegno.
  onToggleInspector?(): void;
  /// «Mostra» nell'avviso di un sorgente rotto: passa alla modalità Sorgente.
  /// Assente in una scheda, che non la offre.
  onShowSource?(): void;
  /// «Sorgente accanto» del vassoio: apre il testo del file in un riquadro a
  /// destra (`shell.doc.source.side`). Assente in una scheda.
  onSourceBeside?(): void;
}

/// Le immagini del vault di un disegno: `path` è l'`href` com'è scritto nel
/// disegno, relativo al disegno o dalla radice del vault.
export interface VectorImages {
  /// L'URL dell'immagine `path`, aperto nella vita che riceve; `null` se non
  /// si risolve.
  url(path: string, life: Lifetime): Promise<string | null>;
  /// I byte dell'immagine `path`, col loro tipo; `null` se non si risolve, o
  /// se pesa più di `limit` byte, che allora non si leggono.
  read(path: string, limit?: number): Promise<Blob | null>;
  /// Chiede un'immagine del vault da mettere nel disegno; torna il suo
  /// `DocId`, o `null` se chi disegna rinuncia.
  pick?(): Promise<string | null>;
}

/// L'`href` con cui il disegno `drawing` porta al documento `doc`: relativo
/// alla cartella del disegno, come lo scrive il kernel. Se il primo segmento
/// si leggerebbe come uno schema (`nota:1.md`), con `./` davanti, che non
/// cambia la destinazione.
export function linkHref(drawing: string, doc: string): string {
  const ref = relativeRef(drawing, doc);
  return parseHref(ref).kind === "vault" ? ref : `./${ref}`;
}

/// Come si apre un testo: una scena da modificare (anche estranea), un
/// documento da guardare soltanto, o un file che non è una scena.
export type Opened =
  | { readonly kind: "scene"; readonly engine: SceneEngine }
  | { readonly kind: "inert"; readonly engine: SceneEngine }
  | { readonly kind: "unreadable"; readonly error: ReadError };

export function open(text: string): Opened {
  try {
    const engine = SceneEngine.open(text);
    return engine.model === null ? { kind: "inert", engine } : { kind: "scene", engine };
  } catch (error) {
    if (error instanceof ReadError) return { kind: "unreadable", error };
    throw error;
  }
}

/// Perché `text` non si legge tutto, o `null`. Un file oltre
/// [`MAX_EDIT_BYTES`] si apre leggendone solo la testa (§11): un errore più in
/// là non si vede, e il testo si aprirebbe come documento da guardare. Dove
/// c'è un disegno buono da tenere lo si legge tutto, una volta.
function wholeTextError(text: string): ReadError | null {
  const source = new SourceText(text);
  if (source.byteLength <= MAX_EDIT_BYTES) return null;
  try {
    parseXml(source, false);
    return null;
  } catch (error) {
    if (error instanceof XmlError) return new ReadError("malformed", error.offset, error.kind);
    throw error;
  }
}

const READ_ONLY: Readonly<Record<ReadOnly, Key>> = {
  doctype: "vector.read_only.doctype",
  encoding: "vector.read_only.encoding",
  "invalid-version": "vector.read_only.invalid_version",
  "future-version": "vector.read_only.future_version",
  "duplicate-id": "vector.read_only.duplicate_id",
  "too-large": "vector.read_only.too_large",
  "too-many-elements": "vector.read_only.too_many_elements",
};

/// Perché il documento si guarda soltanto, a parole: il primo motivo, che la
/// scena elenca in un ordine fisso.
export function readOnlyText(reason: ReadOnly): string {
  const numbers = new Intl.NumberFormat(resolvedLanguage());
  if (reason === "too-large") return t(READ_ONLY[reason], { limit: `${numbers.format(MAX_EDIT_BYTES / (1024 * 1024))} MiB` });
  if (reason === "too-many-elements") return t(READ_ONLY[reason], { limit: numbers.format(MAX_ELEMENTS) });
  return t(READ_ONLY[reason]);
}

export function unreadableText(error: ReadError): string {
  const reason = error.kind === "malformed"
    ? t("vector.unreadable.malformed", { offset: new Intl.NumberFormat(resolvedLanguage()).format(error.offset) })
    : t("vector.unreadable.not_svg");
  return t("vector.unreadable", { reason, command: t("commands.doc.source.open") });
}

/// La riga (da 1) del byte UTF-8 `offset` di `text`: `ReadError` conta i
/// byte, non i caratteri (`scene/read.ts`).
export function lineOfByte(text: string, offset: number): number {
  const bytes = new TextEncoder().encode(text);
  const end = Math.max(0, Math.min(offset, bytes.length));
  let line = 1;
  for (let index = 0; index < end; index++) if (bytes[index] === 0x0a) line++;
  return line;
}

export function fileName(id: string): string {
  return id.split("/").pop() || id;
}

/// Dove portano i collegamenti di `engine`: dal modello, se c'è; da una
/// lettura del testo per un documento in sola lettura.
function targetsOf(engine: SceneEngine): LinkTargets {
  const model = engine.model;
  if (model !== null) return (item) => linkTarget(nodeOf(model, item));
  return sceneTargets(readScene(engine.text));
}

/// I pezzi dei gruppi che il motore ha riscritto, se il documento ha un
/// modello: uno che si guarda soltanto non ne ha.
function piecesOf(engine: SceneEngine): GroupPieces {
  const model = engine.model;
  return (item) => (model === null ? [] : bodyItems(model, nodeOf(model, item), item));
}

/// I percorsi dei collegamenti di `nodes`, una volta ciascuno, nell'ordine
/// del disegno.
function linkTargetsIn(nodes: readonly OutlineNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.target !== null && !out.includes(node.target)) out.push(node.target);
    linkTargetsIn(node.children, out);
  }
  return out;
}

/// I connettori di `nodes` agganciati a due oggetti, nell'ordine del disegno.
function joinedIn(nodes: readonly OutlineNode[], out: OutlineNode[] = []): OutlineNode[] {
  for (const node of nodes) {
    if (node.joined !== null) out.push(node);
    joinedIn(node.children, out);
  }
  return out;
}

/// Gli oggetti in elenchi annidati, come l'albero dell'editor.
function objectList(nodes: readonly OutlineNode[]): HTMLUListElement {
  const list = document.createElement("ul");
  for (const node of nodes) {
    const item = document.createElement("li");
    item.textContent = describe(node);
    if (node.children.length > 0) item.append(objectList(node.children));
    list.append(item);
  }
  return list;
}

/// La superficie del disegno, col legame per «Sorgente» (`vector-source.ts`).
export interface VectorSurface extends EditorSurface {
  readonly drawing: DrawingLink;
}

export function mountVectorSurface(context: SurfaceMountContext, options: VectorSurfaceOptions): VectorSurface {
  const life = openLifetime();
  /// Il nome del disegno adesso: rinominato, resta montato (`followRename`).
  let documentId = context.documentId;
  /// Montata in una scheda (T46, la nota): gli strumenti in una fila sopra il
  /// foglio, lo spazio Semplice con la barra della selezione, niente «Esporta»
  /// e niente pannelli nell'ispettore, che è della nota; lo spazio e la
  /// colonna scelti per i disegni non si leggono e non si scrivono.
  const compact = context.compact === true;
  /// Lo spazio della scheda: il Semplice, o il Completo a tutta pagina.
  let cardWorkspace: Workspace = CARD_WORKSPACE;
  const root = document.createElement("div");
  root.className = "vector-surface";
  if (compact) root.dataset.compact = "";
  const notice = document.createElement("div");
  notice.className = "vector-notice";
  // Cortese: dice com'è il documento appena aperto, non è un allarme.
  notice.setAttribute("role", "status");
  const noticeText = document.createElement("p");
  noticeText.className = "vector-notice-text";
  const adoptButton = document.createElement("button");
  adoptButton.type = "button";
  adoptButton.className = "primary vector-notice-action";
  // «Mostra», quando il testo si è rotto dopo una scena buona: porta alla
  // modalità Sorgente, dove sta l'errore. Un pulsante suo, per non intrecciare
  // due gesti in un solo ascoltatore.
  const showSourceButton = document.createElement("button");
  showSourceButton.type = "button";
  showSourceButton.className = "vector-notice-action";
  showSourceButton.hidden = true;
  notice.append(noticeText, adoptButton, showSourceButton);
  const drawHost = document.createElement("div");
  drawHost.className = "vector-draw";
  const readHost = document.createElement("div");
  readHost.className = "vector-read";
  // Sotto l'immagine, il disegno a parole.
  const about = document.createElement("div");
  about.className = "vector-about";
  const aboutDesc = document.createElement("p");
  aboutDesc.className = "vector-about-desc";
  aboutDesc.id = identifier("vector-desc");
  const aboutObjects = document.createElement("details");
  aboutObjects.className = "vector-about-objects";
  const aboutSummary = document.createElement("summary");
  aboutObjects.append(aboutSummary);
  // I collegamenti, che nell'immagine non si toccano: un pulsante per nota.
  const aboutLinks = document.createElement("nav");
  aboutLinks.className = "vector-about-links";
  aboutLinks.hidden = true;
  const aboutLinksTitle = document.createElement("span");
  aboutLinksTitle.className = "vector-about-links-title";
  aboutLinksTitle.id = identifier("vector-links");
  aboutLinks.setAttribute("aria-labelledby", aboutLinksTitle.id);
  const aboutLinksList = document.createElement("ul");
  aboutLinks.append(aboutLinksTitle, aboutLinksList);
  // Le connessioni, che nell'immagine sono linee: da dove a dove, a parole.
  const aboutConnections = document.createElement("div");
  aboutConnections.className = "vector-about-connections";
  aboutConnections.hidden = true;
  const aboutConnectionsTitle = document.createElement("span");
  aboutConnectionsTitle.className = "vector-about-connections-title muted";
  aboutConnectionsTitle.id = identifier("vector-connections");
  const aboutConnectionsList = document.createElement("ul");
  aboutConnectionsList.setAttribute("aria-labelledby", aboutConnectionsTitle.id);
  aboutConnections.append(aboutConnectionsTitle, aboutConnectionsList);
  about.append(aboutDesc, aboutLinks, aboutConnections, aboutObjects);
  root.append(notice, drawHost, readHost);
  context.parent.append(root);

  let mode: VectorMode = "draw";
  let readOnly = false;
  /// Il testo grezzo del documento, coi terminatori del file.
  let text = "";
  let opened: Opened | null = null;
  /// Perché il testo di adesso non si legge, quando prima c'era una scena:
  /// il disegno resta all'ultima versione buona, `goodText`.
  let broken: ReadError | null = null;
  /// Il testo dell'ultima scena mostrata.
  let goodText = "";
  let editor: DrawEditor | null = null;
  let editorLife: Lifetime | null = null;
  /// I pannelli dell'editor di adesso, nell'ispettore dello Scrittoio (C1).
  let chrome: InspectorChrome | null = null;
  const panelListeners = new Set<() => void>();
  const pendingListeners = new Set<(on: boolean) => void>();
  const pendingChanged = (on: boolean): void => {
    if (on) inViaggio.scritto();
    for (const listener of [...pendingListeners]) listener(on);
  };
  const panelReveals = new Set<(id: string) => void>();
  /// Vero se l'ispettore ha le schede del disegno: con l'editor e il foglio
  /// in vista.
  let tabsOffered = false;
  /// Che cosa esportare, chiesto dall'editor per la prossima apertura della
  /// finestra «Esporta».
  let exportAsked: ExportAsk | null = null;
  const panelsChanged = (): void => {
    for (const listener of [...panelListeners]) listener();
  };
  /// Chi ascolta la banda di stato (E1).
  const statusListeners = new Set<() => void>();
  /// Il testo di adesso non si legge come disegno, dall'inizio o dopo una scena.
  const unreadable = (): boolean => broken !== null || opened?.kind === "unreadable";
  let saidUnreadable = false;
  const statusChanged = (): void => {
    for (const listener of [...statusListeners]) listener();
    hints?.changed();
  };
  /// La riga dei suggerimenti (E6): i tasti della modalità di adesso, finché
  /// il fuoco è nel disegno. La scheda di una nota non la apre: lì la riga è
  /// di chi ospita la scheda.
  const hints = compact ? null : openHintSource(() => {
    const active = document.activeElement;
    if (!root.isConnected || !root.contains(active) || typesHere(active)) return null;
    const drawing = !drawHost.hidden && editor !== null ? editor : null;
    if (drawing === null && readHost.hidden) return null;
    const facts = drawing?.hintFacts() ?? null;
    // In sola lettura i tasti della Modifica non partono: la riga tace.
    if (facts !== null && !facts.editable) return null;
    const engineTool = drawing?.engineTool ?? null;
    return drawingHints({
      ...(facts === null ? {} : { claims: facts.claims, letters: facts.letters, grid: facts.grid }),
      mode: drawing === null ? "read" : "draw",
      workspace: drawing?.workspace ?? workspace.workspace,
      engineTool,
      busy: engineTool !== null && drawing!.statoStrumento(engineTool)?.busy === true,
      selected: (drawing?.selection.length ?? 0) > 0,
    });
  });
  if (hints !== null) {
    life.add(() => hints.close());
    life.listen(root, "focusin", () => hints.changed(true));
    life.listen(root, "focusout", () => hints.changed());
    life.listen(root, "pointerup", () => hints.changed());
    life.listen(root, "keyup", () => hints.changed());
  }
  let view: ZoomView | null = null;
  let shownUrl: string | null = null;
  /// Il testo che l'immagine mostra: non si ridisegna uguale.
  let shownText: string | null = null;
  /// Il testo di cui l'elenco degli oggetti è disegnato.
  let listedText: string | null = null;
  /// I collegamenti della Lettura, e il testo e la lingua di cui sono
  /// disegnati.
  let linkedText: string | null = null;
  let linkedLanguage: string | null = null;
  /// Le connessioni della Lettura, e il testo e la lingua di cui sono
  /// disegnate.
  let connectedText: string | null = null;
  let connectedLanguage: string | null = null;
  /// Lo spazio di lavoro, la colonna e la griglia dell'editor: quelli
  /// dell'ultima lettura, finché non arriva quella di questa superficie.
  let workspace = currentWorkspace();
  let grid = currentGrid();
  /// «Usa cursori di precisione»: la scelta dell'ultima lettura, finché non arriva quella di questa superficie.
  let preciseCursors = currentPreciseCursors();
  /// Chi disegna l'ha già scelta qui: la lettura non la riporta indietro.
  let preciseCursorsChosen = false;
  /// Barra fluttuante o colonna (≡ › «Barra fluttuante»): l'ultima lettura, finché non arriva questa.
  let barra = currentBarra();
  let barraChosen = false;
  /// Chi disegna ha già scelto la griglia qui: la lettura non la riporta
  /// indietro.
  let gridChosen = false;
  /// I colori recenti, come la griglia.
  let colors = currentRecentColors();
  let colorsChosen = false;
  /// Le penne salvate, come i colori.
  let pens = currentSavedPens();
  /// I suggerimenti, come il livello.
  let suggested = currentSuggested();

  // --- I collegamenti -------------------------------------------------------

  /// Apre il collegamento `href`; se non si apre, lo dice.
  const openLink = (href: string): void => {
    const open = options.onOpenPath;
    if (open === undefined) return;
    void Promise.resolve()
      .then(() => open(href))
      .catch((error: unknown) => notify(t("preview.open_failed", { page: linkName(href), reason: errorText(error) }), "guasto"));
  };

  /// Chi sceglie e apre le note dei collegamenti dell'editor, se la shell lo
  /// sa fare.
  const pick = options.onPickLink;
  const links: DrawLinks | undefined =
    pick === undefined || options.onOpenPath === undefined
      ? undefined
      : {
          choose: async (current) => {
            try {
              const doc = await pick(current);
              return doc === null ? null : linkHref(documentId, doc);
            } catch (error) {
              notify(errorText(error), "guasto");
              return null;
            }
          },
          open: openLink,
        };

  /// Le immagini del vault per l'editor: le apre e le legge la shell, e
  /// quella scelta si scrive relativa al disegno, come un collegamento.
  const imagePort = options.images;
  const pickImage = imagePort?.pick;
  const images: DrawImages | undefined = imagePort === undefined
    ? undefined
    : {
        url: (path, owner) => imagePort.url(path, owner),
        read: (path) => imagePort.read(path),
        ...(pickImage === undefined
          ? {}
          : {
              choose: async () => {
                try {
                  const doc = await pickImage();
                  return doc === null ? null : linkHref(documentId, doc);
                } catch (error) {
                  notify(errorText(error), "guasto");
                  return null;
                }
              },
            }),
      };

  /// Dove sta il disegno nel vault: gli `href` che gli appunti portano da un
  /// disegno all'altro si leggono e si riscrivono da qui.
  const place: DrawPlace = {
    locate: (href) => resolveAgainst(documentId, href),
    refer: (doc) => linkHref(documentId, doc),
  };

  life.listen(aboutLinksList, "click", (event) => {
    const control = event.target instanceof Element ? event.target.closest("button") : null;
    if (control instanceof HTMLButtonElement && control.dataset.href !== undefined) openLink(control.dataset.href);
  });

  // --- I caratteri che mancano ----------------------------------------------

  /// Le famiglie che il disegno ha già detto di non poter caricare.
  const saidFonts = new Set<string>();

  /// Dice, una volta per famiglia, le famiglie del vault che i testi del
  /// disegno nominano e che non si caricano: non ci sono, superano il tetto
  /// o il browser non le legge. I testi usano altri caratteri, come l'export.
  function sayFonts(notes: FontNotes): void {
    const fresh = [...notes.missing, ...notes.over, ...notes.failed].filter((name) => !saidFonts.has(familyKey(name)));
    if (fresh.length === 0) return;
    for (const name of fresh) saidFonts.add(familyKey(name));
    const families = new Intl.ListFormat(resolvedLanguage(), { type: "conjunction" }).format(fresh);
    notify(t("vector.fonts.missing", { name: drawingName(), families }), "info");
  }

  // --- L'editor -------------------------------------------------------------

  /// Il motore del disegno (K5), aperto la prima volta che l'editor si
  /// monta su un documento della `DocumentSession`, e chiuso con la
  /// superficie. In tutti e due gli spazi di lavoro: gli strumenti del
  /// disegno sono gli stessi. Senza sessione del documento, il motore non
  /// si apre e gli strumenti fanno da sé.
  ///
  /// Una sessione nuova a ogni riapertura (il motore riacceso, «Riprova»):
  /// col nome e il testo che il documento ha in quel momento. La pagina
  /// Componenti la segue: la riga del motore spenta chiude la sessione e lo
  /// dice subito; riaccesa, il disegno torna al motore senza riaprire il
  /// file. La sessione finisce con la superficie, o con la
  /// `DocumentSession` (il file cancellato, il vault chiuso o cambiato); con
  /// il file rinominato resta.
  let motore: MotoreAperto | null = null;
  const inViaggio = new InViaggio();
  const openMotore = (): MotoreAperto | null => {
    if (motore !== null) return motore;
    const session = documentSessions.get(documentId);
    if (session === undefined) return null;
    const vault = documentSessions.vaultFor(documentId) ?? null;
    const opened = motoreDa(() => apriSessione(api, session.id, session.text(), session, { vault, inViaggio }), inViaggio);
    motore = opened;
    // Le parti che restano come sono si sanno col motore aperto: il chip lo
    // segue.
    life.add(opened.quandoCambia(() => standing.changed()));
    standing.changed();
    // Spento, il motore ha già chiuso ciò che aveva aperto: si registra prima.
    life.add(beforeSwitchOff(MOTORE_VETTORIALE, () => documentSessions.recordHeld(session.id)));
    life.add(onComponents((next) => {
      // La mappa di un altro vault non dice niente di questo disegno.
      if (vault !== null && next.root !== vault) return;
      if (!next.on(MOTORE_VETTORIALE)) opened.spento();
      else if (opened.assente()?.perche === "spento") opened.riapri();
      // La mappa dice anche se questa versione ha il motore: il chip la
      // rilegge.
      standing.changed();
    }));
    return opened;
  };
  life.add(() => {
    void motore?.chiudi();
    motore = null;
  });

  /// Il chip del disegno (T21, T23): le parti del motore sulla scena che si
  /// modifica adesso, o il motore spento o fermo, con «Accendi…» (la riga del
  /// motore nella pagina Componenti, se questa versione lo ha) e «Riprova».
  /// Il foglio nascosto (in Lettura, un SVG estraneo o in sola lettura) e la
  /// scrittura tolta non ne hanno: lì parla l'avviso della superficie. Si
  /// aggiorna a ogni `paint()`, a ogni cambio del motore e della mappa dei
  /// componenti.
  const standing = drawStanding({
    motore: () => motore,
    editable: () => !drawHost.hidden && !readOnly && editor !== null,
    scene: () => (drawHost.hidden || readOnly || editor === null ? null : editor.engine.scene()),
    reveal: (offset) => {
      if (drawHost.hidden || editor === null || !editor.reveal(offset)) return false;
      editor.focus();
      return true;
    },
    inBuild: (id) => {
      const known = components();
      // La mappa di un altro vault, o nessuna: non si sa, e il motore c'è.
      const vault = documentSessions.vaultFor(documentId) ?? null;
      if (known === null || known.map === null || (vault !== null && known.root !== vault)) return true;
      return known.row(id) !== undefined;
    },
    showComponent,
  });
  life.add(() => standing.dispose());

  // --- Lo spazio di lavoro nella banda (T7) --------------------------------
  // La banda legge lo spazio, gli spazi e le azioni di qui. Chi ascolta si
  // rilegge quando lo spazio scritto cambia, o quando il Completo arriva o non
  // arriva.
  const workspaceListeners = new Set<() => void>();
  function notifyWorkspace(): void {
    for (const listener of [...workspaceListeners]) listener();
  }
  /// La colonna dello spazio in uso: quella del suo salvataggio, o quella
  /// dell'utente.
  function columnOf(choice: WorkspaceChoice): readonly ToolId[] {
    const salvato = choice.saved.find((each) => each.id === choice.space);
    return salvato !== undefined ? (salvato.colonna as ToolId[]) : choice.toolbar;
  }
  /// Il layout di uno spazio salvato, per l'editor: la colonna e la scheda.
  function savedLayout(space: string): SpazioSalvatoLayout | null {
    const salvato = workspace.saved.find((each) => each.id === space);
    if (salvato === undefined) return null;
    return { colonna: [...salvato.colonna], scheda: salvato.scheda, sezione: salvato.sezione, righelli: salvato.righelli };
  }
  const workspaceBand = createWorkspaceBand({
    read: () => workspace,
    componente: () => components()?.on(DISEGNO_COMPLETO) === true,
    choose: (space) => saveWorkspace(space),
    writeSaved: (raw) => saveSavedWorkspaces(raw),
    snapshot: () => editor?.spaceSnapshot() ?? { colonna: [], scheda: "design", sezione: null, righelli: false },
    reset: () => editor?.resetSpace(),
    openComponents: () => showComponent(DISEGNO_COMPLETO),
    failed: () => editor?.completoFailed() ?? false,
    retry: () => editor?.retryCompleto(),
    subscribe(listener) {
      workspaceListeners.add(listener);
      return () => {
        workspaceListeners.delete(listener);
      };
    },
  });

  const mountEditor = (engine: SceneEngine): DrawEditor => {
    const editorLifetime = openLifetime();
    const drawing = openMotore();
    const made = compact ? null : inspectorChrome();
    if (made !== null) holdPaper(editorLifetime);
    // Il livello corrente è del disegno: gli altri riquadri sullo stesso
    // documento, e l'editor rimontato, ritrovano lo stesso.
    const session = documentSessions.get(documentId);
    const mounted = createDrawEditor(drawHost, engine, editorLifetime, {
      ...(session === undefined ? {} : { livello: cellaLivelloDi(session) }),
      ...(made === null
        ? { chrome: cardChrome(), compact: true, workspace: cardWorkspace }
        : {
          chrome: made,
          barra,
          onBarraChange: (next) => {
            barraChosen = true;
            return saveBarra(next).then((ok) => {
              if (ok) barra = next;
              return ok;
            });
          },
          workspace: workspace.workspace,
          space: workspace.space,
          toolbar: columnOf(workspace),
          onWorkspace: saveWorkspace,
          onWorkspaceChange: notifyWorkspace,
          spaceMenu: workspaceBand,
          spazioSalvato: savedLayout,
          onToolbar: saveToolbar,
          // La carta è quella dei PDF (giorno, notte, orario: `svvPaper` del simulatore).
          paperSource: { isNight: drawPaperTone, onChange: onPaperChange },
        }),
      grid,
      onGridChange: (next) => {
        grid = next;
        gridChosen = true;
        saveGrid(next);
      },
      preciseCursors,
      onPreciseCursorsChange: (on) => {
        preciseCursorsChosen = true;
        return savePreciseCursors(on);
      },
      colors,
      onColorsChange: (next) => {
        colors = next;
        colorsChosen = true;
        saveRecentColors(next);
      },
      pens,
      onPensChange: (next) => {
        pens = next;
        saveSavedPens(next);
      },
      suggestions: suggested,
      onSuggestionsSwitch: (on) => switchSuggestions(on),
      onSuggestedChange: (seen) => saveSuggested(seen),
      links,
      ...(images === undefined ? {} : { images }),
      ...(options.vaultFonts === undefined ? {} : { vaultFonts: options.vaultFonts }),
      ...(options.onExport === undefined || compact
        ? {}
        : {
            onExport: (ask?: ExportAsk) => {
              exportAsked = ask ?? null;
              options.onExport!();
            },
          }),
      ...(options.onToggleInspector === undefined || compact ? {} : { onToggleInspector: options.onToggleInspector }),
      ...(options.onSourceBeside === undefined || compact ? {} : { onSourceBeside: options.onSourceBeside }),
      onFontNotes: sayFonts,
      place,
      ...(drawing === null ? {} : { motore: drawing }),
      onChange: (change) => {
        text = change.text;
        // Ciò che si disegna è l'ultima versione buona: l'immagine che resta
        // sotto un testo rotto deve averlo.
        goodText = change.text;
        opened = { kind: "scene", engine: mounted.engine };
        noteSceneChange(change.text, change.op);
        options.onChange(change);
        paint();
      },
      onSelectionChange: () => options.onSelectionChange(),
    });
    mounted.setReadOnly(readOnly);
    editorLifetime.add(mounted.status.subscribe(statusChanged));
    editorLifetime.add(mounted.watchPending(pendingChanged));
    editorLifetime.add(() => pendingChanged(false));
    if (made !== null) {
      editorLifetime.add(made.panels.subscribe(panelsChanged));
      editorLifetime.add(
        made.panels.onShow((id) => {
          for (const listener of [...panelReveals]) listener(id);
        }),
      );
      editorLifetime.add(() => made.dispose());
      chrome = made;
      // Il foglio per la sessione live, finché l'editor c'è. Non quello di
      // una scheda: la sessione live segue il disegno aperto in un riquadro.
      editorLifetime.add(offerStage(documentId, { root, stage: mounted.stage, visible: () => !drawHost.hidden, editable: drawingEditable }));
    }
    editorLife = editorLifetime;
    editor = mounted;
    return mounted;
  };

  /// Se il disegno è di Fub e si modifica, in qualunque modalità sia.
  const drawingEditable = (): boolean =>
    editor !== null && !readOnly && editor.engine.status === "fubdraw" && editor.engine.model !== null;

  const unmountEditor = (): void => {
    const had = editor !== null && editor.selection.length > 0;
    editorLife?.close();
    editorLife = null;
    editor = null;
    chrome = null;
    if (had) options.onSelectionChange();
  };

  /// Mostra `next`: in un editor che c'è già la scena si ricostruisce, e con
  /// `fresh` il documento è un altro e la cronologia riparte.
  const show = (read: Opened, fresh: boolean, written = false): void => {
    let next = read;
    // Un testo enorme con la testa buona e il resto rotto non prende il posto
    // del disegno: è rotto come gli altri.
    if (next.kind === "inert" && !fresh && editor !== null && opened?.kind === "scene") {
      const error = wholeTextError(text);
      if (error !== null) next = { kind: "unreadable", error };
    }
    // Un testo rotto dopo una scena buona non smonta l'editor: il disegno
    // resta all'ultima versione buona, con la sua cronologia, finché il testo
    // torna a leggersi (`svg-view.js` 457-466 del simulatore). Il testo rotto
    // resta quello della sessione: un salvataggio non riscrive mai ciò che si
    // è scritto.
    if (next.kind === "unreadable" && !fresh && editor !== null && opened?.kind === "scene") {
      broken = next.error;
      // Il disegno di prima, toccato o annullato, riscriverebbe il testo
      // rotto della sessione: finché è rotto non si modifica.
      editor.setReadOnly(true);
      paint();
      return;
    }
    const was = broken;
    broken = null;
    if (was !== null && editor !== null) editor.setReadOnly(readOnly);
    // Torna il testo di prima della rottura: lo stesso motore, e gli annulla
    // restano esatti.
    if (next.kind === "scene" && !fresh && editor !== null && next.engine.text === editor.engine.text) {
      opened = { kind: "scene", engine: editor.engine };
      goodText = text;
      paint();
      return;
    }
    opened = next;
    if (next.kind === "scene") {
      goodText = text;
      if (editor === null) mountEditor(next.engine);
      else if (fresh) editor.load(next.engine);
      else if (!(written && editor.recordText(next.engine))) editor.setEngine(next.engine);
    } else {
      unmountEditor();
    }
    paint();
  };

  // --- L'immagine -----------------------------------------------------------

  /// Il nome del disegno: il titolo del documento, figlio della radice, o il
  /// nome del file.
  const shownEngine = (): SceneEngine | null => (opened !== null && opened.kind !== "unreadable" ? opened.engine : null);

  /// Il `title` o la `desc` del disegno, figli della radice; `null` se non
  /// ci sono o sono vuoti.
  const rootText = (role: "title" | "desc"): string | null => {
    for (const item of shownEngine()?.scene() ?? []) {
      if (item.kind === "element" && item.role === role && item.path.length === 1 && item.text?.trim()) return item.text.trim();
    }
    return null;
  };

  const drawingName = (): string => rootText("title") ?? fileName(documentId);

  /// La descrizione e il conteggio sotto l'immagine; l'elenco si costruisce
  /// quando lo si apre, e ogni volta che il testo cambia mentre è aperto.
  /// Il disegno in albero, una volta per testo: coi collegamenti, se la
  /// shell li sa aprire.
  let outlined: { readonly text: string; readonly nodes: readonly OutlineNode[] } | null = null;
  const outlineShown = (): readonly OutlineNode[] => {
    const engine = shownEngine();
    if (engine === null) return [];
    if (outlined?.text !== text) outlined = { text, nodes: outline(engine.scene(), options.onOpenPath === undefined ? undefined : targetsOf(engine), piecesOf(engine)) };
    return outlined.nodes;
  };

  const showAbout = (): void => {
    const nodes = outlineShown();
    const desc = rootText("desc");
    aboutDesc.textContent = desc ?? "";
    aboutDesc.hidden = desc === null;
    if (desc === null) view?.stage.removeAttribute("aria-describedby");
    else view?.stage.setAttribute("aria-describedby", aboutDesc.id);
    aboutSummary.textContent = t("vector.read.objects", { count: countObjects(nodes) });
    aboutObjects.hidden = nodes.length === 0;
    showLinks(nodes);
    showConnections(nodes);
    if (!aboutObjects.open) {
      aboutObjects.querySelector("ul")?.remove();
      listedText = null;
    } else if (listedText !== text) {
      listedText = text;
      aboutObjects.querySelector("ul")?.remove();
      aboutObjects.append(objectList(nodes));
    }
  };
  life.listen(aboutObjects, "toggle", () => showAbout());

  /// La riga dei collegamenti, ridisegnata quando cambia il testo o la
  /// lingua.
  const showLinks = (nodes: readonly OutlineNode[]): void => {
    const language = resolvedLanguage();
    if (linkedText === text && linkedLanguage === language) return;
    linkedText = text;
    linkedLanguage = language;
    const targets = linkTargetsIn(nodes);
    aboutLinks.hidden = targets.length === 0;
    aboutLinksTitle.textContent = t("vector.read.links");
    aboutLinksList.replaceChildren(
      ...targets.map((target) => {
        const item = document.createElement("li");
        const control = document.createElement("button");
        control.type = "button";
        control.className = "vector-about-link";
        control.dataset.href = target;
        control.textContent = linkName(target);
        control.title = t("vector.link.open", { note: linkName(target) });
        item.append(control);
        return item;
      }),
    );
  };

  /// L'elenco delle connessioni, ridisegnato quando cambia il testo o la
  /// lingua: i connettori agganciati a due oggetti, «Ingresso → Verifica» e,
  /// se hanno un'etichetta, «Ingresso → Verifica: sì». La freccia non si
  /// legge: a voce, «da Ingresso a Verifica, sì».
  const showConnections = (nodes: readonly OutlineNode[]): void => {
    const language = resolvedLanguage();
    if (connectedText === text && connectedLanguage === language) return;
    connectedText = text;
    connectedLanguage = language;
    const rows = joinedIn(nodes);
    aboutConnections.hidden = rows.length === 0;
    aboutConnectionsTitle.textContent = t("vector.read.connections", { count: rows.length });
    aboutConnectionsList.replaceChildren(
      ...rows.map((row) => {
        const { from, to, label } = row.joined!;
        const item = document.createElement("li");
        const shown = document.createElement("span");
        shown.setAttribute("aria-hidden", "true");
        shown.textContent = label === null ? t("vector.read.connection", { from, to }) : t("vector.read.connection.labelled", { from, to, label });
        const spoken = document.createElement("span");
        spoken.className = "sr-only";
        spoken.textContent = label === null ? t("vector.read.connection.spoken", { from, to }) : t("vector.read.connection.spoken.labelled", { from, to, label });
        item.append(shown, spoken);
        return item;
      }),
    );
  };

  /// Le immagini del vault che la Lettura ha letto, per percorso: il data URI
  /// e quanti byte pesa. Restano quelle del testo che si mostra; una che non
  /// si è aperta si riprova al testo dopo.
  const readImages = new Map<string, { readonly uri: string; readonly bytes: number }>();
  /// Il giro della lettura delle immagini: uno più recente rende vecchi gli
  /// altri.
  let imagesRound = 0;

  const imageSources = (): Map<string, string> => new Map([...readImages].map(([path, entry]) => [path, entry.uri]));

  /// I caratteri del vault della Lettura e dell'anteprima dell'export, che
  /// le loro immagini portano nel foglio (`picture.ts`).
  const readingFonts = new DrawingFonts(options.vaultFonts === undefined ? null : vaultFontsOf(options.vaultFonts));
  life.add(() => readingFonts.dispose());
  const fonts = options.fonts ?? fontSheets(readingFonts);
  life.add(readingFonts.watch(() => {
    sayFonts(readingFonts.fontNotes());
    // Le facce arrivate, o cambiate nel vault: l'immagine si ridisegna.
    const shown = shownText;
    if (shown === null || view === null) return;
    const refs = imageRefs(shown);
    if (fonts.now(shown) !== null) display(shown, shownPicture(shown, refs));
    else void readFonts(shown, refs);
  }));

  /// Ciò che l'immagine mostra di `shown`: coi caratteri che nomina, se già
  /// letti, e con le immagini lette.
  const shownPicture = (shown: string, refs: readonly ImageRef[]): string =>
    picture(shown, fonts.now(shown) ?? "", refs, imageSources());

  /// Legge i caratteri che `shown` nomina, e mostra di nuovo l'immagine se è
  /// ancora quella di `shown`.
  const readFonts = async (shown: string, refs: readonly ImageRef[]): Promise<void> => {
    if (fonts.now(shown) !== null) return;
    await fonts.load(shown);
    if (life.closed || shownText !== shown || view === null || fonts.now(shown) === null) return;
    display(shown, shownPicture(shown, refs));
  };

  /// Mostra `source`, il testo `shown` con le immagini al loro posto. La
  /// riga sotto dice il peso del file, non quello delle immagini; le misure
  /// sono di ciò che si vede: da rotto, l'ultima versione buona.
  const display = (shown: string, source: string): void => {
    const label = t("vector.read.label", { name: drawingName() });
    const file = new Blob([text], { type: "image/svg+xml" });
    const blob = source === text ? file : new Blob([source], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const size = svgSize(shown);
    const info = imageInfo({ format: "SVG", blob: file }, size?.width ?? null, size?.height ?? null);
    const previous = shownUrl;
    shownUrl = url;
    if (view === null) {
      // La carta è bianca anche dove il disegno non ne ha una.
      view = mountZoomView(url, { label, size, backdrop: "light", vector: true, info }, life);
      readHost.append(view.element, about);
    } else {
      view.replace(url, size);
      view.info(info);
      view.stage.setAttribute("aria-label", label);
      view.image.alt = label;
    }
    if (previous !== null) URL.revokeObjectURL(previous);
  };

  /// Legge le immagini del vault di `refs` che mancano, e mostra di nuovo
  /// l'immagine se è ancora quella di `shown`. Oltre il tetto della Lettura
  /// un'immagine resta un segnaposto, e la si riprova al testo dopo.
  const readVaultImages = async (shown: string, refs: readonly ImageRef[]): Promise<void> => {
    const port = options.images;
    if (port === undefined) return;
    const paths = [...new Set(refs.flatMap((ref) => (ref.path === null || readImages.has(ref.path) ? [] : [ref.path])))];
    if (paths.length === 0) return;
    const round = ++imagesRound;
    let spent = 0;
    for (const entry of readImages.values()) spent += entry.bytes;
    let added = false;
    // Una alla volta, col tetto che resta: un'immagine che non ci sta non si
    // legge nemmeno.
    for (const path of paths) {
      const room = READ_IMAGE_BYTES - spent;
      const blob = await port.read(path, room).catch(() => null);
      const uri = blob === null || blob.size > room ? null : await imageDataUri(blob);
      if (life.closed || round !== imagesRound) return;
      if (uri === null) continue;
      readImages.set(path, { uri, bytes: blob!.size });
      spent += blob!.size;
      added = true;
    }
    if (!added || life.closed || round !== imagesRound || shownText !== shown || view === null) return;
    display(shown, shownPicture(shown, refs));
  };

  const showImage = (): void => {
    // Da rotto si vede l'ultima versione buona, non il testo di adesso.
    const pictured = broken !== null ? goodText : text;
    if (shownText === pictured && view !== null) {
      const label = t("vector.read.label", { name: drawingName() });
      view.stage.setAttribute("aria-label", label);
      view.image.alt = label;
      showAbout();
      return;
    }
    const refs = imageRefs(pictured);
    // Restano lette soltanto le immagini che il testo ha ancora.
    const kept = new Set(refs.map((ref) => ref.path));
    for (const path of [...readImages.keys()]) if (!kept.has(path)) readImages.delete(path);
    shownText = pictured;
    readingFonts.useFonts(markupFonts(pictured).fonts);
    display(pictured, shownPicture(pictured, refs));
    showAbout();
    void readFonts(pictured, refs);
    void readVaultImages(pictured, refs);
  };

  // --- Lo stato a vista -----------------------------------------------------

  /// Il fuoco nel contenuto che si vede: il foglio, o l'immagine. Chi arriva
  /// alla scheda (Ctrl+1, Ctrl+PagGiù, un clic sulla linguetta) entra nel
  /// disegno, mai su «Modifica»: lì Invio cambierebbe il file, e le lettere
  /// battute andrebbero perse (UX-6200). «Modifica» resta a un Maiusc+Tab.
  const focusShown = (): void => {
    if (!drawHost.hidden && editor !== null) editor.focus();
    else if (!readHost.hidden && view !== null) view.stage.focus({ preventScroll: true });
    else if (!notice.hidden && !adoptButton.hidden) adoptButton.focus();
    else if (!notice.hidden && !showSourceButton.hidden) showSourceButton.focus();
  };

  /// Chi annulla l'adozione dal foglio aveva il fuoco su un nodo che si
  /// nasconde: torna su «Modifica», il gesto che ha appena disfatto.
  const focusAfterUndo = (): void => {
    if (!notice.hidden && !adoptButton.hidden) adoptButton.focus();
    else focusShown();
  };

  /// Porta la superficie a modalità, documento e scrittura di adesso.
  const paint = (): void => {
    root.dataset.mode = mode;
    const state = opened;
    const foreign = state?.kind === "scene" && state.engine.status === "foreign";
    let message: string | null = null;
    let canAdopt = false;
    if (broken !== null) {
      message = t("vector.source_error", { line: String(broken.kind === "not-svg" ? 1 : lineOfByte(text, broken.offset)) });
    } else if (state?.kind === "unreadable") {
      message = unreadableText(state.error);
    } else if (mode === "draw" && state?.kind === "inert") {
      message = t("vector.read_only", { reason: readOnlyText(state.engine.readOnly[0]!), command: t("commands.doc.source.open") });
    } else if (mode === "draw" && foreign && !compact) {
      canAdopt = !readOnly;
      message = t("vector.foreign");
    }
    // In una scheda un SVG estraneo resta l'immagine che è: adottarlo
    // riscriverebbe il file da dentro la nota (T46).
    // Chi annulla l'adozione dal foglio non resta col fuoco su un nodo
    // nascosto: passa a «Modifica».
    const hadFocus = drawHost.contains(document.activeElement);
    if (noticeText.textContent !== (message ?? "")) noticeText.textContent = message ?? "";
    notice.hidden = message === null;
    adoptButton.textContent = t("vector.foreign.edit");
    adoptButton.hidden = !canAdopt;
    showSourceButton.textContent = t("vector.source_error.show");
    showSourceButton.hidden = broken === null || options.onShowSource === undefined;
    // Da rotto il foglio si nasconde: niente gesti su una scena che non è
    // più il testo. Resta l'immagine dell'ultima versione buona, smorzata.
    if (broken !== null) root.dataset.stale = "";
    else delete root.dataset.stale;
    drawHost.hidden = broken !== null || !(mode === "draw" && state?.kind === "scene" && !foreign);
    const image = state !== null && state.kind !== "unreadable" && (broken !== null || mode === "read" || state.kind === "inert" || foreign);
    readHost.hidden = !image;
    if (image) showImage();
    if (hadFocus && drawHost.hidden) focusAfterUndo();
    const tabs = chrome !== null && !drawHost.hidden;
    const readChanged = unreadable() !== saidUnreadable;
    saidUnreadable = unreadable();
    if (tabs !== tabsOffered) {
      tabsOffered = tabs;
      panelsChanged();
      statusChanged();
    } else if (readChanged) statusChanged();
    standing.changed();
    hints?.changed();
  };

  life.listen(adoptButton, "click", () => {
    if (editor?.adopt()) editor.focus();
  });
  life.listen(showSourceButton, "click", () => options.onShowSource?.());
  life.add(onLanguage(paint));

  // --- Lo spazio di lavoro e la griglia -------------------------------------

  // In una scheda lo spazio resta il Semplice (`CARD_WORKSPACE`): quello
  // scelto per i disegni vale nel disegno aperto.
  if (!compact) {
    life.add(watchWorkspace((next) => {
      workspace = next;
      editor?.setSpace(next.space, columnOf(next));
      notifyWorkspace();
      paint();
    }));
  }
  void readGrid().then((next) => {
    if (life.closed || gridChosen) return;
    grid = next;
    editor?.setGrid(next);
  });
  void readBarra().then((next) => {
    if (life.closed || barraChosen) return;
    barra = next;
    editor?.setBarra(next);
  });
  void readPreciseCursors().then((next) => {
    if (life.closed || preciseCursorsChosen) return;
    preciseCursors = next;
    editor?.setPreciseCursors(next);
  });
  void readRecentColors().then((next) => {
    if (life.closed || colorsChosen) return;
    colors = next;
    editor?.setRecentColors(next);
  });
  // Una penna salvata prima della lettura torna qui unita a quelle del vault.
  life.add(watchSavedPens((next) => {
    pens = next;
    editor?.setSavedPens(next);
  }));
  void readSavedPens();
  life.add(watchSuggested((next) => {
    suggested = next;
    editor?.setSuggestions(next);
  }));

  // --- Le selezioni ---------------------------------------------------------

  /// I tratti di sorgente degli oggetti scelti, in ordine di documento: i
  /// byte, e il testo grezzo fra gli indici delle loro unità a LF, senza
  /// codificare il documento intero.
  const selectedRanges = (): EditorRange[] => {
    if (drawHost.hidden || editor === null || editor.selection.length === 0) return [];
    const keys = new Set(editor.selection);
    const engine = editor.engine;
    const source = engine.source();
    const ranges: EditorRange[] = [];
    for (const item of engine.scene()) {
      if (item.kind !== "element" || !keys.has(keyOf(item))) continue;
      const [start, end] = item.bytes;
      ranges.push({ start, end, text: source.text.slice(source.rawOf(item.utf16[0]), source.rawOf(item.utf16[1])) });
    }
    return ranges;
  };

  // --- «Esporta» ------------------------------------------------------------

  /// Ciò che la finestra chiede al disegno, col testo che l'anteprima
  /// deriva: la selezione soltanto dove la si vede, sul foglio, e con gli id
  /// che riceverebbe già scritti, su una copia.
  const exportOffer = (): DrawExport & { readonly text: string } => {
    const offer = editor?.exportScene() ?? { scene: { selection: null, boards: [] }, naming: null, named: 0 };
    const { selection } = offer.scene;
    if (drawHost.hidden || selection === null) return { text, scene: { ...offer.scene, selection: null }, naming: null, named: 0 };
    if (offer.naming === null) return { text, ...offer };
    const applied = SceneEngine.open(text).apply(offer.naming);
    if (applied.outcome === "applied") return { text: applied.text, ...offer };
    // Gli id non si danno: la selezione resta senza, e la finestra lo dice.
    const named = new Set(offer.naming.op === "batch" ? offer.naming.ops.map((op) => (op.op === "ident" ? op.id : null)) : []);
    return { text, scene: { ...offer.scene, selection: { ...selection, ids: selection.ids.filter((id) => !named.has(id)) } }, naming: null, named: 0 };
  };

  /// La finestra «Esporta», col suo pezzo dell'editor e su un disegno che si
  /// legge. Quando si esporta la selezione, gli oggetti scelti senza id lo
  /// ricevono in un passo che si annulla; le scelte si ricordano.
  const exportWindow: SurfaceExportWindow = {
    available: () => featuresFor(workspace.workspace).has("export") && shownEngine() !== null,
    open: async () => {
      // Ciò che l'editor ha chiesto vale per questa apertura soltanto.
      const asked = exportAsked;
      exportAsked = null;
      const remembered = await readExportMemory(documentId);
      const memory = asked === null ? remembered : asking(remembered, asked);
      if (life.closed || shownEngine() === null) return null;
      const base = text;
      const offer = exportOffer();
      readingFonts.useFonts(markupFonts(offer.text).fonts);
      const choice = await exportDialog({
        name: drawingName(),
        text: offer.text,
        scene: offer.scene,
        named: offer.named,
        memory,
        fonts,
        fontNotes: readingFonts,
        print: false,
        ...(imagePort === undefined ? {} : { read: (path: string, limit: number) => imagePort.read(path, limit) }),
      });
      if (choice === null || life.closed) return null;
      if (choice.memory.what === "selection") {
        // Il riquadro e gli id sono quelli del testo di quando la finestra si
        // è aperta: su un altro testo ritaglierebbero il posto di prima.
        if (text !== base || (offer.naming !== null && editor?.perform("draw.action.export_ids", offer.naming) !== true)) {
          notify(t("vector.export.changed"), "guasto");
          return null;
        }
        if (offer.naming !== null) editor?.select(offer.scene.selection!.ids);
      }
      void saveExportMemory(documentId, choice.memory);
      return { target: choice.target, label: () => choice.label, detail: () => "", options: () => choice.options };
    },
  };

  life.add(() => {
    unmountEditor();
    panelListeners.clear();
    panelReveals.clear();
    statusListeners.clear();
    if (shownUrl !== null) URL.revokeObjectURL(shownUrl);
    shownUrl = null;
    root.remove();
  });

  paint();

  return {
    family: "canvas",
    profile: VECTOR_PROFILE,
    surfaceId: context.paneId,
    modes: VECTOR_MODES,
    defaultMode: "read",
    exports: VECTOR_EXPORTS,
    exportWindow,
    setMode(next) {
      if (next !== "draw" && next !== "read") throw new RangeError(`surface mode ${next} is not supported`);
      if (next === mode) return;
      mode = next;
      paint();
      options.onSelectionChange();
    },
    buffer: {
      setDoc: (next) => {
        text = next;
        show(open(next), true);
      },
      syncDoc: (update) => {
        const next = typeof update === "string" ? update : update.text;
        if (next === text) return;
        text = next;
        show(open(next), false);
      },
      // Due modifiche lontane fra loro possono comporre un testo che non si
      // legge (un attributo scritto due volte nella radice): quello non entra.
      reads: (next) => open(next).kind !== "unreadable" && wholeTextError(next) === null,
      getDoc: () => text,
      // Senza `pendingText`: il testo che si scrive è nel motore, e per la bozza
      // vale l'ultimo disegno accettato. Per questo una ricarica chiede sempre.
      commitPending: () => editor?.commitPending(),
      inFlight: inViaggio,
      watchPending(listener) {
        pendingListeners.add(listener);
        return () => pendingListeners.delete(listener);
      },
    },
    drawing: {
      write(next) {
        if (editor === null || readOnly || next === text) return false;
        const read = open(next);
        if (read.kind !== "scene") return false;
        text = next;
        show(read, false, true);
        return true;
      },
      history(step) {
        if (editor === null || readOnly || broken !== null) return false;
        if (step === "undo" ? !editor.canUndo : !editor.canRedo) return false;
        if (step === "undo") editor.undo();
        else editor.redo();
        return true;
      },
      good: () => editor?.engine.text ?? null,
      keeps: () => broken !== null,
      editable: drawingEditable,
    },
    focus: focusShown,
    // F6: la tela, la colonna degli strumenti, poi la barra in alto con le
    // opzioni e, con la barra fluttuante, la barra dei preferiti a lato (`.pdk`;
    // la colonna allora è nascosta e il giro la salta). Il resto del giro
    // (l'ispettore, la banda) è della shell.
    zone(step) {
      if (drawHost.hidden || editor === null) return false;
      const root = editor.element;
      const canvas = root.querySelector<HTMLElement>(".draw-surface");
      const zones = [canvas, root.querySelector<HTMLElement>(".draw-rail"), root.querySelector<HTMLElement>(".draw-header"), root.querySelector<HTMLElement>(".pdk")].filter(
        (zone): zone is HTMLElement => zone !== null && zone.closest("[hidden]") === null,
      );
      const at = zones.findIndex((zone) => zone.contains(document.activeElement));
      const target = zones[at < 0 ? (step > 0 ? 0 : zones.length - 1) : at + step];
      if (target === undefined) return false;
      if (target === canvas) editor.focus();
      else focusZone(target);
      return true;
    },
    // Design, Livelli, Risorse, Cronologia e Accessibilità nell'ispettore, col
    // foglio in vista. I titoli, le note e le proprietà di una nota non dicono
    // niente di un disegno.
    panels: {
      list: () => (tabsOffered && chrome !== null ? chrome.panels.list() : []),
      subscribe(listener) {
        panelListeners.add(listener);
        return () => panelListeners.delete(listener);
      },
      onShow(listener) {
        panelReveals.add(listener);
        return () => panelReveals.delete(listener);
      },
      covers: ["outline", "footnotes", "properties"],
    },
    // Lo zoom, il puntatore, le misure e gli oggetti al posto delle parole,
    // che un disegno non conta.
    status: {
      counts: true,
      items: () => (tabsOffered && editor !== null ? editor.status.items() : []),
      unreadable,
      subscribe(listener) {
        statusListeners.add(listener);
        return () => statusListeners.delete(listener);
      },
    },
    standing,
    // Lo spazio di lavoro non va alla riga della finestra: nel disegno lo
    // cambiano la banda in fondo alla tavola e la barra (Piano 8 T8, D5).
    reveal: ({ span }) => !drawHost.hidden && editor !== null && editor.reveal(span.start),
    selections: (): EditorSelections | undefined => {
      const [first, ...rest] = selectedRanges();
      if (first === undefined) return undefined;
      return { primary: first, secondary: rest };
    },
    selectedText: (): SelectedText | null => {
      const [first, ...rest] = selectedRanges().map((range) => range.text);
      if (first === undefined) return null;
      return { primary: first, secondary: rest };
    },
    setReadOnly: (next) => {
      readOnly = next;
      editor?.setReadOnly(next || broken !== null);
      paint();
    },
    // Il motore, la vista e i passi di annulla restano: la `DocumentSession`
    // porta già il nome nuovo, qui servono i percorsi relativi al disegno.
    followRename: (to) => {
      const folder = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
      const moved = folder(to) !== folder(documentId);
      documentId = to;
      if (!moved) return;
      // Da un'altra cartella lo stesso `href` nomina un altro file: le immagini
      // della Lettura si rileggono, e una lettura partita prima non conta.
      readImages.clear();
      imagesRound++;
      shownText = null;
      if (!readHost.hidden) showImage();
    },
    // In una scheda a tutta pagina c'è il resto degli strumenti (T46): lo
    // spazio Completo, sempre nella fila sopra il foglio.
    ...(compact
      ? {
          setFullPage: (full: boolean) => {
            const next: Workspace = full ? "full" : CARD_WORKSPACE;
            if (next === cardWorkspace) return;
            cardWorkspace = next;
            editor?.setSpace(next);
          },
        }
      : {}),
    destroy: () => life.close(),
  };
}
