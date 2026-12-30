//! La modalità interattiva: che cosa una riga può cambiare per quelle dopo, e
//! come finisce. E le righe che non si leggono, che non scrivono niente.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

struct Banco {
    tmp: tempfile::TempDir,
}

impl Banco {
    /// Due vault con dentro la stessa `a.md`: `v`, quello della sessione, e
    /// `altro`.
    fn nuovo() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        for vault in ["v", "altro"] {
            std::fs::create_dir(tmp.path().join(vault)).unwrap();
            std::fs::write(tmp.path().join(vault).join("a.md"), "intatta").unwrap();
        }
        Banco { tmp }
    }
    fn dove(&self, nome: &str) -> PathBuf {
        self.tmp.path().join(nome)
    }
    fn letta(&self, nome: &str) -> String {
        std::fs::read_to_string(self.dove(nome)).unwrap_or_else(|_| "(non c'è)".to_string())
    }
    fn note(&self, vault: &str) -> Vec<String> {
        let mut note: Vec<String> = std::fs::read_dir(self.dove(vault))
            .unwrap()
            .map(|voce| voce.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|nome| nome.ends_with(".md"))
            .collect();
        note.sort();
        note
    }
    fn comando(&self, args: &[&str]) -> Command {
        let mut comando = Command::new(env!("CARGO_BIN_EXE_fub-cli"));
        comando
            .arg("--vault")
            .arg(self.dove("v"))
            .arg("--config-dir")
            .arg(self.dove("config"))
            .args(["--yes"])
            .args(args)
            .env("FUB_CONFIG_DIR", self.dove("config"));
        comando
    }
    fn cli(&self, args: &[&str]) -> Output {
        self.comando(args)
            .stdin(std::process::Stdio::null())
            .output()
            .unwrap()
    }
    fn repl(&self, righe: impl AsRef<[u8]>) -> Output {
        let ingresso = self.dove("righe");
        std::fs::write(&ingresso, righe).unwrap();
        self.comando(&["repl"])
            .stdin(std::fs::File::open(&ingresso).unwrap())
            .output()
            .unwrap()
    }
}

fn errori(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}

fn testo(path: &Path) -> &str {
    path.to_str().unwrap()
}

