//! «Sposta tracciato» verso l'interno, come comando (`object.path.offsetPath`) e come effetto
//! (`path.offsetPath`), su figure con i fori (patch `0012-rientro-con-i-fori` del motore): la
//! figura resta anche con un foro nel mezzo, e due fori che rientrando si toccano in un punto
//! restano tutti e due.

#![cfg(feature = "completo")]

use crate::common;

use fub_abi::DrawingCommandRequest;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

/// Un quadrato di lato 160 con un foro di lato 4 nel mezzo.
const UN_FORO: &str = "M40 40H200V200H40ZM118 118V122H122V118Z";
/// Lo stesso quadrato con due fori di lato 4 che, cresciuti di 5, si toccano in uno spigolo.
const DUE_FORI: &str = "M40 40H200V200H40ZM90 90V94H94V90ZM76 104V108H80V104Z";

fn disegno(d: &str) -> String {
    format!("<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 400 300\" width=\"400\" height=\"300\">\n  <rect id=\"fub-paper\" fub:role=\"paper\" x=\"0\" y=\"0\" width=\"400\" height=\"300\" fill=\"#ffffff\"/>\n  <g id=\"l1a2b3c4d\" fub:layer=\"Livello 1\">\n    <path id=\"oa1a1a1a1\" d=\"{d}\" fill=\"#ff0000\"/>\n  </g>\n</svg>\n")
}

/// I tracciati rossi del disegno dopo il comando.
fn dopo(d: &str, id: &str, valore: Value) -> Vec<String> {
    let prima = disegno(d);
    let disegni = common::disegni();
    disegni.filtra(fub_disegno::famiglie::Filtro::Tutte);
    let (mut motore, aperto) = Disegno::apri_con(&disegni, &prima).expect("si apre");
    let esito = motore
        .comando(DrawingCommandRequest {
            revision: aperto.revision,
            id: id.into(),
            selection: vec!["oa1a1a1a1".into()],
            value: valore,
            preview: false,
        })
        .unwrap_or_else(|e| panic!("{id} su {d}: {e:?}"));
    assert_eq!(esito.refused, None, "{id} su {d}: {esito:?}");
    let ops: Value = serde_json::from_str(esito.ops.as_deref().expect("scrive")).expect("json");
    let testo = common::applica::applica(&prima, &ops).expect("le operazioni si applicano");
    testo
        .split('<')
        .filter(|t| t.starts_with("path") && t.contains("fill=\"#ff0000\""))
        .filter_map(|t| t.split(" d=\"").nth(1)?.split('"').next().map(String::from))
        .collect()
}

fn contorni(d: &str) -> usize {
    d.matches(['M', 'm']).count()
}

#[test]
fn il_comando_tiene_un_foro_nel_mezzo() {
    il_comando(UN_FORO, 2);
}

#[test]
fn il_comando_tiene_due_fori_che_si_toccano() {
    il_comando(DUE_FORI, 3);
}

fn il_comando(d: &str, attesi: usize) {
    let valore = json!({ "offset": -5, "joins": "miter", "miterLimit": 4 });
    let trovati = dopo(d, "disegno.object.path.offsetPath", valore);
    assert_eq!(trovati.len(), 2, "l'originale e il nuovo: {trovati:?}");
    assert!(
        trovati.iter().all(|t| contorni(t) == attesi),
        "{attesi} contorni: {trovati:?}"
    );
}

#[test]
fn l_effetto_tiene_un_foro_nel_mezzo() {
    l_effetto(UN_FORO, 2);
}

#[test]
fn l_effetto_tiene_due_fori_che_si_toccano() {
    l_effetto(DUE_FORI, 3);
}

fn l_effetto(d: &str, attesi: usize) {
    let valore = json!({ "effect": "path.offsetPath", "params": { "offset": -5 } });
    let trovati = dopo(d, "disegno.effect.apply", valore);
    assert_eq!(trovati.len(), 1, "la figura resta: {trovati:?}");
    assert_eq!(contorni(&trovati[0]), attesi, "{trovati:?}");
}
