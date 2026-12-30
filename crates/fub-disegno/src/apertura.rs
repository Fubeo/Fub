//! Aprire un disegno nel motore: dal testo del file alla copia che i gesti
//! modificano.
//!
//! 1. `fub_scene::read` legge la scena: gli elementi di Fub con il loro
//!    percorso, il ruolo e lo span, e se il documento si può modificare.
//! 2. Una **copia del testo per l'import**, mai scritta nel file: ogni
//!    elemento candidato senza id riceve `id="fubtmp-<n>"`, così il motore
//!    gli dà un nome; ai candidati si tolgono le etichette che il motore
//!    preferirebbe all'id come nome (`data-name`, `aria-label`,
//!    `inkscape:label`, `serif:id`); i livelli di Fub ricevono
//!    `data-vc-layer`, così nel motore sono livelli e non gruppi.
//! 3. `vectorcraft-svg` importa la copia; [`crate::mappa`] lega ogni oggetto
//!    del motore all'elemento di Fub dello stesso nome. Ciò che non torna è
//!    una parte non mappata ([`crate::perdite`]).
//!
//! L'import cuoce nella geometria del motore tutte le `transform`: per
//! scrivere una `transform` nuova la differenza ha bisogno della matrice da
//! ogni elemento al documento del motore, che si calcola qui dagli attributi
//! (`transform` di ogni antenato, `viewBox`, `width`, `height` e
//! `preserveAspectRatio` della radice, con le unità come le legge il motore).

use std::collections::HashSet;
use std::sync::Arc;

use fub_abi::{DrawingLoss, DrawingLossKind};
use fub_scene::{Item, ReadOnly, Role};
use vectorcraft_doc::{Document, LayerColor, Node, NodeKind, WidthProfile};
use vectorcraft_geom::Affine;

use crate::campioni::{self, CampioniDelFile};
use crate::mappa::{Elemento, Mappa};
use crate::perdite::{self, Perdite};
use crate::ricetta;

/// Il prefisso degli id sintetici della copia per l'import.
pub const PREFISSO_SINTETICO: &str = "fubtmp-";

/// Il motivo della carta che la copia per l'import lascia fuori dal motore
/// (vedi `carta_da_togliere`): non è una perdita, la carta non si modifica.
pub const CARTA_FUORI: &str = "la carta resta fuori dal motore: i livelli di Fub sono la cima";

/// La copia del disegno nel motore a una revisione del testo.
pub(crate) struct Copia {
    /// La revisione del testo da cui viene.
    pub revisione: u64,
    /// Il documento si può modificare (`fub_scene` lo dice): altrimenti ogni
    /// gesto è `unsupported`.
    pub modificabile: bool,
    /// Il documento del motore com'era all'import: dopo ogni gesto la
    /// sessione torna qui, perché lo stato vero è il file.
    pub documento: Arc<Document>,
    /// Oggetti del motore ↔ elementi di Fub.
    pub mappa: Mappa,
    /// Le parti che il motore non sa modificare.
    pub perdite: Vec<DrawingLoss>,
    /// Dallo spazio della radice (le coordinate della scena) al documento
    /// del motore.
    pub radice: Affine,
    /// I campioni del file, che il motore ha come campioni globali.
    pub campioni: CampioniDelFile,
    /// Le tavole del file, che il motore ha come sue tavole.
    pub tavole: crate::tavole::Tavole,
    /// I simboli del file, che il motore ha come suoi simboli.
    pub simboli: crate::simboli::Simboli,
    /// Le guide del file, che il motore ha come sue guide.
    pub guide: crate::guide::GuideAperte,
}

impl Copia {
    /// Quanti elementi il motore sa modificare.
    pub fn mappati(&self) -> u32 {
        u32::try_from(self.mappa.mappati()).unwrap_or(u32::MAX)
    }

    /// Quanti elementi non tornano nella mappa.
    pub fn non_mappati(&self) -> u32 {
        u32::try_from(self.mappa.non_mappati()).unwrap_or(u32::MAX)
    }
}

/// Perché un testo non diventa una copia.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum ErroreApertura {
    /// Il testo non è un SVG che `fub_scene` sa leggere.
    Scena(String),
    /// Il motore è andato in panico durante l'import.
    Panico(String),
}

impl std::fmt::Display for ErroreApertura {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ErroreApertura::Scena(m) => write!(f, "il disegno non si legge: {m}"),
            ErroreApertura::Panico(m) => {
                write!(f, "il motore si è fermato aprendo il disegno: {m}")
            }
        }
    }
}

/// La copia del testo `testo` alla revisione `revisione`.
///
/// Un errore di `fub_scene` (XML rotto, radice che non è `svg`) è un errore;
/// un import che il motore rifiuta no: la copia si apre vuota, ogni elemento
/// è non mappato e nessun gesto passa.
pub(crate) fn importa(testo: &str, revisione: u64) -> Result<Copia, ErroreApertura> {
    let scena = fub_scene::read(testo).map_err(|e| ErroreApertura::Scena(e.to_string()))?;
    let mut perdite = Perdite::nuove();
    let mut modificabile = scena.editable();
    if !scena.read_only.is_empty() {
        let motivi: Vec<&str> = scena
            .read_only
            .iter()
            .map(|r| motivo_sola_lettura(*r))
            .collect();
        perdite.aggiungi(
            "svg",
            DrawingLossKind::Unsupported,
            format!("sola lettura: {}", motivi.join("; ")),
        );
    } else if !modificabile {
        perdite.aggiungi(
            "svg",
            DrawingLossKind::Unsupported,
            "non è un disegno di Fub: si guarda soltanto",
        );
    }

    let radice = scena.items.iter().find_map(|i| match i {
        Item::Root(r) => Some(r.span.bytes[0]),
        _ => None,
    });
    let base = radice
        .and_then(|at| attributi(testo, at))
        .map_or(Affine::IDENTITY, |(_, a)| matrice_della_radice(&a));
    let mut elementi = elementi(testo, &scena.items, base);
    let (mut campioni_del_file, usi) = campioni::leggi(testo, &scena.items);
    let (copia_testo, _, profili) = copia_per_l_import(testo, &mut elementi, &scena.items);
    let senza_carta = elementi.iter().any(|e| e.motivo == Some(CARTA_FUORI));

    let documento = if elementi.is_empty() && scena.items.len() <= 1 {
        // Niente da importare: una scena troncata o vuota.
        Document::new(0.0, 0.0)
    } else {
        match vectorcraft_engine::guard::catch_panic(|| {
            vectorcraft_svg::import_with_report(&copia_testo)
        }) {
            Ok(Ok((doc, _avvisi))) => doc,
            Ok(Err(errore)) => {
                for e in elementi.iter_mut().filter(|e| e.motivo.is_none()) {
                    e.motivo = Some("il motore non apre il file");
                }
                perdite.aggiungi(
                    "svg",
                    DrawingLossKind::Unsupported,
                    format!("il motore non apre il file: {errore}"),
                );
                Document::new(0.0, 0.0)
            }
            Err(panico) => return Err(ErroreApertura::Panico(panico)),
        }
    };
    let mut documento = documento;
    let mut simboli = crate::simboli::leggi(&scena.items, base, &mut documento);
    let legate = crate::simboli::istanze_legate(&scena.items, &simboli, &documento);
    simboli.segna_usati_da_altri(&scena.items, &legate);
    for e in elementi.iter_mut().filter(|e| legate.contains(&e.percorso)) {
        e.motivo = None;
    }
    let tavole = crate::tavole::leggi(testo, &scena.items, base, &mut documento);
    gruppi_di_fub(&elementi, &mut documento);
    livelli_vuoti(&elementi, &mut documento);
    if senza_carta {
        cima_vuota_via(&elementi, &mut documento);
    }
    // Le ricette dopo l'import, prima della mappa: gli elementi dentro un
    // oggetto rifatto restano fuori dalla mappa.
    let (ricette, sola_lettura) = ricetta::leggi(
        testo,
        &scena.items,
        &mut elementi,
        base,
        &mut documento,
        &mut perdite,
    );
    if let Some(motivo) = sola_lettura {
        if modificabile {
            perdite.aggiungi(
                "svg",
                DrawingLossKind::Unsupported,
                format!("sola lettura: {motivo}"),
            );
        }
        modificabile = false;
    }
    let mut mappa = Mappa::nuova(elementi, &mut documento);
    crate::profilo::motore::sui_contorni(&mappa, &profili, &mut documento);
    spazi_fra_le_righe(&mappa, &mut documento);
    testi_in_area(&mappa, &mut documento);
    testi_verticali(&mappa, &mut documento);
    angoli_dei_riquadri(&mappa, &mut documento);
    crate::ricetta::nomi_di_ruolo(&ricette, &mut documento);
    mappa.ricette = ricette;
    mappa.leggi_il_resto(testo, &scena.items, &mut documento);
    mappa.lega_le_facce(&documento);
    mappa.lega_i_ritagli(&documento);
    campioni_del_file.coperti =
        campioni::nel_motore(&campioni_del_file, &usi, &mappa, &mut documento);
    let guide = crate::guide::leggi(testo, &scena.items, base, &mappa, &tavole, &mut documento);
    // Le quote scrivono la misura della scena, dove 96 unità sono un pollice.
    documento.dimension_px =
        Some(crate::gesti::forme::scala(base)).filter(|k| k.is_finite() && *k > 0.0);
    perdite::classifica(&mut perdite, testo, &scena.items, &mappa);
    Ok(Copia {
        revisione,
        modificabile,
        documento: Arc::new(documento),
        mappa,
        perdite: perdite.in_elenco(),
        radice: base,
        campioni: campioni_del_file,
        tavole,
        simboli,
        guide,
    })
}

