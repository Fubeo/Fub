//! Ciò che una pagina da disegnare raggiunge, e quanto costa leggerlo.
//!
//! Le risorse di una pagina sono spesso di tutto il documento: le parti che
//! nessun contenuto nomina non si leggono, non contano nei limiti e non
//! arrivano a chi disegna. Delle altre, ognuna si controlla prima di
//! decomprimerla: una che `lopdf` non ha letto, o che chi disegna salterebbe
//! senza dirlo, ferma l'export.

use std::collections::{HashMap, HashSet};

use lopdf::{Dictionary, Document, Object, ObjectId, Stream};

use super::super::used::loaded;
use super::filters::{decoded, filters, Read, PART};
use super::images::{self, components, lengthen, Colours, Excess};

/// Quante parentesi può aprire un contenuto.
pub(super) const OPENED: usize = 1_000_000;
/// I byte che si decomprimono in un export oltre a quelli che ogni pagina ha
/// per sé: circa 15 secondi di lavoro.
const EXPORT: usize = 16 * 1024 * 1024 * 1024;
/// I byte di ogni pagina: un documento vero ne ha meno, per quante pagine
/// abbia.
const PAGE: usize = PART;
/// Quanti nomi diversi si tengono: oltre, valgono tutti.
const NAMES: usize = 1_000_000;

/// Le chiavi che non portano a niente di disegnato.
const UNDRAWN: [&[u8]; 11] = [
    b"Parent",
    b"Metadata",
    b"PieceInfo",
    b"Alternates",
    b"OPI",
    b"HT",
    b"BG",
    b"BG2",
    b"UCR",
    b"UCR2",
    b"Thumb",
];

/// Quanto lavoro resta a un export per controllare le sue pagine.
pub(in crate::draw::annotated) struct Budget {
    left: usize,
}

impl Budget {
    pub(in crate::draw::annotated) fn new() -> Self {
        Self { left: EXPORT }
    }

    /// Toglie i `spent` byte di una pagina.
    fn spend(&mut self, spent: usize) -> Result<(), String> {
        self.left = self
            .left
            .checked_sub(spent.saturating_sub(PAGE))
            .ok_or_else(|| "the document asks for too much work".to_string())?;
        Ok(())
    }

    fn page(&self) -> usize {
        self.left.saturating_add(PAGE)
    }
}

/// Come chi disegna usa un oggetto.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Role {
    /// Un contenuto: nomina le risorse.
    Content,
    Image,
    /// Un modulo o un'immagine, secondo ciò che dice di essere.
    Drawing,
    /// Un motivo: un contenuto, o una sfumatura.
    Pattern,
    Data,
}

/// Ciò che si è trovato.
#[derive(Default)]
pub(super) struct Reached {
    /// Quante parentesi apre al più una parte.
    pub(super) opened: usize,
    pub(super) colours: Colours,
    pub(super) excess: Excess,
    /// Vero se di una parte chi disegna può leggere solo un pezzo.
    pub(super) doubtful: bool,
}

