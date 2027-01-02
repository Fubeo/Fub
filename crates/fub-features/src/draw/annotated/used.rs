//! Ciò che una pagina usa, e solo quello.
//!
//! Le risorse di una pagina sono spesso di tutto il documento: ereditate
//! dall'albero delle pagine o condivise per riferimento. Nel PDF redatto una
//! pagina porta soltanto quelle che il suo contenuto nomina, e così ogni
//! modulo, motivo, carattere Type3 e maschera che disegna, fino in fondo.
//!
//! Si lavora in due tempi. [`Used::read`] legge il contenuto di una pagina e
//! segna i nomi; se qualcosa non si legge con certezza è un errore e non segna
//! niente, e chi la chiama fa della pagina un'immagine. [`Used::write`] e
//! [`Used::finish`] copiano gli oggetti con una tabella che dice, per ogni
//! tipo di oggetto, le chiavi che servono a disegnarlo: ogni altra chiave
//! (metadati, dati di un'applicazione, file associati, struttura) resta fuori
//! con tutto ciò che raggiunge.
//!
//! Un contenuto senza `/Resources` usa quelle di chi lo disegna, come in
//! pdf.js; nella copia le ha scritte, così ogni lettore le legge uguali.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::rc::Rc;

use lopdf::{Dictionary, Document, Object, ObjectId, Stream};

use super::content::{decoded, Token, Tokens};
use complete::{complete, Looked};

mod complete;

/// Quanti operandi può avere un operatore: i più lunghi della norma ne hanno
/// 33.
const OPERANDS: usize = 1024;

/// Quanti stati grafici possono restare aperti (`q` senza `Q`).
const STATES: usize = 10_000;

/// Quanti byte di contenuti si decomprimono e leggono in un export. Un
/// contenuto condiviso da più pagine conta una volta.
const READ_MAX: usize = 1024 * 1024 * 1024;

/// Quanti nomi si segnano in un export, contati per ogni pagina o modulo.
const NAMES_MAX: usize = 2_000_000;

/// Quanti byte si possono scrivere più di una volta. Capita a ciò che non ha
/// risorse sue: nella copia le ha scritte, e chi lo disegna con risorse
/// diverse ne vuole una copia sua.
const REPEATED_MAX: usize = 64 * 1024 * 1024;

/// Un nome o una stringa più lunghi, dietro un riferimento, restano dietro un
/// riferimento.
const INLINE: usize = 32;

/// Il posto in memoria di un oggetto del documento originale, che non cambia
/// finché dura la copia: riconosce anche un oggetto scritto sul posto.
type Place = usize;

fn place<T>(value: &T) -> Place {
    std::ptr::from_ref(value) as Place
}

/// Le risorse in vigore per un contenuto.
type Scope<'a> = Option<&'a Dictionary>;

fn scope_place(scope: Scope<'_>) -> Place {
    scope.map_or(0, place)
}

/// Una categoria delle risorse, nell'ordine in cui si scrivono.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Category {
    ColorSpace,
    ExtGState,
    Font,
    Pattern,
    Properties,
    Shading,
    XObject,
}

impl Category {
    const fn key(self) -> &'static [u8] {
        match self {
            Category::ColorSpace => b"ColorSpace",
            Category::ExtGState => b"ExtGState",
            Category::Font => b"Font",
            Category::Pattern => b"Pattern",
            Category::Properties => b"Properties",
            Category::Shading => b"Shading",
            Category::XObject => b"XObject",
        }
    }
}

/// Gli spazi di colore che sostituiscono quelli del dispositivo: valgono per
/// ogni colore senza che il contenuto li nomini.
const DEFAULT_SPACES: [&[u8]; 3] = [b"DefaultGray", b"DefaultRGB", b"DefaultCMYK"];

/// Gli spazi di colore che non si cercano fra le risorse.
const DEVICE_SPACES: [&[u8]; 9] = [
    b"DeviceGray",
    b"DeviceRGB",
    b"DeviceCMYK",
    b"Pattern",
    b"Indexed",
    b"G",
    b"RGB",
    b"CMYK",
    b"I",
];

/// Che cosa è un oggetto da copiare: decide le sue chiavi.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub(super) enum Kind {
    /// Numeri, nomi, stringhe e i loro array, scritti sul posto.
    Plain,
    /// Un flusso di dati: un contenuto, un carattere, una tabella.
    Data,
    /// I parametri di un filtro.
    Filter,
    Image,
    Form,
    Group,
    Pattern,
    State,
    SoftMask,
    Font,
    Descriptor,
    /// La codifica di un carattere.
    Encoding,
    /// Uno spazio di colore, una sfumatura o una funzione.
    Color,
    /// Un dizionario da nomi a spazi di colore.
    Colors,
    /// Un livello, o una regola su più livelli.
    Layer,
    Usage,
    /// Le proprietà di un pezzo di contenuto marcato.
    Marks,
}

