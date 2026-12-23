//! Il pacchetto dell'editor dei documenti salvato sull'`.odt` da cui viene.
//!
//! Il pacchetto è un `.docx` ([`crate::open_package`] lo converte): riscrivere
//! l'`.odt` da lì perderebbe tutto ciò che la conversione lascia indietro. Qui
//! si porta soltanto **la differenza**. Il pacchetto di partenza si rifà dai
//! byte del file con la stessa conversione, la corrispondenza
//! ([`super::corrispondenza`]) dice da quale elemento di `content.xml` viene
//! ogni paragrafo, e si riscrivono soltanto i paragrafi che nel pacchetto
//! sono cambiati, aggiunti o spostati ([`super::write::struttura`]); ogni
//! altro byte resta.
//!
//! **Che cosa si porta**, nel corpo e nelle celle: il testo, i formati di
//! carattere, lo stile e la disposizione che il codec sa scrivere, gli elenchi,
//! e i paragrafi aggiunti, tolti, divisi, fusi e spostati ([`struttura`]).
//! Tutto il resto è un [`Rifiuto`] che dice che cosa e dove, e il file resta
//! com'era.
//!
//! **Che cosa non è una modifica.** Dopo un salvataggio il pacchetto
//! dell'editor è quello vecchio modificato, e quello rifatto dal file nuovo
//! può dire le stesse cose in un altro modo (un grassetto spento detto o
//! taciuto). Per questo i formati si confrontano risolti
//! ([`caratteri::Tratto`]): stesso testo, stesso aspetto e stesse proprietà
//! che il codec non scrive sono lo stesso paragrafo.
//!
//! **La prova.** Prima di scrivere, i paragrafi numerati uno per uno devono
//! arrivare dove la corrispondenza dice ([`super::corrispondenza::numeri`]).
//! Dopo, il file nuovo si riapre: deve corrispondere, dare il pacchetto
//! dell'utente, e avere ancora gli oggetti che il pacchetto non mostra. Se una
//! di queste cose non torna non c'è un file nuovo.

use std::collections::VecDeque;
use std::ops::Range;
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use wordcraft_doc::{Block as WcBlock, CharProps, Document, Paragraph, Table as WcTable};

use super::corrispondenza::{self, Coppia, Esito, Motivo, Posto};
use super::numeri::{self, Conti, Mostrata};
use super::write::struttura::{contenitori, Contenitore, Scritto, Uscita, Voluto};
use super::xml::{Kind, NodeId, Tree};
use super::{package, severo, visible, write, Doc};
use crate::projection::{AtomKind, Block, Look};
use crate::session::Saved;
use crate::{fidelity, preservation, stories, Codec, RichError};

mod caratteri;
mod elenchi;
mod intatto;
mod oggetti;
mod struttura;
mod testo;

use struttura::Lato;

