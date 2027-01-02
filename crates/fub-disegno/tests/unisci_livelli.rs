//! Unire o appiattire dei livelli non cambia il disegno: l'aspetto di un
//! livello unito (opacità, fusione, isolamento, filtro, maschera, ritaglio,
//! trasformazione, occhio) resta sui suoi oggetti, in un gruppo; ciò che non
//! si può tenere si rifiuta (`src/famiglie/livelli_uniti.rs`).

use crate::common::{self, applica::applica, esegui, nodo};
use crate::copia_immagine::pixel_diversi;
use fub_abi::{DrawingOutcome, DrawingRefusal, PluginError};
use serde_json::{json, Value};

const SOTTO: &str = "l1a1a1a1a";
const SOPRA: &str = "l2b2b2b2b";

/// Gli aspetti di un livello.
const ASPETTI: [&str; 9] = [
    r#" opacity="0.5""#,
    r#" style="mix-blend-mode: multiply""#,
    r#" style="isolation: isolate""#,
    r##" filter="url(#rf1f1f1f1)""##,
    r##" mask="url(#rm1m1m1m1)""##,
    r##" clip-path="url(#rc1c1c1c1)""##,
    r##" clip-path="url(#rc1c1c1c1)" filter="url(#rf1f1f1f1)" opacity="0.5""##,
    r#" transform="translate(12 7)""#,
    r#" opacity="0.5" transform="rotate(5)""#,
];

fn foglio(livelli: &str) -> String {
    let usata = |id: &str, tag: &str| {
        if livelli.contains(id) {
            tag.replace("ID", id)
        } else {
            String::new()
        }
    };
    let filtro = usata(
        "rf1f1f1f1",
        r#"<filter id="ID" fub:role="private" filterUnits="userSpaceOnUse" x="0" y="0" width="300" height="200" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3"/></filter>"#,
    );
    let maschera = usata(
        "rm1m1m1m1",
        r##"<mask id="ID" fub:role="private" maskUnits="userSpaceOnUse" x="0" y="0" width="300" height="200"><rect x="0" y="0" width="70" height="200" fill="#ffffff"/></mask>"##,
    );
    let ritaglio = usata(
        "rc1c1c1c1",
        r##"<clipPath id="ID" fub:role="private" clipPathUnits="userSpaceOnUse"><rect id="rd1d1d1d1" x="30" y="20" width="60" height="50" fill="#000000"/></clipPath>"##,
    );
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 300 200" width="300" height="200">
<defs id="fub-defs">{filtro}{maschera}{ritaglio}</defs>
<rect id="fub-paper" fub:role="paper" x="0" y="0" width="300" height="200" fill="#ffffff"/>
{livelli}
</svg>
"##
    )
}

fn sotto(a: &str) -> String {
    format!(
        r##"<g id="{SOTTO}" fub:layer="Sotto"{a}><rect id="oa1a1a1a1" x="20" y="10" width="60" height="50" fill="#d55e00"/><rect id="oa2a2a2a2" x="40" y="30" width="60" height="50" fill="#56b4e9"/></g>"##
    )
}

fn sopra(a: &str) -> String {
    format!(
        r##"<g id="{SOPRA}" fub:layer="Sopra"{a}><rect id="ob1b1b1b1" x="50" y="20" width="60" height="50" fill="#009e73"/><circle id="ob2b2b2b2" cx="70" cy="60" r="25" fill="#e69f00"/></g>"##
    )
}

fn testo_dopo(svg: &str, esito: &DrawingOutcome) -> String {
    assert_eq!(esito.refused, None, "{svg}");
    let ops: Value = serde_json::from_str(esito.ops.as_ref().expect("le operazioni")).unwrap();
    applica(svg, &ops).unwrap_or_else(|e| panic!("{e}: {ops}"))
}

fn unisci(svg: &str, id: &[&str]) -> Result<DrawingOutcome, PluginError> {
    let (mut d, _) = common::apri(svg);
    let ids: Vec<u64> = id.iter().map(|id| nodo(&mut d, id)).collect();
    esegui(&mut d, "layer.merge", &[], json!({ "ids": ids }))
}

