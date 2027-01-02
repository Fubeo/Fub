//! Le prove dei connettori: Notion e Airtable su un host di memoria, con
//! risposte HTTP finte.

use std::collections::BTreeSet;

use super::*;
use crate::airtable::AirtableApiImport;
use fub_abi::net::HttpResponse;
use fub_abi::traits::VaultRead;
use fub_sdk::testing::MemoryHost;

mod rows;

fn notion_request() -> ImportRequest {
    let mut request = ImportRequest::apply();
    request.options = serde_json::json!({ "token": "t", "page_id": "abc" });
    request
}

fn answer(status: u16, body: &str) -> HttpResponse {
    HttpResponse {
        status,
        headers: Vec::new(),
        body: body.as_bytes().to_vec(),
    }
}

// Only a 404 on the page tries the database; a 502 whose body happens to
// quote "HTTP 404" is a server failure, not a fallback (I73).
#[test]
fn only_the_404_status_falls_back_to_the_database() {
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    let mut host = MemoryHost::new().with_response(answer(502, "upstream said HTTP 404"));
    let error = NotionApiImport::default()
        .import(&source, &notion_request(), &mut host)
        .unwrap_err();
    assert!(
        notes::failed(&error).message.contains("HTTP 502"),
        "{error}"
    );
    assert_eq!(host.network_requests().len(), 1, "no second call");

    let mut host = MemoryHost::new()
        .with_response(answer(404, "{}"))
        .with_response(answer(500, "down"));
    let error = NotionApiImport::default()
        .import(&source, &notion_request(), &mut host)
        .unwrap_err();
    let requests = host.network_requests();
    assert_eq!(requests.len(), 2, "{error}");
    assert!(requests[1].url.ends_with("/v1/databases/abc"));
}

fn json_answer(body: serde_json::Value) -> HttpResponse {
    answer(200, &body.to_string())
}

fn page(title: &str) -> serde_json::Value {
    serde_json::json!({"object": "page", "id": "abc", "properties": {
        "Name": {"type": "title", "title": [{"plain_text": title}]}
    }})
}

fn children(results: serde_json::Value) -> serde_json::Value {
    serde_json::json!({"object": "list", "results": results, "next_cursor": null, "has_more": false})
}

fn hosted_image(url: &str) -> serde_json::Value {
    serde_json::json!({"type": "image", "id": url, "has_children": false,
        "image": {"type": "file", "file": {"url": url}, "caption": []}})
}

fn bytes(status: u16, body: &[u8], length: Option<usize>) -> HttpResponse {
    HttpResponse {
        status,
        headers: length
            .map(|n| {
                vec![fub_abi::net::HttpHeader::new(
                    "Content-Length",
                    n.to_string(),
                )]
            })
            .unwrap_or_default(),
        body: body.to_vec(),
    }
}

const S3: &str = "https://prod-files-secure.s3.us-west-2.amazonaws.com/space/file";

// L3: il file ospitato da Notion si scarica negli allegati del vault col
// link relativo; un URL scaduto, una risposta interrotta e un guasto della
// rete lasciano l'URL e una riga nel rapporto.
#[test]
fn hosted_files_are_downloaded_and_failures_keep_the_url() {
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    let ok = format!("{S3}/uno.png?X-Amz-Signature=segreto");
    let expired = format!("{S3}/due.png?X-Amz-Signature=vecchia");
    let cut = format!("{S3}/tre.png");
    let offline = format!("{S3}/quattro.png");
    let mut host = MemoryHost::new()
        .with_response(json_answer(page("Mare")))
        .with_response(json_answer(children(serde_json::json!([
            hosted_image(&ok),
            hosted_image(&expired),
            hosted_image(&cut),
            hosted_image(&offline),
        ]))))
        .with_response(bytes(200, b"PNG1", Some(4)))
        .with_response(bytes(403, b"<Error>Request has expired</Error>", None))
        .with_response(bytes(200, b"PN", Some(4)))
        .with_network_fault("connection reset");
    let mut request = notion_request();
    request.folder = "Importati".into();
    let report = NotionApiImport::default()
        .import(&source, &request, &mut host)
        .unwrap();
    let note = host
        .read_document(&DocId::new("Importati/Mare.md"))
        .unwrap();
    assert!(note.contains("![](../attachments/uno.png)"), "{note}");
    assert!(note.contains(&format!("![]({expired})")), "{note}");
    assert!(note.contains(&format!("![]({cut})")), "{note}");
    assert!(note.contains(&format!("![]({offline})")), "{note}");
    assert_eq!(
        host.read_document_bytes(&DocId::new("attachments/uno.png"))
            .unwrap(),
        b"PNG1"
    );
    for missing in ["due.png", "tre.png", "quattro.png"] {
        assert!(host
            .read_document_bytes(&DocId::new(format!("attachments/{missing}")))
            .is_err());
    }
    let warnings: Vec<&str> = report.log.iter().map(|n| n.message.as_str()).collect();
    assert!(
        warnings
            .iter()
            .any(|w| w.contains("due.png") && w.contains("expired")),
        "{warnings:?}"
    );
    assert!(
        warnings
            .iter()
            .any(|w| w.contains("tre.png") && w.contains("interrupted")),
        "{warnings:?}"
    );
    assert!(
        warnings
            .iter()
            .any(|w| w.contains("quattro.png") && w.contains("connection reset")),
        "{warnings:?}"
    );
    assert!(
        !warnings.iter().any(|w| w.contains("Signature")),
        "la firma dell'URL non entra nel rapporto: {warnings:?}"
    );
    let docs: Vec<&str> = report.documents.iter().map(|d| d.doc.as_str()).collect();
    assert_eq!(docs, ["Importati/Mare.md", "attachments/uno.png"]);
    let sent = host.network_requests();
    assert_eq!(sent.len(), 6);
    assert!(
        sent[2..].iter().all(|r| r.headers.is_empty()),
        "il token di Notion non va a chi ospita i file"
    );
}

