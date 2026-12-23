//! I paragrafi di un contenitore (il corpo, una cella) prima e dopo: quali
//! sono rimasti, quali si sono divisi, fusi, spostati, aggiunti o tolti, e da
//! quale paragrafo dell'`.odt` ognuno prende i suoi dati.
//!
//! **L'accostamento.** Prima i blocchi uguali, poi quelli con lo stesso testo,
//! nell'ordine; un paragrafo con un testo che c'è una volta sola può anche
//! essersi spostato. Ciò che resta fra due blocchi accostati si allinea per
//! parole, con un segno alla fine di ogni paragrafo: dove i segni si
//! corrispondono il tratto si taglia, e ogni pezzo è un paragrafo cambiato,
//! diviso, fuso, aggiunto o tolto ([`gruppi`]).
//!
//! **I dati.** Ogni paragrafo voluto ha una fonte: chi ne ha le proprietà fra
//! quelli che gli danno il testo, o il vicino. Il primo che esce da una fonte
//! ne tiene il tag, gli altri ne copiano lo stile. Quale di più paragrafi
//! uguali manca non si sa: se nell'`.odt` sono diversi è un rifiuto.

use std::cell::OnceCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::Arc;

use wordcraft_doc::{Block as WcBlock, CharProps, Paragraph};

use super::super::corrispondenza::{self, Cella, Coppia, Origine, Posto};
use super::super::keys::{self, ParaKey};
use super::super::read;
use super::super::styles::TextProps;
use super::super::write::struttura::{di_valore, Contenitore, Tratto, Uscita};
use super::super::xml::NodeId;
use super::caratteri::{self, Abito, Scrittura};
use super::testo::{self, Esito};
use super::{celle_di, elenchi, scheletro, testo_di, Confronto, Rifiuto, Riscritto};
use crate::projection::{Block, Inline, Para};
use crate::{blob, diff, RichError};

mod forma;
mod uscite;

pub(super) use forma::residuo;

/// Un contenitore dai due lati.
#[derive(Clone, Copy)]
pub(super) struct Lato<'a> {
    pub base: &'a [Arc<WcBlock>],
    pub voluti: &'a [Arc<WcBlock>],
    pub coppie: &'a [Coppia],
    /// I blocchi della proiezione dell'`.odt`.
    pub vecchi: &'a [Block],
    /// La cella; `None` è il corpo.
    pub cella: Option<NodeId>,
}

/// Un blocco, se è fra i voluti, e la sua classe di uguali.
type Classe = (bool, usize, usize);

/// Il testo di un paragrafo voluto.
enum Testo {
    ComEra,
    Proiettato(Para),
    Tratti(Vec<Tratto>),
}

/// Da dove viene un blocco voluto.
struct Voluto {
    fonte: Option<usize>,
    /// Il tag della fonte è il suo.
    propria: bool,
    /// Sta fra gli stessi blocchi di prima.
    in_posto: bool,
    /// Arriva fra due blocchi che ci sono ancora, da un altro posto o nuovo.
    aggiunto: bool,
    /// Il blocco è uguale, disposizione compresa.
    uguale: bool,
    testo: Testo,
}

/// Il lavoro su un contenitore.
struct Lavoro<'a> {
    confronto: &'a Confronto<'a>,
    lato: Lato<'a>,
    contenitore: Contenitore,
    /// Per ogni blocco di partenza il suo pezzo nel contenitore; per una voce
    /// d'indice, i byte fissi che la tengono.
    pezzo: Vec<Option<usize>>,
    docx: &'a Posto,
    /// Gli stili automatici di `content.xml`, senza il nome.
    automatici: OnceCell<HashMap<String, String>>,
}

