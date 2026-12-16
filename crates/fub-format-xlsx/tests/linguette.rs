//! Prove del comando composto di sola lettura `fub.sheetTabs` e del giro
//! completo di `sheet.tabColor` (Piano 7 T40).

use crate::common;

use common::{command, give, open, part, sheet, Package};
use fub_abi::{GridBytesProvider, GridJournal, Revision};
use fub_format_xlsx::grid::XlsxGridProvider;
use serde_json::Value as Json;

fn read_tabs(
    provider: &mut XlsxGridProvider,
    instance: &str,
    rev: &Revision,
) -> Vec<(String, Option<String>)> {
    let out = give(
        provider,
        instance,
        rev,
        command("fub.sheetTabs", "{}", "A1"),
    )
    .expect("fub.sheetTabs");
    let parsed: Json =
        serde_json::from_str(out.result.as_deref().expect("result json")).expect("valid json");
    parsed["sheets"]
        .as_array()
        .expect("sheets array")
        .iter()
        .map(|s| {
            (
                s["id"].as_str().expect("id").to_string(),
                s["color"].as_str().map(str::to_string),
            )
        })
        .collect()
}

#[test]
fn sheet_tabs_legge_i_colori_senza_entrare_in_modalita_comandi() {
    let custom = r#"<item xmlns="urn:fub:test">linguette</item>"#;
    let pkg = Package {
        sheets: vec![
            sheet(
                "Rosso",
                r#"<sheetPr><tabColor rgb="FFFF0000"/></sheetPr><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>"#,
            ),
            sheet(
                "Neutro",
                r#"<sheetData><row r="1"><c r="A1"><v>2</v></c></row></sheetData>"#,
            ),
        ],
        parts: vec![(
            "customXml/item1.xml",
            "application/xml",
            custom.as_bytes().to_vec(),
        )],
        workbook_rels: vec![(
            "rCust1",
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml",
            "../customXml/item1.xml",
        )],
        ..Default::default()
    };
    let bytes = pkg.bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::default());

    let tabs = read_tabs(&mut provider, &session.instance, &session.revision);
    assert_eq!(
        tabs,
        vec![
            ("s1".to_string(), Some("#FF0000".to_string())),
            ("s2".to_string(), None),
        ]
    );

    // `fub.sheetTabs` non porta la sessione nella modalità a comandi né tocca i byte.
    let unchanged = provider
        .bytes_to_write(&session.instance, session.revision.clone())
        .expect("bytes_to_write");
    assert_eq!(unchanged, bytes);

    // Giro completo: imposta colore #00B050 sul foglio attivo (s1), salva, riapri.
    let out = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("sheet.tabColor", r##"{"color":"#00B050"}"##, "A1"),
    )
    .expect("sheet.tabColor");
    let saved = provider
        .bytes_to_write(&session.instance, out.commit.revision)
        .expect("bytes_to_write after tabColor");
    assert_eq!(part(&saved, "customXml/item1.xml"), custom);
    let sheet1_xml = part(&saved, "xl/worksheets/sheet1.xml");
    assert!(
        sheet1_xml.contains("tabColor") && sheet1_xml.contains("00B050"),
        "atteso tabColor #00B050 in sheet1.xml: {sheet1_xml}"
    );

    let (mut reopened, session2) = open(&saved, &GridJournal::default());
    assert_eq!(
        read_tabs(&mut reopened, &session2.instance, &session2.revision),
        vec![
            ("s1".to_string(), Some("#00B050".to_string())),
            ("s2".to_string(), None),
        ]
    );

    // Rimuove il colore con "none", salva e riapre senza tabColor.
    let out_clear = give(
        &mut reopened,
        &session2.instance,
        &session2.revision,
        command("sheet.tabColor", r#"{"color":"none"}"#, "A1"),
    )
    .expect("sheet.tabColor none");
    let cleared = reopened
        .bytes_to_write(&session2.instance, out_clear.commit.revision)
        .expect("bytes_to_write after clear");
    assert_eq!(part(&cleared, "customXml/item1.xml"), custom);
    let sheet1_cleared = part(&cleared, "xl/worksheets/sheet1.xml");
    assert!(
        !sheet1_cleared.contains("tabColor"),
        "tabColor dovrebbe essere rimosso: {sheet1_cleared}"
    );

    let (mut reopened2, session3) = open(&cleared, &GridJournal::default());
    assert_eq!(
        read_tabs(&mut reopened2, &session3.instance, &session3.revision),
        vec![("s1".to_string(), None), ("s2".to_string(), None),]
    );
}
