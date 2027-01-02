//! La `transform` scritta in CSS: nello `style` di un elemento, o in un foglio
//! di stile del file. Vince sull'attributo, e Fub e il motore la dipingono.
//!
//! - **Chi ha la sua matrice da lì non si muove con l'attributo**, che non
//!   avrebbe effetto: [`Fogli::propria`] dice che la `transform` non si legge, e
//!   il gesto si rifiuta.
//! - **Per il tratto conta come si dipinge**: [`Fogli::dipinta`] dà anche la
//!   matrice del CSS, se è una sola e si capisce.
//! - **Ciò che un gesto scrive non deve ricadere nella regola di un foglio**
//!   (`path { transform: … }`): [`Fogli::prende`] lo dice prima di scrivere.
//!
//! Dei fogli si leggono anche l'opacità, la fusione e l'isolamento che vincono
//! su ciò che un gesto scrive sull'elemento ([`DalFoglio::copre`]).
//!
//! Nel dubbio un selettore vale anche per chi forse non prende: di uno
//! composto si guarda solo l'ultimo pezzo, e la sua matrice non è sicura.

use serde_json::Value;
use vectorcraft_geom::Affine;

use crate::apertura::{leggi_trasformazione, valore, Attributo};

/// Le regole dei fogli di stile di un file che danno una `transform`, o
/// vincono su un'opacità, una fusione o un isolamento scritti dopo.
#[derive(Clone, Debug, Default)]
pub(crate) struct Fogli(Vec<Regola>);

#[derive(Clone, Debug)]
struct Regola {
    /// Vuoto se vale per ogni tag.
    tag: String,
    id: Option<String>,
    classi: Vec<String>,
    /// Vale per chi ha una classe qualsiasi: il suo nome non si legge.
    una_classe: bool,
    dice: DalFoglio,
}

/// Ciò che i fogli dicono di un elemento.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct DalFoglio {
    /// La sua `transform`: dentro, `None` se non si legge o se non è sicuro
    /// che valga.
    pub(crate) matrice: Option<Option<Affine>>,
    /// Vero per l'opacità, la fusione e l'isolamento che restano quelli del
    /// foglio, qualunque cosa si scriva: l'opacità si scrive come attributo, e
    /// ogni regola la vince; gli altri due nello `style`, che perde solo da un
    /// `!important`.
    pub(crate) copre: [bool; 3],
}

impl DalFoglio {
    /// Le dichiarazioni `css` di un blocco.
    fn di(css: &str) -> DalFoglio {
        let forte = |n| dichiarata(css, n).is_some_and(|v| v.contains('!'));
        DalFoglio {
            matrice: dichiarata(css, "transform").map(matrice),
            copre: [
                dichiarata(css, "opacity").is_some(),
                forte("mix-blend-mode"),
                forte("isolation"),
            ],
        }
    }
}

impl Regola {
    fn prende(&self, tag: &str, id: Option<&str>, classi: &str) -> bool {
        (self.tag.is_empty() || self.tag == tag)
            && (self.id.is_none() || self.id.as_deref() == id)
            && (!self.una_classe || !classi.trim().is_empty())
            && (self.classi.iter()).all(|c| classi.split_ascii_whitespace().any(|k| k == c))
    }

    /// La regola di uno dei selettori di un blocco; `None` se non prende mai
    /// un elemento fermo del disegno.
    fn di(selettore: &str, mut dice: DalFoglio) -> Option<Regola> {
        // Chi sta sotto il puntatore non cambia il disegno che si legge.
        let fermo = [":hover", ":active", ":focus", ":visited"];
        if selettore.is_empty() || fermo.iter().any(|p| selettore.contains(p)) {
            return None;
        }
        let ultimo = selettore
            .rsplit(|c: char| c.is_whitespace() || matches!(c, '>' | '+' | '~'))
            .next()?;
        let taglio = ultimo.find(['[', ':', '(', '\\']).unwrap_or(ultimo.len());
        let (nomi, dopo) = ultimo.split_at(taglio);
        let fine_del_tag = nomi.find(['.', '#']).unwrap_or(nomi.len());
        let (tag, mut resto) = nomi.split_at(fine_del_tag);
        // I passi di un `@keyframes`: `50%`.
        if tag.starts_with(|c: char| c.is_ascii_digit()) {
            return None;
        }
        let mut regola = Regola {
            tag: tag.trim_start_matches('*').to_string(),
            id: None,
            classi: Vec::new(),
            una_classe: dopo.starts_with('\\'),
            dice: DalFoglio::default(),
        };
        let mut pezzi = usize::from(!regola.tag.is_empty());
        while let Some(segno) = resto.chars().next() {
            let fine = resto[1..].find(['.', '#']).map_or(resto.len(), |i| i + 1);
            let nome = resto[1..fine].to_string();
            resto = &resto[fine..];
            pezzi += 1;
            match segno {
                // L'ultimo nome può continuare dopo la barra rovescia.
                _ if resto.is_empty() && regola.una_classe => {}
                '.' => regola.classi.push(nome),
                _ => regola.id = Some(nome),
            }
        }
        if ultimo != selettore || !dopo.is_empty() || pezzi != 1 {
            dice.matrice = dice.matrice.map(|_| None);
        }
        regola.dice = dice;
        Some(regola)
    }
}

