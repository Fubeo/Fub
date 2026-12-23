//! L'aspetto di un tratto del pacchetto, e come una sua modifica passa al
//! tratto dell'`.odt`.

use std::rc::Rc;

use wordcraft_doc::props::{ThemeFont, Underline, VertAlign};
use wordcraft_doc::resolve::ResolvedChar;
use wordcraft_doc::{CharProps, StyleSheet};

use super::super::styles::{Opachi, Size, TextProps};
use super::super::write::struttura::asiatico;
use crate::projection::{self, Inline, Look, Mark};

/// Il formato di un tratto del pacchetto, in una forma che non dipende da come
/// è scritto: ciò che si vede, risolto con gli stili, e le proprietà che il
/// codec ODT non scrive, così come sono.
#[derive(Clone, Debug)]
pub(super) struct Tratto {
    scrittura: Scrittura,
    /// Senza le proprietà delle altre scritture.
    pub(super) visto: ResolvedChar,
    /// Il carattere, la dimensione, il grassetto e il corsivo di una scrittura
    /// complessa.
    complessa: (String, f32, bool, bool),
    /// Il carattere di una scrittura asiatica.
    asiatica: (Option<String>, Option<ThemeFont>),
    /// Lo sfondo del testo: un colore che Word ha fra gli evidenziatori è un
    /// evidenziatore, un altro è un'ombreggiatura, e nell'`.odt` è lo stesso
    /// attributo.
    sfondo: Option<wordcraft_doc::props::Rgb>,
    resto: CharProps,
}

/// Quale delle tre famiglie di proprietà un carattere mostra. Le altre non si
/// vedono, e una loro differenza non è una modifica.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) enum Scrittura {
    Latina,
    /// Araba, ebraica, indiana.
    Complessa,
    /// Cinese, giapponese, coreana.
    Asiatica,
}

impl Scrittura {
    pub fn di(c: char) -> Scrittura {
        match c {
            '\u{0590}'..='\u{109f}'
            | '\u{1780}'..='\u{17ff}'
            | '\u{fb1d}'..='\u{fdff}'
            | '\u{fe70}'..='\u{fefe}' => Scrittura::Complessa,
            _ if asiatico(c) => Scrittura::Asiatica,
            _ => Scrittura::Latina,
        }
    }
}

impl PartialEq for Tratto {
    fn eq(&self, altro: &Tratto) -> bool {
        let una = |scrittura| self.scrittura == scrittura || altro.scrittura == scrittura;
        self.visto == altro.visto
            && self.sfondo == altro.sfondo
            && self.resto == altro.resto
            && (!una(Scrittura::Complessa) || self.complessa == altro.complessa)
            && (!una(Scrittura::Asiatica) || self.asiatica == altro.asiatica)
    }
}

impl Tratto {
    pub fn di(
        styles: &StyleSheet,
        para_style: Option<&str>,
        props: &CharProps,
        scrittura: Scrittura,
    ) -> Tratto {
        let mut visto = styles.resolve_char(para_style, props);
        let sfondo = visto.highlight.take().or(visto.shading.take());
        // La crenatura parte da una dimensione: conta se c'è, non da quando.
        let crenatura = visto.kern > 0.0 && visto.size >= visto.kern;
        visto.kern = if crenatura { 1.0 } else { 0.0 };
        let complessa = (
            std::mem::take(&mut visto.font_cs),
            std::mem::take(&mut visto.size_cs),
            std::mem::take(&mut visto.bold_cs),
            std::mem::take(&mut visto.italic_cs),
        );
        let asiatica = (visto.font_ea.take(), visto.font_ea_theme.take());
        // Lo stile che l'editor dà a un link si vede nel colore e nella
        // sottolineatura, e il resto lo dice il link.
        let style = (props.style.clone()).filter(|s| props.link.is_none() || s != "Hyperlink");
        let resto = CharProps {
            style,
            font: None,
            font_cs: None,
            font_ea: None,
            font_ea_theme: None,
            size: None,
            bold: None,
            italic: None,
            underline: None,
            strike: None,
            double_strike: None,
            color: None,
            highlight: None,
            shading: None,
            vert_align: None,
            caps: None,
            small_caps: None,
            bold_cs: None,
            italic_cs: None,
            size_cs: None,
            link: None,
            ..props.clone()
        };
        Tratto {
            scrittura,
            visto,
            complessa,
            asiatica,
            sfondo,
            resto,
        }
    }

