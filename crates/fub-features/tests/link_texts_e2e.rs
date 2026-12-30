// Usa il vault di prova di `folders_e2e`, che vive con la feature `commands`.
#![cfg(feature = "commands")]
//! **Il testo di partenza dei link** in una rinomina disfatta: torna solo a chi
//! disfa davvero, e non ruba mai un link che deve seguire il suo file.

use std::time::{Duration, Instant};

use fub_abi::model::DocId;
use fub_abi::WriteBase;
use fub_kernel::Workspace;

use crate::folders_e2e::{mv, text, there_and_back, Vault};

fn after(files: &[(&str, &str)], steps: &[(&str, &str)]) -> (Vault, Workspace) {
    let vault = Vault::with(files);
    let mut ws = vault.open();
    for (from, to) in steps {
        mv(&mut ws, from, to);
    }
    (vault, ws)
}

/// `[x](b.png)` è rotto, `a.png` prende quel nome e il link comincia a puntarlo.
/// Il testo rotto torna solo se la rinomina dopo è proprio quella all'incontrario
/// e la nota non è cambiata; sennò il link segue il file.
#[test]
fn a_once_broken_link_follows_the_file_unless_the_rename_is_undone() {
    let note = ("L.md", "[x](b.png)");
    let image = ("a.png", "A");
    let (_dir, ws) = after(&[note, image], &[("a.png", "b.png"), ("b.png", "a.png")]);
    assert_eq!(text(&ws, "L.md"), "[x](b.png)", "disfatta");

    let (_dir, ws) = after(
        &[note, image, ("Q/b.png", "altro")],
        &[("a.png", "b.png"), ("L.md", "Q/L.md"), ("b.png", "a.png")],
    );
    assert_eq!(
        text(&ws, "Q/L.md"),
        "[x](../a.png)",
        "nota spostata nel mentre"
    );

    let (_dir, ws) = after(
        &[
            ("L.md", "[x](b.md) [y](a.md)"),
            ("a.md", "A"),
            ("Q/b.md", "altro"),
        ],
        &[("a.md", "b.md"), ("L.md", "Q/L.md"), ("b.md", "a.md")],
    );
    assert_eq!(text(&ws, "Q/L.md"), "[x](../a.md) [y](../a.md)");

    let (_dir, ws) = after(
        &[note, image],
        &[("a.png", "b.png"), ("b.png", "c.png"), ("c.png", "a.png")],
    );
    assert_eq!(text(&ws, "L.md"), "[x](a.png)", "giro per un terzo nome");
}

/// Lo stesso quando a spostarsi è la nota, che dal posto nuovo trova per caso
/// un file.
#[test]
fn a_note_that_found_a_file_by_moving_keeps_it_when_the_file_moves() {
    let files = [
        ("P/S.md", "![](foto.png)"),
        ("Q/foto.png", "A"),
        ("P/z.png", "Z"),
    ];
    let (_dir, ws) = after(&files, &[("P/S.md", "Q/S.md"), ("Q/S.md", "P/S.md")]);
    assert_eq!(text(&ws, "P/S.md"), "![](foto.png)", "disfatta");

    let (_dir, ws) = after(
        &files,
        &[
            ("P/S.md", "Q/S.md"),
            ("Q/foto.png", "R/foto.png"),
            ("Q/S.md", "P/S.md"),
        ],
    );
    assert_eq!(text(&ws, "P/S.md"), "![](../R/foto.png)");

    let (_dir, ws) = after(
        &files,
        &[
            ("P/S.md", "Q/S.md"),
            ("Q/foto.png", "R/foto.png"),
            ("P/z.png", "P/foto.png"),
            ("Q/S.md", "P/S.md"),
        ],
    );
    assert_eq!(text(&ws, "P/S.md"), "![](../R/foto.png)");

    // Nel posto vecchio è arrivato un altro file con quel nome.
    let (_dir, ws) = after(
        &files,
        &[
            ("P/S.md", "Q/S.md"),
            ("P/z.png", "P/foto.png"),
            ("Q/S.md", "P/S.md"),
        ],
    );
    assert_eq!(text(&ws, "P/S.md"), "![](../Q/foto.png)");
}