/// Perché il pacchetto non si salva sull'`.odt`. Un [`Posto`] è quello del
/// blocco nel pacchetto.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "rifiuto", rename_all = "snake_case")]
pub enum Rifiuto {
    /// Il file è firmato: ogni scrittura romperebbe la firma.
    Firmato,
    /// Non si sa da dove venga ogni blocco del pacchetto.
    Corrispondenza { motivo: Motivo },
    /// La corrispondenza c'è, ma i paragrafi numerati non arrivano dove dice.
    Numeri { docx: Posto },
    /// Una tabella aggiunta, tolta o spostata, o un paragrafo tolto fra altri
    /// uguali che nell'`.odt` sono diversi.
    Blocchi { docx: Posto },
    /// La struttura o le proprietà di una tabella.
    Tabella { docx: Posto },
    /// Una sezione collegata a un altro file, da cui il suo contenuto si rifà:
    /// ciò che ci si scrive andrebbe perso.
    Collegata { docx: Posto },
    /// Uno stile, una disposizione, un elenco o un segno di paragrafo che il
    /// codec non scrive.
    Paragrafo { docx: Posto },
    /// Una voce di un indice generato, che è chiusa.
    Indice { docx: Posto },
    /// Un oggetto aggiunto, tolto o cambiato, o un segno diviso in due.
    Oggetto { docx: Posto },
    /// Il testo cambia attorno a un oggetto che l'editor non mostra, e non si
    /// sa più dove stia.
    Nascosto { docx: Posto, specie: AtomKind },
    /// Un formato di carattere che il codec non scrive.
    Formato { docx: Posto },
    /// Un carattere che un `.odt` non può avere.
    Carattere { docx: Posto },
    /// Una revisione tracciata.
    Revisione { docx: Posto },
    /// Il file scritto numera, contiene o nomina un paragrafo in un altro modo
    /// da quello di prima, senza che l'utente lo abbia chiesto.
    Struttura { docx: Posto, cosa: Guasto },
    /// Qualcosa fuori dal corpo: note, commenti, intestazioni, stili, pagina.
    FuoriDalCorpo,
    /// Il file scritto, riaperto, non dà il pacchetto dell'utente. Il posto è
    /// vuoto quando la differenza non è in un blocco.
    Rilettura { docx: Posto },
}

/// Che cosa il file scritto avrebbe di diverso da quello di prima.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Guasto {
    /// Il numero di una voce d'elenco.
    Numero,
    /// La sezione di un paragrafo.
    Sezione,
    /// Il tag di un elenco o di una voce che nessuno ha toccato.
    Tag,
    /// Un elenco che ne continua uno che non c'è.
    Riferimento,
}

impl Rifiuto {
    /// Il posto nel pacchetto, se il motivo ne ha uno.
    pub fn posto(&self) -> Option<&Posto> {
        match self {
            Rifiuto::Firmato | Rifiuto::Corrispondenza { .. } | Rifiuto::FuoriDalCorpo => None,
            Rifiuto::Numeri { docx }
            | Rifiuto::Blocchi { docx }
            | Rifiuto::Tabella { docx }
            | Rifiuto::Collegata { docx }
            | Rifiuto::Paragrafo { docx }
            | Rifiuto::Indice { docx }
            | Rifiuto::Oggetto { docx }
            | Rifiuto::Nascosto { docx, .. }
            | Rifiuto::Formato { docx }
            | Rifiuto::Carattere { docx }
            | Rifiuto::Revisione { docx }
            | Rifiuto::Struttura { docx, .. }
            | Rifiuto::Rilettura { docx } => Some(docx).filter(|docx| !docx.is_empty()),
        }
    }
}

impl From<Rifiuto> for RichError {
    fn from(rifiuto: Rifiuto) -> RichError {
        RichError::Rifiuto(rifiuto)
    }
}

/// Se un pacchetto si può salvare su questo `.odt`, prima di qualunque
/// modifica: le firme, la corrispondenza e la prova dei numeri. È ciò che
/// un'apertura modificabile deve chiedere; una prova riuscita si ricorda, e il
/// salvataggio degli stessi byte non la rifà.
pub fn prova(odt: &[u8]) -> Result<Result<(), Rifiuto>, RichError> {
    match Aperto::leggi(odt) {
        Ok(_) => Ok(Ok(())),
        Err(RichError::Rifiuto(rifiuto)) => Ok(Err(rifiuto)),
        Err(altro) => Err(altro),
    }
}

