//! Un oggetto con la ricetta che un altro programma ha ritoccato.
//!
//! La ricetta vale per il corpo che Fub ha scritto: cambiato quello, l'impronta non torna
//! ([`crate::ricetta::impronta`]). Qui si scrive di nuovo il corpo della ricetta e si confronta con
//! quello del file, tutti e due letti dal motore: l'ordine degli attributi, gli spazi, gli id, uno
//! `style` al posto degli attributi non contano, perché il motore ne fa lo stesso oggetto.
//!
//! - Uguali: vale la ricetta intera.
//! - Diversi, e l'oggetto è un gruppo semplice: ogni figlio del corpo che è ancora quello di Fub
//!   resta il suo pezzo, uno solo spostato o con un'altra opacità pure, gli altri sono come l'altro
//!   programma li ha scritti ([`Ritocco::fondi`]).
//! - Il resto è dubbio, e nel dubbio vale il file: l'oggetto si apre come grafica semplice.
//!
//! Alla fine il gruppo composto si scrive e si confronta ancora col file: se non disegna ciò che
//! il file dice, è dubbio. Ciò che il motore non legge (un'animazione, un filtro che non conosce)
//! nel confronto non si vedrebbe, e si cerca prima nel testo ([`solo_cose_note`]).

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use fub_scene::Item;
use serde_json::{Map, Value};
use vectorcraft_doc::{Document, Node, NodeId, NodeKind, Scaling};
use vectorcraft_geom::{Affine, Point};

use crate::apertura::{attributi, Attributo};
use crate::espansa::{fine_del_tag, Stampo};
use crate::pezzi::{gruppo_semplice, numera, segnato};
use crate::ricetta::{costrutti_albero, Costrutto};

/// Il corpo più lungo che si confronta: i corpi si leggono in memoria più volte.
const MAX_CORPO: usize = 4 << 20;
/// Quanto testo si confronta in tutto il disegno.
const MAX_TUTTI: usize = 16 << 20;
/// Le coppie di figli diversi che si provano in un gruppo.
const MAX_COPPIE: usize = 10_000;
/// L'id del `<g>` che porta il corpo nei punti del motore.
const CORNICE: &str = "fubritocco";

/// Come si è ricomposto un oggetto ritoccato.
pub(crate) struct Ricomposto {
    /// Il documento col suo oggetto.
    pub doc: Document,
    /// Vero se una parte non è più quella della ricetta.
    pub cambiato: bool,
}

/// Ciò che serve a leggere i corpi di un disegno; si prepara alla prima ricetta che non torna.
pub(crate) struct Lettore<'a> {
    testo: &'a str,
    /// Il tag della radice e le sue `<defs>`; `None` se il disegno non si presta.
    testa: Option<String>,
    resta: usize,
}