// L3: l'annullamento a metà di un download ferma l'import, e la nota non
// si scrive a metà.
#[test]
fn cancelling_during_a_download_stops_the_import() {
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    let mut host = MemoryHost::new()
        .with_response(json_answer(page("Mare")))
        .with_response(json_answer(children(serde_json::json!([
            hosted_image(&format!("{S3}/uno.png")),
            hosted_image(&format!("{S3}/due.png")),
        ]))))
        .with_response(bytes(200, b"PNG1", Some(4)))
        .with_network_cancelled();
    let error = NotionApiImport::default()
        .import(&source, &notion_request(), &mut host)
        .unwrap_err();
    assert!(is_cancelled(&error), "{error}");
    assert!(host.read_document(&DocId::new("Mare.md")).is_err());
    assert_eq!(host.network_requests().len(), 4, "nessuna chiamata dopo");
}

// L5: un albero di tre livelli diventa la struttura delle cartelle (K7),
// ogni pagina col link alle sue sottopagine.
#[test]
fn a_three_level_tree_becomes_folders_with_wikilinks() {
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    let paragraph = |text: &str| {
        serde_json::json!({"type": "paragraph", "id": text, "has_children": false,
            "paragraph": {"rich_text": [{"type": "text", "text": {"content": text}, "plain_text": text}]}})
    };
    let child_page = |id: &str, title: &str| {
        serde_json::json!({"type": "child_page", "id": id, "has_children": true,
            "child_page": {"title": title}})
    };
    let mut host = MemoryHost::new()
        .with_document("Roma.md", "un'altra Roma\n")
        .with_response(json_answer(page("Viaggio")))
        .with_response(json_answer(children(serde_json::json!([
            paragraph("Il piano."),
            child_page("t-1", "Tappe"),
        ]))))
        .with_response(json_answer(children(serde_json::json!([
            child_page("r-1", "Roma"),
            paragraph("Poi Napoli."),
        ]))))
        .with_response(json_answer(children(serde_json::json!([paragraph(
            "Il Colosseo."
        )]))));
    let report = NotionApiImport::default()
        .import(&source, &notion_request(), &mut host)
        .unwrap();
    let docs: Vec<&str> = report.documents.iter().map(|d| d.doc.as_str()).collect();
    assert_eq!(
        docs,
        [
            "Viaggio/_index.md",
            "Viaggio/Tappe/_index.md",
            "Viaggio/Tappe/Roma.md"
        ]
    );
    let read = |path: &str| host.read_document(&DocId::new(path)).unwrap();
    let root = read("Viaggio/_index.md");
    assert!(root.ends_with("Il piano.\n\n[[Tappe]]\n"), "{root}");
    let tappe = read("Viaggio/Tappe/_index.md");
    assert!(
        tappe.ends_with("[[Viaggio/Tappe/Roma|Roma]]\n\nPoi Napoli.\n"),
        "nel vault c'è già un'altra Roma, il link dice quale: {tappe}"
    );
    assert!(read("Viaggio/Tappe/Roma.md").ends_with("Il Colosseo.\n"));
    assert!(
        !tappe.contains("Il Colosseo"),
        "la sottopagina sta nella sua nota"
    );
}

struct Saved;

impl ConnectorSecrets for Saved {
    fn token(&self, connector: &str) -> Option<String> {
        (connector == NOTION).then(|| "salvato".to_string())
    }
}

