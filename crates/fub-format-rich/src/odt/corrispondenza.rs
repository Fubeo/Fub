//! Quale blocco di un `.odt` è ogni blocco del `.docx` in cui l'editor lo
//! apre.
//!
//! L'editor dei documenti lavora su un pacchetto Word
//! ([`crate::open_package`]): per riportare una modifica nell'`.odt` senza
//! perdere niente bisogna sapere da quale elemento di `content.xml` viene
//! ogni paragrafo e ogni tabella. Qui si legge il pacchetto con la stessa
//! proiezione del codec Word, l'`.odt` con il lettore di Fub ([`read`]), e si
//! mettono a confronto i due corpi.
//!
//! **La regola.** I blocchi si accoppiano nell'ordine, e due blocchi si
//! accoppiano soltanto quando hanno lo stesso testo, la stessa struttura e gli
//! oggetti del pacchetto allo stesso punto del testo. La corrispondenza vale
//! per il documento intero: basta un blocco senza il suo e il risultato è un
//! [`Motivo`], mai una mappa parziale. Quando tutti i blocchi si accoppiano
//! l'accoppiamento che rispetta l'ordine è uno solo, anche fra paragrafi
//! uguali; quando un lato ne ha uno in più in mezzo a dei suoi uguali non si
//! sa quale manca, ed è [`Motivo::Ambiguo`].
//!
//! Due cose dei due lati non sono uguali per costruzione, e hanno il loro
//! posto nella mappa:
//!
//! - le voci di un sommario o di un indice, che nell'`.odt` sono byte tenuti
//!   fissi: si accoppiano per testo e restano chiuse ([`Origine::Indice`]);
//! - il paragrafo vuoto che Word vuole dopo una tabella o in una cella senza
//!   niente, che nell'`.odt` non c'è ([`Origine::Aggiunto`]).
//!
//! Un oggetto che soltanto l'`.odt` ha (un salto pagina calcolato, un segno
//! d'indice) non ferma la corrispondenza: sta fra i [`Coppia::nascosti`], con
//! il suo posto, perché chi scrive lo rimetta. I dati opachi stanno sempre dal
//! lato dell'`.odt`: la mappa dice dove, non li copia.
//!
//! Non scrive niente: la usa [`super::salvataggio`] per riportare le modifiche
//! del pacchetto nel file. Chi scrive non si fida di lei soltanto, e prima la
//! prova coi numeri ([`numeri`]).

use std::ops::Range;

use serde::Serialize;
use wordcraft_doc::para::InlineObject;
use wordcraft_doc::props::VMerge;
use wordcraft_doc::Document;

use super::keys::AtomKey;
use super::read::{self, Unit};
use super::xml::{self, NodeId, Tree};
use super::{package, Doc};
use crate::projection::{self, AtomKeep, AtomKind, Block, Cell, Inline, Para, Role, Table};
use crate::{blob, diff, Codec, ReadOnly, RichError};

/// Dove sta un blocco: il suo posto nel corpo e, dentro una tabella, riga,
/// cella e posto nella cella, e così via. Dal lato dell'`.odt` contano anche le
/// voci degli indici, e fra le celle soltanto quelle non coperte.
pub type Posto = Vec<usize>;

/// L'esito del confronto.
#[derive(Clone, Debug, PartialEq)]
pub enum Esito {
    /// Ogni blocco del pacchetto ha il suo posto nell'`.odt`, e viceversa.
    Completa(Vec<Coppia>),
    /// Il file resta in sola lettura.
    SolaLettura(Motivo),
}