    /// Lo stesso formato su un oggetto che non ha lettere (un'immagine, una
    /// forma): ciò che le lettere mostrano non conta, il resto sì.
    pub fn senza_lettere(&self) -> (CharProps, Option<String>) {
        (self.resto.clone(), self.visto.link.clone())
    }

    /// L'aspetto di un segno di paragrafo: ciò che si vede in una riga vuota o
    /// in un numero, senza il resto.
    pub fn segno(styles: &StyleSheet, para_style: Option<&str>, props: &CharProps) -> Tratto {
        let visto = CharProps {
            style: props.style.clone(),
            font: props.font.clone(),
            size: props.size,
            bold: props.bold,
            italic: props.italic,
            underline: props.underline,
            strike: props.strike,
            color: props.color,
            highlight: props.highlight,
            shading: props.shading,
            vert_align: props.vert_align,
            caps: props.caps,
            small_caps: props.small_caps,
            ..CharProps::default()
        };
        Tratto {
            resto: CharProps::default(),
            ..Tratto::di(styles, para_style, &visto, Scrittura::Latina)
        }
    }

    /// Lo stesso aspetto, con le dimensioni uguali per `misura`.
    pub fn pari(&self, altro: &Tratto, misura: fn(f32, f32) -> bool) -> bool {
        let mut a = self.clone();
        if misura(a.visto.size, altro.visto.size) {
            a.visto.size = altro.visto.size;
        }
        a == *altro
    }

    /// L'aspetto che questo testo aggiunge a `base`, per uno stile nuovo.
    pub fn stile(&self, base: &Tratto) -> TextProps {
        let mut out = TextProps::default();
        for ((segno, qui), (_, la)) in self.segni().into_iter().zip(base.segni()) {
            if qui == la {
                continue;
            }
            match segno {
                Mark::B => out.bold = Some(qui),
                Mark::I => out.italic = Some(qui),
                Mark::U => out.underline = Some(qui),
                Mark::S => out.strike = Some(qui),
                Mark::Caps => out.caps = Some(qui),
                Mark::SmallCaps => out.small_caps = Some(qui),
                _ => {}
            }
        }
        let (a, b) = (&self.visto, &base.visto);
        out.font = (a.font != b.font).then(|| a.font.clone());
        out.size = (!projection::same_size(a.size, b.size)).then_some(Size::Points(a.size));
        out.color = (a.color != b.color).then(|| projection::color_name(a.color));
        out
    }

    /// Lo spazio fra le lettere che questo testo ha di suo rispetto a `base`.
    pub fn spaziatura(&self, base: &Tratto) -> Option<f32> {
        (self.visto.spacing != base.visto.spacing).then_some(self.visto.spacing)
    }

    /// Se le coppie di lettere si avvicinano, quando `base` fa altrimenti.
    pub fn crenatura(&self, base: &Tratto) -> Option<bool> {
        (self.visto.kern != base.visto.kern).then_some(self.visto.kern > 0.0)
    }

    /// Se il codec sa portare il testo da questo formato a `voluto`: il resto
    /// lo dice la rilettura.
    fn arriva(&self, voluto: &Tratto) -> bool {
        let (a, b) = (&self.visto, &voluto.visto);
        // Il codec scrive un carattere solo, e lo dà a ogni scrittura.
        let carattere = match voluto.scrittura {
            Scrittura::Latina => true,
            Scrittura::Complessa => {
                (&a.font, &self.complessa.0) == (&b.font, &voluto.complessa.0)
                    || b.font == voluto.complessa.0
            }
            Scrittura::Asiatica => {
                (&a.font, &self.asiatica) == (&b.font, &voluto.asiatica)
                    || voluto.asiatica == (Some(b.font.clone()), None)
            }
        };
        self.resto == voluto.resto
            && carattere
            && (a.double_strike == b.double_strike || !(b.strike || b.double_strike))
            && (self.visto.underline == voluto.visto.underline
                || matches!(voluto.visto.underline, Underline::None | Underline::Single))
    }

