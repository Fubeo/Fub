//! The bytes of an imported file as text, whatever Windows program wrote it.
//!
//! UTF-8 first; then what the file itself says (a byte order mark, the
//! `encoding` of an XML declaration, the `charset` of a page). A file that is
//! none of these is read as Windows-1252, what Excel's plain «CSV» and the old
//! Notepad write in Western Europe, and the report says so: the preview shows
//! it before anything is written. Bytes that cannot be text are refused.

use encoding_rs::{Encoding, UTF_16BE, UTF_16LE, UTF_8, WINDOWS_1252};
use fub_abi::text::Arg;
use fub_abi::traits::TransferRead;
use fub_abi::transfer::{ImportSource, TransferNote};
use fub_abi::PluginError;

use crate::notes;
use crate::source_errors::{self as errors, bad_file};

/// Il file diceva la sua codifica (`{encoding}`), e il testo è stato convertito.
const DECODED: &str = "transfer.text.decoded";
/// Il file non è UTF-8 e non dice che cos'è: letto come `{encoding}`.
const GUESSED: &str = "transfer.text.guessed";

/// Le frasi del rapporto sul testo dei file (chiave, italiano, inglese).
pub(crate) const PHRASES: &[crate::notes::Phrase] = &[
    (
        DECODED,
        "Il testo era in {encoding}: è stato convertito in UTF-8",
        "The text was in {encoding}: it was converted to UTF-8",
    ),
    (
        GUESSED,
        "Il file non è in UTF-8 e non dice in che codifica è: letto come {encoding}. Controlla le lettere accentate",
        "The file is not UTF-8 and does not say its encoding: read as {encoding}. Check the accented letters",
    ),
];

/// How far a file may state its own encoding.
const HEAD: usize = 1024;

/// The text of a source and, when it was not UTF-8, the note that says so.
/// `markup` for HTML and XML, which can name their encoding inside.
pub(crate) fn read(
    source: &ImportSource,
    host: &dyn TransferRead,
    markup: bool,
) -> Result<(String, Option<TransferNote>), PluginError> {
    let (text, note) = decode(source.read_all(host)?, markup)
        .ok_or_else(|| bad_file(errors::NOT_TEXT, &source.name))?;
    Ok((text, note.map(|note| note.about(source.name.clone()))))
}

/// `None` when the bytes are not text. The byte order mark is never kept.
pub(crate) fn decode(bytes: Vec<u8>, markup: bool) -> Option<(String, Option<TransferNote>)> {
    if let Some((encoding, mark)) = Encoding::for_bom(&bytes) {
        if encoding == UTF_16LE || encoding == UTF_16BE {
            let text = encoding
                .decode_without_bom_handling_and_without_replacement(&bytes[mark..])?
                .into_owned();
            return Some((text, Some(said(notes::info, DECODED, encoding))));
        }
    }
    let bytes = match String::from_utf8(bytes) {
        Ok(text) => match text.strip_prefix('\u{feff}') {
            Some(rest) => return Some((rest.to_string(), None)),
            None => return Some((text, None)),
        },
        Err(error) => error.into_bytes(),
    };
    if let Some(encoding) = markup
        .then(|| declared(&bytes))
        .flatten()
        .filter(|&encoding| encoding != UTF_8)
    {
        if let Some(text) = encoding.decode_without_bom_handling_and_without_replacement(&bytes) {
            return Some((
                text.into_owned(),
                Some(said(notes::info, DECODED, encoding)),
            ));
        }
    }
    if bytes.iter().any(|&byte| never_in_text(byte)) {
        return None;
    }
    let (text, _) = WINDOWS_1252.decode_without_bom_handling(&bytes);
    Some((
        text.into_owned(),
        Some(said(notes::warning, GUESSED, WINDOWS_1252)),
    ))
}

fn said(
    level: fn(&'static str, Vec<Arg>) -> TransferNote,
    key: &'static str,
    encoding: &'static Encoding,
) -> TransferNote {
    level(key, vec![Arg::text("encoding", encoding.name())])
}

/// Control bytes and the five bytes Windows-1252 leaves unassigned.
fn never_in_text(byte: u8) -> bool {
    matches!(byte, 0..=8 | 0x0E..=0x19 | 0x1B..=0x1F | 0x7F | 0x81 | 0x8D | 0x8F | 0x90 | 0x9D)
}

/// The text of a page answered by a site: the byte order mark, valid UTF-8,
/// then the `charset` of the `Content-Type` header, the one the page names and
/// at last Windows-1252, like the browsers. A page is never refused: bytes its
/// encoding does not know become U+FFFD.
pub fn page_text(bytes: &[u8], content_type: Option<&str>) -> String {
    if let Some((encoding, mark)) = Encoding::for_bom(bytes) {
        return encoding
            .decode_without_bom_handling(&bytes[mark..])
            .0
            .into_owned();
    }
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.to_string();
    }
    content_type
        .and_then(|kind| named(kind, "charset"))
        .or_else(|| declared(bytes))
        .unwrap_or(WINDOWS_1252)
        .decode_without_bom_handling(bytes)
        .0
        .into_owned()
}

