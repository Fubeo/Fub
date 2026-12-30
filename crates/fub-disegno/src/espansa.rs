//! Il corpo espanso di un oggetto con la ricetta (piano K6, T27;
//! `docs/reference/scene-format-recipe.md`, §5): la grafica che il motore
//! disegna, scritta in SVG semplice che ogni programma mostra uguale.
//!
//! Il motore sa già espandere un oggetto: la sua esportazione SVG cuoce gli
//! effetti dal vivo (`bake_document`), scrive l'aspetto in pila come più
//! elementi, le forme vive con la loro geometria, le ombre e le sfocature
//! come filtri, gli effetti a pixel come immagine (`flatten_pixel_effects`,
//! come fa l'esportazione SVG del motore). Qui l'oggetto va da solo, già nello spazio del genitore, su
//! un livello vuoto di un documento con le risorse di quello vero, e se ne
//! prende ciò che l'esportazione scrive dentro il livello e dentro `<defs>`.
//!
//! Il frammento diventa un elemento solo con l'id che la differenza ha
//! scelto: l'elemento stesso, se l'esportazione ne scrive uno senza
//! `transform` e senza risorse, se no un `<g>` che lo avvolge con le sue
//! risorse in una `<defs>`. Gli id che l'esportazione scrive (le risorse a
//! cui si rimanda) diventano id nuovi di Fub, e i prefissi che il frammento
//! usa si legano sull'elemento.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use vectorcraft_doc::{Document, ForeignAttribute, LayerColor, Node, NodeId, NodeKind, Scaling};
use vectorcraft_geom::{Affine, Rect};
use vectorcraft_svg::{ExportOptions, ImageMode, ObjectIds, Styling};

use crate::id::Specie;

/// I decimali delle coordinate del corpo espanso: quelli di serie
/// dell'esportazione del motore, più fini dei due della geometria di Fub
/// perché le curve cotte (angoli tondi, contorni) restino quelle.
const DECIMALI: u8 = 3;

/// Ciò che un oggetto riscritto porta con sé dal file: il suo id e i suoi
/// `<title>` e `<desc>`, com'erano scritti.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Pezzo {
    pub id: Option<String>,
    pub titoli: String,
    /// Se è una forma coi parametri, le sue misure nel file.
    pub forma: Option<Forma>,
}

/// Le misure di una forma coi parametri e dove valgono.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Forma {
    /// `fub:geom`, com'è scritto.
    geom: String,
    /// Dallo spazio di `geom` a quello del motore.
    matrice: Affine,
    /// L'oggetto con quelle misure: la differenza con quello di ora dice
    /// dove è andato.
    prima: Node,
}

impl Forma {
    pub(crate) fn di(prima: &Node, geom: &str, matrice: Affine) -> Option<Forma> {
        attributo_fub(prima, "shape").map(|_| Forma {
            geom: geom.to_string(),
            matrice,
            prima: prima.clone(),
        })
    }

    /// Le misure di `ora`, che è una `shape`, nello spazio di `locale`.
    fn ora(&self, shape: &str, ora: &Node, locale: Affine) -> Option<String> {
        let m = crate::differenza::movimento(&self.prima, ora)?;
        crate::forma_mossa::mossa(shape, &self.geom, locale * m * self.matrice)
    }
}

/// L'attributo di Fub `nome` che il motore ha tenuto dal file su `n`.
pub(crate) fn attributo_fub(n: &Node, nome: &str) -> Option<String> {
    let attrs = n.extras().attrs.as_deref()?;
    let suo = |a: &&ForeignAttribute| a.ns == fub_scene::FUB_NS && a.name == nome;
    attrs.foreign.iter().find(suo).map(|a| a.value.clone())
}

/// Porta le misure di `n`, che è il `pezzo`, dove `n` è adesso. Se non lo
/// dicono più, gli attributi della forma se ne vanno: vale il `d`.
fn con_le_misure(n: &mut Node, pezzo: &Pezzo, locale: Affine) {
    let Some(shape) = attributo_fub(n, "shape") else {
        return;
    };
    let geom = pezzo.forma.as_ref().and_then(|f| f.ora(&shape, n, locale));
    n.edit_attrs(|x| match &geom {
        Some(geom) => {
            for a in &mut x.foreign {
                if a.ns == fub_scene::FUB_NS && a.name == "geom" {
                    a.value.clone_from(geom);
                }
            }
        }
        None => x.foreign.retain(|a| {
            a.ns != fub_scene::FUB_NS
                || !matches!(a.name.as_str(), "shape" | "geom" | "from" | "to")
        }),
    });
}

/// Gli oggetti di un corpo che c'erano già nel file.
pub(crate) type Riscritti = HashMap<NodeId, Pezzo>;

/// Il nome che un oggetto dentro il corpo ha per l'esportazione, che ne fa
/// il suo id: così si ritrova fra gli elementi scritti.
const SEGNAPOSTO: &str = "fubpezzo";

