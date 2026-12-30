//! I simboli del disegno nel motore (K6, il pannello Simboli e gli
//! strumenti della Simbolizzazione; `docs/reference/scene-format-symbols.md`).
//!
//! All'apertura i simboli del file (`<symbol>` con `fub:role` di Fub nelle
//! `defs`) diventano i simboli del motore, col nome del loro `<title>`, e le
//! istanze (`<use>` di Fub) le sue istanze, legate per l'id come ogni altro
//! oggetto. L'import del motore fa un simbolo solo da un `<symbol>` che un
//! `<use>` ripete: per ogni simbolo che nessuno usa la copia per l'import
//! aggiunge un `<use>` provvisorio ([`PREFISSO_USO`]), che il motore importa
//! e che qui si toglie subito.
//!
//! Il motore chiama un simbolo con l'id del suo `<symbol>`; qui prende il
//! nome del `<title>` (unico fra i simboli: un nome ripetuto riceve « 2»),
//! o resta l'id se non ne ha. Un simbolo che l'arte di un altro simbolo
//! ripete resta col suo id: le istanze annidate non si rinominano.
//!
//! Dopo un gesto i simboli del motore tornano operazioni sul file
//! ([`crate::differenza`]): un'istanza nuova è un `<use>`, un simbolo nuovo
//! un `<symbol>` nella `fub-defs`, uno tolto si toglie, uno rinominato cambia
//! il suo `<title>`, uno con l'arte cambiata si riscrive con lo stesso id.

use std::collections::{HashMap, HashSet};

use std::sync::Arc;

use fub_scene::{Item, Role};
use serde_json::{json, Value};
use vectorcraft_doc::{Document, Node, NodeKind, Symbol, SYMBOL_HALF, SYMBOL_SIZES};
use vectorcraft_geom::Affine;

use crate::id::Specie;

/// Il prefisso degli id dei `<use>` provvisori della copia per l'import.
pub(crate) const PREFISSO_USO: &str = "fubsimbolo-";

/// Un simbolo del file.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct SimboloDelFile {
    /// L'id del `<symbol>`.
    pub id: String,
    /// Il nome che il motore gli dà.
    pub nome: String,
    /// Il testo del suo `<title>`, se ne ha uno.
    pub titolo: Option<String>,
    /// Il bersaglio del suo primo `<title>`, se ne ha uno.
    pub bersaglio_titolo: Option<Value>,
    /// I bersagli del suo contenuto (i figli che non sono `title` o `desc`),
    /// nell'ordine del file.
    pub contenuto: Vec<Value>,
}

/// I simboli del file legati a quelli del motore.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Simboli {
    pub elenco: Vec<SimboloDelFile>,
    /// Gli id dei simboli che un `<use>` del file ripete senza che il motore
    /// ne abbia fatto una sua istanza: togliendo il simbolo, il disegno di
    /// quel `<use>` sparirebbe.
    pub usati_da_altri: HashSet<String>,
}

impl Simboli {
    /// Segna i simboli che un `<use>` del file mostra ma che il motore non conosce come istanza
    /// (`legate` sono quelle che conosce).
    pub(crate) fn segna_usati_da_altri(&mut self, items: &[Item], legate: &HashSet<Vec<usize>>) {
        self.usati_da_altri = items
            .iter()
            .filter_map(|i| match i {
                Item::Element(e) if !legate.contains(&e.path) => e.symbol.clone(),
                _ => None,
            })
            .collect();
    }

    /// Il simbolo del file che il motore chiama `nome`.
    pub(crate) fn del_nome(&self, nome: &str) -> Option<&SimboloDelFile> {
        self.elenco.iter().find(|s| s.nome == nome)
    }

    /// Il simbolo del file con l'id `id`.
    pub(crate) fn del_id(&self, id: &str) -> Option<&SimboloDelFile> {
        self.elenco.iter().find(|s| s.id == id)
    }
}

/// I simboli di Fub del file: quelli che `fub_scene` riconosce, con un id.
fn simboli_di_fub(items: &[Item]) -> Vec<(&str, Option<&str>, &[usize])> {
    items
        .iter()
        .filter_map(|i| match i {
            Item::Element(e) if e.role == Role::Symbol => {
                Some((e.id.as_deref()?, e.title.as_deref(), e.path.as_slice()))
            }
            _ => None,
        })
        .collect()
}

