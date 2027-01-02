//! Le voci che menu e ricerca mostrano possono partire: quelle che vogliono i
//! valori del loro strumento o pannello lo dicono nella mappa
//! (`catalogo::vuole_valori`), e il client lì non le mostra.

use fub_abi::{DrawingCommandRequest, DrawingRefusal};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

use crate::common;

const BASE: &str = include_str!("famiglie/dinamici/fusione-base.svg");
const INDICE: &str =
    include_str!("../../../apps/client/src/editors/spatial/completo/indice.generated.json");

/// Le voci che il client avvia con un suo strumento o una sua lista, non col comando nudo.
const LE_FA_IL_CLIENT: &[&str] = &["object.objectsOnPath.attach", "path.blob", "view.drawMode"];

/// Come cominciano le frasi del motore che chiedono un'altra selezione, non dei valori.
const VUOLE_UNA_SELEZIONE: &[&str] = &[
    "select ",
    "choose anchors",
    "direct-select",
    "the selection has",
];

/// Una voce avviata come la avvia il menu, sulla selezione data.
enum Risposta {
    Parte,
    Rifiuta,
    Argomenti(String),
}

fn avvia(comando: &str, valore: &Value, selezione: Vec<String>) -> Risposta {
    let disegni = common::disegni();
    disegni.filtra(Filtro::Tutte);
    let (mut disegno, _) = Disegno::apri_con(&disegni, BASE).expect("il disegno di base");
    match disegno.comando(DrawingCommandRequest {
        revision: disegno.revisione(),
        id: comando.to_owned(),
        selection: selezione,
        value: valore.clone(),
        preview: false,
    }) {
        Err(errore) => Risposta::Argomenti(match errore {
            fub_abi::PluginError::BadArgs(frase) => frase.to_string(),
            altro => format!("{altro:?}"),
        }),
        Ok(esito) if esito.refused.is_some() => Risposta::Rifiuta,
        Ok(_) => Risposta::Parte,
    }
}

#[test]
fn le_voci_di_menu_e_ricerca_non_chiedono_valori_che_li_non_si_danno() {
    let indice: Value = serde_json::from_str(INDICE).expect("l'indice generato");
    let ids: Vec<String> = BASE
        .split(" id=\"")
        .skip(1)
        .filter_map(|s| s.split('"').next())
        .filter(|id| *id != "fub-paper")
        .map(str::to_owned)
        .collect();
    let mut da_segnare = Vec::new();
    let mut segnate_per_errore = Vec::new();
    for voce in indice["voci"].as_array().expect("le voci") {
        let id = voce["id"].as_str().expect("l'id");
        let Some(comando) = voce["chiamata"]["comando"].as_str() else {
            continue;
        };
        if voce["finestra"] == json!(true)
            || voce["posto"] == json!("interno")
            || LE_FA_IL_CLIENT.contains(&id)
        {
            continue;
        }
        let valore = match &voce["chiamata"]["valore"] {
            Value::Null => json!({}),
            valore => valore.clone(),
        };
        let risposte = [Vec::new(), ids[..1].to_vec(), ids.clone()]
            .map(|selezione| avvia(comando, &valore, selezione));
        let parte = risposte.iter().any(|r| matches!(r, Risposta::Parte));
        let chiede = risposte.iter().find_map(|r| match r {
            Risposta::Argomenti(frase)
                if !VUOLE_UNA_SELEZIONE.iter().any(|p| frase.starts_with(p)) =>
            {
                Some(frase)
            }
            _ => None,
        });
        let segnata = voce["valori"] == json!(true);
        if segnata && parte {
            segnate_per_errore.push(id.to_owned());
        } else if !segnata && !parte {
            if let Some(frase) = chiede {
                da_segnare.push(format!("{id}: {frase}"));
            }
        }
    }
    assert!(
        da_segnare.is_empty(),
        "voci che dal menu si rifiutano sempre: «vuole i suoi valori» nella nota di mappa.tsv, o una finestra\n{}",
        da_segnare.join("\n")
    );
    assert!(
        segnate_per_errore.is_empty(),
        "voci segnate «vuole i suoi valori» che partono da sole\n{}",
        segnate_per_errore.join("\n")
    );
}

/// Cerca `parole` da capo in `svg`, col testo `scelto`.
fn trova(svg: &str, parole: &str, scelto: &str) -> (Option<DrawingRefusal>, Vec<String>) {
    let disegni = common::disegni();
    disegni.filtra(Filtro::Tutte);
    let (mut disegno, _) = Disegno::apri_con(&disegni, svg).expect("il disegno coi testi");
    let esito = disegno
        .comando(DrawingCommandRequest {
            revision: disegno.revisione(),
            id: "disegno.edit.findNext".to_owned(),
            selection: vec![scelto.to_owned()],
            value: json!({ "find": parole }),
            preview: false,
        })
        .expect("la ricerca");
    (esito.refused, esito.selection)
}

#[test]
fn trova_successivo_sceglie_il_testo_e_senza_un_altro_non_fa_niente() {
    let svg = include_str!("famiglie/testo/base.svg");
    let trovato = (None, vec!["ot2t2t2t2".to_owned()]);
    assert_eq!(trova(svg, "riga", "ot1t1t1t1"), trovato);
    let vuoto = Some(DrawingRefusal::Empty);
    assert_eq!(trova(svg, "banana", "ot1t1t1t1").0, vuoto);
    assert_eq!(trova(svg, "Pioggia", "ot1t1t1t1").0, vuoto);
}

#[test]
fn trova_successivo_vale_in_sola_lettura_e_da_un_testo_bloccato() {
    let base = include_str!("famiglie/testo/base.svg");
    let trovato = (None, vec!["ot2t2t2t2".to_owned()]);
    let sola_lettura = base.replacen(" fub:version=\"1\"", "", 1);
    assert_eq!(trova(&sola_lettura, "riga", "ot1t1t1t1"), trovato);
    let bloccato = base.replace(
        "<text id=\"ot1t1t1t1\"",
        "<text id=\"ot1t1t1t1\" fub:locked=\"true\"",
    );
    assert_eq!(trova(&bloccato, "riga", "ot1t1t1t1"), trovato);
}
