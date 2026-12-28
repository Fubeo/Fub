//! Le celle con formato numerico Testo (`@`): i codici digitati restano testo
//! (sia nel giornale di celle sia in modalità a comandi), il confronto col
//! valore del file usa anche la forma canonica, e il giornale tiene la propria
//! forma invariata.

use crate::common;

use common::{command, give, key, open, sheet, value, Package};
use fub_abi::{
    GridApplyRequest, GridBytesCell, GridBytesProvider, GridBytesSession, GridCellPatch,
    GridInvalidation, GridJournal, GridValue, GridWindowRequest, PluginError, Revision,
};
use fub_format_xlsx::grid::XlsxGridProvider;
use fub_format_xlsx::input::MAX_TEXT_CHARS;
use gridcraft_core::{CellRef, Value};

/// Due stili: `0` Generale, `1` Testo (`@`, formato incorporato 49).
const STYLES: &str = r#"<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>"#;

/// A1 in formato `@` con il testo `00100`; B1 in formato Generale.
const BODY: &str = r#"<dimension ref="A1:B1"/><sheetData><row r="1"><c r="A1" s="1" t="inlineStr"><is><t>00100</t></is></c></row></sheetData>"#;

fn workbook() -> Vec<u8> {
    Package {
        sheets: vec![sheet("Foglio1", BODY)],
        styles: STYLES,
        ..Package::default()
    }
    .bytes()
}

fn patch(a1: &str, after: &str) -> GridCellPatch {
    GridCellPatch {
        cell: key("s1", a1),
        before: None,
        after: after.into(),
    }
}

fn apply(
    provider: &mut XlsxGridProvider,
    session: &GridBytesSession,
    revision: &Revision,
    patches: Vec<GridCellPatch>,
) -> Result<fub_abi::GridCommit, PluginError> {
    provider.apply(
        &session.instance,
        GridApplyRequest {
            revision: revision.clone(),
            patches,
        },
    )
}

fn window_cell(
    provider: &mut XlsxGridProvider,
    session: &GridBytesSession,
    revision: &Revision,
    a1: &str,
) -> GridBytesCell {
    let target = key("s1", a1);
    provider
        .window(
            &session.instance,
            GridWindowRequest {
                revision: revision.clone(),
                sheet: "s1".into(),
                row_start: 0,
                row_count: 5,
                column_start: 0,
                column_count: 5,
                known_media: Vec::new(),
            },
        )
        .unwrap()
        .cells
        .into_iter()
        .find(|cell| cell.key == target)
        .unwrap_or_else(|| panic!("{a1} non è nella finestra"))
}

#[test]
fn una_cella_in_formato_testo_salva_codici_e_valori_come_testo() {
    let bytes = workbook();
    let read = fub_format_xlsx::read(&bytes).unwrap();
    assert!(read.report.warnings.is_empty());
    let a1_style = read.workbook.sheets[0].style_id(CellRef::parse("A1").unwrap());
    let b1_style = read.workbook.sheets[0].style_id(CellRef::parse("B1").unwrap());
    assert_eq!(read.workbook.styles.get(a1_style).num_fmt.as_str(), "@");
    assert_eq!(
        read.workbook.styles.get(b1_style).num_fmt.as_str(),
        "General"
    );

    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "00184"), patch("B1", "00184")],
    )
    .unwrap();
    let saved = provider
        .bytes_to_write(&session.instance, commit.revision)
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::text("00184"));
    assert_eq!(value(&saved, 0, "B1"), Value::Number(184.0));

    let (mut reopened_provider, reopened) = open(&saved, &GridJournal::new());
    let a1 = window_cell(&mut reopened_provider, &reopened, &reopened.revision, "A1");
    assert_eq!(a1.value, GridValue::Text("00184".into()));
    assert_eq!(a1.display, "00184");
    let b1 = window_cell(&mut reopened_provider, &reopened, &reopened.revision, "B1");
    assert_eq!(b1.value, GridValue::Number(184.0));

    for text in ["1/2", "TRUE", "1e5"] {
        let (mut provider, session) = open(&bytes, &GridJournal::new());
        let commit = apply(
            &mut provider,
            &session,
            &session.revision,
            vec![patch("A1", text)],
        )
        .unwrap();
        let saved = provider
            .bytes_to_write(&session.instance, commit.revision)
            .unwrap();
        assert_eq!(value(&saved, 0, "A1"), Value::text(text), "{text}");
        let (mut again, reopened) = open(&saved, &GridJournal::new());
        let a1 = window_cell(&mut again, &reopened, &reopened.revision, "A1");
        assert_eq!(a1.value, GridValue::Text(text.into()), "{text}");
    }
}

