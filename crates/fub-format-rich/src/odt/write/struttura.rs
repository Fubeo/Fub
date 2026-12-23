//! I blocchi di un contenitore (il corpo, una cella) riscritti dove cambiano:
//! paragrafi aggiunti, tolti, divisi, fusi e spostati, voci d'elenco comprese.
//!
//! Il contenitore si legge come una fila di [`Pezzo`]: i blocchi, ognuno con
//! gli elementi `text:list` e `text:list-item` che lo contengono, e i byte
//! fissi fra loro. Chi salva dice in che ordine li vuole ([`Uscita`]): un pezzo
//! che resta al suo posto è un'àncora, e fra due àncore che erano vicine nessun
//! byte cambia. Dove manca un pezzo o ne arriva uno si riscrive soltanto ciò
//! che sta fra le due àncore: i paragrafi nuovi, i byte fissi che c'erano, e i
//! tag degli elenchi che portano da un'àncora all'altra.
//!
//! Gli elenchi si riconoscono dall'elemento, non dal tag: due elenchi uguali
//! restano due. Un elenco diviso si riapre senza il suo `xml:id` e continua la
//! numerazione.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

use wordcraft_doc::numbering::Level as Livello;

use super::markup::{layers, style_attr};
use super::{keep_last_space, Base, Plan, Writer};
use crate::odt::keys::{self, name_of, opening, AtomKey, Level, ParaKey, RunKey};
use crate::odt::numeri::Conti;
use crate::odt::read;
use crate::odt::styles::{Opachi, PageStart, ParaChange, ParaProps, Styles, TextProps};
use crate::odt::xml::{NodeId, Tree};
use crate::projection::{Align, Inline, Look, Mark, Para, Role, COLOR_AUTO};
use crate::{blob, RichError};

mod liste;
mod veste;

pub(crate) use veste::segno_detto;

/// Un pezzo del contenuto di un contenitore.
#[derive(Clone, Debug)]
pub(crate) struct Pezzo {
    pub span: Range<usize>,
    /// L'elemento del blocco; `None` per i byte fissi.
    pub nodo: Option<NodeId>,
    /// Gli elenchi che contengono il blocco, dal più esterno: ognuno col suo
    /// `text:list` e la sua voce.
    pub catena: Vec<(NodeId, NodeId)>,
    /// Il blocco è il primo della sua voce.
    pub apre: bool,
    /// L'elenco del pacchetto in cui il blocco ha il suo numero, e il livello.
    pub numero: Option<(u32, u8)>,
}

/// Il corpo o una cella, coi suoi pezzi nell'ordine.
#[derive(Clone, Debug)]
pub(crate) struct Contenitore {
    pub nodo: NodeId,
    pub dentro: Range<usize>,
    pub pezzi: Vec<Pezzo>,
    /// Una cella che tiene un valore, e il testo che lo mostrava è cambiato:
    /// da qui in poi è testo.
    pub senza_valore: bool,
}

impl Contenitore {
    /// Il corpo del documento.
    pub fn corpo(base: &Base) -> Option<Contenitore> {
        let tree = base.content;
        let nodo = tree
            .child(tree.root, "office:body")
            .and_then(|body| tree.child(body, "office:text"))?;
        let da: HashMap<usize, NodeId> = (tree.nodes.iter().enumerate())
            .filter(|(id, _)| di_blocco(tree.name(*id)))
            .map(|(id, nodo)| (nodo.span.start, id))
            .collect();
        let mut pezzi = Vec::new();
        for unit in &base.body.units {
            match unit {
                read::Unit::Fixed(span) => pezzi.push(Pezzo {
                    span: span.clone(),
                    nodo: None,
                    catena: Vec::new(),
                    apre: false,
                    numero: None,
                }),
                read::Unit::Blocks { span, .. } => scendi(
                    tree,
                    *da.get(&span.start)?,
                    &mut Vec::new(),
                    &mut false,
                    &mut pezzi,
                ),
            }
        }
        Some(Contenitore {
            nodo,
            dentro: base.body.inner.clone(),
            pezzi,
            senza_valore: false,
        })
    }

