// Dove accade una coppia di contrasto, detto nella lingua dell'interfaccia.
//
// La descrizione italiana sta accanto alla coppia (`contrast-fixture.ts` e
// `scrittoio/profile.ts`): lì spiega perché la coppia c'è. Qui c'è il suo
// inglese, per chi legge il rifiuto di un tema; `gate-language.test.ts` vuole
// che non ne manchi nessuna.
import { catalogLanguage, languageCurrent } from "../i18n/strings";

const EN: Readonly<Record<string, string>> = {
  "il corpo dell'app": "the body of the app",
  "la titlebar, la barra degli strumenti, le linguette": "the title bar, the toolbar, the tabs",
  "topbar, pannelli, modali": "top bar, panels, dialogs",
  "campi, pastiglie": "fields, pills",
  "una riga sotto il puntatore, o selezionata": "a row under the pointer, or selected",
  ".muted, i sottotitoli": ".muted, subtitles",
  "#pane-status e #views-status, che sono tutte muted": "#pane-status and #views-status, which are all muted",
  "i sottotitoli dentro un pannello": "subtitles inside a panel",
  "i sottotitoli dentro una pastiglia": "subtitles inside a pill",
  "il sottotitolo di una riga selezionata": "the subtitle of a selected row",
  "il testo di un bottone pieno": "the text of a filled button",
  "il testo di un bottone distruttivo": "the text of a destructive button",
  ".brand, i link-button al passaggio": ".brand, link buttons on hover",
  "il titolo di uno spazio, il chevron": "a space's title, the chevron",
  "un messaggio d'errore": "an error message",
  "un errore dentro un pannello": "an error inside a panel",
  "il fondo di un bottone, il bordo di un campo a fuoco": "a button's background, the border of a focused field",
  "il bordo attivo di una scheda": "the active border of a tab",
  "il contorno di una riga selezionata": "the outline of a selected row",
  "l'anello del fuoco": "the focus ring",
  "l'anello del fuoco dentro un pannello": "the focus ring inside a panel",
  "l'anello del fuoco su un campo": "the focus ring on a field",
  "un nodo del grafo": "a graph node",
  "il nodo della nota aperta": "the node of the open note",
  "il nodo sotto il puntatore": "the node under the pointer",
  "il corpo di una nota": "the body of a note",
  "un wikilink": "a wikilink",
  "un wikilink rotto": "a broken wikilink",
  "i numeri di riga": "line numbers",
  "un titolo reso": "a rendered heading",
  "il cursore di scrittura": "the text cursor",
  "il testo dell'interfaccia dentro un foglio": "interface text inside a sheet",
  "il percorso nella testata del foglio": "the path in the sheet's header",
  "un campo dentro un foglio": "a field inside a sheet",
  "il segnaposto di un campo": "a field's placeholder",
  "una riga premuta sulla scrivania": "a pressed row on the desk",
  "il sottotitolo di una riga premuta": "the subtitle of a pressed row",
  "una riga selezionata nel cassetto": "a selected row in the drawer",
  "l'etichetta di un controllo acceso": "the label of a control that is on",
  "un collegamento dentro una riga selezionata": "a link inside a selected row",
  "un collegamento nella testata del foglio": "a link in the sheet's header",
  "lo stesso collegamento sotto il puntatore": "the same link under the pointer",
  "un errore dentro un foglio": "an error inside a sheet",
  "un avviso sulla scrivania": "a warning on the desk",
  "un avviso dentro un foglio": "a warning inside a sheet",
  "un esito riuscito sulla scrivania": "a successful outcome on the desk",
  "un esito riuscito dentro un foglio": "a successful outcome inside a sheet",
  "una nota informativa sulla scrivania": "an informative note on the desk",
  "una nota informativa dentro un foglio": "an informative note inside a sheet",
  "il testo sopra un avviso pieno": "the text on a filled warning",
  "il testo sopra un esito pieno": "the text on a filled success notice",
  "il testo sopra una nota piena": "the text on a filled informative note",
  "il confine di un controllo sulla scrivania": "the border of a control on the desk",
  "il confine di un controllo dentro un foglio": "the border of a control inside a sheet",
  "il confine di un controllo dentro un campo": "the border of a control inside a field",
  "il confine di un controllo dentro un menu": "the border of a control inside a menu",
  "l'anello del fuoco dentro un foglio": "the focus ring inside a sheet",
  "il testo inserito di una revisione": "the inserted text of a revision",
  "il testo tolto di una revisione": "the deleted text of a revision",
  "l'onda di una parola sconosciuta": "the wavy line of an unknown word",
  "l'onda di un suggerimento di grammatica": "the wavy line of a grammar suggestion",
  "il filo di un commento": "a comment's line",
  "il testo di un risultato della ricerca": "the text of a search result",
  "un segno a vista in Live, col cursore accanto": "a mark shown in Live, with the cursor next to it",
  "il testo fantasma di un blocco vuoto": "the ghost text of an empty block",
  "l'onda di un segno non ancora chiuso": "the wavy line of a mark not closed yet",
  "la linea dove cade un blocco trascinato": "the line where a dragged block lands",
  "il testo del risultato corrente": "the text of the current result",
  "il testo automatico sulla carta di un file": "automatic text on a file's paper",
  "il testo selezionato sulla carta di un file": "selected text on a file's paper",
  "la riga del cursore sulla carta di un file": "the cursor's line on a file's paper",
  "un collegamento di Fub sulla carta di un file": "a Fub link on a file's paper",
  "un errore sulla carta di un file": "an error on a file's paper",
  "il testo inserito, sulla carta di un file": "inserted text, on a file's paper",
  "il testo tolto, sulla carta di un file": "deleted text, on a file's paper",
  "il cursore sulla carta di un file": "the cursor on a file's paper",
  "l'onda del correttore sulla carta di un file": "the spelling wavy line on a file's paper",
  "l'onda della grammatica sulla carta di un file": "the grammar wavy line on a file's paper",
  "il filo di un commento sulla carta di un file": "a comment's line on a file's paper",
  "un risultato della ricerca sulla carta di un file": "a search result on a file's paper",
  "il risultato corrente sulla carta di un file": "the current result on a file's paper",
  "l'etichetta di un bottone nella barra in una fila": "a button's label in the single-row toolbar",
  "un'icona spenta nella barra in una fila": "an icon that is off in the single-row toolbar",
  "il confine di un campo nella barra in una fila": "a field's border in the single-row toolbar",
  "il testo sul fondo esterno": "text on the outer background",
  "il testo secondario sul fondo esterno": "secondary text on the outer background",
  "il testo su una pillola o un selettore a segmenti": "text on a pill or a segmented control",
  "un'etichetta tenue su una pillola": "a faint label on a pill",
  "il testo su un riquadro del margine": "text on a margin card",
  "un'etichetta tenue su un riquadro del margine": "a faint label on a margin card",
  "un'aggiunta sulla carta": "an addition on paper",
  "una rimozione sulla carta": "a removal on paper",
  "il testo su una scheda d'inchiostro": "text on an ink card",
  "l'accento su una scheda d'inchiostro": "the accent on an ink card",
  "il testo secondario su una scheda d'inchiostro": "secondary text on an ink card",
  "un avviso su una scheda d'inchiostro": "a warning on an ink card",
  "un errore su una scheda d'inchiostro": "an error on an ink card",
};

