// L'editor del disegno: una barra e il foglio. Tiene insieme ciò che i
// pacchetti precedenti hanno costruito — il motore delle operazioni, il
// painter e lo strato sopra, la pipeline della penna, la camera condivisa — e
// ci mette sopra gli strumenti.
//
// Sta in pezzi, uno per responsabilità, sotto `editor/`: ognuno è una
// funzione `installX(ctx)` che lavora su un contesto comune
// (`editor/context.ts`). Un pezzo prende dal contesto ciò che hanno dato i
// pezzi montati prima di lui, e ci mette ciò che dà agli altri, dichiarato
// nella sua interfaccia `XContext`. Lo stato che più pezzi cambiano si legge
// e si scrive sul contesto, come `ctx.camera` e `ctx.selection`; le
// funzioni e le costanti restano nomi semplici. I pezzi si montano
// nell'ordine qui sotto, e una funzione di un pezzo che viene dopo si chiama
// dal contesto, quando il montaggio è finito.
//
// Le regole:
//
// - **Il livello filtra.** La barra e i tasti sono quelli del livello
//   (`registry.ts`), che cambia dal vivo: ciò che sale compare, ciò che scende
//   sparisce, e il documento resta com'è. L'Essenziale è una barra sola,
//   senza pannelli.
// - **Ogni segno il suo inchiostro.** La penna e le forme condividono colore
//   e spessore; l'evidenziatore ha i suoi, giallo e largo, e li ritrova quando
//   lo si riprende, e con Maiusc tira un tratto dritto. La copertura di un PDF
//   ha il suo colore, il nero. Dal livello Standard un colore si sceglie anche
//   a piacere, e resta come campione in più accanto alla tavolozza.
// - **Un gesto, un'operazione.** Ogni strumento lavora sull'anteprima finché
//   il puntatore è giù e scrive una volta sola quando si alza: il tratto
//   sullo strato sopra, la forma su un livello di anteprima con gli stessi
//   attributi che scriverà, lo spostamento e la gomma come bozza del painter
//   sui nodi della scena. Un gesto annullato non scrive niente.
// - **Una pipeline per tutti.** Ogni strumento riceve i punti dalla stessa
//   pipeline della penna, così il palmo non seleziona e non cancella, e due
//   dita muovono la vista con qualunque strumento.
// - **Lo stesso dato.** Selezione e gomma toccano gli oggetti con l'indice di
//   `hit.ts`, costruito sugli stessi nodi che il painter disegna.
// - **Annunci.** Una regione live dice creazione, eliminazione, selezione,
//   cambio di strumento e ciò che non si è potuto fare.
// - **Tutto da tastiera.** Ogni strumento ha la sua lettera, e funziona anche
//   senza puntatore: le frecce muovono un cursore sul foglio e Spazio preme e
//   rilascia, coi gesti della stessa pipeline. Con una selezione le frecce la
//   spostano, con Ctrl o ⌘ la ridimensionano, Tab passa all'oggetto dopo e
//   Invio apre le proprietà con i numeri; senza selezione Tab esce dal
//   foglio, che non trattiene mai il fuoco. «?» elenca i tasti.
// - **L'albero degli oggetti** è il disegno come elenco (`objects.ts`), con la
//   stessa selezione del foglio; i nomi vengono da `describe.ts`.
// - **Moto ridotto per costruzione.** La camera non si anima mai: ogni
//   inquadratura è immediata, quindi non c'è moto da ridurre.
// - **Disporre.** Dal livello Standard, con una selezione, una barra in cima
//   al foglio duplica, raggruppa e separa, cambia l'ordine e allinea
//   (`arrange.ts`); Alt+F10 ci porta il fuoco, Esc lo riporta al foglio.
//   Ogni comando è un passo di annulla, e la selezione segue ciò che ha
//   fatto: le copie, il gruppo, i figli.
// - **Livelli.** Dal livello Standard si disegna nel livello corrente, che un
//   pulsante della barra mostra e un menu sceglie, crea e cambia
//   (`layers.ts`); scegliere oggetti di un livello solo lo rende corrente. Un
//   livello corrente bloccato o nascosto non riceve niente, e lo si dice.
//   Sotto lo Standard il disegno va nel livello più alto che si vede e non è
//   bloccato.
// - **Griglia e pagina.** Dal livello Standard il pulsante «Pagina e griglia»
//   mostra la griglia, ne accende l'aggancio e ne sceglie il passo
//   (`grid.ts`), e adatta la pagina al disegno. La griglia aiuta la vista e
//   non entra nel file. Con l'aggancio vanno sulla griglia le forme, gli
//   spostamenti, le copie, le immagini incollate e il cursore. Ctrl o ⌘,
//   tenuto durante un gesto del puntatore, lo sospende.
// - **Unità.** L'unità del documento (`fub:units`) vale per i campi, le
//   misure e gli annunci; il disegno resta in unità della scena. Le guide che
//   un file porta (`fub:guides`) restano nel file e non si toccano.
// - **Immagini incollate.** Un'immagine incollata o trascinata sul foglio
//   entra nel file come data URI (`images.ts`): il disegno resta un file
//   solo. Oltre il peso massimo l'editor propone di ridurla.
// - **Immagini del vault.** Dal livello Standard Ctrl+I, o «Immagine dal
//   vault…», mette nel disegno un'immagine del vault che sceglie chi monta
//   l'editor: entra per riferimento, col percorso relativo al disegno, dove
//   entrerebbe incollata. Il foglio la mostra con l'URL che chi monta
//   l'editor apre (`images`).
// - **Testo.** I testi che un file porta si vedono, si scelgono e si
//   cambiano dal pannello delle proprietà; non si scrivono sul posto
//   (decisione 0231). F2 rinomina l'oggetto scelto.
// - **Collegamenti.** Dal livello Standard Ctrl+K collega gli oggetti scelti
//   a una nota del vault, che sceglie chi monta l'editor, o porta a un'altra
//   nota il collegamento scelto; Ctrl+Maiusc+K lo toglie (`arrange.ts`). A
//   ogni livello un segno sull'angolo di ogni collegamento ne apre la nota,
//   con lo strumento Selezione o quando il disegno non si scrive, e Alt+Invio
//   apre quella del collegamento scelto.
// - **Selezione avanzata.** Dal livello Standard Ctrl o ⌘ col clic sceglie
//   dentro i gruppi, e
//   il doppio clic su un gruppo lo isola: il resto si attenua e non si
//   sceglie, una barra in fondo al foglio dice dove si è ed Esc esce, un
//   gruppo alla volta. Isolare non cambia il file. Un menu, anche col tasto
//   destro, sceglie i simili, inverte la selezione, blocca e nasconde gli
//   oggetti uno per uno, e li sblocca e li mostra tutti (`selecting.ts`).
//
// La superficie che lo monta nella shell gli passa il motore del
// documento e riceve ogni modifica con `onChange`; una sincronizzazione da
// un'altra superficie arriva con `setEngine`, e annulla e ripeti restano.
//
// Le annotazioni di un PDF montano lo stesso editor col profilo `pdf` e un
// **foglio** (`DrawSheet`): una pagina alla volta, col PDF sotto, e solo i
// gruppi di quella pagina si disegnano e si toccano. Il foglio dice dove
// nasce un oggetto — nel gruppo della pagina, che nasce col primo — e che
// cosa ogni gesto aggiunge in coda: il legame col PDF. La pagina non si
// allarga. Il profilo ha i suoi strumenti, la nota e la copertura comprese, e
// nessuno dei comandi dei livelli; Invio aggiunge al cursore ciò che lo
// strumento disegna, o cambia la nota scelta, e PagSu e PagGiù cambiano
// pagina.

