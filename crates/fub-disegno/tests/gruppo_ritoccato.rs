//! Un gruppo ritagliato che Fub ha riscritto, ritoccato poi da un altro programma: ciò che si
//! riconosce ancora resta quello di Fub, ciò che è cambiato è come l'altro programma lo ha scritto,
//! e nel dubbio vale il file.
#![cfg(feature = "completo")]

use crate::common::disegni_con_inter;
use crate::pezzi_riscritti::{apri, esito, fa, riscritto, GRUPPO, SEMPLICE};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::Disegno;
use serde_json::json;
use vectorcraft_doc::{Node, NodeKind};

/// `svg` con `da` cambiato in `a`, che ci deve essere una volta nel gruppo.
pub fn ritocca(svg: &str, da: &str, a: &str) -> String {
    let inizio = svg.find("<g id=\"g1a2b3c4d\"").expect("il gruppo");
    assert_eq!(svg[inizio..].matches(da).count(), 1, "{da}");
    format!("{}{}", &svg[..inizio], svg[inizio..].replace(da, a))
}

/// Un oggetto in poche parole: il colore, il primo nodo, l'opacità, le parole.
fn detto(n: &Node) -> String {
    let v = serde_json::to_value(n).expect("si scrive");
    let mut fuori = match &n.kind {
        NodeKind::Text(t) => format!("testo {}", t.plain_text()),
        NodeKind::Group { children, .. } => {
            let figli: Vec<String> = children.iter().map(|c| detto(c)).collect();
            let come = if n.clips() { "ritaglio" } else { "gruppo" };
            format!("{come}[{}]", figli.join(", "))
        }
        NodeKind::Path { path, .. } => {
            let p = path.subpaths[0].anchors[0].p;
            let c = &v["appearance"]["items"][0]["paint"]["color"];
            let c: String = ["r", "g", "b"]
                .iter()
                .map(|k| format!("{:x}", (c[k].as_f64().unwrap_or(0.0) * 15.0).round() as u8))
                .collect();
            format!("{c} {:.0},{:.0}", p.x, p.y)
        }
        _ => "altro".into(),
    };
    if n.opacity < 1.0 {
        fuori += &format!(" al {:.0}%", n.opacity * 100.0);
    }
    if !n.visible {
        fuori += " nascosto";
    }
    fuori
}

/// Il gruppo di `svg` come lo tiene il motore.
pub fn letto(svg: &str) -> String {
    let mut detti = String::new();
    apri(svg)
        .a_mano(|doc, _| {
            doc.walk(|n| {
                if n.name.as_deref() == Some(GRUPPO) {
                    detti = detto(n);
                }
            });
        })
        .expect("si legge");
    detti
}

pub fn avvisi(svg: &str) -> String {
    let disegni = disegni_con_inter();
    disegni.filtra(Filtro::Tutte);
    let (_, aperto) = Disegno::apri_con(&disegni, svg).expect("si apre");
    // Le risorse del ritaglio si dicono sempre.
    let avvisi: Vec<String> = aperto
        .losses
        .into_iter()
        .map(|l| l.detail)
        .filter(|d| !d.contains("dentro <defs>"))
        .collect();
    avvisi.join("\n")
}

/// Il gruppo com'è prima del ritocco.
pub const INTERO: &str = "ritaglio[000 20,20, f00 20,20, 0f0 200,20, testo Ciao & mondo] al 50%";

/// Apre `svg` e sposta il pezzo `mosso`: il file nuovo si rilegge come `atteso`, e ha `resta`.
fn si_modifica(svg: &str, mosso: &str, atteso: &str, resta: &[&str]) {
    let dopo = fa(svg, "object.move", mosso, json!({ "dx": 5, "dy": 0 }));
    assert_eq!(letto(&dopo), atteso);
    assert_eq!(avvisi(&dopo), "");
    for r in resta {
        assert!(dopo.contains(r), "{r}\n{dopo}");
    }
}