/// Salva sul file `current` il pacchetto `package` dell'editor.
pub(crate) fn save(current: &[u8], package: &[u8]) -> Result<Saved, RichError> {
    let aperto = Aperto::leggi(current)?;
    let mut voluto = match Codec::Docx.read(package) {
        Ok(letto) => letto,
        Err(RichError::TooLarge(size)) => return Err(RichError::TooLarge(size)),
        Err(error) => return Err(RichError::Malformed(format!("document package: {error}"))),
    };
    voluto.normalize_runs();
    colonne(&mut voluto);
    // Una voce senza stile chi legge l'`.odt` la dice `ListParagraph`, se
    // nessuna voce del file ha uno stile con quel nome.
    if aperto.stile_di_voce.is_none() {
        elenchi::voci_senza_stile(&mut voluto);
    }
    salti_doppi(&aperto.base, &mut voluto);
    let cambi = aperto.cambi(&voluto)?;
    // Un numero può cambiare senza che cambi un paragrafo.
    let pari = numeri::pari(&numeri::mostrate(&aperto.base), &numeri::mostrate(&voluto));
    if cambi.is_empty() && pari {
        return Ok(Saved::Unchanged);
    }
    aperto.scrivi(current, &cambi, &voluto).map(Saved::Bytes)
}

/// Un `.odt` letto dai due lati, con la mappa fra loro.
struct Aperto {
    doc: Doc,
    /// I blocchi della proiezione dell'`.odt`.
    blocchi: Vec<Block>,
    /// Il documento del pacchetto di partenza.
    base: Document,
    coppie: Vec<Coppia>,
    /// Lo stile comune che il pacchetto chiama `ListParagraph`, se nel file lo
    /// ha una voce d'elenco.
    stile_di_voce: Option<String>,
}

/// Un contenitore (il corpo, una cella) da riscrivere: i suoi blocchi come si
/// vogliono, il posto di ognuno nel pacchetto, e il posto del contenitore
/// nella proiezione dell'`.odt`.
struct Riscritto {
    contenitore: Contenitore,
    uscite: Vec<Uscita>,
    posti: Vec<Posto>,
    nell_odt: Posto,
}

impl Aperto {
    fn leggi(odt: &[u8]) -> Result<Aperto, RichError> {
        if package::signed(odt)? {
            return Err(Rifiuto::Firmato.into());
        }
        let solo_lettura = |motivo| RichError::from(Rifiuto::Corrispondenza { motivo });
        let doc = match super::parse(odt) {
            Ok((_, doc)) => doc,
            Err(RichError::Codec(_)) => {
                return Err(solo_lettura(Motivo::Codec {
                    perche: crate::ReadOnly::Import,
                }))
            }
            Err(altro) => return Err(altro),
        };
        // Un file che gli altri lettori rifiutano lo rifiuterebbero anche dopo.
        for parte in std::iter::once(&doc.content).chain(&doc.styles_tree) {
            if severo::controlla(parte).is_err() {
                return Err(solo_lettura(Motivo::Codec {
                    perche: crate::ReadOnly::Import,
                }));
            }
        }
        let base = convertito(odt)?;
        let coppie = match corrispondenza::mappa(&doc, &base)? {
            Esito::Completa(coppie) => coppie,
            Esito::SolaLettura(motivo) => return Err(solo_lettura(motivo)),
        };
        let chiave = preservation::key(odt);
        if !provato(&chiave) {
            if let Some(docx) = corrispondenza::numeri(odt, &doc, &coppie)? {
                return Err(Rifiuto::Numeri { docx }.into());
            }
            ricorda(chiave);
        }
        Ok(Aperto {
            blocchi: doc.body.blocks(),
            stile_di_voce: elenchi::stile_di_voce(&doc),
            doc,
            base,
            coppie,
        })
    }