    /// Il tag della cella che perde il suo valore. Una cella senza contenuto
    /// lo riscrive chi le dà il primo.
    fn tag_nuovo(&self, tree: &Tree) -> Option<(Range<usize>, String)> {
        let open = tree.element(self.nodo)?.open.clone();
        let tag = String::from_utf8_lossy(&tree.source[open.clone()]).into_owned();
        (self.senza_valore && open != tree.nodes[self.nodo].span)
            .then(|| (open, senza_valore(&tag)))
    }

    /// Una cella.
    pub fn cella(tree: &Tree, nodo: NodeId) -> Contenitore {
        let mut pezzi = Vec::new();
        for (id, e) in tree.elements(nodo) {
            if di_blocco(&e.name) {
                scendi(tree, id, &mut Vec::new(), &mut false, &mut pezzi);
            }
        }
        Contenitore {
            nodo,
            dentro: read::inner(tree, nodo),
            pezzi,
            senza_valore: false,
        }
    }
}

/// Il tag di una cella senza il valore che teneva accanto al testo.
fn senza_valore(tag: &str) -> String {
    let Some((nome, mut attrs)) = keys::tag(tag) else {
        return tag.to_string();
    };
    attrs.retain(|(k, _)| !di_valore(k));
    keys::rebuild(&nome, &attrs)
}

/// Gli attributi che dicono il valore di una cella e il suo tipo.
pub(crate) fn di_valore(attributo: &str) -> bool {
    attributo.starts_with("calcext:")
        || matches!(
            attributo,
            "office:value-type"
                | "office:value"
                | "office:currency"
                | "office:date-value"
                | "office:time-value"
                | "office:boolean-value"
                | "office:string-value"
        )
}

fn di_blocco(name: &str) -> bool {
    matches!(name, "text:p" | "text:h" | "text:list" | "table:table")
}

fn scendi(
    tree: &Tree,
    id: NodeId,
    catena: &mut Vec<(NodeId, NodeId)>,
    apre: &mut bool,
    pezzi: &mut Vec<Pezzo>,
) {
    if tree.name(id) != "text:list" {
        pezzi.push(Pezzo {
            span: tree.nodes[id].span.clone(),
            nodo: Some(id),
            catena: catena.clone(),
            apre: std::mem::take(apre),
            numero: None,
        });
        return;
    }
    for (voce, _) in tree.elements(id) {
        catena.push((id, voce));
        let mut apre = true;
        for (figlio, e) in tree.elements(voce) {
            if di_blocco(&e.name) {
                scendi(tree, figlio, catena, &mut apre, pezzi);
                apre = false;
            }
        }
        catena.pop();
    }
}

/// Un blocco del contenitore com'è voluto.
#[derive(Clone, Debug)]
pub(crate) enum Uscita {
    /// Il pezzo con questo numero, al suo posto e com'era.
    Resta(usize),
    Scritta(Box<Scritta>),
}

#[derive(Clone, Debug)]
pub(crate) struct Scritta {
    /// Il pezzo di cui prende il posto, se i suoi elenchi non cambiano.
    pub posto: Option<usize>,
    /// Il pezzo del file da cui viene: i byte fissi che gli stavano dopo
    /// restano dopo. `None` per un paragrafo nuovo, che sta con quello prima.
    pub ancora: Option<usize>,
    /// Aggiunta fra due paragrafi che ci sono ancora: se fra loro finisce o
    /// comincia una sezione, sta fuori.
    pub libera: bool,
    pub forma: Forma,
    pub lista: Lista,
    pub cosa: Cosa,
}

/// Un tratto con l'aspetto detto per intero, e gli attributi che il codec non
/// legge e che il suo paragrafo gli dava.
pub(crate) type Tratto = (Inline, Rc<Opachi>);

/// Il contenuto di un paragrafo.
#[derive(Clone, Debug)]
pub(crate) enum Cosa {
    /// I byte del pezzo, tranne il tag; accanto, ciò che mostra.
    Grezzo(usize, Box<Para>),
    /// Il paragrafo della proiezione coi suoi dati, nello stesso tag.
    Proiettato(Box<Para>),
    /// Tratti con l'aspetto detto per intero.
    Tratti(Vec<Tratto>),
}

