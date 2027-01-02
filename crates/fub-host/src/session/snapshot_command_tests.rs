use super::*;

/// Il permesso di chi non ha finestre di documento da tenere ferme.
fn nessuno() -> ReopenPermit {
    Box::new(())
}

fn fixture() -> (tempfile::TempDir, Utf8PathBuf, Utf8PathBuf, Host) {
    let dir = tempfile::tempdir().unwrap();
    let base = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    let root = base.join("vault");
    let outside = base.join("fuori");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(root.join("nota.md"), "uno\n").unwrap();
    std::fs::create_dir_all(root.join("allegati")).unwrap();
    std::fs::write(root.join("allegati/foto.png"), [0u8, 159, 146, 150]).unwrap();
    let host = Host::without_watcher();
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();
    let root = canonical(&root).unwrap();
    let outside = canonical(&outside).unwrap();
    (dir, root, outside, host)
}

#[test]
fn a_snapshot_goes_out_and_comes_back_leaving_the_replaced_state_in_a_backup() {
    let (_dir, root, outside, host) = fixture();
    let target = outside.join("snap");
    let args = serde_json::json!({ "target": target });

    let plan = host
        .invoke_user_command(None, SNAPSHOT_CREATE, args.clone(), InvokeMode::DryRun)
        .unwrap();
    assert!(matches!(plan.effect, CommandEffect::Plan(_)));
    assert!(!target.exists(), "la prova a vuoto non scrive");

    host.invoke_user_command(None, SNAPSHOT_CREATE, args, InvokeMode::Apply)
        .unwrap();
    assert!(target.join("manifest.json").is_file());
    // Il vault è di nuovo aperto e corrente: i comandi rispondono.
    assert!(host.commands(None).is_ok());

    std::fs::write(root.join("nota.md"), "due\n").unwrap();
    std::fs::write(root.join("nuova.md"), "dopo\n").unwrap();

    let backup = outside.join("prima-del-ripristino");
    let args = serde_json::json!({ "source": target, "backup": backup });
    let plan = host
        .invoke_user_command(None, SNAPSHOT_APPLY, args.clone(), InvokeMode::DryRun)
        .unwrap();
    assert!(matches!(plan.effect, CommandEffect::Plan(_)));
    assert_eq!(
        std::fs::read_to_string(root.join("nota.md")).unwrap(),
        "due\n"
    );

    let restored = host
        .invoke_user_command(None, SNAPSHOT_APPLY, args, InvokeMode::Apply)
        .unwrap();
    let CommandEffect::Custom { ns, .. } = restored.effect else {
        panic!("il ripristino dice alla shell di ricaricare")
    };
    assert_eq!(ns, fub_abi::ui::VAULT_RESTORED_NS);
    assert_eq!(
        std::fs::read_to_string(root.join("nota.md")).unwrap(),
        "uno\n"
    );
    assert!(!root.join("nuova.md").exists());
    assert_eq!(
        std::fs::read(root.join("allegati/foto.png")).unwrap(),
        [0u8, 159, 146, 150]
    );
    // Ciò che il ripristino ha sostituito non è perso: è nel backup.
    let saved = fub_kernel::snapshot::SnapshotBundle::read_from(&backup).unwrap();
    assert_eq!(saved.bytes("nota.md"), Some("due\n".as_bytes()));
    assert_eq!(saved.bytes("nuova.md"), Some("dopo\n".as_bytes()));
    assert!(host.commands(None).is_ok(), "il vault è riaperto");
}

#[test]
fn destinations_inside_the_vault_or_taken_are_refused_before_closing() {
    let (_dir, root, outside, host) = fixture();
    std::fs::create_dir(outside.join("occupata")).unwrap();
    for (target, expected) in [
        (root.join("dentro"), "bad"),
        (outside.join("occupata"), "exists"),
        (Utf8PathBuf::from("relativo/snap"), "bad"),
        (outside.join("manca/snap"), "missing"),
    ] {
        let err = host
            .invoke_user_command(
                None,
                SNAPSHOT_CREATE,
                serde_json::json!({ "target": target }),
                InvokeMode::Apply,
            )
            .unwrap_err();
        let ok = match expected {
            "bad" => matches!(err, PluginError::BadArgs(_)),
            "exists" => matches!(err, PluginError::AlreadyExists(_)),
            _ => matches!(err, PluginError::NotFound(_)),
        };
        assert!(ok, "{target}: {err:?}");
    }
    assert!(!root.join("dentro").exists());
    assert!(host.commands(None).is_ok(), "il vault non è stato chiuso");
}

