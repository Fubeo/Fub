//! I nomi che portano a un'altra cartella tengono il valore salvato nel file;
//! gli altri si ricalcolano.

use crate::common;
use crate::grid::{apply, find, find_in, key_in, open, patch, sheet_window, stored, window};

use common::{one_sheet, sheet, Package};
use fub_abi::{GridBytesProvider, GridCellPatch, GridJournal, GridValue};
use gridcraft_core::Value;

/// Una cartella collegata a un'altra (`[1]Altro`), con i fogli e i nomi
/// definiti dati.
fn cartella_con_collegamento_esterno(
    sheets: Vec<common::SheetPart<'_>>,
    defined_names: &str,
) -> Vec<u8> {
    let external = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><externalBook r:id="rId1"><sheetNames><sheetName val="Altro"/></sheetNames><sheetDataSet><sheetData sheetId="0"><row r="1"><cell r="A1"><v>7</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>"#;
    let external_rels = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath" Target="altro.xlsx" TargetMode="External"/></Relationships>"#;
    let tail = format!(
        r#"<externalReferences><externalReference r:id="rExt"/></externalReferences><definedNames>{defined_names}</definedNames>"#
    );
    Package {
        sheets,
        workbook_tail: &tail,
        workbook_rels: vec![(
            "rExt",
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink",
            "externalLinks/externalLink1.xml",
        )],
        parts: vec![
            (
                "xl/externalLinks/externalLink1.xml",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml",
                external.to_vec(),
            ),
            (
                "xl/externalLinks/_rels/externalLink1.xml.rels",
                "application/vnd.openxmlformats-package.relationships+xml",
                external_rels.to_vec(),
            ),
        ],
        ..Package::default()
    }
    .bytes()
}

#[test]
fn un_nome_verso_un_altra_cartella_tiene_il_valore_salvato() {
    let body = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>Prezzo*A1</f><v>7</v></c></row></sheetData>"#;
    let bytes = cartella_con_collegamento_esterno(
        vec![sheet("Foglio1", body)],
        r#"<definedName name="Prezzo">'[1]Altro'!$A$1</definedName>"#,
    );
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "2")],
    )
    .unwrap();
    let cells = window(&mut provider, &session, &commit.revision);
    let b1 = find(&cells, "B1");
    assert!(b1.stale);
    assert_eq!(b1.value, GridValue::Number(7.0));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(stored(&saved, 0, "B1").0, Value::Number(7.0));
}

#[test]
fn un_nome_esterno_attraverso_due_nomi_tiene_il_valore_salvato() {
    let body = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>Listino*A1</f><v>7</v></c></row></sheetData>"#;
    let bytes = cartella_con_collegamento_esterno(
        vec![sheet("Foglio1", body)],
        r#"<definedName name="Prezzo">'[1]Altro'!$A$1</definedName><definedName name="Listino">Prezzo*2</definedName>"#,
    );
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "2")],
    )
    .unwrap();
    let cells = window(&mut provider, &session, &commit.revision);
    let b1 = find(&cells, "B1");
    assert!(b1.stale);
    assert_eq!(b1.value, GridValue::Number(7.0));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(stored(&saved, 0, "B1").0, Value::Number(7.0));
}

#[test]
fn un_nome_locale_esterno_usato_da_un_altro_foglio_tiene_il_valore_salvato() {
    let foglio1 = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>"#;
    let foglio2 = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>Foglio1!Prezzo*A1</f><v>7</v></c></row></sheetData>"#;
    let bytes = cartella_con_collegamento_esterno(
        vec![sheet("Foglio1", foglio1), sheet("Foglio2", foglio2)],
        r#"<definedName name="Prezzo" localSheetId="0">'[1]Altro'!$A$1</definedName>"#,
    );
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![GridCellPatch {
            cell: key_in("s2", "A1"),
            before: None,
            after: "2".into(),
        }],
    )
    .unwrap();
    let cells = sheet_window(&mut provider, &session, &commit.revision, "s2");
    let b1 = find_in(&cells, "s2", "B1");
    assert!(b1.stale);
    assert_eq!(b1.value, GridValue::Number(7.0));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(stored(&saved, 1, "B1").0, Value::Number(7.0));
}

#[test]
fn una_definizione_che_non_si_legge_tiene_il_valore_salvato() {
    let body = concat!(
        r#"<sheetData><row r="1"><c r="A1"><v>1</v></c>"#,
        r#"<c r="B1"><f>IFERROR(Prezzo,0)*A1</f><v>7</v></c></row></sheetData>"#,
    );
    let bytes = cartella_con_collegamento_esterno(
        vec![sheet("Foglio1", body)],
        r#"<definedName name="Prezzo">[1]Altro!$A$1</definedName>"#,
    );
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "2")],
    )
    .unwrap();
    let cells = window(&mut provider, &session, &commit.revision);
    let b1 = find(&cells, "B1");
    assert!(b1.stale);
    assert_eq!(b1.value, GridValue::Number(7.0));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(stored(&saved, 0, "B1").0, Value::Number(7.0));
}

