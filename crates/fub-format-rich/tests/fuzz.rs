//! Documenti guasti (`fub_testkit::fuzz`), a partire dai file del corpus:
//! nessuno fa cadere il programma all'apertura, e un documento che si apre
//! modificabile, salvato con la proiezione che l'apertura ha dato, non ha
//! niente da scrivere.
//!
//! I `.docx` e gli `.odt` sono pacchetti zip: rimescolarne i byte dà quasi
//! sempre uno zip rotto, che si ferma al primo controllo. Qui si rimescola
//! invece una parte XML del pacchetto e lo si richiude; l'RTF e il `.doc` si
//! rimescolano interi.

use std::io::{Cursor, Read, Write};
use std::path::PathBuf;

use fub_format_rich::{open_unremembered, save, Codec, Saved};
use fub_testkit::fuzz::run;

const REPRO: &str = "cargo test -p fub-format-rich --test tutti -- fuzz";

const XML_HOSTILE: &[&[u8]] = &[
    b"<",
    b">",
    b"/>",
    b"</w:p>",
    b"<w:p>",
    b"<w:r><w:t>",
    b"</w:t></w:r>",
    b"<w:tbl>",
    b"</w:tc>",
    b"<w:ins w:id=\"1\">",
    b"<w:del w:id=\"1\">",
    b"<w:commentReference w:id=\"99\"/>",
    b"<w:footnoteReference w:id=\"-1\"/>",
    b"<w:numPr><w:numId w:val=\"999\"/></w:numPr>",
    b"<text:p>",
    b"</text:p>",
    b"<table:table-cell>",
    b"<text:list>",
    b"&amp;",
    b"&#0;",
    b"&x;",
    b"<![CDATA[",
    b"w:val=\"\"",
    b"w:val=\"-1\"",
    b"r:id=\"rId999\"",
    b"w:gridSpan=\"0\"",
    b"w:vMerge=\"restart\"",
    b"<w:sectPr>",
];

const RTF_HOSTILE: &[&[u8]] = &[
    b"{",
    b"}",
    b"\\",
    b"\\par",
    b"\\pard",
    b"\\b",
    b"\\fs-1",
    b"\\u-1?",
    b"\\'ff",
    b"\\bin999999",
    b"{\\*\\shppict",
    b"\\trowd",
    b"\\cell",
    b"\\row",
    b"\\fonttbl",
    b"\\colortbl;",
    b"\\cf999",
];

fn corpus(dir: &str) -> Vec<Vec<u8>> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/corpus")
        .join(dir);
    let mut paths: Vec<PathBuf> = std::fs::read_dir(&root)
        .unwrap_or_else(|e| panic!("{}: {e}", root.display()))
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.is_file())
        .collect();
    paths.sort();
    paths
        .into_iter()
        .map(|path| std::fs::read(path).unwrap())
        .collect()
}

/// L'apertura non cade; se il documento si apre modificabile, salvarlo con
/// la sua proiezione non scrive niente.
fn holds(codec: Codec, bytes: &[u8]) -> Result<(), String> {
    let Ok(opened) = open_unremembered(codec, bytes) else {
        return Ok(());
    };
    if opened.readonly.is_some() || codec == Codec::Doc {
        return Ok(());
    }
    match save(codec, bytes, &opened.projection) {
        Ok(Saved::Unchanged) => Ok(()),
        Ok(Saved::Bytes(written)) => Err(format!(
            "la proiezione dell'apertura, salvata, riscrive il documento ({} byte)",
            written.len()
        )),
        Err(e) => Err(format!("la proiezione dell'apertura non si salva: {e:?}")),
    }
}

/// Le parti di un pacchetto zip, con il loro nome; `None` per un pacchetto
/// che non si legge tutto (i file ostili del corpus, che hanno le loro prove):
/// non è un seme da rimescolare.
fn parts(package: &[u8]) -> Option<Vec<(String, Vec<u8>)>> {
    let mut archive = zip::ZipArchive::new(Cursor::new(package)).ok()?;
    (0..archive.len())
        .map(|i| {
            let mut file = archive.by_index(i).ok()?;
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes).ok()?;
            Some((file.name().ok()?.into_owned(), bytes))
        })
        .collect()
}

/// Il pacchetto con la parte `name` al posto della sua.
fn repacked(package: &[(String, Vec<u8>)], name: &str, part: &[u8]) -> Vec<u8> {
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let stored =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (entry, bytes) in package {
        writer.start_file(entry.as_str(), stored).unwrap();
        writer
            .write_all(if entry == name { part } else { bytes })
            .unwrap();
    }
    writer.finish().unwrap().into_inner()
}

/// Rimescola le parti XML dei pacchetti di `dir`. Ogni seme è una parte,
/// preceduta da due byte che dicono di quale pacchetto e quale parte: un
/// prefisso rimescolato sceglie solo un'altra parte.
fn fuzz_packages(name: &str, dir: &str, codec: Codec, cases: usize) {
    let packages: Vec<Vec<(String, Vec<u8>)>> = corpus(dir)
        .iter()
        .filter_map(|bytes| parts(bytes))
        .collect();
    let mut index: Vec<(usize, String)> = Vec::new();
    let mut seeds: Vec<Vec<u8>> = Vec::new();
    for (p, package) in packages.iter().enumerate() {
        for (entry, bytes) in package {
            if !(entry.ends_with(".xml") || entry.ends_with(".rels")) || bytes.len() > 64 * 1024 {
                continue;
            }
            let mut seed = vec![p as u8, index.len() as u8];
            seed.extend_from_slice(bytes);
            index.push((p, entry.clone()));
            seeds.push(seed);
        }
    }
    assert!(
        index.len() < 256,
        "{name}: troppe parti per il prefisso di un byte"
    );
    let seeds: Vec<&[u8]> = seeds.iter().map(Vec::as_slice).collect();
    run(name, REPRO, cases, &seeds, XML_HOSTILE, |input| {
        let which = input.get(1).copied().unwrap_or(0) as usize % index.len();
        let (p, entry) = &index[which];
        let part = input.get(2..).unwrap_or_default();
        holds(codec, &repacked(&packages[*p], entry, part))
    });
}

#[test]
fn nessun_docx_guasto_rompe_una_promessa() {
    fuzz_packages("docx guasti", "docx", Codec::Docx, 400);
}

#[test]
fn nessun_odt_guasto_rompe_una_promessa() {
    fuzz_packages("odt guasti", "odt", Codec::Odt, 300);
}

#[test]
fn nessun_rtf_guasto_rompe_una_promessa() {
    let files = corpus("rtf");
    let seeds: Vec<&[u8]> = files.iter().map(Vec::as_slice).collect();
    run("rtf guasti", REPRO, 1_000, &seeds, RTF_HOSTILE, |input| {
        holds(Codec::Rtf, input)
    });
}

#[test]
fn nessun_doc_guasto_fa_cadere_l_apertura() {
    let files = corpus("doc");
    let seeds: Vec<&[u8]> = files.iter().map(Vec::as_slice).collect();
    run(
        "doc guasti",
        REPRO,
        500,
        &seeds,
        &[b"\0\0\0\0", b"\xff\xff\xff\xff", b"\xfe\xff"],
        |input| holds(Codec::Doc, input),
    );
}
