//! Le parti di una pagina che si leggono prima di disegnarla: ciò che
//! raggiunge ([`super::reach`]), e quanto sono annidati gli spazi di colore e
//! le funzioni.

use std::cell::Cell;
use std::collections::HashMap;

use hayro::hayro_syntax::object::dict::keys;
use hayro::hayro_syntax::object::{Dict, Stream as ReadStream};
use lopdf::{Dictionary, Document, Object, ObjectId};

use super::images::{self, counted, Colours, Excess};
use super::reach::{reach, Budget};
use super::PIXELS_PER_UNIT;

/// I byte che possono uscire dalle immagini scritte nei contenuti.
const INLINE: usize = 1024 * 1024 * 1024;

/// La pila di chi disegna, e quanta ne serve per ogni parentesi aperta:
/// `hayro` legge un elenco dentro l'altro richiamandosi.
const STACK: usize = 16 * 1024 * 1024;
const FRAME: usize = 1024;
/// Quanti spazi di colore e funzioni possono stare uno dentro l'altro, e
/// quanti in tutto ne raggiunge uno.
const NESTED: usize = 32;
const REACHED: f64 = 100_000.0;

/// Ciò che serve sapere delle parti di una pagina per disegnarla.
pub(in crate::draw::annotated) struct Prepared {
    /// La pila per leggerle.
    pub(in crate::draw::annotated) stack: usize,
    pub(in crate::draw::annotated) parts: Parts,
}

/// Ciò che delle parti serve a contare il lavoro.
#[derive(Default)]
pub(in crate::draw::annotated) struct Parts {
    /// I nomi degli stati grafici che cambiano il carattere o il tratteggio, e
    /// quanto è grande quel carattere: gli altri non contano.
    pub(super) lasting: HashMap<Vec<u8>, f64>,
    /// Vero se di una parte chi disegna può leggere solo un pezzo.
    pub(super) doubtful: bool,
    colours: Colours,
    excess: Excess,
    /// I byte usciti dalle immagini scritte nei contenuti.
    inline: Cell<usize>,
}

/// Controlla ciò che la pagina `page` di `doc`, che ha solo quella, raggiunge,
/// e toglie da `doc` il resto. Il lavoro si toglie da `budget`.
pub(in crate::draw::annotated) fn prepare(
    doc: &mut Document,
    page: ObjectId,
    budget: &mut Budget,
) -> Result<Prepared, String> {
    let reached = reach(doc, page, budget)?;
    let doc: &Document = doc;
    let mut spaces = Spaces {
        doc,
        known: HashMap::new(),
        open: Vec::new(),
    };
    let mut states = HashMap::new();
    for object in doc.objects.values() {
        spaces.look(object)?;
        lasting(doc, object, &mut states);
    }
    Ok(Prepared {
        stack: STACK + reached.opened * FRAME,
        parts: Parts {
            lasting: states,
            doubtful: reached.doubtful,
            colours: reached.colours,
            excess: reached.excess,
            inline: Cell::new(0),
        },
    })
}

impl Parts {
    /// Il lavoro di un'immagine: tanti pixel quanti dice di avere, e i byte
    /// che dà in più.
    pub(super) fn image_work(&self, image: &ReadStream<'_>) -> Result<f64, String> {
        let id = image.obj_id();
        let over = u32::try_from(id.obj_number)
            .ok()
            .and_then(|number| self.excess.get(&number))
            .unwrap_or(&0.0);
        Ok(image_work(image.dict())? + over / PIXELS_PER_UNIT)
    }

    /// Lo stesso per un'immagine scritta in un contenuto, che si controlla
    /// qui.
    pub(super) fn inline_work(&self, image: &ReadStream<'_>) -> Result<f64, String> {
        let mut spent = self.inline.get();
        let over = images::inline(image, &self.colours, &mut spent)?;
        self.inline.set(spent);
        if spent > INLINE {
            return Err("its images are too large".to_string());
        }
        Ok(image_work(image.dict())? + over / PIXELS_PER_UNIT)
    }
}

/// Aggiunge a `states` i nomi che `object` dà a uno stato grafico.
fn lasting(doc: &Document, object: &Object, states: &mut HashMap<Vec<u8>, f64>) {
    let dict = match object {
        Object::Array(items) => {
            return items.iter().for_each(|item| lasting(doc, item, states));
        }
        Object::Dictionary(dict) => dict,
        Object::Stream(stream) => &stream.dict,
        _ => return,
    };
    for (key, value) in dict.iter() {
        lasting(doc, value, states);
        let Ok((_, Object::Dictionary(state))) = doc.dereference(value) else {
            continue;
        };
        let list = |key: &[u8]| state.get_deref(key, doc).and_then(Object::as_array).ok();
        let font = list(b"Font");
        if font.is_none() && list(b"D").is_none() {
            continue;
        }
        let size = font
            .and_then(|font| doc.dereference(font.get(1)?).ok()?.1.as_float().ok())
            .map_or(0.0, |size| f64::from(size.abs()));
        let known = states.entry(key.clone()).or_default();
        *known = known.max(size);
    }
}

/// Il lavoro di un'immagine: tanti pixel quanti dice di avere.
fn image_work(dict: &Dict<'_>) -> Result<f64, String> {
    let [width, height] = sides(dict);
    Ok(counted(width * height)? / PIXELS_PER_UNIT)
}