/// Gli elenchi attorno a un paragrafo.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Lista {
    Nessuna,
    /// Quelli di questo pezzo, nella sua stessa voce.
    Propria(usize),
    /// Una voce nuova dell'elenco `num` del pacchetto.
    Voce {
        num: u32,
        livello: u8,
    },
    /// La stessa voce del paragrafo prima, senza un numero suo.
    Continua,
}

/// Il tag e lo stile di un paragrafo.
#[derive(Clone, Debug, Default)]
pub(crate) struct Forma {
    /// Il paragrafo del file di cui riprende il tag.
    pub da: Option<NodeId>,
    /// Quel tag è il suo, con tutti gli attributi: una copia ne ha soltanto lo
    /// stile.
    pub propria: bool,
    pub stile: Option<Stile>,
    pub cambio: ParaChange,
    /// L'inizio di pagina che lo stile deve dire: `None` lascia com'è.
    pub pagina: Option<Option<PageStart>>,
    /// L'aspetto del segno di un paragrafo vuoto, detto per intero.
    pub segno: Option<(Vec<Mark>, Look)>,
}

/// Uno stile comune da dare al paragrafo.
#[derive(Clone, Debug)]
pub(crate) struct Stile {
    /// Il nome nel file; `None` è un paragrafo senza stile.
    pub nome: Option<String>,
    /// Il livello del titolo, da 1; `None` se non è un titolo.
    pub titolo: Option<u8>,
    /// Come si scrive se il file non lo ha.
    pub nuovo: Option<StileNuovo>,
}

#[derive(Clone, Debug)]
pub(crate) struct StileNuovo {
    pub mostrato: String,
    pub testo: TextProps,
    pub para: ParaProps,
    pub align: Option<Align>,
    pub con_il_prossimo: bool,
    pub contestuale: bool,
    /// Lo spazio in più fra le lettere, in punti.
    pub spaziatura: Option<f32>,
    pub crenatura: Option<bool>,
}

/// Un contenitore con ciò che deve contenere.
pub(crate) struct Voluto<'a> {
    pub contenitore: &'a Contenitore,
    pub uscite: &'a [Uscita],
    /// Il carattere e la dimensione del testo a cui nessuno stile li dice.
    pub predefinito: &'a Look,
}

/// Ciò che chi salva riceve.
pub(crate) struct Scritto {
    pub content: Vec<u8>,
    pub styles: Option<Vec<u8>>,
    /// Per ogni contenitore, ciò che ogni [`Uscita::Scritta`] deve mostrare.
    pub expected: Vec<Vec<Option<Para>>>,
}

/// Dove si è fermata la scrittura: il contenitore, l'uscita e perché.
pub(crate) type Errore = (usize, usize, RichError);

/// Riscrive i contenitori dati. `livelli` dà i livelli degli elenchi del
/// pacchetto, per quelli che il file non ha.
pub(crate) fn contenitori(
    base: &Base,
    voluti: &[Voluto],
    livelli: &dyn Fn(u32) -> Vec<Livello>,
) -> Result<Scritto, Errore> {
    // Un elenco che riprende dopo un altro nomina il suo `xml:id`: quali ne
    // hanno bisogno e non lo hanno si sa soltanto scrivendo.
    let mut presi = HashSet::new();
    super::ids_in(&base.content.source, &mut presi);
    let mut nomi: HashMap<Chi, String> = HashMap::new();
    let gruppi = Gruppi::di(base, voluti);
    loop {
        let mut manca = HashSet::new();
        let esito = prova(base, voluti, livelli, &gruppi, &nomi, &mut manca);
        manca.retain(|chi| !nomi.contains_key(chi));
        if manca.is_empty() {
            return esito;
        }
        for chi in manca {
            let nome = (1..)
                .map(|n| format!("fub-list{n}"))
                .find(|nome| !presi.contains(nome))
                .expect("a free name");
            presi.insert(nome.clone());
            nomi.insert(chi, nome);
        }
    }
}

