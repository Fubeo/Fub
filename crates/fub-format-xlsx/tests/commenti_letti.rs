//! Prove del comando composto di sola lettura `fub.comments` (Piano 7 T46).

use crate::common;

use common::{command, give, open, sheet, Package};
use fub_abi::{GridBytesProvider, GridJournal, Revision};
use fub_format_xlsx::grid::XlsxGridProvider;
use serde_json::{json, Value as Json};

fn read_comments(provider: &mut XlsxGridProvider, instance: &str, rev: &Revision) -> Vec<Json> {
    let out =
        give(provider, instance, rev, command("fub.comments", "{}", "A1")).expect("fub.comments");
    let parsed: Json =
        serde_json::from_str(out.result.as_deref().expect("result json")).expect("valid json");
    parsed["comments"]
        .as_array()
        .expect("comments array")
        .clone()
}

#[test]
fn comments_elenca_tutti_i_commenti_ordinati_senza_toccare_selezione_o_giornale() {
    let pkg = Package {
        sheets: vec![
            sheet(
                "Uno",
                r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row></sheetData>"#,
            ),
            sheet(
                "Due",
                r#"<sheetData><row r="1"><c r="A1"><v>3</v></c></row></sheetData>"#,
            ),
        ],
        ..Default::default()
    };
    let bytes = pkg.bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::default());

    // Cartella vuota di commenti -> lista vuota, nessuna modalità a comandi.
    let empty = read_comments(&mut provider, &session.instance, &session.revision);
    assert!(empty.is_empty());
    let unchanged = provider
        .bytes_to_write(&session.instance, session.revision.clone())
        .expect("bytes_to_write");
    assert_eq!(unchanged, bytes);

    // Aggiunge due commenti su Uno (prima B3 poi A1 per verificare l'ordinamento per riga/colonna).
    let out1 = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command(
            "review.newComment",
            r#"{"text":"Nota in basso","author":"Anna"}"#,
            "B3",
        ),
    )
    .expect("newComment B3");
    let out2 = give(
        &mut provider,
        &session.instance,
        &out1.commit.revision,
        command(
            "review.newComment",
            r#"{"text":"Nota in alto","author":"Luca"}"#,
            "A1",
        ),
    )
    .expect("newComment A1");

    // Legge i commenti: ordinati A1 poi B3, senza spostare la selezione.
    let before_read_sel = out2.selection.clone();
    let read_out = give(
        &mut provider,
        &session.instance,
        &out2.commit.revision,
        command("fub.comments", "{}", "A1"),
    )
    .expect("fub.comments after add");
    assert_eq!(read_out.selection, before_read_sel);

    let parsed: Json =
        serde_json::from_str(read_out.result.as_deref().expect("result")).expect("json");
    let list = parsed["comments"].as_array().expect("array");
    assert_eq!(list.len(), 2);
    assert_eq!(list[0]["sheet"], "s1");
    assert_eq!(list[0]["cell"], "A1");
    assert_eq!(list[0]["text"], "Nota in alto");
    assert_eq!(list[0]["replies"], json!([]));
    assert_eq!(list[0]["resolved"], false);
    assert_eq!(list[1]["sheet"], "s1");
    assert_eq!(list[1]["cell"], "B3");
    assert_eq!(list[1]["text"], "Nota in basso");
}
