//! La mappa fra gli elementi della scena di Fub e gli oggetti del motore.
//!
//! L'import dà a ogni oggetto il nome dell'elemento da cui viene, il suo id:
//! quello del file o quello sintetico della copia (`fubtmp-<n>`). Un elemento
//! è mappato quando nel documento del motore c'è esattamente un oggetto con
//! il suo nome; nessuno (il motore non ne fa un oggetto) o più d'uno (un
//! `<use>` che lo ripete) lo lasciano fuori. Gli elementi senza id del file
//! restano indicati dal loro percorso e dal tag: la differenza dà loro un id
//! con `ident` quando un gesto li tocca.
//!
//! I livelli del motore che non vengono da un elemento (quello che l'import
//! crea quando la radice non ha solo livelli) stanno per la radice, `#root`.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

use fub_abi::DrawingRefusal;
use fub_scene::{Item, Role};
use vectorcraft_doc::{Document, Node, NodeId, NodeKind};
use vectorcraft_geom::Affine;

use crate::apertura::{attributi, valore};
use crate::effetti_dei_livelli::EffettiDeiLivelli;
use crate::espansa::Tratto;
use crate::resto::{DelFile, Resto};
use crate::trasformazioni_css::DalFoglio;

/// La lunghezza massima del nome di un livello di Fub, in caratteri
/// (`fub:layer`, `docs/reference/scene-format.md` §3).
pub const MAX_NOME_LIVELLO: usize = 80;

/// Il nome di serie di un livello nuovo, seguito dal suo numero: un documento
/// nuovo ha «Livello 1» (formato della scena, §3).
pub const NOME_DI_SERIE: &str = "Livello";
/// [`NOME_DI_SERIE`] per chi usa Fub in inglese.
const NOME_DI_SERIE_INGLESE: &str = "Layer";

/// Perché `nome` non può essere il nome di un livello di Fub, o `None` se
/// può: vuoto (o di soli spazi), più lungo di [`MAX_NOME_LIVELLO`] caratteri,
/// o con un carattere che l'attributo non tiene com'è (un carattere di
/// controllo, che XML rifiuta o che la lettura di un attributo cambia in uno
/// spazio, e i non caratteri U+FFFE e U+FFFF).
pub fn nome_di_livello_sbagliato(nome: &str) -> Option<&'static str> {
    if nome.trim().is_empty() {
        return Some("Il nome del livello è vuoto: scrivi almeno un carattere.");
    }
    if nome.chars().count() > MAX_NOME_LIVELLO {
        return Some("Il nome del livello è troppo lungo: al massimo 80 caratteri.");
    }
    if nome
        .chars()
        .any(|c| c.is_control() || matches!(c, '\u{FFFE}' | '\u{FFFF}'))
    {
        return Some(
            "Il nome del livello ha un carattere che il file non tiene: togli a capo, tabulazioni e caratteri di controllo.",
        );
    }
    None
}

/// Un elemento di Fub che il motore potrebbe modificare.
#[derive(Clone, Debug)]
pub struct Elemento {
    /// Il percorso nella scena (indici dei figli elemento dalla radice).
    pub percorso: Vec<usize>,
    pub tag: &'static str,
    pub ruolo: Role,
    /// L'id nel file, se c'è.
    pub id: Option<String>,
    /// Il nome nel motore: l'id del file o quello sintetico.
    pub nome: String,
    /// Il nome di un livello di Fub (`fub:layer`, formato della scena §3);
    /// `None` per ogni altro elemento.
    pub livello: Option<String>,
    /// L'elemento che lo contiene, fra quelli della mappa; `None` sotto la
    /// radice.
    pub genitore: Option<usize>,
    /// La sua `transform`; `None` se non si legge, o se viene da un CSS.
    pub propria: Option<Affine>,
    /// Dallo spazio del genitore al documento del motore; `None` se una
    /// `transform` di un antenato non si legge.
    pub ctm_genitore: Option<Affine>,
    /// `fub:locked`.
    pub bloccato: bool,
    /// `display="none"`.
    pub nascosto: bool,
    /// `fub:guide="true"`: un tracciato-guida (formato della scena, guide).
    /// Nel motore è un tracciato con `guide` e visibile, qualunque sia il
    /// suo `display`.
    pub guida: bool,
    /// L'oggetto del motore, se l'elemento è mappato.
    pub nodo: Option<NodeId>,
    /// Perché non è mappato, quando si sa prima dell'import.
    pub motivo: Option<&'static str>,
    /// Le righe di un `<text>` e come sono scritte; `None` per gli altri.
    pub testo: Option<InfoTesto>,
    /// L'elemento ha l'attributo `clip-path`: Rilascia lo toglie con un
    /// `set`. Un ritaglio scritto in `style` o dato da un foglio di stile
    /// non si toglie così.
    pub clip_path: bool,
    /// L'id del `clipPath` che l'attributo `clip-path` nomina
    /// (`url(#id)`), se lo nomina così.
    pub ritaglio: Option<String>,
    /// `fub:role="private"`: una risorsa di FubDraw, che se ne va con
    /// l'ultimo riferimento.
    pub privato: bool,
    /// La forma del `clipPath` privato di un gruppo di ritaglio, legata al
    /// tracciato che ritaglia del motore ([`Mappa::lega_i_ritagli`]).
    pub ritaglia: bool,
    /// La `fill-rule` in vigore è `evenodd`: scritta sull'elemento o, se
    /// non c'è, ereditata dal genitore.
    pub evenodd: bool,
    /// Se `fill-opacity` e `stroke-opacity` in vigore (scritte sull'elemento
    /// o ereditate) non sono 1: un riempimento o un contorno che nasce
    /// pieno le deve coprire.
    pub velati: [bool; 2],
    /// Gli attributi di pittura ereditabili scritti sull'elemento (per i
    /// contenitori anche i valori, [`Pittura`]).
    pub pittura: Pittura,
    /// Gli attributi di una forma del formato, come sono nel file: la sua
    /// copia li porta con sé. Vuoto per ogni altro elemento.
    pub scritti: Vec<(String, String)>,
    /// Le misure di un rettangolo, un cerchio o un'ellisse, com'è nel file.
    pub misure: Option<Box<crate::forma_letta::Misure>>,
}

/// [`Elemento::scritti`]: di una freccia, un connettore, un poligono, una
/// stella o un tratto della penna il motore ha soltanto i punti.
pub(crate) fn scritti(ruolo: Role, attr: &[crate::apertura::Attributo]) -> Vec<(String, String)> {
    let forma = matches!(
        ruolo,
        Role::Arrow | Role::Connector | Role::Ngon | Role::Star | Role::Stroke
    );
    let di_una_forma = attr.iter().filter(|_| forma);
    di_una_forma
        .map(|a| (a.nome.clone(), a.valore.clone()))
        .collect()
}

/// [`Elemento::velati`] di un elemento con `valori` nel file, dentro un
/// genitore che ha `ereditati`.
pub(crate) fn velati(valori: [Option<&str>; 2], ereditati: [bool; 2]) -> [bool; 2] {
    [0, 1].map(|i| valori[i].map_or(ereditati[i], |v| v.trim().parse() != Ok(1.0)))
}

/// A quale canale appartiene un attributo di pittura ereditabile: una foglia
/// senza riempimento salta quelli del riempimento, e senza contorno quelli del
/// contorno; `fill` e `stroke` stessi non si saltano mai.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CanalePittura {
    Sempre,
    Riempimento,
    Contorno,
}

/// Un attributo di pittura ereditabile di SVG, col valore che vale quando
/// nessuno lo scrive.
#[derive(Clone, Copy, Debug)]
pub(crate) struct AttributoPittura {
    pub nome: &'static str,
    pub predefinito: &'static str,
    pub canale: CanalePittura,
    /// Vero se due scritture con lo stesso valore numerico (`2` e `2.0`)
    /// valgono uguali.
    pub numerico: bool,
}