impl<'a> Lettore<'a> {
    pub(crate) fn di(testo: &'a str, items: &[Item]) -> Lettore<'a> {
        // Un foglio di stile può cambiare ogni pezzo senza toccarlo, e un DTD ne cambia il testo.
        let testa = (!testo.contains("<style")
            && !testo.contains("<!DOCTYPE")
            && !testo.contains("<?xml-stylesheet"))
        .then(|| testa(testo, items))
        .flatten();
        Lettore {
            testo,
            testa,
            resta: MAX_TUTTI,
        }
    }

    /// L'oggetto `nodo` di `applicato`, che è il documento con la ricetta già applicata, ricomposto
    /// col `corpo` del file; `letto` è l'oggetto che l'import ha fatto di quel corpo. `ctm` porta
    /// dall'elemento ai punti del motore, dove `radice` porta la scena. `None` nel dubbio.
    pub(crate) fn ricomponi(
        &mut self,
        applicato: Document,
        letto: &Node,
        corpo: &str,
        ctm: Affine,
        radice: Affine,
    ) -> Option<Ricomposto> {
        let testa = self.testa.clone()?;
        let costo = corpo.len().saturating_mul(3).saturating_add(testa.len());
        if corpo.len() > MAX_CORPO || costo > self.resta {
            return None;
        }
        self.resta -= costo;
        let porta = radice.inverse() * ctm;
        let leggi = |corpo: &str| Letto::di(&testa, porta, corpo);
        let intero = applicato.node(letto.id)?.clone();
        let locale = ctm.inverse();
        let mut stampo = Stampo::di(&applicato, radice);
        let mut provato: Option<String> = None;
        for di_prima in [false, true] {
            stampo.come_prima(di_prima);
            let atteso = segnato(&intero, locale, &mut stampo)?;
            if provato.as_ref() == Some(&atteso) {
                break;
            }
            let Some(esito) = self.confronta(&intero, letto, corpo, &atteso, &leggi) else {
                provato = Some(atteso);
                continue;
            };
            let (nuovo, cambiato) = esito;
            let mut doc = applicato;
            // Uno stile può nascondere l'oggetto come il suo attributo.
            let visibile = letto.visible;
            if cambiato {
                // Un gruppo con la ricetta e un'immagine dentro Fub non lo riscrive.
                if costrutti_albero(&nuovo).contains(&Costrutto::Immagine) {
                    return None;
                }
                // Ciò che si vede deve essere ciò che il file dice.
                stampo.come_prima(false);
                let scritto = leggi(&segnato(&nuovo, locale, &mut stampo)?)?;
                let del_file = leggi(&senza_stato(corpo)?)?;
                let mut confronto = Confronto::di(&scritto, &del_file, scritto.scala);
                confronto.senza_involucri = true;
                confronto.testi = testi_del_file(&nuovo, letto);
                if !confronto.stesso_disegno(scritto.corpo()?, del_file.corpo()?) {
                    return None;
                }
                *doc.node_mut(letto.id)? = nuovo;
            }
            doc.node_mut(letto.id)?.visible = visibile;
            return Some(Ricomposto { doc, cambiato });
        }
        None
    }

    fn confronta(
        &self,
        intero: &Node,
        letto: &Node,
        corpo: &str,
        atteso: &str,
        leggi: &dyn Fn(&str) -> Option<Letto>,
    ) -> Option<(Node, bool)> {
        if !solo_cose_note(atteso, corpo, self.testo) {
            return None;
        }
        let (atteso, del_file) = (leggi(atteso)?, leggi(&senza_stato(corpo)?)?);
        // Ciò che l'import non porta, o porta a metà, deve essere lo stesso.
        if del_file.avvisi > atteso.avvisi || atteso.persi != del_file.persi {
            return None;
        }
        let mut numerati = Vec::new();
        numera(intero, &mut numerati);
        let ritocco = Ritocco {
            confronto: Confronto::di(&atteso, &del_file, atteso.scala),
            numerati,
        };
        let (a, b) = (atteso.corpo()?, del_file.corpo()?);
        if ritocco.confronto.stesso_disegno(a, b) {
            return Some((intero.clone(), false));
        }
        if !gruppo_semplice(intero) {
            return None;
        }
        let (nuovo, _) = ritocco.fondi(a, b, letto, intero)?;
        Some((nuovo, true))
    }
}

/// Il tag della radice di `testo` e le `<defs>` che ha per figlie.
fn testa(testo: &str, items: &[Item]) -> Option<String> {
    let radice = items.iter().find_map(|i| match i {
        Item::Root(r) => Some(r.span.bytes[0]),
        _ => None,
    })?;
    let mut fuori = testo.get(radice..fine_del_tag(testo, radice)?)?.to_string();
    if fuori.ends_with("/>") {
        return None;
    }
    for t in tag_di(testo.get(radice..)?)? {
        if t.nome == "defs" && t.sopra == ["svg"] {
            let da = radice + t.da;
            fuori.push_str(testo.get(da..radice + t.fine)?);
        }
    }
    Some(fuori)
}

/// Un corpo letto dal motore.
struct Letto {
    doc: Document,
    avvisi: usize,
    /// Quante forme del testo l'import non ha portato.
    persi: isize,
    /// Quanto la cornice ingrandisce.
    scala: f64,
}

impl Letto {
    fn di(testa: &str, porta: Affine, corpo: &str) -> Option<Letto> {
        let [a, b, c, d, e, f] = porta.as_coeffs();
        if !porta.as_coeffs().iter().all(|v| v.is_finite()) {
            return None;
        }
        let svg = format!(
            "{testa}<g id=\"{CORNICE}\" transform=\"matrix({a} {b} {c} {d} {e} {f})\">{corpo}</g></svg>"
        );
        let (doc, avvisi) =
            vectorcraft_engine::guard::catch_panic(|| vectorcraft_svg::import_with_report(&svg))
                .ok()?
                .ok()?;
        let forme = tag_di(corpo)?
            .iter()
            .filter(|t| FORME.contains(&t.nome.as_str()) && !t.in_una_risorsa())
            .count();
        let mut letto = Letto {
            doc,
            avvisi: avvisi.len(),
            persi: forme as isize,
            scala: scala(porta),
        };
        letto.persi -= foglie(letto.corpo()?) as isize;
        Some(letto)
    }

