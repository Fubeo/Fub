//! Cose comuni di una cartella di Excel che il motore non modella: una modifica
//! le lascia com'erano, invece di essere rifiutata perché le perderebbe.

use crate::common::{command, give, open, part, sheet, Package};

use fub_abi::{GridBytesProvider, GridJournal};

/// Date dal 15 aprile al 20 giugno 2024 sotto un'intestazione.
const DATE: &str = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row><row r="2" hidden="1"><c r="A2"><v>45397</v></c><c r="B2"><v>1</v></c></row><row r="3"><c r="A3"><v>45427</v></c><c r="B3"><v>2</v></c></row><row r="4" hidden="1"><c r="A4"><v>45463</v></c><c r="B4"><v>3</v></c></row></sheetData>"#;
const DATI: &str = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row><row r="2"><c r="A2"><v>3</v></c></row></sheetData>"#;

const MAGGIO: &str = r#"<filterColumn colId="0"><filters><dateGroupItem year="2024" month="5" dateTimeGrouping="month"/></filters></filterColumn>"#;

/// Il foglio salvato dopo il comando.
fn dopo(foglio: &str, id: &str, params: &str, dove: &str) -> String {
    let bytes = Package {
        sheets: vec![sheet("Foglio1", foglio)],
        ..Package::default()
    }
    .bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let outcome = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command(id, params, dove),
    )
    .unwrap_or_else(|errore| panic!("{id} su {foglio}: {errore:?}"));
    let saved = provider
        .bytes_to_write(&session.instance, outcome.commit.revision)
        .unwrap();
    part(&saved, "xl/worksheets/sheet1.xml")
}

#[test]
fn un_formato_lascia_com_era_cio_che_il_motore_non_modella() {
    let prima = [
        r#"<sheetPr><tabColor theme="4" tint="0.39997558519241921"/></sheetPr>"#,
        r#"<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>"#,
        r#"<sheetFormatPr defaultColWidth="9.140625" defaultRowHeight="15"/>"#,
    ];
    let poi = [
        r#"<autoFilter ref="A1:B2"><sortState ref="A2:B2"><sortCondition ref="A2"/></sortState></autoFilter>"#,
        r#"<sortState ref="A1:B2"><sortCondition descending="1" ref="A1:A2"/></sortState>"#,
        r#"<autoFilter ref="A1:B2"><filterColumn colId="0"><dynamicFilter type="today" val="45000" maxVal="45001"/></filterColumn></autoFilter>"#,
        r#"<autoFilter ref="A1:B2"><filterColumn colId="0"><filters blank="1"><filter val="3"/><dateGroupItem year="2024" month="5" day="2" dateTimeGrouping="day"/></filters></filterColumn></autoFilter>"#,
        r#"<hyperlinks><hyperlink ref="A1:B2" location="Foglio1!C2" display="d" tooltip="t"/></hyperlinks>"#,
        r#"<hyperlinks><hyperlink ref="A1" location="Foglio1!C2"/></hyperlinks>"#,
        r#"<printOptions gridLines="1" gridLinesSet="0"/>"#,
        r#"<headerFooter><oddHeader xml:space="preserve"> &amp;L uno </oddHeader></headerFooter>"#,
        r#"<rowBreaks count="1" manualBreakCount="1"><brk id="4" min="1" max="6" man="1"/></rowBreaks>"#,
        r#"<rowBreaks count="1"><brk id="4" max="16383"/></rowBreaks>"#,
        r#"<autoFilter ref="A1:B2"><filterColumn colId="0" hiddenButton="1"/><filterColumn colId="1" showButton="0"/></autoFilter>"#,
        r#"<conditionalFormatting sqref="A1:A9"><cfRule type="expression" priority="1" stopIfTrue="1"><formula>A1&gt;0</formula></cfRule></conditionalFormatting>"#,
    ];
    // Il motore scrive a modo suo ciò che sta attorno.
    let parti = [
        (
            r#" imeMode="off""#,
            r#"<dataValidations count="1"><dataValidation type="whole" imeMode="off" sqref="A1"><formula1>1</formula1><formula2>2</formula2></dataValidation></dataValidations>"#,
        ),
        (
            r#"<cfvo type="percent" val="33" gte="0"/>"#,
            r#"<conditionalFormatting sqref="A1:A9"><cfRule type="iconSet" priority="1"><iconSet iconSet="3Arrows"><cfvo type="percent" val="0"/><cfvo type="percent" val="33" gte="0"/><cfvo type="percent" val="67"/></iconSet></cfRule></conditionalFormatting>"#,
        ),
    ];
    let casi = prima
        .iter()
        .map(|it| (*it, format!("{it}{DATI}")))
        .chain(poi.iter().map(|it| (*it, format!("{DATI}{it}"))))
        .chain(parti.map(|(it, intero)| (it, format!("{DATI}{intero}"))));
    for (atteso, foglio) in casi {
        let scritto = dopo(&foglio, "home.bold", "{}", "A1");
        assert!(scritto.contains(atteso), "{atteso}\nmanca in\n{scritto}");
    }
}