impl Confronto<'_> {
    /// Confronta un contenitore, e quelli dentro le sue tabelle.
    pub(super) fn contenitore(
        &self,
        lato: Lato,
        docx: &Posto,
        odt: &Posto,
        out: &mut Vec<Riscritto>,
    ) -> Result<(), RichError> {
        if lato.coppie.len() != lato.base.len() {
            return Err(RichError::Fidelity);
        }
        if lato.base == lato.voluti {
            return Ok(());
        }
        let doc = &self.aperto.doc;
        let mut contenitore = match lato.cella {
            Some(cella) => {
                let mut contenitore = Contenitore::cella(&doc.content, cella);
                contenitore.senza_valore = self.valore_vecchio(lato, cella, docx)?;
                contenitore
            }
            None => Contenitore::corpo(&doc.base()).ok_or(RichError::Fidelity)?,
        };
        let pezzo = pezzi_di(doc, &contenitore, lato.coppie)?;
        for (i, blocco) in lato.base.iter().enumerate() {
            if let (WcBlock::Para(para), Some(p)) = (&**blocco, pezzo[i]) {
                contenitore.pezzi[p].numero = elenchi::numero(&self.aperto.base.styles, para);
            }
        }
        let lavoro = Lavoro {
            confronto: self,
            lato,
            contenitore,
            pezzo,
            docx,
            automatici: OnceCell::new(),
        };
        let voluti = lavoro.voluti()?;
        // Le tabelle, dentro.
        for (j, voluto) in voluti.iter().enumerate() {
            let (WcBlock::Table(dopo), Some(i)) = (&*lato.voluti[j], voluto.fonte) else {
                continue;
            };
            let WcBlock::Table(prima) = &*lato.base[i] else {
                return Err(RichError::Fidelity);
            };
            if prima != dopo {
                let nodo = lavoro.pezzo[i]
                    .and_then(|p| lavoro.contenitore.pezzi[p].nodo)
                    .ok_or(RichError::Fidelity)?;
                self.tabella((prima, dopo), (i, nodo), lato, &lavoro.qui(j), odt, out)?;
            }
        }
        let (uscite, posti) = lavoro.uscite(&voluti)?;
        let tutti = (lavoro.contenitore.pezzi.iter())
            .filter(|p| p.nodo.is_some())
            .count();
        let fermi = uscite.len() == tutti && uscite.iter().all(|u| matches!(u, Uscita::Resta(_)));
        if !fermi {
            out.push(Riscritto {
                contenitore: lavoro.contenitore,
                uscite,
                posti,
                nell_odt: odt.clone(),
            });
        }
        Ok(())
    }

    /// Se la cella tiene un valore accanto al testo che lo mostrava, e il
    /// testo è cambiato: lasciato lì, chi legge i valori vedrebbe il vecchio.
    /// Non si calcola quello nuovo, che dal testo si potrebbe solo indovinare.
    /// Il risultato di una formula non si scrive.
    fn valore_vecchio(&self, lato: Lato, cella: NodeId, docx: &Posto) -> Result<bool, RichError> {
        let testo = |blocchi: &[Arc<WcBlock>]| -> Vec<String> {
            (blocchi.iter())
                .map(|b| testo_di(b).1.to_string())
                .collect()
        };
        let e = (self.aperto.doc.content.element(cella)).ok_or(RichError::Fidelity)?;
        let valore = (e.attrs.iter())
            .filter(|(k, v)| di_valore(k) && !(k == "office:value-type" && v == "string"))
            .count();
        let formula = e.attr("table:formula").is_some();
        if (valore == 0 && !formula) || testo(lato.base) == testo(lato.voluti) {
            return Ok(false);
        }
        if formula {
            return Err(Rifiuto::Tabella { docx: docx.clone() }.into());
        }
        Ok(true)
    }

    fn tabella(
        &self,
        (prima, dopo): (&wordcraft_doc::Table, &wordcraft_doc::Table),
        (i, nodo): (usize, NodeId),
        lato: Lato,
        docx: &Posto,
        odt: &Posto,
        out: &mut Vec<Riscritto>,
    ) -> Result<(), RichError> {
        let rifiuto = |docx: &Posto| Err(Rifiuto::Tabella { docx: docx.clone() }.into());
        let coppia = &lato.coppie[i];
        let Origine::Blocco(n) = coppia.origine else {
            return rifiuto(docx);
        };
        let Some(Block::Table(vecchia)) = lato.vecchi.get(n) else {
            return rifiuto(docx);
        };
        if scheletro(prima) != scheletro(dopo) {
            return rifiuto(docx);
        }
        let celle_odt = celle_di(&self.aperto.doc.content, nodo);
        for (r, celle) in coppia.righe.iter().enumerate() {
            for (c, cella) in celle.iter().enumerate() {
                let (a, b) = (
                    &prima.rows[r].cells[c].blocks,
                    &dopo.rows[r].cells[c].blocks,
                );
                let docx = [&docx[..], &[r, c]].concat();
                match cella {
                    Cella::Vera(k, dentro) => {
                        let (Some(&nodo), Some(vecchia)) = (
                            celle_odt.get(r).and_then(|riga| riga.get(*k)),
                            vecchia.rows.get(r).and_then(|riga| riga.cells.get(*k)),
                        ) else {
                            return Err(RichError::Fidelity);
                        };
                        let lato = Lato {
                            base: a,
                            voluti: b,
                            coppie: dentro,
                            vecchi: &vecchia.blocks,
                            cella: Some(nodo),
                        };
                        self.contenitore(lato, &docx, &[&odt[..], &[n, r, *k]].concat(), out)?;
                    }
                    Cella::Coperta if a != b => return rifiuto(&docx),
                    Cella::Coperta => {}
                }
            }
        }
        Ok(())
    }
}

