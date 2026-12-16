//! I comandi del vassoio del foglio di calcolo e il loro test di giro (Piano 7 T35).
//!
//! Verifica che ogni riga di `tests/fixtures/vassoio.tsv` esista nel catalogo
//! servito dal motore (`tests/fixtures/catalogo-servito.tsv`) con lo stesso
//! stato `modifica`/`legge`, che ogni comando di modifica superi un giro
//! completo apri -> comando -> salva -> riapri preservando fogli nascosti e
//! parti sconosciute, e che il pennello (`fub.pasteFrom { what: "formats" }`)
//! copi i soli formati lasciando intatti i valori.

use crate::common;

use std::collections::HashMap;

use common::{command, give, open, part, sheet, value, Package, SheetPart};
use fub_abi::{GridBytesProvider, GridJournal};
use gridcraft_core::{CellRef, Value};

const CATALOGO_TSV: &str = include_str!("fixtures/catalogo-servito.tsv");
const VASSOIO_TSV: &str = include_str!("fixtures/vassoio.tsv");

const CUSTOM_PART_PATH: &str = "customXml/item1.xml";
const CUSTOM_PART_BYTES: &[u8] = b"<fub-custom keep=\"1\"/>";
const CUSTOM_REL_TYPE: &str =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml";

const BASE_SHEET_BODY: &str = r#"<dimension ref="A1:E4"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Voce</t></is></c><c r="B1" t="inlineStr"><is><t>Importo</t></is></c><c r="C1" t="inlineStr"><is><t>Note</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>alpha</t></is></c><c r="B2" s="3"><v>10</v></c><c r="C2" t="inlineStr"><is><t>ok</t></is></c><c r="D2"><v>100</v></c><c r="E2" t="inlineStr"><is><t>keep</t></is></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>beta</t></is></c><c r="B3"><v>20</v></c><c r="C3" t="inlineStr"><is><t>ok</t></is></c><c r="D3"><v>200</v></c><c r="E3"><v>300</v></c></row><row r="4"><c r="A4" t="inlineStr"><is><t>alpha</t></is></c><c r="B4"><v>10</v></c><c r="C4" t="inlineStr"><is><t>ok</t></is></c></row></sheetData>"#;

#[derive(Debug)]
struct VassoioRow<'a> {
    voce: &'a str,
    comando: &'a str,
    parametri: &'a str,
    modifica: &'a str,
}

fn parse_vassoio() -> Vec<VassoioRow<'static>> {
    VASSOIO_TSV
        .lines()
        .filter(|line| !line.trim().is_empty() && !line.starts_with('#'))
        .map(|line| {
            let cols: Vec<&str> = line.split('\t').collect();
            assert_eq!(cols.len(), 4, "riga vassoio.tsv malformata: {line:?}");
            VassoioRow {
                voce: cols[0],
                comando: cols[1],
                parametri: cols[2],
                modifica: cols[3],
            }
        })
        .collect()
}

fn parse_catalogo() -> HashMap<&'static str, &'static str> {
    CATALOGO_TSV
        .lines()
        .filter(|line| !line.trim().is_empty() && !line.starts_with('#'))
        .map(|line| {
            let cols: Vec<&str> = line.split('\t').collect();
            assert!(
                cols.len() >= 2,
                "riga catalogo-servito.tsv malformata: {line:?}"
            );
            (cols[0], cols[1])
        })
        .collect()
}

fn sample_workbook() -> Vec<u8> {
    Package {
        sheets: vec![
            sheet("Foglio1", BASE_SHEET_BODY),
            sheet(
                "Foglio2",
                r#"<dimension ref="A1:A1"/><sheetData><row r="1"><c r="A1"><v>2</v></c></row></sheetData>"#,
            ),
            SheetPart {
                name: "Nascosto",
                body: r#"<dimension ref="A1:A1"/><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>"#,
                hidden: true,
            },
        ],
        parts: vec![(
            CUSTOM_PART_PATH,
            "application/xml",
            CUSTOM_PART_BYTES.to_vec(),
        )],
        workbook_rels: vec![("rCustom", CUSTOM_REL_TYPE, "../customXml/item1.xml")],
        ..Package::default()
    }
    .bytes()
}

