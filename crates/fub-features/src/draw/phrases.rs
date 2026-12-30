//! Le frasi dei rapporti d'export dei disegni e delle annotazioni dei PDF,
//! nelle due lingue.
//!
//! Ogni riga del rapporto porta la chiave con i suoi argomenti
//! (`TransferNote::text`) e l'inglese come ripiego (`message`); il client le
//! compone nella lingua di chi guarda, con il catalogo generato in
//! `apps/client/src/ui/transfer-notes.generated.json`. Una quantità ha una
//! frase per uno (`.one`), una per più (`.many`) e, se nomina ciò che conta,
//! una per l'elenco accorciato (`.more`). `{about}` è il nome della tavola,
//! quando il disegno ha più file ([`super::export::File::about`]).

use std::collections::BTreeSet;

use fub_abi::text::Arg;
use fub_abi::transfer::{NoteLevel, TransferNote};
use fub_scene::ReadError;

use super::LISTED;

/// Le frasi (chiave, italiano, inglese).
pub(super) const PHRASES: &[(&str, &str, &str)] = &[
    (
        "draw.export.skipped.one",
        "{n} documento scelto non è un disegno e resta fuori",
        "{n} selected document is not a drawing and was skipped",
    ),
    (
        "draw.export.skipped.many",
        "{n} documenti scelti non sono disegni e restano fuori",
        "{n} selected documents are not drawings and were skipped",
    ),
    (
        "draw.export.external_vault.one",
        "{n} immagine sta fuori dal vault e non è stata esportata: {names}",
        "{n} image reference points outside the vault and was not exported: {names}",
    ),
    (
        "draw.export.external_vault.many",
        "{n} immagini stanno fuori dal vault e non sono state esportate: {names}",
        "{n} image references point outside the vault and were not exported: {names}",
    ),
    (
        "draw.export.external_vault.more",
        "{n} immagini stanno fuori dal vault e non sono state esportate: {names} e altri {rest}",
        "{n} image references point outside the vault and were not exported: {names} and {rest} more",
    ),
    (
        "draw.export.external_annotations.one",
        "{n} immagine sta fuori dalle annotazioni e non è stata esportata: {names}",
        "{n} image reference points outside the annotations and was not exported: {names}",
    ),
    (
        "draw.export.external_annotations.many",
        "{n} immagini stanno fuori dalle annotazioni e non sono state esportate: {names}",
        "{n} image references point outside the annotations and were not exported: {names}",
    ),
    (
        "draw.export.external_annotations.more",
        "{n} immagini stanno fuori dalle annotazioni e non sono state esportate: {names} e altri {rest}",
        "{n} image references point outside the annotations and were not exported: {names} and {rest} more",
    ),
    (
        "draw.export.image_missing.one",
        "{n} immagine non è nel vault e non è stata esportata: {names}",
        "{n} image is not in the vault and was not exported: {names}",
    ),
    (
        "draw.export.image_missing.many",
        "{n} immagini non sono nel vault e non sono state esportate: {names}",
        "{n} images are not in the vault and were not exported: {names}",
    ),
    (
        "draw.export.image_missing.more",
        "{n} immagini non sono nel vault e non sono state esportate: {names} e altri {rest}",
        "{n} images are not in the vault and were not exported: {names} and {rest} more",
    ),
    (
        "draw.export.image_not_raster.one",
        "{n} immagine del vault non è un PNG, JPEG, GIF o WebP leggibile e non è stata esportata: {names}",
        "{n} vault image is not a readable PNG, JPEG, GIF or WebP image and was not exported: {names}",
    ),
    (
        "draw.export.image_not_raster.many",
        "{n} immagini del vault non sono PNG, JPEG, GIF o WebP leggibili e non sono state esportate: {names}",
        "{n} vault images are not readable PNG, JPEG, GIF or WebP images and were not exported: {names}",
    ),
    (
        "draw.export.image_not_raster.more",
        "{n} immagini del vault non sono PNG, JPEG, GIF o WebP leggibili e non sono state esportate: {names} e altri {rest}",
        "{n} vault images are not readable PNG, JPEG, GIF or WebP images and were not exported: {names} and {rest} more",
    ),
    (
        "draw.export.image_unreadable.one",
        "{n} immagine del vault non si legge e non è stata esportata: {names}",
        "{n} vault image could not be read and was not exported: {names}",
    ),
    (
        "draw.export.image_unreadable.many",
        "{n} immagini del vault non si leggono e non sono state esportate: {names}",
        "{n} vault images could not be read and were not exported: {names}",
    ),
    (
        "draw.export.image_unreadable.more",
        "{n} immagini del vault non si leggono e non sono state esportate: {names} e altri {rest}",
        "{n} vault images could not be read and were not exported: {names} and {rest} more",
    ),
    (
        "draw.export.image_over_budget.one",
        "{n} immagine del vault non sta nei {limit} MiB di immagini di un disegno e non è stata esportata: {names}",
        "{n} vault image did not fit in the {limit} MiB of images of a drawing and was not exported: {names}",
    ),
    (
        "draw.export.image_over_budget.many",
        "{n} immagini del vault non stanno nei {limit} MiB di immagini di un disegno e non sono state esportate: {names}",
        "{n} vault images did not fit in the {limit} MiB of images of a drawing and were not exported: {names}",
    ),
    (
        "draw.export.image_over_budget.more",
        "{n} immagini del vault non stanno nei {limit} MiB di immagini di un disegno e non sono state esportate: {names} e altri {rest}",
        "{n} vault images did not fit in the {limit} MiB of images of a drawing and were not exported: {names} and {rest} more",
    ),
    (
        "draw.export.image_over_export.one",
        "{n} immagine del vault porterebbe l'export oltre {limit} MiB e tiene il suo percorso: {names}",
        "{n} vault image would take the export past {limit} MiB and keeps its path: {names}",
    ),
    (
        "draw.export.image_over_export.many",
        "{n} immagini del vault porterebbero l'export oltre {limit} MiB e tengono il loro percorso: {names}",
        "{n} vault images would take the export past {limit} MiB and keep their path: {names}",
    ),
    (
        "draw.export.image_over_export.more",
        "{n} immagini del vault porterebbero l'export oltre {limit} MiB e tengono il loro percorso: {names} e altri {rest}",
        "{n} vault images would take the export past {limit} MiB and keep their path: {names} and {rest} more",
    ),
    (
        "draw.export.embedded.one",
        "{n} immagine incorporata non è un PNG, JPEG, GIF o WebP leggibile e non è stata esportata",
        "{n} embedded image is not a readable PNG, JPEG, GIF or WebP image and was not exported",
    ),
    (
        "draw.export.embedded.many",
        "{n} immagini incorporate non sono PNG, JPEG, GIF o WebP leggibili e non sono state esportate",
        "{n} embedded images are not readable PNG, JPEG, GIF or WebP images and were not exported",
    ),
    (
        "draw.export.glyphs",
        "i caratteri che i font del disegno non hanno sono disegnati come un riquadro: {chars}",
        "characters outside the drawing's fonts are drawn as a placeholder box: {chars}",
    ),
    (
        "draw.export.unbled",
        "il disegno non ha né un viewBox né larghezza e altezza, quindi il suo PDF non ha l'abbondanza",
        "the drawing has neither a viewBox nor a width and height, so its PDF has no bleed",
    ),
    (
        "draw.export.font_missing_vault.one",
        "{n} famiglia di caratteri non è né in Fub né nel vault ed è stata sostituita: {names}",
        "{n} font family is not in Fub or in the vault and was replaced: {names}",
    ),
    (
        "draw.export.font_missing_vault.many",
        "{n} famiglie di caratteri non sono né in Fub né nel vault e sono state sostituite: {names}",
        "{n} font families are not in Fub or in the vault and were replaced: {names}",
    ),
    (
        "draw.export.font_missing_vault.more",
        "{n} famiglie di caratteri non sono né in Fub né nel vault e sono state sostituite: {names} e altri {rest}",
        "{n} font families are not in Fub or in the vault and were replaced: {names} and {rest} more",
    ),
    (
        "draw.export.font_missing.one",
        "{n} famiglia di caratteri non è in Fub ed è stata sostituita: {names}",
        "{n} font family is not in Fub and was replaced: {names}",
    ),
    (
        "draw.export.font_missing.many",
        "{n} famiglie di caratteri non sono in Fub e sono state sostituite: {names}",
        "{n} font families are not in Fub and were replaced: {names}",
    ),
    (
        "draw.export.font_missing.more",
        "{n} famiglie di caratteri non sono in Fub e sono state sostituite: {names} e altri {rest}",
        "{n} font families are not in Fub and were replaced: {names} and {rest} more",
    ),
    (
        "draw.export.font_unreadable.one",
        "{n} file di caratteri del vault non si legge: {names}",
        "{n} vault font file could not be read: {names}",
    ),
    (
        "draw.export.font_unreadable.many",
        "{n} file di caratteri del vault non si leggono: {names}",
        "{n} vault font files could not be read: {names}",
    ),
    (
        "draw.export.font_unreadable.more",
        "{n} file di caratteri del vault non si leggono: {names} e altri {rest}",
        "{n} vault font files could not be read: {names} and {rest} more",
    ),
    (
        "draw.export.font_over.one",
        "{n} carattere non sta nei {limit} MiB di caratteri di un disegno ed è stato sostituito: {names}",
        "{n} font did not fit in the {limit} MiB of fonts of a drawing and was replaced: {names}",
    ),
    (
        "draw.export.font_over.many",
        "{n} caratteri non stanno nei {limit} MiB di caratteri di un disegno e sono stati sostituiti: {names}",
        "{n} fonts did not fit in the {limit} MiB of fonts of a drawing and were replaced: {names}",
    ),
    (
        "draw.export.font_over.more",
        "{n} caratteri non stanno nei {limit} MiB di caratteri di un disegno e sono stati sostituiti: {names} e altri {rest}",
        "{n} fonts did not fit in the {limit} MiB of fonts of a drawing and were replaced: {names} and {rest} more",
    ),
    (
        "draw.export.font_outlined.one",
        "{n} carattere non si può incorporare: nelle pagine del PDF che lo usano il testo è disegnato a tracciati: {names}",
        "{n} font does not allow embedding, so the PDF pages that use it have their text drawn as outlines: {names}",
    ),
    (
        "draw.export.font_outlined.many",
        "{n} caratteri non si possono incorporare: nelle pagine del PDF che li usano il testo è disegnato a tracciati: {names}",
        "{n} fonts do not allow embedding, so the PDF pages that use them have their text drawn as outlines: {names}",
    ),
    (
        "draw.export.font_outlined.more",
        "{n} caratteri non si possono incorporare: nelle pagine del PDF che li usano il testo è disegnato a tracciati: {names} e altri {rest}",
        "{n} fonts do not allow embedding, so the PDF pages that use them have their text drawn as outlines: {names} and {rest} more",
    ),
    (
        "draw.export.reduced_scale",
        "{about}esportata in scala {got} invece di {asked}: alla scala chiesta l'immagine supererebbe {side} pixel per lato o {area} milioni di pixel",
        "{about}exported at scale {got} instead of {asked}: at the requested scale the image would exceed {side} pixels per side or {area} million pixels",
    ),
    (
        "draw.export.reduced_width",
        "{about}esportata larga {got} pixel invece di {asked}: alla larghezza chiesta l'immagine supererebbe {side} pixel per lato o {area} milioni di pixel",
        "{about}exported {got} pixels wide instead of {asked}: at the requested width the image would exceed {side} pixels per side or {area} million pixels",
    ),
    (
        "draw.export.loss.pictures.one",
        "{about}{n} oggetto (un tratto a mano, un tracciato curvo, un effetto o un simbolo) è diventato un'immagine: si vede uguale, ma non è più una forma modificabile",
        "{about}{n} object (a freehand stroke, a curved path, an effect or a symbol) became a picture: it looks the same, but is no longer an editable shape",
    ),
    (
        "draw.export.loss.pictures.many",
        "{about}{n} oggetti (tratti a mano, tracciati curvi, effetti o simboli) sono diventati immagini: si vedono uguali, ma non sono più forme modificabili",
        "{about}{n} objects (freehand strokes, curved paths, effects or symbols) became pictures: they look the same, but are no longer editable shapes",
    ),
    (
        "draw.export.loss.hidden.one",
        "{about}{n} oggetto o livello nascosto resta fuori",
        "{about}{n} hidden object or layer was left out",
    ),
    (
        "draw.export.loss.hidden.many",
        "{about}{n} oggetti o livelli nascosti restano fuori",
        "{about}{n} hidden objects or layers were left out",
    ),
    (
        "draw.export.loss.no_id.one",
        "{about}{n} oggetto senza id resta fuori",
        "{about}{n} object without an id was left out",
    ),
    (
        "draw.export.loss.no_id.many",
        "{about}{n} oggetti senza id restano fuori",
        "{about}{n} objects without an id were left out",
    ),
    (
        "draw.export.loss.empty.one",
        "{about}{n} oggetto non disegna niente e resta fuori",
        "{about}{n} object draws nothing and was left out",
    ),
    (
        "draw.export.loss.empty.many",
        "{about}{n} oggetti non disegnano niente e restano fuori",
        "{about}{n} objects draw nothing and were left out",
    ),
    (
        "draw.export.loss.foreign.one",
        "{about}{n} parte dell'SVG che Fub non modifica resta fuori",
        "{about}{n} piece of SVG that Fub does not edit was left out",
    ),
    (
        "draw.export.loss.foreign.many",
        "{about}{n} parti dell'SVG che Fub non modifica restano fuori",
        "{about}{n} pieces of SVG that Fub does not edit were left out",
    ),
    (
        "draw.export.loss.text_styles.one",
        "{about}{n} testo con misure, colori o pesi diversi ha preso lo stile della sua prima parte, perché {target} ha uno stile solo per testo",
        "{about}{n} text with mixed sizes, colours or weights took the style of its first part, as {target} has one style per text",
    ),
    (
        "draw.export.loss.text_styles.many",
        "{about}{n} testi con misure, colori o pesi diversi hanno preso lo stile della loro prima parte, perché {target} ha uno stile solo per testo",
        "{about}{n} texts with mixed sizes, colours or weights took the style of their first part, as {target} has one style per text",
    ),
    (
        "draw.export.loss.fonts.one",
        "{about}{n} testo usa Helvetica o Cascadia di Excalidraw invece del suo carattere",
        "{about}{n} text uses Excalidraw's Helvetica or Cascadia instead of its own font",
    ),
    (
        "draw.export.loss.fonts.many",
        "{about}{n} testi usano Helvetica o Cascadia di Excalidraw invece dei loro caratteri",
        "{about}{n} texts use Excalidraw's Helvetica or Cascadia instead of their own fonts",
    ),
    (
        "draw.export.loss.dashes.one",
        "{about}{n} tratteggio è diventato la linea tratteggiata o punteggiata di Excalidraw",
        "{about}{n} dash pattern became Excalidraw's dashed or dotted line",
    ),
    (
        "draw.export.loss.dashes.many",
        "{about}{n} tratteggi sono diventati la linea tratteggiata o punteggiata di Excalidraw",
        "{about}{n} dash patterns became Excalidraw's dashed or dotted line",
    ),
    (
        "draw.export.loss.tips.one",
        "{about}{n} punta di linea è diventata la più vicina che {target} ha",
        "{about}{n} line tip became the nearest one {target} has",
    ),
    (
        "draw.export.loss.tips.many",
        "{about}{n} punte di linea sono diventate le più vicine che {target} ha",
        "{about}{n} line tips became the nearest one {target} has",
    ),
    (
        "draw.export.loss.layers.many",
        "{about}i {n} livelli sono stati uniti in uno, perché Excalidraw non ha livelli",
        "{about}the {n} layers were merged into one, as Excalidraw has no layers",
    ),
    (
        "draw.export.loss.groups.one",
        "{about}{n} gruppo è stato sciolto: i suoi oggetti escono uno per uno",
        "{about}{n} group was dissolved: its objects are exported one by one",
    ),
    (
        "draw.export.loss.groups.many",
        "{about}{n} gruppi sono stati sciolti: i loro oggetti escono uno per uno",
        "{about}{n} groups were dissolved: their objects are exported one by one",
    ),
    (
        "draw.export.loss.boards.one",
        "{about}la tavola non è una pagina a sé: esporta le tavole per avere una pagina per ciascuna",
        "{about}the board is not a page of its own: export the boards to get one page each",
    ),
    (
        "draw.export.loss.boards.many",
        "{about}le {n} tavole stanno in una pagina sola: esporta le tavole per avere una pagina per ciascuna",
        "{about}the {n} boards are on one page: export the boards to get one page each",
    ),
    (
        "draw.export.failed.other",
        "{about}non esportato: {reason}",
        "{about}{reason}",
    ),
    (
        "draw.export.failed.not_utf8",
        "{about}non è un disegno SVG leggibile: il testo non è UTF-8",
        "{about}not a readable SVG drawing: the text is not UTF-8",
    ),
    (
        "draw.export.failed.malformed",
        "{about}non è un disegno SVG leggibile: XML malformato al byte {offset} ({kind})",
        "{about}not a readable SVG drawing: malformed XML at byte {offset} ({kind})",
    ),
    (
        "draw.export.failed.not_svg",
        "{about}non è un disegno SVG leggibile: la radice al byte {offset} non è un elemento svg di SVG",
        "{about}not a readable SVG drawing: the root at byte {offset} is not an SVG svg element",
    ),
    (
        "draw.export.failed.too_many_nodes",
        "{about}il disegno è troppo grande da esportare: più di {limit} nodi XML (il primo di troppo è al byte {offset})",
        "{about}the drawing is too large to export: more than {limit} XML nodes (the first one over is at byte {offset})",
    ),
    (
        "draw.export.failed.svg",
        "{about}non è un disegno SVG leggibile: {reason}",
        "{about}not a readable SVG drawing: {reason}",
    ),
    (
        "draw.export.failed.selection",
        "{about}la selezione non ha oggetti o non ha area",
        "{about}the selection has no objects or no area",
    ),
    (
        "draw.export.failed.raster",
        "{about}il disegno è troppo grande per diventare un'immagine ({width} × {height} pixel)",
        "{about}the drawing is too large to rasterize ({width} × {height} pixels)",
    ),
    (
        "draw.export.failed.shapes",
        "{about}il disegno è troppo grande per diventare forme di {target}",
        "{about}the drawing is too large to become {target} shapes",
    ),
    (
        "draw.export.failed.file",
        "{about}il file di {target} sarebbe più grande di quanto l'export può tenere",
        "{about}the {target} file would be larger than the export can hold",
    ),
    (
        "draw.export.failed.pdf",
        "{about}il disegno non si è potuto convertire in PDF: {reason}",
        "{about}the drawing could not be converted to PDF: {reason}",
    ),
    (
        "draw.export.annotated.skipped.one",
        "{n} documento scelto non è fatto di annotazioni di un PDF e resta fuori",
        "{n} selected document is not a PDF's annotations and was skipped",
    ),
    (
        "draw.export.annotated.skipped.many",
        "{n} documenti scelti non sono fatti di annotazioni di un PDF e restano fuori",
        "{n} selected documents are not a PDF's annotations and were skipped",
    ),
    (
        "draw.export.annotated.failed",
        "non esportato: {reason}",
        "{reason}",
    ),
    (
        "draw.export.annotated.beyond.one_of_one",
        "le annotazioni della pagina {pages} non sono state esportate: il PDF ha {count} pagina",
        "the annotations of page {pages} were not exported: the PDF has {count} page",
    ),
    (
        "draw.export.annotated.beyond.one",
        "le annotazioni della pagina {pages} non sono state esportate: il PDF ha {count} pagine",
        "the annotations of page {pages} were not exported: the PDF has {count} pages",
    ),
    (
        "draw.export.annotated.beyond.many_of_one",
        "le annotazioni delle pagine {pages} non sono state esportate: il PDF ha {count} pagina",
        "the annotations of pages {pages} were not exported: the PDF has {count} page",
    ),
    (
        "draw.export.annotated.beyond.many",
        "le annotazioni delle pagine {pages} non sono state esportate: il PDF ha {count} pagine",
        "the annotations of pages {pages} were not exported: the PDF has {count} pages",
    ),
    (
        "draw.export.annotated.resized.one",
        "le annotazioni della pagina {pages} sono state fatte su una pagina di un'altra misura: potrebbero non combaciare",
        "the annotations of page {pages} were made on a page of another size: they may not line up with it",
    ),
    (
        "draw.export.annotated.resized.many",
        "le annotazioni delle pagine {pages} sono state fatte su pagine di un'altra misura: potrebbero non combaciare",
        "the annotations of pages {pages} were made on a page of another size: they may not line up with it",
    ),
    (
        "draw.export.annotated.outside.one",
        "{n} elemento fuori dalle pagine non è stato esportato",
        "{n} element outside the pages was not exported",
    ),
    (
        "draw.export.annotated.outside.many",
        "{n} elementi fuori dalle pagine non sono stati esportati",
        "{n} elements outside the pages were not exported",
    ),
    (
        "draw.export.annotated.hidden.one",
        "{n} nota non si vede sulla sua pagina e non è stata esportata",
        "{n} note is not visible on its page and was not exported",
    ),
    (
        "draw.export.annotated.hidden.many",
        "{n} note non si vedono sulle loro pagine e non sono state esportate",
        "{n} notes are not visible on their pages and were not exported",
    ),
    (
        "draw.export.annotated.none",
        "nessuna pagina ha annotazioni",
        "no page has annotations",
    ),
    (
        "draw.export.annotated.embedded.one",
        "le immagini incorporate che non sono PNG, JPEG, GIF o WebP leggibili non sono state esportate (pagina {pages})",
        "embedded images that are not readable PNG, JPEG, GIF or WebP images were not exported (page {pages})",
    ),
    (
        "draw.export.annotated.embedded.many",
        "le immagini incorporate che non sono PNG, JPEG, GIF o WebP leggibili non sono state esportate (pagine {pages})",
        "embedded images that are not readable PNG, JPEG, GIF or WebP images were not exported (pages {pages})",
    ),
    (
        "draw.export.annotated.changed",
        "queste annotazioni sono di un'altra versione di {pdf}: potrebbero non combaciare con le sue pagine",
        "these annotations were made on another version of {pdf}: they may not line up with its pages",
    ),
    (
        "draw.export.annotated.rewritten",
        "la tabella dei riferimenti del PDF è rovinata, quindi il file è stato riscritto per intero invece che aggiornato",
        "the PDF's cross-reference table is damaged, so the file was rewritten whole instead of updated",
    ),
    (
        "draw.export.annotated.covered.one",
        "La pagina {pages} ha coperture: nel PDF annotato il contenuto sotto c'è ancora, e solo il PDF redatto lo toglie",
        "Page {pages} has covers: in the annotated PDF the content under them is still there, and only the redacted PDF removes it",
    ),
    (
        "draw.export.annotated.covered.many",
        "Le pagine {pages} hanno coperture: nel PDF annotato il contenuto sotto c'è ancora, e solo il PDF redatto lo toglie",
        "Pages {pages} have covers: in the annotated PDF the content under them is still there, and only the redacted PDF removes it",
    ),
    (
        "draw.export.annotated.no_cover",
        "nessuna pagina ha una copertura, quindi non è stato tolto alcun contenuto: le pagine sono copiate con le loro annotazioni",
        "no page has a cover, so no content was removed: the pages were copied with their annotations",
    ),
    (
        "draw.export.annotated.redacted.one",
        "La pagina {pages} è diventata un'immagine a {dpi} dpi: il contenuto sotto le coperture non c'è più, e il testo lì non si può più selezionare né cercare",
        "Page {pages} became an image at {dpi} dpi: the content under the covers is gone, and the text there can no longer be selected or searched",
    ),
    (
        "draw.export.annotated.redacted.many",
        "Le pagine {pages} sono diventate immagini a {dpi} dpi: il contenuto sotto le coperture non c'è più, e il testo lì non si può più selezionare né cercare",
        "Pages {pages} became images at {dpi} dpi: the content under the covers is gone, and the text there can no longer be selected or searched",
    ),
    (
        "draw.export.annotated.unread.one",
        "La pagina {pages} è diventata un'immagine, senza i suoi collegamenti e il testo selezionabile, perché ciò che usa non si legge con certezza ({reason})",
        "Page {pages} became an image without its links and selectable text, because what it uses could not be read with certainty ({reason})",
    ),
    (
        "draw.export.annotated.unread.many",
        "Le pagine {pages} sono diventate immagini, senza i loro collegamenti e il testo selezionabile, perché ciò che usano non si legge con certezza ({reason})",
        "Pages {pages} became images without their links and selectable text, because what they use could not be read with certainty ({reason})",
    ),
    (
        "draw.export.annotated.buried.one",
        "{n} nota è sotto una copertura e non è stata esportata",
        "{n} note is under a cover and was not exported",
    ),
    (
        "draw.export.annotated.buried.many",
        "{n} note sono sotto le coperture e non sono state esportate",
        "{n} notes are under covers and were not exported",
    ),
    (
        "draw.export.annotated.lowered.one",
        "La pagina {pages} è troppo grande per {dpi} dpi ed è diventata un'immagine a una risoluzione più bassa",
        "Page {pages} is too large for {dpi} dpi and became an image at a lower resolution",
    ),
    (
        "draw.export.annotated.lowered.many",
        "Le pagine {pages} sono troppo grandi per {dpi} dpi e sono diventate immagini a una risoluzione più bassa",
        "Pages {pages} are too large for {dpi} dpi and became images at a lower resolution",
    ),
    (
        "draw.export.annotated.incomplete.one",
        "nella pagina {pages} non si sono potuti disegnare alcuni testi o immagini del PDF",
        "on page {pages} some text or images of the PDF could not be drawn",
    ),
    (
        "draw.export.annotated.incomplete.many",
        "nelle pagine {pages} non si sono potuti disegnare alcuni testi o immagini del PDF",
        "on pages {pages} some text or images of the PDF could not be drawn",
    ),
    (
        "draw.export.annotated.uncovered.one",
        "La pagina {pages} ha segni opachi che non sono coperture: nascondono ciò che c'è sotto solo alla vista, e quel contenuto è ancora nel PDF",
        "Page {pages} has opaque marks that are not covers: they hide what is under them only on screen, and that content is still in the PDF",
    ),
    (
        "draw.export.annotated.uncovered.many",
        "Le pagine {pages} hanno segni opachi che non sono coperture: nascondono ciò che c'è sotto solo alla vista, e quel contenuto è ancora nel PDF",
        "Pages {pages} have opaque marks that are not covers: they hide what is under them only on screen, and that content is still in the PDF",
    ),
    (
        "draw.export.annotated.flattened.one",
        "{n} annotazione del PDF (un commento, un timbro o un campo di un modulo) è stata disegnata nella sua pagina",
        "{n} annotation of the PDF (a comment, a stamp or a form field) was drawn into its page",
    ),
    (
        "draw.export.annotated.flattened.many",
        "{n} annotazioni del PDF (commenti, timbri, campi di moduli) sono state disegnate nelle loro pagine",
        "{n} annotations of the PDF (comments, stamps, form fields) were drawn into their pages",
    ),
    (
        "draw.export.annotated.unshown.one",
        "{n} annotazione del PDF non ha un aspetto suo e manca",
        "{n} annotation of the PDF has no appearance of its own and is missing",
    ),
    (
        "draw.export.annotated.unshown.many",
        "{n} annotazioni del PDF non hanno un aspetto loro e mancano",
        "{n} annotations of the PDF have no appearance of their own and are missing",
    ),
    (
        "draw.export.annotated.links.one",
        "{n} collegamento che avvia uno script, apre un file o non porta a niente è stato tolto",
        "{n} link that runs a script, opens a file or leads nowhere was removed",
    ),
    (
        "draw.export.annotated.links.many",
        "{n} collegamenti che avviano script, aprono file o non portano a niente sono stati tolti",
        "{n} links that run scripts, open files or lead nowhere were removed",
    ),
    (
        "draw.export.annotated.pages_only",
        "sono rimaste solo le pagine: segnalibri, allegati, script, dati dei moduli, struttura di accessibilità e metadati del PDF restano fuori",
        "only the pages were kept: bookmarks, attachments, scripts, form data, the accessibility structure and the metadata of the PDF were left out",
    ),
];

