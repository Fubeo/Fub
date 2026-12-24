//! I filtri dei flussi, misurati prima di decomprimere: chi disegna tiene in
//! memoria tutto ciò che ne esce, e una memoria che non c'è chiude Fub.

use std::io::{self, Read as _};

use flate2::read::{DeflateDecoder, ZlibDecoder};
use lopdf::{Dictionary, Document, Object, Stream};

use super::super::content;

/// Quanto può decomprimersi un contenuto, un carattere o un'altra parte che
/// non è un'immagine, e quanto può essere lunga una riga di un predittore.
pub(super) const PART: usize = 64 * 1024 * 1024;

/// Un filtro con i suoi parametri.
pub(super) type Filter = (Vec<u8>, Option<Dictionary>);

/// Quanto valgono i byte usciti dai filtri.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Read {
    /// Sono quelli che legge chi disegna.
    Whole,
    /// Lo stesso, ma il flusso si interrompe.
    Cut,
    /// Non si leggono: chi disegna ne ha forse solo un pezzo, senza dirlo, ma
    /// non più del limite.
    Uncertain,
    /// Un'immagine compressa a modo suo.
    Picture,
}

fn too_large() -> String {
    "a part of it is too large".to_string()
}

/// I filtri di un flusso con le chiavi per esteso. Come per chi disegna, i
/// parametri di un filtro solo sono un dizionario, quelli di un elenco un
/// elenco.
pub(super) fn filters(doc: &Document, dict: &Dictionary) -> Result<Vec<Filter>, String> {
    let resolved = |value| doc.dereference(value).map(|(_, value)| value).ok();
    let filter = dict.get(b"Filter").ok().and_then(resolved);
    let params = dict.get(b"DecodeParms").ok().and_then(resolved);
    let list = match (filter, params) {
        (Some(Object::Array(filters)), params) => {
            let mut params = params
                .and_then(|params| params.as_array().ok())
                .into_iter()
                .flatten();
            filters
                .iter()
                .map(|filter| (resolved(filter), params.next().and_then(resolved)))
                .collect()
        }
        (Some(Object::Null) | None, _) => Vec::new(),
        (filter, params) => vec![(filter, params)],
    };
    list.into_iter()
        .map(|(filter, params)| {
            let name = filter
                .and_then(|filter| filter.as_name().ok())
                .filter(|name| growth(name).is_some() || is_picture(name))
                .ok_or_else(|| "one of its filters is not known".to_string())?;
            let params = params.and_then(|params| params.as_dict().ok()).cloned();
            if matches!(name, b"FlateDecode" | b"Fl" | b"LZWDecode" | b"LZW") {
                if let Some(params) = &params {
                    predictor(doc, params)?;
                }
            }
            Ok((name.to_vec(), params))
        })
        .collect()
}

/// Quante volte può crescere ciò che passa da un filtro, se non è di
/// un'immagine.
pub(super) fn growth(filter: &[u8]) -> Option<usize> {
    Some(match filter {
        b"FlateDecode" | b"Fl" => 1032,
        b"LZWDecode" | b"LZW" => 2731,
        b"RunLengthDecode" | b"RL" => 64,
        b"ASCII85Decode" | b"A85" => 4,
        b"ASCIIHexDecode" | b"AHx" => 1,
        _ => return None,
    })
}

fn is_picture(filter: &[u8]) -> bool {
    matches!(
        filter,
        b"DCTDecode" | b"DCT" | b"JPXDecode" | b"JBIG2Decode" | b"CCITTFaxDecode" | b"CCF"
    )
}

/// Il numero intero `key` di `dict`, o `default` se non c'è.
pub(super) fn whole(doc: &Document, dict: &Dictionary, key: &[u8], default: i64) -> Option<i64> {
    match dict.get_deref(key, doc) {
        Ok(Object::Integer(value)) => Some(*value),
        Ok(Object::Real(value)) if value.fract() == 0.0 => Some(*value as i64),
        Ok(Object::Null) => Some(default),
        Ok(_) => None,
        Err(_) => Some(default),
    }
}

