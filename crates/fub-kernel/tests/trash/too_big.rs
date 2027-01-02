//! Il cestino di una nota troppo grande per aprirsi.

use super::*;

/// Una nota troppo grande per aprirsi non ha un modello: si cestina, si
/// rinomina e si ripristina come una voce.
#[test]
fn a_note_too_big_to_open_comes_back_as_an_entry() {
    let fx = Fixture::new();
    fx.put("Grande.txt", "x");
    std::fs::OpenOptions::new()
        .write(true)
        .open(fx.root.join("Grande.txt"))
        .and_then(|file| file.set_len(fub_kernel::documents::MAX_DOCUMENT_SOURCE_BYTES + 1))
        .unwrap();
    let mut ws = fx.workspace();
    let trashed = ws.delete_document(&DocId::new("Grande.txt")).unwrap();
    let events = ws.bus().subscribe();
    let restored = restore_document(&mut ws, &trashed, None).unwrap();
    let notices: Vec<_> = events.try_iter().map(|n| n.event).collect();
    assert!(
        notices.contains(&Event::EntryRenamed {
            from: trashed,
            to: restored,
            kind: EntryKind::Document,
        }),
        "{notices:?}"
    );
    assert!(!notices
        .iter()
        .any(|e| matches!(e, Event::DocumentRenamed { .. })));
}