/// La riga per la frase `draw.export.<name>`.
pub(super) fn note(level: NoteLevel, name: &str, args: Vec<Arg>) -> TransferNote {
    TransferNote::keyed(level, PHRASES, &format!("draw.export.{name}"), args)
}

pub(super) fn warning(name: &str, args: Vec<Arg>) -> TransferNote {
    note(NoteLevel::Warning, name, args)
}

pub(super) fn info(name: &str, args: Vec<Arg>) -> TransferNote {
    note(NoteLevel::Info, name, args)
}

/// La frase per `n` cose: per una o per più.
pub(super) fn form(name: &str, n: usize) -> String {
    format!("{name}.{}", if n == 1 { "one" } else { "many" })
}

/// La riga per `n` cose; nessuna per zero.
pub(super) fn counted(
    level: NoteLevel,
    name: &str,
    n: usize,
    mut args: Vec<Arg>,
) -> Option<TransferNote> {
    args.push(TransferNote::count("n", n));
    (n > 0).then(|| note(level, &form(name, n), args))
}

/// Un avviso su ciò che sta in `set`: quanti sono, e i primi per nome.
pub(super) fn listed(
    name: &str,
    set: &BTreeSet<String>,
    mut args: Vec<Arg>,
) -> Option<TransferNote> {
    if set.is_empty() {
        return None;
    }
    let names: Vec<&str> = set.iter().take(LISTED).map(String::as_str).collect();
    args.push(TransferNote::count("n", set.len()));
    args.push(Arg::text("names", names.join(", ")));
    let rest = set.len().saturating_sub(LISTED);
    if rest == 0 {
        return Some(warning(&form(name, set.len()), args));
    }
    args.push(TransferNote::count("rest", rest));
    Some(warning(&format!("{name}.more"), args))
}