/// I livelli del motore che per Fub sono gruppi tornano gruppi. Il lettore
/// SVG del motore fa livelli i `<g id>` quando sono tutto ciò che la radice
/// contiene, e sottolivelli i `<g>` dentro un livello marcati
/// `inkscape:groupmode="layer"`; per `fub_scene` (e per il client) sono
/// gruppi come gli altri, che la Selezione sceglie, sposta e gira e che
/// ricevono la loro `transform`, mentre un livello del motore no.
///
/// Diventa gruppo un livello del motore che non ha opzioni da livello
/// (modello, stampa, anteprima, immagini sbiadite) e non è un livello di
/// Fub, quando ha il nome di un elemento di Fub o sta dentro uno che
/// diventa gruppo: stessi figli, stessa maschera, stessa visibilità e
/// blocco, quindi il motore lo disegna uguale. In cima serve un livello che
/// li tenga: se un livello in cima diventa gruppo e tutti gli altri possono,
/// vanno tutti, in ordine, in un livello nuovo senza nome, che sta per la
/// radice come quello che l'import crea quando la radice non ha solo
/// livelli. Con un livello di Fub in cima la cima resta com'è.
fn gruppi_di_fub(elementi: &[Elemento], doc: &mut Document) {
    let regole = Sciogli {
        gruppi: elementi
            .iter()
            .filter(|e| e.ruolo != Role::Layer && e.motivo.is_none() && !e.nome.is_empty())
            .map(|e| e.nome.as_str())
            .collect(),
        livelli: elementi
            .iter()
            .filter(|e| e.ruolo == Role::Layer && !e.nome.is_empty())
            .map(|e| e.nome.as_str())
            .collect(),
    };
    if regole.gruppi.is_empty() {
        return;
    }
    let in_cima = doc.layers.iter().any(|l| regole.diventa(l, false))
        && doc.layers.iter().all(|l| regole.diventa(l, true));
    for l in doc.layers.iter_mut() {
        if in_cima {
            regole.applica(l, true);
        } else if l
            .children()
            .is_some_and(|f| f.iter().any(|c| regole.serve(c, false)))
        {
            // Un livello in cima resta livello: fuori da un livello il
            // motore non tiene niente.
            if let Some(figli) = Arc::make_mut(l).children_mut() {
                for c in figli.iter_mut() {
                    regole.applica(c, false);
                }
            }
        }
    }
    if in_cima {
        let figli = std::mem::take(&mut doc.layers);
        let mut radice = Node::layer(doc.alloc_id(), "", LayerColor::Preset(0));
        if let Some(dove) = radice.children_mut() {
            *dove = figli;
        }
        doc.layers.push(Arc::new(radice));
    }
}

/// Le regole di [`gruppi_di_fub`]: i nomi degli elementi di Fub che non
/// sono livelli e di quelli che lo sono.
struct Sciogli<'a> {
    gruppi: HashSet<&'a str>,
    livelli: HashSet<&'a str>,
}

impl Sciogli<'_> {
    /// Vero se il livello `n` diventa gruppo; `dentro`: sta in un gruppo,
    /// dove un livello non può stare.
    fn diventa(&self, n: &Node, dentro: bool) -> bool {
        let nome = n.name.as_deref().unwrap_or("");
        matches!(
            n.kind,
            NodeKind::Layer {
                template: false,
                printable: true,
                preview: true,
                dim_images: None,
                ..
            }
        ) && !self.livelli.contains(nome)
            && (dentro || self.gruppi.contains(nome))
    }

    /// Vero se `n` o qualcosa sotto di lui diventa gruppo.
    fn serve(&self, n: &Node, dentro: bool) -> bool {
        let diventa = self.diventa(n, dentro);
        let gruppo = diventa || matches!(n.kind, NodeKind::Group { .. });
        diventa
            || n.children()
                .is_some_and(|figli| figli.iter().any(|c| self.serve(c, gruppo)))
    }

    /// Fa gruppi i livelli di `n` e sotto di lui; tocca (e copia) solo i
    /// rami che cambiano.
    fn applica(&self, n: &mut Arc<Node>, dentro: bool) {
        if !self.serve(n, dentro) {
            return;
        }
        let diventa = self.diventa(n, dentro);
        let n = Arc::make_mut(n);
        if diventa {
            if let NodeKind::Layer { children, clip, .. } = &mut n.kind {
                let (children, clip) = (std::mem::take(children), *clip);
                n.kind = NodeKind::Group { children, clip };
            }
        }
        let gruppo = matches!(n.kind, NodeKind::Group { .. });
        if let Some(figli) = n.children_mut() {
            for c in figli.iter_mut() {
                self.applica(c, gruppo);
            }
        }
    }
}

/// I livelli di Fub che l'import non porta nel motore diventano livelli
/// vuoti del motore con il loro nome, perché ci si possa disegnare: il
/// lettore SVG del motore toglie i gruppi senza figli, e un disegno nuovo
/// comincia proprio con un livello vuoto. Solo i livelli sotto la radice;
/// ognuno va sotto il livello del motore del primo livello di Fub che lo
/// segue, se c'è, altrimenti in cima. Uno nascosto resta nascosto; quelli
/// bloccati li blocca [`Mappa::nuova`].
fn livelli_vuoti(elementi: &[Elemento], doc: &mut Document) {
    let mut livelli: Vec<&Elemento> = elementi
        .iter()
        .filter(|e| e.ruolo == Role::Layer && e.genitore.is_none() && e.motivo.is_none())
        .collect();
    livelli.sort_by(|a, b| a.percorso.cmp(&b.percorso));
    let mut nomi: HashSet<String> = HashSet::new();
    doc.walk(|n| {
        if let Some(nome) = &n.name {
            nomi.insert(nome.clone());
        }
    });
    for (i, e) in livelli.iter().enumerate() {
        if nomi.contains(&e.nome) {
            continue;
        }
        let sopra = livelli[i + 1..].iter().find_map(|s| {
            doc.layers
                .iter()
                .position(|l| l.name.as_deref() == Some(s.nome.as_str()))
        });
        let mut livello = Node::layer(doc.alloc_id(), &e.nome, LayerColor::Preset(0));
        livello.visible = !e.nascosto;
        let livello = Arc::new(livello);
        match sopra {
            Some(j) => doc.layers.insert(j, livello),
            None => doc.layers.push(livello),
        }
        nomi.insert(e.nome.clone());
    }
}