import type { CommitOutcome } from "../../../state/document-session-contract";
import type { Lifetime } from "../../../ui/lifetime";
import type { TextOperation } from "../../core/text-operation";
import type { FontNotes, VaultFontPort } from "../fonts/vault";
import type { TouchPolicy } from "../../../ink/input/roles";
import type { SavedPen } from "../../../ink/pens";
import type { ContainerNode, DocumentModel } from "../scene/model";
import type { SceneEngine } from "../scene/engine";
import { ROOT, type Op } from "../scene/ops";
import { IDENTITY, type Matrix } from "../scene/matrix";
import type { SceneOverlay } from "../painter/overlay";
import type { Camera } from "../../../spatial/camera";
import type { View } from "../view";
import type { PaperSource } from "./editor/carta";
import type { Riempimento } from "./editor/types";
import type { DrawKey } from "../strings";
import type { Page } from "../painter/paint";
import { NewIds, type Destination } from "./edit";
import type { SectionId } from "./properties";
import type { Grid } from "./grid";
import { SceneIndex } from "./hit";
import type { Suggested } from "./suggestions";
import { exportBox, type ExportAsk, type ExportScene } from "./export-plan";
import type { ImageCodec } from "./images";
import { RECENT_COLORS } from "./palette";
import type { Feature, ToolId, ToolProfile, Workspace } from "./registry";
import type { SurfaceWorkspace } from "../../core/registry";
import { fattiDeiSuggerimenti, type FattiDeiSuggerimenti } from "./editor/fatti-suggerimenti";
import { checkedGrid } from "./editor/helpers";
import type { EditorContext } from "./editor/context";
import { adottaLivello, settleLayer } from "./editor/follow-layer";
import { textFollower } from "./editor/follow-text";
import type { DrawChrome } from "./editor/chrome/hosts";
import { installState } from "./editor/state";
import type { CellaLivello } from "../livello-corrente";
import { installBare } from "./editor/chrome/bare";
import { installOutline } from "./editor/chrome/outline";
import { installCommandSearch } from "./editor/chrome/command-search";
import { installStatus, type DrawStatus } from "./editor/chrome/status";
import { installToolbar } from "./editor/toolbar";
import { installBars } from "./editor/bars";
import { installStage } from "./editor/stage";
import { installView } from "./editor/view";
import { installPreciseCursors } from "./editor/precise-cursors";
import { installMarks } from "./editor/marks";
import { installSpaziPittura } from "./editor/spazi-pittura";
import { installTree } from "./editor/tree";
import { installPanel } from "./editor/panel";
import { installStyling } from "./editor/styling";
import { installControls } from "./editor/controls";
import { installOperations } from "./editor/operations";
import { installTooling } from "./editor/tooling";
import { installGestureBegin } from "./editor/gesture-begin";
import { installSelectionGestures } from "./editor/selection-gestures";
import { installBoardView } from "./editor/board-view";
import { installNib } from "./editor/nib";
import { installReplay, type ReplaySpeed } from "./editor/replay";
import { installRuler } from "./editor/ruler-ink";
import { installInkGestures } from "./editor/ink-gestures";
import { installInserts } from "./editor/inserts";
import { installStrokeShapes } from "./editor/stroke-shapes";
import { installCurvatureTool } from "./editor/curvature-tool";
import { installSheetCursor } from "./editor/sheet-cursor";
import type { DrawCommand } from "./editor/chrome/commands";
import { installCommands } from "./editor/chrome/commands";
import { installNavigator } from "./editor/chrome/navigator";
import { installWorkspace } from "./editor/chrome/workspace";
import { installHandZoom } from "./editor/hand-zoom";
import { installInput } from "./editor/input";
import { installArranging } from "./editor/arranging";
import { installSelectionCommands } from "./editor/selection-commands";
import { installInkShape } from "./editor/ink-shape";
import { installLayersGrid } from "./editor/layers-grid";
import { installKeys } from "./editor/keys";
import { installClipboardCommands } from "./editor/clipboard-commands";
import { installVaultImages } from "./editor/vault-images";
import { installBarraFluttuante } from "./editor/chrome/barra-fluttuante";
import { installLife } from "./editor/life";
import { installGestiMotore, type MotoreDelDisegno } from "../motore/gesti";
import { installFilaMotore } from "./editor/chrome/fila-motore";
import type { DrawingToolState } from "../../../host/contract";
import type { SpazioSalvato } from "./saved-workspaces";