/// Il pezzo di ogni blocco di partenza.
fn pezzi_di(
    doc: &super::Doc,
    contenitore: &Contenitore,
    coppie: &[Coppia],
) -> Result<Vec<Option<usize>>, RichError> {
    let blocchi: Vec<usize> = (0..contenitore.pezzi.len())
        .filter(|&p| contenitore.pezzi[p].nodo.is_some())
        .collect();
    // Le voci degli indici, ognuna coi byte fissi che la tengono.
    let mut voci = Vec::new();
    if coppie.iter().any(|c| c.origine == Origine::Indice) {
        for (p, pezzo) in contenitore.pezzi.iter().enumerate() {
            if pezzo.nodo.is_none() {
                if let Some(corpo) = corrispondenza::corpo_di_indice(&doc.content, &pezzo.span) {
                    let quante = corrispondenza::paragrafi(&doc.content, corpo).len();
                    voci.extend(std::iter::repeat_n(p, quante));
                }
            }
        }
    }
    let mut voci = voci.into_iter();
    (coppie.iter())
        .map(|coppia| match coppia.origine {
            Origine::Blocco(n) => blocchi.get(n).copied().map(Some),
            Origine::Indice => voci.next().map(Some),
            Origine::Aggiunto => Some(None),
        })
        .collect::<Option<Vec<_>>>()
        .ok_or(RichError::Fidelity)
}

#[derive(PartialEq, Eq, Hash)]
enum Segno<'a> {
    Fine,
    Parola(&'a str),
    Altro(char),
}

fn segni<'a>(testo: &'a str, out: &mut Vec<Segno<'a>>) {
    let mut resto = testo;
    while let Some(c) = resto.chars().next() {
        let lunga = resto
            .find(|c: char| !c.is_alphanumeric())
            .unwrap_or(resto.len());
        if lunga == 0 {
            out.push(Segno::Altro(c));
            resto = &resto[c.len_utf8()..];
        } else {
            out.push(Segno::Parola(&resto[..lunga]));
            resto = &resto[lunga..];
        }
    }
    out.push(Segno::Fine);
}

/// Taglia un tratto di paragrafi non accostati dove la fine di uno di prima è
/// la fine di uno di dopo, e nessuna parola rimasta passa di là: i numeri dei
/// paragrafi di ogni pezzo.
fn gruppi(prima: &[&str], dopo: &[&str]) -> Vec<(usize, usize)> {
    if prima.is_empty() || dopo.is_empty() || (prima.len() == 1 && dopo.len() == 1) {
        return vec![(prima.len(), dopo.len())];
    }
    let letti = |lato: &[&'_ str]| {
        let mut out = Vec::new();
        for testo in lato {
            segni(testo, &mut out);
        }
        // Quanti paragrafi finiscono prima di ogni segno.
        let mut fini = Vec::with_capacity(out.len());
        let mut n = 0;
        for segno in &out {
            fini.push(n);
            n += usize::from(*segno == Segno::Fine);
        }
        fini
    };
    let (mut a, mut b) = (Vec::new(), Vec::new());
    prima.iter().for_each(|testo| segni(testo, &mut a));
    dopo.iter().for_each(|testo| segni(testo, &mut b));
    let (fini_a, fini_b) = (letti(prima), letti(dopo));
    let taglia = testo::tagli(prima, dopo);
    let mut out = Vec::new();
    let (mut da_a, mut da_b) = (0, 0);
    for (i, j) in diff::common_shared(&a, &b) {
        if a[i] == Segno::Fine && taglia(fini_a[i] + 1, fini_b[j] + 1) {
            out.push((fini_a[i] + 1 - da_a, fini_b[j] + 1 - da_b));
            (da_a, da_b) = (fini_a[i] + 1, fini_b[j] + 1);
        }
    }
    if da_a < prima.len() || da_b < dopo.len() {
        out.push((prima.len() - da_a, dopo.len() - da_b));
    }
    out
}

