//! La **barra di formattazione** come `CommandProvider`: i pulsanti con cui si
//! scrive il Markdown senza ricordarne la sintassi.
//!
//! # Chi fa cosa
//!
//! Il plugin dichiara la barra: **quali** pulsanti ci sono, in **che ordine**,
//! come si chiamano e cosa fanno, in ogni lingua del suo catalogo. Ogni
//! pulsante è un comando offerto in [`CommandSurface::Toolbar`], quindi sta
//! anche nella palette e si può legare a una scorciatoia dalle impostazioni,
//! per la stessa via di ogni altro comando. Spegnere il bundle toglie la barra
//! intera; riaccenderlo la rimette.
//!
//! La modifica del testo **non** è sua, e non potrebbe esserlo: cursore,
//! selezione e cronologia locale sono della superficie che scrive (0190), e
//! un giro sull'IPC per ogni pulsante sarebbe il costo sbagliato per mettere
//! una parola in grassetto. L'id di ogni comando è quindi un'**azione
//! dell'editor** (`markdown.bold`, `markdown.table.row.after`): la shell la
//! esegue sulla superficie del riquadro, e ne mostra lo stato — premuto dove
//! il cursore è già in grassetto, spento fuori da una tabella.
//!
//! Invocato dalla palette o da una scorciatoia, il comando risponde con
//! l'intento [`EDITOR_ACTION_NS`], che la shell esegue sulla superficie col
//! fuoco. È un intento privilegiato: soltanto il core chiede alla shell di
//! scrivere nella nota aperta, ed è anche il solo che nomina un id senza
//! namespace, cioè un'azione dell'editor.
//!
//! # Perché non dichiara accordi
//!
//! Le scorciatoie di queste azioni sono della keymap del profilo Markdown
//! (`Mod-b` è il grassetto dentro l'editor, dove l'editor vince). Dichiararle
//! anche qui le metterebbe due volte nel registro dei tasti; la barra le mostra
//! nel suggerimento, leggendole dalla superficie.

use fub_abi::command::{
    CommandEffect, CommandOutcome, CommandScope, CommandSpec, CommandSurface, InvokeMode,
    ParamKind, ParamSpec,
};
use fub_abi::error::PluginError;
use fub_abi::text::{StringCatalog, Text};
use fub_abi::traits::{CommandProvider, HostApi};
use fub_abi::ui::EDITOR_ACTION_NS;

/// L'id del componente.
pub const FORMATTING_ID: &str = "fub.formatting";