impl AttributoPittura {
    /// Vero se `a` e `b` dicono lo stesso valore: uguali come testo, o come
    /// numeri quando l'attributo è numerico (`2` e `2.0`).
    pub(crate) fn uguali(&self, a: &str, b: &str) -> bool {
        a == b
            || (self.numerico
                && match (a.parse::<f64>(), b.parse::<f64>()) {
                    (Ok(x), Ok(y)) => x == y,
                    _ => false,
                })
    }

    /// Vero se `ereditato` ha un valore diverso da quello di serie di SVG.
    pub(crate) fn diverso_dal_predefinito(&self, ereditato: Option<&str>) -> bool {
        ereditato.is_some_and(|v| !self.uguali(v, self.predefinito))
    }
}

/// Gli attributi di pittura ereditabili, col loro valore di serie in SVG.
pub(crate) const PITTURE: [AttributoPittura; 11] = [
    AttributoPittura {
        nome: "fill",
        predefinito: "black",
        canale: CanalePittura::Sempre,
        numerico: false,
    },
    AttributoPittura {
        nome: "fill-opacity",
        predefinito: "1",
        canale: CanalePittura::Riempimento,
        numerico: true,
    },
    AttributoPittura {
        nome: "fill-rule",
        predefinito: "nonzero",
        canale: CanalePittura::Riempimento,
        numerico: false,
    },
    AttributoPittura {
        nome: "stroke",
        predefinito: "none",
        canale: CanalePittura::Sempre,
        numerico: false,
    },
    AttributoPittura {
        nome: "stroke-width",
        predefinito: "1",
        canale: CanalePittura::Contorno,
        numerico: true,
    },
    AttributoPittura {
        nome: "stroke-opacity",
        predefinito: "1",
        canale: CanalePittura::Contorno,
        numerico: true,
    },
    AttributoPittura {
        nome: "stroke-linecap",
        predefinito: "butt",
        canale: CanalePittura::Contorno,
        numerico: false,
    },
    AttributoPittura {
        nome: "stroke-linejoin",
        predefinito: "miter",
        canale: CanalePittura::Contorno,
        numerico: false,
    },
    AttributoPittura {
        nome: "stroke-miterlimit",
        predefinito: "4",
        canale: CanalePittura::Contorno,
        numerico: true,
    },
    AttributoPittura {
        nome: "stroke-dasharray",
        predefinito: "none",
        canale: CanalePittura::Contorno,
        numerico: false,
    },
    AttributoPittura {
        nome: "stroke-dashoffset",
        predefinito: "0",
        canale: CanalePittura::Contorno,
        numerico: true,
    },
];

/// Gli attributi di pittura ereditabili di un elemento: per ogni elemento quali
/// scrive da sé, e per i contenitori (`svg`, `g`, `a`) anche i valori senza
/// spazi ai bordi, che passano ai figli.
#[derive(Clone, Debug, Default)]
pub struct Pittura {
    /// Un bit per voce di [`PITTURE`]: acceso se l'elemento scrive l'attributo.
    scritti: u16,
    /// I valori senza spazi ai bordi, solo per `svg`, `g` e `a`: le foglie
    /// possono essere decine di migliaia e i loro valori non si leggono mai.
    valori: Option<Box<[Option<String>; PITTURE.len()]>>,
    /// Vero se un contenitore scrive ciò che un testo dentro eredita e che
    /// non è pittura: il carattere, l'ancora, uno stile.
    carattere: bool,
    /// Non si ereditano, ma li scrive lo stesso tag; `None` se non scrive né
    /// l'opacità né lo `style`.
    pub(crate) trasparenza: Option<Box<crate::trasparenza::Trasparenza>>,
}

/// Gli attributi, oltre a quelli che cominciano per `font`, che cambiano un
/// testo dentro il contenitore che li scrive.
const DEL_CARATTERE: [&str; 10] = [
    "class",
    "direction",
    "dominant-baseline",
    "letter-spacing",
    "style",
    "text-anchor",
    "text-rendering",
    "word-spacing",
    "writing-mode",
    "xml:space",
];

impl Pittura {
    /// Legge gli attributi di pittura dal tag `tag` con gli attributi `attr`.
    pub(crate) fn di(tag: &str, attr: &[crate::apertura::Attributo]) -> Pittura {
        let contenitore = matches!(tag, "svg" | "g" | "a");
        let mut scritti = 0u16;
        let mut valori: Option<Box<[Option<String>; PITTURE.len()]>> = None;
        for (i, voce) in PITTURE.iter().enumerate() {
            if let Some(v) = valore(attr, voce.nome) {
                scritti |= 1u16 << i;
                if contenitore {
                    let lista =
                        valori.get_or_insert_with(|| Box::new(std::array::from_fn(|_| None)));
                    lista[i] = Some(v.trim().to_string());
                }
            }
        }
        let carattere = contenitore
            && attr
                .iter()
                .any(|a| a.nome.starts_with("font") || DEL_CARATTERE.contains(&a.nome.as_str()));
        Pittura {
            scritti,
            valori,
            carattere,
            trasparenza: crate::trasparenza::Trasparenza::di(attr),
        }
    }

    /// [`Pittura::carattere`].
    pub(crate) fn cambia_i_testi(&self) -> bool {
        self.carattere
    }

    /// Vero se l'elemento scrive da sé l'attributo `indice` di [`PITTURE`].
    pub(crate) fn ha(&self, indice: usize) -> bool {
        self.scritti & (1u16 << indice) != 0
    }

    /// Il valore scritto sull'elemento per l'attributo `indice` di [`PITTURE`];
    /// sempre `None` sulle foglie.
    pub(crate) fn valore(&self, indice: usize) -> Option<&str> {
        self.valori
            .as_deref()
            .and_then(|v| v.get(indice)?.as_deref())
    }
}

/// L'id di un riferimento `url(#id)`.
pub(crate) fn id_di_url(v: &str) -> Option<String> {
    let id = v.trim().strip_prefix("url(#")?.strip_suffix(')')?;
    (!id.is_empty()).then(|| id.to_string())
}

/// Ciò che la differenza sa di un `<text>` del file per scriverne le parole
/// e il carattere (K6 T16): le righe come sono scritte e che cosa dicono i
/// `<tspan>` dentro.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct InfoTesto {
    /// Una riga per `<tspan>`, come l'operazione `text` le sostituisce.
    pub righe: Vec<String>,
    /// Un testo di punto: niente `fub:wrap`, niente tracciato, niente
    /// etichetta di un connettore.
    pub di_punto: bool,
    /// Più `<tspan>` che righe: una riga ha pezzi con un aspetto loro.
    pub pezzi: bool,
    /// I nomi degli attributi dei `<tspan>` oltre a `x`, `dy` e `fub:join`:
    /// un attributo del `<text>` non arriva dove una riga ne scrive uno suo.
    pub attributi_delle_righe: std::collections::BTreeSet<String>,
    /// Gli attributi del `<text>`, nell'ordine del file e con le entità
    /// sciolte: un testo che si riscrive intero (in area, con un'altra
    /// interlinea) li tiene.
    pub attributi: Vec<(String, String)>,
    /// Ciò che sta fra il tag di apertura e quello di chiusura, com'è scritto,
    /// se una copia lo può portare con sé ([`dentro_un_testo`]).
    pub dentro: Option<String>,
    /// `fub:wrap` letto: la larghezza di un testo in area.
    pub wrap: Option<f64>,
    /// L'id del tracciato privato che il `textPath` di un testo su tracciato segue (formato del
    /// testo, §5); `None` per gli altri testi e per l'etichetta di un connettore.
    pub tracciato: Option<String>,
    /// Il `fub:join` di ogni `<tspan>`, come è scritto.
    pub unioni: Vec<Option<String>>,
    /// Il `dx` di ogni `<tspan>`: in un testo verticale, quanto la colonna
    /// si sposta da quella prima (formato del testo, §10).
    pub scarti: Vec<Option<f64>>,
}