/// Il bersaglio di un elemento: il suo id, o il percorso e il tag.
fn bersaglio(e: &fub_scene::ElementItem) -> Value {
    match &e.id {
        Some(id) => json!(id),
        None => json!({ "path": e.path, "tag": e.tag }),
    }
}

/// Il primo `title` e il contenuto del simbolo al percorso `percorso`.
fn figli_del_simbolo(items: &[Item], percorso: &[usize]) -> (Option<Value>, Vec<Value>) {
    let mut titolo = None;
    let mut contenuto = Vec::new();
    for item in items {
        let Item::Element(e) = item else { continue };
        if e.path.len() != percorso.len() + 1 || !e.path.starts_with(percorso) {
            continue;
        }
        match e.role {
            Role::Title => {
                if titolo.is_none() {
                    titolo = Some(bersaglio(e));
                }
            }
            Role::Desc => {}
            _ => contenuto.push(bersaglio(e)),
        }
    }
    (titolo, contenuto)
}

/// I `<use>` provvisori della copia per l'import, uno per ogni simbolo di
/// Fub che nessuna istanza usa e per ogni simbolo d'altri che è rimasto
/// soltanto in una ricetta: il byte dove va e il testo. Vanno in fondo
/// all'ultimo livello di Fub, o in fondo alla radice se non ce n'è uno.
pub(crate) fn usi_provvisori(testo: &str, items: &[Item]) -> Vec<(usize, String)> {
    let usati: HashSet<&str> = items
        .iter()
        .filter_map(|i| match i {
            Item::Element(e) if e.role == Role::Instance => e.symbol.as_deref(),
            _ => None,
        })
        .collect();
    let di_fub = simboli_di_fub(items);
    let mut senza: Vec<String> = di_fub
        .iter()
        .map(|(id, _, _)| *id)
        .filter(|id| !usati.contains(id))
        .map(str::to_string)
        .collect();
    let nelle_ricette = crate::ricetta::simboli_usati(testo, items);
    senza.extend(nelle_ricette.into_iter().filter(|nome| {
        // I titoli dei simboli di Fub non sono id, e un nome che non è un id
        // semplice non è di un simbolo che il motore ha letto dal file.
        !di_fub
            .iter()
            .any(|(id, titolo, _)| nome == id || titolo.is_some_and(|t| t.trim() == nome))
            && testo.contains(&format!("id=\"{nome}\""))
            && !nome.contains(['<', '>', '&', '"'])
    }));
    if senza.is_empty() {
        return Vec::new();
    }
    let fine_di = |span: [usize; 2]| -> Option<usize> {
        let dentro = testo.get(span[0]..span[1])?;
        if dentro.ends_with("/>") {
            return None;
        }
        dentro.rfind("</").map(|k| span[0] + k)
    };
    let livello = items.iter().rev().find_map(|i| match i {
        Item::Element(e) if e.role == Role::Layer && e.path.len() == 1 => fine_di(e.span.bytes),
        _ => None,
    });
    let radice = || {
        items.iter().find_map(|i| match i {
            Item::Root(r) => fine_di(r.span.bytes),
            _ => None,
        })
    };
    let Some(dove) = livello.or_else(radice) else {
        return Vec::new();
    };
    senza
        .into_iter()
        .map(|id| {
            (
                dove,
                format!("<use id=\"{PREFISSO_USO}{id}\" href=\"#{id}\"/>"),
            )
        })
        .collect()
}