// Il token salvato sulla macchina basta: la richiesta porta soltanto gli
// id, e il segreto arriva all'header senza passare per le opzioni.
#[test]
fn the_saved_token_reaches_the_header_and_its_absence_fails_closed() {
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    let mut request = ImportRequest::apply();
    request.options = serde_json::json!({ "page_id": "abc" });
    let mut host = MemoryHost::new().with_response(answer(500, "down"));
    let mut saved = NotionApiImport {
        secrets: std::sync::Arc::new(Saved),
    };
    saved.import(&source, &request, &mut host).unwrap_err();
    let sent = host.network_requests();
    assert_eq!(sent.len(), 1);
    assert!(sent[0].headers.iter().any(|h| h.value == "Bearer salvato"));

    let mut host = MemoryHost::new();
    let error = NotionApiImport::default()
        .import(&source, &request, &mut host)
        .unwrap_err();
    assert!(matches!(error, PluginError::BadArgs(_)), "{error}");
    assert!(error.to_string().contains(errors::API_NO_TOKEN), "{error}");
    assert!(
        host.network_requests().is_empty(),
        "nessuna chiamata senza token"
    );

    let source = ImportSource::from_bytes("airtable://base", Vec::new());
    let mut request = ImportRequest::apply();
    request.options = serde_json::json!({ "base_id": "app1" });
    let error = AirtableApiImport {
        secrets: std::sync::Arc::new(Saved),
    }
    .import(&source, &request, &mut MemoryHost::new())
    .unwrap_err();
    assert!(
        error.to_string().contains("service=Airtable"),
        "il token di Notion non vale per Airtable: {error}"
    );
}

fn saved_notion() -> NotionApiImport {
    NotionApiImport {
        secrets: std::sync::Arc::new(Saved),
    }
}

// Un file che non si scarica più non costa le note: l'import resta, il rapporto
// dice quale manca, e tornare indietro toglie solo ciò che è entrato.
#[test]
fn an_expired_file_does_not_undo_the_whole_import() {
    use crate::migration;
    use crate::template::StagingManifest;

    let source = ImportSource::from_bytes("notion://abc", b"notion".to_vec());
    let mut request = ImportRequest::preview();
    request.options = serde_json::json!({ "page_id": "abc" });
    let gone = format!("{S3}/due.png?X-Amz-Signature=vecchia");
    let body = children(serde_json::json!([
        hosted_image(&gone),
        hosted_image(&format!("{S3}/uno.png")),
    ]));
    let mut host = MemoryHost::new();
    // L'anteprima, il ricontrollo del commit e l'import chiedono la pagina.
    for _ in 0..3 {
        host = host
            .with_response(json_answer(page("Mare")))
            .with_response(json_answer(body.clone()));
    }
    host = host
        .with_response(bytes(403, b"expired", None))
        .with_response(bytes(200, b"PNG1", Some(4)));
    let mut notion = saved_notion();
    StagingManifest::prepare("job", &source, &request, &mut notion, &mut host, 42).unwrap();
    let report = migration::commit("job", &mut notion, &mut host).unwrap();

    let due = DocId::new("attachments/due.png");
    let uno = DocId::new("attachments/uno.png");
    let note = DocId::new("Mare.md");
    let text = host.read_document(&note).unwrap();
    assert!(text.contains(&format!("![]({gone})")), "{text}");
    assert!(text.contains("![](attachments/uno.png)"), "{text}");
    assert_eq!(host.read_document_bytes(&uno).unwrap(), b"PNG1");
    assert!(host.read_document_bytes(&due).is_err());
    assert!(!report.changed().contains(&&due), "{report:?}");
    // Ripetere il commit rende il rapporto registrato, che lo dice ancora.
    for report in [
        report,
        migration::commit("job", &mut notion, &mut host).unwrap(),
    ] {
        assert!(
            report.log.iter().any(|n| n.message.contains("due.png")),
            "{:?}",
            report.log
        );
    }

    migration::rollback("job", &mut host).unwrap();
    assert!(host.read_document(&note).is_err());
    assert!(host.read_document_bytes(&uno).is_err());
}

fn row(id: &str, title: serde_json::Value) -> serde_json::Value {
    serde_json::json!({"object": "page", "id": id, "properties": {
        "Name": {"type": "title", "title": title}
    }})
}

fn database(title: serde_json::Value) -> MemoryHost {
    MemoryHost::new()
        .with_response(answer(404, "{}"))
        .with_response(json_answer(
            serde_json::json!({"object": "database", "id": "abc", "title": title}),
        ))
}