impl Elemento {
    /// Dal suo spazio al documento del motore.
    pub fn ctm(&self) -> Option<Affine> {
        Some(self.ctm_genitore? * self.propria?)
    }

    /// Il bersaglio di un'operazione: l'id del file.
    pub fn id_del_file(&self) -> Option<&str> {
        self.id.as_deref()
    }
}

/// Il contenuto del `<text>` scritto in `corpo`, se vale anche in un altro
/// posto del disegno: parole, `<tspan>`, titolo e descrizione, senza id e
/// senza prefissi che non siano quello di Fub.
pub(crate) fn dentro_un_testo(corpo: &str) -> Option<String> {
    let (dopo_il_nome, attr) = crate::apertura::attributi(corpo, 0)?;
    let fine = attr.last().map_or(dopo_il_nome, |a| a.a);
    let dentro = corpo[fine..].trim_start().strip_prefix('>')?;
    let dentro = dentro.strip_suffix("</text>")?;
    for (i, _) in dentro.match_indices('<') {
        let tag = dentro[i + 1..].trim_start_matches('/');
        let nome = tag
            .split(|c: char| c.is_ascii_whitespace() || matches!(c, '>' | '/'))
            .next()?;
        if !matches!(nome, "tspan" | "title" | "desc") {
            return None;
        }
        let attr = crate::apertura::attributi(dentro, i)?.1;
        let estraneo = |a: &crate::apertura::Attributo| {
            a.nome == "id" || a.nome.split_once(':').is_some_and(|(p, _)| p != "fub")
        };
        if attr.iter().any(estraneo) {
            return None;
        }
    }
    Some(dentro.to_string())
}

/// Il motivo del `clipPath` privato di una maschera la cui forma è legata
/// ([`Mappa::lega_i_ritagli`]): non è un oggetto del motore, ma non è una
/// perdita, perché un cambio della forma lo riscrive.
pub(crate) const RITAGLIO_LEGATO: &str = "il ritaglio di una maschera, che la maschera riscrive";

/// Un `<title>` o un `<desc>` del file.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Titolo {
    pub tag: &'static str,
    /// Il suo posto fra i figli elemento.
    pub indice: usize,
    /// Com'è scritto.
    pub scritto: String,
    /// Le sue parole, con le entità sciolte.
    pub testo: String,
}

impl Titolo {
    /// Quello scritto `scritto`, senza figli.
    fn di(tag: &'static str, indice: usize, scritto: &str) -> Titolo {
        let dentro = scritto
            .split_once('>')
            .and_then(|(_, r)| r.rsplit_once("</"))
            .map_or("", |(parole, _)| parole);
        let scritto = if scritto.starts_with(&format!("<{tag}")) {
            scritto.to_string()
        } else {
            // Col prefisso di SVG, che altrove può mancare.
            format!("<{tag}>{dentro}</{tag}>")
        };
        Titolo {
            tag,
            indice,
            scritto,
            testo: crate::apertura::sciogli(dentro),
        }
    }
}

/// I `<title>` e i `<desc>` primi figli dell'elemento scritto `elemento`.
fn titoli_in_testa(elemento: &str) -> Vec<Titolo> {
    let mut fuori = Vec::new();
    let letto = crate::apertura::attributi(elemento, 0);
    let dopo_il_tag = letto.and_then(|(nome, attr)| {
        let i = attr.last().map_or(nome, |a| a.a);
        elemento[i..].split_once('>')
    });
    let Some((_, mut resto)) = dopo_il_tag.filter(|(tag, _)| !tag.ends_with('/')) else {
        return fuori;
    };
    'figli: loop {
        resto = resto.trim_start();
        for tag in ["title", "desc"] {
            let suo = resto
                .strip_prefix('<')
                .and_then(|r| r.strip_prefix(tag))
                .is_some_and(|r| r.starts_with(['>', ' ']));
            let fine = format!("</{tag}>");
            if let Some(a) = resto.find(&fine).filter(|_| suo) {
                let (scritto, poi) = resto.split_at(a + fine.len());
                fuori.push(Titolo::di(tag, fuori.len(), scritto));
                resto = poi;
                continue 'figli;
            }
        }
        return fuori;
    }
}

/// Oggetti del motore ↔ elementi di Fub.
#[derive(Clone, Debug, Default)]
pub struct Mappa {
    pub(crate) elementi: Vec<Elemento>,
    pub(crate) per_nodo: HashMap<NodeId, usize>,
    pub(crate) per_id: HashMap<String, usize>,
    radici: HashSet<NodeId>,
    /// Ogni id del file, anche di elementi fuori dalla mappa: gli id nuovi
    /// non devono esserne uguali.
    ids: HashSet<String>,
    /// I `<title>` e i `<desc>` di ogni elemento, per il suo percorso.
    titoli: HashMap<Vec<usize>, Vec<Titolo>>,
    /// Il corpo espanso di ogni oggetto con la ricetta, com'è nel file.
    corpi: HashMap<String, String>,
    /// Quanti figli elemento ha la radice.
    pub(crate) figli_della_radice: usize,
    /// Le ricette del file ([`crate::ricetta`]).
    pub(crate) ricette: crate::ricetta::Ricette,
    /// Gli attributi di pittura scritti sulla radice `<svg>`.
    pittura_radice: Pittura,
    /// I contenitori con dentro qualcosa di estraneo che il motore non disegna.
    pub(crate) estranei: Vec<Vec<usize>>,
    /// Gli oggetti del motore che nel file sono un estraneo con un id (un `<use>` con le sue
    /// misure, una forma con un attributo che la scena non conosce): il suo percorso.
    dagli_estranei: HashMap<NodeId, Vec<usize>>,
    /// Gli elementi estranei dentro un contenitore, per percorso. Un gruppo che si riscrive
    /// intero ne rimette l'id, i titoli e il resto.
    tratti_estranei: BTreeMap<Vec<usize>, Tratto>,
    /// Ciò che il motore non tiene degli elementi della scena, per percorso.
    resti: HashMap<Vec<usize>, Resto>,
    del_file: DelFile,
    /// Ciò che i fogli di stile dicono degli elementi della scena, per percorso.
    dai_fogli: HashMap<Vec<usize>, DalFoglio>,
    /// Chi si ridimensiona solo con la `transform` ([`DelFile::con_la_transform`]), per percorso.
    con_la_transform: HashSet<Vec<usize>>,
    /// La maschera e il filtro dei livelli, com'erano scritti.
    pub(crate) effetti_dei_livelli: EffettiDeiLivelli,
    /// I titoli di ogni estraneo con un id, anche di quelli che il motore ripete: nel motore l'id
    /// è un nome, che la copia porta con sé e che non è una parola di chi disegna.
    titoli_degli_estranei: HashMap<String, Vec<Titolo>>,
    /// La lingua dei nomi che si danno a ciò che nasce (un livello, una tavola, un campione di
    /// serie): la dice [`crate::motore::Disegno::parla`], e un import nuovo la riceve da lì.
    pub(crate) lingua: crate::lingua::Lingua,
}