/// Perché la corrispondenza non c'è.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "motivo", rename_all = "snake_case")]
pub enum Motivo {
    /// L'`.odt` non si scrive nemmeno dalla proiezione.
    Codec { perche: ReadOnly },
    /// Allo stesso posto i due lati hanno testi diversi.
    Testo { docx: Posto, odt: Posto },
    /// Allo stesso posto i due lati hanno strutture diverse: un paragrafo e
    /// una tabella, ruoli diversi, righe o celle che non tornano.
    Struttura { docx: Posto, odt: Posto },
    /// Un oggetto del pacchetto non è allo stesso punto dell'`.odt`, o non si
    /// sa quale sia.
    Oggetto {
        docx: Posto,
        odt: Posto,
        specie: AtomKind,
    },
    /// Un blocco che soltanto il pacchetto ha.
    SoloDocx { docx: Posto },
    /// Un blocco che soltanto l'`.odt` ha.
    SoloOdt { odt: Posto },
    /// Un lato ha un blocco in più accanto ad altri uguali: non si sa quale.
    Ambiguo { docx: Posto, odt: Posto },
}

/// Un blocco del pacchetto e la sua origine. Stanno nell'ordine del
/// pacchetto.
#[derive(Clone, Debug, PartialEq)]
pub struct Coppia {
    pub origine: Origine,
    /// Gli oggetti del pacchetto nel paragrafo, nell'ordine: per ognuno il
    /// posto dell'oggetto dell'`.odt` fra i tratti del suo paragrafo. Un
    /// segnalibro puntuale dell'`.odt` ne vale due, l'inizio e la fine.
    pub oggetti: Vec<usize>,
    /// Gli oggetti dell'`.odt` che il pacchetto non mostra: il posto fra i
    /// tratti e la specie.
    pub nascosti: Vec<(usize, AtomKind)>,
    /// Di una tabella, le righe e le loro celle; vuoto in un paragrafo.
    pub righe: Vec<Vec<Cella>>,
}

/// Da dove viene un blocco del pacchetto.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Origine {
    /// Il blocco dell'`.odt` con questo posto fra quelli della proiezione, nel
    /// corpo o nella cella.
    Blocco(usize),
    /// Una voce di un indice generato: byte fissi, che non si modificano.
    Indice,
    /// Un paragrafo vuoto che Word vuole e l'`.odt` non ha.
    Aggiunto,
}

/// Una cella del pacchetto.
#[derive(Clone, Debug, PartialEq)]
pub enum Cella {
    /// La cella dell'`.odt` con questo posto nella riga, e i suoi blocchi.
    Vera(usize, Vec<Coppia>),
    /// Coperta dalla cella che le sta sopra.
    Coperta,
}

/// La corrispondenza fra l'`.odt` e il pacchetto in cui
/// [`crate::open_package`] lo apre.
pub fn corrispondenza(odt: &[u8]) -> Result<Esito, RichError> {
    corrispondenza_con(odt, &pacchetto(odt)?)
}

/// Il pacchetto in cui [`crate::open_package`] apre l'`.odt`.
pub(super) fn pacchetto(odt: &[u8]) -> Result<Vec<u8>, RichError> {
    Codec::Docx.write(&Codec::Odt.read(odt)?)
}

/// La corrispondenza fra l'`.odt` e un pacchetto Word qualunque.
pub fn corrispondenza_con(odt: &[u8], pacchetto: &[u8]) -> Result<Esito, RichError> {
    let doc = match super::parse(odt) {
        Ok((_, doc)) => doc,
        Err(RichError::Codec(_)) => return Ok(chiuso(ReadOnly::Import)),
        Err(altro) => return Err(altro),
    };
    let mut letto = Codec::Docx.read(pacchetto)?;
    letto.normalize_runs();
    mappa(&doc, &letto)
}

/// La corrispondenza fra l'`.odt` letto e il documento del pacchetto, coi
/// tratti normalizzati.
pub(super) fn mappa(doc: &Doc, pacchetto: &Document) -> Result<Esito, RichError> {
    if let Some(perche) = doc.body.readonly {
        return Ok(chiuso(perche));
    }
    if !super::regenerates(doc, &doc.body.blocks()) {
        return Ok(chiuso(ReadOnly::Projection));
    }
    let blocchi = projection::project(pacchetto)?.blocks;
    let voci = voci(doc)?;
    Ok(match allinea(&blocchi, &voci, &[], &[]) {
        Ok(coppie) => Esito::Completa(coppie),
        Err(motivo) => Esito::SolaLettura(motivo),
    })
}