/// Il documento su cui si esporta un oggetto alla volta: le risorse del
/// disegno vero (sfumature, motivi, simboli, stili), nessun livello, una
/// tavola nell'origine così le coordinate restano quelle dell'oggetto.
pub(crate) struct Stampo {
    doc: Document,
    /// Quanto l'arte dei simboli dello stampo ha in più di quella del motore: sta nelle misure del
    /// file, come gli oggetti che si esportano, e così un'istanza si scrive uguale con ogni radice.
    simboli: Affine,
}

impl Stampo {
    /// Lo stampo per gli oggetti di `dopo`; `radice` porta la scena nei suoi punti.
    pub(crate) fn di(dopo: &Document, radice: Affine) -> Stampo {
        let mut doc = dopo.clone();
        doc.layers.clear();
        doc.page_isolate = false;
        doc.page_knockout = false;
        let simboli = crate::simboli::arte_nel_file(radice);
        if simboli != Affine::IDENTITY {
            for s in &mut doc.symbols {
                Arc::make_mut(&mut s.art).transform(simboli, Scaling::from(true));
            }
        }
        let mut tavola = Document::new(1.0, 1.0)
            .artboards
            .first()
            .cloned()
            .or_else(|| dopo.artboards.first().cloned());
        doc.artboards.clear();
        if let Some(t) = tavola.as_mut() {
            t.rect = Rect::new(0.0, 0.0, 1.0, 1.0);
            t.color = None;
            doc.artboards.push(t.clone());
        }
        Stampo { doc, simboli }
    }

    /// Il corpo espanso di `n` nello spazio del genitore (`locale` porta dal
    /// documento del motore lì), come un elemento solo con l'id `id`.
    /// `nuovo_id` dà gli id nuovi per le risorse e gli oggetti che il
    /// frammento nomina. `None` se `n` non disegna niente (una forma
    /// composta in Intersezione di due forme che non si toccano): un `g`
    /// vuoto, riaperto, non diventerebbe un oggetto del motore e la ricetta
    /// resterebbe senza il suo oggetto.
    ///
    /// `riscritti` sono `n` e gli oggetti dentro che il file aveva già:
    /// tengono il loro id e i loro titoli. Uno nascosto va nel corpo con
    /// `display="none"`; uno che l'esportazione non scrive (una forma che
    /// ritaglia, un pezzo cotto in un altro) non ha dove metterli.
    pub(crate) fn corpo(
        &mut self,
        n: &Node,
        locale: Affine,
        id: &str,
        riscritti: &Riscritti,
        nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
    ) -> Result<Option<String>, String> {
        let mut copia = n.clone();
        copia.name = None;
        senza_stato_vecchio(&mut copia);
        // Nascosto o no, il corpo è la grafica dell'oggetto: lo stato lo
        // scrive la differenza con un `set` (l'esportazione salterebbe un
        // oggetto nascosto).
        copia.visible = true;
        let mut nomi = Nomi::default();
        let dentro = |id: NodeId| riscritti.get(&id).filter(|_| id != n.id);
        if let Some(pezzo) = riscritti.get(&n.id) {
            con_le_misure(&mut copia, pezzo, locale);
        }
        nomi.metti(&mut copia, &dentro, locale);
        nomi.proprio = riscritti.get(&n.id).map(|p| p.titoli.as_str());
        copia.transform(locale, Scaling::from(true));
        let simboli = self.simboli.inverse();
        crate::simboli::istanze_per(&mut copia, &|_| simboli);
        let mut livello = Node::layer(NodeId(u64::MAX), "", LayerColor::Preset(0));
        livello.name = None;
        if let Some(figli) = livello.children_mut() {
            figli.push(Arc::new(copia));
        }
        self.doc.layers = vec![Arc::new(livello)];
        let opzioni = ExportOptions {
            artboard: Some(0),
            styling: Styling::PresentationAttributes,
            decimals: DECIMALI,
            object_ids: if nomi.pezzi.is_empty() {
                ObjectIds::Minimal
            } else {
                ObjectIds::LayerNames
            },
            images: ImageMode::Embed,
            minify: true,
            outline_text: true,
            ..ExportOptions::default()
        };
        // Gli effetti a pixel (Artistico, Schizzo, Pennellate…, Rasterizza) l'SVG non li sa
        // disegnare: l'esportazione del motore li scrive come immagine dell'oggetto, e così qui.
        let piatto = vectorcraft_engine::cmd::rasterfx::flatten_pixel_effects(&self.doc);
        let svg = vectorcraft_svg::export(piatto.as_ref().unwrap_or(&self.doc), &opzioni);
        self.doc.layers.clear();
        let pezzi = Pezzi::di(&svg)?;
        if !pezzi.elementi.iter().any(|e| disegna(e)) {
            return Ok(None);
        }
        let mut corpo = pezzi.elemento(id, &nomi, nuovo_id)?;
        let mut nascosti = Vec::new();
        nascosti_dentro(n, &dentro, &mut nascosti);
        for (nodo, id) in nascosti {
            // L'esportazione li salta: vanno in fondo al corpo, dove non si
            // vedono, perché chi li nomina li trovi.
            let Some(fine) = corpo.strip_suffix("</g>").map(str::len) else {
                break;
            };
            if let Some(mut suo) = self.corpo(nodo, locale, id, riscritti, nuovo_id)? {
                let tag = inizio(&suo).len();
                let dove = tag - if suo[..tag].ends_with("/>") { 2 } else { 1 };
                suo.insert_str(dove, " display=\"none\"");
                corpo.insert_str(fine, &suo);
            }
        }
        Ok(Some(corpo))
    }
}

