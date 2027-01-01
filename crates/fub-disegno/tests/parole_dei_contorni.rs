//! Un testo dentro un gruppo ritagliato riscritto è disegnato coi contorni delle lettere: le sue
//! parole stanno nel titolo del contorno, dove un altro programma e uno screen reader le trovano.
#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::common::{esegui, ops_di};
use crate::gruppo_ritoccato::{avvisi, letto, ritocca, INTERO};
use crate::pezzi_riscritti::{apri, fa, riscritto, GRUPPO, SEMPLICE};
use crate::ritagli_riscritti::scritto;
use serde_json::json;

const DUE_PAROLE: &str = "<title>Ciao &amp; mondo</title>";

fn opaco(svg: &str, quanto: u8) -> String {
    fa(svg, "object.setProps", GRUPPO, json!({ "opacity": quanto }))
}

/// Le parole cambiate con Trova e sostituisci.
fn con_parole(svg: &str, da: &str, a: &str) -> String {
    let valore = json!({ "find": da, "replace": a, "all": true });
    let e = esegui(&mut apri(svg), "edit.findReplace", &[], valore).expect("il comando gira");
    assert_eq!(e.refused, None, "{e:?}");
    applica(svg, &ops_di(&e)).expect("si applica")
}

#[test]
fn le_parole_sono_nel_titolo_del_contorno() {
    let svg = riscritto();
    let testo = scritto(&svg, "od4d4d4d4");
    assert!(!testo.contains("<text"), "{testo}");
    assert!(testo.contains(DUE_PAROLE), "{testo}");
    assert_eq!(svg.matches("<title>").count(), 1, "solo i testi: {svg}");
    // Una seconda riscrittura non le ripete.
    let svg = opaco(&svg, 30);
    assert_eq!(svg.matches(DUE_PAROLE).count(), 1, "{svg}");
}

#[test]
fn il_titolo_di_chi_disegna_resta_e_le_parole_vanno_nella_descrizione() {
    for (suoi, attesi) in [
        (
            "<title>Insegna</title>",
            "<title>Insegna</title><desc>Ciao &amp; mondo</desc>",
        ),
        (
            "<desc>Sulla porta</desc>",
            "<title>Ciao &amp; mondo</title><desc>Sulla porta</desc>",
        ),
        (
            "<title>Insegna</title><desc>Sulla porta</desc>",
            "<title>Insegna</title><desc>Sulla porta</desc>",
        ),
    ] {
        let mut svg = SEMPLICE.replace("<tspan", &format!("{suoi}<tspan"));
        for quanto in [50, 30] {
            svg = opaco(&svg, quanto);
            let testo = scritto(&svg, "od4d4d4d4");
            assert!(testo.contains(&format!(">{attesi}<")), "{suoi}: {testo}");
        }
    }
}

#[test]
fn le_parole_cambiate_si_trovano_e_quelle_di_prima_no() {
    let svg = con_parole(&riscritto(), "Ciao & mondo", "Via <Roma> 12");
    let testo = scritto(&svg, "od4d4d4d4");
    assert!(
        testo.contains("<title>Via &lt;Roma&gt; 12</title>"),
        "{testo}"
    );
    assert!(!svg.contains("Ciao"), "{svg}");
}

/// Un file scritto prima, senza le parole, è lo stesso gruppo: le prende alla prima riscrittura.
#[test]
fn un_file_di_prima_si_apre_uguale() {
    let prima = riscritto().replace(DUE_PAROLE, "");
    let da = prima.find("<g id=\"g1a2b3c4d\"").expect("il gruppo");
    let fine = prima.rfind("</svg>").expect("chiuso");
    let impronta = vectorcraft_svg::element_hash(&prima[da..fine]);
    let i = prima.find(" hash=\"").expect("l'impronta") + 7;
    let prima = format!("{}{impronta}{}", &prima[..i], &prima[i + 16..]);
    assert_eq!(
        (letto(&prima).as_str(), avvisi(&prima).as_str()),
        (INTERO, "")
    );
    let dopo = opaco(&prima, 30);
    assert!(scritto(&dopo, "od4d4d4d4").contains(DUE_PAROLE), "{dopo}");
}

/// Il titolo cambiato da un altro programma è di chi l'ha scritto, e il testo resta un testo.
#[test]
fn il_titolo_cambiato_fuori_resta() {
    let svg = ritocca(&riscritto(), DUE_PAROLE, "<title>Insegna</title>");
    assert_eq!((letto(&svg).as_str(), avvisi(&svg).as_str()), (INTERO, ""));
    let svg = opaco(&svg, 30);
    let testo = scritto(&svg, "od4d4d4d4");
    assert!(
        testo.contains("<title>Insegna</title><desc>Ciao &amp; mondo</desc>"),
        "{testo}"
    );
}