/** Le descrizioni composte con un nome: una regola per famiglia. */
const EN_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/^la sintassi (\S+) sulla carta$/, "$1 syntax on paper"],
  [/^il testo di una revisione del (\d+)° autore$/, "the text of a revision by author $1"],
  [/^il testo di una revisione del (\d+)° autore, sulla carta di un file$/, "the text of a revision by author $1, on a file's paper"],
  [/^il colore di gruppo (\d+) sul foglio$/, "group color $1 on the sheet"],
  [/^il testo colorato «(.+)»$/, "text colored “$1”"],
  [/^il testo sul fondo «(.+)»$/, "text on the “$1” background"],
];

/** L'inglese di una descrizione, o `null` se manca. */
export function placeInEnglish(where: string): string | null {
  // Un selettore è uguale in ogni lingua.
  if (/^[.#]?[a-z]+(?:[-.:][a-z-]+)+(?:, [.#][a-z -]+)?$/.test(where)) return where;
  if (Object.prototype.hasOwnProperty.call(EN, where)) return EN[where]!;
  const pattern = EN_PATTERNS.find(([shape]) => shape.test(where));
  return pattern ? where.replace(pattern[0], pattern[1]) : null;
}

/** La descrizione di una coppia come la legge chi guarda. */
export function contrastPlace(where: string): string {
  return catalogLanguage(languageCurrent()) === "it" ? where : placeInEnglish(where) ?? where;
}