/// Il valore di `nome` fra le dichiarazioni `css`: di due vale l'ultima.
fn dichiarata<'a>(css: &'a str, nome: &str) -> Option<&'a str> {
    let coppie = css.split(';').filter_map(|d| d.split_once(':'));
    let mut sue = coppie.filter(|(n, _)| n.trim().eq_ignore_ascii_case(nome));
    sue.next_back().map(|(_, v)| v)
}

/// La matrice di un valore CSS, con le unità che l'attributo non ha; `None` se
/// non si legge (una percentuale, `scaleX`, `!important`).
fn matrice(css: &str) -> Option<Affine> {
    match css.trim() {
        "none" => Some(Affine::IDENTITY),
        v => leggi_trasformazione(&v.replace("px", "").replace("deg", "")),
    }
}

impl Fogli {
    pub(crate) fn vuoti(&self) -> bool {
        self.0.is_empty()
    }

    /// Dal testo dei fogli, `css`, uno dopo l'altro.
    pub(crate) fn di(css: &str) -> Fogli {
        let mut regole = Vec::new();
        let mut senza_commenti = String::new();
        let mut resto = css;
        while let Some((prima, dopo)) = resto.split_once("/*") {
            senza_commenti.push_str(prima);
            resto = dopo.split_once("*/").map_or("", |(_, r)| r);
        }
        senza_commenti.push_str(resto);
        // I blocchi aperti: ciò che li precede, e vero se ne hanno altri dentro.
        let mut aperti: Vec<(&str, bool)> = Vec::new();
        let mut da = 0;
        for (i, c) in senza_commenti.char_indices() {
            match c {
                '{' => {
                    if let Some(sopra) = aperti.last_mut() {
                        sopra.1 = true;
                    }
                    aperti.push((&senza_commenti[da..i], false));
                }
                '}' => {
                    let corpo = &senza_commenti[da..i];
                    let blocco = aperti.pop().filter(|(_, altri)| !altri);
                    let mut dice = DalFoglio::di(corpo);
                    if let Some((testa, _)) = blocco.filter(|_| dice != DalFoglio::default()) {
                        // In un `@media` non si sa se vale.
                        if !aperti.is_empty() {
                            dice.matrice = dice.matrice.map(|_| None);
                        }
                        let selettori = testa.split(',').map(str::trim);
                        regole.extend(selettori.filter_map(|s| Regola::di(s, dice)));
                    }
                }
                ';' if aperti.is_empty() => {}
                _ => continue,
            }
            da = i + 1;
        }
        Fogli(regole)
    }

    /// Ciò che le regole dicono di un elemento.
    pub(crate) fn su(&self, tag: &str, id: Option<&str>, classi: &str) -> DalFoglio {
        let mut tutto = DalFoglio::default();
        for r in self.0.iter().filter(|r| r.prende(tag, id, classi)) {
            tutto.matrice = match (tutto.matrice, r.dice.matrice) {
                (None, sola) | (sola, None) => sola,
                // Quale vince non si sa.
                _ => Some(None),
            };
            for (t, c) in tutto.copre.iter_mut().zip(r.dice.copre) {
                *t |= c;
            }
        }
        tutto
    }

    /// Ciò che le regole dicono dell'elemento `tag` con gli attributi `attr`.
    pub(crate) fn sull_elemento(&self, tag: &str, attr: &[Attributo]) -> DalFoglio {
        if self.vuoti() {
            return DalFoglio::default();
        }
        let classi = valore(attr, "class").unwrap_or_default();
        self.su(tag, valore(attr, "id"), classi)
    }

