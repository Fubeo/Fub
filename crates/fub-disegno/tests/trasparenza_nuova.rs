//! Un'opacità o una fusione nuova su un'immagine, un livello e un link: si scrive come attributo, e
//! l'elemento resta il suo. Un gruppo che lascia una sola fra fusione e isolamento non si riscrive.
#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::common::{apri, ops_di};
use crate::pezzi_riscritti::{esito, fa, GRUPPO};
use crate::trasparenza_tolta::{disegno, IMMAGINE, RETTANGOLO, TESTO};
use fub_abi::{
    DrawingChange, DrawingCommandRequest, DrawingDisabledReason, DrawingOutcome, DrawingRefusal,
    DrawingSync,
};
use serde_json::{json, Value};
use std::time::Duration;

const COMANDO: &str = "transparency.set";
const LINK: &str = "oa9a9a9a9";

/// Lo stato di partenza, il comando, e `opacity` e `style` che l'elemento ha dopo.
type Caso = (&'static str, Value, Vec<(&'static str, &'static str)>);

fn casi() -> Vec<Caso> {
    let meta = r#" opacity="0.5""#;
    let fuso = r#" style="mix-blend-mode: multiply""#;
    let tutti = r#" opacity="0.5" style="mix-blend-mode: multiply""#;
    vec![
        ("", json!({ "opacity": 80 }), vec![("opacity", "0.8")]),
        (meta, json!({ "opacity": 80 }), vec![("opacity", "0.8")]),
        (meta, json!({ "opacity": 0 }), vec![("opacity", "0")]),
        (meta, json!({ "opacity": 100 }), vec![]),
        (
            fuso,
            json!({ "opacity": 80 }),
            vec![("opacity", "0.8"), ("style", "mix-blend-mode: multiply")],
        ),
        (
            "",
            json!({ "blend": "color-dodge" }),
            vec![("style", "mix-blend-mode: color-dodge")],
        ),
        (
            tutti,
            json!({ "blend": "screen" }),
            vec![("opacity", "0.5"), ("style", "mix-blend-mode: screen")],
        ),
        (
            tutti,
            json!({ "opacity": 80, "blend": "normal" }),
            vec![("opacity", "0.8")],
        ),
    ]
}

/// I casi di un contenitore, che può anche isolare.
fn casi_di_un_contenitore() -> Vec<Caso> {
    let isolato = r#" style="isolation: isolate""#;
    let due = r#" style="mix-blend-mode: multiply; isolation: isolate""#;
    vec![
        (
            "",
            json!({ "isolate": true }),
            vec![("style", "isolation: isolate")],
        ),
        (
            isolato,
            json!({ "blend": "multiply" }),
            vec![("style", "isolation: isolate; mix-blend-mode: multiply")],
        ),
        (
            due,
            json!({ "isolate": false }),
            vec![("style", "mix-blend-mode: multiply")],
        ),
        (
            due,
            json!({ "blend": "normal" }),
            vec![("style", "isolation: isolate")],
        ),
    ]
}

/// Il file attorno al tag di apertura di `id`, e gli attributi del tag in ordine alfabetico.
fn aperto<'a>(svg: &'a str, id: &str) -> (&'a str, Vec<(String, String)>, &'a str) {
    let posto = svg.find(&format!("id=\"{id}\"")).expect("l'elemento c'è");
    let da = svg[..posto].rfind('<').expect("un tag");
    let a = da + svg[da..].find('>').expect("un tag chiuso");
    let tag = svg[da..a].trim_end_matches('/');
    let (nome, attributi) = tag.split_once(' ').expect("ha un id");
    let mut fuori: Vec<(String, String)> = attributi
        .split("\" ")
        .map(|p| {
            let (n, v) = p.split_once("=\"").expect("nome e valore");
            (n.trim().into(), v.trim_end_matches('"').into())
        })
        .collect();
    fuori.sort();
    (&svg[..da + nome.len()], fuori, &svg[a..])
}