fn prova(
    base: &Base,
    voluti: &[Voluto],
    livelli: &dyn Fn(u32) -> Vec<Livello>,
    gruppi: &Gruppi,
    nomi: &HashMap<Chi, String>,
    manca: &mut HashSet<Chi>,
) -> Result<Scritto, Errore> {
    let mut writer = Writer::new(base);
    writer.scripts = true;
    let mut splices = Vec::new();
    let mut expected = Vec::new();
    let mut elenchi = HashMap::new();
    for (n, voluto) in voluti.iter().enumerate() {
        let mut lavoro = Lavoro {
            writer: &mut writer,
            tree: base.content,
            pezzi: &voluto.contenitore.pezzi,
            livelli,
            gruppi,
            elenchi: &mut elenchi,
            nomi,
            manca: &mut *manca,
            pila: Vec::new(),
            aperti: HashSet::new(),
            visti: HashSet::new(),
            ultima: None,
            nominati: BTreeMap::new(),
            chiuso: None,
            nuovi: 0,
            sezione: false,
            segue: None,
            predefinito: voluto.predefinito,
        };
        let (nuovi, attesi) = lavoro
            .contenitore(voluto)
            .map_err(|(i, errore)| (n, i, errore))?;
        splices.extend(nuovi);
        splices.extend(voluto.contenitore.tag_nuovo(base.content));
        expected.push(attesi);
    }
    let fine = |errore| (0, 0, errore);
    splices.extend(writer.auto_splice().map_err(fine)?);
    Ok(Scritto {
        content: super::innesta(base.content, splices).map_err(fine)?,
        styles: writer.styles_part().map_err(fine)?,
        expected,
    })
}

/// Un elenco o una voce: quelli del file sono il loro elemento.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Chi {
    Nodo(NodeId),
    Nuovo(usize),
    /// L'elenco del pacchetto con questo numero, che il file non ha.
    Elenco(u32),
}

/// Quali elenchi del file contano insieme: ognuno è il suo primo `text:list`,
/// e con lui tutti i numeri che il pacchetto gli dà.
#[derive(Default)]
struct Gruppi {
    capo: HashMap<NodeId, NodeId>,
    numeri: HashMap<u32, NodeId>,
}

impl Gruppi {
    fn di(base: &Base, voluti: &[Voluto]) -> Gruppi {
        let conti = Conti::di(base.content, base.styles_tree);
        let mut numeri = HashMap::new();
        for pezzo in voluti.iter().flat_map(|v| &v.contenitore.pezzi) {
            if let (Some((num, _)), Some((lista, _))) = (pezzo.numero, pezzo.catena.first()) {
                let capo = conti.capo.get(lista).unwrap_or(lista);
                numeri.entry(num).or_insert(*capo);
            }
        }
        Gruppi {
            capo: conti.capo,
            numeri,
        }
    }

    fn numero(&self, num: u32) -> Chi {
        (self.numeri.get(&num)).map_or(Chi::Elenco(num), |capo| Chi::Nodo(*capo))
    }

    fn lista(&self, lista: Chi) -> Chi {
        match lista {
            Chi::Nodo(nodo) => Chi::Nodo(self.capo.get(&nodo).copied().unwrap_or(nodo)),
            altro => altro,
        }
    }
}

/// Un livello aperto.
#[derive(Clone, Debug)]
struct Aperto {
    lista: Chi,
    tag: String,
    voce: Chi,
    tag_voce: String,
    /// L'elenco del pacchetto, saputo dal livello più esterno.
    num: Option<u32>,
}

const VOCE: &str = "<text:list-item>";

struct Lavoro<'w, 'b, 'a> {
    writer: &'w mut Writer<'b>,
    tree: &'a Tree,
    pezzi: &'a [Pezzo],
    livelli: &'a dyn Fn(u32) -> Vec<Livello>,
    gruppi: &'w Gruppi,
    /// Gli elenchi del pacchetto già scritti con uno stile nuovo.
    elenchi: &'w mut HashMap<u32, String>,
    /// Gli `xml:id` da dare agli elenchi che non lo hanno.
    nomi: &'w HashMap<Chi, String>,
    /// Quelli a cui servirebbe.
    manca: &'w mut HashSet<Chi>,
    pila: Vec<Aperto>,
    /// Gli elenchi di cui si è già scritto il tag.
    aperti: HashSet<Chi>,
    /// Gli elenchi che contano insieme già cominciati, l'ultimo col suo stile,
    /// e di chi è ogni `xml:id` nei tag scritti.
    visti: HashSet<Chi>,
    ultima: Option<(Chi, Option<String>)>,
    nominati: BTreeMap<String, Chi>,
    /// Il tag dell'elenco di primo livello appena chiuso, se da allora non si
    /// è scritto altro.
    chiuso: Option<String>,
    nuovi: usize,
    /// Si è riscritto l'inizio di una sezione, e ancora nessun blocco.
    sezione: bool,
    /// Il pezzo che resta dopo il tratto che si riscrive.
    segue: Option<usize>,
    predefinito: &'a Look,
}

