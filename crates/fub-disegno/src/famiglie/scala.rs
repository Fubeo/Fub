//! Le misure della scena nel documento del motore, e indietro.
//!
//! Le finestre e i pannelli del client scrivono punti, spostamenti e lunghezze nella scena (le unità
//! del `viewBox`); il motore lavora nel suo documento, che con la radice scalata (un file in
//! millimetri, un `viewBox` diverso da `width`/`height`) non coincide. La radice è una scala e uno
//! spostamento: un punto la prende intera, uno spostamento solo la scala del suo asse, una lunghezza
//! senza asse (uno spessore, una distanza) la scala media.
//!
//! - [`nel_motore`]: i campi di [`NELLA_SCENA`] di un comando, prima del motore. Un comando che non è
//!   nella tabella, o un campo che non è un numero (o una lista di numeri), resta com'è: il motore lo
//!   rifiuta come senza la radice. Una misura che manca prende il valore di serie del motore, in punti;
//!   restano in punti anche quelle con un intervallo tutto loro nel motore (gli spazi vuoti della pittura
//!   e del Crea forme, le tolleranze della Gomma e di Unisci).
//! - [`nella_scena`]: i campi di [`LETTI_DAL_MOTORE`] di una lettura, dal motore alla scena.
//!
//! Che ogni comando con una misura passi di qui lo prova `tests/uso_dei_comandi.rs`: lo stesso
//! disegno con la radice scalata dà le stesse operazioni e le stesse letture.
//!
//! Le misure che hanno già il loro passaggio stanno nella loro famiglia: il riquadro e i punti di
//! riferimento del pannello Trasforma (`trasforma.rs`), le tavole e le guide (`tavole.rs`), le forme
//! vive (`forme.rs`), i punti del testo (`testo.rs`), gli strumenti dei tracciati.

use serde_json::{Number, Value};
use vectorcraft_geom::{Affine, BezPath};

/// Che misura è un campo, e quale parte della radice prende.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Misura {
    /// La x di un punto: scala e spostamento orizzontali.
    X,
    /// La y di un punto: scala e spostamento verticali.
    Y,
    /// Uno spostamento o una larghezza: solo la scala orizzontale.
    Dx,
    /// Uno spostamento o un'altezza: solo la scala verticale.
    Dy,
    /// Una lunghezza senza asse: la scala media.
    Lunghezza,
    /// Un'area: il quadrato della scala media.
    Area,
    /// Un punto `[x, y]`; ciò che segue (la pressione) resta com'è.
    Punto,
    /// Una larghezza e un'altezza `[larghezza, altezza]`.
    Lati,
    /// Un riquadro `[x, y, larghezza, altezza]`.
    Riquadro,
    /// Due punti di fila `[x0, y0, x1, y1]`: gli angoli di un riquadro, i capi di un segmento.
    DuePunti,
    /// Una matrice `[a, b, c, d, e, f]` che muove il disegno.
    Matrice,
    /// I dati di un tracciato SVG.
    Tracciato,
}

use Misura::{Area, DuePunti, Dx, Dy, Lati, Lunghezza, Matrice, Punto, Riquadro, Tracciato, X, Y};

/// I campi di un comando con la loro misura. Un campo è un percorso: `a.b` entra in un oggetto,
/// `a[]` in ogni elemento di una lista.
type Campi = &'static [(&'static str, Misura)];

/// Il punto e la misura del rettangolo di una forma.
const RETTANGOLO: Campi = &[("x", X), ("y", Y), ("width", Dx), ("height", Dy)];
/// Il punto e lo spostamento di Incolla.
const INCOLLA: Campi = &[("center", Punto), ("dx", Dx), ("dy", Dy)];
/// La tolleranza degli Elaboratori tracciati.
const PRECISIONE: Campi = &[("precision", Lunghezza)];

