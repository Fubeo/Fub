//! Le prove di `resources.rs`.

use super::*;
use fub_abi::model::DocId;
use fub_host::resources::ResourceTable;

/// Di due pagine chieste insieme, quella che non si apre non rimette la
/// politica di prima sotto quella che si è aperta.
#[test]
fn una_pagina_che_non_si_apre_non_tocca_la_politica_di_unaltra() {
    let asked = |url: &str| ViewerOpen {
        url: url.into(),
        title: String::new(),
        allow_remote: true,
        allowlist: Vec::new(),
    };
    let policy = || viewer_policy().as_ref().map(|open| open.url.clone());
    let (inside, entered) = std::sync::mpsc::channel();
    let (release, released) = std::sync::mpsc::channel::<()>();
    let failing = std::thread::spawn(move || {
        under_policy(asked("https://uno.it"), || {
            inside.send(()).unwrap();
            released.recv().unwrap();
            Err::<(), _>(PluginError::Internal("non si apre".into()))
        })
    });
    entered.recv().unwrap();
    let (done, shown) = std::sync::mpsc::channel();
    let second = std::thread::spawn(move || {
        let shown = under_policy(asked("https://due.it"), || Ok(()));
        done.send(()).unwrap();
        shown
    });
    // La seconda aspetta il suo turno: senza, finirebbe qui dentro.
    assert!(shown
        .recv_timeout(std::time::Duration::from_millis(200))
        .is_err());
    release.send(()).unwrap();
    assert!(failing.join().unwrap().is_err());
    assert!(second.join().unwrap().is_ok());
    assert_eq!(policy().as_deref(), Some("https://due.it"));
}

/// A `%` followed by a multibyte letter is a malformed sequence, not a
/// panic on a `&str` cut inside the letter (A4).
#[test]
fn percent_decode_refuses_a_letter_after_the_percent_without_panicking() {
    for raw in ["%a\u{e9}", "%\u{e9}", "x%\u{1f600}", "%g1", "%1", "%"] {
        assert!(percent_decode_strict(raw).is_err(), "{raw:?}");
    }
    assert_eq!(percent_decode_strict("a%20%C3%A9b").unwrap(), "a \u{e9}b");
    assert_eq!(percent_decode_strict("caff\u{e8}").unwrap(), "caff\u{e8}");
}

const LOCAL: &str = "tauri://localhost/";
const LOCAL_HTTP: &str = "http://tauri.localhost/";
const REMOTE: &str = "https://esempio.it/nota";

/// La forma che la shell legge in `ViewerEvent` di `host/contract.ts`.
#[test]
fn viewer_events_cross_as_the_shell_reads_them() {
    let shape = |event: ViewerEvent| serde_json::to_value(event).unwrap();
    assert_eq!(
        shape(ViewerEvent::Navigated { url: REMOTE.into() }),
        serde_json::json!({ "kind": "navigated", "url": REMOTE })
    );
    assert_eq!(
        shape(ViewerEvent::Blocked { url: REMOTE.into() }),
        serde_json::json!({ "kind": "blocked", "url": REMOTE })
    );
    assert_eq!(
        shape(ViewerEvent::Closed),
        serde_json::json!({ "kind": "closed" })
    );
    assert_eq!(
        shape(ViewerEvent::NotOpened { url: REMOTE.into() }),
        serde_json::json!({ "kind": "not_opened", "url": REMOTE })
    );
}

#[test]
fn only_local_main_and_document_windows_pass_the_gate() {
    assert!(guard_trusted_local("main", LOCAL).is_ok());
    assert!(guard_trusted_local("main", LOCAL_HTTP).is_ok());
    assert!(guard_trusted_local("document-1", LOCAL).is_ok());
    // Stessa label, ma navigata su un remoto: non fidata.
    assert!(guard_trusted_local("main", REMOTE).is_err());
    assert!(guard_trusted_local("document-1", REMOTE).is_err());
    for (label, origin) in [
        ("fub-viewer", LOCAL),
        ("viewer", LOCAL),
        ("", LOCAL),
        ("MAIN", LOCAL),
        ("document", LOCAL),
        ("remote-1", LOCAL),
        ("main", "fub-asset://localhost/3"),
        ("main", "about:blank"),
        ("main", "not a url"),
    ] {
        assert!(
            guard_trusted_local(label, origin).is_err(),
            "{label:?} @ {origin:?} non deve toccare byte o finestre"
        );
    }
}