fn chiuso(perche: ReadOnly) -> Esito {
    Esito::SolaLettura(Motivo::Codec { perche })
}

/// La prova che la mappa dice il vero, senza fidarsi del suo confronto: ogni
/// paragrafo dell'`.odt` riceve un numero suo in testa, il file si riapre dai
/// due lati, e il numero che il pacchetto mostra in un blocco dev'essere
/// quello del blocco dell'`.odt` a cui la mappa lo dà. Vede ciò che il
/// confronto dei testi non può: un importatore che perde un paragrafo e ne
/// ripete un altro uguale. Dà il posto del primo blocco che non torna.
pub(super) fn numeri(odt: &[u8], doc: &Doc, coppie: &[Coppia]) -> Result<Option<Posto>, RichError> {
    let marcato = package::replace(odt, &[(package::CONTENT, &numerato(&doc.content))], &[])?;
    let (_, dell_odt) = super::parse(&marcato)?;
    let mut letto = Codec::Docx.read(&pacchetto(&marcato)?)?;
    letto.normalize_runs();
    let del_docx = projection::project(&letto)?.blocks;
    Ok(discorde(coppie, &del_docx, &dell_odt.body.blocks(), &[]))
}

/// `content.xml` con un numero diverso in testa a ogni paragrafo.
fn numerato(tree: &Tree) -> Vec<u8> {
    let mut out = Vec::with_capacity(tree.source.len());
    let mut at = 0;
    for (n, node) in tree.nodes.iter().enumerate() {
        let xml::Kind::Element(e) = &node.kind else {
            continue;
        };
        if !matches!(e.name.as_str(), "text:p" | "text:h") {
            continue;
        }
        out.extend_from_slice(&tree.source[at..e.open.start]);
        let tag = String::from_utf8_lossy(&tree.source[e.open.clone()]);
        out.extend_from_slice(format!("{}{APRE}{n}⟧", super::keys::opening(&tag)).as_bytes());
        if e.open == node.span {
            out.extend_from_slice(format!("</{}>", e.name).as_bytes());
        }
        at = e.open.end;
    }
    out.extend_from_slice(&tree.source[at..]);
    out
}

const APRE: char = '⟦';

/// Il primo blocco il cui testo numerato non è quello della sua origine.
fn discorde(coppie: &[Coppia], docx: &[Block], odt: &[Block], dove: &[usize]) -> Option<Posto> {
    if coppie.len() != docx.len() {
        return Some(posto(dove, coppie.len().min(docx.len())));
    }
    for (i, (coppia, blocco)) in coppie.iter().zip(docx).enumerate() {
        let qui = posto(dove, i);
        let torna = match (coppia.origine, blocco) {
            (Origine::Indice, _) => true,
            (Origine::Aggiunto, blocco) => vuoto(blocco),
            (Origine::Blocco(n), Block::Para(para)) => {
                let numero = testo(para);
                let numero = numero.trim_start_matches(super::salvataggio::COLONNA);
                numero.starts_with(APRE)
                    && matches!(odt.get(n), Some(Block::Para(origine)) if testo(origine) == numero)
            }
            (Origine::Blocco(n), Block::Table(tabella)) => {
                let Some(Block::Table(origine)) = odt.get(n) else {
                    return Some(qui);
                };
                if coppia.righe.len() != tabella.rows.len() {
                    return Some(qui);
                }
                for (r, celle) in coppia.righe.iter().enumerate() {
                    for (c, cella) in celle.iter().enumerate() {
                        let Cella::Vera(k, dentro) = cella else {
                            continue;
                        };
                        let da = [&qui[..], &[r, c]].concat();
                        let (Some(a), Some(b)) = (
                            tabella.rows[r].cells.get(c),
                            origine.rows.get(r).and_then(|riga| riga.cells.get(*k)),
                        ) else {
                            return Some(da);
                        };
                        let trovato = discorde(dentro, &a.blocks, &b.blocks, &da);
                        if trovato.is_some() {
                            return trovato;
                        }
                    }
                }
                true
            }
        };
        if !torna {
            return Some(qui);
        }
    }
    None
}

