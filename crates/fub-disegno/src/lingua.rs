//! La lingua delle parole che il motore dà al disegno: serve anche senza il Disegno completo.

/// La lingua di una voce del glossario, e quella dei nomi che il motore dà a ciò che crea.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Lingua {
    /// Le etichette di `it.tsv`.
    #[default]
    It,
    /// Le etichette del motore.
    En,
}

impl Lingua {
    /// Dalla sola lingua, senza regione (`Locale::language_base`): come le altre parole dell'app,
    /// una lingua senza catalogo ripiega sull'italiano.
    pub fn della(base: &str) -> Lingua {
        if base == "en" {
            Lingua::En
        } else {
            Lingua::It
        }
    }
}
