//! La CLI su un vault che l'app tiene aperto: il processo del test fa la parte
//! dell'app (un `Host` con il vault aperto e il canale di controllo), il
//! binario quella dell'utente al terminale.

use std::process::{Command, Output};
use std::sync::Arc;
use std::time::Duration;

use fub_abi::command::{CommandEffect, InvokeMode};
use fub_host::control::{answer, ControlServer};
use serde_json::{json, Value};

use super::mcp::{fixture, vault_writer, writer};
use super::mcp_piani::files;

struct App {
    host: Arc<fub_host::Host>,
    _server: ControlServer,
}

fn app(vault: &std::path::Path, config: &std::path::Path) -> App {
    let config = camino::Utf8Path::from_path(config).unwrap();
    let host = Arc::new(fub_host::Host::without_watcher().with_config_dir(config));
    host.open(camino::Utf8Path::from_path(vault).unwrap())
        .expect("l'app apre il vault");
    while !host
        .wait_indexed_for(None, Duration::from_millis(100))
        .unwrap()
    {}
    let served = Arc::clone(&host);
    let server = ControlServer::start(config, move |call| answer(&served, call)).unwrap();
    App {
        host,
        _server: server,
    }
}

fn cli(vault: &std::path::Path, config: &std::path::Path, args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_fub-cli"))
        .env_remove("FUB_CONFIG_DIR")
        .env_remove("FUB_VAULT")
        .args([
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config.to_str().unwrap(),
            "--format",
            "json",
        ])
        .args(args)
        .output()
        .unwrap()
}

fn ok(output: &Output) -> serde_json::Value {
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}

#[test]
fn with_the_app_open_the_cli_reads_writes_and_searches_through_it() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    std::fs::write(vault.join("a.md"), "# A\n\nrosa spina\n").unwrap();
    let app = app(&vault, &config);

    let read = ok(&cli(&vault, &config, &["read", "a.md", "--revision"]));
    assert_eq!(read["data"]["source"], "# A\n\nrosa spina\n");
    let revision = read["data"]["revision"].as_str().unwrap().to_string();

    // La scrittura la fa l'app, con la revisione letta: l'app la vede subito.
    let written = ok(&cli(
        &vault,
        &config,
        &[
            "--yes",
            "write",
            "a.md",
            "--base",
            &revision,
            "--text",
            "# A\n\nrosa gambo\n",
        ],
    ));
    assert!(written["data"]["revision"].is_string(), "{written}");
    let doc = fub_host::doc_id("a.md").unwrap();
    assert_eq!(
        app.host.read_document(None, &doc).unwrap().0,
        "# A\n\nrosa gambo\n"
    );

    // Una revisione vecchia è un conflitto, come in locale.
    let stale = cli(
        &vault,
        &config,
        &[
            "--yes", "write", "a.md", "--base", &revision, "--text", "perso",
        ],
    );
    assert_eq!(
        stale.status.code(),
        Some(5),
        "{}",
        String::from_utf8_lossy(&stale.stderr)
    );
    assert_eq!(
        app.host.read_document(None, &doc).unwrap().0,
        "# A\n\nrosa gambo\n"
    );

    let found = ok(&cli(&vault, &config, &["query", "--text", "gambo"]));
    assert_eq!(found["data"]["total"], 1, "{found}");

    // La cattura passa dal comando dell'host, nell'app.
    let captured = ok(&cli(
        &vault,
        &config,
        &[
            "--yes",
            "capture",
            "--title",
            "Lago",
            "--text",
            "acqua ferma",
        ],
    ));
    let made = captured["data"]["doc"].as_str().unwrap();
    let source = app
        .host
        .read_document(None, &fub_host::doc_id(made).unwrap())
        .unwrap()
        .0;
    assert!(source.contains("acqua ferma"), "{source}");

    let opened = ok(&cli(&vault, &config, &["vault", "open"]));
    assert_eq!(opened["data"]["via"], "app", "{opened}");
}