#[test]
fn riscrivere_o_riportare_il_valore_di_partenza_in_formato_testo_lascia_il_giornale_vuoto() {
    let bytes = workbook();
    let (mut provider, session) = open(&bytes, &GridJournal::new());

    // Scrivere di nuovo `00100` in A1 non cambia nulla e lascia il giornale vuoto.
    let same = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "00100")],
    )
    .unwrap();
    assert_eq!(same.revision, session.revision);
    assert!(same.edit.inserted.is_empty() && same.edit.deleted.is_empty());
    assert_eq!(same.invalidation, GridInvalidation::Cells(Vec::new()));
    assert_eq!(
        provider
            .bytes_to_write(&session.instance, same.revision.clone())
            .unwrap(),
        bytes
    );

    // Scrivere `00184` registra la forma canonica con l'apostrofo nel giornale.
    let changed = apply(
        &mut provider,
        &session,
        &same.revision,
        vec![patch("A1", "00184")],
    )
    .unwrap();
    let expected_journal = r#"{"version":1,"cells":[{"sheet":"s1","row":"r0","column":"c0","before":"'00100","after":"'00184"}]}"#;
    assert_eq!(changed.edit.inserted, expected_journal);

    // Riscrivere `00184` non cambia nulla.
    let repeat = apply(
        &mut provider,
        &session,
        &changed.revision,
        vec![patch("A1", "00184")],
    )
    .unwrap();
    assert_eq!(repeat.revision, changed.revision);
    assert!(repeat.edit.inserted.is_empty() && repeat.edit.deleted.is_empty());
    assert_eq!(repeat.invalidation, GridInvalidation::Cells(Vec::new()));

    // Tornare a `00100` toglie la voce e lascia il giornale vuoto.
    let back = apply(
        &mut provider,
        &session,
        &repeat.revision,
        vec![patch("A1", "00100")],
    )
    .unwrap();
    assert_eq!(back.revision, session.revision);
    assert_eq!(
        (back.edit.deleted.as_str(), back.edit.inserted.as_str()),
        (expected_journal, "")
    );
    assert_eq!(
        back.invalidation,
        GridInvalidation::Cells(vec![key("s1", "A1")])
    );
}

#[test]
fn chiudere_e_riaprire_con_il_giornale_non_salvato_restituisce_il_testo() {
    let bytes = workbook();
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let commit = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "00184")],
    )
    .unwrap();
    let journal = GridJournal::parse(&commit.edit.inserted).unwrap();
    provider.close(&session.instance).unwrap();

    let (mut again, reopened) = open(&bytes, &journal);
    assert!(reopened.conflicts.is_empty());
    let a1 = window_cell(&mut again, &reopened, &reopened.revision, "A1");
    assert_eq!(a1.value, GridValue::Text("00184".into()));
    assert_eq!(a1.display, "00184");

    let saved = again
        .bytes_to_write(&reopened.instance, reopened.revision)
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::text("00184"));
}