    /// La `transform` dell'attributo, `None` se non si legge o se vale un CSS.
    pub(crate) fn propria(&self, tag: &str, attr: &[Attributo]) -> Option<Affine> {
        let (sua, dallo_stile) = dello_stile(attr);
        sua.filter(|_| !dallo_stile && self.sull_elemento(tag, attr).matrice.is_none())
    }

    /// Vero se una regola muoverebbe un elemento che `ops` aggiungono.
    pub(crate) fn prende(&self, ops: &[Value]) -> bool {
        fn elem(f: &Fogli, e: &Value) -> bool {
            let attr = |n: &str| e["attrs"][n].as_str();
            let classi = attr("class").unwrap_or_default();
            let tag = e["tag"].as_str().unwrap_or_default();
            f.su(tag, attr("id"), classi).matrice.is_some()
                || (e["children"].as_array()).is_some_and(|c| c.iter().any(|e| elem(f, e)))
        }
        fn raw(f: &Fogli, scritto: &str) -> bool {
            let tratti = crate::espansa::tratti(scritto).unwrap_or_default();
            let mut tratti = tratti.iter();
            tratti.any(|t| f.su(&t.tag, t.id.as_deref(), t.classi()).matrice.is_some())
        }
        !self.vuoti()
            && ops.iter().any(|op| {
                elem(self, &op["elem"])
                    || op["raw"].as_str().is_some_and(|r| raw(self, r))
                    || op["ops"].as_array().is_some_and(|o| self.prende(o))
            })
    }
}

/// La matrice che un elemento dice da sé, con lo `style` o con l'attributo, e
/// vero se viene dallo `style`.
pub(crate) fn dello_stile(attr: &[Attributo]) -> (Option<Affine>, bool) {
    match valore(attr, "style").and_then(|s| dichiarata(s, "transform")) {
        Some(v) => (matrice(v), true),
        None => {
            let scritta = valore(attr, "transform");
            (
                scritta.map_or(Some(Affine::IDENTITY), leggi_trasformazione),
                false,
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_regole_prendono_chi_dice_il_selettore() {
        let fogli = Fogli::di(
            "/* path{transform:none} */ @import 'a.css'; .a, g > path.b { fill:red; transform: scale(2,1) }\n\
             #solo{transform:translate(3px, 4px)} .mosso:hover{transform:scale(9)}\n\
             @keyframes gira{from{transform:none}50%{transform:scale(2)}to{transform:rotate(360deg)}}\n\
             @media print{rect{transform:scale(3)}} circle{transform-origin:1px 1px}",
        );
        let di = |tag: &str, id: Option<&str>, classi: &str| fogli.su(tag, id, classi).matrice;
        let stirata = Affine::scale_non_uniform(2.0, 1.0);
        assert_eq!(di("g", None, "x a"), Some(Some(stirata)));
        assert_eq!(di("path", None, ""), None);
        // Di un selettore composto si guarda solo l'ultimo pezzo.
        assert_eq!(di("path", None, "b"), Some(None));
        let spostata = Affine::translate((3.0, 4.0));
        assert_eq!(di("text", Some("solo"), ""), Some(Some(spostata)));
        // Due regole: quale vince non si sa.
        assert_eq!(di("g", Some("solo"), "a"), Some(None));
        // Un nome di classe che non si legge prende chi ne ha una.
        let barra = Fogli::di(".md\\:x{transform:none}");
        assert_eq!(barra.su("g", None, "altra").matrice, Some(None));
        assert_eq!(barra.su("g", None, "").matrice, None);
        assert_eq!(di("rect", None, ""), Some(None));
        assert_eq!(di("circle", None, ""), None);
    }

    #[test]
    fn l_opacita_la_vince_ogni_regola_gli_altri_solo_important() {
        let fogli = Fogli::di(
            "g{opacity:1;isolation:auto} .b{mix-blend-mode:normal!important} #c{isolation:auto !important}",
        );
        assert_eq!(fogli.su("g", None, "").copre, [true, false, false]);
        assert_eq!(fogli.su("g", Some("c"), "b").copre, [true, true, true]);
        assert_eq!(fogli.su("path", None, "").copre, [false; 3]);
    }
}
