//! Che cosa ogni comando può toccare, camminando su tutti i comandi: la sola lettura e i blocchi
//! fermano chi cambia il file e nessun altro, e un oggetto nominato negli argomenti passa dalla
//! stessa verifica di uno scelto. Un comando nuovo ci passa da sé: i casi delle righe della mappa
//! (`tests/famiglie/`) danno il disegno e gli argomenti, il motore dà l'elenco.

use std::collections::{BTreeMap, BTreeSet};

use fub_abi::{DrawingCommandRequest, DrawingOutcome, DrawingRefusal};
use fub_disegno::catalogo::{riga, FonteMappa, Stato};
use fub_disegno::famiglie::PREFISSO;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

use super::casi::{cartella_famiglie, disegni_di_prova, leggi_cartella, Atteso, Caso};
use super::common::{applica::applica, apri, confronta_ops, esegui, nodo, ops_di, Confronto};

/// I comandi che scrivono anche con un oggetto bloccato scelto: guardano le righe degli argomenti
/// (la scheda Livelli), non la selezione.
const PER_RIGA: [&str; 2] = ["object.unlockAll", "node.move"];

/// Le letture che aprono Ricolora o preparano un incolla: vanno dove va la scrittura.
const COME_LA_SCRITTURA: [&str; 7] = [
    "recolor.colors",
    "recolor.reduce",
    "recolor.randomize",
    "clipboard.importSvg",
    "clipboard.importImage",
    "clipboard.importText",
    "clipboard.conflicts",
];

fn casi_del_motore() -> Vec<Caso> {
    leggi_cartella(&cartella_famiglie())
        .expect("i casi si leggono")
        .into_iter()
        .filter(|c| c.fonte == FonteMappa::Motore)
        .collect()
}

/// Il caso su un altro testo dello stesso disegno; `None` se non arriva al motore.
fn prova(caso: &Caso, testo: &str) -> Option<DrawingOutcome> {
    let (mut d, _) = Disegno::apri_con(&disegni_di_prova(), testo).expect("si apre");
    let passi = caso
        .prima
        .iter()
        .map(|p| (&p.id, &p.selezione, &p.argomenti))
        .chain([(&caso.id, &caso.selezione, &caso.argomenti)]);
    let mut ultimo = None;
    for (id, selezione, valore) in passi {
        ultimo = d
            .comando(DrawingCommandRequest {
                revision: d.revisione(),
                id: format!("{PREFISSO}{id}"),
                selection: selezione.clone(),
                value: valore.clone(),
                preview: false,
            })
            .ok();
    }
    ultimo
}

/// Il caso, fatto sul suo disegno, legge o sceglie soltanto.
fn legge(caso: &Caso) -> bool {
    matches!(
        caso.atteso,
        Atteso::Lettura(_) | Atteso::LetturaParziale(_) | Atteso::Selezione(_)
    ) && !COME_LA_SCRITTURA.contains(&caso.id.as_str())
        && vectorcraft_engine::find_command(&caso.id)
            .is_some_and(|c| !c.journal || caso.id.starts_with("select."))
}

fn fermato(esito: &DrawingOutcome) -> bool {
    matches!(
        esito.refused,
        Some(DrawingRefusal::Unsupported | DrawingRefusal::Locked)
    )
}

#[test]
fn la_sola_lettura_ferma_ogni_scrittura_e_nessuna_lettura() {
    let mut sbagliati = Vec::new();
    for caso in casi_del_motore() {
        let testo = caso.disegno.replacen(" fub:version=\"1\"", "", 1);
        if testo == caso.disegno {
            continue;
        }
        let Some(esito) = prova(&caso, &testo) else {
            continue;
        };
        if esito.ops.is_some() {
            sbagliati.push(format!("{} scrive", caso.id));
        }
        if legge(&caso) && fermato(&esito) {
            sbagliati.push(format!("{} non legge: {:?}", caso.id, esito.refused));
        }
    }
    sbagliati.dedup();
    assert!(sbagliati.is_empty(), "{}", sbagliati.join("\n"));
}

#[test]
fn un_oggetto_bloccato_scelto_ferma_ogni_scrittura_e_nessuna_lettura() {
    let mut sbagliati = Vec::new();
    for caso in casi_del_motore() {
        if caso.selezione.is_empty() || caso.id.starts_with("layer.") {
            continue;
        }
        // Il blocco di una forma di ritaglio sta sull'oggetto che la usa, non nelle definizioni.
        if caso.disegno.contains("<clipPath") {
            continue;
        }
        let mut testo = caso.disegno.clone();
        for id in &caso.selezione {
            let id = format!("id=\"{id}\"");
            testo = testo.replacen(&id, &format!("{id} fub:locked=\"true\""), 1);
        }
        // Un disegno dove l'oggetto era già bloccato non direbbe niente di nuovo.
        if testo.contains("fub:locked=\"true\" fub:locked") || caso.disegno.contains("fub:locked") {
            continue;
        }
        let Some(esito) = prova(&caso, &testo) else {
            continue;
        };
        if esito.ops.is_some() && !PER_RIGA.contains(&caso.id.as_str()) {
            sbagliati.push(format!("{} scrive", caso.id));
        }
        if legge(&caso) && fermato(&esito) {
            sbagliati.push(format!("{} non legge: {:?}", caso.id, esito.refused));
        }
    }
    sbagliati.dedup();
    assert!(sbagliati.is_empty(), "{}", sbagliati.join("\n"));
}

