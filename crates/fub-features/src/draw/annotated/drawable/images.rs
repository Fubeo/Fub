//! Quanta memoria chiede un'immagine a chi la disegna.
//!
//! `hayro` tiene i pixel interi, più volte: i byte usciti dai filtri, un
//! numero di 16 bit e uno di 32 per ogni componente, tre byte di colore, e
//! poi quattro per la pagina. Quanti sono lo dice il dizionario, non quanti
//! dati ci sono: quattro byte bastano a chiederne miliardi.

use std::collections::HashMap;

use hayro::hayro_syntax::object::{Dict, Object as Read, Stream as ReadStream};
use lopdf::{Dictionary, Document, Object, ObjectId, Stream};

use super::filters::{decoded, filters, growth, whole, Filter};

/// Quanto può decomprimersi un'immagine.
const IMAGE: usize = 1024 * 1024 * 1024;
/// I pixel di un'immagine: un A0 a 600 punti per pollice ne ha 558 milioni.
pub(super) const PIXELS: f64 = 600_000_000.0;
/// I byte che un'immagine può chiedere, con la sua maschera. Quell'A0 in
/// bianco e nero, la scansione più grande che ha senso, ne chiede 5,1
/// miliardi; un'immagine a colori ci sta fino a 280 milioni di pixel, un A1
/// a 600 punti per pollice.
pub(super) const MEMORY: f64 = 6_000_000_000.0;
/// Un'immagine che può dare più byte di così, e più di quanti dice, si
/// decomprime per sapere quanti sono.
const SURE: usize = 1024 * 1024;

/// Che cosa vale per tutte le immagini di una pagina.
#[derive(Default, Clone)]
pub(super) struct Colours {
    /// Le componenti dello spazio di colore più largo fra le risorse: quelle
    /// di uno che si conosce solo per nome.
    pub(super) widest: f64,
    /// Vero se uno stato grafico ha una funzione di trasferimento: i colori
    /// si calcolano uno per uno.
    pub(super) transfer: bool,
}

/// Quanto chiede un'immagine, senza la maschera.
#[derive(Clone, Copy, Default)]
pub(super) struct Need {
    pixels: f64,
    memory: f64,
    /// I byte che escono dai filtri oltre a quelli dei suoi pixel.
    pub(super) excess: f64,
}

/// I byte che le immagini danno in più del dovuto, per numero dell'oggetto: la
/// copia da disegnare ha una sola versione di ognuno.
pub(super) type Excess = HashMap<u32, f64>;

/// I nomi per esteso delle chiavi abbreviate di un'immagine.
const SHORT: [(&[u8], &[u8]); 7] = [
    (b"W", b"Width"),
    (b"H", b"Height"),
    (b"BPC", b"BitsPerComponent"),
    (b"CS", b"ColorSpace"),
    (b"D", b"Decode"),
    (b"I", b"Interpolate"),
    (b"IM", b"ImageMask"),
];

/// Scrive per esteso le chiavi abbreviate, che per chi disegna vincono.
pub(super) fn lengthen(dict: &mut Dictionary) {
    for (short, long) in SHORT {
        if let Some(value) = dict.remove(short) {
            dict.set(long, value);
        }
    }
}

/// Quante componenti ha un colore dello spazio `space`; quattro, le più di
/// uno che ha un nome, se non si sa.
pub(super) fn components(doc: &Document, space: &Object, colours: &Colours) -> f64 {
    let resolved = |value| doc.dereference(value).map(|(_, value)| value).ok();
    let named = |name: &[u8]| match name {
        b"DeviceGray" | b"G" | b"CalGray" | b"Indexed" | b"I" | b"Separation" => 1.0,
        b"DeviceRGB" | b"RGB" | b"CalRGB" | b"Lab" => 3.0,
        b"DeviceCMYK" | b"CMYK" => 4.0,
        _ => colours.widest.max(4.0),
    };
    match resolved(space) {
        Some(Object::Name(name)) => named(name),
        Some(Object::Array(items)) => {
            let kind = items.first().and_then(resolved);
            let kind = kind.and_then(|kind| kind.as_name().ok()).unwrap_or(b"");
            let second = items.get(1).and_then(resolved);
            match (kind, second) {
                (b"DeviceN", Some(Object::Array(names))) => names.len() as f64,
                (b"ICCBased", Some(Object::Stream(profile))) => {
                    whole(doc, &profile.dict, b"N", 4).map_or(4.0, |n| n.clamp(1, 255) as f64)
                }
                _ => named(kind),
            }
        }
        _ => colours.widest.max(4.0),
    }
}

