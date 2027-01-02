use std::io::{BufRead, BufReader, Write};
#[cfg(unix)]
use std::process::Stdio;
use std::process::{Command, Output};
use std::sync::{Arc, Mutex};

fn cli(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_fub-cli"))
        .args(args)
        .output()
        .expect("run fub-cli")
}

#[test]
fn callback_policy_is_owner_only_and_malformed_uris_fail_closed() {
    let tmp = tempfile::tempdir().unwrap();
    let config = tmp.path().join("config");
    let config = config.to_str().unwrap();
    let list = cli(&[
        "callback",
        "list",
        "--format",
        "json",
        "--config-dir",
        config,
    ]);
    assert!(
        list.status.success(),
        "{}",
        String::from_utf8_lossy(&list.stderr)
    );
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&list.stdout).unwrap()["ok"],
        true
    );
    let allowed = cli(&[
        "--config-dir",
        config,
        "--format",
        "json",
        "--yes",
        "callback",
        "allow",
        "https",
    ]);
    assert!(
        allowed.status.success(),
        "{}",
        String::from_utf8_lossy(&allowed.stderr)
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(tmp.path().join("config/callback-policy.json"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
    }
    let denied = cli(&[
        "--config-dir",
        config,
        "--format",
        "json",
        "uri",
        "fub://capture?mode=create&title=A&success_callback=javascript%3Aalert(1)",
    ]);
    assert_eq!(denied.status.code(), Some(4));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&denied.stderr).unwrap()["ok"],
        false
    );
    let traversal = cli(&[
        "--config-dir",
        config,
        "--format",
        "json",
        "uri",
        "fub://open?note=..%2Fsecret.md",
    ]);
    assert_eq!(traversal.status.code(), Some(2));
}

#[test]
fn capture_commits_and_reports_one_structured_result() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    let result = cli(&[
        "--vault",
        vault.to_str().unwrap(),
        "--config-dir",
        config.to_str().unwrap(),
        "--format",
        "json",
        "--yes",
        "capture",
        "--title",
        "Notebook",
        "--text",
        "test body",
        "--note",
        "Notebook.md",
    ]);
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let response: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
    assert_eq!(response["ok"], true);
    assert_eq!(response["data"]["doc"], "Notebook.md");
    assert!(std::fs::read_to_string(vault.join("Notebook.md"))
        .unwrap()
        .contains("test body"));
    let pairs = cli(&[
        "pair",
        "pairs",
        "--format",
        "json",
        "--config-dir",
        config.to_str().unwrap(),
    ]);
    assert!(
        pairs.status.success(),
        "{}",
        String::from_utf8_lossy(&pairs.stderr)
    );
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&pairs.stdout).unwrap()["ok"],
        true
    );
}

#[test]
fn create_and_uri_new_write_into_the_note_the_command_made() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    let run = |args: &[&str]| {
        let mut all = vec![
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config.to_str().unwrap(),
            "--format",
            "json",
            "--yes",
        ];
        all.extend_from_slice(args);
        let output = cli(&all);
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice::<serde_json::Value>(&output.stdout).unwrap()
    };

    // Il nome senza estensione lo completa `note.create`, e il testo va nella
    // nota che ha creato, non nel nome chiesto.
    let created = run(&["create", "foo", "--text", "hello"]);
    assert_eq!(created["data"]["doc"], "foo.md");
    assert_eq!(
        std::fs::read_to_string(vault.join("foo.md")).unwrap(),
        "hello"
    );
    assert!(!vault.join("foo").exists());

    // `fub://new` prende il nome dal titolo e mette il titolo in testa.
    let titled = run(&["uri", "fub://new?title=Idee%3A%20marzo", "--execute"]);
    assert_eq!(titled["data"]["doc"], "Idee marzo.md");
    assert_eq!(
        std::fs::read_to_string(vault.join("Idee marzo.md")).unwrap(),
        "# Idee: marzo\n"
    );
}