/// Toglie a `n`, e agli oggetti dentro, il `fub:locked` e il `fub:guide` che
/// il motore ha tenuto dal file quando non sono più bloccati o guide.
fn senza_stato_vecchio(n: &mut Node) {
    let vecchio = |a: &ForeignAttribute, n: &Node| {
        a.ns == fub_scene::FUB_NS
            && match a.name.as_str() {
                "locked" => !n.locked,
                "guide" => !matches!(n.kind, NodeKind::Path { guide: true, .. }),
                _ => false,
            }
    };
    let da_togliere = |n: &Node| {
        let attrs = n.extras().attrs.as_deref();
        attrs.is_some_and(|x| x.foreign.iter().any(|a| vecchio(a, n)))
    };
    if da_togliere(n) {
        let com_e = n.clone();
        n.edit_attrs(|x| x.foreign.retain(|a| !vecchio(a, &com_e)));
    }
    if let Some(figli) = n.children_mut() {
        for c in figli.iter_mut() {
            senza_stato_vecchio(Arc::make_mut(c));
        }
    }
}

/// I nomi che gli oggetti dentro un corpo prendono per l'esportazione.
#[derive(Default)]
struct Nomi<'a> {
    /// Il pezzo del segnaposto numero `k`.
    pezzi: Vec<&'a Pezzo>,
    /// I titoli dell'oggetto intero.
    proprio: Option<&'a str>,
}

impl<'a> Nomi<'a> {
    /// Dà un segnaposto a ogni oggetto dentro `n` che è in `riscritti`, e
    /// toglie il nome agli altri: l'esportazione ne farebbe id. La forma che
    /// ritaglia un gruppo finisce in un `clipPath`, e non ne prende.
    fn metti(
        &mut self,
        n: &mut Node,
        riscritti: &dyn Fn(NodeId) -> Option<&'a Pezzo>,
        locale: Affine,
    ) {
        let ritaglia = n.clips();
        for (i, c) in n.children_mut().into_iter().flatten().enumerate() {
            let c = Arc::make_mut(c);
            let pezzo = riscritti(c.id).filter(|_| !(ritaglia && i == 0));
            if let Some(p) = pezzo {
                con_le_misure(c, p, locale);
            }
            c.name = pezzo.map(|p| {
                self.pezzi.push(p);
                format!("{SEGNAPOSTO}{}", self.pezzi.len() - 1)
            });
            self.metti(c, riscritti, locale);
        }
    }

    /// Il numero del segnaposto da cui viene `id`: l'esportazione aggiunge
    /// `-2`, `-3`… quando scrive un oggetto più volte.
    fn numero(&self, id: &str) -> Option<usize> {
        let resto = id.strip_prefix(SEGNAPOSTO)?;
        let k: usize = resto.split('-').next()?.parse().ok()?;
        (k < self.pezzi.len()).then_some(k)
    }
}

/// Ciò che l'esportazione di un oggetto solo scrive: le risorse, gli
/// elementi del livello e i prefissi della radice.
#[derive(Debug, Default, PartialEq)]
struct Pezzi {
    /// Il contenuto della `<defs>` della radice.
    risorse: String,
    /// Gli elementi del livello, ognuno com'è scritto.
    elementi: Vec<String>,
    /// I prefissi che la radice lega, con il loro namespace.
    prefissi: Vec<(String, String)>,
}

impl Pezzi {
    fn di(svg: &str) -> Result<Pezzi, String> {
        let rotta = || "l'esportazione del motore non si legge".to_string();
        let radice = figli(svg, 0..svg.len())
            .ok_or_else(rotta)?
            .into_iter()
            .find(|(_, tag)| tag == "svg")
            .ok_or_else(rotta)?
            .0;
        let mut pezzi = Pezzi::default();
        let testo_radice = &svg[radice.clone()];
        for (k, v) in attributi(inizio(testo_radice)) {
            if let Some(p) = k.strip_prefix("xmlns:") {
                pezzi.prefissi.push((p.to_string(), v));
            }
        }
        let dentro = contenuto(svg, radice);
        let mut livelli = 0;
        for (r, tag) in figli(svg, dentro).ok_or_else(rotta)? {
            match tag.as_str() {
                "defs" => pezzi.risorse.push_str(&svg[contenuto(svg, r)]),
                "g" => {
                    livelli += 1;
                    for (e, _) in figli(svg, contenuto(svg, r)).ok_or_else(rotta)? {
                        pezzi.elementi.push(svg[e].to_string());
                    }
                }
                _ => {}
            }
        }
        if livelli > 1 {
            return Err("l'esportazione del motore scrive più di un livello".into());
        }
        Ok(pezzi)
    }