/// Il layout di uno spazio salvato: quello che lo spazio porta all'editor.
export type SpazioSalvatoLayout = Omit<SpazioSalvato, "id" | "nome">;
export { DRAW_SCALE_LIMITS } from "./editor/constants";

/// Una modifica del testo fatta da questa superficie, nella forma di
/// `EditorChange` (operazioni sulla scena, §6).
export interface DrawChange {
  /// Il testo grezzo di dopo, coi terminatori del file.
  readonly text: string;
  /// Le modifiche sul testo a LF di prima.
  readonly operation: TextOperation;
  readonly origin: "input" | "undo" | "redo";
  /// L'operazione applicata, per chi la rimanda altrove (la sessione live).
  /// Annulla e ripeti possono darne una forma che vale solo nel motore; un
  /// salto nella cronologia, che ne rifà più d'una insieme, non ne ha una
  /// sola: `null`, e chi la rimanda manda il testo.
  readonly op: Op | null;
}

/// Il foglio dell'editor per chi ci disegna sopra da fuori: la sessione live
/// ci mostra l'inchiostro del tablet e, quando segue, ne muove la camera.
export interface DrawStage {
  readonly overlay: SceneOverlay;
  /// La trasformazione del livello `id` (`#root` per la radice), o `null`
  /// se nel disegno non c'è.
  layerMatrix(id: string): Matrix | null;
  readonly camera: View;
  /// Mette la camera `camera`, con la vista diritta: chi la manda guarda
  /// il disegno senza girarlo.
  setCamera(camera: Camera): void;
  /// La misura del foglio in pixel CSS.
  readonly width: number;
  readonly height: number;
}

/// I collegamenti del disegno verso il vault, da chi monta l'editor: chi
/// sceglie la nota e chi la apre. Senza, l'editor non crea collegamenti e non
/// li apre, ma li nomina nell'albero e li toglie.
export interface DrawLinks {
  /// Chiede la nota a cui portare un collegamento; `current` è l'`href` di
  /// quello che si cambia, `null` per uno nuovo. Torna l'`href` da scrivere,
  /// relativo al disegno, o `null` se chi disegna rinuncia.
  choose(current: string | null): Promise<string | null>;
  /// Apre la nota a cui porta `href`, com'è scritto nel disegno. Se non ci
  /// riesce, lo dice chi la apre.
  open(href: string): void;
}

/// Le immagini del vault, da chi monta l'editor: chi le apre, chi ne legge i
/// byte e chi ne sceglie una da inserire. Senza, ogni immagine del vault è un
/// segnaposto e l'editor non ne inserisce.
export interface DrawImages {
  /// L'URL dell'immagine `href`, com'è scritto nel disegno, aperto nella vita
  /// che riceve; `null` se non si risolve.
  url(href: string, life: Lifetime): Promise<string | null>;
  /// I byte dell'immagine `href`; `null` se non si risolve.
  read(href: string): Promise<Blob | null>;
  /// Chiede l'immagine del vault da inserire; torna l'`href` da scrivere,
  /// relativo al disegno, o `null` se chi disegna rinuncia. Senza, l'editor
  /// non ne inserisce.
  choose?(): Promise<string | null>;
}

/// Dove sta il disegno nel vault, per gli `href` che passano da un disegno
/// all'altro con gli appunti. Senza, un `href` incollato resta come era
/// scritto.
export interface DrawPlace {
  /// Il documento del vault a cui porta `href`, com'è scritto nel disegno;
  /// `null` se non porta a un documento del vault.
  locate(href: string): string | null;
  /// L'`href` con cui il disegno porta al documento `doc` del vault.
  refer(doc: string): string;
}