/// Quanto chiede l'immagine `dict`, con le chiavi per esteso, e i byte
/// `content`.
pub(super) fn need(
    doc: &Document,
    dict: &Dictionary,
    filters: &[Filter],
    content: &[u8],
    colours: &Colours,
    spent: &mut usize,
) -> Result<Need, String> {
    let side = |key: &[u8]| {
        dict.get_deref(key, doc)
            .and_then(Object::as_float)
            .map_or(1.0, |side| f64::from(side.abs()))
    };
    let (width, height) = (side(b"Width"), side(b"Height"));
    let mut pixels = counted(width * height)?;
    let stencil = matches!(dict.get_deref(b"ImageMask", doc), Ok(Object::Boolean(true)));
    let components = match dict.get(b"ColorSpace") {
        _ if stencil => 1.0,
        Ok(space) => components(doc, space, colours),
        Err(_) => 4.0,
    };
    let codec = filters
        .last()
        .map(|(filter, _)| filter.as_slice())
        .filter(|filter| growth(filter).is_none());
    let bits = match codec {
        Some(b"CCITTFaxDecode" | b"CCF" | b"JBIG2Decode") => 1.0,
        Some(_) => 8.0,
        None if stencil => 1.0,
        None => whole(doc, dict, b"BitsPerComponent", 8).map_or(16.0, |bits| bits as f64),
    };
    let expected = pixels * components * bits / 8.0 + height;

    // Quanto può uscire dai filtri prima di quello dell'immagine, al più.
    let bound = filters.iter().fold(content.len(), |bound, (filter, _)| {
        bound.saturating_mul(growth(filter).unwrap_or(1))
    });
    let mut data = bound as f64;
    let known = if codec.is_some() || (bound > SURE && data > expected) {
        let (_, out) = decoded(filters, content, IMAGE, spent)?;
        data = out.len() as f64;
        Some(out)
    } else {
        None
    };
    let excess = (data - expected).max(0.0);

    // Il più che chi disegna tiene insieme leggendo un'immagine compressa a
    // modo suo, prima di farne pixel.
    let mut reading = 0.0;
    if let (Some(codec), Some(data)) = (codec, &known) {
        pixels = pixels.max(counted(own_pixels(codec, data))?);
        reading = match codec {
            b"JPXDecode" => 6.0 * components * pixels,
            b"JBIG2Decode" => 1.25 * pixels,
            b"CCITTFaxDecode" | b"CCF" => {
                let params = filters.last().and_then(|(_, params)| params.as_ref());
                let number = |key: &[u8], default| {
                    params
                        .map_or(Some(default), |params| whole(doc, params, key, default))
                        .map_or(f64::INFINITY, |value| value as f64)
                };
                let columns = number(b"Columns", 1728).abs();
                let rows = number(b"Rows", 0).abs().max(height);
                pixels = pixels.max(counted(columns * rows)?);
                pixels + 16.0 * columns
            }
            _ => 3.0 * components * pixels,
        };
    }
    let data = match codec {
        Some(b"CCITTFaxDecode" | b"CCF") => pixels,
        Some(_) => pixels * components * bits / 8.0,
        None => data,
    };
    let plain = bits == 8.0
        && !colours.transfer
        && dict.get_deref(b"Decode", doc).map_or(true, |decode| {
            decode.as_array().is_ok_and(|items| {
                items.iter().all(|item| {
                    let item = doc.dereference(item).map(|(_, item)| item);
                    item.and_then(Object::as_float)
                        .is_ok_and(|item| item == 0.0 || item == 1.0)
                })
            })
        });
    let memory = if plain {
        data + 3.0 * pixels
    } else {
        // Con 8 o 16 bit i numeri sono quanti i dati, con meno quanti i pixel.
        let numbers = if bits == 8.0 || bits == 16.0 {
            data * 8.0 / bits
        } else {
            pixels * components
        };
        data + 6.0 * numbers + 3.0 * pixels
    };
    Ok(Need {
        pixels,
        memory: memory.max(reading),
        excess,
    })
}

/// Se un'immagine e la sua maschera, che chi disegna tiene insieme, ci stanno
/// in memoria.
pub(super) fn fits(image: Need, mask: Need) -> Result<(), String> {
    let drawn = 8.0 * (image.pixels + mask.pixels);
    if (image.memory + mask.memory).max(drawn) > MEMORY {
        return Err("an image needs too much memory".to_string());
    }
    Ok(())
}

