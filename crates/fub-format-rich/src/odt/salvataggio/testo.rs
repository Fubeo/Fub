//! Un paragrafo del pacchetto prima e dopo: se è cambiato, e come la modifica
//! passa ai tratti del paragrafo dell'`.odt`.
//!
//! Il testo dei due lati di partenza è lo stesso (lo dice la corrispondenza):
//! un carattere rimasto riprende i dati opachi del suo tratto, uno nuovo
//! quelli del vicino con lo stesso formato. Gli oggetti che il pacchetto
//! mostra vanno dove stanno i loro nel pacchetto; quelli che non mostra
//! ([`Coppia::nascosti`]) restano soltanto se il loro punto si riconosce
//! ancora con certezza.

use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use wordcraft_doc::para::OBJ;
use wordcraft_doc::{CharProps, InlineObject, ParaProps, Paragraph, StyleSheet, TextColor};

use super::super::corrispondenza::Coppia;
use super::super::keys::AtomKey;
use super::super::styles::{Opachi, Styles, TextProps};
use super::super::write::struttura::{self, aspetto};
use super::caratteri::{Abito, Scrittura, Tratto};
use super::struttura::{residuo, stile_della_chiave};
use super::{elenchi, Rifiuto};
use crate::projection::{AtomKind, Inline, Para};
use crate::{blob, diff, RichError};

/// Quanti pezzi di testo per lato fanno riconoscere un punto.
const CONTESTO: usize = 12;

/// Un pezzo del testo di un paragrafo del pacchetto.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Pezzo {
    Carattere(char),
    /// La fine di un paragrafo, fra più paragrafi di fila.
    Fine,
    /// L'oggetto con questo numero nel paragrafo: ognuno è uguale solo a sé.
    Oggetto(usize),
}

/// Che cosa è cambiato in un paragrafo.
pub(super) enum Esito {
    Uguale,
    /// Il testo o il formato dei caratteri.
    Testo,
    /// Lo stile, la disposizione, l'elenco o il segno di un paragrafo vuoto.
    Disposizione {
        stesso_testo: bool,
    },
}

/// Se due paragrafi hanno lo stesso stile, lo stesso elenco e la stessa
/// disposizione, comunque siano scritti.
pub(super) fn pari(
    (a, stili_a): (&ParaProps, &StyleSheet),
    (b, stili_b): (&ParaProps, &StyleSheet),
) -> bool {
    if a == b && std::ptr::eq(stili_a, stili_b) {
        return true;
    }
    let (ra, rb) = (stili_a.resolve_para(a), stili_b.resolve_para(b));
    let numero = |n: Option<wordcraft_doc::props::NumRef>| n.filter(|n| n.num != 0);
    // In un elenco un rientro detto dal paragrafo vince su quello del livello.
    let rientri = |p: &ParaProps| (p.indent_left.is_some(), p.indent_first.is_some());
    let nome = |p: &ParaProps| p.style.clone().unwrap_or_else(|| "Normal".into());
    nome(a) == nome(b)
        && numero(ra.numbering) == numero(rb.numbering)
        && a.list_item == b.list_item
        && residuo(a) == residuo(b)
        && elenchi::stessa_disposizione(&ra, &rb)
        && (numero(ra.numbering).is_none() || rientri(a) == rientri(b))
}

/// Se il formato del tratto di un oggetto cambia qualcosa: il codec non lo
/// scrive, e chi lo cambia va rifiutato. Ciò che si ignora è tutto qui:
///
/// - di un **segno** (un segnalibro, l'inizio di un commento) non conta
///   niente: non si vede, e un formato passato sul testo attorno lo prende
///   senza che nessuno l'abbia voluto;
/// - di un **disegno** (un'immagine, una forma) non conta l'aspetto delle
///   lettere, che non ha. Contano il link, il nascosto, la posizione e tutto
///   il resto.
fn stesso_formato(oggetto: &InlineObject, a: &Tratto, b: &Tratto) -> bool {
    match oggetto {
        _ if oggetto.is_marker() => true,
        InlineObject::Image { .. }
        | InlineObject::Graphic { .. }
        | InlineObject::Shape { .. }
        | InlineObject::Group { .. } => a.senza_lettere() == b.senza_lettere(),
        _ => a == b,
    }
}

/// Se gli oggetti di un paragrafo, gli stessi nei due lati, hanno ancora il
/// loro formato.
fn stessi_oggetti(para: &Paragraph, prima: &Letto, dopo: &Letto) -> bool {
    let posti = |letto: &Letto| -> Vec<usize> {
        (0..letto.pezzi.len())
            .filter(|&i| matches!(letto.pezzi[i], Pezzo::Oggetto(_)))
            .collect()
    };
    (posti(prima).into_iter().zip(posti(dopo)).zip(&para.objects))
        .all(|((i, j), oggetto)| stesso_formato(oggetto, prima.tratto(i), dopo.tratto(j)))
}

pub(super) struct Lati<'a> {
    /// Il paragrafo del pacchetto di partenza, coi suoi stili.
    pub prima: (&'a Paragraph, &'a StyleSheet),
    /// Quello del pacchetto salvato.
    pub dopo: (&'a Paragraph, &'a StyleSheet),
    pub docx: &'a [usize],
    /// Il segno di una voce chiede un aspetto suo, e il file non lo dice.
    pub altro_segno: bool,
}

/// Un lato, pezzo per pezzo: ogni pezzo e il numero del suo formato.
struct Letto {
    pezzi: Vec<Pezzo>,
    formato: Vec<usize>,
    formati: Vec<Tratto>,
}

impl Letto {
    fn di(para: &Paragraph, styles: &StyleSheet) -> Letto {
        let style = para.props.style.as_deref();
        let mut out = Letto {
            pezzi: Vec::new(),
            formato: Vec::new(),
            formati: Vec::new(),
        };
        let mut oggetti = 0;
        for (range, props) in para.run_ranges() {
            // Il formato del tratto, per ogni scrittura che c'è dentro.
            let mut numeri: [Option<usize>; 3] = [None; 3];
            for c in para.text[range].chars() {
                let scrittura = Scrittura::di(c);
                let numero = *numeri[scrittura as usize].get_or_insert_with(|| {
                    out.formati
                        .push(Tratto::di(styles, style, props, scrittura));
                    out.formati.len() - 1
                });
                out.pezzi.push(if c == OBJ {
                    oggetti += 1;
                    Pezzo::Oggetto(oggetti - 1)
                } else {
                    Pezzo::Carattere(c)
                });
                out.formato.push(numero);
            }
        }
        out
    }