/// Perché un disegno non è uscito: una frase `draw.export.failed.<name>`. Un
/// motivo di una libreria resta com'è, dentro la frase generica.
#[derive(Debug)]
pub(super) struct Reason {
    name: &'static str,
    args: Vec<Arg>,
}

impl Reason {
    pub(super) fn new(name: &'static str, args: Vec<Arg>) -> Reason {
        Reason { name, args }
    }

    /// Il motivo `reason` di una libreria, detto dalla frase `name`.
    pub(super) fn of(name: &'static str, reason: impl std::fmt::Display) -> Reason {
        Reason::new(name, vec![Arg::text("reason", reason.to_string())])
    }

    /// L'avviso del rapporto; `about` è il nome della tavola, se serve.
    pub(super) fn note(self, about: String) -> TransferNote {
        let mut args = self.args;
        args.push(Arg::text("about", about));
        warning(&format!("failed.{}", self.name), args)
    }
}

impl From<String> for Reason {
    fn from(reason: String) -> Reason {
        Reason::of("other", reason)
    }
}

pub(super) fn not_utf8() -> Reason {
    Reason::new("not_utf8", Vec::new())
}

/// Il motivo di un testo che la scena non legge.
pub(super) fn unreadable(error: &ReadError) -> Reason {
    let at = |offset: &usize| Arg::text("offset", offset.to_string());
    match error {
        ReadError::Malformed { offset, kind } => Reason::new(
            "malformed",
            vec![at(offset), Arg::text("kind", format!("{kind:?}"))],
        ),
        ReadError::NotSvg { offset } => Reason::new("not_svg", vec![at(offset)]),
        ReadError::TooManyNodes { offset } => Reason::new(
            "too_many_nodes",
            vec![
                at(offset),
                Arg::text("limit", fub_scene::MAX_EXPORT_NODES.to_string()),
            ],
        ),
    }
}
