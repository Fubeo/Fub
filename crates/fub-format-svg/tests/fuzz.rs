//! Disegni (`.svg` di FubDraw) e annotazioni dei PDF (`.fubann`) guasti:
//! nessuno fa cadere il programma, i riferimenti restano dentro il testo, ciò
//! che si legge si riscrive uguale e i ritocchi dei riferimenti si rileggono
//! (`fub_testkit::fuzz`).

use fub_abi::format::ParseContext;
use fub_format_svg::{FubannProvider, SvgProvider};
use fub_testkit::fuzz::{provider_holds, run};

const REPRO: &str = "cargo test -p fub-format-svg --test tutti -- fuzz";

const HOSTILE: &[&[u8]] = &[
    b"<",
    b">",
    b"/>",
    b"</g>",
    b"<g>",
    b"<![CDATA[",
    b"]]>",
    b"<!--",
    b"-->",
    b"&amp;",
    b"&#0;",
    b"&#x110000;",
    b"&nope;",
    b"\"",
    b"'",
    b"=",
    b" fub:page=\"0\"",
    b" fub:pages=\"-1\"",
    b" transform=\"matrix(1e308 0 0 1e308 0 0)\"",
    b" d=\"M0 0 L1e400 NaN\"",
    b" href=\"#\"",
    b" xlink:href=\"Nota.md\"",
    b" fub:brush=\"pf1 size=-1\"",
    b"<?xml version=\"1.0\"?>",
    b"<!DOCTYPE svg [<!ENTITY a \"aa\">]>",
    b"&a;",
    b" id=\"p0001\"",
    b"<use href=\"#p0001\"/>",
];

fn seeds(files: &[&'static str]) -> Vec<&'static [u8]> {
    files.iter().map(|s| s.as_bytes()).collect()
}

#[test]
fn no_broken_drawing_breaks_a_property() {
    let provider = SvgProvider::new();
    let ctx = ParseContext::obsidian("disegno.svg");
    let files = [
        include_str!("fixtures/drawing.svg"),
        include_str!("fixtures/boards.svg"),
        include_str!("fixtures/foreign-crlf-bom.svg"),
    ];
    run(
        "disegni guasti",
        REPRO,
        2_000,
        &seeds(&files),
        HOSTILE,
        |input| provider_holds(&provider, &ctx, input),
    );
}

#[test]
fn no_broken_annotation_file_breaks_a_property() {
    let provider = FubannProvider::new();
    let ctx = ParseContext::obsidian("Bando di gara.pdf.fubann");
    let files = [include_str!("fixtures/annotations.fubann")];
    run(
        "annotazioni guaste",
        REPRO,
        2_000,
        &seeds(&files),
        HOSTILE,
        |input| provider_holds(&provider, &ctx, input),
    );
}
