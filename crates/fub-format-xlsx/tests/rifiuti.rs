//! I rifiuti di «Vai a», Trova e «Vai a formato speciale» escono dal
//! provider come un codice chiuso (`grid.reference.*`, `grid.find.*`,
//! `grid.special.*`), mai con la prosa inglese di GridCraft: la shell traduce
//! il codice. I comandi sono quelli veri della facciata, così un vendor che
//! cambia strada si vede qui.

use crate::common;

use common::{sheet, Package};
use fub_abi::{
    GridBytesProvider, GridBytesSession, GridCommand, GridCommandOutcome, GridCommandRequest,
    GridJournal, PluginError, Revision,
};
use fub_format_xlsx::grid::{XlsxGridProvider, XLSX_GRID_SURFACE};
use serde_json::json;

const NOTE: &str = r#"<dimension ref="A1:B2"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>uno</t></is></c></row><row r="2"><c r="B2"><v>2</v></c></row></sheetData>"#;
const BUDGET: &str = r#"<dimension ref="A1:C4"/><sheetData><row r="2"><c r="B2" t="inlineStr"><is><t>Voce</t></is></c><c r="C2" t="inlineStr"><is><t>Importo</t></is></c></row><row r="3"><c r="B3" t="inlineStr"><is><t>Treni</t></is></c><c r="C3"><v>8</v></c></row></sheetData>"#;
/// Un foglio protetto che non lascia scegliere le celle bloccate (tutte, di
/// solito).
const CHIUSO: &str = r#"<dimension ref="A1"/><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><sheetProtection sheet="1" selectLockedCells="1"/>"#;
const NAMES: &str = r#"<definedNames><definedName name="Totali">Budget!$B$3:$C$3</definedName><definedName name="Tasso">0.07</definedName></definedNames>"#;

fn workbook() -> Vec<u8> {
    Package {
        sheets: vec![
            sheet("Note", NOTE),
            sheet("Budget", BUDGET),
            sheet("Chiuso", CHIUSO),
        ],
        workbook_tail: NAMES,
        ..Package::default()
    }
    .bytes()
}

fn open(bytes: &[u8]) -> (XlsxGridProvider, GridBytesSession) {
    let mut provider = XlsxGridProvider::new();
    let session = provider
        .open(
            XLSX_GRID_SURFACE,
            bytes,
            Revision::of_bytes(bytes),
            &GridJournal::new(),
        )
        .unwrap();
    (provider, session)
}

fn give(
    provider: &mut XlsxGridProvider,
    session: &GridBytesSession,
    id: &str,
    params: serde_json::Value,
) -> Result<GridCommandOutcome, PluginError> {
    provider.command(
        &session.instance,
        GridCommandRequest {
            revision: session.revision.clone(),
            command: GridCommand {
                id: id.into(),
                params: params.to_string(),
                sheet: session.sheets[0].id.clone(),
                selection: "A1".into(),
                active: "A1".into(),
            },
        },
    )
}

/// Il codice del rifiuto, o il motivo per cui non è un codice.
fn code(result: Result<GridCommandOutcome, PluginError>) -> String {
    match result {
        Err(PluginError::BadArgs(text)) => text
            .as_literal()
            .expect("il codice è un testo semplice")
            .to_owned(),
        Err(other) => panic!("non un rifiuto degli argomenti: {other:?}"),
        Ok(_) => panic!("il comando è riuscito"),
    }
}

fn go_to(provider: &mut XlsxGridProvider, session: &GridBytesSession, reference: &str) -> String {
    code(give(
        provider,
        session,
        "edit.goTo",
        json!({ "reference": reference }),
    ))
}