/// Senza la carta, un disegno di soli livelli vuoti (un disegno nuovo) non
/// ha niente da importare, e l'import fa un livello vuoto suo che starebbe
/// per la radice accanto ai livelli di Fub di [`livelli_vuoti`]: si toglie,
/// così il primo oggetto disegnato va nel livello di Fub e la cima del
/// motore è quella del file. Si toglie solo un livello vuoto che non viene
/// da un elemento di Fub, e solo se resta almeno un livello.
fn cima_vuota_via(elementi: &[Elemento], doc: &mut Document) {
    let di_fub: HashSet<&str> = elementi.iter().map(|e| e.nome.as_str()).collect();
    let estraneo = |l: &Arc<Node>| {
        l.children().is_some_and(|c| c.is_empty())
            && !l.name.as_deref().is_some_and(|n| di_fub.contains(n))
    };
    if doc.layers.iter().any(|l| !estraneo(l)) {
        doc.layers.retain(|l| !estraneo(l));
    }
}

fn motivo_sola_lettura(r: ReadOnly) -> &'static str {
    match r {
        ReadOnly::Doctype => "c'è un DOCTYPE",
        ReadOnly::Encoding => "la codifica dichiarata non è UTF-8",
        ReadOnly::InvalidVersion => "fub:version non è un intero positivo",
        ReadOnly::FutureVersion => "fub:version è di una versione più nuova",
        ReadOnly::DuplicateId => "due elementi hanno lo stesso id",
        ReadOnly::TooLarge => "il file è troppo grande",
        ReadOnly::TooManyElements => "il file ha troppi elementi",
    }
}

/// Gli elementi della scena che il motore potrebbe modificare, con le
/// matrici dal loro spazio al documento del motore. `title` e `desc` non
/// sono disegno e non si contano.
fn elementi(testo: &str, items: &[Item], base: Affine) -> Vec<Elemento> {
    use std::collections::HashMap;
    let mut fuori: Vec<Elemento> = Vec::new();
    // Le matrici e le marche di ogni elemento della scena, anche di quelli
    // che non sono candidati, perché i figli le ereditano.
    struct Visto {
        ctm: Option<Affine>,
        in_risorsa: bool,
        indice: Option<usize>,
        evenodd: bool,
        velati: [bool; 2],
    }
    let mut visti: HashMap<Vec<usize>, Visto> = HashMap::new();
    for item in items {
        let Item::Element(e) = item else { continue };
        let genitore = e
            .path
            .split_last()
            .map(|(_, g)| g.to_vec())
            .unwrap_or_default();
        let (ctm_genitore, risorsa_genitore, indice_genitore, evenodd_genitore, velati) =
            match visti.get(&genitore) {
                Some(v) => (v.ctm, v.in_risorsa, v.indice, v.evenodd, v.velati),
                None => (Some(base), false, None, false, [false; 2]),
            };
        let attr = attributi(testo, e.span.bytes[0])
            .map(|(_, a)| a)
            .unwrap_or_default();
        let evenodd =
            valore(&attr, "fill-rule").map_or(evenodd_genitore, |r| r.trim() == "evenodd");
        let opacita = ["fill-opacity", "stroke-opacity"].map(|k| valore(&attr, k));
        let velati = crate::mappa::velati(opacita, velati);
        let propria = crate::mappa::propria(&attr);
        let stile_con_transform = valore(&attr, "style").is_some_and(|s| s.contains("transform"));
        let propria = if stile_con_transform { None } else { propria };
        let ctm = match (ctm_genitore, propria) {
            (Some(g), Some(p)) => Some(g * p),
            _ => None,
        };
        let in_risorsa =
            risorsa_genitore || matches!(e.role, Role::Defs | Role::Resource | Role::Symbol);
        let candidato = !matches!(e.role, Role::Title | Role::Desc);
        let mut indice = None;
        if candidato {
            let motivo = if in_risorsa {
                Some("dentro <defs>: una risorsa, non un oggetto del disegno")
            } else if matches!(e.role, Role::Instance | Role::Copy) {
                Some("un'istanza (<use>): il motore la scioglie")
            } else {
                None
            };
            indice = Some(fuori.len());
            fuori.push(Elemento {
                percorso: e.path.clone(),
                tag: e.tag,
                ruolo: e.role,
                id: e.id.clone(),
                nome: e.id.clone().unwrap_or_default(),
                livello: e.layer.as_ref().map(|l| l.name.clone()),
                genitore: indice_genitore,
                propria,
                ctm_genitore,
                bloccato: e.locked,
                nascosto: e.hidden,
                guida: e.guide,
                nodo: None,
                motivo,
                testo: (e.tag == "text").then(|| info_testo(testo, e)),
                clip_path: valore(&attr, "clip-path").is_some(),
                ritaglio: valore(&attr, "clip-path").and_then(crate::mappa::id_di_url),
                privato: valore(&attr, "fub:role") == Some("private"),
                ritaglia: false,
                evenodd,
                velati,
                pittura: crate::mappa::Pittura::di(e.tag, &attr),
                scritti: crate::mappa::scritti(e.role, &attr),
            });
        }
        // La forma di un `clipPath` privato: la scena non scende in una
        // risorsa, e la si legge qui dal testo. Resta una risorsa finché
        // `Mappa::lega_i_ritagli` non la lega al tracciato che ritaglia.
        if let (Some(k), "clipPath", true) =
            (indice, e.tag, valore(&attr, "fub:role") == Some("private"))
        {
            if let Some((tag, ruolo, inizio)) = forma_del_ritaglio(testo, e.span.bytes) {
                let a = attributi(testo, inizio).map(|(_, a)| a).unwrap_or_default();
                let mut percorso = e.path.clone();
                percorso.push(0);
                fuori.push(Elemento {
                    percorso,
                    tag,
                    ruolo,
                    id: valore(&a, "id").map(str::to_string),
                    nome: String::new(),
                    livello: None,
                    genitore: Some(k),
                    propria: crate::mappa::propria(&a),
                    ctm_genitore: None,
                    bloccato: false,
                    nascosto: false,
                    guida: false,
                    nodo: None,
                    motivo: Some("dentro <defs>: una risorsa, non un oggetto del disegno"),
                    testo: None,
                    clip_path: false,
                    ritaglio: None,
                    privato: false,
                    ritaglia: false,
                    evenodd: false,
                    velati: [false; 2],
                    pittura: Default::default(),
                    scritti: Vec::new(),
                });
            }
        }
        visti.insert(
            e.path.clone(),
            Visto {
                ctm,
                in_risorsa,
                indice: indice.or(indice_genitore),
                evenodd,
                velati,
            },
        );
    }
    fuori
}

/// La prima forma dentro il `clipPath` che occupa `span` nel testo: il tag,
/// il ruolo e dove comincia. `None` se il primo figlio non è una forma (un
/// commento, un testo, un `use`) o se il `clipPath` è vuoto.
fn forma_del_ritaglio(testo: &str, span: [usize; 2]) -> Option<(&'static str, Role, usize)> {
    let b = testo.as_bytes();
    let (dopo_il_nome, attr) = attributi(testo, span[0])?;
    let da = attr.last().map_or(dopo_il_nome, |a| a.a);
    let fine = da + testo.get(da..span[1])?.find('>')?;
    if b.get(fine.checked_sub(1)?) == Some(&b'/') {
        return None;
    }
    let inizio = fine + 1 + testo.get(fine + 1..span[1])?.find('<')?;
    let (nome, _) = attributi(testo, inizio)?;
    let (tag, ruolo) = match testo.get(inizio + 1..nome)? {
        "path" => ("path", Role::Path),
        "rect" => ("rect", Role::Rect),
        "ellipse" => ("ellipse", Role::Ellipse),
        "circle" => ("circle", Role::Circle),
        "polygon" => ("polygon", Role::Polygon),
        "polyline" => ("polyline", Role::Polyline),
        _ => return None,
    };
    Some((tag, ruolo, inizio))
}

/// Come il file scrive un paragrafo vuoto di un testo in area: uno spazio
/// indivisibile, come la riga vuota dell'editor (`tools/text.ts`,
/// `BLANK_LINE`).
pub(crate) const RIGA_VUOTA: &str = "\u{a0}";