    /// Il frammento come un elemento solo con l'id `id`.
    fn elemento(
        mut self,
        id: &str,
        nomi: &Nomi<'_>,
        nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
    ) -> Result<String, String> {
        // Gli id dell'esportazione diventano id nuovi di Fub: le risorse
        // `r…`, il resto `o…`. Il primo elemento di un pezzo prende il suo.
        let mut rinomina: HashMap<String, String> = HashMap::new();
        for vecchio in ids(&self.risorse) {
            rinomina.insert(vecchio, nuovo_id(Specie::Risorsa)?);
        }
        for vecchio in self.elementi.iter().flat_map(|e| ids(e)) {
            if nomi.numero(&vecchio).is_none() && !rinomina.contains_key(&vecchio) {
                rinomina.insert(vecchio, nuovo_id(Specie::Oggetto)?);
            }
        }
        let cambiato = |id: &str| rinomina.get(id).cloned();
        self.risorse = rinominato(&self.risorse, &mut |id, _| Ok(cambiato(id)))?;
        let mut titoli: HashMap<String, &str> = HashMap::new();
        titoli.extend(nomi.proprio.map(|t| (vectorcraft_svg::xml_escape(id), t)));
        let mut dati: HashSet<usize> = HashSet::new();
        for testo in &mut self.elementi {
            let nuovo = rinominato(testo, &mut |id, dato| {
                let Some(k) = nomi.numero(id) else {
                    return Ok(cambiato(id));
                };
                // Il primo elemento di un pezzo è lui; gli altri, che
                // l'esportazione scrive per lo stesso oggetto, sono nuovi.
                let pezzo = nomi.pezzi[k];
                let suo = pezzo.id.as_deref().map(vectorcraft_svg::xml_escape);
                if !dato {
                    return Ok(suo);
                }
                if !dati.insert(k) {
                    return nuovo_id(Specie::Oggetto).map(Some);
                }
                let suo = match suo {
                    Some(suo) => suo,
                    None => nuovo_id(Specie::Oggetto)?,
                };
                titoli.insert(suo.clone(), &pezzo.titoli);
                Ok(Some(suo))
            })?;
            *testo = senza_segnaposto(&nuovo);
        }
        let mut legami = String::new();
        let tutto = format!("{}{}", self.risorse, self.elementi.concat());
        for (p, ns) in &self.prefissi {
            if tutto.contains(&format!("<{p}:")) || tutto.contains(&format!(" {p}:")) {
                legami.push_str(&format!(
                    " xmlns:{p}=\"{}\"",
                    vectorcraft_svg::xml_escape(ns)
                ));
            }
        }
        let id_attr = format!(" id=\"{}\"", vectorcraft_svg::xml_escape(id));
        // Un elemento solo, senza risorse e senza una sua `transform` (che
        // l'impronta non conta), prende l'id se resta un elemento del
        // formato della scena: se no l'id va su un `<g>` che lo avvolge.
        if let ([solo], true) = (&self.elementi[..], self.risorse.is_empty()) {
            let tag = inizio(solo);
            let nomi: Vec<String> = attributi(tag).into_iter().map(|(k, _)| k).collect();
            if !nomi.iter().any(|k| k == "id" || k == "transform") {
                let dopo_il_nome = tag
                    .find(|c: char| c.is_ascii_whitespace() || c == '/' || c == '>')
                    .unwrap_or(tag.len());
                let mut fuori = solo.clone();
                fuori.insert_str(dopo_il_nome, &format!("{id_attr}{legami}"));
                let fuori = con_gli_id(&fuori, &titoli, nuovo_id)?;
                if nel_formato(&fuori, id) {
                    return Ok(fuori);
                }
            }
        }
        let mut fuori = format!("<g{id_attr}{legami}");
        if self.elementi.is_empty() && self.risorse.is_empty() {
            fuori.push_str("/>");
        } else {
            fuori.push('>');
            if !self.risorse.is_empty() {
                fuori.push_str(&format!("<defs>{}</defs>", self.risorse));
            }
            fuori.push_str(&self.elementi.concat());
            fuori.push_str("</g>");
        }
        let fuori = con_gli_id(&fuori, &titoli, nuovo_id)?;
        if !nel_formato(&fuori, id) {
            return Err(format!(
                "il corpo espanso non è un elemento del formato della scena: {}",
                inizio(&fuori)
            ));
        }
        Ok(fuori)
    }
}

/// Gli elementi che non hanno mai un id (formato della scena, §4).
const SENZA_ID: [&str; 4] = ["title", "desc", "tspan", "textPath"];
/// I tag delle risorse (formato della scena, risorse).
const RISORSE: [&str; 7] = [
    "linearGradient",
    "radialGradient",
    "pattern",
    "marker",
    "clipPath",
    "mask",
    "filter",
];