impl Lavoro<'_> {
    fn qui(&self, j: usize) -> Posto {
        let ultimo = self.lato.voluti.len().saturating_sub(1);
        [&self.docx[..], &[j.min(ultimo)]].concat()
    }

    fn blocchi(&self, j: usize) -> RichError {
        Rifiuto::Blocchi { docx: self.qui(j) }.into()
    }

    fn prima(&self, i: usize) -> Option<&Paragraph> {
        match &*self.lato.base[i] {
            WcBlock::Para(para) => Some(para),
            WcBlock::Table(_) => None,
        }
    }

    fn dopo(&self, j: usize) -> Option<&Paragraph> {
        match &*self.lato.voluti[j] {
            WcBlock::Para(para) => Some(para),
            WcBlock::Table(_) => None,
        }
    }

    fn lati<'b>(&'b self, i: usize, j: usize, docx: &'b [usize]) -> Option<testo::Lati<'b>> {
        Some(testo::Lati {
            prima: (self.prima(i)?, &self.confronto.aperto.base.styles),
            dopo: (self.dopo(j)?, &self.confronto.voluto.styles),
            altro_segno: self.altro_segno(i, self.dopo(j)?),
            docx,
        })
    }

    /// Il paragrafo dell'`.odt` di un blocco di partenza, che riletto da solo
    /// deve dare gli stessi tratti.
    fn vecchio(&self, i: usize) -> Result<&Para, RichError> {
        let Origine::Blocco(n) = self.lato.coppie[i].origine else {
            return Err(RichError::Fidelity);
        };
        let doc = &self.confronto.aperto.doc;
        let nodo = self.nodo(i).ok_or(RichError::Fidelity)?;
        match self.lato.vecchi.get(n) {
            Some(Block::Para(para))
                if read::paragraph(&doc.content, &doc.styles, nodo)?.c == para.c =>
            {
                Ok(para)
            }
            _ => Err(RichError::Fidelity),
        }
    }

    fn nodo(&self, i: usize) -> Option<NodeId> {
        self.pezzo[i].and_then(|p| self.contenitore.pezzi[p].nodo)
    }

    // ── L'accostamento ─────────────────────────────────────────────────────

    /// I blocchi rimasti, nell'ordine: gli uguali, poi quelli con lo stesso
    /// testo.
    fn accostati(&self, a: &[(bool, String)], b: &[(bool, String)]) -> Vec<(usize, usize)> {
        let Lato { base, voluti, .. } = self.lato;
        // I blocchi con lo stesso testo, divisi in classi di uguali.
        let mut classi: HashMap<&(bool, String), Vec<Classe>> = HashMap::new();
        let mut quante = 0;
        let mut classe = |chiave, suo: bool, n: usize| {
            let note = classi.entry(chiave).or_default();
            let trovata = note.iter().find(|&&(altro_suo, m, _)| {
                let x = if altro_suo { &voluti[m] } else { &base[m] };
                let y = if suo { &voluti[n] } else { &base[n] };
                x == y
                    || (suo && !altro_suo)
                        && (self.lati(m, n, &[]))
                            .is_some_and(|lati| matches!(lati.confronta(), Ok(Esito::Uguale)))
            });
            if let Some(&(.., classe)) = trovata {
                return classe;
            }
            quante += 1;
            note.push((suo, n, quante));
            quante
        };
        let ca: Vec<usize> = (a.iter().enumerate())
            .map(|(i, chiave)| classe(chiave, false, i))
            .collect();
        let cb: Vec<usize> = (b.iter().enumerate())
            .map(|(j, chiave)| classe(chiave, true, j))
            .collect();
        let mut out = Vec::new();
        let (mut i0, mut j0) = (0, 0);
        let uguali = diff::common_shared(&ca, &cb);
        for (i, j) in uguali.into_iter().chain([(a.len(), b.len())]) {
            let dentro = diff::common_shared(&a[i0..i], &b[j0..j]);
            out.extend(dentro.into_iter().map(|(x, y)| (i0 + x, j0 + y)));
            if i < a.len() {
                out.push((i, j));
            }
            (i0, j0) = (i + 1, j + 1);
        }
        out
    }

    /// La fonte e il testo di ogni blocco voluto.
    fn voluti(&self) -> Result<Vec<Voluto>, RichError> {
        let Lato { base, voluti, .. } = self.lato;
        let testi = |lato: &[Arc<WcBlock>]| lato.iter().map(|b| testo_di(b)).collect::<Vec<_>>();
        let (a, b) = (testi(base), testi(voluti));
        let accostati = self.accostati(&a, &b);
        let mut out: Vec<Option<Voluto>> = voluti.iter().map(|_| None).collect();
        let mut usato = vec![false; base.len()];
        for &(i, j) in &accostati {
            usato[i] = true;
            out[j] = Some(self.singolo(i, j, true)?);
        }
        // Una voce d'indice non accostata è cambiata o non c'è più.
        for (i, usato) in usato.iter().enumerate() {
            if !usato && self.lato.coppie[i].origine == Origine::Indice {
                let j = accostati.iter().take_while(|(x, _)| *x < i).count();
                let j = accostati.get(j).map_or(voluti.len(), |(_, j)| *j);
                let docx = self.qui(j.saturating_sub(1));
                return Err(Rifiuto::Indice { docx }.into());
            }
        }
        // Un paragrafo spostato: il suo testo c'è una volta sola.
        let mut conti: HashMap<&str, (Vec<usize>, Vec<usize>)> = HashMap::new();
        for (i, (tabella, testo)) in a.iter().enumerate() {
            if !usato[i] && !tabella {
                conti.entry(testo).or_default().0.push(i);
            }
        }
        for (j, (tabella, testo)) in b.iter().enumerate() {
            if out[j].is_none() && !tabella {
                conti.entry(testo).or_default().1.push(j);
            }
        }
        for (testo, (qui, la)) in conti {
            if let ([i], [j]) = (&qui[..], &la[..]) {
                if testo.chars().any(char::is_alphanumeric) {
                    usato[*i] = true;
                    out[*j] = Some(Voluto {
                        aggiunto: true,
                        ..self.singolo(*i, *j, false)?
                    });
                }
            }
        }
        let (mut i0, mut j0) = (0, 0);
        for (i, j) in accostati.into_iter().chain([(base.len(), voluti.len())]) {
            let tratto_a: Vec<usize> = (i0..i).filter(|&x| !usato[x]).collect();
            let tratto_b: Vec<usize> = (j0..j).filter(|&y| out[y].is_none()).collect();
            self.tratto(&tratto_a, &tratto_b, (i0, j), &mut out)?;
            (i0, j0) = (i + 1, j + 1);
        }
        out.into_iter()
            .collect::<Option<Vec<_>>>()
            .ok_or(RichError::Fidelity)
    }

    /// Un blocco col testo che aveva.
    fn singolo(&self, i: usize, j: usize, in_posto: bool) -> Result<Voluto, RichError> {
        let docx = self.qui(j);
        let fatto = |uguale, testo| Voluto {
            fonte: Some(i),
            propria: true,
            in_posto,
            aggiunto: false,
            uguale,
            testo,
        };
        let Some(lati) = self.lati(i, j, &docx) else {
            return Ok(fatto(true, Testo::ComEra));
        };
        let esito = match *self.lato.base[i] == *self.lato.voluti[j] {
            true => Esito::Uguale,
            false => lati.confronta()?,
        };
        match (esito, self.lato.coppie[i].origine) {
            (Esito::Uguale, _) => Ok(fatto(true, Testo::ComEra)),
            (_, Origine::Indice) => Err(Rifiuto::Indice { docx }.into()),
            (Esito::Testo, Origine::Blocco(_)) => {
                let para = lati.porta(
                    self.vecchio(i)?,
                    &self.lato.coppie[i],
                    &self.confronto.aperto.doc.styles,
                )?;
                Ok(fatto(true, Testo::Proiettato(para)))
            }
            (Esito::Disposizione { stesso_testo: true }, Origine::Blocco(_)) => {
                Ok(fatto(false, Testo::ComEra))
            }
            _ => {
                let mut testi = self.testi(&[i], &[j], &[])?;
                Ok(Voluto {
                    fonte: (self.lato.coppie[i].origine != Origine::Aggiunto).then_some(i),
                    ..fatto(false, Testo::Tratti(testi.0.pop().unwrap_or_default()))
                })
            }
        }
    }

    /// Un tratto fra due blocchi rimasti. `(i0, j1)` è dove comincia di là e
    /// dove finisce di qua.
    fn tratto(
        &self,
        a: &[usize],
        b: &[usize],
        (i0, j1): (usize, usize),
        out: &mut [Option<Voluto>],
    ) -> Result<(), RichError> {
        let tabelle = |lato: &[Arc<WcBlock>], n: &[usize]| -> Vec<usize> {
            (0..n.len())
                .filter(|&k| matches!(&*lato[n[k]], WcBlock::Table(_)))
                .collect()
        };
        let (ta, tb) = (tabelle(self.lato.base, a), tabelle(self.lato.voluti, b));
        if ta.len() != tb.len() {
            return Err(self.blocchi(b.first().copied().unwrap_or(j1)));
        }
        let (mut da_a, mut da_b) = (0, 0);
        for (x, y) in (ta.into_iter().zip(tb)).chain([(a.len(), b.len())]) {
            let dopo = b.get(y).copied().unwrap_or(j1);
            self.paragrafi(&a[da_a..x], &b[da_b..y], (i0, dopo), out)?;
            if let (Some(&i), Some(&j)) = (a.get(x), b.get(y)) {
                out[j] = Some(self.singolo(i, j, true)?);
            }
            (da_a, da_b) = (x + 1, y + 1);
        }
        Ok(())
    }

    fn paragrafi(
        &self,
        a: &[usize],
        b: &[usize],
        (i0, j1): (usize, usize),
        out: &mut [Option<Voluto>],
    ) -> Result<(), RichError> {
        let testi_a: Vec<&str> = (a.iter())
            .filter_map(|&i| self.prima(i).map(|p| p.text.as_str()))
            .collect();
        let testi_b: Vec<&str> = (b.iter())
            .filter_map(|&j| self.dopo(j).map(|p| p.text.as_str()))
            .collect();
        let (mut x, mut y) = (0, 0);
        for (na, nb) in gruppi(&testi_a, &testi_b) {
            let (da, verso) = (&a[x..x + na], &b[y..y + nb]);
            let dopo = b.get(y).copied().unwrap_or(j1);
            let vicino = da.first().or(a.get(x)).copied();
            let vicino = vicino.unwrap_or_else(|| x.checked_sub(1).map_or(i0, |x| a[x] + 1));
            (x, y) = (x + na, y + nb);
            match (da, verso) {
                ([i], [j]) => out[*j] = Some(self.singolo(*i, *j, true)?),
                (_, []) => self.tolti(da, dopo)?,
                _ => self.gruppo(da, verso, vicino, out)?,
            }
        }
        Ok(())
    }

    /// Paragrafi che non ci sono più: niente di nascosto deve andarsene con
    /// loro, e quali di più uguali mancano non deve contare.
    fn tolti(&self, da: &[usize], j: usize) -> Result<(), RichError> {
        self.testi(da, &[], &[]).map_err(|errore| match errore {
            RichError::Rifiuto(Rifiuto::Nascosto { specie, .. }) => {
                let docx = self.qui(j);
                Rifiuto::Nascosto { docx, specie }.into()
            }
            altro => altro,
        })?;
        let Lato { base, coppie, .. } = self.lato;
        for tratto in da.chunk_by(|x, y| x + 1 == *y) {
            let (primo, ultimo) = (tratto[0], tratto[tratto.len() - 1]);
            let stesso = |x: usize, y: usize| -> Result<bool, RichError> {
                if base[x] != base[y]
                    || [x, y]
                        .iter()
                        .any(|&i| coppie[i].origine == Origine::Aggiunto)
                {
                    return Ok(false);
                }
                match self.firma(x) == self.firma(y) {
                    true => Ok(true),
                    false => Err(self.blocchi(j)),
                }
            };
            let (mut s, mut e) = (primo, ultimo);
            while s > 0 && stesso(s - 1, e)? {
                (s, e) = (s - 1, e - 1);
            }
            let (mut s, mut e) = (primo, ultimo);
            while e + 1 < base.len() && stesso(s, e + 1)? {
                (s, e) = (s + 1, e + 1);
            }
        }
        Ok(())
    }

    /// Tutto ciò che l'`.odt` dice di un paragrafo, tranne i nomi: gli stili
    /// automatici per esteso, senza i segni di revisione di LibreOffice.
    fn firma(&self, i: usize) -> String {
        let doc = &self.confronto.aperto.doc;
        let tree = &doc.content;
        let automatici = self.automatici.get_or_init(|| {
            let stili = tree.child(tree.root, "office:automatic-styles");
            (stili.into_iter().flat_map(|stili| tree.elements(stili)))
                .filter_map(|(id, e)| {
                    let nome = e.attr("style:name")?;
                    let xml = String::from_utf8_lossy(tree.bytes(id)).into_owned();
                    Some((nome.to_string(), senza_attributi(&xml, None)))
                })
                .collect()
        });
        let Some(pezzo) = self.pezzo[i].map(|p| &self.contenitore.pezzi[p]) else {
            return String::new();
        };
        let mut out = String::new();
        for &(lista, voce) in &pezzo.catena {
            for nodo in [lista, voce] {
                out.push_str(&String::from_utf8_lossy(tree.open_tag(nodo)));
            }
        }
        out.push_str(&String::from_utf8_lossy(&tree.source[pezzo.span.clone()]));
        senza_attributi(&out, Some(automatici))
    }

    /// Paragrafi divisi, fusi o nuovi. `vicino` è il blocco di partenza
    /// davanti a cui stanno, se nessuno dà loro il testo.
    fn gruppo(
        &self,
        da: &[usize],
        a: &[usize],
        vicino: usize,
        out: &mut [Option<Voluto>],
    ) -> Result<(), RichError> {
        let buono = |i: &usize| {
            self.prima(*i).is_some() && matches!(self.lato.coppie[*i].origine, Origine::Blocco(_))
        };
        let fuori = [vicino.checked_sub(1), Some(vicino + da.len())];
        let fuori: Vec<usize> = (fuori.into_iter().flatten())
            .filter(|i| *i < self.lato.base.len())
            .filter(buono)
            .collect();
        let (testi, contributi) = self.testi(da, a, &fuori)?;
        let mut presa: Vec<usize> = Vec::new();
        for (k, (&j, tratti)) in a.iter().zip(testi).enumerate() {
            let Some(voluto) = self.dopo(j) else {
                return Err(RichError::Fidelity);
            };
            let pari = |i: &usize| {
                self.prima(*i).is_some_and(|prima| {
                    testo::pari(
                        (&prima.props, &self.confronto.aperto.base.styles),
                        (&voluto.props, &self.confronto.voluto.styles),
                    )
                })
            };
            let danno: Vec<usize> = (0..da.len())
                .filter(|&x| contributi[k][x] > 0 && buono(&da[x]))
                .collect();
            // Chi cancella una riga e unisce la prossima lascia alla nuova le
            // proprietà della prima.
            let fonte = (danno.iter().map(|&x| da[x]).find(|i| pari(i)))
                .or_else(|| {
                    (da.iter().copied()).find(|i| buono(i) && !presa.contains(i) && pari(i))
                })
                .or_else(|| {
                    (danno.iter().copied())
                        .max_by_key(|&x| (contributi[k][x], std::cmp::Reverse(x)))
                        .map(|x| da[x])
                })
                .or_else(|| {
                    // Fra due vicini, chi scrive come il paragrafo nuovo.
                    let suoi = || fuori.iter().copied().filter(|i| pari(i));
                    let props = match voluto.text.is_empty() {
                        true => &voluto.mark,
                        false => voluto.props_of_char(0),
                    };
                    let tratto = caratteri::Tratto::di(
                        &self.confronto.voluto.styles,
                        voluto.props.style.as_deref(),
                        props,
                        Scrittura::Latina,
                    );
                    suoi()
                        .find(|&i| self.a_capo(i).is_some_and(|(_, suo)| suo == tratto))
                        .or_else(|| suoi().next())
                })
                .or_else(|| da.iter().copied().find(buono))
                .or_else(|| fuori.first().copied());
            let propria = fonte.is_some_and(|i| da.contains(&i) && !presa.contains(&i));
            let in_posto = propria && presa.iter().all(|p| Some(*p) < fonte);
            if let (true, Some(i)) = (propria, fonte) {
                presa.push(i);
            }
            out[j] = Some(Voluto {
                fonte,
                propria,
                in_posto,
                aggiunto: da.is_empty(),
                uguale: false,
                testo: Testo::Tratti(tratti),
            });
        }
        Ok(())
    }

    /// I tratti di alcuni paragrafi voluti dal testo di alcuni di partenza, e
    /// quanti caratteri ognuno prende da ciascuno. `fuori` sono i vicini.
    fn testi(
        &self,
        da: &[usize],
        a: &[usize],
        fuori: &[usize],
    ) -> Result<testo::Portati, RichError> {
        let accanto: Vec<_> = (da.iter().chain(fuori))
            .filter_map(|&i| self.a_capo(i))
            .collect();
        let mut prima = Vec::new();
        for &i in da {
            let para = self.prima(i).ok_or(RichError::Fidelity)?;
            let odt = match self.lato.coppie[i].origine {
                Origine::Blocco(_) => Some(self.vecchio(i)?),
                _ => None,
            };
            prima.push(testo::Vecchio {
                docx: para,
                odt,
                coppia: &self.lato.coppie[i],
            });
        }
        let mut dopo = Vec::new();
        for &j in a {
            let para = self.dopo(j).ok_or(RichError::Fidelity)?;
            dopo.push(testo::Nuovo {
                docx: para,
                posto: self.qui(j),
                riferimento: self.riferimento(para),
            });
        }
        testo::porta_gruppo(
            &prima,
            &dopo,
            &accanto,
            &self.confronto.aperto.doc.styles,
            &self.confronto.aperto.base.styles,
            &self.confronto.voluto.styles,
        )
    }

    /// Il testo che chi va a capo in un paragrafo scrive: quello del suo stile
    /// automatico, col formato che nel pacchetto ha un tratto senza altro. Dopo
    /// un oggetto il conto dei caratteri non è più lo stesso.
    fn a_capo(&self, i: usize) -> Option<(Abito, caratteri::Tratto)> {
        let stili = &self.confronto.aperto.doc.styles;
        let para = self.prima(i)?;
        let stile = self.stile_odt(self.nodo(i)?);
        let mut da = 0;
        let nudo = (self.vecchio(i).ok()?.c.iter())
            .map_while(|tratto| match tratto {
                Inline::Text { x, k, .. } => Some((x, k)),
                Inline::Atom { .. } => None,
            })
            .find_map(|(x, k)| {
                let qui = da;
                da += x.len();
                (k.is_none() && !x.is_empty()).then_some(qui)
            })?;
        let abito = Abito {
            o: Rc::new(stili.opachi(stile.as_deref()).to_vec()),
            ..Abito::intero(&stili.text(stile.as_deref(), &[]), None, None)
        };
        let tratto = caratteri::Tratto::di(
            &self.confronto.aperto.base.styles,
            para.props.style.as_deref(),
            para.props_of_char(nudo),
            Scrittura::Latina,
        );
        Some((abito, tratto))
    }

    /// L'aspetto del testo di uno stile, nell'`.odt` e nel pacchetto.
    fn riferimento(&self, para: &Paragraph) -> (TextProps, caratteri::Tratto) {
        let stili = &self.confronto.aperto.doc.styles;
        let in_elenco = para.props.numbering.is_some_and(|n| n.num != 0);
        let stile = self.stile(para.props.style.as_deref(), in_elenco);
        let testo = match &stile.nuovo {
            Some(nuovo) => {
                let mut testo = stili.text(None, &[]);
                testo.over(&nuovo.testo);
                testo
            }
            None => stili.text(stile.nome.as_deref(), &[]),
        };
        let tratto = caratteri::Tratto::di(
            &self.confronto.voluto.styles,
            para.props.style.as_deref(),
            &CharProps::default(),
            Scrittura::Latina,
        );
        (testo, tratto)
    }
}

