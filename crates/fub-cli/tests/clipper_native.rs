use fub_host::automation::{
    read_nm_frame, write_nm_frame, CaptureEnvelope, CaptureMode, CapturePayloadV1, CaptureTarget,
    NmRequest, NmResponse, PairEntry,
};
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

fn capture() -> NmRequest {
    NmRequest {
        kind: "fub-capture-v1".into(),
        v: 1,
        envelope: CaptureEnvelope {
            nonce: "native-cli-gate".into(),
            origin: "clipper-extension".into(),
            extension_id: Some("clipper@fub.local".into()),
            timestamp_ms: Some(1),
        },
        payload: CapturePayloadV1 {
            v: 1,
            title: "Private".into(),
            markdown: "bytes".into(),
            source_url: None,
            properties: None,
            target: CaptureTarget {
                mode: CaptureMode::Create,
                vault: Some("vault-A".into()),
                folder: Some("Clips".into()),
                note: None,
            },
        },
    }
}

fn host_frames(config: &std::path::Path, frames: &[Vec<u8>]) -> Vec<NmResponse> {
    let mut child = Command::new(env!("CARGO_BIN_EXE_fub-clipper-host"))
        .env("FUB_CONFIG_DIR", config)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn actual native host");
    let mut input = child.stdin.take().unwrap();
    for frame in frames {
        write_nm_frame(&mut input, frame).unwrap();
    }
    drop(input);
    let mut output = child.stdout.take().unwrap();
    let replies: Vec<NmResponse> = frames
        .iter()
        .map(|_| {
            let bytes = read_nm_frame(&mut output).expect("one framed reply per request");
            serde_json::from_slice(&bytes).expect("structured native reply")
        })
        .collect();
    let mut remainder = Vec::new();
    output.read_to_end(&mut remainder).unwrap();
    assert!(remainder.is_empty(), "stdout is frames only");
    assert!(child.wait().unwrap().success());
    replies
}

#[test]
fn native_host_denies_unpaired_and_wrong_scope_before_any_vault_write() {
    let tmp = tempfile::tempdir().unwrap();
    let request = serde_json::to_vec(&capture()).unwrap();
    let denied = host_frames(tmp.path(), &[request.clone(), request.clone()]);
    assert!(denied
        .iter()
        .all(|r| !r.ok && r.needs_pairing == Some(true)));
    let pair = PairEntry {
        extension_id: "clipper@fub.local".into(),
        vault: Some("different-vault".into()),
        folder: Some("Clips".into()),
    };
    std::fs::write(
        tmp.path().join("clipper-pairing.json"),
        serde_json::json!({ "pairs": [pair] }).to_string(),
    )
    .unwrap();
    let denied = host_frames(tmp.path(), &[request]);
    assert!(!denied[0].ok);
    assert_eq!(denied[0].needs_pairing, Some(true));
}

#[test]
fn paired_native_capture_writes_through_the_host_command() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir(&vault).unwrap();
    let vault_name = vault.to_str().unwrap().to_string();
    let pairing = tmp.path().join("clipper-pairing.json");
    std::fs::write(
        &pairing,
        serde_json::json!({ "pairs": [{ "extension_id": "clipper@fub.local",
            "vault": vault_name, "folder": "Clips" }] })
        .to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&pairing, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    let mut request = capture();
    request.payload.target.vault = Some(vault_name);
    request.payload.source_url = Some("https://example.com/p".into());
    request.payload.properties = Some(
        serde_json::json!({ "fonte": "web" })
            .as_object()
            .unwrap()
            .clone(),
    );
    let frame = serde_json::to_vec(&request).unwrap();
    let replies = host_frames(tmp.path(), &[frame.clone(), frame]);
    assert!(replies[0].ok, "{:?}", replies[0]);
    let text = std::fs::read_to_string(vault.join("Clips/Private.md")).unwrap();
    assert!(
        text.starts_with("---\n"),
        "le proprietà nascono con la nota: {text:?}"
    );
    assert!(text.contains("fonte: web"), "{text:?}");
    assert!(text.contains("\n# Private\n\nbytes\n\n"), "{text:?}");
    assert!(
        text.trim_end().ends_with("https://example.com/p"),
        "{text:?}"
    );

    // La stessa cattura una seconda volta è un conflitto, non un duplicato.
    assert!(!replies[1].ok);
    assert_eq!(replies[1].kind.as_deref(), Some("conflict"));
    assert_eq!(
        std::fs::read_to_string(vault.join("Clips/Private.md")).unwrap(),
        text
    );
}

#[test]
fn native_host_rejects_wrong_kind_and_invalid_utf8_without_echoing_untrusted_data() {
    let tmp = tempfile::tempdir().unwrap();
    let mut wrong = capture();
    wrong.kind = "note.delete".into();
    let frames = [serde_json::to_vec(&wrong).unwrap(), vec![0xff, 0xfe]];
    let replies = host_frames(tmp.path(), &frames);
    assert!(replies
        .iter()
        .all(|r| !r.ok && r.kind.as_deref() == Some("bad_args")));
    assert!(replies
        .iter()
        .all(|r| !r.message.as_deref().unwrap_or("").contains("Private")));
}