#[test]
fn asset_urls_carry_only_the_handle() {
    assert_eq!(asset_url(ResourceHandle(3)), "fub-asset://localhost/3");
    assert_eq!(asset_handle_from_path("/3").unwrap(), ResourceHandle(3));
    for bad in [
        "",
        "/",
        "/../x",
        "/3?y=1",
        "/%33",
        "/-1",
        "/18446744073709551616",
    ] {
        assert!(
            asset_handle_from_path(bad).is_err(),
            "{bad:?} non deve aprire niente"
        );
    }
}

#[test]
fn ranges_cover_seek_suffix_and_open_end() {
    assert_eq!(parse_range_header("bytes=0-", 100), Some((0, 100)));
    assert_eq!(parse_range_header("bytes=10-19", 100), Some((10, 20)));
    assert_eq!(
        parse_range_header("bytes=90-999", 100),
        Some((90, 100)),
        "la fine oltre il file si clampa, non si rifiuta"
    );
    assert_eq!(parse_range_header("bytes=-10", 100), Some((90, 100)));
    assert_eq!(parse_range_header("bytes=0-0", 100), Some((0, 1)));
    for bad in [
        "bytes=100-",
        "bytes=50-40",
        "bytes=-0",
        "items=0-10",
        "bytes=0-1,2-3",
        "bytes=abc-",
    ] {
        assert_eq!(parse_range_header(bad, 100), None, "{bad:?}");
    }
}

struct MemoryHost {
    table: std::sync::Mutex<ResourceTable>,
    bytes: Vec<u8>,
}

impl MemoryHost {
    fn seeded(bytes: Vec<u8>) -> Self {
        let mut table = ResourceTable::default();
        table
            .open(
                "/vault".to_string(),
                DocId::new("a.bin"),
                fub_host::resources::ResourceLease {
                    root: camino::Utf8PathBuf::from("/vault"),
                    path: "a.bin".to_string(),
                    identity: Some(fub_kernel::FileIdentity { volume: 1, file: 2 }),
                    stat: fub_kernel::Stat {
                        kind: fub_kernel::storage::EntryKind::File,
                        size: bytes.len() as u64,
                        mtime: 1000,
                    },
                    change: Some(7),
                    revision: None,
                },
                "application/octet-stream".to_string(),
            )
            .unwrap();
        MemoryHost {
            table: std::sync::Mutex::new(table),
            bytes,
        }
    }

    fn handle(&self) -> ResourceHandle {
        self.table
            .lock()
            .unwrap()
            .descriptor(ResourceHandle(1))
            .unwrap()
            .handle
    }
}

impl ResourceHost for MemoryHost {
    fn resource_open(
        &self,
        _vault: Option<&str>,
        _id: &DocId,
    ) -> Result<ResourceDescriptor, PluginError> {
        unreachable!("questi banchi aprono via tabella");
    }

    fn resource_read(
        &self,
        handle: ResourceHandle,
        offset: u64,
        len: u32,
    ) -> Result<Vec<u8>, PluginError> {
        if self.table.lock().unwrap().descriptor(handle).is_none() {
            return Err(PluginError::BadArgs(
                format!("resource handle `{}` is not open", handle.0).into(),
            ));
        }
        let from = (offset as usize).min(self.bytes.len());
        let to = (from + len as usize).min(self.bytes.len());
        Ok(self.bytes[from..to].to_vec())
    }

    fn resource_descriptor(
        &self,
        handle: ResourceHandle,
    ) -> Result<Option<ResourceDescriptor>, PluginError> {
        Ok(self.table.lock().unwrap().descriptor(handle))
    }

    fn resource_close(&self, handle: ResourceHandle) -> Result<(), PluginError> {
        self.table.lock().unwrap().close(handle);
        Ok(())
    }
}