/// Gli a capo e i rientri fra i `<tspan>` di un testo di punto non sono
/// testo (formato della scena, testo §1), ma il motore li importa come uno
/// spazio in fondo alla riga prima: qui si tolgono, e il testo del motore
/// è quello che il file fa leggere. Senza, Converti in testo in area
/// scriverebbe «Pioggia » dove il file dice «Pioggia». Gli spazi che la
/// riga del file scrive davvero restano. Un testo con pezzi resta com'è:
/// le sue parole non si cambiano dal motore.
fn spazi_fra_le_righe(mappa: &Mappa, documento: &mut Document) {
    use vectorcraft_doc::text::TextKind;
    use vectorcraft_doc::NodeKind;
    for e in mappa.elementi() {
        let (Some(info), Some(nodo)) = (&e.testo, e.nodo) else {
            continue;
        };
        if !info.di_punto || info.pezzi || info.righe.len() < 2 {
            continue;
        }
        let Some(NodeKind::Text(t)) = documento.node_mut(nodo).map(|n| &mut n.kind) else {
            continue;
        };
        if t.kind != TextKind::Point
            || !t.ruby.is_empty()
            || t.runs.iter().any(|r| r.inline.is_some())
        {
            continue;
        }
        let testo = t.plain_text();
        let righe: Vec<&str> = testo.split('\n').collect();
        if righe.len() != info.righe.len() {
            continue;
        }
        // I byte da togliere, in ordine: gli spazi in fondo a ogni riga
        // oltre quelli che la riga del file ha.
        let mut via: Vec<std::ops::Range<usize>> = Vec::new();
        let mut da = 0;
        for (riga, del_file) in righe.iter().zip(&info.righe).take(righe.len() - 1) {
            let fine = da + riga.len();
            let in_fondo = |r: &str| r.len() - r.trim_end_matches(' ').len();
            let di_troppo = in_fondo(riga).saturating_sub(in_fondo(del_file));
            if di_troppo > 0 {
                via.push(fine - di_troppo..fine);
            }
            da = fine + 1;
        }
        if via.is_empty() {
            continue;
        }
        // Ogni pezzo perde i byte che cadono nel suo tratto.
        let mut inizio = 0;
        for run in &mut t.runs {
            let tratto = inizio..inizio + run.text.len();
            let mut nuovo = String::with_capacity(run.text.len());
            for (i, c) in run.text.char_indices() {
                let b = tratto.start + i;
                if !via.iter().any(|r| r.contains(&b)) {
                    nuovo.push(c);
                }
            }
            inizio = tratto.end;
            run.text = nuovo;
        }
        t.runs.retain(|r| !r.text.is_empty());
    }
}

/// I testi in area del file (`fub:wrap`, formato della scena, testo §4)
/// diventano testi in area del motore (K6 T16): il motore li importa come
/// testi di punto, una riga per `<tspan>`. Il paragrafo torna intero (le
/// righe unite secondo il loro `fub:join`) in un riquadro largo `fub:wrap`,
/// che comincia, sta al centro o finisce in `x` secondo l'allineamento, con
/// la prima riga dove il file la scrive e l'altezza che segue il testo
/// (Dimensione automatica del motore). Un testo con pezzi di aspetto
/// diverso, ruotato o inclinato resta di punto: si guarda e si sposta, ma
/// le sue parole non si cambiano dal motore.
fn testi_in_area(mappa: &Mappa, documento: &mut Document) {
    use vectorcraft_doc::text::{Justify, TextKind};
    use vectorcraft_doc::{AreaFit, NodeKind};
    use vectorcraft_geom::{shapes, Rect};
    for e in mappa.elementi() {
        let (Some(info), Some(nodo), Some(ctm)) = (&e.testo, e.nodo, e.ctm()) else {
            continue;
        };
        let Some(larghezza) = info.wrap.filter(|w| w.is_finite() && *w > 0.0) else {
            continue;
        };
        if info.pezzi || info.unioni.len() != info.righe.len() {
            continue;
        }
        let Some(NodeKind::Text(t)) = documento.node_mut(nodo).map(|n| &mut n.kind) else {
            continue;
        };
        // Un aspetto solo, a parte l'interlinea che il `dy` delle righe
        // dopo la prima dà ai loro pezzi: le righe tornano un pezzo solo.
        let senza = |r: &vectorcraft_doc::text::TextRun| {
            let mut s = r.style.clone();
            s.leading = None;
            s
        };
        let uguali = t.runs.windows(2).all(|w| senza(&w[0]) == senza(&w[1]));
        let mut interlinee = t.runs.iter().filter_map(|r| r.style.leading);
        let interlinea = interlinee.next();
        let una = interlinee.all(|l| Some(l) == interlinea);
        if t.kind != TextKind::Point || t.vertical || t.runs.is_empty() || !uguali || !una {
            continue;
        }
        let [a, b, c, d, _, _] = (ctm.inverse() * t.xf).as_coeffs();
        if !(a.is_finite() && a > 1e-9)
            || b.abs() > 1e-6 * a
            || c.abs() > 1e-6 * a
            || (d - a).abs() > 1e-6 * a
        {
            continue;
        }
        let continua =
            |i: usize| i > 0 && matches!(info.unioni[i].as_deref(), Some("space" | "word"));
        let mut testo = String::new();
        for (i, riga) in info.righe.iter().enumerate() {
            if i > 0 {
                testo.push_str(match info.unioni[i].as_deref() {
                    _ if !continua(i) => "\n",
                    Some("space") => " ",
                    _ => "",
                });
            }
            // Un paragrafo vuoto il file lo scrive come uno spazio
            // indivisibile: un `<tspan>` vuoto non sposterebbe la riga dopo.
            let solo = !continua(i) && (i + 1 == info.righe.len() || !continua(i + 1));
            testo.push_str(if solo && riga == RIGA_VUOTA { "" } else { riga });
        }
        let ancora = match t.para_at(0).justify {
            Justify::Center => 0.5,
            Justify::Right => 1.0,
            _ => 0.0,
        };
        let w = larghezza / a;
        let x0 = -ancora * w;
        t.runs.truncate(1);
        t.runs[0].text = testo;
        t.runs[0].style.leading = interlinea;
        t.normalize_paras();
        t.area.fit = AreaFit::None;
        t.kind = TextKind::Area {
            frame: shapes::rectangle(Rect::new(x0, 0.0, x0 + w, 1e7)),
        };
        let lay = vectorcraft_text::layout(vectorcraft_text::FontDb::global(), t);
        let base = lay.lines.first().map_or(0.0, |l| l.baseline);
        let fondo = lay
            .lines
            .last()
            .map_or(1.0, |l| l.baseline + l.descent)
            .max(base + 1.0);
        t.kind = TextKind::Area {
            frame: shapes::rectangle(Rect::new(x0, -base, x0 + w, fondo - base)),
        };
        t.area.fit = AreaFit::AutoHeight;
        let lay = vectorcraft_text::layout(vectorcraft_text::FontDb::global(), t);
        t.cached_bounds = Some(lay.bounds);
        t.cached_baselines = lay.baselines();
    }
}

/// I testi verticali del file (`writing-mode="vertical-rl"`, formato della
/// scena, testo §10) tornano testi di punto verticali del motore, come li fa
/// lo strumento Testo verticale: il motore li importa come testo su un
/// tracciato verticale, una colonna sola. Le colonne tornano paragrafi,
/// l'interlinea viene dal `dx` della seconda colonna, l'allineamento da
/// `text-anchor`, e il testo si sposta perché la cima della prima colonna
/// cada in `x`, `y` come nel file. Un testo con pezzi, ruotato o inclinato
/// resta com'è importato.
/// L'angolo del riquadro di ogni oggetto (`Node::bbox_angle`), che il motore tiene mentre lo si
/// gira e il file dice con la `transform`: un rettangolo girato di 30° si riapre col suo riquadro
/// girato, come in VectorCraft dopo Ruota, e il pannello Trasforma ne legge l'angolo e i lati. È
/// l'angolo che la matrice dell'elemento (con quelle dei gruppi che lo contengono) dà ai suoi assi
/// (`transformed_angle`, lo stesso conto di quando il motore lo trasforma). I livelli non ne
/// hanno uno, come nel motore.
fn angoli_dei_riquadri(mappa: &Mappa, documento: &mut Document) {
    for e in mappa.elementi() {
        let (Some(nodo), Some(ctm)) = (e.nodo, e.ctm()) else {
            continue;
        };
        let angolo = vectorcraft_doc::orient::transformed_angle(0.0, ctm);
        if angolo == 0.0 || !angolo.is_finite() {
            continue;
        }
        if let Some(n) = documento.node_mut(nodo).filter(|n| !n.is_layer()) {
            n.bbox_angle = angolo;
        }
    }
}

