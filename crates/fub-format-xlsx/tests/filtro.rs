//! Prove del comando composto di sola lettura `fub.filterState` e del giro
//! completo di `data.filter` / `data.filterBy` (Piano 7 T48).

use crate::common;

use common::{command, give, key, open, part, sheet, Package};
use fub_abi::{GridApplyRequest, GridBytesProvider, GridCellPatch, GridJournal, Revision};
use fub_format_xlsx::grid::XlsxGridProvider;
use serde_json::{json, Value as Json};

fn read_filter(
    provider: &mut XlsxGridProvider,
    instance: &str,
    rev: &Revision,
    column: Option<&str>,
) -> Json {
    let params = match column {
        Some(col) => json!({ "column": col }).to_string(),
        None => "{}".to_string(),
    };
    let out = give(
        provider,
        instance,
        rev,
        command("fub.filterState", &params, "A1"),
    )
    .expect("fub.filterState");
    serde_json::from_str(out.result.as_deref().expect("result json")).expect("valid json")
}

#[test]
fn filter_state_senza_filtro_da_range_null() {
    let pkg = Package {
        sheets: vec![sheet(
            "Dati",
            r#"<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Nome</t></is></c></row></sheetData>"#,
        )],
        ..Default::default()
    };
    let bytes = pkg.bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::default());

    let state = read_filter(&mut provider, &session.instance, &session.revision, None);
    assert_eq!(state["range"], Json::Null);
    assert_eq!(state["active"], json!([]));
    assert_eq!(state["rows"], Json::Null);

    let unchanged = provider
        .bytes_to_write(&session.instance, session.revision.clone())
        .expect("bytes_to_write");
    assert_eq!(unchanged, bytes);
}

