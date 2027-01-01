//! Un tratto sotto una scala diversa nelle due direzioni, o inclinata, è più
//! largo da una parte che dall'altra, e il motore ne tiene solo la media: la
//! copia, e l'oggetto che prende la ricetta, hanno comunque i pixel e lo
//! spessore dell'originale, o il gesto si rifiuta. Il disegno di riferimento è
//! quello di Fub (`fub_scene::raster`).
#![cfg(feature = "completo")]

use crate::common::{self, applica::applica, ops_di};
use crate::copia_aspetto::{copia, foglio, pixel_diversi, senza, LIVELLO, MODI, SCELTO};
use fub_abi::{DrawingChange, DrawingCommandRequest, DrawingOutcome, DrawingRefusal, DrawingSync};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};
use std::time::Duration;

const TRATTO: &str = r##"stroke="#000000" stroke-width="6" fill="#56b4e9""##;

/// Quanti pixel su 480.000 può cambiare un arrotondamento: la `transform` di
/// una copia ha quattro decimali, e girata tocca tutti i bordi. Uno spessore
/// sbagliato ne cambia almeno 650.
const ARROTONDATI: u64 = 120;

/// Le forme col contorno: il tag della copia, e l'elemento con gli attributi
/// `a`.
fn forme(a: &str) -> [(&'static str, String); 6] {
    let con = |tag: &str, misure: &str| format!("<{tag} {misure} {TRATTO} {a}/>");
    let linea = r#"d="M20 20 L60 50 L20 50""#;
    [
        (
            "rect",
            con("rect", r#"x="20" y="10" width="40" height="40" rx="8""#),
        ),
        ("circle", con("circle", r#"cx="40" cy="30" r="20""#)),
        (
            "ellipse",
            con("ellipse", r#"cx="40" cy="30" rx="20" ry="12""#),
        ),
        ("path", con("path", linea)),
        (
            "path",
            con(
                "path",
                &format!(r#"{linea} stroke-dasharray="8 4" stroke-linecap="round""#),
            ),
        ),
        (
            "path",
            con(
                "path",
                &format!(r#"{linea} style="mix-blend-mode: multiply""#),
            ),
        ),
    ]
}

/// Le copie di [`MODI`] di `dentro`, che contiene [`SCELTO`], da sole sul
/// foglio hanno i pixel dell'originale. Dà i file senza l'originale.
fn copie_uguali(dentro: &str) -> Vec<String> {
    MODI.iter()
        .map(|modo| {
            let svg = foglio(dentro);
            let esito = copia(&svg, modo);
            assert_eq!(esito.refused, None, "{modo}: {dentro}");
            let dopo = applica(&svg, &ops_di(&esito)).expect("si applica");
            let tolto = if *modo == "livello" { LIVELLO } else { SCELTO };
            let sola = senza(&dopo, tolto);
            let atteso = if *modo == "sposta" {
                foglio(&format!(r#"<g transform="translate(100 0)">{dentro}</g>"#))
            } else {
                svg
            };
            let diversi = pixel_diversi(&sola, &atteso);
            assert!(
                diversi <= ARROTONDATI,
                "{modo}: {diversi}, {dentro}\n{sola}"
            );
            sola
        })
        .collect()
}

fn scelto() -> String {
    format!(r#"id="{SCELTO}""#)
}

#[test]
fn la_copia_tiene_lo_spessore_sotto_la_sua_transform() {
    for t in [
        "scale(2 1)",
        "scale(-1 2)",
        "skewX(30)",
        "rotate(30) scale(2 1)",
    ] {
        for (tag, forma) in forme(&format!(r#"{} transform="{t}""#, scelto())) {
            for sola in copie_uguali(&forma) {
                assert!(sola.contains(r#"stroke-width="6""#), "{sola}");
                // Inclinata, una forma semplice diventa un tracciato.
                let tag = if t.contains("scale(2 1)") && !t.contains("rotate") {
                    tag
                } else {
                    "path"
                };
                // Una linea spezzata torna una polilinea.
                if tag != "path" {
                    assert!(sola.contains(&format!("<{tag} ")), "{tag}: {sola}");
                }
            }
        }
    }
}

/// Il gruppo che la stira è scelto con lei, o la copia ne esce e sta nel
/// livello.
#[test]
fn la_copia_tiene_lo_spessore_del_suo_gruppo() {
    for (_, forma) in forme(&scelto()) {
        copie_uguali(&format!(r#"<g transform="scale(2 1)">{forma}</g>"#));
    }
    for (_, forma) in forme("") {
        // Senza un id i pezzi si riconoscono dal posto.
        let due = format!("{forma}<path d=\"M10 60 L50 60\" {TRATTO}/>");
        for piu in ["", r#" opacity="0.5""#] {
            let scelto = scelto();
            copie_uguali(&format!(
                r#"<g {scelto}{piu} transform="scale(2 1)">{due}</g>"#
            ));
        }
        // Ognuno col suo: in un gruppo semplice ogni pezzo si scrive per sé.
        let (id, stirata) = (
            scelto(),
            forma.replacen("/>", r#" transform="scale(1 2)"/>"#, 1),
        );
        copie_uguali(&format!("<g {id}>{forma}{stirata}</g>"));
    }
}

/// Il contorno che viene dal gruppo, e la linea a spessore variabile.
#[test]
fn la_copia_tiene_il_contorno_ereditato_e_quello_variabile() {
    let scelto = scelto();
    copie_uguali(&format!(
        r##"<g transform="scale(2 1)" stroke="#ff0000" stroke-width="5" stroke-dasharray="4 8"><path {scelto} d="M20 20 L60 50 L20 50" fill="none"/></g>"##
    ));
    copie_uguali(&format!(
        r##"<path {scelto} fub:shape="width" fub:geom="v1;butt;miter;0,1,1;1,5,5;20,20;80,20" d="M20 19 L80 15 L80 25 L20 21 Z" fill="#000000" transform="scale(1 3)"/>"##
    ));
}

/// Chi non è stirato si scrive come prima, senza una `transform` in più.
#[test]
fn una_scala_uguale_non_lascia_una_transform() {
    for (_, forma) in forme(&format!(r#"{} transform="scale(2)""#, scelto())) {
        for sola in copie_uguali(&forma) {
            let oggetto = sola.split("fub:layer=").nth(1).unwrap();
            assert!(!oggetto.contains("transform="), "{sola}");
            assert!(oggetto.contains(r#"stroke-width="12""#), "{sola}");
        }
    }
}

/// Un gruppo che si scrive in un corpo solo ha uno spazio solo: con tratti
/// stirati in modi diversi la copia avrebbe un altro aspetto.
#[test]
fn un_corpo_con_tratti_stirati_in_modi_diversi_si_rifiuta() {
    let [(_, forma), ..] = forme("");
    let stirata = forma.replacen("/>", r#" transform="scale(2 1)"/>"#, 1);
    let svg = foglio(&format!(
        r#"<g {} opacity="0.5">{forma}{stirata}</g>"#,
        scelto()
    ));
    for modo in MODI {
        let esito = copia(&svg, modo);
        assert_eq!(esito.refused, Some(DrawingRefusal::Unsupported), "{modo}");
        assert!(esito.ops.is_none(), "{modo}");
    }
    let esito = comando(
        &mut apre(&svg),
        "transparency.set",
        json!({ "blend": "multiply" }),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unsupported));
}

fn apre(svg: &str) -> Disegno {
    let ds = common::disegni();
    ds.filtra(Filtro::Tutte);
    Disegno::apri_con(&ds, svg).expect("il disegno si apre").0
}

fn comando(d: &mut Disegno, id: &str, value: Value) -> DrawingOutcome {
    let selection = if id.starts_with("edit.paste") {
        vec![]
    } else {
        vec![SCELTO.to_string()]
    };
    d.comando(DrawingCommandRequest {
        revision: d.revisione(),
        id: format!("disegno.{id}"),
        selection,
        value,
        preview: false,
    })
    .expect("il comando risponde")
}

/// Una fusione nuova riscrive l'oggetto con la sua ricetta: sul bianco
/// Moltiplica non cambia un pixel, quindi si vede solo il tratto.
#[test]
fn una_fusione_nuova_tiene_lo_spessore() {
    let scelto = scelto();
    let mut casi = Vec::new();
    for t in ["scale(2 1)", "skewX(30)"] {
        for (_, forma) in &forme(&format!(r#"{scelto} transform="{t}""#))[..5] {
            casi.push(forma.clone());
        }
        for (_, forma) in &forme("")[..5] {
            casi.push(format!(r#"<g {scelto} transform="{t}">{forma}</g>"#));
        }
        for (_, forma) in &forme(&scelto)[..5] {
            casi.push(format!(r#"<g transform="{t}">{forma}</g>"#));
        }
    }
    for dentro in casi {
        let svg = foglio(&dentro);
        let esito = comando(
            &mut apre(&svg),
            "transparency.set",
            json!({ "blend": "multiply" }),
        );
        assert_eq!(esito.refused, None, "{dentro}");
        let dopo = applica(&svg, &ops_di(&esito)).expect("si applica");
        assert!(dopo.contains("<vectorcraft:recipe"), "{dopo}");
        let diversi = pixel_diversi(&dopo, &svg);
        assert!(diversi <= ARROTONDATI, "{diversi}, {dentro}\n{dopo}");

        // Riaperto, il disegno ha la sua ricetta e lo spessore resta quello.
        let esito = comando(
            &mut apre(&dopo),
            "object.nudge",
            json!({ "dx": 100, "dy": 0 }),
        );
        assert_eq!(esito.refused, None, "{dopo}");
        let mosso = applica(&dopo, &ops_di(&esito)).expect("si applica");
        let atteso = foglio(&format!(r#"<g transform="translate(100 0)">{dentro}</g>"#));
        let diversi = pixel_diversi(&mosso, &atteso);
        assert!(diversi <= ARROTONDATI, "{diversi}, {dentro}\n{mosso}");
    }
}

/// Il file passa a `testo`, come dopo un passo dell'editor.
fn passa_a(d: &mut Disegno, testo: &str) {
    d.sincronizza(DrawingSync {
        revision: d.revisione() + 1,
        change: DrawingChange::Text { text: testo.into() },
    })
    .expect("il testo passa");
    assert!(d.aspetta_il_reimport(Duration::from_secs(30)));
}

/// Ciò che si incolla è com'era quando si è copiato: nel file l'originale non
/// c'è più, o ha preso un'altra forma.
#[test]
fn chi_si_incolla_tiene_lo_spessore_senza_l_originale() {
    let scelto = scelto();
    let mut casi = vec![
        forme("")
            .iter()
            .map(|(_, f)| format!(r#"<g {scelto} transform="scale(2 1)">{f}</g>"#))
            .collect::<Vec<_>>(),
        forme(&scelto)
            .iter()
            .map(|(_, f)| format!(r#"<g transform="scale(2 1)">{f}</g>"#))
            .collect(),
    ];
    for t in ["scale(2 1)", "skewX(30)"] {
        let con_la_sua = format!(r#"{scelto} transform="{t}""#);
        casi.push(forme(&con_la_sua).map(|(_, f)| f).to_vec());
    }
    for dentro in casi.concat() {
        let svg = foglio(&dentro);
        let uguale = |dopo: &str, tolto: &str| {
            let sola = if tolto.is_empty() {
                dopo.to_string()
            } else {
                senza(dopo, tolto)
            };
            let diversi = pixel_diversi(&sola, &svg);
            assert!(diversi <= ARROTONDATI, "{diversi}, {dentro}\n{dopo}");
        };
        let mut d = apre(&svg);
        let tagliato = comando(&mut d, "edit.cut", json!({}));
        assert_eq!(tagliato.refused, None, "{dentro}");
        let tagliato = applica(&svg, &ops_di(&tagliato)).expect("si applica");
        passa_a(&mut d, &tagliato);
        // Due volte: la seconda, nel file c'è già la prima.
        for _ in 0..2 {
            let esito = comando(&mut d, "edit.pasteInPlace", json!({}));
            assert_eq!(esito.refused, None, "{dentro}");
            uguale(&applica(&tagliato, &ops_di(&esito)).unwrap(), "");
        }

        let mut d = apre(&svg);
        comando(&mut d, "edit.copy", json!({}));
        let altro = foglio(&format!(
            r#"<rect {scelto} x="9" y="9" width="30" height="30" {TRATTO} transform="scale(1 3)"/>"#
        ));
        passa_a(&mut d, &altro);
        let esito = comando(&mut d, "edit.pasteInPlace", json!({}));
        assert_eq!(esito.refused, None, "{dentro}");
        uguale(&applica(&altro, &ops_di(&esito)).unwrap(), SCELTO);
    }
}

/// Un SVG arrivato da fuori prende il posto degli oggetti copiati, anche con
/// lo stesso id.
#[test]
fn gli_appunti_da_fuori_non_prendono_il_tratto_di_prima() {
    let svg = foglio(&format!(
        r#"<rect {} x="20" y="10" width="40" height="40" {TRATTO} transform="scale(2 1)"/>"#,
        scelto()
    ));
    let mut d = apre(&svg);
    comando(&mut d, "edit.copy", json!({}));
    let fuori = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect {} x="20" y="10" width="40" height="40" {TRATTO}/></svg>"#,
        scelto()
    );
    let esito = comando(&mut d, "clipboard.importSvg", json!({ "svg": fuori }));
    assert_eq!(esito.refused, None);
    passa_a(&mut d, &foglio(""));
    let esito = comando(&mut d, "edit.pasteInPlace", json!({}));
    assert_eq!(esito.refused, None);
    let ops = ops_di(&esito).to_string();
    assert!(ops.contains(r#""stroke-width":"6""#), "{ops}");
    assert!(!ops.contains("transform"), "{ops}");
}

/// Un ritaglio che la scena legge si copia; uno che non legge (la risorsa
/// fuori da `<defs>`), e una forma che un `<use>` ripete, non dicono quanto è
/// stirato il tratto: la copia si rifiuta, anche da Taglia e Incolla.
#[test]
fn chi_fub_non_legge_non_perde_lo_spessore() {
    let scelto = scelto();
    let forma = format!(r#"<path d="M20 20 L60 50 L20 50" {TRATTO}/>"#);
    let dentro =
        |t: &str, r: &str| format!(r#"<g {scelto}><g clip-path="url(#{r})"{t}>{forma}</g></g>"#);
    let stira = r#" transform="scale(2 1)""#;
    copie_uguali(&dentro(stira, "tondo"));

    let risorsa = r#"<clipPath id="r7k2m4p1q" fub:role="private"><rect x="25" y="15" width="25" height="60"/></clipPath>"#;
    // Non letto, ma non stirato: si copia come prima.
    copie_uguali(&format!("{risorsa}{}", dentro("", "r7k2m4p1q")));
    // Quello che un `<use>` ripete ha lo spazio del gruppo.
    let ripete = r##"<use href="#oa1a1a1a1" y="80"/>"##;
    let con_id = forma.replacen("<path", r#"<path id="oa1a1a1a1""#, 1);
    copie_uguali(&format!("<g {scelto}{stira}>{con_id}{ripete}</g>"));
    let ripetuta = con_id.replacen("/>", &format!("{stira}/>"), 1);
    let ripetuta = format!("<g {scelto}>{ripetuta}{ripete}</g>");
    for dentro in [format!("{risorsa}{}", dentro(stira, "r7k2m4p1q")), ripetuta] {
        let svg = foglio(&dentro);
        for modo in MODI {
            let esito = copia(&svg, modo);
            assert_eq!(
                esito.refused,
                Some(DrawingRefusal::Unsupported),
                "{modo}: {dentro}"
            );
        }
        let mut d = apre(&svg);
        let tagliato = comando(&mut d, "edit.cut", json!({}));
        let tagliato = applica(&svg, &ops_di(&tagliato)).expect("si applica");
        passa_a(&mut d, &tagliato);
        let esito = comando(&mut d, "edit.pasteInPlace", json!({}));
        assert_eq!(esito.refused, Some(DrawingRefusal::Unsupported), "{dentro}");
    }
}

/// Le copie di `svg`, che tolto l'originale hanno i suoi pixel, o il rifiuto.
fn copie_di(svg: &str) -> Vec<Option<DrawingRefusal>> {
    let copie = MODI.iter().map(|modo| {
        let esito = copia(svg, modo);
        if esito.refused.is_some() {
            assert!(esito.ops.is_none(), "{modo}: {svg}");
            return esito.refused;
        }
        let dopo = applica(svg, &ops_di(&esito)).expect("si applica");
        let tolto = if *modo == "livello" { LIVELLO } else { SCELTO };
        let sola = senza(&dopo, tolto);
        // «sposta» porta la copia 100 più in là. Il livello si sposta intero.
        let atteso = if *modo == "sposta" {
            let livello = format!(r#"<g id="{LIVELLO}""#);
            assert!(svg.contains(&livello), "{svg}");
            svg.replacen(
                &livello,
                &format!(r#"{livello} transform="translate(100 0)""#),
                1,
            )
        } else {
            svg.to_string()
        };
        let diversi = pixel_diversi(&sola, &atteso);
        assert!(diversi <= ARROTONDATI, "{modo}: {diversi}\n{sola}");
        None
    });
    copie.collect()
}

/// Il foglio con `dentro`, e `def` fra le sue risorse.
fn con_le_risorse(def: &str, dentro: &str) -> String {
    foglio(dentro).replacen("</defs>", &format!("{def}</defs>"), 1)
}

/// Un `<use>` ripete anche ciò che sta fra le risorse, in un simbolo o dietro un altro `<use>`; un
/// giro di `<use>` che si chiamano fra loro non si dipinge, e non ferma Fub.
#[test]
fn cio_che_un_use_ripete_si_segue_fino_in_fondo() {
    let piana = format!(r#"<path id="oa1a1a1a1" d="M20 20 L60 50 L20 50" {TRATTO}/>"#);
    let stirata = piana.replacen("/>", r#" transform="scale(2 1)"/>"#, 1);
    let simbolo = |piu: &str, d: &str| format!(r#"<symbol id="oa2a2a2a2"{piu}>{d}</symbol>"#);
    let riempie = simbolo(r#" viewBox="0 0 50 50" preserveAspectRatio="none""#, &piana);
    let uno = r##"<use href="#oa1a1a1a1"/>"##;
    let due = r##"<use href="#oa2a2a2a2" width="200" height="60"/>"##;
    let in_fila = |d: &str| format!(r##"{d}<use id="oa3a3a3a3" href="#oa1a1a1a1"/>"##);
    let fila = r##"<use href="#oa3a3a3a3" y="80"/>"##;
    let giro = format!(
        r##"{piana}<use id="oa5a5a5a5" href="#oa6a6a6a6"/><use id="oa6a6a6a6" href="#oa5a5a5a5"/>"##
    );
    for (def, dentro, si_copia) in [
        (piana.clone(), uno, true),
        (stirata.clone(), uno, false),
        (simbolo("", &piana), due, true),
        (simbolo("", &stirata), due, false),
        (riempie, due, false),
        (in_fila(&piana), fila, true),
        (in_fila(&stirata), fila, false),
        (String::new(), giro.as_str(), true),
    ] {
        let svg = con_le_risorse(&def, &format!("<g {}>{dentro}</g>", scelto()));
        let atteso = (!si_copia).then_some(DrawingRefusal::Unsupported);
        assert_eq!(copie_di(&svg), [atteso; 4], "{def} {dentro}");
    }
}

/// Una `transform` scritta in CSS si dipinge come l'attributo, e vince su di lui: se si sa qual è
/// la copia tiene lo spessore, se no si rifiuta. Una regola che prenderebbe anche la copia la
/// sposterebbe.
#[test]
fn una_transform_in_css_non_cambia_lo_spessore() {
    let linea = format!(r#"d="M20 20 L60 50 L20 50" {TRATTO}"#);
    let s = scelto();
    let sua = format!("<path {s} {linea}/>");
    let nel_gruppo = |piu: &str| format!("<g {s}><path {linea}{piu}/></g>");
    let id = format!("#{SCELTO}");
    let si = [None; 4];
    let no = [Some(DrawingRefusal::Unsupported); 4];
    // Uno stile su un pezzo che Fub non legge, e una regola sull'oggetto scelto.
    for (css, uguale, per_id) in [
        ("transform: scale(2)", si, si),
        ("transform: scale(2, 1)", no, si),
        ("transform: scaleX(2)", no, no),
        ("transform-origin: 5px 5px", si, si),
    ] {
        let stile = |chi: &str| format!("<style>{chi} {{ {css} }}</style>");
        let sposta = !css.contains("origin");
        for (def, dentro, attese) in [
            (
                String::new(),
                nel_gruppo(&format!(r#" style="{css}""#)),
                uguale,
            ),
            (stile(".st"), nel_gruppo(r#" class="st""#), uguale),
            (stile(&id), sua.clone(), per_id),
            (stile("path"), sua.clone(), if sposta { no } else { si }),
            (stile("path"), nel_gruppo(""), if sposta { no } else { si }),
        ] {
            let svg = con_le_risorse(&def, &dentro);
            assert_eq!(copie_di(&svg), attese, "{def} {dentro}");
        }
        // Il livello intero, con dentro un oggetto che Fub non legge per il suo stile.
        for dentro in [
            format!(r#"<path {s} {linea} style="{css}"/>"#),
            format!(r#"<g {s} style="{css}"><path {linea}/></g>"#),
        ] {
            assert_eq!(copie_di(&foglio(&dentro))[3], uguale[3], "{dentro}");
        }
    }
}

/// Chi prende la sua `transform` da un foglio non si muove con l'attributo, che perderebbe: il
/// gesto si rifiuta. Il colore, la sfumatura e lo spessore si scrivono nello spazio vero.
#[test]
fn chi_si_muove_da_un_foglio_non_prende_una_transform_senza_effetto() {
    let linea = format!(r#"<path {} d="M20 20 L60 50 L20 50" {TRATTO}/>"#, scelto());
    for (chi, dentro) in [
        ("path".to_string(), linea.clone()),
        (format!("#{SCELTO}"), linea.clone()),
        (
            "#oa4a4a4a4".to_string(),
            format!(r#"<g id="oa4a4a4a4">{linea}</g>"#),
        ),
    ] {
        let scala = |t: &str| {
            let def = format!("<style>{chi} {{ transform: {t} }}</style>");
            con_le_risorse(&def, &dentro)
        };
        let svg = scala("scale(2, 1)");
        for (id, valore) in [
            ("object.nudge", json!({ "dx": 50, "dy": 0 })),
            ("object.rotate", json!({ "angle": 30 })),
            ("object.scale", json!({ "sx": 200, "sy": 200 })),
        ] {
            let esito = comando(&mut apre(&svg), id, valore);
            let atteso = Some(DrawingRefusal::Unsupported);
            assert_eq!(esito.refused, atteso, "{chi} {id}");
            assert!(esito.ops.is_none(), "{chi} {id}");
        }
        for (id, valore, prima, dopo) in [
            (
                "paint.setFill",
                json!({ "color": "#00aa00" }),
                "#56b4e9",
                "#00aa00",
            ),
            (
                "stroke.set",
                json!({ "weight": 12 }),
                r#"width="6""#,
                r#"width="12""#,
            ),
        ] {
            let svg = scala("scale(1, 1)");
            let esito = comando(&mut apre(&svg), id, valore);
            assert_eq!(esito.refused, None, "{chi} {id}");
            let scritto = applica(&svg, &ops_di(&esito)).expect("si applica");
            let atteso = svg.replacen(prima, dopo, 1);
            assert_eq!(pixel_diversi(&scritto, &atteso), 0, "{chi} {id}\n{scritto}");
        }
        // Il doppio in larghezza senza le tracce cambia la geometria, attorno a 80 sul foglio.
        let attesa = svg.replacen("M20 20 L60 50 L20 50", "M0 20 L80 50 L0 50", 1);
        let scritto = allargato(&svg);
        assert_eq!(pixel_diversi(&scritto, &attesa), 0, "{chi}\n{scritto}");
        let esito = comando(
            &mut apre(&svg),
            "paint.setFill",
            json!({ "color": "#00aa00" }),
        );
        assert_eq!(esito.refused, None, "{chi}");
        let scritto = applica(&svg, &ops_di(&esito)).expect("si applica");
        let atteso = svg.replacen("#56b4e9", "#00aa00", 1);
        assert_eq!(pixel_diversi(&scritto, &atteso), 0, "{chi}\n{scritto}");
    }
}

/// `svg` dopo Scala del doppio in larghezza, senza «Scala tratti ed effetti».
fn allargato(svg: &str) -> String {
    let esito = comando(
        &mut apre(svg),
        "object.scale",
        json!({ "sx": 200, "sy": 100 }),
    );
    assert_eq!(esito.refused, None, "{svg}");
    applica(svg, &ops_di(&esito)).expect("si applica")
}

/// Un oggetto allargato senza «Scala tratti ed effetti» tiene il contorno che aveva, largo uguale da ogni
/// parte o stirato com'era.
#[test]
fn allargare_senza_le_tracce_tiene_il_contorno() {
    // Il centro è a 60: lì la larghezza doppia si scrive a mano.
    let forme = [
        (
            r#"rect x="40" y="10" width="40" height="40""#,
            r#"rect x="20" y="10" width="80" height="40""#,
        ),
        (
            r#"circle cx="60" cy="30" r="20""#,
            r#"ellipse cx="60" cy="30" rx="40" ry="20""#,
        ),
        (
            r#"ellipse cx="60" cy="30" rx="20" ry="12""#,
            r#"ellipse cx="60" cy="30" rx="40" ry="12""#,
        ),
        (
            r#"polygon points="40,20 80,50 40,50""#,
            r#"polygon points="20,20 100,50 20,50""#,
        ),
        (
            r#"polyline points="40,20 80,50 40,50""#,
            r#"polyline points="20,20 100,50 20,50""#,
        ),
        (
            r#"path d="M40 20 L80 50 L40 50""#,
            r#"path d="M20 20 L100 50 L20 50""#,
        ),
    ];
    let sfumatura = r##"<linearGradient id="oa7a7a7a7"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>"##;
    for (prima, dopo) in forme {
        for t in [
            "",
            r#" transform="scale(2 1)""#,
            r#" transform="scale(1 3)""#,
        ] {
            for tratto in [
                TRATTO.to_string(),
                TRATTO.replace("#56b4e9", "url(#oa7a7a7a7)"),
            ] {
                let con = |f: &str| {
                    let piu = r#"stroke-dasharray="9 4""#;
                    con_le_risorse(sfumatura, &format!("<{f} {} {tratto} {piu}{t}/>", scelto()))
                };
                let scritto = allargato(&con(prima));
                assert!(scritto.contains(r#"stroke-width="6""#), "{scritto}");
                let diversi = pixel_diversi(&scritto, &con(dopo));
                assert!(diversi <= ARROTONDATI, "{diversi}: {prima}{t}\n{scritto}");
                // Riaperto, allargato ancora: il contorno è sempre quello.
                let ancora = allargato(&scritto);
                assert!(ancora.contains(r#"stroke-width="6""#), "{ancora}");
            }
        }
    }
}

/// Chi ha qualcos'altro nel suo spazio tiene la `transform`, e ciò che ha si allarga con lui.
#[test]
fn allargare_chi_ha_un_ritaglio_o_un_motivo_passa_dalla_transform() {
    let motivo = r##"<pattern id="oa8a8a8a8" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="10" fill="#ff0000"/></pattern>"##;
    let forma = |piu: &str, tratto: &str| {
        let d = r#"d="M40 20 L80 50 L40 50""#;
        con_le_risorse(motivo, &format!("<path {} {d} {piu} {tratto}/>", scelto()))
    };
    for (piu, tratto) in [
        (r#"clip-path="url(#tondo)""#, TRATTO.to_string()),
        ("", TRATTO.replace("#56b4e9", "url(#oa8a8a8a8)")),
        (r#"fub:shape="ngon""#, TRATTO.to_string()),
    ] {
        let svg = forma(piu, &tratto);
        let dopo = allargato(&svg);
        assert!(dopo.contains(r#"d="M40 20 L80 50 L40 50""#), "{dopo}");
        assert!(dopo.contains(r#"transform="matrix(2 0 0 1 "#), "{dopo}");
    }
}