/// The encoding an XML declaration or a page's `<meta>` names. The words were
/// just read byte by byte, so a UTF-16 label is wrong: UTF-8, as in browsers.
fn declared(bytes: &[u8]) -> Option<&'static Encoding> {
    let head: String = bytes[..bytes.len().min(HEAD)]
        .iter()
        .map(|&byte| char::from(byte))
        .collect();
    let encoding = if head.trim_start().starts_with("<?xml") {
        named(head.split("?>").next()?, "encoding")
    } else {
        named(&head, "charset")
    }?;
    Some(if encoding == UTF_16LE || encoding == UTF_16BE {
        UTF_8
    } else {
        encoding
    })
}

/// The encoding after `key=`, whatever its case, quoted or not.
fn named(text: &str, key: &str) -> Option<&'static Encoding> {
    let text = text.to_ascii_lowercase();
    let value = text.split_once(key)?.1.trim_start().strip_prefix('=')?;
    let label = value
        .trim_start()
        .trim_start_matches(['"', '\''])
        .split(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ':' | '.')))
        .next()?;
    Encoding::for_label(label.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(bytes: &[u8]) -> Option<(String, Option<TransferNote>)> {
        decode(bytes.to_vec(), false)
    }

    #[test]
    fn utf8_says_nothing_and_loses_its_mark() {
        assert_eq!(plain("Città".as_bytes()), Some(("Città".into(), None)));
        assert_eq!(
            plain("\u{feff}Città".as_bytes()),
            Some(("Città".into(), None))
        );
    }

    #[test]
    fn utf16_is_read_by_its_mark() {
        let mut little = vec![0xFF, 0xFE];
        little.extend("Città €".encode_utf16().flat_map(u16::to_le_bytes));
        let (text, note) = plain(&little).unwrap();
        assert_eq!(text, "Città €");
        assert!(note.unwrap().message.contains("UTF-16LE"));
        // Half a character at the end is not text.
        little.pop();
        assert_eq!(plain(&little), None);
    }

    #[test]
    fn an_undeclared_file_is_windows_1252_and_the_report_warns() {
        let (text, note) = plain(b"Citt\xE0;costa 5 \x80").unwrap();
        assert_eq!(text, "Città;costa 5 €");
        assert_eq!(note.unwrap().level, fub_abi::transfer::NoteLevel::Warning);
        for binary in [
            &b"Citt\xE0\0"[..],
            b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR",
            b"a\x81\xE0",
        ] {
            assert_eq!(plain(binary), None);
        }
    }

    #[test]
    fn markup_names_its_encoding() {
        for page in [
            &b"<html><meta charset=\"iso-8859-2\"><p>\xB1</p>"[..],
            b"<meta http-equiv='Content-Type' content='text/html; charset=ISO-8859-2'>\xB1",
            b"<?xml version=\"1.0\" encoding='iso-8859-2'?><a>\xB1</a>",
        ] {
            let (text, note) = decode(page.to_vec(), true).unwrap();
            assert!(text.contains('ą'), "{text}");
            assert!(note.unwrap().message.contains("ISO-8859-2"));
        }
        // A wrong label does not beat valid UTF-8, nor hide a guess.
        let utf8 = "<meta charset=iso-8859-2>ą".as_bytes().to_vec();
        assert_eq!(decode(utf8, true).unwrap().1, None);
        let (text, _) = decode(b"<meta charset=utf-8>\xE0".to_vec(), true).unwrap();
        assert!(text.ends_with('à'));
    }

    #[test]
    fn a_page_from_the_web_is_always_read() {
        let latin = Some("text/html; Charset=\"ISO-8859-2\"");
        assert_eq!(page_text(b"\xB1", latin), "ą");
        // The header wins over the page, valid UTF-8 over both.
        assert_eq!(
            page_text(b"<meta charset=koi8-r>\xB1", latin),
            "<meta charset=koi8-r>ą"
        );
        assert_eq!(page_text("ą".as_bytes(), latin), "ą");
        assert_eq!(
            page_text(b"<meta charset=iso-8859-2>\xB1", Some("text/html")),
            "<meta charset=iso-8859-2>ą"
        );
        assert_eq!(page_text(b"citt\xE0", None), "città");
        assert_eq!(
            page_text(b"\xC3\xA0 \xE0", Some("text/html; charset=utf-8")),
            "à \u{fffd}"
        );
    }
}
