//! Come i riferimenti di un'unità del codec diventano quelli del file.

use std::collections::{BTreeSet, HashMap, HashSet};

use quick_xml::events::{BytesStart, Event};
use quick_xml::{Reader, Writer};

use wordcraft_doc::Document;

use crate::flow::Main;
use crate::inventory::{class_of, read_rels, resolve, sha256, NS_RELATIONSHIPS, NS_W, NS_W14};

use super::identity::{declarations_of, lookup, split_name, Identity, Ref};
use super::ids::{Ids, NS_WP, REVISIONS};
use super::package::relative;
use super::root::Declarations;
use super::stories::{Kind, Names};
use super::{shape, xml, GraftError};

/// Una relazione nuova: del documento principale innestato, o di una storia
/// sostituita ([`super::stories`]).
pub(super) struct NewRel {
    pub(super) id: String,
    pub(super) kind: String,
    pub(super) target: String,
    pub(super) external: bool,
}

/// Ciò che l'innesto aggiunge al pacchetto del file.
#[derive(Default)]
pub(super) struct Additions {
    pub(super) rels: Vec<NewRel>,
    /// Le parti nuove: nome nello zip, byte.
    pub(super) parts: Vec<(String, Vec<u8>)>,
    /// I tipi di contenuto nuovi: `Default` per estensione, `Override` per
    /// parte.
    pub(super) defaults: Vec<(String, String)>,
    pub(super) overrides: Vec<(String, String)>,
    /// Le parti del file sostituite, per nome in minuscolo: le storie
    /// cambiate e le loro relazioni ([`super::stories`]).
    pub(super) replaced: HashMap<String, Vec<u8>>,
    /// Le relazioni del documento principale verso una storia che il codec
    /// non scrive più.
    pub(super) gone: BTreeSet<String>,
    /// Le relazioni di una storia sostituita che non ne ha più: si tolgono.
    pub(super) dropped: BTreeSet<String>,
    /// Le storie del file sostituite: le loro vecchie relazioni non contano
    /// più, e ciò che soltanto loro raggiungevano se ne va
    /// ([`super::package::unreferenced`]).
    pub(super) rewired: Vec<String>,
    /// Le parti del file che le relazioni nuove delle storie raggiungono.
    pub(super) reached: Vec<String>,
}

/// Che cosa si riscrive.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) enum Mode {
    /// Un'unità del corpo: ogni riferimento diventa quello del file.
    #[default]
    Body,
    /// Una storia intera ([`super::stories`]): le relazioni restano quelle
    /// del codec, perché la parte porta le sue. Nei commenti i `w14:paraId`
    /// restano quelli del codec, che le parti accanto nominano.
    Story { fixed_para: bool },
}

/// Come i riferimenti del codec diventano quelli del file.
pub(super) struct Remap<'a> {
    pub(super) o: &'a Main,
    pub(super) n: &'a Main,
    pub(super) o_ids: Ids,
    pub(super) n_ids: Ids,
    /// L'identità degli oggetti nel file e nei byte del codec.
    pub(super) o_identity: Identity,
    pub(super) n_identity: Identity,
    /// I `w14:paraId` già presi nel documento innestato.
    pub(super) para_ids: HashSet<String>,
    pub(super) next_para: u32,
    /// Le relazioni già decise, per id del codec.
    pub(super) rels: HashMap<String, String>,
    /// I numeri nuovi, per famiglia e numero del codec.
    pub(super) fresh: HashMap<(&'static str, String), String>,
    pub(super) next_id: u64,
    pub(super) next_drawing: u64,
    pub(super) additions: Additions,
    pub(super) o_rel_ids: BTreeSet<String>,
    /// Il documento della base e quello voluto.
    pub(super) base: &'a Document,
    pub(super) wanted: &'a Document,
    /// Le intestazioni e i piè di pagina nel file e nei byte del codec.
    pub(super) o_names: Names,
    pub(super) n_names: Names,
    /// Le specie di storie che l'innesto sostituisce intere.
    pub(super) stories: BTreeSet<&'static str>,
    pub(super) mode: Mode,
    /// Il tipo della nota che si riscrive, se è un separatore.
    pub(super) note_type: Option<String>,
    /// I numeri dei separatori della parte di note del file, per tipo.
    pub(super) separators: HashMap<String, String>,
    /// Le storie nuove già aggiunte, per parte del codec: la loro relazione.
    pub(super) added_stories: HashMap<String, String>,
}