    /// L'oggetto dentro la cornice.
    fn corpo(&self) -> Option<&Node> {
        let mut cornice = None;
        self.doc.walk(|n| {
            if n.name.as_deref() == Some(CORNICE) {
                cornice = Some(n.id);
            }
        });
        match self.doc.node(cornice?)?.children()?.as_slice() {
            [solo] => Some(solo.as_ref()),
            _ => None,
        }
    }
}

/// Quanto `m` ingrandisce, nella direzione in cui ingrandisce di più.
fn scala(m: Affine) -> f64 {
    let [a, b, c, d, ..] = m.as_coeffs();
    a.hypot(b).max(c.hypot(d))
}

/// I segni che hanno, in `nuovo` scritto da [`segnato`], i testi che vengono da `letto`.
fn testi_del_file(nuovo: &Node, letto: &Node) -> HashSet<String> {
    let mut del_file = Vec::new();
    numera(letto, &mut del_file);
    let mut numerati = Vec::new();
    numera(nuovo, &mut numerati);
    let suoi = numerati.iter().enumerate();
    let suoi = suoi.filter(|(_, id)| del_file.contains(id));
    suoi.map(|(k, _)| format!("k{k}")).collect()
}

/// Gli oggetti di `n` che disegnano, senza le forme che ritagliano.
fn foglie(n: &Node) -> usize {
    match &n.kind {
        NodeKind::Group { children, .. } => children
            .iter()
            .skip(usize::from(n.clips()))
            .map(|c| foglie(c))
            .sum(),
        _ => 1,
    }
}

// ---------------------------------------------------------------------------
// Il testo
// ---------------------------------------------------------------------------

/// Gli elementi che disegnano.
const FORME: [&str; 9] = [
    "path", "line", "polyline", "polygon", "rect", "circle", "ellipse", "image", "text",
];

/// Gli altri elementi che il motore legge per intero.
const NOTI: [&str; 9] = [
    "g",
    "defs",
    "title",
    "desc",
    "tspan",
    "stop",
    "linearGradient",
    "radialGradient",
    "clipPath",
];

/// Le risorse di cui il motore legge solo una parte: qui si confronta il testo.
const A_META: [&str; 4] = ["filter", "mask", "marker", "pattern"];

/// Le proprietà che portano a una di quelle risorse, e che non stanno in un oggetto del motore.
const USA_A_META: [&str; 2] = ["filter", "mask"];

/// Le punte di una linea: il motore ne legge alcune, e per le altre si confronta il testo.
const PUNTE: [&str; 4] = ["marker", "marker-end", "marker-mid", "marker-start"];

/// Le proprietà che il motore legge per intero.
const LETTE: [&str; 60] = [
    "clip-path",
    "clip-rule",
    "clipPathUnits",
    "color",
    "cx",
    "cy",
    "d",
    "display",
    "dx",
    "dy",
    "fill",
    "fill-opacity",
    "fill-rule",
    "font",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "fx",
    "fy",
    "gradientTransform",
    "gradientUnits",
    "height",
    "href",
    "isolation",
    "letter-spacing",
    "line-height",
    "marker",
    "marker-end",
    "marker-mid",
    "marker-start",
    "mix-blend-mode",
    "offset",
    "opacity",
    "points",
    "preserveAspectRatio",
    "r",
    "rx",
    "ry",
    "spreadMethod",
    "stop-color",
    "stop-opacity",
    "stroke",
    "stroke-dasharray",
    "stroke-dashoffset",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "stroke-opacity",
    "stroke-width",
    "text-anchor",
    "transform",
    "visibility",
    "width",
    "x",
    "x1",
    "x2",
    "y",
    "y1",
    "y2",
];

/// Gli attributi che uno stile può dire al loro posto, e che il motore legge solo come attributi.
const MISURE: [&str; 10] = [
    "cx", "cy", "d", "height", "r", "rx", "ry", "width", "x", "y",
];

/// Le proprietà che non cambiano il disegno di un tracciato, che l'altro programma scrive da sé.
const SENZA_EFFETTO: [&str; 14] = [
    "class",
    "color-interpolation",
    "color-rendering",
    "enable-background",
    "id",
    "lang",
    "role",
    "shape-rendering",
    "solid-color",
    "solid-opacity",
    "style",
    "tabindex",
    "text-rendering",
    "xmlns",
];

/// Un elemento di un testo.
struct Tag {
    nome: String,
    attr: Vec<Attributo>,
    /// Gli elementi che lo contengono, dal primo.
    sopra: Vec<String>,
    da: usize,
    /// Dopo il suo tag di chiusura.
    fine: usize,
}

impl Tag {
    fn in_una_risorsa(&self) -> bool {
        self.sopra.iter().any(|s| {
            matches!(s.as_str(), "defs" | "clipPath" | "symbol") || A_META.contains(&s.as_str())
        })
    }

    /// Le proprietà dell'elemento, quelle dello `style` sciolte.
    fn proprieta(&self) -> Option<Vec<(String, String)>> {
        let coppie = self.scritte()?.into_iter();
        Some(coppie.map(|(k, v, _)| (k, v)).collect())
    }