/// Un blocco dell'`.odt` come il pacchetto lo può mostrare.
struct Voce {
    origine: Origine,
    blocco: Block,
}

/// I blocchi del corpo nell'ordine, con le voci degli indici al loro posto.
fn voci(doc: &Doc) -> Result<Vec<Voce>, RichError> {
    let mut out = Vec::new();
    let mut posto = 0;
    for unit in &doc.body.units {
        match unit {
            Unit::Blocks { blocks, .. } => {
                for blocco in blocks {
                    out.push(Voce {
                        origine: Origine::Blocco(posto),
                        blocco: blocco.clone(),
                    });
                    posto += 1;
                }
            }
            Unit::Fixed(range) => {
                let Some(corpo) = corpo_di_indice(&doc.content, range) else {
                    continue;
                };
                for id in paragrafi(&doc.content, corpo) {
                    out.push(Voce {
                        origine: Origine::Indice,
                        blocco: Block::Para(read::paragraph(&doc.content, &doc.styles, id)?),
                    });
                }
            }
        }
    }
    Ok(out)
}

/// `text:index-body` dell'indice che occupa questi byte, se è un indice.
pub(super) fn corpo_di_indice(tree: &Tree, range: &Range<usize>) -> Option<NodeId> {
    let id = tree
        .nodes
        .iter()
        .position(|node| node.span == *range && matches!(node.kind, xml::Kind::Element(_)))?;
    tree.child(id, "text:index-body")
}

/// I paragrafi sotto un nodo, nell'ordine, senza quelli dentro altri paragrafi.
pub(super) fn paragrafi(tree: &Tree, id: NodeId) -> Vec<NodeId> {
    let mut out = Vec::new();
    let mut todo = vec![id];
    while let Some(next) = todo.pop() {
        if matches!(tree.name(next), "text:p" | "text:h") {
            out.push(next);
        } else {
            todo.extend(tree.children(next).iter().rev());
        }
    }
    out
}

fn posto(prima: &[usize], i: usize) -> Posto {
    let mut out = prima.to_vec();
    out.push(i);
    out
}

/// Accoppia i blocchi del pacchetto con le voci dell'`.odt`, tutti o nessuno.
fn allinea(
    docx: &[Block],
    odt: &[Voce],
    dove_docx: &[usize],
    dove_odt: &[usize],
) -> Result<Vec<Coppia>, Motivo> {
    let mut out = Vec::new();
    let mut j = 0;
    for (i, blocco) in docx.iter().enumerate() {
        let voce = odt.get(j);
        if vuoto(blocco)
            && !voce.is_some_and(|v| vuoto(&v.blocco))
            && match i {
                0 => odt.is_empty(),
                _ => matches!(docx[i - 1], Block::Table(_)),
            }
        {
            out.push(coppia(Origine::Aggiunto));
            continue;
        }
        let Some(voce) = voce else {
            return Err(perche(docx, odt, i, j, dove_docx, dove_odt));
        };
        if chiave(blocco) != chiave(&voce.blocco) {
            return Err(perche(docx, odt, i, j, dove_docx, dove_odt));
        }
        out.push(confronta(
            blocco,
            voce,
            &posto(dove_docx, i),
            &posto(dove_odt, j),
        )?);
        j += 1;
    }
    if j < odt.len() {
        return Err(perche(docx, odt, docx.len(), j, dove_docx, dove_odt));
    }
    Ok(out)
}

fn coppia(origine: Origine) -> Coppia {
    Coppia {
        origine,
        oggetti: Vec::new(),
        nascosti: Vec::new(),
        righe: Vec::new(),
    }
}

/// Un paragrafo senza testo né oggetti.
fn vuoto(blocco: &Block) -> bool {
    matches!(blocco, Block::Para(para) if tratti(para).is_empty())
}

fn tratti(para: &Para) -> Vec<&Inline> {
    para.c
        .iter()
        .filter(|c| !matches!(c, Inline::Text { x, .. } if x.is_empty()))
        .collect()
}