    fn tratto(&self, i: usize) -> &Tratto {
        &self.formati[self.formato[i]]
    }
}

fn revisione(props: &CharProps) -> bool {
    props.ins.is_some() || props.del.is_some() || props.fmt_change.is_some()
}

impl Lati<'_> {
    fn docx(&self) -> Vec<usize> {
        self.docx.to_vec()
    }

    fn letti(&self) -> (Letto, Letto) {
        (
            Letto::di(self.prima.0, self.prima.1),
            Letto::di(self.dopo.0, self.dopo.1),
        )
    }

    /// Che cosa è cambiato nel paragrafo; un errore se è una cosa che non si
    /// porta.
    pub fn confronta(&self) -> Result<Esito, RichError> {
        let (a, b) = (self.prima.0, self.dopo.0);
        if revisione(&b.mark) || b.runs.iter().any(|run| revisione(&run.props)) {
            return Err(Rifiuto::Revisione { docx: self.docx() }.into());
        }
        let (prima, dopo) = self.letti();
        let segno = |(para, styles): (&Paragraph, &StyleSheet)| {
            Tratto::segno(styles, para.props.style.as_deref(), &para.mark)
        };
        // Un paragrafo che resta vuoto o lo diventa ha l'aspetto del segno.
        let vuoto = b.text.is_empty();
        let pari = pari((&a.props, self.prima.1), (&b.props, self.dopo.1))
            && !(vuoto && segno(self.prima) != segno(self.dopo))
            && !self.altro_segno;
        if a.objects != b.objects {
            return match pari {
                true => Err(Rifiuto::Oggetto { docx: self.docx() }.into()),
                false => Ok(Esito::Disposizione {
                    stesso_testo: false,
                }),
            };
        }
        if pari && !stessi_oggetti(b, &prima, &dopo) {
            return Err(Rifiuto::Formato { docx: self.docx() }.into());
        }
        let stesso = prima.pezzi == dopo.pezzi;
        let stesso_testo = stesso
            && (0..prima.pezzi.len()).all(|i| {
                !matches!(prima.pezzi[i], Pezzo::Carattere(_)) || prima.tratto(i) == dopo.tratto(i)
            });
        Ok(match (pari, stesso_testo) {
            (true, true) => Esito::Uguale,
            (true, false) if !vuoto => Esito::Testo,
            _ => Esito::Disposizione {
                stesso_testo: stesso_testo
                    && a.props.style.as_deref().unwrap_or("Normal")
                        == b.props.style.as_deref().unwrap_or("Normal"),
            },
        })
    }

    /// Il paragrafo dell'`.odt` con la modifica.
    pub fn porta(&self, odt: &Para, coppia: &Coppia, stili: &Styles) -> Result<Para, RichError> {
        let docx = || self.docx();
        if !scrivibile(&self.dopo.0.text) {
            return Err(Rifiuto::Carattere { docx: docx() }.into());
        }
        let (prima, dopo) = self.letti();
        let (caratteri, oggetti) = tratti(odt);
        let solo_testo = |letto: &Letto| -> Vec<usize> {
            (0..letto.pezzi.len())
                .filter(|&i| matches!(letto.pezzi[i], Pezzo::Carattere(_)))
                .collect()
        };
        let (testo_prima, testo_dopo) = (solo_testo(&prima), solo_testo(&dopo));
        // Il testo di partenza è quello dell'`.odt`, carattere per carattere.
        let uguali = testo_prima.len() == caratteri.len()
            && (testo_prima.iter().zip(&caratteri))
                .all(|(&i, (c, _))| prima.pezzi[i] == Pezzo::Carattere(*c));
        let mostrati = (prima.pezzi.iter())
            .filter(|p| matches!(p, Pezzo::Oggetto(_)))
            .count();
        if !uguali || mostrati != coppia.oggetti.len() {
            return Err(Rifiuto::Rilettura { docx: docx() }.into());
        }

        // Dove finisce ogni oggetto, contato in caratteri del testo nuovo.
        let punto_di = |pezzi: &[Pezzo], cercato: usize| {
            let at = pezzi.iter().position(|p| *p == Pezzo::Oggetto(cercato))?;
            Some(caratteri_prima(pezzi, at))
        };
        let mut punti: Vec<(usize, usize)> = Vec::new();
        for &(posto, da) in &oggetti {
            let mostrati: Vec<usize> = (0..coppia.oggetti.len())
                .filter(|&n| coppia.oggetti[n] == posto)
                .collect();
            let punto = if mostrati.is_empty() {
                match nascosto(&prima.pezzi, &dopo.pezzi, da) {
                    Some(punto) => punto,
                    None if calcolato(&odt.c[posto]) => continue,
                    None => {
                        let specie = specie(coppia, posto);
                        return Err(Rifiuto::Nascosto {
                            docx: docx(),
                            specie,
                        }
                        .into());
                    }
                }
            } else {
                // Un segno solo dell'`.odt` che nel pacchetto ne vale due non
                // si divide.
                let mut dove = mostrati.iter().map(|&n| punto_di(&dopo.pezzi, n));
                let primo = dove.next().flatten();
                match primo {
                    Some(punto) if dove.all(|altro| altro == Some(punto)) => punto,
                    _ => return Err(Rifiuto::Oggetto { docx: docx() }.into()),
                }
            };
            punti.push((punto, posto));
        }
        punti.sort_unstable();

        let abiti = self.abiti(odt, stili, &prima, &dopo, &testo_prima, &caratteri)?;
        let mut c: Vec<Inline> = Vec::new();
        let mut corrente: Option<(Rc<Abito>, String)> = None;
        let mut punti = punti.into_iter().peekable();
        // Un giro in più, per gli oggetti in fondo.
        let nuovi = (testo_dopo.iter().zip(&abiti)).map(Some).chain([None]);
        for (q, nuovo) in nuovi.enumerate() {
            while let Some((_, posto)) = punti.next_if(|(punto, _)| *punto == q) {
                c.extend(corrente.take().map(|(abito, x)| abito.testo(x)));
                c.push(odt.c[posto].clone());
            }
            let Some((&i, vestito)) = nuovo else { break };
            let Pezzo::Carattere(carattere) = dopo.pezzi[i] else {
                continue;
            };
            match &mut corrente {
                Some((abito, x)) if Rc::ptr_eq(abito, vestito) || abito == vestito => {
                    x.push(carattere)
                }
                _ => {
                    c.extend(corrente.take().map(|(abito, x)| abito.testo(x)));
                    corrente = Some((vestito.clone(), carattere.to_string()));
                }
            }
        }
        c.extend(corrente.map(|(abito, x)| abito.testo(x)));
        Ok(Para { c, ..odt.clone() })
    }

    /// Il formato nell'`.odt` di ogni carattere del testo nuovo.
    ///
    /// Il conto è uno per ogni terna di tratto dell'`.odt`, formato di prima e
    /// formato voluto, non uno per carattere: un testo lungo incollato costa
    /// quanto è lungo.
    fn abiti(
        &self,
        odt: &Para,
        stili: &Styles,
        prima: &Letto,
        dopo: &Letto,
        testo_prima: &[usize],
        caratteri: &[(char, usize)],
    ) -> Result<Vec<Rc<Abito>>, RichError> {
        let rimasti = coppie(&prima.pezzi, &dopo.pezzi);
        // Dal pezzo al numero del suo carattere, per i dati dell'`.odt`.
        let mut numero = vec![usize::MAX; prima.pezzi.len()];
        for (n, &i) in testo_prima.iter().enumerate() {
            numero[i] = n;
        }
        let testuale = |i: usize| matches!(prima.pezzi[i], Pezzo::Carattere(_));
        let rifiuto = || Rifiuto::Formato { docx: self.docx() };
        let mut noti: HashMap<(usize, usize, usize), Rc<Abito>> = HashMap::new();
        let mut porta = |i: usize, j: usize| -> Result<Rc<Abito>, Rifiuto> {
            let posto = caratteri[numero[i]].1;
            let chiave = (posto, prima.formato[i], dopo.formato[j]);
            if let Some(abito) = noti.get(&chiave) {
                return Ok(abito.clone());
            }
            let (da, a) = (prima.tratto(i), dopo.tratto(j));
            let abito = abito_di(&odt.c[posto]).cambiato(da, a);
            let mut abito = abito.ok_or_else(rifiuto)?;
            // Il colore automatico non si scrive sopra un altro: si toglie chi
            // lo dà. Quello di un link è lo stile dei link, e resta.
            let colore = &a.visto.color;
            if da.visto.color != *colore && *colore == TextColor::Auto {
                let suo = aspetto(stili, None, abito.k.as_deref()).map_err(|_| rifiuto())?;
                if suo.color.is_some() {
                    if a.visto.link.is_some() {
                        return Err(rifiuto());
                    }
                    abito.k = None;
                }
            }
            let abito = Rc::new(abito);
            noti.insert(chiave, abito.clone());
            Ok(abito)
        };
        // Il primo carattere rimasto da ogni pezzo in poi.
        let mut destre = vec![None; dopo.pezzi.len() + 1];
        for j in (0..dopo.pezzi.len()).rev() {
            destre[j] = rimasti[j].filter(|&i| testuale(i)).or(destre[j + 1]);
        }
        let mut ultimo: Option<(Intorno, Rc<Abito>)> = None;

        let mut out: Vec<Rc<Abito>> = Vec::new();
        // L'ultimo carattere rimasto prima di qui, e il primo dopo.
        let mut sinistra: Option<usize> = None;
        for (j, pezzo) in dopo.pezzi.iter().enumerate() {
            let rimasto = rimasti[j];
            if !matches!(pezzo, Pezzo::Carattere(_)) {
                continue;
            }
            let a = dopo.tratto(j);
            if let Some(i) = rimasto {
                out.push(porta(i, j)?);
                sinistra = Some(i);
                continue;
            }
            let destra = destre[j + 1];
            let chiave = (sinistra, destra, dopo.formato[j]);
            if let Some((nota, abito)) = &ultimo {
                if *nota == chiave {
                    out.push(abito.clone());
                    continue;
                }
            }
            // Prima ciò che il testo nuovo sostituisce, poi i vicini: chi ha
            // già il formato voluto lo dà com'è, con i suoi involucri.
            let tolti = sinistra.map_or(0, |i| i + 1)..destra.unwrap_or(prima.pezzi.len());
            let mut candidati = (tolti.clone().filter(|&i| testuale(i)))
                .chain(sinistra)
                .chain(destra);
            let uguale = candidati.find(|&i| prima.tratto(i) == a);
            let vicino = uguale
                .or(sinistra)
                .or(destra)
                .or_else(|| tolti.clone().find(|&i| testuale(i)));
            let abito = match vicino {
                Some(i) => porta(i, j)?,
                None => {
                    let (abito, da) = self.nudo(odt, stili);
                    Rc::new(abito.cambiato(&da, a).ok_or_else(rifiuto)?)
                }
            };
            out.push(abito.clone());
            ultimo = Some((chiave, abito));
        }
        Ok(out)
    }

    /// Il formato del testo in un paragrafo che non ne ha: quello del suo
    /// stile, che nel pacchetto è quello del segno di paragrafo.
    fn nudo(&self, odt: &Para, stili: &Styles) -> (Abito, Tratto) {
        let stile = stile_della_chiave(odt);
        let (para, styles) = self.prima;
        let segno = Tratto::di(
            styles,
            para.props.style.as_deref(),
            &para.mark,
            Scrittura::Latina,
        );
        let abito = Abito {
            m: stili.text(stile.as_deref(), &[]).marks(),
            ..Abito::default()
        };
        (abito, segno)
    }
}