/// Lega i simboli del motore a quelli del file: toglie le istanze
/// provvisorie, dà a ogni simbolo il nome del suo `<title>` e ne tiene
/// l'elenco. L'import del motore porta nell'arte di un simbolo la scala della
/// radice ([`scala_nell_arte`]): la sua misura naturale è già quella di serie.
/// Con una radice che scala i due assi in modo diverso l'arte resta nella
/// scala della scena, e la misura naturale è quella di serie portata nei punti
/// da `radice`. Così ogni comando che la legge mette il simbolo, lo ridefinisce
/// e lo scioglie grande com'è nel file.
pub(crate) fn leggi(items: &[Item], radice: Affine, doc: &mut Document) -> Simboli {
    // Le istanze provvisorie si tolgono: il simbolo resta. Un oggetto del
    // file col nome che comincia allo stesso modo non è una di loro.
    let del_file: HashSet<&str> = items
        .iter()
        .filter_map(|i| match i {
            Item::Element(e) => e.id.as_deref(),
            _ => None,
        })
        .collect();
    let mut provvisorie = Vec::new();
    doc.walk(|n| {
        if n.name
            .as_deref()
            .is_some_and(|nome| nome.starts_with(PREFISSO_USO) && !del_file.contains(nome))
        {
            provvisorie.push(n.id);
        }
    });
    for id in provvisorie {
        let _ = doc.remove(id);
    }
    // I simboli che l'arte di un altro, o una maschera, ripete restano col
    // loro id.
    let mut annidati: HashSet<String> = HashSet::new();
    let mut annota = |arte: &Node| {
        vectorcraft_doc::swatches::walk_with_masks(arte, &mut |m| {
            if let NodeKind::SymbolInstance { symbol, .. } = &m.kind {
                annidati.insert(symbol.clone());
            }
        })
    };
    doc.symbols.iter().for_each(|s| annota(&s.art));
    doc.walk(|n| {
        if let Some(m) = &n.extras().mask {
            annota(&m.art);
        }
    });
    let mut elenco = Vec::new();
    let mut presi: HashSet<String> = doc.symbols.iter().map(|s| s.name.clone()).collect();
    let mut rinomina: HashMap<String, String> = HashMap::new();
    for (id, titolo, percorso) in simboli_di_fub(items) {
        if !doc.symbols.iter().any(|s| s.name == id) {
            continue;
        }
        let titolo = titolo.map(str::trim).filter(|t| !t.is_empty());
        let nome = match titolo {
            Some(t) if !annidati.contains(id) => {
                presi.remove(id);
                let nome = unico(t, &presi);
                presi.insert(nome.clone());
                if nome != id {
                    rinomina.insert(id.to_string(), nome.clone());
                }
                nome
            }
            _ => id.to_string(),
        };
        let (bersaglio_titolo, contenuto) = figli_del_simbolo(items, percorso);
        elenco.push(SimboloDelFile {
            id: id.to_string(),
            nome,
            titolo: titolo.map(str::to_string),
            bersaglio_titolo,
            contenuto,
        });
    }
    if !rinomina.is_empty() {
        for s in doc.symbols.iter_mut() {
            if let Some(n) = rinomina.get(&s.name) {
                s.name = n.clone();
            }
        }
        let mut istanze = Vec::new();
        doc.walk(|n| {
            if let NodeKind::SymbolInstance { symbol, .. } = &n.kind {
                if rinomina.contains_key(symbol) {
                    istanze.push(n.id);
                }
            }
        });
        for id in istanze {
            if let Some(NodeKind::SymbolInstance { symbol, .. }) =
                doc.node_mut(id).map(|n| &mut n.kind)
            {
                if let Some(n) = rinomina.get(symbol) {
                    *symbol = n.clone();
                }
            }
        }
    }
    let [a, _, _, d, _, _] = radice.as_coeffs();
    if !scala_nell_arte(radice) && !doc.symbols.is_empty() {
        let lato = 2.0 * SYMBOL_HALF;
        let misure: serde_json::Map<String, Value> = doc
            .symbols
            .iter()
            .map(|s| (s.name.clone(), json!([lato * a, lato * d])))
            .collect();
        doc.unknown.insert(SYMBOL_SIZES.into(), misure.into());
    }
    Simboli {
        elenco,
        usati_da_altri: HashSet::new(),
    }
}

/// La scala di `radice` sta nell'arte dei simboli? Sì quando è la stessa sui
/// due assi: anche gli spessori la prendono, e la transform di un'istanza resta
/// quella del file (`symbol_scale` in `svg/src/import/layers.rs`).
fn scala_nell_arte(radice: Affine) -> bool {
    let [a, _, _, d, _, _] = radice.as_coeffs();
    a != 0.0 && (a - d).abs() <= 1e-5 * a.abs().max(d.abs())
}

/// La matrice che l'arte di un simbolo ha in più nel file rispetto al motore, quando la scala di
/// `radice` sta nell'arte ([`scala_nell_arte`]); l'identità se no.
pub(crate) fn arte_nel_file(radice: Affine) -> Affine {
    if scala_nell_arte(radice) {
        radice.with_translation(Default::default()).inverse()
    } else {
        Affine::IDENTITY
    }
}

