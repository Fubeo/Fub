//! Le celle scritte in una cartella di Excel vera, con le stringhe condivise
//! (`xl/sharedStrings.xml`) e righe piene di buchi: celle che mancano, celle
//! vuote che hanno solo lo stile, righe senza celle. Ogni testo scritto deve
//! finire nel file nella sua cella, e le celle che c'erano devono restare
//! dove erano (IMP-512, IMP-310, IMP-414).
//!
//! Il file salvato si rilegge due volte: con il lettore del crate e con una
//! lettura a mano dell'XML, come farebbe un altro programma, che non perdona
//! celle fuori ordine nella riga o indici delle stringhe condivise sbagliati.

use crate::common;

use common::{sheet, Package};
use fub_abi::{
    GridApplyRequest, GridBytesProvider, GridCellKey, GridCellPatch, GridJournal, Revision,
};
use fub_format_xlsx::grid::{XlsxGridProvider, XLSX_GRID_SURFACE};
use gridcraft_core::{CellRef, Value};
use std::collections::BTreeMap;
use std::io::Read;

const SST_TYPE: &str =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml";
const SST_REL: &str =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings";

/// Le stringhe condivise del file di partenza, nell'ordine dei loro indici.
const STRINGS: [&str; 8] = [
    "Voce",
    "Nome",
    "Importo",
    "IVA",
    "Totale",
    "2026/054",
    "Birrificio Nebbia Alta",
    "2026/041",
];

/// Il riepilogo di IMP-512 come lo salverebbe Excel: la riga 2 piena, la
/// riga 3 con il solo numero della voce, una cella vuota con lo stile in B3,
/// C3 che manca, le formule di D3 ed E3 che leggono C3; la riga 4 senza
/// celle; la riga 5 coi totali. C7 sta da sola più in basso.
const BODY: &str = concat!(
    r#"<dimension ref="A1:E7"/><sheetData>"#,
    r#"<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>"#,
    r#"<row r="2"><c r="A2" t="s"><v>5</v></c><c r="B2" t="s"><v>6</v></c><c r="C2"><v>2400</v></c><c r="D2"><f>C2*0.22</f><v>528</v></c><c r="E2"><f>C2+D2</f><v>2928</v></c></row>"#,
    r#"<row r="3"><c r="A3" t="s"><v>7</v></c><c r="B3" s="7"/><c r="D3"><f>C3*0.22</f><v>0</v></c><c r="E3"><f>C3+D3</f><v>0</v></c></row>"#,
    r#"<row r="4"/>"#,
    r#"<row r="5"><c r="A5" t="s"><v>4</v></c><c r="C5"><f>SUM(C2:C3)</f><v>2400</v></c></row>"#,
    r#"<row r="7"><c r="C7" t="s"><v>6</v></c></row>"#,
    r#"</sheetData>"#,
);

fn workbook() -> Vec<u8> {
    let items: String = STRINGS
        .iter()
        .map(|text| format!("<si><t>{text}</t></si>"))
        .collect();
    let sst = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst {} count="{n}" uniqueCount="{n}">{items}</sst>"#,
        common::NS,
        n = STRINGS.len()
    );
    Package {
        sheets: vec![sheet("Riepilogo", BODY)],
        parts: vec![("xl/sharedStrings.xml", SST_TYPE, sst.into_bytes())],
        workbook_rels: vec![("rSst", SST_REL, "sharedStrings.xml")],
        ..Package::default()
    }
    .bytes()
}

/// Scrive le celle date (A1, input) una alla volta in una sessione aperta sui
/// byte, poi salva: come il salvataggio automatico dopo una o più celle.
fn write(bytes: &[u8], cells: &[(&str, &str)]) -> Vec<u8> {
    let mut provider = XlsxGridProvider::new();
    let session = provider
        .open(
            XLSX_GRID_SURFACE,
            bytes,
            Revision::of_bytes(bytes),
            &GridJournal::new(),
        )
        .unwrap();
    let sheet = session.sheets[0].id.clone();
    let mut revision = session.revision.clone();
    for &(a1, input) in cells {
        let at = CellRef::parse(a1).unwrap();
        let patch = GridCellPatch {
            cell: GridCellKey {
                sheet: sheet.clone(),
                row: format!("r{}", at.row),
                column: format!("c{}", at.col),
            },
            before: None,
            after: input.into(),
        };
        revision = provider
            .apply(
                &session.instance,
                GridApplyRequest {
                    revision,
                    patches: vec![patch],
                },
            )
            .unwrap_or_else(|error| panic!("{a1}: {error:?}"))
            .revision;
    }
    provider
        .bytes_to_write(&session.instance, revision)
        .unwrap_or_else(|error| panic!("salvataggio: {error:?}"))
}

