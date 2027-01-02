//! File che non sono UTF-8, dalla sorgente alla nota: il testo arriva giusto e
//! il rapporto dice quando la codifica è stata presunta.

use fub_abi::traits::VaultRead;
use fub_abi::transfer::{ImportReport, ImportRequest, ImportSource, NoteLevel};
use fub_abi::PluginError;
use fub_sdk::testing::MemoryHost;

use crate::notion_export::stored_zip;

fn import(name: &str, bytes: Vec<u8>) -> Result<(ImportReport, String), PluginError> {
    let mut host = MemoryHost::new();
    let source = ImportSource::from_bytes(name, bytes);
    let mut provider = fub_importers::import_providers()
        .into_iter()
        .find(|provider| provider.can_handle(&source))
        .expect("un importatore per il file");
    let report = provider.import(&source, &ImportRequest::apply(), &mut host)?;
    let mut text = String::new();
    for document in &report.documents {
        text.push_str(&host.read_document(&document.doc)?);
    }
    Ok((report, text))
}

fn keys(report: &ImportReport) -> Vec<(NoteLevel, String)> {
    report
        .log
        .iter()
        .filter_map(|note| Some((note.level, note.text.as_ref()?.key.clone())))
        .filter(|(_, key)| key.starts_with("transfer.text."))
        .collect()
}

#[test]
fn il_csv_semplice_di_excel_si_legge_e_avvisa() {
    let (report, text) =
        import("citta.csv", b"Nome;Citt\xE0\r\nLuca;Forl\xEC\r\n".to_vec()).unwrap();
    assert!(text.contains("Città: Forlì"), "{text}");
    assert_eq!(
        keys(&report),
        [(NoteLevel::Warning, "transfer.text.guessed".to_string())]
    );
}

/// Una Base legge qualsiasi nome di colonna: il riassunto non dice il contrario.
#[test]
fn il_riassunto_del_csv_dice_righe_e_separatore() {
    let (report, _) = import("citta.csv", b"Nome;Citt\xE0\r\nLuca;Forl\xEC\r\n".to_vec()).unwrap();
    let summary = report
        .log
        .iter()
        .filter_map(|note| note.text.as_ref())
        .find(|text| text.key.starts_with("transfer.csv.summary"))
        .expect("il riassunto");
    assert_eq!(summary.key, "transfer.csv.summary_sniffed_char");
    let args: Vec<_> = summary.args.iter().map(|arg| arg.name.as_str()).collect();
    assert_eq!(args, ["rows", "delimiter"]);
}

#[test]
fn una_pagina_dice_la_sua_codifica() {
    let page = b"<html><head><meta charset=\"iso-8859-2\"></head><body><p>\xB1</p></body></html>";
    let (report, text) = import("pagina.html", page.to_vec()).unwrap();
    assert!(text.contains('ą'), "{text}");
    assert_eq!(
        keys(&report),
        [(NoteLevel::Info, "transfer.text.decoded".to_string())]
    );
}

#[test]
fn il_titolo_di_una_pagina_sta_nelle_proprieta() {
    let page =
        "<html><head><title>Gatti &amp;\n cani</title></head><body><h1>Capo</h1></body></html>";
    let (report, text) = import("salvata.html", page.into()).unwrap();
    assert!(text.contains("title: Gatti & cani\n"), "{text}");
    assert_eq!(text.matches("Gatti").count(), 1, "{text}");
    assert!(text.trim_end().ends_with("---\n\n# Capo"), "{text}");
    assert_eq!(keys(&report), []);

    // Il titolo di un'icona non è quello della pagina: resta il nome del file.
    let icon = "<p>uno <svg><title>icona</title></svg>due</p>";
    let (_, text) = import("salvata.html", icon.into()).unwrap();
    assert!(text.contains("title: salvata\n"), "{text}");
    assert!(!text.contains("icona"), "{text}");

    // Mai chiuso: il testo resta testo.
    let (_, text) = import("salvata.html", "<title>uno<p>due</p>".into()).unwrap();
    assert!(
        text.contains("title: salvata\n") && text.contains("due"),
        "{text}"
    );
}

#[test]
fn il_segno_iniziale_non_entra_nella_nota() {
    let (report, text) = import("nota.txt", "\u{feff}# Titolo\n".into()).unwrap();
    assert!(text.contains("\n# Titolo"), "{text}");
    assert!(!text.contains('\u{feff}'));
    assert_eq!(keys(&report), []);
}

#[test]
fn in_uno_zip_vale_lo_stesso() {
    let mut wide = vec![0xFF, 0xFE];
    wide.extend("perché".encode_utf16().flat_map(u16::to_le_bytes));
    let zip = stored_zip(&[
        ("a.txt".to_string(), b"cos\xEC".to_vec()),
        ("b.txt".to_string(), wide),
    ]);
    let (report, text) = import("note.zip", zip).unwrap();
    assert!(text.contains("così") && text.contains("perché"), "{text}");
    assert_eq!(keys(&report).len(), 2);
}

#[test]
fn un_file_che_non_e_testo_si_rifiuta() {
    assert!(import("dati.csv", b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec()).is_err());
}

/// Uno zip di Google Takeout ha ogni nota due volte e le immagini accanto.
#[test]
fn takeout_di_keep_da_una_nota_sola_con_la_sua_immagine() {
    let note = r#"{"title":"Gita 1/2","textContent":"al mare","isPinned":false,"isTrashed":false,
        "attachments":[{"filePath":"18a.jpeg","mimetype":"image/jpeg"}]}"#;
    let page = b"<html><body><p>al mare</p></body></html>".to_vec();
    let zip = stored_zip(&[
        ("Takeout/Keep/Gita 1_2.html".to_string(), page.clone()),
        ("Takeout/Keep/Gita 1_2.json".to_string(), note.into()),
        ("Takeout/Keep/18a.jpg".to_string(), b"jpg".to_vec()),
        ("Takeout/pagina.html".to_string(), page.clone()),
        ("Takeout/archive_browser.html".to_string(), page),
    ]);
    let (report, text) = import("takeout.zip", zip).unwrap();
    let docs: Vec<_> = report.documents.iter().map(|d| d.doc.as_str()).collect();
    assert_eq!(
        docs,
        [
            "Takeout/Keep/Gita 1-2.md",
            "Takeout/Keep/18a.jpg",
            "Takeout/pagina.md"
        ]
    );
    assert!(text.contains("al mare\n\n![18a.jpg](18a.jpg)"), "{text}");
    let log = format!("{:?}", report.log);
    assert!(log.contains("transfer.archive.keep_html_twins"), "{log}");
}
