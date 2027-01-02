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

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use vectorcraft_doc::{Document, ForeignAttribute, LayerColor, Node, NodeId, NodeKind, Scaling};
use vectorcraft_geom::{Affine, Rect};
use vectorcraft_svg::{ExportOptions, ImageMode, ObjectIds, Styling};

use crate::id::Specie;
use crate::resto::{Estraneo, Resto};

/// I decimali delle coordinate del corpo espanso: quelli di serie
/// dell'esportazione del motore, più fini dei due della geometria di Fub
/// perché le curve cotte (angoli tondi, contorni) restino quelle.
const DECIMALI: u8 = 3;

/// Ciò che un oggetto riscritto porta con sé dal file: il suo id, i suoi
/// `<title>` e `<desc>`, com'erano scritti, e ciò che il motore non tiene.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Pezzo {
    pub id: Option<String>,
    pub titoli: String,
    pub resto: Resto,
    /// Se è una forma coi parametri, le sue misure nel file.
    pub forma: Option<Forma>,
    /// Se è un gruppo che ritaglia, l'id che il suo `clipPath` ha nel corpo: la forma che ritaglia
    /// si sceglie con quello, e riscritta resta la stessa.
    pub ritaglio: Option<String>,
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
    /// Vero per i corpi com'erano scritti prima, coi pezzi nascosti in fondo. Serve a
    /// riconoscere i pezzi di un file di allora.
    di_prima: bool,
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
        Stampo {
            doc,
            simboli,
            di_prima: false,
        }
    }

    /// Con `si`, da qui i corpi si scrivono come li scriveva Fub prima.
    pub(crate) fn come_prima(&mut self, si: bool) {
        self.di_prima = si;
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
    /// tengono il loro id, i loro titoli e il loro [`Resto`]. Uno nascosto, o
    /// una guida, va al suo posto con `display="none"`; uno che
    /// l'esportazione non scrive (una forma che ritaglia, un pezzo cotto in
    /// un altro) non ha dove metterli, e i suoi commenti vanno in fondo.
    pub(crate) fn corpo(
        &mut self,
        n: &Node,
        locale: Affine,
        id: &str,
        riscritti: &Riscritti,
        nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
    ) -> Result<Option<String>, String> {
        let corpo = self.corpo_da_leggere(n, locale, id, riscritti, nuovo_id)?;
        if let Some(corpo) = &corpo {
            collegamenti_tenuti(n, corpo)?;
        }
        Ok(corpo)
    }

    /// Come [`Stampo::corpo`], senza guardare se i collegamenti ci sono
    /// tutti: per riconoscere i pezzi di un corpo già scritto. Chi ne scrive
    /// uno chiama poi [`collegamenti_tenuti`].
    pub(crate) fn corpo_da_leggere(
        &mut self,
        n: &Node,
        locale: Affine,
        id: &str,
        riscritti: &Riscritti,
        nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
    ) -> Result<Option<String>, String> {
        self.corpo_in(n, locale, id, riscritti, nuovo_id, false)
    }

    /// Come [`Stampo::corpo`]; `in_un_altro` per il corpo di un pezzo.
    fn corpo_in(
        &mut self,
        n: &Node,
        locale: Affine,
        id: &str,
        riscritti: &Riscritti,
        nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
        in_un_altro: bool,
    ) -> Result<Option<String>, String> {
        let mut copia = n.clone();
        copia.name = None;
        senza_stato_vecchio(&mut copia);
        // Nascosto o no, il corpo è la grafica dell'oggetto: lo stato lo
        // scrive la differenza con un `set` (l'esportazione salterebbe un
        // oggetto nascosto).
        copia.visible = true;
        let mut nomi = Nomi {
            di_prima: self.di_prima,
            dentro: in_un_altro,
            ..Nomi::default()
        };
        let dentro = |id: NodeId| riscritti.get(&id).filter(|_| id != n.id);
        if let Some(pezzo) = riscritti.get(&n.id) {
            con_le_misure(&mut copia, pezzo, locale);
        }
        nomi.metti(&mut copia, &dentro, locale);
        nomi.proprio = crate::parole::con_le_parole(n, riscritti.get(&n.id));
        // Un pezzo nascosto si scrive a parte: qui prende l'id che avrà.
        for (k, _) in &nomi.nascosti {
            if nomi.pezzi[*k].id.is_none() {
                nomi.pezzi[*k].to_mut().id = Some(nuovo_id(Specie::Oggetto)?);
            }
        }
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
        let mut in_fondo = Vec::new();
        let col_posto: HashSet<NodeId> = nomi.nascosti.iter().map(|(_, c)| c.id).collect();
        for (k, c) in std::mem::take(&mut nomi.nascosti) {
            let Some(id) = nomi.pezzi[k].id.clone() else {
                continue;
            };
            // Un effetto a pixel ha cotto anche il segno del suo posto.
            match posto_vuoto(&corpo, &id) {
                Some(posto) => {
                    if let Some(suo) = self.nascosto(&c, locale, &id, riscritti, nuovo_id)? {
                        corpo.replace_range(posto, &suo);
                    } else {
                        corpo.insert_str(posto.start + 2, " display=\"none\"");
                    }
                }
                None => in_fondo.push((c, id)),
            }
        }
        // Fuori da un gruppo (in una forma composta) il posto non si tiene.
        let mut visti = Vec::new();
        nascosti_dentro(n, &dentro, &mut visti);
        visti.retain(|(c, _)| !col_posto.contains(&c.id));
        in_fondo.extend(visti.into_iter().map(|(c, id)| (c.clone(), id.to_string())));
        for (c, id) in in_fondo {
            let Some(fine) = corpo.strip_suffix("</g>").map(str::len) else {
                break;
            };
            if let Some(suo) = self.nascosto(&c, locale, &id, riscritti, nuovo_id)? {
                corpo.insert_str(fine, &suo);
            }
        }
        Ok(Some(corpo))
    }

    /// Il pezzo nascosto `n`, scritto con `display="none"`: nel corpo non si
    /// vede, e chi lo nomina lo trova. `None` se non disegna niente.
    fn nascosto(
        &mut self,
        n: &Node,
        locale: Affine,
        id: &str,
        riscritti: &Riscritti,
        nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
    ) -> Result<Option<String>, String> {
        let mut n = Cow::Borrowed(n);
        let mut stato = String::from(" display=\"none\"");
        if let NodeKind::Path { guide: true, .. } = n.kind {
            // L'esportazione salta le guide: si scrive il tracciato.
            if let NodeKind::Path { guide, .. } = &mut n.to_mut().kind {
                *guide = false;
            }
            stato = format!(" fub:guide=\"true\"{stato}");
        }
        let Some(mut suo) = self.corpo_in(&n, locale, id, riscritti, nuovo_id, true)? else {
            return Ok(None);
        };
        let tag = inizio(&suo).len();
        let dove = tag - if suo[..tag].ends_with("/>") { 2 } else { 1 };
        if stato.contains("fub:") && !suo[..tag].contains(" xmlns:fub=") {
            stato.insert_str(0, &format!(" xmlns:fub=\"{}\"", fub_scene::FUB_NS));
        }
        suo.insert_str(dove, &stato);
        Ok(Some(suo))
    }
}