#[test]
fn standalone_or_without_an_app_the_vault_stays_busy() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    std::fs::write(vault.join("a.md"), "x\n").unwrap();
    let app = app(&vault, &config);

    let standalone = cli(&vault, &config, &["--standalone", "read", "a.md"]);
    assert_eq!(standalone.status.code(), Some(5));

    // L'app se ne va: il file del canale sparisce e il vault, ancora tenuto
    // dall'host, è occupato come prima.
    drop(app._server);
    let busy = cli(&vault, &config, &["read", "a.md"]);
    assert_eq!(busy.status.code(), Some(5));
    let error: serde_json::Value = serde_json::from_slice(&busy.stderr).unwrap();
    assert_eq!(error["kind"], "busy");
    drop(app.host);
}

#[test]
fn with_the_app_open_componenti_turns_bundles_off_and_on_through_it() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    std::fs::write(vault.join("a.md"), "# A\n").unwrap();
    let app = app(&vault, &config);
    let graph_mounted = |app: &App| {
        app.host
            .bundles(None)
            .unwrap()
            .iter()
            .any(|b| b.id == "fub.graph" && b.mounted)
    };
    assert!(graph_mounted(&app));

    let list = ok(&cli(&vault, &config, &["componenti"]));
    let graph = list["data"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == "fub.graph")
        .unwrap()
        .clone();
    assert_eq!(graph["enabled"], true);

    // Lo spegne l'app: smonta il bundle e lo scrive in plugins.disabled.
    let off = ok(&cli(
        &vault,
        &config,
        &["--yes", "componenti", "spegni", "fub.graph"],
    ));
    assert_eq!(off["data"]["dry_run"], false);
    assert!(!graph_mounted(&app));
    let why = ok(&cli(
        &vault,
        &config,
        &["componenti", "perche", "fub.graph"],
    ));
    assert_eq!(why["data"]["reason"], "off");

    ok(&cli(
        &vault,
        &config,
        &["--yes", "componenti", "accendi", "fub.graph"],
    ));
    assert!(graph_mounted(&app));
    let disabled = ok(&cli(
        &vault,
        &config,
        &["config", "--get", "plugins.disabled"],
    ));
    assert_eq!(disabled["data"]["value"], serde_json::json!([]));
}

/// Due vault aperti nella stessa app: una connessione dell'MCP lavora soltanto
/// nel suo, anche quando davanti c'è l'altro.
#[test]
fn una_connessione_mcp_lavora_soltanto_nel_suo_vault() {
    let f = fixture();
    let other = f.vault.with_file_name("altro");
    std::fs::create_dir_all(other.join("Agente")).unwrap();
    std::fs::write(other.join("Agente/nota.md"), "# Nota\n").unwrap();
    let app = app(&f.vault, &f.config);
    app.host
        .open(camino::Utf8Path::from_path(&other).unwrap())
        .unwrap();
    app.host.wait_indexed(None).unwrap();
    // La connessione legge i nomi dal registro dei vault, che l'app scrive
    // poco dopo l'apertura.
    while !std::fs::read_to_string(f.config.join("vaults.json"))
        .is_ok_and(|text| text.contains("altro"))
    {
        std::thread::sleep(Duration::from_millis(20));
    }

    let own = f.vault.to_str().unwrap().to_string();
    let foreign = other.to_str().unwrap().to_string();
    let clip = |vault: Option<&str>, note: &str| {
        let mut target = json!({ "mode": "create", "folder": "Agente", "note": note });
        if let Some(vault) = vault {
            target["vault"] = json!(vault);
        }
        json!({ "command": "capture.apply", "args": { "payload_json":
            json!({ "v": 1, "title": "Ritaglio", "markdown": "x", "target": target }).to_string() } })
    };
    let link = |query: &str| json!({ "command": "uri.apply", "args": { "uri": format!("fub://new?{query}") } });
    let applied = |mut call: Value| {
        call["apply"] = json!(true);
        call
    };

    for mut server in [writer(&f), vault_writer(&f)] {
        let before = (files(&f.vault), files(&other));
        for call in [
            link("vault=altro&name=Agente%2Fno"),
            link(&format!("name=Agente%2Fno&%76ault={foreign}")),
            link("vault=ignoto&name=Agente%2Fno"),
            clip(Some(&foreign), "no"),
            clip(Some("altro"), "no"),
        ] {
            for call in [call.clone(), applied(call)] {
                let denied = server.refused("fub_invoke", call.clone());
                assert!(denied.starts_with("denied:"), "{call}: {denied}");
                assert!(denied.contains("vault"), "{denied}");
                assert_eq!((files(&f.vault), files(&other)), before, "{call}");
            }
        }
    }

    // Senza nominarlo, o nominando il proprio per radice o per nome.
    let mut server = writer(&f);
    let there = files(&other);
    for (n, call) in [
        link("name=Agente%2Fn0"),
        link("vault=vault&name=Agente%2Fn1"),
        link(&format!("vault={own}&name=Agente%2Fn2")),
        clip(None, "n3"),
        clip(Some("vault"), "n4"),
        clip(Some(&own), "n5"),
    ]
    .into_iter()
    .enumerate()
    {
        let here = files(&f.vault);
        server.ok("fub_invoke", call.clone());
        assert_eq!(files(&f.vault), here, "{call}: la prova scrive");
        server.ok("fub_invoke", applied(call.clone()));
        assert!(f.vault.join(format!("Agente/n{n}.md")).exists(), "{call}");
        assert_eq!(files(&f.vault).len(), here.len() + 1, "{call}");
        assert_eq!(files(&other), there, "{call}");
    }
}