/// I comandi con campi nella scena, e i campi.
const NELLA_SCENA: &[(&str, Campi)] = &[
    // Sposta… (Maiusc+Ctrl+M).
    ("object.move", &[("dx", Dx), ("dy", Dy)]),
    // Trasforma singolarmente: gli spostamenti (le scale sono in %, l'angolo in gradi).
    ("object.transformEach", &[("moveH", Dx), ("moveV", Dy)]),
    // Disponi › La misura di ciascuno.
    ("addon.arrange.size", &[("width", Dx), ("height", Dy)]),
    // Il pannello Contorno: il limite dell'angolo è un rapporto, non una lunghezza.
    (
        "stroke.set",
        &[
            ("weight", Lunghezza),
            ("dash[]", Lunghezza),
            ("dashOffset", Lunghezza),
        ],
    ),
    // Sposta tracciato.
    ("object.path.offsetPath", &[("offset", Lunghezza)]),
    // Dividi in trattini.
    (
        "addon.pathtools.divideDashes",
        &[("dash", Lunghezza), ("gap", Lunghezza)],
    ),
    // Dividi in griglia.
    (
        "object.path.splitIntoGrid",
        &[
            ("gutter", Lunghezza),
            ("columnGutter", Dx),
            ("rowGutter", Dy),
            ("width", Dx),
            ("totalWidth", Dx),
            ("height", Dy),
            ("totalHeight", Dy),
        ],
    ),
    ("object.path.simplify", &[("tolerance", Lunghezza)]),
    ("object.pathfinder.unite", PRECISIONE),
    ("object.pathfinder.minusFront", PRECISIONE),
    ("object.pathfinder.intersect", PRECISIONE),
    ("object.pathfinder.exclude", PRECISIONE),
    ("object.pathfinder.divide", PRECISIONE),
    ("object.pathfinder.trim", PRECISIONE),
    ("object.pathfinder.merge", PRECISIONE),
    ("object.pathfinder.crop", PRECISIONE),
    ("object.pathfinder.outline", PRECISIONE),
    ("object.pathfinder.minusBack", PRECISIONE),
    // Le fusioni: la distanza fra i passi e i punti del dorso.
    ("object.blend.make", &[("distance", Lunghezza)]),
    ("object.blend.options", &[("distance", Lunghezza)]),
    ("object.blend.spine.addAnchor", &[("x", X), ("y", Y)]),
    ("object.blend.spine.moveAnchor", &[("x", X), ("y", Y)]),
    ("object.blend.spine.convertAnchor", &[("x", X), ("y", Y)]),
    (
        "object.blend.spine.reshapeSegment",
        &[("dx", Dx), ("dy", Dy)],
    ),
    // Il clic di uno strumento Grafico: il punto e la misura.
    ("graph.create", RETTANGOLO),
    // Le forme.
    (
        "shape.rectangle",
        &[
            ("x", X),
            ("y", Y),
            ("width", Dx),
            ("height", Dy),
            ("radius", Lunghezza),
        ],
    ),
    ("shape.ellipse", RETTANGOLO),
    ("shape.rectangularGrid", RETTANGOLO),
    ("shape.polarGrid", RETTANGOLO),
    ("shape.line", &[("x1", X), ("y1", Y), ("x2", X), ("y2", Y)]),
    (
        "shape.arc",
        &[
            ("x1", X),
            ("y1", Y),
            ("x2", X),
            ("y2", Y),
            ("x", X),
            ("y", Y),
            ("lengthX", Dx),
            ("lengthY", Dy),
        ],
    ),
    (
        "shape.polygon",
        &[("cx", X), ("cy", Y), ("radius", Lunghezza)],
    ),
    (
        "shape.spiral",
        &[("cx", X), ("cy", Y), ("radius", Lunghezza)],
    ),
    (
        "shape.star",
        &[
            ("cx", X),
            ("cy", Y),
            ("radius1", Lunghezza),
            ("radius2", Lunghezza),
        ],
    ),
    // I tracciati.
    (
        "path.create",
        &[
            ("anchors[].x", X),
            ("anchors[].y", Y),
            ("anchors[].in", Punto),
            ("anchors[].out", Punto),
            ("d", Tracciato),
        ],
    ),
    ("path.lineCut", &[("from", Punto), ("to", Punto)]),
    ("path.mirrorCut", &[("from", Punto), ("to", Punto)]),
    (
        "path.rectCut",
        &[("rect", Riquadro), ("from", Punto), ("to", Punto)],
    ),
    (
        "path.eraseSegments",
        &[("points[]", Punto), ("width", Lunghezza)],
    ),
    ("path.joinScrub", &[("points[]", Punto)]),
    (
        "path.eraseRegion",
        &[
            ("points[]", Punto),
            ("size", Lunghezza),
            ("sizeVariation", Lunghezza),
        ],
    ),
    ("path.knife", &[("points[]", Punto)]),
    (
        "addon.pathtools.erase",
        &[("points[]", Punto), ("diameter", Lunghezza)],
    ),
    (
        "path.smoothRegion",
        &[
            ("points[]", Punto),
            ("radius", Lunghezza),
            ("fidelity", Lunghezza),
        ],
    ),
    (
        "path.blob",
        &[
            ("points[]", Punto),
            ("size", Lunghezza),
            ("sizeVariation", Lunghezza),
            ("fidelity", Lunghezza),
        ],
    ),
    (
        "path.freehand",
        &[
            ("points[]", Punto),
            ("fidelity", Lunghezza),
            ("redraw.within", Lunghezza),
        ],
    ),
    (
        "addon.pathtools.setAnchor",
        &[
            ("x", X),
            ("y", Y),
            ("inLength", Lunghezza),
            ("outLength", Lunghezza),
        ],
    ),
    (
        "addon.pathtools.extend",
        &[("to", Punto), ("length", Lunghezza)],
    ),
    ("addon.pathtools.cornerSet", &[("radius", Lunghezza)]),
    // La pittura dinamica, il Crea forme e Shaper.
    ("livePaint.fill", &[("point", Punto)]),
    (
        "livePaint.strokeEdge",
        &[
            ("point", Punto),
            ("width", Lunghezza),
            ("tolerance", Lunghezza),
        ],
    ),
    (
        "shapeBuilder.merge",
        &[
            ("points[]", Punto),
            ("rect", Riquadro),
            ("tolerance", Lunghezza),
        ],
    ),
    (
        "shaper.scribble",
        &[("points[]", Punto), ("tolerance", Lunghezza)],
    ),
    ("shaper.select", &[("point", Punto)]),
    // Le trame, le deformazioni e la marionetta (i suoi spilli stanno in `trasforma_marionetta.rs`).
    (
        "object.mesh.create",
        &[("at", Punto), ("tolerance", Lunghezza)],
    ),
    (
        "object.mesh.addLine",
        &[("x", X), ("y", Y), ("tolerance", Lunghezza)],
    ),
    ("object.mesh.movePoint", &[("x", X), ("y", Y)]),
    ("object.mesh.movePoints", &[("dx", Dx), ("dy", Dy)]),
    (
        "object.distort",
        &[("corners[]", Punto), ("from", DuePunti)],
    ),
    (
        "object.liquify",
        &[
            ("points[]", Punto),
            ("diameter", Lunghezza),
            ("width", Dx),
            ("height", Dy),
        ],
    ),
    ("object.puppetWarp", &[("expand", Lunghezza)]),
    ("object.puppetWarp.pins", &[("expand", Lunghezza)]),
    ("object.transform", &[("matrix", Matrice)]),
    // Disponi.
    ("addon.arrange.grid", &[("gapX", Dx), ("gapY", Dy)]),
    ("object.distribute", &[("spacing", Lunghezza)]),
    ("object.distributeSpacing", &[("spacing", Lunghezza)]),
    // Le quote, i simboli, le sfumature e le immagini.
    (
        "dimension.create",
        &[
            ("a", Punto),
            ("b", Punto),
            ("vertex", Punto),
            ("offset", Lunghezza),
        ],
    ),
    ("dimension.update", &[("offset", Lunghezza)]),
    ("symbol.place", &[("x", X), ("y", Y)]),
    ("symbol.addFromLibrary", &[("x", X), ("y", Y)]),
    (
        "symbol.spray",
        &[("points[]", Punto), ("radius", Lunghezza)],
    ),
    (
        "symbol.adjust",
        &[("points[]", Punto), ("radius", Lunghezza)],
    ),
    (
        "paint.setGradientGeom",
        &[("start", Punto), ("end", Punto), ("focal", Punto)],
    ),
    ("object.cropImage", &[("rect", Riquadro)]),
    // Gli appunti e la ricerca.
    ("edit.paste", INCOLLA),
    ("edit.pasteWithoutFormatting", INCOLLA),
    ("edit.duplicate", &[("dx", Dx), ("dy", Dy)]),
    ("edit.dropSelection", &[("grab", Punto), ("at", Punto)]),
    ("clipboard.importSvg", &[("center", Punto)]),
    ("clipboard.importImage", &[("center", Punto)]),
    ("clipboard.importText", &[("center", Punto)]),
    (
        "document.find",
        &[
            ("within", Riquadro),
            ("intersects", Riquadro),
            ("minWidth", Dx),
            ("maxWidth", Dx),
            ("minHeight", Dy),
            ("maxHeight", Dy),
            ("minThickness", Lunghezza),
            ("maxThickness", Lunghezza),
            ("minArea", Area),
            ("maxArea", Area),
        ],
    ),
    // Il carattere di un testo.
    (
        "text.setStyle",
        &[("size", Lunghezza), ("leading", Lunghezza)],
    ),
    (
        "text.setRangeStyle",
        &[
            ("size", Lunghezza),
            ("leading", Lunghezza),
            ("baselineShift", Lunghezza),
            ("strokeWidth", Lunghezza),
        ],
    ),
];