/// Il foglio di un profilo che annota una pagina alla volta su un fondo che
/// non è del documento: la pagina di un PDF.
export interface DrawSheet {
  /// La pagina di adesso, nelle coordinate della scena: un segno nasce solo
  /// lì, e un gesto che ne esce si ferma al bordo (`page-bounds.ts`).
  page(): Page;
  /// I gruppi della pagina di adesso: si disegnano e si toccano solo loro.
  scope(model: DocumentModel): readonly ContainerNode[];
  /// Dove nasce un oggetto, con ciò che va fatto prima nello stesso `batch`;
  /// `null` se non si può scrivere. `index` ha per livelli i gruppi della
  /// pagina; `taken` dice se un id è già nel documento.
  destination(model: DocumentModel, index: SceneIndex, ids: NewIds, taken: (id: string) => boolean): Destination | null;
  /// La vista è cambiata: la camera e la misura del foglio, in pixel CSS.
  view?(camera: View, width: number, height: number): void;
  /// Le operazioni che ogni gesto che scrive porta in coda, nello stesso
  /// `batch`: il legame col PDF, la prima volta.
  extra(model: DocumentModel): readonly Op[];
  /// Cambia pagina di `delta`, con PagSu e PagGiù.
  turn(delta: number): void;
  /// Il nome del foglio per chi non lo vede: la pagina e il documento.
  label(): string;
  /// Il fondo, dentro la carta: occupa tutta la pagina.
  readonly background: HTMLElement;
  /// I controlli del profilo, nella testata dopo gli strumenti: i tasti
  /// scritti nei loro campi non sono comandi dell'editor.
  readonly controls: HTMLElement | null;
}

export interface DrawEditorOptions {
  /// Il livello corrente del disegno, condiviso dagli editor sullo stesso
  /// documento (`livello-corrente.ts`); senza, l'editor ne ha uno suo.
  readonly livello?: CellaLivello;
  /// Lo spazio di lavoro, che sceglie le parti (default `full`); cambia con
  /// `setSpace`.
  readonly workspace?: Workspace;
  /// Lo spazio in uso (T7): `full`, `simple`, un preset o uno salvato. Di serie
  /// è la base, `workspace`.
  readonly space?: string;
  /// Gli strumenti della colonna, in ordine (default vuoto: quelli di serie).
  readonly toolbar?: readonly ToolId[];
  /// Chi disegna ha scelto un altro spazio dal menu ≡ o dalla banda.
  readonly onWorkspace?: (space: string) => void;
  /// Il Completo è arrivato o non è arrivato: la banda rilegge il menu.
  readonly onWorkspaceChange?: () => void;
  /// Lo spazio di lavoro della superficie (gli spazi, i salvati, le azioni):
  /// «Spazio» nella banda in fondo al foglio ne apre il menu.
  readonly spaceMenu?: SurfaceWorkspace;
  /// Il layout di uno spazio salvato (colonna, scheda), o `null` se lo spazio
  /// non è salvato.
  readonly spazioSalvato?: (space: string) => SpazioSalvatoLayout | null;
  /// Chi disegna ha salvato la colonna da «Personalizza la barra…»: vuota è
  /// quella di serie.
  readonly onToolbar?: (toolbar: readonly ToolId[]) => void;
  /// Il profilo, che sceglie gli strumenti (default `vector`).
  readonly profile?: ToolProfile;
  /// Il foglio delle annotazioni; senza, il documento è un disegno.
  readonly sheet?: DrawSheet;
  readonly images?: DrawImages;
  /// I caratteri del vault: chi li elenca e li legge. Senza, e nel foglio
  /// delle annotazioni, i testi scrivono con le sole famiglie di Fub.
  readonly vaultFonts?: VaultFontPort;
  /// Ciò che il disegno dice dei suoi caratteri è cambiato: quelli che non
  /// carica, e perché.
  onFontNotes?(notes: FontNotes): void;
  /// Che cosa fa un dito quando nessuna penna è vicina (default `auto`).
  readonly touch?: TouchPolicy;
  /// Chi legge e ricodifica le immagini incollate: quello del browser, se
  /// non è dato; `null` le rifiuta.
  readonly imageCodec?: ImageCodec | null;
  /// La griglia di partenza (default spenta, col passo di 20 unità).
  readonly grid?: Grid;
  /// Chi disegna ha cambiato la griglia, dal menu o coi tasti.
  readonly onGridChange?: (grid: Grid) => void;
  /// «Usa cursori di precisione» di chi apre il disegno (la scelta ricordata, di serie spenta).
  readonly preciseCursors?: boolean;
  /// Chi disegna ha cambiato «Usa cursori di precisione»: `true` se la scelta è stata scritta; altrimenti resta
  /// com'era.
  readonly onPreciseCursorsChange?: (on: boolean) => Promise<boolean>;
  /// I colori scelti di recente, `#rrggbb`, dal più recente (default
  /// nessuno).
  readonly colors?: readonly string[];
  /// Chi disegna ha scelto un colore: i colori recenti di adesso, dal più
  /// recente.
  readonly onColorsChange?: (colors: readonly string[]) => void;
  /// Le penne salvate (`draw.pens`, default nessuna).
  readonly pens?: readonly SavedPen[];
  /// Chi disegna ha salvato o tolto una penna: le penne salvate di adesso.
  readonly onPensChange?: (pens: readonly SavedPen[]) => void;
  readonly links?: DrawLinks;
  readonly place?: DrawPlace;
  readonly onChange?: (change: DrawChange) => void;
  /// La selezione è cambiata: altri oggetti, o gli stessi con chiavi nuove.
  readonly onSelectionChange?: () => void;
  /// I suggerimenti brevi: se si mostrano, e quelli già visti. Senza, o
  /// `null` finché chi monta l'editor non li ha letti, non se ne mostra
  /// nessuno: senza memoria tornerebbero a ogni disegno.
  readonly suggestions?: Suggested | null;
  /// Chi disegna ha spento o riacceso i suggerimenti dalla loro casella.
  readonly onSuggestionsSwitch?: (on: boolean) => void;
  /// Un suggerimento è stato mostrato, o non serve più: quelli di adesso.
  readonly onSuggestedChange?: (seen: readonly string[]) => void;
  /// «Esporta» nella barra in alto e nel menu del disegno: chi monta
  /// l'editor apre la sua finestra, già su ciò che `ask` chiede: la
  /// selezione («Esporta la selezione» dell'ispettore, File › Esporta
  /// selezione… del Completo) o un formato (File › Esporta come PNG…).
  /// Senza, il pulsante non c'è.
  readonly onExport?: (ask?: ExportAsk) => void;
  /// Mostra o nasconde l'ispettore di chi ospita l'editor (Tab del Completo).
  readonly onToggleInspector?: () => void;
  /// «Sorgente accanto» nella barra in alto: il testo del file in un riquadro a
  /// destra. Senza, il pulsante non c'è.
  readonly onSourceBeside?: () => void;
  /// Il motore del disegno (K5): con lui Selezione, Rettangolo, Ellisse,
  /// Linea e Freccia chiedono a lui che cosa fare (`motore/gesti.ts`).
  /// Senza, o finché non c'è, gli strumenti fanno da sé, come sempre. Il
  /// foglio delle annotazioni non lo usa.
  readonly motore?: MotoreDelDisegno;
  /// La famiglia di uno strumento del motore (K6 T8) si prepara con questo: risolve `true` se è pronta. Di serie è pronta da sé.
  readonly preparaMotore?: (id: string) => Promise<boolean>;
  /// Dove stanno barra, colonna, foglio e pannelli (default
  /// `inlineChrome()`: tutto dentro l'editor).
  readonly chrome?: DrawChrome;
  /// L'editor sta in una scheda (T46, `compact` del montaggio): gli strumenti
  /// sono una fila sopra il foglio e non una colonna, la barra della
  /// selezione c'è in ogni spazio, il menu non cambia spazio né colonna, e il
  /// pannello delle proprietà si apre solo quando serve (un testo da
  /// scrivere, il suo pulsante) senza che la scelta si ricordi. Default
  /// `false`.
  readonly compact?: boolean;
  /// Gli strumenti in una barra fluttuante come nel simulatore (`"fluttuante"`: schede in
  /// testata, ripiano, preferiti a lato; `chrome/barra-fluttuante.ts`) o nella colonna
  /// (`"colonna"`). Default `"colonna"`: la barra la chiede il disegno da scrivania
  /// (`surface.ts`); il foglio di un PDF, la scheda e il disegno dentro un documento
  /// tengono la colonna, che sta nel loro riquadro.
  readonly barra?: "fluttuante" | "colonna";
  /// Scrive la scelta della voce «Barra fluttuante» (menu ≡) e dice se è riuscita: solo allora
  /// la barra si monta o si smonta. Senza, la scelta vale subito.
  readonly onBarraChange?: (barra: "fluttuante" | "colonna") => Promise<boolean>;
  /// Riempimento iniziale della sessione per le forme nuove (Piano 8 T23; default `"tinta"`).
  readonly shapeFill?: Riempimento;
  /// Fonte del tono carta giorno/notte (presa dal PDF quando disponibile; Piano 8 T19).
  readonly paperSource?: PaperSource | null;
}