fn testi_verticali(mappa: &Mappa, documento: &mut Document) {
    use vectorcraft_doc::text::{Justify, TextKind};
    use vectorcraft_doc::NodeKind;
    use vectorcraft_geom::{Affine, Point};
    for e in mappa.elementi() {
        let (Some(info), Some(nodo), Some(ctm)) = (&e.testo, e.nodo, e.ctm()) else {
            continue;
        };
        let attributo = |nome: &str| {
            info.attributi
                .iter()
                .find(|(n, _)| n == nome)
                .map(|(_, v)| v.trim().to_string())
        };
        if attributo("writing-mode").as_deref() != Some("vertical-rl")
            || !info.di_punto
            || info.pezzi
            || info.righe.is_empty()
        {
            continue;
        }
        let numero = |nome: &str| attributo(nome).map_or(Some(0.0), |v| v.parse::<f64>().ok());
        let (Some(x), Some(y)) = (numero("x"), numero("y")) else {
            continue;
        };
        let [a, b, c, d, _, _] = ctm.as_coeffs();
        if !(a.is_finite() && a > 1e-9)
            || b.abs() > 1e-6 * a
            || c.abs() > 1e-6 * a
            || (d - a).abs() > 1e-6 * a
        {
            continue;
        }
        let Some(NodeKind::Text(t)) = documento.node_mut(nodo).map(|n| &mut n.kind) else {
            continue;
        };
        // Un aspetto solo: lo spostamento dalla linea di base che il `dx`
        // delle colonne dà ai loro pezzi nel tracciato importato non conta.
        let senza = |r: &vectorcraft_doc::text::TextRun| {
            let mut s = r.style.clone();
            s.baseline_shift = 0.0;
            s.kerning = None;
            s
        };
        if t.runs.is_empty() || t.runs.windows(2).any(|w| senza(&w[0]) != senza(&w[1])) {
            continue;
        }
        t.runs.truncate(1);
        t.runs[0].text = info.righe.join("\n");
        t.runs[0].style.baseline_shift = 0.0;
        t.runs[0].style.leading = info
            .scarti
            .get(1)
            .copied()
            .flatten()
            .filter(|v| *v < 0.0)
            .map(|v| -v);
        t.normalize_paras();
        let justify = match attributo("text-anchor").as_deref() {
            Some("middle") => Justify::Center,
            Some("end") => Justify::Right,
            _ => Justify::Left,
        };
        t.edit_paras(None, |pa| pa.justify = justify);
        t.kind = TextKind::Point;
        t.vertical = true;
        t.xf = Affine::IDENTITY;
        // La cima della prima colonna con l'ancora all'origine, come la
        // scrive `colonne_scritte`.
        let lay = vectorcraft_text::layout(vectorcraft_text::FontDb::global(), t);
        let cima = lay.lines.first().map_or(Point::ZERO, |l| {
            let lungo = match justify {
                Justify::Center => (l.x0 + l.x1) / 2.0,
                Justify::Right => l.x1,
                _ => l.x0,
            };
            lay.physical_point(Point::new(lungo, l.baseline + (l.descent - l.ascent) / 2.0))
        });
        t.xf = ctm * Affine::translate((x, y)) * Affine::translate(-cima.to_vec2());
        let lay = vectorcraft_text::layout(vectorcraft_text::FontDb::global(), t);
        t.cached_bounds = Some(lay.bounds);
        t.cached_baselines = lay.baselines();
    }
}

/// Le righe di un `<text>` e gli attributi dei suoi `<tspan>`.
fn info_testo(testo: &str, e: &fub_scene::ElementItem) -> crate::mappa::InfoTesto {
    let righe = e.lines.clone().unwrap_or_default();
    let corpo = testo.get(e.span.bytes[0]..e.span.bytes[1]).unwrap_or("");
    let mut attributi_delle_righe = std::collections::BTreeSet::new();
    let mut unioni = Vec::new();
    let mut scarti = Vec::new();
    let mut da = 0;
    while let Some(i) = corpo[da..].find("<tspan") {
        let inizio = da + i;
        da = inizio + "<tspan".len();
        if !corpo[da..].starts_with(|c: char| c.is_ascii_whitespace() || c == '>' || c == '/') {
            continue;
        }
        let mut unione = None;
        let mut scarto = None;
        for a in attributi(corpo, inizio).map(|(_, a)| a).unwrap_or_default() {
            if a.nome == "fub:join" {
                unione = Some(a.valore.clone());
            }
            if a.nome == "dx" {
                scarto = a
                    .valore
                    .trim()
                    .parse::<f64>()
                    .ok()
                    .filter(|v| v.is_finite());
            }
            if !matches!(a.nome.as_str(), "x" | "dy" | "y" | "dx" | "fub:join") {
                attributi_delle_righe.insert(a.nome);
            }
        }
        unioni.push(unione);
        scarti.push(scarto);
    }
    let propri = attributi(testo, e.span.bytes[0])
        .map(|(_, a)| a.into_iter().map(|a| (a.nome, a.valore)).collect())
        .unwrap_or_default();
    crate::mappa::InfoTesto {
        di_punto: e.wrap.is_none() && e.text_path.is_none() && e.along.is_none(),
        pezzi: unioni.len() > righe.len(),
        righe,
        attributi_delle_righe,
        attributi: propri,
        dentro: crate::mappa::dentro_un_testo(corpo),
        wrap: e.wrap,
        tracciato: e.text_path.clone().filter(|_| e.along.is_none()),
        unioni,
        scarti,
    }
}

/// La copia per l'import: id sintetici, etichette tolte, livelli marcati.
/// Restituisce anche gli id sintetici dati.
fn copia_per_l_import(
    testo: &str,
    elementi: &mut [Elemento],
    items: &[Item],
) -> (String, Vec<String>, Vec<(String, WidthProfile)>) {
    let mut ids: HashSet<String> = HashSet::new();
    let variabili: std::collections::HashMap<&[usize], &fub_scene::varwidth::VarWidth> = items
        .iter()
        .filter_map(|i| match i {
            Item::Element(e) => e.varwidth.as_ref().map(|v| (e.path.as_slice(), v)),
            _ => None,
        })
        .collect();
    let mut profili = Vec::new();
    for item in items {
        if let Item::Element(e) = item {
            if let Some(id) = &e.id {
                ids.insert(id.clone());
            }
        }
    }
    // Gli span di ogni elemento, per percorso.
    let mut span = std::collections::HashMap::new();
    let mut fine = std::collections::HashMap::new();
    for item in items {
        if let Item::Element(e) = item {
            span.insert(e.path.clone(), e.span.bytes[0]);
            fine.insert(e.path.clone(), e.span.bytes[1]);
        }
    }
    let mut modifiche: Vec<(usize, usize, String)> = Vec::new();
    // La carta fuori dal motore quando la radice ha solo lei e livelli di
    // Fub: il motore fa allora dei livelli di Fub i suoi livelli in cima,
    // senza un livello che stia per la radice. Si toglie l'elemento intero;
    // resta nella mappa senza oggetto e senza perdita.
    for carta in carte_da_togliere(elementi) {
        let e = &mut elementi[carta];
        if let (Some(&da), Some(&a)) = (span.get(&e.percorso), fine.get(&e.percorso)) {
            modifiche.push((da, a, String::new()));
            e.motivo = Some(CARTA_FUORI);
        }
    }
    for (dove, uso) in crate::simboli::usi_provvisori(testo, items) {
        modifiche.push((dove, dove, uso));
    }
    let mut n = 0usize;
    let mut sintetici = Vec::new();
    for e in elementi.iter_mut() {
        let Some(&inizio) = span.get(&e.percorso) else {
            continue;
        };
        let Some((dopo_il_nome, attr)) = attributi(testo, inizio) else {
            continue;
        };
        if e.id.is_none() {
            let nome = loop {
                n += 1;
                let nome = format!("{PREFISSO_SINTETICO}{n}");
                if !ids.contains(&nome) {
                    break nome;
                }
            };
            match attr.iter().find(|a| a.nome == "id") {
                Some(a) => modifiche.push((a.valore_da, a.valore_a, nome.clone())),
                None => modifiche.push((dopo_il_nome, dopo_il_nome, format!(" id=\"{nome}\""))),
            }
            e.nome = nome.clone();
            sintetici.push(nome);
        }
        for a in attr.iter().filter(|a| etichetta(&a.nome)) {
            modifiche.push((a.da, a.a, String::new()));
        }
        if let Some(v) = variabili.get(e.percorso.as_slice()) {
            if let Some(profilo) = linea_variabile(v, &attr, dopo_il_nome, &mut modifiche) {
                profili.push((e.nome.clone(), profilo));
            }
        }
        if e.ruolo == Role::Layer && !attr.iter().any(|a| a.nome == "data-vc-layer") {
            modifiche.push((
                dopo_il_nome,
                dopo_il_nome,
                " data-vc-layer=\"\"".to_string(),
            ));
        }
    }
    modifiche.sort_by_key(|m| (m.0, m.1));
    let mut out = String::with_capacity(testo.len() + modifiche.len() * 24);
    let mut at = 0;
    for (da, a, con) in modifiche {
        if da < at {
            continue;
        }
        out.push_str(&testo[at..da]);
        out.push_str(&con);
        at = a;
    }
    out.push_str(&testo[at..]);
    (out, sintetici, profili)
}