fn specie(coppia: &Coppia, posto: usize) -> AtomKind {
    (coppia.nascosti.iter())
        .find(|(p, _)| *p == posto)
        .map_or(AtomKind::Opaque, |(_, specie)| *specie)
}

/// Il salto pagina che LibreOffice segna dove l'ha impaginato: lo rifà a ogni
/// apertura, e se il testo attorno cambia non vale più.
fn calcolato(oggetto: &Inline) -> bool {
    matches!(oggetto, Inline::Atom { k: Some(k), .. }
        if blob::decode::<AtomKey>(k).is_ok_and(|k| k.xml.starts_with("<text:soft-page-break")))
}

/// Un paragrafo di partenza: nel pacchetto, e nell'`.odt` se c'è.
pub(super) struct Vecchio<'a> {
    pub docx: &'a Paragraph,
    pub odt: Option<&'a Para>,
    pub coppia: &'a Coppia,
}

/// Un paragrafo voluto, il suo posto, e l'aspetto del testo del suo stile nei
/// due formati.
pub(super) struct Nuovo<'a> {
    pub docx: &'a Paragraph,
    pub posto: Vec<usize>,
    pub riferimento: (TextProps, Tratto),
}

/// I tratti di ogni paragrafo voluto, e quanti caratteri prende da ognuno di
/// partenza.
pub(super) type Portati = (Vec<Vec<struttura::Tratto>>, Vec<Vec<usize>>);

