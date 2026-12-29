//! `formulas.evaluate` prova la formula come la cella la scriverebbe: i nomi
//! italiani e il punto e virgola valgono anche nella prova che l'editor
//! chiede prima di confermare, non solo quando la cella si scrive.

use crate::common;

use common::{command, give, one_sheet, open, value, Package, SheetPart};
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

/// Col calcolo manuale una riga inserita non ricalcola: restano i valori che si
/// vedevano, finché non si chiede «Calcola ora».
#[test]
fn col_calcolo_manuale_una_riga_inserita_tiene_i_valori() {
    const MANUALE: &str = r#"<dimension ref="A1:B9"/><sheetData><row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>A1*10</f><v>20</v></c></row><row r="9"><c r="A9"><v>3</v></c></row></sheetData>"#;
    let bytes = one_sheet(MANUALE);
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let mut revision = session.revision.clone();
    let mut valori = Vec::new();
    for (id, params, at) in [
        ("formulas.calculationOptions", r#"{"mode":"manual"}"#, "A1"),
        (
            "range.setValues",
            r#"{"range":"A1","values":[["7"]]}"#,
            "A1",
        ),
        ("home.insertRows", "{}", "A5"),
        ("formulas.calculateNow", "{}", "A1"),
    ] {
        let outcome = give(
            &mut provider,
            &session.instance,
            &revision,
            command(id, params, at),
        )
        .unwrap_or_else(|error| panic!("{id}: {error:?}"));
        revision = outcome.commit.revision;
        let written = provider
            .bytes_to_write(&session.instance, revision.clone())
            .unwrap();
        valori.push(value(&written, 0, "B1"));
    }
    assert_eq!(
        valori,
        [20.0, 20.0, 20.0, 70.0].map(Valore::Number),
        "opzione, valore, riga inserita, «Calcola ora»"
    );
}

/// I metadati con cui Excel dichiara dinamica la formula di una cella (`cm`).
const METADATI: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>"#;

/// Una matrice che il motore non sa calcolare tiene anche i valori che versa,
/// e una riga inserita sopra li sposta con la sua formula: chi li legge, per
/// intervallo o con `#`, dà lo stesso risultato. Vale per quella dinamica
/// (`cm`) e per quella di una volta.
#[test]
fn una_matrice_che_il_motore_non_sa_calcolare_tiene_cio_che_versa() {
    for cm in [r#" cm="1""#, ""] {
        let righe = format!(
            r#"<dimension ref="A1:C9"/><sheetData><row r="2"><c r="B2"{cm}><f t="array" ref="B2:B4">NONESISTE(A1)</f><v>10</v></c><c r="C2"><f>SUM(B2:B4)</f><v>60</v></c></row><row r="3"><c r="B3"><v>20</v></c></row><row r="4"><c r="B4"><v>30</v></c></row><row r="9"><c r="A9"><v>3</v></c></row></sheetData>"#
        );
        let bytes = Package {
            sheets: vec![SheetPart {
                name: "Foglio1",
                body: &righe,
                hidden: false,
            }],
            parts: vec![(
                "xl/metadata.xml",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml",
                METADATI.as_bytes().to_vec(),
            )],
            workbook_rels: vec![(
                "rMetadati",
                "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata",
                "metadata.xml",
            )],
            ..Package::default()
        }
        .bytes();
        for (dove, prima) in [("A6", 2), ("A1", 3)] {
            let (mut provider, session) = open(&bytes, &GridJournal::new());
            let inserted = give(
                &mut provider,
                &session.instance,
                &session.revision,
                command("home.insertRows", "{}", dove),
            )
            .unwrap();
            let written = provider
                .bytes_to_write(&session.instance, inserted.commit.revision)
                .unwrap();
            for (at, number) in [
                (format!("B{prima}"), 10.0),
                (format!("B{}", prima + 1), 20.0),
                (format!("B{}", prima + 2), 30.0),
                (format!("C{prima}"), 60.0),
                ("A10".into(), 3.0),
            ] {
                assert_eq!(
                    value(&written, 0, &at),
                    Valore::Number(number),
                    "{at}, inserita in {dove}, cm «{cm}»"
                );
            }
        }
    }
}