/// Se il predittore di un filtro ha righe che si possono tenere in memoria:
/// chi disegna ne prepara una prima di guardare i dati.
pub(in crate::draw::annotated) fn predictor(
    doc: &Document,
    params: &Dictionary,
) -> Result<(), String> {
    let number = |key: &[u8], default| whole(doc, params, key, default);
    let fits = || {
        let kind = number(b"Predictor", 1)?;
        if kind == 1 {
            return Some(true);
        }
        let colors = number(b"Colors", 1)?;
        let bits = number(b"BitsPerComponent", 8)?;
        let columns = number(b"Columns", 1)?;
        let known = kind == 2 || (10..=15).contains(&kind);
        if !known || !matches!(bits, 1 | 2 | 4 | 8 | 16) || colors < 1 || columns < 1 {
            return Some(false);
        }
        // Chi disegna tiene i bit di un pixel in un byte.
        let pixel = colors.checked_mul(bits).filter(|bits| *bits <= 255)?;
        let row = pixel.checked_mul(columns)?.div_euclid(8);
        Some(row < PART as i64)
    };
    if fits() == Some(true) {
        Ok(())
    } else {
        Err("one of its filters has rows that cannot be read".to_string())
    }
}

/// `data` passato da tutti i `filters`, fin dove si può: ogni passo dà al più
/// `limit` byte, e quelli usciti si aggiungono a `spent`.
pub(super) fn decoded(
    filters: &[Filter],
    data: &[u8],
    limit: usize,
    spent: &mut usize,
) -> Result<(Read, Vec<u8>), String> {
    if data.len() > limit {
        return Err(too_large());
    }
    let mut data = data.to_vec();
    let mut read = Read::Whole;
    for (index, (filter, params)) in filters.iter().enumerate() {
        let (step, out) = match growth(filter) {
            Some(growth) => one(filter, growth, params.as_ref(), &data, limit)?,
            None => (Read::Picture, Vec::new()),
        };
        match step {
            Read::Whole | Read::Cut => {
                *spent = spent.saturating_add(out.len());
                data = out;
                if step == Read::Cut {
                    read = step;
                }
            }
            // Che cosa ne farebbe un altro filtro non si può misurare.
            _ if index + 1 < filters.len() => {
                return Err("a part of it cannot be decompressed".to_string());
            }
            _ => return Ok((step, data)),
        }
    }
    Ok((read, data))
}

fn one(
    filter: &[u8],
    growth: usize,
    params: Option<&Dictionary>,
    data: &[u8],
    limit: usize,
) -> Result<(Read, Vec<u8>), String> {
    let may_grow = data.len().saturating_mul(growth) > limit;
    let mut read = Read::Whole;
    let long: &[u8] = match filter {
        b"FlateDecode" | b"Fl" => {
            let (step, out) = inflated(data, limit)?;
            let plain = params.is_none_or(|params| {
                matches!(
                    params.get(b"Predictor"),
                    Err(_) | Ok(Object::Integer(1) | Object::Null)
                )
            });
            if plain || step == Read::Uncertain {
                return Ok((step, out));
            }
            read = step;
            b"FlateDecode"
        }
        b"LZW" => b"LZWDecode",
        b"RL" => b"RunLengthDecode",
        b"A85" => b"ASCII85Decode",
        b"AHx" => b"ASCIIHexDecode",
        long => long,
    };
    let mut dict = Dictionary::new();
    dict.set("Filter", Object::Name(long.to_vec()));
    if let Some(params) = params {
        dict.set("DecodeParms", params.clone());
    }
    match Stream::new(dict, data.to_vec()).decompressed_content_with_limit(limit) {
        Ok(out) => Ok((read, out)),
        // I byte di Flate si sono già contati: qui non riesce il predittore.
        Err(_) if may_grow && long != b"FlateDecode" => Err(too_large()),
        Err(_) => Ok((Read::Uncertain, Vec::new())),
    }
}