/// Un'opzione senza il suo valore, o seguita da un'altra opzione, è un errore
/// d'uso: `write … --text` svuotava la nota, `--text --force` ci scriveva
/// dentro «--force».
#[test]
fn un_valore_mancante_e_un_errore_e_la_nota_resta() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    let nota = vault.join("a.md");
    std::fs::write(&nota, "# Da tenere\n").unwrap();
    let run = |args: &[&str]| {
        let mut all = vec![
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config.to_str().unwrap(),
            "--format",
            "json",
            "--yes",
        ];
        all.extend_from_slice(args);
        cli(&all)
    };

    for (args, messaggio) in [
        (&["write", "a.md", "--text"][..], "--text vuole un valore"),
        (
            &["write", "a.md", "--text", "--force"],
            "--text vuole un valore",
        ),
        (
            &["write", "a.md", "--text", "--quiet"],
            "--text vuole un valore",
        ),
        (
            &["write", "a.md", "--text", "--base=abc"],
            "--text vuole un valore",
        ),
        (&["create", "b.md", "--text"], "--text vuole un valore"),
        (
            &["create", "b.md", "--title", "--text", "x"],
            "--title vuole un valore",
        ),
        (
            &["create", "b.md", "--title", "B", "--text", "x"],
            "--title vale soltanto con --template",
        ),
        (
            &["create", "b.md", "--title", "B", "--template", "a"],
            "il nome o --title",
        ),
        (
            &["capture", "--note", "b.md", "--title", "B", "--text"],
            "--text vuole un valore",
        ),
        (
            &["daily", "--append", "--date", "2026-10-19"],
            "--append vuole un testo",
        ),
    ] {
        let output = run(args);
        let errore = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(2), "{args:?}: {errore}");
        let errore: serde_json::Value = serde_json::from_slice(&output.stderr).unwrap();
        assert_eq!(errore["kind"], "bad_args", "{args:?}");
        assert!(errore.to_string().contains(messaggio), "{args:?}: {errore}");
        assert_eq!(
            std::fs::read_to_string(&nota).unwrap(),
            "# Da tenere\n",
            "{args:?}"
        );
        assert_eq!(
            std::fs::read_dir(&vault)
                .unwrap()
                .filter(|voce| {
                    let nome = voce.as_ref().unwrap().file_name();
                    nome.to_string_lossy().ends_with(".md")
                })
                .count(),
            1,
            "{args:?}: nessuna nota nuova"
        );
    }

    // Un testo vuoto detto, il nome di un'opzione dopo `=` e un testo che
    // comincia con dei trattini restano testi.
    for (args, atteso) in [
        (&["--text", ""][..], ""),
        (&["--text=--force"], "--force"),
        (&["--text="], ""),
        (
            &["--text", "---\nstato: aperto\n---\n# A\n"],
            "---\nstato: aperto\n---\n# A\n",
        ),
        (&["--text", "- uno\n- due\n"], "- uno\n- due\n"),
        (&["--text", "---"], "---"),
        (&["--text", "--non-esiste"], "--non-esiste"),
    ] {
        let mut all = vec!["write", "a.md"];
        all.extend_from_slice(args);
        let output = run(&all);
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert_eq!(std::fs::read_to_string(&nota).unwrap(), atteso, "{args:?}");
    }
}