/// Un oggetto libero e, bloccati dal loro livello, un tracciato e un gruppo.
const NOMINATI: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
  <g id="l1a2b3c4d" fub:layer="Livello 1"><path id="oa1a1a1a1" d="M10 10 L90 10 L90 90 L10 90 Z" fill="#ff0000" stroke="#000000"/></g>
  <g id="l5e6f7a8b" fub:layer="Livello 2" fub:locked="true"><path id="ob2b2b2b2" d="M50 50 L130 50 L130 130 L50 130 Z" fill="#00ff00" stroke="#000000"/><g id="gc3c3c3c3"><rect id="od4d4d4d4" x="200" y="10" width="30" height="30" fill="#0000ff"/><rect id="oe5e5e5e5" x="220" y="20" width="30" height="30" fill="#00ffff"/></g></g>
</svg>"##;

/// Le chiavi degli argomenti che nominano un oggetto.
const CHIAVI: [&str; 9] = [
    "id", "ids", "group", "path", "parent", "node", "layer", "source", "key",
];

#[test]
fn ogni_id_degli_argomenti_passa_dalla_stessa_verifica_degli_oggetti_scelti() {
    // Gli argomenti dei casi, per arrivare in fondo ai comandi che ne vogliono altri.
    let mut di_un_caso: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    for caso in casi_del_motore() {
        di_un_caso.entry(caso.id).or_default().push(caso.argomenti);
    }
    let mut provati = 0;
    let mut sbagliati = Vec::new();
    for c in vectorcraft_engine::command_specs() {
        let fatta = riga(FonteMappa::Motore, c.id).is_some_and(|r| r.stato == Stato::Fatto);
        // I livelli hanno i controlli loro (`livelli.rs`); `group` dei campioni è un gruppo di colori.
        let altrove = ["layer.", "swatch.", "recolor.", "colorTheme."]
            .iter()
            .any(|p| c.id.starts_with(p));
        if !fatta || !c.journal || altrove || PER_RIGA.contains(&c.id) {
            continue;
        }
        let parole: Vec<&str> = c
            .params
            .split(|p: char| !p.is_ascii_alphanumeric())
            .collect();
        for chiave in CHIAVI.iter().filter(|k| parole.contains(k)) {
            for bersaglio in ["ob2b2b2b2", "gc3c3c3c3", "od4d4d4d4"] {
                let mut basi = di_un_caso.get(c.id).cloned().unwrap_or_default();
                basi.push(json!({}));
                basi.dedup();
                for mut valore in basi {
                    let Some(campi) = valore.as_object_mut() else {
                        continue;
                    };
                    let (mut d, _) = apri(NOMINATI);
                    let n = nodo(&mut d, bersaglio);
                    CHIAVI.iter().for_each(|k| {
                        campi.remove(*k);
                    });
                    campi.insert(
                        (*chiave).to_string(),
                        if *chiave == "ids" {
                            json!([n])
                        } else {
                            json!(n)
                        },
                    );
                    provati += 1;
                    let Ok(esito) = esegui(&mut d, c.id, &["oa1a1a1a1"], valore.clone()) else {
                        continue;
                    };
                    let Some(ops) = &esito.ops else { continue };
                    // Un comando che la famiglia fa sugli oggetti scelti può ignorare l'id: conta che
                    // ciò che è bloccato non cambi.
                    let tocca = [
                        "l5e6f7a8b",
                        "ob2b2b2b2",
                        "gc3c3c3c3",
                        "od4d4d4d4",
                        "oe5e5e5e5",
                    ]
                    .iter()
                    .any(|id| ops.contains(&format!("\"{id}\"")));
                    sbagliati.push(format!("{} {chiave} {bersaglio} tocca={tocca}", c.id));
                }
            }
        }
    }
    sbagliati.dedup();
    assert!(provati > 100, "solo {provati} prove");
    assert!(
        sbagliati.is_empty(),
        "{provati} prove\n{}",
        sbagliati.join("\n")
    );
}

/// Il testo del disegno con la radice scalata due volte: `width` e `height` doppi, `viewBox` uguale.
/// `None` se `width` e `height` non sono quelli del `viewBox`.
fn raddoppiato(disegno: &str) -> Option<String> {
    let dentro = disegno.split_once("viewBox=\"0 0 ")?.1.split_once('"')?.0;
    let (l, a) = dentro.split_once(' ')?;
    let misura = |l: &str, a: &str| format!("width=\"{l}\" height=\"{a}\"");
    let doppio = |n: &str| n.parse::<f64>().ok().map(|n| (n * 2.0).to_string());
    let testo = disegno.replacen(&misura(l, a), &misura(&doppio(l)?, &doppio(a)?), 1);
    (testo != disegno).then_some(testo)
}

/// Le ricette tengono le misure del motore: dal testo scritto si confronta il disegno.
fn senza_ricetta(v: &mut Value) {
    match v {
        Value::String(s) => {
            while let Some((prima, dopo)) = s.split_once("<metadata").and_then(|(prima, resto)| {
                resto
                    .split_once("</metadata>")
                    .map(|(_, dopo)| (prima.to_owned(), dopo.to_owned()))
            }) {
                *s = prima + &dopo;
            }
        }
        Value::Array(l) => l.iter_mut().for_each(senza_ricetta),
        Value::Object(o) => o.values_mut().for_each(senza_ricetta),
        _ => {}
    }
}

