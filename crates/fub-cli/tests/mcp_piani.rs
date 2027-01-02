//! Il piano di un comando nomina ogni documento che il comando tocca.
//!
//! Le radici di scrittura giudicano `fub_invoke` dal piano: un documento che
//! il piano tace si scriverebbe, si sposterebbe o andrebbe nel cestino senza
//! che nessuno lo giudichi. Qui ogni comando si prova e poi si esegue, e ciò
//! che è cambiato sul disco si confronta col piano.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde_json::{json, Value};

use super::mcp::{fixture, vault_writer, writer, Fixture};

const UNO: &str = "# Uno\n\nPrimo blocco.\n\n- [ ] compito\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nVedi [[due]] e [[Diario/tre]].\n";
const CANVAS: &str = r#"{"nodes":[{"id":"t","type":"text","text":"Una scheda","x":0,"y":0,"width":200,"height":100}],"edges":[]}"#;

/// Un vault dove ogni nota è citata da un'altra, nel testo o in una proprietà.
fn linked() -> Fixture {
    let f = fixture();
    for (doc, text) in [
        ("Agente/uno.md", UNO),
        ("Agente/due.md", "# Due\n\nTesto di due.\n"),
        ("Diario/tre.md", "# Tre\n\nTesto di tre.\n"),
        (
            "Note/cita.md",
            "Vedi [[uno]], [[due#Due]] e [[tre]]. #tema\n",
        ),
        (
            "Note/proprieta.md",
            "---\nrif: \"[[due]]\"\nstato: aperto\n---\n\nTesto.\n",
        ),
        ("Note/solo.md", "---\nrif: \"[[quattro]]\"\n---\n\nTesto.\n"),
        ("Diario/quattro.md", "# Quattro\n\nTesto.\n"),
        ("Diario/vuota.md", ""),
        (
            "Note/percorsi.md",
            "[due](../Agente/due.md) e [quattro](../Diario/quattro.md)\n",
        ),
        ("Agente/tela.canvas", CANVAS),
    ] {
        std::fs::write(f.vault.join(doc), text).unwrap();
    }
    f
}

