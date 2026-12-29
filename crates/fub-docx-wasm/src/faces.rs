//! Le facce dei caratteri che le liste di disegno nominano, per la finestra.
//!
//! La finestra scrive le lettere con un `FontFace` fatto dagli stessi byte
//! che il motore ha usato per impaginarle, così cadono dove lui le ha messe
//! (ADR 0255). Ogni voce `g` della lista porta `fi`, il numero della faccia
//! nel modulo; la finestra ne chiede i byte con [`face_bytes`] una volta sola.
//!
//! I numeri valgono per il modulo che li ha dati: un worker nuovo ricomincia,
//! e la finestra dimentica quelli del vecchio. Si possono chiedere solo le
//! facce che una lista ha già nominato.

#![forbid(unsafe_code)]

use std::cell::RefCell;
use std::collections::BTreeMap;

use wordcraft_fonts::FaceRef;

thread_local! {
    /// Le facce nominate dalle liste date finora, per numero. Sono al più
    /// quelle caricate nel modulo, che non si scaricano mai.
    static SEEN: RefCell<BTreeMap<u32, FaceRef>> = const { RefCell::new(BTreeMap::new()) };
}

/// Ricorda che una lista ha nominato `face`.
pub fn seen(face: FaceRef) {
    SEEN.with(|seen| {
        seen.borrow_mut().entry(face.id()).or_insert(face);
    });
}

/// I byte di un carattere a sé per la faccia `id`, se una lista l'ha
/// nominata e i suoi byte si leggono: un file normale com'è, la faccia di una
/// collezione (`ttcf`) tolta e messa in un file suo, che `FontFace` sa
/// caricare.
pub fn face_bytes(id: u32) -> Option<Vec<u8>> {
    let face = SEEN.with(|seen| seen.borrow().get(&id).copied())?;
    standalone(face.data(), face.index())
}

fn be16(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(
        data.get(at..at.checked_add(2)?)?.try_into().ok()?,
    ))
}

fn be32(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(
        data.get(at..at.checked_add(4)?)?.try_into().ok()?,
    ))
}