/// I comandi che con la radice scalata danno altro, e perché è giusto così. Il secondo nome è il
/// campo che lo decide: con quel campo negli argomenti il comando non è un'eccezione.
const IN_PUNTI: &[(&str, &[(&str, &str)])] = &[
    (
        "il contorno di serie è di un punto",
        &[
            ("appearance.addStroke", "width"),
            ("paint.default", ""),
            ("path.create", ""),
            ("path.curvature", ""),
            ("shape.arc", ""),
            ("shape.ellipse", ""),
            ("shape.line", ""),
            ("shape.polarGrid", ""),
            ("shape.polygon", ""),
            ("shape.rectangle", ""),
            ("shape.rectangularGrid", ""),
            ("shape.spiral", ""),
            ("shape.star", ""),
            ("object.pathfinder.outline", ""),
            ("object.objectsOnPath.attach", ""),
            ("object.objectsOnPath.options", ""),
        ],
    ),
    (
        "la misura che manca è quella di serie, in punti",
        &[
            ("path.blob", "size"),
            ("path.freehand", "fidelity"),
            ("path.eraseSegments", "width"),
            ("path.smoothRegion", "radius"),
            ("addon.arrange.grid", "gapX"),
            ("text.areaOptions", ""),
            ("object.blend.info", ""),
            ("artboard.new", "x"),
            ("artboard.duplicate", ""),
            ("artboard.rearrange", "spacing"),
            ("edit.paste", "svg"),
        ],
    ),
    (
        "il passo e i limiti sono del motore, in punti",
        &[
            ("path.joinScrub", ""),
            ("stroke.set", ""),
            ("object.nudge", ""),
            ("object.makePixelPerfect", ""),
            ("type.step", ""),
            ("type.size.decrease", ""),
            ("type.size.decreaseByFive", ""),
            ("type.size.increase", ""),
            ("type.size.increaseByFive", ""),
        ],
    ),
    (
        "lo stile di quote e grafici è in punti",
        &[
            ("dimension.create", ""),
            ("dimension.update", ""),
            ("dimension.applyToAll", ""),
            ("graph.create", ""),
            ("graph.setData", ""),
        ],
    ),
    (
        "gli appunti di fuori e le raccolte portano la loro misura, in punti",
        &[
            ("edit.pasteInBack", ""),
            ("edit.pasteInFront", ""),
            ("edit.pasteInPlace", ""),
            ("edit.pasteOnAllArtboards", ""),
            ("edit.pasteWithoutFormatting", ""),
            ("symbol.addFromLibrary", ""),
        ],
    ),
    (
        "i nodi e i file come li ha il motore",
        &[
            ("document.inspect", ""),
            ("document.json", ""),
            ("document.node", ""),
            ("clipboard.exportPng", ""),
            ("clipboard.exportSvg", ""),
        ],
    ),
    (
        "la griglia, le sfumature e gli arrotondamenti si calcolano in punti",
        &[
            // Le misure le provano `la_marionetta_ha_la_misura_della_scena` e
            // `gli_spilli_letti_e_rimandati_non_muovono_niente`.
            ("object.puppetWarp", ""),
            ("object.puppetWarp.pins", ""),
            ("path.lineCut", ""),
            ("effect.expandAppearance", ""),
            ("type.orientation.horizontal", ""),
        ],
    ),
    (
        // La misura la prova `i_comandi_dei_simboli_hanno_la_misura_della_scena`.
        "lo Spruzzo sparge a caso, e il caso nasce dai punti del motore",
        &[("symbol.spray", "")],
    ),
];

/// Le misure degli argomenti sono della scena: lo stesso disegno con la radice scalata due volte dà
/// le stesse operazioni.
#[test]
fn ogni_comando_da_le_stesse_operazioni_con_la_radice_scalata() {
    let mut sbagliati = Vec::new();
    let mut provati = 0;
    let eccezioni: Vec<_> = IN_PUNTI.iter().flat_map(|(_, c)| c.iter()).collect();
    let mut servite = BTreeSet::new();
    for caso in casi_del_motore() {
        let Some(doppio) = raddoppiato(&caso.disegno) else {
            continue;
        };
        provati += 1;
        let com_e = |e: Option<DrawingOutcome>| {
            e.map_or(json!("errore"), |e| {
                let mut ops = ops_di(&e);
                senza_ricetta(&mut ops);
                json!({"ops": ops, "rifiuto": format!("{:?}", e.refused), "lettura": e.reading})
            })
        };
        let (prima, dopo) = (
            com_e(prova(&caso, &caso.disegno)),
            com_e(prova(&caso, &doppio)),
        );
        for parte in ["ops", "rifiuto", "lettura"] {
            if let Confronto::Diverse(dove) = confronta_ops(&prima[parte], &dopo[parte], None) {
                if let Some((id, _)) = eccezioni
                    .iter()
                    .find(|(id, campo)| caso.id == *id && caso.argomenti.get(campo).is_none())
                {
                    servite.insert(*id);
                    continue;
                }
                sbagliati.push(format!(
                    "SBAGLIATO § {} § {parte} § {} § {}",
                    caso.id,
                    caso.argomenti,
                    dove.chars()
                        .take(300)
                        .collect::<String>()
                        .replace('\n', " ")
                ));
            }
        }
    }
    assert!(
        sbagliati.is_empty(),
        "{provati} prove\n{}",
        sbagliati.join("\n")
    );
    for (id, _) in eccezioni {
        assert!(
            servite.contains(id),
            "{id} non è più un'eccezione: toglilo da IN_PUNTI"
        );
    }
}