/// `elemento` con un id nuovo su ogni elemento del formato che non ne ha
/// uno: la scena vuole l'id su ogni elemento che si aggiunge (formato della
/// scena, §4), e l'esportazione del motore scrive i membri di un gruppo
/// senza id. Restano senza id `title`, `desc`, `tspan` e `textPath`, ciò che
/// sta dentro una risorsa, una `defs`, i metadati o un `foreignObject`, e
/// gli elementi di un altro namespace; una risorsa fuori da una `defs`
/// prende l'id di una risorsa.
///
/// Dentro ogni elemento il cui id è in `titoli` vanno, per primi, i suoi
/// titoli.
fn con_gli_id(
    elemento: &str,
    titoli: &HashMap<String, &str>,
    nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
) -> Result<String, String> {
    let rotto = || "il corpo espanso non si legge".to_string();
    let mut fuori = String::with_capacity(elemento.len() + 32);
    // I tag aperti, e se dentro ciascuno gli id restano come sono.
    let mut aperti: Vec<bool> = Vec::new();
    let mut i = 0;
    while let Some(k) = elemento[i..].find('<') {
        let da = i + k;
        fuori.push_str(&elemento[i..da]);
        let resto = &elemento[da..];
        let a = if resto.starts_with("<!--") {
            da + resto.find("-->").ok_or_else(rotto)? + 3
        } else if resto.starts_with("<![CDATA[") {
            da + resto.find("]]>").ok_or_else(rotto)? + 3
        } else {
            fine_del_tag(elemento, da).ok_or_else(rotto)?
        };
        let tag = &elemento[da..a];
        i = a;
        if tag.starts_with("</") {
            aperti.pop().ok_or_else(rotto)?;
            fuori.push_str(tag);
            continue;
        }
        if tag.starts_with("<!") || tag.starts_with("<?") {
            fuori.push_str(tag);
            continue;
        }
        let fine_nome = tag[1..]
            .find(|c: char| c.is_ascii_whitespace() || c == '/' || c == '>')
            .map_or(tag.len(), |f| f + 1);
        let nome = &tag[1..fine_nome];
        let fermo = aperti.last().copied().unwrap_or(false);
        let risorsa = RISORSE.contains(&nome);
        let ha_id = attributi(tag).iter().any(|(k, _)| k == "id");
        let senza = !fermo
            && !ha_id
            && !nome.contains(':')
            && !SENZA_ID.contains(&nome)
            && !matches!(nome, "defs" | "metadata");
        if senza {
            let specie = if risorsa {
                Specie::Risorsa
            } else {
                Specie::Oggetto
            };
            let nuovo = vectorcraft_svg::xml_escape(&nuovo_id(specie)?);
            fuori.push_str(&tag[..fine_nome]);
            fuori.push_str(&format!(" id=\"{nuovo}\""));
            fuori.push_str(&tag[fine_nome..]);
        } else {
            fuori.push_str(tag);
        }
        let suoi = (!fermo && !titoli.is_empty())
            .then(|| attributi(tag).into_iter().find(|(k, _)| k == "id"))
            .flatten()
            .and_then(|(_, id)| titoli.get(&id))
            .filter(|t| !t.is_empty());
        if let Some(suoi) = suoi {
            if tag.ends_with("/>") {
                fuori.truncate(fuori.len() - 2);
                fuori.push_str(&format!(">{suoi}</{nome}>"));
            } else {
                fuori.push_str(suoi);
            }
        }
        if !tag.ends_with("/>") {
            aperti.push(
                fermo
                    || risorsa
                    || nome.contains(':')
                    || matches!(nome, "defs" | "metadata" | "foreignObject"),
            );
        }
    }
    fuori.push_str(&elemento[i..]);
    if !aperti.is_empty() {
        return Err(rotto());
    }
    Ok(fuori)
}

/// Vero se `elemento`, messo in un livello di un disegno di Fub, è un
/// elemento del formato della scena con l'id `id`: così la ricetta lo trova
/// alla riapertura. Ciò che sta dentro può essere estraneo: si conserva e si
/// disegna com'è.
fn nel_formato(elemento: &str, id: &str) -> bool {
    let disegno = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 1 1\"><g id=\"l00000000\" fub:layer=\"L\">{elemento}</g></svg>"
    );
    let Ok(scena) = fub_scene::read(&disegno) else {
        return false;
    };
    scena.read_only.is_empty()
        && scena.items.iter().any(|i| match i {
            fub_scene::Item::Element(e) => e.path == [0, 0] && e.id.as_deref() == Some(id),
            _ => false,
        })
}

/// Vero se `elemento` disegna qualcosa: dentro c'è un elemento che non è un
/// `g` (un tracciato, un'immagine). Un `g` con dentro solo `g` vuoti non
/// disegna niente.
fn disegna(elemento: &str) -> bool {
    elemento.match_indices('<').any(|(i, _)| {
        let nome = &elemento[i + 1..];
        let fine = nome
            .find(|c: char| c.is_ascii_whitespace() || c == '/' || c == '>')
            .unwrap_or(nome.len());
        let nome = &nome[..fine];
        !nome.is_empty() && nome != "g" && !nome.starts_with(['/', '!', '?'])
    })
}

/// Gli oggetti nascosti dentro `n` che il file aveva già, col loro id: i più
/// in alto, senza la forma che ritaglia.
fn nascosti_dentro<'a>(
    n: &'a Node,
    riscritti: &dyn Fn(NodeId) -> Option<&'a Pezzo>,
    fuori: &mut Vec<(&'a Node, &'a str)>,
) {
    let figli = n.children().into_iter().flatten();
    for c in figli.skip(usize::from(n.clips())) {
        match riscritti(c.id).and_then(|p| p.id.as_deref()) {
            Some(id) if !c.visible => fuori.push((c, id)),
            _ if !c.visible => {}
            _ => nascosti_dentro(c, riscritti, fuori),
        }
    }
}