    /// I contenitori che nel documento `voluto` sono diversi; un errore se
    /// cambia qualcosa che non si porta.
    fn cambi(&self, voluto: &Document) -> Result<Vec<Riscritto>, RichError> {
        let mut voluto = self.pronto(voluto);
        if fidelity::same(&self.base, &voluto) {
            return Ok(Vec::new());
        }
        let mut out = Vec::new();
        let confronto = Confronto {
            aperto: self,
            voluto: &voluto,
        };
        let lato = Lato {
            base: &self.base.body,
            voluti: &voluto.body,
            coppie: &self.coppie,
            vecchi: &self.blocchi,
            cella: None,
        };
        confronto.contenitore(lato, &Vec::new(), &Vec::new(), &mut out)?;
        // Col corpo già confrontato, il resto dev'essere lo stesso documento.
        let mut resto = self.base.clone();
        resto.body = voluto.body.clone();
        oggetti::lascia_andare(&mut resto, &mut voluto);
        if elenchi::pari(&self.base, &voluto) {
            resto.numbering = voluto.numbering.clone();
        }
        if elenchi::stili_pari(&self.base, &voluto, &self.doc.styles) {
            resto.styles = voluto.styles.clone();
        }
        if !fidelity::same(&resto, &voluto) {
            return Err(Rifiuto::FuoriDalCorpo.into());
        }
        Ok(out)
    }

    /// Il documento voluto, coi numeri d'elenco di quello di partenza.
    fn pronto(&self, voluto: &Document) -> Document {
        let mut voluto = voluto.clone();
        oggetti::rinomina(&self.base, &mut voluto);
        fidelity::forget_invented(&self.base, &mut voluto);
        elenchi::rinumera(&self.base, &mut voluto);
        voluto
    }

    /// Una sezione collegata ha i byte di prima, e nessun controllo contenuto
    /// è diventato due.
    fn intatti(&self, nuovo: &Doc, cambi: &[Riscritto]) -> Result<(), RichError> {
        let tree = &self.doc.content;
        let scritte = || {
            cambi.iter().flat_map(|c| {
                (c.uscite.iter().zip(&c.posti)).filter_map(move |(uscita, posto)| match uscita {
                    Uscita::Resta(_) => None,
                    Uscita::Scritta(s) => Some((c, s, posto)),
                })
            })
        };
        let primo = |entro: Option<&Range<usize>>| {
            (scritte())
                .find(|(c, s, _)| {
                    let pezzo = s
                        .posto
                        .or(s.ancora)
                        .map(|p| c.contenitore.pezzi[p].span.start);
                    entro.is_none_or(|entro| pezzo.is_some_and(|at| entro.contains(&at)))
                })
                .map(|(.., posto)| posto.clone())
        };
        let (prima, dopo) = (severo::collegate(tree), severo::collegate(&nuovo.content));
        for (n, sezione) in prima.iter().enumerate() {
            let ora = dopo.get(n).map(|s| &nuovo.content.source[s.clone()]);
            if ora != Some(&tree.source[sezione.clone()]) {
                let docx = primo(Some(sezione)).or_else(|| primo(None));
                let docx = docx.unwrap_or_default();
                return Err(Rifiuto::Collegata { docx }.into());
            }
        }
        if severo::controlli(&nuovo.content) > severo::controlli(tree) {
            let docx = primo(None).unwrap_or_default();
            return Err(Rifiuto::Oggetto { docx }.into());
        }
        Ok(())
    }

