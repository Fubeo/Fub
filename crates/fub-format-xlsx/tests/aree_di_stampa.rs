//! Le aree di stampa di un foglio: Excel ne tiene più d'una, separate da
//! virgole, e modificare la cartella non le toglie.

use crate::common::{command, give, open, part, sheet, Package};

use fub_abi::{GridBytesProvider, GridJournal};

const DATI: &str =
    r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="D1"><v>2</v></c></row></sheetData>"#;

fn cartella(foglio: &str, area: &str) -> Vec<u8> {
    let tail = format!(
        r#"<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">{area}</definedName></definedNames>"#
    );
    Package {
        sheets: vec![sheet(foglio, DATI)],
        workbook_tail: &tail,
        ..Package::default()
    }
    .bytes()
}

/// L'area di stampa scritta nella cartella dopo il comando `id`; `None` se non
/// ce n'è più.
fn dopo(foglio: &str, area: &str, id: &str, params: &str) -> Option<String> {
    let bytes = cartella(foglio, area);
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let outcome = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command(id, params, "A1"),
    )
    .unwrap();
    let saved = provider
        .bytes_to_write(&session.instance, outcome.commit.revision)
        .unwrap();
    let workbook = part(&saved, "xl/workbook.xml");
    let text = &workbook[workbook.find("_xlnm.Print_Area")?..];
    let start = text.find('>').unwrap() + 1;
    Some(text[start..text.find("</").unwrap()].to_string())
}

const DUE: &str = "Foglio1!$A$1:$B$5,Foglio1!$D$1:$E$5";

#[test]
fn un_formato_non_toglie_la_seconda_area_di_stampa() {
    assert_eq!(
        dopo("Foglio1", DUE, "home.bold", "{}").as_deref(),
        Some(DUE)
    );
}

#[test]
fn una_virgola_nel_nome_del_foglio_non_divide_l_area() {
    let area = "'Uno, due'!$A$1:$B$5,'Uno, due'!$D$1:$E$5";
    let scritta = dopo("Uno, due", area, "home.bold", "{}").unwrap();
    assert_eq!(scritta.replace("&apos;", "'"), area);
}

#[test]
fn le_aree_seguono_una_riga_inserita() {
    assert_eq!(
        dopo("Foglio1", DUE, "home.insertRows", "{}").as_deref(),
        Some("Foglio1!$A$2:$B$6,Foglio1!$D$2:$E$6")
    );
}

#[test]
fn imposta_pagina_scrive_piu_aree() {
    assert_eq!(
        dopo(
            "Foglio1",
            "Foglio1!$A$1:$B$5",
            "pageLayout.pageSetup",
            r#"{"printArea":"A1:B5,D1:E5"}"#
        )
        .as_deref(),
        Some(DUE)
    );
}

#[test]
fn un_area_di_cui_resta_solo_ref_non_ferma_le_modifiche() {
    assert_eq!(dopo("Foglio1", "Foglio1!#REF!", "home.bold", "{}"), None);
}

#[test]
fn ogni_area_si_stampa_da_una_pagina_nuova() {
    let workbook = fub_format_xlsx::read(&cartella("Foglio1", DUE))
        .unwrap()
        .workbook;
    let pagine = gridcraft_engine::cmd::print::layouts(&workbook, &Default::default());
    let aree: Vec<String> = pagine.iter().map(|each| each.area.a1()).collect();
    assert_eq!(aree, ["A1:B5", "D1:E5"]);
}