fn part(bytes: &[u8], name: &str) -> Option<String> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut text = String::new();
    archive
        .by_name(name)
        .ok()?
        .read_to_string(&mut text)
        .unwrap();
    Some(text)
}

/// Il testo fra `open` (un tag d'apertura senza `>`) e `close`, per ogni
/// occorrenza: (attributi, contenuto). Un tag che si chiude da solo ha il
/// contenuto vuoto.
fn elements<'a>(xml: &'a str, open: &str, close: &str) -> Vec<(&'a str, &'a str)> {
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find(open) {
        let after = &rest[start + open.len()..];
        // `<c` non deve prendere `<cols>` o `<col `.
        if !after.starts_with([' ', '>', '/']) {
            rest = after;
            continue;
        }
        let end = after.find('>').unwrap();
        let attributes = &after[..end];
        if let Some(attributes) = attributes.strip_suffix('/') {
            out.push((attributes, ""));
            rest = &after[end + 1..];
        } else {
            let body = &after[end + 1..];
            let stop = body.find(close).unwrap();
            out.push((attributes, &body[..stop]));
            rest = &body[stop + close.len()..];
        }
    }
    out
}

fn attribute<'a>(attributes: &'a str, name: &str) -> Option<&'a str> {
    let key = format!(" {name}=\"");
    let start = attributes.find(&key)? + key.len();
    let len = attributes[start..].find('"')?;
    Some(&attributes[start..start + len])
}

fn text_of(xml: &str) -> String {
    elements(xml, "<t", "</t>")
        .into_iter()
        .map(|(_, text)| {
            text.replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
        })
        .collect()
}

/// Le celle del foglio lette a mano dall'XML: A1 → testo, numero o
/// `=formula`. Controlla anche che le celle di una riga stiano in ordine di
/// colonna e nella riga che dice il loro indirizzo.
fn cells_by_hand(bytes: &[u8]) -> BTreeMap<String, String> {
    let strings: Vec<String> = part(bytes, "xl/sharedStrings.xml")
        .map(|sst| {
            elements(&sst, "<si", "</si>")
                .into_iter()
                .map(|(_, item)| text_of(item))
                .collect()
        })
        .unwrap_or_default();
    let xml = part(bytes, "xl/worksheets/sheet1.xml").unwrap();
    let mut out = BTreeMap::new();
    let mut previous_row = 0;
    for (row_attributes, row) in elements(&xml, "<row", "</row>") {
        let number: u32 = attribute(row_attributes, "r").unwrap().parse().unwrap();
        assert!(number > previous_row, "riga {number} fuori ordine");
        previous_row = number;
        let mut previous_column = None;
        for (attributes, body) in elements(row, "<c", "</c>") {
            let a1 = attribute(attributes, "r").unwrap();
            let at = CellRef::parse(a1).unwrap();
            assert_eq!(at.row + 1, number, "{a1} sta nella riga {number}");
            assert!(
                previous_column.is_none_or(|column| at.col > column),
                "{a1} fuori ordine nella riga {number}"
            );
            previous_column = Some(at.col);
            let value = elements(body, "<v", "</v>")
                .first()
                .map(|(_, v)| v.to_string());
            let formula = elements(body, "<f", "</f>")
                .first()
                .map(|(_, f)| f.to_string());
            let shown = match (formula, attribute(attributes, "t")) {
                (Some(formula), _) => format!("={formula}"),
                (None, Some("s")) => {
                    let index: usize = value.unwrap().parse().unwrap();
                    strings
                        .get(index)
                        .unwrap_or_else(|| panic!("{a1}: indice {index} fuori dalle stringhe"))
                        .clone()
                }
                (None, Some("inlineStr")) => text_of(body),
                (None, Some("str")) => value.unwrap_or_default(),
                (None, _) => match value {
                    Some(value) => value,
                    None => continue,
                },
            };
            out.insert(a1.to_string(), shown);
        }
    }
    out
}

/// Il numero `input`, scritto come lo scrive il file (2400 e non 2400.0).
fn as_file_number(input: &str) -> String {
    let number: f64 = input.parse().unwrap();
    format!("{number}")
}

