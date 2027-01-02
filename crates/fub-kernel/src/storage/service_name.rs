//! I nomi dei file di servizio che nascono **dal nome di un altro file**: il
//! temporaneo di una scrittura, il lock, il record del cestino, la bozza.
//!
//! Aggiungono qualcosa al nome da cui partono, e un segmento di path si ferma a
//! [`MAX_SEGMENT_BYTES`]: una nota col nome di 250 byte è legale, si apre e si
//! legge, ma il suo temporaneo sarebbe di 270 e il filesystem lo rifiuterebbe,
//! cioè la nota non si salverebbe più. Qui il nome si accorcia quando non ci
//! sta, e soltanto allora: chi ci sta resta scritto com'è sempre stato.

use std::borrow::Cow;

use fub_abi::edit::Revision;
use fub_abi::rules::path_policy::MAX_SEGMENT_BYTES;

/// Quante cifre dell'impronta entrano in un nome accorciato.
const DIGITS: usize = 16;

/// `name`, se con altri `around` byte intorno sta in un segmento; altrimenti il
/// suo inizio, `~` e un'impronta del nome intero.
///
/// L'impronta tiene distinti due nomi che cominciano uguale, ed è la stessa a
/// ogni avvio: chi cerca il file di servizio ne ricompone il nome.
pub(crate) fn fitting(name: &str, around: usize) -> Cow<'_, str> {
    shortened(name, around, name)
}

/// Come [`fitting`], con un'impronta che non distingue le maiuscole: su un disco
/// che non le distingue le due grafie sono lo stesso file, e il loro lock deve
/// essere uno. Dove invece sono due file, dividono un lock e si aspettano.
pub(crate) fn fitting_any_case(name: &str, around: usize) -> Cow<'_, str> {
    if name.len() + around <= MAX_SEGMENT_BYTES {
        return Cow::Borrowed(name);
    }
    shortened(name, around, &name.to_lowercase())
}

fn shortened<'a>(name: &'a str, around: usize, key: &str) -> Cow<'a, str> {
    if name.len() + around <= MAX_SEGMENT_BYTES {
        return Cow::Borrowed(name);
    }
    let digest = Revision::of_bytes(key.as_bytes());
    let digest = digest.as_str().rsplit(':').next().unwrap_or_default();
    let digest = &digest[..DIGITS.min(digest.len())];
    let head = head(name, MAX_SEGMENT_BYTES.saturating_sub(around + 1 + DIGITS));
    Cow::Owned(format!("{head}~{digest}"))
}

/// L'inizio di `text` che sta in `bytes` byte, senza spezzare un carattere.
pub(crate) fn head(text: &str, bytes: usize) -> &str {
    let mut end = bytes.min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

/// `name` ha la coda di un nome accorciato?
pub(crate) fn is_shortened(name: &str) -> bool {
    name.rsplit_once('~').is_some_and(|(_, tail)| {
        tail.len() == DIGITS && tail.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_that_fits_is_left_alone() {
        let name = "a".repeat(250);
        assert_eq!(fitting(&name, 5), name);
        assert!(!is_shortened(&name));
    }

    #[test]
    fn a_name_that_does_not_fit_is_cut_and_stays_its_own() {
        // «è» è di due byte: il taglio cade in mezzo a un carattere.
        let one = format!("x{}1.md", "è".repeat(124));
        let two = format!("x{}2.md", "è".repeat(124));
        let (a, b) = (fitting(&one, 5), fitting(&two, 5));
        assert!(a.len() + 5 <= MAX_SEGMENT_BYTES);
        assert!(is_shortened(&a));
        assert_ne!(a, b);
        assert_eq!(a, fitting(&one, 5));
    }

    #[test]
    fn the_two_spellings_of_a_name_share_a_lock() {
        let (small, big) = ("a".repeat(250) + "b", "a".repeat(250) + "B");
        assert_eq!(fitting_any_case(&small, 6), fitting_any_case(&big, 6));
        assert_ne!(fitting(&small, 6), fitting(&big, 6));
    }
}