/// Il comando su `id` cambia solo `opacity` e `style` del suo tag: tutto il resto del file resta
/// com'era. Rifarlo non ha più niente da cambiare, quindi il file riletto ha il valore nuovo.
fn scrive_solo_gli_attributi(svg: &str, id: &str, valore: &Value, attesi: &[(&str, &str)]) {
    let e = esito(svg, COMANDO, id, valore.clone());
    assert_eq!(e.refused, None, "{valore} su {svg}");
    assert_eq!(e.selection, [id]);
    let ops = ops_di(&e);
    assert_eq!(ops.as_array().map(Vec::len), Some(1), "un passo: {ops}");
    let dopo = applica(svg, &ops).expect("le operazioni si applicano");
    let (prima, mut attributi, coda) = aperto(svg, id);
    attributi.retain(|(n, _)| n != "opacity" && n != "style");
    attributi.extend(attesi.iter().map(|(n, v)| (n.to_string(), v.to_string())));
    attributi.sort();
    let (prima_dopo, attributi_dopo, coda_dopo) = aperto(&dopo, id);
    assert_eq!(attributi_dopo, attributi, "{valore} su {svg}");
    assert_eq!(prima_dopo, prima, "{valore}: cambia altro del file");
    assert_eq!(coda_dopo, coda, "{valore}: cambia altro del file");
    let ancora = esito(&dopo, COMANDO, id, valore.clone());
    assert_eq!(ancora.refused, Some(DrawingRefusal::Empty), "{dopo}");
}

/// `oggetto` con gli attributi `stato` dopo il suo id.
fn con(oggetto: &str, id: &str, stato: &str) -> String {
    let nome = format!("id=\"{id}\"");
    oggetto.replace(&nome, &format!("{nome}{stato}"))
}

