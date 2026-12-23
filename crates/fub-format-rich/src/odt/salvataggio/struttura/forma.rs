//! Lo stile e la disposizione di un paragrafo voluto: che cosa cambia da
//! quello del file, e lo stile comune che è quello del pacchetto.

use wordcraft_doc::props::{Align as WcAlign, LineSpacing};
use wordcraft_doc::{CharProps, ParaProps, Paragraph};

use super::{elenchi, testo, Lavoro, Rifiuto};
use crate::odt::corrispondenza::{Origine, Posto};
use crate::odt::salvataggio::caratteri::{Abito, Scrittura, Tratto};
use crate::odt::styles::{ParaChange, ParaProps as Disposizione};
use crate::odt::write::struttura::{self, Forma, Stile, StileNuovo};
use crate::projection::{Align, Line};
use crate::RichError;

/// Il nome di uno stile di paragrafo: nessuno è `Normal`.
pub(super) fn stile_di(props: &ParaProps) -> &str {
    props.style.as_deref().unwrap_or("Normal")
}

/// Le proprietà che il codec non scrive.
pub(in crate::odt::salvataggio) fn residuo(props: &ParaProps) -> ParaProps {
    ParaProps {
        style: None,
        align: None,
        indent_left: None,
        indent_right: None,
        indent_first: None,
        space_before: None,
        space_after: None,
        line_spacing: None,
        page_break_before: None,
        numbering: None,
        list_item: None,
        // I comandi dei rientri mettono a zero quelli in caratteri: chi non li
        // eredita non cambia.
        indent_left_chars: props.indent_left_chars.filter(|n| *n != 0.0),
        indent_right_chars: props.indent_right_chars.filter(|n| *n != 0.0),
        indent_first_chars: props.indent_first_chars.filter(|n| *n != 0.0),
        ..props.clone()
    }
}

fn allineamento(align: WcAlign) -> Option<Align> {
    Some(match align {
        WcAlign::Left => Align::Left,
        WcAlign::Center => Align::Center,
        WcAlign::Right => Align::Right,
        WcAlign::Justify => Align::Justify,
        WcAlign::Distribute => return None,
    })
}

/// La formattazione diretta che cambia fra `a` e `b`; `None` se il codec non
/// la scrive.
fn cambio(a: &ParaProps, b: &ParaProps) -> Option<ParaChange> {
    let misura = |a: Option<f32>, b: Option<f32>| match (a, b) {
        (Some(x), Some(y)) if (x - y).abs() < 0.03 => None,
        (a, b) => (a != b).then_some(b),
    };
    let riga = |l: Option<LineSpacing>| l.map(Line::of);
    let (prima, dopo) = (riga(a.line_spacing), riga(b.line_spacing));
    let stessa = match (prima, dopo) {
        (Some(a), Some(b)) => a.same(b),
        (a, b) => a.is_none() && b.is_none(),
    };
    Some(ParaChange {
        align: match a.align == b.align {
            true => None,
            false => Some(match b.align {
                Some(align) => Some(allineamento(align)?),
                None => None,
            }),
        },
        left: misura(a.indent_left, b.indent_left),
        right: misura(a.indent_right, b.indent_right),
        first: misura(a.indent_first, b.indent_first),
        before: misura(a.space_before, b.space_before),
        after: misura(a.space_after, b.space_after),
        line: (!stessa).then_some(dopo),
        page: (a.page_break_before.unwrap_or(false) != b.page_break_before.unwrap_or(false))
            .then(|| b.page_break_before.unwrap_or(false)),
        ..ParaChange::default()
    })
}

