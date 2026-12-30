//! L'export HTML di una nota sul montaggio vero: la resa di stampa, con le
//! immagini del vault e le note incorporate dentro il file, e nel rapporto
//! ciò che un file statico non può portare.

use camino::Utf8PathBuf;
use fub_abi::model::DocId;
use fub_abi::transfer::{ArtifactContent, ExportReport, ExportRequest, ExportSelection};
use fub_host::Host;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nfinto";

fn export(files: &[(&str, &[u8])], doc: &str) -> ExportReport {
    export_with(files, doc, serde_json::Value::Null)
}

fn export_with(files: &[(&str, &[u8])], doc: &str, options: serde_json::Value) -> ExportReport {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    for (path, bytes) in files {
        let path = root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }
    let host = Host::without_watcher();
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();
    let request = ExportRequest::new(
        "importers.html",
        ExportSelection::Documents(vec![DocId::new(doc)]),
    )
    .with_options(options);
    let report = host
        .invoke_job(
            None,
            "fub.importers",
            "import.transfer",
            serde_json::json!({"op": "export", "request": request}),
        )
        .expect("l'export HTML gira");
    serde_json::from_value(report).unwrap()
}

fn page(report: &ExportReport) -> String {
    match &report.artifacts[0].content {
        ArtifactContent::Bytes(bytes) => String::from_utf8(bytes.clone()).unwrap(),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_note_becomes_one_inert_file_with_its_images_and_embeds_inside() {
    let report = export(
        &[
            (
                "note/Viaggio.md",
                "# Viaggio\n\nTesto con **forza**.\n\n![Il lago](img/lago.png)\n\n![[Diario]]\n\n![[Assente]]\n\n![remota](https://esempio.it/x.png)\n"
                    .as_bytes(),
            ),
            ("note/img/lago.png", PNG),
            ("Diario.md", b"Una riga del diario.\n\n![[Viaggio]]\n"),
        ],
        "note/Viaggio.md",
    );
    assert_eq!(report.artifacts.len(), 1);
    assert_eq!(report.artifacts[0].path, "note/Viaggio.html");
    let html = page(&report);
    assert!(html.starts_with("<!doctype html>"), "{html}");
    assert!(html.contains("<title>Viaggio</title>"), "{html}");
    assert!(
        html.contains("default-src 'none'"),
        "il file non carica niente: {html}"
    );
    assert!(html.contains("<strong>forza</strong>"), "{html}");
    assert!(
        html.contains("<img alt=\"Il lago\" src=\"data:image/png;base64,iVBORw0KGgpmaW50bw==\">"),
        "l'immagine del vault entra nel file: {html}"
    );
    assert!(
        html.contains("Una riga del diario."),
        "la nota incorporata entra: {html}"
    );
    assert!(
        html.contains("<a href=\"https://esempio.it/x.png\">"),
        "la remota resta un collegamento: {html}"
    );
    let notes: Vec<&str> = report
        .log
        .iter()
        .map(|note| note.message.as_str())
        .collect();
    assert!(
        notes
            .iter()
            .any(|note| note.contains("`Assente`") && note.contains("is not in the vault")),
        "{notes:?}"
    );
    assert!(
        notes.iter().any(|note| note.contains("remote")),
        "{notes:?}"
    );
    assert!(
        notes.iter().any(
            |note| note.contains("note/Viaggio.md") && note.contains("embeds itself in a loop")
        ),
        "Viaggio dentro Diario dentro Viaggio è un giro: {notes:?}"
    );
}

#[test]
fn a_diagram_is_named_in_the_file_and_in_the_report() {
    let report = export(
        &[(
            "Schema.md",
            b"# Schema\n\n```mermaid\ngraph TD; A-->B;\n```\n",
        )],
        "Schema.md",
    );
    let html = page(&report);
    let notes: Vec<&str> = report
        .log
        .iter()
        .map(|note| note.message.as_str())
        .collect();
    if cfg!(feature = "blocks") {
        assert!(
            html.contains("data-custom-kind=\"diagram\""),
            "il riquadro dice cosa manca: {html}"
        );
        assert!(
            notes
                .iter()
                .any(|note| note.contains("interactive parts (diagram ×1)")),
            "{notes:?}"
        );
    } else {
        // Senza la feature dei blocchi il recinto resta codice, ed è il testo
        // che l'autore ha scritto: niente da dichiarare.
        assert!(html.contains("graph TD;"), "{html}");
    }
}

/// I commenti con la discussione (`{==passo==}{>>messaggio<<}`): senza
/// l'opzione escono dal file, il passo resta testo; con `{"comments": true}`
/// diventano un rimando dopo il passo e una nota in fondo.
#[test]
fn comments_leave_the_file_or_become_notes_at_the_bottom() {
    let note: &[u8] = "Il {==passo letto==}{>>@Anna Bianchi 2026-11-08 17:40: \
        da rivedere<<}{>>@Bruno: va bene<<} e la fine.\n"
        .as_bytes();
    let files = [("Bozza.md", note)];

    let html = page(&export(&files, "Bozza.md"));
    assert!(html.contains("Il passo letto e la fine."), "{html}");
    for gone in ["da rivedere", "Anna", "{==", "<template", "<section"] {
        assert!(!html.contains(gone), "`{gone}` è rimasto nel file: {html}");
    }

    let html = page(&export_with(
        &files,
        "Bozza.md",
        serde_json::json!({"comments": true}),
    ));
    assert!(
        html.contains("Il passo letto<sup class=\"comment-ref\" id=\"comment-ref-1\">"),
        "{html}"
    );
    assert!(
        html.contains(
            "<li id=\"comment-1\"><p class=\"comment-message\">\
             <span class=\"comment-author\">Anna Bianchi</span> \
             <span class=\"comment-date\">2026-11-08 17:40</span>: da rivedere</p>\
             <p class=\"comment-message\"><span class=\"comment-author\">Bruno</span>: va bene</p>"
        ),
        "i due messaggi della discussione sono una nota sola: {html}"
    );
    assert!(!html.contains("<template"), "{html}");
}

/// Il file di una nota sola torna in memoria, entro il tetto dell'host: ciò che
/// non vi sta resta il suo nome, e la nota esce lo stesso.
#[test]
fn images_beyond_the_room_of_the_host_stay_out_and_the_note_still_leaves() {
    let big = vec![7u8; 13 * 1024 * 1024];
    let report = export(
        &[
            (
                "Foto.md",
                b"# Foto\n\n![](uno.png)\n\n![](due.png)\n\nFine.\n",
            ),
            ("uno.png", &big),
            ("due.png", &big),
        ],
        "Foto.md",
    );
    let html = page(&report);
    assert_eq!(html.matches("src=\"data:image/png").count(), 1);
    assert!(html.contains("Fine."));
    let said: Vec<_> = report
        .log
        .iter()
        .filter(|note| note.message.contains("over the image limit"))
        .collect();
    assert_eq!(said.len(), 1, "una sola non vi sta: {:?}", report.log);
    assert!(said[0].message.contains("due.png"), "{said:?}");
}

/// Con i commenti, entrano anche quelli di una nota incorporata intera; di un
/// brano incorporato il rapporto dice che non ci sono.
#[test]
fn comments_of_an_embedded_note_follow_the_choice() {
    let files: &[(&str, &[u8])] = &[
        ("Madre.md", b"# Madre\n\n![[Figlia]]\n"),
        ("Brano.md", b"# Brano\n\n![[Figlia#Parte]]\n"),
        (
            "Figlia.md",
            b"# Figlia\n\n## Parte\n\nUn {==passo==}{>>da rivedere<<} qui.\n",
        ),
    ];
    let with = serde_json::json!({"comments": true});
    let whole = export_with(files, "Madre.md", with.clone());
    assert!(page(&whole).contains("da rivedere"), "{}", page(&whole));
    assert!(!page(&export(files, "Madre.md")).contains("da rivedere"));

    let clipped = export_with(files, "Brano.md", with);
    assert!(page(&clipped).contains("passo"));
    assert!(
        clipped
            .log
            .iter()
            .any(|note| note.message.contains("Figlia") && note.message.contains("comments")),
        "{:?}",
        clipped.log
    );
    assert!(export(files, "Brano.md").log.is_empty());
}
