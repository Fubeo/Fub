//! Ogni documento che uno strumento dell'MCP legge sta sotto le radici di
//! lettura, anche quando non è quello nominato: il modello di una nota nuova,
//! i file che le operazioni di una lavagna misurano, il documento che un
//! comando trova dal nome.
//!
//! L'agente di questi test legge e scrive solo `Agente`; il resto del vault
//! per lui non esiste, e nessun rifiuto gli dice il contrario.

use std::path::Path;

use serde_json::{json, Value};

use super::mcp::{fixture, vault_writer, writer, Fixture, Server, EMPTY_CANVAS};

/// Un agente che legge e scrive solo sotto `Agente`.
fn limited(f: &Fixture) -> Server {
    let agent = f.vault.join("Agente");
    Server::start(
        &f.vault,
        &f.config,
        &[
            ("--automation-read-root", &agent),
            ("--automation-write-root", &agent),
        ],
    )
    .initialized()
}

fn put(f: &Fixture, doc: &str, bytes: impl AsRef<[u8]>) {
    std::fs::write(f.vault.join(doc), bytes).unwrap();
}

fn text(f: &Fixture, doc: &str) -> String {
    std::fs::read_to_string(f.vault.join(doc)).unwrap()
}

/// I nomi dentro `folder`, in ordine: per dire che non è nato niente.
fn names(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

/// L'inizio di un PNG, quanto basta a misurarlo.
fn png(width: u32, height: u32) -> Vec<u8> {
    let mut out = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    out.extend(width.to_be_bytes());
    out.extend(height.to_be_bytes());
    out.extend([8, 6, 0, 0, 0, 0, 0, 0, 0]);
    out
}

/// Una lavagna con una scheda di file, `foto`, che mostra `file`.
fn canvas_with(file: &str) -> String {
    json!({
        "nodes": [{ "id": "foto", "type": "file", "file": file, "x": 0, "y": 0, "width": 100, "height": 100 }],
        "edges": []
    })
    .to_string()
}

fn revision(server: &mut Server, doc: &str) -> Value {
    server.ok("fub_read", json!({ "doc": doc }))["revision"].clone()
}

#[test]
fn un_modello_fuori_dalle_radici_non_fa_nascere_la_nota() {
    let f = fixture();
    // Una nota alla radice che si chiama come la cartella dell'agente.
    put(&f, "Agente.md", "# Fuori dalla cartella\n");
    let before = names(&f.vault.join("Agente"));
    let mut server = limited(&f);
    for template in [
        "Diario/oggi.md",
        "Diario/oggi",
        " Diario/oggi.md ",
        "/Diario/oggi.md",
        "Diario\\oggi.md",
        "oggi",
        "oggi.md",
        "diario/OGGI.md",
        "Agente",
        "agente/bozza.md",
    ] {
        let denied = server.refused(
            "fub_create",
            json!({ "template": template, "name": "Agente/rubata" }),
        );
        assert!(denied.starts_with("denied:"), "{template}: {denied}");
        assert!(denied.contains("--automation-read-root"), "{denied}");
    }
    // Un percorso che risale non è un percorso del vault: come `fub_read`.
    for template in ["Agente/../Diario/oggi.md", "../fuori.md"] {
        let refused = server.refused(
            "fub_create",
            json!({ "template": template, "name": "Agente/rubata" }),
        );
        let read = server.refused("fub_read", json!({ "doc": template }));
        assert_eq!(refused, read, "{template}");
    }
    assert_eq!(names(&f.vault.join("Agente")), before);
}

#[test]
fn il_rifiuto_di_un_modello_non_dice_se_la_nota_esiste() {
    let f = fixture();
    let mut server = limited(&f);
    let mut ask = |template: &str| {
        server
            .refused(
                "fub_create",
                json!({ "template": template, "name": "Agente/rubata" }),
            )
            .replace(template, "X")
    };
    assert_eq!(ask("Diario/oggi.md"), ask("Diario/nessuna.md"));
}

#[test]
fn un_modello_sotto_le_radici_vale_anche_senza_estensione() {
    let f = fixture();
    put(&f, "Agente/modello.md", "# Modello\n\nTesto del modello.\n");
    let mut server = limited(&f);
    for (template, name) in [
        ("Agente/modello.md", "Agente/una"),
        ("Agente/modello", "Agente/due"),
    ] {
        let made = server.ok("fub_create", json!({ "template": template, "name": name }));
        assert_eq!(made["doc"], format!("{name}.md"));
        assert!(text(&f, &format!("{name}.md")).contains("Testo del modello."));
    }
    // Un modello vuoto resta l'errore del comando.
    let empty = server.refused(
        "fub_create",
        json!({ "template": " ", "name": "Agente/tre" }),
    );
    assert!(!empty.starts_with("denied:"), "{empty}");
}

#[test]
fn chi_legge_tutto_usa_un_modello_di_ogni_cartella() {
    let f = fixture();
    let mut server = writer(&f);
    let made = server.ok(
        "fub_create",
        json!({ "template": "Diario/oggi", "name": "Agente/copia" }),
    );
    assert_eq!(made["doc"], "Agente/copia.md");
}

/// Le operazioni che misurano il file di una scheda: `file` appena aggiunto, o
/// quello che la scheda `foto` della lavagna mostra.
fn measuring(file: &str) -> Vec<Value> {
    vec![
        json!([{ "op": "add_card", "file": file, "x": 0, "y": 0 }]),
        json!([{ "op": "resize", "id": "foto", "fit": "content" }]),
        json!([{ "op": "excerpt", "id": "foto", "part": { "kind": "image", "rect": [0, 0, 1, 1] } }]),
        json!([{ "op": "spread_pages", "id": "foto" }]),
        json!([{ "op": "draw", "on": { "card": "foto", "page": 1 }, "points": [[0, 0], [5, 5]] }]),
        json!([{ "op": "erase_along", "on": { "card": "foto", "page": 1 }, "points": [[0, 0], [5, 5]], "size": 4 }]),
        json!([
            { "op": "add_card", "id": "nuova", "file": file, "content_size": [10, 10], "x": 0, "y": 0 },
            { "op": "resize", "id": "nuova", "fit": "content" }
        ]),
    ]
}

#[test]
fn una_lavagna_non_misura_un_file_fuori_dalle_radici() {
    for file in [
        "Diario/foto.png",
        "Diario/atti.pdf#page=2",
        "Diario/manca.png",
    ] {
        let f = fixture();
        put(&f, "Diario/foto.png", png(1234, 77));
        put(&f, "Diario/atti.pdf", b"%PDF-1.4\n");
        let source = canvas_with(file);
        put(&f, "Agente/tela.canvas", &source);
        let mut server = limited(&f);
        let base = revision(&mut server, "Agente/tela.canvas");
        for ops in measuring(file.split('#').next().unwrap()) {
            // La lista data come testo è la stessa lista.
            for ops in [ops.clone(), json!(ops.to_string())] {
                for (apply, preview) in [(false, false), (true, false), (false, true)] {
                    let denied = server.refused(
                        "fub_canvas_apply",
                        json!({ "doc": "Agente/tela.canvas", "ops": ops, "base": base, "apply": apply, "preview": preview }),
                    );
                    assert!(denied.starts_with("denied:"), "{ops}: {denied}");
                    assert!(denied.contains("--automation-read-root"), "{denied}");
                }
            }
        }
        assert_eq!(text(&f, "Agente/tela.canvas"), source);
    }
}

#[test]
fn una_lavagna_misura_i_file_sotto_le_radici_e_nomina_gli_altri() {
    let f = fixture();
    put(&f, "Agente/foto.png", png(400, 200));
    put(&f, "Agente/tela.canvas", canvas_with("Agente/foto.png"));
    let mut server = limited(&f);
    let base = revision(&mut server, "Agente/tela.canvas");
    server.ok(
        "fub_canvas_apply",
        json!({ "doc": "Agente/tela.canvas", "ops": [{ "op": "resize", "id": "foto", "fit": "content" }], "base": base }),
    );
    // Una scheda che nomina una nota, o un'immagine con la sua misura già
    // data, non legge il file: la lavagna può nominare ciò che non si legge.
    server.ok(
        "fub_canvas_apply",
        json!({ "doc": "Agente/tela.canvas", "ops": [
            { "op": "add_card", "file": "Diario/oggi.md", "x": 0, "y": 0 },
            { "op": "add_card", "file": "Diario/foto.png", "content_size": [10, 10], "x": 0, "y": 0 }
        ], "base": base }),
    );
}

#[test]
fn una_lavagna_cercata_per_nome_resta_sotto_le_radici() {
    let f = fixture();
    // Il nome senza estensione e la cartella con altre maiuscole: per il
    // comando sono la stessa lavagna, per le radici no.
    if f.vault.join("AGENTE").exists() {
        // Un disco che ignora le maiuscole: le due cartelle sono una.
        return;
    }
    std::fs::create_dir(f.vault.join("AGENTE")).unwrap();
    put(&f, "AGENTE/piano.canvas", canvas_with("Segreta.md"));
    put(&f, "Diario/Agente.canvas", canvas_with("Segreta.md"));
    put(&f, "Agente/mappa.canvas", EMPTY_CANVAS);
    let base = revision(&mut writer(&f), "AGENTE/piano.canvas");
    let mut server = limited(&f);
    for doc in ["Agente/piano", "Agente/piano.canvas", "Agente"] {
        for (tool, args) in [
            ("fub_canvas_read", json!({ "doc": doc })),
            ("fub_preview", json!({ "doc": doc })),
            (
                "fub_canvas_apply",
                json!({ "doc": doc, "ops": [{ "op": "remove", "ids": ["foto"] }], "base": base, "apply": true }),
            ),
        ] {
            let refused = server.refused(tool, args);
            assert!(
                refused.starts_with("denied:") || refused.starts_with("not_found:"),
                "{tool} {doc}: {refused}"
            );
            assert!(!refused.contains("AGENTE"), "{refused}");
        }
    }
    // Sotto le radici il nome senza estensione trova ancora la sua lavagna.
    let read = server.ok("fub_canvas_read", json!({ "doc": "Agente/mappa" }));
    assert_eq!(read["doc"], "Agente/mappa.canvas");
    drop(server);
    // E chi legge tutto, ma scrive solo in `Agente`, non scrive in `AGENTE`.
    let mut server = writer(&f);
    let denied = server.refused(
        "fub_canvas_apply",
        json!({ "doc": "Agente/piano", "ops": [{ "op": "remove", "ids": ["foto"] }], "base": base, "apply": true }),
    );
    assert!(denied.starts_with("denied:"), "{denied}");
    assert_eq!(text(&f, "AGENTE/piano.canvas"), canvas_with("Segreta.md"));
}

#[test]
fn un_nome_nuovo_rifiutato_non_dice_se_e_gia_preso() {
    let f = fixture();
    put(&f, "Diario/tela.canvas", EMPTY_CANVAS);
    let mut server = limited(&f);
    let mut ask = |tool: &str, extra: &Value, name: &str| {
        let mut args = extra.clone();
        args["name"] = json!(name);
        let refused = server.refused(tool, args);
        assert!(refused.starts_with("denied:"), "{tool} {name}: {refused}");
        assert!(refused.contains("--automation-write-root"), "{refused}");
        refused.replace(name, "X")
    };
    for (tool, extra, taken, free) in [
        ("fub_create", json!({}), "Diario/oggi", "Diario/nessuna"),
        (
            "fub_create",
            json!({ "template": "Agente/bozza" }),
            "Diario/oggi",
            "Diario/nessuna",
        ),
        (
            "fub_canvas_create",
            json!({}),
            "Diario/tela",
            "Diario/nessuna",
        ),
        (
            "fub_canvas_create",
            json!({ "folder": "Diario" }),
            "tela",
            "nessuna",
        ),
    ] {
        assert_eq!(
            ask(tool, &extra, taken),
            ask(tool, &extra, free),
            "{tool} {extra}"
        );
    }
}

#[test]
fn la_cartella_di_una_lavagna_vale_come_la_legge_il_comando() {
    let f = fixture();
    put(&f, "Diario/lav.canvas", EMPTY_CANVAS);
    let mut server = limited(&f);
    // La cartella con un separatore di troppo è la stessa cartella, e una che
    // non è un percorso del vault si rifiuta senza dire che cosa contiene.
    for folder in [
        "Diario/",
        "Diario//",
        "Diario\\",
        "/Diario/",
        "Agente/../Diario",
        "Diario//sub/..",
        "./Diario",
    ] {
        let mut ask = |name: &str| {
            let refused = server.refused(
                "fub_canvas_create",
                json!({ "name": name, "folder": folder }),
            );
            assert!(
                !refused.starts_with("conflict"),
                "{folder} {name}: {refused}"
            );
            refused.replace(name, "X")
        };
        assert_eq!(ask("lav"), ask("libera"), "{folder}");
    }
    // Lo stesso per un nome che non è un percorso del vault.
    for (taken, free) in [
        ("Diario//lav", "Diario//no"),
        ("Agente/../Diario/lav", "Agente/../Diario/no"),
        ("./Diario/lav", "./Diario/no"),
    ] {
        for tool in ["fub_canvas_create", "fub_create"] {
            let mut ask = |name: &str| {
                server
                    .refused(tool, json!({ "name": name }))
                    .replace(name, "X")
            };
            assert_eq!(ask(taken), ask(free), "{tool} {taken}");
        }
    }
    // Sotto le radici una cartella vale con o senza il separatore in coda.
    let made = server.ok(
        "fub_canvas_create",
        json!({ "name": "una", "folder": "Agente/sub/" }),
    );
    assert_eq!(made["doc"], "Agente/sub/una.canvas");
    let made = server.ok("fub_canvas_create", json!({ "folder": "Agente/sub/" }));
    assert!(made["doc"].as_str().unwrap().starts_with("Agente/sub/"));
}

#[test]
fn chi_legge_tutto_riceve_la_risposta_del_comando_sulla_cartella() {
    let f = fixture();
    put(&f, "Diario/lav.canvas", EMPTY_CANVAS);
    let mut server = writer(&f);
    let refused = server.refused(
        "fub_canvas_create",
        json!({ "name": "lav", "folder": "Diario/" }),
    );
    assert!(refused.contains("Diario/lav.canvas"), "{refused}");
}

#[test]
fn il_punteggio_di_una_ricerca_c_e_solo_per_chi_legge_tutto() {
    let f = fixture();
    put(&f, "Agente/a.md", "# A\n\nparolarara #tema\n");
    let mut server = limited(&f);
    for (tool, args) in [
        ("fub_search", json!({ "query": "parolarara" })),
        ("fub_query", json!({ "tag": "tema" })),
    ] {
        let found = server.ok(tool, args);
        assert_eq!(found["items"][0]["doc"], "Agente/a.md", "{tool}: {found}");
        assert!(found["items"][0].get("score").is_none(), "{tool}: {found}");
    }
    drop(server);
    let mut server = writer(&f);
    let found = server.ok("fub_search", json!({ "query": "parolarara" }));
    assert!(found["items"][0]["score"].is_number(), "{found}");
}

#[test]
fn un_nome_si_risolve_fra_i_documenti_che_si_leggono() {
    let f = fixture();
    std::fs::create_dir(f.vault.join("A")).unwrap();
    for folder in ["A", "Agente"] {
        put(&f, &format!("{folder}/doppia.md"), "# Doppia\n");
        put(&f, &format!("{folder}/doppia.png"), png(1, 1));
        put(
            &f,
            &format!("{folder}/x{folder}.md"),
            "---\naliases: [soprannome]\n---\n",
        );
    }
    put(&f, "A/sola.md", "# Sola\n");
    // Per chi legge tutto vincono quelle in `A`: la prova vale solo così.
    let mut server = writer(&f);
    assert_eq!(
        server.ok("fub_query", json!({ "resolve": "[[doppia]]" }))["resolved"],
        "A/doppia.md"
    );
    drop(server);
    let mut server = limited(&f);
    for (name, expected) in [
        ("[[doppia]]", json!("Agente/doppia.md")),
        ("[[DOPPIA]]", json!("Agente/doppia.md")),
        ("[[doppia#Doppia]]", json!("Agente/doppia.md")),
        ("[[doppia.png]]", json!("Agente/doppia.png")),
        ("[[soprannome]]", json!("Agente/xAgente.md")),
        ("Agente/doppia", json!("Agente/doppia.md")),
        ("[[A/doppia]]", Value::Null),
        ("A/doppia.md", Value::Null),
        ("https://esempio.it", Value::Null),
        ("[[sola]]", Value::Null),
        ("[[nessuna]]", Value::Null),
    ] {
        let resolved = server.ok("fub_query", json!({ "resolve": name }));
        assert_eq!(resolved["resolved"], expected, "{name}");
    }
}

#[test]
fn esportare_su_disco_vuole_tutto_il_vault() {
    let f = fixture();
    let target = f.vault.parent().unwrap().join("uscita");
    let args = json!({ "command": "vault.export", "args": { "format": "markdown.files", "target": target } , "apply": true });
    // Chi legge una parte non esporta niente, chi scrive una parte nemmeno.
    for agent in [limited, writer] {
        let mut server = agent(&f);
        let denied = server.refused("fub_invoke", args.clone());
        assert!(denied.starts_with("denied:"), "{denied}");
        assert!(!target.exists());
    }
    let mut server = vault_writer(&f);
    server.ok("fub_invoke", args);
    assert!(target.exists());
}

/// Anche la prova guarda il disco fuori dal vault: dice se una cartella c'è,
/// se un percorso è libero, quante voci ha uno snapshot.
#[test]
fn anche_la_prova_fuori_dal_vault_vuole_tutto_il_vault() {
    let f = fixture();
    let outside = f.vault.parent().unwrap();
    let there = outside.join("esterna");
    std::fs::create_dir(&there).unwrap();
    let missing = outside.join("manca");
    let calls = |target: &std::path::Path| {
        [
            json!({ "command": "mount.add", "args": { "name": "m", "target": target, "namespace": "ext" } }),
            json!({ "command": "vault.snapshot.create", "args": { "target": target } }),
            json!({ "command": "vault.snapshot.apply", "args": { "source": target } }),
            json!({ "command": "vault.export", "args": { "format": "markdown.files", "target": target } }),
        ]
    };
    let mut server = writer(&f);
    // Il rifiuto è lo stesso che il percorso ci sia o no.
    for (present, absent) in calls(&there).into_iter().zip(calls(&missing)) {
        let denied = server.refused("fub_invoke", present);
        assert!(denied.starts_with("denied:"), "{denied}");
        assert_eq!(denied, server.refused("fub_invoke", absent));
    }
    drop(server);
    let mut server = vault_writer(&f);
    let [_, create, _, _] = calls(&missing);
    assert_eq!(server.ok("fub_invoke", create)["dry_run"], true);
    assert!(!missing.exists());
}

#[cfg(unix)]
#[test]
fn un_collegamento_si_giudica_dal_posto_vero() {
    use std::os::unix::fs::symlink;
    let f = fixture();
    std::fs::create_dir(f.vault.join("Agente/vera")).unwrap();
    put(&f, "Agente/vera/dentro.md", "# Dentro\n");
    put(&f, "Diario/tela.canvas", EMPTY_CANVAS);
    put(&f, "Diario/foto.png", png(1234, 77));
    put(&f, "Diario/oggi.md", "# Oggi\n\nparolarara\n");
    let diary = text(&f, "Diario/oggi.md");
    symlink("../Diario", f.vault.join("Agente/dir")).unwrap();
    symlink("../Diario/oggi.md", f.vault.join("Agente/nota.md")).unwrap();
    symlink("../Diario/manca.md", f.vault.join("Agente/rotta.md")).unwrap();
    symlink("vera", f.vault.join("Agente/altra")).unwrap();
    let base = revision(&mut writer(&f), "Diario/oggi.md");
    let before = names(&f.vault.join("Diario"));
    let mut server = limited(&f);
    for (tool, args) in [
        ("fub_read", json!({ "doc": "Agente/dir/oggi.md" })),
        ("fub_read", json!({ "doc": "Agente/dir/manca.md" })),
        ("fub_read", json!({ "doc": "Agente/nota.md" })),
        ("fub_read", json!({ "doc": "Agente/rotta.md" })),
        ("fub_read_model", json!({ "doc": "Agente/dir/oggi.md" })),
        ("fub_read_model", json!({ "doc": "Agente/nota.md" })),
        (
            "fub_canvas_read",
            json!({ "doc": "Agente/dir/tela.canvas" }),
        ),
        ("fub_preview", json!({ "doc": "Agente/dir/foto.png" })),
        (
            "fub_write",
            json!({ "doc": "Agente/dir/oggi.md", "text": "x", "base": base }),
        ),
        (
            "fub_write",
            json!({ "doc": "Agente/nota.md", "text": "x", "base": base }),
        ),
        ("fub_create", json!({ "name": "Agente/dir/nuova" })),
        ("fub_create", json!({ "name": "Agente/dir/oggi" })),
        (
            "fub_create",
            json!({ "name": "Agente/dir/nuova", "text": "x" }),
        ),
        ("fub_create", json!({ "name": "Agente/rotta", "text": "x" })),
        (
            "fub_create",
            json!({ "name": "Agente/copia", "template": "Agente/dir/oggi" }),
        ),
        (
            "fub_create",
            json!({ "name": "Agente/copia", "template": "Agente/nota" }),
        ),
        ("fub_canvas_create", json!({ "name": "Agente/dir/tela" })),
        (
            "fub_canvas_create",
            json!({ "name": "nuova", "folder": "Agente/dir" }),
        ),
    ] {
        let denied = server.refused(tool, args.clone());
        assert!(denied.starts_with("denied:"), "{tool} {args}: {denied}");
    }
    assert_eq!(names(&f.vault.join("Diario")), before);
    assert_eq!(text(&f, "Diario/oggi.md"), diary);
    assert!(!f.vault.join("Agente/copia.md").exists());
    // Un collegamento non si indicizza: le ricerche non lo seguono.
    let found = server.ok("fub_search", json!({ "query": "parolarara" }));
    assert_eq!(found["total"], 0, "{found}");
    // Uno che porta sotto le stesse radici vale come il posto vero.
    let read = server.ok("fub_read", json!({ "doc": "Agente/altra/dentro.md" }));
    assert_eq!(read["text"], "# Dentro\n");
    drop(server);
    // Chi legge tutto legge anche dal collegamento, ma ci scrive solo se il
    // posto vero sta sotto le radici di scrittura.
    let mut server = writer(&f);
    server.ok("fub_read", json!({ "doc": "Agente/dir/oggi.md" }));
    let denied = server.refused(
        "fub_write",
        json!({ "doc": "Agente/dir/oggi.md", "text": "x", "base": base }),
    );
    assert!(denied.starts_with("denied:"), "{denied}");
    assert_eq!(text(&f, "Diario/oggi.md"), diary);
}

#[test]
fn una_lavagna_cambiata_non_si_misura() {
    let f = fixture();
    put(&f, "Diario/foto.png", png(1234, 77));
    put(&f, "Agente/tela.canvas", EMPTY_CANVAS);
    let mut server = limited(&f);
    let base = revision(&mut server, "Agente/tela.canvas");
    put(&f, "Agente/tela.canvas", canvas_with("Diario/foto.png"));
    let refused = server.refused(
        "fub_canvas_apply",
        json!({ "doc": "Agente/tela.canvas", "ops": [{ "op": "resize", "id": "foto", "fit": "content" }], "base": base }),
    );
    assert!(refused.starts_with("conflict"), "{refused}");
}