/// `capture` tiene le opzioni globali anche quando seguono il suo nome:
/// perdeva `--dry-run`, e scriveva davvero, e `-v`, e scriveva altrove.
#[test]
fn capture_tiene_le_opzioni_globali_dopo_il_suo_nome() {
    let tmp = tempfile::tempdir().unwrap();
    let config = tmp.path().join("config");
    let [vault, altro] = ["vault", "altro"].map(|nome| {
        let vault = tmp.path().join(nome);
        std::fs::create_dir(&vault).unwrap();
        vault
    });
    let run = |note: &str, dopo: &[&str]| {
        let mut args = vec![
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config.to_str().unwrap(),
            "--yes",
            "capture",
            "--title",
            "A",
            "--text",
            "x",
            "--note",
            note,
        ];
        args.extend_from_slice(dopo);
        let output = cli(&args);
        assert!(
            output.status.success(),
            "{dopo:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap()
    };

    let detto = run("prova.md", &["--dry-run", "--format", "json"]);
    assert!(!vault.join("prova.md").exists(), "--dry-run non scrive");
    let detto: serde_json::Value = serde_json::from_str(&detto).expect("--format json");
    assert!(detto.to_string().contains("\"dry_run\":true"), "{detto}");

    run("prova.md", &["-v", altro.to_str().unwrap()]);
    assert!(altro.join("prova.md").is_file(), "-v sceglie il vault");
    assert!(!vault.join("prova.md").exists(), "e solo quello");
}

/// Nel REPL le opzioni globali di una riga valgono per quella riga e vincono
/// su quelle dell'avvio; `--dry-run` vale da qualunque parte arrivi.
#[test]
fn le_opzioni_di_una_riga_del_repl_valgono_per_quella_riga() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir(&vault).unwrap();
    let config = tmp.path().join("config");
    let repl = |avvio: &[&str], righe: &str| {
        let ingresso = tmp.path().join("righe");
        std::fs::write(&ingresso, righe).unwrap();
        let output = Command::new(env!("CARGO_BIN_EXE_fub-cli"))
            .args(["--vault", vault.to_str().unwrap()])
            .args(["--config-dir", config.to_str().unwrap()])
            .args(avvio)
            .arg("repl")
            .env("FUB_CONFIG_DIR", &config)
            .stdin(std::fs::File::open(&ingresso).unwrap())
            .output()
            .unwrap();
        assert!(output.status.success(), "{avvio:?} {righe}: {output:?}");
        (
            String::from_utf8(output.stdout).unwrap(),
            String::from_utf8(output.stderr).unwrap(),
        )
    };
    let nota = vault.join("a.md");
    let scritta = || std::fs::read_to_string(&nota).ok();

    // `--dry-run` sulla riga, all'avvio, e contro un `--yes` dall'altra parte.
    repl(&["--yes"], "write a.md --text uno --dry-run\n");
    assert_eq!(scritta(), None, "--dry-run sulla riga");
    repl(&["--dry-run"], "--yes write a.md --text uno\n");
    assert_eq!(scritta(), None, "--dry-run all'avvio");
    // `--no-input` sulla riga toglie il `--yes` dell'avvio.
    let (_, errori) = repl(&["--yes"], "write a.md --text uno --no-input\n");
    assert_eq!(scritta(), None, "--no-input sulla riga: {errori}");
    assert!(!errori.is_empty(), "il rifiuto si dice");
    // `--yes` sulla riga vale, e la riga dopo torna alle opzioni dell'avvio.
    let (_, errori) = repl(
        &["--no-input"],
        "write a.md --text uno --yes\nwrite a.md --text due\n",
    );
    assert_eq!(scritta().as_deref(), Some("uno"), "{errori}");

    // Formato e limite di una riga; la riga dopo li ha di nuovo dell'avvio.
    std::fs::write(vault.join("b.md"), "b").unwrap();
    let (uscita, errori) = repl(
        &["--format", "json", "--verbose"],
        "files --limit 1\nfiles\nread a.md --format text\n",
    );
    let righe: Vec<&str> = uscita.split("fub> ").collect();
    assert_eq!(
        [righe[1], righe[2]].map(|riga| riga.contains("a.md") && riga.contains("b.md")),
        [false, true],
        "{uscita} {errori}"
    );
    assert!(
        serde_json::from_str::<serde_json::Value>(righe[3]).is_err(),
        "--format text: {uscita}"
    );

    // Ciò che si decide aprendo il vault, e due opzioni opposte, si rifiutano.
    for (riga, atteso) in [
        ("--vault altrove", "il vault non cambia per riga"),
        ("--config-dir altrove", "--config-dir non cambia per riga"),
        ("--standalone", "--standalone non cambia per riga"),
        ("--no-watcher", "--no-watcher non cambia per riga"),
        (
            "--yes --no-input",
            "--no-input e --yes non si usano insieme",
        ),
        ("--format xml", "--format vuole"),
    ] {
        let (_, errori) = repl(&["--yes"], &format!("write a.md --text no {riga}\n"));
        assert!(errori.contains(atteso), "{riga}: {errori}");
        assert_eq!(scritta().as_deref(), Some("uno"), "{riga}");
    }
}

