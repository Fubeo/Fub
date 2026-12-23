//! Il tag di un paragrafo e il suo stile: quello che aveva, una copia, o uno
//! nuovo.

use super::{Forma, StileNuovo};
use crate::odt::keys::{self, opening};
use crate::odt::styles::{points, Def, Opachi, ParaChange, Styles, TextProps};
use crate::odt::write::markup::{set_attr, style_attr};
use crate::odt::write::{looks, Writer};
use crate::odt::xml;
use crate::projection::{Look, Mark, COLOR_AUTO};
use crate::RichError;

/// Gli attributi che una copia del tag riprende: soltanto lo stile. Il resto
/// (un `xml:id`, l'inizio di una numerazione) è del paragrafo da cui viene.
fn di_copia(name: &str) -> bool {
    matches!(
        name,
        "text:style-name" | "text:cond-style-name" | "text:class-names" | "text:outline-level"
    )
}

/// Se lo stile di un paragrafo dà già al suo segno questo aspetto.
pub(crate) fn segno_detto(
    styles: &Styles,
    stile: Option<&str>,
    (segni, aspetto): &(Vec<Mark>, Look),
) -> bool {
    let mostra = styles.text(stile, &[]);
    let voluti = segni.iter().copied().collect();
    let aspetto = looks::relative(aspetto, &mostra);
    looks::diff(&voluti, &aspetto, &mostra, &mostra) == TextProps::default()
}