    /// Come [`Tag::proprieta`], con vero per ciò che sta nello `style`.
    fn scritte(&self) -> Option<Vec<(String, String, bool)>> {
        let mut fuori = Vec::new();
        for a in &self.attr {
            if a.nome != "style" {
                fuori.push((a.nome.clone(), a.valore.trim().to_string(), false));
                continue;
            }
            if a.valore.contains(['"', '\'', '\\']) || a.valore.contains("/*") {
                // Un `;` dentro un nome fra virgolette non separa.
                let semplice = a.valore.split(';').all(|p| {
                    p.matches(['"', '\'']).count() % 2 == 0
                        && !p.contains('\\')
                        && !p.contains("/*")
                });
                if !semplice {
                    return None;
                }
            }
            for p in a.valore.split(';').filter(|p| !p.trim().is_empty()) {
                let (k, v) = p.split_once(':')?;
                let v = v.trim().trim_end_matches("!important").trim();
                fuori.push((k.trim().to_string(), v.to_string(), true));
            }
        }
        Some(fuori)
    }
}

/// Gli elementi di `testo` fino alla fine del primo; `None` se non si legge.
fn tag_di(testo: &str) -> Option<Vec<Tag>> {
    let mut fuori: Vec<Tag> = Vec::new();
    let mut aperti: Vec<usize> = Vec::new();
    let mut i = 0;
    while let Some(k) = testo[i..].find('<') {
        let da = i + k;
        let resto = &testo[da..];
        let salto = [("<!--", "-->"), ("<![CDATA[", "]]>"), ("<?", "?>")]
            .into_iter()
            .find(|(inizio, _)| resto.starts_with(inizio));
        if let Some((_, fine)) = salto {
            i = da + resto.find(fine)? + fine.len();
            continue;
        }
        i = fine_del_tag(testo, da)?;
        if resto.starts_with("</") {
            let k = aperti.pop()?;
            fuori[k].fine = i;
        } else {
            let (dopo_il_nome, attr) = attributi(testo, da)?;
            fuori.push(Tag {
                nome: testo.get(da + 1..dopo_il_nome)?.to_string(),
                attr,
                sopra: aperti.iter().map(|k| fuori[*k].nome.clone()).collect(),
                da,
                fine: i,
            });
            if !testo[..i].ends_with("/>") {
                aperti.push(fuori.len() - 1);
            }
        }
        if aperti.is_empty() {
            return Some(fuori);
        }
    }
    None
}

/// Vero se `corpo` ha, oltre a ciò che c'è già in `atteso`, solo cose che il motore legge per
/// intero o che non disegnano: ciò che il motore salta nel confronto fra gli oggetti non si vede.
fn solo_cose_note(atteso: &str, corpo: &str, testo: &str) -> bool {
    solo_note(atteso, corpo, testo).unwrap_or(false)
}

fn solo_note(atteso: &str, corpo: &str, testo: &str) -> Option<bool> {
    let (di_prima, ora) = (tag_di(atteso)?, tag_di(corpo)?);
    let mut nomi: HashSet<&str> = HashSet::new();
    let mut scritti: HashSet<(String, String)> = HashSet::new();
    for t in &di_prima {
        nomi.insert(&t.nome);
        scritti.extend(t.proprieta()?);
    }
    if a_meta(&di_prima)? != a_meta(&ora)? {
        return Some(false);
    }
    let ids: HashSet<&str> = ora
        .iter()
        .flat_map(|t| &t.attr)
        .filter(|a| a.nome == "id")
        .map(|a| a.valore.as_str())
        .collect();
    for t in &ora {
        // Un elemento di un altro programma dentro il corpo non disegna.
        if t.nome.contains(':') || t.sopra.iter().any(|s| s.contains(':') || s == "metadata") {
            continue;
        }
        let nota = nomi.contains(t.nome.as_str())
            || t.nome == "metadata"
            || NOTI.contains(&t.nome.as_str())
            || FORME.contains(&t.nome.as_str());
        if !nota {
            return Some(false);
        }
        for (nome, valore, nello_stile) in t.scritte()? {
            let nome = nome.strip_prefix("xlink:").unwrap_or(&nome);
            let muta = nome.contains(':')
                || nome.starts_with('-')
                || nome.starts_with("aria-")
                || (nome.starts_with("data-") && !nome.starts_with("data-vc-"))
                || USA_A_META.contains(&nome)
                || SENZA_EFFETTO.contains(&nome)
                || (nome == "overflow" && valore == "visible")
                || (nome.starts_with("font-") && valore == "normal")
                || (nome == "vector-effect" && valore == "none")
                || (nome == "paint-order" && valore == "normal");
            if muta || scritti.contains(&(nome.to_string(), valore.clone())) {
                continue;
            }
            // Una misura nello stile, o un ritaglio scritto come forma, per il motore non c'è.
            let muto = (nello_stile && MISURE.contains(&nome))
                || (nome == "clip-path" && valore != "none" && !valore.starts_with("url("));
            if muto || !LETTE.contains(&nome) {
                return Some(false);
            }
            // Un valore che dipende da altro, o da una risorsa che non c'è.
            let dipende = [
                "var(",
                "calc(",
                "env(",
                "context-",
                "currentColor",
                "inherit",
            ]
            .iter()
            .any(|p| valore.contains(p));
            let c_e = |id: &str| ids.contains(id) || testo.contains(&format!("id=\"{id}\""));
            let manca = valore
                .split("url(")
                .skip(1)
                .filter_map(|v| v.split(')').next())
                .map(|v| v.trim_matches(|c: char| matches!(c, '"' | '\'') || c.is_whitespace()))
                .any(|v| !v.strip_prefix('#').is_some_and(c_e));
            if dipende || manca {
                return Some(false);
            }
        }
    }
    Some(true)
}

/// Le risorse che il motore legge a metà e chi le usa, scritte in un modo solo: al posto degli id
/// il loro numero, con gli attributi in ordine.
fn a_meta(tutti: &[Tag]) -> Option<Vec<String>> {
    let id_di = |t: &Tag| {
        t.attr
            .iter()
            .find(|a| a.nome == "id")
            .map(|a| a.valore.clone())
    };
    let risorse: Vec<(usize, String)> = tutti
        .iter()
        .filter(|t| A_META.contains(&t.nome.as_str()))
        .filter_map(id_di)
        .enumerate()
        .collect();
    let numero = |v: &str| {
        let id = v.trim_start_matches("url(").trim_end_matches(')');
        let id = id.trim_matches(['"', '\'', ' ']).strip_prefix('#');
        let suo = risorse.iter().find(|(_, r)| Some(r.as_str()) == id);
        suo.map_or_else(|| v.to_string(), |(k, _)| format!("n{k}"))
    };
    let mut fuori = Vec::new();
    let mut posto = 0;
    for t in tutti {
        let dentro = t.sopra.iter().any(|s| A_META.contains(&s.as_str()))
            || A_META.contains(&t.nome.as_str());
        let disegna = t.nome == "g" || FORME.contains(&t.nome.as_str());
        posto += usize::from(disegna);
        let mut attr: Vec<String> = t
            .proprieta()?
            .into_iter()
            .filter(|(k, v)| {
                if dentro {
                    k != "id" && !k.contains(':')
                } else {
                    let usa = USA_A_META.contains(&k.as_str()) || PUNTE.contains(&k.as_str());
                    usa && v != "none"
                }
            })
            .map(|(k, v)| format!("{k}={}", numero(&v)))
            .collect();
        attr.sort();
        if dentro {
            fuori.push(format!("{} {}", t.nome, attr.join(" ")));
        } else if !attr.is_empty() {
            fuori.push(format!("{posto} usa {}", attr.join(" ")));
        }
    }
    Some(fuori)
}

/// `corpo` senza gli attributi del suo primo elemento che l'impronta non conta.
fn senza_stato(corpo: &str) -> Option<String> {
    let (_, attr) = attributi(corpo, 0)?;
    let mut fuori = String::with_capacity(corpo.len());
    let mut da = 0;
    for a in attr {
        if a.nome == "transform" || crate::ricetta::STATO.contains(&a.nome.as_str()) {
            fuori.push_str(&corpo[da..a.da]);
            da = a.a;
        }
    }
    fuori.push_str(&corpo[da..]);
    Some(fuori)
}

// ---------------------------------------------------------------------------
// Il confronto
// ---------------------------------------------------------------------------

/// Il confronto fra gli oggetti di due corpi letti.
struct Confronto<'a> {
    a: &'a Document,
    b: &'a Document,
    /// Quanto due misure possono distare: il corpo ha tre decimali.
    misura: f64,
    /// I nomi che hanno, in `a`, i testi presi dal file: lì sono contorni.
    testi: HashSet<String>,
    /// Vero se un gruppo che contiene un solo oggetto e non dice altro vale come l'oggetto: il
    /// motore ne mette uno intorno a ciò che riscrive.
    senza_involucri: bool,
    /// I motivi già confrontati.
    motivi: RefCell<HashMap<(String, String), bool>>,
}

