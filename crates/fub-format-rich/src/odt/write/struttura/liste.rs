//! Gli elenchi attorno ai paragrafi riscritti: quali tag aprire e chiudere, e
//! quale elenco continua chi riprende.

use wordcraft_doc::numbering::Level as Livello;
use wordcraft_doc::section::NumFormat;

use super::{Aperto, Chi, Lavoro, Lista, Pezzo, VOCE};
use crate::odt::keys::{self, name_of, opening};
use crate::odt::styles::{points, LevelKind};
use crate::odt::write::looks;
use crate::odt::write::markup::{attr, quoted, set_attr, style_attr};
use crate::odt::xml::{self, NodeId};
use crate::RichError;

impl Lavoro<'_, '_, '_> {
    // ── Gli elenchi ────────────────────────────────────────────────────────

    /// L'elenco del pacchetto di un `text:list` di primo livello.
    fn num_di(&self, lista: NodeId) -> Option<u32> {
        (self.pezzi.iter())
            .filter(|p| p.catena.first().is_some_and(|(l, _)| *l == lista))
            .find_map(|p| p.numero.map(|(num, _)| num))
    }

    /// Gli elenchi attorno a un pezzo, com'erano.
    pub(super) fn catena(&self, p: usize) -> Vec<Aperto> {
        let catena = &self.pezzi[p].catena;
        let num = catena.first().and_then(|(lista, _)| self.num_di(*lista));
        (catena.iter())
            .map(|&(lista, voce)| Aperto {
                lista: Chi::Nodo(lista),
                tag: self.tag(lista),
                voce: Chi::Nodo(voce),
                tag_voce: self.tag(voce),
                num,
            })
            .collect()
    }

    /// Gli elenchi attorno a un pezzo, dove sta ora: se il primo paragrafo
    /// della sua voce non c'è più, continua quella che è aperta.
    pub(super) fn catena_di(&self, p: usize) -> Result<Vec<Aperto>, RichError> {
        let mut catena = self.catena(p);
        let Some(fondo) = catena.len().checked_sub(1) else {
            return Ok(catena);
        };
        let aperto = self.pila.get(fondo);
        if self.pezzi[p].apre || aperto.is_some_and(|a| a.voce == catena[fondo].voce) {
            return Ok(catena);
        }
        if aperto.is_some_and(|a| a.lista == catena[fondo].lista) {
            catena.clone_from_slice(&self.pila[..=fondo]);
            return Ok(catena);
        }
        Err(RichError::Codec("odt: a list item without a start".into()))
    }

    /// Se due numeri del pacchetto contano insieme nel file.
    fn stesso(&self, a: u32, b: u32) -> bool {
        self.gruppi.numero(a) == self.gruppi.numero(b)
    }

    fn nuovo(&mut self) -> Chi {
        self.nuovi += 1;
        Chi::Nuovo(self.nuovi)
    }

    /// Un sottoelenco nuovo al livello `livello` dell'elenco `num`.
    fn sottoelenco(&mut self, num: u32, livello: usize) -> Aperto {
        let simile = (self.pezzi.iter()).find(|p| {
            p.catena.len() == livello + 1
                && p.numero
                    .is_some_and(|(suo, l)| usize::from(l) == livello && self.stesso(suo, num))
        });
        let stile = match simile {
            // Come gli altri di quel livello, che lo prendono dall'elenco che
            // li contiene o ne hanno uno loro.
            Some(p) => p.catena[1..].iter().rev().find_map(|(lista, _)| {
                keys::tag(&self.tag(*lista)).and_then(|(_, attrs)| style_attr(&attrs))
            }),
            None => Some(self.stile_elenco(num)),
        };
        Aperto {
            lista: self.nuovo(),
            tag: match stile {
                Some(stile) => format!("<text:list text:style-name=\"{}\">", quoted(&stile)),
                None => "<text:list>".into(),
            },
            voce: self.nuovo(),
            tag_voce: VOCE.into(),
            num: Some(num),
        }
    }

    /// Gli elenchi che un paragrafo vuole.
    pub(super) fn voluta(&mut self, lista: &Lista) -> Result<Vec<Aperto>, RichError> {
        let (num, livello) = match lista {
            Lista::Nessuna => return Ok(Vec::new()),
            Lista::Propria(p) => return self.catena_di(*p),
            Lista::Continua if self.pila.is_empty() => {
                return Err(RichError::Codec("odt: a list item without a start".into()))
            }
            Lista::Continua => return Ok(self.pila.clone()),
            Lista::Voce { num, livello } => (*num, usize::from(*livello)),
        };
        let mut catena = if (self.pila.first())
            .is_some_and(|a| a.num.is_some_and(|suo| self.stesso(suo, num)))
        {
            self.pila.clone()
        } else {
            let (lista, tag) = match self.elenco_del_file(num) {
                Some(nodo) => (Chi::Nodo(nodo), self.tag(nodo)),
                None => {
                    let stile = self.stile_elenco(num);
                    (
                        Chi::Elenco(num),
                        format!("<text:list text:style-name=\"{}\">", quoted(&stile)),
                    )
                }
            };
            vec![Aperto {
                lista,
                tag,
                voce: self.nuovo(),
                tag_voce: VOCE.into(),
                num: Some(num),
            }]
        };
        if catena.len() > livello {
            catena.truncate(livello + 1);
            catena[livello].voce = self.nuovo();
            catena[livello].tag_voce = VOCE.into();
        }
        while catena.len() <= livello {
            let sotto = self.sottoelenco(num, catena.len());
            catena.push(sotto);
        }
        Ok(catena)
    }

    /// L'elemento dell'elenco `num`: quello che segue, l'ultimo già scritto, o
    /// uno che verrà.
    fn elenco_del_file(&self, num: u32) -> Option<NodeId> {
        let di = |p: &Pezzo| {
            (p.catena.first())
                .filter(|_| p.numero.is_some_and(|(n, _)| self.stesso(n, num)))
                .map(|(lista, _)| *lista)
        };
        (self.segue.and_then(|p| di(&self.pezzi[p])))
            .or_else(|| {
                (self.pezzi.iter().rev())
                    .filter_map(di)
                    .find(|lista| self.aperti.contains(&Chi::Nodo(*lista)))
            })
            .or_else(|| self.pezzi.iter().find_map(di))
    }

    /// Porta gli elenchi aperti a `catena`; vero se comincia una voce.
    pub(super) fn porta(
        &mut self,
        catena: Vec<Aperto>,
        out: &mut String,
    ) -> Result<bool, RichError> {
        let l = (self.pila.iter().zip(&catena))
            .take_while(|(a, b)| a.lista == b.lista && a.voce == b.voce)
            .count();
        if l == catena.len() {
            self.chiudi(l, out);
            return Ok(false);
        }
        if self.pila.len() > l && self.pila[l].lista == catena[l].lista {
            self.chiudi(l + 1, out);
            out.push_str(&format!("</{}>", name_of(&self.pila[l].tag_voce)));
            out.push_str(&opening(&catena[l].tag_voce));
            self.pila[l] = catena[l].clone();
        } else {
            self.chiudi(l, out);
        }
        for livello in catena.into_iter().skip(self.pila.len()) {
            let tag = self.tag_di_lista(&livello)?;
            out.push_str(&tag);
            out.push_str(&opening(&livello.tag_voce));
            self.pila.push(livello);
        }
        Ok(true)
    }

    pub(super) fn tag_di_lista(&mut self, livello: &Aperto) -> Result<String, RichError> {
        let tag = opening(&livello.tag);
        let ripreso = !self.aperti.insert(livello.lista);
        if self.pila.is_empty() {
            return self.tag_in_cima(livello, tag, ripreso);
        }
        if !ripreso {
            return Ok(tag);
        }
        let (name, mut attrs) = attributi(&tag)?;
        set_attr(&mut attrs, "xml:id", None);
        Ok(keys::rebuild(&name, &attrs))
    }

    /// Il tag di un elenco di primo livello: continua quello con cui contava,
    /// e nessun altro. `ripreso` dice che i suoi attributi sono già scritti
    /// altrove.
    fn tag_in_cima(
        &mut self,
        livello: &Aperto,
        tag: String,
        ripreso: bool,
    ) -> Result<String, RichError> {
        let chi = match livello.num {
            Some(num) => self.gruppi.numero(num),
            None => self.gruppi.lista(livello.lista),
        };
        let chiuso = self.chiuso.take();
        let (name, com_erano) = attributi(&tag)?;
        let mut attrs = com_erano.clone();
        if ripreso {
            set_attr(&mut attrs, "xml:id", None);
        }
        let stile = style_attr(&attrs);
        let ultima = self.ultima.replace((chi, stile.clone()));
        // Continuare di fila vale soltanto con lo stesso stile.
        let di_fila = (ultima.filter(|(_, suo)| *suo == stile)).map(|(chi, _)| chi);
        // Quale elenco continuerebbe chi legge.
        let nome = attr(&attrs, "text:continue-list");
        let nominato = nome.and_then(|id| self.nominati.get(id)).copied();
        // Il nome di uno che stava qui, e prima di lui non c'è più.
        let appeso = nominato.is_none() && nome.is_some_and(|id| self.era_qui(id));
        let continua = nominato
            .or(di_fila.filter(|_| attr(&attrs, "text:continue-numbering") == Some("true")));
        if self.visti.insert(chi) {
            if continua.is_some() || appeso {
                set_attr(&mut attrs, "text:continue-list", None);
                set_attr(&mut attrs, "text:continue-numbering", None);
            }
            // Un altro elenco con lo stesso tag: senza dirlo, chi legge
            // potrebbe crederlo lo stesso.
            if chiuso.as_deref() == Some(tag.as_str())
                && attr(&attrs, "text:continue-numbering").is_none()
            {
                set_attr(
                    &mut attrs,
                    "text:continue-numbering",
                    Some("false".to_string()),
                );
            }
            if let (Some(nome), None) = (self.nomi.get(&chi), attr(&attrs, "xml:id")) {
                attrs.push(("xml:id".into(), nome.clone()));
            }
        } else if continua != Some(chi) || appeso {
            set_attr(&mut attrs, "text:continue-list", None);
            set_attr(&mut attrs, "text:continue-numbering", None);
            let id = (self.nominati.iter()).find(|(_, suo)| **suo == chi);
            if di_fila == Some(chi) {
                attrs.push(("text:continue-numbering".into(), "true".into()));
            } else if let Some((id, _)) = id {
                attrs.push(("text:continue-list".into(), id.clone()));
            } else {
                self.manca.insert(chi);
                return Err(RichError::Codec(
                    "odt: a list that cannot be continued".into(),
                ));
            }
        }
        if let Some(id) = attr(&attrs, "xml:id") {
            self.nominati.insert(id.to_string(), chi);
        }
        Ok(match attrs == com_erano {
            true => tag,
            false => keys::rebuild(&name, &attrs),
        })
    }

    /// Se un elenco di questo contenitore ha questo `xml:id`.
    fn era_qui(&self, id: &str) -> bool {
        (self.pezzi.iter().filter_map(|p| p.catena.first()))
            .filter_map(|(lista, _)| self.tree.element(*lista))
            .any(|e| e.attr("xml:id") == Some(id))
    }

    pub(super) fn chiudi(&mut self, fino_a: usize, out: &mut String) {
        while self.pila.len() > fino_a {
            let aperto = self.pila.pop().expect("not empty");
            out.push_str(&format!("</{}></text:list>", name_of(&aperto.tag_voce)));
            if self.pila.is_empty() {
                self.chiuso = Some(opening(&aperto.tag));
            }
        }
    }

    /// Uno stile d'elenco coi livelli che il pacchetto dà all'elenco `num`.
    fn stile_elenco(&mut self, num: u32) -> String {
        if let Some(nome) = self.elenchi.get(&num) {
            return nome.clone();
        }
        let nome = self.writer.styles.fresh("FubL");
        let mut xml = format!("<text:list-style style:name=\"{nome}\">");
        let mut specie = Vec::new();
        for (n, livello) in (1..).zip((self.livelli)(num)) {
            let (testo, quale) = livello_xml(n, &livello);
            xml.push_str(&testo);
            specie.push(quale);
        }
        xml.push_str("</text:list-style>");
        self.writer.auto_xml.push_str(&xml);
        self.writer.styles.define_levels(&nome, &specie);
        self.elenchi.insert(num, nome.clone());
        nome
    }
}