impl Mappa {
    /// Lega gli elementi agli oggetti di `doc` e segna bloccati, nel motore,
    /// gli oggetti degli elementi bloccati.
    pub(crate) fn nuova(mut elementi: Vec<Elemento>, doc: &mut Document) -> Mappa {
        let mut per_nome: HashMap<&str, Vec<NodeId>> = HashMap::new();
        doc.walk(|n| {
            if let Some(nome) = n.name.as_deref() {
                if !nome.is_empty() {
                    per_nome.entry(nome).or_default().push(n.id);
                }
            }
        });
        let mut per_nodo = HashMap::new();
        let mut per_id = HashMap::new();
        let mut ids = HashSet::new();
        let mut bloccati = Vec::new();
        let mut guide = Vec::new();
        for (i, e) in elementi.iter_mut().enumerate() {
            if let Some(id) = &e.id {
                per_id.insert(id.clone(), i);
                ids.insert(id.clone());
            }
            if e.motivo.is_some() {
                continue;
            }
            match per_nome.get(e.nome.as_str()).map(Vec::as_slice) {
                Some([nodo]) => {
                    e.nodo = Some(*nodo);
                    per_nodo.insert(*nodo, i);
                    // La carta non si sceglie né si sposta: per gli
                    // strumenti del motore è bloccata come un `fub:locked`.
                    if e.bloccato || e.ruolo == Role::Paper {
                        bloccati.push(*nodo);
                    }
                    if e.guida {
                        guide.push(*nodo);
                    }
                }
                Some([_, _, ..]) => {
                    e.motivo =
                        Some("più oggetti del motore con lo stesso nome (un <use> lo ripete)")
                }
                _ => e.motivo = Some("il motore non ne fa un oggetto suo"),
            }
        }
        for nodo in bloccati {
            if let Some(n) = doc.node_mut(nodo) {
                n.locked = true;
            }
        }
        // Un tracciato-guida: nel motore la bandierina del tracciato, e
        // visibile, come in VectorCraft (il `display="none"` è per chi non
        // conosce `fub:guide`). Una forma che il motore non fa tracciato
        // resta com'è.
        for nodo in guide {
            if let Some(n) = doc.node_mut(nodo) {
                if let NodeKind::Path { guide, .. } = &mut n.kind {
                    *guide = true;
                    n.visible = true;
                }
            }
        }
        let radici = doc
            .layers
            .iter()
            .map(|l| l.id)
            .filter(|id| !per_nodo.contains_key(id))
            .collect();
        Mappa {
            elementi,
            per_nodo,
            per_id,
            radici,
            ids,
            titoli: HashMap::new(),
            corpi: HashMap::new(),
            figli_della_radice: 0,
            ricette: Default::default(),
            pittura_radice: Pittura::default(),
            estranei: Vec::new(),
            dagli_estranei: HashMap::new(),
            tratti_estranei: BTreeMap::new(),
            resti: HashMap::new(),
            del_file: DelFile::default(),
            dai_fogli: HashMap::new(),
            con_la_transform: HashSet::new(),
            effetti_dei_livelli: EffettiDeiLivelli::default(),
            titoli_degli_estranei: HashMap::new(),
            lingua: Default::default(),
        }
    }

    /// Ciò che del file serve a rimettere un oggetto riscritto al suo posto e
    /// non è un oggetto: i titoli, i figli della radice, i contenitori con
    /// estranei che il motore non disegna, i testi estranei bloccati.
    pub(crate) fn leggi_il_resto(&mut self, testo: &str, items: &[Item], doc: &mut Document) {
        let mut coperti: Vec<&[usize]> = Vec::new();
        let mut commenti: Vec<(&[usize], usize, String)> = Vec::new();
        for item in items {
            let figli = match item {
                Item::Root(r) => {
                    if let Some((_, attr)) = attributi(testo, r.span.bytes[0]) {
                        self.pittura_radice = Pittura::di("svg", &attr);
                    }
                    self.del_file = DelFile::di(testo, r.span.bytes[0]);
                    0
                }
                Item::Element(e) => {
                    let [da, a] = e.span.bytes;
                    let scritto = testo.get(da..a).unwrap_or("");
                    if let Some(id) = e.id.as_ref().filter(|id| self.ricette.applicata(id)) {
                        self.corpi.insert(id.clone(), scritto.to_string());
                        coperti.push(e.path.as_slice());
                    }
                    if self.del_file.con_la_transform(scritto) {
                        self.con_la_transform.insert(e.path.clone());
                    }
                    let fogli = &self.del_file.trasformati;
                    if !fogli.vuoti() {
                        let (_, attr) = attributi(testo, da).unwrap_or_default();
                        let dice = fogli.sull_elemento(e.tag, &attr);
                        self.dai_fogli.insert(e.path.clone(), dice);
                    }
                    let resto = self.del_file.sicuro(&Resto::dell_elemento(scritto));
                    if resto != Resto::default() {
                        self.resti.insert(e.path.clone(), resto);
                    }
                    if let Role::Title | Role::Desc = e.role {
                        if let Some((k, sopra)) = e.path.split_last() {
                            let suoi = self.titoli.entry(sopra.to_vec()).or_default();
                            suoi.push(Titolo::di(e.tag, *k, scritto));
                        }
                    } else if e.title.is_some() || scritto.contains("<desc") {
                        // Quelli di una forma o di un testo la scena non li
                        // elenca.
                        if !matches!(e.tag, "svg" | "g" | "a" | "defs") {
                            self.titoli.insert(e.path.clone(), titoli_in_testa(scritto));
                        }
                    }
                    e.path.first().map_or(0, |k| k + 1)
                }
                Item::Foreign(f) => match f.parent_path.as_deref() {
                    Some([]) => f.elements[1],
                    Some(p) => {
                        // Un blocco dentro un elemento con ricetta applicata fa parte
                        // del suo corpo espanso, che il motore ricostruisce dalla ricetta.
                        if !coperti.iter().any(|c| p.starts_with(c)) {
                            let [da, a] = f.span.bytes;
                            let blocco = testo.get(da..a).unwrap_or("");
                            if non_disegnato(blocco) {
                                self.estranei.push(p.to_vec());
                            }
                            let letto = crate::espansa::tratti_e_commenti(blocco);
                            let (tratti, dopo) = letto.unwrap_or_default();
                            for mut t in tratti {
                                let mut percorso = p.to_vec();
                                percorso.extend(&t.percorso);
                                percorso[p.len()] += f.elements[0];
                                let fogli = &self.del_file.trasformati;
                                let dice = fogli.su(&t.tag, t.id.as_deref(), t.classi());
                                t.propria.0 = match (dice.matrice, t.propria) {
                                    (Some(m), (_, false)) => m,
                                    // Lo `style` e un foglio: quale vince non si sa.
                                    (Some(_), _) => None,
                                    (None, (m, _)) => m,
                                };
                                t.resto = self.del_file.sicuro(&t.resto);
                                self.tratti_estranei.insert(percorso, t);
                            }
                            if !dopo.is_empty() {
                                commenti.push((p, f.elements[1], dopo));
                            }
                        }
                        0
                    }
                    None => 0,
                },
            };
            self.figli_della_radice = self.figli_della_radice.max(figli);
        }
        self.effetti_dei_livelli = EffettiDeiLivelli::leggi(testo, items, &coperti);
        self.testi_bloccati(testo, items, doc);
        self.lega_i_commenti(commenti, items);
        let mut con_id = HashMap::new();
        for (percorso, t) in &self.tratti_estranei {
            let Some(id) = &t.id else { continue };
            let titoli = titoli_in_testa(&format!("<g>{}</g>", t.titoli));
            self.titoli_degli_estranei.insert(id.clone(), titoli);
            con_id.insert(id.clone(), percorso.clone());
        }
        self.lega_gli_estranei(con_id, doc);
    }

