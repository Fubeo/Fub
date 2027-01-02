//! La stampa di una cartella: l'export in PDF dai byte salvati, con ciò che il
//! PDF non porta contato nel rapporto, e l'anteprima e il PDF della sessione
//! della griglia, che leggono la cartella com'è adesso e non la cambiano.

use crate::common;

use base64::Engine as _;
use common::{sheet, Package};
use fub_abi::locale::Locale;
use fub_abi::text::{StringCatalog, Strings, Text};
use fub_abi::transfer::NoteLevel;
use fub_abi::{
    GridBytesProvider, GridBytesSession, GridCommand, GridCommandOutcome, GridCommandRequest,
    GridJournal, PluginError, Revision,
};
use fub_format_xlsx::export::{print, Sheets, PHRASES};
use fub_format_xlsx::grid::{XlsxGridProvider, XLSX_GRID_SURFACE};
use serde_json::Value as Json;

const CONTI: &str = r#"<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Affitto</t></is></c><c r="B1"><v>800</v></c></row><row r="2"><c r="B2"><f>B1*12</f></c></row></sheetData>"#;
const NASCOSTO: &str = r#"<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>riservato</t></is></c></row></sheetData>"#;
const VUOTO: &str = r#"<sheetData/>"#;

/// Tre fogli: «Conti» con una formula salvata senza valore, «Nascosto»
/// nascosto e «Vuoto» senza celle.
fn cartella() -> Vec<u8> {
    Package {
        sheets: vec![
            sheet("Conti", CONTI),
            common::SheetPart {
                hidden: true,
                ..sheet("Nascosto", NASCOSTO)
            },
            sheet("Vuoto", VUOTO),
        ],
        ..Package::default()
    }
    .bytes()
}

/// Le righe di un livello, in italiano: ogni riga porta la chiave, e la frase
/// sta nelle due lingue. Il ripiego in `message` è quello inglese.
fn messages(level: NoteLevel, notes: &[fub_abi::transfer::TransferNote]) -> Vec<String> {
    let said = |note: &fub_abi::transfer::TransferNote, english: bool| {
        let text = note.text.clone().expect("ogni riga ha la sua chiave");
        let (key, it, en) = PHRASES
            .iter()
            .find(|(key, _, _)| *key == text.key)
            .expect("la chiave è fra le frasi");
        let locale = Locale::default();
        let catalog = [StringCatalog::new("it").with(*key, if english { *en } else { *it })];
        Strings::new(&catalog, "it", &locale).render(&Text::Message(text))
    };
    notes
        .iter()
        .filter(|note| note.level == level)
        .map(|note| {
            assert_eq!(note.message, said(note, true));
            said(note, false)
        })
        .collect()
}

#[test]
fn il_pdf_si_stampa_dai_byte_e_dice_ciò_che_non_porta() {
    let printed = print(&cartella(), Sheets::All, "Conti.xlsx".into()).unwrap();
    assert!(printed.bytes.starts_with(b"%PDF-"), "non è un PDF");
    assert_eq!(printed.pages, 1, "soltanto «Conti» ha qualcosa da stampare");
    let warnings = messages(NoteLevel::Warning, &printed.losses);
    assert!(
        warnings.contains(&"1 foglio nascosto non si stampa".to_string()),
        "{warnings:?}"
    );
    // La formula senza valore salvato prende quello del motore: non è una
    // perdita, e il rapporto la conta fra le note.
    assert!(
        !warnings.iter().any(|warning| warning.contains("formula")),
        "{warnings:?}"
    );
    let infos = messages(NoteLevel::Info, &printed.losses);
    assert!(
        infos.contains(
            &"1 formula senza un valore salvato nel file si stampa con il valore calcolato da Fub"
                .to_string()
        ),
        "{infos:?}"
    );
    assert!(
        infos.contains(&"1 foglio senza niente da stampare non ha pagine".to_string()),
        "{infos:?}"
    );
    // La nota su ciò che un PDF non porta in nessun caso c'è sempre.
    assert!(infos
        .iter()
        .any(|info| info.starts_with("il PDF è una stampa")));
}