fn attributi(tag: &str) -> Result<(String, Vec<(String, String)>), RichError> {
    keys::tag(tag).ok_or_else(|| RichError::Malformed("odt: list tag".into()))
}

/// Un livello di uno stile d'elenco. I rientri stanno in `fo:`, dove li
/// scrive LibreOffice.
fn livello_xml(n: usize, livello: &Livello) -> (String, LevelKind) {
    let (margine, prima) = (points(livello.indent), points(-livello.hanging));
    let posto = format!(
        "<style:list-level-properties text:list-level-position-and-space-mode=\
         \"label-alignment\"><style:list-level-label-alignment \
         text:label-followed-by=\"listtab\" text:list-tab-stop-position=\"{margine}\" \
         fo:text-indent=\"{prima}\" fo:margin-left=\"{margine}\"/>\
         </style:list-level-properties>"
    );
    let formato = match livello.format {
        NumFormat::Bullet => {
            let punto = quoted(&livello.text.chars().take(1).collect::<String>());
            // Un segno dell'area privata è un disegno del suo carattere.
            let simbolo = (livello.chr.font.as_deref())
                .filter(|_| {
                    livello
                        .text
                        .starts_with(|c| matches!(c, '\u{e000}'..='\u{f8ff}'))
                })
                .map(|font| {
                    let attrs = [
                        ("fo:font-family".to_string(), looks::famiglia(font)),
                        ("style:font-charset".to_string(), "x-symbol".to_string()),
                    ];
                    xml::open_tag("style:text-properties", &attrs, true)
                })
                .unwrap_or_default();
            let xml = format!(
                "<text:list-level-style-bullet text:level=\"{n}\" \
                 text:bullet-char=\"{punto}\">{posto}{simbolo}</text:list-level-style-bullet>"
            );
            return (xml, LevelKind::Bullet);
        }
        NumFormat::LowerLetter => "a",
        NumFormat::UpperLetter => "A",
        NumFormat::LowerRoman => "i",
        NumFormat::UpperRoman => "I",
        NumFormat::None => "",
        _ => "1",
    };
    // `%1.%2.`: ciò che sta attorno ai numeri, e quanti sono.
    let testa = livello.text.split('%').next().unwrap_or_default();
    let coda = match livello.text.rfind('%') {
        Some(at) => livello.text.get(at + 2..).unwrap_or_default(),
        None => "",
    };
    let mostrati = livello.text.matches('%').count();
    let mut attrs = vec![("text:level".to_string(), n.to_string())];
    for (name, affisso) in [("style:num-prefix", testa), ("style:num-suffix", coda)] {
        if !affisso.is_empty() {
            attrs.push((name.into(), affisso.into()));
        }
    }
    attrs.push(("style:num-format".into(), formato.into()));
    if livello.start != 1 {
        attrs.push(("text:start-value".into(), livello.start.to_string()));
    }
    if mostrati > 1 {
        attrs.push(("text:display-levels".into(), mostrati.to_string()));
    }
    let xml = format!(
        "{}{posto}</text:list-level-style-number>",
        xml::open_tag("text:list-level-style-number", &attrs, false)
    );
    let specie = match livello.format {
        NumFormat::None => LevelKind::Unnumbered,
        _ => LevelKind::Number,
    };
    (xml, specie)
}