#[test]
fn un_filtro_sopra_la_media_non_ferma_le_modifiche() {
    let filtro = r#"<autoFilter ref="A1:B2"><filterColumn colId="0"><dynamicFilter type="aboveAverage" val="2"/></filterColumn></autoFilter>"#;
    let scritto = dopo(&format!("{DATI}{filtro}"), "home.bold", "{}", "A1");
    assert!(scritto.contains(r#"<dynamicFilter type="aboveAverage"/>"#));
}

#[test]
fn un_filtro_per_data_segue_la_colonna_inserita() {
    let foglio = format!(r#"{DATE}<autoFilter ref="A1:B4">{MAGGIO}</autoFilter>"#);
    let scritto = dopo(&foglio, "home.insertColumns", "{}", "A1");
    assert!(
        scritto.contains(&format!(r#"<autoFilter ref="B1:C4">{MAGGIO}"#)),
        "{scritto}"
    );
}

#[test]
fn un_filtro_per_data_tolto_non_torna() {
    let foglio = format!(r#"{DATE}<autoFilter ref="A1:B4">{MAGGIO}</autoFilter>"#);
    let scritto = dopo(
        &foglio,
        "data.filterBy",
        r#"{"column":0,"clear":true}"#,
        "A1",
    );
    assert!(
        scritto.contains(r#"<autoFilter ref="A1:B4"/>"#),
        "{scritto}"
    );
    assert!(!scritto.contains(r#"hidden="1""#), "{scritto}");
}

/// Le righe del foglio salvato che sono nascoste.
fn nascoste(scritto: &str) -> Vec<u32> {
    (1..=4)
        .filter(|riga| {
            let inizio = scritto.find(&format!(r#"<row r="{riga}""#)).unwrap();
            let fine = inizio + scritto[inizio..].find('>').unwrap();
            scritto[inizio..fine].contains(r#"hidden="1""#)
        })
        .collect()
}

#[test]
fn un_filtro_su_un_altra_colonna_tiene_quello_per_data() {
    let tutte = DATE.replace(r#" hidden="1""#, "");
    let mese = r#"<filterColumn colId="0"><dynamicFilter type="Q2"/></filterColumn>"#;
    for (filtro, attese) in [(MAGGIO, vec![2, 4]), (mese, vec![2])] {
        let foglio = format!(r#"{tutte}<autoFilter ref="A1:B4">{filtro}</autoFilter>"#);
        let scritto = dopo(
            &foglio,
            "data.filterBy",
            r#"{"column":1,"values":["2","3"]}"#,
            "A1",
        );
        assert_eq!(nascoste(&scritto), attese, "{scritto}");
    }
}

#[test]
fn l_ultimo_ordinamento_non_resta_su_celle_spostate() {
    let ordine = r#"<autoFilter ref="A1:B2"><sortState ref="A2:B2"><sortCondition ref="A2"/></sortState></autoFilter>"#;
    let scritto = dopo(&format!("{DATI}{ordine}"), "home.insertRows", "{}", "A1");
    assert!(
        scritto.contains(r#"<autoFilter ref="A2:B3"/>"#),
        "{scritto}"
    );
}

#[test]
fn togliere_un_collegamento_dalla_zona_lascia_gli_altri() {
    let zona = r#"<hyperlinks><hyperlink ref="A1:B1" location="Foglio1!C2"/></hyperlinks>"#;
    let scritto = dopo(&format!("{DATI}{zona}"), "edit.clearHyperlinks", "{}", "A1");
    assert!(scritto.contains(r#"<hyperlink ref="B1""#), "{scritto}");
    assert!(!scritto.contains("A1:B1\" location"), "{scritto}");
}

#[test]
fn un_filtro_segue_la_sua_colonna() {
    let filtro = r#"<filterColumn colId="0"><filters><filter val="3"/></filters></filterColumn>"#;
    let foglio = format!(r#"{DATI}<autoFilter ref="A1:B2">{filtro}</autoFilter>"#);
    let scritto = dopo(
        &foglio,
        "sheet.moveColumns",
        r#"{"cols":"A:A","before":2}"#,
        "A1",
    );
    assert!(
        scritto.contains(r#"<autoFilter ref="A1:B2"><filterColumn colId="1">"#),
        "{scritto}"
    );
    // Un gruppo tolto prima può aver lasciato indietro il suo livello.
    let livelli = r#"<sheetFormatPr defaultRowHeight="15" outlineLevelRow="2"/>"#;
    dopo(&format!("{livelli}{DATI}"), "home.bold", "{}", "A1");
}

/// `workbook.xml` salvato dopo il comando.
fn cartella_dopo(coda: &str, id: &str, params: &str) -> String {
    let bytes = Package {
        sheets: vec![sheet("Foglio1", DATI)],
        workbook_tail: coda,
        ..Package::default()
    }
    .bytes();
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    let outcome = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command(id, params, "A1"),
    )
    .unwrap_or_else(|errore| panic!("{id} su {coda}: {errore:?}"));
    let saved = provider
        .bytes_to_write(&session.instance, outcome.commit.revision)
        .unwrap();
    part(&saved, "xl/workbook.xml")
}

#[test]
fn i_nomi_e_il_calcolo_restano_come_li_ha_scritti_il_file() {
    let nomi = [
        r#"<definedName name="T">SUM( Foglio1!$A$1 , 2 )</definedName>"#,
        r#"<definedName name="T">Foglio1!#REF!</definedName>"#,
        r##"<definedName name="Macro" hidden="1" function="1" vbProcedure="1">#N/A</definedName>"##,
        r#"<definedName name="_xlnm.Print_Area" localSheetId="0" hidden="1">Foglio1!$A$1:$B$2</definedName>"#,
        r#"<definedName name="_xlnm.Print_Area" localSheetId="0">Foglio1!A1:B2</definedName>"#,
        r#"<definedName name="_xlnm.Print_Titles" localSheetId="0">Foglio1!$1:$2,Foglio1!$A:$A</definedName>"#,
        r#"<definedName name="_xlnm.Print_Titles" localSheetId="0">Foglio1!$A$1:$XFD$2</definedName>"#,
    ];
    for nome in nomi {
        let coda = format!("<definedNames>{nome}</definedNames>");
        let scritto = cartella_dopo(&coda, "home.bold", "{}");
        assert!(scritto.contains(nome), "{nome} in {scritto}");
    }
    let calcolo = cartella_dopo(
        r#"<calcPr calcId="191029" refMode="R1C1" calcOnSave="0" concurrentCalc="0" forceFullCalc="1"/>"#,
        "home.bold",
        "{}",
    );
    for tenuto in [
        r#" refMode="R1C1""#,
        r#" calcOnSave="0""#,
        r#" concurrentCalc="0""#,
        r#" forceFullCalc="1""#,
    ] {
        assert!(calcolo.contains(tenuto), "{tenuto} in {calcolo}");
    }
    // Il rettangolo rimasto da un filtro tolto non ferma le modifiche.
    let filtro = r#"<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Foglio1!$A$1:$B$2</definedName></definedNames>"#;
    cartella_dopo(filtro, "home.bold", "{}");
}

#[test]
fn un_nome_spostato_da_una_riga_si_riscrive() {
    let coda = r#"<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0" hidden="1">Foglio1!A1:B2</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">Foglio1!$A$1:$XFD$2</definedName><definedName name="T">SUM( Foglio1!$A$2 , 2 )</definedName></definedNames>"#;
    let scritto = cartella_dopo(coda, "home.insertRows", r#"{"rows":"1:1"}"#);
    for atteso in [
        r#"localSheetId="0" hidden="1">Foglio1!$A$2:$B$3<"#,
        "Foglio1!$2:$3<",
        "SUM(Foglio1!$A$3,2)<",
    ] {
        assert!(scritto.contains(atteso), "{atteso} in {scritto}");
    }
}