/// Le chiavi dei valori semplici di `kind`.
fn plain_keys(kind: Kind) -> &'static [&'static str] {
    match kind {
        Kind::Plain | Kind::Colors => &[],
        Kind::Data => &["Type", "Subtype", "Length1", "Length2", "Length3"],
        Kind::Filter => &[
            "Predictor",
            "Colors",
            "BitsPerComponent",
            "Columns",
            "EarlyChange",
            "K",
            "EndOfLine",
            "EncodedByteAlign",
            "Rows",
            "EndOfBlock",
            "BlackIs1",
            "DamagedRowsBeforeError",
            "ColorTransform",
        ],
        Kind::Image => &[
            "Type",
            "Subtype",
            "Width",
            "Height",
            "BitsPerComponent",
            "Intent",
            "ImageMask",
            "Decode",
            "Interpolate",
            "SMaskInData",
            "Matte",
        ],
        Kind::Form => &["FormType", "BBox", "Matrix"],
        Kind::Group => &["Type", "S", "I", "K"],
        Kind::Pattern => &[
            "Type",
            "PatternType",
            "PaintType",
            "TilingType",
            "BBox",
            "XStep",
            "YStep",
            "Matrix",
        ],
        // Il retino di stampa (`/HT`) non si vede a schermo e resta fuori.
        Kind::State => &[
            "Type", "LW", "LC", "LJ", "ML", "D", "RI", "OP", "op", "OPM", "FL", "SM", "SA", "BM",
            "CA", "ca", "AIS", "TK",
        ],
        Kind::SoftMask => &["Type", "S", "BC"],
        Kind::Font => &[
            "Type",
            "Subtype",
            "BaseFont",
            "Name",
            "FirstChar",
            "LastChar",
            "Widths",
            "FontBBox",
            "FontMatrix",
            "DW",
            "W",
            "DW2",
            "W2",
        ],
        Kind::Descriptor => &[
            "Type",
            "FontName",
            "FontFamily",
            "FontStretch",
            "FontWeight",
            "Flags",
            "FontBBox",
            "ItalicAngle",
            "Ascent",
            "Descent",
            "Leading",
            "CapHeight",
            "XHeight",
            "StemV",
            "StemH",
            "AvgWidth",
            "MaxWidth",
            "MissingWidth",
            "CharSet",
        ],
        Kind::Encoding => &[
            "Type",
            "BaseEncoding",
            "Differences",
            "CMapName",
            "WMode",
            "Registry",
            "Ordering",
            "Supplement",
        ],
        Kind::Color => &[
            "FunctionType",
            "Domain",
            "Range",
            "Size",
            "BitsPerSample",
            "Order",
            "Encode",
            "Decode",
            "C0",
            "C1",
            "N",
            "Bounds",
            "WhitePoint",
            "BlackPoint",
            "Gamma",
            "Matrix",
            "Subtype",
            "Components",
            "ShadingType",
            "Background",
            "BBox",
            "AntiAlias",
            "Coords",
            "Extend",
            "BitsPerCoordinate",
            "BitsPerComponent",
            "BitsPerFlag",
            "VerticesPerRow",
        ],
        Kind::Layer => &["Type", "Name", "Intent", "P"],
        Kind::Usage => &[
            "ViewState",
            "PrintState",
            "ExportState",
            "Subtype",
            "min",
            "max",
        ],
        Kind::Marks => &["MCID", "ActualText", "Alt", "E", "Lang"],
    }
}

/// Le chiavi di `kind` che portano ad altri oggetti, con il loro tipo.
fn object_keys(kind: Kind) -> &'static [(&'static str, Kind)] {
    match kind {
        Kind::Filter => &[("JBIG2Globals", Kind::Data)],
        Kind::Image => &[
            ("ColorSpace", Kind::Color),
            ("Mask", Kind::Image),
            ("SMask", Kind::Image),
            ("OC", Kind::Layer),
        ],
        Kind::Form => &[("Group", Kind::Group), ("OC", Kind::Layer)],
        Kind::Group => &[("CS", Kind::Color)],
        Kind::Pattern => &[("Shading", Kind::Color), ("ExtGState", Kind::State)],
        Kind::State => &[
            ("SMask", Kind::SoftMask),
            ("Font", Kind::Font),
            ("TR", Kind::Color),
            ("TR2", Kind::Color),
            ("BG", Kind::Color),
            ("BG2", Kind::Color),
            ("UCR", Kind::Color),
            ("UCR2", Kind::Color),
        ],
        Kind::SoftMask => &[("G", Kind::Form), ("TR", Kind::Color)],
        Kind::Font => &[
            ("FontDescriptor", Kind::Descriptor),
            ("DescendantFonts", Kind::Font),
            ("Encoding", Kind::Encoding),
            ("ToUnicode", Kind::Encoding),
            ("CIDSystemInfo", Kind::Encoding),
            ("CIDToGIDMap", Kind::Data),
        ],
        Kind::Descriptor => &[
            ("FontFile", Kind::Data),
            ("FontFile2", Kind::Data),
            ("FontFile3", Kind::Data),
            ("CIDSet", Kind::Data),
        ],
        Kind::Encoding => &[
            ("CIDSystemInfo", Kind::Encoding),
            ("UseCMap", Kind::Encoding),
        ],
        Kind::Color => &[
            ("Alternate", Kind::Color),
            ("ColorSpace", Kind::Color),
            ("Function", Kind::Color),
            ("Functions", Kind::Color),
            ("Process", Kind::Color),
            ("Colorants", Kind::Colors),
        ],
        Kind::Layer => &[
            ("OCGs", Kind::Layer),
            ("VE", Kind::Layer),
            ("Usage", Kind::Usage),
        ],
        Kind::Usage => &[
            ("View", Kind::Usage),
            ("Print", Kind::Usage),
            ("Export", Kind::Usage),
            ("Zoom", Kind::Usage),
        ],
        Kind::Plain | Kind::Data | Kind::Colors | Kind::Marks => &[],
    }
}

/// Le risorse che un contenuto nomina.
type Names = BTreeSet<(Category, Vec<u8>)>;

/// Un contenuto, o un carattere Type3, con le risorse in vigore.
type Owner = (Place, Place);

/// I nomi dei glifi per codice, di un carattere Type3.
type Codes = Rc<Vec<Option<Vec<u8>>>>;

/// Il carattere in vigore mentre un contenuto si legge.
#[derive(Clone, Copy)]
enum Typeface<'a> {
    /// Nessuno: il testo non si disegna.
    None,
    /// Quello di chi disegna il contenuto, che la norma non dice.
    Unknown,
    /// Un carattere che non disegna con le risorse.
    Simple,
    Type3(&'a Dictionary, Scope<'a>),
}

/// Ciò che distingue un carattere in vigore da un altro.
type TypefaceKey = (u8, Owner);

impl Typeface<'_> {
    fn key(&self) -> TypefaceKey {
        match self {
            Typeface::None => (0, (0, 0)),
            Typeface::Unknown => (1, (0, 0)),
            Typeface::Simple => (2, (0, 0)),
            Typeface::Type3(font, scope) => (3, (place(*font), scope_place(*scope))),
        }
    }
}

/// Un contenuto da leggere.
#[derive(Clone)]
struct Content<'a> {
    streams: Vec<&'a Stream>,
    owner: Owner,
    scope: Scope<'a>,
    typeface: Typeface<'a>,
}

/// Ciò da cui dipende quello che si trova in un contenuto: i flussi, le
/// risorse e il carattere in vigore.
type ContentKey = (Vec<Place>, Place, TypefaceKey);

impl Content<'_> {
    fn key(&self) -> ContentKey {
        (
            self.streams.iter().map(|stream| place(*stream)).collect(),
            scope_place(self.scope),
            self.typeface.key(),
        )
    }
}