/// Il modello e il testo insieme: il testo si perdeva senza dirlo.
#[test]
fn create_rifiuta_un_testo_insieme_al_modello() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir_all(vault.join("Templates")).unwrap();
    std::fs::write(vault.join("Templates/Base.md"), "dal modello\n").unwrap();
    std::fs::write(tmp.path().join("testo"), "mio").unwrap();
    let testo = tmp.path().join("testo");
    let config = tmp.path().join("config");
    let create = |altro: &[&str]| {
        let mut args = vec![
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config.to_str().unwrap(),
            "--yes",
            "create",
            "Nuova",
            "--template",
            "Templates/Base.md",
        ];
        args.extend_from_slice(altro);
        cli(&args)
    };
    for altro in [
        &["--text", "mio"][..],
        &["--text", ""],
        &["--file", testo.to_str().unwrap()],
        &["--stdin"],
    ] {
        let output = create(altro);
        let errore = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(2), "{altro:?}: {errore}");
        assert!(errore.contains("non tutti e due"), "{altro:?}: {errore}");
        assert!(!vault.join("Nuova.md").exists(), "{altro:?}");
    }
    // Il modello da solo funziona, anche con lo standard input vuoto.
    let output = create(&[]);
    assert!(output.status.success(), "{output:?}");
    assert_eq!(
        std::fs::read_to_string(vault.join("Nuova.md")).unwrap(),
        "dal modello\n"
    );
}

/// Uno standard input vuoto che nessuno ha nominato non è un testo: `write`
/// ci svuotava la nota. Chi vuole svuotarla lo dice.
#[test]
fn uno_standard_input_vuoto_non_detto_non_svuota_la_nota() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir(&vault).unwrap();
    let config = tmp.path().join("config");
    let nota = vault.join("a.md");
    std::fs::write(&nota, "# Da tenere\n").unwrap();
    let ingresso = tmp.path().join("ingresso");
    let run = |args: &[&str], testo: &str| {
        std::fs::write(&ingresso, testo).unwrap();
        Command::new(env!("CARGO_BIN_EXE_fub-cli"))
            .args(["--vault", vault.to_str().unwrap()])
            .args(["--config-dir", config.to_str().unwrap(), "--yes"])
            .args(args)
            .stdin(std::fs::File::open(&ingresso).unwrap())
            .output()
            .unwrap()
    };
    let letta = || std::fs::read_to_string(&nota).unwrap();

    for args in [
        &["write", "a.md"][..],
        &["write", "a.md", "--force"],
        &["write", "a.md", "--dry-run"],
        &["capture", "--title", "B", "--note", "b.md"],
        &[
            "capture", "--title", "A", "--note", "a.md", "--mode", "append",
        ],
    ] {
        let output = run(args, "");
        let errore = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(2), "{args:?}: {errore}");
        assert!(errore.contains("--text \"\""), "{args:?}: {errore}");
        assert_eq!(letta(), "# Da tenere\n", "{args:?}");
        assert!(!vault.join("b.md").exists(), "{args:?}");
    }

    // Un testo che arriva davvero vale senza dirlo, e il vuoto detto è vuoto.
    for (args, testo, atteso) in [
        (&["write", "a.md"][..], "nuovo\n", "nuovo\n"),
        (&["write", "a.md", "--stdin"], "", ""),
        (&["write", "a.md", "--stdin"], "ancora\n", "ancora\n"),
        (&["write", "a.md", "--text", ""], "", ""),
    ] {
        let output = run(args, testo);
        assert!(output.status.success(), "{args:?}: {output:?}");
        assert_eq!(letta(), atteso, "{args:?}");
    }

    // Una nota nuova senza testo nasce vuota, come da un terminale.
    for (args, nome) in [
        (&["create", "vuota"][..], "vuota.md"),
        (&["create", "detta", "--stdin"], "detta.md"),
    ] {
        let output = run(args, "");
        assert!(output.status.success(), "{args:?}: {output:?}");
        assert_eq!(std::fs::read_to_string(vault.join(nome)).unwrap(), "");
    }
}