impl Lavoro<'_> {
    pub(super) fn forma(
        &self,
        fonte: Option<usize>,
        propria: bool,
        para: &Paragraph,
        docx: &Posto,
    ) -> Result<Forma, RichError> {
        let rifiuto = || RichError::from(Rifiuto::Paragrafo { docx: docx.clone() });
        let voluto = &para.props;
        let in_elenco = |props: &ParaProps| props.numbering.is_some_and(|n| n.num != 0);
        let stile = || self.stile(voluto.style.as_deref(), in_elenco(voluto));
        // Una voce senza stile il pacchetto la dice `ListParagraph`: senza
        // stile non si può dire.
        if in_elenco(voluto) && stile_di(voluto) == "Normal" {
            return Err(rifiuto());
        }
        let mut copia = fonte;
        if let Some((i, prima)) = fonte.and_then(|i| Some((i, self.prima(i)?))) {
            // `ListParagraph` di una voce che nel file non ha uno stile se ne
            // va con l'elenco.
            let suo = stile_di(&prima.props) == stile_di(voluto)
                && (in_elenco(&prima.props) == in_elenco(voluto)
                    || stile_di(voluto) != elenchi::DI_VOCE
                    || !self.senza_stile(i));
            let resto = residuo(&prima.props) == residuo(voluto);
            if resto && (suo || propria) {
                return Ok(Forma {
                    da: self.nodo(i),
                    propria,
                    stile: (!suo).then(stile),
                    cambio: cambio(&prima.props, voluto).ok_or_else(rifiuto)?,
                    ..Forma::default()
                });
            }
            if !resto {
                // Le proprietà che il codec non scrive si copiano da un
                // paragrafo che le ha, se il tag non ha altro di suo.
                if propria && !self.solo_stile(i) {
                    return Err(rifiuto());
                }
                copia = self.simile(i, voluto);
            }
        }
        if let Some((i, prima)) = copia
            .filter(|_| copia != fonte)
            .and_then(|i| Some((i, self.prima(i)?)))
        {
            return Ok(Forma {
                da: self.nodo(i),
                propria: false,
                cambio: cambio(&prima.props, voluto).ok_or_else(rifiuto)?,
                ..Forma::default()
            });
        }
        if residuo(voluto) != ParaProps::default() {
            return Err(rifiuto());
        }
        Ok(Forma {
            stile: Some(stile()),
            cambio: cambio(&ParaProps::default(), voluto).ok_or_else(rifiuto)?,
            ..Forma::default()
        })
    }

    /// Se nel file il paragrafo non ha uno stile comune, o ha quello di tutti.
    fn senza_stile(&self, i: usize) -> bool {
        let stili = &self.confronto.aperto.doc.styles;
        let nome = self.nodo(i).and_then(|nodo| self.stile_odt(nodo));
        stili
            .common_of(nome.as_deref())
            .is_none_or(|nome| nome == "Standard")
    }

    /// Se il tag del paragrafo dice soltanto il suo stile.
    fn solo_stile(&self, i: usize) -> bool {
        let tree = &self.confronto.aperto.doc.content;
        (self.nodo(i).and_then(|nodo| tree.element(nodo))).is_some_and(|e| {
            (e.attrs.iter()).all(|(k, _)| {
                k == "text:style-name" || k == "text:outline-level" || k.contains("rsid")
            })
        })
    }

    /// Il paragrafo più vicino con lo stile e le proprietà volute che il codec
    /// non scrive.
    fn simile(&self, da: usize, voluto: &ParaProps) -> Option<usize> {
        let in_elenco = |props: &ParaProps| props.numbering.is_some_and(|n| n.num != 0);
        (0..self.lato.base.len())
            .filter(|&i| matches!(self.lato.coppie[i].origine, Origine::Blocco(_)))
            .filter(|&i| {
                self.prima(i).is_some_and(|p| {
                    stile_di(&p.props) == stile_di(voluto)
                        && residuo(&p.props) == residuo(voluto)
                        && in_elenco(&p.props) == in_elenco(voluto)
                })
            })
            .min_by_key(|&i| i.abs_diff(da))
    }

    /// Se il segno di una voce, che è l'aspetto del suo numero, non è quello
    /// che il testo o lo stile gli danno, e il file non lo dice. Chi importa
    /// non lo legge: lo si chiede allo stile automatico.
    pub(super) fn altro_segno(&self, i: usize, para: &Paragraph) -> bool {
        let confronto = self.confronto;
        let Some(prima) = self.prima(i) else {
            return false;
        };
        let suo = testo::segno_suo(
            (prima, &confronto.aperto.base.styles),
            (para, &confronto.voluto.styles),
        );
        suo && !(self.segno(para, &Vec::new())).is_ok_and(|segno| {
            let stile = self.nodo(i).and_then(|nodo| self.stile_odt(nodo));
            struttura::segno_detto(&confronto.aperto.doc.styles, stile.as_deref(), &segno)
        })
    }

    /// Il segno di un paragrafo vuoto, o di una voce, detto per intero.
    pub(super) fn segno(
        &self,
        para: &Paragraph,
        docx: &Posto,
    ) -> Result<(Vec<crate::projection::Mark>, crate::projection::Look), RichError> {
        let stili = &self.confronto.voluto.styles;
        let stile = para.props.style.as_deref();
        let (testo, _) = self.riferimento(para);
        let abito = Abito::intero(&testo, None, None)
            .cambiato(
                &Tratto::segno(stili, stile, &CharProps::default()),
                &Tratto::segno(stili, stile, &para.mark),
            )
            .ok_or_else(|| Rifiuto::Formato { docx: docx.clone() })?;
        Ok((abito.m, abito.f))
    }

    /// Lo stile comune del file che è questo stile del pacchetto.
    pub(super) fn stile(&self, id: Option<&str>, in_elenco: bool) -> Stile {
        let stili = &self.confronto.aperto.doc.styles;
        let pacchetto = &self.confronto.voluto.styles;
        let id = id.unwrap_or("Normal");
        let props = |id: &str| ParaProps {
            style: Some(id.to_string()),
            ..ParaProps::default()
        };
        let risolto = pacchetto.resolve_para(&props(id));
        let titolo = risolto.outline_level.map(|l| l + 1);
        let trovato = |nome: Option<String>| Stile {
            nome,
            titolo,
            nuovo: None,
        };
        // Una voce senza stile il pacchetto la dice già `ListParagraph`.
        let implicito =
            in_elenco && id == elenchi::DI_VOCE && self.confronto.aperto.stile_di_voce.is_none();
        if id == "Normal" || implicito {
            let standard = stili.common("paragraph", "Standard");
            return trovato(standard.then(|| "Standard".to_string()));
        }
        let mostrato = pacchetto.get(id).map_or(id, |stile| stile.name.as_str());
        let livello = (id.strip_prefix("Heading")).and_then(|n| n.parse::<u8>().ok());
        let nome = match (id, livello) {
            ("Quote", _) => "Quotations".to_string(),
            (_, Some(n)) => {
                if let Some(nome) = stili.heading(n) {
                    return trovato(Some(nome));
                }
                format!("Heading_20_{n}")
            }
            _ => mostrato.replace(' ', "_20_"),
        };
        if stili.common("paragraph", &nome) {
            return trovato(Some(nome));
        }
        if let Some(nome) = stili.common_with_id(id) {
            return trovato(Some(nome));
        }
        // Il file non lo ha: si scrive con l'aspetto che ha nel pacchetto.
        let normale = pacchetto.resolve_para(&props("Normal"));
        let testo = |id: &str| {
            Tratto::di(
                pacchetto,
                Some(id),
                &CharProps::default(),
                Scrittura::Latina,
            )
        };
        let misura = |a: f32, b: f32| ((a - b).abs() > 0.03).then_some(a);
        let (riga, base) = (
            Line::of(risolto.line_spacing),
            Line::of(normale.line_spacing),
        );
        Stile {
            nome: Some(nome),
            titolo,
            nuovo: Some(StileNuovo {
                mostrato: mostrato.to_string(),
                testo: testo(id).stile(&testo("Normal")),
                para: Disposizione {
                    left: misura(risolto.indent_left, normale.indent_left),
                    right: misura(risolto.indent_right, normale.indent_right),
                    first: misura(risolto.indent_first, normale.indent_first),
                    before: misura(risolto.space_before, normale.space_before),
                    after: misura(risolto.space_after, normale.space_after),
                    line: (!riga.same(base)).then_some(riga),
                },
                align: (risolto.align != normale.align)
                    .then(|| allineamento(risolto.align))
                    .flatten(),
                con_il_prossimo: risolto.keep_next,
                contestuale: risolto.contextual_spacing,
                spaziatura: testo(id).spaziatura(&testo("Normal")),
                crenatura: testo(id).crenatura(&testo("Normal")),
            }),
        }
    }
}
