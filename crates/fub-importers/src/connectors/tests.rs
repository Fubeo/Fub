//! Le prove dei connettori: Notion e Airtable su un host di memoria, con
//! risposte HTTP finte.

use super::*;
use fub_abi::net::HttpResponse;
use fub_abi::traits::VaultRead;
use fub_sdk::testing::MemoryHost;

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
    assert!(error.to_string().contains("HTTP 502"), "{error}");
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
    assert!(error.to_string().contains("save a token"), "{error}");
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
        error.to_string().contains("airtable"),
        "il token di Notion non vale per Airtable: {error}"
    );
}