/// Nel REPL lo standard input porta i comandi: chi vuole un testo da lì
/// risponde subito, e le righe dopo restano comandi.
#[test]
fn nel_repl_nessun_comando_aspetta_lo_standard_input() {
    use std::io::Read;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir(&vault).unwrap();
    let config = tmp.path().join("config");
    std::fs::write(vault.join("a.md"), "# Da tenere\n").unwrap();
    let ingresso = tmp.path().join("righe");
    std::fs::write(
        &ingresso,
        "write a.md\nwrite a.md --stdin\ncapture --title B --note b.md\nmcp\n\
         --format json help\n--limit 1 help read\n--format json completion zsh\n\
         create c\nread a.md\n",
    )
    .unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_fub-cli"))
        .args(["--quiet", "--vault", vault.to_str().unwrap()])
        .args(["--config-dir", config.to_str().unwrap()])
        .args(["--format", "json", "--yes", "repl"])
        .env("FUB_CONFIG_DIR", &config)
        .stdin(std::fs::File::open(&ingresso).unwrap())
        .stdout(std::process::Stdio::piped())
        .stderr(std::fs::File::create(tmp.path().join("errori")).unwrap())
        .spawn()
        .unwrap();
    let mut stdout = child.stdout.take().unwrap();
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let mut pezzo = [0u8; 4096];
        while let Ok(letti @ 1..) = stdout.read(&mut pezzo) {
            let _ = sender.send(pezzo[..letti].to_vec());
        }
    });
    // L'apertura del vault ha il suo tempo (#301). Dal primo prompt, i primi
    // quattro comandi si rifiutano senza toccare il disco: bastano secondi.
    // `create` ci scrive, e ha di nuovo il tempo lungo.
    let mut uscita = Vec::new();
    for (prompt, secondi) in [(1, 60), (5, 5), (10, 60)] {
        let fine = Instant::now() + Duration::from_secs(secondi);
        while String::from_utf8_lossy(&uscita).matches("fub> ").count() < prompt {
            let resta = fine.saturating_duration_since(Instant::now());
            let Ok(pezzo) = receiver.recv_timeout(resta) else {
                let _ = child.kill();
                let _ = child.wait();
                let errori = std::fs::read_to_string(tmp.path().join("errori")).unwrap();
                panic!(
                    "fermo prima del prompt {prompt}: {} {errori}",
                    String::from_utf8_lossy(&uscita)
                );
            };
            uscita.extend(pezzo);
        }
    }
    assert!(child.wait().unwrap().success());
    let uscita = String::from_utf8(uscita).unwrap();
    let righe: Vec<&str> = uscita.split("fub> ").collect();
    for aiuto in [righe[5], righe[6]] {
        let aiuto: serde_json::Value = serde_json::from_str(aiuto).expect(&uscita);
        assert!(aiuto.to_string().contains("--vault"), "{aiuto}");
    }
    assert!(righe[9].contains("Da tenere"), "{uscita}");
    assert_eq!(std::fs::read_to_string(vault.join("c.md")).unwrap(), "");
    assert!(!vault.join("b.md").exists());
    let errori = std::fs::read_to_string(tmp.path().join("errori")).unwrap();
    assert_eq!(errori.matches("bad_args").count(), 3, "{errori}");
    assert!(errori.contains("mcp non parte da qui"), "{errori}");
}

/// Con un modello il testo lo dà il modello: lo standard input, che può essere
/// una pipe che nessuno chiude o l'elenco che uno script sta leggendo, resta
/// intatto.
#[cfg(unix)]
#[test]
fn create_da_un_modello_non_tocca_lo_standard_input() {
    use std::io::Seek;
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir_all(vault.join("Templates")).unwrap();
    std::fs::write(vault.join("Templates/Base.md"), "dal modello\n").unwrap();
    std::fs::write(tmp.path().join("elenco"), "uno\ndue\n").unwrap();
    // La posizione nel file è una sola, qui e nel processo figlio.
    let mut elenco = std::fs::File::open(tmp.path().join("elenco")).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_fub-cli"))
        .args(["--vault", vault.to_str().unwrap(), "--config-dir"])
        .arg(tmp.path().join("config"))
        .args([
            "--yes",
            "create",
            "Nuova",
            "--template",
            "Templates/Base.md",
        ])
        .stdin(elenco.try_clone().unwrap())
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    assert_eq!(
        std::fs::read_to_string(vault.join("Nuova.md")).unwrap(),
        "dal modello\n"
    );
    assert_eq!(elenco.stream_position().unwrap(), 0, "l'elenco è ancora lì");
}

