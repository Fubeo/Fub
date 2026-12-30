//! **Rinominare mentre la cartella dei dati dei plugin non si legge**: una
//! rinomina chiesta a Fub si rifiuta, una già fatta da un'altra app lascia i
//! dati dove l'apertura dopo li ritrova.

use super::*;
use fub_kernel::{ExternalRenamePlan, ParsedExternalRename};

/// Esegue `during` con la cartella dei plugin illeggibile. `None` se chi gira
/// legge comunque (root): il guasto non si riproduce.
fn with_unreadable_plugins<T>(root: &Utf8Path, during: impl FnOnce() -> T) -> Option<T> {
    use std::os::unix::fs::PermissionsExt;

    let plugins = data_root(root).join("plugins");
    let set = |mode| {
        std::fs::set_permissions(&plugins, std::fs::Permissions::from_mode(mode))
            .expect("permessi della cartella dei plugin")
    };
    set(0o000);
    let outcome = std::fs::read_dir(&plugins).is_err().then(during);
    set(0o755);
    outcome
}

/// **Una rinomina chiesta dall'utente si rifiuta** se gli spazi dati non si
/// lasciano elencare: il file non si è ancora mosso, e muoverlo lascerebbe lo
/// stato sotto il nome vecchio.
#[test]
fn a_rename_is_refused_while_the_plugins_folder_is_unreadable() {
    let (_g, root, mut ws) = vault();
    std::fs::write(root.join("foto.png"), b"\x89PNG").expect("scrittura");
    ws.reindex().expect("reindex");
    let doc = notes(&mut ws, "Nota.md", "testo");
    let asset = DocId::new("foto.png");
    for id in [&doc, &asset] {
        write_data_item(&root, OFF, &doc_data::path(id, "x"), b"dato");
    }

    let moves = [(&doc, "Altra.md"), (&asset, "altra.png")];
    for (from, to) in moves {
        let Some(refused) =
            with_unreadable_plugins(&root, || ws.rename_document(from, &DocId::new(to)))
        else {
            return;
        };
        assert!(refused.is_err(), "{from}: rinominata senza i suoi dati");
        assert!(
            root.join(from.as_str()).exists(),
            "{from} è rimasta al suo posto"
        );
        assert!(!root.join(to).exists());
    }

    // Passato il guasto la stessa rinomina riesce, e i dati seguono.
    for (from, to) in moves {
        ws.rename_document(from, &DocId::new(to)).expect("rinomina");
        assert_eq!(
            read_data_item(&root, OFF, &doc_data::path(&DocId::new(to), "x")).as_deref(),
            Some(&b"dato"[..])
        );
    }
}

/// La strada del rilevatore vero: piano, lettura fuori dal workspace, commit.
fn renamed_outside(ws: &mut Workspace, from: &Utf8Path, to: &Utf8Path) -> bool {
    match ws.plan_external_rename(from, to) {
        ExternalRenamePlan::Document(plan) => {
            let pending = ws
                .prepare_external_document_rename(plan.invoke())
                .expect("prepare")
                .expect("fotografia corrente");
            let completed = pending.invoke();
            matches!(ws.finish_external_document_rename(completed), Ok(true))
        }
        ExternalRenamePlan::Asset(plan) => {
            let ParsedExternalRename::Asset(parsed) = plan.invoke() else {
                return false;
            };
            let pending = ws
                .prepare_external_asset_rename(*parsed)
                .expect("fotografia corrente");
            let completed = pending.invoke();
            matches!(ws.finish_external_asset_rename(completed), Ok(true))
        }
        ExternalRenamePlan::Sync(_) => false,
    }
}

/// Una rinomina **già fatta da un'altra app** non si rifiuta: si dice che i
/// dati sono rimasti indietro, la raccolta non li tocca, e un'apertura che
/// legge la cartella li riporta alla nota.
#[test]
fn an_external_rename_with_unreadable_plugins_keeps_the_state_for_later() {
    let (_g, root, mut ws) = vault();
    // Una data nel futuro (l'orologio di una macchina fotografica): di un file
    // così l'anagrafe non scrive l'impronta, come di uno letto nell'istante in
    // cui è nato.
    let photo = std::fs::File::create(root.join("foto.png")).expect("scrittura");
    std::io::Write::write_all(&mut &photo, b"\x89PNG").expect("scrittura");
    photo
        .set_modified(std::time::SystemTime::now() + std::time::Duration::from_secs(86_400))
        .expect("data");
    drop(photo);
    ws.reindex().expect("reindex");
    let doc = notes(&mut ws, "Nota.md", "testo");
    let asset = DocId::new("foto.png");
    for (from, to) in [(&doc, "Altra.md"), (&asset, "altra.png")] {
        write_data_item(&root, OFF, &doc_data::path(from, "x"), b"dato");
        let told = ws.doc_data_warnings().len();
        let (old, new) = (root.join(from.as_str()), root.join(to));
        std::fs::rename(&old, &new).expect("rinomina da fuori");
        let Some(seen) = with_unreadable_plugins(&root, || renamed_outside(&mut ws, &old, &new))
        else {
            return;
        };
        assert!(seen, "{from}: la rinomina è vista");
        assert!(ws.doc_data_warnings().len() > told, "{from}: nessun avviso");
    }

    ws.store_entries();
    drop(ws);
    let mut registry = FormatRegistry::new();
    registry
        .register(Box::new(NudoProvider))
        .expect("nessun conflitto");
    let mut ws = Workspace::new(&root, registry).expect("riapertura");
    ws.reindex().expect("reindex");
    for to in ["Altra.md", "altra.png"] {
        assert_eq!(
            read_data_item(&root, OFF, &doc_data::path(&DocId::new(to), "x")).as_deref(),
            Some(&b"dato"[..]),
            "{to}: i dati hanno raggiunto il nome nuovo"
        );
    }
}
