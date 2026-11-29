use super::*;
use crate::connectors::NotionApiImport;
use fub_abi::model::DocId;
use fub_abi::net::HttpResponse;
use fub_abi::traits::VaultRead;
use fub_abi::transfer::{ImportProvider, ImportRequest, ImportSource, NoteLevel};
use fub_sdk::testing::MemoryHost;
use serde_json::json;

fn lines(props: Value, dates: &mut DatabaseDates) -> String {
    front_matter_lines(props.as_object().expect("properties"), dates)
}

fn date(start: &str, end: Option<&str>, zone: Option<&str>) -> Value {
    json!({"type": "date", "date": {"start": start, "end": end, "time_zone": zone}})
}

#[test]
fn a_date_with_an_end_gives_two_properties() {
    let mut dates = DatabaseDates::default();
    let front = lines(
        json!({
            "Periodo": date("2026-11-02", Some("2026-11-13"), None),
            "Scadenza": date("2026-11-30T09:00:00.000+01:00", None, None),
        }),
        &mut dates,
    );
    assert_eq!(
        front,
        "Periodo: 2026-11-02\nPeriodo fine: 2026-11-13\nScadenza: 2026-11-30T09:00+01:00\n"
    );
    assert_eq!(
        dates.info("Sprint"),
        ["Notion database `Sprint`: property `Periodo` has date ranges: the start stays in `Periodo`, the end goes in `Periodo fine`"]
    );
    assert!(dates.warnings("Sprint").is_empty());
}

#[test]
fn the_zone_becomes_the_offset_and_a_taken_name_moves_the_end() {
    let mut dates = DatabaseDates::default();
    let front = lines(
        json!({
            "Riunione": date(
                "2026-10-02T15:30:00.000",
                Some("2026-10-02T17:00:00.000"),
                Some("Europe/Rome"),
            ),
            "Riunione fine": {"type": "rich_text", "rich_text": [{"plain_text": "x"}]},
        }),
        &mut dates,
    );
    assert_eq!(
        front,
        "Riunione: 2026-10-02T15:30+02:00\nRiunione fine 2: 2026-10-02T17:00+02:00\nRiunione fine: x\n"
    );
    assert!(dates.info("D")[0].ends_with("the end goes in `Riunione fine 2`"));
}

#[test]
fn formulas_rollups_and_the_page_times_become_dates() {
    let mut dates = DatabaseDates::default();
    let front = lines(
        json!({
            "Calcolata": {"type": "formula", "formula": {"type": "date",
                "date": {"start": "2026-10-02", "end": "2026-10-04", "time_zone": null}}},
            "Creata": {"type": "created_time", "created_time": "2026-11-28T08:15:00.000Z"},
            "Modificata": {"type": "last_edited_time",
                "last_edited_time": "2026-11-29T10:00:00.000Z"},
            "Prima": {"type": "rollup", "rollup": {"type": "date", "function": "earliest_date",
                "date": {"start": "2026-09-01", "end": null, "time_zone": null}}},
            "Vuota": {"type": "date", "date": null},
            "Testo": {"type": "formula", "formula": {"type": "string", "string": "ciao"}},
        }),
        &mut dates,
    );
    assert_eq!(
        front,
        "Calcolata: 2026-10-02\nCalcolata fine: 2026-10-04\n\
         Creata: 2026-11-28T08:15Z\nModificata: 2026-11-29T10:00Z\n\
         Prima: 2026-09-01\nVuota: \"\"\nTesto: ciao\n"
    );
}

#[test]
fn a_date_that_does_not_read_stays_text_and_is_counted() {
    let mut dates = DatabaseDates::default();
    let mut front = lines(
        json!({"Quando": date("2026-10-02T15:30:00.000", None, Some("Marte/Base"))}),
        &mut dates,
    );
    front.push_str(&lines(
        json!({"Quando": date("2026-10-03", None, None)}),
        &mut dates,
    ));
    assert_eq!(
        front,
        "Quando: \"2026-10-02T15:30:00.000 (Marte/Base)\"\nQuando: 2026-10-03\n"
    );
    assert_eq!(
        dates.warnings("D"),
        ["Notion database `D`: property `Quando`: 1 of 2 dates stay text, they are not a date Fub reads (such as `2026-10-02T15:30:00.000 (Marte/Base)`)"]
    );
}

fn answer(status: u16, body: Value) -> HttpResponse {
    HttpResponse {
        status,
        headers: Vec::new(),
        body: body.to_string().into_bytes(),
    }
}

// Il percorso intero dell'API: la pagina che non c'è porta al database, la
// riga diventa una nota con inizio e fine, e il rapporto dice dove va la fine
// e quale data è rimasta testo.
#[test]
fn a_database_from_the_api_keeps_the_end_of_its_dates() {
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    let mut request = ImportRequest::apply();
    request.options = json!({ "token": "t", "page_id": "abc" });
    let row = json!({"object": "page", "id": "r-1", "properties": {
        "Nome": {"type": "title", "title": [{"plain_text": "Sprint 1"}]},
        "Periodo": date("2026-11-02", Some("2026-11-13"), None),
        "Inizio": date("2026-11-02T09:00:00.000", None, Some("Europe/Rome")),
        "Strana": date("domani", None, None),
    }});
    let mut host = MemoryHost::new()
        .with_response(answer(404, json!({})))
        .with_response(answer(
            200,
            json!({"object": "database", "id": "abc",
            "title": [{"plain_text": "Sprint"}]}),
        ))
        .with_response(answer(
            200,
            json!({"object": "list", "results": [row],
            "next_cursor": null, "has_more": false}),
        ));
    let report = NotionApiImport::default()
        .import(&source, &request, &mut host)
        .unwrap();
    let note = host.read_document(&DocId::new("Sprint 1.md")).unwrap();
    assert!(note.contains("Inizio: 2026-11-02T09:00+01:00\n"), "{note}");
    assert!(
        note.contains("Periodo: 2026-11-02\nPeriodo fine: 2026-11-13\n"),
        "{note}"
    );
    assert!(note.contains("Strana: domani\n"), "{note}");
    let said = |level: NoteLevel, part: &str| {
        report
            .log
            .iter()
            .any(|n| n.level == level && n.message.contains(part))
    };
    assert!(
        said(NoteLevel::Info, "the end goes in `Periodo fine`"),
        "{:?}",
        report.log
    );
    assert!(
        said(
            NoteLevel::Warning,
            "property `Strana`: 1 of 1 dates stay text"
        ),
        "{:?}",
        report.log
    );
}