/// Le letture con misure del motore, e i campi. `document.node` dà il nodo del motore com'è: solo ciò
/// che i pannelli Contorno e Quota rimandano al motore torna nella scena.
const LETTI_DAL_MOTORE: &[(&str, Campi)] = &[
    (
        "document.node",
        &[
            ("strokeWidth", Lunghezza),
            ("strokeOptions.dash[]", Lunghezza),
            ("strokeOptions.dashOffset", Lunghezza),
            ("dimension.offset", Lunghezza),
        ],
    ),
    (
        "livePaint.info",
        &[
            ("faces[].bounds", DuePunti),
            ("edges[].width", Lunghezza),
            ("gaps[]", DuePunti),
        ],
    ),
    ("livePaint.gapOptions", &[("gaps[]", DuePunti)]),
    (
        "shapeBuilder.regions",
        &[
            ("regions[].bounds", DuePunti),
            ("regions[].area", Area),
            ("lines[].bounds", DuePunti),
            ("edges[].bounds", DuePunti),
        ],
    ),
    (
        "object.blend.info",
        &[
            ("distance", Lunghezza),
            ("spine.anchors[].x", X),
            ("spine.anchors[].y", Y),
            ("spine.anchors[].in", Punto),
            ("spine.anchors[].out", Punto),
        ],
    ),
    (
        "object.puppetWarp.pins",
        &[("pins[]", Punto), ("moved[]", Punto), ("expand", Lunghezza)],
    ),
    ("symbol.list", &[("symbols[].size", Lati)]),
];