/// I caratteri rimasti accanto a un testo nuovo, e il suo formato.
type Intorno = (Option<usize>, Option<usize>, usize);

/// Il testo di più paragrafi di fila, coi dati dell'`.odt`: il testo passa da
/// un paragrafo all'altro quando si dividono e si fondono. Ogni tratto ha il
/// suo aspetto per intero, perché il paragrafo in cui finisce può averne un
/// altro. `accanto` è il testo che scriverebbe chi va a capo nei paragrafi
/// vicini: quello di chi non ha altro testo da cui prendere il suo.
pub(super) fn porta_gruppo(
    vecchi: &[Vecchio],
    nuovi: &[Nuovo],
    accanto: &[(Abito, Tratto)],
    stili: &Styles,
    stili_prima: &StyleSheet,
    stili_dopo: &StyleSheet,
) -> Result<Portati, RichError> {
    for nuovo in nuovi {
        let docx = || nuovo.posto.clone();
        let para = nuovo.docx;
        if revisione(&para.mark) || para.runs.iter().any(|run| revisione(&run.props)) {
            return Err(Rifiuto::Revisione { docx: docx() }.into());
        }
        if !scrivibile(&para.text) {
            return Err(Rifiuto::Carattere { docx: docx() }.into());
        }
    }
    let qui = || nuovi.first().map(|n| n.posto.clone()).unwrap_or_default();

    // I due lati di fila. Gli oggetti di partenza hanno un numero solo in
    // tutto il tratto, quelli voluti prendono il numero del loro uguale.
    let mut prima: Vec<Pezzo> = Vec::new();
    let mut formati: Vec<Tratto> = Vec::new();
    let mut formato: Vec<usize> = Vec::new();
    // Di ogni carattere di partenza il suo abito, e di ogni pezzo il
    // paragrafo.
    let mut abiti: Vec<Option<usize>> = Vec::new();
    let mut interi: Vec<Option<Abito>> = Vec::new();
    // Di ogni paragrafo di partenza, gli attributi che il codec non legge.
    let mut opachi: Vec<Rc<Opachi>> = Vec::new();
    let mut di_chi: Vec<usize> = Vec::new();
    let mut inizi: Vec<usize> = Vec::new();
    let mut oggetti: Vec<(&InlineObject, &CharProps, usize)> = Vec::new();
    let mut primi: Vec<usize> = Vec::new();
    for (x, vecchio) in vecchi.iter().enumerate() {
        inizi.push(prima.len());
        primi.push(oggetti.len());
        let letto = Letto::di(vecchio.docx, stili_prima);
        let stile = vecchio.odt.and_then(stile_della_chiave);
        let caratteri = vecchio.odt.map(|odt| tratti(odt).0).unwrap_or_default();
        opachi.push(Rc::new(stili.opachi(stile.as_deref()).to_vec()));
        let suoi = interi.len();
        for tratto in vecchio.odt.map_or(&[][..], |odt| &odt.c) {
            interi.push(match tratto {
                Inline::Text { k, href, .. } => {
                    let testo = aspetto(stili, stile.as_deref(), k.as_deref())?;
                    Some(Abito {
                        o: opachi[x].clone(),
                        ..Abito::intero(&testo, k.clone(), href.clone())
                    })
                }
                Inline::Atom { .. } => None,
            });
        }
        let mut n = 0;
        let mut dentro = 0;
        let props: Vec<&CharProps> = oggetti_di(vecchio.docx);
        for (i, pezzo) in letto.pezzi.iter().enumerate() {
            let uguale = match pezzo {
                Pezzo::Oggetto(k) => {
                    let oggetto = vecchio.docx.objects.get(*k).ok_or(RichError::Fidelity)?;
                    prima.push(Pezzo::Oggetto(oggetti.len()));
                    oggetti.push((oggetto, props[*k], x));
                    dentro += 1;
                    abiti.push(None);
                    true
                }
                altro => {
                    prima.push(*altro);
                    let suo = caratteri.get(n);
                    n += 1;
                    abiti.push(suo.map(|(_, posto)| suoi + posto));
                    suo.is_some_and(|(c, _)| *altro == Pezzo::Carattere(*c))
                }
            };
            if !uguale {
                return Err(Rifiuto::Rilettura { docx: qui() }.into());
            }
            formato.push(formati.len() + letto.formato[i]);
            di_chi.push(x);
        }
        if n != caratteri.len() || dentro != vecchio.coppia.oggetti.len() {
            return Err(Rifiuto::Rilettura { docx: qui() }.into());
        }
        formati.extend(letto.formati);
        prima.push(Pezzo::Fine);
        formato.push(usize::MAX);
        abiti.push(None);
        di_chi.push(x);
    }

    let mut dopo: Vec<Pezzo> = Vec::new();
    let mut nuovi_formati: Vec<(Tratto, usize)> = Vec::new();
    let mut nuovo_formato: Vec<usize> = Vec::new();
    let mut rimasto = vec![false; oggetti.len()];
    for (y, nuovo) in nuovi.iter().enumerate() {
        let letto = Letto::di(nuovo.docx, stili_dopo);
        let props = oggetti_di(nuovo.docx);
        for (i, pezzo) in letto.pezzi.iter().enumerate() {
            dopo.push(match pezzo {
                Pezzo::Oggetto(k) => {
                    let docx = || nuovo.posto.clone();
                    let voluto = nuovo.docx.objects.get(*k).ok_or(RichError::Fidelity)?;
                    let n = (0..oggetti.len())
                        .find(|&n| !rimasto[n] && oggetti[n].0 == voluto)
                        .ok_or_else(|| Rifiuto::Oggetto { docx: docx() })?;
                    rimasto[n] = true;
                    let (_, suo, x) = oggetti[n];
                    let tratto = |styles, para: &Paragraph, props| {
                        let stile = para.props.style.as_deref();
                        Tratto::di(styles, stile, props, Scrittura::Latina)
                    };
                    if suo != props[*k]
                        && !stesso_formato(
                            voluto,
                            &tratto(stili_prima, vecchi[x].docx, suo),
                            &tratto(stili_dopo, nuovo.docx, props[*k]),
                        )
                    {
                        return Err(Rifiuto::Formato { docx: docx() }.into());
                    }
                    Pezzo::Oggetto(n)
                }
                altro => *altro,
            });
            nuovo_formato.push(nuovi_formati.len() + letto.formato[i]);
        }
        nuovi_formati.extend(letto.formati.into_iter().map(|t| (t, y)));
        dopo.push(Pezzo::Fine);
        nuovo_formato.push(usize::MAX);
    }

    let rimasti = match (vecchi.len(), nuovi.len()) {
        (1, 1) => coppie(&prima, &dopo),
        _ => per_parole(&prima, &dopo),
    };
    let mut contributi = vec![vec![0; vecchi.len()]; nuovi.len()];
    let mut restano = vec![false; vecchi.len()];
    let mut y = 0;
    for (j, pezzo) in dopo.iter().enumerate() {
        match (pezzo, rimasti[j]) {
            (Pezzo::Fine, _) => y += 1,
            (Pezzo::Carattere(_), Some(i)) => {
                contributi[y][di_chi[i]] += 1;
                restano[di_chi[i]] = true;
            }
            _ => {}
        }
    }
    // Un oggetto che si vede se ne va soltanto col suo paragrafo, e fra due
    // uguali deve essere lo stesso quale.
    for (n, (oggetto, _, x)) in oggetti.iter().enumerate() {
        if rimasto[n] {
            continue;
        }
        let gemello = (0..oggetti.len()).any(|m| m != n && oggetti[m].0 == *oggetto && rimasto[m]);
        if restano[*x] || gemello {
            return Err(Rifiuto::Oggetto { docx: qui() }.into());
        }
    }

    // Dove finisce ogni oggetto, contato in caratteri e fini di paragrafo.
    let mut punti: Vec<(usize, usize, usize, &Inline)> = Vec::new();
    for (x, vecchio) in vecchi.iter().enumerate() {
        let Some(odt) = vecchio.odt else { continue };
        for (posto, da) in tratti(odt).1 {
            let mostrati: Vec<usize> = (0..vecchio.coppia.oggetti.len())
                .filter(|&n| vecchio.coppia.oggetti[n] == posto)
                .map(|n| primi[x] + n)
                .collect();
            let punto = if mostrati.is_empty() {
                let mut inizio = inizi[x];
                let mut visti = 0;
                while visti < da {
                    visti += usize::from(matches!(prima[inizio], Pezzo::Carattere(_)));
                    inizio += 1;
                }
                match dove(&prima, &dopo, inizio) {
                    Some(at) => caratteri_prima(&dopo, at),
                    None if calcolato(&odt.c[posto]) => continue,
                    None => {
                        let specie = specie(vecchio.coppia, posto);
                        let docx = qui();
                        return Err(Rifiuto::Nascosto { docx, specie }.into());
                    }
                }
            } else {
                if mostrati.iter().all(|&n| !rimasto[n]) {
                    continue;
                }
                let mut dove = mostrati.iter().map(|&n| {
                    let at = dopo.iter().position(|p| *p == Pezzo::Oggetto(n))?;
                    Some(caratteri_prima(&dopo, at))
                });
                match dove.next().flatten() {
                    Some(punto) if dove.all(|altro| altro == Some(punto)) => punto,
                    _ => return Err(Rifiuto::Oggetto { docx: qui() }.into()),
                }
            };
            punti.push((punto, x, posto, &odt.c[posto]));
        }
    }
    punti.sort_by_key(|(punto, x, posto, _)| (*punto, *x, *posto));

    // Il primo carattere rimasto da ogni pezzo in poi.
    let testuale = |i: usize| matches!(prima[i], Pezzo::Carattere(_));
    let mut destre = vec![None; dopo.len() + 1];
    for j in (0..dopo.len()).rev() {
        destre[j] = rimasti[j].filter(|&i| testuale(i)).or(destre[j + 1]);
    }
    let mut c: Vec<struttura::Tratto> = Vec::new();
    let mut out: Vec<Vec<struttura::Tratto>> = Vec::new();
    let fatto = |(abito, x): (Rc<Abito>, String)| (abito.testo(x), abito.o.clone());
    let mut corrente: Option<(Rc<Abito>, String)> = None;
    let mut punti = punti.into_iter().peekable();
    let mut sinistra: Option<usize> = None;
    let mut ultimo: Option<(Intorno, Rc<Abito>)> = None;
    let mut noti: HashMap<(usize, usize, usize), Rc<Abito>> = HashMap::new();
    let mut q = 0;
    for (j, pezzo) in dopo.iter().enumerate() {
        if matches!(pezzo, Pezzo::Oggetto(_)) {
            continue;
        }
        while let Some((_, x, _, oggetto)) = punti.next_if(|(punto, ..)| *punto == q) {
            c.extend(corrente.take().map(fatto));
            c.push((oggetto.clone(), opachi[x].clone()));
        }
        q += 1;
        let Pezzo::Carattere(carattere) = pezzo else {
            c.extend(corrente.take().map(fatto));
            out.push(std::mem::take(&mut c));
            continue;
        };
        let (voluto, y) = &nuovi_formati[nuovo_formato[j]];
        let rifiuto = || Rifiuto::Formato {
            docx: nuovi[*y].posto.clone(),
        };
        let mut porta = |i: usize| -> Result<Rc<Abito>, Rifiuto> {
            let suo = abiti[i].ok_or_else(rifiuto)?;
            let chiave = (suo, formato[i], nuovo_formato[j]);
            if let Some(abito) = noti.get(&chiave) {
                return Ok(abito.clone());
            }
            let abito = (interi[suo].as_ref())
                .and_then(|abito| abito.cambiato(&formati[formato[i]], voluto))
                .ok_or_else(rifiuto)?;
            let abito = Rc::new(abito);
            noti.insert(chiave, abito.clone());
            Ok(abito)
        };
        let vestito = if let Some(i) = rimasti[j] {
            sinistra = Some(i);
            porta(i)?
        } else {
            let destra = destre[j];
            let chiave = (sinistra, destra, nuovo_formato[j]);
            match &ultimo {
                Some((nota, abito)) if *nota == chiave => abito.clone(),
                _ => {
                    // Come in un paragrafo solo: prima ciò che il testo nuovo
                    // sostituisce, poi i vicini.
                    let fine = destra.unwrap_or(prima.len());
                    let da = sinistra.map_or(0, |i| i + 1).min(fine);
                    let tolti = || (da..fine).filter(|&i| testuale(i));
                    let vicino = (tolti().chain(sinistra).chain(destra))
                        .find(|&i| formati[formato[i]] == *voluto)
                        .or(sinistra)
                        .or(destra)
                        .or_else(|| tolti().next());
                    let dal_vicino = vicino.and_then(|i| porta(i).ok());
                    let uguale = || accanto.iter().find(|(_, suo)| suo == voluto);
                    let (testo, stile) = &nuovi[*y].riferimento;
                    let abito = dal_vicino
                        .or_else(|| uguale().map(|(abito, _)| Rc::new(abito.clone())))
                        .or_else(|| {
                            let intero = Abito::intero(testo, None, None);
                            intero.cambiato(stile, voluto).map(Rc::new)
                        })
                        .or_else(|| {
                            (accanto.iter())
                                .find_map(|(abito, suo)| abito.cambiato(suo, voluto))
                                .map(Rc::new)
                        })
                        .ok_or_else(rifiuto)?;
                    ultimo = Some((chiave, abito.clone()));
                    abito
                }
            }
        };
        match &mut corrente {
            Some((abito, x)) if Rc::ptr_eq(abito, &vestito) || *abito == vestito => {
                x.push(*carattere)
            }
            _ => {
                c.extend(corrente.take().map(fatto));
                corrente = Some((vestito, carattere.to_string()));
            }
        }
    }
    Ok((out, contributi))
}