    /// Dà ogni commento (il contenitore, l'elemento che lo segue, com'è scritto) all'elemento
    /// che lo segue, saltati i titoli; senza, al contenitore, in fondo.
    fn lega_i_commenti(&mut self, commenti: Vec<(&[usize], usize, String)>, items: &[Item]) {
        if commenti.is_empty() {
            return;
        }
        let elementi = items.iter().filter_map(|i| match i {
            Item::Element(e) => {
                let titolo = matches!(e.role, Role::Title | Role::Desc);
                Some((e.path.as_slice(), titolo))
            }
            _ => None,
        });
        let elementi: HashMap<&[usize], bool> = elementi.collect();
        for (sopra, k, scritto) in commenti {
            let mut percorso = sopra.to_vec();
            percorso.push(k);
            while elementi.get(percorso.as_slice()) == Some(&true) {
                percorso[sopra.len()] += 1;
            }
            if let Some(t) = self.tratti_estranei.get_mut(&percorso) {
                t.resto.prima.insert_str(0, &scritto);
            } else if elementi.contains_key(percorso.as_slice()) {
                self.resti.entry(percorso).or_default().prima += &scritto;
            } else {
                self.resti.entry(sopra.to_vec()).or_default().coda += &scritto;
            }
        }
    }

    /// Ciò che il motore non tiene dell'elemento `percorso`, che la scena legge.
    pub(crate) fn resto(&self, percorso: &[usize]) -> Resto {
        self.resti.get(percorso).cloned().unwrap_or_default()
    }

    /// I titoli e il resto del pezzo `percorso` di un corpo, che la scena non legge.
    pub(crate) fn tieni_del_pezzo(&mut self, percorso: &[usize], titoli: &str, resto: &Resto) {
        let titoli = titoli_in_testa(&format!("<g>{titoli}</g>"));
        self.titoli.insert(percorso.to_vec(), titoli);
        let resto = self.del_file.sicuro(resto);
        self.resti.insert(percorso.to_vec(), resto);
    }

    /// `resto`, letto da un corpo del file, senza ciò che non si può rimettere.
    pub(crate) fn resto_sicuro(&self, resto: &Resto) -> Resto {
        self.del_file.sicuro(resto)
    }

    /// L'elemento estraneo `percorso`.
    pub(crate) fn estraneo(&self, percorso: &[usize]) -> Option<&Tratto> {
        self.tratti_estranei.get(percorso)
    }

    /// Ciò che i fogli di stile del file dicono di `e`.
    pub(crate) fn dai_fogli(&self, e: &Elemento) -> DalFoglio {
        self.dai_fogli.get(&e.percorso).copied().unwrap_or_default()
    }

    /// Vero se con la sua geometria cambiata `e` non sarebbe più lui.
    pub(crate) fn solo_con_la_transform(&self, e: &Elemento) -> bool {
        self.con_la_transform.contains(&e.percorso)
    }

    /// Vero se un foglio muoverebbe un elemento che `ops` aggiungono.
    pub(crate) fn un_foglio_muove(&self, ops: &[serde_json::Value]) -> bool {
        self.del_file.trasformati.prende(ops)
    }

    /// La `transform` di un elemento `tag`; `None` se non si legge o se a muoverlo è un CSS.
    pub(crate) fn propria(&self, tag: &str, a: &[crate::apertura::Attributo]) -> Option<Affine> {
        self.del_file.trasformati.propria(tag, a)
    }

    /// La `transform` con cui `e` si dipinge, anche da un foglio; `None` se non si legge.
    fn dipinta(&self, e: &Elemento) -> Option<Affine> {
        self.dai_fogli(e).matrice.unwrap_or(e.propria)
    }

    /// Dallo spazio in cui `e` si dipinge al documento del motore: [`Elemento::ctm`], anche dove
    /// la `transform` viene da un foglio.
    pub(crate) fn spazio(&self, e: &Elemento) -> Option<Affine> {
        let (sopra, propria) = self.spazi(e);
        Some(sopra? * propria?)
    }

    /// Lo spazio del genitore di `e` e la sua `transform`, come si dipingono ([`Mappa::spazio`]).
    pub(crate) fn spazi(&self, e: &Elemento) -> (Option<Affine>, Option<Affine>) {
        let sopra = match e.genitore {
            Some(k) => self.spazio(&self.elementi[k]),
            None => e.ctm_genitore,
        };
        (sopra, self.dipinta(e))
    }

    /// Le `transform` degli elementi senza un oggetto che stanno in `percorso`, o lo contengono
    /// senza che la scena li legga, e di ciò che lì un `<use>` ripete. Il corpo di una ricetta non
    /// conta: lo ridice lei.
    pub(crate) fn non_letti_attorno(&self, percorso: &[usize]) -> Vec<Option<Affine>> {
        let estranei = self.tratti_estranei.iter();
        let attorno = estranei.filter(|(p, _)| p.starts_with(percorso) || percorso.starts_with(p));
        let mut fuori = Vec::new();
        let mut ripetuti = Vec::new();
        for (_, t) in attorno {
            fuori.push(t.propria.0);
            ripetuti.extend(t.usa.as_deref());
        }
        // Ciò che si ripete può ripetere altro, e uno solo basta guardarlo una volta.
        let mut visti = HashSet::new();
        while let Some(id) = ripetuti.pop() {
            if !visti.insert(id) {
                continue;
            }
            let letto = self
                .dell_id(id)
                .map(|i| self.elementi[i].percorso.as_slice());
            let ripetuto = letto.or_else(|| {
                let mut tutti = self.tratti_estranei.iter();
                let (p, _) = tutti.find(|(_, t)| t.id.as_deref() == Some(id))?;
                Some(p.as_slice())
            });
            let Some(ripetuto) = ripetuto else { continue };
            let letti = self.elementi.iter();
            let letti = letti.filter(|e| e.percorso.starts_with(ripetuto));
            fuori.extend(letti.map(|e| self.dipinta(e)));
            let estranei = self.tratti_estranei.iter();
            for (_, t) in estranei.filter(|(p, _)| p.starts_with(ripetuto)) {
                fuori.push(t.propria.0);
                ripetuti.extend(t.usa.as_deref());
            }
        }
        let senza_oggetto = self.elementi.iter().filter(|e| {
            e.nodo.is_none()
                && e.motivo != Some(crate::ricetta::COPERTO)
                && (e.percorso.starts_with(percorso) || percorso.starts_with(&e.percorso))
        });
        fuori.extend(senza_oggetto.map(|e| self.dipinta(e)));
        fuori
    }