/// Un elemento di un corpo.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Tratto {
    /// Gli indici dei figli elemento dal primo elemento del corpo (`[0]`);
    /// un `<title>` o un `<desc>` non conta.
    pub percorso: Vec<usize>,
    pub tag: String,
    pub id: Option<String>,
    /// I suoi `<title>` e `<desc>`, com'erano scritti.
    pub titoli: String,
    /// Le misure di una forma coi parametri (`fub:geom`).
    pub geom: Option<String>,
}

/// Gli elementi di `corpo`, dal primo all'ultimo, coi suoi estranei; `None`
/// se non si legge.
pub(crate) fn tratti(corpo: &str) -> Option<Vec<Tratto>> {
    let mut fuori: Vec<Tratto> = Vec::new();
    // Gli elementi aperti: il posto in `fuori` e quanti figli hanno già.
    let mut aperti: Vec<(usize, usize)> = Vec::new();
    let mut in_cima = 0;
    let mut i = 0;
    while let Some(k) = corpo[i..].find('<') {
        let da = i + k;
        let resto = &corpo[da..];
        let salto = [("<!--", "-->"), ("<![CDATA[", "]]>"), ("<?", "?>")]
            .into_iter()
            .find(|(inizio, _)| resto.starts_with(inizio));
        if let Some((_, fine)) = salto {
            i = da + resto.find(fine)? + fine.len();
            continue;
        }
        i = fine_del_tag(corpo, da)?;
        if resto.starts_with("</") {
            aperti.pop()?;
            continue;
        }
        let tag = resto[1..]
            .split(|c: char| c.is_ascii_whitespace() || c == '/' || c == '>')
            .next()?;
        let chiuso = corpo[..i].ends_with("/>");
        if matches!(tag, "title" | "desc") {
            if !chiuso {
                let fine = format!("</{tag}>");
                i += corpo[i..].find(&fine)? + fine.len();
            }
            if let Some((padre, _)) = aperti.last() {
                fuori[*padre].titoli.push_str(&corpo[da..i]);
            }
            continue;
        }
        let (mut percorso, n) = match aperti.last_mut() {
            Some((padre, n)) => (fuori[*padre].percorso.clone(), n),
            None => (Vec::new(), &mut in_cima),
        };
        percorso.push(*n);
        *n += 1;
        let (_, attr) = crate::apertura::attributi(corpo, da)?;
        if !chiuso {
            aperti.push((fuori.len(), 0));
        }
        fuori.push(Tratto {
            percorso,
            tag: tag.to_string(),
            geom: attr
                .iter()
                .find(|a| a.nome == "fub:geom")
                .map(|a| a.valore.clone()),
            id: attr.into_iter().find(|a| a.nome == "id").map(|a| a.valore),
            titoli: String::new(),
        });
    }
    aperti.is_empty().then_some(fuori)
}

/// Il tag d'apertura di un elemento, fino al `>` compreso.
fn inizio(elemento: &str) -> &str {
    match fine_del_tag(elemento, 0) {
        Some(i) => &elemento[..i],
        None => elemento,
    }
}

/// Dove finisce il tag che comincia in `da` (dopo il suo `>`), con i valori
/// fra virgolette saltati.
fn fine_del_tag(xml: &str, da: usize) -> Option<usize> {
    let b = xml.as_bytes();
    let mut i = da + 1;
    let mut virgolette: Option<u8> = None;
    while i < b.len() {
        match (virgolette, b[i]) {
            (Some(q), c) if c == q => virgolette = None,
            (Some(_), _) => {}
            (None, b'"' | b'\'') => virgolette = Some(b[i]),
            (None, b'>') => return Some(i + 1),
            _ => {}
        }
        i += 1;
    }
    None
}

/// Gli elementi figli nel tratto `dentro` di `xml`, ognuno con il suo tratto
/// intero e il suo nome; commenti, istruzioni e testo saltati. `None` per
/// un XML che non si chiude.
fn figli(
    xml: &str,
    dentro: std::ops::Range<usize>,
) -> Option<Vec<(std::ops::Range<usize>, String)>> {
    let mut fuori = Vec::new();
    let mut i = dentro.start;
    let mut aperto: Option<(usize, String)> = None;
    let mut profondita = 0usize;
    while let Some(k) = xml[i..dentro.end].find('<') {
        let da = i + k;
        let resto = &xml[da..dentro.end];
        if resto.starts_with("<!--") {
            i = da + resto.find("-->")? + 3;
            continue;
        }
        if resto.starts_with("<![CDATA[") {
            i = da + resto.find("]]>")? + 3;
            continue;
        }
        if resto.starts_with("<?") || resto.starts_with("<!") {
            i = fine_del_tag(xml, da)?;
            continue;
        }
        let a = fine_del_tag(xml, da)?;
        if a > dentro.end {
            return None;
        }
        let tag = &xml[da..a];
        if let Some(chiude) = tag.strip_prefix("</") {
            profondita = profondita.checked_sub(1)?;
            if profondita == 0 {
                let (inizio, nome) = aperto.take()?;
                if chiude.trim_end_matches('>').trim() != nome {
                    return None;
                }
                fuori.push((inizio..a, nome));
            }
        } else {
            let nome: String = tag[1..]
                .chars()
                .take_while(|c| !c.is_ascii_whitespace() && *c != '/' && *c != '>')
                .collect();
            if tag.ends_with("/>") {
                if profondita == 0 {
                    fuori.push((da..a, nome));
                }
            } else {
                if profondita == 0 {
                    aperto = Some((da, nome));
                }
                profondita += 1;
            }
        }
        i = a;
    }
    (profondita == 0).then_some(fuori)
}