/// Il formato di ogni oggetto del paragrafo.
fn oggetti_di(para: &Paragraph) -> Vec<&CharProps> {
    (para.run_ranges())
        .flat_map(|(range, props)| {
            let quanti = para.text[range].chars().filter(|c| *c == OBJ).count();
            std::iter::repeat_n(props, quanti)
        })
        .collect()
}

/// Un testo che un `.odt` può avere.
fn scrivibile(testo: &str) -> bool {
    !(testo.chars())
        .any(|c| (c < ' ' && c != '\t' && c != '\n') || matches!(c, '\u{fffe}' | '\u{ffff}'))
}

/// Come [`coppie`], ma nel mezzo le parole restano intere: fra più paragrafi
/// le lettere uguali per caso sono troppe.
fn per_parole(a: &[Pezzo], b: &[Pezzo]) -> Vec<Option<usize>> {
    let mut out = vec![None; b.len()];
    // Un inizio o una fine in comune non taglia una parola: due parole diverse
    // cominciano spesso con le stesse lettere.
    let lettera = |p: Option<&Pezzo>| matches!(p, Some(Pezzo::Carattere(c)) if c.is_alphanumeric());
    let dentro = |lato: &[Pezzo], at: usize| {
        at.checked_sub(1).is_some_and(|x| lettera(lato.get(x))) && lettera(lato.get(at))
    };
    let parole = |lato: &[Pezzo]| -> Vec<Vec<Pezzo>> {
        (lato.chunk_by(|x, y| lettera(Some(x)) && lettera(Some(y))))
            .map(<[Pezzo]>::to_vec)
            .collect()
    };
    let mut p = comune(a.iter(), b.iter());
    while dentro(a, p) || dentro(b, p) {
        p -= 1;
    }
    let mut s = comune(a[p..].iter().rev(), b[p..].iter().rev());
    while dentro(a, a.len() - s) || dentro(b, b.len() - s) {
        s -= 1;
    }
    for (j, posto) in out.iter_mut().enumerate().take(p) {
        *posto = Some(j);
    }
    for k in 1..=s {
        out[b.len() - k] = Some(a.len() - k);
    }
    let (pa, pb) = (parole(&a[p..a.len() - s]), parole(&b[p..b.len() - s]));
    let inizi = |parole: &[Vec<Pezzo>]| -> Vec<usize> {
        let mut at = p;
        (parole.iter())
            .map(|parola| {
                at += parola.len();
                at - parola.len()
            })
            .collect()
    };
    let (ia, ib) = (inizi(&pa), inizi(&pb));
    // Prima le parole, poi gli spazi e i segni fra due parole rimaste: contati
    // insieme, uno spazio può valere quanto una parola. Una fine di paragrafo
    // non si accosta: una parola può passare di là.
    let mut rimaste: Vec<(usize, usize)> = Vec::new();
    let soli = |lato: &[Vec<Pezzo>], dove: Range<usize>, parole: bool| -> Vec<usize> {
        dove.filter(|&x| lato[x][0] != Pezzo::Fine && lettera(lato[x].first()) == parole)
            .collect()
    };
    let uguali = |qui: Range<usize>, la: Range<usize>, parole: bool| -> Vec<(usize, usize)> {
        let (xa, xb) = (soli(&pa, qui, parole), soli(&pb, la, parole));
        let di = |lato: &[Vec<Pezzo>], dove: &[usize]| -> Vec<Vec<Pezzo>> {
            dove.iter().map(|&x| lato[x].clone()).collect()
        };
        (diff::common(&di(&pa, &xa), &di(&pb, &xb)).into_iter())
            .map(|(x, y)| (xa[x], xb[y]))
            .collect()
    };
    let (mut da, mut verso) = (0, 0);
    let parole_rimaste = uguali(0..pa.len(), 0..pb.len(), true);
    for (x, y) in parole_rimaste.into_iter().chain([(pa.len(), pb.len())]) {
        rimaste.extend(uguali(da..x, verso..y, false));
        rimaste.push((x, y));
        (da, verso) = (x + 1, y + 1);
    }
    let (mut da, mut verso) = (p, p);
    for (x, y) in rimaste {
        let fino = (
            ia.get(x).copied().unwrap_or(a.len() - s),
            ib.get(y).copied().unwrap_or(b.len() - s),
        );
        attaccate((a, da..fino.0), (b, verso..fino.1), &mut out);
        let lunga = pa.get(x).map_or(0, Vec::len);
        for k in 0..lunga {
            out[fino.1 + k] = Some(fino.0 + k);
        }
        (da, verso) = (fino.0 + lunga, fino.1 + lunga);
    }
    out
}

