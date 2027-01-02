//! Spostare ciò che l'organizzazione tiene di una cartella chiede il permesso
//! su tutte e due le cartelle, in un job come in un comando.

use camino::Utf8PathBuf;
use fub_abi::options::permission;
use fub_abi::traits::{PluginManifest, PluginPermissions, VaultStructure};
use fub_abi::PluginError;
use fub_format_markdown::MarkdownProvider;
use fub_host::{Custody, JobHost};
use fub_kernel::{FormatRegistry, Trust, Workspace};

const PLUGIN: &str = "test.folder-move";

#[test]
fn a_folder_moves_only_between_folders_the_component_may_change() {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_owned()).unwrap();
    std::fs::create_dir_all(root.join("mie")).unwrap();
    std::fs::create_dir_all(root.join("altrui")).unwrap();
    let mut formats = FormatRegistry::new();
    formats.register(MarkdownProvider::boxed()).unwrap();
    let mut ws = Workspace::new(&root, formats).unwrap();
    let mut permissions = PluginPermissions::of(&[]);
    permissions
        .granted
        .set(permission::WRITE_VAULT, serde_json::json!(["mie/"]));
    ws.register_plugin(
        PluginManifest::new(PLUGIN, "Folder move").granting(permissions),
        Trust::Community,
    )
    .unwrap();
    ws.reindex().unwrap();
    let icons = ws.organization_store();
    icons.set_icon("altrui", Some("📁".into())).unwrap();
    icons.set_icon("mie/a", Some("⭐".into())).unwrap();
    let workspace = Custody::new("folder move test", ws);

    let direct = workspace.write().unwrap().with_host(PLUGIN, |host| {
        host.migrate_folder_organization("altrui", "mie/altrui")
    });
    assert!(matches!(direct, Err(PluginError::PermissionDenied(_))));
    let mut job = JobHost::new(workspace.clone(), PLUGIN);
    let taken = job.migrate_folder_organization("altrui", "mie/altrui");
    assert!(
        matches!(taken, Err(PluginError::PermissionDenied(_))),
        "la cartella di partenza non è sua: {taken:?}"
    );
    let given = job.migrate_folder_organization("mie/a", "altrui/a");
    assert!(matches!(given, Err(PluginError::PermissionDenied(_))));
    let kept = workspace.read().unwrap().organization();
    assert!(kept.icons.contains_key("altrui"));
    assert!(kept.icons.contains_key("mie/a"));

    job.migrate_folder_organization("mie/a", "mie/b").unwrap();
    let moved = workspace.read().unwrap().organization();
    assert!(moved.icons.contains_key("mie/b"));
    assert!(!moved.icons.contains_key("mie/a"));
}