fn appiattisci(svg: &str, id: &str) -> Result<DrawingOutcome, PluginError> {
    let (mut d, _) = common::apri(svg);
    let id = nodo(&mut d, id);
    esegui(&mut d, "layer.flatten", &[], json!({ "id": id }))
}

/// Il file di dopo ha un livello solo, si riapre e disegna come prima.
fn uguale(svg: &str, dopo: &str) {
    assert_eq!(dopo.matches("fub:layer=").count(), 1, "{dopo}");
    assert_eq!(pixel_diversi(svg, dopo), 0, "{svg}\n{dopo}");
    common::apri(dopo);
}

/// Unisce e appiattisce nell'uno e nell'altro livello.
fn in_ogni_modo(svg: &str, prova: impl Fn(&str)) {
    for (da, in_cui) in [(SOTTO, SOPRA), (SOPRA, SOTTO)] {
        for esito in [unisci(svg, &[da, in_cui]), appiattisci(svg, in_cui)] {
            let dopo = testo_dopo(svg, &esito.expect("il comando risponde"));
            uguale(svg, &dopo);
            prova(&dopo);
        }
    }
}

#[test]
fn l_aspetto_di_un_livello_unito_resta() {
    for a in ASPETTI {
        in_ogni_modo(&foglio(&(sotto(a) + &sopra(""))), |_| {});
        in_ogni_modo(&foglio(&(sotto("") + &sopra(a))), |_| {});
    }
}