/// Moltiplica a destra la matrice di ogni istanza in `n` per quella che `scala` dà al suo simbolo:
/// la stessa istanza, per un'arte con un'altra misura.
pub(crate) fn istanze_per(n: &mut Node, scala: &dyn Fn(&str) -> Affine) {
    if !ha_istanze(n) {
        return;
    }
    if let NodeKind::SymbolInstance { symbol, xf } = &mut n.kind {
        *xf *= scala(symbol);
    }
    for c in n.children_mut().into_iter().flatten() {
        if ha_istanze(c) {
            istanze_per(Arc::make_mut(c), scala);
        }
    }
}

/// `nome`, o `nome 2`, `nome 3`… se è già preso.
fn unico(nome: &str, presi: &HashSet<String>) -> String {
    if !presi.contains(nome) {
        return nome.to_string();
    }
    (2..)
        .map(|k| format!("{nome} {k}"))
        .find(|n| !presi.contains(n))
        .unwrap_or_default()
}

/// Le istanze di Fub (`<use>` di un simbolo legato) che il motore ha come
/// sue istanze: il percorso dell'elemento. Le altre restano fuori.
pub(crate) fn istanze_legate(
    items: &[Item],
    simboli: &Simboli,
    doc: &Document,
) -> HashSet<Vec<usize>> {
    let mut per_nome: HashMap<&str, Vec<&NodeKind>> = HashMap::new();
    doc.walk(|n| {
        if let Some(nome) = n.name.as_deref() {
            per_nome.entry(nome).or_default().push(&n.kind);
        }
    });
    items
        .iter()
        .filter_map(|i| match i {
            Item::Element(e) if e.role == Role::Instance => {
                let id = e.id.as_deref()?;
                let simbolo = simboli.del_id(e.symbol.as_deref()?)?;
                match per_nome.get(id).map(Vec::as_slice) {
                    Some([NodeKind::SymbolInstance { symbol, .. }]) if *symbol == simbolo.nome => {
                        Some(e.path.clone())
                    }
                    _ => None,
                }
            }
            _ => None,
        })
        .collect()
}

/// Le operazioni dei simboli di un gesto.
#[derive(Debug, Default)]
pub(crate) struct ScritturaDeiSimboli {
    /// I `<symbol>` nuovi, come testo, da aggiungere in fondo alla
    /// `fub-defs` prima delle istanze.
    pub nuovi: Vec<String>,
    /// I cambi dei simboli che c'erano (nome, contenuto): prima delle
    /// istanze, dopo i nuovi.
    pub cambi: Vec<Value>,
    /// I simboli tolti: per ultimi, quando nessuna istanza li usa più.
    pub tolti: Vec<Value>,
    /// L'id nel file di ogni simbolo del motore dopo il gesto.
    pub ids: std::collections::HashMap<String, String>,
    /// Dai punti del motore alla scala della scena: il contenuto scritto sta
    /// nelle misure del file, come le istanze che lo usano già.
    pub misura: Affine,
    /// La matrice che il contenuto di ogni simbolo del file ha in più rispetto
    /// all'arte del motore: `misura`, o l'identità ([`scala_nell_arte`]).
    pub scala_del_file: Affine,
    /// La matrice che il contenuto scritto ha in più rispetto all'arte del
    /// motore: `scala_del_file` per un simbolo del file, quella della sua
    /// misura naturale per uno scritto dal gesto. Un'istanza si scrive col suo
    /// `xf` per l'inversa.
    scale: std::collections::HashMap<String, Affine>,
    /// Per ogni simbolo del motore dopo il gesto, le transform sotto cui
    /// il suo `<symbol>` disegna l'arte come il motore ([`Riuso`]).
    pub riusi: std::collections::HashMap<String, Riuso>,
}

impl ScritturaDeiSimboli {
    /// La matrice che il contenuto scritto di `nome` ha in più rispetto
    /// all'arte del motore.
    pub fn scala(&self, nome: &str) -> Affine {
        self.scale.get(nome).copied().unwrap_or(Affine::IDENTITY)
    }

