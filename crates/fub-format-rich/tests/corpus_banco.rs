//! I documenti del banco e dei test dell'editor dei documenti: nove file in
//! `tests/corpus/banco/`, scritti da qui con i byte fissi (lo zip non
//! comprime e ha la data fissa, gli id e le date sono scritti a mano), così
//! che il banco li serva al finto host come se fossero sul disco.
//!
//! Il contenuto della lettera, del verbale e dell'elenco vecchio è quello dei
//! documenti d'esempio del simulatore; gli altri mostrano ciascuno una parte
//! (i commenti, le revisioni, le proprietà, l'inchiostro, le 48 pagine delle
//! misure) e il file rotto.
//!
//! In `convertiti/` stanno i pacchetti del verbale e dell'elenco vecchio:
//! l'host non dà all'editor i byte dell'`.odt` e dell'`.rtf`, ma il `.docx` in
//! cui l'importatore li converte (`open_package`), e il banco serve quelli.
//!
//! Senza variabili il test confronta i file sul disco con quelli scritti qui,
//! byte per byte, e fallisce nominando il primo diverso. Dopo un cambio voluto
//! (un generatore, un codec aggiornato) si riscrivono con
//! `UPDATE_MIRROR=1 cargo test -p fub-format-rich --test tutti corpus_banco`.

mod brevi;
mod inchiostro;
mod lettera;
mod lunga;
mod pacchetto;
mod testo;

use std::path::PathBuf;

use fub_format_rich::{open_package, Codec, ReadOnly, RichError};

/// Chi scrive un documento.
type Writer = fn() -> Vec<u8>;

/// I nove documenti, col nome del file e chi lo scrive.
const CORPUS_BANCO: &[(&str, Writer)] = &[
    ("lettera.docx", lettera::lettera),
    ("verbale.odt", brevi::verbale),
    ("vecchio.rtf", brevi::vecchio),
    ("rotto.docx", brevi::rotto),
    ("commenti.docx", brevi::commenti),
    ("revisioni.docx", brevi::revisioni),
    ("info.docx", brevi::info),
    ("inchiostro.docx", inchiostro::inchiostro),
    ("lunga.docx", lunga::lunga),
];

/// I pacchetti dei file importati, come li dà l'host.
const CONVERTITI: &[(&str, Writer)] = &[
    ("convertiti/verbale.docx", || {
        converted(Codec::Odt, "verbale.odt")
    }),
    ("convertiti/vecchio.docx", || {
        converted(Codec::Rtf, "vecchio.rtf")
    }),
];

fn converted(codec: Codec, source: &str) -> Vec<u8> {
    open_package(codec, &written(source))
        .expect(source)
        .converted
        .expect(source)
}

fn dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/corpus/banco")
}

fn written(name: &str) -> Vec<u8> {
    let (_, make) = CORPUS_BANCO
        .iter()
        .find(|(file, _)| *file == name)
        .expect(name);
    make()
}

#[test]
fn i_documenti_del_banco_sono_quelli_scritti_qui() {
    let update = std::env::var_os("UPDATE_MIRROR").is_some();
    let mut differ = Vec::new();
    for (name, make) in CORPUS_BANCO.iter().chain(CONVERTITI) {
        let bytes = make();
        let path = dir().join(name);
        if update {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, &bytes).unwrap();
            continue;
        }
        match std::fs::read(&path) {
            Ok(on_disk) if on_disk == bytes => {}
            Ok(on_disk) => {
                let at = on_disk
                    .iter()
                    .zip(&bytes)
                    .position(|(a, b)| a != b)
                    .unwrap_or(on_disk.len().min(bytes.len()));
                differ.push(format!(
                    "{name}: diverso dal byte {at} ({} sul disco, {} scritti qui)",
                    on_disk.len(),
                    bytes.len()
                ));
            }
            Err(error) => differ.push(format!("{name}: {error}")),
        }
    }
    assert!(
        differ.is_empty(),
        "il primo documento del banco diverso è {}; tutti: {differ:#?}. Se il cambio è voluto: \
         UPDATE_MIRROR=1 cargo test -p fub-format-rich --test tutti corpus_banco",
        differ.first().map(String::as_str).unwrap_or_default()
    );
}

#[test]
fn chi_scrive_i_documenti_dà_sempre_gli_stessi_byte() {
    for (name, make) in CORPUS_BANCO.iter().chain(CONVERTITI) {
        assert!(make() == make(), "{name}");
    }
}

fn read(name: &str) -> wordcraft_doc::Document {
    Codec::Docx.read(&written(name)).expect(name)
}

fn paragraphs(
    document: &wordcraft_doc::Document,
) -> impl Iterator<Item = &wordcraft_doc::Paragraph> {
    document.body.iter().filter_map(|block| block.as_para())
}

#[test]
fn i_docx_si_aprono_e_si_scrivono() {
    for name in [
        "lettera.docx",
        "commenti.docx",
        "info.docx",
        "inchiostro.docx",
        "lunga.docx",
    ] {
        let opened = open_package(Codec::Docx, &written(name)).expect(name);
        assert_eq!(opened.readonly, None, "{name}");
        assert_eq!(opened.converted, None, "{name}: un docx è già il pacchetto");
    }
    // Le revisioni si aprono; se si scrivono lo dice la politica del codec
    // (oggi i cambi di formato registrati non si scrivono).
    let opened = open_package(Codec::Docx, &written("revisioni.docx")).expect("revisioni");
    assert!(
        matches!(opened.readonly, None | Some(ReadOnly::Revisions)),
        "{:?}",
        opened.readonly
    );
}

#[test]
fn l_odt_e_l_rtf_si_aprono_convertiti_in_sola_lettura() {
    for (codec, name, first) in [
        (Codec::Odt, "verbale.odt", "Verbale di consegna"),
        (Codec::Rtf, "vecchio.rtf", "Elenco delle opere, 2019"),
    ] {
        let opened = open_package(codec, &written(name)).expect(name);
        assert_eq!(opened.readonly, Some(ReadOnly::Import), "{name}");
        let package = Codec::Docx.read(&converted(codec, name)).expect(name);
        assert_eq!(
            paragraphs(&package).next().map(|p| p.plain_text()),
            Some(first.to_owned()),
            "{name}"
        );
    }
}

#[test]
fn il_file_rotto_non_si_apre_e_lo_dice() {
    let error = open_package(Codec::Docx, &written("rotto.docx")).err();
    assert!(
        matches!(error, Some(RichError::Codec(_) | RichError::Malformed(_))),
        "{error:?}"
    );
}

#[test]
fn ogni_documento_ha_la_sua_parte() {
    let lettera = read("lettera.docx");
    assert_eq!(lettera.comments.len(), 2);
    assert_eq!(lettera.comments.get(&1).and_then(|c| c.parent), Some(0));

    let commenti = read("commenti.docx");
    assert_eq!(commenti.comments.len(), 6);
    let resolved = commenti.comments.values().filter(|c| c.resolved).count();
    assert_eq!(resolved, 2, "la discussione chiusa");
    let replies = commenti
        .comments
        .values()
        .filter(|c| c.parent.is_some())
        .count();
    assert_eq!(replies, 3);

    let info = read("info.docx");
    assert_eq!(info.core.title, "Scheda: «Le barche»");
    assert_eq!(info.core.creator, "Elena Ferri");
    assert_eq!(info.core.revision, 7);

    let lunga = read("lunga.docx");
    let starts = paragraphs(&lunga)
        .filter(|p| p.props.page_break_before == Some(true))
        .count();
    assert_eq!(starts + 1, lunga::PAGES, "un capitolo per pagina");
}