impl Remap<'_> {
    fn fresh_id(&mut self, family: &'static str, id: &str) -> String {
        if let Some(found) = self.fresh.get(&(family, id.to_string())) {
            return found.clone();
        }
        self.next_id += 1;
        let out = self.next_id.to_string();
        self.fresh.insert((family, id.to_string()), out.clone());
        out
    }

    fn bookmark(&mut self, id: &str) -> String {
        match self
            .n_ids
            .names
            .get(id)
            .and_then(|name| self.o_ids.bookmarks.get(name))
        {
            Some(found) => found.clone(),
            None => self.fresh_id("bookmark", id),
        }
    }

    pub(super) fn new_rel_id(&mut self) -> String {
        let mut k = self.o_rel_ids.len() + 1;
        loop {
            let id = format!("rIdFub{k}");
            if self.o_rel_ids.insert(id.clone()) {
                return id;
            }
            k += 1;
        }
    }

    /// La relazione del file per la relazione `id` del codec.
    fn rel(&mut self, id: &str) -> Result<String, GraftError> {
        if let Some(found) = self.rels.get(id) {
            return Ok(found.clone());
        }
        let rel = self
            .n
            .rels
            .iter()
            .find(|rel| rel.id == id)
            .ok_or_else(|| shape(format!("dangling relationship {id}")))?
            .clone();
        let found = if rel.external {
            match self
                .o
                .rels
                .iter()
                .find(|o| o.external && o.kind == rel.kind && o.target == rel.target)
            {
                Some(o) => o.id.clone(),
                None => {
                    let new = self.new_rel_id();
                    self.additions.rels.push(NewRel {
                        id: new.clone(),
                        kind: rel.kind.clone(),
                        target: rel.target.clone(),
                        external: true,
                    });
                    new
                }
            }
        } else {
            self.internal(&rel)?
        };
        self.rels.insert(id.to_string(), found.clone());
        Ok(found)
    }

    fn internal(&mut self, rel: &crate::inventory::Relationship) -> Result<String, GraftError> {
        let path = resolve(&self.n.part, &rel.target);
        let bytes = self
            .n
            .zip
            .parts
            .get(&path)
            .ok_or_else(|| shape(format!("missing part {path}")))?;
        let content_type = self.n.types.of(&path);
        if let Some(kind) = class_of(&content_type).as_deref().and_then(Kind::of_class) {
            // Un'intestazione o un piè di pagina: per identità.
            return self.header_rel(kind, &path, &rel.kind);
        }
        if let Some(class) = class_of(&content_type) {
            // Una parte che il codec riscrive (note, commenti): quella del
            // file della stessa specie, se è una sola.
            let same: Vec<&crate::inventory::Relationship> = self
                .o
                .rels
                .iter()
                .filter(|o| {
                    !o.external
                        && o.kind == rel.kind
                        && class_of(&self.o.types.of(&resolve(&self.o.part, &o.target))).as_deref()
                            == Some(class.as_str())
                })
                .collect();
            return match same.as_slice() {
                [one] => Ok(one.id.clone()),
                _ => Err(shape(format!("relationship to the {class} part"))),
            };
        }
        let digest = sha256(bytes);
        // Le parti di un inchiostro sono soltanto sue: riprese da un'altra
        // relazione coi byte uguali, l'immagine di ripiego avrebbe il nome di
        // un'altra immagine, o di un inchiostro tolto. Si riprende soltanto
        // la parte col suo stesso nome.
        let own = path.starts_with("word/ink/");
        for o in &self.o.rels {
            if o.external || o.kind != rel.kind {
                continue;
            }
            let o_path = resolve(&self.o.part, &o.target);
            if own && o_path != path {
                continue;
            }
            if self
                .o
                .zip
                .parts
                .get(&o_path)
                .is_some_and(|o_bytes| sha256(o_bytes) == digest)
            {
                return Ok(o.id.clone());
            }
        }
        if let Some(added) = self.additions.parts.iter().position(|(name, added)| {
            (!own || name.eq_ignore_ascii_case(&path)) && sha256(added) == digest
        }) {
            let name = self.additions.parts[added].0.clone();
            if let Some(found) = self.additions.rels.iter().find(|r| {
                r.kind == rel.kind && resolve(&self.o.part, &r.target) == name.to_ascii_lowercase()
            }) {
                return Ok(found.id.clone());
            }
        }
        // Una parte nuova: soltanto se non ha relazioni sue.
        if !read_rels(&self.n.zip, &path, &crate::inventory::LIMITS)
            .map_err(|e| shape(e.to_string()))?
            .is_empty()
        {
            return Err(shape(format!("new part {path} with relationships")));
        }
        let name = self.new_name(&path, bytes)?;
        self.content_type(&name, &content_type);
        let id = self.new_rel_id();
        self.additions.rels.push(NewRel {
            id: id.clone(),
            kind: rel.kind.clone(),
            target: relative(&self.o.part, &name),
            external: false,
        });
        self.additions.parts.push((name, bytes.clone()));
        Ok(id)
    }

    /// Il nome di una parte nuova, dalla parte `path` del codec: il suo, se
    /// il file non l'ha già, altrimenti uno dall'impronta dei byte.
    pub(super) fn new_name(&self, path: &str, bytes: &[u8]) -> Result<String, GraftError> {
        let digest = sha256(bytes);
        let original = self
            .n
            .zip
            .names
            .iter()
            .find(|name| name.trim_start_matches('/').eq_ignore_ascii_case(path))
            .cloned()
            .unwrap_or_else(|| path.to_string());
        let original = original.trim_start_matches('/').to_string();
        let taken = |name: &str, remap: &Remap<'_>| {
            let key = name.to_ascii_lowercase();
            remap.o.zip.parts.contains_key(&key)
                || remap
                    .additions
                    .parts
                    .iter()
                    .any(|(n, _)| n.to_ascii_lowercase() == key)
        };
        let name = if taken(&original, self) {
            let (dir, file) = original.rsplit_once('/').unwrap_or(("", original.as_str()));
            let ext = file.rsplit_once('.').map(|(_, e)| e).unwrap_or("bin");
            let base = format!("fub-{}.{ext}", &digest[..16]);
            match dir.is_empty() {
                true => base,
                false => format!("{dir}/{base}"),
            }
        } else {
            original
        };
        if taken(&name, self) {
            return Err(shape(format!("part name {name} taken")));
        }
        Ok(name)
    }

    /// Il tipo di contenuto di una parte nuova: dall'estensione, se il file
    /// la dà già così, altrimenti una voce nuova.
    pub(super) fn content_type(&mut self, name: &str, content_type: &str) {
        let content_type = content_type.to_string();
        let key = name.to_ascii_lowercase();
        let ext = key
            .rsplit_once('.')
            .map(|(_, e)| e.to_string())
            .unwrap_or_default();
        match self.o.types.defaults.get(&ext) {
            Some(ct) if *ct == content_type => {}
            Some(_) => self
                .additions
                .overrides
                .push((format!("/{name}"), content_type.clone())),
            None if self.additions.defaults.iter().any(|(e, _)| *e == ext) => {
                if !self
                    .additions
                    .defaults
                    .iter()
                    .any(|(e, ct)| *e == ext && *ct == content_type)
                {
                    self.additions
                        .overrides
                        .push((format!("/{name}"), content_type.clone()));
                }
            }
            None if !ext.is_empty() => self.additions.defaults.push((ext, content_type.clone())),
            None => self
                .additions
                .overrides
                .push((format!("/{name}"), content_type.clone())),
        }
    }

    /// Riscrive un'unità del codec con i riferimenti del file.
    pub(super) fn unit(
        &mut self,
        bytes: &[u8],
        scope: &Declarations,
    ) -> Result<Vec<u8>, GraftError> {
        let mut reader = Reader::from_reader(bytes);
        let mut writer = Writer::new(Vec::with_capacity(bytes.len()));
        // Le dichiarazioni in vigore: la radice del codec, poi quelle degli
        // elementi aperti.
        let mut scopes: Vec<Declarations> = vec![scope.clone()];
        loop {
            let event = reader.read_event().map_err(xml)?;
            match event {
                Event::Start(start) => {
                    let (start, local) = self.element(start, &scopes)?;
                    scopes.push(local);
                    writer.write_event(Event::Start(start)).map_err(xml)?;
                }
                Event::Empty(start) => {
                    let (start, _) = self.element(start, &scopes)?;
                    writer.write_event(Event::Empty(start)).map_err(xml)?;
                }
                Event::End(end) => {
                    scopes.pop();
                    writer.write_event(Event::End(end)).map_err(xml)?;
                }
                Event::Eof => break,
                other => writer.write_event(other).map_err(xml)?,
            }
        }
        Ok(writer.into_inner())
    }

    fn element<'b>(
        &mut self,
        start: BytesStart<'b>,
        scopes: &[Declarations],
    ) -> Result<(BytesStart<'b>, Declarations), GraftError> {
        // Le dichiarazioni di questo elemento valgono già per lui.
        let local = declarations_of(&start)?;
        let (prefix, element) = split_name(start.name().as_ref());
        let element_ns = lookup(&prefix, &local, scopes).unwrap_or_default();
        if element_ns == NS_W && matches!(element.as_str(), "footnote" | "endnote") {
            self.note_type = None;
            for attr in start.attributes() {
                let attr = attr.map_err(xml)?;
                let (attr_prefix, attr_local) = split_name(attr.key.as_ref());
                let attr_ns = lookup(&attr_prefix, &local, scopes);
                if attr_local == "type" && attr_ns.as_deref() == Some(NS_W) {
                    let ty = String::from_utf8_lossy(&attr.value).into_owned();
                    self.note_type = (ty != "normal").then_some(ty);
                }
            }
        }
        let mut out = BytesStart::new(String::from_utf8_lossy(start.name().as_ref()).into_owned());
        let mut changed = false;
        let mut attrs = Vec::new();
        for attr in start.attributes() {
            let attr = attr.map_err(xml)?;
            let key = attr.key.as_ref().to_vec();
            let (attr_prefix, attr_local) = split_name(&key);
            let attr_ns = match attr_prefix.as_str() {
                "" => String::new(),
                "xmlns" => "xmlns".into(),
                p => lookup(p, &local, scopes).unwrap_or_default(),
            };
            let value = attr
                .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                .map_err(xml)?
                .into_owned();
            let replaced = self.attribute(&element_ns, &element, &attr_ns, &attr_local, &value)?;
            match replaced {
                Some(new) => {
                    changed = true;
                    attrs.push((key, Some(new)));
                }
                None => attrs.push((key, None)),
            }
        }
        if !changed {
            return Ok((start, local));
        }
        for (attr, (key, new)) in start.attributes().zip(attrs) {
            let attr = attr.map_err(xml)?;
            match new {
                Some(value) => {
                    let key = String::from_utf8_lossy(&key).into_owned();
                    out.push_attribute((key.as_str(), value.as_str()));
                }
                None => out.push_attribute(attr),
            }
        }
        Ok((out, local))
    }

    /// Il numero nel file dell'oggetto che il codec ha scritto con `value`,
    /// per identità ([`Identity`]). Un oggetto che il file non ha prende un
    /// numero nuovo se `fresh`, altrimenti l'innesto non si fa.
    fn identical(
        &mut self,
        family: &'static str,
        value: &str,
        fresh: bool,
    ) -> Result<String, GraftError> {
        if self.n_identity.ambiguous.contains(family) || self.o_identity.ambiguous.contains(family)
        {
            return Err(shape(format!("ambiguous {family} identity")));
        }
        let found = self
            .n_identity
            .model
            .get(&(family, value.to_string()))
            .and_then(|id| self.o_identity.file.get(&(family, *id)))
            .cloned();
        match found {
            Some(number) => Ok(number),
            None if fresh => Ok(self.fresh_id(family, value)),
            None => Err(shape(format!("{family} {value} not in the file"))),
        }
    }

    /// Se un oggetto che il file non ha può prendere un numero nuovo: un
    /// permesso sempre, una nota o un commento soltanto se l'innesto
    /// sostituisce la loro storia, che allora lo definisce.
    fn fresh_allowed(&self, family: &str) -> bool {
        match family {
            "perm" => true,
            "footnote" => self.replacing("footnotes"),
            "endnote" => self.replacing("endnotes"),
            "comment" => self.replacing("comments"),
            _ => false,
        }
    }

    /// Un `w14:paraId` unico nel documento innestato: quello del codec, se
    /// nessun altro paragrafo lo ha già.
    fn para_id(&mut self, value: &str) -> Result<Option<String>, GraftError> {
        if self.para_ids.insert(value.to_ascii_uppercase()) {
            return Ok(None);
        }
        loop {
            self.next_para += 1;
            // Il valore deve stare sotto 0x80000000.
            if self.next_para >= 0x8000_0000 {
                return Err(shape("no paragraph id left"));
            }
            let candidate = format!("{:08X}", self.next_para);
            if self.para_ids.insert(candidate.clone()) {
                return Ok(Some(candidate));
            }
        }
    }

    /// Il valore nuovo di un attributo, se cambia.
    fn attribute(
        &mut self,
        element_ns: &str,
        element: &str,
        ns: &str,
        name: &str,
        value: &str,
    ) -> Result<Option<String>, GraftError> {
        let story = matches!(self.mode, Mode::Story { .. });
        if ns == NS_RELATIONSHIPS {
            // Una storia porta le sue relazioni, quelle del codec.
            return match story {
                true => Ok(None),
                false => self.rel(value).map(Some),
            };
        }
        if ns == NS_W14 && name == "paraId" {
            if self.mode == (Mode::Story { fixed_para: true }) {
                return match self.para_ids.insert(value.to_ascii_uppercase()) {
                    true => Ok(None),
                    false => Err(shape(format!("comment paragraph id {value} taken"))),
                };
            }
            return self.para_id(value);
        }
        if element_ns == NS_WP && element == "docPr" && ns.is_empty() && name == "id" {
            self.next_drawing += 1;
            return Ok(Some(self.next_drawing.to_string()));
        }
        if element_ns != NS_W || ns != NS_W || name != "id" {
            return Ok(None);
        }
        let new = match element {
            "bookmarkStart" | "bookmarkEnd" => self.bookmark(value),
            "commentReference" => {
                let family = Ref::CommentEnd.family();
                self.identical(family, value, self.fresh_allowed(family))?
            }
            // La nota o il commento stessi, nella parte della loro storia: un
            // separatore col numero del file per tipo, perché le impostazioni
            // lo nominano.
            "footnote" | "endnote" | "comment" if story => {
                let family = match element {
                    "footnote" => "footnote",
                    "endnote" => "endnote",
                    _ => "comment",
                };
                match self.note_type.as_deref() {
                    Some(ty) if family != "comment" => self
                        .separators
                        .get(ty)
                        .cloned()
                        .unwrap_or_else(|| value.to_string()),
                    _ => self.identical(family, value, self.fresh_allowed(family))?,
                }
            }
            "moveFromRangeStart" | "moveFromRangeEnd" => self.fresh_id("moveFrom", value),
            "moveToRangeStart" | "moveToRangeEnd" => self.fresh_id("moveTo", value),
            local if REVISIONS.contains(&local) => self.fresh_id("revision", value),
            local => match Ref::of_element(local) {
                Some(kind) => {
                    let family = kind.family();
                    self.identical(family, value, self.fresh_allowed(family))?
                }
                // Un altro `w:id` (la disposizione asiatica, per esempio)
                // raggruppa e non deve essere unico: resta del codec.
                None => return Ok(None),
            },
        };
        Ok((new != value).then_some(new))
    }
}