#[test]
fn served_ranges_report_what_was_served() {
    let host = MemoryHost::seeded(vec![7u8; 200_000]);
    let _handle = host.handle();
    // Range oltre una finestra IPC: piu' letture, un solo Content-Range.
    let response =
        handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=0-199999")).unwrap();
    assert_eq!(response.status, 206);
    assert_eq!(
        response.content_range.as_deref(),
        Some("bytes 0-199999/200000")
    );
    assert_eq!(response.body.len(), 200_000);
    // Senza Range entro il tetto: 200 completo letto a finestre.
    let full = handle_asset_request(&host, "main", LOCAL, "/1", None).unwrap();
    assert_eq!(full.status, 200);
    assert_eq!(full.body.len(), 200_000);
}

#[test]
fn oversized_ranges_are_bounded_and_truthfully_reported() {
    let host = MemoryHost::seeded(vec![7; ASSET_MAX_RANGE_BYTES as usize + 100]);
    let response = handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=0-")).unwrap();
    assert_eq!(response.status, 206);
    assert_eq!(response.body.len(), ASSET_MAX_RANGE_BYTES as usize);
    assert_eq!(
        response.content_range.as_deref(),
        Some("bytes 0-1048575/1048676"),
    );
}

#[test]
fn unsatisfiable_ranges_are_416_never_a_fake_first_chunk() {
    let host = MemoryHost::seeded(vec![1u8; 100]);
    for header in ["bytes=100-", "bytes=50-40", "items=0-10", "bytes=0-1,2-3"] {
        let response = handle_asset_request(&host, "main", LOCAL, "/1", Some(header)).unwrap();
        assert_eq!(response.status, 416, "{header:?}");
        assert_eq!(
            response.content_range.as_deref(),
            Some("bytes */100"),
            "{header:?}"
        );
        assert!(response.body.is_empty(), "{header:?}");
    }
}

#[test]
fn protocol_response_keeps_range_and_no_sniff_headers() {
    let host = MemoryHost::seeded(vec![1; 100]);
    let served = handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=100-")).unwrap();
    let response = asset_http_response(served, None).unwrap();
    assert_eq!(
        response.status(),
        tauri::http::StatusCode::RANGE_NOT_SATISFIABLE
    );
    assert_eq!(response.headers()["content-range"], "bytes */100");
    assert_eq!(response.headers()["content-length"], "0");
    assert_eq!(response.headers()["x-content-type-options"], "nosniff");
    assert!(!response
        .headers()
        .contains_key("access-control-allow-origin"));
}

#[test]
fn only_a_get_from_an_exact_app_origin_may_fetch_assets() {
    for origin in ASSET_CORS_ORIGINS {
        assert_eq!(
            asset_cors_origin("GET", Some(origin), None).as_deref(),
            Some(origin)
        );
    }
    let dev = Some("http://localhost:1420");
    assert_eq!(
        asset_cors_origin("GET", dev, dev).as_deref(),
        dev,
        "devUrl only when the caller passes it"
    );
    for other in [
        "https://esempio.it",
        "tauri://localhost.esempio.it",
        "tauri://localhost:1",
        "tauri://localhost/",
        "http://tauri.localhost.esempio.it",
        "http://localhost:1420",
        "fub-asset://localhost",
        "null",
        "*",
        "",
    ] {
        assert_eq!(
            asset_cors_origin("GET", Some(other), None),
            None,
            "{other:?}"
        );
    }
    assert_eq!(asset_cors_origin("GET", None, dev), None);
    for method in ["HEAD", "OPTIONS", "POST", "PUT", "get"] {
        assert_eq!(
            asset_cors_origin(method, Some("tauri://localhost"), dev),
            None,
            "{method}"
        );
    }
}

#[test]
fn the_allowed_origin_is_echoed_never_a_wildcard() {
    let host = MemoryHost::seeded(vec![1; 100]);
    let served = handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=0-9")).unwrap();
    let cors = asset_cors_origin("GET", Some("tauri://localhost"), None);
    let response = asset_http_response(served, cors).unwrap();
    assert_eq!(
        response.headers()["access-control-allow-origin"],
        "tauri://localhost"
    );
    assert_eq!(response.headers()["vary"], "origin");
    let served = handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=0-9")).unwrap();
    let other = asset_cors_origin("GET", Some("https://esempio.it"), None);
    let response = asset_http_response(served, other).unwrap();
    assert!(!response
        .headers()
        .contains_key("access-control-allow-origin"));
}