    /// Un'istanza di `nome` con la transform `xf` del motore si scrive come
    /// `use`? Se no, come in VectorCraft, si scrive con la sua copia
    /// dell'arte.
    pub fn si_riusa(&self, nome: &str, xf: Affine) -> bool {
        // Un contenuto con una scala sua sta nelle misure della scena; senza,
        // la scala della radice è tutta nell'istanza, e conta.
        let t = match self.scala(nome) {
            scala if scala == Affine::IDENTITY => xf,
            scala => self.misura * xf * scala.inverse(),
        };
        self.riusi.get(nome).is_some_and(|r| r.permette(t))
    }
}

/// Sotto quali transform il `<symbol>` di un'arte disegna come il motore,
/// che trasforma solo la geometria dell'arte: gli spessori dei contorni,
/// gli effetti, i motivi e le maschere non legate restano dove sono. La
/// stessa regola di VectorCraft (`Reuse` in `svg/src/export/nodes.rs`):
/// l'esportazione scrive un `use` solo dove vale, e l'import riconosce
/// un'istanza solo dove vale.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Riuso {
    /// Gli spostamenti (niente motivi né maschere non legate).
    sposta: bool,
    /// Rotazioni e riflessioni (né effetti né pennelli).
    gira: bool,
    /// Ogni altra transform (né contorni né oggetti vivi).
    scala: bool,
}

/// Quanto i simboli si annidano l'uno nell'altro, come in VectorCraft.
const ANNIDAMENTO_MASSIMO: u32 = 8;

impl Riuso {
    const NIENTE: Self = Self {
        sposta: false,
        gira: false,
        scala: false,
    };

    /// Ciò che permette un `<symbol>` dell'arte `arte`.
    pub(crate) fn di(doc: &Document, arte: &Node) -> Self {
        let mut r = Self {
            sposta: true,
            gira: true,
            scala: true,
        };
        r.guarda(doc, arte, 0);
        r
    }

    fn guarda(&mut self, doc: &Document, n: &Node, livello: u32) {
        use vectorcraft_doc::{color::Paint, AppearanceItem};
        let motivo = |p: &Paint| matches!(p, Paint::Pattern { .. });
        let testo_a_motivi = matches!(&n.kind, NodeKind::Text(t)
            if t.runs.iter().any(|r| motivo(&r.style.fill) || motivo(&r.style.stroke)));
        let maschera_sciolta = n.extras().mask.as_ref().is_some_and(|m| !m.linked);
        if livello > ANNIDAMENTO_MASSIMO
            || testo_a_motivi
            || maschera_sciolta
            || vectorcraft_doc::pattern::uses_pattern(n, None)
        {
            *self = Self::NIENTE;
            return;
        }
        let effetti = |fx: &[vectorcraft_doc::Effect]| fx.iter().any(|e| e.visible);
        if effetti(&n.appearance.effects) || n.appearance.items.iter().any(|i| effetti(i.effects()))
        {
            (self.gira, self.scala) = (false, false);
        }
        for i in &n.appearance.items {
            if let AppearanceItem::Stroke(s) = i {
                if s.visible && !s.paint.is_none() && s.width > 0.0 {
                    self.scala = false;
                    self.gira &= s.brush.is_none();
                }
            }
        }
        match &n.kind {
            NodeKind::Blend { .. }
            | NodeKind::Envelope { .. }
            | NodeKind::Mesh(_)
            | NodeKind::Repeat(_)
            | NodeKind::PlacedDocument(_)
            | NodeKind::Intertwine { .. } => (self.gira, self.scala) = (false, false),
            NodeKind::SymbolInstance { symbol, .. } => {
                if let Some(s) = doc.symbols.iter().find(|s| s.name == *symbol) {
                    self.guarda(doc, &s.art, livello + 1);
                }
            }
            _ => {}
        }
        if let Some(m) = &n.extras().mask {
            self.guarda(doc, &m.art, livello);
        }
        for c in n.children().into_iter().flatten() {
            self.guarda(doc, c, livello);
        }
    }

    /// Il `<symbol>` sta per un'istanza con la transform `t`?
    pub(crate) fn permette(self, t: Affine) -> bool {
        const EPS: f64 = 1e-9;
        let [a, b, c, d, _, _] = t.as_coeffs();
        if (a - 1.0).abs() < EPS && b.abs() < EPS && c.abs() < EPS && (d - 1.0).abs() < EPS {
            return self.sposta;
        }
        let rigida = (a * a + b * b - 1.0).abs() < EPS
            && (c * c + d * d - 1.0).abs() < EPS
            && (a * c + b * d).abs() < EPS;
        if rigida {
            self.gira
        } else {
            self.scala
        }
    }
}

