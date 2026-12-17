//! Le risorse che l'editor dei documenti chiede all'host perché la finestra non
//! le raggiunge (piano dell'editor Word, T22): i caratteri installati nel
//! sistema, per le famiglie che un documento usa e che né il documento né i
//! gemelli metrici del client hanno; e le rese in PNG delle immagini TIFF, EMF
//! e WMF che la WebView non decodifica ([`rendition`]).
//!
//! Si cerca soltanto fra i caratteri delle cartelle del sistema e
//! dell'utente ([`wordcraft_fonts::system_font_dirs`]), per nome di famiglia:
//! chi chiede dà un nome, mai un percorso. Il catalogo di quelle cartelle è
//! quello di tutto il processo ([`FontDb::global`]): lo costruisce WordCraft la
//! prima volta che serve (può volerci qualche secondo su un sistema con
//! migliaia di caratteri: chi chiama lo fa fuori dal filo principale), e
//! chiunque altro nell'host cerchi un carattere installato legge lo stesso,
//! senza scorrere le cartelle una seconda volta. La famiglia trovata resta
//! caricata in memoria; le risposte, anche quelle vuote, si ricordano.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};

use wordcraft_fonts::{FontDb, FontFace};

pub mod rendition;

/// Il nome di famiglia più lungo che si cerca, in caratteri: oltre è rifiutato
/// (è anche il tetto che WordCraft dà ai nomi dei caratteri incorporati).
pub const FAMILY_MAX_CHARS: usize = 128;

/// Il file di carattere più grande che si dà al client: oltre, la risposta è
/// «nessuno» e il documento resta al ripiego. Un file di una raccolta (`.ttc`)
/// conta intero.
pub const FONT_FILE_MAX_BYTES: usize = 32 * 1024 * 1024;

/// Quante risposte si ricordano; piena, la memoria ricomincia da capo (la
/// `FontDb` tiene comunque le famiglie già caricate).
const ANSWERS_MAX: usize = 1024;

/// Una richiesta che non si cerca nemmeno.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum FontError {
    /// Il nome è vuoto, ha caratteri di controllo o passa [`FAMILY_MAX_CHARS`].
    #[error("il nome della famiglia non è valido")]
    InvalidFamily,
}

type Key = (String, bool, bool);

/// Il catalogo in cui si cerca.
enum Catalog {
    /// Quello di tutto il processo, sulle cartelle del sistema e dell'utente.
    Process(&'static FontDb),
    /// Uno suo, su cartelle scelte (le prove).
    Own(Box<FontDb>),
}

/// I caratteri installati nel sistema, cercati per famiglia e stile.
pub struct SystemFonts {
    catalog: Catalog,
    answers: Mutex<HashMap<Key, Option<Arc<FontFace>>>>,
}

impl Default for SystemFonts {
    fn default() -> Self {
        Self::new()
    }
}

impl SystemFonts {
    /// Le cartelle dei caratteri del sistema e dell'utente
    /// ([`wordcraft_fonts::system_font_dirs`]), nel catalogo del processo.
    pub fn new() -> Self {
        Self::with(Catalog::Process(FontDb::global()))
    }

    /// Soltanto le cartelle `dirs`, in un catalogo suo (le prove).
    pub fn in_dirs(dirs: Vec<PathBuf>) -> Self {
        Self::with(Catalog::Own(Box::new(FontDb::with_font_dirs(dirs))))
    }

    fn with(catalog: Catalog) -> Self {
        Self {
            catalog,
            answers: Mutex::default(),
        }
    }

    fn db(&self) -> &FontDb {
        match &self.catalog {
            Catalog::Process(db) => db,
            Catalog::Own(db) => db,
        }
    }

    /// I byte del file del carattere installato di `family` nello stile
    /// chiesto (grassetto, corsivo), o `None`: la famiglia non c'è, non ha
    /// quello stile (la `FontDb` darebbe lo stile più vicino, e il client lo
    /// registrerebbe due volte), il file non si legge o passa
    /// [`FONT_FILE_MAX_BYTES`].
    pub fn font(
        &self,
        family: &str,
        bold: bool,
        italic: bool,
    ) -> Result<Option<Vec<u8>>, FontError> {
        let family = valid_family(family)?;
        // La stessa piegatura del confronto in `find`: maiuscole e minuscole
        // contano solo fuori dall'ASCII, come nei browser.
        let key = (family.to_ascii_lowercase(), bold, italic);
        let known = self
            .answers
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&key)
            .cloned();
        let face = match known {
            Some(face) => face,
            None => {
                let face = self.find(family, bold, italic);
                let mut answers = self.answers.lock().unwrap_or_else(PoisonError::into_inner);
                if answers.len() >= ANSWERS_MAX {
                    answers.clear();
                }
                answers.insert(key, face.clone());
                face
            }
        };
        Ok(face.map(|face| face.data().to_vec()))
    }

    fn find(&self, family: &str, bold: bool, italic: bool) -> Option<Arc<FontFace>> {
        let db = self.db();
        if !db.has_family(family) {
            return None;
        }
        let style = match (bold, italic) {
            (false, false) => "Regular",
            (true, false) => "Bold",
            (false, true) => "Italic",
            (true, true) => "Bold Italic",
        };
        let face = db.face(family, style);
        // `face` ripiega su un'altra famiglia (Source Sans 3) e sullo stile
        // più vicino: qui contano solo quella famiglia e quello stile, e
        // soltanto da un file del sistema, mai un carattere compilato in
        // WordCraft (il client ha già i suoi).
        let bundled = wordcraft_fonts::bundled()
            .iter()
            .any(|bytes| std::ptr::eq(bytes.as_ptr(), face.data().as_ptr()));
        let same = !bundled && (face.named(family) || face.family.eq_ignore_ascii_case(family));
        let styled = (face.weight >= 600.0) == bold && face.italic == italic;
        let size = face.data().len();
        (same && styled && size > 0 && size <= FONT_FILE_MAX_BYTES).then_some(face)
    }
}

/// Il nome senza spazi ai lati, se si può cercare.
fn valid_family(family: &str) -> Result<&str, FontError> {
    let family = family.trim();
    let fine = !family.is_empty()
        && family.chars().count() <= FAMILY_MAX_CHARS
        && !family.chars().any(char::is_control);
    if fine {
        Ok(family)
    } else {
        Err(FontError::InvalidFamily)
    }
}

#[cfg(test)]
mod tests;