#[test]
fn filter_state_legge_conteggi_numeric_e_fa_giro_completo() {
    let custom = r#"<item xmlns="urn:fub:test">filtro</item>"#;
    let body = concat!(
        r#"<sheetData>"#,
        r#"<row r="1"><c r="A1" t="inlineStr"><is><t>Voce</t></is></c><c r="B1" t="inlineStr"><is><t>Citta</t></is></c><c r="C1" t="inlineStr"><is><t>Importo</t></is></c></row>"#,
        r#"<row r="2"><c r="A2" t="inlineStr"><is><t>a</t></is></c><c r="B2" t="inlineStr"><is><t>Roma</t></is></c><c r="C2"><v>10</v></c></row>"#,
        r#"<row r="3"><c r="A3" t="inlineStr"><is><t>b</t></is></c><c r="B3" t="inlineStr"><is><t>Milano</t></is></c><c r="C3"><v>20</v></c></row>"#,
        r#"<row r="4"><c r="A4" t="inlineStr"><is><t>c</t></is></c><c r="B4" t="inlineStr"><is><t>Roma</t></is></c><c r="C4"><v>30</v></c></row>"#,
        r#"<row r="5"><c r="A5" t="inlineStr"><is><t>d</t></is></c><c r="C5"><v>40</v></c></row>"#,
        r#"<row r="6"><c r="A6" t="inlineStr"><is><t>e</t></is></c><c r="B6" t="inlineStr"><is><t>Torino</t></is></c><c r="C6"><v>50</v></c></row>"#,
        r#"<row r="7"><c r="A7" t="inlineStr"><is><t>f</t></is></c><c r="B7" t="inlineStr"><is><t>Milano</t></is></c><c r="C7"><v>60</v></c></row>"#,
        r#"<row r="8"><c r="A8" t="inlineStr"><is><t>g</t></is></c><c r="B8" t="inlineStr"><is><t>Roma</t></is></c><c r="C8"><v>70</v></c></row>"#,
        r#"<row r="9"><c r="A9" t="inlineStr"><is><t>h</t></is></c><c r="B9" t="inlineStr"><is><t>Torino</t></is></c><c r="C9"><v>80</v></c></row>"#,
        r#"<row r="10"><c r="A10" t="inlineStr"><is><t>i</t></is></c><c r="B10" t="inlineStr"><is><t>Milano</t></is></c><c r="C10"><v>90</v></c></row>"#,
        r#"</sheetData>"#,
        r#"<autoFilter ref="A1:C10"/>"#,
    );
    let pkg = Package {
        sheets: vec![sheet("Dati", body)],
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

    // Senza colonna: rettangolo, nessuna attiva, 9 di 9.
    let base = read_filter(&mut provider, &session.instance, &session.revision, None);
    assert_eq!(base["range"], "A1:C10");
    assert_eq!(base["active"], json!([]));
    assert_eq!(base["rows"], json!({ "shown": 9, "total": 9 }));

    // Colonna B: testi ripetuti + una cella vuota, numeric = false.
    let col_b = read_filter(
        &mut provider,
        &session.instance,
        &session.revision,
        Some("B"),
    );
    assert_eq!(col_b["column"]["header"], "Citta");
    assert_eq!(col_b["column"]["numeric"], false);
    assert_eq!(
        col_b["column"]["blanks"],
        json!({ "shown": true, "count": 1 })
    );
    let vals_b = col_b["column"]["values"].as_array().expect("values array");
    assert_eq!(vals_b.len(), 3);
    assert!(vals_b.contains(&json!({ "text": "Roma", "shown": true, "count": 3 })));
    assert!(vals_b.contains(&json!({ "text": "Milano", "shown": true, "count": 3 })));
    assert!(vals_b.contains(&json!({ "text": "Torino", "shown": true, "count": 2 })));

    // Colonna C: solo numeri -> numeric = true, nessun blanks.
    let col_c = read_filter(
        &mut provider,
        &session.instance,
        &session.revision,
        Some("C"),
    );
    assert_eq!(col_c["column"]["header"], "Importo");
    assert_eq!(col_c["column"]["numeric"], true);
    assert!(col_c["column"].get("blanks").is_none());

    // Le letture non toccano i byte del pacchetto né il giornale.
    let unchanged = provider
        .bytes_to_write(&session.instance, session.revision.clone())
        .expect("bytes_to_write before command");
    assert_eq!(unchanged, bytes);

    // Applica filtro su colonna B: solo Roma (3 righe visibili su 9).
    let out_apply = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command(
            "data.filterBy",
            r#"{"column":"B","values":["Roma"],"blanks":false}"#,
            "B1",
        ),
    )
    .expect("data.filterBy apply");
    let saved_apply = provider
        .bytes_to_write(&session.instance, out_apply.commit.revision)
        .expect("bytes_to_write after apply");
    assert_eq!(part(&saved_apply, "customXml/item1.xml"), custom);
    let xml_apply = part(&saved_apply, "xl/worksheets/sheet1.xml");
    assert!(
        xml_apply.contains("autoFilter") && xml_apply.contains("filterColumn"),
        "atteso autoFilter + filterColumn in sheet1.xml: {xml_apply}"
    );

    let (mut reopened, s2) = open(&saved_apply, &GridJournal::default());
    let state2 = read_filter(&mut reopened, &s2.instance, &s2.revision, Some("B"));
    assert_eq!(state2["active"], json!(["B"]));
    assert_eq!(state2["rows"], json!({ "shown": 3, "total": 9 }));
    assert_eq!(
        state2["column"]["blanks"],
        json!({ "shown": false, "count": 1 })
    );
    let vals2 = state2["column"]["values"].as_array().expect("values2");
    assert!(vals2.contains(&json!({ "text": "Roma", "shown": true, "count": 3 })));
    assert!(vals2.contains(&json!({ "text": "Milano", "shown": false, "count": 3 })));

    // Cancella il criterio della colonna B -> tutte e 9 le righe visibili.
    let out_clear = give(
        &mut reopened,
        &s2.instance,
        &s2.revision,
        command("data.filterBy", r#"{"column":"B","clear":true}"#, "B1"),
    )
    .expect("data.filterBy clear");
    let saved_clear = reopened
        .bytes_to_write(&s2.instance, out_clear.commit.revision)
        .expect("bytes_to_write after clear");
    assert_eq!(part(&saved_clear, "customXml/item1.xml"), custom);

    let (mut reopened2, s3) = open(&saved_clear, &GridJournal::default());
    let state3 = read_filter(&mut reopened2, &s3.instance, &s3.revision, None);
    assert_eq!(state3["active"], json!([]));
    assert_eq!(state3["rows"], json!({ "shown": 9, "total": 9 }));

    // Spegne completamente il filtro automatico con data.filter.
    let out_off = give(
        &mut reopened2,
        &s3.instance,
        &s3.revision,
        command("data.filter", "{}", "A1"),
    )
    .expect("data.filter off");
    let saved_off = reopened2
        .bytes_to_write(&s3.instance, out_off.commit.revision)
        .expect("bytes_to_write after filter off");
    assert_eq!(part(&saved_off, "customXml/item1.xml"), custom);
    let xml_off = part(&saved_off, "xl/worksheets/sheet1.xml");
    assert!(
        !xml_off.contains("autoFilter"),
        "autoFilter dovrebbe essere rimosso: {xml_off}"
    );

    let (mut reopened3, s4) = open(&saved_off, &GridJournal::default());
    let state4 = read_filter(&mut reopened3, &s4.instance, &s4.revision, None);
    assert_eq!(state4["range"], Json::Null);
}

/// Una colonna filtrata con un criterio che non è un elenco di valori: la
/// finestrella spunta solo i valori che il criterio fa passare, anche quando un
/// altro filtro nasconde le loro righe. Prima li dava tutti per scelti, e
/// toglierne uno rimetteva in vista quelli che il criterio nascondeva.
#[test]
fn filter_state_dice_i_valori_che_passano_un_criterio() {
    let body = concat!(
        r#"<sheetData>"#,
        r#"<row r="1"><c r="A1" t="inlineStr"><is><t>Voce</t></is></c><c r="B1" t="inlineStr"><is><t>Importo</t></is></c></row>"#,
        r#"<row r="2"><c r="A2" t="inlineStr"><is><t>a</t></is></c><c r="B2"><v>10</v></c></row>"#,
        r#"<row r="3"><c r="A3" t="inlineStr"><is><t>b</t></is></c><c r="B3"><v>20</v></c></row>"#,
        r#"<row r="4"><c r="A4" t="inlineStr"><is><t>a</t></is></c><c r="B4"><v>30</v></c></row>"#,
        r#"<row r="5"><c r="A5" t="inlineStr"><is><t>a</t></is></c></row>"#,
        r#"</sheetData><autoFilter ref="A1:B5"/>"#,
    );
    let bytes = Package {
        sheets: vec![sheet("Dati", body)],
        ..Default::default()
    }
    .bytes();
    let shown = |state: &Json| -> Vec<(String, bool)> {
        state["column"]["values"]
            .as_array()
            .expect("values")
            .iter()
            .map(|value| {
                (
                    value["text"].as_str().expect("text").to_string(),
                    value["shown"].as_bool().expect("shown"),
                )
            })
            .collect()
    };
    for (criterion, expected) in [
        (
            r#""custom":{"op":">","value":"15"}"#,
            [("10", false), ("20", true), ("30", true)],
        ),
        (
            r#""top":{"count":1}"#,
            [("10", false), ("20", false), ("30", true)],
        ),
    ] {
        let (mut provider, session) = open(&bytes, &GridJournal::default());
        let filtered = give(
            &mut provider,
            &session.instance,
            &session.revision,
            command(
                "data.filterBy",
                r#"{"column":"A","values":["a"],"blanks":false}"#,
                "A1",
            ),
        )
        .expect("filtro della prima colonna");
        let params = format!(r#"{{"column":"B",{criterion}}}"#);
        let filtered = give(
            &mut provider,
            &session.instance,
            &filtered.commit.revision,
            command("data.filterBy", &params, "B1"),
        )
        .expect("criterio della seconda");
        let revision = filtered.commit.revision;
        let state = read_filter(&mut provider, &session.instance, &revision, Some("B"));
        assert_eq!(
            shown(&state),
            expected.map(|(text, on)| (text.to_string(), on)),
            "{criterion}"
        );
        assert_eq!(
            state["column"]["blanks"],
            json!({ "shown": false, "count": 1 }),
            "{criterion}"
        );
        let other = read_filter(&mut provider, &session.instance, &revision, Some("A"));
        assert_eq!(
            shown(&other),
            [("a".to_string(), true), ("b".to_string(), false)]
        );
    }
}

/// Un solo filtro sulla colonna B, letto con il suo stato.
fn colonna_filtrata(body: &str, criterion: &str) -> Json {
    let bytes = Package {
        sheets: vec![sheet("Dati", body)],
        ..Default::default()
    }
    .bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let filtered = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command(
            "data.filterBy",
            &format!(r#"{{"column":"B",{criterion}}}"#),
            "B1",
        ),
    )
    .expect("criterio");
    let revision = filtered.commit.revision;
    read_filter(&mut provider, &session.instance, &revision, Some("B"))["column"].clone()
}

/// Con le formule in vista il criterio guarda il loro testo, e l'elenco dei
/// valori deve dire lo stesso.
#[test]
fn filter_state_con_le_formule_in_vista_guarda_il_loro_testo() {
    let column = colonna_filtrata(
        concat!(
            r#"<sheetViews><sheetView showFormulas="1" workbookViewId="0"/></sheetViews>"#,
            r#"<sheetData>"#,
            r#"<row r="1"><c r="B1" t="inlineStr"><is><t>Importo</t></is></c></row>"#,
            r#"<row r="2"><c r="B2"><f>10+5</f><v>15</v></c></row>"#,
            r#"<row r="3"><c r="B3"><f>20+5</f><v>25</v></c></row>"#,
            r#"</sheetData><autoFilter ref="B1:B3"/>"#,
        ),
        r#""custom":{"op":"contains","value":"10"}"#,
    );
    assert_eq!(
        column["values"],
        json!([
            { "text": "=10+5", "shown": true, "count": 1 },
            { "text": "=20+5", "shown": false, "count": 1 },
        ])
    );
}

/// Un testo «(Blanks)» è un valore come gli altri, anche accanto a una vuota.
#[test]
fn filter_state_non_confonde_le_vuote_con_un_testo() {
    let column = colonna_filtrata(
        concat!(
            r#"<sheetData>"#,
            r#"<row r="1"><c r="B1" t="inlineStr"><is><t>Voce</t></is></c></row>"#,
            r#"<row r="2"><c r="B2" t="inlineStr"><is><t>(Blanks)</t></is></c></row>"#,
            r#"<row r="3"><c r="B3" t="inlineStr"><is><t>altro</t></is></c></row>"#,
            r#"<row r="4"/>"#,
            r#"</sheetData><autoFilter ref="B1:B4"/>"#,
        ),
        r#""custom":{"op":"beginsWith","value":"("}"#,
    );
    assert_eq!(
        column["values"],
        json!([
            { "text": "(Blanks)", "shown": true, "count": 1 },
            { "text": "altro", "shown": false, "count": 1 },
        ])
    );
    assert_eq!(column["blanks"], json!({ "shown": false, "count": 1 }));
}

/// Due fogli col filtro: il file è salvato sul primo.
fn due_filtri() -> Vec<u8> {
    let conti = concat!(
        r#"<sheetData>"#,
        r#"<row r="1"><c r="A1" t="inlineStr"><is><t>Voce</t></is></c><c r="B1" t="inlineStr"><is><t>Doppio</t></is></c></row>"#,
        r#"<row r="2"><c r="A2"><v>1</v></c><c r="B2"><f>A2*2</f><v>2</v></c></row>"#,
        r#"<row r="3"><c r="A3"><v>5</v></c><c r="B3"><f>A3*2</f><v>10</v></c></row>"#,
        r#"</sheetData><autoFilter ref="A1:B3"/>"#,
    );
    let spese = concat!(
        r#"<sheetData>"#,
        r#"<row r="2"><c r="C2" t="inlineStr"><is><t>Città</t></is></c></row>"#,
        r#"<row r="3"><c r="C3" t="inlineStr"><is><t>Roma</t></is></c></row>"#,
        r#"</sheetData><autoFilter ref="C2:C3"/>"#,
    );
    Package {
        sheets: vec![sheet("Conti", conti), sheet("Spese", spese)],
        ..Default::default()
    }
    .bytes()
}

#[test]
fn filter_state_legge_il_foglio_del_comando_non_quello_salvato() {
    let bytes = due_filtri();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let mut asked = command("fub.filterState", r#"{"column":"C"}"#, "C2");
    asked.sheet = session.sheets[1].id.clone();
    let out = give(&mut provider, &session.instance, &session.revision, asked).expect("s2");
    let state: Json = serde_json::from_str(out.result.as_deref().unwrap()).unwrap();
    assert_eq!(state["range"], "C2:C3");
    assert_eq!(state["column"]["header"], "Città");
    assert_eq!(state["column"]["values"][0]["text"], "Roma");
}

#[test]
fn filter_state_conta_cio_che_si_e_appena_scritto() {
    let bytes = due_filtri();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let revision = provider
        .apply(
            &session.instance,
            GridApplyRequest {
                revision: session.revision.clone(),
                patches: vec![GridCellPatch {
                    cell: key("s1", "A2"),
                    before: None,
                    after: "7".into(),
                }],
            },
        )
        .expect("A2")
        .revision;
    let texts = |state: &Json| -> Vec<String> {
        state["column"]["values"]
            .as_array()
            .unwrap()
            .iter()
            .map(|value| value["text"].as_str().unwrap().to_owned())
            .collect()
    };
    let written = read_filter(&mut provider, &session.instance, &revision, Some("A"));
    assert_eq!(texts(&written), ["5", "7"]);
    // La formula che la legge è ricalcolata anche qui.
    let computed = read_filter(&mut provider, &session.instance, &revision, Some("B"));
    assert_eq!(texts(&computed), ["10", "14"]);
}

#[test]
fn filter_state_con_un_filtro_per_data_spunta_i_giorni_che_passano() {
    let date = |filtro: &str| {
        let body = format!(
            r#"<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="2" hidden="1"><c r="A2"><v>45397</v></c></row><row r="3"><c r="A3"><v>45427</v></c></row></sheetData><autoFilter ref="A1:A3"><filterColumn colId="0">{filtro}</filterColumn></autoFilter>"#
        );
        let pkg = Package {
            sheets: vec![sheet("Dati", &body)],
            ..Default::default()
        };
        let (mut provider, session) = open(&pkg.bytes(), &GridJournal::default());
        let state = read_filter(
            &mut provider,
            &session.instance,
            &session.revision,
            Some("A"),
        );
        let values = state["column"]["values"]
            .as_array()
            .expect("values")
            .clone();
        values
            .iter()
            .map(|it| {
                (
                    it["text"].as_str().unwrap().to_string(),
                    it["shown"].as_bool().unwrap(),
                )
            })
            .collect::<Vec<_>>()
    };
    // 45397 è il 15 aprile 2024, 45427 il 15 maggio.
    let attesi = vec![("45397".to_string(), false), ("45427".to_string(), true)];
    let mese =
        r#"<filters><dateGroupItem year="2024" month="5" dateTimeGrouping="month"/></filters>"#;
    assert_eq!(date(mese), attesi);
    assert_eq!(date(r#"<dynamicFilter type="M5"/>"#), attesi);
}