/// Ciò che è della macchina e non del vault resta all'app: una connessione
/// non prende i collegamenti in attesa e non cambia il token di un
/// connettore, qualunque sia la sua radice di scrittura.
#[test]
fn una_connessione_mcp_non_usa_i_comandi_della_macchina() {
    let f = fixture();
    let app = app(&f.vault, &f.config);
    let token = f.config.join("connectors/notion.token");
    let save = |token: &str| json!({ "connector": "notion", "token": token });
    app.host
        .invoke_user_command(None, "connector.token", save("di-prima"), InvokeMode::Apply)
        .unwrap();
    let before = std::fs::read(&token).unwrap();
    assert!(app.host.receive_uri("fub://new?vault=altro&name=Attesa"));

    for mut server in [writer(&f), vault_writer(&f)] {
        for (command, args) in [
            ("uri.pending", json!({})),
            ("connector.token", save("nuovo")),
            ("connector.token", save("")),
        ] {
            for apply in [false, true] {
                let denied = server.refused(
                    "fub_invoke",
                    json!({ "command": command, "args": args, "apply": apply }),
                );
                assert!(denied.starts_with("denied:"), "{command} {apply}: {denied}");
                assert!(!denied.contains("Attesa"), "{denied}");
                assert_eq!(std::fs::read(&token).unwrap(), before);
            }
        }
        // Ciò che è rifiutato non si offre, e il totale conta ciò che si offre.
        let mut ids = Vec::new();
        let total = loop {
            let page = server.ok("fub_commands", json!({ "limit": 200, "offset": ids.len() }));
            let items = page["items"].as_array().unwrap();
            ids.extend(items.iter().map(|c| c["id"].as_str().unwrap().to_string()));
            if items.is_empty() {
                break page["total"].clone();
            }
        };
        assert!(!ids.iter().any(|id| id == "uri.pending"), "{ids:?}");
        assert!(!ids.iter().any(|id| id == "connector.token"), "{ids:?}");
        assert!(ids.iter().any(|id| id == "connector.tokens"), "{ids:?}");
        assert_eq!(total, ids.len());
    }

    // Il collegamento aspetta ancora la persona, e l'app lo prende.
    let taken = app
        .host
        .invoke_user_command(None, "uri.pending", json!({}), InvokeMode::Apply)
        .unwrap();
    let CommandEffect::Custom { payload, .. } = taken.effect else {
        panic!("uri.pending non dice che cosa aspetta");
    };
    assert_eq!(payload["actions"].as_array().unwrap().len(), 1, "{payload}");
    assert!(payload.to_string().contains("Attesa"), "{payload}");
}
