//! Le righe di un database Notion e i record di Airtable entrano interi: il
//! contenuto della pagina, le relazioni, i file, le proprietà dai nomi scomodi.

use super::*;
use fub_abi::model::DocId;
use serde_json::{json, Value};

const R1: &str = "11111111-1111-4111-8111-111111111111";
const R2: &str = "22222222-2222-4222-8222-222222222222";
const R3: &str = "33333333-3333-4333-8333-333333333333";

fn paragraph(text: &str) -> Value {
    json!({"type": "paragraph", "id": text, "has_children": false,
        "paragraph": {"rich_text": [{"type": "text", "plain_text": text,
            "text": {"content": text}, "annotations": {}}]}})
}

fn record(id: &str, title: &str, mut props: Value) -> Value {
    props["Name"] = json!({"type": "title", "title": [{"plain_text": title}]});
    json!({"object": "page", "id": id, "properties": props})
}

fn text_of(host: &MemoryHost, doc: &str) -> String {
    host.read_document(&DocId::new(doc))
        .unwrap_or_else(|e| panic!("{doc}: {e} {:?}", host.list_documents(None)))
}

fn front(text: &str) -> &str {
    text.split("\n---\n").next().unwrap()
}

fn imported(host: &mut MemoryHost) -> ImportReport {
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    NotionApiImport::default()
        .import(&source, &notion_request(), host)
        .unwrap()
}

fn said(report: &ImportReport) -> Vec<String> {
    report.log.iter().map(|n| n.message.to_string()).collect()
}

fn rows(results: Value) -> MemoryHost {
    database(json!([{"plain_text": "Spese"}])).with_response(json_answer(children(results)))
}

#[test]
fn a_row_brings_its_page_and_its_sub_pages() {
    let mut host = rows(json!([
        record(R1, "Cena", json!({})),
        record(R2, "Pranzo", json!({}))
    ]))
    .with_response(json_answer(children(json!([
        paragraph("Il testo della cena"),
        {"type": "child_page", "id": R3, "has_children": true, "child_page": {"title": "Ricetta"}},
    ]))))
    .with_response(json_answer(children(json!([paragraph("Due uova")]))))
    .with_response(json_answer(children(json!([]))));
    let report = imported(&mut host);
    assert_eq!(report.documents.len(), 3, "{:?}", report.documents);
    let cena = text_of(&host, "Cena/_index.md");
    assert!(cena.contains("\n---\n\nIl testo della cena\n"), "{cena}");
    assert!(cena.contains("[[Ricetta]]"), "{cena}");
    assert!(text_of(&host, "Cena/Ricetta.md").contains("Due uova"));
    let pranzo = text_of(&host, "Pranzo.md");
    assert!(pranzo.ends_with("\n---\n\n"), "{pranzo:?}");
}

#[test]
fn a_row_that_does_not_read_keeps_its_properties_and_the_others_go_on() {
    let mut host = rows(json!([
        record(
            R1,
            "Cena",
            json!({"Costo": {"type": "number", "number": 8}})
        ),
        record(R2, "Pranzo", json!({})),
    ]))
    .with_response(answer(403, "{}"))
    .with_response(json_answer(children(json!([paragraph("Il testo")]))));
    let report = imported(&mut host);
    assert!(text_of(&host, "Cena.md").contains("\nCosto: 8\n"));
    assert!(text_of(&host, "Pranzo.md").contains("Il testo"));
    assert!(
        said(&report)
            .iter()
            .any(|m| m.contains("Cena") && m.contains("could not be read"))
            && said(&report).iter().any(|m| m.contains("HTTP 403")),
        "{:?}",
        said(&report)
    );
}

// Un guasto di tutte le righe non riempie il vault di note vuote.
#[test]
fn rows_failing_one_after_the_other_stop_the_import_before_writing() {
    let all: Vec<Value> = (0..8)
        .map(|n| record(&format!("r{n}"), &format!("n{n}"), json!({})))
        .collect();
    let mut host = rows(json!(all));
    for _ in 0..8 {
        host = host.with_response(answer(403, "{}"));
    }
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    let error = NotionApiImport::default()
        .import(&source, &notion_request(), &mut host)
        .unwrap_err();
    assert!(error.to_string().contains("403"), "{error}");
    assert!(host.list_documents(None).unwrap().items.is_empty());
}

#[test]
fn choices_and_relations_are_lists() {
    let mut host = rows(json!([
        record(R1, "Cena", json!({
            "Tag": {"type": "multi_select", "multi_select": [{"name": "casa, giardino"}, {"name": "sera"}]},
            "Vuota": {"type": "multi_select", "multi_select": []},
            "Con": {"type": "relation", "has_more": false, "relation": [{"id": R2}, {"id": R3}]},
        })),
        record(R2, "Ada", json!({})),
    ]))
    .with_response(json_answer(children(json!([]))))
    .with_response(json_answer(children(json!([]))));
    imported(&mut host);
    let cena = text_of(&host, "Cena.md");
    let front = front(&cena);
    assert!(
        front.contains("Tag:\n  - \"casa, giardino\"\n  - sera")
            || front.contains("Tag:\n  - casa, giardino\n  - sera"),
        "{front}"
    );
    assert!(front.contains("Vuota: []"), "{front}");
    assert!(
        front.contains(
            "Con:\n  - \"[[Ada]]\"\n  - \"https://www.notion.so/33333333333343338333333333333333\""
        ),
        "{front}"
    );
}