/// Una linea a spessore variabile del file (`fub:shape="width"`) per il motore: la linea centrale
/// in `d`, il colore del riempimento come contorno largo quanto il suo punto più largo, con gli
/// estremi e gli angoli del formato. Il profilo va sul contorno dopo l'import
/// ([`crate::profilo::motore::sui_contorni`]). Una linea con un colore che non è scritto
/// sull'elemento (ereditato o in `style`), che non è un colore pieno, o con un contorno suo che si
/// vede resta l'area piena che il motore legge.
fn linea_variabile(
    v: &fub_scene::varwidth::VarWidth,
    attr: &[Attributo],
    dopo_il_nome: usize,
    modifiche: &mut Vec<(usize, usize, String)>,
) -> Option<WidthProfile> {
    if attr.iter().any(|a| a.nome == "style") {
        return None;
    }
    if valore(attr, "stroke").is_some_and(|s| s.trim() != "none") {
        return None;
    }
    let fill = attr.iter().find(|a| a.nome == "fill")?;
    let colore = fill.valore.clone();
    if colore.contains("url(") || colore.trim() == "none" {
        return None;
    }
    let d = attr.iter().find(|a| a.nome == "d")?;
    let (peso, profilo) = crate::profilo::motore::dal_file(v)?;
    let (cap, join) = crate::profilo::motore::parole(v);
    // La forma e i punti del formato: il motore li terrebbe come attributi suoi, ma alla scrittura
    // tornano dal profilo (`profilo::motore::nel_file`).
    for a in attr
        .iter()
        .filter(|a| a.nome.ends_with(":shape") || a.nome.ends_with(":geom"))
    {
        modifiche.push((a.da, a.a, String::new()));
    }
    modifiche.push((d.valore_da, d.valore_a, v.spine.clone()));
    modifiche.push((fill.valore_da, fill.valore_a, "none".to_string()));
    // Il contorno che non si vede lascia il posto a quello della linea.
    const CONTORNO: [&str; 8] = [
        "stroke",
        "stroke-width",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "stroke-dashoffset",
        "stroke-opacity",
    ];
    for a in attr.iter().filter(|a| CONTORNO.contains(&a.nome.as_str())) {
        modifiche.push((a.da, a.a, String::new()));
    }
    if let Some(o) = attr.iter().find(|a| a.nome == "fill-opacity") {
        modifiche.push((o.da, o.a, String::new()));
        let valore = o.valore.clone();
        modifiche.push((
            dopo_il_nome,
            dopo_il_nome,
            format!(" stroke-opacity=\"{}\"", fub_abi::html::escape(&valore)),
        ));
    }
    modifiche.push((
        dopo_il_nome,
        dopo_il_nome,
        format!(
            " stroke=\"{}\" stroke-width=\"{peso}\" stroke-linecap=\"{cap}\" stroke-linejoin=\"{join}\" stroke-dasharray=\"none\"",
            fub_abi::html::escape(&colore)
        ),
    ));
    Some(profilo)
}

/// Le carte da lasciare fuori dalla copia per l'import: se fra i figli
/// della radice che il motore disegna ci sono solo le carte (della pagina o
/// delle tavole, che nel motore sono le sue tavole) e livelli di Fub,
/// almeno uno. Le `defs` e le tavole non si disegnano e non contano. Con un
/// oggetto o un gruppo fuori dai livelli le carte restano: il motore li
/// mette tutti in un livello che sta per la radice, carte comprese.
fn carte_da_togliere(elementi: &[Elemento]) -> Vec<usize> {
    let mut carte = Vec::new();
    let mut livelli = 0;
    for (i, e) in elementi.iter().enumerate() {
        if e.genitore.is_some() {
            continue;
        }
        match e.ruolo {
            Role::Defs | Role::Board => {}
            Role::Paper if e.motivo.is_none() => carte.push(i),
            Role::Layer if e.motivo.is_none() => livelli += 1,
            _ => return Vec::new(),
        }
    }
    if livelli == 0 {
        carte.clear();
    }
    carte
}

/// Le etichette che il motore userebbe come nome al posto dell'id.
fn etichetta(nome: &str) -> bool {
    if nome == "data-name" || nome == "aria-label" {
        return true;
    }
    match nome.split_once(':') {
        Some((prefisso, locale)) => {
            prefisso != "xml" && prefisso != "xmlns" && (locale == "label" || locale == "id")
        }
        None => false,
    }
}

// ---------------------------------------------------------------------------
// Il tag di apertura
// ---------------------------------------------------------------------------

/// Un attributo di un tag di apertura.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Attributo {
    /// Il nome com'è scritto, con il prefisso.
    pub nome: String,
    /// Il valore con le entità sciolte.
    pub valore: String,
    /// I byte dell'attributo intero, con lo spazio che lo precede.
    pub da: usize,
    pub a: usize,
    /// I byte del valore fra le virgolette.
    pub valore_da: usize,
    pub valore_a: usize,
}

/// Gli attributi del tag di apertura che comincia a `inizio` (il `<`), con
/// il byte subito dopo il nome del tag. `None` se lì non c'è un tag.
pub(crate) fn attributi(testo: &str, inizio: usize) -> Option<(usize, Vec<Attributo>)> {
    let b = testo.as_bytes();
    if b.get(inizio) != Some(&b'<') {
        return None;
    }
    let mut i = inizio + 1;
    while i < b.len() && !b[i].is_ascii_whitespace() && b[i] != b'>' && b[i] != b'/' {
        i += 1;
    }
    let dopo_il_nome = i;
    let mut fuori = Vec::new();
    loop {
        let da = i;
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= b.len() || b[i] == b'>' || b[i] == b'/' {
            return Some((dopo_il_nome, fuori));
        }
        let nome_da = i;
        while i < b.len()
            && !b[i].is_ascii_whitespace()
            && b[i] != b'='
            && b[i] != b'>'
            && b[i] != b'/'
        {
            i += 1;
        }
        let nome = testo.get(nome_da..i)?.to_string();
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        if b.get(i) != Some(&b'=') {
            return None;
        }
        i += 1;
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        let virgolette = *b.get(i)?;
        if virgolette != b'"' && virgolette != b'\'' {
            return None;
        }
        i += 1;
        let valore_da = i;
        while i < b.len() && b[i] != virgolette {
            i += 1;
        }
        if i >= b.len() {
            return None;
        }
        let valore_a = i;
        i += 1;
        fuori.push(Attributo {
            nome,
            valore: sciogli(testo.get(valore_da..valore_a)?),
            da,
            a: i,
            valore_da,
            valore_a,
        });
    }
}

/// Il valore dell'attributo `nome`, se c'è.
pub(crate) fn valore<'a>(attr: &'a [Attributo], nome: &str) -> Option<&'a str> {
    attr.iter()
        .find(|a| a.nome == nome)
        .map(|a| a.valore.as_str())
}