    /// I percorsi degli estranei che sono figli dell'elemento `sopra`, nell'ordine del file.
    pub(crate) fn estranei_in<'a>(
        &'a self,
        sopra: &'a [usize],
    ) -> impl Iterator<Item = &'a [usize]> + 'a {
        self.tratti_estranei
            .range(sopra.to_vec()..)
            .map(|(p, _)| p.as_slice())
            .take_while(move |p| p.starts_with(sopra))
            .filter(move |p| p.len() == sopra.len() + 1)
    }

    /// Trova nel motore gli oggetti degli estranei `con_id` (l'id e il percorso). Un nome che più
    /// oggetti hanno (un `<use>` ripete ciò che mostra) non dice quale è l'originale.
    fn lega_gli_estranei(&mut self, mut con_id: HashMap<String, Vec<usize>>, doc: &Document) {
        if con_id.is_empty() {
            return;
        }
        let mut trovati: HashMap<&str, Vec<NodeId>> = HashMap::new();
        doc.walk(|n| {
            let nome = n.name.as_deref().filter(|nome| con_id.contains_key(*nome));
            if let Some(nome) = nome {
                trovati.entry(nome).or_default().push(n.id);
            }
        });
        let soli: Vec<(NodeId, String)> = trovati
            .into_iter()
            .filter_map(|(nome, nodi)| match nodi[..] {
                [nodo] if !self.per_nodo.contains_key(&nodo) => Some((nodo, nome.to_string())),
                _ => None,
            })
            .collect();
        for (nodo, id) in soli {
            if let Some(percorso) = con_id.remove(&id) {
                self.dagli_estranei.insert(nodo, percorso);
            }
        }
    }

    /// Il percorso di `nodo` nel file, se lì è un estraneo con un id.
    pub(crate) fn dall_estraneo(&self, nodo: NodeId) -> Option<&[usize]> {
        self.dagli_estranei.get(&nodo).map(Vec::as_slice)
    }

    /// I percorsi degli elementi di cui si sa l'oggetto del motore.
    pub(crate) fn percorsi_legati(&self) -> impl Iterator<Item = &[usize]> {
        let elementi = self.elementi.iter().filter(|e| e.nodo.is_some());
        let estranei = self.dagli_estranei.values();
        elementi
            .map(|e| e.percorso.as_slice())
            .chain(estranei.map(Vec::as_slice))
    }

    /// I titoli dell'estraneo che il motore chiama `nome`, o di cui `nome` è una copia; `None` se
    /// nessun estraneo ha quell'id.
    pub(crate) fn titoli_dell_estraneo(&self, nome: &str) -> Option<&[Titolo]> {
        [Some(nome), nome.strip_suffix(" copy")]
            .into_iter()
            .flatten()
            .find_map(|id| self.titoli_degli_estranei.get(id))
            .map(Vec::as_slice)
    }

    /// Il corpo dell'elemento `id`, se ha una ricetta applicata.
    pub(crate) fn corpo(&self, id: &str) -> Option<&str> {
        self.corpi.get(id).map(String::as_str)
    }

    /// I titoli dell'elemento `percorso`.
    pub(crate) fn titoli(&self, percorso: &[usize]) -> &[Titolo] {
        self.titoli.get(percorso).map_or(&[], Vec::as_slice)
    }

    /// Blocca nel motore i testi con un id che il file dice bloccati ma che per Fub sono estranei
    /// (un `<text>` senza `<tspan>`): fuori dalla mappa nessun altro li blocca, e un gruppo
    /// riscritto con la sua ricetta perderebbe il blocco.
    fn testi_bloccati(&self, testo: &str, items: &[Item], doc: &mut Document) {
        let mut nomi = HashSet::new();
        for item in items {
            let Item::Foreign(f) = item else { continue };
            let [da, a] = f.span.bytes;
            for (i, _) in testo.get(da..a).unwrap_or("").match_indices("<text") {
                let attr = attributi(testo, da + i).map_or_else(Vec::new, |(_, a)| a);
                if valore(&attr, "fub:locked") == Some("true") {
                    nomi.extend(valore(&attr, "id").map(str::to_string));
                }
            }
        }
        if nomi.is_empty() {
            return;
        }
        let mut trovati = Vec::new();
        doc.walk(|n| {
            if matches!(n.kind, NodeKind::Text(_))
                && !self.per_nodo.contains_key(&n.id)
                && n.name.as_ref().is_some_and(|nome| nomi.contains(nome))
            {
                trovati.push(n.id);
            }
        });
        for nodo in trovati {
            if let Some(n) = doc.node_mut(nodo) {
                n.locked = true;
            }
        }
    }

    /// Il valore dell'attributo `indice` di [`PITTURE`] che il file dà a chi sta
    /// dentro l'elemento `dentro` (`None`: sotto la radice) e non lo scrive da sé;
    /// alla cima vale ciò che è scritto sulla radice `<svg>`. `None` dove nessuno lo scrive.
    pub(crate) fn pittura_dentro(&self, dentro: Option<usize>, indice: usize) -> Option<&str> {
        let mut corrente = dentro.and_then(|i| self.elementi.get(i));
        while let Some(e) = corrente {
            if let Some(v) = e.pittura.valore(indice) {
                return Some(v);
            }
            corrente = e.genitore.and_then(|g| self.elementi.get(g));
        }
        self.pittura_radice.valore(indice)
    }

    /// Lega le facce e i bordi di ogni gruppo della Pittura dinamica agli
    /// elementi figli del suo elemento, per posizione: il file li scrive come
    /// il motore li tiene, senza il gruppo nascosto delle sorgenti, e il
    /// figlio `k` del file (contando anche gli estranei) è il pezzo `k`. Così
    /// la Selezione pittura li sceglie con l'id del file, e i comandi (il
    /// colore, Elimina) li trovano come ogni altro oggetto. Gli elementi
    /// restano [`crate::ricetta::COPERTO`]: la ricetta del gruppo li riscrive,
    /// e non sono perdite. Un bordo che la scena tiene estraneo non è un
    /// elemento e resta senza legame.
    /// Se un figlio sta oltre i pezzi del motore (un file cambiato a mano)
    /// non se ne lega nessuno, e il gruppo si sceglie intero.
    pub(crate) fn lega_le_facce(&mut self, doc: &Document) {
        use vectorcraft_tools::builder::{is_live_paint, SOURCES_NAME};
        let gruppi: Vec<(usize, NodeId)> = self.per_nodo.iter().map(|(n, i)| (*i, *n)).collect();
        for (i, nodo) in gruppi {
            let Some(n) = doc.node(nodo).filter(|n| is_live_paint(n)) else {
                continue;
            };
            let pezzi: Vec<NodeId> = n
                .children()
                .into_iter()
                .flatten()
                .filter(|c| c.name.as_deref() != Some(SOURCES_NAME))
                .map(|c| c.id)
                .collect();
            let figli: Vec<(usize, usize)> = (0..self.elementi.len())
                .filter(|j| self.elementi[*j].genitore == Some(i))
                .filter_map(|j| {
                    // Un titolo non è un pezzo.
                    let (k, sopra) = self.elementi[j].percorso.split_last()?;
                    let prima = self.titoli(sopra).iter().filter(|t| t.indice < *k);
                    Some((j, k - prima.count()))
                })
                .collect();
            if figli.iter().any(|(_, k)| *k >= pezzi.len()) {
                continue;
            }
            for (j, k) in figli {
                self.elementi[j].nodo = Some(pezzi[k]);
                self.per_nodo.insert(pezzi[k], j);
            }
        }
    }

    /// Lega la forma del `clipPath` privato di ogni gruppo di ritaglio al
    /// tracciato che ritaglia del motore (il primo figlio del gruppo), come
    /// [`Mappa::lega_le_facce`]: così «Modifica maschera» la sceglie con
    /// l'id del file, e un cambio della forma si scrive sul posto. Vale
    /// solo per un `clipPath` privato, nominato da un gruppo solo, con una
    /// forma sola che ha un id (formato della scena, risorse). La forma
    /// sta nello spazio del gruppo (`userSpaceOnUse`): il suo genitore,
    /// per le matrici, è il gruppo.
    pub(crate) fn lega_i_ritagli(&mut self, doc: &Document) {
        let mut usi: HashMap<&str, usize> = HashMap::new();
        for e in &self.elementi {
            if let Some(r) = e.ritaglio.as_deref() {
                *usi.entry(r).or_default() += 1;
            }
        }
        let mut legami = Vec::new();
        for (i, e) in self.elementi.iter().enumerate() {
            let (Some(r), Some(nodo)) = (e.ritaglio.as_deref(), e.nodo) else {
                continue;
            };
            if usi.get(r) != Some(&1) {
                continue;
            }
            let Some(c) = doc
                .node(nodo)
                .filter(|n| n.clips())
                .and_then(|n| n.children())
                .and_then(|f| f.first())
            else {
                continue;
            };
            if self.per_nodo.contains_key(&c.id) {
                continue;
            }
            let Some(&k) = self.per_id.get(r) else {
                continue;
            };
            let risorsa = &self.elementi[k];
            if risorsa.tag != "clipPath" || !risorsa.privato {
                continue;
            }
            let figli: Vec<usize> = (0..self.elementi.len())
                .filter(|j| self.elementi[*j].genitore == Some(k))
                .collect();
            let [j] = figli[..] else { continue };
            if self.elementi[j].id.is_none() || self.elementi[j].nodo.is_some() {
                continue;
            }
            // La forma sta nello spazio del `clipPath`, che può avere una sua transform.
            let ctm = e.ctm().zip(risorsa.propria).map(|(g, r)| g * r);
            legami.push((i, j, k, c.id, ctm));
        }
        for (i, j, k, nodo, ctm) in legami {
            // Il `clipPath` non è una perdita: la maschera lo riscrive.
            self.elementi[k].motivo = Some(RITAGLIO_LEGATO);
            let f = &mut self.elementi[j];
            f.nodo = Some(nodo);
            f.motivo = None;
            f.genitore = Some(i);
            f.ctm_genitore = ctm;
            f.ritaglia = true;
            self.per_nodo.insert(nodo, j);
        }
    }

    /// Ogni elemento candidato, mappato o no.
    pub fn elementi(&self) -> &[Elemento] {
        &self.elementi
    }

    /// L'elemento `i`.
    pub fn elemento(&self, i: usize) -> Option<&Elemento> {
        self.elementi.get(i)
    }

    /// L'elemento `i` e i suoi antenati, da dentro a fuori.
    pub fn risali(&self, i: usize) -> impl Iterator<Item = &Elemento> {
        std::iter::successors(self.elementi.get(i), |e| {
            e.genitore.and_then(|g| self.elementi.get(g))
        })
    }

    /// Vero se l'elemento `i` è bloccato, da sé o per un antenato. È la sola regola del blocco:
    /// ogni comando e ogni gesto passano da qui, e `Elemento::bloccato` da solo dice soltanto
    /// che cosa c'è scritto sull'elemento.
    pub fn bloccato(&self, i: usize) -> bool {
        self.risali(i).any(|e| e.bloccato)
    }

    /// Vero se l'elemento `i` è nascosto, da sé o per un antenato (come [`Mappa::bloccato`]).
    pub fn nascosto(&self, i: usize) -> bool {
        self.risali(i).any(|e| e.nascosto)
    }

    /// Il livello che riceve un oggetto nuovo: quello `scelto` (l'id nel file), o senza scelta il
    /// più alto che non è né nascosto né bloccato, contando gli antenati. `None` senza livelli: la
    /// radice. Un livello scelto che non c'è più è `locked` (non c'è dove disegnare), uno nascosto
    /// `hidden`, uno bloccato `locked`, e così un disegno senza un livello libero.
    pub fn livello_dove_disegnare(
        &self,
        scelto: Option<&str>,
    ) -> Result<Option<&Elemento>, DrawingRefusal> {
        let mut livelli: Vec<usize> = (0..self.elementi.len())
            .filter(|i| self.elementi[*i].ruolo == Role::Layer)
            .collect();
        let i = match scelto {
            Some(id) => {
                let i = livelli
                    .into_iter()
                    .find(|i| self.elementi[*i].id.as_deref() == Some(id))
                    .ok_or(DrawingRefusal::Locked)?;
                if self.nascosto(i) {
                    return Err(DrawingRefusal::Hidden);
                }
                if self.bloccato(i) {
                    return Err(DrawingRefusal::Locked);
                }
                i
            }
            None if livelli.is_empty() => return Ok(None),
            None => {
                livelli.sort_by(|a, b| self.elementi[*a].percorso.cmp(&self.elementi[*b].percorso));
                livelli
                    .into_iter()
                    .rev()
                    .find(|i| !self.nascosto(*i) && !self.bloccato(*i))
                    .ok_or(DrawingRefusal::Locked)?
            }
        };
        Ok(self.elementi.get(i))
    }

    /// Quanti elementi sono mappati: quelli che il motore ha, più la carta che Fub tiene fuori dal
    /// motore apposta ([`crate::apertura::CARTA_FUORI`]), che non è una perdita.
    pub fn mappati(&self) -> usize {
        self.per_nodo.len() + self.carte_fuori()
    }

    /// Quanti elementi non lo sono.
    pub fn non_mappati(&self) -> usize {
        self.elementi.len() - self.mappati()
    }

    fn carte_fuori(&self) -> usize {
        self.elementi
            .iter()
            .filter(|e| e.motivo == Some(crate::apertura::CARTA_FUORI))
            .count()
    }

    /// L'indice dell'elemento da cui viene l'oggetto `nodo`.
    pub fn del_nodo(&self, nodo: NodeId) -> Option<usize> {
        self.per_nodo.get(&nodo).copied()
    }

    /// L'indice dell'elemento con l'id del file `id`.
    pub fn dell_id(&self, id: &str) -> Option<usize> {
        self.per_id.get(id).copied()
    }

    /// Vero se `nodo` è un livello del motore che sta per la radice.
    pub fn e_radice(&self, nodo: NodeId) -> bool {
        self.radici.contains(&nodo)
    }

    /// L'id della carta del file (il `rect` della radice con
    /// `fub:role="paper"`), se c'è: dentro il motore o fuori.
    pub fn carta(&self) -> Option<&str> {
        self.elementi
            .iter()
            .find(|e| e.ruolo == Role::Paper && e.genitore.is_none())
            .and_then(Elemento::id_del_file)
    }

    /// Le ricette del file.
    pub fn ricette(&self) -> &crate::ricetta::Ricette {
        &self.ricette
    }

    /// Il nome di un livello nuovo: «Livello N», o «Layer N» in inglese, col primo N, dal numero dei
    /// livelli di Fub più uno, che nessun livello porta già (come
    /// `freshLayerName` del client).
    pub fn nome_libero(&self) -> String {
        let livelli: Vec<&str> = self
            .elementi
            .iter()
            .filter_map(|e| e.livello.as_deref())
            .collect();
        let mut n = livelli.len() + 1;
        let presi: HashSet<&str> = livelli.into_iter().collect();
        let serie = match self.lingua {
            crate::lingua::Lingua::It => NOME_DI_SERIE,
            crate::lingua::Lingua::En => NOME_DI_SERIE_INGLESE,
        };
        loop {
            let nome = format!("{serie} {n}");
            if !presi.contains(nome.as_str()) {
                return nome;
            }
            n += 1;
        }
    }

    /// Vero se `id` è già un id del file.
    pub fn id_preso(&self, id: &str) -> bool {
        self.ids.contains(id)
    }
}