#[test]
fn due_livelli_con_un_aspetto_si_uniscono_uguali() {
    for a in ASPETTI {
        in_ogni_modo(&foglio(&(sotto(a) + &sopra(r#" opacity="0.4""#))), |_| {});
    }
}

/// Senza un aspetto gli oggetti passano da soli, senza un gruppo in più.
#[test]
fn senza_aspetto_non_nasce_un_gruppo() {
    in_ogni_modo(&foglio(&(sotto("") + &sopra(""))), |dopo| {
        assert_eq!(dopo.matches("<g ").count(), 1, "{dopo}");
    });
}

/// Il livello in cui si unisce tiene il suo nome, anche se il suo aspetto
/// passa a un gruppo.
#[test]
fn il_livello_tiene_il_suo_nome() {
    let svg = foglio(&(sotto("") + &sopra(r#" opacity="0.5""#)));
    let dopo = testo_dopo(&svg, &unisci(&svg, &[SOTTO, SOPRA]).unwrap());
    assert!(dopo.contains(r#"fub:layer="Sopra""#), "{dopo}");
}

/// I sottolivelli di un livello con un aspetto diventano gruppi con lui: un
/// livello non sta in un gruppo.
#[test]
fn i_sottolivelli_seguono_il_loro_livello() {
    let dentro = r##"<g id="l3c3c3c3c" fub:layer="Dentro" opacity="0.7"><rect id="oc1c1c1c1" x="60" y="50" width="60" height="50" fill="#cc79a7"/></g></g>"##;
    let con_dentro = sotto(r#" opacity="0.5""#).replace("</g>", dentro);
    in_ogni_modo(&foglio(&(con_dentro + &sopra(""))), |_| {});
}

/// Un sottolivello unito al livello in cui sta tiene il suo aspetto, e
/// l'aspetto del livello resta del livello.
#[test]
fn un_sottolivello_si_unisce_al_suo_livello() {
    let dentro = r##"<g id="l3c3c3c3c" fub:layer="Dentro" opacity="0.7"><rect id="oc1c1c1c1" x="60" y="50" width="60" height="50" fill="#cc79a7"/><rect id="oc2c2c2c2" x="70" y="60" width="60" height="50" fill="#0072b2"/></g></g>"##;
    let svg = foglio(&sotto(r#" opacity="0.5""#).replace("</g>", dentro));
    let dopo = testo_dopo(&svg, &unisci(&svg, &["l3c3c3c3c", SOTTO]).unwrap());
    uguale(&svg, &dopo);
    assert!(
        dopo.contains(&format!(
            r#"<g id="{SOTTO}" fub:layer="Sotto" opacity="0.5">"#
        )),
        "{dopo}"
    );
}

/// Un livello nascosto unito a uno che si vede resta nascosto; al contrario
/// ciò che si vede sparirebbe, e si rifiuta.
#[test]
fn unire_non_mostra_e_non_nasconde() {
    let svg = foglio(&(sotto(r#" display="none""#) + &sopra("")));
    let dopo = testo_dopo(&svg, &unisci(&svg, &[SOTTO, SOPRA]).unwrap());
    uguale(&svg, &dopo);
    let esito = unisci(&svg, &[SOPRA, SOTTO]).unwrap();
    assert_eq!(esito.refused, Some(DrawingRefusal::Hidden));
    let nascosti = foglio(&(sotto(r#" display="none""#) + &sopra(r#" display="none""#)));
    let dopo = testo_dopo(&nascosti, &unisci(&nascosti, &[SOTTO, SOPRA]).unwrap());
    uguale(&nascosti, &dopo);
}

/// L'aspetto di un livello che sta attorno non si porta fuori, e non si dà a
/// chi viene da fuori.
#[test]
fn l_aspetto_di_chi_sta_attorno_non_si_perde() {
    let dentro = r##"<g id="l3c3c3c3c" fub:layer="Dentro"><rect id="oc1c1c1c1" x="60" y="50" width="60" height="50" fill="#cc79a7"/></g></g>"##;
    let svg = foglio(&(sotto(r#" opacity="0.5""#).replace("</g>", dentro) + &sopra("")));
    for ids in [["l3c3c3c3c", SOPRA], [SOPRA, "l3c3c3c3c"]] {
        let errore = unisci(&svg, &ids).expect_err("si rifiuta");
        let PluginError::BadArgs(frase) = errore else {
            panic!("{errore:?}");
        };
        assert!(format!("{frase:?}").contains("aspetto"), "{frase:?}");
    }
}

const TERZO: &str = "l4d4d4d4d";

fn terzo(a: &str) -> String {
    format!(
        r##"<g id="{TERZO}" fub:layer="Terzo"{a}><rect id="od1d1d1d1" x="90" y="40" width="60" height="50" fill="#cc79a7"/></g>"##
    )
}

/// Appiattisci con un aspetto in un livello qualsiasi, in ognuno dei tre.
#[test]
fn tre_livelli_si_appiattiscono_uguali() {
    for (a, b, c) in [
        (r#" opacity="0.5""#, "", ""),
        ("", r#" opacity="0.5""#, ""),
        ("", "", r#" opacity="0.5""#),
        (r#" opacity="0.5""#, "", r#" opacity="0.4""#),
    ] {
        let svg = foglio(&(sotto(a) + &sopra(b) + &terzo(c)));
        for in_cui in [SOTTO, SOPRA, TERZO] {
            uguale(&svg, &testo_dopo(&svg, &appiattisci(&svg, in_cui).unwrap()));
        }
    }
}

/// Appiattisci porta nel livello anche ciò che sta fuori da ogni livello, e
/// scarta i livelli nascosti; un livello bloccato lo ferma.
#[test]
fn si_appiattisce_cio_che_sta_fuori_e_non_i_nascosti() {
    let fuori = r##"<rect id="oe1e1e1e1" x="10" y="5" width="60" height="50" fill="#0072b2"/>"##;
    for a in ["", r#" opacity="0.5""#] {
        let svg = foglio(&(sotto(a) + fuori + &sopra("") + &terzo(r#" display="none""#)));
        for in_cui in [SOTTO, SOPRA] {
            let dopo = testo_dopo(&svg, &appiattisci(&svg, in_cui).unwrap());
            uguale(&svg, &dopo);
            assert!(!dopo.contains("od1d1d1d1"), "{dopo}");
            assert!(dopo.contains("oe1e1e1e1"), "{dopo}");
        }
        let svg = foglio(&(sotto(a) + &sopra("") + &terzo(r#" fub:locked="true""#)));
        let esito = appiattisci(&svg, SOPRA).unwrap();
        assert_eq!(esito.refused, Some(DrawingRefusal::Locked), "{a}");
    }
}

/// Un livello solo è già piatto.
#[test]
fn un_livello_solo_non_si_appiattisce() {
    for a in ["", r#" opacity="0.5""#] {
        let svg = foglio(&sotto(a));
        let esito = appiattisci(&svg, SOTTO).unwrap();
        assert_eq!(esito.refused, Some(DrawingRefusal::Empty), "{a}");
    }
}
