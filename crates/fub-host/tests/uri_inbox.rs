//! I `fub://` che il sistema consegna aspettano la shell nell'host: arrivano
//! anche senza un vault aperto, si prendono una volta, e quelli che scrivono
//! scrivono soltanto quando la shell lo chiede, dopo una prova che non tocca
//! niente.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, CommandOutcome, InvokeMode};
use fub_abi::PluginError;
use fub_host::Host;
use serde_json::{json, Value};

fn pending(host: &Host) -> Value {
    let outcome = host
        .invoke_user_command(None, "uri.pending", json!({}), InvokeMode::Apply)
        .unwrap();
    match outcome.effect {
        CommandEffect::Custom { ns, payload } if ns == "fub.uri.pending" => payload,
        other => panic!("{other:?}"),
    }
}

fn apply(host: &Host, uri: &str, mode: InvokeMode) -> Result<CommandOutcome, PluginError> {
    host.invoke_user_command(None, "uri.apply", json!({ "uri": uri }), mode)
}

#[test]
fn what_arrives_before_any_vault_waits_and_is_taken_once() {
    let host = Host::without_watcher();
    assert!(host.receive_uri("fub://open?note=a.md"));
    assert!(host
        .receive_uri("fub://capture?title=T&markdown=x&success_callback=https%3A%2F%2Fesempio.it"));
    assert!(host.receive_uri("fub://exec?cmd=rm"));
    let taken = pending(&host);
    let actions = taken["actions"].as_array().unwrap();
    assert_eq!(actions.len(), 3, "{taken}");
    assert_eq!(actions[0]["action"], "open");
    assert_eq!(actions[0]["note"], "a.md");
    assert_eq!(actions[0]["writes"], false);
    assert!(
        actions[1]["error"].is_string(),
        "una callback non si apre: {taken}"
    );
    assert!(actions[2]["error"].is_string(), "un'azione ignota: {taken}");
    assert_eq!(pending(&host)["actions"], json!([]), "presi una volta");
}

#[test]
fn a_writing_link_plans_first_and_writes_only_when_applied() {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().join("Diario")).unwrap();
    std::fs::create_dir(&root).unwrap();
    let host = Host::without_watcher();
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();

    host.receive_uri("fub://new?vault=Diario&title=Ciao");
    let taken = pending(&host);
    let action = &taken["actions"][0];
    assert_eq!(action["action"], "new", "{taken}");
    assert_eq!(action["writes"], true);
    assert_eq!(action["vault"]["asked"], "Diario");
    assert_eq!(action["vault"]["current"], true, "{taken}");

    let raw = action["raw"].as_str().unwrap();
    let plan = apply(&host, raw, InvokeMode::DryRun).unwrap();
    assert!(matches!(plan.effect, CommandEffect::Plan(_)), "{plan:?}");
    assert!(!root.join("Ciao.md").exists(), "la prova non scrive");
    let done = apply(&host, raw, InvokeMode::Apply).unwrap();
    assert!(
        matches!(&done.effect, CommandEffect::Navigate { doc } if doc.as_str() == "Ciao.md"),
        "{done:?}"
    );
    assert!(std::fs::read_to_string(root.join("Ciao.md"))
        .unwrap()
        .contains("# Ciao"));

    let captured = apply(
        &host,
        "fub://capture?title=Ritaglio&markdown=Una%20riga%20dal%20web",
        InvokeMode::Apply,
    )
    .unwrap();
    let CommandEffect::Navigate { doc } = &captured.effect else {
        panic!("{captured:?}");
    };
    assert!(std::fs::read_to_string(root.join(doc.as_str()))
        .unwrap()
        .contains("Una riga dal web"));

    assert!(matches!(
        apply(&host, "fub://open?note=Ciao.md", InvokeMode::Apply),
        Err(PluginError::BadArgs(_))
    ));
    assert!(matches!(
        apply(&host, "fub://new?vault=Altrove&title=X", InvokeMode::DryRun),
        Err(PluginError::NotFound(_))
    ));
}

/// L'URI che il clipper apre davvero (`apps/clipper/tests/fixtures/`, scritto
/// dal suo test `capture-uri-contract`).
fn clipper_uri() -> String {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../apps/clipper/tests/fixtures/capture-uri.txt"
    );
    std::fs::read_to_string(path).unwrap().trim().to_string()
}

