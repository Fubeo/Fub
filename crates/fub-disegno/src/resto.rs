//! Ciò che il file scrive su un pezzo e il motore non tiene: la classe, i
//! ruoli per chi ascolta la pagina, i nomi che un altro programma gli dà, i
//! commenti. Quando l'oggetto si riscrive ([`crate::espansa`]) torna col
//! pezzo, dove il motore non lo dice già.
//!
//! Non torna ciò che cambierebbe il disegno: un nome di classe di cui parla
//! un foglio di stile del file (il suo aspetto è già negli attributi del
//! pezzo, e il foglio vincerebbe su quelli), e le misure che Inkscape tiene
//! accanto alla geometria (`sodipodi:cx`, `inkscape:original-d`), che dopo
//! un gesto non sono più vere.

use std::collections::HashMap;

use crate::trasformazioni_css::Fogli;

const INKSCAPE: &str = "http://www.inkscape.org/namespaces/inkscape";
const SODIPODI: &str = "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd";

/// Un attributo che il motore non tiene.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Estraneo {
    /// Il nome com'è scritto, col prefisso.
    pub nome: String,
    /// Il valore con le entità sciolte.
    pub valore: String,
    /// Il namespace del prefisso, se il corpo letto lo dice.
    pub ns: Option<String>,
}

/// Ciò che un pezzo porta con sé oltre all'id e ai titoli.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Resto {
    pub attributi: Vec<Estraneo>,
    /// I commenti scritti prima di lui, dopo l'elemento che lo precede.
    pub prima: String,
    /// I commenti in fondo, dopo il suo ultimo elemento.
    pub coda: String,
}

impl Resto {
    /// Ciò che di `attributi`, quelli di un tag, il motore non tiene.
    /// `legami` sono i prefissi che il corpo ha legato fin lì.
    pub(crate) fn degli_attributi(
        attributi: &[crate::apertura::Attributo],
        legami: &HashMap<String, String>,
    ) -> Vec<Estraneo> {
        let suoi = attributi.iter().filter(|a| da_tenere(&a.nome));
        suoi.map(|a| Estraneo {
            nome: a.nome.clone(),
            valore: a.valore.clone(),
            ns: a
                .nome
                .split_once(':')
                .and_then(|(p, _)| legami.get(p).cloned()),
        })
        .collect()
    }

    /// Il resto dell'elemento scritto in `elemento`, senza i commenti. Il più
    /// degli elementi non ne ha, e il suo tag non si legge un'altra volta.
    pub(crate) fn dell_elemento(elemento: &str) -> Resto {
        const FORSE: [&str; 10] = [
            ":label",
            ":groupmode",
            ":highlight-color",
            ":insensitive",
            "class",
            "role",
            "tabindex",
            "lang",
            "focusable",
            "-",
        ];
        let tag = elemento.split_inclusive('>').next().unwrap_or("");
        let mut resto = Resto::default();
        if FORSE.iter().any(|f| tag.contains(f)) {
            if let Some((_, attr)) = crate::apertura::attributi(elemento, 0) {
                resto.attributi = Resto::degli_attributi(&attr, &HashMap::new());
            }
        }
        resto
    }

    /// Il resto che si può rimettere: i prefissi risolti con quelli della
    /// radice, senza le classi di un foglio di stile.
    fn sicuro(mut self, file: &DelFile) -> Resto {
        self.attributi.retain_mut(|a| {
            if a.nome == "class" {
                let nomi = a.valore.split_ascii_whitespace();
                let liberi: Vec<&str> = nomi.filter(|n| !file.nomina(n)).collect();
                a.valore = liberi.join(" ");
                return !a.valore.is_empty();
            }
            let Some((prefisso, _)) = a.nome.split_once(':') else {
                return true;
            };
            if prefisso == "xml" {
                return true;
            }
            if a.ns.is_none() {
                a.ns = file.prefissi.get(prefisso).cloned();
            }
            matches!(a.ns.as_deref(), Some(INKSCAPE | SODIPODI))
        });
        self
    }
}

/// Vero per un attributo che dice qualcosa del pezzo, non come si disegna.
fn da_tenere(nome: &str) -> bool {
    if let Some((prefisso, locale)) = nome.split_once(':') {
        return match prefisso {
            "xml" => matches!(locale, "lang" | "space"),
            "xmlns" => false,
            _ => matches!(
                locale,
                "label" | "groupmode" | "highlight-color" | "insensitive"
            ),
        };
    }
    matches!(nome, "class" | "role" | "tabindex" | "lang" | "focusable")
        || nome.starts_with("aria-")
        || (nome.starts_with("data-") && !nome.starts_with("data-vc-"))
}