/// Taglia si prova prima di copiare: l'anteprima di un oggetto libero va e non tocca il disegno,
/// quella di un oggetto bloccato o di un disegno in sola lettura è rifiutata.
#[test]
fn l_anteprima_di_taglia_dice_se_il_taglio_andrebbe() {
    let prova = |testo: &str, scelto: &str| {
        let (mut d, _) = apri(testo);
        let prima = d.revisione();
        let esito = d
            .comando(DrawingCommandRequest {
                revision: d.revisione(),
                id: format!("{PREFISSO}edit.cut"),
                selection: vec![scelto.to_string()],
                value: json!({}),
                preview: true,
            })
            .expect("il comando risponde");
        assert!(esito.ops.is_none());
        assert_eq!(d.revisione(), prima);
        // Il taglio vero, dopo la prova, dà lo stesso rifiuto.
        let vero = esegui(&mut d, "edit.cut", &[scelto], json!({})).expect("il comando risponde");
        assert_eq!(vero.refused, esito.refused);
        assert_eq!(vero.ops.is_some(), esito.refused.is_none());
        esito.refused
    };
    assert_eq!(prova(NOMINATI, "oa1a1a1a1"), None);
    assert_eq!(prova(NOMINATI, "ob2b2b2b2"), Some(DrawingRefusal::Locked));
    let sola_lettura = NOMINATI.replacen(" fub:version=\"1\"", "", 1);
    assert!(prova(&sola_lettura, "oa1a1a1a1").is_some());
}

/// Un simbolo che un `<use>` del file ripete senza essere un'istanza del motore non si toglie: il
/// disegno del `<use>` sparirebbe. Con una scala diversa sui due assi il motore non riconosce
/// un'istanza col contorno.
#[test]
fn un_simbolo_ancora_usato_dal_file_non_si_toglie() {
    let mut provati = 0;
    for caso in casi_del_motore().iter().filter(|c| c.id == "symbol.delete") {
        let dentro = caso
            .disegno
            .split_once("viewBox=\"0 0 ")
            .expect("un viewBox")
            .1;
        let (l, resto) = dentro.split_once(' ').expect("la larghezza");
        let a = resto.split_once('"').expect("l'altezza").0;
        let largo = caso.disegno.replacen(
            &format!("width=\"{l}\" height=\"{a}\""),
            &format!("width=\"1000\" height=\"{a}\" preserveAspectRatio=\"none\""),
            1,
        );
        assert_ne!(largo, caso.disegno);
        let esito = prova(caso, &largo).expect("il comando risponde");
        provati += 1;
        assert!(esito.ops.is_none(), "{:?}", esito.ops);
        assert_eq!(esito.refused, Some(DrawingRefusal::Unsupported));
    }
    assert!(provati > 0);
}

/// Un disegno di 400x300 con `definizioni` e `corpo`, dentro un livello.
fn con_simboli(definizioni: &str, corpo: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><defs id="fub-defs">{definizioni}</defs><g id="l1a2b3c4d" fub:layer="Livello 1">{corpo}</g></svg>"##
    )
}

/// Il testo di `testo` dopo il comando, riaperto da capo.
fn dopo(testo: &str, id: &str, scelti: &[&str], valore: Value) -> String {
    let (mut d, _) = apri(testo);
    let esito = esegui(&mut d, id, scelti, valore).expect("il comando risponde");
    assert_eq!(esito.refused, None, "{id}");
    applica(testo, &ops_di(&esito)).expect("le operazioni si applicano")
}

/// Le istanze del testo: dove e quanto grandi sono, nell'ordine del file.
fn istanze(testo: &str) -> Vec<String> {
    testo
        .split("<use ")
        .skip(1)
        .map(|u| {
            let u = u.split_once('>').map_or(u, |(u, _)| u);
            u.split_once("transform=\"")
                .and_then(|(_, t)| t.split_once('"'))
                .map_or(String::new(), |(t, _)| t.to_owned())
        })
        .collect()
}

const UN_SIMBOLO: &str = r##"<symbol id="r1uno1uno" overflow="visible"><title>Uno</title><rect id="osimbolo1" x="-20" y="-20" width="40" height="40" fill="#ff0000"/></symbol>"##;