#[test]
fn ogni_voce_del_vassoio_corrisponde_al_catalogo_servito() {
    let catalogo = parse_catalogo();
    let rows = parse_vassoio();
    assert!(
        rows.len() >= 90,
        "attese tutte le voci del vassoio e del menu"
    );

    for row in &rows {
        if row.comando == "-" {
            assert_eq!(
                row.modifica, "no",
                "voce senza comando {} deve avere modifica=no",
                row.voce
            );
            continue;
        }
        let kind = catalogo.get(row.comando).unwrap_or_else(|| {
            panic!(
                "voce «{}» nomina comando sconosciuto «{}»",
                row.voce, row.comando
            )
        });
        let expected_mod = if *kind == "modifica" { "sì" } else { "no" };
        assert_eq!(
            row.modifica, expected_mod,
            "voce «{}» ({}): modifica={} ma catalogo-servito dice {}",
            row.voce, row.comando, row.modifica, kind
        );
    }
}

#[test]
fn ogni_comando_che_modifica_regge_il_giro_di_salvataggio_e_preserva_il_resto() {
    let rows = parse_vassoio();
    let base_bytes = sample_workbook();

    for row in rows.into_iter().filter(|r| r.modifica == "sì") {
        let workbook_bytes = if row.comando == "home.unhideColumns" {
            let body = format!(
                r#"<cols><col min="3" max="3" width="12" customWidth="1" hidden="1"/></cols>{BASE_SHEET_BODY}"#
            );
            Package {
                sheets: vec![
                    sheet("Foglio1", &body),
                    sheet(
                        "Foglio2",
                        r#"<dimension ref="A1:A1"/><sheetData><row r="1"><c r="A1"><v>2</v></c></row></sheetData>"#,
                    ),
                    SheetPart {
                        name: "Nascosto",
                        body: r#"<dimension ref="A1:A1"/><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>"#,
                        hidden: true,
                    },
                ],
                parts: vec![(
                    CUSTOM_PART_PATH,
                    "application/xml",
                    CUSTOM_PART_BYTES.to_vec(),
                )],
                workbook_rels: vec![("rCustom", CUSTOM_REL_TYPE, "../customXml/item1.xml")],
                ..Package::default()
            }
            .bytes()
        } else {
            base_bytes.clone()
        };
        let (mut provider, session) = open(&workbook_bytes, &GridJournal::default());
        let mut rev = session.revision.clone();

        // Preparazione minima per i comandi che richiedono una tabella, un commento,
        // una regola condizionale, un filtro o riquadri bloccati.
        let area = match row.comando {
            "table.headerRow"
            | "table.totalRow"
            | "table.bandedRows"
            | "table.style"
            | "table.convertToRange" => {
                let prep = give(
                    &mut provider,
                    &session.instance,
                    &rev,
                    command(
                        "insert.table",
                        r#"{"header":true,"style":"TableStyleMedium2"}"#,
                        "A1:C4",
                    ),
                )
                .unwrap();
                rev = prep.commit.revision;
                "A1:C4"
            }
            "review.replyComment" | "review.deleteComment" | "edit.clearComments" => {
                let prep = give(
                    &mut provider,
                    &session.instance,
                    &rev,
                    command("review.newComment", r#"{"text":"Base"}"#, "B2"),
                )
                .unwrap();
                rev = prep.commit.revision;
                "B2"
            }
            "home.clearRules" => {
                let prep = give(
                    &mut provider,
                    &session.instance,
                    &rev,
                    command(
                        "home.conditionalFormat",
                        r#"{"rule":{"type":"cellIs","operator":"greaterThan","value":5,"preset":"lightRedFill"}}"#,
                        "B2:B4",
                    ),
                )
                .unwrap();
                rev = prep.commit.revision;
                "B2:B4"
            }
            "data.clearFilter" => {
                let prep = give(
                    &mut provider,
                    &session.instance,
                    &rev,
                    command("data.filter", "{}", "A1:C4"),
                )
                .unwrap();
                rev = prep.commit.revision;
                "A1:C4"
            }
            "view.unfreezePanes" => {
                let prep = give(
                    &mut provider,
                    &session.instance,
                    &rev,
                    command("view.freezePanes", r#"{"cell":"B2"}"#, "B2"),
                )
                .unwrap();
                rev = prep.commit.revision;
                "B2"
            }
            "home.unhideRows" => {
                let prep = give(
                    &mut provider,
                    &session.instance,
                    &rev,
                    command("home.hideRows", r#"{"rows":"3:3"}"#, "A3:C3"),
                )
                .unwrap();
                rev = prep.commit.revision;
                "A3:C3"
            }
            "home.unhideColumns" => "C1:C4",
            "formulas.autoSum" => "B5",
            "insert.checkbox" => "D4",
            "fub.pasteFrom" => "D2:E3",
            "insert.table"
            | "home.formatAsTable"
            | "data.sortAscending"
            | "data.sortDescending"
            | "data.filter"
            | "data.removeDuplicates" => "A1:C4",
            _ => "B2",
        };

        let outcome = give(
            &mut provider,
            &session.instance,
            &rev,
            command(row.comando, row.parametri, area),
        )
        .unwrap_or_else(|err| panic!("voce «{}» ({}) fallita: {err:?}", row.voce, row.comando));
        let saved = provider
            .bytes_to_write(&session.instance, outcome.commit.revision.clone())
            .unwrap_or_else(|err| {
                panic!(
                    "bytes_to_write fallita per «{}» ({}): {err:?}",
                    row.voce, row.comando
                )
            });

        // Una seconda scrittura senza nuovi comandi produce byte identici.
        let saved_again = provider
            .bytes_to_write(&session.instance, outcome.commit.revision.clone())
            .unwrap();
        assert_eq!(
            saved, saved_again,
            "seconda scrittura diversa per {}",
            row.comando
        );

        // La cartella salvata si riapre e preserva la parte sconosciuta byte per byte.
        let reopened = fub_format_xlsx::read(&saved).unwrap_or_else(|err| {
            panic!(
                "riapertura fallita per «{}» ({}): {err:?}",
                row.voce, row.comando
            )
        });
        assert_eq!(
            part(&saved, CUSTOM_PART_PATH).as_bytes(),
            CUSTOM_PART_BYTES,
            "parte sconosciuta alterata da {}",
            row.comando
        );
        let hidden = reopened
            .workbook
            .sheets
            .iter()
            .find(|s| s.name == "Nascosto")
            .expect("foglio nascosto conservato");
        assert!(
            matches!(hidden.visibility, gridcraft_model::Visibility::Hidden),
            "foglio nascosto non più nascosto dopo {}",
            row.comando
        );
    }
}

#[test]
fn il_pennello_copia_solo_i_formati_e_conserva_i_valori() {
    let bytes = sample_workbook();
    let (mut provider, session) = open(&bytes, &GridJournal::default());
    let rev = session.revision.clone();

    let outcome = give(
        &mut provider,
        &session.instance,
        &rev,
        command(
            "fub.pasteFrom",
            r#"{"source":"B2","what":"formats"}"#,
            "D2:E3",
        ),
    )
    .unwrap();
    let saved = provider
        .bytes_to_write(&session.instance, outcome.commit.revision.clone())
        .unwrap();

    // Valori di D2:E3 invariati.
    assert_eq!(value(&saved, 0, "D2"), Value::Number(100.0));
    assert_eq!(value(&saved, 0, "E2"), Value::Text("keep".into()));
    assert_eq!(value(&saved, 0, "D3"), Value::Number(200.0));
    assert_eq!(value(&saved, 0, "E3"), Value::Number(300.0));

    // Stile di B2 (grassetto, corsivo, rosso, centrato: s="3") copiato su D2:E3.
    let read = fub_format_xlsx::read(&saved).unwrap();
    let ws = &read.workbook.sheets[0];
    let src_style = ws.cell(CellRef::parse("B2").unwrap()).map(|c| c.style);
    assert!(src_style.is_some());
    for addr in ["D2", "E2", "D3", "E3"] {
        let dst_style = ws.cell(CellRef::parse(addr).unwrap()).map(|c| c.style);
        assert_eq!(dst_style, src_style, "stile di {addr} diverso da B2");
    }
}