/// Ogni cella attesa nel file: nella lettura a mano e in quella del crate.
fn check(bytes: &[u8], expected: &[(&str, &str)]) {
    let by_hand = cells_by_hand(bytes);
    let read = fub_format_xlsx::read(bytes).unwrap();
    let sheet = &read.workbook.sheets[0];
    for &(a1, input) in expected {
        let at = CellRef::parse(a1).unwrap();
        let wanted = match input.parse::<f64>() {
            Ok(_) => as_file_number(input),
            Err(_) => input.to_string(),
        };
        assert_eq!(
            by_hand.get(a1).map(String::as_str),
            Some(wanted.as_str()),
            "{a1} letta dall'XML; tutto il foglio: {by_hand:?}"
        );
        match input.strip_prefix('=') {
            Some(formula) => assert_eq!(
                sheet
                    .cell(at)
                    .and_then(|cell| cell.formula.as_ref())
                    .map(|f| f.text.as_str()),
                Some(formula),
                "formula in {a1}"
            ),
            None => match input.parse::<f64>() {
                Ok(number) => assert_eq!(sheet.value(at), Value::Number(number), "{a1}"),
                Err(_) => assert_eq!(sheet.value(at), Value::from(input), "{a1}"),
            },
        }
    }
}

/// Le celle del file di partenza che nessuno tocca.
const UNTOUCHED: [(&str, &str); 14] = [
    ("A1", "Voce"),
    ("B1", "Nome"),
    ("C1", "Importo"),
    ("D1", "IVA"),
    ("E1", "Totale"),
    ("A2", "2026/054"),
    ("B2", "Birrificio Nebbia Alta"),
    ("C2", "2400"),
    ("D2", "=C2*0.22"),
    ("E2", "=C2+D2"),
    ("D3", "=C3*0.22"),
    ("E3", "=C3+D3"),
    ("A5", "Totale"),
    ("C7", "Birrificio Nebbia Alta"),
];

#[test]
fn la_cartella_di_partenza_si_legge_uguale_a_mano_e_col_crate() {
    let bytes = workbook();
    check(&bytes, &UNTOUCHED);
    check(&bytes, &[("A3", "2026/041"), ("C5", "=SUM(C2:C3)")]);
}

#[test]
fn il_testo_nella_cella_vuota_e_il_numero_nella_cella_che_manca_restano_ognuno_al_suo_posto() {
    // IMP-512: B3 è una cella vuota con lo stile, C3 non c'è; B3 prende un
    // testo nuovo, C3 un numero. La riga 4 non ha celle: A4 prende una
    // stringa che il file ha già fra le condivise, B4 una nuova, D4 un
    // numero, saltando C4. Una cella alla volta col salvataggio in mezzo, e
    // tutta la riga prima di salvare: le due vie danno lo stesso file.
    let typed: [(&str, &str); 6] = [
        ("B3", "Studio Dentistico Bruni"),
        ("C3", "1500"),
        ("A4", "2026/054"),
        ("B4", "kairomoni"),
        ("D4", "0.402"),
        ("B6", "Birrificio Nebbia Alta"),
    ];
    let start = workbook();
    let per_cell = typed
        .iter()
        .fold(start.clone(), |bytes, cell| write(&bytes, &[*cell]));
    let at_once = write(&start, &typed);
    for bytes in [per_cell, at_once] {
        check(&bytes, &UNTOUCHED);
        check(&bytes, &typed);
        check(&bytes, &[("A3", "2026/041"), ("C5", "=SUM(C2:C3)")]);
        let read = fub_format_xlsx::read(&bytes).unwrap();
        let sheet = &read.workbook.sheets[0];
        let number = |a1: &str| sheet.value(CellRef::parse(a1).unwrap());
        assert_eq!(number("D3"), Value::Number(330.0), "D3 legge C3");
        assert_eq!(number("E3"), Value::Number(1830.0), "E3 legge C3 e D3");
        assert_eq!(number("C5"), Value::Number(3900.0), "C5 somma C2 e C3");
        // Niente di scritto è finito in una cella vicina.
        let by_hand = cells_by_hand(&bytes);
        for empty in ["C4", "E4", "A6", "C6", "B7"] {
            assert_eq!(by_hand.get(empty), None, "{empty} deve restare vuota");
        }
    }
}

#[test]
fn riscrivere_e_svuotare_una_cella_di_una_stringa_condivisa_non_sposta_le_altre() {
    // A2 e C7 usano stringhe condivise; B2 e C7 la stessa. Riscrivere B2
    // non deve cambiare C7, e svuotare A2 non deve far scorrere B2 a sinistra.
    let bytes = write(&workbook(), &[("B2", "Birrificio del Lago"), ("A2", "")]);
    let by_hand = cells_by_hand(&bytes);
    assert_eq!(by_hand.get("A2"), None, "A2 svuotata");
    check(
        &bytes,
        &[
            ("B2", "Birrificio del Lago"),
            ("C2", "2400"),
            ("C7", "Birrificio Nebbia Alta"),
            ("A3", "2026/041"),
        ],
    );
}