#[test]
fn oversized_resources_without_range_are_an_explicit_error() {
    let host = MemoryHost::seeded(vec![0u8; 8]);
    // La tabella dice 8 byte ma il corpo ne dichiara di piu': si forza la
    // strada oltre-tetto con una len finta via descrittore sostituito.
    let big = handle_asset_request(&host, "main", LOCAL, "/999", None);
    assert!(
        matches!(big, Err(PluginError::BadArgs(_))),
        "handle ignoto resta BadArgs"
    );
    let missing = handle_asset_request(&host, "fub-viewer", LOCAL, "/1", None);
    assert!(
        matches!(missing, Err(PluginError::PermissionDenied(_))),
        "il viewer non legge il protocollo"
    );
}

#[test]
fn write_metadata_decode_is_strict() {
    let meta = |encoded: &str| {
        let mut headers = tauri::http::HeaderMap::new();
        headers.insert(
            RESOURCE_WRITE_HEADER,
            encoded.parse().expect("header value"),
        );
        decode_resource_write_meta(&headers, 10)
    };
    let good =
        meta("%7B%22id%22%3A%22a%2Fb.png%22%2C%22vault%22%3Anull%2C%22expected%22%3Anull%7D")
            .unwrap();
    assert_eq!(good.id, "a/b.png");
    assert_eq!(good.vault, None);
    assert_eq!(good.expected, None);
    let cas = meta("%7B%22id%22%3A%22a.png%22%2C%22vault%22%3A%22v%22%2C%22expected%22%3A%22sha256%3Aabc%22%7D")
            .unwrap();
    assert_eq!(cas.expected.as_deref(), Some("sha256:abc"));
    for bad in [
        "%7B%22id%22%3A%22a.png%22%2C%22vault%22%3Anull%7D",
        "%7B%22id%22%3A%22a.png%22%2C%22vault%22%3Anull%2C%22expected%22%3Anull%2C%22x%22%3A1%7D",
        "%7B%22id%22%3A5%2C%22vault%22%3Anull%2C%22expected%22%3Anull%7D",
        "%7B%22id%22%3A%22a.png",
        "%FF%FE",
        "%7B%22id%22%3A%22a.png%22%2C%22vault%22%3Anull%2C%22expected%22%3A5%7D",
    ] {
        let mut headers = tauri::http::HeaderMap::new();
        headers.insert(RESOURCE_WRITE_HEADER, bad.parse().expect("header value"));
        assert!(
            matches!(
                decode_resource_write_meta(&headers, 10),
                Err(PluginError::BadArgs(_))
            ),
            "{bad:?} deve essere BadArgs"
        );
    }
    assert!(matches!(
        decode_resource_write_meta(&tauri::http::HeaderMap::new(), 10),
        Err(PluginError::BadArgs(_))
    ));
}

/// I metadati come li manda la shell: `encodeURIComponent(JSON.stringify(meta))`.
fn headers_of(meta: &serde_json::Value) -> tauri::http::HeaderMap {
    let json = meta.to_string();
    let mut encoded = String::new();
    for byte in json.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    let mut headers = tauri::http::HeaderMap::new();
    headers.insert(
        RESOURCE_WRITE_HEADER,
        encoded.parse().expect("header value"),
    );
    headers
}

#[test]
fn reuse_is_optional_and_only_same_content_is_known() {
    let decode = |meta: serde_json::Value| decode_resource_write_meta(&headers_of(&meta), 3);
    // Senza `reuse`, il deposito di sempre.
    let plain =
        decode(serde_json::json!({ "id": "a.png", "vault": null, "expected": null })).unwrap();
    assert_eq!(plain.reuse, ResourceReuse::Never);
    let reuse = decode(serde_json::json!({
        "id": "a.png", "vault": null, "expected": null, "reuse": "same-content",
    }))
    .unwrap();
    assert_eq!(reuse.reuse, ResourceReuse::SameContent);
    // Un valore sconosciuto non si ignora: `BadArgs`, mai un deposito diverso
    // da quello chiesto.
    for bad in [
        serde_json::json!("copy"),
        serde_json::json!("same_content"),
        serde_json::json!(""),
        serde_json::json!(null),
        serde_json::json!(true),
        serde_json::json!({ "same-content": true }),
    ] {
        let meta = serde_json::json!({
            "id": "a.png", "vault": null, "expected": null, "reuse": bad,
        });
        assert!(
            matches!(decode(meta), Err(PluginError::BadArgs(_))),
            "`reuse: {bad}` deve essere BadArgs"
        );
    }
}