/// Il contenuto dell'elemento nel tratto `r`, fra il suo tag d'apertura e
/// quello di chiusura; vuoto per un elemento che si chiude da sé.
fn contenuto(xml: &str, r: std::ops::Range<usize>) -> std::ops::Range<usize> {
    let elemento = &xml[r.clone()];
    let tag = fine_del_tag(elemento, 0).unwrap_or(elemento.len());
    if elemento[..tag].ends_with("/>") {
        return r.start + tag..r.start + tag;
    }
    match elemento.rfind("</") {
        Some(fine) if fine >= tag => r.start + tag..r.start + fine,
        _ => r.start + tag..r.start + tag,
    }
}

/// Gli attributi di un tag d'apertura, nell'ordine, con i valori come sono
/// scritti.
fn attributi(tag: &str) -> Vec<(String, String)> {
    let mut fuori = Vec::new();
    let b = tag.as_bytes();
    let mut i = tag
        .find(|c: char| c.is_ascii_whitespace())
        .unwrap_or(b.len());
    while i < b.len() {
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        let nome = i;
        while i < b.len()
            && b[i] != b'='
            && !b[i].is_ascii_whitespace()
            && b[i] != b'>'
            && b[i] != b'/'
        {
            i += 1;
        }
        if i == nome {
            i += 1;
            continue;
        }
        let k = tag[nome..i].to_string();
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        if b.get(i) != Some(&b'=') {
            continue;
        }
        i += 1;
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        let Some(&q) = b.get(i).filter(|q| **q == b'"' || **q == b'\'') else {
            break;
        };
        let Some(fine) = tag[i + 1..].find(q as char).map(|f| f + i + 1) else {
            break;
        };
        fuori.push((k, tag[i + 1..fine].to_string()));
        i = fine + 1;
    }
    fuori
}

/// Gli id che `testo` dà agli elementi, nell'ordine.
fn ids(testo: &str) -> Vec<String> {
    let mut fuori: Vec<String> = Vec::new();
    let mut da = 0;
    while let Some(i) = testo[da..].find(" id=\"") {
        let inizio = da + i + 5;
        let Some(fine) = testo[inizio..].find('"') else {
            break;
        };
        let id = &testo[inizio..inizio + fine];
        if !fuori.iter().any(|x| x == id) {
            fuori.push(id.to_string());
        }
        da = inizio + fine;
    }
    fuori
}

/// L'id nuovo al posto di uno, e se quello è dove si dà.
type Rinomina<'a> = dyn FnMut(&str, bool) -> Result<Option<String>, String> + 'a;

/// `testo` con gli id che `cambia` riscrive, dove si dà e dove si rimanda
/// (`url(#…)`, `href="#…"`), in una passata sola: un id nuovo può essere
/// uguale a uno di prima. `cambia` riceve l'id e se è dove si dà.
fn rinominato(testo: &str, cambia: &mut Rinomina<'_>) -> Result<String, String> {
    const DATO: &str = " id=\"";
    let mut fuori = String::with_capacity(testo.len());
    let mut i = 0;
    while let Some(k) = testo[i..].find([' ', '#']) {
        let da = i + k;
        let dato = testo[da..].starts_with(DATO);
        let (inizio, fini): (usize, &[char]) = if dato {
            (da + DATO.len(), &['"'])
        } else if testo[da..].starts_with('#') {
            (da + 1, &[')', '"', '\''])
        } else {
            fuori.push_str(&testo[i..=da]);
            i = da + 1;
            continue;
        };
        fuori.push_str(&testo[i..inizio]);
        i = inizio;
        let Some(fine) = testo[inizio..].find(fini) else {
            continue;
        };
        if let Some(nuovo) = cambia(&testo[inizio..inizio + fine], dato)? {
            fuori.push_str(&nuovo);
            i = inizio + fine;
        }
    }
    fuori.push_str(&testo[i..]);
    Ok(fuori)
}

/// `corpo` con gli id di `cambi` dove si danno; chi li nomina resta com'è.
pub(crate) fn solo_gli_id(corpo: &str, cambi: &HashMap<String, String>) -> String {
    let mut fuori = String::with_capacity(corpo.len());
    let mut i = 0;
    while let Some(k) = corpo[i..].find('<') {
        let tag = i + k;
        let id = crate::apertura::attributi(corpo, tag)
            .and_then(|(_, attr)| attr.into_iter().find(|a| a.nome == "id"));
        let nuovo = id.and_then(|a| Some((cambi.get(&a.valore)?, a)));
        let (fin_qui, dopo) = nuovo
            .as_ref()
            .map_or((tag + 1, tag + 1), |(_, a)| (a.valore_da, a.valore_a));
        fuori.push_str(&corpo[i..fin_qui]);
        fuori.push_str(nuovo.map_or("", |(id, _)| id));
        i = dopo;
    }
    fuori.push_str(&corpo[i..]);
    fuori
}