    fn segni(&self) -> [(Mark, bool); 9] {
        let v = &self.visto;
        [
            (Mark::B, v.bold),
            (Mark::I, v.italic),
            (Mark::U, v.underline != Underline::None),
            (Mark::S, v.strike || v.double_strike),
            (Mark::H, self.sfondo.is_some()),
            (Mark::Sup, v.vert_align == VertAlign::Superscript),
            (Mark::Sub, v.vert_align == VertAlign::Subscript),
            (Mark::Caps, v.caps),
            (Mark::SmallCaps, v.small_caps),
        ]
    }
}

/// Il formato di un tratto dell'`.odt`: gli involucri originali, l'enfasi, il
/// link e l'aspetto.
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Abito {
    pub k: Option<String>,
    pub m: Vec<Mark>,
    pub href: Option<String>,
    pub f: Look,
    /// Gli attributi che il codec non legge, dallo stile automatico del
    /// paragrafo da cui viene.
    pub o: Rc<Opachi>,
}

impl Abito {
    /// Il formato detto per intero, senza ciò che il paragrafo dà di suo: si
    /// può portare in un altro paragrafo.
    pub fn intero(testo: &TextProps, k: Option<String>, href: Option<String>) -> Abito {
        let color = testo.color.clone();
        Abito {
            k,
            m: testo.marks(),
            href,
            f: Look {
                font: testo.font.clone(),
                size: testo.points(),
                color: Some(color.unwrap_or_else(|| projection::COLOR_AUTO.into())),
                hl: (testo.highlight == Some(true))
                    .then(|| testo.background.clone())
                    .flatten(),
            },
            o: Rc::default(),
        }
    }

    /// Questo formato con ciò che cambia fra `da` e `a`, e soltanto quello;
    /// `None` se il codec non lo scrive.
    pub fn cambiato(&self, da: &Tratto, a: &Tratto) -> Option<Abito> {
        let mut out = self.clone();
        if da == a {
            return Some(out);
        }
        // La lingua che gli dava lo stile del paragrafo, e che il testo voluto
        // non ha.
        let lingua = |nome: &str| {
            matches!(
                nome,
                "fo:language" | "fo:country" | "fo:script" | "style:rfc-language-tag"
            )
        };
        let mut da = std::borrow::Cow::Borrowed(da);
        if da.resto.lang.is_some()
            && a.resto.lang.is_none()
            && self.o.iter().any(|(nome, _)| lingua(nome))
        {
            Rc::make_mut(&mut out.o).retain(|(nome, _)| !lingua(nome));
            let da = da.to_mut();
            da.resto.lang = None;
            da.visto.lang.clone_from(&a.visto.lang);
        }
        if !da.arriva(a) {
            return None;
        }
        for ((segno, prima), (_, dopo)) in da.segni().into_iter().zip(a.segni()) {
            if prima != dopo {
                out.m.retain(|m| *m != segno);
                if dopo {
                    out.m.push(segno);
                }
            }
        }
        let (prima, dopo) = (&da.visto, &a.visto);
        if prima.link != dopo.link {
            out.href.clone_from(&dopo.link);
        }
        // I valori interi, non relativi al paragrafo: lo stile automatico di
        // un paragrafo dell'`.odt` nel pacchetto è formato diretto, e i due
        // «predefinito» non sono lo stesso. Chi scrive toglie ciò che il
        // paragrafo ha già.
        if prima.font != dopo.font {
            out.f.font = Some(dopo.font.clone());
        }
        if !projection::same_size(prima.size, dopo.size) {
            out.f.size = Some(dopo.size);
        }
        if prima.color != dopo.color {
            out.f.color = Some(projection::color_name(dopo.color));
        }
        if da.sfondo != a.sfondo {
            out.f.hl = a
                .sfondo
                .map(|rgb| format!("#{}", rgb.hex().to_ascii_lowercase()));
        }
        Some(out)
    }

    pub fn testo(&self, x: String) -> Inline {
        Inline::Text {
            x,
            k: self.k.clone(),
            m: self.m.clone(),
            href: self.href.clone(),
            f: self.f.clone(),
            ins: None,
            del: None,
        }
    }
}

/// Il testo ha caratteri di una scrittura complessa.
pub(super) fn complesso(testo: &str) -> bool {
    testo
        .chars()
        .any(|c| Scrittura::di(c) == Scrittura::Complessa)
}