/// Le entità XML sciolte (le cinque predefinite e i riferimenti numerici).
pub(crate) fn sciogli(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let Some(fine) = rest.find(';') else { break };
        let ent = &rest[1..fine];
        let c = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => ent
                .strip_prefix("#x")
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| ent.strip_prefix('#').and_then(|d| d.parse().ok()))
                .and_then(char::from_u32),
        };
        match c {
            Some(c) => {
                out.push(c);
                rest = &rest[fine + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

// ---------------------------------------------------------------------------
// Le matrici
// ---------------------------------------------------------------------------

/// Pixel CSS per pollice: le unità fisiche si leggono così.
const PX_PER_POLLICE: f64 = 96.0;

/// Il passo dalla radice al documento del motore: la scala delle unità (un
/// file in unità fisiche si legge in punti, 0,75 per pixel) per la
/// trasformazione del `viewBox`.
pub(crate) fn matrice_della_radice(attr: &[Attributo]) -> Affine {
    let lunghezza = |nome: &str| valore(attr, nome).and_then(leggi_lunghezza);
    let (w, h) = (lunghezza("width"), lunghezza("height"));
    let fisica = |l: Option<Lunghezza>| matches!(l, Some(Lunghezza::Fisica(_)));
    let k = if fisica(w) || fisica(h) { 0.75 } else { 1.0 };
    let Some(vb) = valore(attr, "viewBox").and_then(leggi_view_box) else {
        return Affine::scale(k);
    };
    let px = |l: Option<Lunghezza>, dal_vb: f64| match l {
        Some(Lunghezza::Px(v) | Lunghezza::Fisica(v)) if v > 0.0 => v,
        _ => dal_vb,
    };
    let (pw, ph) = (px(w, vb[2]), px(h, vb[3]));
    Affine::scale(k)
        * view_box(
            vb,
            pw,
            ph,
            valore(attr, "preserveAspectRatio").unwrap_or(""),
        )
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Lunghezza {
    /// Pixel, o un numero senza unità.
    Px(f64),
    /// Un'unità fisica, già in pixel.
    Fisica(f64),
    /// Una percentuale o un'unità che dipende da altro.
    Relativa,
}

fn leggi_lunghezza(s: &str) -> Option<Lunghezza> {
    let s = s.trim();
    let fine = s
        .find(|c: char| !(c.is_ascii_digit() || matches!(c, '.' | '-' | '+' | 'e' | 'E')))
        .unwrap_or(s.len());
    // `e` di `em` non è un esponente.
    let (num, unita) = if s[..fine].ends_with(['e', 'E']) && s[fine..].starts_with(['m', 'x']) {
        (&s[..fine - 1], &s[fine - 1..])
    } else {
        (&s[..fine], &s[fine..])
    };
    let v: f64 = num.parse().ok()?;
    if !v.is_finite() {
        return None;
    }
    Some(match unita.trim() {
        "" | "px" => Lunghezza::Px(v),
        "in" => Lunghezza::Fisica(v * PX_PER_POLLICE),
        "cm" => Lunghezza::Fisica(v * PX_PER_POLLICE / 2.54),
        "mm" => Lunghezza::Fisica(v * PX_PER_POLLICE / 25.4),
        "pt" => Lunghezza::Fisica(v * PX_PER_POLLICE / 72.0),
        "pc" => Lunghezza::Fisica(v * PX_PER_POLLICE / 6.0),
        _ => Lunghezza::Relativa,
    })
}

fn numeri(s: &str) -> Vec<f64> {
    let mut out = Vec::new();
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b',') {
            i += 1;
        }
        if i >= b.len() {
            break;
        }
        let da = i;
        if b[i] == b'-' || b[i] == b'+' {
            i += 1;
        }
        let mut punto = false;
        while i < b.len() && (b[i].is_ascii_digit() || (b[i] == b'.' && !punto)) {
            punto |= b[i] == b'.';
            i += 1;
        }
        if i < b.len() && (b[i] == b'e' || b[i] == b'E') {
            let j = i;
            i += 1;
            if i < b.len() && (b[i] == b'-' || b[i] == b'+') {
                i += 1;
            }
            if i < b.len() && b[i].is_ascii_digit() {
                while i < b.len() && b[i].is_ascii_digit() {
                    i += 1;
                }
            } else {
                i = j;
            }
        }
        match s[da..i].parse::<f64>() {
            Ok(v) if v.is_finite() => out.push(v),
            _ => return Vec::new(),
        }
    }
    out
}

pub(crate) fn leggi_view_box(s: &str) -> Option<[f64; 4]> {
    match numeri(s)[..] {
        [x, y, w, h] if w > 0.0 && h > 0.0 => Some([x, y, w, h]),
        _ => None,
    }
}

/// La trasformazione del `viewBox` `vb` in un riquadro di `w`×`h` pixel,
/// secondo `preserveAspectRatio` (SVG 1.1, §7.8).
fn view_box(vb: [f64; 4], w: f64, h: f64, par: &str) -> Affine {
    let mut parti = par.split_whitespace();
    let align = parti.next().unwrap_or("xMidYMid");
    let slice = parti.next() == Some("slice");
    let (mut sx, mut sy) = (w / vb[2], h / vb[3]);
    if align == "none" {
        return Affine::new([sx, 0.0, 0.0, sy, -vb[0] * sx, -vb[1] * sy]);
    }
    let s = if slice { sx.max(sy) } else { sx.min(sy) };
    sx = s;
    sy = s;
    let (mut tx, mut ty) = (-vb[0] * sx, -vb[1] * sy);
    let (lw, lh) = (vb[2] * sx, vb[3] * sy);
    if align.contains("xMid") {
        tx += (w - lw) / 2.0;
    } else if align.contains("xMax") {
        tx += w - lw;
    }
    if align.contains("YMid") {
        ty += (h - lh) / 2.0;
    } else if align.contains("YMax") {
        ty += h - lh;
    }
    Affine::new([sx, 0.0, 0.0, sy, tx, ty])
}

/// Una lista di trasformazioni SVG (`matrix`, `translate`, `scale`, `rotate`,
/// `skewX`, `skewY`) come una matrice. `None` se non si legge.
pub(crate) fn leggi_trasformazione(s: &str) -> Option<Affine> {
    let mut m = Affine::IDENTITY;
    let mut rest = s.trim();
    while !rest.is_empty() {
        rest = rest.trim_start_matches(|c: char| c.is_whitespace() || c == ',');
        if rest.is_empty() {
            break;
        }
        let aperta = rest.find('(')?;
        let nome = rest[..aperta].trim();
        let chiusa = aperta + rest[aperta..].find(')')?;
        let args = numeri(&rest[aperta + 1..chiusa]);
        if args.is_empty() && !rest[aperta + 1..chiusa].trim().is_empty() {
            return None;
        }
        let t = match (nome, &args[..]) {
            ("matrix", [a, b, c, d, e, f]) => Affine::new([*a, *b, *c, *d, *e, *f]),
            ("translate", [x]) => Affine::translate((*x, 0.0)),
            ("translate", [x, y]) => Affine::translate((*x, *y)),
            ("scale", [s]) => Affine::scale(*s),
            ("scale", [x, y]) => Affine::scale_non_uniform(*x, *y),
            ("rotate", [a]) => Affine::rotate(a.to_radians()),
            ("rotate", [a, x, y]) => {
                Affine::translate((*x, *y))
                    * Affine::rotate(a.to_radians())
                    * Affine::translate((-*x, -*y))
            }
            ("skewX", [a]) => Affine::new([1.0, 0.0, a.to_radians().tan(), 1.0, 0.0, 0.0]),
            ("skewY", [a]) => Affine::new([1.0, a.to_radians().tan(), 0.0, 1.0, 0.0, 0.0]),
            _ => return None,
        };
        m *= t;
        rest = &rest[chiusa + 1..];
    }
    m.is_finite().then_some(m)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vicine(a: Affine, b: Affine) -> bool {
        a.as_coeffs()
            .iter()
            .zip(b.as_coeffs())
            .all(|(x, y)| (x - y).abs() < 1e-9)
    }

    #[test]
    fn trasformazioni() {
        assert_eq!(
            leggi_trasformazione("translate(10 5)"),
            Some(Affine::translate((10.0, 5.0)))
        );
        assert_eq!(
            leggi_trasformazione("matrix(1,0,0,1,20,5)"),
            Some(Affine::translate((20.0, 5.0)))
        );
        let r = leggi_trasformazione("rotate(90 10 10)").expect("rotate");
        assert!(
            vicine(r, Affine::new([0.0, 1.0, -1.0, 0.0, 20.0, 0.0])),
            "{r:?}"
        );
        assert!(vicine(
            leggi_trasformazione("translate(1) scale(2)").expect("due"),
            Affine::new([2.0, 0.0, 0.0, 2.0, 1.0, 0.0])
        ));
        assert_eq!(leggi_trasformazione("translate(a)"), None);
        assert_eq!(leggi_trasformazione("wobble(1)"), None);
        assert_eq!(leggi_trasformazione("a)b(1"), None);
        assert_eq!(leggi_trasformazione(""), Some(Affine::IDENTITY));
        assert_eq!(numeri("1e2-3.5.5"), vec![100.0, -3.5, 0.5]);
    }

    #[test]
    fn radice() {
        let a = |s: &str| attributi(s, 0).expect("tag").1;
        assert!(vicine(
            matrice_della_radice(&a(
                "<svg viewBox=\"0 0 400 300\" width=\"400\" height=\"300\">"
            )),
            Affine::IDENTITY
        ));
        assert!(vicine(
            matrice_della_radice(&a(
                "<svg viewBox=\"0 0 400 300\" width=\"800\" height=\"600\">"
            )),
            Affine::scale(2.0)
        ));
        assert!(vicine(
            matrice_della_radice(&a(
                "<svg viewBox=\"10 0 100 100\" width=\"100mm\" height=\"100mm\">"
            )),
            Affine::new([
                0.75 * 3.7795275590551185,
                0.0,
                0.0,
                0.75 * 3.7795275590551185,
                -10.0 * 0.75 * 3.7795275590551185,
                0.0
            ])
        ));
        assert!(vicine(
            matrice_della_radice(&a(
                "<svg viewBox=\"0 0 100 50\" width=\"100\" height=\"100\">"
            )),
            Affine::new([1.0, 0.0, 0.0, 1.0, 0.0, 25.0])
        ));
    }

    #[test]
    fn attributi_e_entita() {
        let s = "<rect  id='a&amp;b' x=\"1\"\n fill = \"#000\"/>";
        let (dopo, a) = attributi(s, 0).expect("tag");
        assert_eq!(dopo, 5);
        assert_eq!(a.len(), 3);
        assert_eq!(a[0].valore, "a&b");
        assert_eq!(&s[a[1].da..a[1].a], " x=\"1\"");
        assert_eq!(a[2].nome, "fill");
        assert!(attributi("<rect x=1>", 0).is_none());
    }

    #[test]
    fn copia_con_id_sintetici() {
        let testo = "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 10 10\">\n<g id=\"l1\" fub:layer=\"L\"><rect x=\"1\" y=\"1\" width=\"2\" height=\"2\"/></g>\n</svg>\n";
        let scena = fub_scene::read(testo).expect("scena");
        let mut el = elementi(testo, &scena.items, Affine::IDENTITY);
        let (copia, sintetici, _) = copia_per_l_import(testo, &mut el, &scena.items);
        assert_eq!(sintetici, vec!["fubtmp-1".to_string()]);
        assert!(
            copia.contains("<g data-vc-layer=\"\" id=\"l1\" fub:layer=\"L\">"),
            "{copia}"
        );
        assert!(copia.contains("<rect id=\"fubtmp-1\" x=\"1\""), "{copia}");
        assert!(!testo.contains("fubtmp"));
    }

    /// I tipi degli oggetti in cima al documento della copia e, per ognuno,
    /// quelli dei figli: `Layer` o `Group` con il nome.
    fn struttura(testo: &str) -> Vec<(String, Vec<String>)> {
        let copia = importa(testo, 0).expect("la copia");
        let tipo = |n: &Node| {
            let t = match n.kind {
                NodeKind::Layer { .. } => "Layer",
                NodeKind::Group { .. } => "Group",
                _ => "altro",
            };
            format!("{t} {}", n.name.as_deref().unwrap_or(""))
        };
        copia
            .documento
            .layers
            .iter()
            .map(|l| {
                let figli = l
                    .children()
                    .map_or_else(Vec::new, |f| f.iter().map(|c| tipo(c)).collect());
                (tipo(l), figli)
            })
            .collect()
    }

    const SVG_INKSCAPE: &str = "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:inkscape=\"http://www.inkscape.org/namespaces/inkscape\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 100 100\">";

    #[test]
    fn i_livelli_di_inkscape_tornano_gruppi() {
        // Solo gruppi in cima: vanno in un livello nuovo, che sta per la
        // radice; quello nascosto resta nascosto, il sottolivello è un gruppo.
        let testo = format!(
            "{SVG_INKSCAPE}\n<g id=\"a\" inkscape:groupmode=\"layer\"><rect id=\"r1\" width=\"5\" height=\"5\"/><g id=\"s\" inkscape:groupmode=\"layer\"><rect id=\"r2\" width=\"5\" height=\"5\"/></g></g>\n<g id=\"b\" display=\"none\"><rect id=\"r3\" width=\"5\" height=\"5\"/></g>\n</svg>\n"
        );
        assert_eq!(
            struttura(&testo),
            vec![("Layer ".into(), vec!["Group a".into(), "Group b".into()])]
        );
        let copia = importa(&testo, 0).expect("la copia");
        let radice = copia.documento.layers[0].id;
        assert!(copia.mappa.e_radice(radice));
        let b = copia
            .mappa
            .dell_id("b")
            .and_then(|i| copia.mappa.elemento(i));
        let b = b.and_then(|e| e.nodo).and_then(|n| copia.documento.node(n));
        assert!(b.is_some_and(|b| !b.visible));
        let s = copia
            .mappa
            .dell_id("s")
            .and_then(|i| copia.mappa.elemento(i));
        let s = s.and_then(|e| e.nodo).and_then(|n| copia.documento.node(n));
        assert!(s.is_some_and(|s| matches!(s.kind, NodeKind::Group { .. })));
    }

    #[test]
    fn con_un_livello_di_fub_in_cima_la_cima_resta() {
        // Un livello di Fub e un gruppo in cima: tutti e due restano livelli
        // del motore (un gruppo non sta fuori da un livello), ma il
        // sottolivello di Inkscape dentro il livello di Fub diventa gruppo.
        let testo = format!(
            "{SVG_INKSCAPE}\n<g id=\"l1\" fub:layer=\"L\"><rect id=\"r1\" width=\"5\" height=\"5\"/><g id=\"s\" inkscape:groupmode=\"layer\"><rect id=\"r2\" width=\"5\" height=\"5\"/></g></g>\n<g id=\"g\"><rect id=\"r3\" width=\"5\" height=\"5\"/></g>\n</svg>\n"
        );
        let s = struttura(&testo);
        assert_eq!(s.len(), 2, "{s:?}");
        assert_eq!(s[0].0, "Layer l1");
        assert_eq!(s[0].1, vec!["altro r1".to_string(), "Group s".into()]);
        assert_eq!(s[1].0, "Layer g");
        // Un disegno di Fub con la carta: niente cambia.
        let testo = "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 10 10\">\n<rect id=\"fub-paper\" fub:role=\"paper\" width=\"10\" height=\"10\"/>\n<g id=\"l1\" fub:layer=\"L\"><g id=\"g\"><rect id=\"r\" width=\"2\" height=\"2\"/></g></g>\n</svg>\n";
        let prima = struttura(testo);
        assert!(
            prima.iter().all(|(t, _)| t.starts_with("Layer")),
            "{prima:?}"
        );
    }

    #[test]
    fn etichette() {
        for e in ["data-name", "aria-label", "inkscape:label", "serif:id"] {
            assert!(etichetta(e), "{e}");
        }
        for e in ["id", "xml:id", "label", "fub:layer", "xmlns:serif"] {
            assert!(!etichetta(e), "{e}");
        }
    }
}