#[test]
fn un_nome_della_cartella_si_segue_da_ogni_foglio_che_lo_usa() {
    let foglio1 = concat!(
        r#"<sheetData><row r="1"><c r="A1"><v>1</v></c>"#,
        r#"<c r="C1"><v>3</v></c></row></sheetData>"#,
    );
    // Pila LIFO: `Foglio1!Primo` sta a destra e visita `Doppio` in Foglio1 prima di Foglio2.
    let foglio2 = concat!(
        r#"<sheetData><row r="1"><c r="A1"><v>1</v></c>"#,
        r#"<c r="B1"><f>(Foglio1!Secondo+Foglio1!Primo)*A1</f><v>7</v></c></row></sheetData>"#,
    );
    let names = concat!(
        r#"<definedName name="Doppio">Prezzo*2</definedName>"#,
        r#"<definedName name="Prezzo" localSheetId="0">Foglio1!$C$1</definedName>"#,
        r#"<definedName name="Prezzo" localSheetId="1">'[1]Altro'!$A$1</definedName>"#,
        r#"<definedName name="Primo" localSheetId="0">Doppio+0</definedName>"#,
        r#"<definedName name="Secondo">Doppio+0</definedName>"#,
    );
    let bytes = cartella_con_collegamento_esterno(
        vec![sheet("Foglio1", foglio1), sheet("Foglio2", foglio2)],
        names,
    );
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![GridCellPatch {
            cell: key_in("s2", "A1"),
            before: None,
            after: "2".into(),
        }],
    )
    .unwrap();
    let cells = sheet_window(&mut provider, &session, &commit.revision, "s2");
    let b1 = find_in(&cells, "s2", "B1");
    assert!(b1.stale);
    assert_eq!(b1.value, GridValue::Number(7.0));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(stored(&saved, 1, "B1").0, Value::Number(7.0));
}

#[test]
fn una_tabella_che_non_c_e_tiene_il_valore_salvato() {
    let bytes = one_sheet(
        r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>SUM(Assente[Valore])</f><v>7</v></c></row></sheetData>"#,
    );
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "2")],
    )
    .unwrap();
    let cells = window(&mut provider, &session, &commit.revision);
    let b1 = find(&cells, "B1");
    assert!(b1.stale);
    assert_eq!(b1.value, GridValue::Number(7.0));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(stored(&saved, 0, "B1").0, Value::Number(7.0));
}

#[test]
fn due_nomi_che_si_chiamano_a_vicenda_non_si_fermano_in_un_giro() {
    let body = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>Uno*A1</f><v>7</v></c></row></sheetData>"#;
    let bytes = Package {
        sheets: vec![sheet("Foglio1", body)],
        workbook_tail: r#"<definedNames><definedName name="Uno">Due+1</definedName><definedName name="Due">Uno+1</definedName></definedNames>"#,
        ..Package::default()
    }
    .bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "2")],
    )
    .unwrap();
    let cells = window(&mut provider, &session, &commit.revision);
    let b1 = find(&cells, "B1");
    assert!(!b1.stale);
    assert_eq!(b1.value, GridValue::Error("#CALC!".into()));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(
        stored(&saved, 0, "B1").0,
        Value::Error(gridcraft_core::CellError::Calc)
    );
}

#[test]
fn un_nome_normale_continua_a_ricalcolarsi() {
    let body = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>Aliquota*A1</f><v>3</v></c><c r="C1"><v>3</v></c></row></sheetData>"#;
    let bytes = Package {
        sheets: vec![sheet("Foglio1", body)],
        workbook_tail: r#"<definedNames><definedName name="Aliquota">Foglio1!$C$1</definedName></definedNames>"#,
        ..Package::default()
    }
    .bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "2")],
    )
    .unwrap();
    let cells = window(&mut provider, &session, &commit.revision);
    let b1 = find(&cells, "B1");
    assert!(!b1.stale);
    assert_eq!(b1.value, GridValue::Number(6.0));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(stored(&saved, 0, "B1").0, Value::Number(6.0));
}

#[test]
fn un_nome_lambda_senza_riferimenti_esterni_continua_a_calcolarsi() {
    let body = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>Doppio(A1)</f><v>2</v></c></row></sheetData>"#;
    let bytes = Package {
        sheets: vec![sheet("Foglio1", body)],
        workbook_tail: r#"<definedNames><definedName name="Doppio">LAMBDA(x,x*2)</definedName></definedNames>"#,
        ..Package::default()
    }
    .bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "2")],
    )
    .unwrap();
    let cells = window(&mut provider, &session, &commit.revision);
    let b1 = find(&cells, "B1");
    assert!(!b1.stale);
    assert_eq!(b1.value, GridValue::Number(4.0));
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision.clone())
        .unwrap();
    assert_eq!(stored(&saved, 0, "B1").0, Value::Number(4.0));
}