/// Dove sta ogni oggetto di un documento del motore: il genitore (`None` per
/// un livello in cima) e la posizione fra i fratelli.
pub(crate) struct Posti<'a> {
    pub nodi: HashMap<NodeId, Posto<'a>>,
}

/// Il posto di un oggetto.
pub(crate) struct Posto<'a> {
    pub nodo: &'a Arc<Node>,
    pub genitore: Option<NodeId>,
    pub indice: usize,
}

impl<'a> Posti<'a> {
    /// I posti di ogni oggetto di `doc`.
    pub fn di(doc: &'a Document) -> Posti<'a> {
        fn giu<'a>(
            n: &'a Arc<Node>,
            genitore: Option<NodeId>,
            indice: usize,
            nodi: &mut HashMap<NodeId, Posto<'a>>,
        ) {
            nodi.insert(
                n.id,
                Posto {
                    nodo: n,
                    genitore,
                    indice,
                },
            );
            if let Some(figli) = n.children() {
                for (i, c) in figli.iter().enumerate() {
                    giu(c, Some(n.id), i, nodi);
                }
            }
        }
        let mut nodi = HashMap::new();
        for (i, l) in doc.layers.iter().enumerate() {
            giu(l, None, i, &mut nodi);
        }
        Posti { nodi }
    }
}