/// Se nel PDF, che GridCraft scrive senza comprimere, c'è il testo `text`
/// come stringa letterale di un `Tj`.
fn pdf_shows(pdf: &[u8], text: &str) -> bool {
    let needle = format!("({text}) Tj");
    pdf.windows(needle.len()).any(|w| w == needle.as_bytes())
}

/// Formule salvate senza valore: una che il motore calcola, con il formato
/// della cella (`0.00%`, lo stile 1), una su una funzione che il motore non
/// conosce, una che legge quella, due su un giro di riferimenti e una su un
/// foglio che non c'è.
const SENZA_VALORE: &str = r#"<sheetData><row r="1"><c r="A1"><v>800</v></c><c r="B1"><f>A1*12</f></c><c r="C1" s="1"><f>A1/1000</f></c></row><row r="2"><c r="A2"><f>FUNZIONEINVENTATA(1)</f></c><c r="B2"><f>A2+1</f></c></row><row r="3"><c r="A3"><f>B3</f></c><c r="B3"><f>A3</f></c><c r="C3"><f>Mancante!A1</f></c></row></sheetData>"#;

#[test]
fn le_formule_senza_valore_si_stampano_calcolate_e_le_altre_col_motivo() {
    let bytes = common::one_sheet(SENZA_VALORE);
    let copy = bytes.clone();
    let printed = print(&bytes, Sheets::All, "Calcoli.xlsx".into()).unwrap();
    // La stampa legge: i byte della cartella restano quelli.
    assert_eq!(bytes, copy);
    assert!(
        pdf_shows(&printed.bytes, "9600"),
        "il valore calcolato manca"
    );
    assert!(
        pdf_shows(&printed.bytes, "80.00%"),
        "il formato della cella manca"
    );

    let infos = messages(NoteLevel::Info, &printed.losses);
    assert!(
        infos.contains(
            &"2 formule senza un valore salvato nel file si stampano con il valore calcolato da Fub"
                .to_string()
        ),
        "{infos:?}"
    );
    let warnings = messages(NoteLevel::Warning, &printed.losses);
    let expected = [
        "1 formula senza un valore salvato nel file si stampa vuota: usa una funzione o un \
         nome che Fub non conosce",
        "1 formula senza un valore salvato nel file si stampa vuota: legge un'altra cartella o \
         un foglio che non c'è",
        // Il motore segna sul giro la formula dove lo trova; l'altra legge
        // quella.
        "1 formula senza un valore salvato nel file si stampa vuota: è su un riferimento \
         circolare",
        // `A2+1` e l'altra formula del giro.
        "2 formule senza un valore salvato nel file si stampano vuote: leggono una formula che \
         Fub non sa calcolare",
    ];
    for message in expected {
        assert!(
            warnings.contains(&message.to_string()),
            "manca «{message}» in {warnings:?}"
        );
    }
    let blank = warnings
        .iter()
        .filter(|warning| warning.contains("vuot"))
        .count();
    assert_eq!(blank, expected.len(), "{warnings:?}");
}

#[test]
fn con_il_calcolo_manuale_le_formule_senza_valore_restano_vuote() {
    let bytes = Package {
        sheets: vec![sheet("Conti", CONTI)],
        workbook_tail: r#"<calcPr calcMode="manual"/>"#,
        ..Package::default()
    }
    .bytes();
    let printed = print(&bytes, Sheets::All, "Conti.xlsx".into()).unwrap();
    assert!(!pdf_shows(&printed.bytes, "9600"));
    let warnings = messages(NoteLevel::Warning, &printed.losses);
    assert!(
        warnings.contains(
            &"1 formula senza un valore salvato nel file si stampa vuota: la cartella ha il \
              calcolo manuale"
                .to_string()
        ),
        "{warnings:?}"
    );
}

