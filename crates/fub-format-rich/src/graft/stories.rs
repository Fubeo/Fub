//! Le storie fuori dal corpo che l'innesto sostituisce intere: intestazioni,
//! piè di pagina, note, commenti e stili.
//!
//! Una storia il cui dato nel modello è cambiato prende i byte che il codec ha
//! scritto per lei, con i numeri del file ([`Remap`] in modo storia) e con le
//! sue relazioni, ciascuna verso una parte del file con gli stessi byte o
//! verso una parte nuova; ogni altra resta i byte del file. Il chiamante
//! sceglie le specie da sostituire soltanto dove la prova a vuoto
//! all'apertura non perde niente ([`crate::preservation`]): i byte del codec
//! per quella specie portano tutto ciò che il file aveva.
//!
//! L'identità delle intestazioni e dei piè di pagina passa dalle sezioni: il
//! riferimento di un tipo in una sezione del file è la parte che il modello
//! dà a quella sezione per quel tipo, e lo stesso fra i byte del codec e il
//! documento voluto ([`Names`]). Una parte condivisa da due sezioni è una
//! parte sola, se il modello le dà lo stesso id. Le note, i commenti e gli
//! stili hanno una parte per specie: le note e i commenti dentro la parte
//! prendono il numero del file per identità, come i loro riferimenti nel
//! corpo; i separatori delle note quello del file per tipo, perché le
//! impostazioni li nominano.

use std::collections::{BTreeSet, HashMap, HashSet};

use quick_xml::events::{BytesStart, Event};
use quick_xml::NsReader;
use wordcraft_doc::section::HeaderSet;
use wordcraft_doc::{Document, SectionProps};

use crate::fidelity::each_paragraph;
use crate::flow::Main;
use crate::inventory::{class_of, read_rels, resolve, LIMITS, NS_RELATIONSHIPS, NS_W, NS_W14};

use super::ids::namespace;
use super::package::{relative, rels_xml};
use super::remap::{Mode, NewRel, Remap};
use super::root::NS_MC;
use super::{shape, xml, GraftError};

/// Le specie di parti (classi del tipo di contenuto) che l'innesto sa
/// sostituire intere.
pub(crate) const STORIES: &[&str] = &[
    "header",
    "footer",
    "footnotes",
    "endnotes",
    "comments",
    "commentsextended",
    "commentsids",
    "commentsextensible",
    "people",
    "styles",
];

/// Le specie con una parte sola nel pacchetto, in quest'ordine: i commenti
/// prima, perché i loro `w14:paraId` restano quelli del codec (le parti
/// accanto li nominano) e gli altri si scansano.
const SINGLE: &[&str] = &[
    "comments",
    "commentsextended",
    "commentsids",
    "commentsextensible",
    "people",
    "footnotes",
    "endnotes",
    "styles",
];

/// Intestazione o piè di pagina.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) enum Kind {
    Header,
    Footer,
}

impl Kind {
    pub(super) fn of_class(class: &str) -> Option<Kind> {
        match class {
            "header" => Some(Kind::Header),
            "footer" => Some(Kind::Footer),
            _ => None,
        }
    }

    fn class(self) -> &'static str {
        match self {
            Kind::Header => "header",
            Kind::Footer => "footer",
        }
    }

    fn index(self) -> usize {
        match self {
            Kind::Header => 0,
            Kind::Footer => 1,
        }
    }
}

/// Le intestazioni e i piè di pagina di un pacchetto, per id del modello e
/// per nome della parte (in minuscolo, come le chiavi dello zip).
#[derive(Debug, Default)]
pub(super) struct Names {
    part: HashMap<u32, (Kind, String)>,
    id: HashMap<String, u32>,
    /// I generi in cui un id ha due parti, o una parte due id, o le sezioni
    /// del file non sono quelle del modello.
    ambiguous: HashSet<Kind>,
}