/// I comandi della giornaliera, dell'outline, del conteggio e della nota a caso
/// passano dai comandi e dalle view dei loro owner: il nome della giornaliera è
/// quello di `note.daily`, i conteggi quelli del pannello statistiche.
#[test]
fn daily_outline_wordcount_and_random_answer_through_their_owners() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    std::fs::write(vault.join("a.md"), "# Uno\n\ntesto\n\n## Due\n").unwrap();
    std::fs::write(vault.join("b.md"), "uno due tre").unwrap();
    std::fs::create_dir(vault.join(".fub")).unwrap();
    std::fs::write(
        vault.join(".fub/workspace.json"),
        r#"{"icons":{},"pinned":["b.md"],"order":{},"spaces":[]}"#,
    )
    .unwrap();
    let run = |args: &[&str]| {
        let mut all = vec![
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config.to_str().unwrap(),
            "--format",
            "json",
            "--yes",
        ];
        all.extend_from_slice(args);
        let output = cli(&all);
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice::<serde_json::Value>(&output.stdout).unwrap()
    };

    let planned = run(&["daily", "--date", "2026-10-19"]);
    let doc = planned["data"]["doc"].as_str().unwrap().to_string();
    assert!(doc.ends_with("2026-10-19.md"), "{planned}");
    assert_eq!(planned["data"]["exists"], false);
    assert!(!vault.join(&doc).exists(), "asking the name writes nothing");

    let appended = run(&["daily", "--date", "2026-10-19", "--append", "prima riga"]);
    assert_eq!(appended["data"]["doc"], doc.as_str());
    assert_eq!(appended["data"]["created"], true);
    run(&["daily", "--date", "2026-10-19", "--append", "seconda riga"]);
    run(&["daily", "--date", "2026-10-19", "--prepend", "in testa"]);
    let written = std::fs::read_to_string(vault.join(&doc)).unwrap();
    let body = match written.strip_prefix("---") {
        // Un frontmatter resta la prima cosa del file: la riga va dopo.
        Some(rest) => &rest[rest.find("\n---").expect("closed frontmatter") + 4..],
        None => written.as_str(),
    };
    assert!(
        body.trim_start_matches('\n').starts_with("in testa\n"),
        "{written:?}"
    );
    assert!(
        written.ends_with("prima riga\nseconda riga\n"),
        "{written:?}"
    );
    let read = run(&["daily", "--date", "2026-10-19", "--read"]);
    assert_eq!(read["data"]["source"], written.as_str());

    let outline = run(&["outline", "a.md"]);
    let headings: Vec<_> = outline["data"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| (h["level"].as_u64().unwrap(), h["text"].as_str().unwrap()))
        .collect();
    assert_eq!(headings, vec![(1, "Uno"), (2, "Due")]);

    let counted = run(&["wordcount", "b.md"]);
    assert_eq!(counted["data"]["words"], 3, "{counted}");
    assert_eq!(counted["data"]["chars"], 11, "{counted}");
    assert_eq!(counted["data"]["minutes"], 1, "{counted}");

    let picked = run(&["random"]);
    let picked = picked["data"]["doc"].as_str().unwrap();
    assert!(["a.md", "b.md", doc.as_str()].contains(&picked), "{picked}");

    let pinned = run(&["bookmarks"]);
    assert_eq!(
        pinned["data"]["items"],
        serde_json::json!(["b.md"]),
        "{pinned}"
    );

    let both = cli(&["daily", "--read", "--append", "x"]);
    assert!(!both.status.success(), "one action at a time");

    let missing = cli(&[
        "--vault",
        vault.to_str().unwrap(),
        "--config-dir",
        config.to_str().unwrap(),
        "--format",
        "json",
        "wordcount",
        "manca.md",
    ]);
    let said = format!(
        "{}{}",
        String::from_utf8_lossy(&missing.stdout),
        String::from_utf8_lossy(&missing.stderr)
    );
    assert_eq!(missing.status.code(), Some(1), "a missing note: {said}");
    assert!(said.contains("not_found"), "{said}");

    // Un PDF non ha parole: la view lo dice con la sua chiave, e il comando
    // rifiuta l'argomento invece di cercare un conteggio che non c'è.
    std::fs::write(vault.join("Stampa.pdf"), b"%PDF-1.7\n%\x80\x81\x82\x83\n").unwrap();
    let binary = cli(&[
        "--vault",
        vault.to_str().unwrap(),
        "--config-dir",
        config.to_str().unwrap(),
        "--format",
        "json",
        "wordcount",
        "Stampa.pdf",
    ]);
    let said = format!(
        "{}{}",
        String::from_utf8_lossy(&binary.stdout),
        String::from_utf8_lossy(&binary.stderr)
    );
    assert_eq!(
        binary.status.code(),
        Some(2),
        "a file that is not text: {said}"
    );
    assert!(said.contains("bad_args"), "{said}");
}