/// Che cosa si trova in un contenuto: non dipende da chi lo disegna, e vale
/// per ogni pagina che ha lo stesso.
#[derive(Default)]
struct Findings<'a> {
    names: Names,
    /// I glifi che disegna, per carattere Type3.
    glyphs: BTreeMap<Owner, BTreeSet<Vec<u8>>>,
    /// I contenuti che disegna, ognuno una volta.
    contents: Vec<Content<'a>>,
    /// Ciò che si copia una volta per ogni risorse in vigore, moduli a parte.
    scoped: BTreeMap<Owner, &'a Dictionary>,
}

/// Un oggetto da copiare al numero `new`.
struct Task<'a> {
    new: ObjectId,
    object: &'a Object,
    kind: Kind,
    scope: Scope<'a>,
}

/// Che cosa usano le pagine lette, e gli oggetti copiati finora.
pub(super) struct Used<'a> {
    doc: &'a Document,
    marks: Marks,
    /// Ciò che si è trovato in ogni contenuto letto, o perché non si legge.
    findings: HashMap<ContentKey, Result<Rc<Findings<'a>>, String>>,
    codes: HashMap<Place, Result<Codes, String>>,
    looked: Looked,
    /// I byte decompressi, i nomi segnati e i byte ripetuti finora.
    read: usize,
    named: usize,
    repeated: usize,
    written: HashMap<(Place, Kind, Place), ObjectId>,
    queue: VecDeque<Task<'a>>,
    /// I livelli e le regole su di loro copiati, dal vecchio al nuovo.
    layers: BTreeMap<ObjectId, ObjectId>,
}

/// Ciò che è segnato: di una pagina, finché la si legge, o di tutte.
#[derive(Default)]
struct Marks {
    names: HashMap<Owner, Names>,
    /// I glifi disegnati di ogni carattere Type3.
    glyphs: HashMap<Owner, BTreeSet<Vec<u8>>>,
    /// I contenuti già letti per chi li ha.
    seen: HashSet<(Owner, ContentKey)>,
    /// Con quali risorse si copia ciò che non ne ha di sue.
    scopes: HashMap<Place, BTreeSet<Place>>,
}

/// La lettura di un contenuto.
struct Reader<'a, 'u> {
    doc: &'a Document,
    scope: Scope<'a>,
    codes: &'u mut HashMap<Place, Result<Codes, String>>,
    looked: &'u mut Looked,
    found: Findings<'a>,
    pushed: HashSet<(Place, Owner, TypefaceKey)>,
}

fn resolved<'a>(doc: &'a Document, value: &'a Object) -> Option<&'a Object> {
    doc.dereference(value).ok().map(|(_, value)| value)
}

fn entry<'a>(doc: &'a Document, dict: &'a Dictionary, key: &[u8]) -> Option<&'a Object> {
    resolved(doc, dict.get(key).ok()?).filter(|value| !matches!(value, Object::Null))
}

fn name_of<'a>(doc: &'a Document, dict: &'a Dictionary, key: &[u8]) -> Option<&'a [u8]> {
    entry(doc, dict, key)?.as_name().ok()
}

fn dictionary(object: &Object) -> Option<&Dictionary> {
    match object {
        Object::Dictionary(dict) => Some(dict),
        Object::Stream(stream) => Some(&stream.dict),
        _ => None,
    }
}

/// Il valore `name` di una categoria delle risorse, com'è scritto.
fn resource<'a>(
    doc: &'a Document,
    scope: Scope<'a>,
    category: Category,
    name: &[u8],
) -> Option<&'a Object> {
    let value = entry(doc, scope?, category.key())?
        .as_dict()
        .ok()?
        .get(name)
        .ok()?;
    resolved(doc, value).map(|_| value)
}

/// Quanto pesa la copia di `object`, senza ciò che raggiunge per riferimento.
fn weight(object: &Object) -> usize {
    let dict = |dict: &Dictionary| -> usize {
        dict.iter()
            .map(|(key, value)| key.len() + weight(value))
            .sum()
    };
    16 + match object {
        Object::Array(items) => items.iter().map(weight).sum(),
        Object::Dictionary(value) => dict(value),
        Object::Stream(stream) => dict(&stream.dict) + stream.content.len(),
        Object::String(bytes, _) | Object::Name(bytes) => bytes.len(),
        _ => 0,
    }
}

/// Se ogni valore di `keys` che `dict` ha c'è davvero nel documento.
fn whole(doc: &Document, dict: &Dictionary, keys: &[&[u8]]) -> bool {
    keys.iter().all(|key| {
        dict.get(key).map_or(true, |value| {
            resolved(doc, value).is_some_and(|value| loaded(doc, value))
        })
    })
}

/// Falso per un flusso che `lopdf` ha trovato vuoto perché non sapeva quanto è
/// lungo: un altro lettore può trovarne la fine, e mostrare ciò che contiene.
pub(super) fn loaded(doc: &Document, object: &Object) -> bool {
    let Object::Stream(stream) = object else {
        return true;
    };
    stream.start_position.is_none()
        || !stream.content.is_empty()
        || entry(doc, &stream.dict, b"Length")
            .is_some_and(|length| length.as_float().is_ok_and(|length| length == 0.0))
}

/// Che cosa è la risorsa `value` di una categoria.
fn kind_of(doc: &Document, category: Category, value: &Object) -> Kind {
    let role = |key| name_of(doc, resolved(doc, value).and_then(dictionary)?, key);
    match category {
        Category::ColorSpace | Category::Shading => Kind::Color,
        Category::ExtGState => Kind::State,
        Category::Font => Kind::Font,
        Category::Pattern => Kind::Pattern,
        Category::Properties if matches!(role(b"Type"), Some(b"OCG" | b"OCMD")) => Kind::Layer,
        Category::Properties => Kind::Marks,
        Category::XObject if role(b"Subtype") == Some(b"Image") => Kind::Image,
        Category::XObject => Kind::Form,
    }
}

fn has_resources(doc: &Document, dict: &Dictionary) -> bool {
    entry(doc, dict, b"Resources").is_some_and(|value| value.as_dict().is_ok())
}