#[test]
fn vai_a_dice_perche_un_riferimento_non_porta_a_una_cella() {
    let (mut provider, session) = open(&workbook());
    // Prima: ciò che porta da qualche parte ci porta.
    for reference in ["Budget!B3", "'Budget'!$B$2:$C$3", "Totali", "C4"] {
        assert!(
            give(
                &mut provider,
                &session,
                "edit.goTo",
                json!({ "reference": reference })
            )
            .is_ok(),
            "{reference}"
        );
    }
    let cases = [
        ("Nessuno!A1", "grid.reference.unknown_sheet"),
        ("'Foglio 9'!B2:C3", "grid.reference.unknown_sheet"),
        ("Inesistente", "grid.reference.unknown_name"),
        ("ABCD1", "grid.reference.unknown_name"),
        ("XFE1", "grid.reference.out_of_bounds"),
        ("A1048577", "grid.reference.out_of_bounds"),
        ("A0", "grid.reference.out_of_bounds"),
        ("Budget!A1:XFE2", "grid.reference.out_of_bounds"),
        ("B2:", "grid.reference.unreadable"),
        ("due parole", "grid.reference.unreadable"),
        ("!A1", "grid.reference.unreadable"),
        ("Budget!", "grid.reference.unreadable"),
        ("Tasso", "grid.reference.not_cells"),
        ("Chiuso!A1", "grid.reference.protected"),
    ];
    for (reference, expected) in cases {
        assert_eq!(
            go_to(&mut provider, &session, reference),
            expected,
            "{reference}"
        );
    }
}

#[test]
fn trova_senza_risultati_e_un_codice_e_non_una_frase() {
    let (mut provider, session) = open(&workbook());
    for all in [false, true] {
        let params = json!({ "what": "zzz", "all": all, "within": "workbook" });
        assert_eq!(
            code(give(&mut provider, &session, "edit.find", params)),
            "grid.find.nothing_found"
        );
    }
    // Ciò che c'è si trova ancora.
    assert!(give(
        &mut provider,
        &session,
        "edit.find",
        json!({ "what": "uno" })
    )
    .is_ok());
}

#[test]
fn vai_a_formato_speciale_senza_celle_e_un_codice() {
    let (mut provider, session) = open(&workbook());
    let params = json!({ "kind": "comments" });
    assert_eq!(
        code(give(&mut provider, &session, "edit.goToSpecial", params)),
        "grid.special.no_cells"
    );
    assert!(give(
        &mut provider,
        &session,
        "edit.goToSpecial",
        json!({ "kind": "constants" })
    )
    .is_ok());
}

#[test]
fn gli_altri_rifiuti_restano_quelli_di_prima() {
    let (mut provider, session) = open(&workbook());
    // Un parametro mancante non è un riferimento sbagliato: niente codice.
    let missing = code(give(&mut provider, &session, "edit.goTo", json!({})));
    assert!(!missing.starts_with("grid."), "{missing}");
    let empty = code(give(
        &mut provider,
        &session,
        "edit.find",
        json!({ "what": "" }),
    ));
    assert!(!empty.starts_with("grid."), "{empty}");
}

#[test]
fn il_nome_di_un_foglio_dice_che_cosa_non_va() {
    // Senza il foglio protetto, che il salvataggio non saprebbe riscrivere.
    let bytes = Package {
        sheets: vec![sheet("Note", NOTE), sheet("Budget", BUDGET)],
        ..Package::default()
    }
    .bytes();
    let (mut provider, session) = open(&bytes);
    for (name, expected) in [
        ("", "grid.sheet.name_blank"),
        (
            "Un nome di foglio troppo lungo per Excel",
            "grid.sheet.name_too_long",
        ),
        ("Entrate/Uscite", "grid.sheet.name_characters"),
        ("'Note", "grid.sheet.name_apostrophe"),
        ("history", "grid.sheet.name_reserved"),
        ("budget", "grid.sheet.name_taken"),
    ] {
        let params = json!({ "sheet": "Note", "name": name });
        assert_eq!(
            code(give(&mut provider, &session, "sheet.rename", params)),
            expected,
            "{name}"
        );
    }
    // Cambiare solo le maiuscole non è un nome già preso.
    let params = json!({ "sheet": "Note", "name": "NOTE" });
    assert!(give(&mut provider, &session, "sheet.rename", params).is_ok());
}