/// Un comando secco apre il vault, domanda ed esce: le domande sul grafo e il
/// piano di un `--dry-run` rispondono a indice pronto, non a indice vuoto con
/// `ok: true`. Le note sono abbastanza perché l'indicizzazione dell'apertura
/// duri più del tragitto fino alla domanda: su tre note la corsa si perdeva
/// di rado, e il banco non la vedrebbe.
#[test]
fn a_one_shot_command_answers_from_a_ready_index() {
    const LINKING: usize = 1500;
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    std::fs::write(
        vault.join("b.md"),
        "---\nstato: aperto\n---\n# B\n\n#etichetta\n",
    )
    .unwrap();
    for n in 0..LINKING {
        std::fs::write(
            vault.join(format!("n{n}.md")),
            format!("nota {n}: vedi [[b]]\n"),
        )
        .unwrap();
    }
    let run = |args: &[&str]| -> serde_json::Value {
        let mut all = vec![
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config.to_str().unwrap(),
            "--format",
            "json",
        ];
        all.extend_from_slice(args);
        let output = cli(&all);
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice(&output.stdout).unwrap()
    };

    let backlinks = run(&["query", "--backlinks", "b.md", "--limit", "1"]);
    assert_eq!(backlinks["data"]["total"], LINKING, "{backlinks}");
    let resolved = run(&["query", "--resolve", "[[b]]"]);
    assert_eq!(resolved["data"]["resolved"], "b.md", "{resolved}");
    let tagged = run(&["query", "--tag", "etichetta"]);
    assert_eq!(tagged["data"]["total"], 1, "{tagged}");

    let plan = run(&[
        "--dry-run",
        "command",
        "note.rename",
        "--args",
        r#"{"doc":"b.md","to":"c.md"}"#,
    ]);
    let docs = plan["data"]["effect"]["docs"]
        .as_array()
        .expect("a plan names its documents");
    assert_eq!(
        docs.len(),
        LINKING + 2,
        "the plan names the note, its new name and every note the rename would rewrite"
    );
    assert!(docs.iter().any(|doc| doc == "n0.md"), "{docs:?}");
    assert!(vault.join("b.md").is_file(), "a dry run does not rename");
}

#[cfg(unix)]
#[test]
fn second_process_cannot_take_writer_and_sigint_exits_repl() {
    use std::io::{Read, Write};
    use std::sync::mpsc;
    use std::time::Duration;
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir(&vault).unwrap();
    // Una configurazione propria anche qui: senza, i due processi aprono il
    // vault con quella vera di chi lancia i test, e ci lasciano il registro.
    let config = tmp.path().join("config");
    let config = config.to_str().unwrap();
    let mut holder = Command::new(env!("CARGO_BIN_EXE_fub-cli"))
        .args([
            "--quiet",
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config,
            "repl",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdout = holder.stdout.take().unwrap();
    let (sender, receiver) = mpsc::channel();
    let reader = std::thread::spawn(move || {
        let mut prompt = [0u8; 5];
        let result = stdout.read_exact(&mut prompt).map(|_| prompt);
        let _ = sender.send(result);
    });
    // Il prompt esce quando il vault è aperto, e l'apertura scrive su disco con
    // fsync: a macchina ferma ci vogliono 20–70 ms, ma con il disco occupato da
    // altri scrittori (due `dd ... conv=fsync` bastano) si sono misurati più di
    // 20 s (#301). L'attesa è un cane da guardia, non una misura: costa solo
    // quando la REPL non risponde davvero.
    let prompt = receiver.recv_timeout(Duration::from_secs(60));
    if prompt.is_err() {
        let _ = holder.kill();
        let _ = holder.wait();
        let mut stderr = String::new();
        let _ = holder.stderr.take().unwrap().read_to_string(&mut stderr);
        panic!("REPL prompt timeout; stderr: {stderr}");
    }
    assert_eq!(prompt.unwrap().unwrap(), *b"fub> ");
    let contender = cli(&[
        "--vault",
        vault.to_str().unwrap(),
        "--config-dir",
        config,
        "--format",
        "json",
        "read",
        "missing.md",
    ]);
    assert_eq!(contender.status.code(), Some(5));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&contender.stderr).unwrap()["kind"],
        "busy"
    );
    unsafe extern "C" {
        fn kill(pid: i32, signal: i32) -> i32;
    }
    assert_eq!(unsafe { kill(holder.id() as i32, 2) }, 0);
    holder.stdin.as_mut().unwrap().write_all(b"\n").unwrap();
    assert_eq!(holder.wait().unwrap().code(), Some(130));
    reader.join().unwrap();
}