/// La scala media della radice: la radice quadrata del determinante.
fn scala_media(radice: Affine) -> f64 {
    radice.determinant().abs().sqrt()
}

fn numero(x: f64) -> Value {
    Number::from_f64(x).map_or(Value::Null, Value::Number)
}

/// I campi di [`NELLA_SCENA`] del comando `id`, dalla scena al documento del motore.
pub(super) fn nel_motore(id: &str, radice: Affine, valore: &mut Value) {
    porta(NELLA_SCENA, id, radice, valore);
}

/// I campi di [`LETTI_DAL_MOTORE`] della lettura di `id`, dal documento del motore alla scena.
pub(super) fn nella_scena(id: &str, radice: Affine, lettura: &mut Value) {
    if radice.determinant() != 0.0 {
        porta(LETTI_DAL_MOTORE, id, radice.inverse(), lettura);
    }
}

fn porta(tabella: &[(&str, Campi)], id: &str, m: Affine, valore: &mut Value) {
    if m == Affine::IDENTITY {
        return;
    }
    let Some((_, campi)) = tabella.iter().find(|(comando, _)| *comando == id) else {
        return;
    };
    for (percorso, misura) in *campi {
        visita(valore, percorso, &mut |v| porta_uno(*misura, m, v));
    }
}

/// Chiama `f` su ogni valore che il percorso trova; dove non c'è niente non fa niente.
fn visita(v: &mut Value, percorso: &str, f: &mut dyn FnMut(&mut Value)) {
    let (passo, resto) = percorso
        .split_once('.')
        .map_or((percorso, None), |(passo, resto)| (passo, Some(resto)));
    let mut avanti = |v: &mut Value| match resto {
        Some(resto) => visita(v, resto, f),
        None => f(v),
    };
    match passo.strip_suffix("[]") {
        Some(lista) => {
            if let Some(lista) = v.get_mut(lista).and_then(Value::as_array_mut) {
                lista.iter_mut().for_each(avanti);
            }
        }
        None => {
            if let Some(v) = v.get_mut(passo) {
                avanti(v);
            }
        }
    }
}

