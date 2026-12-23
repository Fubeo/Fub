//! I comandi che la griglia dà per fermi (`STILL_COMMANDS` di
//! `apps/client/src/editors/grid/engine-moves.ts`): mentre uno di loro è in
//! volo la griglia lascia scrivere, perché ogni cella resta al suo posto. Qui
//! lo dice il motore vero, su un foglio pieno di valori tutti diversi: fuori
//! dalle celle su cui il comando agisce niente cambia. E i comandi che spostano
//! non sono nell'elenco.

use std::collections::BTreeMap;

use crate::common;

use common::{command, give, one_sheet, open};
use fub_abi::{GridBytesProvider, GridCommand, GridJournal, GridWindowRequest};
use fub_format_xlsx::catalogo::comandi;

const ELENCO: &str = include_str!("../../../apps/client/src/editors/grid/engine-moves.ts");

fn fermi() -> Vec<&'static str> {
    let elenco = ELENCO.split("// <fermi>").nth(1).expect("inizio elenco");
    let elenco = elenco.split("// </fermi>").next().unwrap();
    elenco.split('"').skip(1).step_by(2).collect()
}

const RIGHE: u32 = 12;

fn pieno() -> Vec<u8> {
    let mut body = String::from("<dimension ref=\"A1:H12\"/><sheetData>");
    for row in 1..=RIGHE {
        body.push_str(&format!("<row r=\"{row}\">"));
        for (index, column) in "ABCDEFGH".chars().enumerate() {
            let value = row * 10 + index as u32;
            body.push_str(&format!("<c r=\"{column}{row}\"><v>{value}</v></c>"));
        }
        body.push_str("</row>");
    }
    body.push_str("</sheetData>");
    one_sheet(&body)
}

type Celle = BTreeMap<(String, String), String>;

/// Le celle di prima e quelle dopo `dato`, che deve cambiare la cartella.
fn prima_e_dopo(mut dato: GridCommand) -> (Celle, Celle) {
    let (mut provider, session) = open(&pieno(), &GridJournal::new());
    let mut revision = session.revision.clone();
    // Il testo si scrive in una casella, e il foglio ne vuole una.
    if dato.id == "shape.setText" {
        let casella = command("insert.textBox", r#"{"at":"F2"}"#, "F2");
        let esito = give(&mut provider, &session.instance, &revision, casella).unwrap();
        let messa: serde_json::Value = serde_json::from_str(&esito.result.unwrap()).unwrap();
        dato.params = format!(r#"{{"id":{},"text":"testo"}}"#, messa["shape"]);
        revision = esito.commit.revision;
    }
    let celle = |provider: &mut fub_format_xlsx::grid::XlsxGridProvider, revision| -> Celle {
        let window = provider
            .window(
                &session.instance,
                GridWindowRequest {
                    revision,
                    sheet: "s1".into(),
                    row_start: 0,
                    row_count: 20,
                    column_start: 0,
                    column_count: 12,
                    known_media: Vec::new(),
                },
            )
            .unwrap();
        window
            .cells
            .into_iter()
            .filter(|cell| !cell.input.is_empty())
            .map(|cell| ((cell.key.row, cell.key.column), cell.input))
            .collect()
    };
    let prima = celle(&mut provider, revision.clone());
    let id = dato.id.clone();
    let esito = give(&mut provider, &session.instance, &revision, dato)
        .unwrap_or_else(|errore| panic!("{id}: {errore:?}"));
    let dopo = celle(&mut provider, esito.commit.revision);
    (prima, dopo)
}

/// I parametri dei comandi che ne vogliono, sulla selezione B3:C4.
fn parametri(id: &str) -> &'static str {
    match id {
        "range.setValues" => r#"{"range":"B3","values":[[1]]}"#,
        "cell.set" => r#"{"cell":"B3","input":"1"}"#,
        "range.fill" => r#"{"input":"1"}"#,
        "edit.autoFill" => r#"{"source":"B3:C3","target":"B3:C4"}"#,
        "home.fontName" => r#"{"name":"Arial"}"#,
        "home.fontSize" => r#"{"size":20}"#,
        "home.fontColor" | "home.fillColor" => r##"{"color":"#C00000"}"##,
        "home.borders" => r#"{"preset":"all"}"#,
        "home.formatCells" => r#"{"style":{"font":{"bold":true}}}"#,
        "home.orientation" => r#"{"angle":45}"#,
        "home.numberFormat" => r#"{"format":"Number"}"#,
        "home.cellStyle" => r#"{"name":"Good"}"#,
        "home.rowHeight" => r#"{"height":40}"#,
        "home.columnWidth" | "home.defaultWidth" => r#"{"width":90}"#,
        "review.newNote" | "review.newComment" => r#"{"text":"nota"}"#,
        "view.zoom" => r#"{"percent":150}"#,
        "fub.pasteFrom" => r#"{"source":"B3:C3","at":"B4"}"#,
        _ => "{}",
    }
}

#[test]
fn i_comandi_fermi_lasciano_ogni_cella_al_suo_posto() {
    let fermi = fermi();
    assert!(fermi.len() > 50, "solo {} comandi letti", fermi.len());
    let serviti = comandi().unwrap();
    // Dove un comando può scrivere: la selezione, e la riga sotto (le somme).
    let suo = |(row, column): &(String, String)| {
        ["r2", "r3", "r4"].contains(&row.as_str()) && ["c1", "c2"].contains(&column.as_str())
    };
    for id in fermi {
        assert!(
            id == "fub.pasteFrom" || serviti.iter().any(|comando| comando.motore == id),
            "«{id}» non è un comando servito"
        );
        let (mut prima, mut dopo) = prima_e_dopo(command(id, parametri(id), "B3:C4"));
        prima.retain(|cella, _| !suo(cella));
        dopo.retain(|cella, _| !suo(cella));
        assert_eq!(prima, dopo, "{id}");
    }
}

#[test]
fn i_comandi_che_spostano_non_sono_fra_i_fermi() {
    let fermi = fermi();
    for (id, params, selezione) in [
        ("home.insertRows", "{}", "A1"),
        ("home.insertColumns", "{}", "A1"),
        ("home.deleteRows", "{}", "A1"),
        ("home.deleteColumns", "{}", "A1"),
        // Con più zone scelte il motore guarda la prima, non l'ultima.
        ("home.insertCells", r#"{"shift":"down"}"#, "B1,D1"),
        ("home.deleteCells", r#"{"shift":"row"}"#, "A1,A9"),
        ("insert.table", r#"{"range":"A1:H12","header":false}"#, "A1"),
        ("data.sortDescending", "{}", "A1:H12"),
        (
            "data.subtotal",
            r#"{"range":"A1:H12","groupBy":"A","function":"sum","columns":["C"]}"#,
            "A1:H12",
        ),
        ("sheet.moveColumns", r#"{"cols":"A:A","before":3}"#, "A1"),
    ] {
        assert!(!fermi.contains(&id), "{id}");
        let mut dato = command(id, params, selezione);
        // La cella attiva è una sola, anche con più zone scelte.
        dato.active = selezione.split([':', ',']).next().unwrap().into();
        let (prima, dopo) = prima_e_dopo(dato);
        let b4 = ("r3".to_string(), "c1".to_string());
        assert_ne!(prima.get(&b4), dopo.get(&b4), "{id}: B4 non si è spostata");
    }
}