/// Ciò che un oggetto ha e che non dice come si disegna: i nomi, gli attributi di altri, la forma
/// viva che il motore riconosce da un `<rect>` ma non dallo stesso `<path>`.
const SENZA_DISEGNO: [&str; 6] = ["id", "name", "attrs", "live", "bbox_angle", "visible"];

/// I valori che non sono misure.
const ESATTI: [&str; 4] = ["color", "opacity", "stops", "midpoint"];

impl<'a> Confronto<'a> {
    fn di(a: &'a Letto, b: &'a Letto, scala: f64) -> Confronto<'a> {
        Confronto {
            a: &a.doc,
            b: &b.doc,
            misura: 0.0021 * scala.max(0.05) + 1e-4,
            testi: HashSet::new(),
            senza_involucri: false,
            motivi: RefCell::default(),
        }
    }

    fn uguali(&self, a: &Node, b: &Node) -> bool {
        a.visible == b.visible && self.stesso_disegno(a, b)
    }

    /// Come [`Confronto::uguali`], senza guardare se i due oggetti si vedono.
    fn stesso_disegno(&self, a: &Node, b: &Node) -> bool {
        if matches!(b.kind, NodeKind::Text(_)) {
            // Prima degli involucri: il segno di un testo sta sul suo.
            if a.name.as_ref().is_some_and(|n| self.testi.contains(n)) {
                return true;
            }
        }
        if self.senza_involucri {
            let ((na, oa), (nb, ob)) = (spoglio(a), spoglio(b));
            if !std::ptr::eq(na, a) || !std::ptr::eq(nb, b) {
                let con = |n: &Node, opacity| Node {
                    opacity,
                    ..n.clone()
                };
                return self.stesso_disegno(&con(na, oa), &con(nb, ob));
            }
        }
        if std::mem::discriminant(&a.kind) != std::mem::discriminant(&b.kind) {
            return false;
        }
        if let (NodeKind::Path { path: pa, .. }, NodeKind::Path { path: pb, .. }) =
            (&a.kind, &b.kind)
        {
            // Il modo più breve di dire di no: quanti nodi, e dove.
            let mut a = pa.subpaths.iter().flat_map(|s| &s.anchors);
            let mut b = pb.subpaths.iter().flat_map(|s| &s.anchors);
            loop {
                match (a.next(), b.next()) {
                    (None, None) => break,
                    (Some(a), Some(b)) if (a.p - b.p).hypot() <= 2.0 * self.misura => {}
                    _ => return false,
                }
            }
        }
        match (a.children(), b.children()) {
            (Some(fa), Some(fb)) => {
                fa.len() == fb.len()
                    && self.stesso_guscio(a, b)
                    && fa.iter().zip(fb).all(|(a, b)| self.uguali(a, b))
            }
            _ => {
                matches!((valore(a), valore(b)), (Some(a), Some(b)) if self.valori(&a, &b, self.misura))
            }
        }
    }

    /// Vero se due contenitori sono uguali, qualunque cosa contengano.
    fn stesso_guscio(&self, a: &Node, b: &Node) -> bool {
        let (a, b) = (valore(&senza_figli(a)), valore(&senza_figli(b)));
        matches!((a, b), (Some(a), Some(b)) if self.valori(&a, &b, self.misura))
    }

    fn valori(&self, a: &Value, b: &Value, misura: f64) -> bool {
        match (a, b) {
            (Value::Number(a), Value::Number(b)) => {
                matches!((a.as_f64(), b.as_f64()), (Some(a), Some(b)) if (a - b).abs() <= misura)
            }
            (Value::Array(a), Value::Array(b)) => {
                a.len() == b.len() && a.iter().zip(b).all(|(a, b)| self.valori(a, b, misura))
            }
            (Value::Object(a), Value::Object(b)) => {
                if let (Some(pa), Some(pb)) = (a.get("p"), b.get("p")) {
                    // Un nodo di un tracciato: una maniglia che manca sta sul nodo.
                    return self.valori(pa, pb, misura)
                        && ["in", "out"].iter().all(|k| {
                            self.valori(a.get(*k).unwrap_or(pa), b.get(*k).unwrap_or(pb), misura)
                        });
                }
                let motivi = (a.get("pattern"), b.get("pattern"));
                if let (Some(Value::String(pa)), Some(Value::String(pb))) = motivi {
                    return self.stesso_motivo(pa, pb) && self.campi(a, b, misura, "pattern");
                }
                self.campi(a, b, misura, "")
            }
            _ => a == b,
        }
    }

    fn campi(
        &self,
        a: &Map<String, Value>,
        b: &Map<String, Value>,
        misura: f64,
        via: &str,
    ) -> bool {
        let conta = |k: &&String| !SENZA_DISEGNO.contains(&k.as_str()) && k.as_str() != via;
        a.keys().filter(conta).all(|k| b.contains_key(k))
            && b.keys().filter(conta).all(|k| {
                let misura = if ESATTI.contains(&k.as_str()) {
                    1e-4
                } else {
                    misura
                };
                matches!((a.get(k), b.get(k)), (Some(a), Some(b)) if self.valori(a, b, misura))
            })
    }

    fn stesso_motivo(&self, a: &str, b: &str) -> bool {
        let chiave = (a.to_string(), b.to_string());
        if let Some(si) = self.motivi.borrow().get(&chiave) {
            return *si;
        }
        // Un motivo che ne usa un altro che usa lui: nel dubbio diversi.
        self.motivi.borrow_mut().insert(chiave.clone(), false);
        let definizione = |doc: &Document, nome: &str| {
            let p = doc.patterns.iter().find(|p| p.name == nome)?;
            serde_json::to_value(p).ok()
        };
        let si = matches!(
            (definizione(self.a, a), definizione(self.b, b)),
            (Some(a), Some(b)) if self.valori(&a, &b, self.misura)
        );
        self.motivi.borrow_mut().insert(chiave, si);
        si
    }
}