/// Una misura per la matrice `m` (la radice, o la sua inversa).
fn porta_uno(misura: Misura, m: Affine, v: &mut Value) {
    let [a, _, _, d, e, f] = m.as_coeffs();
    let media = scala_media(m);
    let cambia = |v: &mut Value, come: &dyn Fn(f64) -> f64| {
        if let Some(x) = v.as_f64() {
            *v = numero(come(x));
        }
    };
    match misura {
        X => cambia(v, &|x| a * x + e),
        Y => cambia(v, &|x| d * x + f),
        Dx => cambia(v, &|x| a * x),
        Dy => cambia(v, &|x| d * x),
        Lunghezza => cambia(v, &|x| x * media),
        Area => cambia(v, &|x| x * media * media),
        Punto | Lati | Riquadro | DuePunti => {
            let misure = match misura {
                Punto => [X, Y].as_slice(),
                Lati => &[Dx, Dy],
                Riquadro => &[X, Y, Dx, Dy],
                _ => &[X, Y, X, Y],
            };
            let Some(lista) = v.as_array_mut().filter(|l| l.len() >= misure.len()) else {
                return;
            };
            for (v, misura) in lista.iter_mut().zip(misure) {
                porta_uno(*misura, m, v);
            }
        }
        Matrice => {
            let numeri = v
                .as_array()
                .and_then(|l| l.iter().map(Value::as_f64).collect::<Option<Vec<_>>>())
                .and_then(|l| <[f64; 6]>::try_from(l).ok());
            if let (Some(numeri), true) = (numeri, m.determinant() != 0.0) {
                let portata = m * Affine::new(numeri) * m.inverse();
                *v = portata.as_coeffs().into_iter().map(numero).collect();
            }
        }
        Tracciato => {
            if let Some(mut tracciato) = v.as_str().and_then(|d| BezPath::from_svg(d).ok()) {
                tracciato.apply_affine(m);
                *v = Value::from(tracciato.to_svg());
            }
        }
    }
}

#[cfg(test)]
mod prove {
    use super::*;
    use serde_json::json;

    /// La radice di un file in millimetri a metà: scala 2, spostata di (10, 20).
    fn radice() -> Affine {
        Affine::new([2.0, 0.0, 0.0, 2.0, 10.0, 20.0])
    }

    #[test]
    fn ogni_misura_prende_la_sua_parte_della_radice() {
        let mut v = json!({"x": 5, "y": 5, "width": 30, "height": 10, "type": "column"});
        nel_motore("graph.create", radice(), &mut v);
        assert_eq!(
            v,
            json!({"x": 20.0, "y": 30.0, "width": 60.0, "height": 20.0, "type": "column"})
        );
        let mut v = json!({"dx": 5, "dy": -5});
        nel_motore("object.move", radice(), &mut v);
        assert_eq!(v, json!({"dx": 10.0, "dy": -10.0}));
        let mut v = json!({"weight": 3, "dash": [6, 3], "miterLimit": 4});
        nel_motore("stroke.set", radice(), &mut v);
        assert_eq!(
            v,
            json!({"weight": 6.0, "dash": [12.0, 6.0], "miterLimit": 4})
        );
        let mut v = json!({"distance": 7, "spacing": "distance"});
        nel_motore("object.blend.options", radice(), &mut v);
        assert_eq!(v, json!({"distance": 14.0, "spacing": "distance"}));
    }

    #[test]
    fn senza_radice_o_fuori_tabella_niente_cambia() {
        let prima = json!({"dx": 5, "dy": "tanto"});
        let mut v = prima.clone();
        nel_motore("object.move", Affine::IDENTITY, &mut v);
        assert_eq!(v, prima);
        nel_motore("object.rotate", radice(), &mut v);
        assert_eq!(v, prima);
        // Un valore che non è un numero resta: il motore lo rifiuta come sempre.
        nel_motore("object.move", radice(), &mut v);
        assert_eq!(v, json!({"dx": 10.0, "dy": "tanto"}));
        // Un tratteggio nullo (contorno pieno) resta nullo.
        let mut v = json!({"dash": null});
        nel_motore("stroke.set", radice(), &mut v);
        assert_eq!(v, json!({"dash": null}));
    }

    #[test]
    fn il_tratto_letto_torna_nella_scena() {
        let mut lettura = json!({"strokeWidth": 8, "strokeOptions": {"dash": [12, 6], "dashOffset": 4, "miterLimit": 10}});
        nella_scena("document.node", radice(), &mut lettura);
        assert_eq!(
            lettura,
            json!({"strokeWidth": 4.0, "strokeOptions": {"dash": [6.0, 3.0], "dashOffset": 2.0, "miterLimit": 10}})
        );
    }
}