impl Names {
    pub(super) fn of(
        main: &Main,
        xml_bytes: &[u8],
        document: &Document,
    ) -> Result<Names, GraftError> {
        let refs = section_refs(xml_bytes)?;
        let sections = model_sections(document);
        let mut out = Names::default();
        if refs.len() != sections.len() {
            out.ambiguous.extend([Kind::Header, Kind::Footer]);
            return Ok(out);
        }
        for (found, set) in refs.iter().zip(&sections) {
            for (kind, ty, rel) in found {
                let id = set[kind.index()][*ty];
                let name = main
                    .rels
                    .iter()
                    .find(|r| r.id == *rel && !r.external)
                    .map(|r| resolve(&main.part, &r.target));
                match (id, name) {
                    (Some(id), Some(name)) => out.pair(*kind, id, name),
                    _ => {
                        out.ambiguous.insert(*kind);
                    }
                }
            }
        }
        Ok(out)
    }

    fn pair(&mut self, kind: Kind, id: u32, name: String) {
        let one = self
            .part
            .entry(id)
            .or_insert_with(|| (kind, name.clone()))
            .clone();
        let other = *self.id.entry(name.clone()).or_insert(id);
        if one != (kind, name) || other != id {
            self.ambiguous.insert(kind);
        }
    }

    pub(super) fn check(&self, kind: Kind) -> Result<(), GraftError> {
        match self.ambiguous.contains(&kind) {
            true => Err(shape(format!("ambiguous {} identity", kind.class()))),
            false => Ok(()),
        }
    }

    /// La parte che il pacchetto dà all'id `id` del modello.
    pub(super) fn part(&self, kind: Kind, id: u32) -> Result<Option<&str>, GraftError> {
        self.check(kind)?;
        Ok(self
            .part
            .get(&id)
            .filter(|(k, _)| *k == kind)
            .map(|(_, name)| name.as_str()))
    }

    /// L'id del modello della parte `name`.
    pub(super) fn id(&self, kind: Kind, name: &str) -> Result<Option<u32>, GraftError> {
        self.check(kind)?;
        Ok(self.id.get(name).copied())
    }

    /// Le parti di un genere, con il loro id.
    fn of_kind(&self, kind: Kind) -> Vec<(String, u32)> {
        let mut out: Vec<(String, u32)> = self
            .part
            .iter()
            .filter(|(_, (k, _))| *k == kind)
            .map(|(id, (_, name))| (name.clone(), *id))
            .collect();
        out.sort();
        out
    }
}

/// Per ogni sezione del modello, nell'ordine del corpo e poi l'ultima, gli id
/// delle intestazioni e dei piè di pagina per tipo (predefinito, prima
/// pagina, pagine pari).
fn model_sections(document: &Document) -> Vec<[[Option<u32>; 3]; 2]> {
    let mut out = Vec::new();
    let mut push = |section: &SectionProps| {
        let set = |s: &HeaderSet| [s.default, s.first, s.even];
        out.push([set(&section.headers), set(&section.footers)]);
    };
    for block in &document.body {
        each_paragraph(block, &mut |paragraph| {
            if let Some(section) = &paragraph.section {
                push(section);
            }
        });
    }
    push(&document.last_section);
    out
}

/// Le intestazioni e i piè di pagina che ogni `w:sectPr` del documento nomina,
/// nell'ordine del file: genere, tipo (indice di [`model_sections`]) e
/// relazione. Le proprietà di una revisione (`…Change`) e il ripiego di
/// `mc:AlternateContent` non contano.
fn section_refs(xml_bytes: &[u8]) -> Result<Vec<SectionRefs>, GraftError> {
    let mut reader = NsReader::from_reader(xml_bytes);
    let mut sections = Sections::default();
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf).map_err(xml)? {
            Event::Start(start) => sections.visit(&reader, &start, false)?,
            Event::Empty(start) => sections.visit(&reader, &start, true)?,
            Event::End(_) => {
                sections.stack.pop();
            }
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    Ok(sections.out)
}

/// I riferimenti di una sezione: genere, tipo (0 `default`, 1 `first`, 2
/// `even`) e id della relazione.
type SectionRefs = Vec<(Kind, usize, String)>;

/// Lo stato della lettura di [`section_refs`].
#[derive(Default)]
struct Sections {
    out: Vec<SectionRefs>,
    /// Gli elementi aperti: spazio dei nomi e nome locale.
    stack: Vec<(String, String)>,
}

