//! `formulas.evaluate` prova la formula come la cella la scriverebbe: i nomi
//! italiani e il punto e virgola valgono anche nella prova che l'editor
//! chiede prima di confermare, non solo quando la cella si scrive.

use crate::common;

use common::{command, give, one_sheet, open, value};
use fub_abi::{GridBytesProvider, GridJournal, PluginError};
use gridcraft_core::Value as Valore;
use serde_json::{json, Value};

const BODY: &str = r#"<dimension ref="A1:A2"/><sheetData><row r="1"><c r="A1"><v>2</v></c></row><row r="2"><c r="A2"><v>3</v></c></row></sheetData>"#;

fn prova(formula: &str) -> Result<Value, PluginError> {
    let bytes = one_sheet(BODY);
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let params = json!({ "formula": formula, "cell": "C1" }).to_string();
    let outcome = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("formulas.evaluate", &params, "C1"),
    )?;
    assert!(
        outcome.commit.edit.inserted.is_empty(),
        "provare una formula non scrive"
    );
    Ok(serde_json::from_str(outcome.result.as_deref().unwrap()).unwrap())
}

#[test]
fn i_nomi_italiani_e_il_punto_e_virgola_valgono_nella_prova() {
    for (italiana, canonica, valore) in [
        ("=SOMMA(A1;A2)", "=SUM(A1,A2)", "5"),
        (r#"=SE(A1>0;"sì";"no")"#, r#"=IF(A1>0,"sì","no")"#, "sì"),
    ] {
        let attesa = prova(canonica).unwrap();
        assert!(attesa.to_string().contains(valore), "{attesa}");
        assert_eq!(prova(italiana).unwrap(), attesa, "{italiana}");
    }
}

#[test]
fn una_formula_sbagliata_si_rifiuta_una_funzione_ignota_no() {
    for formula in ["=SOMMA((", "=1+", "=SE(;;;;;;)"] {
        let error = prova(formula).unwrap_err();
        assert!(
            matches!(error, PluginError::BadArgs(_)),
            "{formula}: {error:?}"
        );
    }
    let ignota = prova("=NONESISTE(1)").unwrap().to_string();
    assert!(ignota.contains("#NAME?"), "{ignota}");
}

/// Una formula che il motore non sa calcolare tiene il valore del file quando
/// il comando non la riguarda (una riga inserita sotto), e chi la legge legge
/// quel valore: riscritta, la cartella non ha `#NAME?` al suo posto.
#[test]
fn una_riga_inserita_altrove_non_toglie_i_valori_che_il_motore_non_sa_calcolare() {
    const IGNOTE: &str = r#"<dimension ref="A1:D9"/><sheetData><row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>NONESISTE(A1)</f><v>1234</v></c><c r="C1"><f>B1+1</f><v>1235</v></c><c r="D1"><f>IFERROR(NONESISTE(A1),0)</f><v>77</v></c></row><row r="9"><c r="A9"><v>3</v></c></row></sheetData>"#;
    let bytes = one_sheet(IGNOTE);
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let inserted = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("home.insertRows", "{}", "A5"),
    )
    .unwrap();
    let written = provider
        .bytes_to_write(&session.instance, inserted.commit.revision)
        .unwrap();
    for (at, number) in [("B1", 1234.0), ("C1", 1235.0), ("D1", 77.0), ("A10", 3.0)] {
        assert_eq!(value(&written, 0, at), Valore::Number(number), "{at}");
    }
}