/// Un file di carattere con la sola faccia `index`: com'è se non è una
/// collezione (e `index` è 0); dalla collezione, la tabella delle tabelle
/// della faccia e le sue tabelle copiate di seguito, allineate a 4 byte. Le
/// somme di controllo restano quelle della collezione, che valgono per gli
/// stessi byte. `None` se i numeri escono dai byte.
pub fn standalone(data: &[u8], index: u32) -> Option<Vec<u8>> {
    if data.get(..4)? != b"ttcf" {
        return (index == 0).then(|| data.to_vec());
    }
    let faces = be32(data, 8)?;
    if index >= faces {
        return None;
    }
    let offset = usize::try_from(be32(data, 12 + 4 * usize::try_from(index).ok()?)?).ok()?;
    let tables = usize::from(be16(data, offset.checked_add(4)?)?);
    let directory = 12 + 16 * tables;
    let mut out = data.get(offset..offset.checked_add(12)?)?.to_vec();
    let mut body: Vec<u8> = Vec::new();
    let mut room = data.len();
    for t in 0..tables {
        let record = offset.checked_add(12 + 16 * t)?;
        let tag = data.get(record..record.checked_add(8)?)?;
        let from = usize::try_from(be32(data, record + 8)?).ok()?;
        let len = usize::try_from(be32(data, record + 12)?).ok()?;
        let table = data.get(from..from.checked_add(len)?)?;
        // Le tabelle di una faccia non si ripetono: insieme stanno nel file.
        // Un indice che punta mille volte agli stessi byte non è un carattere.
        room = room.checked_sub(len)?;
        let at = u32::try_from(directory.checked_add(body.len())?).ok()?;
        out.extend_from_slice(tag);
        out.extend_from_slice(&at.to_be_bytes());
        out.extend_from_slice(&u32::try_from(len).ok()?.to_be_bytes());
        body.extend_from_slice(table);
        body.resize(body.len().next_multiple_of(4), 0);
    }
    out.extend_from_slice(&body);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un carattere finto con le tabelle `tables` (etichetta, contenuto).
    fn sfnt(tables: &[(&[u8; 4], &[u8])]) -> Vec<u8> {
        let mut out = vec![0, 1, 0, 0];
        out.extend_from_slice(&u16::try_from(tables.len()).unwrap().to_be_bytes());
        out.extend_from_slice(&[0; 6]);
        let mut body = Vec::new();
        let start = 12 + 16 * tables.len();
        for (tag, data) in tables {
            out.extend_from_slice(*tag);
            out.extend_from_slice(&[0, 0, 0, 7]);
            out.extend_from_slice(&u32::try_from(start + body.len()).unwrap().to_be_bytes());
            out.extend_from_slice(&u32::try_from(data.len()).unwrap().to_be_bytes());
            body.extend_from_slice(data);
            body.resize(body.len().next_multiple_of(4), 0);
        }
        out.extend_from_slice(&body);
        out
    }

    /// Una collezione con le facce `faces`: l'intestazione, le tabelle delle
    /// tabelle di tutte le facce, poi le tabelle di seguito.
    fn collection(faces: &[Vec<u8>]) -> Vec<u8> {
        let tables = |face: &Vec<u8>| usize::from(be16(face, 4).unwrap());
        let directories: usize = faces.iter().map(|f| 12 + 16 * tables(f)).sum();
        let base = 12 + 4 * faces.len() + directories;
        let mut out = b"ttcf".to_vec();
        out.extend_from_slice(&[0, 1, 0, 0]);
        out.extend_from_slice(&u32::try_from(faces.len()).unwrap().to_be_bytes());
        let mut at = 12 + 4 * faces.len();
        for face in faces {
            out.extend_from_slice(&u32::try_from(at).unwrap().to_be_bytes());
            at += 12 + 16 * tables(face);
        }
        let mut bodies = Vec::new();
        for face in faces {
            out.extend_from_slice(&face[..12]);
            for t in 0..tables(face) {
                let r = 12 + 16 * t;
                let from = be32(face, r + 8).unwrap() as usize;
                let len = be32(face, r + 12).unwrap() as usize;
                out.extend_from_slice(&face[r..r + 8]);
                out.extend_from_slice(&u32::try_from(base + bodies.len()).unwrap().to_be_bytes());
                out.extend_from_slice(&face[r + 12..r + 16]);
                bodies.extend_from_slice(&face[from..from + len]);
                bodies.resize(bodies.len().next_multiple_of(4), 0);
            }
        }
        out.extend_from_slice(&bodies);
        out
    }

    #[test]
    fn a_plain_font_stays_as_it_is() {
        let font = sfnt(&[(b"head", b"abc"), (b"name", b"de")]);
        assert_eq!(standalone(&font, 0), Some(font.clone()));
        assert_eq!(standalone(&font, 1), None);
    }

    #[test]
    fn a_face_of_a_collection_comes_out_as_the_same_font_on_its_own() {
        let first = sfnt(&[(b"head", b"uno"), (b"glyf", b"12345")]);
        let second = sfnt(&[(b"cmap", b"due!"), (b"head", b"tre"), (b"name", b"x")]);
        let ttc = collection(&[first.clone(), second.clone()]);
        assert_eq!(standalone(&ttc, 0), Some(first));
        assert_eq!(standalone(&ttc, 1), Some(second));
        assert_eq!(standalone(&ttc, 2), None);
    }

    #[test]
    fn numbers_that_point_past_the_bytes_give_nothing() {
        let ttc = collection(&[sfnt(&[(b"head", b"uno")])]);
        for cut in [4, 13, 20, ttc.len() - 2] {
            assert_eq!(standalone(&ttc[..cut], 0), None, "tagliato a {cut}");
        }
        assert_eq!(standalone(b"", 0), None);
        let mut huge = ttc.clone();
        huge[8..12].copy_from_slice(&u32::MAX.to_be_bytes());
        assert_eq!(standalone(&huge, 5), None);
    }

    /// Mille etichette sugli stessi byte: la copia sarebbe mille volte il file.
    #[test]
    fn tables_repeated_on_the_same_bytes_give_nothing() {
        let table = vec![7; 4096];
        let repeated: Vec<(&[u8; 4], &[u8])> = (0..1000).map(|_| (b"glyf", &b""[..])).collect();
        let mut ttc = collection(&[sfnt(&repeated)]);
        let from = u32::try_from(ttc.len()).unwrap().to_be_bytes();
        ttc.extend_from_slice(&table);
        for t in 0..1000 {
            let record = 16 + 12 + 16 * t;
            ttc[record + 8..record + 12].copy_from_slice(&from);
            ttc[record + 12..record + 16].copy_from_slice(&4096u32.to_be_bytes());
        }
        assert_eq!(standalone(&ttc, 0), None);
    }

    #[test]
    fn only_a_face_a_list_has_named_can_be_asked_for() {
        assert_eq!(face_bytes(u32::MAX), None);
    }
}
