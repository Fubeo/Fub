// L'inglese della scenografia del banco.
//
// L'host vero parla la lingua della shell: titoli delle view, comandi,
// impostazioni e alberi delle view arrivano già tradotti dai cataloghi Rust.
// La scenografia di `fake-ipc.ts` è scritta in italiano, e con la shell in
// inglese le sue frasi restavano italiane accanto a quelle della shell. Qui
// sta la sua traduzione, presa dove c'è dai cataloghi veri (`fub-features`,
// `fub-host/src/settings.rs`).
//
// Si traduce **solo il testo dell'interfaccia**: i campi in `UI_FIELDS`, e una
// stringa soltanto se è una chiave intera del dizionario. Il contenuto del
// vault (titoli delle note, estratti, intestazioni della struttura) resta
// com'è, come lo lascerebbe l'host vero. In italiano la scenografia esce
// identica, byte per byte: le baseline visive non cambiano.
import { catalogLanguage, resolvedLanguage } from "../src/i18n/strings";

/// I campi del contratto che portano testo dell'host e non dati dell'utente.
const UI_FIELDS = new Set([
  "title",
  "label",
  "description",
  "group",
  "subgroup",
  "name",
  "content",
  "subtitle",
  "detail",
  "placeholder",
  "job",
]);

/// Le frasi della scenografia, italiano → inglese.
export const ENGLISH: Readonly<Record<string, string>> = {
  // View.
  Struttura: "Outline",
  Collegamenti: "Links",
  Proprietà: "Properties",
  Cronologia: "History",
  Statistiche: "Statistics",
  Tag: "Tags",
  Grafo: "Graph",
  Cestino: "Trash",
  // Comandi della palette.
  "Crea una nota": "Create a note",
  "Una nota nuova nella cartella corrente": "A new note in the current folder",
  "Rinomina la nota": "Rename the note",
  "Cambia il nome del documento aperto": "Changes the name of the open document",
  "Cestina la nota": "Trash the note",
  "Sposta il documento nel cestino": "Moves the document to the trash",
  "Cerca nel vault": "Search the vault",
  "Apre il pannello di ricerca": "Opens the search panel",
  "Apri la nota di oggi": "Open today's note",
  "Il diario del giorno, creandolo se manca": "The daily note, created if missing",
  "Annulla l'ultima operazione": "Undo the last operation",
  "La pila strutturale": "The structural stack",
  "Svuota il cestino": "Empty the trash",
  "Cancella davvero ciò che è cestinato": "Really deletes what is in the trash",
  // La domanda del cestino della scenografia (`fub-features/src/trash.rs`).
  "Distruggo definitivamente 3 voci del cestino? Non si torna indietro.":
    "Permanently destroy 3 trash entries? There is no way back.",
  "Statistiche del documento": "Document statistics",
  "Parole, caratteri, collegamenti": "Words, characters, links",
  // Barra di formattazione (`fub-features/src/formatting.rs`).
  Annulla: "Undo",
  Ripeti: "Redo",
  "Titolo 1": "Heading 1",
  "Titolo 2": "Heading 2",
  Grassetto: "Bold",
  Corsivo: "Italic",
  Codice: "Code",
  Collegamento: "Link",
  "Elenco puntato": "Bulleted list",
  "Elenco di cose da fare": "Task list",
  Citazione: "Quote",
  // Impostazioni (`fub-host/src/settings.rs`).
  Aspetto: "Appearance",
  // I titoli dentro i gruppi (`fub-host/src/settings/subgroups.rs`).
  "Tema e colori": "Theme and colours",
  "Spazio e movimento": "Space and motion",
  Testo: "Text",
  "Documenti e diagrammi": "Documents and diagrams",
  Scrittura: "Writing",
  "Cursore e righe": "Cursor and lines",
  "Barre e menu": "Bars and menus",
  Formule: "Formulas",
  "Fogli di calcolo": "Spreadsheets",
  Diagnostica: "Diagnostics",
  Disegni: "Drawings",
  "Spazio dell'interfaccia": "Interface spacing",
  "Quanto posto prendono le barre attorno ai fogli: 0 comoda, 4 minima. I fogli non cambiano.":
    "How much room the bars around the sheets take: 0 roomy, 4 minimal. The sheets do not change.",
  Tema: "Theme",
  "In che luce si guarda Fub. «Come il sistema» segue il sistema operativo.":
    "The light Fub is seen in. “Like the system” follows the operating system.",
  "Come il sistema": "Like the system",
  Chiaro: "Light",
  Scuro: "Dark",
  Contrasto: "Contrast",
  "Segue il sistema oppure usa sempre il contrasto normale o alto.":
    "Follows the system, or always uses normal or high contrast.",
  Normale: "Normal",
  Alto: "High",
  Densità: "Density",
  "Compatta o allarga la spaziatura dei controlli senza cambiare la disposizione dei pannelli.":
    "Tightens or loosens the spacing of controls without changing the panel layout.",
  Compatta: "Compact",
  Comoda: "Comfortable",
  Rilassata: "Relaxed",
  "Le barre": "Bars",
  "Il vassoio sotto le schede, le barre dei comandi e la colonna degli strumenti: chiaro, vicino alla carta, o marcato, che si stacca di più.":
    "The tray under the tabs, the command bars and the tools column: light, close to the paper, or marked, standing out more.",
  Chiare: "Light",
  Marcate: "Marked",
  "Corpo del testo (px)": "Text size (px)",
  "Dimensione del testo nelle superfici di lettura.": "Size of the text on reading surfaces.",
  Interlinea: "Line height",
  "Passo verticale della prosa lunga.": "Vertical rhythm of long prose.",
  "Misura della riga (caratteri)": "Line length (characters)",
  "Larghezza massima della colonna di lettura.": "Maximum width of the reading column.",
  "Carattere di lettura": "Reading typeface",
  "Famiglia usata per la prosa lunga.": "Family used for long prose.",
  "Del sistema": "System",
  "Tinta dell'accento": "Accent hue",
  "Il colore di collegamenti, fuoco e selezione. Chiarezza e intensità si adattano da sole per restare leggibili.":
    "The colour of links, focus and selection. Lightness and intensity adapt by themselves to stay readable.",
  "Zoom interfaccia": "Interface zoom",
  "Quanto è grande tutta l'interfaccia, dal 50% al 200%.": "How large the whole interface is, from 50% to 200%.",
  "Tema installato": "Installed theme",
  "L'id del tema montato; si sceglie dal catalogo dei temi.": "The id of the mounted theme; chosen from the theme catalog.",
  Animazioni: "Animations",
  "Segue la preferenza del sistema, oppure toglie rimbalzi e scene, oppure riduce sempre le animazioni dell'interfaccia.":
    "Follow the system preference, or drop bounces and scenes, or always reduce interface animations.",
  Calme: "Calm",
  Ridotte: "Reduced",
  "Fotogrammi al secondo": "Frame rate",
  "Tetto delle animazioni disegnate dall'interfaccia. Il massimo segue il refresh dello schermo, qualunque sia.":
    "Cap for animations drawn by the interface. The maximum follows the display refresh rate, whatever it is.",
  "Massimo dello schermo": "Display maximum",
  "Stile dei diagrammi": "Diagram style",
  "Colori e tratto dei diagrammi Mermaid; «%% stile: nome» lo cambia per uno solo.":
    "Colors and stroke of Mermaid diagrams; “%% style: name” changes a single one.",
  "Armonia — segue il tema": "Harmony — follows the theme",
  "Acquerello — tinte pastello": "Watercolor — pastels on paper",
  "Aurora — colori vivi e profondi": "Aurora — vivid and deep",
  "Blueprint — tavola tecnica": "Blueprint — technical drawing",
  "Inchiostro — editoriale": "Ink — editorial",
  "Aspetto dei documenti": "Document appearance",
  "Come si mostra un file che ha un aspetto suo, come un documento: la sua pagina, o la pagina adattata alla luce del tema. Automatico sceglie la pagina, e quella adattata con il contrasto alto.":
    "How a file with a look of its own, such as a document, is shown: its own page, or the page adapted to the theme's light. Automatic picks the page, and the adapted one with high contrast.",
  Automatico: "Automatic",
  Pagina: "Page",
  "Pagina adattata": "Adapted page",
  "Carattere dell'interfaccia": "Interface font",
  "Famiglia di barre, cassetti, menu e finestre.": "Font family of bars, drawers, menus and dialogs.",
  "Carattere del codice": "Code font",
  "Famiglia a spaziatura fissa del codice e del sorgente.": "Monospaced font family for code and source.",
  "Frammenti di stile": "Style snippets",
  "Piccoli fogli CSS scritti da te, da accendere uno per uno. Restano su questo computer, cambiano solo le parti dell'aspetto che il tema lascia aperte e non scaricano niente dalla rete.":
    "Small CSS sheets you write, turned on one by one. They stay on this computer, change only the parts of the look the theme leaves open, and fetch nothing from the network.",
  "Blocchi: maniglie e selezione": "Blocks: handles and selection",
  "Accesi, ogni blocco ha la maniglia e il «+», Esc seleziona il blocco e Ctrl A prende il blocco, poi tutti. Spenti, Scrittura è un editor di testo: Ctrl A seleziona tutto il testo e Ctrl D la prossima occorrenza.":
    "On, every block has its handle and «+», Esc selects the block and Ctrl A takes the block, then all of them. Off, Writing is a text editor: Ctrl A selects all the text and Ctrl D the next occurrence.",
  "Numeri di riga": "Line numbers",
  "Mostra la grondaia con il numero di ogni riga.": "Shows the gutter with the number of each line.",
  "Larghezza della colonna": "Column width",
  "In caratteri. Sotto i quaranta la prosa si spezza.": "In characters. Below forty the prose breaks.",
  "Cartella del diario": "Daily notes folder",
  "Dove finiscono le note del giorno.": "Where the daily notes go.",
  "Cartelle escluse": "Excluded folders",
  "Non entrano nell'indice e non compaiono nella ricerca.": "They stay out of the index and out of search.",
  "Livello del log": "Log level",
  "Quanto scrive Fub sul proprio diario di bordo.": "How much Fub writes to its own log.",
  "Solo errori": "Errors only",
  Avvisi: "Warnings",
  Informazioni: "Information",
  "Livello d'interfaccia": "Interface level",
  Essenziale: "Essential",
  // Componenti e lavori.
  Versioni: "Versions",
  "Reindicizzazione del vault": "Reindexing the vault",
  "Snapshot delle versioni": "Version snapshot",
  // Alberi delle view (`fub-features`: backlinks, properties, versioning,
  // stats, tags, trash, graph, outline).
  "Nessuna nota aperta.": "No note open.",
  "Nessun heading.": "No headings.",
  "In entrata · 2": "Incoming · 2",
  "In entrata · 3": "Incoming · 3",
  "Dalle proprietà · 1": "From properties · 1",
  "Proprietà: guida, vedi": "Properties: guida, vedi",
  "In uscita · 2": "Outgoing · 2",
  "Menzioni non collegate · 1": "Unlinked mentions · 1",
  Collega: "Link",
  "Menzioni uscenti non collegate · 0": "Outgoing unlinked mentions · 0",
  "Nessuna menzione non collegata.": "No unlinked mentions.",
  "Filtro avanzato": "Advanced filter",
  "Filtro (QueryExpr JSON)": "Filter (QueryExpr JSON)",
  Parole: "Words",
  Modificata: "Modified",
  "Versioni: 4": "Versions: 4",
  "19 agosto 2026, 09:12": "August 19, 2026, 09:12",
  "18 agosto 2026, 17:40": "August 18, 2026, 17:40",
  "18 agosto 2026, 11:02": "August 18, 2026, 11:02",
  "12 agosto 2026, 11:05": "August 12, 2026, 11:05",
  "Versione attuale": "Current version",
  "+22 byte": "+22 bytes",
  "+1.139 byte": "+1,139 bytes",
  "Prima versione · 2.251 byte": "First version · 2,251 bytes",
  "Versione del 18 agosto 2026, 17:40": "Version of August 18, 2026, 17:40",
  Ripristina: "Restore",
  "Mostra il testo": "Show the text",
  "Copia il testo": "Copy the text",
  "Chiudi l'anteprima": "Close the preview",
  "Rispetto a questa versione, la nota attuale ha 2 righe in più e 1 in meno.":
    "Compared with this version, the current note has 2 more lines and 1 fewer.",
  "… 4 righe uguali": "… 4 unchanged lines",
  "412 parole": "412 words",
  "2 min di lettura": "2 min read",
  "12 note": "12 notes",
  "7 note": "7 notes",
  "3 note": "3 notes",
  "9 note": "9 notes",
  "4 note": "4 notes",
  "2 note": "2 notes",
  "Il cestino è vuoto": "The trash is empty",
  "Ciò che si cestina resta qui finché non lo si svuota.": "What you trash stays here until you empty it.",
  "Il grafo, per chi non sa disegnarlo.": "The graph, for those who cannot draw it.",
  "App esterne": "External apps",
  "Dove sono le app Craft": "Where the Craft apps are",
  "Una riga per programma, come vectorcraft=/opt/vc/vectorcraft, o vectorcraft-cli=… per la riga di comando. Il percorso intero vince su quello che Fub trova da solo.":
    "One line per program, like vectorcraft=/opt/vc/vectorcraft, or vectorcraft-cli=… for the command line. The full path wins over what Fub finds on its own.",
  "Anteprime fatte dalle app": "Previews made by the apps",
  "Fub fa fare l'anteprima di un file che non ne ha una all'app che lo apre, su una copia, solo quando apri il file tu.":
    "Fub has the app that opens a file make the preview the file lacks, on a copy, only when you open the file yourself.",
  "Chiedi la prima volta": "Ask the first time",
  Accese: "On",
  Spente: "Off",
  "Peso massimo da leggere per un'anteprima (MiB)": "Largest file to read for a preview (MiB)",
  "Un file che va letto intero per l'anteprima e pesa di più resta senza: i file che si leggono a pezzi non hanno limite.":
    "A file that has to be read whole for its preview and weighs more stays without one: files read in pieces have no limit.",
  "Miniature nell'albero": "Thumbnails in the tree",
  "Accanto al nome di un file Craft, di un RAW, di un PDF o di un documento, la piccola anteprima che il file ha già. L'albero non avvia mai un'app.":
    "Next to the name of a Craft file, a RAW, a PDF or a document, the small preview the file already has. The tree never starts an app.",
  "Mostra i file XMP nell'albero": "Show XMP files in the tree",
  "Spento, gli XMP spariscono dall'albero: la ricerca li trova e la foto mostra i loro dati.":
    "Off, XMP files disappear from the tree: search finds them and the photo shows their data.",
  // Le due preferenze della griglia (`fub-host/src/settings.rs`, griglia T9).
  "Segno della copia nei fogli di calcolo": "Copy mark in spreadsheets",
  "Che cosa resta sulle celle che copi: un tratteggio largo finché non incolli, un battito che si accende e svanisce, o tutti e due. Il taglio resta sempre un tratteggio fitto.":
    "What stays on the cells you copy: a wide dashed outline until you paste, a pulse that lights up and fades, or both. Cut always keeps a dense dashed outline.",
  "Tratteggio e battito": "Dashes and pulse",
  "Solo il tratteggio": "Dashes only",
  "Solo il battito": "Pulse only",
  "Velocità della selezione nei fogli di calcolo": "Selection speed in spreadsheets",
  "Come la selezione va alla cella nuova, coi tasti e col puntatore: scivola più svelta, come di norma o più morbida, oppure salta di cella in cella. Col movimento ridotto si ferma subito, qualunque sia la scelta.":
    "How the selection moves to the new cell, with the keys and the pointer: it glides faster, as usual or softer, or it jumps from cell to cell. With reduced motion it stops at once, whatever you choose.",
  Svelta: "Quick",
  "Come di norma": "As usual",
  Morbida: "Soft",
  "A scatti": "In steps",
};

/// La scenografia nella lingua in cui parla adesso la shell.
/// `dictionary` serve a chi aggiunge frasi sue alla scenografia.
export function inShellLanguage<T>(value: T, dictionary: Readonly<Record<string, string>> = ENGLISH): T {
  return catalogLanguage(resolvedLanguage()) === "en" ? translated(value, dictionary) : value;
}

/// `value` con ogni testo dell'interfaccia passato da `dictionary`. Separata
/// dalla lingua corrente perché la si prova senza toccare quella della shell.
export function translated<T>(value: T, dictionary: Readonly<Record<string, string>>): T {
  return walk(value, false, dictionary) as T;
}

function walk(value: unknown, ui: boolean, dictionary: Readonly<Record<string, string>>): unknown {
  if (typeof value === "string") {
    return ui && Object.prototype.hasOwnProperty.call(dictionary, value) ? dictionary[value] : value;
  }
  if (Array.isArray(value)) return value.map((item) => walk(item, ui, dictionary));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, walk(item, UI_FIELDS.has(key), dictionary)]),
    );
  }
  return value;
}