#[test]
fn paired_native_attachment_verifies_digest_before_writing_bytes() {
    use base64::Engine as _;
    use fub_host::automation::{
        AttachmentMeta, NmAttachmentBegin, NmAttachmentChunk, NmAttachmentCommit,
        NM_ATTACHMENT_BEGIN_KIND, NM_ATTACHMENT_CHUNK_KIND, NM_ATTACHMENT_COMMIT_KIND,
    };

    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir(&vault).unwrap();
    let vault_name = vault.to_str().unwrap().to_string();
    let pairing = tmp.path().join("clipper-pairing.json");
    std::fs::write(
        &pairing,
        serde_json::json!({ "pairs": [{ "extension_id": "clipper@fub.local",
            "vault": vault_name, "folder": "Clips" }] })
        .to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&pairing, std::fs::Permissions::from_mode(0o600)).unwrap();
    }

    let mut child = Command::new(env!("CARGO_BIN_EXE_fub-clipper-host"))
        .env("FUB_CONFIG_DIR", tmp.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut output = child.stdout.take().unwrap();
    let target = CaptureTarget {
        mode: CaptureMode::Create,
        vault: Some(vault.to_str().unwrap().into()),
        folder: Some("Clips".into()),
        note: None,
    };
    let envelope = capture().envelope;
    let valid_digest = ring::digest::digest(&ring::digest::SHA256, b"right");
    let begin = NmAttachmentBegin {
        kind: NM_ATTACHMENT_BEGIN_KIND.into(),
        v: 1,
        envelope: envelope.clone(),
        target,
        attachment: AttachmentMeta {
            name: "image.png".into(),
            sha256: valid_digest
                .as_ref()
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect(),
            bytes: 5,
        },
    };
    write_nm_frame(&mut input, &serde_json::to_vec(&begin).unwrap()).unwrap();
    let begun: serde_json::Value =
        serde_json::from_slice(&read_nm_frame(&mut output).unwrap()).unwrap();
    assert_eq!(begun["ok"], true, "must open actual paired vault: {begun}");
    let transfer_id = begun["transfer_id"].as_str().unwrap().to_string();

    let chunk = NmAttachmentChunk {
        kind: NM_ATTACHMENT_CHUNK_KIND.into(),
        v: 1,
        envelope: envelope.clone(),
        transfer_id: transfer_id.clone(),
        index: 0,
        data: base64::engine::general_purpose::STANDARD.encode(b"wrong"),
    };
    write_nm_frame(&mut input, &serde_json::to_vec(&chunk).unwrap()).unwrap();
    let accepted: serde_json::Value =
        serde_json::from_slice(&read_nm_frame(&mut output).unwrap()).unwrap();
    assert_eq!(accepted["ok"], true);
    let commit = NmAttachmentCommit {
        kind: NM_ATTACHMENT_COMMIT_KIND.into(),
        v: 1,
        envelope,
        transfer_id,
    };
    write_nm_frame(&mut input, &serde_json::to_vec(&commit).unwrap()).unwrap();
    let rejected: serde_json::Value =
        serde_json::from_slice(&read_nm_frame(&mut output).unwrap()).unwrap();
    assert_eq!(rejected["ok"], false);
    assert_eq!(rejected["kind"], "bad_args");
    assert!(
        !vault.join("Clips/image.png").exists(),
        "digest mismatch must not write an attachment"
    );
    let mut retry = begin;
    retry.envelope.nonce = "native-cli-success".into();
    write_nm_frame(&mut input, &serde_json::to_vec(&retry).unwrap()).unwrap();
    let begun: serde_json::Value =
        serde_json::from_slice(&read_nm_frame(&mut output).unwrap()).unwrap();
    assert_eq!(
        begun["ok"], true,
        "retry on the same authenticated native port: {begun}"
    );
    let transfer_id = begun["transfer_id"].as_str().unwrap().to_string();
    let chunk = NmAttachmentChunk {
        kind: NM_ATTACHMENT_CHUNK_KIND.into(),
        v: 1,
        envelope: retry.envelope.clone(),
        transfer_id: transfer_id.clone(),
        index: 0,
        data: base64::engine::general_purpose::STANDARD.encode(b"right"),
    };
    write_nm_frame(&mut input, &serde_json::to_vec(&chunk).unwrap()).unwrap();
    let accepted: serde_json::Value =
        serde_json::from_slice(&read_nm_frame(&mut output).unwrap()).unwrap();
    assert_eq!(accepted["ok"], true);
    let commit = NmAttachmentCommit {
        kind: NM_ATTACHMENT_COMMIT_KIND.into(),
        v: 1,
        envelope: retry.envelope,
        transfer_id,
    };
    write_nm_frame(&mut input, &serde_json::to_vec(&commit).unwrap()).unwrap();
    let written: serde_json::Value =
        serde_json::from_slice(&read_nm_frame(&mut output).unwrap()).unwrap();
    assert_eq!(
        written["ok"], true,
        "verified bytes must be written: {written}"
    );
    drop(input);
    assert!(child.wait().unwrap().success());
    assert_eq!(
        std::fs::read(vault.join("Clips/image.png")).unwrap(),
        b"right"
    );
}