/// Una nota scritta a mano, o cancellata e rifatta, non è più quella di cui si
/// ricordava il testo: i suoi link seguono il file.
#[test]
fn a_note_written_by_someone_forgets_the_old_texts() {
    let files = [("L.md", "[x](b.png)"), ("a.png", "A")];
    let note = DocId::new("L.md");
    let other = "altro testo ![vista](b.png)";
    for deleted in [false, true] {
        let (_dir, mut ws) = after(&files, &[("a.png", "b.png")]);
        if deleted {
            ws.delete_document(&note).unwrap();
        }
        ws.write_document(&note, other, WriteBase::Dictated)
            .unwrap();
        mv(&mut ws, "b.png", "a.png");
        assert_eq!(
            text(&ws, "L.md"),
            "altro testo ![vista](a.png)",
            "{deleted}"
        );
    }
}

/// `](` dentro il codice o un attributo HTML non apre la destinazione.
#[test]
fn a_bracket_inside_code_or_a_tag_does_not_open_the_destination() {
    for (body, moved) in [
        ("[`x](y`](b.md) fine", "[`x](y`](../b.md) fine"),
        (
            "[`x](y`][r] resto\n\n[r]: b.md\n",
            "[`x](y`][r] resto\n\n[r]: ../b.md\n",
        ),
        (
            "[<a title=\"](\">z</a>][r] resto\n\n[r]: img/foto.png\n",
            "[<a title=\"](\">z</a>][r] resto\n\n[r]: ../img/foto.png\n",
        ),
    ] {
        there_and_back(body, moved);
    }
}

/// Ogni link riprende il suo testo, qualunque cosa succeda agli altri della
/// stessa nota: due definizioni che a metà strada dicono lo stesso percorso non
/// si scambiano né si perdono.
#[test]
fn two_definitions_that_met_half_way_part_again() {
    let image = "![](img/a\\(b.png)";
    for (body, moved) in [
        (
            format!("[a][r] [b][s] {image}\n\n[r]: img/foto\\_1.png\n[s]: ./img/foto_1.png\n"),
            "[a][r] [b][s] ![](../img/a%28b.png)\n\n[r]: ../img/foto_1.png\n[s]: ../img/foto_1.png\n",
        ),
        (
            // Lo stesso percorso decodificato già in partenza.
            format!("[a][r] [b][s] [c][r] {image}\n\n[r]: img/foto\\_1.png\n[s]: img/foto_1.png\n"),
            "[a][r] [b][s] [c][r] ![](../img/a%28b.png)\n\n[r]: ../img/foto_1.png\n[s]: ../img/foto_1.png\n",
        ),
        (
            // Due definizioni scritte uguali: tornano tutte e due.
            "[a][r] [b][s] [c][r] e altro testo\n\n[r]: img/foto\\_1.png\n[s]: <img/foto\\_1.png>\n[t]: img/foto\\_1.png\n".to_string(),
            "[a][r] [b][s] [c][r] e altro testo\n\n[r]: ../img/foto_1.png\n[s]: <../img/foto_1.png>\n[t]: img/foto\\_1.png\n",
        ),
    ] {
        there_and_back(&body, moved);
    }
}

/// Quattrocento link che il formato non sa riscrivere non costano il quadrato
/// di una nota lunga (erano undici secondi).
#[test]
fn many_refused_links_do_not_cost_the_square() {
    let links = 400;
    let body: String = (0..links)
        .map(|i| format!("[z{i}](b.md)\n\n> [r{i}][x\n> y]\n\n"))
        .collect();
    let body = format!("{body}[x y]: img/foto.png\n[z]: img/foto.png\n");
    let vault = Vault::with(&[("a.md", &body), ("img/foto.png", "x"), ("b.md", "b")]);
    let mut ws = vault.open();
    let started = Instant::now();
    ws.rename_document(&DocId::new("a.md"), &DocId::new("sub/a.md"))
        .expect_err("i collegamenti rimasti si dicono");
    let took = started.elapsed();
    let moved = text(&ws, "sub/a.md");
    assert_eq!(moved.matches("(../b.md)").count(), links);
    assert_eq!(moved.matches("]: img/foto.png").count(), 2);
    assert!(took < Duration::from_secs(4), "{took:?}");
}
