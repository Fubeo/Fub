//! I testi dei comandi dei documenti come pacchetto (la lettura con
//! `prefer: "package"`, la scrittura del pacchetto e i caratteri del
//! sistema), in ogni lingua: fuori da `catalog.rs`, che è al suo tetto di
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
}