/// I lati della misura naturale del simbolo `nome`, in punti, se ne ha una.
fn lati_naturali(doc: &Document, nome: &str) -> Option<(f64, f64)> {
    let lati = doc.unknown.get(SYMBOL_SIZES)?.get(nome)?;
    Some((lati.get(0)?.as_f64()?, lati.get(1)?.as_f64()?))
}

/// La misura naturale del simbolo `nome` come matrice: l'arte del motore,
/// normalizzata in un quadrato di lato `2·SYMBOL_HALF`, portata alla sua
/// misura nel file (`misura` porta dai punti alla scala della scena).
/// Senza misura naturale vale quella di serie, come nel motore: è così un
/// simbolo del file ([`leggi`]).
fn scala_scritta(doc: &Document, nome: &str, misura: Affine) -> Affine {
    let lato = 2.0 * SYMBOL_HALF;
    let (w, h) = lati_naturali(doc, nome)
        .filter(|(w, h)| *w > 0.0 && *h > 0.0)
        .unwrap_or((lato, lato));
    let scala = misura * Affine::scale_non_uniform(w / lato, h / lato);
    let uguale = |(a, b): (&f64, &f64)| (a - b).abs() < 1e-9;
    if (scala.as_coeffs().iter())
        .zip(&Affine::IDENTITY.as_coeffs())
        .all(uguale)
    {
        return Affine::IDENTITY;
    }
    scala
}

/// Le opzioni di un simbolo che il formato non ha, o `None`.
fn opzioni_fuori_formato(doc: &Document, s: &Symbol) -> Option<&'static str> {
    if s.dynamic {
        return Some("un simbolo dinamico");
    }
    if doc.symbol_registration(&s.name) != Default::default() {
        return Some("il punto di registrazione del simbolo");
    }
    if !doc.symbol_export_type(&s.name).is_default() {
        return Some("il tipo di esportazione del simbolo");
    }
    if doc.symbol_nine_slice(&s.name).is_some() {
        return Some("la scala a 9 sezioni del simbolo");
    }
    None
}

/// Un'arte che si scrive figlio per figlio: un gruppo senza niente di suo.
fn gruppo_semplice(n: &Node) -> bool {
    n.visible && crate::ricetta::costrutti(n) == [crate::ricetta::Costrutto::Gruppo]
}

/// Ha un'istanza dentro: il contenuto di un simbolo nuovo non la scrive.
fn ha_istanze(n: &Node) -> bool {
    let mut si = false;
    vectorcraft_doc::swatches::walk_with_masks(n, &mut |m| {
        si |= matches!(m.kind, NodeKind::SymbolInstance { .. });
    });
    si
}

/// I figli scritti del contenuto di un simbolo: l'arte portata da `scala`.
fn contenuto_scritto(
    arte: &Node,
    scala: Affine,
    stampo: &mut crate::espansa::Stampo,
    nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
) -> Result<Vec<String>, String> {
    if ha_istanze(arte) {
        return Err(
            "un simbolo che contiene istanze di altri simboli non si scrive ancora nel file".into(),
        );
    }
    let pezzi: Vec<&Node> = match (gruppo_semplice(arte), arte.children()) {
        (true, Some(figli)) => figli.iter().map(Arc::as_ref).collect(),
        _ => vec![arte],
    };
    let mut fuori = Vec::new();
    for pezzo in pezzi {
        let id = nuovo_id(Specie::Oggetto)?;
        if let Some(raw) = stampo.corpo(pezzo, scala, &id, &Default::default(), nuovo_id)? {
            fuori.push(raw);
        }
    }
    if fuori.is_empty() {
        return Err("il simbolo non disegna niente".into());
    }
    Ok(fuori)
}