#[test]
fn a_damaged_snapshot_is_refused_and_the_vault_keeps_its_content() {
    let (_dir, root, outside, host) = fixture();
    let target = outside.join("snap");
    host.invoke_user_command(
        None,
        SNAPSHOT_CREATE,
        serde_json::json!({ "target": target }),
        InvokeMode::Apply,
    )
    .unwrap();
    std::fs::write(target.join("payload/nota.md"), "manomesso\n").unwrap();
    std::fs::write(root.join("nota.md"), "attuale\n").unwrap();

    let err = host
        .invoke_user_command(
            None,
            SNAPSHOT_APPLY,
            serde_json::json!({ "source": target, "backup": outside.join("b") }),
            InvokeMode::Apply,
        )
        .unwrap_err();
    assert!(matches!(err, PluginError::BadArgs(_)), "{err:?}");
    let said = err.message().to_string();
    assert!(
        said.contains("nota.md") && !said.contains("host.snapshot"),
        "la frase nomina il file guasto: {said}"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("nota.md")).unwrap(),
        "attuale\n"
    );
    assert!(
        !outside.join("b").exists(),
        "nessun backup senza ripristino"
    );
    assert!(host.commands(None).is_ok());
}

/// Le chiusure e le aperture che gli abbonati ricevono, in ordine.
#[derive(Default)]
struct Openings {
    seen: std::sync::Mutex<Vec<(&'static str, String)>>,
    arrived: std::sync::Condvar,
}

impl EventSink for Openings {
    fn emit(&self, notice: &Notice, _vault: Option<&str>) -> Delivery {
        let seen = match &notice.event {
            fub_abi::Event::VaultClosed { root } => ("closed", root.clone()),
            fub_abi::Event::VaultOpened { root } => ("opened", root.clone()),
            _ => return Delivery::Done,
        };
        self.seen.lock().unwrap().push(seen);
        self.arrived.notify_all();
        Delivery::Done
    }
}

impl Openings {
    /// Il vault di `root` si è chiuso e riaperto, e nient'altro. La consegna è
    /// asincrona: si aspetta l'apertura, che è l'ultima.
    fn closed_then_opened(&self, root: &Utf8Path, step: &str) {
        let seen = self.seen.lock().unwrap();
        let (mut seen, late) = self
            .arrived
            .wait_timeout_while(seen, std::time::Duration::from_secs(20), |seen| {
                !seen.iter().any(|(kind, _)| *kind == "opened")
            })
            .unwrap();
        assert!(!late.timed_out(), "{step}: no reopening told: {seen:?}");
        let expected = [("closed", root.to_string()), ("opened", root.to_string())];
        assert_eq!(*seen, expected, "{step}");
        seen.clear();
    }
}

/// Creare e applicare uno snapshot chiudono e riaprono il vault come ogni
/// altra riapertura: chi guarda riceve la chiusura e poi l'apertura.
#[test]
fn a_snapshot_tells_the_closing_and_the_reopening() {
    let (_dir, root, outside, host) = fixture();
    assert!(host.close().is_empty());
    let openings = Arc::new(Openings::default());
    let host = Host::without_watcher().with_sink(openings.clone());
    host.open(&root).unwrap();
    let target = outside.join("snap");
    host.invoke_user_command(
        None,
        SNAPSHOT_CREATE,
        serde_json::json!({ "target": target }),
        InvokeMode::Apply,
    )
    .unwrap();
    openings.closed_then_opened(&root, "create");
    host.invoke_user_command(
        None,
        SNAPSHOT_APPLY,
        serde_json::json!({ "source": target, "backup": outside.join("b") }),
        InvokeMode::Apply,
    )
    .unwrap();
    openings.closed_then_opened(&root, "apply");
}

/// Uno snapshot di un vault che non è il corrente non lo fa diventare tale.
#[test]
fn a_snapshot_keeps_the_current_vault() {
    let (_dir, root, outside, host) = fixture();
    let other = outside.join("altro");
    std::fs::create_dir(&other).unwrap();
    host.open(&other).unwrap();
    let target = outside.join("snap");
    let vault = Some(root.as_str());
    host.invoke_user_command(
        vault,
        SNAPSHOT_CREATE,
        serde_json::json!({ "target": target }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(host.current(), Some(other.clone()), "create");
    host.invoke_user_command(
        vault,
        SNAPSHOT_APPLY,
        serde_json::json!({ "source": target, "backup": outside.join("b") }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(host.current(), Some(other), "apply");
}

/// Se il ripristino non riesce, il vault si riapre con quello che aveva e chi
/// guarda lo sa.
#[cfg(unix)]
#[test]
fn a_restore_that_fails_reopens_the_old_content_and_tells_it() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, root, outside, host) = fixture();
    let target = outside.join("snap");
    host.invoke_user_command(
        None,
        SNAPSHOT_CREATE,
        serde_json::json!({ "target": target }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert!(host.close().is_empty());
    std::fs::write(root.join("nota.md"), "attuale\n").unwrap();
    let openings = Arc::new(Openings::default());
    let host = Host::without_watcher().with_sink(openings.clone());
    host.open(&root).unwrap();

    // La cartella madre non si scrive: la radice nuova non si può preparare.
    let mode = |mode| std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(mode));
    mode(0o555).unwrap();
    let outcome = host.invoke_user_command(
        None,
        SNAPSHOT_APPLY,
        serde_json::json!({ "source": target, "backup": outside.join("b") }),
        InvokeMode::Apply,
    );
    mode(0o755).unwrap();
    assert!(outcome.is_err(), "{outcome:?}");
    openings.closed_then_opened(&root, "failed apply");
    assert_eq!(
        std::fs::read_to_string(root.join("nota.md")).unwrap(),
        "attuale\n"
    );
    assert!(host.commands(None).is_ok());
}

/// Un ripristino che si ferma a metà, con la radice vecchia già spostata: il
/// vault si riapre sui suoi file di prima.
#[test]
fn a_restore_stopped_half_way_reopens_on_the_old_content() {
    use fub_kernel::snapshot::{SnapshotApplier, SnapshotBundle, SnapshotFault};
    let (_dir, root, _outside, host) = fixture();
    assert!(host.close().is_empty());
    let snapshot = SnapshotBundle::capture(&root).unwrap();
    std::fs::write(root.join("nota.md"), "attuale\n").unwrap();
    let openings = Arc::new(Openings::default());
    let host = Host::without_watcher().with_sink(openings.clone());
    host.open(&root).unwrap();

    let outcome = host.close_and_reopen(&root, nessuno(), || {
        let base = SnapshotBundle::capture(&root).map_err(snapshot_error)?;
        let rebased = snapshot
            .rebased(base.base_revision().clone())
            .map_err(snapshot_error)?;
        let fault = Some(SnapshotFault::AfterOldMoved);
        let stopped = SnapshotApplier::apply_with_fault(&root, &rebased, fault);
        assert!(!root.exists(), "the old root is set aside");
        stopped.map(|_| ()).map_err(snapshot_error)
    });
    assert!(outcome.is_err());
    openings.closed_then_opened(&root, "half way");
    assert_eq!(
        std::fs::read_to_string(root.join("nota.md")).unwrap(),
        "attuale\n"
    );
}

/// La finestra cambia vault mentre un altro è chiuso: vale la sua scelta, e il
/// lavoro torna il proprio esito.
#[test]
fn a_vault_chosen_while_another_is_closed_stays_current() {
    for close_the_left in [true, false] {
        let (_dir, root, outside, host) = fixture();
        let [left, chosen] = ["lasciato", "scelto"].map(|name| {
            let path = outside.join(name);
            std::fs::create_dir(&path).unwrap();
            path
        });
        host.open(&left).unwrap();
        let (_, done) = host
            .close_and_reopen(&root, nessuno(), || {
                host.open(&chosen).unwrap();
                if close_the_left {
                    host.close_vault(&left).unwrap();
                }
                Ok("fatto")
            })
            .unwrap();
        assert_eq!(done, "fatto");
        assert_eq!(
            host.current(),
            Some(chosen),
            "closed left: {close_the_left}"
        );
        assert!(host.vaults().contains(&root));
    }
}

/// Il vault riaperto era il corrente: lo resta, a meno che nel frattempo se ne
/// scelga un altro. Vale anche se la scelta cade su quello che la chiusura
/// aveva già reso corrente da sé.
#[test]
fn the_reopened_vault_stays_current_unless_another_is_chosen() {
    let (_dir, root, outside, host) = fixture();
    let other = outside.join("altro");
    std::fs::create_dir(&other).unwrap();
    host.open(&other).unwrap();
    host.set_current(&root).unwrap();

    host.close_and_reopen(&root, nessuno(), || {
        assert_eq!(host.current(), Some(other.clone()));
        Ok(())
    })
    .unwrap();
    assert_eq!(host.current(), Some(root.clone()), "nobody chose");

    host.close_and_reopen(&root, nessuno(), || host.set_current(&other))
        .unwrap();
    assert_eq!(host.current(), Some(other), "the other was chosen");
}

/// Senza altri vault aperti la chiusura non lascia un corrente: il vault
/// riaperto lo torna, o cede a quello scelto nel frattempo.
#[test]
fn the_only_vault_comes_back_current_unless_another_is_chosen() {
    let (_dir, root, outside, host) = fixture();
    host.close_and_reopen(&root, nessuno(), || {
        assert_eq!(host.current(), None);
        Ok(())
    })
    .unwrap();
    assert_eq!(host.current(), Some(root.clone()));

    let other = outside.join("altro");
    std::fs::create_dir(&other).unwrap();
    host.close_and_reopen(&root, nessuno(), || host.open(&other).map(|_| ()))
        .unwrap();
    assert_eq!(host.current(), Some(other));
}

/// Un permesso negato a comando, e quanti ne sono in mano.
#[derive(Default)]
struct Guardia {
    nega: std::sync::atomic::AtomicBool,
    in_mano: Arc<std::sync::atomic::AtomicUsize>,
    chiesti: std::sync::atomic::AtomicUsize,
}

struct InMano(Arc<std::sync::atomic::AtomicUsize>);

impl Drop for InMano {
    fn drop(&mut self) {
        self.0.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}

impl ReopenGuard for Guardia {
    fn permit(&self, _root: &Utf8Path) -> Result<ReopenPermit, PluginError> {
        use std::sync::atomic::Ordering::SeqCst;
        self.chiesti.fetch_add(1, SeqCst);
        if self.nega.load(SeqCst) {
            return Err(document_windows_open());
        }
        self.in_mano.fetch_add(1, SeqCst);
        Ok(Box::new(InMano(Arc::clone(&self.in_mano))))
    }
}

/// Finestre di documento aperte: né creare né ripristinare uno snapshot tocca
/// il vault, il disco o il backup, e il rifiuto è una frase. La prova a vuoto
/// non chiude niente, e non chiede niente.
#[test]
fn open_document_windows_refuse_both_snapshot_commands_before_touching_anything() {
    use std::sync::atomic::Ordering::SeqCst;
    let (_dir, root, outside, host) = fixture();
    let guard = Arc::new(Guardia::default());
    let host = host.with_reopen_guard(guard.clone());
    let snap = outside.join("snap");
    host.invoke_user_command(
        None,
        SNAPSHOT_CREATE,
        serde_json::json!({ "target": snap }),
        InvokeMode::Apply,
    )
    .unwrap();
    std::fs::write(root.join("nota.md"), "due\n").unwrap();
    assert_eq!(guard.in_mano.load(SeqCst), 0, "il permesso si restituisce");
    assert_eq!(guard.chiesti.load(SeqCst), 1);

    guard.nega.store(true, SeqCst);
    let backup = outside.join("backup");
    let altro = outside.join("altro");
    for (command, args) in [
        (SNAPSHOT_CREATE, serde_json::json!({ "target": altro })),
        (
            SNAPSHOT_APPLY,
            serde_json::json!({ "source": snap, "backup": backup }),
        ),
    ] {
        host.invoke_user_command(None, command, args.clone(), InvokeMode::DryRun)
            .unwrap();
        let error = host
            .invoke_user_command(None, command, args, InvokeMode::Apply)
            .unwrap_err();
        let PluginError::PermissionDenied(text) = &error else {
            panic!("{command}: {error:?}")
        };
        assert!(
            !text.to_string().contains("host.vault."),
            "{command}: {text}"
        );
    }
    assert!(!altro.exists() && !backup.exists());
    assert_eq!(
        std::fs::read_to_string(root.join("nota.md")).unwrap(),
        "due\n"
    );
    assert!(host.commands(None).is_ok(), "il vault non è stato chiuso");
    assert_eq!(guard.in_mano.load(SeqCst), 0);
}