#[test]
fn formato_testo_in_modalita_comandi_e_casi_invariati() {
    let bytes = workbook();

    // Casi invariati in modalità a celle: apostrofo iniziale, vuoto, limite lunghezza.
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let quoted = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "'00184")],
    )
    .unwrap();
    let saved_quoted = provider
        .bytes_to_write(&session.instance, quoted.revision.clone())
        .unwrap();
    assert_eq!(value(&saved_quoted, 0, "A1"), Value::text("00184"));

    let cleared = apply(
        &mut provider,
        &session,
        &quoted.revision,
        vec![patch("A1", "")],
    )
    .unwrap();
    let saved_cleared = provider
        .bytes_to_write(&session.instance, cleared.revision.clone())
        .unwrap();
    assert_eq!(value(&saved_cleared, 0, "A1"), Value::Empty);

    let too_long = "x".repeat(MAX_TEXT_CHARS + 1);
    assert!(matches!(
        apply(
            &mut provider,
            &session,
            &cleared.revision,
            vec![patch("A1", &too_long)],
        ),
        Err(PluginError::BadArgs(_))
    ));

    // Modalità a comandi (`input_value`): `@` tiene il testo, Generale legge i numeri,
    // `=…` resta formula su Generale, apostrofo e vuoto restano invariati.
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let bold = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("home.bold", r#"{"on":true}"#, "B1"),
    )
    .unwrap();
    let typed = apply(
        &mut provider,
        &session,
        &bold.commit.revision,
        vec![
            patch("A1", "00184"),
            patch("B1", "00184"),
            patch("C1", "=1+1"),
        ],
    )
    .unwrap();
    let a1 = window_cell(&mut provider, &session, &typed.revision, "A1");
    assert_eq!(a1.value, GridValue::Text("00184".into()));
    let b1 = window_cell(&mut provider, &session, &typed.revision, "B1");
    assert_eq!(b1.value, GridValue::Number(184.0));
    let c1 = window_cell(&mut provider, &session, &typed.revision, "C1");
    assert_eq!(c1.value, GridValue::Number(2.0));
    assert_eq!(c1.input, "=1+1");

    let saved = provider
        .bytes_to_write(&session.instance, typed.revision.clone())
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::text("00184"));
    assert_eq!(value(&saved, 0, "B1"), Value::Number(184.0));
    assert_eq!(value(&saved, 0, "C1"), Value::Number(2.0));

    let quoted = apply(
        &mut provider,
        &session,
        &typed.revision,
        vec![patch("A1", "'00199")],
    )
    .unwrap();
    let saved = provider
        .bytes_to_write(&session.instance, quoted.revision.clone())
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::text("00199"));

    let cleared = apply(
        &mut provider,
        &session,
        &quoted.revision,
        vec![patch("A1", "")],
    )
    .unwrap();
    let saved = provider
        .bytes_to_write(&session.instance, cleared.revision)
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::Empty);
}

/// A1 con il numero `184` in formato `@`; B1 in formato Generale.
fn workbook_with_number_in_text_cell() -> Vec<u8> {
    let body = concat!(
        r#"<dimension ref="A1:B1"/><sheetData><row r="1">"#,
        r#"<c r="A1" s="1"><v>184</v></c></row></sheetData>"#,
    );
    Package {
        sheets: vec![sheet("Foglio1", body)],
        styles: STYLES,
        ..Package::default()
    }
    .bytes()
}

#[test]
fn scrivere_il_numero_del_file_in_una_cella_di_testo_da_testo_nelle_due_modalita() {
    let bytes = workbook_with_number_in_text_cell();
    assert_eq!(value(&bytes, 0, "A1"), Value::Number(184.0));

    // Modalità a celle: scrivere `x` e poi `184` salva testo, non il numero
    // del file.
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let first = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "x")],
    )
    .unwrap();
    let second = apply(
        &mut provider,
        &session,
        &first.revision,
        vec![patch("A1", "184")],
    )
    .unwrap();
    let saved = provider
        .bytes_to_write(&session.instance, second.revision)
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::text("184"));

    // Modalità a comandi: la stessa sequenza salva testo allo stesso modo.
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let bold = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("home.bold", r#"{"on":true}"#, "B1"),
    )
    .unwrap();
    let first = apply(
        &mut provider,
        &session,
        &bold.commit.revision,
        vec![patch("A1", "x")],
    )
    .unwrap();
    let second = apply(
        &mut provider,
        &session,
        &first.revision,
        vec![patch("A1", "184")],
    )
    .unwrap();
    let saved = provider
        .bytes_to_write(&session.instance, second.revision)
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::text("184"));

    // Sessione nuova in modalità a celle: scrivere `184` sopra il numero non
    // toccato non cambia nulla.
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let same = apply(
        &mut provider,
        &session,
        &session.revision,
        vec![patch("A1", "184")],
    )
    .unwrap();
    assert_eq!(same.revision, session.revision);
    assert!(same.edit.inserted.is_empty() && same.edit.deleted.is_empty());
    let saved = provider
        .bytes_to_write(&session.instance, same.revision)
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::Number(184.0));

    // Sessione nuova in modalità a comandi: lo stesso.
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let bold = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("home.bold", r#"{"on":true}"#, "B1"),
    )
    .unwrap();
    let same = apply(
        &mut provider,
        &session,
        &bold.commit.revision,
        vec![patch("A1", "184")],
    )
    .unwrap();
    assert_eq!(same.revision, bold.commit.revision);
    assert!(same.edit.inserted.is_empty() && same.edit.deleted.is_empty());
    let saved = provider
        .bytes_to_write(&session.instance, same.revision)
        .unwrap();
    assert_eq!(value(&saved, 0, "A1"), Value::Number(184.0));
}

