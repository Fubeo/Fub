//! Le frasi dei rifiuti dell'indice del kernel, nelle due lingue del progetto.
//!
//! Un rifiuto di [`super::core`] esce come chiave (`Text::key`): il
//! pianificatore ricorda che l'ultimo a fallire è `fub.core`
//! ([`super::plan::QueryFailure`]), e il `Workspace` la risolve con il
//! catalogo del core, a cui il montaggio somma questo come famiglia
//! ([`crate::families::Family::Index`]). Prima erano letterali inglesi, e
//! arrivavano così anche a chi legge in italiano.

use fub_abi::text::StringCatalog;

/// Il glob di `path:` oltre i 256 byte.
pub(crate) const PATH_GLOB_TOO_LONG: &str = "index.path_glob_too_long";
/// L'estensione di `file:` vuota, oltre i 32 byte, o con `/`, `\` o `.`.
pub(crate) const EXTENSION_INVALID: &str = "index.extension_invalid";

pub fn catalog() -> Vec<StringCatalog> {
    vec![
        StringCatalog::new("it")
            .with(
                PATH_GLOB_TOO_LONG,
                "Il percorso cercato è troppo lungo (al massimo 256 byte): \
                 accorcialo.",
            )
            .with(
                EXTENSION_INVALID,
                "L'estensione cercata non è valida: scrivila senza punto e \
                 senza barre, al massimo 32 byte (per esempio `pdf`).",
            ),
        StringCatalog::new("en")
            .with(
                PATH_GLOB_TOO_LONG,
                "The path you searched for is too long (256 bytes at most): \
                 shorten it.",
            )
            .with(
                EXTENSION_INVALID,
                "The extension you searched for is not valid: write it without \
                 a dot or slashes, 32 bytes at most (for example `pdf`).",
            ),
    ]
}