/// I file del vault coi loro byte, senza la cartella di Fub.
pub(super) fn files(root: &Path) -> BTreeMap<String, Vec<u8>> {
    fn walk(root: &Path, folder: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
        for entry in std::fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.file_name().unwrap().to_str().unwrap().starts_with('.') {
                continue;
            }
            if path.is_dir() {
                walk(root, &path, out);
            } else {
                let name = path.strip_prefix(root).unwrap().to_str().unwrap();
                out.insert(name.replace('\\', "/"), std::fs::read(&path).unwrap());
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(root, root, &mut out);
    out
}

/// I documenti nati, spariti o cambiati.
fn touched(f: &Fixture, before: &BTreeMap<String, Vec<u8>>) -> BTreeSet<String> {
    let after = files(&f.vault);
    before
        .keys()
        .chain(after.keys())
        .filter(|name| before.get(*name) != after.get(*name))
        .cloned()
        .collect()
}

/// I documenti nominati dal piano di una prova.
fn planned(outcome: &Value) -> BTreeSet<String> {
    fn docs(value: &Value) -> Option<&Vec<Value>> {
        match value {
            Value::Object(map) => map
                .get("docs")
                .and_then(Value::as_array)
                .or_else(|| map.values().find_map(docs)),
            _ => None,
        }
    }
    docs(&outcome["outcome"]["effect"])
        .into_iter()
        .flatten()
        .map(|doc| doc.as_str().unwrap().to_string())
        .collect()
}

/// Inizio e fine di `part` dentro la nota `Agente/uno.md`.
fn at(part: &str) -> Value {
    let start = UNO.find(part).unwrap();
    json!([start, start + part.len()])
}

#[test]
fn il_piano_nomina_ogni_documento_che_il_comando_tocca() {
    let block = "Primo blocco.";
    let table = "| a | b |\n| - | - |\n| 1 | 2 |";
    let mut silent = Vec::new();
    for (command, args) in [
        ("note.create", json!({ "name": "Agente/nuova" })),
        ("note.duplicate", json!({ "doc": "Agente/due.md" })),
        (
            "note.rename",
            json!({ "doc": "Agente/due.md", "to": "Agente/altra.md" }),
        ),
        (
            "note.move",
            json!({ "docs": ["Agente/due.md", "Diario/quattro.md"], "folder": "Note" }),
        ),
        ("note.trash", json!({ "doc": "Agente/due.md" })),
        (
            "vault.archive",
            json!({ "docs": ["Agente/due.md", "Diario/quattro.md"] }),
        ),
        (
            "folder.rename",
            json!({ "folder": "Diario", "to": "Giorni" }),
        ),
        ("folder.trash", json!({ "folder": "Diario" })),
        ("note.folder_page", json!({ "doc": "Agente/due.md" })),
        (
            "note.subpage",
            json!({ "doc": "Agente/due.md", "name": "figlia" }),
        ),
        (
            "note.subpage",
            json!({ "doc": "Diario/quattro.md", "name": "figlia" }),
        ),
        (
            "note.task.toggle",
            json!({ "doc": "Agente/uno.md", "at": at("- [ ] compito") }),
        ),
        (
            "note.block.move",
            json!({ "doc": "Agente/uno.md", "to": "Diario/tre.md", "at": at(block), "text": block }),
        ),
        (
            "note.block.sync",
            json!({ "doc": "Agente/uno.md", "to": "Diario/tre.md", "at": at(block), "text": block }),
        ),
        (
            "note.table.sheet",
            json!({ "doc": "Agente/uno.md", "at": at(table), "text": table, "cells": "[[\"a\",\"b\"],[\"1\",\"2\"]]" }),
        ),
        (
            "note.from_template",
            json!({ "template": "Agente/due", "name": "Note/dal modello" }),
        ),
        ("note.daily", json!({ "date": "2026-01-02" })),
        ("note.unique", json!({ "name": "Note/unica" })),
        (
            "note.insert_template",
            json!({ "template": "Agente/due", "doc": "Agente/uno.md", "at": [0] }),
        ),
        (
            "note.merge",
            json!({ "from": ["Diario/tre.md"], "into": "Agente/uno.md" }),
        ),
        (
            "note.merge",
            json!({ "from": ["Agente/due.md", "Diario/quattro.md", "Diario/vuota.md"], "into": "Agente/uno.md", "mode": "prepend" }),
        ),
        (
            "note.merge",
            json!({ "from": ["Diario/quattro.md"], "into": "Agente/uno.md" }),
        ),
        (
            "note.merge",
            json!({ "from": ["Diario/tre.md"], "into": "Agente/uno.md", "trash": false }),
        ),
        (
            "vault.replace",
            json!({ "find": "Testo", "replace": "Prosa" }),
        ),
        (
            "heading.rename",
            json!({ "doc": "Agente/due.md", "heading": "Due", "new_heading": "Secondo" }),
        ),
        (
            "tag.rename",
            json!({ "old_tag": "tema", "new_tag": "nuovo" }),
        ),
        (
            "note.property.set",
            json!({ "doc": "Note/proprieta.md", "key": "stato", "value": "chiuso" }),
        ),
        (
            "note.property.remove",
            json!({ "doc": "Note/proprieta.md", "key": "stato" }),
        ),
        (
            "note.properties.clear",
            json!({ "doc": "Note/proprieta.md" }),
        ),
        (
            "note.alias.add",
            json!({ "doc": "Agente/due.md", "alias": "secondo" }),
        ),
        (
            "property.key.rename",
            json!({ "old_key": "stato", "new_key": "fase" }),
        ),
        ("property.key.delete", json!({ "key": "stato" })),
        ("base.create", json!({ "name": "Note/tabella" })),
        ("document.create", json!({ "name": "Note/testo" })),
        ("sheet.create", json!({ "name": "Note/foglio" })),
        ("drawing.create", json!({ "name": "Note/disegno" })),
        ("canvas.create", json!({ "name": "Note/altra tela" })),
        (
            "canvas.apply",
            json!({ "doc": "Agente/tela.canvas", "ops": "[{\"op\":\"remove\",\"ids\":[\"t\"]}]" }),
        ),
        ("canvas.to_note", json!({ "doc": "Agente/tela.canvas" })),
        (
            "canvas.to_note",
            json!({ "doc": "Agente/tela.canvas", "to": "Diario/tre.md" }),
        ),
        (
            "canvas.from_note",
            json!({ "doc": "Agente/uno.md", "at": at(block) }),
        ),
        (
            "canvas.from_note",
            json!({ "doc": "Agente/uno.md", "at": at(block), "to": "Agente/tela.canvas" }),
        ),
        ("trash.os", json!({ "doc": "Diario/quattro.md" })),
    ] {
        let f = linked();
        let before = files(&f.vault);
        let mut server = vault_writer(&f);
        let plan = planned(&server.ok("fub_invoke", json!({ "command": command, "args": args })));
        assert!(
            touched(&f, &before).is_empty(),
            "{command}: la prova scrive"
        );
        server.ok(
            "fub_invoke",
            json!({ "command": command, "args": args, "apply": true }),
        );
        let touched = touched(&f, &before);
        assert!(!touched.is_empty(), "{command} {args}: non ha fatto niente");
        let missing: Vec<_> = touched.difference(&plan).collect();
        if !missing.is_empty() {
            silent.push(format!("{command} {args}: {missing:?}"));
        }
    }
    assert!(silent.is_empty(), "il piano tace:\n{}", silent.join("\n"));
}

#[test]
fn un_comando_che_tocca_fuori_dalle_radici_non_si_esegue() {
    let f = linked();
    let before = files(&f.vault);
    let mut server = writer(&f);
    for (command, args) in [
        (
            "note.merge",
            json!({ "from": ["Diario/oggi.md"], "into": "Agente/uno.md" }),
        ),
        // La nota da spostare è dell'agente, quella che la cita no.
        (
            "note.subpage",
            json!({ "doc": "Agente/due.md", "name": "figlia" }),
        ),
    ] {
        let denied = server.refused(
            "fub_invoke",
            json!({ "command": command, "args": args, "apply": true }),
        );
        assert!(denied.starts_with("denied:"), "{command}: {denied}");
        assert!(touched(&f, &before).is_empty(), "{command}");
    }
    // Senza cestinarla, la sorgente si legge soltanto.
    server.ok(
        "fub_invoke",
        json!({ "command": "note.merge", "args": { "from": ["Diario/oggi.md"], "into": "Agente/uno.md", "trash": false }, "apply": true }),
    );
    assert_eq!(
        touched(&f, &before),
        BTreeSet::from(["Agente/uno.md".to_string()])
    );
}

#[test]
fn il_ripristino_altrove_nomina_anche_il_posto_d_origine() {
    let f = linked();
    let mut server = vault_writer(&f);
    let mut trashed = |doc: &str| {
        server.ok(
            "fub_invoke",
            json!({ "command": "note.trash", "args": { "doc": doc }, "apply": true }),
        );
        std::fs::read_dir(f.vault.join(".trash"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .find(|name| name.ends_with(doc.rsplit('/').next().unwrap()))
            .map(|name| format!(".trash/{name}"))
            .unwrap()
    };
    let outside = trashed("Diario/quattro.md");
    let inside = trashed("Agente/due.md");
    drop(server);

    let before = files(&f.vault);
    let mut server = writer(&f);
    let to = json!({ "command": "trash.restore", "args": { "entry": outside, "to": "Agente/quattro.md" } });
    assert_eq!(
        planned(&server.ok("fub_invoke", to.clone())),
        BTreeSet::from(["Agente/quattro.md".into(), "Diario/quattro.md".into()])
    );
    let mut apply = to;
    apply["apply"] = json!(true);
    let denied = server.refused("fub_invoke", apply);
    assert!(denied.starts_with("denied:"), "{denied}");
    assert!(touched(&f, &before).is_empty());

    // Una nota nata sotto le radici torna dove si vuole, sempre sotto.
    server.ok(
        "fub_invoke",
        json!({ "command": "trash.restore", "args": { "entry": inside, "to": "Agente/altra.md" }, "apply": true }),
    );
    assert_eq!(
        touched(&f, &before),
        BTreeSet::from(["Agente/altra.md".to_string()])
    );
}

/// Col modello il titolo è il nome della nota: dati tutti e due, il percorso di
/// `name` andrebbe perso; senza modello andrebbe perso il titolo.
#[test]
fn fub_create_non_perde_il_titolo_ne_il_percorso() {
    let f = fixture();
    let mut server = vault_writer(&f);
    let both = server.refused(
        "fub_create",
        json!({ "template": "Agente/bozza", "name": "Agente/nuova.md", "title": "Nuova" }),
    );
    assert!(both.starts_with("bad_args"), "{both}");
    assert!(both.contains("`name` o `title`"), "{both}");
    let alone = server.refused(
        "fub_create",
        json!({ "name": "Agente/nuova.md", "title": "Nuova", "text": "x" }),
    );
    assert!(alone.contains("soltanto con `template`"), "{alone}");
    assert!(!f.vault.join("Nuova.md").exists());
    assert!(!f.vault.join("Agente/nuova.md").exists());
    let named = server.ok(
        "fub_create",
        json!({ "template": "Agente/bozza", "name": "Agente/nuova.md" }),
    );
    assert_eq!(named["doc"], "Agente/nuova.md");
}