/// Ciò che due blocchi hanno in comune per essere lo stesso: se è una tabella,
/// e tutto il testo.
fn chiave(blocco: &Block) -> (bool, String) {
    fn scrivi(blocco: &Block, out: &mut String) {
        match blocco {
            Block::Para(para) => out.push_str(&testo(para)),
            Block::Table(table) => {
                for cell in table.rows.iter().flat_map(|row| &row.cells) {
                    cell.blocks.iter().for_each(|b| scrivi(b, out));
                }
            }
        }
    }
    let mut out = String::new();
    scrivi(blocco, &mut out);
    (matches!(blocco, Block::Table(_)), out)
}

fn testo(para: &Para) -> String {
    para.c
        .iter()
        .filter_map(|c| match c {
            Inline::Text { x, .. } => Some(x.as_str()),
            Inline::Atom { .. } => None,
        })
        .collect()
}

/// Perché `docx[i]` e `odt[j]`, i primi che non si accoppiano, non si
/// accoppiano.
fn perche(
    docx: &[Block],
    odt: &[Voce],
    i: usize,
    j: usize,
    dove_docx: &[usize],
    dove_odt: &[usize],
) -> Motivo {
    let a: Vec<_> = docx.iter().map(chiave).collect();
    let b: Vec<_> = odt.iter().map(|voce| chiave(&voce.blocco)).collect();
    let (qui_docx, qui_odt) = (posto(dove_docx, i), posto(dove_odt, j));
    // Il prossimo blocco che i due lati hanno in comune: ciò che sta prima è
    // di un lato soltanto, o diverso.
    let (x, y) = diff::common(&a[i..], &b[j..])
        .first()
        .copied()
        .unwrap_or((a.len() - i, b.len() - j));
    let scorre = |lato: &[(bool, String)], da: usize, quanti: usize| {
        (da > 0 && lato[da - 1] == lato[da + quanti - 1])
            || lato.get(da + quanti) == Some(&lato[da])
    };
    match (x, y) {
        (0, 0) => Motivo::Struttura {
            docx: qui_docx,
            odt: qui_odt,
        },
        (x, 0) if scorre(&a, i, x) => Motivo::Ambiguo {
            docx: qui_docx,
            odt: qui_odt,
        },
        (0, y) if scorre(&b, j, y) => Motivo::Ambiguo {
            docx: qui_docx,
            odt: qui_odt,
        },
        (_, 0) => Motivo::SoloDocx { docx: qui_docx },
        (0, _) => Motivo::SoloOdt { odt: qui_odt },
        _ if a[i].0 != b[j].0 => Motivo::Struttura {
            docx: qui_docx,
            odt: qui_odt,
        },
        _ => Motivo::Testo {
            docx: qui_docx,
            odt: qui_odt,
        },
    }
}

/// Due blocchi con la stessa chiave: struttura e oggetti.
fn confronta(
    docx: &Block,
    voce: &Voce,
    dove_docx: &[usize],
    dove_odt: &[usize],
) -> Result<Coppia, Motivo> {
    let mut out = coppia(voce.origine);
    // Di una voce d'indice contano le parole: è chiusa, e nel pacchetto porta
    // i segni del campo che la genera.
    if voce.origine == Origine::Indice {
        return Ok(out);
    }
    let struttura = || Motivo::Struttura {
        docx: dove_docx.to_vec(),
        odt: dove_odt.to_vec(),
    };
    match (docx, &voce.blocco) {
        (Block::Para(a), Block::Para(b)) => {
            if testo(a) != testo(b) {
                return Err(Motivo::Testo {
                    docx: dove_docx.to_vec(),
                    odt: dove_odt.to_vec(),
                });
            }
            if !stesso_ruolo(a.role, b.role) {
                return Err(struttura());
            }
            let oggetto = |specie| Motivo::Oggetto {
                docx: dove_docx.to_vec(),
                odt: dove_odt.to_vec(),
                specie,
            };
            (out.oggetti, out.nascosti) = oggetti(a, b).map_err(oggetto)?;
        }
        (Block::Table(a), Block::Table(b)) => {
            out.righe = righe(a, b, dove_docx, dove_odt, &struttura)?;
        }
        _ => return Err(struttura()),
    }
    Ok(out)
}

