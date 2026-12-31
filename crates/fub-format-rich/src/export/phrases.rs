//! Le frasi del rapporto dell'export di una copia, nelle due lingue.
//!
//! Ogni riga del rapporto porta la chiave con i suoi argomenti
//! (`TransferNote::text`) e l'inglese come ripiego (`message`); il client le
//! compone nella lingua di chi guarda, con il catalogo generato in
//! `apps/client/src/ui/transfer-notes.generated.json`. Ciò che manca nella
//! copia ha una riga per voce, con quanti su quanti: una frase sola va bene
//! per ogni quantità.

use fub_abi::text::{Arg, StringCatalog};
use fub_abi::transfer::{NoteLevel, TransferNote};

const PREFIX: &str = "rich.export.";

/// Le frasi (chiave, italiano, inglese).
pub const PHRASES: &[(&str, &str, &str)] = &[
    (
        "rich.export.same_format",
        "è già un documento {format}: la copia non si fa",
        "already in the {format} format: no copy is made",
    ),
    (
        "rich.export.not_document",
        "non è un documento di videoscrittura: resta fuori",
        "not a word-processing document: left out",
    ),
    (
        "rich.export.unread",
        "non si è potuto leggere: {reason}",
        "could not be read: {reason}",
    ),
    (
        "rich.export.unwritten",
        "la copia {format} non si scrive: {reason}",
        "the {format} copy cannot be written: {reason}",
    ),
    (
        "rich.export.unmeasured",
        "la copia {format} non si rilegge ({reason}): non si sa dire cosa porta",
        "the {format} copy cannot be read back ({reason}): what it carries is unknown",
    ),
    (
        "rich.export.imported",
        "di questo formato Fub legge solo una parte: ciò che non legge (note, commenti, caselle di testo, forme, gran parte degli stili) non arriva nella copia",
        "Fub reads only part of this format: what it does not read (notes, comments, text boxes, shapes, most styles) does not reach the copy",
    ),
    (
        "rich.export.looks",
        "impaginazione, caratteri, colori e stili dei paragrafi restano come il formato {format} sa dirli: il confronto non li misura",
        "page layout, fonts, colours and paragraph styles stay as the {format} format can express them: the comparison does not measure them",
    ),
    (
        "rich.export.at_the_end.footnotes.one",
        "{n} nota a piè di pagina in fondo alla copia, come testo",
        "{n} footnote at the end of the copy, as text",
    ),
    (
        "rich.export.at_the_end.footnotes.many",
        "{n} note a piè di pagina in fondo alla copia, come testo",
        "{n} footnotes at the end of the copy, as text",
    ),
    (
        "rich.export.at_the_end.endnotes.one",
        "{n} nota di chiusura in fondo alla copia, come testo",
        "{n} endnote at the end of the copy, as text",
    ),
    (
        "rich.export.at_the_end.endnotes.many",
        "{n} note di chiusura in fondo alla copia, come testo",
        "{n} endnotes at the end of the copy, as text",
    ),
    (
        "rich.export.at_the_end.comments.one",
        "{n} commento in fondo alla copia, come testo",
        "{n} comment at the end of the copy, as text",
    ),
    (
        "rich.export.at_the_end.comments.many",
        "{n} commenti in fondo alla copia, come testo",
        "{n} comments at the end of the copy, as text",
    ),
    (
        "rich.export.missing.words",
        "parole che mancano nella copia {format}: {n} su {total}",
        "words missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.headings",
        "titoli che nella copia {format} non sono più titoli: {n} su {total}",
        "headings that are no longer headings in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.list_items",
        "voci d'elenco che nella copia {format} non sono più in un elenco: {n} su {total}",
        "list items that are no longer in a list in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.tables",
        "tabelle che nella copia {format} non sono più tabelle: {n} su {total}",
        "tables that are no longer tables in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.links",
        "link che nella copia {format} non sono più link: {n} su {total}",
        "links that are no longer links in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.bold",
        "caratteri che nella copia {format} perdono il grassetto: {n} su {total}",
        "characters that lose bold in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.italic",
        "caratteri che nella copia {format} perdono il corsivo: {n} su {total}",
        "characters that lose italics in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.underline",
        "caratteri che nella copia {format} perdono la sottolineatura: {n} su {total}",
        "characters that lose underlining in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.strike",
        "caratteri che nella copia {format} perdono la barratura: {n} su {total}",
        "characters that lose strikethrough in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.highlight",
        "caratteri che nella copia {format} perdono l'evidenziazione: {n} su {total}",
        "characters that lose highlighting in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.superscript",
        "caratteri che nella copia {format} perdono l'apice: {n} su {total}",
        "characters that lose superscript in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.subscript",
        "caratteri che nella copia {format} perdono il pedice: {n} su {total}",
        "characters that lose subscript in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.caps",
        "caratteri che nella copia {format} perdono il maiuscolo: {n} su {total}",
        "characters that lose all caps in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.small_caps",
        "caratteri che nella copia {format} perdono il maiuscoletto: {n} su {total}",
        "characters that lose small caps in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.footnotes",
        "note a piè di pagina che mancano nella copia {format}: {n} su {total}",
        "footnotes missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.endnotes",
        "note di chiusura che mancano nella copia {format}: {n} su {total}",
        "endnotes missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.comments",
        "commenti che mancano nella copia {format}: {n} su {total}",
        "comments missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.headers_footers",
        "intestazioni e piè di pagina che mancano nella copia {format}: {n} su {total}",
        "headers and footers missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.images",
        "immagini che mancano nella copia {format}: {n} su {total}",
        "images missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.graphics",
        "grafici e SmartArt che mancano nella copia {format}: {n} su {total}",
        "charts and SmartArt missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.shapes",
        "forme e caselle di testo che mancano nella copia {format}: {n} su {total}",
        "shapes and text boxes missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.equations",
        "equazioni che mancano nella copia {format}: {n} su {total}",
        "equations missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.fields",
        "campi che nella copia {format} non sono più campi: {n} su {total}",
        "fields that are no longer fields in the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.bookmarks",
        "segnalibri che mancano nella copia {format}: {n} su {total}",
        "bookmarks missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.revisions",
        "revisioni tracciate che mancano nella copia {format}: {n} su {total}",
        "tracked changes missing from the {format} copy: {n} of {total}",
    ),
    (
        "rich.export.missing.opaque",
        "oggetti non interpretati che mancano nella copia {format}: {n} su {total}",
        "objects Fub does not interpret missing from the {format} copy: {n} of {total}",
    ),
];

/// La riga del rapporto per una frase di [`PHRASES`], senza il prefisso.
pub(super) fn note(level: NoteLevel, name: &str, args: Vec<Arg>) -> TransferNote {
    TransferNote::keyed(level, PHRASES, &format!("{PREFIX}{name}"), args)
}

/// Le stesse frasi come cataloghi, per chi le compone da sé.
pub(super) fn catalogs() -> Vec<StringCatalog> {
    let mut it = StringCatalog::new("it");
    let mut en = StringCatalog::new("en");
    for (key, italian, english) in PHRASES {
        it = it.with(*key, *italian);
        en = en.with(*key, *english);
    }
    vec![it, en]
}