fn vault(name: &str) -> (tempfile::TempDir, Utf8PathBuf, Host) {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().join(name)).unwrap();
    std::fs::create_dir(&root).unwrap();
    let host = Host::without_watcher();
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();
    (dir, root, host)
}

#[test]
fn the_clipper_uri_is_accepted_and_written_once() {
    let (_dir, root, host) = vault("Ritagli");
    let raw = clipper_uri();
    assert!(host.receive_uri(&raw));
    let taken = pending(&host);
    let action = &taken["actions"][0];
    assert!(
        action["error"].is_null(),
        "il clipper parla la lingua dell'app: {taken}"
    );
    assert_eq!(action["action"], "capture");
    assert_eq!(
        action["title"], "Ritaglio di prova",
        "lo spazio è %20, non +"
    );
    assert_eq!(action["folder"], "Clips");

    let done = apply(&host, &raw, InvokeMode::Apply).unwrap();
    let CommandEffect::Navigate { doc } = &done.effect else {
        panic!("{done:?}");
    };
    let text = std::fs::read_to_string(root.join(doc.as_str())).unwrap();
    assert!(text.contains("Una riga dal web, con & e ?."), "{text}");
    assert!(
        text.contains("autore: Ada"),
        "le proprietà arrivano: {text}"
    );

    // Lo stesso nonce: un nuovo tentativo non si accoda e non si riscrive,
    // nemmeno se qualcuno lo conferma.
    assert!(host.receive_uri(&raw));
    assert_eq!(pending(&host)["actions"], json!([]));
    assert!(matches!(
        apply(&host, &raw, InvokeMode::DryRun),
        Err(PluginError::Conflict(_))
    ));
    assert!(matches!(
        apply(&host, &raw, InvokeMode::Apply),
        Err(PluginError::Conflict(_))
    ));
    let notes: Vec<String> = std::fs::read_dir(root.join("Clips"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".md"))
        .collect();
    assert_eq!(notes.len(), 1, "una nota sola: {notes:?}");
}

#[test]
fn a_failed_write_does_not_burn_the_nonce() {
    let (_dir, root, host) = vault("Diario");
    let raw = "fub://capture?title=Uno&markdown=x&mode=append&note=manca.md&nonce=n-fallita";
    assert!(
        apply(&host, raw, InvokeMode::Apply).is_err(),
        "la nota non c'è"
    );
    std::fs::write(root.join("manca.md"), "prima\n").unwrap();
    host.wait_indexed(None).unwrap();
    apply(&host, raw, InvokeMode::Apply).expect("riprovata, scrive");
    assert!(std::fs::read_to_string(root.join("manca.md"))
        .unwrap()
        .contains('x'));
}

#[test]
fn too_many_captures_at_once_are_refused_and_counted() {
    let host = Host::without_watcher();
    let cap = fub_host::uri_inbox::CAPTURE_CAPACITY;
    for n in 0..cap {
        assert!(host.receive_uri(&format!("fub://capture?title=T{n}&markdown=x")));
    }
    assert!(!host.receive_uri("fub://capture?title=Oltre&markdown=x"));
    assert!(host.receive_uri("fub://open?note=a.md"), "il resto passa");
    let taken = pending(&host);
    assert_eq!(taken["actions"].as_array().unwrap().len(), cap + 1);
    assert_eq!(taken["refused"], 1);
}

#[test]
fn the_envelope_fields_are_checked_not_trusted() {
    let host = Host::without_watcher();
    for bad in [
        "fub://capture?title=T&markdown=x&v=2",
        "fub://capture?title=T&markdown=x&origin=banca-sicura",
        "fub://capture?title=T&markdown=x&timestamp_ms=0",
        "fub://capture?title=T&markdown=x&properties=%5B1%5D",
        "fub://capture?title=T&markdown=x&nonce=%20",
    ] {
        host.receive_uri(bad);
    }
    let taken = pending(&host);
    for action in taken["actions"].as_array().unwrap() {
        assert!(action["error"].is_string(), "{taken}");
    }
}

/// Le note di un vault, coi nomi dei file, senza la cartella di Fub.
fn notes(root: &Utf8PathBuf) -> Vec<String> {
    let mut notes = Vec::new();
    let mut folders = vec![root.clone()];
    while let Some(folder) = folders.pop() {
        for entry in folder.read_dir_utf8().unwrap() {
            let path = entry.unwrap().into_path();
            if path.file_name().unwrap().starts_with('.') {
                continue;
            }
            if path.is_dir() {
                folders.push(path);
            } else if path.extension() == Some("md") {
                notes.push(path.file_name().unwrap().to_string());
            }
        }
    }
    notes.sort();
    notes
}