/// Rifiuta un `corpo` di `n` a cui manca un collegamento che `n` ha dentro: la
/// foratura del gruppo scioglie i gruppi interni e un effetto a pixel li cuoce in
/// un'immagine, e la destinazione resterebbe soltanto nella ricetta, dove gli
/// altri programmi e la ricerca del vault non la leggono.
pub(crate) fn collegamenti_tenuti(n: &Node, corpo: &str) -> Result<(), String> {
    fn raccogli<'a>(n: &'a Node, fuori: &mut HashMap<&'a str, usize>) {
        if let Some(url) = n.url() {
            *fuori.entry(url).or_default() += 1;
        }
        for c in n.children().into_iter().flatten() {
            raccogli(c, fuori);
        }
    }
    let mut attesi = HashMap::new();
    raccogli(n, &mut attesi);
    for (url, quanti) in attesi {
        let href = format!(" xlink:href=\"{}\"", vectorcraft_svg::xml_escape(url));
        let scritti = (corpo.split("<a ").skip(1))
            .filter(|t| t.split('>').next().is_some_and(|tag| tag.contains(&href)))
            .count();
        if scritti < quanti {
            return Err(format!(
                "così il collegamento a «{url}» sparirebbe dal file: togli il collegamento, o applica il comando agli altri oggetti"
            ));
        }
    }
    Ok(())
}