/// Di ogni taglio fra i paragrafi `prima` e `dopo` — quanti ne stanno al di qua
/// da un lato e dall'altro — se nessuna lettera rimasta lo passa.
pub(super) fn tagli(prima: &[&str], dopo: &[&str]) -> impl Fn(usize, usize) -> bool {
    let pezzi = |lato: &[&str]| {
        let mut out = Vec::new();
        let mut fini = vec![0];
        for testo in lato {
            out.extend(testo.chars().map(Pezzo::Carattere));
            out.push(Pezzo::Fine);
            fini.push(out.len());
        }
        (out, fini)
    };
    let ((a, fini_a), (b, fini_b)) = (pezzi(prima), pezzi(dopo));
    let lettera = |p: &Pezzo| matches!(p, Pezzo::Carattere(c) if c.is_alphanumeric());
    let (vengono, vanno): (Vec<usize>, Vec<usize>) = (per_parole(&a, &b).into_iter().enumerate())
        .filter_map(|(y, x)| Some((x?, y)))
        .filter(|(x, _)| lettera(&a[*x]))
        .unzip();
    move |na, nb| {
        vengono.partition_point(|x| *x < fini_a[na]) == vanno.partition_point(|y| *y < fini_b[nb])
    }
}

/// Fra due parole rimaste, le parole che una fusione ha attaccato o una
/// divisione ha tagliato: ciò che i due lati hanno in comune all'inizio e alla
/// fine, senza le fini di paragrafo, fin dove una parola finisce. Fra una parola
/// sola e un'altra è la stessa, scritta in un altro modo.
fn attaccate(
    (a, qui): (&[Pezzo], Range<usize>),
    (b, la): (&[Pezzo], Range<usize>),
    out: &mut [Option<usize>],
) {
    let senza_fini = |lato: &[Pezzo], dove: Range<usize>| -> Vec<usize> {
        dove.filter(|&x| lato[x] != Pezzo::Fine).collect()
    };
    let (sa, sb) = (senza_fini(a, qui), senza_fini(b, la));
    if sa.is_empty() || sb.is_empty() {
        return;
    }
    let lettera = |p: &Pezzo| matches!(p, Pezzo::Carattere(c) if c.is_alphanumeric());
    // Se fra il pezzo `n - 1` e il pezzo `n` finisce una parola.
    let confine = |lato: &[Pezzo], dove: &[usize], n: usize| {
        n == 0
            || n >= dove.len()
            || dove[n - 1] + 1 != dove[n]
            || !lettera(&lato[dove[n - 1]])
            || !lettera(&lato[dove[n]])
    };
    let una = |lato: &[Pezzo], dove: &[usize]| (1..dove.len()).all(|n| !confine(lato, dove, n));
    let stessa = una(a, &sa) && una(b, &sb);
    let pezzi =
        |lato: &[Pezzo], dove: &[usize]| -> Vec<Pezzo> { dove.iter().map(|&x| lato[x]).collect() };
    let (ca, cb) = (pezzi(a, &sa), pezzi(b, &sb));
    let mut p = comune(ca.iter(), cb.iter());
    while !stessa && !confine(a, &sa, p) && !confine(b, &sb, p) {
        p -= 1;
    }
    let mut s = comune(ca[p..].iter().rev(), cb[p..].iter().rev());
    while !stessa && !confine(a, &sa, sa.len() - s) && !confine(b, &sb, sb.len() - s) {
        s -= 1;
    }
    let coppie = (0..p).map(|k| (k, k));
    for (x, y) in coppie.chain((1..=s).map(|k| (sa.len() - k, sb.len() - k))) {
        out[sb[y]] = Some(sa[x]);
    }
}