/// Il modulo `object` da leggere, con le risorse `outer` di chi lo disegna.
fn form<'a>(
    doc: &'a Document,
    object: &'a Object,
    outer: Scope<'a>,
    typeface: Typeface<'a>,
) -> Result<Content<'a>, String> {
    let Object::Stream(stream) = object else {
        return Err("one of its forms is not a stream".to_string());
    };
    if !loaded(doc, object) {
        return Err("one of its forms has no length".to_string());
    }
    let scope = scope_of(doc, &stream.dict, outer);
    Ok(Content {
        streams: vec![stream],
        owner: (place(&stream.dict), scope_place(scope)),
        scope,
        typeface,
    })
}

/// Le risorse di un contenuto: le sue, o quelle di chi lo disegna.
fn scope_of<'a>(doc: &'a Document, dict: &'a Dictionary, outer: Scope<'a>) -> Scope<'a> {
    entry(doc, dict, b"Resources")
        .and_then(|value| value.as_dict().ok())
        .or(outer)
}

fn is_type3(doc: &Document, dict: &Dictionary) -> bool {
    name_of(doc, dict, b"Subtype") == Some(b"Type3".as_slice())
}

impl<'a> Used<'a> {
    pub(super) fn new(doc: &'a Document) -> Used<'a> {
        Used {
            doc,
            marks: Marks::default(),
            findings: HashMap::new(),
            codes: HashMap::new(),
            looked: Looked::new(),
            read: 0,
            named: 0,
            repeated: 0,
            written: HashMap::new(),
            queue: VecDeque::new(),
            layers: BTreeMap::new(),
        }
    }

    /// Legge ciò che la pagina `page` disegna, con gli aspetti `appearances`
    /// delle sue annotazioni, e segna le risorse che usa. Un errore dice che
    /// cosa non si legge, e della pagina non resta segnato niente.
    pub(super) fn read(&mut self, page: ObjectId, appearances: &[ObjectId]) -> Result<(), String> {
        let scope = self.scope(page);
        let mut marks = Marks::default();
        if let Ok(group) = self.doc.get_dictionary(page).and_then(|d| d.get(b"Group")) {
            complete(self.doc, group, Kind::Group, &mut self.looked)?;
        }
        let mut todo = vec![Content {
            streams: self.contents(page)?.into_iter().map(|(_, s)| s).collect(),
            owner: self.page_owner(page),
            scope,
            typeface: Typeface::None,
        }];
        for appearance in appearances {
            if let Ok(object) = self.doc.get_object(*appearance) {
                todo.push(form(self.doc, object, scope, Typeface::None)?);
                complete(self.doc, object, Kind::Form, &mut self.looked)?;
            }
        }
        while let Some(content) = todo.pop() {
            let owner = content.owner;
            let seen = (owner, content.key());
            if self.marks.seen.contains(&seen) || marks.seen.contains(&seen) {
                continue;
            }
            let found = self.findings(&content, &seen.1)?;
            marks.seen.insert(seen);
            let glyphs: usize = found.glyphs.values().map(BTreeSet::len).sum();
            self.named += found.names.len() + glyphs + found.contents.len();
            if self.named > NAMES_MAX {
                return Err("the document uses too many resources".to_string());
            }
            let names = marks.names.entry(owner).or_default();
            names.extend(found.names.iter().cloned());
            if let [stream] = content.streams.as_slice() {
                if place(&stream.dict) == owner.0
                    && !has_resources(self.doc, &stream.dict)
                    && !(names.is_empty() && self.neutral(content.scope))
                {
                    let weigh = || stream.content.len() + stream.dict.len() * 64;
                    self.repeat(&mut marks, owner, weigh)?;
                }
            }
            for (owner, dict) in &found.scoped {
                let weigh = || dict.iter().map(|(_, value)| weight(value)).sum();
                self.repeat(&mut marks, *owner, weigh)?;
            }
            for (owner, glyphs) in &found.glyphs {
                let drawn = marks.glyphs.entry(*owner).or_default();
                drawn.extend(glyphs.iter().cloned());
            }
            todo.extend(found.contents.iter().cloned());
        }
        for (owner, names) in marks.names {
            self.marks.names.entry(owner).or_default().extend(names);
        }
        for (owner, glyphs) in marks.glyphs {
            self.marks.glyphs.entry(owner).or_default().extend(glyphs);
        }
        for (place, scopes) in marks.scopes {
            self.marks.scopes.entry(place).or_default().extend(scopes);
        }
        self.marks.seen.extend(marks.seen);
        Ok(())
    }

    /// Che cosa si trova in `content`, letto una volta sola.
    fn findings(
        &mut self,
        content: &Content<'a>,
        key: &ContentKey,
    ) -> Result<Rc<Findings<'a>>, String> {
        if let Some(found) = self.findings.get(key) {
            return found.clone();
        }
        // Anche un contenuto vuoto costa.
        self.read += 1024;
        if self.read > READ_MAX {
            return Err("the document has too much content".to_string());
        }
        let mut reader = Reader {
            doc: self.doc,
            scope: content.scope,
            codes: &mut self.codes,
            looked: &mut self.looked,
            found: Findings::default(),
            pushed: HashSet::new(),
        };
        let found = reader
            .content(content, &mut self.read)
            .map(|()| Rc::new(reader.found));
        self.findings.insert(key.clone(), found.clone());
        found
    }

    /// Conta la copia di ciò che sta in `owner`, se con altre risorse c'è già.
    fn repeat(
        &mut self,
        marks: &mut Marks,
        (place, scope): Owner,
        weigh: impl FnOnce() -> usize,
    ) -> Result<(), String> {
        let before = self.marks.scopes.get(&place);
        if before.is_some_and(|scopes| scopes.contains(&scope)) {
            return Ok(());
        }
        let scopes = marks.scopes.entry(place).or_default();
        let first = before.is_none() && scopes.is_empty();
        if scopes.insert(scope) && !first {
            self.repeated = self.repeated.saturating_add(weigh());
            if self.repeated > REPEATED_MAX {
                return Err("its objects would be copied too many times".to_string());
            }
        }
        Ok(())
    }

    /// Se `scope` non cambia ciò che un contenuto disegna senza nominarlo.
    fn neutral(&self, scope: Scope<'a>) -> bool {
        DEFAULT_SPACES
            .iter()
            .all(|name| resource(self.doc, scope, Category::ColorSpace, name).is_none())
    }