// Con la riga Notion dà le prime 25 voci di una relazione: le altre si chiedono.
#[test]
fn a_long_relation_is_asked_to_the_end() {
    let long = json!({"Con": {"type": "relation", "id": "%3AaB", "has_more": true,
        "relation": [{"id": R2}]}});
    let item = |id: &str| json!({"type": "relation", "relation": {"id": id}});
    let mut host = rows(json!([record(R1, "Cena", long.clone())]))
        .with_response(json_answer(
            json!({"results": [item(R2)], "next_cursor": "poi"}),
        ))
        .with_response(json_answer(
            json!({"results": [item(R3)], "next_cursor": null}),
        ))
        .with_response(json_answer(children(json!([]))));
    imported(&mut host);
    let cena = text_of(&host, "Cena.md");
    assert!(
        cena.contains("notion.so/2222") && cena.contains("notion.so/3333"),
        "{cena}"
    );
    let sent = host.network_requests();
    assert!(
        sent[3]
            .url
            .ends_with(&format!("/v1/pages/{R1}/properties/%3AaB?page_size=100")),
        "{}",
        sent[3].url
    );
    assert!(sent[4].url.ends_with("&start_cursor=poi"));

    // Se non risponde restano le prime, e il rapporto lo dice.
    let mut host = rows(json!([record(R1, "Cena", long)]))
        .with_response(answer(403, "{}"))
        .with_response(json_answer(children(json!([]))));
    let report = imported(&mut host);
    assert!(text_of(&host, "Cena.md").contains("notion.so/2222"));
    assert!(
        said(&report).iter().any(|m| m.contains("`Con`")),
        "{:?}",
        said(&report)
    );
}

#[test]
fn an_uploaded_file_of_a_property_enters_the_attachments() {
    let file = |name: &str| json!({"name": name, "type": "file", "file": {"url": format!("{S3}/{name}?firma=x")}});
    let mut host = rows(json!([record(
        R1,
        "Cena",
        json!({"Ricevute": {"type": "files", "files": [
            file("conto.pdf"),
            file("conto [2].pdf"),
            {"name": "sito", "type": "external", "external": {"url": "https://example.com/a.pdf"}},
        ]}})
    )]))
    .with_response(json_answer(children(json!([]))))
    .with_response(bytes(200, b"uno", Some(3)))
    .with_response(bytes(200, b"due", Some(3)));
    let report = imported(&mut host);
    let cena = text_of(&host, "Cena.md");
    let front = front(&cena);
    let list = front.split("Ricevute:\n").nth(1).unwrap();
    let list: Vec<&str> = list.lines().take(3).collect();
    let first = report
        .documents
        .iter()
        .find(|d| d.doc.as_str().ends_with("conto.pdf"));
    let first = first.unwrap_or_else(|| panic!("{:?}", report.documents));
    assert_eq!(list[0], format!("  - \"[[{}]]\"", first.doc.as_str()));
    assert!(
        list[1].contains("](") && list[1].contains("%5B2%5D.pdf") && !list[1].contains("[["),
        "{list:?}"
    );
    assert!(list[2].contains("https://example.com/a.pdf"), "{list:?}");
    assert_eq!(host.read_document_bytes(&first.doc).unwrap(), b"uno");
}

// Due chiavi uguali rendono illeggibile tutto il front matter.
#[test]
fn a_property_never_repeats_a_key_of_the_import() {
    let mut host = rows(json!([{"object": "page", "id": R1, "properties": {
        "title": {"type": "title", "title": [{"plain_text": "Cena"}]},
        "source_id": {"type": "number", "number": 7},
        "source_id 2": {"type": "number", "number": 8},
    }}]))
    .with_response(json_answer(children(json!([]))));
    imported(&mut host);
    let cena = text_of(&host, "Cena.md");
    let count = |key: &str| {
        front(&cena)
            .lines()
            .filter(|l| l.starts_with(&format!("{key}: ")))
            .count()
    };
    assert_eq!((count("title"), count("source_id")), (1, 1), "{cena}");
    assert!(
        cena.contains("source_id 3: 7") && cena.contains("source_id 2: 8"),
        "{cena}"
    );
}

// Una riga importata da sola ha le sue proprietà come le altre.
#[test]
fn a_single_row_keeps_its_properties() {
    let mut host = MemoryHost::new()
        .with_response(json_answer(record(
            "abc",
            "Cena",
            json!({"Costo": {"type": "number", "number": 8}}),
        )))
        .with_response(json_answer(children(json!([paragraph("Il testo")]))));
    imported(&mut host);
    let cena = text_of(&host, "Cena.md");
    assert!(
        cena.contains("\nCosto: 8\n") && cena.contains("Il testo"),
        "{cena}"
    );
}