/// I tag SVG che il motore disegna e riscrive senza perdere niente, anche
/// quando la scena li tiene estranei. Un `<use>` di un altro programma diventa
/// le forme che mostra, con lo stesso aspetto.
const DISEGNATI: [&str; 16] = [
    "text", "tspan", "textPath", "g", "path", "rect", "circle", "ellipse", "line", "polyline",
    "polygon", "image", "use", "svg", "title", "desc",
];

/// Il valore fra virgolette dell'attributo di nome esatto `nome` nel tag
/// d'apertura `tag`, fuori dalle virgolette degli altri attributi (`Some("")`
/// se dopo `=` non segue un valore fra virgolette).
fn attributo<'a>(tag: &'a str, nome: &str) -> Option<&'a str> {
    let b = tag.as_bytes();
    let mut i = 0;
    let mut virgolette = None;
    let mut candidato: Option<(usize, usize)> = None;
    let mut dopo_spazio = false;
    while let Some(&c) = b.get(i) {
        match (virgolette, c) {
            (None, b'"' | b'\'') => {
                virgolette = Some(c);
                candidato = None;
                dopo_spazio = false;
            }
            (Some(v), c) if c == v => virgolette = None,
            (Some(_), _) => {}
            (None, c) if c.is_ascii_whitespace() => {
                dopo_spazio = true;
            }
            (None, b'=') => {
                if let Some((da, a)) = candidato.take() {
                    if tag.get(da..a) == Some(nome) {
                        let mut j = i + 1;
                        while b.get(j).is_some_and(u8::is_ascii_whitespace) {
                            j += 1;
                        }
                        let Some(&q @ (b'"' | b'\'')) = b.get(j) else {
                            return Some("");
                        };
                        let inizio = j + 1;
                        let mut k = inizio;
                        while let Some(&d) = b.get(k) {
                            if d == q {
                                return Some(tag.get(inizio..k).unwrap_or(""));
                            }
                            k += 1;
                        }
                        return Some("");
                    }
                }
                dopo_spazio = false;
            }
            (None, b'/' | b'>') => {
                candidato = None;
                dopo_spazio = false;
            }
            (None, _) => {
                if dopo_spazio {
                    candidato = Some((i, i + 1));
                    dopo_spazio = false;
                } else if let Some((_, a)) = &mut candidato {
                    *a = i + 1;
                }
            }
        }
        i += 1;
    }
    None
}

/// Vero se `blocco` contiene un tag d'apertura che il motore non riscrive
/// senza perdite (un tag fuori da [`DISEGNATI`], l'attributo `filter`, o
/// `filter` dichiarato in `style`).
fn non_disegnato(blocco: &str) -> bool {
    let b = blocco.as_bytes();
    let mut i = 0;
    while i < b.len() {
        let Some(rel) = blocco.get(i..).and_then(|s| s.find('<')) else {
            return false;
        };
        i += rel;
        let resto = blocco.get(i..).unwrap_or("");
        if let Some(dopo) = resto.strip_prefix("<!--") {
            let Some(fine) = dopo.find("-->") else {
                return false;
            };
            i += "<!--".len() + fine + "-->".len();
            continue;
        }
        if let Some(dopo) = resto.strip_prefix("<![CDATA[") {
            let Some(fine) = dopo.find("]]>") else {
                return false;
            };
            i += "<![CDATA[".len() + fine + "]]>".len();
            continue;
        }
        if let Some(dopo) = resto.strip_prefix("<?") {
            let Some(fine) = dopo.find("?>") else {
                return false;
            };
            i += "<?".len() + fine + "?>".len();
            continue;
        }
        if resto.starts_with("</") {
            let Some(fine) = resto.find('>') else {
                return false;
            };
            i += fine + 1;
            continue;
        }
        let inizio = i + 1;
        let mut fine = inizio;
        while let Some(&c) = b.get(fine) {
            if c.is_ascii_whitespace() || c == b'/' || c == b'>' {
                break;
            }
            fine += 1;
        }
        let nome = blocco.get(inizio..fine).unwrap_or("");
        if !nome.is_empty() && !DISEGNATI.contains(&nome) {
            return true;
        }
        let mut j = fine;
        let mut virgolette = None;
        let chiuso = loop {
            let Some(&c) = b.get(j) else {
                break None;
            };
            match (virgolette, c) {
                (None, b'"' | b'\'') => virgolette = Some(c),
                (Some(v), c) if c == v => virgolette = None,
                (None, b'>') => break Some(j),
                _ => {}
            }
            j += 1;
        };
        let Some(fine_tag) = chiuso else {
            return false;
        };
        let tag = blocco.get(i..=fine_tag).unwrap_or("");
        if attributo(tag, "filter").is_some()
            || attributo(tag, "style").is_some_and(|s| crate::perdite::dichiara(s, "filter"))
        {
            return true;
        }
        i = fine_tag + 1;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::non_disegnato;

    #[test]
    fn non_disegnato_salta_commenti_cdata_e_virgolette() {
        // Un `>` dentro un attributo fra virgolette non chiude il tag.
        assert!(!non_disegnato(
            r#"<rect data-a="x>y<foreignObject/>" data-b='u>v'/>"#
        ));
        assert!(non_disegnato(r#"<rect data-a="x>y"/><foreignObject/>"#));
        // Un tag estraneo nominato solo in un commento o in CDATA non conta.
        assert!(!non_disegnato("<!-- <foreignObject/> -->"));
        assert!(!non_disegnato("<![CDATA[<foreignObject/>]]>"));
        assert!(!non_disegnato("<?app <foreignObject/> ?>"));
        // Elementi disegnati dal motore.
        assert!(!non_disegnato("<text><tspan>a</tspan></text>"));
        // Tag con prefisso o maiuscole diverse.
        assert!(non_disegnato(
            r#"<altro:nota xmlns:altro="https://esempio.it/altro">x</altro:nota>"#
        ));
        assert!(non_disegnato("<RECT/>"));
        // Costrutti non chiusi: mai un panico.
        assert!(non_disegnato("<foreignObject"));
        assert!(!non_disegnato("<!-- <foreignObject/>"));
    }

    #[test]
    fn non_disegnato_vede_attributo_filter() {
        assert!(non_disegnato(r#"<rect x="0" filter="blur(2px)"/>"#));
        assert!(non_disegnato(r#"<rect x="0" filter = "url(#f)"/>"#));
        assert!(!non_disegnato(r#"<rect fub:filter="x" data-filter="y"/>"#));
    }

    #[test]
    fn non_disegnato_ignora_filter_nei_valori() {
        assert!(!non_disegnato(
            r#"<rect data-nota="filter=no" data-altro=' filter="no"'/>"#
        ));
    }

    #[test]
    fn non_disegnato_vede_filter_nello_stile() {
        assert!(non_disegnato(
            r#"<rect style="fill:#f00; filter:url(#f)"/>"#
        ));
        assert!(non_disegnato(r#"<rect style='filter: blur(2px)'/>"#));
        assert!(non_disegnato(r#"<rect style = "filter:url(#f)"/>"#));
        assert!(!non_disegnato(r#"<rect style="fill:#f00"/>"#));
        assert!(!non_disegnato(r#"<rect style="filter:none"/>"#));
        assert!(!non_disegnato(
            r#"<rect style="backdrop-filter:blur(2px)"/>"#
        ));
        assert!(!non_disegnato(r#"<rect data-style="filter:url(#f)"/>"#));
    }

    #[test]
    fn non_disegnato_non_va_in_panico_su_stile_tronco_o_accenti() {
        let _ = non_disegnato("<rect style=");
        let _ = non_disegnato(r#"<rect style="filter:url(#f)"#);
        let _ = super::attributo("<rect style=", "style");
        let _ = super::attributo(r#"<rect style="filter:url(#f)"#, "style");
        assert!(non_disegnato(r#"<rect style="è; filter:url(#f)"/>"#));
    }
}
