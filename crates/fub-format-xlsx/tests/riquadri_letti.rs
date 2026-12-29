//! Prove delle letture dei riquadri del foglio nella barra destra
//! (`fub.cellSide` e `fub.bookFacts`): rispondono sulla cartella mostrata,
//! modifiche della modalità a celle comprese, senza toccare giornale o byte.

use crate::common;

use common::{give, open, sheet, Package};
use fub_abi::{
    GridApplyRequest, GridBytesProvider, GridCellKey, GridCellPatch, GridCommand, GridJournal,
    Revision,
};
use fub_format_xlsx::grid::XlsxGridProvider;
use gridcraft_core::CellRef;
use serde_json::Value as Json;

const CONTI: &str = r#"<sheetData><row r="1"><c r="A1"><v>10</v></c><c r="B1"><f>A1*2</f><v>20</v></c></row><row r="2"><c r="A2"><v>30</v></c><c r="B2"><f>SUM(A1:A2)+Altro!A1</f><v>45</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>nota</t></is></c></row></sheetData>"#;
const ALTRO: &str = r#"<sheetData><row r="1"><c r="A1"><v>5</v></c><c r="B1"><f>Conti!A1+1</f><v>11</v></c></row></sheetData>"#;

fn book() -> Vec<u8> {
    Package {
        sheets: vec![sheet("Conti", CONTI), sheet("Altro", ALTRO)],
        ..Default::default()
    }
    .bytes()
}

fn read(
    provider: &mut XlsxGridProvider,
    instance: &str,
    revision: &Revision,
    id: &str,
    selection: &str,
    active: &str,
) -> Json {
    let out = give(
        provider,
        instance,
        revision,
        GridCommand {
            id: id.into(),
            params: "{}".into(),
            sheet: "s1".into(),
            selection: selection.into(),
            active: active.into(),
        },
    )
    .unwrap_or_else(|error| panic!("{id}: {error:?}"));
    let edit = &out.commit.edit;
    assert!(
        edit.from == edit.to && edit.inserted.is_empty(),
        "{id} non scrive nel giornale"
    );
    assert_eq!(out.commit.revision, *revision, "{id} non cambia revisione");
    serde_json::from_str(out.result.as_deref().expect("risultato")).expect("JSON")
}

fn labels(list: &Json) -> Vec<&str> {
    list.as_array()
        .expect("elenco")
        .iter()
        .map(|item| item["label"].as_str().expect("label"))
        .collect()
}

#[test]
fn la_cella_dice_valore_formula_da_dove_legge_e_chi_la_usa() {
    let bytes = book();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let (instance, revision) = (session.instance.clone(), session.revision.clone());

    let a1 = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "A1",
        "A1",
    );
    assert_eq!(a1["kind"], "single");
    assert_eq!(a1["sheetName"], "Conti");
    assert_eq!(a1["cell"], "A1");
    assert_eq!(a1["display"], "10");
    assert_eq!(a1["value"], "number");
    assert_eq!(a1["format"], "general");
    assert!(a1["formula"].is_null());
    assert_eq!(a1["precedentsTotal"], 0);
    // B1 e B2 su questo foglio, B1 sull'altro col nome del foglio davanti.
    assert_eq!(labels(&a1["dependents"]), ["B1", "B2", "Altro!B1"]);
    assert_eq!(a1["dependentsTotal"], 3);
    assert_eq!(a1["dependents"][2]["sheet"], "s2");
    assert_eq!(a1["dependents"][0]["text"], "20");

    let b2 = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "B2",
        "B2",
    );
    assert_eq!(b2["formula"], "=SUM(A1:A2)+Altro!A1");
    assert_eq!(labels(&b2["precedents"]), ["A1:A2", "Altro!A1"]);
    assert_eq!(b2["precedents"][0]["cells"], 2);
    assert!(b2["precedents"][0]["text"].is_null());
    assert_eq!(b2["precedents"][1]["text"], "5");
    assert_eq!(b2["dependentsTotal"], 0);

    let a3 = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "A3",
        "A3",
    );
    assert_eq!(a3["value"], "text");
    let vuota = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "D9",
        "D9",
    );
    assert_eq!(vuota["value"], "empty");
    assert_eq!(vuota["display"], "");

    // Niente modalità a comandi: i byte da scrivere restano quelli del file.
    let unchanged = provider
        .bytes_to_write(&instance, revision.clone())
        .expect("bytes_to_write");
    assert_eq!(unchanged, bytes);
}

