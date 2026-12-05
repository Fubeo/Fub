//! **Un collegamento senza estensione trova l'allegato con quel nome**
//! (UX-2801), sul montaggio di produzione.
//!
//! `[[Capitolo 3 - Analisi della letteratura]]` verso il PDF del vault non è
//! una nota che manca: come in Obsidian, un nome senza estensione trova anche
//! l'allegato che si chiama così, quando nessuna nota porta quel nome. La nota
//! vince sempre sull'allegato, anche lontana dalla radice; fra allegati
//! omonimi vale la regola dei nomi (il più vicino alla radice, poi l'ordine
//! dei path). La regola è del kernel (`EntryNames::named_without_extension`)
//! e la shell la riceve da `IndexQuery::Resolve`; è scritta in
//! [Collegamenti](../../../docs/product/editor-links.md).

use std::sync::Arc;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::model::{DocId, LinkTarget};
use fub_abi::traits::{IndexQuery, IndexResult};
use fub_kernel::{MachineSettings, SystemLocale, ViewStates};

const PDF: &[u8] = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";
const CAPITOLO: &str = "Tesi/Capitolo 3 - Analisi della letteratura.pdf";

fn write(root: &Utf8Path, rel: &str, body: impl AsRef<[u8]>) {
    let path = root.join(rel);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, body).unwrap();
}

fn vault() -> (tempfile::TempDir, Utf8PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    write(&root, CAPITOLO, PDF);
    // Due allegati omonimi senza estensione, e uno più in fondo.
    write(&root, "Relazione.png", PNG);
    write(&root, "Relazione.pdf", PDF);
    write(&root, "Archivio/Relazione.pdf", PDF);
    // Un allegato e una nota con lo stesso nome: la nota, più in fondo, vince.
    write(&root, "Bando.pdf", PDF);
    write(&root, "Gare/2026/Bando.md", "# Bando\n");
    write(
        &root,
        "Indice.md",
        "# Indice\n\nVedi [[Capitolo 3 - Analisi della letteratura]].\n",
    );
    (dir, root)
}

fn mount(root: &Utf8Path) -> fub_host::mount::Mounted {
    let mut mounted = fub_host::mount::mount(
        root,
        MachineSettings::in_memory(),
        ViewStates::in_memory(),
        Arc::new(SystemLocale::default()),
        &fub_kernel::log::Levels::default(),
    )
    .expect("il vault si monta");
    let opening = mounted.workspace.reindex().expect("il vault si indicizza");
    assert!(opening.discarded.is_empty(), "{:?}", opening.discarded);
    mounted
}

/// Dove porta un wikilink scritto in `Indice.md`, come lo chiede la shell.
fn resolve(ws: &fub_kernel::Workspace, page: &str) -> Option<String> {
    let Ok(IndexResult::Resolved(found)) = ws.query_index(IndexQuery::Resolve {
        target: LinkTarget::wiki(page),
        from: Some(DocId::new("Indice.md")),
    }) else {
        panic!("la risoluzione risponde")
    };
    found.map(|target| target.doc.to_string())
}

#[test]
fn a_name_without_extension_reaches_the_pdf() {
    let (_dir, root) = vault();
    let mounted = mount(&root);
    let ws = &mounted.workspace;
    for page in [
        "Capitolo 3 - Analisi della letteratura",
        "Tesi/Capitolo 3 - Analisi della letteratura",
        "Capitolo 3 - Analisi della letteratura.pdf",
    ] {
        assert_eq!(resolve(ws, page).as_deref(), Some(CAPITOLO), "{page}");
    }
    // Un'estensione d'allegato scritta e sbagliata non trova il PDF.
    assert_eq!(
        resolve(ws, "Capitolo 3 - Analisi della letteratura.png"),
        None
    );
    // Il PDF ha il suo backlink, come con l'estensione scritta.
    let Ok(IndexResult::Backlinks(found)) = ws.query_index(IndexQuery::Backlinks {
        target: DocId::new(CAPITOLO),
        page: None,
    }) else {
        panic!("i backlink rispondono")
    };
    let sources: Vec<_> = found.items.iter().map(|b| b.source.to_string()).collect();
    assert_eq!(sources, ["Indice.md"]);
}

#[test]
fn the_note_wins_over_the_attachment() {
    let (_dir, root) = vault();
    let mounted = mount(&root);
    let ws = &mounted.workspace;
    assert_eq!(resolve(ws, "Bando").as_deref(), Some("Gare/2026/Bando.md"));
    // Con l'estensione scritta il PDF resta raggiungibile.
    assert_eq!(resolve(ws, "Bando.pdf").as_deref(), Some("Bando.pdf"));
}

#[test]
fn homonymous_attachments_follow_the_naming_rule() {
    let (_dir, root) = vault();
    let mounted = mount(&root);
    let ws = &mounted.workspace;
    assert_eq!(resolve(ws, "Relazione").as_deref(), Some("Relazione.pdf"));
    assert_eq!(
        resolve(ws, "Archivio/Relazione").as_deref(),
        Some("Archivio/Relazione.pdf")
    );
    assert_eq!(
        resolve(ws, "Relazione.png").as_deref(),
        Some("Relazione.png")
    );
}