/// `xml` senza i nomi che non dicono niente (`xml:id`, i segni di revisione di
/// LibreOffice, il nome di uno stile automatico), coi nomi degli stili
/// automatici per esteso.
fn senza_attributi(xml: &str, automatici: Option<&HashMap<String, String>>) -> String {
    let mut out = String::with_capacity(xml.len());
    let mut resto = xml;
    while let Some(da) = resto.find('<') {
        let a = resto[da..].find('>').map_or(resto.len(), |n| da + n + 1);
        out.push_str(&resto[..da]);
        let tag = &resto[da..a];
        resto = &resto[a..];
        let Some((nome, attrs)) = keys::tag(tag).filter(|_| !tag.starts_with("</")) else {
            out.push_str(tag);
            continue;
        };
        out.push_str(&nome);
        for (k, v) in &attrs {
            if k == "xml:id" || k.contains("rsid") || (automatici.is_none() && k == "style:name") {
                continue;
            }
            let esteso = automatici
                .filter(|_| k.ends_with(":style-name"))
                .and_then(|stili| stili.get(v));
            out.push_str(&format!(" {k}={:?}", esteso.unwrap_or(v)));
        }
        out.push_str(if tag.ends_with("/>") { "/>" } else { ">" });
    }
    out.push_str(resto);
    out
}