#[test]
fn senza_un_vault_nel_collegamento_vale_quello_scelto_da_chi_chiama() {
    let (dir, first, host) = vault("Primo");
    let second = Utf8PathBuf::from_path_buf(dir.path().join("Secondo")).unwrap();
    std::fs::create_dir(&second).unwrap();
    host.open(&second).unwrap();
    host.wait_indexed(None).unwrap();
    assert_eq!(
        host.current().unwrap().file_name(),
        Some("Secondo"),
        "davanti c'è il secondo"
    );

    let run = |vault: Option<&str>, uri: &str, mode| {
        host.invoke_user_command(vault, "uri.apply", json!({ "uri": uri }), mode)
            .unwrap()
    };
    for uri in [
        "fub://new?name=Nuova",
        "fub://daily?date=2026-01-02",
        "fub://unique?prefix=Unica",
        "fub://capture?title=Ritaglio&markdown=x",
    ] {
        let (before, other) = (notes(&first), notes(&second));
        run(Some(first.as_str()), uri, InvokeMode::DryRun);
        assert_eq!(notes(&first), before, "{uri}: la prova non scrive");
        assert_eq!(notes(&second), other, "{uri}: la prova non scrive");
        run(Some(first.as_str()), uri, InvokeMode::Apply);
        assert_eq!(notes(&second), other, "{uri}: l'altro vault non cambia");
        assert_eq!(notes(&first).len(), before.len() + 1, "{uri}");
    }

    // Il vault nominato dal collegamento vince, e senza nessuno dei due vale
    // quello davanti.
    run(
        Some(first.as_str()),
        "fub://new?vault=Secondo&name=Nominata",
        InvokeMode::Apply,
    );
    run(None, "fub://new?name=Davanti", InvokeMode::Apply);
    assert_eq!(notes(&second), ["Davanti.md", "Nominata.md"]);
}

#[test]
fn una_nota_univoca_nasce_nella_cartella_del_collegamento() {
    let (_dir, root, host) = vault("Primo");
    for uri in [
        "fub://unique?folder=Progetti&prefix=Idea",
        "fub://unique?folder=Progetti",
    ] {
        host.invoke_user_command(
            Some(root.as_str()),
            "uri.apply",
            json!({ "uri": uri }),
            InvokeMode::Apply,
        )
        .unwrap();
    }
    let made: Vec<String> = std::fs::read_dir(root.join("Progetti"))
        .expect("la cartella chiesta, col suo nome")
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    assert_eq!(made.len(), 2, "{made:?}");
    assert!(
        made.iter().any(|name| name.ends_with(" Idea.md")),
        "{made:?}"
    );
}

/// La cartella di un link si scrive anche con la barra rovesciata o con uno
/// spazio davanti: la lettura del link la accetta, e la nota ci nasce, come con
/// `fub://new`.
#[test]
fn una_nota_univoca_accetta_la_cartella_come_la_accetta_il_link() {
    for (folder, wanted) in [
        ("Progetti%5CSotto", "Progetti/Sotto"),
        ("%20/Progetti", "Progetti"),
    ] {
        for rest in ["", "&prefix=Idea"] {
            let (_dir, root, host) = vault("Primo");
            let uri = format!("fub://unique?folder={folder}{rest}");
            for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
                host.invoke_user_command(
                    Some(root.as_str()),
                    "uri.apply",
                    json!({ "uri": uri }),
                    mode,
                )
                .unwrap_or_else(|error| panic!("{uri} {mode:?}: {error:?}"));
            }
            let made = std::fs::read_dir(root.join(wanted))
                .unwrap_or_else(|error| panic!("{uri}: {error}"))
                .count();
            assert_eq!(made, 1, "{uri}");
        }
    }
}