/// I caratteri di un paragrafo dell'`.odt`, ognuno col posto del suo tratto.
type Caratteri = Vec<(char, usize)>;

/// I caratteri del paragrafo, e gli oggetti: il
/// posto fra i tratti e quanti caratteri hanno prima.
fn tratti(odt: &Para) -> (Caratteri, Vec<(usize, usize)>) {
    let (mut caratteri, mut oggetti) = (Vec::new(), Vec::new());
    for (posto, tratto) in odt.c.iter().enumerate() {
        match tratto {
            Inline::Text { x, .. } => caratteri.extend(x.chars().map(|c| (c, posto))),
            Inline::Atom { .. } => oggetti.push((posto, caratteri.len())),
        }
    }
    (caratteri, oggetti)
}

fn abito_di(tratto: &Inline) -> Abito {
    match tratto {
        Inline::Text { k, m, href, f, .. } => Abito {
            o: Rc::default(),
            k: k.clone(),
            m: m.clone(),
            href: href.clone(),
            f: f.clone(),
        },
        Inline::Atom { .. } => Abito::default(),
    }
}

fn caratteri_prima(pezzi: &[Pezzo], at: usize) -> usize {
    (pezzi[..at].iter())
        .filter(|p| !matches!(p, Pezzo::Oggetto(_)))
        .count()
}

fn comune<'a>(a: impl Iterator<Item = &'a Pezzo>, b: impl Iterator<Item = &'a Pezzo>) -> usize {
    a.zip(b).take_while(|(a, b)| a == b).count()
}

/// Per ogni pezzo nuovo, quello vecchio che è rimasto: l'inizio e la fine
/// uguali, e in mezzo una sottosequenza comune.
fn coppie(a: &[Pezzo], b: &[Pezzo]) -> Vec<Option<usize>> {
    let mut out = vec![None; b.len()];
    // Un inizio o una fine in comune non taglia una parola: due parole diverse
    // cominciano spesso con le stesse lettere.
    let lettera = |p: Option<&Pezzo>| matches!(p, Some(Pezzo::Carattere(c)) if c.is_alphanumeric());
    let dentro = |lato: &[Pezzo], at: usize| {
        at.checked_sub(1).is_some_and(|x| lettera(lato.get(x))) && lettera(lato.get(at))
    };
    let mut p = comune(a.iter(), b.iter());
    while dentro(a, p) || dentro(b, p) {
        p -= 1;
    }
    let mut s = comune(a[p..].iter().rev(), b[p..].iter().rev());
    while dentro(a, a.len() - s) || dentro(b, b.len() - s) {
        s -= 1;
    }
    for (j, posto) in out.iter_mut().enumerate().take(p) {
        *posto = Some(j);
    }
    for k in 1..=s {
        out[b.len() - k] = Some(a.len() - k);
    }
    for (i, j) in diff::common(&a[p..a.len() - s], &b[p..b.len() - s]) {
        out[p + j] = Some(p + i);
    }
    out
}

/// Dove finisce, in caratteri del testo nuovo, un oggetto che il pacchetto non
/// mostra e che ha `da` caratteri prima di sé; `None` se non è certo.
///
/// Il punto è fra il pezzo che lo precede e quello che lo segue, con in mezzo
/// gli oggetti mostrati allo stesso punto: si riconosce se quel tratto è
/// rimasto intero e non può essere un altro. Lo dicono l'inizio o la fine del
/// paragrafo rimasti uguali fin oltre il punto, purché dall'altra parte il
/// testo uguale non arrivi fino al punto (la modifica potrebbe essere proprio
/// lì), o un contesto che nei due testi c'è una volta sola.
fn nascosto(prima: &[Pezzo], dopo: &[Pezzo], da: usize) -> Option<usize> {
    let mut inizio = 0;
    let mut visti = 0;
    while visti < da {
        visti += usize::from(matches!(prima[inizio], Pezzo::Carattere(_)));
        inizio += 1;
    }
    dove(prima, dopo, inizio).map(|at| caratteri_prima(dopo, at))
}

