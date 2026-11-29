use super::*;
use crate::connectors::NotionApiImport;
use fub_abi::model::DocId;
use fub_abi::net::HttpResponse;
use fub_abi::traits::VaultRead;
use fub_abi::transfer::{ImportProvider, ImportRequest, ImportSource, NoteLevel};
use fub_sdk::testing::MemoryHost;
use serde_json::json;

/// Le frasi del rapporto nel loro ripiego inglese, quello che legge chi non
/// conosce la chiave.
fn english(said: Vec<Message>) -> Vec<String> {
    said.iter().map(notes::english).collect()
}

fn lines(props: Value, dates: &mut PropertyReport) -> String {
    front_matter_lines(props.as_object().expect("properties"), dates)
}

fn date(start: &str, end: Option<&str>, zone: Option<&str>) -> Value {
    json!({"type": "date", "date": {"start": start, "end": end, "time_zone": zone}})
}

#[test]
fn a_date_with_an_end_gives_two_properties() {
    let mut dates = PropertyReport::default();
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
        english(dates.info("Sprint")),
        ["Notion database `Sprint`: property `Periodo` has date ranges: the start stays in `Periodo`, the end goes in `Periodo fine`"]
    );
    assert!(english(dates.warnings("Sprint")).is_empty());
}

#[test]
fn the_zone_becomes_the_offset_and_a_taken_name_moves_the_end() {
    let mut dates = PropertyReport::default();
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
    assert!(english(dates.info("D"))[0].ends_with("the end goes in `Riunione fine 2`"));
}

#[test]
fn formulas_rollups_and_the_page_times_become_dates() {
    let mut dates = PropertyReport::default();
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
    let mut dates = PropertyReport::default();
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
        english(dates.warnings("D")),
        ["Notion database `D`: property `Quando`: 1 of 2 dates stay text, they are not a date Fub reads (such as `2026-10-02T15:30:00.000 (Marte/Base)`)"]
    );
}

fn user(name: Option<&str>, email: Option<&str>) -> Value {
    json!({"object": "user", "id": "u-1", "type": "person", "name": name,
        "person": {"email": email}})
}

#[test]
fn status_numbers_and_checkboxes_are_values_the_base_reads() {
    let mut report = PropertyReport::default();
    let front = lines(
        json!({
            "Fase": {"type": "status", "status": {"id": "s", "name": "In corso", "color": "blue"}},
            "Tipo": {"type": "select", "select": {"name": "Bug"}},
            "Nessuna": {"type": "status", "status": null},
            "Ore": {"type": "number", "number": 3},
            "Costo": {"type": "number", "number": 2.5},
            "Fatto": {"type": "checkbox", "checkbox": true},
            "Totale": {"type": "rollup", "rollup": {"type": "number", "function": "sum",
                "number": 12}},
            "Doppio": {"type": "formula", "formula": {"type": "number", "number": 7}},
            "Codice": {"type": "unique_id", "unique_id": {"prefix": "TASK", "number": 42}},
            "Nota": {"type": "rich_text", "rich_text": [{"plain_text": "prezzo #1"}]},
        }),
        &mut report,
    );
    assert_eq!(
        front,
        "Fase: In corso\nTipo: Bug\nNessuna: \"\"\nOre: 3\nCosto: 2.5\nFatto: true\n\
         Totale: 12\nDoppio: 7\nCodice: TASK-42\nNota: \"prezzo #1\"\n"
    );
    assert!(english(report.warnings("D")).is_empty());
}

#[test]
fn people_are_a_list_of_names_and_the_email_only_without_a_name() {
    let mut report = PropertyReport::default();
    let front = lines(
        json!({
            "Persone": {"type": "people", "people": [
                user(Some("Anna Rossi"), Some("anna@example.com")),
                user(None, Some("bruno@example.com")),
                {"object": "user", "id": "b-1", "type": "bot", "name": "Robot"},
            ]},
            "Nessuno": {"type": "people", "people": []},
            "Autore": {"type": "created_by", "created_by": user(Some("Carla"), None)},
            "Ultimo": {"type": "last_edited_by", "last_edited_by": user(None, Some("d@example.com"))},
        }),
        &mut report,
    );
    assert_eq!(
        front,
        "Persone:\n  - Anna Rossi\n  - bruno@example.com\n  - Robot\nNessuno: []\n\
         Autore: Carla\nUltimo: d@example.com\n"
    );
    assert!(english(report.warnings("D")).is_empty());
}