/// «Formato celle» manda soltanto ciò che cambia: un bordo a cui si cambia lo
/// stile tiene il colore, e un colore del tema si può sostituire con uno scelto
/// a mano (nel modello sono due forme diverse, che non vanno mescolate).
#[test]
fn formato_celle_tiene_cio_che_non_cambia_e_sostituisce_i_colori() {
    let bytes = workbook();
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let mut revision = session.revision.clone();
    for style in [
        r#"{"borders":{"top":{"style":"Thin","color":{"Rgb":255}}},"font":{"color":{"Theme":[4,0]}}}"#,
        r#"{"borders":{"top":{"style":"Double"}},"font":{"color":{"Rgb":16711680}}}"#,
    ] {
        let params = format!(r#"{{"range":"B1","style":{style}}}"#);
        revision = give(
            &mut provider,
            &session.instance,
            &revision,
            command("home.formatCells", &params, "B1"),
        )
        .expect(style)
        .commit
        .revision;
    }
    let read = give(
        &mut provider,
        &session.instance,
        &revision,
        command("cell.get", r#"{"cell":"B1"}"#, "B1"),
    )
    .expect("cell.get");
    let info: serde_json::Value =
        serde_json::from_str(read.result.as_deref().expect("result")).expect("json");
    assert_eq!(
        info["style"]["borders"]["top"],
        serde_json::json!({ "style": "Double", "color": { "Rgb": 255 } })
    );
    assert_eq!(
        info["style"]["font"]["color"],
        serde_json::json!({ "Rgb": 16_711_680 })
    );
}

/// La finestra «Testo in colonne» chiede «(nessuno)» come qualificatore con il
/// carattere nullo, che in una cella non può esserci: le virgolette del testo
/// restano testo. Con `"` tengono insieme ciò che racchiudono.
#[test]
fn testo_in_colonne_senza_qualificatore_non_guarda_le_virgolette() {
    for (qualifier, parts) in [("\\u0000", ["a", "\"b", "c\""]), ("\\\"", ["a", "b,c", ""])] {
        let body = r#"<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a,"b,c"</t></is></c></row></sheetData>"#;
        let bytes = Package {
            sheets: vec![sheet("Foglio1", body)],
            styles: STYLES,
            ..Package::default()
        }
        .bytes();
        let (mut provider, session) = open(&bytes, &GridJournal::new());
        let params = format!(r#"{{"delimiters":[","],"textQualifier":"{qualifier}"}}"#);
        let mut revision = give(
            &mut provider,
            &session.instance,
            &session.revision,
            command("data.textToColumns", &params, "A1"),
        )
        .expect("data.textToColumns")
        .commit
        .revision;
        for (a1, text) in ["A1", "B1", "C1"].into_iter().zip(parts) {
            let read = give(
                &mut provider,
                &session.instance,
                &revision,
                command("cell.get", &format!(r#"{{"cell":"{a1}"}}"#), a1),
            )
            .expect("cell.get");
            revision = read.commit.revision;
            let info: serde_json::Value =
                serde_json::from_str(read.result.as_deref().expect("result")).expect("json");
            assert_eq!(info["text"].as_str().unwrap_or(""), text, "{a1}");
        }
    }
}
