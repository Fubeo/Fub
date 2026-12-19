//! Prove del comando composto di sola lettura `fub.comments` (Piano 7 T46).

use crate::common;

use common::{command, give, open, part, sheet, Package};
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

#[test]
fn comments_dice_foglio_testo_della_cella_risposte_e_risolti_e_l_eliminato_non_torna() {
    let pkg = Package {
        sheets: vec![
            sheet(
                "Uno",
                r#"<sheetData><row r="1"><c r="A1"><v>680</v></c></row></sheetData>"#,
            ),
            sheet(
                "Due",
                r#"<sheetData><row r="1"><c r="A1"><v>3</v></c></row></sheetData>"#,
            ),
        ],
        ..Default::default()
    };
    let (mut provider, session) = open(&pkg.bytes(), &GridJournal::default());
    let mut revision = session.revision.clone();
    for (id, params, sheet) in [
        (
            "review.newComment",
            r#"{"text":"Altro foglio","author":"Luca"}"#,
            "s2",
        ),
        (
            "review.newComment",
            r#"{"text":"Torna?","author":"Anna"}"#,
            "s1",
        ),
        (
            "review.replyComment",
            r#"{"text":"Sì","author":"Luca"}"#,
            "s1",
        ),
        ("review.resolveComment", r#"{"resolved":true}"#, "s1"),
    ] {
        let mut request = command(id, params, "A1");
        request.sheet = sheet.into();
        revision = give(&mut provider, &session.instance, &revision, request)
            .unwrap_or_else(|error| panic!("{id}: {error:?}"))
            .commit
            .revision;
    }

    // Salvato e riaperto: i due fogli, il testo della cella, la risposta.
    let written = provider
        .bytes_to_write(&session.instance, revision)
        .expect("bytes_to_write");
    let (mut provider, session) = open(&written, &GridJournal::default());
    let list = read_comments(&mut provider, &session.instance, &session.revision);
    let read: Vec<_> = list
        .iter()
        .map(|item| {
            (
                item["sheet"].as_str().unwrap(),
                item["cell"].as_str().unwrap(),
                item["display"].as_str().unwrap(),
                item["text"].as_str().unwrap(),
                item["resolved"].as_bool().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        read,
        [
            ("s1", "A1", "680", "Torna?", true),
            ("s2", "A1", "3", "Altro foglio", false),
        ]
    );
    assert_eq!(list[0]["replies"][0]["author"], "Luca");
    assert_eq!(list[0]["replies"][0]["text"], "Sì");

    // Il cestino del riquadro: il commento sparisce anche dal file, e il
    // resto del pacchetto resta com'era.
    let out = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("review.deleteComment", r#"{"cell":"A1"}"#, "A1"),
    )
    .expect("deleteComment");
    let after = provider
        .bytes_to_write(&session.instance, out.commit.revision)
        .expect("bytes_to_write");
    let (mut provider, session) = open(&after, &GridJournal::default());
    let list = read_comments(&mut provider, &session.instance, &session.revision);
    assert_eq!(list.len(), 1);
    assert_eq!(list[0]["sheet"], "s2");
    for name in [
        "xl/workbook.xml",
        "xl/styles.xml",
        "xl/worksheets/sheet2.xml",
    ] {
        assert_eq!(part(&after, name), part(&written, name), "{name}");
    }
}