type Fatti = (Vec<(Range<usize>, String)>, Vec<Option<Para>>);

impl Lavoro<'_, '_, '_> {
    fn contenitore(&mut self, voluto: &Voluto) -> Result<Fatti, (usize, RichError)> {
        let uscite = voluto.uscite;
        let mut splices = Vec::new();
        let mut attesi = Vec::new();
        // Il pezzo a cui un'uscita sta ferma.
        let fermo = |uscita: &Uscita| match uscita {
            Uscita::Resta(p) => Some(*p),
            Uscita::Scritta(s) => s.posto.filter(|p| s.lista == Lista::Propria(*p)),
        };
        let mut prima: Option<usize> = None;
        let mut i = 0;
        loop {
            // Le uscite fino alla prossima ferma.
            let da = i;
            while i < uscite.len() && fermo(&uscite[i]).is_none() {
                i += 1;
            }
            let qui = i.min(uscite.len().saturating_sub(1));
            let dopo = uscite.get(i).and_then(fermo);
            let primo = prima.map_or(0, |p| p + 1);
            let ultimo = dopo.unwrap_or(self.pezzi.len());
            if ultimo < primo {
                return Err((qui, RichError::Fidelity));
            }
            let mancano = self.pezzi[primo..ultimo].iter().any(|p| p.nodo.is_some());
            if i > da || mancano {
                let dentro = &voluto.contenitore.dentro;
                let inizio = prima.map_or(dentro.start, |p| self.pezzi[p].span.end);
                let fine = dopo.map_or(dentro.end, |p| self.pezzi[p].span.start);
                self.segue = dopo;
                self.pila = prima.map_or(Vec::new(), |p| self.catena(p));
                let mut out = String::new();
                self.tratto(
                    &uscite[da..i],
                    da,
                    primo..ultimo,
                    prima.is_none(),
                    &mut out,
                    &mut attesi,
                )?;
                match dopo {
                    Some(p) => self.raggiungi(p, &mut out).map_err(|e| (qui, e))?,
                    None => self.chiudi(0, &mut out),
                }
                splices.push(self.innesto(voluto.contenitore, inizio..fine, out));
            }
            let Some(p) = dopo else { break };
            // Il tag di un elenco che comincia nei byte fermi: se se n'è già
            // scritto un pezzo prima, o qualcuno lo deve nominare, cambia.
            if i == da && !mancano {
                splices.extend(self.comincia(prima, p).map_err(|e| (qui, e))?);
            }
            for (lista, _) in &self.pezzi[p].catena {
                self.aperti.insert(Chi::Nodo(*lista));
            }
            self.chiuso = None;
            self.sezione = false;
            match &uscite[i] {
                Uscita::Resta(_) => attesi.push(None),
                Uscita::Scritta(scritta) => {
                    let mut out = String::new();
                    let catena = self.catena(p);
                    let para = self
                        .paragrafo(scritta, &catena, self.pezzi[p].apre, &mut out)
                        .map_err(|errore| (i, errore))?;
                    splices.push((self.pezzi[p].span.clone(), out));
                    attesi.push(Some(para));
                }
            }
            prima = Some(p);
            i += 1;
        }
        Ok((splices, attesi))
    }

    /// Il tag dell'elenco di primo livello che il pezzo `p` comincia, se nei
    /// byte che restano non può stare com'è.
    fn comincia(
        &mut self,
        prima: Option<usize>,
        p: usize,
    ) -> Result<Option<(Range<usize>, String)>, RichError> {
        let di = |p: usize| self.pezzi[p].catena.first().map(|(lista, _)| *lista);
        let Some(lista) = di(p).filter(|lista| prima.and_then(di) != Some(*lista)) else {
            return Ok(None);
        };
        let aperto = self.catena(p).swap_remove(0);
        self.pila.clear();
        self.chiuso = None;
        let tag = self.tag_di_lista(&aperto)?;
        let span = &self.tree.element(lista).ok_or(RichError::Fidelity)?.open;
        let com_era = opening(&self.grezzo(span.clone()));
        Ok((tag != com_era).then(|| (span.clone(), tag)))
    }

    /// Porta gli elenchi aperti a quelli del pezzo che resta. I suoi byte
    /// chiudono poi le voci coi loro nomi, che devono essere gli stessi.
    fn raggiungi(&mut self, p: usize, out: &mut String) -> Result<(), RichError> {
        let catena = self.catena_di(p)?;
        let vera = self.catena(p);
        if (catena.iter().zip(&vera)).any(|(a, b)| name_of(&a.tag_voce) != name_of(&b.tag_voce)) {
            return Err(RichError::Codec("odt: a list item of another kind".into()));
        }
        self.porta(catena, out).map(|_| ())
    }

    /// La sostituzione nel contenitore, che può essere un elemento vuoto.
    fn innesto(
        &self,
        contenitore: &Contenitore,
        dove: Range<usize>,
        testo: String,
    ) -> (Range<usize>, String) {
        let span = self.tree.nodes[contenitore.nodo].span.clone();
        let open = &self
            .tree
            .element(contenitore.nodo)
            .expect("an element")
            .open;
        if *open != span {
            return (dove, testo);
        }
        let mut tag = self.grezzo(span.clone());
        if contenitore.senza_valore {
            tag = senza_valore(&tag);
        }
        let testo = format!("{}{testo}</{}>", opening(&tag), name_of(&tag));
        (span, testo)
    }

    /// Le uscite fra due àncore, con i byte fissi che stavano lì.
    fn tratto(
        &mut self,
        uscite: &[Uscita],
        da: usize,
        pezzi: Range<usize>,
        in_testa: bool,
        out: &mut String,
        attesi: &mut Vec<Option<Para>>,
    ) -> Result<(), (usize, RichError)> {
        let tutti = self.pezzi;
        let mut fissi = (pezzi.clone())
            .filter(|&p| tutti[p].nodo.is_none())
            .peekable();
        // Prima di ogni blocco il file ha soltanto dichiarazioni: un paragrafo
        // nuovo va dopo di loro, davanti al primo che c'era.
        let mut ancora = match in_testa {
            true => (pezzi.clone())
                .find(|&p| tutti[p].nodo.is_some())
                .unwrap_or(pezzi.end),
            false => pezzi.start,
        };
        for (i, uscita) in (da..).zip(uscite) {
            let errore = |errore| (i, errore);
            let Uscita::Scritta(scritta) = uscita else {
                return Err((i, RichError::Fidelity));
            };
            if let Some(p) = scritta.ancora {
                ancora = ancora.max(p.min(pezzi.end));
            }
            // Le sezioni che finiscono lì finiscono prima di lui, e quella che
            // comincia il documento comincia dopo.
            if scritta.libera {
                let comincia = |p: usize, con: &str| {
                    tutti[p].nodo.is_none()
                        && self.tree.source[tutti[p].span.clone()].starts_with(con.as_bytes())
                };
                let vuoto = |p: &usize| {
                    self.tree.source[tutti[*p].span.clone()]
                        .trim_ascii()
                        .is_empty()
                };
                let chiuse = (fissi.clone().filter(|p| !vuoto(p)))
                    .take_while(|&p| comincia(p, "</text:section"))
                    .last();
                let aperta = fissi.clone().find(|&p| comincia(p, "<text:section"));
                ancora = match (chiuse, aperta) {
                    (Some(p), _) => ancora.max(p + 1),
                    (None, Some(p)) if in_testa => ancora.min(p),
                    _ => ancora,
                };
            }
            while let Some(p) = fissi.next_if(|p| *p < ancora) {
                self.fisso(p, out).map_err(errore)?;
            }
            let catena = self.voluta(&scritta.lista).map_err(errore)?;
            let apre = self.porta(catena, out).map_err(errore)?;
            let catena = self.pila.clone();
            let para = self
                .paragrafo(scritta, &catena, apre, out)
                .map_err(errore)?;
            self.chiuso = None;
            self.sezione = false;
            attesi.push(Some(para));
        }
        for p in fissi {
            self.fisso(p, out)
                .map_err(|errore| ((da + uscite.len()).saturating_sub(1), errore))?;
        }
        Ok(())
    }

    fn fisso(&mut self, p: usize, out: &mut String) -> Result<(), RichError> {
        let xml = self.grezzo(self.pezzi[p].span.clone());
        self.chiudi(0, out);
        if !xml.trim().is_empty() {
            self.chiuso = None;
            if xml.starts_with("</text:section") && self.sezione {
                return Err(RichError::Codec("odt: an empty section".into()));
            }
            self.sezione = xml.starts_with("<text:section");
        }
        out.push_str(&xml);
        Ok(())
    }

    fn grezzo(&self, span: Range<usize>) -> String {
        String::from_utf8_lossy(&self.tree.source[span]).into_owned()
    }

    fn tag(&self, nodo: NodeId) -> String {
        String::from_utf8_lossy(self.tree.open_tag(nodo)).into_owned()
    }

    // ── I paragrafi ────────────────────────────────────────────────────────

    /// Un paragrafo dentro gli elenchi dati, e ciò che deve mostrare.
    fn paragrafo(
        &mut self,
        scritta: &Scritta,
        catena: &[Aperto],
        apre: bool,
        out: &mut String,
    ) -> Result<Para, RichError> {
        if let Cosa::Proiettato(para) = &scritta.cosa {
            let piano = self.writer.plan(para, None)?;
            // Il ruolo o lo stile non sono quelli del file.
            if !piano.kept {
                return Err(RichError::Fidelity);
            }
            let mut xml = String::new();
            let atteso = self.writer.para(para, &piano, &mut xml)?;
            keep_last_space(para, &mut xml);
            out.push_str(&xml);
            return Ok(atteso);
        }
        let da = (scritta.forma.da).map(|nodo| self.tag(nodo));
        let (tratti, opachi) = match &scritta.cosa {
            Cosa::Tratti(tratti) => self.opachi(da.as_deref(), &scritta.forma, tratti)?,
            _ => (Vec::new(), None),
        };
        // Un colore automatico sopra quello dello stile non tutti lo leggono.
        let automatico = |tratto: &Inline| match tratto {
            Inline::Text { f, .. } => f.color.as_deref() == Some(COLOR_AUTO),
            Inline::Atom { .. } => false,
        };
        let senza_colore = tratti.iter().any(automatico)
            && (da.as_deref().and_then(keys::tag))
                .and_then(|(_, attrs)| style_attr(&attrs))
                .and_then(|stile| self.writer.styles.get("paragraph", &stile))
                .is_some_and(|def| {
                    def.automatic && (def.text.color.as_deref()).is_some_and(|c| c != COLOR_AUTO)
                });
        let (tag, stile) =
            self.writer
                .veste(da.as_deref(), &scritta.forma, opachi, senza_colore)?;
        let chiave = ParaKey {
            tag: tag.clone(),
            list: (catena.iter())
                .map(|a| Level {
                    list: a.tag.clone(),
                    item: a.tag_voce.clone(),
                    open: apre,
                })
                .collect(),
        };
        let role = read::role(&self.writer.styles, &chiave);
        match &scritta.cosa {
            Cosa::Grezzo(p, para) => {
                let pezzo = &self.pezzi[*p];
                let nodo = pezzo.nodo.ok_or(RichError::Fidelity)?;
                let vecchio = &self.tree.element(nodo).ok_or(RichError::Fidelity)?.open;
                let resto = self.grezzo(vecchio.end..pezzo.span.end);
                out.push_str(&tag);
                match resto.is_empty() {
                    true => out.push_str(&format!("</{}>", name_of(&tag))),
                    false => out.push_str(&resto),
                }
                let styles = &self.writer.styles;
                return Ok(Para {
                    role,
                    align: styles.align(stile.as_deref()),
                    p: styles.layout(stile.as_deref()),
                    s: (role == Role::Body)
                        .then(|| styles.common_of(stile.as_deref()))
                        .flatten()
                        .map(String::into_boxed_str),
                    ..(**para).clone()
                });
            }
            Cosa::Tratti(_) => {}
            Cosa::Proiettato(_) => return Err(RichError::Fidelity),
        }
        let para = Para {
            role,
            locked: false,
            align: None,
            k: None,
            sect: None,
            page: None,
            header: None,
            footer: None,
            p: Default::default(),
            s: None,
            f: Box::default(),
            ins: None,
            del: None,
            c: self.predefiniti(tratti, stile.as_deref()),
        };
        let piano = Plan {
            tag,
            chain: Vec::new(),
            shown: stile.clone(),
            style: stile,
            kept: true,
        };
        let mut xml = String::new();
        let atteso = self.writer.para(&para, &piano, &mut xml)?;
        keep_last_space(&para, &mut xml);
        out.push_str(&xml);
        Ok(atteso)
    }

    /// Gli attributi che il codec non legge restano al testo che li aveva:
    /// quelli di tutti li dice lo stile del paragrafo (`Some` se cambiano), gli
    /// altri un involucro.
    fn opachi(
        &mut self,
        da: Option<&str>,
        forma: &Forma,
        tratti: &[Tratto],
    ) -> Result<(Vec<Inline>, Option<Opachi>), RichError> {
        let Some((_, primi)) = tratti.first() else {
            return Ok((Vec::new(), None));
        };
        let comuni: Opachi = (primi.iter())
            .filter(|uno| tratti.iter().all(|(_, suoi)| suoi.contains(uno)))
            .cloned()
            .collect();
        let mut out = Vec::with_capacity(tratti.len());
        for (tratto, suoi) in tratti {
            let propri: Opachi = (suoi.iter())
                .filter(|uno| !comuni.contains(uno))
                .cloned()
                .collect();
            let mut tratto = tratto.clone();
            if !propri.is_empty() {
                let involucro = self.writer.involucro(&propri);
                match &mut tratto {
                    Inline::Text { k, .. } => {
                        let mut key = match k.as_deref() {
                            Some(k) => blob::decode(k)?,
                            None => RunKey { wrap: Vec::new() },
                        };
                        key.wrap.insert(0, involucro);
                        *k = Some(blob::encode(&key)?);
                    }
                    Inline::Atom { k: Some(k), .. } => {
                        let mut key: AtomKey = blob::decode(k)?;
                        key.wrap.insert(0, involucro);
                        *k = blob::encode(&key)?;
                    }
                    Inline::Atom { k: None, .. } => {}
                }
            }
            out.push(tratto);
        }
        let stile = da
            .and_then(keys::tag)
            .and_then(|(_, attrs)| style_attr(&attrs));
        let ora = match (&forma.da, stile) {
            (Some(_), Some(stile)) => self.writer.styles.opachi(Some(&stile)),
            _ => &[],
        };
        Ok((out, (*comuni != *ora).then_some(comuni)))
    }

    /// Un tratto a cui nessuno diceva il carattere o la dimensione, in un
    /// paragrafo che ne dice uno, li deve dire.
    fn predefiniti(&self, mut tratti: Vec<Inline>, stile: Option<&str>) -> Vec<Inline> {
        let suo = self.writer.styles.text(stile, &[]);
        for tratto in &mut tratti {
            if let Inline::Text { f, .. } = tratto {
                if f.size.is_none() && suo.points().is_some() {
                    f.size = self.predefinito.size;
                }
                if f.font.is_none() && suo.font.is_some() {
                    f.font.clone_from(&self.predefinito.font);
                }
            }
        }
        tratti
    }
}

pub(crate) use super::looks::asian as asiatico;

/// L'aspetto di un tratto del file, coi suoi involucri `k`, detto per intero.
pub(crate) fn aspetto(
    styles: &Styles,
    stile: Option<&str>,
    k: Option<&str>,
) -> Result<TextProps, RichError> {
    let wrap = match k {
        Some(k) => blob::decode::<RunKey>(k)?.wrap,
        None => Vec::new(),
    };
    Ok(styles.text(stile, &layers(&wrap)))
}