struct Walk<'a> {
    doc: &'a Document,
    /// I nomi scritti nei contenuti.
    names: HashSet<Vec<u8>>,
    /// Vero se i nomi sono troppi: si raggiunge tutto.
    everything: bool,
    /// Le risorse che nessun contenuto ha ancora nominato.
    waiting: HashMap<&'a [u8], Vec<(&'a Object, Role)>>,
    todo: Vec<(Option<ObjectId>, &'a Object, Role)>,
    seen: HashSet<(ObjectId, Role)>,
    images: Vec<(ObjectId, &'a Stream)>,
    found: Reached,
    spent: usize,
    most: usize,
}

/// Controlla ciò che la pagina `page` di `doc` raggiunge, e toglie il resto.
pub(super) fn reach(
    doc: &mut Document,
    page: ObjectId,
    budget: &mut Budget,
) -> Result<Reached, String> {
    for object in doc.objects.values_mut() {
        if let Object::Stream(stream) = object {
            // Un'altra scrittura della stessa chiave, che per chi disegna
            // vince.
            if let Some(params) = stream.dict.remove(b"DP") {
                stream.dict.set("DecodeParms", params);
            }
        }
    }
    let ids = images_of(doc);
    for id in ids {
        if let Ok(Object::Stream(stream)) = doc.get_object_mut(id) {
            lengthen(&mut stream.dict);
        }
    }
    let mut walk = Walk {
        doc,
        names: HashSet::new(),
        everything: false,
        waiting: HashMap::new(),
        todo: Vec::new(),
        seen: HashSet::new(),
        images: Vec::new(),
        found: Reached::default(),
        spent: 0,
        most: budget.page(),
    };
    walk.page(page)?;
    while let Some((id, object, role)) = walk.todo.pop() {
        walk.take(id, object, role)?;
    }
    let Walk {
        images,
        mut found,
        mut spent,
        seen,
        ..
    } = walk;
    found.excess = images::check(doc, &images, &found.colours, &mut spent)?;
    budget.spend(spent)?;
    let mut kept: HashSet<ObjectId> = seen.into_iter().map(|(id, _)| id).collect();
    kept.insert(page);
    let root = doc.trailer.get(b"Root").and_then(Object::as_reference).ok();
    if let Some(root) = root {
        kept.insert(root);
        let catalog = doc.get_dictionary(root).ok();
        kept.extend(catalog.and_then(|c| c.get(b"Pages").and_then(Object::as_reference).ok()));
    }
    doc.objects.retain(|id, _| kept.contains(id));
    Ok(found)
}

/// Gli oggetti che possono essere immagini: quelli che lo dicono, e le
/// maschere.
fn images_of(doc: &Document) -> Vec<ObjectId> {
    let mut out = Vec::new();
    for (id, object) in &doc.objects {
        let Object::Stream(stream) = object else {
            continue;
        };
        if is_image(doc, &stream.dict) {
            out.push(*id);
        }
        for key in [b"SMask".as_slice(), b"Mask"] {
            if let Ok(Ok((Some(id), _))) = stream.dict.get(key).map(|mask| doc.dereference(mask)) {
                out.push(id);
            }
        }
    }
    out
}

fn is_image(doc: &Document, dict: &Dictionary) -> bool {
    dict.get_deref(b"Subtype", doc)
        .and_then(Object::as_name)
        .is_ok_and(|name| name == b"Image")
}

impl<'a> Walk<'a> {
    fn resolved(&self, value: &'a Object) -> Option<&'a Object> {
        self.doc.dereference(value).ok().map(|(_, value)| value)
    }

    fn push(&mut self, object: &'a Object, role: Role) {
        self.todo.push((None, object, role));
    }

    fn page(&mut self, page: ObjectId) -> Result<(), String> {
        let doc = self.doc;
        let dict = doc.get_dictionary(page).map_err(|e| e.to_string())?;
        for (key, value) in dict.iter() {
            match key.as_slice() {
                b"Contents" => self.push(value, Role::Content),
                b"Resources" => self.resources(value),
                key if UNDRAWN.contains(&key) => {}
                _ => self.push(value, Role::Data),
            }
        }
        let root = doc.trailer.get(b"Root").and_then(Object::as_reference);
        let catalog = root.and_then(|root| doc.get_dictionary(root));
        if let Ok(layers) = catalog.and_then(|catalog| catalog.get(b"OCProperties")) {
            self.push(layers, Role::Data);
        }
        Ok(())
    }

    /// Segna i riferimenti che portano a `value`, e dice a che cosa.
    fn followed(&mut self, mut value: &'a Object) -> Option<&'a Object> {
        while let Object::Reference(id) = value {
            // Uno che porta a se stesso non porta a niente.
            self.resolved(value)?;
            self.seen.insert((*id, Role::Data));
            value = self.doc.objects.get(id)?;
        }
        Some(value)
    }

    /// Le risorse `value`: ognuna aspetta che un contenuto la nomini.
    fn resources(&mut self, value: &'a Object) {
        if let Object::Reference(id) = value {
            if self.seen.contains(&(*id, Role::Data)) {
                return;
            }
        }
        let Some(Object::Dictionary(categories)) = self.followed(value) else {
            return;
        };
        for (category, value) in categories.iter() {
            let role = match category.as_slice() {
                b"XObject" => Role::Drawing,
                b"Pattern" => Role::Pattern,
                b"ExtGState" | b"Font" | b"ColorSpace" | b"Shading" | b"Properties" => Role::Data,
                _ => continue,
            };
            let Some(Object::Dictionary(names)) = self.followed(value) else {
                continue;
            };
            let spaces = category == b"ColorSpace";
            for (name, value) in names.iter() {
                if spaces {
                    let widest = components(self.doc, value, &Colours::default());
                    self.found.colours.widest = self.found.colours.widest.max(widest);
                }
                let default = spaces && name.starts_with(b"Default");
                if self.everything || default || self.names.contains(name) {
                    self.push(value, role);
                } else {
                    let waiting = self.waiting.entry(name.as_slice()).or_default();
                    waiting.push((value, role));
                }
            }
        }
    }

    fn take(&mut self, id: Option<ObjectId>, object: &'a Object, role: Role) -> Result<(), String> {
        match object {
            Object::Reference(id) if self.seen.insert((*id, role)) => {
                let object = self.doc.objects.get(id);
                self.todo
                    .extend(object.map(|object| (Some(*id), object, role)));
            }
            Object::Array(items) => {
                self.todo
                    .extend(items.iter().map(|item| (None, item, role)));
            }
            Object::Dictionary(dict) => self.dict(dict, Role::Data),
            Object::Stream(stream) => {
                let role = match role {
                    Role::Drawing if is_image(self.doc, &stream.dict) => Role::Image,
                    Role::Drawing | Role::Pattern => Role::Content,
                    role => role,
                };
                self.stream(id, object, stream, role)?;
                self.dict(&stream.dict, role);
            }
            _ => {}
        }
        Ok(())
    }

    fn dict(&mut self, dict: &'a Dictionary, role: Role) {
        for (key, value) in dict.iter() {
            match key.as_slice() {
                key if UNDRAWN.contains(&key) => {}
                b"Resources" => self.resources(value),
                b"SMask" | b"Mask" if role == Role::Image => self.push(value, Role::Image),
                // Il gruppo di una maschera, e i disegni di un carattere.
                b"G" => self.push(value, Role::Content),
                b"CharProcs" => {
                    if let Some(Object::Dictionary(programs)) = self.followed(value) {
                        for (_, program) in programs.iter() {
                            self.push(program, Role::Content);
                        }
                    }
                }
                b"TR" | b"TR2" => {
                    let named = self
                        .resolved(value)
                        .is_none_or(|value| matches!(value, Object::Name(_) | Object::Null));
                    self.found.colours.transfer |= !named;
                    self.push(value, Role::Data);
                }
                _ => self.push(value, Role::Data),
            }
        }
    }

    /// Controlla un flusso, e se è un contenuto segna i nomi che scrive.
    fn stream(
        &mut self,
        id: Option<ObjectId>,
        object: &'a Object,
        stream: &'a Stream,
        role: Role,
    ) -> Result<(), String> {
        if stream.dict.has(b"F") {
            return Err("a part of it is in another file".to_string());
        }
        if !loaded(self.doc, object) {
            return Err("a part of it has no length".to_string());
        }
        let filters = filters(self.doc, &stream.dict)?;
        if role == Role::Image {
            // Un'immagine sta sempre dietro un riferimento.
            self.images.extend(id.map(|id| (id, stream)));
            return Ok(());
        }
        // Anche una parte vuota costa.
        self.spent += 1024 + stream.content.len();
        let (read, data) = decoded(&filters, &stream.content, PART, &mut self.spent)?;
        if self.spent > self.most {
            return Err("the document asks for too much work".to_string());
        }
        match read {
            Read::Whole => {}
            // I lettori di PDF mostrano ciò che c'è: qui lo si dice anche.
            Read::Cut => self.found.doubtful = true,
            Read::Picture => return Err("a part of it is compressed as an image".to_string()),
            Read::Uncertain if role == Role::Content => {
                return Err("a drawing of it cannot be decompressed".to_string());
            }
            Read::Uncertain => {
                self.found.opened = OPENED;
                self.found.doubtful = true;
                return Ok(());
            }
        }
        let mut opened = 0usize;
        let mut before = 0u8;
        for &byte in &data {
            opened += usize::from(matches!(byte, b'[' | b'{') || (byte == b'<' && before == b'<'));
            before = byte;
        }
        if opened > OPENED {
            return Err("it opens too many lists".to_string());
        }
        self.found.opened = self.found.opened.max(opened);
        if role == Role::Content && !self.everything {
            self.read_names(&data);
        }
        Ok(())
    }

    /// Segna ogni nome scritto in `data`. Uno dentro un testo o fra i byte di
    /// un'immagine è di troppo, e non toglie niente.
    fn read_names(&mut self, data: &[u8]) {
        let mut rest = data;
        while let Some(start) = rest.iter().position(|byte| *byte == b'/') {
            rest = &rest[start + 1..];
            let end = rest.iter().position(|byte| {
                matches!(
                    byte,
                    0 | b'\t'
                        | b'\n'
                        | 0x0C
                        | b'\r'
                        | b' '
                        | b'('
                        | b')'
                        | b'<'
                        | b'>'
                        | b'['
                        | b']'
                        | b'{'
                        | b'}'
                        | b'/'
                        | b'%'
                )
            });
            let (name, after) = rest.split_at(end.unwrap_or(rest.len()));
            rest = after;
            let name = unescaped(name);
            if self.names.contains(&name) {
                continue;
            }
            if self.names.len() >= NAMES {
                return self.name_everything();
            }
            for (object, role) in self.waiting.remove(name.as_slice()).unwrap_or_default() {
                self.push(object, role);
            }
            self.names.insert(name);
        }
    }

    fn name_everything(&mut self) {
        self.everything = true;
        for (object, role) in std::mem::take(&mut self.waiting).into_values().flatten() {
            self.push(object, role);
        }
    }
}

/// Un nome senza le sue sequenze `#xx`.
fn unescaped(name: &[u8]) -> Vec<u8> {
    let digit = |at: usize| (*name.get(at)? as char).to_digit(16);
    let mut out = Vec::with_capacity(name.len());
    let mut at = 0;
    while let Some(&byte) = name.get(at) {
        if let (b'#', Some(high), Some(low)) = (byte, digit(at + 1), digit(at + 2)) {
            out.push((high * 16 + low) as u8);
            at += 3;
        } else {
            out.push(byte);
            at += 1;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    /// Un documento con una pagina che nomina `/A` e, fra le risorse, anche
    /// `/B`.
    fn document() -> (Document, ObjectId, [ObjectId; 2]) {
        let mut doc = Document::new();
        let mut form = |content: Vec<u8>| {
            let dict = dictionary! { "Subtype" => "Form" };
            doc.add_object(Stream::new(dict, content).with_compression(false))
        };
        let forms = [form(b"0 g".to_vec()), form(vec![b' '; 1000])];
        let contents = form(b"/#41 Do".to_vec());
        let page = doc.add_object(dictionary! {
            "Contents" => contents,
            "Resources" => dictionary! { "XObject" => dictionary! { "A" => forms[0], "B" => forms[1] } },
        });
        (doc, page, forms)
    }

    #[test]
    fn only_what_the_page_names_is_kept() {
        let (mut doc, page, [used, unused]) = document();
        let mut budget = Budget { left: 0 };
        assert!(reach(&mut doc, page, &mut budget).is_ok());
        assert!(doc.objects.contains_key(&used) && !doc.objects.contains_key(&unused));
    }

    #[test]
    fn the_work_of_all_the_pages_has_an_end() {
        let mut budget = Budget { left: 100 };
        assert!(budget.spend(PAGE).is_ok());
        assert!(budget.spend(PAGE + 60).is_ok());
        assert!(budget.spend(PAGE + 60).is_err());

        let (mut doc, page, [used, _]) = document();
        if let Ok(Object::Stream(stream)) = doc.get_object_mut(used) {
            stream.content = vec![b' '; PAGE - 1000];
        }
        let mut again = doc.clone();
        let mut budget = Budget { left: PAGE };
        assert!(reach(&mut doc, page, &mut budget).is_ok());
        let mut budget = Budget { left: 0 };
        assert!(reach(&mut again, page, &mut budget).is_err());
    }
}