/// `testo` senza i `data-name` che l'esportazione dà a un segnaposto scritto
/// più volte.
fn senza_segnaposto(testo: &str) -> String {
    let nome = format!(" data-name=\"{SEGNAPOSTO}");
    let mut fuori = String::with_capacity(testo.len());
    let mut resto = testo;
    while let Some(i) = resto.find(&nome) {
        fuori.push_str(&resto[..i]);
        let dopo = &resto[i + nome.len()..];
        resto = dopo.find('"').map_or("", |f| &dopo[f + 1..]);
    }
    fuori.push_str(resto);
    fuori
}

#[cfg(test)]
mod prove {
    use super::*;

    fn conta(specie: Specie, n: &mut usize) -> Result<String, String> {
        *n += 1;
        Ok(format!("{}{:08}", specie.prefisso(), n))
    }

    #[test]
    fn un_elemento_solo_prende_l_id() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><title>x</title><g><path d="M0 0 L1 1" fill="#000000"/></g></svg>"##;
        let mut n = 0;
        let e = Pezzi::di(svg)
            .expect("si legge")
            .elemento("oa1a1a1a1", &Nomi::default(), &mut |s| conta(s, &mut n))
            .expect("un elemento");
        assert_eq!(
            e,
            r##"<path id="oa1a1a1a1" d="M0 0 L1 1" fill="#000000"/>"##
        );
    }

    #[test]
    fn le_risorse_vanno_in_un_gruppo_con_id_nuovi() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1 1"><defs><filter id="filter-1"><feOffset dx="1"/></filter></defs><g><g filter="url(#filter-1)"><path d="M0 0" xlink:title="a"/></g></g></svg>"##;
        let mut n = 0;
        let e = Pezzi::di(svg)
            .expect("si legge")
            .elemento("oa1a1a1a1", &Nomi::default(), &mut |s| conta(s, &mut n))
            .expect("un elemento");
        assert_eq!(
            e,
            r##"<g id="oa1a1a1a1" xmlns:xlink="http://www.w3.org/1999/xlink"><defs><filter id="r00000001"><feOffset dx="1"/></filter></defs><g id="o00000002" filter="url(#r00000001)"><path id="o00000003" d="M0 0" xlink:title="a"/></g></g>"##
        );
    }

    #[test]
    fn i_membri_prendono_un_id_tranne_quelli_che_non_l_hanno_mai() {
        let mut n = 0;
        let e = con_gli_id(
            r##"<g id="oa1a1a1a1"><title>t</title><text x="1"><tspan>a</tspan></text><clipPath><rect/></clipPath><metadata><x:y xmlns:x="urn:x"/></metadata><x:z xmlns:x="urn:x"><path/></x:z><path id="o12345678"/></g>"##,
            &HashMap::new(),
            &mut |s| conta(s, &mut n),
        )
        .expect("si legge");
        assert_eq!(
            e,
            r##"<g id="oa1a1a1a1"><title>t</title><text id="o00000001" x="1"><tspan>a</tspan></text><clipPath id="r00000002"><rect/></clipPath><metadata><x:y xmlns:x="urn:x"/></metadata><x:z xmlns:x="urn:x"><path/></x:z><path id="o12345678"/></g>"##
        );
        assert!(con_gli_id("<g><path/>", &HashMap::new(), &mut |s| conta(s, &mut n)).is_err());
    }

    #[test]
    fn piu_elementi_o_una_transform_vanno_in_un_gruppo() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g><path d="M0 0"/><path d="M1 1"/></g></svg>"##;
        let mut n = 0;
        let e = Pezzi::di(svg)
            .expect("si legge")
            .elemento("oa1a1a1a1", &Nomi::default(), &mut |s| conta(s, &mut n))
            .expect("un elemento");
        assert_eq!(
            e,
            r##"<g id="oa1a1a1a1"><path id="o00000001" d="M0 0"/><path id="o00000002" d="M1 1"/></g>"##
        );
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g><path transform="matrix(1 0 0 1 2 0)" d="M0 0"/></g></svg>"##;
        let e = Pezzi::di(svg)
            .expect("si legge")
            .elemento("oa1a1a1a1", &Nomi::default(), &mut |s| conta(s, &mut n))
            .expect("un elemento");
        assert_eq!(
            e,
            r##"<g id="oa1a1a1a1"><path id="o00000003" transform="matrix(1 0 0 1 2 0)" d="M0 0"/></g>"##
        );
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g/></svg>"##;
        let e = Pezzi::di(svg)
            .expect("si legge")
            .elemento("oa1a1a1a1", &Nomi::default(), &mut |s| conta(s, &mut n))
            .expect("un elemento");
        assert_eq!(e, r##"<g id="oa1a1a1a1"/>"##);
    }
}