/// I fogli di stile di `testo`, uno dopo l'altro.
pub(crate) fn fogli(testo: &str) -> String {
    let mut fogli = String::new();
    let mut resto = testo;
    while let Some(i) = resto.find("<style") {
        let dopo = &resto[i..];
        let da = dopo.find('>').map_or(dopo.len(), |k| k + 1);
        // `<style/>` non ha niente dentro.
        let fine = if dopo[..da].ends_with("/>") {
            da
        } else {
            dopo.find("</style>").unwrap_or(dopo.len()).max(da)
        };
        fogli.push_str(&dopo[da..fine].replace("<![CDATA[", "").replace("]]>", ""));
        fogli.push('\n');
        resto = &dopo[fine..];
    }
    fogli
}

/// Ciò che del file serve a sapere che cosa di un [`Resto`] si rimette.
#[derive(Clone, Debug, Default)]
pub(crate) struct DelFile {
    /// I prefissi che la radice lega.
    prefissi: HashMap<String, String>,
    /// I fogli di stile, uno dopo l'altro.
    fogli: String,
    /// Le loro regole che danno una `transform`.
    pub(crate) trasformati: Fogli,
}

impl DelFile {
    /// `radice` è dove comincia il tag della radice.
    pub(crate) fn di(testo: &str, radice: usize) -> DelFile {
        let attr = crate::apertura::attributi(testo, radice).map_or_else(Vec::new, |(_, a)| a);
        let prefissi = attr
            .into_iter()
            .filter_map(|a| Some((a.nome.strip_prefix("xmlns:")?.to_string(), a.valore)))
            .collect();
        let fogli = fogli(testo);
        let trasformati = Fogli::di(&fogli);
        DelFile {
            prefissi,
            fogli,
            trasformati,
        }
    }

    pub(crate) fn sicuro(&self, resto: &Resto) -> Resto {
        resto.clone().sicuro(self)
    }

    /// Vero se cambiare la geometria di `elemento` senza la `transform` ne
    /// cambierebbe altro: la sua forma sta anche in un attributo che Fub non
    /// legge (una `fub:shape` sconosciuta, una stella di Inkscape), o un
    /// ritaglio, una maschera o un filtro, anche di un foglio, sta nel suo
    /// spazio e resterebbe indietro.
    pub(crate) fn con_la_transform(&self, elemento: &str) -> bool {
        const FORMA: [&str; 3] = [":shape=", "sodipodi:type=", ":original-d="];
        const SPAZIO: [&str; 3] = ["clip-path", "mask", "filter"];
        let tag = elemento.split_inclusive('>').next().unwrap_or("");
        FORMA.iter().any(|n| tag.contains(n))
            || (SPAZIO.iter()).any(|n| tag.contains(n) || self.fogli.contains(n))
    }

    /// Vero se un foglio di stile parla della classe `nome`. Un nome con una
    /// barra rovescia nel foglio non si riconosce: allora si dice di sì.
    fn nomina(&self, nome: &str) -> bool {
        let nel_nome = |c: char| c.is_alphanumeric() || matches!(c, '-' | '_') || !c.is_ascii();
        if self.fogli.is_empty() {
            return false;
        }
        if self.fogli.contains('\\') || self.fogli.contains("[class") {
            return true;
        }
        self.fogli.match_indices('.').any(|(i, _)| {
            self.fogli[i + 1..]
                .strip_prefix(nome)
                .is_some_and(|dopo| !dopo.starts_with(nel_nome))
        })
    }
}

#[cfg(test)]
mod prove {
    use super::*;

    #[test]
    fn una_classe_di_un_foglio_di_stile_non_torna() {
        let testo = r#"<svg xmlns:i="http://www.inkscape.org/namespaces/inkscape"><style>.rosso{fill:red} .blu-2{fill:blue}</style></svg>"#;
        let file = DelFile::di(testo, 0);
        let tag = r#"<rect class="rosso blu mia" i:label="Casa" i:original-d="M0 0" altro:label="x" fill="red" data-vc-a="1" data-b="2"/>"#;
        let (_, attr) = crate::apertura::attributi(tag, 0).expect("un tag");
        let resto = Resto {
            attributi: Resto::degli_attributi(&attr, &HashMap::new()),
            ..Resto::default()
        };
        let tenuti: Vec<(String, String)> = file
            .sicuro(&resto)
            .attributi
            .into_iter()
            .map(|a| (a.nome, a.valore))
            .collect();
        let attesi = [("class", "blu mia"), ("i:label", "Casa"), ("data-b", "2")];
        assert_eq!(tenuti, attesi.map(|(a, b)| (a.to_string(), b.to_string())));
    }
}