/// Vero per un oggetto che l'esportazione salta: nascosto, o una guida.
fn non_esce(n: &Node) -> bool {
    !n.visible || matches!(n.kind, NodeKind::Path { guide: true, .. })
}

/// Dove `corpo` ha il `<g>` vuoto che tiene il posto del pezzo nascosto `id`.
fn posto_vuoto(corpo: &str, id: &str) -> Option<std::ops::Range<usize>> {
    let testa = format!("<g id=\"{}\"", vectorcraft_svg::xml_escape(id));
    ["></g>", "/>"].iter().find_map(|coda| {
        let segno = format!("{testa}{coda}");
        corpo.find(&segno).map(|i| i..i + segno.len())
    })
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
    pezzi: Vec<Cow<'a, Pezzo>>,
    /// L'oggetto intero.
    proprio: Option<Cow<'a, Pezzo>>,
    /// I pezzi nascosti di cui un `<g>` vuoto tiene il posto, col numero del
    /// segnaposto.
    nascosti: Vec<(usize, Node)>,
    /// Come [`Stampo::di_prima`].
    di_prima: bool,
    /// Il corpo va dentro un altro: può essere un elemento estraneo.
    dentro: bool,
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
        let col_posto = !self.di_prima && matches!(n.kind, NodeKind::Group { .. });
        for (i, c) in n.children_mut().into_iter().flatten().enumerate() {
            let c = Arc::make_mut(c);
            let pezzo = riscritti(c.id).filter(|_| !(ritaglia && i == 0));
            // Uno nascosto che il file non aveva (le sorgenti di una pittura
            // dinamica) sta solo nella ricetta.
            if let Some(p) = pezzo.filter(|_| col_posto && non_esce(c)) {
                // Titoli e attributi li scrive il corpo del pezzo.
                self.nascosti.push((self.pezzi.len(), c.clone()));
                let posto = Pezzo {
                    id: p.id.clone(),
                    resto: Resto {
                        prima: p.resto.prima.clone(),
                        ..Resto::default()
                    },
                    ..Pezzo::default()
                };
                let vuoto = NodeKind::Group {
                    children: Vec::new(),
                    clip: false,
                };
                *c = Node::new(c.id, vuoto);
                c.name = Some(format!("{SEGNAPOSTO}{}", self.pezzi.len()));
                self.pezzi.push(Cow::Owned(posto));
                continue;
            }
            if let Some(p) = pezzo {
                con_le_misure(c, p, locale);
            }
            // Un testo esce in contorni: le sue parole vanno in un titolo.
            let suo = match ritaglia && i == 0 {
                true => None,
                false => crate::parole::con_le_parole(c, pezzo),
            };
            c.name = suo.map(|p| {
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

    /// Di ogni `clipPath` dell'esportazione che il file aveva già, l'id che aveva lì.
    fn ritagli_tenuti(&self, nomi: &Nomi<'_>) -> HashMap<String, String> {
        let mut pezzi: Vec<&Pezzo> = nomi.pezzi.iter().map(AsRef::as_ref).collect();
        let intero = pezzi.len();
        pezzi.extend(nomi.proprio.as_deref());
        if pezzi.iter().all(|p| p.ritaglio.is_none()) {
            return HashMap::new();
        }
        let scritti = tratti(&format!("<g>{}</g>", self.elementi.concat())).unwrap_or_default();
        let di_chi = scritti.iter().enumerate().map(|(i, t)| {
            let suo = t.id.as_deref().and_then(|id| nomi.numero(id));
            (suo.or((i == 0).then_some(intero)), t.ritaglio.as_deref())
        });
        ritagli_di(di_chi)
            .into_iter()
            .filter_map(|(k, risorsa)| Some((risorsa.to_string(), pezzi.get(k)?.ritaglio.clone()?)))
            .collect()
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
        let mut tenuti = self.ritagli_tenuti(nomi);
        for vecchio in ids(&self.risorse) {
            let nuovo = match tenuti.remove(&vecchio) {
                Some(suo) => suo,
                None => nuovo_id(Specie::Risorsa)?,
            };
            rinomina.insert(vecchio, nuovo);
        }
        for vecchio in self.elementi.iter().flat_map(|e| ids(e)) {
            if nomi.numero(&vecchio).is_none() && !rinomina.contains_key(&vecchio) {
                rinomina.insert(vecchio, nuovo_id(Specie::Oggetto)?);
            }
        }
        let cambiato = |id: &str| rinomina.get(id).cloned();
        self.risorse = rinominato(&self.risorse, &mut |id, _| Ok(cambiato(id)))?;
        let mut suoi: HashMap<String, Cow<'_, Pezzo>> = HashMap::new();
        if let Some(p) = &nomi.proprio {
            // I suoi commenti di prima stanno fuori da lui: restano nel file.
            let mut intero = Pezzo {
                forma: None,
                ..p.as_ref().clone()
            };
            intero.resto.prima.clear();
            // Uscito dal gruppo, un pezzo con una classe o un `data-*` non
            // sarebbe più un oggetto del disegno.
            if !nomi.dentro {
                let ammesso = |a: &Estraneo| a.nome.contains(':');
                intero.resto.attributi.retain(ammesso);
            }
            suoi.insert(vectorcraft_svg::xml_escape(id), Cow::Owned(intero));
        }
        let mut dati: HashSet<usize> = HashSet::new();
        for testo in &mut self.elementi {
            let nuovo = rinominato(testo, &mut |id, dato| {
                let Some(k) = nomi.numero(id) else {
                    return Ok(cambiato(id));
                };
                // Il primo elemento di un pezzo è lui; gli altri, che
                // l'esportazione scrive per lo stesso oggetto, sono nuovi.
                let pezzo = &nomi.pezzi[k];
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
                suoi.insert(suo.clone(), Cow::Borrowed(pezzo.as_ref()));
                Ok(Some(suo))
            })?;
            *testo = forme_in_path(&senza_segnaposto(&nuovo));
        }
        // I commenti di un pezzo che non si scrive.
        let orfani: String = nomi
            .pezzi
            .iter()
            .enumerate()
            .filter(|(k, _)| !dati.contains(k))
            .map(|(_, p)| format!("{}{}", p.resto.prima, p.resto.coda))
            .collect();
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
        let mut aggiunti: Vec<&str> = Vec::new();
        for a in suoi.values().flat_map(|p| &p.resto.attributi) {
            let (Some((p, _)), Some(ns)) = (a.nome.split_once(':'), &a.ns) else {
                continue;
            };
            if !aggiunti.contains(&p) && !legami.contains(&format!(" xmlns:{p}=")) {
                aggiunti.push(p);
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
        if let ([solo], true) = (
            &self.elementi[..],
            self.risorse.is_empty() && orfani.is_empty(),
        ) {
            let tag = inizio(solo);
            let chiavi: Vec<String> = attributi(tag).into_iter().map(|(k, _)| k).collect();
            if !chiavi.iter().any(|k| k == "id" || k == "transform") {
                let dopo_il_nome = tag
                    .find(|c: char| c.is_ascii_whitespace() || c == '/' || c == '>')
                    .unwrap_or(tag.len());
                let mut fuori = solo.clone();
                fuori.insert_str(dopo_il_nome, &format!("{id_attr}{legami}"));
                let fuori = con_gli_id(&fuori, &suoi, nuovo_id)?;
                if nomi.dentro || nel_formato(&fuori, id) {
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
            fuori.push_str(&orfani);
            fuori.push_str("</g>");
        }
        let fuori = con_gli_id(&fuori, &suoi, nuovo_id)?;
        if !nomi.dentro && !nel_formato(&fuori, id) {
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
/// Ogni elemento il cui id è in `suoi` riprende i titoli, per primi dentro di
/// lui, i commenti, e gli attributi che non ha già.
fn con_gli_id(
    elemento: &str,
    suoi: &HashMap<String, Cow<'_, Pezzo>>,
    nuovo_id: &mut dyn FnMut(Specie) -> Result<String, String>,
) -> Result<String, String> {
    let rotto = || "il corpo espanso non si legge".to_string();
    let mut fuori = String::with_capacity(elemento.len() + 32);
    // I tag aperti: se dentro ciascuno gli id restano come sono, e i
    // commenti che vanno in fondo.
    let mut aperti: Vec<(bool, &str)> = Vec::new();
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
            let (_, coda) = aperti.pop().ok_or_else(rotto)?;
            fuori.push_str(coda);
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
        let fermo = aperti.last().is_some_and(|(fermo, _)| *fermo);
        let risorsa = RISORSE.contains(&nome);
        let scritti = attributi(tag);
        let suo_id = scritti.iter().find(|(k, _)| k == "id").map(|(_, id)| id);
        let suo = suo_id.filter(|_| !fermo).and_then(|id| suoi.get(id));
        if let Some(suo) = suo {
            fuori.push_str(&suo.resto.prima);
        }
        let senza = !fermo
            && suo_id.is_none()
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
        let mut coda = "";
        if let Some(suo) = suo {
            let chiuso = tag.ends_with("/>");
            let fine = if chiuso { "/>" } else { ">" };
            fuori.truncate(fuori.len() - fine.len());
            for a in &suo.resto.attributi {
                if !scritti.iter().any(|(k, _)| *k == a.nome) {
                    let valore = vectorcraft_svg::xml_escape(&a.valore);
                    fuori.push_str(&format!(" {}=\"{valore}\"", a.nome));
                }
            }
            if !chiuso {
                coda = &suo.resto.coda;
                fuori.push_str(&format!(">{}", suo.titoli));
            } else if suo.titoli.is_empty() && suo.resto.coda.is_empty() {
                fuori.push_str(fine);
            } else {
                fuori.push_str(&format!(">{}{}</{nome}>", suo.titoli, suo.resto.coda));
            }
        }
        if !tag.ends_with("/>") {
            let fermo = fermo
                || risorsa
                || nome.contains(':')
                || matches!(nome, "defs" | "metadata" | "foreignObject");
            aperti.push((fermo, coda));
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
    pub resto: Resto,
    /// Le misure di una forma coi parametri (`fub:geom`).
    pub geom: Option<String>,
    /// `display="none"`.
    pub nascosto: bool,
    /// La matrice con cui si dipinge, e vero se la dice il suo `style`; `None` se non si legge.
    pub propria: (Option<Affine>, bool),
    /// L'id che un `<use>` ripete.
    pub usa: Option<String>,
    /// L'id del `clipPath` che lo ritaglia.
    pub ritaglio: Option<String>,
}

impl Tratto {
    /// Il suo attributo `class`.
    pub(crate) fn classi(&self) -> &str {
        let mut suoi = self.resto.attributi.iter();
        suoi.find(|a| a.nome == "class")
            .map_or("", |a| a.valore.as_str())
    }
}

/// Il `clipPath` di ogni oggetto di un corpo: `elementi` dà, nell'ordine del documento, di chi
/// è ogni elemento (se è il primo di un oggetto) e l'id del ritaglio che porta. L'oggetto può
/// portarlo su un `<g>` dentro di lui (il gruppo intero, o uno con un effetto), sempre prima dei
/// suoi pezzi. Uno scritto più volte vale la prima.
pub(crate) fn ritagli_di<'a, K: Copy + Eq + std::hash::Hash>(
    elementi: impl IntoIterator<Item = (Option<K>, Option<&'a str>)>,
) -> Vec<(K, &'a str)> {
    let mut visti = HashSet::new();
    let mut aperto = None;
    let mut fuori = Vec::new();
    for (di_chi, ritaglio) in elementi {
        aperto = di_chi.or(aperto);
        if let Some(r) = ritaglio {
            fuori.extend(aperto.take().filter(|k| visti.insert(*k)).map(|k| (k, r)));
        }
    }
    fuori
}

/// Gli elementi di `corpo`, dal primo all'ultimo, coi suoi estranei; `None`
/// se non si legge.
pub(crate) fn tratti(corpo: &str) -> Option<Vec<Tratto>> {
    tratti_e_commenti(corpo).map(|(tratti, _)| tratti)
}

/// Come [`tratti`], coi commenti che `corpo` ha dopo il suo ultimo elemento.
///
/// Un commento è dell'elemento che lo segue; senza, è in fondo a chi lo
/// contiene. Quelli fra le parole di un testo sono in fondo al testo: le sue
/// righe non si riscrivono.
pub(crate) fn tratti_e_commenti(corpo: &str) -> Option<(Vec<Tratto>, String)> {
    let mut fuori: Vec<Tratto> = Vec::new();
    // Gli elementi aperti: il posto in `fuori` e quanti figli hanno già.
    let mut aperti: Vec<(usize, usize)> = Vec::new();
    // I commenti che aspettano il prossimo elemento, in cima e in ogni aperto.
    let mut attesa = vec![String::new()];
    let mut legami: HashMap<String, String> = HashMap::new();
    let mut in_cima = 0;
    let mut i = 0;
    while let Some(k) = corpo[i..].find('<') {
        let da = i + k;
        let resto = &corpo[da..];
        let salto = [("<!--", "-->"), ("<![CDATA[", "]]>"), ("<?", "?>")]
            .into_iter()
            .find(|(inizio, _)| resto.starts_with(inizio));
        if let Some((segno, fine)) = salto {
            i = da + resto.find(fine)? + fine.len();
            if segno == "<!--" {
                let mut testi = aperti.iter().map(|(k, _)| *k);
                match testi.find(|k| fuori[*k].tag == "text") {
                    Some(k) => fuori[k].resto.coda.push_str(&corpo[da..i]),
                    None => attesa.last_mut()?.push_str(&corpo[da..i]),
                }
            }
            continue;
        }
        i = fine_del_tag(corpo, da)?;
        if resto.starts_with("</") {
            let (k, _) = aperti.pop()?;
            fuori[k].resto.coda.push_str(&attesa.pop()?);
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
        for a in &attr {
            if let Some(p) = a.nome.strip_prefix("xmlns:") {
                legami.insert(p.to_string(), a.valore.clone());
            }
        }
        let resto = Resto {
            attributi: Resto::degli_attributi(&attr, &legami),
            prima: std::mem::take(attesa.last_mut()?),
            coda: String::new(),
        };
        if !chiuso {
            aperti.push((fuori.len(), 0));
            attesa.push(String::new());
        }
        // Un riquadro che si riempie (`viewBox`) stira ciò che ha dentro.
        let riempie = matches!(tag, "svg" | "symbol")
            && (attr.iter())
                .any(|a| a.nome == "preserveAspectRatio" && a.valore.trim().starts_with("none"));
        let propria = match crate::trasformazioni_css::dello_stile(&attr) {
            _ if riempie => (None, true),
            letta => letta,
        };
        fuori.push(Tratto {
            percorso,
            tag: tag.to_string(),
            propria,
            usa: attr
                .iter()
                .find(|a| matches!(a.nome.as_str(), "href" | "xlink:href"))
                .filter(|_| tag == "use")
                .and_then(|a| a.valore.strip_prefix('#'))
                .map(str::to_string),
            nascosto: attr
                .iter()
                .any(|a| a.nome == "display" && a.valore == "none"),
            geom: attr
                .iter()
                .find(|a| a.nome == "fub:geom")
                .map(|a| a.valore.clone()),
            ritaglio: attr
                .iter()
                .find(|a| a.nome == "clip-path")
                .and_then(|a| a.valore.strip_prefix("url(#")?.strip_suffix(')'))
                .map(str::to_string),
            id: attr.into_iter().find(|a| a.nome == "id").map(|a| a.valore),
            titoli: String::new(),
            resto,
        });
    }
    let dopo = attesa.pop()?;
    aperti.is_empty().then_some((fuori, dopo))
}

/// `testo` con ogni forma coi parametri di Fub scritta come `<path>`:
/// l'esportazione ne fa `<line>`, `<polyline>`, `<polygon>` o `<rect>`, e lì
/// la scena non legge più il connettore, il poligono o la stella.
fn forme_in_path(testo: &str) -> String {
    let mut fuori = String::with_capacity(testo.len());
    let mut i = 0;
    while let Some(k) = testo[i..].find('<') {
        let da = i + k;
        fuori.push_str(&testo[i..da]);
        let Some(a) = fine_del_tag(testo, da) else {
            i = da;
            break;
        };
        let tag = &testo[da..a];
        i = a;
        let Some((vecchio, nuovo)) = forma_in_path(tag) else {
            fuori.push_str(tag);
            continue;
        };
        fuori.push_str(&nuovo);
        let chiude = format!("</{vecchio}>");
        if !tag.ends_with("/>") {
            if let Some(f) = testo[i..].find(&chiude) {
                fuori.push_str(&testo[i..i + f]);
                fuori.push_str("</path>");
                i += f + chiude.len();
            }
        }
    }
    fuori.push_str(&testo[i..]);
    fuori
}

/// Il tag d'apertura di una forma coi parametri come `<path>`, e il nome che
/// aveva.
fn forma_in_path(tag: &str) -> Option<(&str, String)> {
    let attr = attributi(tag);
    let valore = |nome: &str| Some(attr.iter().find(|(k, _)| k == nome)?.1.as_str());
    valore("fub:shape")?;
    let nome = ["line", "polyline", "polygon", "rect"]
        .into_iter()
        .find(|n| {
            tag[1..]
                .strip_prefix(n)
                .is_some_and(|r| r.starts_with([' ', '/', '>']))
        })?;
    let (d, via): (String, &[&str]) = match nome {
        "line" => {
            let [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map(|k| valore(k).unwrap_or("0"));
            (format!("M{x1} {y1} L{x2} {y2}"), &["x1", "y1", "x2", "y2"])
        }
        "rect" => {
            if valore("rx").is_some() || valore("ry").is_some() {
                return None;
            }
            let numero = |k| valore(k).unwrap_or("0").parse::<f64>().ok();
            let (x, y) = (numero("x")?, numero("y")?);
            let (w, h) = (numero("width")?, numero("height")?);
            let [x2, y2] = [x + w, y + h].map(|v| (v * 1000.0).round() / 1000.0);
            (
                format!("M{x} {y} L{x2} {y} L{x2} {y2} L{x} {y2} Z"),
                &["x", "y", "width", "height"],
            )
        }
        _ => {
            let punti: Vec<String> = valore("points")?
                .split_ascii_whitespace()
                .map(|p| p.replace(',', " "))
                .collect();
            let fine = if nome == "polygon" { " Z" } else { "" };
            (format!("M{}{fine}", punti.join(" L")), &["points"])
        }
    };
    let mut fuori = String::from("<path");
    let mut scritto = false;
    for (k, v) in &attr {
        if !via.contains(&k.as_str()) {
            fuori.push_str(&format!(" {k}=\"{v}\""));
        } else if !scritto {
            fuori.push_str(&format!(" d=\"{d}\""));
            scritto = true;
        }
    }
    fuori.push_str(if tag.ends_with("/>") { "/>" } else { ">" });
    Some((nome, fuori))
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
pub(crate) fn fine_del_tag(xml: &str, da: usize) -> Option<usize> {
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