/// Una riga che nomina un altro vault non sposta la sessione: le righe dopo
/// scrivevano lì.
#[test]
fn una_riga_non_cambia_il_vault_di_quelle_dopo() {
    for riga in [
        "capture --title X --text x --note n.md --vault ALTRO",
        "capture --title X --text x --note n.md -v ALTRO",
        "capture --title X --text x --note n.md --vault ALTRO --dry-run",
        r#"capture --json '{"v":1,"title":"X","markdown":"x","target":{"vault":"ALTRO","note":"n.md","mode":"create"}}'"#,
        "capture --file CATTURA",
        "uri fub://open?vault=ALTRO --execute",
        "uri fub://daily?vault=ALTRO --execute",
        "files --vault ALTRO",
    ] {
        let banco = Banco::nuovo();
        let altro = banco.dove("altro");
        std::fs::write(
            banco.dove("cattura.json"),
            serde_json::json!({ "v": 1, "title": "X", "markdown": "x",
                "target": { "vault": testo(&altro), "note": "n.md", "mode": "create" } })
            .to_string(),
        )
        .unwrap();
        // Dentro il JSON il percorso è una stringa JSON: su Windows ha dei `\`.
        let riga = riga
            .replace(r#""ALTRO""#, &serde_json::json!(testo(&altro)).to_string())
            .replace("ALTRO", testo(&altro))
            .replace("CATTURA", testo(&banco.dove("cattura.json")));
        let output = banco.repl(format!("{riga}\nwrite a.md --text Y --force\n"));
        assert!(
            errori(&output).contains("il vault non cambia per riga"),
            "{riga}: {output:?}"
        );
        assert_eq!(banco.letta("altro/a.md"), "intatta", "{riga}");
        assert_eq!(banco.letta("v/a.md"), "Y", "{riga}: {output:?}");
        assert_eq!(banco.note("altro"), ["a.md"], "{riga}");
        assert_eq!(banco.note("v"), ["a.md"], "{riga}");
    }
}

/// Il vault della sessione si può nominare, anche scritto in un altro modo, e
/// `vault use` lo cambia: da lì il vault della riga è quello nuovo.
#[test]
fn il_vault_della_sessione_si_nomina_e_vault_use_lo_cambia() {
    let banco = Banco::nuovo();
    let [v, altro] = ["v", "altro"].map(|nome| testo(&banco.dove(nome)).to_string());
    let output = banco.repl(format!(
        "capture --title X --text x --note n.md --vault {v}/\n\
         write a.md --text uno --force --vault {altro}/../v\n\
         vault use {altro}\n\
         write a.md --text due --force\n\
         write a.md --text tre --force --vault {v}\n\
         write b.md --text quattro --vault {altro}\n"
    ));
    assert_eq!(banco.note("v"), ["a.md", "n.md"], "{output:?}");
    assert_eq!(banco.letta("v/a.md"), "uno", "{output:?}");
    assert_eq!(banco.letta("altro/a.md"), "due", "{output:?}");
    assert_eq!(banco.letta("altro/b.md"), "quattro", "{output:?}");
    assert_eq!(
        errori(&output).matches("non cambia per riga").count(),
        1,
        "{output:?}"
    );
}

/// Lo standard input porta i comandi con qualunque nome lo si chiami: letto
/// come file svuotava la nota o ci scriveva l'elenco dei comandi.
#[cfg(unix)]
#[test]
fn nel_repl_un_file_che_e_lo_standard_input_si_rifiuta() {
    use std::io::Write;
    for nome in ["/dev/stdin", "/dev/fd/0"] {
        for riga in [
            format!("write a.md --force --file {nome}"),
            format!("create n --file {nome}"),
            format!("capture --title X --note n.md --text-file {nome}"),
            format!("capture --file {nome}"),
        ] {
            let banco = Banco::nuovo();
            let righe = format!("{riga}\nwrite dopo.md --text fatto\n");
            let da_file = banco.repl(&righe);
            assert!(
                errori(&da_file).contains("nel repl porta i comandi"),
                "{riga}: {da_file:?}"
            );
            assert_eq!(banco.note("v"), ["a.md", "dopo.md"], "{riga}");
            assert_eq!(banco.letta("v/a.md"), "intatta", "{riga}");

            let banco = Banco::nuovo();
            let mut child = (banco.comando(&["repl"]))
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .unwrap();
            child
                .stdin
                .take()
                .unwrap()
                .write_all(righe.as_bytes())
                .unwrap();
            let da_pipe = child.wait_with_output().unwrap();
            assert!(
                errori(&da_pipe).contains("nel repl porta i comandi"),
                "{riga}: {da_pipe:?}"
            );
            assert_eq!(banco.letta("v/a.md"), "intatta", "{riga}");
        }
    }
    // Un altro file resta un testo, nel repl e fuori; e fuori lo standard
    // input si può chiamare per nome.
    let banco = Banco::nuovo();
    let file = banco.dove("testo");
    std::fs::write(&file, "dal file").unwrap();
    banco.repl(format!("write a.md --force --file {}\n", testo(&file)));
    assert_eq!(banco.letta("v/a.md"), "dal file");
    std::fs::write(&file, "da fuori").unwrap();
    let output = banco
        .comando(&["write", "a.md", "--force", "--file", "/dev/stdin"])
        .stdin(std::fs::File::open(&file).unwrap())
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    assert_eq!(banco.letta("v/a.md"), "da fuori");
}

/// Anche un altro terminale si rifiuta: `/dev/tty` è quello da cui arrivano le
/// righe, con un numero di dispositivo suo. Qui uno appena nato, che non dice
/// mai niente: chi lo leggesse aspetterebbe per sempre.
#[cfg(target_os = "linux")]
#[test]
fn nel_repl_un_file_che_e_un_terminale_si_rifiuta() {
    let banco = Banco::nuovo();
    let righe = banco.dove("righe");
    std::fs::write(
        &righe,
        "write a.md --force --file /dev/ptmx\nwrite dopo.md --text fatto\n",
    )
    .unwrap();
    let mut child = (banco.comando(&["repl"]))
        .stdin(std::fs::File::open(&righe).unwrap())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let inizio = std::time::Instant::now();
    while child.try_wait().unwrap().is_none() {
        if inizio.elapsed().as_secs() > 30 {
            child.kill().unwrap();
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    let output = child.wait_with_output().unwrap();
    assert!(
        errori(&output).contains("nel repl porta i comandi"),
        "{output:?}"
    );
    assert_eq!(banco.letta("v/a.md"), "intatta");
    assert_eq!(banco.letta("v/dopo.md"), "fatto");
}

/// `vault open` senza path prende il vault dall'ambiente: nel repl ci
/// scriverebbero le righe dopo.
#[test]
fn nel_repl_vault_open_vuole_il_suo_path() {
    let banco = Banco::nuovo();
    let righe = banco.dove("righe");
    std::fs::write(&righe, "vault open\nwrite a.md --text Y --force\n").unwrap();
    let output = (banco.comando(&["repl"]))
        .env("FUB_VAULT", banco.dove("altro"))
        .stdin(std::fs::File::open(&righe).unwrap())
        .output()
        .unwrap();
    assert!(errori(&output).contains("`vault open PATH`"), "{output:?}");
    assert_eq!(banco.letta("altro/a.md"), "intatta");
    assert_eq!(banco.letta("v/a.md"), "Y", "{output:?}");
    // Fuori dal repl l'ambiente basta.
    let output = (banco.comando(&["--format", "json", "vault", "open"]))
        .env("FUB_VAULT", banco.dove("altro"))
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    assert!(String::from_utf8_lossy(&output.stdout).contains("altro"));
}

/// Il valore dimenticato prima di un'opzione che il comando non ha, e
/// un'opzione con un trattino solo al posto del nome.
#[test]
fn un_opzione_di_un_altro_comando_non_diventa_un_valore() {
    let banco = Banco::nuovo();
    for riga in [
        "capture --title X --text x --note --force",
        "capture --title X --text x --folder --recursive",
        "capture --title X --note n.md --text --recursive",
        "write -force --text x",
    ] {
        let output = banco.cli(&riga.split(' ').collect::<Vec<_>>());
        assert_eq!(output.status.code(), Some(2), "{riga}: {output:?}");
        assert!(errori(&output).contains(", non `-"), "{riga}: {output:?}");
        assert_eq!(banco.note("v"), ["a.md"], "{riga}");
    }
}

/// Il documento dimenticato: l'opzione dopo diventava il nome della nota.
#[test]
fn un_opzione_non_diventa_il_nome_della_nota() {
    let banco = Banco::nuovo();
    for riga in [
        &["write", "--dry-run", "--text", "x"][..],
        &["write", "--force", "--text", "x"],
        &["write", "--text", "x"],
        &["write", "--ignota", "--text", "x"],
        &["write", "-n", "--text", "x"],
        &["write", "-f=json", "--text", "x"],
        &["write"],
        &["write", "--"],
    ] {
        let output = banco.cli(riga);
        assert_eq!(output.status.code(), Some(2), "{riga:?}: {output:?}");
        assert!(
            errori(&output).contains("write vuole un documento"),
            "{riga:?}: {output:?}"
        );
        assert_eq!(banco.note("v"), ["a.md"], "{riga:?}");
    }
    // Dopo `--` un nome può cominciare con dei trattini.
    let output = banco.cli(&["write", "--", "--nota.md", "--text", "x"]);
    assert!(output.status.success(), "{output:?}");
    assert_eq!(banco.letta("v/--nota.md"), "x");
    let output = banco.cli(&["create", "--", "--nuova", "--text", "y"]);
    assert!(output.status.success(), "{output:?}");
    assert_eq!(banco.letta("v/--nuova.md"), "y");
}

/// Chi legge l'uscita se n'è andato (`… | true`): si finisce in silenzio, col
/// codice delle shell per una pipe chiusa, e le righe dopo non partono.
#[cfg(unix)]
#[test]
fn un_uscita_chiusa_finisce_in_silenzio() {
    let banco = Banco::nuovo();
    std::fs::write(banco.dove("righe"), "files\nwrite n.md --text x\n").unwrap();
    for args in [
        &["repl"][..],
        &["--format", "json", "files"],
        &["help"],
        &["completion", "zsh"],
        &["--format", "json", "componenti"],
    ] {
        let (chiusa, uscita) = std::os::unix::net::UnixStream::pair().unwrap();
        drop(chiusa);
        let output = banco
            .comando(args)
            .stdin(std::fs::File::open(banco.dove("righe")).unwrap())
            .stdout(std::os::fd::OwnedFd::from(uscita))
            .output()
            .unwrap();
        assert_eq!(errori(&output), "", "{args:?}");
        assert_eq!(output.status.code(), Some(141), "{args:?}");
    }
    assert_eq!(banco.note("v"), ["a.md"]);
}

/// Un altro errore di scrittura, un disco pieno, si dice ancora.
#[cfg(target_os = "linux")]
#[test]
fn un_disco_pieno_si_dice() {
    let banco = Banco::nuovo();
    let output = banco
        .comando(&["--format", "json", "files"])
        .stdout(std::fs::File::create("/dev/full").unwrap())
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(errori(&output).contains("stdout"), "{output:?}");
}

/// Una riga che non è UTF-8 chiudeva la sessione con 0, e le righe dopo
/// restavano da fare senza che nessuno lo dicesse.
#[test]
fn una_riga_che_non_e_utf8_si_dice_e_le_altre_partono() {
    let banco = Banco::nuovo();
    let output = banco.repl(b"# prima\nwrite n.md --text \xe8\nwrite dopo.md --text fatto\n");
    assert!(errori(&output).contains("riga 2"), "{output:?}");
    assert_eq!(banco.note("v"), ["a.md", "dopo.md"]);
    assert_eq!(output.status.code(), Some(1), "{output:?}");
}

/// `-f json` vale anche per l'errore di una riga che non si legge.
#[test]
fn il_formato_vale_anche_per_gli_errori_di_lettura() {
    let banco = Banco::nuovo();
    for formato in [
        &["-f", "json"][..],
        &["-f=json"],
        &["--format", "json"],
        &["--format=json"],
        &["-f", "text", "-f", "json"],
    ] {
        for prima in [true, false] {
            let sbagliata = ["files", "--ignota"];
            let args: Vec<&str> = if prima {
                formato.iter().chain(&sbagliata).copied().collect()
            } else {
                sbagliata.iter().chain(formato).copied().collect()
            };
            let output = banco.cli(&args);
            assert_eq!(output.status.code(), Some(2), "{args:?}");
            let errore: serde_json::Value = serde_json::from_slice(&output.stderr)
                .unwrap_or_else(|_| panic!("{args:?}: {output:?}"));
            assert_eq!(errore["kind"], "bad_args", "{args:?}");
        }
    }
}

/// `--offset` da solo salta le prime e dà tutte le altre: si ignorava.
#[test]
fn offset_senza_limit_salta_le_prime() {
    let banco = Banco::nuovo();
    for nome in ["b.md", "c.md"] {
        std::fs::write(banco.dove("v").join(nome), "intatta").unwrap();
    }
    for comando in [&["files"][..], &["search", "intatta"], &["query"]] {
        let elenco = |finestra: &[&str]| -> Vec<serde_json::Value> {
            let mut args = vec!["--format", "json"];
            args.extend_from_slice(finestra);
            args.extend_from_slice(comando);
            let output = banco.cli(&args);
            assert!(output.status.success(), "{comando:?}: {output:?}");
            let letto: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
            letto["data"]["items"].as_array().unwrap().clone()
        };
        let tutte = elenco(&[]);
        assert_eq!(tutte.len(), 3, "{comando:?}");
        assert_eq!(elenco(&["--offset", "1"]), tutte[1..], "{comando:?}");
        assert!(elenco(&["--offset", "9"]).is_empty(), "{comando:?}");
    }
}

/// Più modifiche in una riga si leggono tutte prima di scriverne una, e se una
/// si rifiuta il messaggio dice quali sono già nel file.
#[test]
fn properties_dice_che_cosa_ha_gia_scritto() {
    let banco = Banco::nuovo();
    let output = banco.cli(&["properties", "a.md", "--set", "uno=1", "--set", "=2"]);
    assert_eq!(output.status.code(), Some(2), "{output:?}");
    assert_eq!(banco.letta("v/a.md"), "intatta", "la prima si è scritta");

    // Una chiave scritta come `? due` si legge, ma non si riscrive.
    std::fs::write(banco.dove("v/b.md"), "---\n? due\n: 1\n---\n").unwrap();
    let output = banco.cli(&["properties", "b.md", "--set", "uno=1", "--set", "due=2"]);
    assert!(!output.status.success(), "{output:?}");
    assert!(banco.letta("v/b.md").contains("uno: 1"), "{output:?}");
    let detto = errori(&output);
    assert!(
        detto.contains("Già scritto prima di questo: impostare `uno`"),
        "{detto}"
    );
}

/// Una prova di `login` e di `mfa` non parla con il server e non salva niente:
/// apriva l'accesso, e creava l'account se non c'era.
#[test]
fn login_in_prova_non_parla_con_nessuno() {
    let banco = Banco::nuovo();
    let password = banco.dove("password");
    std::fs::write(&password, "una password lunga abbastanza\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&password, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    let ascolto = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    ascolto.set_nonblocking(true).unwrap();
    let base = format!("http://{}", ascolto.local_addr().unwrap());
    let prova = |args: &[&str]| {
        banco
            .comando(&["--format", "json", "--dry-run"])
            .args(args)
            .env("FUB_SERVICES_URL", &base)
            .env("FUB_SERVICES_TOKEN", "un-token")
            .env_remove("FUB_SERVICES_TOKEN_FILE")
            .stdin(std::process::Stdio::null())
            .output()
            .unwrap()
    };
    let password = testo(&password);
    for args in [
        &["login", "io@esempio.it", "--password-file", password][..],
        &[
            "login",
            "io@esempio.it",
            "--password-file",
            password,
            "--enroll",
        ],
        &["mfa", "--enroll"],
    ] {
        let output = prova(args);
        assert!(output.status.success(), "{args:?}: {output:?}");
        let letto: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(letto["data"]["dry_run"], true, "{args:?}: {letto}");
        assert!(ascolto.accept().is_err(), "{args:?} ha chiamato il server");
        for nome in ["services-token", "mfa-secret"] {
            assert!(!banco.dove("config").join(nome).exists(), "{args:?} {nome}");
        }
    }
}

/// `capture` in una sessione aperta con `--vault` scrive in quel vault, anche
/// se la riga lo ripete.
#[test]
fn capture_scrive_nel_vault_della_sessione() {
    let banco = Banco::nuovo();
    let v = banco.dove("v");
    let output = banco.repl(format!(
        "capture --title X --text una --note b.md\n\
         capture --title X --text due --note c.md --vault {}\n",
        testo(&v)
    ));
    assert_eq!(banco.note("v"), ["a.md", "b.md", "c.md"], "{output:?}");
    assert_eq!(banco.note("altro"), ["a.md"], "{output:?}");
}
