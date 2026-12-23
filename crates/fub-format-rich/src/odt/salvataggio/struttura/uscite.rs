//! Che cosa si scrive di un contenitore: per ogni blocco voluto il posto, il
//! tag, gli elenchi e il contenuto.

use std::sync::Arc;

use wordcraft_doc::{Block as WcBlock, CharProps, ParaProps, Paragraph};

use super::forma::residuo;
use super::{elenchi, testo, Lavoro, Rifiuto, Testo, Voluto};
use crate::odt::corrispondenza::{Origine, Posto};
use crate::odt::salvataggio::caratteri::Tratto;
use crate::odt::styles::PageStart;
use crate::odt::write::struttura::{Cosa, Forma, Lista, Pezzo, Scritta, Uscita};
use crate::odt::xml::NodeId;
use crate::RichError;

/// La voce d'elenco aperta dopo un blocco: gli elenchi e le voci del file, o
/// soltanto il livello di una scritta da capo.
struct Aperta {
    catena: Vec<(NodeId, NodeId)>,
    livello: usize,
}

impl Aperta {
    fn di(pezzo: &Pezzo) -> Option<Aperta> {
        Some(Aperta {
            catena: pezzo.catena.clone(),
            livello: pezzo.catena.len().checked_sub(1)?,
        })
    }
}