/// L'oggetto dentro i gruppi che ne contengono uno solo e dicono al più un'opacità, con
/// l'opacità di tutti.
fn spoglio(n: &Node) -> (&Node, f32) {
    let (mut n, mut opacita) = (n, n.opacity);
    while let Some(dentro) = solo(n) {
        n = dentro;
        opacita *= n.opacity;
    }
    (n, opacita)
}

/// L'oggetto di un gruppo che non contiene altro e dice al più un'opacità.
fn solo(n: &Node) -> Option<&Node> {
    let [solo] = n.children()?.as_slice() else {
        return None;
    };
    let Value::Object(campi) = valore(&senza_figli(n))? else {
        return None;
    };
    let niente = campi
        .keys()
        .all(|k| matches!(k.as_str(), "kind" | "opacity") || SENZA_DISEGNO.contains(&k.as_str()));
    let gruppo = matches!(n.kind, NodeKind::Group { .. }) && !n.clips();
    (gruppo && niente && n.visible && solo.visible).then(|| solo.as_ref())
}

fn senza_figli(n: &Node) -> Node {
    let mut n = n.clone();
    if let Some(figli) = n.children_mut() {
        figli.clear();
    }
    n
}

fn valore(n: &Node) -> Option<Value> {
    serde_json::to_value(n).ok()
}