// Due voci con lo stesso titolo sono due note, dall'anteprima in poi, e un
// titolo scritto a pezzi (una parola in grassetto) è intero.
#[test]
fn database_rows_keep_their_whole_title_and_their_own_file() {
    let source = ImportSource::from_bytes("notion://abc", Vec::new());
    let piece = |text: &str| serde_json::json!({"plain_text": text});
    for apply in [false, true] {
        let mut host = database(serde_json::json!([piece("Le mie "), piece("spese")]))
            .with_response(json_answer(children(serde_json::json!([
                row("r1", serde_json::json!([piece("Cena "), piece("da Ada")])),
                row("r2", serde_json::json!([piece("cena da Ada")])),
                row("r3", serde_json::json!([])),
            ]))));
        for _ in 0..3 {
            host = host.with_response(json_answer(children(serde_json::json!([]))));
        }
        let mut request = notion_request();
        if !apply {
            request.mode = fub_abi::transfer::ImportMode::Preview;
        }
        let report = NotionApiImport::default()
            .import(&source, &request, &mut host)
            .unwrap();
        let docs: Vec<&str> = report.documents.iter().map(|d| d.doc.as_str()).collect();
        assert_eq!(docs.len(), 3, "{docs:?}");
        assert!(docs[0].ends_with("Cena da Ada.md"), "{docs:?}");
        assert!(docs[1].ends_with("cena da Ada-2.md"), "{docs:?}");
        assert!(
            !docs[2].ends_with("/.md") && !docs[2].ends_with("-.md"),
            "{docs:?}"
        );
        assert!(
            docs.iter().all(|d| d.contains("Le mie spese"))
                || report
                    .log
                    .iter()
                    .any(|n| n.message.contains("Le mie spese")),
            "{docs:?} {:?}",
            report.log
        );
    }
}

// I nomi delle tabelle e il segno di pagina entrano nell'indirizzo per intero,
// e due record con lo stesso nome sono due note.
#[test]
fn airtable_names_reach_the_address_whole() {
    let source = ImportSource::from_bytes("airtable://base", Vec::new());
    let mut request = ImportRequest::apply();
    request.options =
        serde_json::json!({ "token": "t", "base_id": "app1", "tables": ["Entrate/Uscite?"] });
    let record = |id: &str| serde_json::json!({"id": id, "fields": {"Name": "Affitto"}});
    let mut host = MemoryHost::new()
        .with_response(json_answer(serde_json::json!({"tables": []})))
        .with_response(json_answer(
            serde_json::json!({"records": [record("r1")], "offset": "itr/a&b"}),
        ))
        .with_response(json_answer(serde_json::json!({"records": [record("r2")]})));
    let report = AirtableApiImport::default()
        .import(&source, &request, &mut host)
        .unwrap();
    let sent = host.network_requests();
    assert!(
        sent[1]
            .url
            .ends_with("/app1/Entrate%2FUscite%3F?pageSize=100"),
        "{}",
        sent[1].url
    );
    assert!(
        sent[2].url.ends_with("&offset=itr%2Fa%26b"),
        "{}",
        sent[2].url
    );
    let docs: BTreeSet<&str> = report.documents.iter().map(|d| d.doc.as_str()).collect();
    assert_eq!(docs.len(), 2, "{docs:?}");
}

// Oltre il tetto delle note l'import si ferma, lo dice, e non chiede più righe
// che non entrerebbero.
#[test]
fn the_note_ceiling_is_said_and_stops_the_requests() {
    let source = ImportSource::from_bytes("airtable://base", Vec::new());
    let mut request = ImportRequest::preview();
    request.options =
        serde_json::json!({ "token": "t", "base_id": "app1", "tables": ["Uno", "Due"] });
    let limit = crate::common::MAX_DOCS_PER_IMPORT;
    let records: Vec<serde_json::Value> = (0..=limit)
        .map(|n| serde_json::json!({"id": format!("r{n}"), "fields": {"Name": format!("n{n}")}}))
        .collect();
    let mut host = MemoryHost::new()
        .with_response(json_answer(serde_json::json!({"tables": []})))
        .with_response(json_answer(
            serde_json::json!({"records": records, "offset": "altri"}),
        ))
        .with_response(json_answer(serde_json::json!({"records": []})))
        .with_response(json_answer(serde_json::json!({"records": []})));
    let report = AirtableApiImport::default()
        .import(&source, &request, &mut host)
        .unwrap();
    assert_eq!(report.documents.len(), limit);
    assert_eq!(host.network_requests().len(), 2, "lo schema e una pagina");
    let said = report
        .log
        .iter()
        .filter(|n| n.message.contains(&limit.to_string()))
        .count();
    assert_eq!(said, 1, "{:?}", report.log);
}