impl Lavoro<'_> {
    // ── Le uscite ──────────────────────────────────────────────────────────

    pub(super) fn uscite(&self, voluti: &[Voluto]) -> Result<(Vec<Uscita>, Vec<Posto>), RichError> {
        let corpo = self.lato.cella.is_none();
        let sezioni = |lato: &[Arc<WcBlock>]| -> Vec<(usize, Box<wordcraft_doc::SectionProps>)> {
            (lato.iter().enumerate())
                .filter_map(|(i, b)| match &**b {
                    WcBlock::Para(para) => para.section.clone().map(|s| (i, s)),
                    WcBlock::Table(_) => None,
                })
                .collect()
        };
        let (sa, sb) = (sezioni(self.lato.base), sezioni(self.lato.voluti));
        // Una sezione può andarsene col suo ultimo paragrafo, e il testo che
        // resta è di quella dopo; una nuova, o cambiata, non si scrive.
        let mut stesse = Vec::new();
        for (j, voluta) in &sb {
            let da = stesse.last().map_or(0, |k| k + 1);
            let resta = |k: &usize| sa[*k].1 == *voluta;
            let sua = (sa.iter())
                .position(|(i, _)| voluti.get(*j).is_some_and(|v| v.fonte == Some(*i)))
                .filter(|k| *k >= da && resta(k));
            let Some(k) = sua.or_else(|| (da..sa.len()).find(resta)) else {
                return Err(Rifiuto::Paragrafo { docx: self.qui(*j) }.into());
            };
            stesse.push(k);
        }
        // L'ultima è quella del documento.
        stesse.push(sa.len());
        // La sezione che un blocco comincia, dai due lati.
        let comincia = |lato: &[(usize, _)], i: usize| match i {
            _ if !corpo => None,
            0 => Some(0),
            _ => lato.iter().position(|s| s.0 + 1 == i).map(|k| k + 1),
        };
        let di_qua = |j: usize| comincia(&sb, j).map(|k| stesse[k]);
        let inizio = |i: usize| -> Option<PageStart> {
            let nodo = self.nodo(i)?;
            let stili = &self.confronto.aperto.doc.styles;
            stili.page_start(self.stile_odt(nodo).as_deref())
        };
        let inizi: Vec<Option<PageStart>> = std::iter::once(0)
            .chain(sa.iter().map(|s| s.0 + 1))
            .map(|i| (i < self.lato.base.len()).then(|| inizio(i)).flatten())
            .collect();

        // I paragrafi che rompono la pagina dopo di sé danno il salto a chi li
        // segue: vale finché i due restano vicini, poi ognuno dice il suo.
        let rompe: Vec<bool> = (0..self.lato.base.len())
            .map(|i| {
                let stili = &self.confronto.aperto.doc.styles;
                (self.nodo(i)).is_some_and(|nodo| stili.rompe_dopo(self.stile_odt(nodo).as_deref()))
            })
            .collect();
        let vicini = |j: usize| -> bool {
            let di = |j: usize| {
                let v = voluti.get(j)?;
                v.fonte.filter(|_| v.propria && v.in_posto)
            };
            di(j).is_some_and(|i| di(j + 1) == Some(i + 1))
        };

        let mut uscite = Vec::new();
        let mut posti = Vec::new();
        let mut ancora = None;
        // La voce aperta dal blocco prima.
        let mut aperta: Option<Aperta> = None;
        // I byte fissi dell'ultima voce d'indice, e se da allora c'è altro.
        let mut indice: Option<(usize, bool)> = None;
        for (j, voluto) in voluti.iter().enumerate() {
            let docx = self.qui(j);
            let origine = voluto.fonte.map(|i| self.lato.coppie[i].origine);
            let pezzo = voluto.fonte.and_then(|i| self.pezzo[i]);
            // Una tabella o un indice non prende la pagina che cominciava il
            // paragrafo tolto davanti.
            let di_testo = self.dopo(j).is_some() && origine != Some(Origine::Indice);
            let sua = || voluto.fonte.and_then(|i| comincia(&sa, i));
            if let Some(k) = di_qua(j).filter(|_| !di_testo) {
                if inizi.get(k).is_some_and(Option::is_some) && sua() != Some(k) {
                    return Err(Rifiuto::Paragrafo { docx }.into());
                }
            }
            if origine == Some(Origine::Indice) {
                let f = pezzo.ok_or(RichError::Fidelity)?;
                if !voluto.in_posto || indice == Some((f, true)) {
                    return Err(Rifiuto::Indice { docx }.into());
                }
                indice = Some((f, false));
                ancora = Some(f + 1);
                continue;
            }
            if let Some((_, altro)) = &mut indice {
                *altro = true;
            }
            let Some(para) = self.dopo(j) else {
                let p = pezzo.ok_or(RichError::Fidelity)?;
                ancora = Some(p);
                aperta = Aperta::di(&self.contenitore.pezzi[p]);
                uscite.push(Uscita::Resta(p));
                posti.push(docx);
                continue;
            };
            // Il paragrafo del file: uno che Word ha aggiunto non c'è.
            let fonte = voluto
                .fonte
                .filter(|_| matches!(origine, Some(Origine::Blocco(_))));
            if fonte.is_none_or(|_| !voluto.propria) && self.di_word(j, para) {
                continue;
            }
            let salto = |props: &ParaProps| props.page_break_before.unwrap_or(false);
            // Un paragrafo che comincia una sezione comincia già una pagina: il
            // salto chi legge l'`.odt` non lo vede.
            if di_qua(j).is_some_and(|k| k > 0)
                && salto(&para.props)
                && !fonte
                    .and_then(|i| self.prima(i))
                    .is_some_and(|p| salto(&p.props))
            {
                return Err(Rifiuto::Paragrafo { docx }.into());
            }
            // L'inizio di pagina passa a chi comincia la sezione.
            let (qui, la) = (
                di_qua(j),
                fonte
                    .filter(|_| voluto.propria)
                    .and_then(|i| comincia(&sa, i)),
            );
            let pagina = match (voluto.propria && fonte.is_some(), qui, la) {
                (true, qui, la) if qui == la => None,
                (_, Some(k), _) => Some(inizi.get(k).cloned().flatten()),
                (true, None, _) => Some(None),
                (false, None, _) => Some(None),
            };
            let pagina = pagina.filter(|p| *p != fonte.and_then(inizio));
            let lista = self.lista(voluto, fonte, para, aperta.as_ref());
            let posto = pezzo.filter(|p| {
                fonte.is_some() && voluto.propria && voluto.in_posto && lista == Lista::Propria(*p)
            });
            ancora = fonte
                .filter(|_| voluto.propria && voluto.in_posto)
                .and(pezzo)
                .or(ancora);
            aperta = match &lista {
                Lista::Nessuna => None,
                Lista::Propria(p) => Aperta::di(&self.contenitore.pezzi[*p]),
                Lista::Voce { livello, .. } => Some(Aperta {
                    catena: Vec::new(),
                    livello: usize::from(*livello),
                }),
                Lista::Continua => aperta,
            };
            posti.push(docx.clone());
            let senza_salto = fonte.is_some_and(|i| rompe[i]) && !vicini(j);
            let salto_suo = fonte.is_some_and(|i| i > 0 && rompe[i - 1])
                && !(j > 0 && vicini(j - 1))
                && salto(&para.props);
            let fermo = voluto.uguale && !senza_salto && !salto_suo;
            if let (true, true, None, Some(p), Testo::ComEra) =
                (fermo, fonte.is_some(), &pagina, posto, &voluto.testo)
            {
                uscite.push(Uscita::Resta(p));
                continue;
            }
            let mut forma = match voluto.uguale && fonte.is_some() {
                true => Forma {
                    da: fonte.and_then(|i| self.nodo(i)),
                    propria: true,
                    ..Forma::default()
                },
                false => self.forma(fonte, voluto.propria, para, &docx)?,
            };
            if !voluto.uguale
                && (para.text.is_empty() || fonte.is_some_and(|i| self.altro_segno(i, para)))
            {
                forma.segno = Some(self.segno(para, &docx)?);
            }
            forma.cambio.senza_salto = senza_salto;
            if salto_suo {
                forma.cambio.page = Some(true);
            }
            // Fuori dalla voce, o con un numero suo, il rientro che gli dava lei va detto.
            let dalla_voce = fonte.and_then(|i| self.pezzo[i]).is_some_and(|p| {
                let pezzo = &self.contenitore.pezzi[p];
                pezzo.numero.is_none() && !pezzo.catena.is_empty()
            });
            if dalla_voce && matches!(lista, Lista::Nessuna | Lista::Voce { .. }) {
                forma.cambio.left = Some(para.props.indent_left);
                forma.cambio.first = Some(para.props.indent_first);
            }
            // Un tag scritto da capo non ha un inizio di pagina da togliere.
            forma.pagina = pagina.filter(|p| forma.da.is_some() || p.is_some());
            let intatta = forma.pagina.is_none() && !senza_salto && !salto_suo;
            let cosa = match (&voluto.testo, fonte, pezzo) {
                (Testo::Tratti(tratti), ..) => Cosa::Tratti(tratti.clone()),
                (Testo::Proiettato(para), ..) if posto.is_some() && intatta => {
                    Cosa::Proiettato(Box::new(para.clone()))
                }
                (Testo::ComEra, Some(i), Some(p))
                    if forma.stile.is_none() && (forma.segno.is_none() || para.text.is_empty()) =>
                {
                    Cosa::Grezzo(p, Box::new(self.vecchio(i)?.clone()))
                }
                (_, Some(i), _) => {
                    Cosa::Tratti(self.testi(&[i], &[j], &[])?.0.pop().unwrap_or_default())
                }
                _ => Cosa::Tratti(self.testi(&[], &[j], &[])?.0.pop().unwrap_or_default()),
            };
            uscite.push(Uscita::Scritta(Box::new(Scritta {
                posto,
                ancora,
                libera: voluto.aggiunto && !self.chiude_una_sezione(voluti, j),
                forma,
                lista,
                cosa,
            })));
        }
        Ok((uscite, posti))
    }

    /// Se il blocco `j`, o uno aggiunto subito dopo con lui, è l'ultimo di una
    /// sezione del pacchetto: allora sta dentro la sezione che c'era.
    fn chiude_una_sezione(&self, voluti: &[Voluto], j: usize) -> bool {
        (j..voluti.len())
            .take_while(|&j| voluti[j].aggiunto)
            .any(|j| self.dopo(j).is_some_and(|para| para.section.is_some()))
    }

    /// Il paragrafo vuoto che Word vuole dopo una tabella o in una cella senza
    /// niente: nell'`.odt` non si scrive.
    fn di_word(&self, j: usize, para: &Paragraph) -> bool {
        let voluti = self.lato.voluti;
        let tabella = |j: usize| matches!(voluti.get(j).map(|b| &**b), Some(WcBlock::Table(_)));
        let stili = &self.confronto.voluto.styles;
        let solo =
            voluti.len() == 1 && matches!(self.lato.coppie, [c] if c.origine == Origine::Aggiunto);
        para.text.is_empty()
            && (solo || j > 0 && tabella(j - 1) && (j + 1 == voluti.len() || tabella(j + 1)))
            && testo::pari((&ParaProps::default(), stili), (&para.props, stili))
            && residuo(&para.props) == ParaProps::default()
            && Tratto::segno(stili, None, &para.mark)
                == Tratto::segno(stili, None, &CharProps::default())
    }

    fn lista(
        &self,
        voluto: &Voluto,
        fonte: Option<usize>,
        para: &Paragraph,
        aperta: Option<&Aperta>,
    ) -> Lista {
        let numero = elenchi::numero(&self.confronto.voluto.styles, para);
        let dallo_stile = para.props.numbering.is_none();
        if let Some((i, p)) = fonte.and_then(|i| Some((i, self.pezzo[i]?))) {
            let pezzo = &self.contenitore.pezzi[p];
            let prima = self.prima(i);
            let stesso = pezzo.numero == numero
                && prima.is_some_and(|prima| prima.props.list_item == para.props.list_item);
            // Il secondo paragrafo di una voce che ha perso il primo, o il cui
            // primo ha cambiato livello, resta dov'è fuori dall'elenco.
            let dopo_il_primo = !pezzo.apre && !pezzo.catena.is_empty();
            let segue = |a: &Aperta| a.catena.get(pezzo.catena.len() - 1).map(|c| c.0);
            let sua = || pezzo.catena.last().map(|c| c.0);
            if stesso
                && voluto.propria
                && voluto.in_posto
                && (!dopo_il_primo || aperta.and_then(segue) == sua())
            {
                return Lista::Propria(p);
            }
            if stesso && pezzo.catena.is_empty() {
                return Lista::Nessuna;
            }
            // Un secondo paragrafo di una voce, che il pacchetto mostra senza
            // numero e col rientro della voce.
            if stesso && numero.is_none() {
                let pari = |a: &Aperta| {
                    a.livello + 1 == pezzo.catena.len() || segue(a).is_some() && segue(a) == sua()
                };
                return match aperta.is_some_and(pari) && self.rientri_pari(i, para) {
                    true => Lista::Continua,
                    false => Lista::Nessuna,
                };
            }
        }
        match numero {
            Some((num, livello)) if !dallo_stile => Lista::Voce { num, livello },
            Some(_) => Lista::Nessuna,
            None if para.props.list_item.is_some() => Lista::Continua,
            None => Lista::Nessuna,
        }
    }

    fn rientri_pari(&self, i: usize, para: &Paragraph) -> bool {
        self.prima(i).is_some_and(|prima| {
            prima.props.indent_left == para.props.indent_left
                && prima.props.indent_first == para.props.indent_first
        })
    }

    /// Il nome dello stile nel tag di un paragrafo.
    pub(super) fn stile_odt(&self, nodo: NodeId) -> Option<String> {
        let tree = &self.confronto.aperto.doc.content;
        (tree.element(nodo)?.attr("text:style-name")).map(str::to_string)
    }
}