// ---------------------------------------------------------------------------
// La fusione
// ---------------------------------------------------------------------------

/// La fusione di un gruppo con ciò che il file ne dice.
struct Ritocco<'a> {
    confronto: Confronto<'a>,
    /// I pezzi del gruppo, al posto del numero del loro segno.
    numerati: Vec<NodeId>,
}

impl Ritocco<'_> {
    /// Il gruppo `suo` della ricetta coi figli che il file dice: `a` è il suo corpo come lo scrive
    /// Fub, `b` quello del file, `letto` lo stesso di `b` nel documento vero, da cui si prendono i
    /// pezzi che non sono più di Fub. Con quanti pezzi sono rimasti; `None` nel dubbio.
    fn fondi(&self, a: &Node, b: &Node, letto: &Node, suo: &Node) -> Option<(Node, usize)> {
        let (mut a, mut b, mut letto) = (a, b, letto);
        let mut nuovo = suo.clone();
        // Gli involucri, fino al gruppo che contiene i pezzi.
        loop {
            let (fa, fb) = (a.children()?, b.children()?);
            let guscio = |n: &Node| Node {
                opacity: 1.0,
                ..n.clone()
            };
            if a.clips() != b.clips() || !self.confronto.stesso_guscio(&guscio(a), &guscio(b)) {
                return None;
            }
            nuovo.opacity = opacita(nuovo.opacity, a, b)?;
            if letto.children()?.len() != fb.len() {
                return None;
            }
            match fa.as_slice() {
                [solo] if !a.clips() && self.pezzo(solo).is_none() => {
                    let [suo] = fb.as_slice() else { return None };
                    letto = letto.children()?.first()?;
                    (a, b) = (solo, suo);
                }
                _ => break,
            }
        }
        if a.clips() != suo.clips() {
            return None;
        }
        let salto = usize::from(a.clips());
        let (fa, fb, fl) = (a.children()?, b.children()?, letto.children()?);
        let miei = suo.children()?;
        if fb.len() <= salto {
            return None;
        }
        let mut figli: Vec<Arc<Node>> = Vec::new();
        if salto == 1 {
            let uguale = self.confronto.uguali(fa.first()?, fb.first()?);
            figli.push(if uguale { miei.first()? } else { fl.first()? }.clone());
        }
        // Di chi è ogni figlio del corpo di Fub: un pezzo ha un elemento solo.
        let posto: HashMap<NodeId, usize> = miei
            .iter()
            .enumerate()
            .skip(salto)
            .map(|(k, c)| (c.id, k))
            .collect();
        let mut di_chi = Vec::new();
        for c in &fa[salto..] {
            let k = *posto.get(&self.pezzo(c)?)?;
            if di_chi.contains(&k) {
                return None;
            }
            di_chi.push(k);
        }
        let scelti = self.accoppia(&fa[salto..], &fb[salto..], &fl[salto..], &di_chi, miei)?;
        // Un pezzo che Fub non scrive (non disegna niente) resta dopo quello che ha prima.
        let muti: Vec<usize> = (salto..miei.len())
            .filter(|k| !di_chi.contains(k))
            .collect();
        let muti_dopo = |k: Option<usize>, figli: &mut Vec<Arc<Node>>| {
            let primo = k.map_or(salto, |k| k + 1);
            for m in (primo..miei.len()).take_while(|m| muti.contains(m)) {
                figli.push(miei[m].clone());
            }
        };
        muti_dopo(None, &mut figli);
        let mut rimasti = 0;
        let mut messi = HashSet::new();
        for (k, figlio) in scelti {
            figli.push(figlio);
            if let Some(k) = k {
                rimasti += 1;
                messi.insert(k);
                muti_dopo(Some(k), &mut figli);
            }
        }
        for k in di_chi.iter().filter(|k| !messi.contains(*k)) {
            muti_dopo(Some(*k), &mut figli);
        }
        *nuovo.children_mut()? = figli;
        Some((nuovo, rimasti))
    }

    /// Il figlio del gruppo per ogni figlio `fb` del corpo del file, con il posto del pezzo che è
    /// rimasto.
    #[allow(clippy::type_complexity)]
    fn accoppia(
        &self,
        fa: &[Arc<Node>],
        fb: &[Arc<Node>],
        letti: &[Arc<Node>],
        di_chi: &[usize],
        miei: &[Arc<Node>],
    ) -> Option<Vec<(Option<usize>, Arc<Node>)>> {
        let mut liberi: Vec<usize> = (0..fa.len()).collect();
        let mut scelti: Vec<Option<(Option<usize>, Arc<Node>)>> = vec![None; fb.len()];
        let mut prove = 0;
        // Prima gli uguali, così un pezzo cambiato non prende il posto di un altro; poi chi è solo
        // spostato, e per ultimo un gruppo cambiato dentro.
        for giro in 0..3 {
            for (j, b) in fb.iter().enumerate() {
                if scelti[j].is_some() {
                    continue;
                }
                let mut trovato = None;
                for (q, i) in liberi.iter().enumerate() {
                    prove += 1;
                    if prove > MAX_COPPIE + 2 * (fa.len() + fb.len()) {
                        return None;
                    }
                    let (a, mio) = (&fa[*i], &miei[di_chi[*i]]);
                    let nuovo = match giro {
                        0 => self.confronto.uguali(a, b).then(|| mio.clone()),
                        1 => self.mosso(a, b, mio).map(Arc::new),
                        _ if gruppo_semplice(mio) => self
                            .fondi(a, b, &letti[j], mio)
                            .filter(|(_, rimasti)| *rimasti > 0)
                            .map(|(mut n, _)| {
                                n.visible = b.visible;
                                Arc::new(n)
                            }),
                        _ => None,
                    };
                    if let Some(nuovo) = nuovo {
                        trovato = Some((q, nuovo));
                        break;
                    }
                }
                if let Some((q, nuovo)) = trovato {
                    scelti[j] = Some((Some(di_chi[liberi.remove(q)]), nuovo));
                }
            }
        }
        let tutti = scelti.into_iter().zip(letti);
        Some(tutti.map(|(s, l)| s.unwrap_or((None, l.clone()))).collect())
    }

    /// Il pezzo `mio` come il file lo ha spostato, girato, ingrandito, reso trasparente o nascosto,
    /// se non ha cambiato altro.
    fn mosso(&self, a: &Node, b: &Node, mio: &Node) -> Option<Node> {
        let m = trasformazione(a, b, self.confronto.misura)?;
        let mut portato = a.clone();
        portato.transform(m, Scaling::from(true));
        portato.opacity = b.opacity;
        if !self.confronto.stesso_disegno(&portato, b) {
            return None;
        }
        let mut nuovo = mio.clone();
        nuovo.opacity = opacita(nuovo.opacity, a, b)?;
        if m != Affine::IDENTITY {
            nuovo.transform(m, Scaling::from(true));
        }
        nuovo.visible = b.visible;
        Some(nuovo)
    }

    /// Il pezzo di cui `n`, del corpo di Fub, porta il segno.
    fn pezzo(&self, n: &Node) -> Option<NodeId> {
        let k: usize = n.name.as_deref()?.strip_prefix('k')?.parse().ok()?;
        self.numerati.get(k).copied()
    }
}