impl Sections {
    fn visit(
        &mut self,
        reader: &NsReader<&[u8]>,
        start: &BytesStart<'_>,
        empty: bool,
    ) -> Result<(), GraftError> {
        let (ns, local) = reader.resolver().resolve_element(start.name());
        let ns = namespace(&ns);
        let local = String::from_utf8_lossy(local.as_ref()).into_owned();
        let skipped = self.stack.iter().any(|(ns, local)| {
            (ns == NS_MC && local == "Fallback") || (ns == NS_W && local.ends_with("Change"))
        });
        if !skipped && ns == NS_W {
            if local == "sectPr" {
                self.out.push(Vec::new());
            }
            let kind = match local.as_str() {
                "headerReference" => Some(Kind::Header),
                "footerReference" => Some(Kind::Footer),
                _ => None,
            };
            let in_section = self
                .stack
                .last()
                .is_some_and(|(ns, local)| ns == NS_W && local == "sectPr");
            if let (Some(kind), true) = (kind, in_section) {
                let (mut ty, mut id) = (Some(0), None);
                for attr in start.attributes() {
                    let attr = attr.map_err(xml)?;
                    let (attr_ns, attr_local) = reader.resolver().resolve_attribute(attr.key);
                    let value = String::from_utf8_lossy(&attr.value).into_owned();
                    match (namespace(&attr_ns).as_str(), attr_local.as_ref()) {
                        (NS_W, b"type") => {
                            ty = match value.as_str() {
                                "default" => Some(0),
                                "first" => Some(1),
                                "even" => Some(2),
                                _ => None,
                            }
                        }
                        (NS_RELATIONSHIPS, b"id") => id = Some(value),
                        _ => {}
                    }
                }
                let (Some(ty), Some(id), Some(section)) = (ty, id, self.out.last_mut()) else {
                    return Err(shape(format!(
                        "{} reference without a section",
                        kind.class()
                    )));
                };
                section.push((kind, ty, id));
            }
        }
        if !empty {
            self.stack.push((ns, local));
        }
        Ok(())
    }
}

/// Gli elementi `w:{element}` di una parte, con i loro attributi nello
/// spazio dei nomi di WordprocessingML (nome locale → valore).
fn w_elements(bytes: &[u8], element: &str) -> Result<Vec<HashMap<String, String>>, GraftError> {
    let mut reader = NsReader::from_reader(bytes);
    let mut out = Vec::new();
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf).map_err(xml)? {
            Event::Start(start) | Event::Empty(start) => {
                let (ns, local) = reader.resolver().resolve_element(start.name());
                if namespace(&ns) == NS_W && local.as_ref() == element.as_bytes() {
                    let mut attrs = HashMap::new();
                    for attr in start.attributes() {
                        let attr = attr.map_err(xml)?;
                        let (attr_ns, attr_local) = reader.resolver().resolve_attribute(attr.key);
                        if namespace(&attr_ns) == NS_W {
                            attrs.insert(
                                String::from_utf8_lossy(attr_local.as_ref()).into_owned(),
                                String::from_utf8_lossy(&attr.value).into_owned(),
                            );
                        }
                    }
                    out.push(attrs);
                }
            }
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    Ok(out)
}

/// I numeri dei separatori di una parte di note del file, per tipo.
fn separators(bytes: &[u8], element: &str) -> Result<HashMap<String, String>, GraftError> {
    let mut out = HashMap::new();
    for mut attrs in w_elements(bytes, element)? {
        if let (Some(ty), Some(id)) = (attrs.remove("type"), attrs.remove("id")) {
            if ty != "normal" {
                out.entry(ty).or_insert(id);
            }
        }
    }
    Ok(out)
}

/// I numeri delle note o dei commenti di una parte scritta devono essere
/// unici: un separatore che ha tenuto il numero del codec non deve prendere
/// quello di una nota.
fn unique_ids(bytes: &[u8], element: &str) -> Result<(), GraftError> {
    let mut seen = HashSet::new();
    for mut attrs in w_elements(bytes, element)? {
        let id = attrs.remove("id").unwrap_or_default();
        if !seen.insert(id.clone()) {
            return Err(shape(format!("{element} {id} twice")));
        }
    }
    Ok(())
}