    /// Il `content.xml` scritto, con le voci che ripartono da dove il
    /// pacchetto dice: tolta la prima di un elenco che comincia da cinque, è la
    /// seconda a doverlo dire.
    fn riparti(&self, scritto: &Scritto, mostra: &[Mostrata]) -> Result<Vec<u8>, RichError> {
        let content = &scritto.content;
        let conta = |xml: &[u8]| xml.windows(10).any(|w| w == b"<text:list");
        if !conta(content) {
            return Ok(content.clone());
        }
        let di_prima = Conti::di(&self.doc.content, self.doc.styles_tree.as_ref());
        let mostrava = numeri::mostrate(&self.base);
        let tree = Tree::parse(content.clone())?;
        let nuovi = scritto.styles.clone().map(Tree::parse).transpose()?;
        let styles = nuovi.as_ref().or(self.doc.styles_tree.as_ref());
        let conti = Conti::di(&tree, styles);
        // Un riferimento a un elenco che se n'è andato, anche da un altro
        // contenitore, non porta più a niente.
        let c_era = |id: &str| {
            (self.doc.content.nodes.iter()).any(|nodo| match &nodo.kind {
                Kind::Element(e) => e.name == "text:list" && e.attr("xml:id") == Some(id),
                _ => false,
            })
        };
        let appesi: Vec<NodeId> = (conti.appesi.iter().copied())
            .filter(|id| {
                (tree.element(*id).and_then(|e| e.attr("text:continue-list"))).is_some_and(c_era)
            })
            .collect();
        // Dove i due lati non contano le stesse voci decide il controllo.
        let noti = |voci: &[_], mostra: &[Mostrata]| {
            numeri::stesse(voci, mostra)
                && (voci.iter().zip(mostra)).all(|(voce, m)| numeri::stessi_numeri(voce, m))
        };
        let mut cambi = Vec::new();
        if noti(&di_prima.voci, &mostrava) && numeri::stesse(&conti.voci, mostra) {
            let voluti: Vec<_> = mostra.iter().map(|m| m.valori.clone()).collect();
            cambi = Conti::ripartenze(&tree, styles, &voluti).map_err(|n| Rifiuto::Struttura {
                docx: mostra[n].posto.clone(),
                cosa: Guasto::Numero,
            })?;
        }
        if cambi.is_empty() && appesi.is_empty() {
            return Ok(content.clone());
        }
        write::ripartenze(&tree, &cambi, &appesi)
    }

    /// Il file nuovo, già riaperto e confrontato.
    fn scrivi(
        &self,
        current: &[u8],
        cambi: &[Riscritto],
        voluto: &Document,
    ) -> Result<Vec<u8>, RichError> {
        let di_tutti = (self.base.styles).resolve_char(None, &CharProps::default());
        let predefinito = Look {
            font: Some(di_tutti.font),
            size: Some(di_tutti.size),
            ..Look::default()
        };
        let voluti: Vec<Voluto> = (cambi.iter())
            .map(|c| Voluto {
                contenitore: &c.contenitore,
                uscite: &c.uscite,
                predefinito: &predefinito,
            })
            .collect();
        let pronto = self.pronto(voluto);
        let livelli = |num| elenchi::livelli(&pronto, num);
        let scritto = contenitori(&self.doc.base(), &voluti, &livelli).map_err(
            |(n, i, errore)| -> RichError {
                let docx = cambi[n].posti.get(i).cloned().unwrap_or_default();
                match errore {
                    // Il codec non sa dare al testo quell'aspetto, o al
                    // paragrafo quel posto.
                    RichError::Fidelity => Rifiuto::Formato { docx }.into(),
                    RichError::Codec(_) => Rifiuto::Paragrafo { docx }.into(),
                    altro => altro,
                }
            },
        )?;
        // I numeri del pacchetto, con gli elenchi nominati come in quello di
        // partenza.
        let mut mostra = numeri::mostrate(voluto);
        for (voce, nostra) in mostra.iter_mut().zip(numeri::mostrate(&pronto)) {
            voce.num = nostra.num;
        }
        let contenuto = self.riparti(&scritto, &mostra)?;
        let mut parti = vec![(package::CONTENT, &contenuto[..])];
        if let Some(stili) = &scritto.styles {
            parti.push((package::STYLES, stili));
        }
        let bytes = package::replace(current, &parti, &[])?;

        let rilettura = |docx: Option<&Posto>| -> RichError {
            Rifiuto::Rilettura {
                docx: docx.cloned().unwrap_or_default(),
            }
            .into()
        };
        let nuovo = Aperto::leggi(&bytes).map_err(|_| rilettura(None))?;
        self.intatti(&nuovo.doc, cambi)?;
        intatto::controlla(self, &nuovo, cambi, &mostra)?;
        // Il lato dell'`.odt`: ogni blocco com'era o come si è scritto, con
        // tutti i suoi oggetti, anche quelli che il pacchetto non mostra. I
        // contenitori più interni prima, finché i posti sono quelli di prima.
        let mut attesi = self.blocchi.clone();
        let mut ordine: Vec<_> = cambi.iter().zip(scritto.expected).collect();
        ordine.sort_by_key(|(cambio, _)| std::cmp::Reverse(cambio.nell_odt.len()));
        for (cambio, paragrafi) in ordine {
            let blocchi =
                blocchi_mut(&mut attesi, &cambio.nell_odt).ok_or_else(|| rilettura(None))?;
            // Il blocco di ogni pezzo che ne ha uno.
            let mut n = 0;
            let del_pezzo: Vec<usize> = (cambio.contenitore.pezzi.iter())
                .map(|p| {
                    n += usize::from(p.nodo.is_some());
                    n.saturating_sub(1)
                })
                .collect();
            let nuovi = (cambio.uscite.iter().zip(paragrafi))
                .map(|(uscita, para)| match (uscita, para) {
                    (_, Some(para)) => Some(Block::Para(para)),
                    (Uscita::Resta(p), None) => blocchi.get(del_pezzo[*p]).cloned(),
                    _ => None,
                })
                .collect::<Option<Vec<Block>>>();
            *blocchi = nuovi.ok_or_else(|| rilettura(None))?;
        }
        if visible(&nuovo.blocchi) != visible(&attesi) {
            return Err(rilettura(None));
        }
        // Il lato del pacchetto: riaperto, è quello dell'utente.
        match nuovo.cambi(voluto) {
            Ok(restano) => match restano.first() {
                None if numeri::pari(&numeri::mostrate(&nuovo.base), &mostra) => Ok(bytes),
                None => Err(rilettura(None)),
                Some(cambio) => {
                    let primo = (cambio.uscite.iter().zip(&cambio.posti))
                        .find(|(uscita, _)| !matches!(uscita, Uscita::Resta(_)));
                    Err(rilettura(primo.map(|(_, posto)| posto)))
                }
            },
            Err(RichError::Rifiuto(rifiuto)) => Err(rilettura(rifiuto.posto())),
            Err(altro) => Err(altro),
        }
    }
}