/// Una citazione è un nome di stile, che i due formati non hanno uguale: per
/// la struttura è un corpo.
fn stesso_ruolo(a: Role, b: Role) -> bool {
    let nudo = |role| match role {
        Role::Quote => Role::Body,
        role => role,
    };
    nudo(a) == nudo(b)
}

fn righe(
    docx: &Table,
    odt: &Table,
    dove_docx: &[usize],
    dove_odt: &[usize],
    struttura: &dyn Fn() -> Motivo,
) -> Result<Vec<Vec<Cella>>, Motivo> {
    if docx.rows.len() != odt.rows.len() {
        return Err(struttura());
    }
    let mut out = Vec::new();
    for (r, (a, b)) in docx.rows.iter().zip(&odt.rows).enumerate() {
        let mut celle = Vec::new();
        let mut vere = b.cells.iter().enumerate();
        for (c, cella) in a.cells.iter().enumerate() {
            if coperta(cella).ok_or_else(struttura)? {
                if !cella.blocks.iter().all(vuoto) {
                    return Err(struttura());
                }
                celle.push(Cella::Coperta);
                continue;
            }
            let (k, vera) = vere.next().ok_or_else(struttura)?;
            if cella.span != vera.span {
                return Err(struttura());
            }
            let voci: Vec<Voce> = vera
                .blocks
                .iter()
                .enumerate()
                .map(|(n, blocco)| Voce {
                    origine: Origine::Blocco(n),
                    blocco: blocco.clone(),
                })
                .collect();
            let da = |prima: &[usize], cella| [prima, &[r, cella]].concat();
            let coppie = allinea(&cella.blocks, &voci, &da(dove_docx, c), &da(dove_odt, k))?;
            celle.push(Cella::Vera(k, coppie));
        }
        if vere.next().is_some() {
            return Err(struttura());
        }
        out.push(celle);
    }
    Ok(out)
}

/// La cella continua quella sopra; `None` se i suoi dati non si leggono.
fn coperta(cella: &Cell) -> Option<bool> {
    let nuda: wordcraft_doc::Cell = blob::decode(cella.k.as_deref()?).ok()?;
    Some(nuda.props.vmerge == VMerge::Continue)
}

/// Che cosa è un oggetto per i due lati.
#[derive(Clone, Debug, PartialEq)]
enum Natura {
    /// Un segnalibro o un riferimento, col suo nome: il suo inizio o la fine.
    Segnalibro {
        nome: String,
        fine: bool,
    },
    /// Un commento: il suo inizio o la fine.
    Commento {
        fine: bool,
    },
    /// Un campo e il testo che mostra.
    Campo(String),
    /// Una forma, con o senza testo: i due lati non danno lo stesso nome a
    /// una forma che ne porta.
    Forma,
    Altro(AtomKind),
}

impl Natura {
    fn di(kind: AtomKind) -> Natura {
        match kind {
            AtomKind::Shape | AtomKind::TextBox => Natura::Forma,
            altro => Natura::Altro(altro),
        }
    }
}

/// Un oggetto dell'`.odt`: il punto del testo, il posto fra i tratti, la
/// specie e ciò che il pacchetto ne può mostrare.
struct Oggetto {
    punto: usize,
    posto: usize,
    specie: AtomKind,
    misura: Option<(f32, f32)>,
    attesi: Vec<Natura>,
    trovati: usize,
}

/// Quanto due misure in punti possono differire ed essere la stessa: i due
/// formati le arrotondano a modo loro.
const TOLLERANZA: f32 = 1.0;

fn misura(tratto: &Inline) -> Option<(f32, f32)> {
    match tratto {
        Inline::Atom {
            w: Some(w),
            h: Some(h),
            ..
        } => Some((*w, *h)),
        _ => None,
    }
}

fn stessa_misura(a: Option<(f32, f32)>, b: Option<(f32, f32)>) -> bool {
    matches!((a, b), (Some(a), Some(b))
        if (a.0 - b.0).abs() <= TOLLERANZA && (a.1 - b.1).abs() <= TOLLERANZA)
}