/// La chiave di un paragrafo dell'`.odt`: lo stile del suo tag.
pub(super) fn stile_della_chiave(para: &Para) -> Option<String> {
    let key: ParaKey = blob::decode(para.k.as_deref()?).ok()?;
    let (_, attrs) = keys::tag(&key.tag)?;
    (attrs.into_iter())
        .find(|(k, _)| k == "text:style-name")
        .map(|(_, v)| v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_tratto_si_taglia_dove_finiscono_gli_stessi_paragrafi() {
        // Diviso, fuso, cambiato, aggiunto in mezzo, tolto.
        assert_eq!(
            gruppi(&["uno due", "tre"], &["uno", "due", "tre"]),
            [(1, 2), (1, 1)]
        );
        assert_eq!(
            gruppi(&["uno", "due", "tre"], &["uno due", "tre"]),
            [(2, 1), (1, 1)]
        );
        assert_eq!(gruppi(&["uno due"], &["uno tre"]), [(1, 1)]);
        assert_eq!(gruppi(&[], &["x", "y"]), [(0, 2)]);
        assert_eq!(gruppi(&["x"], &[]), [(1, 0)]);
        assert_eq!(gruppi(&["parola"], &["par", "ola"]), [(1, 2)]);
    }

    #[test]
    fn la_firma_non_conta_i_nomi() {
        let stili = HashMap::from([
            ("P1".to_string(), "x".to_string()),
            ("P2".to_string(), "x".to_string()),
            ("P3".to_string(), "y".to_string()),
        ]);
        let firma = |n: &str| {
            senza_attributi(
                &format!("<text:p text:style-name=\"P{n}\" xml:id=\"a{n}\">a</text:p>"),
                Some(&stili),
            )
        };
        assert_eq!(firma("1"), firma("2"));
        assert_ne!(firma("1"), firma("3"));
    }
}