/// Il documento del pacchetto in cui l'`.odt` si apre, riletto come lo legge
/// l'editor, senza ciò che il codec Word ci ha messo di suo: la tabella dei
/// caratteri, per esempio, segue il testo e cambia con lui.
fn convertito(odt: &[u8]) -> Result<Document, RichError> {
    let importato = Codec::Odt.read(odt)?;
    let mut letto = Codec::Docx.read(&Codec::Docx.write(&importato)?)?;
    fidelity::forget_invented(&importato, &mut letto);
    letto.normalize_runs();
    colonne(&mut letto);
    Ok(letto)
}

/// Il carattere con cui il pacchetto comincia una colonna nuova.
pub(super) const COLONNA: char = '\u{e}';

/// Un paragrafo che comincia una colonna (`fo:break-before="column"`) nel
/// pacchetto comincia con un carattere, che nell'`.odt` è una proprietà del
/// paragrafo e che il codec non scrive. Qui lo diventa anche del pacchetto: in
/// `top_line_punct`, che un `.odt` non ha, così dove non cambia non conta e
/// altrove si rifiuta come ogni proprietà che non si porta.
fn colonne(document: &mut Document) {
    let comincia = |para: &Paragraph| para.text.starts_with(COLONNA);
    for blocco in &mut document.body {
        let mut ne_ha = false;
        fidelity::each_paragraph(blocco, &mut |para| ne_ha |= comincia(para));
        if !ne_ha {
            continue;
        }
        stories::each_paragraph_mut(std::sync::Arc::make_mut(blocco), &mut |para| {
            if comincia(para)
                && para.props.top_line_punct.is_none()
                && para.delete(0, COLONNA.len_utf8()).is_ok()
            {
                para.props.top_line_punct = Some(true);
            }
        });
    }
}