/// Ridefinire un simbolo lascia le altre istanze grandi com'erano, con qualunque radice: libere, in un
/// gruppo e con una matrice loro, anche ridefinendolo due volte di fila.
#[test]
fn ridefinire_un_simbolo_non_cambia_la_misura_delle_altre_istanze() {
    let quadrato = |id: &str, x: u32| {
        format!(r##"<rect id="{id}" x="{x}" y="200" width="40" height="40" fill="#0000ff"/>"##)
    };
    let uso = |id: &str, m: &str| {
        format!(r##"<use id="{id}" transform="matrix({m})" href="#r1uno1uno"/>"##)
    };
    let del_file = con_simboli(
        UN_SIMBOLO,
        &format!(
            r#"{}<g id="gc3c3c3c3" transform="translate(200 0)">{}</g>{}{}{}"#,
            uso("ou1u1u1u1", "1 0 0 1 40 40"),
            uso("ou2u2u2u2", "1 0 0 1 60 40"),
            uso("ou3u3u3u3", "2 0 0.5 0.75 120 100"),
            quadrato("oa1a1a1a1", 20),
            quadrato("ob2b2b2b2", 100),
        ),
    );
    let di_fub = con_simboli(
        "",
        &[
            quadrato("oc3c3c3c3", 200),
            quadrato("oa1a1a1a1", 20),
            quadrato("ob2b2b2b2", 100),
        ]
        .concat(),
    );
    for (disegno, attese) in [
        (
            &del_file,
            vec![
                "matrix(1 0 0 1 40 40)",
                "matrix(1 0 0 1 60 40)",
                "matrix(2 0 0.5 0.75 120 100)",
                "matrix(1 0 0 1 40 220)",
                "matrix(1 0 0 1 120 220)",
            ],
        ),
        (
            &di_fub,
            vec![
                "matrix(1 0 0 1 220 220)",
                "matrix(1 0 0 1 40 220)",
                "matrix(1 0 0 1 120 220)",
            ],
        ),
    ] {
        for testo in [disegno.clone(), raddoppiato(disegno).expect("si raddoppia")] {
            let testo = if disegno == &di_fub {
                dopo(&testo, "symbol.new", &["oc3c3c3c3"], json!({"name": "Uno"}))
            } else {
                testo
            };
            let testo = dopo(
                &testo,
                "symbol.update",
                &["oa1a1a1a1"],
                json!({"name": "Uno"}),
            );
            assert_eq!(istanze(&testo), attese[..attese.len() - 1], "{testo}");
            let testo = dopo(
                &testo,
                "symbol.update",
                &["ob2b2b2b2"],
                json!({"name": "Uno"}),
            );
            assert_eq!(istanze(&testo), attese, "{testo}");
        }
    }
}

/// Un'istanza la cui arte sta lontana dall'origine del simbolo gira dove la mostra il motore: la
/// matrice tiene i decimali che servono a quell'arte, da sola e dentro un gruppo.
#[test]
fn un_istanza_con_l_arte_lontana_gira_senza_spostarsi() {
    const LONTANO: f64 = 9000.0;
    let simbolo = format!(
        r##"<symbol id="r1uno1uno" overflow="visible"><title>Uno</title><rect id="osimbolo1" x="{LONTANO}" y="{LONTANO}" width="40" height="40" fill="#ff0000"/></symbol>"##
    );
    let uso =
        r##"<use id="ou1u1u1u1" transform="matrix(1 0 0 1 -8900 -8900)" href="#r1uno1uno"/>"##;
    let gruppo = format!(r#"<g id="gc3c3c3c3">{uso}</g>"#);
    for (corpo, scelto) in [(uso, "ou1u1u1u1"), (&gruppo, "gc3c3c3c3")] {
        let testo = dopo(
            &con_simboli(&simbolo, corpo),
            "object.rotate",
            &[scelto],
            json!({"angle": 30}),
        );
        let (_, dal_scelto) = testo
            .split_once(&format!("id=\"{scelto}\""))
            .expect("l'oggetto");
        let (_, m) = dal_scelto.split_once("matrix(").expect("la matrice");
        let (m, _) = m.split_once(')').expect("la matrice intera");
        let c: Vec<f64> = m
            .split(' ')
            .map(|n| n.parse().expect("un numero"))
            .collect();
        let (cos, sen) = (c[0], c[1].abs());
        let giusti = (30_f64.to_radians().cos(), 30_f64.to_radians().sin());
        let scarto = ((cos - giusti.0).abs() + (sen - giusti.1).abs()) * LONTANO;
        assert!(scarto < 0.1, "{scelto}: {scarto} in {testo}");
    }
}

/// Un simbolo del file si mette, si duplica e si scioglie nella sua misura, con qualunque radice.
#[test]
fn un_simbolo_del_file_ha_la_sua_misura_con_qualunque_radice() {
    let disegno = con_simboli(
        UN_SIMBOLO,
        r##"<use id="ou1u1u1u1" transform="matrix(1 0 0 1 40 40)" href="#r1uno1uno"/>"##,
    );
    for testo in [
        disegno.clone(),
        raddoppiato(&disegno).expect("si raddoppia"),
    ] {
        let messo = dopo(
            &testo,
            "symbol.place",
            &[],
            json!({"name": "Uno", "x": 100, "y": 90}),
        );
        assert_eq!(
            istanze(&messo),
            ["matrix(1 0 0 1 40 40)", "matrix(1 0 0 1 100 90)"]
        );
        let copia = dopo(&testo, "symbol.duplicate", &[], json!({"name": "Uno"}));
        assert_eq!(
            copia.matches(r#"width="40" height="40""#).count(),
            2,
            "{copia}"
        );
        let sciolto = dopo(&testo, "symbol.breakLink", &["ou1u1u1u1"], json!({}));
        assert!(
            sciolto.contains("M20 20 L60 20 L60 60 L20 60 Z"),
            "{sciolto}"
        );
        let (mut d, _) = apri(&testo);
        let lista = esegui(&mut d, "symbol.list", &[], json!({})).expect("risponde");
        assert_eq!(
            lista.reading.expect("legge")["symbols"][0]["size"],
            json!([20.0, 20.0])
        );
    }
}

/// Gli spilli che la marionetta legge, rimandati come sono, non muovono niente.
#[test]
fn gli_spilli_letti_e_rimandati_non_muovono_niente() {
    let disegno = con_simboli(
        "",
        r##"<path id="oa1a1a1a1" d="M20 20 L120 20 L120 100 L20 100 Z" fill="#0000ff"/>"##,
    );
    for testo in [
        disegno.clone(),
        raddoppiato(&disegno).expect("si raddoppia"),
    ] {
        for valore in [json!({}), json!({"expand": 8})] {
            let (mut d, _) = apri(&testo);
            let letti = esegui(
                &mut d,
                "object.puppetWarp.pins",
                &["oa1a1a1a1"],
                valore.clone(),
            )
            .expect("risponde")
            .reading
            .expect("gli spilli");
            assert_eq!(letti["pins"], letti["moved"], "{letti}");
            if let Some(expand) = valore.get("expand") {
                assert_eq!(letti["expand"].as_f64(), expand.as_f64(), "{letti}");
            }
            let esito = esegui(&mut d, "object.puppetWarp", &["oa1a1a1a1"], letti.clone())
                .expect("risponde");
            assert_eq!(ops_di(&esito), Value::Null, "{letti}");
        }
    }
}

/// I comandi dei simboli, su un simbolo senza contorno e su uno con: con la radice scalata danno le
/// stesse operazioni, gli stessi rifiuti e le stesse letture, e ognuno fa qualcosa.
#[test]
fn i_comandi_dei_simboli_hanno_la_misura_della_scena() {
    stesse_misure_con_la_radice_scalata(UN_SIMBOLO, "matrix(2 0 0 1 60 60)");
    let con_contorno = UN_SIMBOLO.replace(
        "/></symbol>",
        r##" stroke="#000000" stroke-width="4"/></symbol>"##,
    );
    assert_ne!(con_contorno, UN_SIMBOLO);
    // Col contorno un'istanza allargata non è più un'istanza per il motore: qui è girata.
    stesse_misure_con_la_radice_scalata(&con_contorno, "matrix(0 1 -1 0 60 60)");
}

fn stesse_misure_con_la_radice_scalata(un_simbolo: &str, seconda: &str) {
    let due = un_simbolo
        .replace("r1uno1uno", "r2due2due")
        .replace("Uno", "Due")
        .replace("osimbolo1", "osimbolo2")
        .replace("#ff0000", "#00ff00");
    let disegno = con_simboli(
        &format!("{un_simbolo}{due}"),
        &format!(
            r##"<use id="ou1u1u1u1" transform="matrix(1 0 0 1 60 60)" href="#r1uno1uno"/><g id="gc3c3c3c3" transform="translate(100 0)"><use id="ou2u2u2u2" transform="{seconda}" href="#r1uno1uno"/></g>"##
        ),
    );
    let uno = ["ou1u1u1u1"].as_slice();
    let regola = |strumento: &str| json!({"tool": strumento, "points": [[62, 58], [70, 66]], "radius": 30, "intensity": 8, "color": "#0000ff"});
    let prove: Vec<(&str, &[&str], Value)> = vec![
        ("symbol.adjust", &[], regola("size")),
        ("symbol.adjust", &[], regola("shift")),
        ("symbol.adjust", &[], regola("scrunch")),
        ("symbol.adjust", &[], regola("spin")),
        ("symbol.adjust", &[], regola("screen")),
        ("symbol.breakLink", uno, json!({})),
        ("symbol.breakLink", &["ou2u2u2u2"], json!({})),
        ("symbol.delete", &[], json!({"name": "Uno"})),
        ("symbol.edit", &[], json!({"name": "Uno"})),
        ("symbol.list", &[], json!({})),
        (
            "symbol.place",
            &[],
            json!({"name": "Uno", "x": 100, "y": 90}),
        ),
        (
            "symbol.place",
            &[],
            json!({"name": "Uno", "x": 100, "y": 90, "scale": 2}),
        ),
        ("symbol.place", &[], json!({"name": "Uno"})),
        ("symbol.replace", uno, json!({"name": "Due"})),
        ("symbol.selectInstances", &[], json!({"name": "Uno"})),
        (
            "symbol.spray",
            &[],
            json!({"name": "Uno", "points": [[60, 60]], "radius": 30, "alt": true}),
        ),
        ("symbol.unused", &[], json!({})),
    ];
    let com_e = |testo: &str, id: &str, scelti: &[&str], valore: &Value| {
        let (mut d, _) = apri(testo);
        esegui(&mut d, id, scelti, valore.clone()).map_or(json!("errore"), |e| {
            json!({"ops": ops_di(&e), "rifiuto": format!("{:?}", e.refused), "scelti": e.selection, "lettura": e.reading})
        })
    };
    let doppio = raddoppiato(&disegno).expect("si raddoppia");
    let mut sbagliati = Vec::new();
    for (id, scelti, valore) in &prove {
        let (prima, dopo) = (
            com_e(&disegno, id, scelti, valore),
            com_e(&doppio, id, scelti, valore),
        );
        if let Confronto::Diverse(dove) = confronta_ops(&prima, &dopo, None) {
            sbagliati.push(format!("{id} {valore}\n  {dove}\n  {prima}\n  {dopo}"));
        }
        // Modificare un simbolo Fub lo rifiuta sempre.
        if *id != "symbol.edit" && prima["rifiuto"] != "None" {
            sbagliati.push(format!("{id} {valore} non prova niente: {prima}"));
        }
    }
    assert!(sbagliati.is_empty(), "{}", sbagliati.join("\n"));
    // Lo Spruzzo sparge a caso, e il caso nasce dai punti del motore: contano quante istanze mette, la
    // loro misura e che restino sotto il pennello.
    let punti = [[100.0, 100.0], [160.0, 130.0], [220.0, 160.0]];
    let valore = json!({"name": "Uno", "points": punti, "radius": 20, "density": 6, "scale": 0.5});
    for testo in [&disegno, &doppio] {
        let spruzzato = dopo(testo, "symbol.spray", &[], valore.clone());
        let messe = istanze(&spruzzato).split_off(2);
        if un_simbolo.contains("stroke=") {
            // Il contorno non segue la scala dell'istanza: il file la tiene con la ricetta.
            let ricette = spruzzato.matches("</vectorcraft:recipe>").count();
            assert_eq!((messe.len(), ricette), (0, punti.len()), "{spruzzato}");
            continue;
        }
        assert_eq!(messe.len(), punti.len(), "{messe:?}");
        for (m, [x, y]) in messe.iter().zip(punti) {
            let m: Vec<f64> = (m.trim_start_matches("matrix(").trim_end_matches(')'))
                .split(' ')
                .filter_map(|n| n.parse().ok())
                .collect();
            assert!((m[0] - 0.5).abs() <= 0.051 && m[0] == m[3], "{m:?}");
            assert!(
                (m[4] - x).abs() <= 10.0 && (m[5] - y).abs() <= 10.0,
                "{m:?}"
            );
        }
    }
}

/// Un'istanza con un contorno in un disegno con la radice scalata è un'istanza del suo simbolo: si
/// sostituisce restando un `use` con la sua matrice, si scioglie nel suo oggetto col contorno del
/// file, e cambiarne l'opacità non tocca la matrice.
#[test]
fn un_istanza_con_un_contorno_si_riconosce_con_la_radice_scalata() {
    let uno = UN_SIMBOLO.replace(
        "/></symbol>",
        r##" stroke="#000000" stroke-width="4"/></symbol>"##,
    );
    let due = uno
        .replace("r1uno1uno", "r2due2due")
        .replace("Uno", "Due")
        .replace("osimbolo1", "osimbolo2");
    let disegno = con_simboli(
        &format!("{uno}{due}"),
        r##"<use id="ou1u1u1u1" transform="matrix(1 0 0 1 60 60)" href="#r1uno1uno"/>"##,
    );
    for testo in [raddoppiato(&disegno).expect("si raddoppia"), disegno] {
        let scelta = ["ou1u1u1u1"];
        let messa = dopo(&testo, "symbol.replace", &scelta, json!({"name": "Due"}));
        assert_eq!(istanze(&messa), istanze(&testo), "{messa}");
        assert!(messa.contains("href=\"#r2due2due\""), "{messa}");
        let sciolta = dopo(&testo, "symbol.breakLink", &scelta, json!({}));
        assert!(istanze(&sciolta).is_empty(), "{sciolta}");
        assert_eq!(
            sciolta.matches("stroke-width=\"4\"").count(),
            3,
            "{sciolta}"
        );
        let (mut d, _) = apri(&testo);
        let velata =
            esegui(&mut d, "object.setProps", &scelta, json!({"opacity": 50})).expect("risponde");
        assert_eq!(velata.refused, None);
        let ops = ops_di(&velata).to_string();
        assert!(
            ops.contains("opacity") && !ops.contains("transform"),
            "{ops}"
        );
    }
}

/// Un'istanza che il file tiene con la ricetta è grande uguale anche se la radice cambia scala dopo:
/// ridimensionata con una radice e sciolta con l'altra, dà lo stesso oggetto.
#[test]
fn la_ricetta_di_un_istanza_vale_con_ogni_radice() {
    let uno = UN_SIMBOLO.replace(
        "/></symbol>",
        r##" stroke="#000000" stroke-width="4"/></symbol>"##,
    );
    let disegno = con_simboli(
        &uno,
        r##"<use id="ou1u1u1u1" transform="matrix(1 0 0 1 60 60)" href="#r1uno1uno"/>"##,
    );
    let regola = json!({"tool": "size", "points": [[62, 58], [70, 66]], "radius": 30, "intensity": 8, "color": "#0000ff"});
    let stretto = dopo(&disegno, "symbol.adjust", &[], regola);
    assert!(stretto.contains("vectorcraft:recipe"), "{stretto}");
    let largo = raddoppiato(&stretto).expect("si raddoppia");
    let sciolto = |testo: &str| {
        let (mut d, _) = apri(testo);
        let esito = esegui(&mut d, "symbol.breakLink", &["ou1u1u1u1"], json!({}));
        let esito = esito.expect("risponde");
        assert_eq!(esito.refused, None);
        json!({ "ops": ops_di(&esito) })
    };
    let (a, b) = (sciolto(&stretto), sciolto(&largo));
    if let Confronto::Diverse(dove) = confronta_ops(&a, &b, None) {
        panic!("{dove}\n{a}\n{b}");
    }
}

/// La marionetta con le sue misure tutte date disegna la stessa figura con qualunque radice: la
/// griglia, che si calcola in punti, è più fitta, e la figura coincide a meno di mezza unità.
#[test]
fn la_marionetta_ha_la_misura_della_scena() {
    let disegno = con_simboli(
        "",
        r##"<path id="oa1a1a1a1" d="M20 20 L120 20 L120 100 L20 100 Z" fill="#0000ff"/>"##,
    );
    let valore = json!({"pins": [[30, 30], [110, 30], [70, 90]], "moved": [[30, 30], [110, 30], [70, 120]], "expand": 6});
    let ingombro = |testo: &str| {
        let fatto = dopo(testo, "object.puppetWarp", &["oa1a1a1a1"], valore.clone());
        let d = (fatto.split(" d=\"").nth(1))
            .and_then(|d| d.split_once('"'))
            .map(|(d, _)| d.to_owned())
            .expect("il tracciato");
        let b = vectorcraft_geom::BezPath::from_svg(&d).expect("si legge");
        let b = vectorcraft_geom::Shape::bounding_box(&b);
        [b.x0, b.y0, b.x1, b.y1]
    };
    let (prima, dopo) = (
        ingombro(&disegno),
        ingombro(&raddoppiato(&disegno).expect("si raddoppia")),
    );
    for (a, b) in prima.iter().zip(dopo) {
        assert!((a - b).abs() < 0.5, "{prima:?} {dopo:?}");
    }
    assert!(prima[3] > 105.0, "{prima:?}");
}

/// Un simbolo preso da una libreria e uno incollato portano la loro misura in punti: con la radice
/// scalata due volte sono grandi la metà nella scena, disegno e istanza insieme.
#[test]
fn un_simbolo_che_viene_da_fuori_tiene_la_sua_misura_in_punti() {
    let disegno = con_simboli("", "");
    let doppio = raddoppiato(&disegno).expect("si raddoppia");
    let raggio = |testo: &str| -> f64 {
        let fatto = dopo(
            testo,
            "symbol.addFromLibrary",
            &[],
            json!({"library": "basic-shapes", "name": "Star"}),
        );
        (fatto.split("points=\"0,-").nth(1))
            .and_then(|p| p.split_once(' '))
            .and_then(|(n, _)| n.parse().ok())
            .expect("la stella")
    };
    let (uno, due) = (raggio(&disegno), raggio(&doppio));
    assert!((uno - 2.0 * due).abs() < 0.01, "{uno} {due}");

    // Il lato di ciò che è incollato, com'è disegnato: il contenuto per la matrice dell'istanza.
    let fuori = r##"<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><defs><symbol id="q" overflow="visible"><title>Q</title><rect x="-20" y="-20" width="40" height="40" fill="#ff0000"/></symbol></defs><use href="#q" transform="translate(40 40)"/></svg>"##;
    let lato = |testo: &str| -> f64 {
        let (mut d, _) = apri(testo);
        esegui(&mut d, "clipboard.importSvg", &[], json!({"svg": fuori})).expect("si importa");
        let esito = esegui(&mut d, "edit.paste", &[], json!({})).expect("si incolla");
        assert_eq!(esito.refused, None);
        let fatto = applica(testo, &ops_di(&esito)).expect("si applica");
        let matrice = istanze(&fatto);
        assert_eq!(matrice.len(), 1, "{fatto}");
        let k: f64 = matrice.first().map_or(1.0, |m| {
            (m.trim_start_matches("matrix(").split(' ').next())
                .and_then(|n| n.parse().ok())
                .expect("la matrice")
        });
        let w: f64 = (fatto.split("<rect ").nth(1))
            .and_then(|r| r.split_once(" width=\""))
            .and_then(|(_, r)| r.split_once('"'))
            .and_then(|(n, _)| n.parse().ok())
            .unwrap_or_else(|| panic!("il quadrato in {fatto}"));
        w * k
    };
    assert_eq!((lato(&disegno), lato(&doppio)), (40.0, 20.0));
}

/// Annulla e Ripeti di una ridefinizione e di uno Spruzzo con Alt tornano al byte, e il comando
/// ripetuto dopo Annulla dà le stesse istanze.
#[test]
fn ridefinire_e_togliere_istanze_si_annulla_e_si_ripete_al_byte() {
    let disegno = con_simboli(
        UN_SIMBOLO,
        r##"<use id="ou1u1u1u1" transform="matrix(1 0 0 1 60 60)" href="#r1uno1uno"/><use id="ou2u2u2u2" transform="matrix(1 0 0 1 160 60)" href="#r1uno1uno"/><rect id="oa1a1a1a1" x="20" y="200" width="40" height="40" fill="#0000ff"/>"##,
    );
    for prima in [
        disegno.clone(),
        raddoppiato(&disegno).expect("si raddoppia"),
    ] {
        for (id, scelti, valore) in [
            (
                "symbol.update",
                ["oa1a1a1a1"].as_slice(),
                json!({"name": "Uno"}),
            ),
            (
                "symbol.spray",
                &[],
                json!({"name": "Uno", "points": [[60, 60]], "radius": 30, "alt": true}),
            ),
        ] {
            let fatto = dopo(&prima, id, scelti, valore.clone());
            let (mut d, _) = apri(&prima);
            for testo in [&fatto, &prima, &fatto, &prima] {
                d.sincronizza(fub_abi::DrawingSync {
                    revision: d.revisione() + 1,
                    change: fub_abi::DrawingChange::Text {
                        text: testo.to_string(),
                    },
                })
                .expect("il testo passa");
                assert!(d.aspetta_il_reimport(std::time::Duration::from_secs(30)));
                assert_eq!(&d.testo(), testo);
            }
            let esito = esegui(&mut d, id, scelti, valore).expect("il comando risponde");
            let ancora = applica(&prima, &ops_di(&esito)).expect("si applica");
            assert_eq!(istanze(&ancora), istanze(&fatto), "{id}");
        }
    }
}