/// Quanti pixel un'immagine dice di avere, in larghezza e in altezza.
pub(super) fn sides(dict: &Dict<'_>) -> [f64; 2] {
    [(keys::WIDTH, keys::W), (keys::HEIGHT, keys::H)].map(|(long, short)| {
        dict.get::<f64>(long)
            .or_else(|| dict.get::<f64>(short))
            .unwrap_or(1.0)
            .abs()
    })
}

/// I lati della maschera di un'immagine, se non è fatta come lei: chi disegna
/// la prepara a parte, grande quanto la pagina.
pub(super) fn other_mask(dict: &Dict<'_>) -> Option<[f64; 2]> {
    let mask = dict
        .get::<ReadStream<'_>>(keys::SMASK)
        .or_else(|| dict.get::<ReadStream<'_>>(keys::MASK))?;
    let smooth = |dict: &Dict<'_>| dict.get::<bool>(keys::INTERPOLATE).unwrap_or(false);
    let own = sides(mask.dict());
    (own != sides(dict) || smooth(mask.dict()) != smooth(dict)).then_some(own)
}

pub(super) fn is_stencil(dict: &Dict<'_>) -> bool {
    dict.get::<bool>(keys::IMAGE_MASK)
        .or_else(|| dict.get::<bool>(keys::IM))
        .unwrap_or(false)
}

/// Gli spazi di colore e le funzioni, che ne nominano altri.
struct Spaces<'a> {
    doc: &'a Document,
    known: HashMap<ObjectId, Weight>,
    open: Vec<ObjectId>,
}

/// Quanti spazi e funzioni raggiunge un oggetto, e quanti livelli ha sotto.
#[derive(Clone, Copy)]
struct Weight {
    reached: f64,
    below: usize,
}

impl<'a> Spaces<'a> {
    /// Cerca gli spazi e le funzioni scritti dentro `object`.
    fn look(&mut self, object: &'a Object) -> Result<(), String> {
        self.weight(object, 0)?;
        match object {
            Object::Array(items) => items.iter().try_for_each(|item| self.look(item)),
            Object::Dictionary(dict) => dict.iter().try_for_each(|(_, value)| self.look(value)),
            Object::Stream(stream) => stream
                .dict
                .iter()
                .try_for_each(|(_, value)| self.look(value)),
            _ => Ok(()),
        }
    }

    /// Quanto pesa `object`, che sta sotto `depth` livelli. Uno già visto si
    /// conta con i livelli che ha sotto: visto dal più interno, un annidamento
    /// senza fine sembrerebbe ogni volta di un livello solo.
    fn weight(&mut self, object: &'a Object, depth: usize) -> Result<Weight, String> {
        let error = || "a colour space or a function contains too many others".to_string();
        if depth > NESTED {
            return Err(error());
        }
        if let Object::Reference(id) = object {
            if let Some(&weight) = self.known.get(id) {
                if depth + weight.below > NESTED {
                    return Err(error());
                }
                return Ok(weight);
            }
            if self.open.contains(id) {
                return Err("a colour space or a function contains itself".to_string());
            }
            let Ok(target) = self.doc.get_object(*id) else {
                return Ok(Weight {
                    reached: 1.0,
                    below: 0,
                });
            };
            self.open.push(*id);
            let mut weight = self.weight(target, depth + 1)?;
            weight.below += 1;
            self.open.pop();
            self.known.insert(*id, weight);
            return Ok(weight);
        }
        let doc = self.doc;
        let mut inner: Vec<&'a Object> = Vec::new();
        match object {
            Object::Array(items) => {
                let kind = items
                    .first()
                    .and_then(|kind| doc.dereference(kind).ok())
                    .and_then(|(_, kind)| kind.as_name().ok());
                match kind {
                    Some(b"Indexed" | b"I" | b"Pattern" | b"ICCBased") => {
                        inner.extend(items.get(1));
                    }
                    Some(b"Separation" | b"DeviceN") => inner.extend(items.iter().skip(2).take(2)),
                    _ => {}
                }
            }
            Object::Dictionary(dict) => functions(doc, dict, &mut inner),
            Object::Stream(stream) => {
                functions(doc, &stream.dict, &mut inner);
                // Un profilo di colore, che ha con sé lo spazio di riserva.
                if stream.dict.has(b"N") {
                    inner.extend(stream.dict.get(b"Alternate").ok());
                }
            }
            _ => {}
        }
        let mut weight = Weight {
            reached: 1.0,
            below: 0,
        };
        for object in inner {
            let inner = self.weight(object, depth + 1)?;
            weight.reached += inner.reached;
            weight.below = weight.below.max(inner.below + 1);
        }
        if weight.reached > REACHED {
            return Err(error());
        }
        Ok(weight)
    }
}

/// Le funzioni di una funzione fatta di altre.
fn functions<'a>(doc: &'a Document, dict: &'a Dictionary, inner: &mut Vec<&'a Object>) {
    if !matches!(dict.get_deref(b"FunctionType", doc), Ok(Object::Integer(3))) {
        return;
    }
    if let Ok(Object::Array(items)) = dict.get_deref(b"Functions", doc) {
        inner.extend(items);
    }
}