/// Le operazioni sui simboli del file fra `prima` e `dopo`. I simboli del
/// motore si legano a quelli del file per nome; uno che cambia nome tiene
/// la sua arte (lo stesso `Arc`). `radice` porta la scena nei punti del
/// motore.
pub(crate) fn operazioni(
    radice: Affine,
    file: &Simboli,
    prima: &Document,
    dopo: &Document,
    stampo: &mut Option<crate::espansa::Stampo>,
    nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
) -> Result<ScritturaDeiSimboli, String> {
    let misura = radice.with_translation(Default::default()).inverse();
    let mut fuori = ScritturaDeiSimboli {
        misura,
        scala_del_file: arte_nel_file(radice),
        ..Default::default()
    };
    let di_prima = |nome: &str| prima.symbols.iter().find(|s| s.name == nome);
    let mut legati: HashSet<&str> = HashSet::new();
    for s in &file.elenco {
        let Some(vecchio) = di_prima(&s.nome) else {
            continue;
        };
        let nuovo = dopo.symbols.iter().find(|x| x.name == s.nome).or_else(|| {
            dopo.symbols
                .iter()
                .find(|x| Arc::ptr_eq(&x.art, &vecchio.art) && di_prima(&x.name).is_none())
        });
        let Some(nuovo) = nuovo else {
            if file.usati_da_altri.contains(&s.id) {
                return Err("il simbolo serve a un'istanza che il motore non riconosce".into());
            }
            fuori.tolti.push(json!({ "op": "remove", "target": s.id }));
            continue;
        };
        legati.insert(nuovo.name.as_str());
        fuori.ids.insert(nuovo.name.clone(), s.id.clone());
        fuori.scale.insert(nuovo.name.clone(), fuori.scala_del_file);
        if let Some(motivo) = opzioni_fuori_formato(dopo, nuovo) {
            if opzioni_fuori_formato(prima, vecchio) != Some(motivo) {
                return Err(format!("{motivo} non si scrive nel file"));
            }
        }
        if nuovo.name != s.nome {
            if let Some(t) = &s.bersaglio_titolo {
                fuori.cambi.push(json!({ "op": "remove", "target": t }));
            }
            fuori.cambi.push(json!({
                "op": "add", "parent": s.id, "pos": { "first": true },
                "elem": { "tag": "title", "attrs": {}, "text": nuovo.name },
            }));
        }
        if !Arc::ptr_eq(&nuovo.art, &vecchio.art) && nuovo.art != vecchio.art {
            let stampo = stampo.get_or_insert_with(|| crate::espansa::Stampo::di(dopo, radice));
            // L'arte ridefinita è normalizzata con la sua misura: il file la
            // tiene alla misura vera, e ogni istanza si riscrive con
            // l'inversa.
            let scala = scala_scritta(dopo, &nuovo.name, fuori.misura);
            let raw = contenuto_scritto(&nuovo.art, scala, stampo, nuovo_id)?;
            fuori.scale.insert(nuovo.name.clone(), scala);
            for t in s.contenuto.iter().rev() {
                fuori.cambi.push(json!({ "op": "remove", "target": t }));
            }
            for r in raw {
                fuori.cambi.push(
                    json!({ "op": "add", "parent": s.id, "pos": { "last": true }, "raw": r }),
                );
            }
        }
    }
    for s in &dopo.symbols {
        if legati.contains(s.name.as_str()) || di_prima(&s.name).is_some() {
            continue;
        }
        if let Some(motivo) = opzioni_fuori_formato(dopo, s) {
            return Err(format!("{motivo} non si scrive nel file"));
        }
        let stampo = stampo.get_or_insert_with(|| crate::espansa::Stampo::di(dopo, radice));
        let scala = scala_scritta(dopo, &s.name, fuori.misura);
        let contenuto = contenuto_scritto(&s.art, scala, stampo, nuovo_id)?;
        let id = nuovo_id(Specie::Risorsa)?;
        // Il simbolo sta nella `fub-defs`, figlia della radice: il suo
        // contenuto va a capo, rientrato di due spazi come quello di un
        // gruppo (`docs/reference/scene-format-symbols.md`, §7).
        let mut righe = vec![format!("<title>{}</title>", fub_abi::html::escape(&s.name))];
        righe.extend(contenuto);
        fuori.nuovi.push(format!(
            "<symbol id=\"{id}\" overflow=\"visible\">\n      {}\n    </symbol>",
            righe.join("\n      ")
        ));
        fuori.scale.insert(s.name.clone(), scala);
        fuori.ids.insert(s.name.clone(), id);
    }
    for simbolo in &dopo.symbols {
        fuori
            .riusi
            .insert(simbolo.name.clone(), Riuso::di(dopo, &simbolo.art));
    }
    Ok(fuori)
}