#[test]
fn riscritto_con_altre_parole_e_lo_stesso_gruppo() {
    let svg = riscritto();
    assert_eq!(letto(&svg), INTERO);
    let rosso = r##"<rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ff0000"/>"##;
    for (da, a) in [
        // Un attributo in un altro posto.
        (rosso, r##"<rect fill="#ff0000" height="30" id="oa1a1a1a1" width="40" x="20" y="20"/>"##),
        // Spazi e fini di riga dentro il tag.
        (rosso, "<rect\n     id=\"oa1a1a1a1\"\n     x=\"20\"\n     y=\"20\" width=\"40\" height=\"30\" fill=\"#ff0000\" />"),
        // Le proprietà nello stile, e quelle che Inkscape aggiunge da sé.
        (rosso, r##"<rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" style="fill:#ff0000;stroke:none;-inkscape-stroke:none;fill-opacity:1"/>"##),
        // Lo stesso rettangolo come tracciato.
        (rosso, r##"<path id="oa1a1a1a1" d="m 20,20 h 40 v 30 h -40 z" fill="red"/>"##),
        // Un id su un elemento che non ne aveva uno, e un nome per chi non vede.
        (r#"<path d="M20 20 L320 20"#, r#"<path id="path12" d="M20 20 L320 20"#),
        (r#"<defs><clipPath"#, r#"<defs id="defs7"><clipPath"#),
        (r#" opacity="0.5">"#, r#" style="opacity:0.5" aria-label="Insegna">"#),
    ] {
        let ritoccato = ritocca(&svg, da, a);
        assert_eq!(letto(&ritoccato), INTERO, "{a}");
        assert_eq!(avvisi(&ritoccato), "", "{a}");
        si_modifica(
            &ritoccato,
            "ob2b2b2b2",
            "ritaglio[000 20,20, f00 20,20, 0f0 205,20, testo Ciao & mondo] al 50%",
            &[],
        );
    }
}

#[test]
fn un_colore_cambiato_resta_e_gli_altri_pezzi_sono_di_fub() {
    let svg = ritocca(&riscritto(), "#ff0000", "#0000ff");
    assert_eq!(
        letto(&svg),
        "ritaglio[000 20,20, 00f 20,20, 0f0 200,20, testo Ciao & mondo] al 50%"
    );
    assert!(avvisi(&svg).contains("vale in parte"), "{}", avvisi(&svg));
    si_modifica(
        &svg,
        "ob2b2b2b2",
        "ritaglio[000 20,20, 00f 20,20, 0f0 205,20, testo Ciao & mondo] al 50%",
        &["#0000ff", "id=\"oa1a1a1a1\""],
    );
    // Anche il pezzo cambiato si modifica ancora.
    si_modifica(
        &svg,
        "oa1a1a1a1",
        "ritaglio[000 20,20, 00f 25,20, 0f0 200,20, testo Ciao & mondo] al 50%",
        &["#0000ff"],
    );
}

#[test]
fn un_testo_spostato_resta_un_testo() {
    let svg = riscritto();
    let svg = ritocca(
        &svg,
        "<g id=\"od4d4d4d4\">",
        "<g id=\"od4d4d4d4\" transform=\"translate(40,-10)\">",
    );
    assert_eq!(letto(&svg), INTERO);
    let mut dove = None;
    apri(&svg)
        .a_mano(|doc, _| {
            doc.walk(|n| {
                if let NodeKind::Text(t) = &n.kind {
                    let c = serde_json::to_value(t).expect("si scrive")["xf"].clone();
                    dove = Some((c[4].as_f64(), c[5].as_f64()));
                }
            });
        })
        .expect("si legge");
    let (x, y) = dove.expect("il testo");
    assert!((x.unwrap_or(0.0) - 70.0).abs() < 0.01 && (y.unwrap_or(0.0) - 90.0).abs() < 0.01);
}

#[test]
fn pezzi_tolti_aggiunti_e_in_un_altro_ordine() {
    let svg = riscritto();
    let rosso = r##"<rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ff0000"/>"##;
    let verde = r##"<rect id="ob2b2b2b2" x="200" y="20" width="40" height="30" fill="#00ff00" stroke="#000000" stroke-width="2"/>"##;
    assert_eq!(
        letto(&ritocca(&svg, rosso, "")),
        "ritaglio[000 20,20, 0f0 200,20, testo Ciao & mondo] al 50%"
    );
    let altro = r##"<path id="path9" d="M100 50 L120 50 L120 70 Z" fill="#0000ff"/>"##;
    let aggiunto = ritocca(&svg, verde, &format!("{altro}{verde}"));
    assert_eq!(
        letto(&aggiunto),
        "ritaglio[000 20,20, f00 20,20, 00f 100,50, 0f0 200,20, testo Ciao & mondo] al 50%"
    );
    si_modifica(
        &aggiunto,
        "oa1a1a1a1",
        "ritaglio[000 20,20, f00 25,20, 00f 100,50, 0f0 200,20, testo Ciao & mondo] al 50%",
        &["#0000ff"],
    );
    let scambiati = ritocca(&svg, &format!("{rosso}{verde}"), &format!("{verde}{rosso}"));
    assert_eq!(
        letto(&scambiati),
        "ritaglio[000 20,20, 0f0 200,20, f00 20,20, testo Ciao & mondo] al 50%"
    );
}

#[test]
fn opacita_ritaglio_e_pezzi_nascosti_cambiati_fuori() {
    let svg = riscritto();
    assert_eq!(
        letto(&ritocca(&svg, "opacity=\"0.5\"", "opacity=\"0.25\"")),
        INTERO.replace("50%", "25%")
    );
    assert_eq!(
        letto(&ritocca(
            &svg,
            "M20 20 L320 20 L320 120",
            "M30 20 L320 20 L320 120"
        )),
        INTERO.replacen("20,20", "30,20", 1)
    );
    assert_eq!(
        letto(&ritocca(
            &svg,
            "height=\"30\" fill=\"#ff0000\"",
            "height=\"30\" fill=\"#ff0000\" opacity=\"0.4\""
        )),
        INTERO.replace("f00 20,20", "f00 20,20 al 40%")
    );
    assert_eq!(
        letto(&ritocca(
            &svg,
            "id=\"oa1a1a1a1\"",
            "id=\"oa1a1a1a1\" style=\"display:none\""
        )),
        INTERO.replace("f00 20,20", "f00 20,20 nascosto")
    );
}

/// Ciò che il motore non legge, o che cambia il gruppo intero, non si indovina: il gruppo è quello
/// del file, e Fub non ci mette niente di suo.
#[test]
fn nel_dubbio_vale_il_file() {
    let svg = riscritto();
    for (da, a) in [
        // Il gruppo non è più ritagliato.
        (" clip-path=", " data-clip-path="),
        // Attributi e valori che il motore salta.
        ("id=\"oa1a1a1a1\"", "id=\"oa1a1a1a1\" mask=\"url(#manca)\""),
        ("id=\"oa1a1a1a1\"", "id=\"oa1a1a1a1\" pathLength=\"3\""),
        ("fill=\"#ff0000\"", "fill=\"var(--a, #0000ff)\""),
        // Una forma nello stile, che il motore legge solo dagli attributi.
        ("id=\"oa1a1a1a1\"", "id=\"oa1a1a1a1\" style=\"rx:5px\""),
        (
            "id=\"oa1a1a1a1\"",
            "id=\"oa1a1a1a1\" style=\"clip-path:inset(5px)\"",
        ),
        // Elementi che il motore non porta.
        (
            "fill=\"#ff0000\"/>",
            "fill=\"#ff0000\"><animate attributeName=\"x\" to=\"9\"/></rect>",
        ),
        (
            "<g id=\"od4d4d4d4\">",
            "<use href=\"#oa1a1a1a1\" x=\"9\"/><g id=\"od4d4d4d4\">",
        ),
    ] {
        let svg = ritocca(&svg, da, a);
        let detto = letto(&svg);
        assert!(!detto.contains("testo"), "{a}: {detto}");
        assert!(avvisi(&svg).contains("grafica semplice"), "{a}");
    }
}

/// Un ritocco di un altro programma e poi un comando di Fub sul gruppo intero: il file nuovo ha
/// tutti e due.
#[test]
fn il_gruppo_ritoccato_si_cambia_intero() {
    let svg = ritocca(&riscritto(), "#ff0000", "#0000ff");
    let e = esito(&svg, "object.setProps", GRUPPO, json!({ "opacity": 80 }));
    assert_eq!(e.refused, None);
    let dopo = fa(&svg, "object.setProps", GRUPPO, json!({ "opacity": 80 }));
    assert_eq!(
        letto(&dopo),
        "ritaglio[000 20,20, 00f 20,20, 0f0 200,20, testo Ciao & mondo] al 80%"
    );
}

/// Un testo aggiunto da un altro programma sta nel gruppo accanto ai pezzi di Fub, e resta un testo
/// quando Fub riscrive il gruppo.
#[test]
fn un_testo_aggiunto() {
    let testo = r#"<text id="t1" x="30" y="60" font-family="Inter" font-size="12">Nuovo</text>"#;
    let svg = ritocca(
        &riscritto(),
        "<g id=\"od4d4d4d4\">",
        &format!("{testo}<g id=\"od4d4d4d4\">"),
    );
    let atteso = INTERO.replace("testo", "testo Nuovo, testo");
    assert_eq!(letto(&svg), atteso);
    si_modifica(
        &svg,
        "ob2b2b2b2",
        &atteso.replace("200,20", "205,20"),
        &["id=\"t1\""],
    );
    let dopo = fa(&svg, "object.move", "t1", json!({ "dx": 5, "dy": 0 }));
    assert_eq!(letto(&dopo), atteso);
}

/// Un'immagine aggiunta: Fub non saprebbe riscrivere il gruppo, che resta grafica semplice.
#[test]
fn un_immagine_aggiunta_e_un_dubbio() {
    let png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    let immagine = format!(r#"<image id="i1" x="30" y="30" width="40" height="40" href="{png}"/>"#);
    let svg = ritocca(
        &riscritto(),
        "<g id=\"od4d4d4d4\">",
        &format!("{immagine}<g id=\"od4d4d4d4\">"),
    );
    assert!(!letto(&svg).contains("testo"), "{}", letto(&svg));
}

/// L'opacità e lo stato del gruppo intero cambiati fuori, insieme a un pezzo.
#[test]
fn il_gruppo_intero_trasparente_o_nascosto() {
    let svg = riscritto();
    let opaco = ritocca(
        &svg,
        "<g id=\"g1a2b3c4d\">",
        "<g id=\"g1a2b3c4d\" opacity=\"0.5\">",
    );
    assert_eq!(letto(&opaco), INTERO.replace("50%", "25%"));
    si_modifica(
        &opaco,
        "ob2b2b2b2",
        &INTERO.replace("50%", "25%").replace("200,20", "205,20"),
        &[],
    );
    let nascosto = ritocca(
        &svg,
        "<g id=\"g1a2b3c4d\">",
        "<g id=\"g1a2b3c4d\" display=\"none\">",
    );
    let nascosto = ritocca(&nascosto, "#ff0000", "#0000ff");
    let atteso = INTERO.replace("f00", "00f");
    assert_eq!(letto(&nascosto), format!("{atteso} nascosto"));
    let dopo = fa(
        &nascosto,
        "object.move",
        "ob2b2b2b2",
        json!({ "dx": 5, "dy": 0 }),
    );
    let atteso = atteso.replace("200,20", "205,20");
    assert_eq!(letto(&dopo), format!("{atteso} nascosto"));
}

/// Gli stessi cambi scritti nello `style` del gruppo, come fa Inkscape: resta il gruppo di Fub, e un
/// comando sul gruppo dà il valore scelto.
#[test]
fn l_opacita_e_lo_stato_del_gruppo_nel_suo_stile() {
    let svg = riscritto();
    let con = |stile: &str| {
        ritocca(
            &svg,
            "<g id=\"g1a2b3c4d\">",
            &format!("<g id=\"g1a2b3c4d\" {stile}>"),
        )
    };
    let opaco = con("style=\"opacity:0.5\"");
    assert_eq!(letto(&opaco), INTERO.replace("50%", "25%"));
    // Come con l'attributo: il gruppo è di Fub, e si dice che cosa è cambiato.
    assert_eq!(avvisi(&opaco), avvisi(&con("opacity=\"0.5\"")));
    // Lo stile batte l'attributo.
    assert_eq!(
        letto(&con("opacity=\"0.1\" style=\"opacity:0.5\"")),
        INTERO.replace("50%", "25%")
    );
    assert_eq!(
        letto(&con("display=\"none\" style=\"display:inline\"")),
        INTERO
    );
    si_modifica(
        &opaco,
        "ob2b2b2b2",
        &INTERO.replace("50%", "25%").replace("200,20", "205,20"),
        &[],
    );
    let dopo = fa(&opaco, "object.setProps", GRUPPO, json!({ "opacity": 80 }));
    assert_eq!(letto(&dopo), INTERO.replace("50%", "80%"));
    let nascosto = con("style=\"display:none\"");
    assert_eq!(letto(&nascosto), format!("{INTERO} nascosto"));
    assert_eq!(avvisi(&nascosto), "");
    let dopo = fa(
        &nascosto,
        "object.move",
        "ob2b2b2b2",
        json!({ "dx": 5, "dy": 0 }),
    );
    assert_eq!(
        letto(&dopo),
        format!("{} nascosto", INTERO.replace("200,20", "205,20"))
    );
    // Ciò che non si sa dire resta grafica semplice, com'è nel file.
    for stile in [
        "visibility:hidden",
        "opacity:0.5;filter:blur(2px)",
        "opacity:0.5 !important",
    ] {
        let svg = con(&format!("style=\"{stile}\""));
        assert!(!letto(&svg).contains("testo"), "{stile}");
    }
}

/// Un gruppo senza ricetta con l'opacità nello `style`, ritagliato o no: ogni comando che la cambia
/// dà il valore scelto, e nessuno la conta due volte.
#[test]
fn un_gruppo_senza_ricetta_con_l_opacita_nello_stile() {
    let ritaglio = " clip-path=\"url(#r1c1c1c1c)\"";
    for base in [SEMPLICE.to_string(), ritocca(SEMPLICE, ritaglio, "")] {
        let svg = ritocca(
            &base,
            "<g id=\"g1a2b3c4d\"",
            "<g id=\"g1a2b3c4d\" style=\"opacity:0.4\"",
        );
        assert!(letto(&svg).ends_with("] al 40%"), "{}", letto(&svg));
        for (id, valore, atteso) in [
            ("object.setProps", json!({ "opacity": 80 }), "] al 80%"),
            (
                "object.setProps",
                json!({ "opacity": 30, "blend": "multiply" }),
                "] al 30%",
            ),
            (
                "object.setProps",
                json!({ "blend": "multiply" }),
                "] al 40%",
            ),
            ("object.scale", json!({ "sx": 150, "sy": 150 }), "] al 40%"),
        ] {
            let dopo = fa(&svg, id, GRUPPO, valore.clone());
            assert!(letto(&dopo).ends_with(atteso), "{valore}: {dopo}");
        }
    }
}

/// Un gruppo dentro il gruppo ritagliato si ricompone anche lui pezzo per pezzo.
#[test]
fn un_gruppo_dentro_tiene_i_pezzi_non_cambiati() {
    let dentro = SEMPLICE
        .replace("<rect id=\"oa1", "<g id=\"g5e5e5e5e\"><rect id=\"oa1")
        .replace("</text></g>", "</text></g></g>");
    let svg = fa(&dentro, "object.setProps", GRUPPO, json!({ "opacity": 50 }));
    let prima = letto(&svg);
    let svg = ritocca(&svg, "#ff0000", "#0000ff");
    assert_eq!(letto(&svg), prima.replace("f00 20,20", "00f 20,20"));
    assert!(
        prima.contains("gruppo[f00 20,20, 0f0 200,20, testo Ciao"),
        "{prima}"
    );
}