type Accoppiati = (Vec<usize>, Vec<(usize, AtomKind)>);

/// Accoppia gli oggetti di due paragrafi con lo stesso testo; l'errore è la
/// specie di quello che non torna.
fn oggetti(docx: &Para, odt: &Para) -> Result<Accoppiati, AtomKind> {
    let mut dell_odt = Vec::new();
    let mut punto = 0;
    for (posto, tratto) in odt.c.iter().enumerate() {
        match tratto {
            Inline::Text { x, .. } => punto += x.len(),
            Inline::Atom { kind, .. } => dell_odt.push(Oggetto {
                punto,
                posto,
                specie: *kind,
                misura: misura(tratto),
                attesi: attesi(tratto).ok_or(*kind)?,
                trovati: 0,
            }),
        }
    }
    let quanti: Vec<usize> = dell_odt.iter().map(|o| o.attesi.len()).collect();
    let mut accoppiati = Vec::new();
    punto = 0;
    for tratto in &docx.c {
        let kind = match tratto {
            Inline::Text { x, .. } => {
                punto += x.len();
                continue;
            }
            Inline::Atom { kind, .. } => *kind,
        };
        let cercata = natura(tratto).ok_or(kind)?;
        // Allo stesso punto l'ordine non conta: il segno di un segnalibro può
        // passare dall'altra parte di un'immagine. Conta che cosa è, e fra
        // più oggetti della stessa natura la misura; se non basta, non si
        // tira a indovinare.
        let mut candidati: Vec<usize> = (0..dell_odt.len())
            .filter(|&n| dell_odt[n].punto == punto && dell_odt[n].attesi.contains(&cercata))
            .collect();
        if candidati.len() > 1 {
            candidati.retain(|&n| stessa_misura(dell_odt[n].misura, misura(tratto)));
        }
        let [scelto] = candidati[..] else {
            return Err(kind);
        };
        let oggetto = &mut dell_odt[scelto];
        let n = oggetto
            .attesi
            .iter()
            .position(|natura| *natura == cercata)
            .expect("il candidato la aspetta");
        oggetto.attesi.remove(n);
        oggetto.trovati += 1;
        accoppiati.push((oggetto.posto, oggetto.punto, cercata));
    }
    let mut nascosti = Vec::new();
    for (oggetto, quanti) in dell_odt.iter().zip(quanti) {
        if oggetto.trovati == quanti && quanti > 0 {
            continue;
        }
        // Visto a metà, o uguale a uno visto allo stesso punto: non si sa
        // quale dei due il pacchetto mostri.
        if oggetto.trovati > 0
            || oggetto.attesi.iter().any(|natura| {
                accoppiati
                    .iter()
                    .any(|(_, punto, visto)| *punto == oggetto.punto && visto == natura)
            })
        {
            return Err(oggetto.specie);
        }
        nascosti.push((oggetto.posto, oggetto.specie));
    }
    Ok((
        accoppiati.into_iter().map(|(posto, ..)| posto).collect(),
        nascosti,
    ))
}

/// Che cosa è un oggetto del pacchetto; `None` se i suoi dati non si leggono.
fn natura(tratto: &Inline) -> Option<Natura> {
    let Inline::Atom { k, kind, label, .. } = tratto else {
        return None;
    };
    let keep: AtomKeep = blob::decode(k.as_deref()?).ok()?;
    Some(match keep.object {
        InlineObject::BookmarkStart { name } => Natura::Segnalibro {
            nome: name,
            fine: false,
        },
        InlineObject::BookmarkEnd { name } => Natura::Segnalibro {
            nome: name,
            fine: true,
        },
        InlineObject::CommentStart { .. } => Natura::Commento { fine: false },
        InlineObject::CommentEnd { .. } => Natura::Commento { fine: true },
        InlineObject::Field { .. } => Natura::Campo(read::label(label)),
        _ => Natura::di(*kind),
    })
}