/// Lo stesso per un'immagine scritta dentro un contenuto; dà i byte in più
/// che ne escono, e a `spent` aggiunge quelli decompressi.
pub(super) fn inline(
    image: &ReadStream<'_>,
    colours: &Colours,
    spent: &mut usize,
) -> Result<f64, String> {
    // I riferimenti dentro un contenuto non ci sono.
    let doc = Document::new();
    let mut dict = converted(image.dict(), 0)?;
    lengthen(&mut dict);
    for (short, long) in [(b"F".as_slice(), "Filter"), (b"DP", "DecodeParms")] {
        if let Some(value) = dict.remove(short) {
            dict.set(long, value);
        }
    }
    let filters = filters(&doc, &dict)?;
    let need = need(&doc, &dict, &filters, &image.raw_data(), colours, spent)?;
    fits(need, Need::default())?;
    Ok(need.excess)
}

/// Il dizionario di `hayro` come lo legge `lopdf`: solo ciò che serve a
/// un'immagine.
fn converted(dict: &Dict<'_>, depth: usize) -> Result<Dictionary, String> {
    let mut out = Dictionary::new();
    for key in dict.keys() {
        if let Some(value) = dict.get::<Read<'_>>(key.as_ref()) {
            out.set(key.as_ref().to_vec(), value_of(&value, depth + 1)?);
        }
    }
    Ok(out)
}

fn value_of(value: &Read<'_>, depth: usize) -> Result<Object, String> {
    if depth > 8 {
        return Err("an image contains too many lists".to_string());
    }
    Ok(match value {
        Read::Boolean(value) => Object::Boolean(*value),
        Read::Number(number) => {
            let value = number.as_f64();
            if value.fract() == 0.0 {
                Object::Integer(value as i64)
            } else {
                Object::Real(value as f32)
            }
        }
        Read::Name(name) => Object::Name(name.as_ref().to_vec()),
        Read::Dict(dict) => Object::Dictionary(converted(dict, depth)?),
        Read::Array(items) => {
            let items = items.iter::<Read<'_>>();
            let items: Result<Vec<_>, _> = items.map(|item| value_of(&item, depth + 1)).collect();
            Object::Array(items?)
        }
        Read::String(_) | Read::Stream(_) | Read::Null(_) => Object::Null,
    })
}

/// `count` pixel, se un'immagine può averne tanti.
pub(super) fn counted(count: f64) -> Result<f64, String> {
    if count <= PIXELS {
        Ok(count)
    } else {
        Err("an image has too many pixels".to_string())
    }
}

/// Le immagini di una pagina, ognuna con la sua maschera; dà quanto escono
/// oltre il dovuto.
pub(super) fn check(
    doc: &Document,
    images: &[(ObjectId, &Stream)],
    colours: &Colours,
    spent: &mut usize,
) -> Result<Excess, String> {
    let mut needs = HashMap::new();
    for (id, stream) in images {
        let filters = filters(doc, &stream.dict)?;
        let mut read = 0;
        let need = need(
            doc,
            &stream.dict,
            &filters,
            &stream.content,
            colours,
            &mut read,
        )?;
        // I byte dei pixel che dice di avere sono il lavoro di un'immagine
        // qualunque, e le pagine ne hanno quante ne disegnano.
        *spent = spent.saturating_add(read.min(need.excess as usize));
        needs.insert(*id, need);
    }
    let mut excess = Excess::new();
    for (id, stream) in images {
        let mask = [b"SMask".as_slice(), b"Mask"]
            .iter()
            .filter_map(|key| {
                let (id, value) = doc.dereference(stream.dict.get(key).ok()?).ok()?;
                value.as_stream().ok()?;
                needs.get(&id?)
            })
            .next()
            .copied()
            .unwrap_or_default();
        let need = needs[id];
        fits(need, mask)?;
        let over = need.excess + mask.excess;
        if over > SURE as f64 {
            excess.insert(id.0, over);
        }
    }
    Ok(excess)
}