const A1: &str = "recAAAAAAAAAAAAA1";
const A2: &str = "recAAAAAAAAAAAAA2";
const A3: &str = "recAAAAAAAAAAAAA3";

fn airtable(tables: Value, host: &mut MemoryHost) -> ImportReport {
    let source = ImportSource::from_bytes("airtable://base", Vec::new());
    let mut request = ImportRequest::apply();
    request.options = json!({"token": "t", "base_id": "app1", "tables": tables});
    AirtableApiImport::default()
        .import(&source, &request, host)
        .unwrap()
}

fn schema() -> Value {
    json!({"tables": [
        {"id": "tbl1", "name": "Spese", "primaryFieldId": "f1", "fields": [
            {"id": "f0", "name": "Name", "type": "singleLineText"},
            {"id": "f1", "name": "Voce", "type": "singleLineText"},
            {"id": "f2", "name": "Giorno", "type": "date"},
            {"id": "f3", "name": "Quando", "type": "dateTime"},
            {"id": "f4", "name": "Scelte", "type": "multipleSelects"},
        ]},
        {"id": "tbl2", "name": "Persone", "primaryFieldId": "p1", "fields": [
            {"id": "p1", "name": "Chi", "type": "singleLineText"},
        ]},
    ]})
}

#[test]
fn airtable_records_link_each_other_and_keep_their_values() {
    let mut host = MemoryHost::new()
        .with_response(json_answer(schema()))
        .with_response(json_answer(json!({"records": [{"id": A1, "fields": {
            "Name": "altro",
            "Voce": "Cena",
            "Giorno": "2026-11-02",
            "Quando": "2026-11-02T09:30:00.000Z",
            "Con": [A2, A3],
            "Scelte": ["casa, giardino", A2],
            "Fatta": true,
            "Costo": 8.5,
            "Autore": {"id": "usr1", "email": "a@example.com", "name": "Ada"},
            "Codice": {"text": "80012345"},
            "Formula": {"specialValue": "NaN"},
            "title": "un campo",
            "Foto": [{"id": "att1", "url": "https://v5.airtableusercontent.com/x/y", "filename": "foto.png", "size": 3}],
        }}]})))
        .with_response(json_answer(json!({"records": [{"id": A2, "fields": {"Chi": "Ada"}}]})))
        .with_response(bytes(200, b"png", Some(3)));
    let report = airtable(json!([]), &mut host);
    let cena = text_of(&host, "Spese-Cena.md");
    let front = front(&cena);
    for line in [
        "\ntitle: Cena\n",
        "\nGiorno: 2026-11-02\n",
        "\nQuando: 2026-11-02T09:30",
        "\nCon:\n  - \"[[Persone-Ada|Ada]]\"\n  - recAAAAAAAAAAAAA3\n",
        "\nFatta: true\n",
        "\nCosto: 8.5\n",
        "\nAutore: Ada\n",
        "\nCodice: \"80012345\"\n",
        "\nFormula: NaN\n",
        "\ntitle 2: un campo\n",
        "/foto.png]]\"",
    ] {
        assert!(
            front.contains(line) || format!("{front}\n").contains(line),
            "{line:?}\n{front}"
        );
    }
    let choices = front.split("Scelte:\n").nth(1).unwrap();
    assert!(
        choices.lines().nth(1).unwrap().contains(A2),
        "un'opzione resta testo: {front}"
    );
    assert_eq!(front.matches("\ntitle: ").count(), 1, "{front}");
    assert!(
        said(&report).iter().any(|m| m.starts_with("1 links point")),
        "{:?}",
        said(&report)
    );
    assert_eq!(report.documents.len(), 3, "{:?}", report.documents);
}

// Senza il permesso di leggere lo schema, le tabelle nominate entrano lo stesso.
#[test]
fn airtable_goes_on_without_the_schema_when_the_tables_are_named() {
    let mut host = MemoryHost::new()
        .with_response(answer(403, "{}"))
        .with_response(json_answer(
            json!({"records": [{"id": A1, "fields": {"Name": "Cena"}}]}),
        ));
    let report = airtable(json!(["Spese"]), &mut host);
    text_of(&host, "Spese-Cena.md");
    assert!(
        said(&report)
            .iter()
            .any(|m| m.contains("schema.bases:read")),
        "{:?}",
        said(&report)
    );
}

// Una tabella che non si legge non toglie le altre.
#[test]
fn a_failing_airtable_table_leaves_the_others() {
    let mut host = MemoryHost::new()
        .with_response(json_answer(schema()))
        .with_response(answer(403, "{}"))
        .with_response(json_answer(
            json!({"records": [{"id": A2, "fields": {"Chi": "Ada"}}]}),
        ));
    let report = airtable(json!(["Spese", "tbl2"]), &mut host);
    text_of(&host, "Persone-Ada.md");
    assert!(said(&report).iter().any(|m| m.contains("table `Spese`")));
}
