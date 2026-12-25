//! I testi dei comandi dei documenti come pacchetto (la lettura con
//! `prefer: "package"`, la scrittura del pacchetto e i caratteri del
//! sistema) e delle finestre di documento, in ogni lingua: fuori da `catalog.rs`, che è al suo tetto di
//! righe.

use super::*;

/// Le righe italiane dei comandi del pacchetto.
pub(super) fn documenti_it(it: StringCatalog) -> StringCatalog {
    it.with(
        "host.document.bad_prefer",
        "read_document: `prefer` vale «package» o manca, non «{value}».",
    )
    .with(
        "host.document.write_header_missing",
        "Alla scrittura del pacchetto manca la testata `{header}`.",
    )
    .with(
        "host.document.write_header_too_long",
        "La testata `{header}` della scrittura supera {max} byte.",
    )
    .with(
        "host.document.write_header_encoding",
        "La testata `{header}` della scrittura non è UTF-8 in percent-encoding.",
    )
    .with(
        "host.document.write_header_shape",
        "La testata `{header}` non è una testata di scrittura valida.",
    )
    .with(
        "host.document.bad_revision",
        "«{value}» non è una revisione.",
    )
    .with(
        "host.document.bad_font_family",
        "«{value}» non è il nome di una famiglia di caratteri: vuoto, con caratteri di controllo o più lungo di {max} caratteri.",
    )
    .with(
        "host.document.rendition_too_large",
        "L'immagine da rendere supera {max} byte.",
    )
    .with(
        "host.document.draft_full",
        "La bozza di «{doc}» non è stata scritta: il disco è pieno. Resta quella di prima.",
    )
    .with(
        "host.document.draft_unwritten",
        "La bozza di «{doc}» non è stata scritta, e resta quella di prima: {why}",
    )
    .with(
        "host.document.draft_unread",
        "La bozza di «{doc}» non si legge, e resta dov'è: {why}",
    )
    .with(
        "host.vault.windows_open",
        "Ci sono documenti aperti in altre finestre. Chiudi quelle finestre e riprova: \
         il loro testo si salva quando si chiudono.",
    )
    .with(
        "host.vault.closing",
        "Il vault, o Fub, si sta già chiudendo. Riprova fra poco.",
    )
}

/// Le righe inglesi dei comandi del pacchetto.
pub(super) fn documenti_en(en: StringCatalog) -> StringCatalog {
    en.with(
        "host.document.bad_prefer",
        "read_document: `prefer` is “package” or absent, not “{value}”.",
    )
    .with(
        "host.document.write_header_missing",
        "The package write is missing the `{header}` header.",
    )
    .with(
        "host.document.write_header_too_long",
        "The write's `{header}` header exceeds {max} bytes.",
    )
    .with(
        "host.document.write_header_encoding",
        "The write's `{header}` header is not percent-encoded UTF-8.",
    )
    .with(
        "host.document.write_header_shape",
        "The `{header}` header is not a valid write header.",
    )
    .with("host.document.bad_revision", "“{value}” is not a revision.")
    .with(
        "host.document.bad_font_family",
        "“{value}” is not a font family name: empty, with control characters or longer than {max} characters.",
    )
    .with(
        "host.document.rendition_too_large",
        "The image to render is larger than {max} bytes.",
    )
    .with(
        "host.document.draft_full",
        "The draft of “{doc}” was not written: the disk is full. The previous one is kept.",
    )
    .with(
        "host.document.draft_unwritten",
        "The draft of “{doc}” was not written, and the previous one is kept: {why}",
    )
    .with(
        "host.document.draft_unread",
        "The draft of “{doc}” cannot be read, and stays where it is: {why}",
    )
    .with(
        "host.vault.windows_open",
        "Some documents are open in other windows. Close those windows and try again: \
         their text is saved when they close.",
    )
    .with(
        "host.vault.closing",
        "The vault, or Fub, is already closing. Try again in a moment.",
    )
}