// I profili di `~/.mozilla` e `~/.config/chromium` sono di Linux: su macOS
// le cartelle stanno sotto `Library/Application Support`.
#[cfg(target_os = "linux")]
#[test]
fn native_install_writes_the_manifest_only_where_the_browser_is_and_only_with_yes() {
    let home = tempfile::tempdir().unwrap();
    let config = home.path().join("config");
    std::fs::create_dir_all(home.path().join(".mozilla")).unwrap();
    std::fs::create_dir_all(home.path().join(".config/chromium")).unwrap();
    let run = |args: &[&str]| {
        let out = Command::new(env!("CARGO_BIN_EXE_fub-cli"))
            .env("HOME", home.path())
            .env_remove("FUB_CONFIG_DIR")
            .args(["--format", "json", "--config-dir", config.to_str().unwrap()])
            .args(args)
            .output()
            .unwrap();
        // Gli errori vanno su stderr, sempre in JSON.
        let bytes = if out.stdout.is_empty() {
            &out.stderr
        } else {
            &out.stdout
        };
        let value: serde_json::Value = serde_json::from_slice(bytes).unwrap_or_else(|_| {
            panic!(
                "json: {} {}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            )
        });
        (out.status.code(), value)
    };
    let firefox = home
        .path()
        .join(".mozilla/native-messaging-hosts/local.fub.clipper.json");

    // Senza --yes dice soltanto dove.
    let (code, plan) = run(&["native-install", "--extension-id", "clipper@fub.local"]);
    assert_eq!(code, Some(0), "{plan}");
    assert_eq!(plan["data"]["applied"], false);
    assert_eq!(plan["data"]["targets"][0]["status"], "would_write");
    assert_eq!(plan["data"]["targets"].as_array().unwrap().len(), 1);
    assert!(!firefox.exists());

    // Con --yes lo scrive, per il solo Firefox: l'id non è di Chromium.
    let (code, done) = run(&[
        "native-install",
        "--extension-id",
        "clipper@fub.local",
        "--yes",
    ]);
    assert_eq!(code, Some(0), "{done}");
    assert_eq!(done["data"]["targets"][0]["status"], "written");
    let written: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&firefox).unwrap()).unwrap();
    assert_eq!(written["allowed_extensions"][0], "clipper@fub.local");
    assert!(std::path::Path::new(written["path"].as_str().unwrap()).is_file());
    assert!(!home
        .path()
        .join(".config/chromium/NativeMessagingHosts")
        .exists());

    // Un id Firefox per Chrome è un errore d'uso, non un manifest inutile.
    let (code, _) = run(&[
        "native-install",
        "--extension-id",
        "clipper@fub.local",
        "--browser",
        "chrome",
        "--yes",
    ]);
    assert_eq!(code, Some(2));

    // Un file d'altri resta com'è; il nostro si toglie.
    let chromium = home
        .path()
        .join(".config/chromium/NativeMessagingHosts/local.fub.clipper.json");
    std::fs::create_dir_all(chromium.parent().unwrap()).unwrap();
    std::fs::write(&chromium, br#"{"name":"altro"}"#).unwrap();
    let id = "abcdefghijklmnopabcdefghijklmnop";
    let (_, foreign) = run(&["native-install", "--extension-id", id, "--yes"]);
    assert_eq!(foreign["data"]["targets"][0]["status"], "skipped_foreign");
    assert_eq!(std::fs::read(&chromium).unwrap(), br#"{"name":"altro"}"#);
    let (code, removed) = run(&[
        "native-install",
        "--extension-id",
        "clipper@fub.local",
        "--uninstall",
        "--yes",
    ]);
    assert_eq!(code, Some(0), "{removed}");
    assert_eq!(removed["data"]["targets"][0]["status"], "removed");
    assert!(!firefox.exists());
}

#[test]
fn with_the_app_holding_the_vault_the_native_capture_is_written_by_the_app() {
    let tmp = tempfile::tempdir().unwrap();
    let vault = tmp.path().join("vault");
    std::fs::create_dir(&vault).unwrap();
    let vault_name = vault.to_str().unwrap().to_string();
    let pairing = tmp.path().join("clipper-pairing.json");
    std::fs::write(
        &pairing,
        serde_json::json!({ "pairs": [{ "extension_id": "clipper@fub.local",
            "vault": vault_name, "folder": "Clips" }] })
        .to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&pairing, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    // L'app: tiene il vault e ascolta sul canale di controllo.
    let config = camino::Utf8Path::from_path(tmp.path()).unwrap();
    let app = std::sync::Arc::new(fub_host::Host::without_watcher().with_config_dir(config));
    app.open(camino::Utf8Path::from_path(&vault).unwrap())
        .unwrap();
    let served = std::sync::Arc::clone(&app);
    let server = fub_host::control::ControlServer::start(config, move |call| {
        fub_host::control::answer(&served, call)
    })
    .unwrap();

    let mut request = capture();
    request.payload.target.vault = Some(vault_name);
    let replies = host_frames(tmp.path(), &[serde_json::to_vec(&request).unwrap()]);
    assert!(replies[0].ok, "{:?}", replies[0]);
    let doc = fub_host::doc_id("Clips/Private.md").unwrap();
    let (source, _) = app.read_document(None, &doc).unwrap();
    assert!(source.contains("# Private\n\nbytes\n"), "{source:?}");
    drop(server);
}

/// Un vault con una nota nella cartella accoppiata e una fuori, e il pairing
/// dato. Con `settings`, impostazioni già scritte.
struct Paired {
    tmp: tempfile::TempDir,
    vault: std::path::PathBuf,
}

impl Paired {
    fn new(folder: Option<&str>, settings: &[(&str, &str)]) -> Paired {
        let tmp = tempfile::tempdir().unwrap();
        let vault = tmp.path().join("vault");
        for (note, text) in [
            ("Clips/Dentro.md", "Dentro.\n"),
            ("Altra/Diario.md", "Segreto.\n"),
        ] {
            let path = vault.join(note);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        let pairing = tmp.path().join("clipper-pairing.json");
        let mut pair = serde_json::json!({ "extension_id": "clipper@fub.local", "vault": vault });
        if let Some(folder) = folder {
            pair["folder"] = folder.into();
        }
        std::fs::write(&pairing, serde_json::json!({ "pairs": [pair] }).to_string()).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&pairing, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        let paired = Paired { tmp, vault };
        if !settings.is_empty() {
            let host = paired.host();
            for (key, value) in settings {
                host.set_setting_for_user(
                    None,
                    key,
                    fub_abi::settings::SettingValue::Text((*value).into()),
                )
                .unwrap();
            }
            host.close_vault(camino::Utf8Path::from_path(&paired.vault).unwrap())
                .unwrap();
        }
        paired
    }

    /// L'host dell'app, col vault aperto.
    fn host(&self) -> fub_host::Host {
        let host = fub_host::Host::without_watcher()
            .with_config_dir(camino::Utf8Path::from_path(self.tmp.path()).unwrap());
        host.open(camino::Utf8Path::from_path(&self.vault).unwrap())
            .unwrap();
        host
    }

    fn ask(&self, mode: CaptureMode, folder: Option<&str>, note: Option<&str>) -> NmResponse {
        let mut request = capture();
        request.payload.target = CaptureTarget {
            mode,
            vault: Some(self.vault.to_str().unwrap().into()),
            folder: folder.map(str::to_string),
            note: note.map(str::to_string),
        };
        host_frames(self.tmp.path(), &[serde_json::to_vec(&request).unwrap()])
            .pop()
            .unwrap()
    }

    /// Ogni nota del vault col suo testo, senza seguire i collegamenti.
    fn notes(&self) -> std::collections::BTreeMap<String, String> {
        let mut notes = std::collections::BTreeMap::new();
        let mut folders = vec![self.vault.clone()];
        while let Some(folder) = folders.pop() {
            for entry in std::fs::read_dir(folder).unwrap() {
                let entry = entry.unwrap();
                let path = entry.path();
                if entry.file_name() == ".fub" {
                    continue;
                }
                let kind = entry.file_type().unwrap();
                if kind.is_dir() {
                    folders.push(path);
                } else if kind.is_file() {
                    let name = path.strip_prefix(&self.vault).unwrap();
                    notes.insert(
                        name.to_str().unwrap().replace('\\', "/"),
                        std::fs::read_to_string(&path).unwrap(),
                    );
                }
            }
        }
        notes
    }

    /// La richiesta è rifiutata dicendo qual è la cartella, e il vault resta
    /// com'era.
    fn refuses(&self, mode: CaptureMode, folder: Option<&str>, note: Option<&str>) {
        let asked = format!("{mode:?} folder={folder:?} note={note:?}");
        let before = self.notes();
        let reply = self.ask(mode, folder, note);
        assert_eq!(self.notes(), before, "{asked}: {reply:?}");
        assert!(!reply.ok, "{asked}: {reply:?}");
        assert_eq!(reply.kind.as_deref(), Some("denied"), "{asked}: {reply:?}");
        let message = reply.message.unwrap();
        assert!(message.contains("«Clips»"), "{asked}: {message}");
        assert!(!message.contains("Diario"), "{asked}: {message}");
        assert_eq!(
            reply.needs_pairing, None,
            "{asked}: accoppiare di nuovo non servirebbe"
        );
    }
}

#[test]
fn a_paired_folder_holds_whichever_field_names_the_note() {
    use CaptureMode::{Append, Create, Daily, Prepend};
    let paired = Paired::new(Some("Clips"), &[]);
    for mode in [Append, Prepend] {
        paired.refuses(mode, Some("Clips"), Some("Altra/Diario.md"));
        paired.refuses(mode, None, Some("Altra\\Diario.md"));
        // Una nota che non c'è riceve la stessa risposta di una che c'è.
        paired.refuses(mode, Some("Clips"), Some("Altra/Nessuna.md"));
    }
    paired.refuses(Daily, Some("Clips"), Some("Clips/Dentro.md"));
    paired.refuses(Create, None, None);
    paired.refuses(Create, None, Some("Altra/Nuova"));
    paired.refuses(Create, Some("clips"), None);
    paired.refuses(Create, Some("ClipsAltre"), None);
    let climbing = paired.ask(Create, Some("Clips/../Altra"), None);
    assert_eq!(climbing.kind.as_deref(), Some("bad_args"), "{climbing:?}");

    // Dentro la cartella tutto resta possibile, comunque la si scriva.
    for (mode, folder, note) in [
        (Append, None, Some("Clips/Dentro.md")),
        (Append, Some("Altra"), Some("/Clips\\Dentro.md")),
        (Create, Some("/Clips"), None),
        (Create, Some("Clips"), Some("Sotto/Nuova")),
        (Create, None, Some("Clips/Diretta")),
    ] {
        let reply = paired.ask(mode, folder, note);
        assert!(reply.ok, "folder={folder:?} note={note:?}: {reply:?}");
    }
    let notes = paired.notes();
    for note in [
        "Clips/Private.md",
        "Clips/Sotto/Nuova.md",
        "Clips/Diretta.md",
    ] {
        assert!(notes[note].contains("bytes"), "{note}");
    }
    assert_eq!(notes["Clips/Dentro.md"].matches("bytes").count(), 2);
    assert_eq!(notes["Altra/Diario.md"], "Segreto.\n");
}

#[test]
fn the_paired_folder_is_judged_on_the_note_that_would_be_written() {
    // La giornaliera e la cartella delle note nuove le decidono le
    // impostazioni: se cadono nella cartella accoppiata, si scrive.
    let paired = Paired::new(
        Some("Clips"),
        &[
            ("daily.folder", "Clips/Giorni"),
            ("files.new-note-folder", "Clips"),
        ],
    );
    for (mode, folder) in [(CaptureMode::Daily, None), (CaptureMode::Create, None)] {
        let reply = paired.ask(mode, folder, None);
        assert!(reply.ok, "{mode:?}: {reply:?}");
    }
    let notes = paired.notes();
    assert!(notes["Clips/Private.md"].contains("bytes"));
    assert!(
        notes.keys().any(|name| name.starts_with("Clips/Giorni/")),
        "{:?}",
        notes.keys()
    );
    assert!(notes
        .keys()
        .all(|name| name.starts_with("Clips/") || name == "Altra/Diario.md"));
}

#[cfg(unix)]
#[test]
fn a_link_inside_the_paired_folder_does_not_lead_out_of_it() {
    let paired = Paired::new(Some("Clips"), &[]);
    std::os::unix::fs::symlink("../Altra", paired.vault.join("Clips/ponte")).unwrap();
    paired.refuses(CaptureMode::Append, None, Some("Clips/ponte/Diario.md"));
    paired.refuses(CaptureMode::Create, Some("Clips/ponte"), None);
    // Porta dove ancora non c'è niente: il posto non si sa dire, e non è dentro.
    std::os::unix::fs::symlink("../Altra/Nuova", paired.vault.join("Clips/rotto")).unwrap();
    paired.refuses(CaptureMode::Create, Some("Clips/rotto"), None);
}

/// Il nome del collegamento come lo scriverebbe la nota nuova: con uno spazio
/// ai bordi o con l'accento scomposto è un'altra parola per chi lo legge, e lo
/// stesso posto per chi lo scrive.
#[cfg(unix)]
#[test]
fn a_link_is_followed_however_its_name_is_spelled() {
    use CaptureMode::{Append, Create};
    let paired = Paired::new(Some("Clips"), &[]);
    for link in ["ponte", "caf\u{e9}"] {
        std::os::unix::fs::symlink("../Altra", paired.vault.join("Clips").join(link)).unwrap();
    }
    for bridge in ["Clips/ ponte", "Clips/ponte ", "Clips/cafe\u{301}"] {
        // Una nota che fuori c'è e una che non c'è: la stessa risposta.
        for name in ["Diario", "Nuova"] {
            paired.refuses(Create, None, Some(&format!("{bridge}/{name}")));
        }
        paired.refuses(Create, Some(bridge), None);
    }
    paired.refuses(Append, None, Some("Clips/ponte/Diario.md"));
}

#[test]
fn an_existing_note_is_opened_by_the_name_it_has_on_disk() {
    let paired = Paired::new(Some("Clips"), &[]);
    let note = "Clips/ sotto/cafe\u{301}.md";
    std::fs::create_dir(paired.vault.join("Clips/ sotto")).unwrap();
    std::fs::write(paired.vault.join(note), "Vecchia.\n").unwrap();
    let reply = paired.ask(CaptureMode::Append, None, Some(note));
    assert!(reply.ok, "{reply:?}");
    let text = std::fs::read_to_string(paired.vault.join(note)).unwrap();
    assert!(
        text.contains("Vecchia.") && text.contains("bytes"),
        "{text}"
    );
}

#[test]
fn a_refusal_never_names_the_note_outside() {
    // Un formato che non dà un nome: l'errore del comando lo direbbe.
    let paired = Paired::new(Some("Clips"), &[("daily.format", "[Segreta:]YYYY")]);
    let before = paired.notes();
    let reply = paired.ask(CaptureMode::Daily, None, None);
    assert!(!reply.ok, "{reply:?}");
    assert!(!reply.message.unwrap().contains("Segreta"));
    assert_eq!(paired.notes(), before);
}

#[test]
fn a_pairing_without_a_folder_writes_in_the_whole_vault() {
    for folder in [None, Some("")] {
        let paired = Paired::new(folder, &[]);
        for (mode, note) in [
            (CaptureMode::Append, Some("Altra/Diario.md")),
            (CaptureMode::Daily, None),
            (CaptureMode::Create, None),
        ] {
            let reply = paired.ask(mode, None, note);
            assert!(reply.ok, "{mode:?}: {reply:?}");
        }
        let notes = paired.notes();
        assert!(notes["Altra/Diario.md"].contains("bytes"));
        assert!(notes["Private.md"].contains("bytes"));
    }
}

#[test]
fn the_paired_folder_holds_when_the_app_writes() {
    let paired = Paired::new(Some("Clips"), &[]);
    let app = std::sync::Arc::new(paired.host());
    let served = std::sync::Arc::clone(&app);
    let config = camino::Utf8Path::from_path(paired.tmp.path()).unwrap();
    let server = fub_host::control::ControlServer::start(config, move |call| {
        fub_host::control::answer(&served, call)
    })
    .unwrap();
    paired.refuses(CaptureMode::Append, Some("Clips"), Some("Altra/Diario.md"));
    paired.refuses(CaptureMode::Daily, Some("Clips"), None);
    paired.refuses(CaptureMode::Create, None, None);
    let reply = paired.ask(CaptureMode::Append, None, Some("Clips/Dentro.md"));
    assert!(reply.ok, "{reply:?}");
    assert!(paired.notes()["Clips/Dentro.md"].contains("bytes"));
    drop(server);
}

#[test]
fn an_attachment_stays_in_the_paired_folder() {
    let paired = Paired::new(Some("Clips"), &[]);
    #[cfg(unix)]
    std::os::unix::fs::symlink("../Altra", paired.vault.join("Clips/ponte")).unwrap();
    let begin = |folder: Option<&str>| {
        let begin = fub_host::automation::NmAttachmentBegin {
            kind: fub_host::automation::NM_ATTACHMENT_BEGIN_KIND.into(),
            v: 1,
            envelope: capture().envelope,
            target: CaptureTarget {
                mode: CaptureMode::Create,
                vault: Some(paired.vault.to_str().unwrap().into()),
                folder: folder.map(str::to_string),
                note: None,
            },
            attachment: fub_host::automation::AttachmentMeta {
                name: "foto.png".into(),
                sha256: "a".repeat(64),
                bytes: 1,
            },
        };
        host_frames(paired.tmp.path(), &[serde_json::to_vec(&begin).unwrap()])
            .pop()
            .unwrap()
    };
    let mut outside = vec![None, Some("Altra"), Some("clips")];
    if cfg!(unix) {
        outside.push(Some("Clips/ponte"));
    }
    for folder in outside {
        let reply = begin(folder);
        assert!(!reply.ok, "{folder:?}: {reply:?}");
        assert_eq!(reply.kind.as_deref(), Some("denied"), "{folder:?}");
        assert!(reply.message.unwrap().contains("«Clips»"), "{folder:?}");
    }
    for folder in ["Clips", "/Clips", "Clips/Foto"] {
        let reply = begin(Some(folder));
        assert!(reply.ok, "{folder:?}: {reply:?}");
    }
}

/// Un host nativo a cui si parla un messaggio per volta.
#[cfg(unix)]
struct Port {
    child: std::process::Child,
    input: Option<std::process::ChildStdin>,
    output: std::process::ChildStdout,
}

#[cfg(unix)]
impl Port {
    fn open(config: &std::path::Path) -> Port {
        let mut child = Command::new(env!("CARGO_BIN_EXE_fub-clipper-host"))
            .env("FUB_CONFIG_DIR", config)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        Port {
            input: child.stdin.take(),
            output: child.stdout.take().unwrap(),
            child,
        }
    }

    fn send(&mut self, message: &impl serde::Serialize) {
        let frame = serde_json::to_vec(message).unwrap();
        write_nm_frame(self.input.as_mut().unwrap(), &frame).unwrap();
    }

    fn answer(&mut self) -> serde_json::Value {
        serde_json::from_slice(&read_nm_frame(&mut self.output).unwrap()).unwrap()
    }

    fn ask(&mut self, message: &impl serde::Serialize) -> serde_json::Value {
        self.send(message);
        self.answer()
    }
}

#[cfg(unix)]
impl Drop for Port {
    fn drop(&mut self) {
        self.input.take();
        let _ = self.child.wait();
    }
}

#[cfg(unix)]
#[test]
fn every_message_of_an_attachment_is_judged_on_the_file_it_will_write() {
    use base64::Engine as _;
    use fub_host::automation::{
        AttachmentMeta, NmAttachmentBegin, NmAttachmentChunk, NmAttachmentCommit,
        NM_ATTACHMENT_BEGIN_KIND, NM_ATTACHMENT_CHUNK_KIND, NM_ATTACHMENT_COMMIT_KIND,
    };
    let paired = Paired::new(Some("Clips"), &[]);
    let link = |name: &str| {
        std::os::unix::fs::symlink("../Altra", paired.vault.join("Clips").join(name)).unwrap();
    };
    link("ponte");
    link("caf\u{e9}");
    let envelope = capture().envelope;
    let digest = ring::digest::digest(&ring::digest::SHA256, b"right");
    let begin = |folder: &str| NmAttachmentBegin {
        kind: NM_ATTACHMENT_BEGIN_KIND.into(),
        v: 1,
        envelope: envelope.clone(),
        target: CaptureTarget {
            mode: CaptureMode::Create,
            vault: Some(paired.vault.to_str().unwrap().into()),
            folder: Some(folder.into()),
            note: None,
        },
        attachment: AttachmentMeta {
            name: "foto.png".into(),
            sha256: digest.as_ref().iter().map(|b| format!("{b:02x}")).collect(),
            bytes: 5,
        },
    };
    let refused = |reply: &serde_json::Value, step: &str| {
        assert_eq!(reply["ok"], false, "{step}: {reply}");
        assert_eq!(reply["kind"], "denied", "{step}: {reply}");
        let message = reply["message"].as_str().unwrap();
        assert!(message.contains("«Clips»"), "{step}: {message}");
        assert!(!paired.vault.join("Altra/foto.png").exists(), "{step}");
    };
    for folder in ["Clips/ ponte", "Clips/ponte ", "Clips/cafe\u{301}"] {
        refused(&Port::open(paired.tmp.path()).ask(&begin(folder)), folder);
    }

    // La cartella diventa un collegamento a metà del trasferimento: prima del
    // blocco, poi prima del commit.
    for (step, swapped) in ["blocco", "commit"].into_iter().zip(["uno", "due"]) {
        let mut port = Port::open(paired.tmp.path());
        let begun = port.ask(&begin(&format!("Clips/ {swapped}")));
        assert_eq!(begun["ok"], true, "{begun}");
        let id = begun["transfer_id"].as_str().unwrap().to_string();
        let chunk = NmAttachmentChunk {
            kind: NM_ATTACHMENT_CHUNK_KIND.into(),
            v: 1,
            envelope: envelope.clone(),
            transfer_id: id.clone(),
            index: 0,
            data: base64::engine::general_purpose::STANDARD.encode(b"right"),
        };
        if step == "blocco" {
            link(swapped);
            refused(&port.ask(&chunk), step);
            continue;
        }
        assert_eq!(port.ask(&chunk)["ok"], true);
        link(swapped);
        let commit = NmAttachmentCommit {
            kind: NM_ATTACHMENT_COMMIT_KIND.into(),
            v: 1,
            envelope: envelope.clone(),
            transfer_id: id,
        };
        refused(&port.ask(&commit), step);
    }
}

/// Quanto l'host aspetta un vault occupato prima di arrendersi, con un margine:
/// un rifiuto che arriva prima non ha aspettato il suo turno.
const HOST_WAITS: Duration = Duration::from_secs(4);

/// Manda le catture tutte insieme, ognuna da un host suo, e rimanda quelle che
/// hanno trovato il vault occupato, come fa chi usa l'estensione.
///
/// Su una macchina lenta la fila supera l'attesa dell'host, e il rifiuto è
/// lecito: ma deve aver aspettato, e di quella cattura non resta niente. Le note
/// si leggono a giro finito, quando nessuno scrive.
fn send_together(paired: &Paired, mut requests: Vec<NmRequest>) {
    let deadline = Instant::now() + Duration::from_secs(180);
    while !requests.is_empty() {
        let replies: Vec<(NmResponse, Duration)> = std::thread::scope(|scope| {
            let running: Vec<_> = requests
                .iter()
                .map(|request| {
                    let frame = serde_json::to_vec(request).unwrap();
                    scope.spawn(move || {
                        let start = Instant::now();
                        let mut replies = host_frames(paired.tmp.path(), &[frame]);
                        (replies.pop().unwrap(), start.elapsed())
                    })
                })
                .collect();
            running.into_iter().map(|one| one.join().unwrap()).collect()
        });
        let all: String = paired.notes().into_values().collect();
        let mut again = Vec::new();
        for (request, (reply, waited)) in requests.into_iter().zip(replies) {
            if reply.ok {
                continue;
            }
            assert_eq!(reply.kind.as_deref(), Some("conflict"), "{reply:?}");
            assert!(waited >= HOST_WAITS, "{waited:?}: {reply:?}");
            let text = &request.payload.markdown;
            assert!(!all.contains(text), "rifiutata ma scritta, {text}: {all}");
            again.push(request);
        }
        requests = again;
        assert!(
            requests.is_empty() || Instant::now() < deadline,
            "{} catture ancora rifiutate",
            requests.len()
        );
    }
}

#[test]
fn captures_that_find_the_vault_busy_wait_their_turn() {
    let paired = Paired::new(Some("Clips"), &[]);
    let texts: Vec<_> = (0..4).map(|n| format!("testo-{n}.")).collect();
    let requests = texts
        .iter()
        .map(|text| {
            let mut request = capture();
            request.payload.markdown = text.clone();
            request.payload.target = CaptureTarget {
                mode: CaptureMode::Append,
                vault: Some(paired.vault.to_str().unwrap().into()),
                folder: None,
                note: Some("Clips/Dentro.md".into()),
            };
            request
        })
        .collect();
    // Un altro programma ha il vault quando le catture partono, tutte insieme.
    let holder = paired.host();
    std::thread::scope(|scope| {
        scope.spawn(|| send_together(&paired, requests));
        std::thread::sleep(Duration::from_millis(700));
        drop(holder);
    });
    let note = &paired.notes()["Clips/Dentro.md"];
    for text in texts {
        assert_eq!(note.matches(&text).count(), 1, "{note}");
    }
}

#[test]
fn a_vault_that_stays_busy_is_a_conflict_after_a_short_wait() {
    let paired = Paired::new(Some("Clips"), &[]);
    let _holder = paired.host();
    let start = Instant::now();
    let reply = paired.ask(CaptureMode::Append, None, Some("Clips/Dentro.md"));
    let waited = start.elapsed();
    assert_eq!(reply.kind.as_deref(), Some("conflict"), "{reply:?}");
    assert!(waited.as_secs() >= 4, "{waited:?}");
    assert!(waited.as_secs() < 30, "{waited:?}");
}

/// La cattura giornaliera `title` in un vault, col testo che la riconosce.
fn daily(paired: &Paired, title: &str) -> NmRequest {
    let mut request = capture();
    request.payload.title = title.into();
    request.payload.markdown = format!("testo di {title}.");
    request.payload.target = CaptureTarget {
        mode: CaptureMode::Daily,
        vault: Some(paired.vault.to_str().unwrap().into()),
        folder: None,
        note: None,
    };
    request
}

/// Il quarto d'ora di adesso. La mezzanotte di ogni fuso cade su un suo bordo.
fn quarter() -> u64 {
    let now = std::time::SystemTime::now();
    let since = now.duration_since(std::time::UNIX_EPOCH).unwrap();
    since.as_secs() / 900
}

/// Ogni invio del browser è un processo nuovo, che apre il vault e trova
/// l'elenco delle note ancora da finire: la giornaliera che c'è sul disco è
/// quella, e nessuna cattura si perde.
#[test]
fn daily_captures_from_separate_hosts_all_land_in_the_one_note() {
    for (hosts, there_already) in [(2, false), (2, true), (4, true), (8, false), (8, true)] {
        let paired = Paired::new(Some("Clips"), &[("daily.folder", "Clips")]);
        let mut titles = Vec::new();
        let start = quarter();
        if there_already {
            // Una dopo l'altra, non insieme.
            for title in ["Prima-0", "Prima-1"] {
                send_together(&paired, vec![daily(&paired, title)]);
                titles.push(title.to_string());
            }
        }
        let together: Vec<_> = (0..hosts).map(|n| format!("Insieme-{n}")).collect();
        send_together(
            &paired,
            together.iter().map(|title| daily(&paired, title)).collect(),
        );
        titles.extend(together);
        let notes = paired.notes();
        // A cavallo della mezzanotte le giornaliere giuste sono due.
        let dated = |path: &&String| {
            let name = path.trim_start_matches("Clips/").trim_end_matches(".md");
            name.len() == 10 && name.bytes().all(|b| b.is_ascii_digit() || b == b'-')
        };
        let days = notes.keys().filter(dated).count();
        let most = if quarter() == start { 1 } else { 2 };
        assert!((1..=most).contains(&days), "{notes:#?}");
        assert_eq!(notes.len(), 2 + days, "una giornaliera sola: {notes:#?}");
        let all: String = notes.into_values().collect();
        for title in titles {
            assert_eq!(all.matches(&format!("# {title}\n")).count(), 1, "{all}");
            let text = format!("testo di {title}.");
            assert_eq!(all.matches(&text).count(), 1, "{all}");
        }
    }
}

/// Senza una cartella scelta il diario resta dove ci sono già le giornaliere,
/// anche quando chi cattura ha appena aperto il vault.
#[test]
fn a_new_host_does_not_split_the_diary() {
    for diary in ["Daily", "Giornaliere"] {
        let paired = Paired::new(None, &[]);
        let old = paired.vault.join(diary).join("2020-01-01.md");
        std::fs::create_dir_all(old.parent().unwrap()).unwrap();
        std::fs::write(old, "Vecchia.\n").unwrap();
        send_together(&paired, vec![daily(&paired, "Nuova")]);
        let notes = paired.notes();
        let doc = notes
            .iter()
            .find(|(_, text)| text.contains("# Nuova"))
            .unwrap()
            .0;
        assert!(doc.starts_with(&format!("{diary}/")), "{diary}: {doc}");
    }
}

/// Riscrive il file degli abbinamenti con queste voci dell'estensione.
fn pair_with(paired: &Paired, entries: &[serde_json::Value]) {
    let pairs: Vec<_> = entries
        .iter()
        .map(|entry| {
            let mut entry = entry.clone();
            entry["extension_id"] = "clipper@fub.local".into();
            entry
        })
        .collect();
    std::fs::write(
        paired.tmp.path().join("clipper-pairing.json"),
        serde_json::json!({ "pairs": pairs }).to_string(),
    )
    .unwrap();
}

/// Un abbinamento senza vault vale per i vault che Fub conosce, e nessun'altra
/// cartella diventa un vault perché la richiesta la nomina.
#[test]
fn a_pairing_without_a_vault_reaches_only_the_vaults_fub_knows() {
    for entry in [
        serde_json::json!({ "folder": "Clips" }),
        serde_json::json!({}),
    ] {
        let paired = Paired::new(None, &[]);
        pair_with(&paired, &[entry]);
        // Il vault lo conosce Fub da quando la CLI ci ha lavorato, senza app.
        let config = paired.tmp.path().to_str().unwrap();
        let mut ask = capture();
        ask.payload.target.vault = Some(paired.vault.to_str().unwrap().into());
        let frame = serde_json::to_vec(&ask).unwrap();
        let refused = host_frames(paired.tmp.path(), std::slice::from_ref(&frame));
        assert_eq!(refused[0].needs_pairing, Some(true), "{refused:?}");
        assert!(!paired.vault.join(".fub").exists(), "niente nasce prima");
        let out = Command::new(env!("CARGO_BIN_EXE_fub-cli"))
            .args(["--format", "json", "--config-dir", config, "--vault"])
            .arg(&paired.vault)
            .args(["read", "Clips/Dentro.md"])
            .output()
            .unwrap();
        assert!(out.status.success(), "{out:?}");
        let replies = host_frames(paired.tmp.path(), &[frame]);
        assert!(replies[0].ok, "{replies:?}");

        let elsewhere = paired.tmp.path().join("fuori");
        std::fs::create_dir(&elsewhere).unwrap();
        let before = paired.notes();
        for other in [paired.vault.join("Altra"), elsewhere] {
            for mode in [CaptureMode::Create, CaptureMode::Daily] {
                let mut ask = capture();
                ask.payload.target.vault = Some(other.to_str().unwrap().into());
                ask.payload.target.mode = mode;
                let reply = host_frames(paired.tmp.path(), &[serde_json::to_vec(&ask).unwrap()])
                    .pop()
                    .unwrap();
                assert!(!reply.ok, "{other:?}: {reply:?}");
                assert_eq!(reply.kind.as_deref(), Some("denied"), "{reply:?}");
                assert_eq!(reply.needs_pairing, Some(true), "{reply:?}");
                assert!(!other.join(".fub").exists(), "{other:?}");
                assert!(!other.join("Clips").exists(), "{other:?}");
            }
        }
        assert_eq!(paired.notes(), before);
    }
}

/// Una voce che non si capisce non dà niente, e non toglie niente alle altre.
#[test]
fn a_pairing_entry_that_is_not_understood_gives_nothing() {
    let vault = |paired: &Paired| serde_json::Value::from(paired.vault.to_str().unwrap());
    for wrong in [
        serde_json::json!({ "Folder": "Clips" }),
        serde_json::json!({ "folder": null }),
        serde_json::json!({ "folder": 3 }),
        serde_json::json!({ "vault": null }),
    ] {
        let paired = Paired::new(None, &[]);
        let mut entry = wrong.clone();
        if entry.get("vault").is_none() {
            entry["vault"] = vault(&paired);
        } else {
            // Il vault è conosciuto: a dire di no è la voce.
            drop(paired.host());
        }
        pair_with(&paired, std::slice::from_ref(&entry));
        let before = paired.notes();
        let reply = paired.ask(CaptureMode::Append, None, Some("Altra/Diario.md"));
        assert_eq!(reply.needs_pairing, Some(true), "{wrong}: {reply:?}");
        assert_eq!(paired.notes(), before, "{wrong}");

        let good = serde_json::json!({ "vault": vault(&paired), "folder": "Clips" });
        pair_with(&paired, &[entry, good]);
        paired.refuses(CaptureMode::Append, None, Some("Altra/Diario.md"));
        let reply = paired.ask(CaptureMode::Append, None, Some("Clips/Dentro.md"));
        assert!(reply.ok, "{wrong}: {reply:?}");
    }
}