/// Ciò che un oggetto dell'`.odt` diventa nel pacchetto, quando ci arriva;
/// `None` se i suoi dati non si leggono.
fn attesi(tratto: &Inline) -> Option<Vec<Natura>> {
    let Inline::Atom { k, kind, label, .. } = tratto else {
        return None;
    };
    let key: AtomKey = blob::decode(k.as_deref()?).ok()?;
    let tree = xml::single_element(key.xml.as_bytes())?;
    let e = tree.element(tree.root)?;
    let segnalibro = |fine| Natura::Segnalibro {
        nome: e.attr("text:name").unwrap_or_default().to_string(),
        fine,
    };
    Some(match e.name.as_str() {
        "text:bookmark" | "text:reference-mark" => vec![segnalibro(false), segnalibro(true)],
        "text:bookmark-start" | "text:reference-mark-start" => vec![segnalibro(false)],
        "text:bookmark-end" | "text:reference-mark-end" => vec![segnalibro(true)],
        // Con un nome il commento copre un tratto, che finisce al suo
        // `office:annotation-end`.
        "office:annotation" if e.attr("office:name").is_some() => {
            vec![Natura::Commento { fine: false }]
        }
        "office:annotation" => vec![
            Natura::Commento { fine: false },
            Natura::Commento { fine: true },
        ],
        "office:annotation-end" => vec![Natura::Commento { fine: true }],
        // Una numerazione a cui altri rimandano è un campo dentro un
        // segnalibro.
        "text:sequence" => {
            let mut out = vec![Natura::Campo(label.clone())];
            if let Some(nome) = e.attr("text:ref-name") {
                out.extend([false, true].map(|fine| Natura::Segnalibro {
                    nome: nome.to_string(),
                    fine,
                }));
            }
            out
        }
        // Una variabile che prende un valore e lo mostra: due campi, il primo
        // senza testo.
        "text:variable-set" => vec![Natura::Campo(String::new()), Natura::Campo(label.clone())],
        // Una voce dell'indice analitico: un campo che non si vede.
        "text:alphabetical-index-mark" | "text:alphabetical-index-mark-start" => {
            vec![Natura::Campo(String::new())]
        }
        _ if *kind == AtomKind::Marker => Vec::new(),
        _ if *kind == AtomKind::Field => vec![Natura::Campo(label.clone())],
        _ => vec![Natura::di(*kind)],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Con due paragrafi uguali il confronto dei testi accetta anche la mappa
    /// scambiata: la prova coi numeri no, nemmeno dentro una cella.
    #[test]
    fn i_numeri_vedono_una_mappa_falsa_fra_paragrafi_uguali() {
        let vuoto = crate::odt::blank().unwrap();
        let (_, doc) = crate::odt::parse(&vuoto).unwrap();
        let content = String::from_utf8(doc.content.source).unwrap();
        let da = content.find("<office:text").unwrap();
        let da = da + content[da..].find('>').unwrap() + 1;
        let a = content.find("</office:text>").unwrap();
        let corpo = "<text:p>x</text:p><text:p>x</text:p><table:table><table:table-column/>\
            <table:table-row><table:table-cell><text:p>y</text:p><text:p>y</text:p>\
            </table:table-cell></table:table-row></table:table><text:p/>";
        let content = [&content[..da], corpo, &content[a..]].concat();
        let odt = package::replace(&vuoto, &[(package::CONTENT, content.as_bytes())], &[]).unwrap();

        let (_, doc) = crate::odt::parse(&odt).unwrap();
        let Esito::Completa(vera) = corrispondenza(&odt).unwrap() else {
            panic!("la mappa");
        };
        assert_eq!(numeri(&odt, &doc, &vera), Ok(None));
        let mut falsa = vera.clone();
        falsa.swap(0, 1);
        assert_eq!(numeri(&odt, &doc, &falsa), Ok(Some(vec![0])));
        let mut falsa = vera;
        let Cella::Vera(_, dentro) = &mut falsa[2].righe[0][0] else {
            panic!("la cella");
        };
        dentro.swap(0, 1);
        assert_eq!(numeri(&odt, &doc, &falsa), Ok(Some(vec![2, 0, 0, 0])));
    }
}