/// Toglie la pagina nuova chiesta a un paragrafo che la comincia già, perché
/// comincia una sezione su una pagina sua: non cambia niente, e chi legge
/// l'`.odt` non la distingue.
fn salti_doppi(base: &Document, voluto: &mut Document) {
    let trova = |document: &Document| -> Vec<usize> {
        let sezioni: Vec<_> = (document.body.iter().enumerate())
            .filter_map(|(i, b)| b.as_para()?.section.as_deref().map(|s| (i, s.start)))
            .collect();
        (sezioni.iter().enumerate())
            .filter(|(k, _)| {
                let suo = sezioni
                    .get(k + 1)
                    .map_or(document.last_section.start, |s| s.1);
                suo == wordcraft_doc::section::SectionStart::NextPage
            })
            .map(|(_, (i, _))| i + 1)
            .filter(|&i| {
                (document.body.get(i).and_then(|b| b.as_para()))
                    .is_some_and(|p| p.props.page_break_before == Some(true))
            })
            .collect()
    };
    if !trova(base).is_empty() {
        return;
    }
    for i in trova(voluto) {
        if let WcBlock::Para(para) = std::sync::Arc::make_mut(&mut voluto.body[i]) {
            para.props.page_break_before = None;
        }
    }
}

/// Le impronte dei file che hanno passato la prova dei numeri: dipende
/// soltanto dai byte, e non si rifà.
static PROVATI: Mutex<VecDeque<String>> = Mutex::new(VecDeque::new());
const RICORDATI: usize = 64;

fn provato(chiave: &String) -> bool {
    PROVATI
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .contains(chiave)
}

fn ricorda(chiave: String) {
    let mut provati = PROVATI.lock().unwrap_or_else(PoisonError::into_inner);
    if provati.len() == RICORDATI {
        provati.pop_front();
    }
    provati.push_back(chiave);
}

struct Confronto<'a> {
    aperto: &'a Aperto,
    voluto: &'a Document,
}

/// Il testo di un blocco e se è una tabella: ciò per cui si riconosce.
fn testo_di(blocco: &WcBlock) -> (bool, String) {
    let mut out = String::new();
    fidelity::each_paragraph(blocco, &mut |para| {
        out.push_str(&para.text);
        out.push('\u{0}');
    });
    (matches!(blocco, WcBlock::Table(_)), out)
}

/// Una tabella senza ciò che le celle contengono.
fn scheletro(table: &WcTable) -> WcTable {
    let mut out = table.clone();
    for cell in out.rows.iter_mut().flat_map(|row| &mut row.cells) {
        cell.blocks.clear();
    }
    out
}

/// I blocchi del contenitore con questo posto nella proiezione.
fn blocchi_mut<'a>(blocchi: &'a mut Vec<Block>, posto: &[usize]) -> Option<&'a mut Vec<Block>> {
    match posto {
        [] => Some(blocchi),
        [n, r, k, resto @ ..] => match blocchi.get_mut(*n)? {
            Block::Table(table) => blocchi_mut(
                &mut table.rows.get_mut(*r)?.cells.get_mut(*k)?.blocks,
                resto,
            ),
            Block::Para(_) => None,
        },
        _ => None,
    }
}

/// Le celle vere di una tabella, riga per riga.
fn celle_di(tree: &Tree, table: NodeId) -> Vec<Vec<NodeId>> {
    let con_nome = |id: NodeId, nome: &'static str| {
        tree.elements(id)
            .filter(move |(_, e)| e.name == nome)
            .map(|(id, _)| id)
    };
    let mut righe = Vec::new();
    for (id, e) in tree.elements(table) {
        match e.name.as_str() {
            "table:table-row" => righe.push(id),
            "table:table-header-rows" => righe.extend(con_nome(id, "table:table-row")),
            _ => {}
        }
    }
    righe
        .into_iter()
        .map(|riga| con_nome(riga, "table:table-cell").collect())
        .collect()
}