/// Ciò che esce da un flusso Flate, letto nei modi in cui lo prova chi
/// disegna: intero, senza la somma di controllo, senza intestazione, e fin
/// dove si legge.
fn inflated(data: &[u8], limit: usize) -> Result<(Read, Vec<u8>), String> {
    if data.is_empty() {
        return Ok((Read::Whole, Vec::new()));
    }
    let bare = match data {
        [method, flags, rest @ ..]
            if method & 0x0F == 8
                && u16::from_be_bytes([*method, *flags]).is_multiple_of(31)
                && flags & 0x20 == 0 =>
        {
            rest
        }
        _ => data,
    };
    for (data, zlib) in [(data, true), (bare, false)] {
        if let Ok((out, _)) = content::inflated(data, zlib, limit, &mut 0) {
            return Ok((Read::Whole, out));
        }
    }
    let read = |from: &mut dyn io::Read| {
        let mut out = Vec::new();
        let done = from.take(limit as u64 + 1).read_to_end(&mut out).is_ok();
        if out.len() > limit {
            return Err(too_large());
        }
        Ok(done.then_some(out))
    };
    // Un flusso interrotto si legge fino a dove arriva.
    let cut = match read(&mut ZlibDecoder::new(data))? {
        Some(out) => Some(out),
        None => read(&mut DeflateDecoder::new(data))?,
    };
    if let Some(out) = cut {
        return Ok((Read::Cut, out));
    }
    if data.len().saturating_mul(1032) > limit {
        return Err("a part of it is damaged".to_string());
    }
    Ok((Read::Uncertain, Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;
    use std::io::Write as _;

    fn packed(data: &[u8]) -> Vec<u8> {
        let mut encoder =
            flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
        encoder.write_all(data).unwrap();
        encoder.finish().unwrap()
    }

    #[test]
    fn a_predictor_has_rows_that_fit() {
        let doc = Document::new();
        let check = |params: Dictionary| predictor(&doc, &params).is_ok();
        assert!(check(dictionary! {}));
        assert!(check(dictionary! { "Predictor" => 1, "Columns" => -3 }));
        assert!(check(
            dictionary! { "Predictor" => 15, "Columns" => 100_000, "Colors" => 3 }
        ));
        assert!(check(
            dictionary! { "Predictor" => 2, "Columns" => 8, "Colors" => 4, "BitsPerComponent" => 16 }
        ));
        for (key, value) in [
            ("Columns", 0),
            ("Columns", -1),
            ("Columns", 70_000_000),
            ("Columns", i64::MAX),
            ("Colors", 0),
            ("Colors", 32),
            ("Colors", i64::MAX),
            ("BitsPerComponent", 3),
            ("BitsPerComponent", -8),
            ("Predictor", 3),
            ("Predictor", -1),
        ] {
            let mut params = dictionary! { "Predictor" => 12, "Columns" => 8 };
            params.set(key, value);
            assert!(!check(params), "{key} {value}");
        }
        assert!(!check(
            dictionary! { "Predictor" => 12, "Columns" => "otto" }
        ));
    }

    #[test]
    fn a_damaged_stream_never_grows_past_the_limit() {
        let zeros = packed(&vec![0; 100_000]);
        let limit = 50_000;
        // Senza intestazione, senza somma di controllo, con una rovinata.
        assert!(inflated(&zeros, limit).is_err());
        assert!(inflated(&zeros[2..], limit).is_err());
        let mut wrong = zeros.clone();
        *wrong.last_mut().unwrap() ^= 1;
        assert!(inflated(&wrong, limit).is_err());
        // Con un limite che basta si legge tutto; uno interrotto si riconosce.
        let whole = |data: &[u8]| match inflated(data, 200_000).unwrap() {
            (Read::Whole, out) => Some(out.len()),
            _ => None,
        };
        assert_eq!(whole(&zeros), Some(100_000));
        assert_eq!(whole(&zeros[2..]), Some(100_000));
        assert_eq!(whole(&wrong), Some(100_000));
        let half = inflated(&zeros[..zeros.len() / 2], 200_000).unwrap();
        assert_eq!(half.0, Read::Cut);
        let garbage = inflated(&[0xff; 40], limit).unwrap();
        assert_eq!(garbage.0, Read::Uncertain);
        assert!(inflated(&[0xff; 5_000], limit).is_err());
    }

    #[test]
    fn what_comes_out_of_every_filter_counts() {
        let flate = |times| vec![(b"FlateDecode".to_vec(), None); times];
        let data = packed(&packed(&vec![7; 10_000]));
        let mut spent = 0;
        let (_, out) = decoded(&flate(2), &data, 20_000, &mut spent).unwrap();
        assert_eq!(out, vec![7; 10_000]);
        assert!(spent > 10_000 && spent < 11_000);
    }
}