/// Ciò che la finestra «Esporta» chiede al disegno.
export interface DrawExport {
  /// La selezione nomina anche gli id che `naming` darebbe.
  readonly scene: ExportScene;
  /// Dà un id agli oggetti scelti che non ne hanno; `null` se ce l'hanno
  /// tutti, o se il disegno non si può scrivere.
  readonly naming: Op | null;
  /// Quanti oggetti riceverebbero un id.
  readonly named: number;
}

export interface DrawEditor {
  readonly element: HTMLElement;
  readonly engine: SceneEngine;
  readonly workspace: Workspace;
  /// Le parti che lo spazio di adesso offre.
  readonly features: ReadonlySet<Feature>;
  readonly tool: ToolId;
  /// Lo strumento del motore scelto, o `null` con quelli dell'editor: la riga
  /// dei suggerimenti lo legge per dire che cosa fa un tracciato aperto.
  readonly engineTool: string | null;
  /// Il colore e lo spessore dello strumento di adesso.
  readonly color: string;
  readonly width: number;
  /// Il riempimento della sessione per le forme nuove (Vuoto, Tinta, Pieno; Piano 8 T23).
  readonly shapeFill: Riempimento;
  /// Le chiavi degli oggetti selezionati in ordine di documento: l'id, o
  /// `@` e il percorso per un oggetto che non ne ha.
  readonly selection: readonly string[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly stage: DrawStage;
  /// Il documento ricostruito dal testo autorevole (operazioni sulla scena,
  /// §7): la cronologia resta, la selezione tiene gli oggetti che ci sono
  /// ancora. Il motore ha un modello: un documento in sola lettura non si
  /// monta nell'editor.
  setEngine(engine: SceneEngine): void;
  /// Il motore ricostruito da un testo scritto nel sorgente: come
  /// `setEngine`, ma in un passo della cronologia, «Scritto nel sorgente»,
  /// che si annulla byte per byte. Non avvisa `onChange`: il testo la
  /// sessione l'ha già. `false` se l'editor adesso non si modifica.
  recordText(engine: SceneEngine): boolean;
  /// Un altro documento al posto di questo, come `setDoc` delle superfici:
  /// cronologia e selezione si azzerano, e il foglio si inquadra.
  load(engine: SceneEngine): void;
  /// Toglie o ridà la scrittura, per chi monta l'editor: la barra si spegne
  /// e i gesti non scrivono, ma il disegno si guarda.
  setReadOnly(readOnly: boolean): void;
  /// Avvisa quando c'è del testo battuto sul foglio, o un tracciato aperto,
  /// che il documento non ha ancora, e quando non c'è più.
  watchPending(listener: (pending: boolean) => void): () => void;
  /// Lo scrive adesso, in un passo; la promessa arriva quando è entrato.
  commitPending(): Promise<CommitOutcome>;
  /// Sceglie l'oggetto il cui testo contiene il byte `offset` del file, e lo
  /// porta in vista; una tavola, sezione del disegno, la inquadra. `false`
  /// se nessun oggetto e nessuna tavola lo contiene.
  reveal(offset: number): boolean;
  /// «Modifica» su un SVG estraneo: l'operazione `adopt`, un passo
  /// di annulla. `false` se il documento non è estraneo o la scrittura è
  /// tolta.
  adopt(): boolean;
  /// Un altro spazio di lavoro, dal vivo, e con `toolbar` un'altra colonna:
  /// la barra e i tasti cambiano, il documento e la cronologia restano. Uno
  /// strumento che lo spazio non ha più torna alla penna, o al primo che
  /// c'è, e un colore personalizzato al nero.
  /// Lo spazio in uso (T7): `full`, `simple`, un preset o uno salvato; con
  /// `toolbar`, anche la colonna.
  setSpace(space: string, toolbar?: readonly ToolId[]): void;
  /// Ripristina i dati dello spazio in uso (scheda, sezione), senza cambiarlo.
  resetSpace(): void;
  /// Il Completo non si è caricato: riprova ad aprirlo.
  retryCompleto(): void;
  completoFailed(): boolean;
  /// La colonna, la scheda e la sezione adesso, per salvare lo spazio.
  spaceSnapshot(): { colonna: string[]; scheda: "design" | "layers"; sezione: string | null; righelli: boolean };
  setTool(id: ToolId): void;
  /// Lo strumento del motore scelto (K6 T8), o `null` per tornare a quelli di oggi.
  setEngineTool(id: string | null): void;
  /// Manda l'opzione `chiave` dello strumento del motore `id` (K6 T8); il gesto dopo la vede.
  setEngineOption(id: string, chiave: string, valore: unknown): void;
  /// Lo stato dello strumento del motore `id` dall'ultimo esito che l'ha portato (K6 T8).
  statoStrumento(id: string): DrawingToolState | null;
  /// Ciò che la riga dei suggerimenti chiede per non promettere un tasto che non c'è.
  hintFacts(): FattiDeiSuggerimenti;
  /// Il colore dello strumento di adesso: uno della tavolozza o, dal livello
  /// Standard, uno a piacere, come lo legge `customColor`.
  setColor(color: string): void;
  setWidth(width: number): void;
  setShapeFill(fill: Riempimento): void;
  /// Riproduce il disegno coi tempi dei campioni (P12); il file non cambia.
  replay(speed: ReplaySpeed): void;
  /// La griglia: se si vede, se aggancia, e il passo.
  readonly grid: Grid;
  /// Un'altra griglia, da chi monta l'editor: non si annuncia e non torna a
  /// `onGridChange`. Un passo fuori dai limiti lascia quello di prima.
  setGrid(grid: Grid): void;
  /// Un'altra scelta dei cursori di precisione, da chi monta l'editor: non si scrive e non torna a
  /// `onPreciseCursorsChange`.
  setPreciseCursors(on: boolean): void;
  /// Barra fluttuante o colonna, a editor aperto (la lettura della scelta, `draw.barra`); non scrive.
  setBarra(barra: "fluttuante" | "colonna"): void;
  /// Altri colori recenti, da chi monta l'editor: non tornano a
  /// `onColorsChange`.
  setRecentColors(colors: readonly string[]): void;
  /// Altre penne salvate, da chi monta l'editor: non tornano a
  /// `onPensChange`.
  setSavedPens(pens: readonly SavedPen[]): void;
  /// Ciò che chi monta l'editor ricorda dei suggerimenti, letto o cambiato
  /// altrove: non torna a `onSuggestedChange`, se non con quelli visti qui
  /// che gli mancavano.
  setSuggestions(suggested: Suggested | null): void;
  select(keys: readonly string[]): void;
  deleteSelection(): void;
  undo(): void;
  redo(): void;
  /// Inquadra la pagina e tutto ciò che ne esce.
  fit(): void;
  /// Il foglio ha cambiato pagina, o la sua misura: la scelta si azzera e
  /// la pagina si inquadra.
  showSheet(): void;
  /// Applica `op` come un gesto, un passo di annulla col nome `label`: i
  /// comandi di chi monta l'editor, come la conferma della versione del PDF.
  /// `false` se non si è potuto.
  perform(label: DrawKey, op: Op): boolean;
  /// Ciò che la finestra «Esporta» chiede al disegno: gli oggetti scelti,
  /// per id, col riquadro che li contiene, e le tavole nel loro ordine.
  exportScene(): DrawExport;
  /// Le voci della banda di stato: zoom, puntatore, misure, oggetti.
  readonly status: DrawStatus;
  /// Il catalogo dei comandi di adesso: ciò che il disegno sa fare, col
  /// posto, il tasto e se si può.
  commands(): readonly DrawCommand[];
  focus(): void;
  dispose(): void;
}

/// Monta l'editor dentro `host`.
export function createDrawEditor(host: HTMLElement, initial: SceneEngine, owner: Lifetime, options: DrawEditorOptions = {}): DrawEditor {
  // I pezzi si montano nell'ordine del codice di prima: ognuno trova nel
  // contesto ciò che i precedenti hanno dato.
  const ctx = { host, initial, owner, options, compact: options.compact === true } as EditorContext;
  installState(ctx);
  installStatus(ctx);
  installBare(ctx);
  installOutline(ctx);
  installCommands(ctx);
  installCommandSearch(ctx);
  installToolbar(ctx);
  installBars(ctx);
  installStage(ctx);
  installView(ctx);
  installPreciseCursors(ctx, options.onPreciseCursorsChange);
  installMarks(ctx);
  installSpaziPittura(ctx);
  installTree(ctx);
  installPanel(ctx);
  installStyling(ctx);
  installControls(ctx);
  installOperations(ctx);
  installTooling(ctx);
  installGestureBegin(ctx);
  installSelectionGestures(ctx);
  installBoardView(ctx);
  installNib(ctx);
  installReplay(ctx);
  installRuler(ctx);
  installInkGestures(ctx);
  installInserts(ctx);
  installStrokeShapes(ctx);
  installGestiMotore(ctx);
  // La fila delle opzioni dello strumento del motore: dopo i gesti (stato e cambio
  // di strumento) e dopo la testata (la sua riga).
  installFilaMotore(ctx);
  // La fila di Fub sul foglio si toglie e torna quando cambia lo strumento del
  // motore: `sceltaMotore` non passa da `syncControls`.
  ctx.life.add(ctx.ascoltaStrumentoMotore(() => ctx.toolOptionsRow?.sync()));
  installCurvatureTool(ctx);
  installSheetCursor(ctx);
  installInput(ctx);
  installHandZoom(ctx);
  installNavigator(ctx);
  installWorkspace(ctx);
  installArranging(ctx);
  installSelectionCommands(ctx);
  installInkShape(ctx);
  installLayersGrid(ctx);
  installKeys(ctx);
  installClipboardCommands(ctx);
  installVaultImages(ctx);
  installBarraFluttuante(ctx);
  installLife(ctx);
  settleLayer(ctx);
  adottaLivello(ctx);
  const {
    has, following, style, history, root, surface, labelSurface, suggestions, panel, cursorMark, boardsNow, editable, newIds, showGrid,
    fit, selectedUnits, showHandles, closeDescriptions, showPanel, syncProperties, refresh, commit, undo, redo, deleteSelection, select,
    reveal, adopt, setReadOnly, setTool, sceltaMotore, setColor, setWidth, cancelGesture, undoable, redoable,
    visibleBoundsOf, dispose
  } = ctx;
  const stage: DrawStage = {
    get overlay() {
      return ctx.overlay;
    },
    layerMatrix: (id) => (id === ROOT ? IDENTITY : (ctx.currentIndex().layers.find((layer) => layer.id === id)?.matrix ?? null)),
    get camera() {
      return ctx.camera;
    },
    setCamera(next) {
      if (ctx.disposed) return;
      ctx.placed = true;
      ctx.setCamera({ scale: next.scale, angle: 0, tx: next.tx, ty: next.ty });
    },
    get width() {
      return ctx.surface.clientWidth;
    },
    get height() {
      return ctx.surface.clientHeight;
    },
  };
  return {
    element: root,
    status: ctx.status,
    commands: () => ctx.commands(),
    get engine() {
      return ctx.engine;
    },
    get workspace() {
      return ctx.workspace;
    },
    get features() {
      return ctx.features;
    },
    get tool() {
      return ctx.tool;
    },
    get engineTool() {
      return ctx.motoreTool;
    },
    get color() {
      return style().color;
    },
    get width() {
      return style().width;
    },
    get shapeFill() {
      return ctx.shapeFill;
    },
    get selection() {
      return ctx.selection;
    },
    get canUndo() {
      return undoable();
    },
    get canRedo() {
      return redoable();
    },
    stage,
    setBarra(next) {
      ctx.setBarra(next);
    },
    setPreciseCursors(next) {
      if (ctx.disposed) return;
      ctx.preciseCursors = next;
      ctx.applyToolCursor();
    },
    get grid() {
      return ctx.grid;
    },
    setGrid(next) {
      if (ctx.disposed) return;
      ctx.grid = checkedGrid(next, ctx.grid);
      if (ctx.grid.penId !== undefined && ctx.grid.penId !== "highlighter") ctx.penId = ctx.grid.penId;
      suggestions.relabel();
      showGrid();
      showHandles();
      panel.setClosed(ctx.grid.closed as readonly SectionId[]);
      // Nell'ispettore il pannello sta nella sua scheda: aperto o chiuso lo
      // dice chi la tiene.
      if (ctx.chrome.reveal === undefined && ctx.grid.panel !== null && has("properties") && ctx.grid.panel === panel.element.hidden) showPanel(ctx.grid.panel, false, false);
      syncProperties();
    },
    setSuggestions(suggested) {
      if (!ctx.disposed) suggestions.remember(suggested);
    },
    setRecentColors(colors) {
      if (ctx.disposed) return;
      ctx.recentColors = colors.slice(0, RECENT_COLORS);
      syncProperties();
    },
    setSavedPens(pens) {
      if (ctx.disposed) return;
      ctx.savedPens = pens;
      ctx.syncPenOptions();
    },
    setEngine(next) {
      if (ctx.disposed) return;
      if (next.model === null) throw new Error("documento in sola lettura: non si monta nell'editor");
      // Chi sposta o cancella guarda oggetti che il testo nuovo può non
      // avere più: il gesto si annulla. Tratto e forma si scrivono alla fine,
      // sul livello che c'è allora.
      if (ctx.current !== null && (ctx.current.kind === "select" || ctx.current.kind === "erase")) cancelGesture();
      ctx.receive(next);
      refresh();
    },
    recordText(next) {
      // Anche il testo nuovo dev'essere un disegno di Fub: uno straniero non
      // ha una cronologia in cui tornare indietro.
      if (ctx.disposed || !editable() || next.model === null || next.status !== "fubdraw") return false;
      if (ctx.current !== null && (ctx.current.kind === "select" || ctx.current.kind === "erase")) cancelGesture();
      const from = ctx.engine;
      ctx.receive(next);
      history.recordSwap("draw.action.source", from, ctx.engine);
      refresh();
      return true;
    },
    load(next) {
      if (ctx.disposed) return;
      if (next.model === null) throw new Error("documento in sola lettura: non si monta nell'editor");
      cancelGesture();
      const from = ctx.engine;
      ctx.engine = following(next);
      settleLayer(ctx);
      const follow = textFollower(from, ctx.engine);
      ctx.tree.follow(follow);
      ctx.accessPanel.follow(follow);
      ctx.loads++;
      closeDescriptions();
      history.clear();
      ctx.selection = [];
      // Il livello corrente resta (è del disegno, non dell'editor): il testo
      // riletto lo ritrova, o disegna in cima finché non c'è.
      ctx.boardChosen = null;
      ctx.isolation = null;
      ctx.cursor = null;
      cursorMark.hidden = true;
      refresh();
      ctx.placed = false;
      fit();
    },
    setReadOnly,
    watchPending: (listener) => ctx.sospeso.ascolta(listener),
    commitPending: () => ctx.sospeso.registra(),
    reveal,
    adopt,
    setSpace: (space, toolbar) => ctx.setSpace(space, toolbar),
    resetSpace: () => ctx.resetSpace(),
    retryCompleto: () => ctx.retryCompleto(),
    completoFailed: () => ctx.completoFailed(),
    spaceSnapshot: () => ctx.spaceSnapshot(),
    setTool,
    setEngineTool: (id) => sceltaMotore(id),
    setEngineOption: (id, chiave, valore) => ctx.opzioneMotore(id, chiave, valore),
    statoStrumento: (id) => ctx.statoStrumento(id),
    hintFacts: () => fattiDeiSuggerimenti(ctx),
    setColor: (color) => setColor(color),
    setWidth,
    setShapeFill(fill) {
      if (ctx.disposed) return;
      ctx.shapeFill = fill;
      ctx.syncShapeFill?.();
    },
    replay: (speed) => ctx.replay(speed),
    select,
    deleteSelection,
    undo,
    redo,
    fit,
    showSheet() {
      if (ctx.disposed) return;
      // L'altra pagina ha le sue coordinate: la selezione, il gruppo isolato
      // e il cursore erano di quella di prima.
      cancelGesture();
      ctx.selection = [];
      ctx.isolation = null;
      ctx.cursor = null;
      cursorMark.hidden = true;
      refresh();
      labelSurface();
      ctx.placed = false;
      fit();
    },
    perform(label, op) {
      if (ctx.disposed || !editable()) return false;
      cancelGesture();
      return commit(label, op) !== null;
    },
    exportScene() {
      const units = ctx.engine.model === null ? [] : selectedUnits();
      const bounds = visibleBoundsOf(units);
      // La richiesta trova gli oggetti per id: chi non ne ha uno lo riceve,
      // se il disegno si può scrivere.
      const fresh = editable() ? newIds() : null;
      const naming: Op[] = [];
      const ids: string[] = [];
      for (const unit of units) {
        if (unit.id !== null) {
          ids.push(unit.id);
        } else if (fresh !== null) {
          const id = fresh.next("object");
          naming.push({ op: "ident", path: [...unit.path], tag: unit.tag, id });
          ids.push(id);
        }
      }
      return {
        scene: {
          selection:
            units.length === 0
              ? null
              : { count: units.length, ids, box: bounds === null ? null : exportBox(bounds.min, bounds.max) },
          boards: boardsNow().map((board) => ({ id: board.id, name: board.name })),
        },
        naming: naming.length === 0 ? null : { op: "batch", ops: naming },
        named: naming.length,
      };
    },
    focus() {
      surface.focus({ preventScroll: true });
    },
    dispose,
  };
}