/// Un servizio sul loopback che risponde `503` a tutto e ricorda la riga di
/// ogni richiesta: basta a dire che la CLI ci è arrivata.
fn unavailable_service() -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = Arc::clone(&seen);
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut request = String::new();
            let _ = reader.read_line(&mut request);
            loop {
                let mut header = String::new();
                if reader.read_line(&mut header).unwrap_or(0) <= 2 {
                    break;
                }
            }
            log.lock().unwrap().push(request.trim().to_string());
            let _ = stream.write_all(
                b"HTTP/1.1 503 Service Unavailable\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
            );
        }
    });
    (base, seen)
}

/// `sync status` e `sync once` arrivano al servizio per il vault aperto: il
/// percorso del vault non fa più da identificativo remoto (I60), che falliva
/// sempre la validazione dell'abbinamento prima di qualunque richiesta.
#[test]
fn sync_status_and_once_reach_the_service_for_the_open_vault() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    std::fs::write(vault.join("Nota.md"), "# Nota\n").unwrap();
    let (base, seen) = unavailable_service();
    for action in ["status", "once"] {
        let result = Command::new(env!("CARGO_BIN_EXE_fub-cli"))
            .args([
                "--vault",
                vault.to_str().unwrap(),
                "--config-dir",
                config.to_str().unwrap(),
                "--format",
                "json",
                "sync",
                action,
            ])
            .env("FUB_SERVICES_URL", &base)
            .env("FUB_SERVICES_TOKEN", "token-di-prova")
            .env_remove("FUB_SERVICES_TOKEN_FILE")
            .env_remove("FUB_SYNC_MODE")
            .env_remove("FUB_SYNC_EXTERNAL_OVERLAP")
            .output()
            .expect("run fub-cli");
        let stderr = String::from_utf8_lossy(&result.stderr);
        assert!(
            !result.status.success(),
            "{action}: the service answers 503"
        );
        assert!(!stderr.contains("pairing"), "{action}: {stderr}");
        let requests = std::mem::take(&mut *seen.lock().unwrap());
        assert!(
            requests
                .iter()
                .any(|line| line.starts_with("GET /v1/hello")),
            "{action} never reached the service: {requests:?} / {stderr}"
        );
    }
}

/// `--dry-run` di una cattura non scrive e quindi non chiede conferma: apre il
/// vault e nomina la nota, come `fub://new`, o dice perché non si può.
#[test]
fn la_prova_di_una_cattura_nomina_la_nota_e_non_chiede() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    let config = tmp.path().join("config");
    std::fs::create_dir(&vault).unwrap();
    let run = |args: &[&str]| {
        let mut all = vec![
            "--vault",
            vault.to_str().unwrap(),
            "--config-dir",
            config.to_str().unwrap(),
            "--format",
            "json",
            "--no-input",
            "--dry-run",
        ];
        all.extend_from_slice(args);
        cli(&all)
    };
    let answered = |args: &[&str]| {
        let output = run(args);
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice::<serde_json::Value>(&output.stdout).unwrap()
    };

    let clip = answered(&["capture", "--title", "Idee: marzo", "--text", "testo"]);
    assert_eq!(clip["data"]["doc"], "Idee marzo.md");
    let link = answered(&[
        "uri",
        "fub://capture?title=Idee%3A%20marzo&markdown=testo",
        "--execute",
    ]);
    assert_eq!(link["data"]["result"]["doc"], "Idee marzo.md");
    let unique = answered(&["uri", "fub://unique?prefix=Idea.markdown", "--execute"]);
    let doc = unique["data"]["doc"].as_str().unwrap_or_default();
    assert!(doc.ends_with(" Idea.markdown"), "{unique}");

    let refused = run(&[
        "capture", "--title", "x", "--text", "y", "--mode", "append", "--note", "Manca.md",
    ]);
    assert!(!refused.status.success(), "la nota da allungare non esiste");
    let written: Vec<_> = std::fs::read_dir(&vault)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .filter(|name| !name.starts_with('.'))
        .collect();
    assert!(written.is_empty(), "{written:?}");
}