/// Il nome di un `fub://unique` arriva al comando com'è: prende l'estensione
/// scelta per le note nuove, e se ne porta già una la tiene.
#[test]
fn una_nota_univoca_ha_l_estensione_delle_note_nuove_o_la_sua() {
    let (_dir, root, host) = vault("Primo");
    let make = |uri: &str| {
        let outcome = host
            .invoke_user_command(
                Some(root.as_str()),
                "uri.apply",
                json!({ "uri": uri }),
                InvokeMode::Apply,
            )
            .unwrap();
        match outcome.effect {
            CommandEffect::Navigate { doc } => doc.as_str().to_string(),
            other => panic!("{uri}: {other:?}"),
        }
    };
    let own = make("fub://unique?prefix=Appunti.markdown");
    assert!(own.ends_with(" Appunti.markdown"), "{own}");

    host.set_setting_for_user(
        Some(root.as_str()),
        "files.new-note-extension",
        fub_abi::settings::SettingValue::Text("markdown".into()),
    )
    .unwrap();
    let chosen = make("fub://unique?folder=Progetti&prefix=Idea");
    assert!(
        chosen.starts_with("Progetti/") && chosen.ends_with(" Idea.markdown"),
        "{chosen}"
    );
}

/// Un collegamento rifiutato dice perché nella lingua di chi guarda, col nome
/// del parametro e senza i codici che servono agli script.
#[test]
fn un_collegamento_rifiutato_dice_perche_nella_lingua_dell_app() {
    let lungo = "a".repeat(2000);
    let casi = [
        ("fub://open?note=a.md&note=b.md".to_string(), "note"),
        ("fub://open?nota=a.md".into(), "nota"),
        ("fub://open?note=..%2Fa.md".into(), "note"),
        ("fub://capture?title=T&markdown=x&nonce=%20".into(), "nonce"),
        (format!("fub://open?note={lungo}"), "note"),
        ("fub://exec?cmd=rm".into(), "exec"),
        ("fub://open/altro?note=a.md".into(), "fub://"),
        ("fub://daily?date=31-01-2027".into(), "date"),
        ("fub://daily?date=2027-02-30".into(), "date"),
        ("fub://search".into(), "folder"),
        ("fub://new?title=%0A".into(), "title"),
        ("fub://capture?title=T&markdown=x&v=2".into(), "v"),
        ("fub://capture?title=T&markdown=x&mode=altro".into(), "mode"),
        (
            "fub://capture?title=T&markdown=x&properties=%5B1%5D".into(),
            "JSON",
        ),
        (
            "fub://capture?title=T&markdown=x&source_url=ftp%3A%2F%2Fa.it".into(),
            "source_url",
        ),
        (
            "fub://capture?title=T&markdown=x&success_callback=https%3A%2F%2Fa.it".into(),
            "success_callback",
        ),
    ];
    let host = Host::without_watcher();
    let mut dette = Vec::new();
    for lingua in ["it", "en"] {
        host.system_locale().publish(fub_abi::locale::Locale {
            language: lingua.into(),
            ..Default::default()
        });
        let mut frasi = Vec::new();
        for (uri, nome) in &casi {
            host.receive_uri(uri);
            let taken = pending(&host);
            let action = &taken["actions"][0];
            let Some(frase) = action["error"].as_str().map(str::to_string) else {
                panic!("{uri}: {taken}");
            };
            assert!(frase.contains(nome), "{uri}: {frase}");
            for tecnico in ["bad_args", "host.link", "`"] {
                assert!(!frase.contains(tecnico), "{uri}: {frase}");
            }
            let PluginError::BadArgs(rifiuto) = apply(&host, uri, InvokeMode::DryRun).unwrap_err()
            else {
                panic!("{uri}");
            };
            let detto = format!("{rifiuto:?}");
            assert!(
                !detto.contains("bad_args") && !detto.contains('`'),
                "{detto}"
            );
            frasi.push(frase);
        }
        dette.push(frasi);
    }
    for (it, en) in dette[0].iter().zip(&dette[1]) {
        assert_ne!(it, en, "la stessa frase nelle due lingue");
    }
}

/// Anche la cattura chiesta dall'app passa da quelle ragioni.
#[test]
fn una_cattura_rifiutata_dice_perche_senza_codici() {
    let (_dir, _root, host) = vault("Diario");
    let payload =
        json!({ "v": 1, "title": "a\nb", "markdown": "x", "target": { "mode": "create" } })
            .to_string();
    let args = json!({ "payload_json": payload });
    let errore = host
        .invoke_user_command(None, "capture.apply", args, InvokeMode::DryRun)
        .unwrap_err();
    let detto = errore.to_string();
    assert!(detto.contains("«title»"), "{detto}");
    assert!(!detto.contains('`'), "{detto}");
}