/// Come [`nascosto`], coi posti fra i pezzi: `inizio` è quello da cui
/// comincia il punto.
fn dove(prima: &[Pezzo], dopo: &[Pezzo], inizio: usize) -> Option<usize> {
    let oggetti = (prima[inizio..].iter())
        .take_while(|p| matches!(p, Pezzo::Oggetto(_)))
        .count();
    let fine = inizio + oggetti;
    if prima == dopo {
        return Some(inizio);
    }
    let (m, n) = (prima.len(), dopo.len());
    let testa = comune(prima.iter(), dopo.iter());
    let coda = comune(prima.iter().rev(), dopo.iter().rev());
    let (dall_inizio, dalla_fine) = (fine < testa, inizio > m - coda);
    let at = match (dall_inizio, dalla_fine) {
        (true, _) if fine >= m - coda => return None,
        (_, true) if inizio <= testa => return None,
        (true, _) => inizio,
        (_, true) => n - (m - inizio),
        (false, false) => {
            let (da, a) = (inizio.saturating_sub(CONTESTO), (fine + CONTESTO).min(m));
            // Senza un pezzo per lato non si sa se qualcosa si è messo lì.
            if inizio == 0 || fine == m || a - da < CONTESTO {
                return None;
            }
            let contesto = &prima[da..a];
            unica(prima, contesto)?;
            unica(dopo, contesto)? + (inizio - da)
        }
    };
    Some(at)
}

/// Dove sta `cercata`, se c'è una volta sola.
fn unica(testo: &[Pezzo], cercata: &[Pezzo]) -> Option<usize> {
    let mut dove = (testo.windows(cercata.len()).enumerate())
        .filter(|(_, finestra)| *finestra == cercata)
        .map(|(at, _)| at);
    let primo = dove.next()?;
    dove.next().is_none().then_some(primo)
}

/// Se il segno di una voce d'elenco, che si vede nel numero, è cambiato e non
/// viene dal testo accanto (chi divide una voce in grassetto lo dà alla
/// seconda metà) né dallo stile: allora lo dice lo stile automatico.
pub(super) fn segno_suo(prima: (&Paragraph, &StyleSheet), dopo: (&Paragraph, &StyleSheet)) -> bool {
    let (b, stili) = dopo;
    if b.text.is_empty() || elenchi::numero(stili, b).is_none() {
        return false;
    }
    let stile = b.props.style.as_deref();
    let come = |props: &CharProps| Tratto::segno(stili, stile, props);
    let voluto = come(&b.mark);
    let del_testo = [b.runs.first(), b.runs.last()]
        .into_iter()
        .flatten()
        .any(|run| come(&run.props) == voluto);
    let di_prima = Tratto::segno(prima.1, prima.0.props.style.as_deref(), &prima.0.mark);
    voluto != di_prima && voluto != come(&CharProps::default()) && !del_testo
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pezzi(testo: &str) -> Vec<Pezzo> {
        let mut oggetti = 0;
        testo
            .chars()
            .map(|c| match c {
                '#' => {
                    oggetti += 1;
                    Pezzo::Oggetto(oggetti - 1)
                }
                c => Pezzo::Carattere(c),
            })
            .collect()
    }

    /// `|` è il punto dell'oggetto nascosto nel testo di partenza.
    fn punto(prima: &str, dopo: &str) -> Option<usize> {
        let da = prima
            .split('|')
            .next()
            .unwrap()
            .chars()
            .filter(|c| *c != '#')
            .count();
        nascosto(&pezzi(&prima.replace('|', "")), &pezzi(dopo), da)
    }

    #[test]
    fn un_oggetto_nascosto_resta_dove_il_punto_è_certo() {
        // Il testo cambia dopo, prima, e da tutte e due le parti.
        assert_eq!(punto("uno |due tre", "uno due quattro"), Some(4));
        assert_eq!(punto("uno due |tre", "nove due tre"), Some(9));
        let lungo = "prima parola di una frase |molto lunga che continua";
        assert_eq!(
            punto(lungo, "altra parola di una frase molto lunga che finisce"),
            Some(26)
        );
        // Con un oggetto mostrato allo stesso punto.
        assert_eq!(punto("uno|# due", "uno# tre"), Some(3));
    }

    #[test]
    fn un_oggetto_nascosto_non_si_indovina() {
        // Testo aggiunto o tolto proprio lì.
        assert_eq!(punto("uno |due", "uno nuovo due"), None);
        assert_eq!(punto("uno |due", "unodue"), None);
        assert_eq!(punto("|uno", "nuovo uno"), None);
        assert_eq!(punto("uno|", "uno due"), None);
        // Una lettera in più fra lettere uguali: da che parte?
        assert_eq!(punto("a|a", "aaa"), None);
        // Tutto cambiato.
        assert_eq!(punto("uno |due", "tre quattro"), None);
    }

    /// Una parola va dov'è la stessa parola, non dove cominciano uguali.
    #[test]
    fn fra_piu_paragrafi_una_parola_resta_intera() {
        let paragrafi = |t: &str| -> Vec<Pezzo> {
            t.chars()
                .map(|c| {
                    if c == '|' {
                        Pezzo::Fine
                    } else {
                        Pezzo::Carattere(c)
                    }
                })
                .collect()
        };
        for (a, b, parola, viene) in [
            ("w11a w11b|w12a w12b|", "w12a| w12b|", "w12a", "w12a"),
            ("uno due|tre sei|", "uno duetre| sei|", "tre", "tre"),
            ("uno due|tre sei|", "uno du|e|tre sei|", "e|", "e|"),
            ("uno due|tre sei|", "uno duextre sei|", "tre", "tre"),
        ] {
            let (pa, pb) = (paragrafi(a), paragrafi(b));
            let (da, verso) = (a.find(viene).unwrap(), b.rfind(parola).unwrap());
            let trovata = per_parole(&pa, &pb)[verso];
            assert_eq!(trovata, Some(da), "{a} in {b}");
        }
    }

    #[test]
    fn i_pezzi_rimasti_si_riconoscono() {
        assert_eq!(
            coppie(&pezzi("abc"), &pezzi("abxc")),
            [Some(0), Some(1), None, Some(2)]
        );
        assert_eq!(coppie(&pezzi(""), &pezzi("a")), [None]);
    }
}