    /// Le risorse in vigore sulla pagina.
    fn scope(&self, page: ObjectId) -> Scope<'a> {
        super::geometry::inherited(self.doc, page, b"Resources")
            .and_then(|value| resolved(self.doc, value))
            .and_then(|value| value.as_dict().ok())
    }

    /// I flussi del contenuto della pagina, in ordine. Se la pagina ne elenca
    /// uno che non si trova è un errore: mancherebbe qualcosa.
    fn contents(&self, page: ObjectId) -> Result<Vec<(ObjectId, &'a Stream)>, String> {
        let doc = self.doc;
        let missing = || "a part of its content is missing".to_string();
        let dict = doc.get_dictionary(page).map_err(|_| missing())?;
        let Ok(value) = dict.get(b"Contents") else {
            return Ok(Vec::new());
        };
        let items = match resolved(doc, value).ok_or_else(missing)? {
            Object::Array(items) => items.as_slice(),
            _ => std::slice::from_ref(value),
        };
        let mut streams = Vec::new();
        for item in items {
            match doc.dereference(item).map_err(|_| missing())? {
                (Some(id), object @ Object::Stream(stream)) if loaded(doc, object) => {
                    streams.push((id, stream));
                }
                (_, Object::Stream(_)) => return Err("a part of it has no length".to_string()),
                (_, Object::Null) => {}
                _ => return Err("its content is not a stream".to_string()),
            }
        }
        Ok(streams)
    }

    fn page_owner(&self, page: ObjectId) -> Owner {
        (
            self.doc.get_dictionary(page).map_or(0, place),
            scope_place(self.scope(page)),
        )
    }

    /// Le risorse della pagina `page`: solo quelle segnate da
    /// [`read`](Used::read).
    pub(super) fn resources(&mut self, page: ObjectId, into: &mut Document) -> Dictionary {
        self.named(self.page_owner(page), self.scope(page), into)
    }

    /// I flussi del contenuto della pagina `page`, copiati.
    pub(super) fn streams(&mut self, page: ObjectId, into: &mut Document) -> Vec<Object> {
        let doc = self.doc;
        self.contents(page)
            .unwrap_or_default()
            .into_iter()
            .filter_map(|(id, _)| Some((id, doc.get_object(id).ok()?)))
            .map(|(id, item)| self.object(Some(id), item, Kind::Data, None, into))
            .collect()
    }

    /// L'aspetto `stream` di un'annotazione della pagina `page`, copiato come
    /// modulo.
    pub(super) fn appearance(
        &mut self,
        stream: ObjectId,
        page: ObjectId,
        into: &mut Document,
    ) -> Option<ObjectId> {
        let object = self.doc.get_object(stream).ok()?;
        let scope = self.scope(page);
        self.object(Some(stream), object, Kind::Form, scope, into)
            .as_reference()
            .ok()
    }

    /// I livelli copiati, dal documento originale a quello nuovo.
    pub(super) fn layers(&self) -> &BTreeMap<ObjectId, ObjectId> {
        &self.layers
    }

    /// Il valore `value` come `kind`, con le risorse `scope` in vigore. Gli
    /// oggetti che raggiunge ricevono un numero subito e si copiano con
    /// [`finish`](Used::finish); ciò che non è di quel tipo diventa `null`.
    pub(super) fn write(
        &mut self,
        value: &'a Object,
        kind: Kind,
        scope: Scope<'a>,
        into: &mut Document,
    ) -> Object {
        if kind == Kind::Plain {
            return self.plain(value, into);
        }
        match value {
            Object::Reference(_) => match self.doc.dereference(value) {
                Ok((id, object)) => self.object(id, object, kind, scope, into),
                Err(_) => Object::Null,
            },
            Object::Array(items) => Object::Array(
                items
                    .iter()
                    .map(|item| self.write(item, kind, scope, into))
                    .collect(),
            ),
            // Questi possono contenere sé stessi: stanno sempre da soli.
            Object::Dictionary(_) if matches!(kind, Kind::Font | Kind::Pattern | Kind::State) => {
                self.object(None, value, kind, scope, into)
            }
            Object::Dictionary(dict) => Object::Dictionary(self.keys(dict, kind, scope, into)),
            Object::Stream(_) => self.object(None, value, kind, scope, into),
            other => other.clone(),
        }
    }

    /// Mette in `dict` il valore `value` copiato, se ne resta qualcosa.
    pub(super) fn put(
        &mut self,
        dict: &mut Dictionary,
        key: &[u8],
        value: &'a Object,
        kind: Kind,
        scope: Scope<'a>,
        into: &mut Document,
    ) {
        let value = self.write(value, kind, scope, into);
        if !matches!(value, Object::Null) {
            dict.set(key.to_vec(), value);
        }
    }

    /// Copia tutto ciò che i valori scritti finora hanno raggiunto. Va dopo
    /// l'ultima pagina letta: un carattere Type3 porta i glifi di tutte.
    pub(super) fn finish(&mut self, into: &mut Document) {
        while let Some(task) = self.queue.pop_front() {
            let Task {
                new,
                object,
                kind,
                scope,
            } = task;
            let copied = match object {
                Object::Dictionary(dict) => Object::Dictionary(self.keys(dict, kind, scope, into)),
                Object::Stream(stream) => {
                    let mut dict = self.keys(&stream.dict, kind, scope, into);
                    // I dati in un altro file non si portano.
                    let external = stream.dict.has(b"F");
                    if !external {
                        for (key, kind) in [("Filter", Kind::Plain), ("DecodeParms", Kind::Filter)]
                        {
                            if let Ok(value) = stream.dict.get(key.as_bytes()) {
                                self.put(&mut dict, key.as_bytes(), value, kind, None, into);
                            }
                        }
                    }
                    let content = if external {
                        Vec::new()
                    } else {
                        stream.content.clone()
                    };
                    Object::Stream(Stream::new(dict, content).with_compression(false))
                }
                other => self.write(other, kind, scope, into),
            };
            into.objects.insert(new, copied);
        }
    }

    /// Un valore semplice: un dizionario o un flusso diventa `null`. Ciò che è
    /// lungo e sta dietro un riferimento ci resta, così un valore condiviso si
    /// scrive una volta sola.
    pub(super) fn plain(&mut self, value: &'a Object, into: &mut Document) -> Object {
        let (value, shared) = match value {
            Object::Reference(_) => match resolved(self.doc, value) {
                Some(value) => (value, true),
                None => return Object::Null,
            },
            _ => (value, false),
        };
        match value {
            Object::Dictionary(_) | Object::Stream(_) => Object::Null,
            Object::Array(_) if shared => self.queued(value, Kind::Plain, None, into),
            Object::Name(bytes) | Object::String(bytes, _) if shared && bytes.len() > INLINE => {
                self.queued(value, Kind::Plain, None, into)
            }
            Object::Array(items) => {
                Object::Array(items.iter().map(|item| self.plain(item, into)).collect())
            }
            other => other.clone(),
        }
    }

    /// Un riferimento alla copia di `object`, che nell'originale è `id`.
    fn object(
        &mut self,
        id: Option<ObjectId>,
        object: &'a Object,
        kind: Kind,
        scope: Scope<'a>,
        into: &mut Document,
    ) -> Object {
        let doc = self.doc;
        let Some(dict) = dictionary(object) else {
            return match object {
                Object::Array(_) => self.queued(object, kind, None, into),
                other => other.clone(),
            };
        };
        // Le risorse contano solo per ciò che disegna.
        let scope = match kind {
            Kind::Form | Kind::Pattern => {
                let inner = scope_of(doc, dict, scope);
                let names = self.marks.names.get(&(place(dict), scope_place(inner)));
                // Senza nomi non ha bisogno di risorse: basta una copia.
                let bare = names.is_some_and(BTreeSet::is_empty) && self.neutral(inner);
                inner.filter(|_| !bare)
            }
            Kind::Font if is_type3(doc, dict) => scope_of(doc, dict, scope),
            Kind::State if dict.has(b"SMask") || dict.has(b"Font") => scope,
            Kind::SoftMask => scope,
            _ => None,
        };
        let new = self.queued(object, kind, scope, into);
        if let (Kind::Layer, Some(id), Ok(new)) = (kind, id, new.as_reference()) {
            self.layers.insert(id, new);
        }
        new
    }

    fn queued(
        &mut self,
        object: &'a Object,
        kind: Kind,
        scope: Scope<'a>,
        into: &mut Document,
    ) -> Object {
        let queue = &mut self.queue;
        let new = *self
            .written
            .entry((place(object), kind, scope_place(scope)))
            .or_insert_with(|| {
                let new = into.new_object_id();
                queue.push_back(Task {
                    new,
                    object,
                    kind,
                    scope,
                });
                new
            });
        Object::Reference(new)
    }

    /// Le chiavi di `dict` che `kind` conosce.
    fn keys(
        &mut self,
        dict: &'a Dictionary,
        kind: Kind,
        scope: Scope<'a>,
        into: &mut Document,
    ) -> Dictionary {
        let doc = self.doc;
        let mut out = Dictionary::new();
        if kind == Kind::Colors {
            for (name, value) in dict.iter() {
                self.put(&mut out, name, value, Kind::Color, None, into);
            }
            return out;
        }
        for key in plain_keys(kind) {
            if let Ok(value) = dict.get(key.as_bytes()) {
                self.put(&mut out, key.as_bytes(), value, Kind::Plain, None, into);
            }
        }
        let type3 = kind == Kind::Font && is_type3(doc, dict);
        for (key, kind) in object_keys(kind) {
            // Di un carattere Type3 si scrive sotto, con i soli glifi che ha.
            if type3 && *key == "Encoding" {
                continue;
            }
            if let Ok(value) = dict.get(key.as_bytes()) {
                self.put(&mut out, key.as_bytes(), value, *kind, scope, into);
            }
        }
        let owner = (place(dict), scope_place(scope));
        let draws = match kind {
            // L'aspetto di un'annotazione è un modulo per definizione, ma non
            // tutti i PDF lo scrivono, e senza non si disegna.
            Kind::Form => {
                out.set("Type", "XObject");
                out.set("Subtype", "Form");
                true
            }
            Kind::Pattern => dict.has(b"PaintType"),
            _ => type3,
        };
        if draws {
            let resources = self.named(owner, scope, into);
            out.set("Resources", resources);
        }
        if type3 {
            let glyphs = self.marks.glyphs.get(&owner).cloned().unwrap_or_default();
            let mut programs = Dictionary::new();
            if let Some(Object::Dictionary(all)) = entry(doc, dict, b"CharProcs") {
                for name in &glyphs {
                    if let Ok(value) = all.get(name) {
                        self.put(&mut programs, name, value, Kind::Data, None, into);
                    }
                }
            }
            out.set("CharProcs", programs);
            out.set("Encoding", self.encoding(dict, &glyphs));
        }
        out
    }

    /// La codifica del carattere Type3 `font` con i soli nomi di `glyphs`: gli
    /// altri codici restano vuoti, e nessuno cambia posto.
    fn encoding(&self, font: &Dictionary, glyphs: &BTreeSet<Vec<u8>>) -> Dictionary {
        let mut differences: Vec<Object> = Vec::new();
        if let Some(Ok(codes)) = self.codes.get(&place(font)) {
            let mut next = None;
            for (code, name) in codes.iter().enumerate() {
                let Some(name) = name.as_ref().filter(|name| glyphs.contains(*name)) else {
                    continue;
                };
                if next != Some(code) {
                    differences.push(Object::Integer(code as i64));
                }
                differences.push(Object::Name(name.clone()));
                next = Some(code + 1);
            }
        }
        let mut out = Dictionary::new();
        out.set("Type", "Encoding");
        out.set("Differences", differences);
        out
    }

    /// Le risorse di `scope` che `owner` nomina.
    fn named(&mut self, owner: Owner, scope: Scope<'a>, into: &mut Document) -> Dictionary {
        let doc = self.doc;
        let mut names = self.marks.names.get(&owner).cloned().unwrap_or_default();
        names.extend(DEFAULT_SPACES.map(|name| (Category::ColorSpace, name.to_vec())));
        let mut categories: BTreeMap<Category, Dictionary> = BTreeMap::new();
        for (category, name) in names {
            let Some(value) = resource(doc, scope, category, &name) else {
                continue;
            };
            let kind = kind_of(doc, category, value);
            let dict = categories.entry(category).or_default();
            self.put(dict, &name, value, kind, scope, into);
        }
        let mut out = Dictionary::new();
        for (category, dict) in categories {
            out.set(category.key().to_vec(), dict);
        }
        out
    }
}

