//! Una tavola nuova nasce col primo nome «Tavola N» libero, da qualunque
//! comando venga.

#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::ritagli::{comando, motore, un_passo};
use fub_disegno::catalogo::Lingua;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

const DUE_TAVOLE: &str = include_str!("famiglie/tavole/artboard.svg");

/// Il disegno di prova, col nome `da` che diventa `a` e la pagina già larga: così il passo tocca solo
/// le tavole.
fn disegno(da: &str, a: &str) -> String {
    let testo = DUE_TAVOLE.replace(da, a);
    assert_ne!(testo, DUE_TAVOLE);
    testo.replace("viewBox=\"0 0 656 300\"", "viewBox=\"0 0 4000 4000\"")
}

/// I nomi delle tavole nel file dopo il comando.
fn nomi_dopo(testo: &str, id: &str, scelti: &[&str], valore: Value) -> (Vec<String>, String) {
    nomi_dopo_in(Lingua::It, testo, id, scelti, valore)
}

/// [`nomi_dopo`] per chi usa Fub in `lingua`.
fn nomi_dopo_in(
    lingua: Lingua,
    testo: &str,
    id: &str,
    scelti: &[&str],
    valore: Value,
) -> (Vec<String>, String) {
    let mut d = Disegno::apri_con(&motore(), testo).expect("si apre").0;
    d.parla(lingua);
    let esito = comando(&mut d, id, scelti, valore);
    let dopo = applica(testo, &un_passo(&esito)).expect("si applica");
    let nomi = dopo
        .split("<title>")
        .skip(1)
        .filter_map(|r| r.split("</title>").next())
        .map(str::to_string)
        .collect();
    (nomi, dopo)
}

#[test]
fn una_tavola_nuova_non_prende_un_nome_gia_usato() {
    // Fra «Tavola 1» e «Tavola 3» la terza si chiamerebbe «Tavola 3» anche lei.
    let testo = disegno("Tavola 2", "Tavola 3");
    let (nomi, dopo) = nomi_dopo(&testo, "artboard.new", &[], json!({}));
    assert_eq!(nomi, ["Tavola 1", "Tavola 3", "Tavola 4"]);
    let (nomi, _) = nomi_dopo(&dopo, "artboard.new", &[], json!({}));
    assert_eq!(nomi, ["Tavola 1", "Tavola 3", "Tavola 4", "Tavola 5"]);
    // Il nome scritto da chi disegna resta, anche doppio.
    let (nomi, _) = nomi_dopo(&testo, "artboard.new", &[], json!({"name": "Tavola 3"}));
    assert_eq!(nomi, ["Tavola 1", "Tavola 3", "Tavola 3"]);
}

#[test]
fn in_inglese_la_tavola_nuova_e_artboard_e_le_altre_restano() {
    // «Tavola 3» occupa il 3 anche per chi disegna in inglese.
    let testo = disegno("Tavola 2", "Tavola 3");
    let nuova = |testo: &str, lingua| nomi_dopo_in(lingua, testo, "artboard.new", &[], json!({}));
    let (nomi, dopo) = nuova(&testo, Lingua::En);
    assert_eq!(nomi, ["Tavola 1", "Tavola 3", "Artboard 4"]);
    let (nomi, _) = nuova(&dopo, Lingua::En);
    assert_eq!(nomi, ["Tavola 1", "Tavola 3", "Artboard 4", "Artboard 5"]);
    // E «Artboard 4» occupa il 4 per chi disegna in italiano.
    let (nomi, _) = nuova(&dopo, Lingua::It);
    assert_eq!(nomi, ["Tavola 1", "Tavola 3", "Artboard 4", "Tavola 5"]);
}

#[test]
fn gli_oggetti_convertiti_in_tavole_hanno_nomi_diversi() {
    let testo = disegno("Tavola 1", "Tavola 3");
    let (nomi, _) = nomi_dopo(
        &testo,
        "artboard.convertToArtboards",
        &["oa1a1a1a1", "ob2b2b2b2"],
        json!({}),
    );
    let diversi: std::collections::HashSet<_> = nomi.iter().collect();
    assert_eq!((nomi.len(), diversi.len()), (4, 4), "{nomi:?}");
}