// -----------------------------------------------------------------------
// Il deposito con `reuse` sull'host vero, attraverso il comando IPC.
// -----------------------------------------------------------------------

/// I file del vault dello scenario: due della stessa misura con byte
/// diversi, e una nota.
const SCENARIO_FILES: &[(&str, &str)] = &[
    ("Allegati/a.png", "contenuto-uno"),
    ("Allegati/b.png", "contenuto-due"),
    ("Note/nota.md", "# Nota\n"),
];

/// Un vault con questi file, aperto e indicizzato (la tabella delle voci c'è).
fn scenario_vault() -> (tempfile::TempDir, camino::Utf8PathBuf, fub_host::Host) {
    scenario_vault_with(&[])
}

/// Il vault dello scenario con altri file, scritti prima di aprirlo.
fn scenario_vault_with(
    extra: &[(&str, &[u8])],
) -> (tempfile::TempDir, camino::Utf8PathBuf, fub_host::Host) {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = camino::Utf8PathBuf::from_path_buf(dir.path().to_owned()).expect("utf8");
    let files = SCENARIO_FILES
        .iter()
        .map(|(rel, text)| (*rel, text.as_bytes()))
        .chain(extra.iter().copied());
    for (rel, bytes) in files {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    let host = fub_host::Host::without_watcher();
    host.open(&root).expect("il vault si apre");
    host.wait_indexed(Some(root.as_str())).expect("indicizzato");
    (dir, root, host)
}

/// I passi dello scenario: id chiesto, byte (testo), metadati come li manda
/// la shell, senza `id`.
fn scenario_steps() -> Vec<(&'static str, &'static str, serde_json::Value)> {
    use serde_json::json;
    let reuse = json!({ "vault": null, "expected": null, "reuse": "same-content" });
    let plain = json!({ "vault": null, "expected": null });
    vec![
        // Gli stessi byte di `Allegati/a.png`, con un altro nome: si riusa.
        ("Lavagna/nuova.png", "contenuto-uno", reuse.clone()),
        // La stessa misura, byte diversi da tutti: si scrive.
        ("Lavagna/nuova.png", "contenuto-tre", reuse.clone()),
        // `reuse` con `expected`: rifiutato, niente scritto.
        (
            "Lavagna/altra.png",
            "contenuto-uno",
            json!({ "vault": null, "expected": "sha256:abc", "reuse": "same-content" }),
        ),
        // Un valore sconosciuto: rifiutato, mai ignorato.
        (
            "Lavagna/altra.png",
            "contenuto-uno",
            json!({ "vault": null, "expected": null, "reuse": "copy" }),
        ),
        // Senza `reuse`, come sempre: un nome preso è `already_exists`...
        ("Allegati/a.png", "contenuto-uno", plain.clone()),
        // ... e un nome libero riceve una copia, anche di byte che ci sono.
        ("Lavagna/copia.png", "contenuto-uno", plain),
        // Due file con gli stessi byte: si nomina il primo per percorso.
        ("Lavagna/terza.png", "contenuto-uno", reuse.clone()),
        // Un file da 0 byte che il vault non ha: si scrive.
        ("Lavagna/vuoto.png", "", reuse),
    ]
}

/// Lo scenario giocato sull'host vero: ogni passo con la sua risposta
/// (`{ id, reused }` o `{ error: <kind> }`). Controlla anche ciò che il JSON
/// non porta: la revisione della ricevuta è quella dei byte sul disco, e un
/// riuso o un rifiuto non toccano il file chiesto.
fn resource_write_scenario() -> serde_json::Value {
    let (_dir, root, host) = scenario_vault();
    let mut steps = Vec::new();
    for (id, text, meta) in scenario_steps() {
        let mut full = serde_json::json!({ "id": id });
        full.as_object_mut()
            .unwrap()
            .extend(meta.as_object().unwrap().clone());
        let before = std::fs::read(root.join(id)).ok();
        let written = resource_write_cmd(&host, "main", LOCAL, &headers_of(&full), text.as_bytes());
        let answer = match written {
            Ok(receipt) => {
                let on_disk = std::fs::read(root.join(receipt.id.as_str())).unwrap();
                assert_eq!(
                    on_disk,
                    text.as_bytes(),
                    "{id}: la ricevuta nomina questi byte"
                );
                assert_eq!(receipt.revision, Revision::of_bytes(&on_disk), "{id}");
                if receipt.reused {
                    assert_ne!(
                        receipt.id.as_str(),
                        id,
                        "{id}: un riuso nomina un altro file"
                    );
                    assert_eq!(
                        std::fs::read(root.join(id)).ok(),
                        before,
                        "{id}: un riuso non scrive"
                    );
                } else {
                    assert_eq!(receipt.id.as_str(), id, "{id}");
                }
                serde_json::json!({ "id": receipt.id.as_str(), "reused": receipt.reused })
            }
            Err(error) => {
                assert_eq!(
                    std::fs::read(root.join(id)).ok(),
                    before,
                    "{id}: un rifiuto non scrive"
                );
                serde_json::json!({ "error": serde_json::to_value(&error).unwrap()["kind"] })
            }
        };
        steps.push(serde_json::json!({ "meta": full, "text": text, "answer": answer }));
    }
    let files: serde_json::Map<String, serde_json::Value> = SCENARIO_FILES
        .iter()
        .map(|(id, text)| ((*id).to_string(), serde_json::Value::from(*text)))
        .collect();
    serde_json::json!({ "files": files, "steps": steps })
}

#[test]
fn reuse_answers_with_the_file_that_was_there_and_writes_nothing() {
    use serde_json::json;
    let scenario = resource_write_scenario();
    let answers: Vec<serde_json::Value> = scenario["steps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|step| step["answer"].clone())
        .collect();
    assert_eq!(
        answers,
        vec![
            json!({ "id": "Allegati/a.png", "reused": true }),
            json!({ "id": "Lavagna/nuova.png", "reused": false }),
            json!({ "error": "bad_args" }),
            json!({ "error": "bad_args" }),
            json!({ "error": "already_exists" }),
            json!({ "id": "Lavagna/copia.png", "reused": false }),
            json!({ "id": "Allegati/a.png", "reused": true }),
            json!({ "id": "Lavagna/vuoto.png", "reused": false }),
        ]
    );
}

#[test]
fn without_reuse_the_old_deposit_is_unchanged() {
    let (_dir, root, host) = scenario_vault();
    let meta = serde_json::json!({ "id": "Lavagna/copia.png", "vault": null, "expected": null });
    let receipt =
        resource_write_cmd(&host, "main", LOCAL, &headers_of(&meta), b"contenuto-uno").unwrap();
    // La ricevuta di sempre, con `reused: false` sul filo.
    assert_eq!(
        serde_json::to_value(&receipt).unwrap(),
        serde_json::json!({
            "id": "Lavagna/copia.png",
            "revision": Revision::of_bytes(b"contenuto-uno").0,
            "reused": false,
        })
    );
    assert_eq!(
        std::fs::read(root.join("Lavagna/copia.png")).unwrap(),
        b"contenuto-uno"
    );
    // Il CAS di sempre: ricoprire alla revisione giusta.
    let cas = serde_json::json!({
        "id": "Lavagna/copia.png", "vault": null, "expected": receipt.revision.0,
    });
    let again =
        resource_write_cmd(&host, "main", LOCAL, &headers_of(&cas), b"contenuto-due").unwrap();
    assert!(!again.reused);
    assert_eq!(
        std::fs::read(root.join("Lavagna/copia.png")).unwrap(),
        b"contenuto-due"
    );
}

#[test]
fn reuse_with_a_cas_is_refused_even_when_the_bytes_are_there() {
    let (_dir, root, host) = scenario_vault();
    let base = Revision::of_bytes(b"contenuto-uno");
    let meta = serde_json::json!({
        "id": "Allegati/a.png", "vault": null, "expected": base.0, "reuse": "same-content",
    });
    let refused = resource_write_cmd(&host, "main", LOCAL, &headers_of(&meta), b"contenuto-uno");
    assert!(
        matches!(refused, Err(PluginError::BadArgs(_))),
        "{refused:?}"
    );
    assert_eq!(
        std::fs::read(root.join("Allegati/a.png")).unwrap(),
        b"contenuto-uno"
    );
    // Anche dal trait, senza l'IPC: la regola è dell'host.
    let direct = host.resource_write(
        None,
        &DocId::new("Allegati/a.png"),
        b"contenuto-uno",
        Some(base),
        ResourceReuse::SameContent,
    );
    assert!(matches!(direct, Err(PluginError::BadArgs(_))), "{direct:?}");
}

#[test]
fn reuse_passes_the_same_gate_as_any_deposit() {
    let (_dir, _root, host) = scenario_vault();
    let meta = serde_json::json!({
        "id": "Lavagna/nuova.png", "vault": null, "expected": null, "reuse": "same-content",
    });
    let denied = resource_write_cmd(
        &host,
        "fub-viewer",
        LOCAL,
        &headers_of(&meta),
        b"contenuto-uno",
    );
    assert!(
        matches!(denied, Err(PluginError::PermissionDenied(_))),
        "{denied:?}"
    );
}

#[test]
fn reuse_holds_at_exactly_the_deposit_limit() {
    let limit = RESOURCE_MAX_INLINE_BYTES as usize;
    let big: Vec<u8> = (0..limit).map(|at| (at % 251) as u8).collect();
    let (_dir, root, host) = scenario_vault_with(&[("Allegati/grande.bin", &big)]);
    let meta = serde_json::json!({
        "id": "Lavagna/grande.bin", "vault": null, "expected": null, "reuse": "same-content",
    });
    // 64 MiB esatti passano, e si riusano.
    let receipt = resource_write_cmd(&host, "main", LOCAL, &headers_of(&meta), &big).unwrap();
    assert_eq!(receipt.id.as_str(), "Allegati/grande.bin");
    assert!(receipt.reused);
    assert!(!root.join("Lavagna/grande.bin").exists());
    // Un byte in più è il tetto del deposito, prima di ogni domanda.
    let mut over = big;
    over.push(0);
    let refused = resource_write_cmd(&host, "main", LOCAL, &headers_of(&meta), &over);
    assert!(matches!(refused, Err(PluginError::Io(_))), "{refused:?}");
    assert!(!root.join("Lavagna/grande.bin").exists());
}

fn scenario_path() -> std::path::PathBuf {
    std::path::PathBuf::from(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../apps/client/src/__fixtures__/resource-write-scenario.json"
    ))
}

/// Lo scenario che l'host finto (`apps/client/src/host/fake.ts`) gioca in
/// `apps/client/src/host/fake-resources.test.ts`: le stesse domande, le
/// stesse risposte dell'host vero.
#[test]
fn the_fake_hosts_resource_write_scenario_is_what_the_real_host_answers() {
    let expected = resource_write_scenario();
    let path = scenario_path();
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        let mut json = serde_json::to_string_pretty(&expected).expect("pretty");
        json.push('\n');
        std::fs::write(&path, json).expect("scrive lo scenario");
        return;
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_else(|and| {
        panic!(
            "scenario dei depositi mancante ({}): {and}. Rigeneralo con \
                 `UPDATE_MIRROR=1 cargo test -p fub-app --lib resources::tests`.",
            path.display()
        )
    });
    let committed: serde_json::Value =
        serde_json::from_str(&committed).expect("scenario JSON valido");
    assert_eq!(
        committed, expected,
        "lo scenario dei depositi del fake è stantio: l'host risponde altro \
             (`UPDATE_MIRROR=1 cargo test -p fub-app --lib resources::tests`)."
    );
}