impl<'a> Reader<'a, '_> {
    /// Aggiunge un contenuto da leggere, se non c'è già.
    fn push(&mut self, at: Place, content: Content<'a>) {
        let key = (at, content.owner, content.typeface.key());
        if self.pushed.insert(key) {
            self.found.contents.push(content);
        }
    }

    /// Un modulo da leggere, con le risorse di questo contenuto se non ne ha.
    fn form(&mut self, object: &'a Object, typeface: Typeface<'a>) -> Result<(), String> {
        let content = form(self.doc, object, self.scope, typeface)?;
        self.push(place(object), content);
        Ok(())
    }

    /// Segna la risorsa `name`, se c'è, e la restituisce. È un errore se le
    /// manca una parte.
    fn find(&mut self, category: Category, name: &[u8]) -> Result<Option<&'a Object>, String> {
        let Some(value) = resource(self.doc, self.scope, category, name) else {
            return Ok(None);
        };
        if self.found.names.insert((category, name.to_vec())) {
            let kind = kind_of(self.doc, category, value);
            complete(self.doc, value, kind, self.looked)?;
        }
        Ok(resolved(self.doc, value))
    }

    /// Segna la risorsa `name` e la restituisce. Un nome che non c'è certi
    /// lettori lo cercano fra le risorse di chi disegna, altri lo saltano: la
    /// pagina non si legge con certezza.
    fn mark(&mut self, category: Category, name: &[u8]) -> Result<&'a Object, String> {
        self.find(category, name)?
            .filter(|value| category == Category::ColorSpace || dictionary(value).is_some())
            .ok_or_else(|| "it names a resource that is not there".to_string())
    }

    /// Segna lo spazio di colore `name`. Uno del dispositivo di solito non sta
    /// fra le risorse, ma se c'è qualche lettore usa quello.
    fn color(&mut self, name: &[u8]) -> Result<(), String> {
        if self.find(Category::ColorSpace, name)?.is_some() || DEVICE_SPACES.contains(&name) {
            return Ok(());
        }
        self.mark(Category::ColorSpace, name).map(|_| ())
    }

    fn content(&mut self, content: &Content<'a>, spent: &mut usize) -> Result<(), String> {
        // Valgono per ogni colore, senza che il contenuto li nomini.
        for name in DEFAULT_SPACES {
            if let Some(value) = resource(self.doc, self.scope, Category::ColorSpace, name) {
                complete(self.doc, value, Kind::Color, self.looked)?;
            }
        }
        let mut bytes = Vec::new();
        for stream in &content.streams {
            bytes.extend(decoded(self.doc, stream, spent)?);
            if bytes.len() > super::STREAM_MAX {
                return Err("its content is too large".to_string());
            }
            bytes.push(b'\n');
        }
        let mut tokens = Tokens::new(&bytes);
        let mut operands: Vec<Token> = Vec::new();
        let mut typeface = content.typeface;
        let mut saved = Vec::new();
        while let Some(token) = tokens.next()? {
            let operator = match token {
                Token::Operator(operator) => operator,
                Token::Image(space) => {
                    match space.as_deref() {
                        Some(Token::Name(name)) => self.color(name)?,
                        Some(Token::Array(items)) => {
                            for item in items {
                                if let Token::Name(name) = item {
                                    self.color(name)?;
                                }
                            }
                        }
                        _ => {}
                    }
                    operands.clear();
                    continue;
                }
                operand => {
                    operands.push(operand);
                    if operands.len() > OPERANDS {
                        return Err("one of its operators has too many operands".to_string());
                    }
                    continue;
                }
            };
            let name = match operands.last() {
                Some(Token::Name(name)) => Some(name.as_slice()),
                _ => None,
            };
            let named =
                || name.ok_or_else(|| "one of its operators does not name a resource".to_string());
            match operator {
                b"q" if saved.len() == STATES => {
                    return Err("it has too many nested states".to_string())
                }
                b"q" => saved.push(typeface),
                b"Q" => typeface = saved.pop().unwrap_or(typeface),
                b"Do" => {
                    let object = self.mark(Category::XObject, named()?)?;
                    self.xobject(object, typeface)?;
                }
                b"Tf" => {
                    let [.., Token::Name(name), _] = operands.as_slice() else {
                        return Err("one of its operators does not name a font".to_string());
                    };
                    let font = self.mark(Category::Font, name)?;
                    typeface = self.typeface(font)?;
                }
                b"gs" => {
                    let object = self.mark(Category::ExtGState, named()?)?;
                    if let Some(font) = self.state(object)? {
                        typeface = font;
                    }
                }
                b"cs" | b"CS" => self.color(named()?)?,
                b"scn" | b"SCN" => {
                    if let Some(name) = name {
                        let object = self.mark(Category::Pattern, name)?;
                        self.pattern(object)?;
                    }
                }
                b"sh" => {
                    self.mark(Category::Shading, named()?)?;
                }
                b"BDC" | b"DP" => {
                    if let Some(name) = name {
                        // Solo quelle di un livello decidono che cosa si vede.
                        if matches!(operands.first(), Some(Token::Name(tag)) if tag == b"OC") {
                            self.mark(Category::Properties, name)?;
                        } else {
                            self.find(Category::Properties, name)?;
                        }
                    }
                }
                b"Tj" | b"TJ" | b"'" | b"\"" => match operands.last() {
                    Some(Token::Text(text)) => self.show(typeface, text)?,
                    Some(Token::Array(items)) => {
                        for item in items {
                            if let Token::Text(text) = item {
                                self.show(typeface, text)?;
                            }
                        }
                    }
                    _ => return Err("one of its operators has no text".to_string()),
                },
                _ => {}
            }
            operands.clear();
        }
        Ok(())
    }

    fn xobject(&mut self, object: &'a Object, typeface: Typeface<'a>) -> Result<(), String> {
        let dict = dictionary(object).ok_or("one of its objects is not a stream")?;
        match name_of(self.doc, dict, b"Subtype") {
            Some(b"Form") => self.form(object, typeface),
            Some(b"Image") => {
                if !loaded(self.doc, object)
                    || !whole(self.doc, dict, &[b"SMask", b"Mask", b"ColorSpace"])
                {
                    return Err("a part of one of its images is missing".to_string());
                }
                // Fuori dalla norma, ma pdf.js cerca anche qui.
                if let Some(space) = name_of(self.doc, dict, b"ColorSpace") {
                    self.color(space)?;
                }
                Ok(())
            }
            _ => Err("one of its objects is neither a form nor an image".to_string()),
        }
    }

    /// Uno stato grafico: la maschera che disegna e il carattere che mette.
    fn state(&mut self, object: &'a Object) -> Result<Option<Typeface<'a>>, String> {
        let doc = self.doc;
        let missing = || "a part of one of its graphics states is missing".to_string();
        let dict = dictionary(object).ok_or_else(missing)?;
        if !whole(doc, dict, &[b"SMask", b"Font"]) {
            return Err(missing());
        }
        if dict.has(b"SMask") || dict.has(b"Font") {
            let owner = (place(dict), scope_place(self.scope));
            self.found.scoped.insert(owner, dict);
        }
        if let Some(Object::Dictionary(mask)) = entry(doc, dict, b"SMask") {
            if !whole(doc, mask, &[b"G"]) {
                return Err(missing());
            }
            if let Some(group) = entry(doc, mask, b"G") {
                self.form(group, Typeface::Unknown)?;
            }
        }
        let font = entry(doc, dict, b"Font")
            .and_then(|value| value.as_array().ok())
            .and_then(|items| resolved(doc, items.first()?));
        font.map(|font| self.typeface(font)).transpose()
    }

    fn pattern(&mut self, object: &'a Object) -> Result<(), String> {
        match object {
            Object::Stream(_) => self.form(object, Typeface::Unknown),
            Object::Dictionary(dict) => {
                if !whole(self.doc, dict, &[b"Shading", b"ExtGState"]) {
                    return Err("a part of one of its patterns is missing".to_string());
                }
                if let Some(state) = entry(self.doc, dict, b"ExtGState") {
                    self.state(state)?;
                }
                Ok(())
            }
            _ => Err("one of its patterns cannot be read".to_string()),
        }
    }

    fn typeface(&mut self, font: &'a Object) -> Result<Typeface<'a>, String> {
        let doc = self.doc;
        let Some(dict) = dictionary(font) else {
            return Ok(Typeface::Simple);
        };
        if is_type3(doc, dict) {
            let scope = scope_of(doc, dict, self.scope);
            if !has_resources(doc, dict) {
                let owner = (place(dict), scope_place(scope));
                self.found.scoped.insert(owner, dict);
            }
            return Ok(Typeface::Type3(dict, scope));
        }
        // Un carattere senza i suoi disegni si vedrebbe con un altro.
        let descendant = entry(doc, dict, b"DescendantFonts")
            .and_then(|value| value.as_array().ok())
            .and_then(|items| resolved(doc, items.first()?)?.as_dict().ok());
        for dict in std::iter::once(dict).chain(descendant) {
            let files: [&[u8]; 3] = [b"FontFile", b"FontFile2", b"FontFile3"];
            let descriptor = entry(doc, dict, b"FontDescriptor").and_then(dictionary);
            if descriptor.is_some_and(|descriptor| !whole(doc, descriptor, &files)) {
                return Err("a part of one of its fonts is missing".to_string());
            }
        }
        Ok(Typeface::Simple)
    }

    /// Un testo disegnato: di un carattere Type3 i glifi sono contenuti.
    fn show(&mut self, typeface: Typeface<'a>, text: &[u8]) -> Result<(), String> {
        let doc = self.doc;
        let (font, scope) = match typeface {
            Typeface::Type3(font, scope) => (font, scope),
            Typeface::Unknown if !text.is_empty() => {
                return Err("some text has no font of its own".to_string())
            }
            _ => return Ok(()),
        };
        if !whole(doc, font, &[b"CharProcs", b"Encoding"]) {
            return Err("a part of one of its fonts is missing".to_string());
        }
        let programs = entry(doc, font, b"CharProcs").and_then(|value| value.as_dict().ok());
        let Some(programs) = programs else {
            return Ok(());
        };
        let codes = self
            .codes
            .entry(place(font))
            .or_insert_with(|| codes(doc, font, programs).map(Rc::new))
            .clone()?;
        let owner = (place(font), scope_place(scope));
        for code in text {
            let Some(name) = &codes[usize::from(*code)] else {
                continue;
            };
            let drawn = self.found.glyphs.entry(owner).or_default();
            if drawn.contains(name) {
                continue;
            }
            drawn.insert(name.clone());
            if !whole(doc, programs, &[name]) {
                return Err("one of its glyphs is missing".to_string());
            }
            let Some(program) = entry(doc, programs, name) else {
                continue;
            };
            let Object::Stream(stream) = program else {
                return Err("one of its glyphs is not a stream".to_string());
            };
            if stream.dict.has(b"Resources") {
                return Err("one of its glyphs has resources of its own".to_string());
            }
            self.push(
                place(program),
                Content {
                    streams: vec![stream],
                    owner,
                    scope,
                    typeface: Typeface::Unknown,
                },
            );
        }
        Ok(())
    }
}

/// I nomi dei glifi di un carattere Type3, dalle `/Differences`. Un glifo che
/// lì non c'è potrebbe venire da una codifica di serie: non è certo.
fn codes(
    doc: &Document,
    font: &Dictionary,
    programs: &Dictionary,
) -> Result<Vec<Option<Vec<u8>>>, String> {
    let mut codes = vec![None; 256];
    let differences = entry(doc, font, b"Encoding")
        .and_then(|value| value.as_dict().ok())
        .and_then(|dict| entry(doc, dict, b"Differences"))
        .and_then(|value| value.as_array().ok());
    let mut next = 0usize;
    for item in differences.into_iter().flatten() {
        match resolved(doc, item) {
            Some(Object::Name(name)) => {
                if let Some(slot) = codes.get_mut(next) {
                    *slot = Some(name.clone());
                }
                next += 1;
            }
            Some(Object::Integer(code)) => next = usize::try_from(*code).unwrap_or(usize::MAX / 2),
            _ => return Err("a font has an encoding that cannot be read".to_string()),
        }
    }
    let known: HashSet<&[u8]> = codes.iter().flatten().map(Vec::as_slice).collect();
    if programs
        .iter()
        .any(|(name, _)| name != b".notdef" && !known.contains(name.as_slice()))
    {
        return Err("a font has glyphs that its encoding does not name".to_string());
    }
    Ok(codes)
}