impl Writer<'_> {
    /// Il tag di un paragrafo con questa forma, e il suo stile.
    pub(super) fn veste(
        &mut self,
        da: Option<&str>,
        forma: &Forma,
        opachi: Option<Opachi>,
        senza_colore: bool,
    ) -> Result<(String, Option<String>), RichError> {
        let (mut name, mut attrs) = match da {
            Some(tag) => {
                keys::tag(tag).ok_or_else(|| RichError::Malformed("odt: paragraph tag".into()))?
            }
            None => ("text:p".to_string(), Vec::new()),
        };
        if !forma.propria {
            attrs.retain(|(name, _)| di_copia(name));
        }
        let ora = style_attr(&attrs);
        let mut cambio = forma.cambio.clone();
        cambio.opachi = opachi;
        cambio.senza_colore = senza_colore;
        let di_ora = self.styles.page_start(ora.as_deref());
        let pagina = forma.pagina.clone().unwrap_or_else(|| di_ora.clone());
        if di_ora != pagina {
            cambio.start = Some(pagina.clone());
        }
        if let Some((segni, aspetto)) = &forma.segno {
            // Il testo che lo stile avrà: il genitore, e sopra il suo.
            let genitore = match &forma.stile {
                Some(stile) => match &stile.nuovo {
                    Some(nuovo)
                        if !self
                            .styles
                            .common("paragraph", stile.nome.as_deref().unwrap_or_default()) =>
                    {
                        let mut testo = self.styles.text(None, &[]);
                        testo.over(&nuovo.testo);
                        testo
                    }
                    _ => self.styles.text(stile.nome.as_deref(), &[]),
                },
                None => self.styles.text(ora.as_deref(), &[]),
            };
            let mut mostra = genitore;
            if let (Some(_), Some(nome)) = (&forma.stile, &ora) {
                if let Some(def) = self.styles.get("paragraph", nome).filter(|d| d.automatic) {
                    mostra.over(&def.text);
                }
            }
            let voluti = segni.iter().copied().collect();
            let aspetto = looks::relative(aspetto, &mostra);
            cambio.text = looks::diff(&voluti, &aspetto, &mostra, &mostra);
            // Come per i tratti: il colore automatico è nessun colore.
            let suo = (ora.as_deref())
                .and_then(|nome| self.styles.get("paragraph", nome))
                .is_some_and(|def| def.automatic && def.text.color.is_some());
            if suo && cambio.text.color.as_deref() == Some(COLOR_AUTO) {
                cambio.text.color = None;
                cambio.senza_colore = true;
            }
        }
        if let (Some(tag), None, true) = (da, &forma.stile, cambio.is_empty()) {
            // Lo stesso tag, byte per byte, se è il suo.
            return Ok(match forma.propria {
                true => (opening(tag), ora),
                false => (keys::rebuild(&name, &attrs), ora),
            });
        }
        let automatico = ora
            .as_deref()
            .and_then(|nome| self.styles.get("paragraph", nome))
            .filter(|def| def.automatic)
            .map(|def| def.parent.clone());
        let mut genitore = match &automatico {
            Some(genitore) => genitore.clone(),
            None => ora.clone(),
        };
        if let Some(stile) = &forma.stile {
            for via in [
                "text:outline-level",
                "text:is-list-header",
                "text:restart-numbering",
                "text:start-value",
                "text:cond-style-name",
                "text:class-names",
            ] {
                set_attr(&mut attrs, via, None);
            }
            name = "text:p".into();
            if let Some(livello) = stile.titolo {
                name = "text:h".into();
                attrs.push(("text:outline-level".into(), livello.to_string()));
            }
            if let (Some(nome), Some(nuovo)) = (&stile.nome, &stile.nuovo) {
                self.stile_comune(nome, stile.titolo, nuovo)?;
            }
            genitore.clone_from(&stile.nome);
        }
        // Lo stile comune nuovo può cominciare una pagina sua, o non più
        // quella di prima.
        let suo = (ora.as_deref())
            .and_then(|nome| self.styles.get("paragraph", nome))
            .filter(|def| def.automatic)
            .and_then(|def| def.start.clone());
        let avra = suo.unwrap_or_else(|| self.styles.page_start(genitore.as_deref()));
        if avra != pagina {
            cambio.start = Some(pagina.clone());
        }
        let di_genitore = self.styles.page_start(genitore.as_deref()) == pagina;
        let stile = match (automatico.is_some(), &ora) {
            (true, Some(auto)) => Some(self.clone_para_with(auto, genitore, Some(&cambio))?),
            _ if cambio.only_clears() && di_genitore => genitore,
            _ => Some(self.para_style(genitore, &cambio)),
        };
        set_attr(&mut attrs, "text:style-name", stile.clone());
        Ok((keys::rebuild(&name, &attrs), stile))
    }

    /// Aggiunge a `styles.xml` uno stile del pacchetto che il file non ha.
    fn stile_comune(
        &mut self,
        nome: &str,
        titolo: Option<u8>,
        nuovo: &StileNuovo,
    ) -> Result<(), RichError> {
        if self.styles.common("paragraph", nome) {
            return Ok(());
        }
        self.need_styles_part("paragraph")?;
        let genitore =
            (self.styles.common("paragraph", "Standard")).then(|| "Standard".to_string());
        let mut attrs = vec![("style:name".to_string(), nome.to_string())];
        let mut metti = |name: &str, value: String| attrs.push((name.to_string(), value));
        if nuovo.mostrato != nome {
            metti("style:display-name", nuovo.mostrato.clone());
        }
        metti("style:family", "paragraph".into());
        if let Some(genitore) = &genitore {
            metti("style:parent-style-name", genitore.clone());
        }
        if let Some(livello) = titolo {
            metti("style:default-outline-level", livello.to_string());
        }
        metti("style:class", "text".into());
        let p = &nuovo.para;
        let cambio = ParaChange {
            align: Some(nuovo.align),
            left: Some(p.left),
            right: Some(p.right),
            first: Some(p.first),
            before: Some(p.before),
            after: Some(p.after),
            line: Some(p.line),
            ..ParaChange::default()
        };
        let mut pattrs = Vec::new();
        looks::apply(&mut pattrs, &cambio);
        if nuovo.con_il_prossimo {
            pattrs.push(("fo:keep-with-next".into(), "always".into()));
        }
        if nuovo.contestuale {
            pattrs.push(("style:contextual-spacing".into(), "true".into()));
        }
        let mut testo = looks::text_attrs(&nuovo.testo, looks::Scripts::paragraph(true));
        if let Some(spazio) = nuovo.spaziatura {
            testo.push(("fo:letter-spacing".into(), points(spazio)));
        }
        if let Some(crenatura) = nuovo.crenatura {
            testo.push(("style:letter-kerning".into(), crenatura.to_string()));
        }
        self.common_xml.push_str(&format!(
            "{}{}{}</style:style>",
            xml::open_tag("style:style", &attrs, false),
            xml::open_tag("style:paragraph-properties", &pattrs, true),
            xml::open_tag("style:text-properties", &testo, true)
        ));
        self.styles.define(
            "paragraph",
            nome,
            Def {
                parent: genitore,
                text: nuovo.testo.clone(),
                align: nuovo.align,
                para: nuovo.para.clone(),
                outline_level: titolo,
                ..Def::default()
            },
        );
        Ok(())
    }
}