#[test]
fn un_intervallo_da_le_misure_e_il_suo_nome() {
    let bytes = book();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let (instance, revision) = (session.instance.clone(), session.revision.clone());

    let range = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "A1:B3",
        "A1",
    );
    assert_eq!(range["kind"], "range");
    assert_eq!(range["label"]["kind"], "range");
    assert_eq!(range["label"]["range"], "A1:B3");
    assert_eq!(range["filled"], 5);
    let stats = &range["stats"];
    assert_eq!(stats["numbers"], 4);
    assert_eq!(stats["sum"], 105.0);
    assert_eq!(stats["min"], 10.0);
    assert_eq!(stats["max"], 45.0);
    assert!(stats["formatted"].is_null());

    let column = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "A:A",
        "A1",
    );
    assert_eq!(column["label"]["kind"], "columns");
    assert_eq!(column["filled"], 3);
    assert_eq!(column["stats"]["sum"], 40.0);

    let text_only = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "A3:A4",
        "A3",
    );
    assert_eq!(text_only["filled"], 1);
    assert!(text_only["stats"].is_null());
}

#[test]
fn le_modifiche_della_modalita_a_celle_contano() {
    let bytes = book();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let instance = session.instance.clone();
    let mut revision = session.revision.clone();
    for (a1, input) in [("A2", "100"), ("C1", "=A1+A2")] {
        let at = CellRef::parse(a1).unwrap();
        revision = provider
            .apply(
                &instance,
                GridApplyRequest {
                    revision,
                    patches: vec![GridCellPatch {
                        cell: GridCellKey {
                            sheet: "s1".into(),
                            row: format!("r{}", at.row),
                            column: format!("c{}", at.col),
                        },
                        before: None,
                        after: input.into(),
                    }],
                },
            )
            .unwrap_or_else(|error| panic!("{a1}: {error:?}"))
            .revision;
    }

    let a2 = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "A2",
        "A2",
    );
    assert_eq!(a2["display"], "100");
    // C1 scritta adesso e B2 dal file leggono A2, riga per riga.
    assert_eq!(labels(&a2["dependents"]), ["C1", "B2"]);

    let c1 = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "C1",
        "C1",
    );
    assert_eq!(c1["formula"], "=A1+A2");
    assert_eq!(labels(&c1["precedents"]), ["A1", "A2"]);

    let range = read(
        &mut provider,
        &instance,
        &revision,
        "fub.cellSide",
        "A1:A2",
        "A1",
    );
    assert_eq!(range["stats"]["sum"], 110.0);

    let facts = read(
        &mut provider,
        &instance,
        &revision,
        "fub.bookFacts",
        "A1",
        "A1",
    );
    assert_eq!(facts["formulas"], 4);
}

#[test]
fn le_proprieta_contano_la_cartella() {
    let bytes = book();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let (instance, revision) = (session.instance.clone(), session.revision.clone());
    let facts = read(
        &mut provider,
        &instance,
        &revision,
        "fub.bookFacts",
        "A1",
        "A1",
    );
    assert_eq!(facts["sheets"], serde_json::json!(["Conti", "Altro"]));
    assert_eq!(facts["activeSheet"], "Conti");
    assert_eq!(facts["usedArea"], "A1:B3");
    assert_eq!(facts["filled"], 7);
    assert_eq!(facts["formulas"], 3);
    assert_eq!(facts["comments"], 0);
    assert_eq!(facts["tables"], 0);
}

#[test]
fn una_selezione_sbagliata_e_rifiutata() {
    let bytes = book();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let out = give(
        &mut provider,
        &session.instance,
        &session.revision,
        GridCommand {
            id: "fub.cellSide".into(),
            params: "{}".into(),
            sheet: "s1".into(),
            selection: "A1:ZZZZZ9".into(),
            active: "A1".into(),
        },
    );
    assert!(out.is_err());
}

#[test]
fn una_colonna_presa_dall_intestazione_e_una_colonna_intera() {
    let bytes = book();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let (rows, columns) = (session.sheets[0].row_count, session.sheets[0].column_count);
    let last = gridcraft_core::col_to_letters(columns - 1);
    for (selection, kind) in [
        (format!("B1:B{rows}"), "columns"),
        (format!("A2:{last}2"), "rows"),
        (format!("A1:{last}{rows}"), "all"),
        (format!("B2:B{rows}"), "range"),
    ] {
        let side = read(
            &mut provider,
            &session.instance,
            &session.revision,
            "fub.cellSide",
            &selection,
            "B2",
        );
        assert_eq!(side["label"]["kind"], kind, "{selection}");
    }
}