/// L'opacità `mia` cambiata come fra `a` e `b`.
fn opacita(mia: f32, a: &Node, b: &Node) -> Option<f32> {
    if (a.opacity - b.opacity).abs() < 1e-4 {
        return Some(mia);
    }
    let nuova = mia * b.opacity / a.opacity;
    (nuova.is_finite() && nuova <= 1.0 + 1e-4).then(|| nuova.min(1.0))
}

/// I nodi dei tracciati di `n`, nell'ordine.
fn nodi(n: &Node, fuori: &mut Vec<Point>) {
    if let NodeKind::Path { path, .. } = &n.kind {
        fuori.extend(path.subpaths.iter().flat_map(|s| &s.anchors).map(|a| a.p));
    }
    for c in n.children().into_iter().flatten() {
        nodi(c, fuori);
    }
}

/// La trasformazione che porta i nodi di `a` in quelli di `b`, se ce n'è una; chi chiama controlla
/// poi tutto l'oggetto.
fn trasformazione(a: &Node, b: &Node, misura: f64) -> Option<Affine> {
    let (mut da, mut in_) = (Vec::new(), Vec::new());
    nodi(a, &mut da);
    nodi(b, &mut in_);
    if da.len() != in_.len() {
        return None;
    }
    let Some((p0, q0)) = da.first().zip(in_.first()) else {
        // Un'immagine: può essere cambiata solo la sua opacità.
        return Some(Affine::IDENTITY);
    };
    let porta = |m: Affine| {
        da.iter()
            .zip(&in_)
            .all(|(p, q)| (m * *p - *q).hypot() <= 2.0 * misura)
    };
    if porta(Affine::IDENTITY) {
        return Some(Affine::IDENTITY);
    }
    let sposta = Affine::translate(*q0 - *p0);
    if porta(sposta) {
        return Some(sposta);
    }
    // Tre nodi lontani fra loro: il più lontano dal primo, e quello più lontano dalla loro linea.
    let lontano =
        |f: &dyn Fn(Point) -> f64| (0..da.len()).max_by(|i, j| f(da[*i]).total_cmp(&f(da[*j])));
    let i = lontano(&|p| (p - *p0).hypot())?;
    let u = da[i] - *p0;
    let j = lontano(&|p| u.cross(p - *p0).abs())?;
    let v = da[j] - *p0;
    let area = u.cross(v);
    if area.abs() <= 1e-6 * u.hypot2().max(1e-9) {
        return None;
    }
    let (u2, v2) = (in_[i] - *q0, in_[j] - *q0);
    // M·u = u2 e M·v = v2.
    let base = Affine::new([u.x, u.y, v.x, v.y, 0.0, 0.0]);
    let nuova = Affine::new([u2.x, u2.y, v2.x, v2.y, 0.0, 0.0]);
    let lineare = nuova * base.inverse();
    let m = Affine::translate(q0.to_vec2()) * lineare * Affine::translate(-p0.to_vec2());
    porta(m).then_some(m)
}
