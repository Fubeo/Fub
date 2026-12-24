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

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use fub_abi::DrawingRefusal;
use fub_scene::{Item, Role};
use vectorcraft_doc::{Document, Node, NodeId, NodeKind};
use vectorcraft_geom::Affine;

use crate::apertura::{attributi, valore};

/// La lunghezza massima del nome di un livello di Fub, in caratteri
/// (`fub:layer`, `docs/reference/scene-format.md` §3).
pub const MAX_NOME_LIVELLO: usize = 80;

/// Il nome di serie di un livello nuovo, seguito dal suo numero: un documento
/// nuovo ha «Livello 1» (formato della scena, §3).
pub const NOME_DI_SERIE: &str = "Livello";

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
    /// La sua `transform`; `None` se non si legge (anche se viene da `style`).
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
    /// `fill-opacity` e `stroke-opacity` come sono scritte sull'elemento.
    pub opacita: [Option<String>; 2],
    /// Gli attributi di una forma del formato, come sono nel file: la sua
    /// copia li porta con sé. Vuoto per ogni altro elemento.
    pub scritti: Vec<(String, String)>,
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

/// [`Elemento::propria`] dall'attributo `transform`.
pub(crate) fn propria(attr: &[crate::apertura::Attributo]) -> Option<Affine> {
    valore(attr, "transform").map_or(
        Some(Affine::IDENTITY),
        crate::apertura::leggi_trasformazione,
    )
}

/// [`Elemento::velati`] di un elemento con `valori` nel file, dentro un
/// genitore che ha `ereditati`.
pub(crate) fn velati(valori: [Option<&str>; 2], ereditati: [bool; 2]) -> [bool; 2] {
    [0, 1].map(|i| valori[i].map_or(ereditati[i], |v| v.trim().parse() != Ok(1.0)))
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
    elementi: Vec<Elemento>,
    per_nodo: HashMap<NodeId, usize>,
    per_id: HashMap<String, usize>,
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
        }
    }

    /// Ciò che del file serve a rimettere un oggetto riscritto al suo posto e
    /// non è un oggetto: i titoli, i figli della radice, i testi estranei
    /// bloccati.
    pub(crate) fn leggi_il_resto(&mut self, testo: &str, items: &[Item], doc: &mut Document) {
        for item in items {
            let figli = match item {
                Item::Element(e) => {
                    let [da, a] = e.span.bytes;
                    let scritto = testo.get(da..a).unwrap_or("");
                    if let Some(id) = e.id.as_ref().filter(|id| self.ricette.applicata(id)) {
                        self.corpi.insert(id.clone(), scritto.to_string());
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
                Item::Foreign(f) if f.parent_path.as_ref().is_some_and(Vec::is_empty) => {
                    f.elements[1]
                }
                _ => 0,
            };
            self.figli_della_radice = self.figli_della_radice.max(figli);
        }
        self.testi_bloccati(testo, items, doc);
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

    /// `fill-opacity` e `stroke-opacity` che il file dà a chi sta dentro l'elemento `i` e non ne
    /// scrive di sue; `None` dove nessuno le scrive.
    pub(crate) fn opacita_dentro(&self, i: usize) -> [Option<&str>; 2] {
        [0, 1].map(|canale| {
            let mut corrente = self.elementi.get(i);
            while let Some(e) = corrente {
                if let Some(v) = &e.opacita[canale] {
                    return Some(v.trim());
                }
                corrente = e.genitore.and_then(|g| self.elementi.get(g));
            }
            None
        })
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

    /// Il nome di un livello nuovo: «Livello N» col primo N, dal numero dei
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
        loop {
            let nome = format!("{NOME_DI_SERIE} {n}");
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