/// I `w14:paraId` di una parte intera, in maiuscolo.
pub(super) fn para_ids_in(bytes: &[u8]) -> Result<Vec<String>, GraftError> {
    let mut reader = NsReader::from_reader(bytes);
    let mut out = Vec::new();
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf).map_err(xml)? {
            Event::Start(start) | Event::Empty(start) => {
                for attr in start.attributes() {
                    let attr = attr.map_err(xml)?;
                    let (ns, local) = reader.resolver().resolve_attribute(attr.key);
                    if namespace(&ns) == NS_W14 && local.as_ref() == b"paraId" {
                        out.push(String::from_utf8_lossy(&attr.value).to_ascii_uppercase());
                    }
                }
            }
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    Ok(out)
}

/// L'elemento di primo livello di una specie con le note o i commenti.
fn note_element(class: &str) -> Option<&'static str> {
    match class {
        "footnotes" => Some("footnote"),
        "endnotes" => Some("endnote"),
        "comments" => Some("comment"),
        _ => None,
    }
}

impl Remap<'_> {
    /// Le storie con una parte sola, e le intestazioni e i piè di pagina che
    /// il file ha già e il cui dato è cambiato. Quelle nuove entrano dalla
    /// relazione che il corpo scritto nomina ([`Remap::header_rel`]).
    pub(super) fn stories(&mut self) -> Result<(), GraftError> {
        for class in SINGLE {
            if self.replacing(class) {
                self.single(class)?;
            }
        }
        for kind in [Kind::Header, Kind::Footer] {
            if !self.replacing(kind.class()) {
                continue;
            }
            self.n_names.check(kind)?;
            self.o_names.check(kind)?;
            for (c, id) in self.n_names.of_kind(kind) {
                let Some(f) = self.o_names.part(kind, id)?.map(str::to_string) else {
                    continue;
                };
                if crate::table_marks::same_part(
                    self.base.parts.get(&id),
                    self.wanted.parts.get(&id),
                ) {
                    continue;
                }
                let bytes = self.story_bytes(kind.class(), &c)?;
                self.replace(&f, &c, bytes)?;
            }
        }
        Ok(())
    }

    /// Le parti di storia del file che l'innesto non sostituisce di certo:
    /// quelle delle specie con una parte sola che non sostituisce, e tutte le
    /// intestazioni e i piè di pagina (una sostituita lascia soltanto qualche
    /// numero in più da scansare).
    pub(super) fn kept_stories(&self) -> Vec<&[u8]> {
        self.o
            .zip
            .parts
            .iter()
            .filter(|(name, _)| **name != self.o.part)
            .filter(|(name, _)| match class_of(&self.o.types.of(name)) {
                Some(class) if Kind::of_class(&class).is_some() => true,
                Some(class) => {
                    matches!(class.as_str(), "footnotes" | "endnotes" | "comments")
                        && !self.replacing(&class)
                }
                None => false,
            })
            .map(|(_, bytes)| bytes.as_slice())
            .collect()
    }

    /// Se l'innesto sostituisce la specie `class`.
    pub(super) fn replacing(&self, class: &str) -> bool {
        self.stories.contains(class)
    }

    /// La sola relazione del documento principale verso una parte della
    /// specie `class`, con la parte.
    fn main_rel(
        main: &Main,
        class: &str,
    ) -> Result<Option<(crate::inventory::Relationship, String)>, GraftError> {
        let found: Vec<_> = main
            .rels
            .iter()
            .filter(|rel| !rel.external)
            .map(|rel| (rel, resolve(&main.part, &rel.target)))
            .filter(|(_, path)| class_of(&main.types.of(path)).as_deref() == Some(class))
            .collect();
        match found.as_slice() {
            [] => Ok(None),
            [(rel, path)] => Ok(Some(((*rel).clone(), path.clone()))),
            _ => Err(shape(format!("more than one {class} part"))),
        }
    }

    /// Una storia con una parte sola: sostituita, nuova o tolta.
    fn single(&mut self, class: &'static str) -> Result<(), GraftError> {
        let file = Self::main_rel(self.o, class)?;
        let codec = Self::main_rel(self.n, class)?;
        match (file, codec) {
            (None, None) => Ok(()),
            // Il codec non la scrive più: la relazione se ne va, e con lei la
            // parte, se nessun altro la nomina.
            (Some((rel, _)), None) => {
                self.additions.gone.insert(rel.id);
                Ok(())
            }
            (Some((_, f)), Some((_, c))) => {
                let bytes = self.story_bytes(class, &c)?;
                self.replace(&f, &c, bytes)
            }
            (None, Some((rel, c))) => self.add_story(class, &c, &rel.kind).map(|_| ()),
        }
    }

    /// I byte della storia `c` del codec, con i numeri del file. Le parti
    /// accanto ai commenti e gli stili non hanno numeri da cambiare.
    pub(super) fn story_bytes(&mut self, class: &str, c: &str) -> Result<Vec<u8>, GraftError> {
        let bytes = self
            .n
            .zip
            .parts
            .get(c)
            .ok_or_else(|| shape(format!("missing part {c}")))?
            .clone();
        let story = matches!(class, "header" | "footer") || note_element(class).is_some();
        if !story {
            return Ok(bytes);
        }
        self.separators = match (note_element(class), Self::main_rel(self.o, class)?) {
            (Some(element @ ("footnote" | "endnote")), Some((_, f))) => {
                match self.o.zip.parts.get(&f) {
                    Some(file) => separators(file, element)?,
                    None => HashMap::new(),
                }
            }
            _ => HashMap::new(),
        };
        let mode = Mode::Story {
            fixed_para: class == "comments",
        };
        let saved = std::mem::replace(&mut self.mode, mode);
        let out = self.unit(&bytes, &Vec::new());
        self.mode = saved;
        let out = out?;
        if let Some(element) = note_element(class) {
            unique_ids(&out, element)?;
        }
        Ok(out)
    }

    /// Sostituisce la parte `f` del file con `bytes`, scritti dalla storia `c`
    /// del codec, e le sue relazioni con quelle della storia.
    fn replace(&mut self, f: &str, c: &str, bytes: Vec<u8>) -> Result<(), GraftError> {
        let name = self.file_name(f);
        let (rels, reached) = self.story_rels(c, &name)?;
        let rels_name = crate::inventory::rels_of(&name);
        let rels_key = rels_name.to_ascii_lowercase();
        match (rels, self.o.zip.parts.contains_key(&rels_key)) {
            (Some(rels), true) => {
                self.additions.replaced.insert(rels_key, rels);
            }
            (Some(rels), false) => self.additions.parts.push((rels_name, rels)),
            (None, true) => {
                self.additions.dropped.insert(rels_key);
            }
            (None, false) => {}
        }
        self.additions.rewired.push(f.to_ascii_lowercase());
        self.additions.reached.extend(reached);
        self.additions
            .replaced
            .insert(f.to_ascii_lowercase(), bytes);
        Ok(())
    }

    /// Una storia che il file non ha: la parte, le sue relazioni, il suo tipo
    /// di contenuto e la relazione dal documento principale, di cui dà l'id.
    pub(super) fn add_story(
        &mut self,
        class: &str,
        c: &str,
        kind: &str,
    ) -> Result<String, GraftError> {
        if let Some(found) = self.added_stories.get(c) {
            return Ok(found.clone());
        }
        let bytes = self.story_bytes(class, c)?;
        let name = self.new_name(c, &bytes)?;
        let (rels, reached) = self.story_rels(c, &name)?;
        self.additions.reached.extend(reached);
        if let Some(rels) = rels {
            self.additions
                .parts
                .push((crate::inventory::rels_of(&name), rels));
        }
        let content_type = self.n.types.of(c);
        self.content_type(&name, &content_type);
        let id = self.new_rel_id();
        self.additions.rels.push(NewRel {
            id: id.clone(),
            kind: kind.to_string(),
            target: relative(&self.o.part, &name),
            external: false,
        });
        self.additions.parts.push((name, bytes));
        self.added_stories.insert(c.to_string(), id.clone());
        Ok(id)
    }

    /// La relazione del file per l'intestazione o il piè di pagina `c` che
    /// il codec nomina dal corpo: quella della stessa parte per identità, o
    /// una nuova con la parte, se il file non l'ha.
    pub(super) fn header_rel(
        &mut self,
        kind: Kind,
        c: &str,
        rel_kind: &str,
    ) -> Result<String, GraftError> {
        let id = self
            .n_names
            .id(kind, c)?
            .ok_or_else(|| shape(format!("{} {c} without a section", kind.class())))?;
        match self.o_names.part(kind, id)?.map(str::to_string) {
            Some(f) => self
                .o
                .rels
                .iter()
                .find(|o| !o.external && resolve(&self.o.part, &o.target) == f)
                .map(|o| o.id.clone())
                .ok_or_else(|| shape(format!("no relationship to {f}"))),
            None => self.add_story(kind.class(), c, rel_kind),
        }
    }

    /// Le relazioni della storia `c` del codec scritte per la parte `name`:
    /// ogni destinazione interna è una parte del file con gli stessi byte, o
    /// una parte nuova. Dà la mappa (nessuna, se la storia non ha relazioni)
    /// e le parti del file che raggiunge.
    fn story_rels(
        &mut self,
        c: &str,
        name: &str,
    ) -> Result<(Option<Vec<u8>>, Vec<String>), GraftError> {
        let rels = read_rels(&self.n.zip, c, &LIMITS).map_err(|e| shape(e.to_string()))?;
        if rels.is_empty() {
            return Ok((None, Vec::new()));
        }
        let mut out = Vec::new();
        let mut reached = Vec::new();
        for rel in rels {
            if rel.external {
                out.push(NewRel {
                    id: rel.id,
                    kind: rel.kind,
                    target: rel.target,
                    external: true,
                });
                continue;
            }
            let target = self.copy_part(&resolve(c, &rel.target))?;
            let key = target.to_ascii_lowercase();
            if self.o.zip.parts.contains_key(&key) {
                reached.push(key);
            }
            out.push(NewRel {
                id: rel.id,
                kind: rel.kind,
                target: relative(name, &target),
                external: false,
            });
        }
        Ok((Some(rels_xml(None, &BTreeSet::new(), &out)?), reached))
    }

    /// Il nome nel pacchetto innestato della parte `path` del codec, che una
    /// storia nomina: una parte del file con gli stessi byte e lo stesso tipo
    /// di contenuto, una già aggiunta, o una nuova, soltanto se non ha
    /// relazioni sue e non è una storia.
    fn copy_part(&mut self, path: &str) -> Result<String, GraftError> {
        let bytes = self
            .n
            .zip
            .parts
            .get(path)
            .ok_or_else(|| shape(format!("missing part {path}")))?
            .clone();
        let content_type = self.n.types.of(path);
        if class_of(&content_type).is_some() {
            return Err(shape(format!("story {path} reached from a story")));
        }
        let digest = crate::inventory::sha256(&bytes);
        // Le parti di un inchiostro sono soltanto sue ([`Remap::internal`]).
        let own = path.starts_with("word/ink/");
        let found = self.o.zip.parts.iter().find(|(name, o_bytes)| {
            (!own || name.as_str() == path)
                && self.o.types.of(name) == content_type
                && crate::inventory::sha256(o_bytes) == digest
        });
        if let Some((name, _)) = found {
            return Ok(self.file_name(name));
        }
        if let Some((name, _)) = self.additions.parts.iter().find(|(name, added)| {
            (!own || name.eq_ignore_ascii_case(path)) && crate::inventory::sha256(added) == digest
        }) {
            return Ok(name.clone());
        }
        if !read_rels(&self.n.zip, path, &LIMITS)
            .map_err(|e| shape(e.to_string()))?
            .is_empty()
        {
            return Err(shape(format!("new part {path} with relationships")));
        }
        let name = self.new_name(path, &bytes)?;
        self.content_type(&name, &content_type);
        self.additions.parts.push((name.clone(), bytes));
        Ok(name)
    }

    /// Il nome di una parte del file com'è scritto nello zip.
    fn file_name(&self, key: &str) -> String {
        self.o
            .zip
            .names
            .iter()
            .map(|name| name.trim_start_matches('/'))
            .find(|name| name.eq_ignore_ascii_case(key))
            .unwrap_or(key)
            .to_string()
    }
}
