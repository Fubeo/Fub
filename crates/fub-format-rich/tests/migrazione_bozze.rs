//! Le bozze dell'editor di prima portate al pacchetto
//! ([`fub_format_rich::migrazione_bozze`]): una bozza vera dello schema 4,
//! congelata in `tests/fixtures/opaque/schema-4/`, diventa un `.docx` che
//! dice il testo della bozza.

use std::path::PathBuf;

use fub_format_rich::migrazione_bozze::{draft_package, is_projection_draft};
use fub_format_rich::projection::{Block, Inline, Projection};
use fub_format_rich::{open_unremembered, Codec};

fn fixture(name: &str) -> Vec<u8> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/opaque/schema-4");
    std::fs::read(dir.join(name)).unwrap()
}

fn texts(projection: &Projection) -> Vec<String> {
    projection
        .blocks
        .iter()
        .filter_map(|block| match block {
            Block::Para(para) => Some(
                para.c
                    .iter()
                    .filter_map(|inline| match inline {
                        Inline::Text { x, .. } => Some(x.as_str()),
                        _ => None,
                    })
                    .collect(),
            ),
            _ => None,
        })
        .collect()
}

#[test]
fn una_bozza_della_proiezione_diventa_il_pacchetto_che_dice_il_suo_testo() {
    let base = fixture("base.docx");
    let draft = String::from_utf8(fixture("projection.json")).unwrap();
    assert!(is_projection_draft(&draft));
    let package = draft_package(Codec::Docx, &base, &draft).unwrap();
    assert_ne!(package, base, "la bozza cambia il documento");

    let reopened =
        Projection::from_json(&open_unremembered(Codec::Docx, &package).unwrap().projection)
            .unwrap();
    let wanted = Projection::from_json(&draft).unwrap();
    assert_eq!(texts(&reopened), texts(&wanted));

    // Una bozza uguale al file dà il file.
    let same = open_unremembered(Codec::Docx, &base).unwrap().projection;
    assert_eq!(draft_package(Codec::Docx, &base, &same).unwrap(), base);
}

#[test]
fn ciò_che_non_è_una_proiezione_non_si_converte() {
    for text in [
        "",
        "fub-docx-pacchetto 1\nUEsDBA==",
        "{\"format\":\"altro\"}",
        "{rotto",
    ] {
        assert!(!is_projection_draft(text), "{text}");
    }
    let draft = String::from_utf8(fixture("projection.json")).unwrap();
    // Un documento che non si legge più: la bozza resta a chi chiama.
    assert!(draft_package(Codec::Docx, b"non uno zip", &draft).is_err());
}
