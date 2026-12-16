//! Le lavagne (`.canvas`) guaste: nessuna fa cadere il programma, i
//! riferimenti restano dentro il testo, ciò che si legge si riscrive uguale e
//! i ritocchi dei riferimenti si rileggono (`fub_testkit::fuzz`).

use fub_abi::format::ParseContext;
use fub_format_canvas::CanvasProvider;
use fub_testkit::fuzz::{provider_holds, run};

const SEEDS: &[&str] = &[
    include_str!("fixtures/unicode_escape_unknown.canvas"),
    r#"{"nodes":[],"edges":[]}"#,
    r##"{"nodes":[{"id":"n1","type":"text","x":0,"y":0,"width":200,"height":120,"text":"Vedi [[Nota]] e [qui](cartella/altra.md) è ok","color":"2"},{"id":"n2","type":"file","file":"Cartella/Nota con spazi.md","subpath":"#Titolo","x":300,"y":0,"width":200,"height":120},{"id":"n3","type":"link","url":"https://esempio.it/a?b=c","x":0,"y":200,"width":200,"height":80},{"id":"g","type":"group","label":"Gruppo «uno»","x":-20,"y":-20,"width":600,"height":400,"background":"img.png"}],"edges":[{"id":"e1","fromNode":"n1","fromSide":"right","toNode":"n2","toSide":"left","toEnd":"arrow","label":"→ là"}],"xRoot":{"a":[1,2]}}"##,
    "{\n  \"nodes\": [\n    {\"id\": \"a\", \"type\": \"file\", \"file\": \"img/foto è.png\", \"x\": 1.5, \"y\": -2e3, \"width\": 10, \"height\": 10}\n  ],\n  \"edges\": []\n}\n",
];

const HOSTILE: &[&[u8]] = &[
    b"\"",
    b"\\",
    b"\\u0000",
    b"\\ud800",
    b"\\uDFFF",
    b"{",
    b"}",
    b"[",
    b"]",
    b",",
    b":",
    b"null",
    b"1e999",
    b"-0",
    b"\"type\":\"file\"",
    b"\"file\":\"\"",
    b"\"id\":\"n1\"",
    b"[[",
    b"]]",
    b"[[#^",
    b"](",
    b"\"x\":\"no\"",
    b"\"nodes\":{}",
    b"\"edges\":null",
];

#[test]
fn no_broken_canvas_breaks_a_property() {
    let provider = CanvasProvider::new();
    let ctx = ParseContext::obsidian("lavagna.canvas");
    let seeds: Vec<&[u8]> = SEEDS.iter().map(|s| s.as_bytes()).collect();
    run(
        "lavagne guaste",
        "cargo test -p fub-format-canvas --test fuzz",
        3_000,
        &seeds,
        HOSTILE,
        |input| provider_holds(&provider, &ctx, input),
    );
}