/// I pixel che un'immagine compressa dice di avere nei suoi byte, che per chi
/// disegna contano più del dizionario.
fn own_pixels(filter: &[u8], data: &[u8]) -> f64 {
    let (mark, skip): (&[u8], usize) = match filter {
        // Il segmento SIZ: lunghezza, profilo, larghezza e altezza.
        b"JPXDecode" => (&[0xFF, 0x4F, 0xFF, 0x51], 4),
        // Il segmento della pagina, lungo 19: larghezza e altezza.
        b"JBIG2Decode" => (&[0, 0, 0, 0x13], 0),
        b"DCTDecode" | b"DCT" => return jpeg_pixels(data),
        _ => return 1.0,
    };
    let number = |at: usize| {
        let bytes = data.get(at..at + 4)?;
        Some(u32::from_be_bytes(bytes.try_into().ok()?))
    };
    let mut largest = 1.0f64;
    for at in 0..data.len().saturating_sub(mark.len()) {
        if &data[at..at + mark.len()] != mark {
            continue;
        }
        if filter == b"JBIG2Decode" && (at < 3 || data[at - 3] & 0x3F != 0x30) {
            continue;
        }
        let at = at + mark.len() + skip;
        if let (Some(width), Some(height)) = (number(at), number(at + 4)) {
            // Un'altezza che si saprà solo alla fine.
            if height != u32::MAX {
                largest = largest.max(f64::from(width) * f64::from(height));
            }
        }
    }
    largest
}

/// I pixel più grandi che dice un segmento SOF di un JPEG, saltando da un
/// segmento all'altro fino ai dati.
fn jpeg_pixels(data: &[u8]) -> f64 {
    let number = |at: usize| {
        Some(f64::from(u16::from_be_bytes([
            *data.get(at)?,
            *data.get(at + 1)?,
        ])))
    };
    let mut largest = 1.0f64;
    let mut at = 0;
    while at + 1 < data.len() {
        let kind = data[at + 1];
        if data[at] != 0xFF || matches!(kind, 0x00 | 0x01 | 0xD0..=0xD8 | 0xFF) {
            at += 1;
            continue;
        }
        if kind == 0xDA || kind == 0xD9 {
            break;
        }
        if matches!(kind, 0xC0..=0xCF) && !matches!(kind, 0xC4 | 0xC8 | 0xCC) {
            if let (Some(height), Some(width)) = (number(at + 5), number(at + 7)) {
                largest = largest.max(width * height);
            }
        }
        at += 2 + number(at + 2).unwrap_or(0.0) as usize;
    }
    largest
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    fn asked(dict: Dictionary, data: &[u8]) -> Result<(), String> {
        let doc = Document::new();
        let filters = filters(&doc, &dict)?;
        let need = need(&doc, &dict, &filters, data, &Colours::default(), &mut 0)?;
        fits(need, Need::default())
    }

    fn sized(width: i64, height: i64, space: &str, bits: i64) -> Dictionary {
        dictionary! {
            "Width" => width, "Height" => height, "ColorSpace" => space, "BitsPerComponent" => bits,
        }
    }

    #[test]
    fn the_largest_real_scans_fit() {
        for (what, dict) in [
            (
                "A0 in bianco e nero",
                sized(19_866, 28_087, "DeviceGray", 1),
            ),
            ("A0 in grigio", sized(19_866, 28_087, "DeviceGray", 8)),
            ("A1 a colori", sized(14_043, 19_866, "DeviceRGB", 8)),
        ] {
            assert_eq!(asked(dict, &[0; 4]), Ok(()), "{what}");
        }
        let mut fax = sized(19_866, 28_087, "DeviceGray", 1);
        fax.set("Filter", "CCITTFaxDecode");
        fax.set(
            "DecodeParms",
            dictionary! { "K" => -1, "Columns" => 19_866 },
        );
        assert_eq!(asked(fax, &[0; 4]), Ok(()));
    }

    #[test]
    fn four_bytes_do_not_ask_for_billions() {
        for space in ["DeviceRGB", "DeviceCMYK", "Sconosciuto"] {
            assert!(asked(sized(24_000, 24_000, space, 4), &[0; 4]).is_err());
        }
        let half = Need {
            pixels: 1.0,
            memory: MEMORY * 0.6,
            excess: 0.0,
        };
        assert!(fits(half, Need::default()).is_ok());
        assert!(fits(half, half).is_err());
    }

    #[test]
    fn a_jpeg_says_how_large_it_is() {
        let data = b"\xff\xd8\xff\xe0\x00\x04\xff\xc0\xff\xc2\x00\x0b\x08\x01\x00\x02\x00\x01\x01\x11\x00\xff\xda";
        assert_eq!(jpeg_pixels(data), 256.0 * 512.0);
        assert_eq!(jpeg_pixels(b"\xff\xd8\xff"), 1.0);
    }
}