#[test]
fn il_foglio_attivo_si_stampa_da_solo_e_lo_dice() {
    let printed = print(&cartella(), Sheets::Active, "Conti.xlsx".into()).unwrap();
    assert_eq!(printed.pages, 1);
    let infos = messages(NoteLevel::Info, &printed.losses);
    assert!(
        infos.contains(&"si stampa soltanto il foglio attivo del file, su 3 fogli".to_string()),
        "{infos:?}"
    );
    // Il foglio nascosto non si stampa comunque: non è una perdita di questa
    // scelta.
    let warnings = messages(NoteLevel::Warning, &printed.losses);
    assert!(
        !warnings.iter().any(|warning| warning.contains("nascost")),
        "{warnings:?}"
    );
}

#[test]
fn byte_che_non_sono_una_cartella_non_si_stampano() {
    assert!(print(b"not a workbook", Sheets::All, "x.xlsx".into()).is_err());
}

fn open(bytes: &[u8]) -> (XlsxGridProvider, GridBytesSession) {
    let mut provider = XlsxGridProvider::new();
    let session = provider
        .open(
            XLSX_GRID_SURFACE,
            bytes,
            Revision::of_bytes(bytes),
            &GridJournal::new(),
        )
        .unwrap();
    (provider, session)
}

fn give(
    provider: &mut XlsxGridProvider,
    instance: &str,
    revision: &Revision,
    id: &str,
    params: &str,
    at: &str,
) -> Result<GridCommandOutcome, PluginError> {
    provider.command(
        instance,
        GridCommandRequest {
            revision: revision.clone(),
            command: GridCommand {
                id: id.into(),
                params: params.into(),
                sheet: "s1".into(),
                selection: at.into(),
                active: at.split(':').next().unwrap().into(),
            },
        },
    )
}

fn result(outcome: &GridCommandOutcome) -> Json {
    serde_json::from_str(outcome.result.as_deref().expect("the command answers")).unwrap()
}

#[test]
fn l_anteprima_e_il_pdf_della_sessione_seguono_la_cartella_e_non_la_cambiano() {
    let bytes = cartella();
    let (mut provider, session) = open(&bytes);
    let served = |id: &str| session.commands.iter().any(|command| command.id == id);
    assert!(served("file.printPreview") && served("file.exportPdf"));
    // Gli altri comandi del gruppo File restano della shell.
    assert!(!served("file.print") && !served("file.save"));

    let preview = give(
        &mut provider,
        &session.instance,
        &session.revision,
        "file.printPreview",
        "{}",
        "A1",
    )
    .unwrap();
    assert_eq!(preview.commit.revision, session.revision);
    assert_eq!(result(&preview)["pages"], 1);
    assert_eq!(result(&preview)["pageList"][0]["sheet"], "Conti");

    // Una cella lontana allunga la stampa: l'anteprima la vede prima del
    // salvataggio.
    let written = give(
        &mut provider,
        &session.instance,
        &session.revision,
        "range.setValues",
        r#"{"range":"A400","values":[["fine"]]}"#,
        "A400",
    )
    .unwrap();
    let revision = written.commit.revision.clone();
    let preview = give(
        &mut provider,
        &session.instance,
        &revision,
        "file.printPreview",
        "{}",
        "A1",
    )
    .unwrap();
    let pages = result(&preview)["pages"].as_u64().unwrap();
    assert!(pages > 1, "{pages}");

    let pdf = give(
        &mut provider,
        &session.instance,
        &revision,
        "file.exportPdf",
        r#"{"sheets":"active"}"#,
        "A1",
    )
    .unwrap();
    // Il PDF non entra nel giornale.
    assert_eq!(pdf.commit.revision, revision);
    assert_eq!(pdf.commit.edit.inserted, "");
    let answer = result(&pdf);
    assert_eq!(answer["pages"].as_u64(), Some(pages));
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(answer["base64"].as_str().unwrap())
        .unwrap();
    assert!(decoded.starts_with(b"%PDF-"));

    // Un percorso non si scrive mai: la facciata non ha il disco.
    let refused = give(
        &mut provider,
        &session.instance,
        &revision,
        "file.exportPdf",
        r#"{"path":"/tmp/fuori.pdf"}"#,
        "A1",
    );
    assert!(
        matches!(refused, Err(PluginError::BadArgs(_))),
        "{refused:?}"
    );
}