#[test]
fn un_immagine_prende_opacita_e_fusione() {
    for (stato, valore, attesi) in casi() {
        for altro in ["", r#" transform="translate(5,5) rotate(10)""#] {
            let immagine = con(IMMAGINE, "oe5e5e5e5", &format!("{altro}{stato}"));
            for dentro in [
                immagine.clone(),
                format!(r#"<g id="{GRUPPO}" opacity="0.5">{immagine}{TESTO}</g>"#),
                format!(r#"<g id="{GRUPPO}" fub:layer="Uno">{RETTANGOLO}{immagine}</g>"#),
            ] {
                scrive_solo_gli_attributi(&disegno(&dentro), "oe5e5e5e5", &valore, &attesi);
            }
        }
    }
}

#[test]
fn un_livello_prende_opacita_fusione_e_isolamento() {
    let altro =
        r#"<g id="l2b2b2b2b" fub:layer="Due"><rect id="ob2b2b2b2" width="5" height="5"/></g>"#;
    for (stato, valore, attesi) in casi().into_iter().chain(casi_di_un_contenitore()) {
        for figli in [
            RETTANGOLO.to_string(),
            format!("{RETTANGOLO}{TESTO}{IMMAGINE}"),
            format!(r#"{RETTANGOLO}<foreignObject width="5" height="5"/>"#),
            format!(r#"<a id="{LINK}" href="nota.md">{RETTANGOLO}</a>"#),
        ] {
            let livello = format!(r#"<g id="{GRUPPO}"{stato} fub:layer="Uno">{figli}</g>"#);
            for dentro in [
                format!("{livello}{altro}"),
                format!(r#"<g id="l3c3c3c3c" fub:layer="Tre">{livello}</g>"#),
            ] {
                scrive_solo_gli_attributi(&disegno(&dentro), GRUPPO, &valore, &attesi);
            }
        }
    }
}

/// Isolare un livello tiene il resto del suo aspetto, il motore lo rilegge isolato, e il contrario
/// e Annulla riportano il file di prima al byte.
#[test]
fn isolare_un_livello_tiene_il_resto_e_torna_indietro() {
    let isolato = |svg: &str| {
        let e = esito(svg, "transparency.info", GRUPPO, json!({}));
        serde_json::to_value(e.reading.expect("la lettura")).unwrap()["isolate"].clone()
    };
    for (stato, stile) in [
        ("", "isolation: isolate"),
        (r#" opacity="0.5""#, "isolation: isolate"),
        (
            r#" opacity="0.5" style="mix-blend-mode: multiply""#,
            "mix-blend-mode: multiply; isolation: isolate",
        ),
        (
            r#" transform="translate(5,5)" style="opacity: 0.5; mix-blend-mode: screen""#,
            "opacity: 0.5; mix-blend-mode: screen; isolation: isolate",
        ),
    ] {
        let svg = disegno(&format!(
            r#"<g id="{GRUPPO}"{stato} fub:layer="Uno">{RETTANGOLO}{TESTO}</g>"#
        ));
        let mut attesi = vec![("style", stile)];
        if stato.contains("opacity=") {
            attesi.push(("opacity", "0.5"));
        }
        scrive_solo_gli_attributi(&svg, GRUPPO, &json!({ "isolate": true }), &attesi);
        let dopo = fa(&svg, COMANDO, GRUPPO, json!({ "isolate": true }));
        assert_eq!(isolato(&svg), false, "{svg}");
        assert_eq!(isolato(&dopo), true, "{dopo}");
        let indietro = fa(&dopo, COMANDO, GRUPPO, json!({ "isolate": false }));
        assert_eq!(indietro, svg);

        // Annulla e Ripeti, come li manda l'editor.
        let mut d = apri(&svg).0;
        for testo in [&dopo, &svg, &dopo] {
            d.sincronizza(DrawingSync {
                revision: d.revisione() + 1,
                change: DrawingChange::Text {
                    text: testo.to_string(),
                },
            })
            .expect("il testo passa");
            assert!(d.aspetta_il_reimport(Duration::from_secs(30)));
            assert_eq!(d.testo(), testo);
        }
    }
}

/// Un livello bloccato non si isola, e l'isolamento che viene da un foglio di stile non si toglie.
#[test]
fn un_livello_bloccato_o_isolato_da_un_foglio_di_stile_non_cambia() {
    let livello = |piu: &str| format!(r#"<g id="{GRUPPO}"{piu} fub:layer="Uno">{RETTANGOLO}</g>"#);
    let fermo = disegno(&livello(r#" fub:locked="true""#));
    let isola = || json!({ "isolate": true });
    assert_eq!(
        rifiuto(&fermo, &[GRUPPO], isola()),
        Some(DrawingRefusal::Locked)
    );
    let dal_foglio = disegno(&format!(
        "<style>g{{isolation: isolate}}</style>{}",
        livello("")
    ));
    assert_eq!(
        rifiuto(&dal_foglio, &[GRUPPO], json!({ "isolate": false })),
        Some(DrawingRefusal::Unsupported)
    );
    // Uno stile che il motore non legge ferma ogni cambio del livello, non solo questo.
    for stile in ["color: #ff0000", "--nota: a"] {
        let svg = disegno(&livello(&format!(r#" style="{stile}""#)));
        for valore in [isola(), json!({ "opacity": 50 })] {
            assert_eq!(
                rifiuto(&svg, &[GRUPPO], valore),
                Some(DrawingRefusal::Unmapped)
            );
        }
    }
}

/// Una regola del file che vince su ciò che si scriverebbe ferma quel cambio, e non gli altri due:
/// l'opacità è un attributo e perde da ogni regola, la fusione e l'isolamento stanno nello `style`
/// e perdono solo da un `!important`.
#[test]
fn cio_che_un_foglio_di_stile_vince_non_si_scrive() {
    let quadro = r##"x="20" y="20" width="40" height="30" fill="#ff0000""##;
    let nel_livello = |d: &str| format!(r#"<g id="oa8a8a8a8" fub:layer="Uno">{d}</g>"#);
    let oggetti = [
        format!(r#"<g id="{GRUPPO}" fub:layer="Uno">{RETTANGOLO}</g>"#),
        nel_livello(&format!(r#"<g id="{GRUPPO}">{RETTANGOLO}</g>"#)),
        nel_livello(&format!(r#"<rect id="{GRUPPO}" {quadro}/>"#)),
    ];
    let valori = [
        json!({ "opacity": 50 }),
        json!({ "blend": "multiply" }),
        json!({ "isolate": true }),
    ];
    for (regola, fermo) in [
        ("opacity: 1", Some(0)),
        ("mix-blend-mode: normal !important", Some(1)),
        ("mix-blend-mode: normal", None),
        ("isolation: auto !important", Some(2)),
        ("isolation: auto", None),
    ] {
        for chi in ["*".to_string(), format!("#{GRUPPO}")] {
            for oggetto in &oggetti {
                let svg = disegno(&format!("<style>{chi} {{ {regola} }}</style>{oggetto}"));
                for (i, valore) in valori.iter().enumerate() {
                    let atteso = (fermo == Some(i)).then_some(DrawingRefusal::Unsupported);
                    let avuto = rifiuto(&svg, &[GRUPPO], valore.clone());
                    assert_eq!(avuto, atteso, "{chi} {regola}, {valore}: {oggetto}");
                }
            }
        }
    }
}

#[test]
fn un_link_prende_opacita_fusione_e_isolamento() {
    for (stato, valore, attesi) in casi().into_iter().chain(casi_di_un_contenitore()) {
        for figli in [RETTANGOLO.to_string(), format!("{RETTANGOLO}{TESTO}")] {
            let link = format!(r#"<a id="{LINK}"{stato} href="nota.md">{figli}</a>"#);
            for dentro in [
                link.clone(),
                format!(r#"<g id="{GRUPPO}" fub:layer="Uno">{link}{IMMAGINE}</g>"#),
                format!(r#"<g id="{GRUPPO}" transform="translate(5,5)">{link}{IMMAGINE}</g>"#),
            ] {
                scrive_solo_gli_attributi(&disegno(&dentro), LINK, &valore, &attesi);
            }
        }
    }
}

/// Fusione, isolamento e opacità sullo stesso oggetto: toglierne uno lascia gli altri, e né il
/// gruppo né una forma si riscrivono.
#[test]
fn chi_lascia_uno_dei_tre_tiene_gli_altri() {
    let due = r#" style="mix-blend-mode: multiply; isolation: isolate""#;
    let velato = r#" opacity="0.5" style="mix-blend-mode: multiply""#;
    let fuso = ("style", "mix-blend-mode: multiply");
    let gruppo =
        |stato: &str| format!(r#"<g id="{GRUPPO}"{stato}>{RETTANGOLO}{TESTO}{IMMAGINE}</g>"#);
    for (stato, valore, resta) in [
        (due, json!({ "isolate": false }), fuso),
        (
            due,
            json!({ "blend": "normal" }),
            ("style", "isolation: isolate"),
        ),
        (velato, json!({ "opacity": 100 }), fuso),
        (velato, json!({ "blend": "normal" }), ("opacity", "0.5")),
    ] {
        let svg = disegno(&gruppo(stato));
        scrive_solo_gli_attributi(&svg, GRUPPO, &valore, &[resta]);
        if stato == velato {
            let svg = disegno(&con(RETTANGOLO, "oa1a1a1a1", stato));
            scrive_solo_gli_attributi(&svg, "oa1a1a1a1", &valore, &[resta]);
        }
    }
}

fn chiede(svg: &str, scelti: &[&str], valore: Value, preview: bool) -> Option<DrawingOutcome> {
    let mut d = apri(svg).0;
    let richiesta = DrawingCommandRequest {
        revision: d.revisione(),
        id: format!("disegno.{COMANDO}"),
        selection: scelti.iter().map(|s| s.to_string()).collect(),
        value: valore,
        preview,
    };
    d.comando(richiesta).ok()
}

fn rifiuto(svg: &str, scelti: &[&str], valore: Value) -> Option<DrawingRefusal> {
    chiede(svg, scelti, valore, false)
        .expect("il comando risponde")
        .refused
}

/// Link e oggetti scelti insieme cambiano in un passo solo, e un oggetto bloccato ferma tutto.
#[test]
fn un_link_con_altri_oggetti_cambia_in_un_passo() {
    let svg = disegno(&format!(
        r#"<a id="{LINK}" href="nota.md">{RETTANGOLO}</a><a id="oa8a8a8a8" href="altra.md" opacity="0.8">{TESTO}</a>{IMMAGINE}"#
    ));
    let scelti = [LINK, "oe5e5e5e5", "oa8a8a8a8"];
    let ottanta = || json!({ "opacity": 80 });
    let e = chiede(&svg, &scelti, ottanta(), false).expect("risponde");
    assert_eq!(e.refused, None);
    assert_eq!(e.selection, scelti);
    let ops = ops_di(&e);
    assert_eq!(ops.as_array().map(Vec::len), Some(1), "un passo: {ops}");
    let dopo = applica(&svg, &ops).expect("si applicano");
    assert_eq!(dopo.matches(r#"opacity="0.8""#).count(), 3, "{dopo}");
    assert_eq!(
        rifiuto(&dopo, &scelti, ottanta()),
        Some(DrawingRefusal::Empty)
    );
    let fermo = svg.replace("<image ", r#"<image fub:locked="true" "#);
    assert_eq!(
        rifiuto(&fermo, &scelti, ottanta()),
        Some(DrawingRefusal::Locked)
    );
}

#[test]
fn cio_che_un_link_rifiuta() {
    let ottanta = || json!({ "opacity": 80 });
    let link = format!(r#"<a id="{LINK}" href="nota.md">{RETTANGOLO}</a>"#);
    let bloccato = disegno(&link.replace("<a ", r#"<a fub:locked="true" "#));
    let dentro = disegno(&format!(r#"<g id="{GRUPPO}" fub:locked="true">{link}</g>"#));
    for fermo in [bloccato, dentro] {
        assert_eq!(
            rifiuto(&fermo, &[LINK], ottanta()),
            Some(DrawingRefusal::Locked)
        );
    }
    let libero = disegno(&link);
    // L'anteprima non scrive.
    let e = chiede(&libero, &[LINK], ottanta(), true).expect("risponde");
    assert!(e.refused.is_none() && e.ops.is_none());
    for sbagliato in [
        json!({ "opacity": "80" }),
        json!({ "blend": "boh" }),
        json!({ "isolate": 1 }),
    ] {
        let risposta = chiede(&libero, &[LINK], sbagliato.clone(), false);
        assert!(risposta.is_none(), "{sbagliato}: {risposta:?}");
    }
}

/// Il comando acceso o spento, come lo legge il pannello.
#[test]
fn il_pannello_sa_che_un_link_si_cambia() {
    let perche = |svg: &str, scelti: &[&str]| {
        let scelti: Vec<String> = scelti.iter().map(|s| s.to_string()).collect();
        let info = apri(svg).0.comandi(&scelti);
        let voce = (info.iter()).find(|c| c.id == format!("disegno.{COMANDO}"));
        voce.expect("il comando c'è").disabled_reason.clone()
    };
    let svg = disegno(&format!(
        r#"<a id="{LINK}" href="nota.md">{RETTANGOLO}</a>{IMMAGINE}"#
    ));
    assert_eq!(perche(&svg, &[LINK]), None);
    assert_eq!(perche(&svg, &[LINK, "oe5e5e5e5"]), None);
    assert_eq!(
        perche(&svg, &["onessuno0"]),
        Some(DrawingDisabledReason::Unmapped)
    );
    let fermo = svg.replace("<a ", r#"<a fub:locked="true" "#);
    assert_eq!(
        perche(&fermo, &[LINK]),
        Some(DrawingDisabledReason::ReadOnly)
    );
}

/// Un'opacità data da un foglio di stile vince sull'attributo: scriverlo non la cambierebbe. E
/// un'immagine non prende l'isolamento, che la scena dice solo di un contenitore.
#[test]
fn cio_che_un_attributo_non_dice_resta_rifiutato() {
    let regola = disegno(&format!("<style>image{{opacity:.5}}</style>{IMMAGINE}"));
    for (svg, id, valore) in [
        (regola, "oe5e5e5e5", json!({ "opacity": 80 })),
        (disegno(IMMAGINE), "oe5e5e5e5", json!({ "isolate": true })),
    ] {
        let e = esito(&svg, COMANDO, id, valore);
        assert_eq!(e.refused, Some(DrawingRefusal::Unsupported));
    }
}

/// Ogni fusione del pannello si scrive col nome che la scena ammette e si rilegge uguale.
#[test]
fn ogni_fusione_si_scrive_col_suo_nome() {
    let svg = disegno(&format!(
        r#"<a id="{LINK}" href="nota.md">{RETTANGOLO}</a>{IMMAGINE}"#
    ));
    for nome in fub_disegno::catalogo::FUSIONI.iter().skip(1) {
        let stile = format!("mix-blend-mode: {nome}");
        for id in [LINK, "oe5e5e5e5"] {
            let valore = json!({ "blend": nome });
            scrive_solo_gli_attributi(&svg, id, &valore, &[("style", &stile)]);
        }
    }
}

/// Un gruppo con dentro un'immagine, a qualunque profondità: la ricetta non la porterebbe, quindi il
/// valore nuovo va sugli attributi del gruppo.
#[test]
fn un_gruppo_che_la_ricetta_non_porta_prende_gli_attributi() {
    let pezzi = [
        format!("{RETTANGOLO}{IMMAGINE}{TESTO}"),
        format!(r#"<g id="oc5c5c5c5">{RETTANGOLO}{IMMAGINE}</g>{TESTO}"#),
        format!(r#"<a id="{LINK}" href="nota.md">{IMMAGINE}</a>{RETTANGOLO}"#),
    ];
    for (stato, valore, attesi) in casi().into_iter().chain(casi_di_un_contenitore()) {
        for figli in &pezzi {
            for altro in ["", r#" transform="translate(5,5) rotate(10)""#] {
                let svg = disegno(&format!(r#"<g id="{GRUPPO}"{altro}{stato}>{figli}</g>"#));
                scrive_solo_gli_attributi(&svg, GRUPPO, &valore, &attesi);
            }
        }
    }
}

/// Lo stesso gruppo ritagliato, e quello dentro un altro gruppo; da solo o con un'altra forma.
#[test]
fn un_gruppo_ritagliato_con_un_immagine_prende_gli_attributi() {
    let ritaglio =
        r#"<clipPath id="r1a2b3c4d"><rect id="r5a5a5a5a" width="50" height="50"/></clipPath>"#;
    let gruppo =
        format!(r#"<g id="{GRUPPO}" clip-path="url(#r1a2b3c4d)">{RETTANGOLO}{IMMAGINE}</g>"#);
    for (stato, valore, attesi) in casi() {
        let suo = con(&gruppo, GRUPPO, stato);
        for dentro in [
            suo.clone(),
            format!(r#"<g id="oc5c5c5c5">{suo}{TESTO}</g>"#),
        ] {
            let svg = disegno(&format!("<defs>{ritaglio}</defs>{dentro}"));
            scrive_solo_gli_attributi(&svg, GRUPPO, &valore, &attesi);
        }
    }
}

/// Gli altri gruppi passano dalla ricetta come prima, anche con un link a una nota o un'immagine
/// che sta fuori da loro; un link del web e ciò che Fub non conosce fermano ancora il gesto.
#[test]
fn gli_altri_gruppi_restano_come_prima() {
    let ottanta = || json!({ "opacity": 80 });
    let nota = format!(r#"<a id="{LINK}" href="nota.md">{RETTANGOLO}</a>{TESTO}"#);
    for figli in [format!("{RETTANGOLO}{TESTO}"), nota] {
        let svg = disegno(&format!(r#"<g id="{GRUPPO}">{figli}</g>{IMMAGINE}"#));
        let dopo = fa(&svg, COMANDO, GRUPPO, ottanta());
        assert!(dopo.contains("vectorcraft:recipe"), "{dopo}");
    }
    for estraneo in [
        r#"<foreignObject width="5" height="5"/>"#,
        r#"<a href="https://example.org/"><circle cx="9" cy="9" r="5"/></a>"#,
    ] {
        let svg = disegno(&format!(r#"<g id="{GRUPPO}">{RETTANGOLO}{estraneo}</g>"#));
        let e = esito(&svg, COMANDO, GRUPPO, ottanta());
        assert_eq!(e.refused, Some(DrawingRefusal::Unmapped));
    }
}
