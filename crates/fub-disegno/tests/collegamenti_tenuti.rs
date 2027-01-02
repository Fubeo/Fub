//! Un gruppo che si riscrive tiene i collegamenti che ha dentro: dove il corpo nuovo non li avrebbe
//! il comando è rifiutato, e il file resta com'era.
#![cfg(feature = "completo")]

use crate::pezzi_riscritti::{esito, fa, GRUPPO};
use crate::trasparenza_tolta::{disegno, IMMAGINE, RETTANGOLO, TESTO};
use fub_abi::DrawingRefusal;
use serde_json::{json, Value};

const DENTRO: &str = r#"xlink:href="altra.md""#;

/// Gruppi con un collegamento a una nota attorno a forme, testi e gruppi, anche annidato.
fn gruppi() -> Vec<String> {
    let tondo = r#"<circle id="oc4c4c4c4" cx="90" cy="20" r="9"/>"#;
    let link = |dentro: &str| format!(r#"<a id="oc2c2c2c2" href="altra.md">{dentro}</a>"#);
    let figli = [
        format!("{}{TESTO}", link(RETTANGOLO)),
        format!("{}{TESTO}", link(&format!("{RETTANGOLO}{tondo}"))),
        format!("{}{RETTANGOLO}", link(TESTO)),
        format!(
            "{}{TESTO}",
            link(&format!(r#"<g id="oc5c5c5c5">{RETTANGOLO}{tondo}</g>"#))
        ),
        format!(
            r#"<g id="oc6c6c6c6">{}{tondo}</g>{TESTO}"#,
            link(RETTANGOLO)
        ),
        // Due collegamenti alla stessa nota: ne deve restare uno per ognuno.
        format!(
            r#"{}<a id="oc7c7c7c7" href="altra.md" opacity="0.5">{tondo}</a>"#,
            link(RETTANGOLO)
        ),
    ];
    let gruppo = |f: &String| disegno(&format!(r#"<g id="{GRUPPO}">{f}</g>"#));
    figli.iter().map(gruppo).collect()
}

fn effetto(nome: &str, params: Value) -> (&'static str, Value) {
    ("effect.apply", json!({ "effect": nome, "params": params }))
}

#[test]
fn chi_farebbe_sparire_un_collegamento_e_rifiutato() {
    for svg in gruppi() {
        for (id, valore) in [
            ("transparency.set", json!({ "knockout": true })),
            effetto("rasterize", json!({})),
            effetto("pathfinder.add", json!({})),
        ] {
            let e = esito(&svg, id, GRUPPO, valore.clone());
            assert_eq!(
                e.refused,
                Some(DrawingRefusal::LosesLink),
                "{id} {valore} su {svg}"
            );
            assert!(e.ops.is_none(), "{id}: il file non cambia");
        }
    }
}

#[test]
fn gli_altri_cambi_tengono_ogni_collegamento() {
    for svg in gruppi() {
        let quanti = svg.matches(r#"href="altra.md""#).count();
        for (id, valore) in [
            ("transparency.set", json!({ "isolate": true })),
            ("transparency.set", json!({ "opacity": 80 })),
            ("transparency.set", json!({ "blend": "screen" })),
            ("appearance.addFill", json!({})),
            effetto("stylize.roundCorners", json!({ "radius": 15 })),
            effetto("stylize.dropShadow", json!({})),
            effetto("blur.gaussian", json!({})),
            effetto("warp.arc", json!({})),
        ] {
            let dopo = fa(&svg, id, GRUPPO, valore.clone());
            assert_eq!(
                dopo.matches(DENTRO).count(),
                quanti,
                "{id} {valore}: {dopo}"
            );
            assert!(dopo.contains(r#"id="oc2c2c2c2""#), "{id} {valore}: {dopo}");
        }
    }
}

/// Un nome di nota coi segni che in XML si scrivono in un altro modo non fa rifiutare il cambio.
#[test]
fn un_nome_coi_segni_dell_xml_si_ritrova() {
    for (nome, scritto) in [
        ("caff&#232; &amp; t&#xE8;.md", "caffè &amp; tè.md"),
        ("l'uno&apos;altro.md#a&gt;b", "altro.md#a"),
        ("una%20nota%20(1).md", "una%20nota%20(1).md"),
        ("a &lt;b> c.md", "a &lt;b"),
    ] {
        let svg = disegno(&format!(
            r#"<g id="{GRUPPO}"><a id="oc2c2c2c2" href="{nome}">{RETTANGOLO}</a>{TESTO}</g>"#
        ));
        let dopo = fa(&svg, "transparency.set", GRUPPO, json!({ "opacity": 80 }));
        let tag = dopo
            .split("<a ")
            .nth(1)
            .and_then(|t| t.split("xlink:href=\"").nth(1));
        let href = tag.and_then(|t| t.split('"').next()).unwrap_or_default();
        assert!(href.contains(scritto), "{nome}: {href}");
    }
}

/// Un collegamento attorno a un'immagine: la ricetta non la porta, e il gruppo non si riscrive.
/// La sfocatura si rifiuta già per l'immagine, prima di guardare il collegamento.
#[test]
fn un_collegamento_con_un_immagine_non_si_perde() {
    let svg = disegno(&format!(
        r#"<g id="{GRUPPO}"><a id="oc2c2c2c2" href="altra.md">{IMMAGINE}</a>{RETTANGOLO}</g>"#
    ));
    for ((id, valore), perche) in [
        (
            ("transparency.set", json!({ "knockout": true })),
            DrawingRefusal::LosesLink,
        ),
        (effetto("rasterize", json!({})), DrawingRefusal::LosesLink),
        (
            effetto("blur.gaussian", json!({})),
            DrawingRefusal::Unsupported,
        ),
    ] {
        let e = esito(&svg, id, GRUPPO, valore);
        assert_eq!(e.refused, Some(perche), "{id}");
        assert!(e.ops.is_none());
    }
}

/// Il collegamento scelto per intero si fora e si cuoce: il suo `<a>` è quello di fuori, e resta.
#[test]
fn il_collegamento_scelto_resta_attorno() {
    let svg = disegno(&format!(
        r#"<a id="{GRUPPO}" href="altra.md">{RETTANGOLO}{TESTO}</a>"#
    ));
    for (id, valore) in [
        ("transparency.set", json!({ "knockout": true })),
        effetto("rasterize", json!({})),
    ] {
        let dopo = fa(&svg, id, GRUPPO, valore);
        assert!(dopo.contains(DENTRO), "{id}: {dopo}");
    }
}

/// Un gruppo forato da una versione di prima, col link soltanto nella sua ricetta: togliere la
/// foratura lo riporta nel file, e finché manca il gruppo non si riscrive senza.
#[test]
fn un_collegamento_gia_perso_torna_con_la_sua_ricetta() {
    let svg = include_str!("famiglie/aspetto/forato-senza-link.svg");
    assert!(!svg.contains("altra.md"));
    let dopo = fa(
        svg,
        "transparency.set",
        GRUPPO,
        json!({ "knockout": false }),
    );
    assert!(dopo.contains(DENTRO), "{dopo}");
    let e = esito(svg, "transparency.set", GRUPPO, json!({ "opacity": 80 }));
    assert_eq!(e.refused, Some(DrawingRefusal::LosesLink));
}