#[test]
fn files_are_links_with_their_name_and_nothing_is_downloaded() {
    let mut report = PropertyReport::default();
    let front = lines(
        json!({"Allegati": {"type": "files", "files": [
            {"name": "Contratto [v2].pdf", "type": "file",
                "file": {"url": "https://s3.example/a.pdf?X=1", "expiry_time": "2026-11-29T10:00:00.000Z"}},
            {"name": "Sito", "type": "external", "external": {"url": "https://example.com/a (1)"}},
            {"name": "", "type": "external", "external": {"url": "https://example.com/b"}},
        ]}}),
        &mut report,
    );
    assert_eq!(
        front,
        "Allegati:\n  - \"[Contratto \\\\[v2\\\\].pdf](https://s3.example/a.pdf?X=1)\"\n  \
         - \"[Sito](<https://example.com/a (1)>)\"\n  - \"https://example.com/b\"\n"
    );
}

#[test]
fn a_rollup_list_gives_its_values_with_dates_and_titles() {
    let mut report = PropertyReport::default();
    let front = lines(
        json!({
            "Scadenze": {"type": "rollup", "rollup": {"type": "array", "function": "show_original",
                "array": [
                    {"type": "date", "date": {"start": "2026-10-02", "end": null, "time_zone": null}},
                    {"type": "date", "date": {"start": "2026-10-02", "end": "2026-10-05", "time_zone": null}},
                    {"type": "date", "date": null},
                    {"type": "date", "date": {"start": "domani", "end": null, "time_zone": null}},
                ]}},
            "Compiti": {"type": "rollup", "rollup": {"type": "array", "array": [
                {"type": "title", "title": [{"plain_text": "Scrivere"}]},
                {"type": "title", "title": [{"plain_text": "Leggere"}]},
            ]}},
            "Chi": {"type": "rollup", "rollup": {"type": "array", "array": [
                {"type": "people", "people": [user(Some("Anna"), None), user(Some("Bruno"), None)]},
                {"type": "number", "number": 4},
            ]}},
        }),
        &mut report,
    );
    assert_eq!(
        front,
        "Scadenze:\n  - 2026-10-02\n  - 2026-10-02/2026-10-05\n  - domani\n\
         Compiti:\n  - Scrivere\n  - Leggere\nChi:\n  - Anna\n  - Bruno\n  - 4\n"
    );
    assert_eq!(
        english(report.warnings("D")),
        ["Notion database `D`: property `Scadenze`: 1 of 3 dates stay text, they are not a date Fub reads (such as `domani`)"]
    );
}

#[test]
fn an_unknown_shape_stays_json_and_is_counted_without_its_value() {
    let mut report = PropertyReport::default();
    let mut front = lines(
        json!({
            "Bottone": {"type": "button", "button": {}},
            "Parziale": {"type": "rollup", "rollup": {"type": "incomplete", "incomplete": {}}},
            "Muti": {"type": "people", "people": [{"object": "user", "id": "u-9"}]},
        }),
        &mut report,
    );
    front.push_str(&lines(
        json!({"Bottone": {"type": "button", "button": {}}}),
        &mut report,
    ));
    assert_eq!(
        front,
        "Bottone: \"{}\"\nParziale: \"{\\\"type\\\":\\\"incomplete\\\",\\\"incomplete\\\":{}}\"\n\
         Muti: \"[{\\\"object\\\":\\\"user\\\",\\\"id\\\":\\\"u-9\\\"}]\"\nBottone: \"{}\"\n"
    );
    assert_eq!(
        english(report.warnings("D")),
        [
            "Notion database `D`: property `Bottone`: Fub has no form for `button`, 2 value(s) stay as Notion's JSON text",
            "Notion database `D`: property `Muti`: Fub has no form for `people`, 1 value(s) stay as Notion's JSON text",
            "Notion database `D`: property `Parziale`: Fub has no form for `rollup incomplete`, 1 value(s) stay as Notion's JSON text",
        ]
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
        "Fase": {"type": "status", "status": {"name": "Fatto"}},
        "Squadra": {"type": "people", "people": [user(Some("Anna"), Some("anna@example.com"))]},
        "Punti": {"type": "rollup", "rollup": {"type": "number", "number": 8}},
        "Bottone": {"type": "button", "button": {}},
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
    assert!(note.contains("Fase: Fatto\n"), "{note}");
    assert!(note.contains("Squadra:\n  - Anna\n"), "{note}");
    assert!(note.contains("Punti: 8\n"), "{note}");
    assert!(note.contains("Bottone: \"{}\"\n"), "{note}");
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
    assert!(
        said(
            NoteLevel::Warning,
            "property `Bottone`: Fub has no form for `button`"
        ),
        "{:?}",
        report.log
    );
    // L'email delle persone sta nel file, mai nel rapporto: né nella frase
    // inglese, né negli argomenti della chiave.
    assert!(
        report.log.iter().all(|n| !n.message.contains("anna@")),
        "{:?}",
        report.log
    );
    let said = serde_json::to_string(&report.log).expect("the report serializes");
    assert!(!said.contains("anna@"), "{said}");
    assert!(
        report
            .log
            .iter()
            .any(|n| n.text.as_ref().map(|t| t.key.as_str())
                == Some("transfer.notion.property_unknown_shape")),
        "{:?}",
        report.log
    );
}