/// Un pulsante: l'id dell'azione dell'editor, poi titolo e descrizione in
/// italiano e in inglese.
type Button = [&'static str; 5];

/// La barra, nell'ordine in cui la shell la disegna. I gruppi e i menu a
/// tendina li decide chi disegna, a partire dalle azioni: qui c'è la scelta di
/// cosa offrire e in che sequenza.
const BUTTONS: &[Button] = &[
    // La cronologia della superficie.
    [
        "text.undo",
        "Annulla modifica",
        "Annulla l'ultima modifica del testo in questo riquadro.",
        "Undo edit",
        "Undoes the last text edit in this pane.",
    ],
    [
        "text.redo",
        "Ripeti modifica",
        "Ripete la modifica del testo appena annullata.",
        "Redo edit",
        "Redoes the text edit that was just undone.",
    ],
    // Il tipo di paragrafo.
    [
        "markdown.paragraph",
        "Testo",
        "Toglie il titolo dalle righe selezionate.",
        "Normal text",
        "Turns the selected headings back into plain lines.",
    ],
    [
        "markdown.heading.1",
        "Titolo 1",
        "Fa delle righe selezionate un titolo di primo livello.",
        "Heading 1",
        "Turns the selected lines into a first-level heading.",
    ],
    [
        "markdown.heading.2",
        "Titolo 2",
        "Fa delle righe selezionate un titolo di secondo livello.",
        "Heading 2",
        "Turns the selected lines into a second-level heading.",
    ],
    [
        "markdown.heading.3",
        "Titolo 3",
        "Fa delle righe selezionate un titolo di terzo livello.",
        "Heading 3",
        "Turns the selected lines into a third-level heading.",
    ],
    [
        "markdown.heading.4",
        "Titolo 4",
        "Fa delle righe selezionate un titolo di quarto livello.",
        "Heading 4",
        "Turns the selected lines into a fourth-level heading.",
    ],
    [
        "markdown.heading.5",
        "Titolo 5",
        "Fa delle righe selezionate un titolo di quinto livello.",
        "Heading 5",
        "Turns the selected lines into a fifth-level heading.",
    ],
    [
        "markdown.heading.6",
        "Titolo 6",
        "Fa delle righe selezionate un titolo di sesto livello.",
        "Heading 6",
        "Turns the selected lines into a sixth-level heading.",
    ],
    // Il testo in riga.
    [
        "markdown.bold",
        "Grassetto",
        "Mette o toglie il grassetto sulla selezione o sulla parola.",
        "Bold",
        "Adds or removes bold on the selection or the word.",
    ],
    [
        "markdown.italic",
        "Corsivo",
        "Mette o toglie il corsivo sulla selezione o sulla parola.",
        "Italic",
        "Adds or removes italic on the selection or the word.",
    ],
    [
        "markdown.strikethrough",
        "Barrato",
        "Barra o toglie la barratura dalla selezione o dalla parola.",
        "Strikethrough",
        "Adds or removes strikethrough on the selection or the word.",
    ],
    [
        "markdown.underline",
        "Sottolineato",
        "Sottolinea la selezione con `<u>`, o toglie la sottolineatura.",
        "Underline",
        "Underlines the selection with `<u>`, or removes the underline.",
    ],
    [
        "markdown.superscript",
        "Apice",
        "Scrive la selezione in apice con `^`, o la riporta in riga.",
        "Superscript",
        "Raises the selection with `^`, or puts it back on the line.",
    ],
    [
        "markdown.subscript",
        "Pedice",
        "Scrive la selezione in pedice con `~`, o la riporta in riga.",
        "Subscript",
        "Lowers the selection with `~`, or puts it back on the line.",
    ],
    [
        "markdown.highlight",
        "Evidenziato",
        "Evidenzia la selezione con `==`, o toglie l'evidenziatura.",
        "Highlight",
        "Highlights the selection with `==`, or removes the highlight.",
    ],
    [
        "markdown.code",
        "Codice in riga",
        "Scrive la selezione come codice in riga, o la riporta a testo.",
        "Inline code",
        "Marks the selection as inline code, or turns it back into text.",
    ],
    [
        "markdown.math",
        "Formula in riga",
        "Scrive la selezione come formula `$…$`, o la riporta a testo.",
        "Inline math",
        "Marks the selection as a `$…$` formula, or turns it back into text.",
    ],
    [
        "markdown.comment",
        "Commento",
        "Nasconde la selezione dalla resa con `%%`, o la rende di nuovo visibile.",
        "Comment",
        "Hides the selection from the rendering with `%%`, or shows it again.",
    ],
    [
        "markdown.clear",
        "Cancella formattazione",
        "Toglie grassetto, corsivo, barrato, evidenziato e codice dalla selezione.",
        "Clear formatting",
        "Removes bold, italic, strikethrough, highlight and code from the selection.",
    ],
    // I colori del contenuto (K1): nove nomi, come Notion, per il testo e per
    // il fondo; «predefinito» toglie il colore.
    [
        "markdown.color.default",
        "Testo predefinito",
        "Toglie il colore del testo dalla selezione o dalla riga.",
        "Default text",
        "Removes the text color from the selection or the line.",
    ],
    [
        "markdown.color.gray",
        "Testo grigio",
        "Colora di grigio la selezione, o il testo della riga, con `fub-color-gray`.",
        "Gray text",
        "Colors the selection, or the line's text, gray with `fub-color-gray`.",
    ],
    [
        "markdown.color.brown",
        "Testo marrone",
        "Colora di marrone la selezione, o il testo della riga, con `fub-color-brown`.",
        "Brown text",
        "Colors the selection, or the line's text, brown with `fub-color-brown`.",
    ],
    [
        "markdown.color.orange",
        "Testo arancione",
        "Colora di arancione la selezione, o il testo della riga, con `fub-color-orange`.",
        "Orange text",
        "Colors the selection, or the line's text, orange with `fub-color-orange`.",
    ],
    [
        "markdown.color.yellow",
        "Testo giallo",
        "Colora di giallo la selezione, o il testo della riga, con `fub-color-yellow`.",
        "Yellow text",
        "Colors the selection, or the line's text, yellow with `fub-color-yellow`.",
    ],
    [
        "markdown.color.green",
        "Testo verde",
        "Colora di verde la selezione, o il testo della riga, con `fub-color-green`.",
        "Green text",
        "Colors the selection, or the line's text, green with `fub-color-green`.",
    ],
    [
        "markdown.color.blue",
        "Testo blu",
        "Colora di blu la selezione, o il testo della riga, con `fub-color-blue`.",
        "Blue text",
        "Colors the selection, or the line's text, blue with `fub-color-blue`.",
    ],
    [
        "markdown.color.purple",
        "Testo viola",
        "Colora di viola la selezione, o il testo della riga, con `fub-color-purple`.",
        "Purple text",
        "Colors the selection, or the line's text, purple with `fub-color-purple`.",
    ],
    [
        "markdown.color.pink",
        "Testo rosa",
        "Colora di rosa la selezione, o il testo della riga, con `fub-color-pink`.",
        "Pink text",
        "Colors the selection, or the line's text, pink with `fub-color-pink`.",
    ],
    [
        "markdown.color.red",
        "Testo rosso",
        "Colora di rosso la selezione, o il testo della riga, con `fub-color-red`.",
        "Red text",
        "Colors the selection, or the line's text, red with `fub-color-red`.",
    ],
    [
        "markdown.background.default",
        "Fondo predefinito",
        "Toglie il colore di fondo dalla selezione o dalla riga.",
        "Default background",
        "Removes the background color from the selection or the line.",
    ],
    [
        "markdown.background.gray",
        "Fondo grigio",
        "Dà alla selezione, o al testo della riga, il fondo grigio con `fub-bg-gray`.",
        "Gray background",
        "Gives the selection, or the line's text, a gray background with `fub-bg-gray`.",
    ],
    [
        "markdown.background.brown",
        "Fondo marrone",
        "Dà alla selezione, o al testo della riga, il fondo marrone con `fub-bg-brown`.",
        "Brown background",
        "Gives the selection, or the line's text, a brown background with `fub-bg-brown`.",
    ],
    [
        "markdown.background.orange",
        "Fondo arancione",
        "Dà alla selezione, o al testo della riga, il fondo arancione con `fub-bg-orange`.",
        "Orange background",
        "Gives the selection, or the line's text, a orange background with `fub-bg-orange`.",
    ],
    [
        "markdown.background.yellow",
        "Fondo giallo",
        "Dà alla selezione, o al testo della riga, il fondo giallo con `fub-bg-yellow`.",
        "Yellow background",
        "Gives the selection, or the line's text, a yellow background with `fub-bg-yellow`.",
    ],
    [
        "markdown.background.green",
        "Fondo verde",
        "Dà alla selezione, o al testo della riga, il fondo verde con `fub-bg-green`.",
        "Green background",
        "Gives the selection, or the line's text, a green background with `fub-bg-green`.",
    ],
    [
        "markdown.background.blue",
        "Fondo blu",
        "Dà alla selezione, o al testo della riga, il fondo blu con `fub-bg-blue`.",
        "Blue background",
        "Gives the selection, or the line's text, a blue background with `fub-bg-blue`.",
    ],
    [
        "markdown.background.purple",
        "Fondo viola",
        "Dà alla selezione, o al testo della riga, il fondo viola con `fub-bg-purple`.",
        "Purple background",
        "Gives the selection, or the line's text, a purple background with `fub-bg-purple`.",
    ],
    [
        "markdown.background.pink",
        "Fondo rosa",
        "Dà alla selezione, o al testo della riga, il fondo rosa con `fub-bg-pink`.",
        "Pink background",
        "Gives the selection, or the line's text, a pink background with `fub-bg-pink`.",
    ],
    [
        "markdown.background.red",
        "Fondo rosso",
        "Dà alla selezione, o al testo della riga, il fondo rosso con `fub-bg-red`.",
        "Red background",
        "Gives the selection, or the line's text, a red background with `fub-bg-red`.",
    ],
    // Collegamenti e rimandi.
    [
        "markdown.link",
        "Link",
        "Fa della selezione un link, o toglie il link lasciandone il testo.",
        "Link",
        "Turns the selection into a link, or removes the link and keeps its text.",
    ],
    [
        "markdown.wikilink",
        "Link a una nota",
        "Fa della selezione un collegamento `[[…]]` a un'altra nota.",
        "Link to a note",
        "Turns the selection into a `[[…]]` link to another note.",
    ],
    [
        "markdown.embed",
        "Incorpora una nota",
        "Incorpora nel testo un'altra nota, o un suo file, con `![[…]]`.",
        "Embed a note",
        "Embeds another note, or one of its files, in the text with `![[…]]`.",
    ],
    [
        "markdown.image",
        "Immagine",
        "Inserisce un'immagine, con la selezione come testo alternativo.",
        "Image",
        "Inserts an image, with the selection as its alternative text.",
    ],
    [
        "markdown.footnote",
        "Nota a piè di pagina",
        "Inserisce un richiamo numerato e ne scrive la nota in fondo.",
        "Footnote",
        "Inserts a numbered reference and writes its note at the end.",
    ],
    [
        "markdown.footnote.delete",
        "Elimina nota a piè di pagina",
        "Toglie la nota del cursore: i suoi richiami e la sua definizione.",
        "Delete footnote",
        "Removes the cursor's footnote: its references and its definition.",
    ],
    // Liste.
    [
        "markdown.list.bullet",
        "Elenco puntato",
        "Fa delle righe selezionate un elenco puntato, o lo toglie.",
        "Bulleted list",
        "Turns the selected lines into a bulleted list, or removes it.",
    ],
    [
        "markdown.list.ordered",
        "Elenco numerato",
        "Fa delle righe selezionate un elenco numerato, o lo toglie.",
        "Numbered list",
        "Turns the selected lines into a numbered list, or removes it.",
    ],
    [
        "markdown.list.task",
        "Elenco di attività",
        "Fa delle righe selezionate attività da spuntare, o le riporta a voci.",
        "Task list",
        "Turns the selected lines into tasks to check, or back into items.",
    ],
    [
        "markdown.list.indent",
        "Aumenta rientro",
        "Porta le voci selezionate un livello più in dentro.",
        "Indent",
        "Moves the selected items one level in.",
    ],
    [
        "markdown.list.dedent",
        "Riduci rientro",
        "Porta le voci selezionate un livello più in fuori.",
        "Outdent",
        "Moves the selected items one level out.",
    ],
    // Blocchi.
    [
        "markdown.quote",
        "Citazione",
        "Fa delle righe selezionate una citazione, o toglie un livello di citazione.",
        "Quote",
        "Turns the selected lines into a quote, or removes one quote level.",
    ],
    [
        "markdown.callout",
        "Riquadro",
        "Racchiude le righe selezionate in un riquadro `> [!note]`.",
        "Callout",
        "Wraps the selected lines in a `> [!note]` callout.",
    ],
    [
        "markdown.details",
        "Ripiegabile",
        "Racchiude le righe selezionate in un blocco che si apre e si chiude, col sommario in cima.",
        "Toggle",
        "Wraps the selected lines in a block that opens and closes, with a summary on top.",
    ],
    [
        "markdown.columns",
        "Colonne",
        "Mette i blocchi selezionati uno accanto all'altro, da due a quattro colonne.",
        "Columns",
        "Puts the selected blocks side by side, in two to four columns.",
    ],
    [
        "markdown.codeblock",
        "Blocco di codice",
        "Racchiude le righe selezionate in un blocco di codice, o lo toglie.",
        "Code block",
        "Wraps the selected lines in a code block, or removes it.",
    ],
    [
        "markdown.mathblock",
        "Blocco di formula",
        "Racchiude le righe selezionate fra `$$`, o toglie il blocco.",
        "Math block",
        "Wraps the selected lines between `$$`, or removes the block.",
    ],
    [
        "markdown.diagram",
        "Diagramma",
        "Inserisce un blocco `mermaid` e ne propone i modelli.",
        "Diagram",
        "Inserts a `mermaid` block and offers its templates.",
    ],
    [
        "markdown.rule",
        "Linea di separazione",
        "Inserisce una linea orizzontale dopo la riga corrente.",
        "Horizontal rule",
        "Inserts a horizontal rule after the current line.",
    ],
    [
        "markdown.toc",
        "Indice",
        "Inserisce l'indice dei titoli della nota, che si aggiorna da solo.",
        "Table of contents",
        "Inserts a table of contents of the note's headings, which keeps itself up to date.",
    ],
    [
        "markdown.mention",
        "Persona",
        "Scrive `@` e propone le persone del vault, o ne crea una.",
        "Person",
        "Writes `@` and offers the vault's people, or creates one.",
    ],
    [
        "markdown.date",
        "Data",
        "Scrive `@` e propone i giorni, col link alla loro giornaliera.",
        "Date",
        "Writes `@` and offers days, linked to their daily note.",
    ],
    [
        "markdown.linkcard",
        "Pagina web",
        "Apre un paragrafo per un indirizzo web, che si vede come una scheda.",
        "Web page",
        "Opens a paragraph for a web address, shown as a card.",
    ],
    // Proprietà: il frontmatter scritto dall'editor.
    [
        "markdown.property.add",
        "Aggiungi proprietà",
        "Apre una riga per una proprietà nuova nel frontmatter, o lo crea in cima alla nota.",
        "Add property",
        "Opens a line for a new property in the frontmatter, or creates it at the top of the note.",
    ],
    [
        "markdown.property.up",
        "Sposta proprietà in su",
        "Porta la proprietà del cursore prima di quella sopra, con tutti i suoi valori.",
        "Move property up",
        "Moves the cursor's property before the one above, with all its values.",
    ],
    [
        "markdown.property.down",
        "Sposta proprietà in giù",
        "Porta la proprietà del cursore dopo quella sotto, con tutti i suoi valori.",
        "Move property down",
        "Moves the cursor's property after the one below, with all its values.",
    ],
    // Tabelle.
    [
        "markdown.table",
        "Tabella",
        "Inserisce una tabella, o fa una tabella delle righe separate da tabulazioni.",
        "Table",
        "Inserts a table, or makes one out of lines separated by tabs.",
    ],
    [
        "markdown.table.row.before",
        "Riga sopra",
        "Aggiunge una riga vuota sopra quella del cursore.",
        "Row above",
        "Adds an empty row above the cursor's row.",
    ],
    [
        "markdown.table.row.after",
        "Riga sotto",
        "Aggiunge una riga vuota sotto quella del cursore.",
        "Row below",
        "Adds an empty row below the cursor's row.",
    ],
    [
        "markdown.table.row.up",
        "Sposta riga in su",
        "Scambia la riga del cursore con quella sopra.",
        "Move row up",
        "Swaps the cursor's row with the one above.",
    ],
    [
        "markdown.table.row.down",
        "Sposta riga in giù",
        "Scambia la riga del cursore con quella sotto.",
        "Move row down",
        "Swaps the cursor's row with the one below.",
    ],
    [
        "markdown.table.row.delete",
        "Elimina riga",
        "Toglie dalla tabella le righe selezionate.",
        "Delete row",
        "Removes the selected rows from the table.",
    ],
    [
        "markdown.table.column.before",
        "Colonna a sinistra",
        "Aggiunge una colonna vuota a sinistra di quella del cursore.",
        "Column to the left",
        "Adds an empty column to the left of the cursor's column.",
    ],
    [
        "markdown.table.column.after",
        "Colonna a destra",
        "Aggiunge una colonna vuota a destra di quella del cursore.",
        "Column to the right",
        "Adds an empty column to the right of the cursor's column.",
    ],
    [
        "markdown.table.column.left",
        "Sposta colonna a sinistra",
        "Scambia la colonna del cursore con quella a sinistra.",
        "Move column left",
        "Swaps the cursor's column with the one to its left.",
    ],
    [
        "markdown.table.column.right",
        "Sposta colonna a destra",
        "Scambia la colonna del cursore con quella a destra.",
        "Move column right",
        "Swaps the cursor's column with the one to its right.",
    ],
    [
        "markdown.table.column.delete",
        "Elimina colonna",
        "Toglie dalla tabella le colonne selezionate.",
        "Delete column",
        "Removes the selected columns from the table.",
    ],
    [
        "markdown.table.sort.ascending",
        "Ordina dalla A alla Z",
        "Ordina le righe della tabella secondo la colonna del cursore.",
        "Sort A to Z",
        "Sorts the table rows by the cursor's column.",
    ],
    [
        "markdown.table.sort.descending",
        "Ordina dalla Z alla A",
        "Ordina le righe della tabella secondo la colonna del cursore, al contrario.",
        "Sort Z to A",
        "Sorts the table rows by the cursor's column, in reverse.",
    ],
];

/// Le azioni che stanno anche nel menu «/» del testo: ciò che si inserisce o
/// che cambia il blocco della riga. Fuori la cronologia, i gesti sul
/// carattere, le operazioni sulla tabella e sulle proprietà già scritte: un
/// «/» si scrive dove si comincia qualcosa, non su una selezione. Il
/// sottolineato fa eccezione, come in Notion: col «/» apre la coppia vuota;
/// così la formula in riga, che col «/» apre una formula vuota col campo a
/// fuoco, come nel prototipo.
/// I colori non ci sono: il «/» li mostra in una voce sola, «Colore ›», e li
/// trova scrivendo, perché restano azioni dell'editor.
const SLASH: &[&str] = &[
    "markdown.paragraph",
    "markdown.heading.1",
    "markdown.heading.2",
    "markdown.heading.3",
    "markdown.heading.4",
    "markdown.heading.5",
    "markdown.heading.6",
    "markdown.quote",
    "markdown.callout",
    "markdown.details",
    "markdown.columns",
    "markdown.list.bullet",
    "markdown.list.ordered",
    "markdown.list.task",
    "markdown.table",
    "markdown.rule",
    "markdown.toc",
    "markdown.mention",
    "markdown.date",
    "markdown.linkcard",
    "markdown.codeblock",
    "markdown.mathblock",
    "markdown.math",
    "markdown.diagram",
    "markdown.image",
    "markdown.link",
    "markdown.wikilink",
    "markdown.embed",
    "markdown.footnote",
    "markdown.property.add",
    "markdown.comment",
    "markdown.underline",
];

/// Gli argomenti che un'azione accetta dal registro: sono quelli dei comandi
/// rapidi del «/» («/tab 3x4» è `markdown.table` con `rows` e `cols`), e così
/// la riga di comando e l'MCP fanno lo stesso. Nessuno è obbligatorio: senza,
/// l'azione fa ciò che fa dalla barra. Ognuno: azione, nome, specie, titolo e
/// descrizione in italiano, poi in inglese.
const PARAMS: &[(&str, &str, Kind, [&str; 4])] = &[
    (
        "markdown.table",
        "rows",
        Kind::Number,
        [
            "Righe",
            "Le righe, intestazione compresa, da 1 a 50.",
            "Rows",
            "The rows, header included, from 1 to 50.",
        ],
    ),
    (
        "markdown.table",
        "cols",
        Kind::Number,
        [
            "Colonne",
            "Le colonne, da 1 a 12.",
            "Columns",
            "The columns, from 1 to 12.",
        ],
    ),
    (
        "markdown.columns",
        "count",
        Kind::Number,
        [
            "Quante",
            "Quante colonne, da 2 a 4.",
            "How many",
            "How many columns, from 2 to 4.",
        ],
    ),
    (
        "markdown.codeblock",
        "language",
        Kind::Text,
        [
            "Linguaggio",
            "Il linguaggio del blocco, come python o rust.",
            "Language",
            "The language of the block, such as python or rust.",
        ],
    ),
    (
        "markdown.callout",
        "type",
        Kind::Text,
        [
            "Tipo",
            "Il tipo del riquadro, come tip (consiglio) o warning (attenzione).",
            "Type",
            "The callout type, such as tip or warning.",
        ],
    ),
    (
        "markdown.wikilink",
        "target",
        Kind::Text,
        [
            "Nota",
            "La nota da collegare. Per puntare a una sua sezione, aggiungi # e il titolo della sezione.",
            "Note",
            "The note to link. To point at one of its sections, add # and the section heading.",
        ],
    ),
    (
        "markdown.embed",
        "target",
        Kind::Text,
        [
            "Nota",
            "La nota da incorporare. Per mostrare solo una sua sezione, aggiungi # e il titolo della sezione.",
            "Note",
            "The note to embed. To show only one of its sections, add # and the section heading.",
        ],
    ),
    (
        "markdown.diagram",
        "template",
        Kind::Text,
        [
            "Modello",
            "Il modello di diagramma da cui partire, come flowchart (flusso) o gantt (calendario dei lavori).",
            "Template",
            "The diagram template to start from, such as flowchart or gantt.",
        ],
    ),
    (
        "markdown.date",
        "date",
        Kind::Text,
        [
            "Giorno",
            "Il giorno, scritto come 2026-10-30: il link porta alla sua nota giornaliera.",
            "Day",
            "The day, written like 2026-10-30: the link goes to its daily note.",
        ],
    ),
];

/// La specie di un argomento di [`PARAMS`]: una costante non può tenere un
/// [`ParamKind`], che ha una variante con un `Vec`.
#[derive(Clone, Copy)]
enum Kind {
    Number,
    Text,
}

fn param_key(id: &str, name: &str) -> String {
    format!("{id}.param.{name}")
}

fn title_key(id: &str) -> String {
    format!("{id}.title")
}

fn desc_key(id: &str) -> String {
    format!("{id}.desc")
}

/// Le stringhe della barra, nel componente e non nella shell: sono sue, come
/// ogni catalogo di una feature ufficiale.
pub fn catalog() -> Vec<StringCatalog> {
    let mut it = StringCatalog::new("it");
    let mut en = StringCatalog::new("en");
    for [id, it_title, it_desc, en_title, en_desc] in BUTTONS {
        it = it.with(title_key(id), *it_title);
        it = it.with(desc_key(id), *it_desc);
        en = en.with(title_key(id), *en_title);
        en = en.with(desc_key(id), *en_desc);
    }
    for (id, name, _, [it_title, it_desc, en_title, en_desc]) in PARAMS {
        let key = param_key(id, name);
        it = it.with(title_key(&key), *it_title);
        it = it.with(desc_key(&key), *it_desc);
        en = en.with(title_key(&key), *en_title);
        en = en.with(desc_key(&key), *en_desc);
    }
    vec![it, en]
}

/// La barra. Senza stato: cosa sia premuto lo sa la superficie, dove sta il
/// cursore.
pub struct FormattingCommands;

impl FormattingCommands {
    /// Le spec dichiarate, per chi le vuole senza un'istanza.
    pub fn specs() -> Vec<CommandSpec> {
        BUTTONS.iter().map(|[id, ..]| spec(id)).collect()
    }
}

/// Il comando di un pulsante. Di sola lettura perché non scrive nel vault: la
/// modifica è una battuta nella nota aperta, che la sessione salva come le
/// altre.
fn spec(id: &str) -> CommandSpec {
    let mut spec = CommandSpec::new(id, Text::key(title_key(id)))
        .describing(Text::key(desc_key(id)))
        .with_scope(CommandScope::read_only())
        .offered_in(CommandSurface::Toolbar);
    for (_, name, kind, _) in PARAMS.iter().filter(|(owner, ..)| *owner == id) {
        let key = param_key(id, name);
        let kind = match kind {
            Kind::Number => ParamKind::Number,
            Kind::Text => ParamKind::Text,
        };
        spec = spec.with_param(
            ParamSpec::new(*name, Text::key(title_key(&key)), kind)
                .describing(Text::key(desc_key(&key))),
        );
    }
    if SLASH.contains(&id) {
        spec.offered_in(CommandSurface::Slash)
    } else {
        spec
    }
}

impl CommandProvider for FormattingCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        Self::specs()
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: InvokeMode,
        _host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        if !BUTTONS.iter().any(|[id, ..]| *id == command) {
            return Err(PluginError::UnknownCommand(command.to_string().into()));
        }
        // A secco non c'è niente da pianificare: nessun documento del vault
        // cambia, cambia il testo aperto, e lo cambierà la shell.
        if mode.is_dry_run() {
            return Ok(CommandOutcome::done());
        }
        // Gli argomenti viaggiano con l'azione soltanto quando ce ne sono: la
        // superficie li legge, e una barra che non ne dà resta `{ action }`.
        let params: serde_json::Map<String, serde_json::Value> = match args {
            serde_json::Value::Object(map) => map
                .into_iter()
                .filter(|(name, _)| {
                    PARAMS
                        .iter()
                        .any(|(owner, param, ..)| *owner == command && param == name)
                })
                .collect(),
            _ => serde_json::Map::new(),
        };
        let payload = if params.is_empty() {
            serde_json::json!({ "action": command })
        } else {
            serde_json::json!({ "action": command, "params": params })
        };
        Ok(CommandOutcome::done().with_effect(CommandEffect::Custom {
            ns: EDITOR_ACTION_NS.to_string(),
            payload,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_sdk::testing::MemoryHost;
    use std::collections::BTreeSet;

    #[test]
    fn every_button_is_a_toolbar_command_that_writes_nothing() {
        let specs = FormattingCommands::specs();
        assert_eq!(specs.len(), BUTTONS.len());
        for spec in &specs {
            let expected: &[CommandSurface] = if SLASH.contains(&spec.id.as_str()) {
                &[CommandSurface::Toolbar, CommandSurface::Slash]
            } else {
                &[CommandSurface::Toolbar]
            };
            assert_eq!(spec.surfaces, expected, "{}", spec.id);
            assert!(!spec.scope.writes, "{} non scrive nel vault", spec.id);
            let declared: Vec<&str> = PARAMS
                .iter()
                .filter(|(owner, ..)| *owner == spec.id)
                .map(|(_, name, ..)| *name)
                .collect();
            let names: Vec<&str> = spec.params.iter().map(|p| p.name.as_str()).collect();
            assert_eq!(
                names, declared,
                "{}: gli argomenti dei comandi rapidi",
                spec.id
            );
            assert!(
                spec.params.iter().all(|p| !p.required),
                "{}: niente di obbligatorio",
                spec.id
            );
            assert!(spec.keybinding.is_none(), "{}: niente accordi", spec.id);
        }
    }

    #[test]
    fn ids_are_unique_and_without_a_namespace() {
        let ids: BTreeSet<&str> = BUTTONS.iter().map(|[id, ..]| *id).collect();
        assert_eq!(ids.len(), BUTTONS.len(), "un id ripetuto: pulsante doppio");
        for id in ids {
            // Un'azione dell'editor si nomina nuda: è ciò che solo il core può
            // registrare, e ciò che la superficie riconosce.
            assert!(!id.contains(':'), "{id}");
            assert!(
                id.starts_with("markdown.") || id.starts_with("text."),
                "{id} non è nel vocabolario delle azioni dell'editor"
            );
        }
    }

    #[test]
    fn the_slash_menu_offers_blocks_and_inserts_only() {
        for id in SLASH {
            assert!(
                BUTTONS.iter().any(|[button, ..]| button == id),
                "{id} nel «/» senza essere un pulsante"
            );
        }
        for id in [
            "text.undo",
            "markdown.bold",
            "markdown.clear",
            "markdown.list.indent",
            "markdown.table.row.after",
            "markdown.property.up",
            "markdown.footnote.delete",
        ] {
            assert!(!SLASH.contains(&id), "{id} non si scrive col «/»");
        }
    }

    #[test]
    fn invoking_hands_the_same_action_to_the_shell() {
        let mut host = MemoryHost::new();
        for [id, ..] in BUTTONS {
            let outcome = FormattingCommands
                .invoke(id, serde_json::Value::Null, InvokeMode::Apply, &mut host)
                .unwrap();
            let CommandEffect::Custom { ns, payload } = outcome.effect else {
                panic!("{id}: un intento per la shell")
            };
            assert_eq!(ns, EDITOR_ACTION_NS);
            assert_eq!(payload, serde_json::json!({ "action": id }));
            assert!(outcome.undo.is_none(), "annulla della cronologia locale");
        }
    }

    #[test]
    fn the_quick_commands_arguments_travel_with_the_action() {
        let mut host = MemoryHost::new();
        let outcome = FormattingCommands
            .invoke(
                "markdown.table",
                serde_json::json!({ "rows": 3, "cols": 4, "estraneo": true }),
                InvokeMode::Apply,
                &mut host,
            )
            .unwrap();
        let CommandEffect::Custom { payload, .. } = outcome.effect else {
            panic!("un intento per la shell")
        };
        assert_eq!(
            payload,
            serde_json::json!({ "action": "markdown.table", "params": { "rows": 3, "cols": 4 } })
        );
    }

    #[test]
    fn the_colors_are_not_listed_in_the_slash_menu() {
        for spec in FormattingCommands::specs() {
            if spec.id.starts_with("markdown.color.") || spec.id.starts_with("markdown.background.")
            {
                assert_eq!(spec.surfaces, [CommandSurface::Toolbar], "{}", spec.id);
            }
        }
    }

    #[test]
    fn a_dry_run_changes_nothing_and_an_unknown_id_is_refused() {
        let mut host = MemoryHost::new();
        let outcome = FormattingCommands
            .invoke(
                "markdown.bold",
                serde_json::Value::Null,
                InvokeMode::DryRun,
                &mut host,
            )
            .unwrap();
        assert!(matches!(outcome.effect, CommandEffect::Done));
        let err = FormattingCommands
            .invoke(
                "markdown.nope",
                serde_json::Value::Null,
                InvokeMode::Apply,
                &mut host,
            )
            .unwrap_err();
        assert!(matches!(err, PluginError::UnknownCommand(_)), "{err:?}");
    }
}
