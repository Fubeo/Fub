//! Le forme con cui Excel nel cloud, Fogli Google, LibreOffice e openpyxl
//! scrivono un foglio: dicono le stesse cose con altre parole, o cose che non
//! dicono niente, e una modifica non si rifiuta per questo. Ciò che si
//! perderebbe davvero continua a fermarla.

use crate::common::{command, give, open, part, sheet, Package};

use fub_abi::{GridBytesProvider, GridJournal};

const DATI: &str = r#"<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row><row r="2"><c r="A2"><v>3</v></c><c r="B2"><v>4</v></c></row></sheetData>"#;
const DXF: &str = r#"<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs><dxfs count="1"><dxf><font><b/></font></dxf></dxfs>"#;
const X14: &str = r#"xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main""#;
const XR: &str = r#"xmlns:xr="http://schemas.microsoft.com/office/spreadsheetml/2014/revision" xr:uid="{00000000-0002-0000-0000-000000000000}""#;

/// La cartella salvata dopo un grassetto in `A1`, o `None` se il motore la
/// rifiuta.
fn grassetto(pacco: Package) -> Option<Vec<u8>> {
    let (mut provider, session) = open(&pacco.bytes(), &GridJournal::new());
    let outcome = give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("home.bold", "{}", "A1"),
    )
    .ok()?;
    Some(
        provider
            .bytes_to_write(&session.instance, outcome.commit.revision)
            .unwrap(),
    )
}

fn foglio(contenuto: &str) -> Package<'_> {
    Package {
        sheets: vec![sheet("Foglio1", contenuto)],
        styles: DXF,
        ..Package::default()
    }
}

fn salvato(contenuto: &str) -> Option<String> {
    grassetto(foglio(contenuto)).map(|bytes| part(&bytes, "xl/worksheets/sheet1.xml"))
}

fn regola(attributi: &str, dentro: &str) -> String {
    format!(
        r#"{DATI}<conditionalFormatting sqref="A1:A2"><cfRule priority="1" {attributi}>{dentro}</cfRule></conditionalFormatting>"#
    )
}

#[test]
fn le_forme_di_altri_programmi_si_modificano() {
    let barra = |misure: &str| {
        format!(
            r#"{DATI}<conditionalFormatting sqref="A1:A2"><cfRule type="dataBar" priority="2"><dataBar {misure}><cfvo type="min" val="0"/><cfvo type="max" val="0"/><color rgb="FF638EC6"/></dataBar><extLst><ext {X14} uri="{{B025F937-C7B1-47D3-B67F-A62EFF666E3E}}"><x14:id>{{0CE8EE24-34AA-4C8F-9C24-5E1B1A0C1F0A}}</x14:id></ext></extLst></cfRule></conditionalFormatting><extLst><ext {X14} uri="{{78C0D931-6437-407d-A8EE-F0AAD7539E65}}"><x14:conditionalFormattings><x14:conditionalFormatting><x14:cfRule type="dataBar" id="{{0CE8EE24-34AA-4C8F-9C24-5E1B1A0C1F0A}}"><x14:dataBar minLength="0" maxLength="100"><x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>A1:A2</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>"#
        )
    };
    let casi = [
        // Excel nel cloud.
        (
            format!(r#"{DATI}<autoFilter {XR} ref="A1:B2"/>"#),
            "<autoFilter",
        ),
        (
            format!(
                r#"{DATI}<dataValidations count="1"><dataValidation {XR} type="list" sqref="A1"><formula1>"a,b"</formula1></dataValidation></dataValidations>"#
            ),
            r#""a,b""#,
        ),
        (
            format!(
                r#"{DATI}<hyperlinks><hyperlink {XR} ref="A1" location="Foglio1!B2"/></hyperlinks>"#
            ),
            r#"location="Foglio1!B2""#,
        ),
        // Fogli Google.
        (
            format!(
                r#"{DATI}<autoFilter ref="$A$1:$B$2"><filterColumn colId="0"><filters><filter val="3"/></filters></filterColumn></autoFilter>"#
            ),
            r#"<filter val="3"/>"#,
        ),
        (
            regola(
                r#"type="containsText" dxfId="0" operator="containsText" text="a""#,
                r#"<formula>NOT(ISERROR(SEARCH(("a"),(A1))))</formula>"#,
            ),
            r#"SEARCH("a",A1)"#,
        ),
        (
            regola(
                r#"type="beginsWith" dxfId="0" operator="beginsWith" text="a""#,
                r#"<formula>LEFT((A1),LEN("a"))=("a")</formula>"#,
            ),
            r#"LEFT(A1,LEN("a"))="a""#,
        ),
        (
            regola(r#"type="timePeriod" dxfId="0" timePeriod="today""#, ""),
            r#"timePeriod="today""#,
        ),
        (
            format!(
                r#"{DATI}<rowBreaks count="2" manualBreakCount="2"><brk id="10" man="1"/><brk man="1"/></rowBreaks><colBreaks count="1" manualBreakCount="1"><brk man="1"/></colBreaks>"#
            ),
            r#"<brk id="10""#,
        ),
        // LibreOffice.
        (
            regola(
                r#"type="cellIs" operator="equal" aboveAverage="0" equalAverage="0" bottom="0" percent="0" rank="0" text="" dxfId="0""#,
                "<formula>1</formula>",
            ),
            r#"type="cellIs""#,
        ),
        (
            regola(
                r#"type="colorScale""#,
                r#"<colorScale><cfvo type="min" val="0"/><cfvo type="max" val="0"/><color rgb="FFFF0000"/><color rgb="FF00A933"/></colorScale>"#,
            ),
            "<colorScale>",
        ),
        (barra(r#"minLength="0" maxLength="100""#), "x14:dataBar"),
        (
            format!(
                r#"{DATI}<autoFilter ref="A1:B2"><filterColumn colId="0"><customFilters and="true"><customFilter operator="equal" val="3"/></customFilters></filterColumn></autoFilter>"#
            ),
            r#"val="3""#,
        ),
        // Una convalida il cui elenco sta in un altro foglio.
        (
            format!(
                r#"{DATI}<extLst><ext {X14} uri="{{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}}"><x14:dataValidations count="1"><x14:dataValidation {XR} type="list" allowBlank="1" showErrorMessage="1"><x14:formula1><xm:f>Foglio1!$A$1:$A$2</xm:f></x14:formula1><xm:sqref>D1</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>"#
            ),
            "Foglio1!$A$1:$A$2",
        ),
        (
            r#"<sheetData><row r="1"><c r="A1"><f></f><v>7</v></c></row></sheetData>"#.into(),
            "<v>7</v>",
        ),
    ];
    for (prima, atteso) in casi {
        let dopo = salvato(&prima).unwrap_or_else(|| panic!("rifiutato: {prima}"));
        // Le virgolette del testo di una formula si possono scrivere in due modi.
        let dopo = dopo.replace("&quot;", "\"");
        assert!(dopo.contains(atteso), "{atteso}\nmanca in\n{dopo}");
    }
}

#[test]
fn cio_che_si_perderebbe_ferma_ancora_la_modifica() {
    let casi = [
        // La regola sulle date con una formula sua.
        regola(
            r#"type="timePeriod" dxfId="0" timePeriod="today""#,
            "<formula>A1=B1</formula>",
        ),
        // Le misure di una barra senza la regola di Excel 2010.
        regola(
            r#"type="dataBar""#,
            r#"<dataBar minLength="5" maxLength="50"><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar>"#,
        ),
        // Una vista salvata con ciò che il motore non sa riscrivere.
        format!(
            r#"{DATI}<customSheetViews><customSheetView guid="{{A}}"><rowBreaks count="1"><brk id="4"/></rowBreaks></customSheetView></customSheetViews>"#
        ),
        format!(
            r#"{DATI}<scenarios current="0"><scenario name="s"><inputCells r="A1" val="2"/></scenario></scenarios>"#
        ),
    ];
    for prima in casi {
        assert!(salvato(&prima).is_none(), "accettato: {prima}");
    }
}

#[test]
fn le_viste_filtro_di_fogli_google_restano() {
    let vista = r#"<customSheetViews><customSheetView guid="{0A}" filter="1" showAutoFilter="1"><autoFilter ref="$A$1:$B$2"><filterColumn colId="0"><filters><filter val="3"/></filters></filterColumn></autoFilter><extLst><ext uri="GoogleSheetsCustomDataVersion1"><go:sheetsCustomData xmlns:go="http://customooxmlschemas.google.com/" filterViewId="12"/></ext></extLst></customSheetView></customSheetViews>"#;
    let contenuto = format!("{DATI}{vista}");
    let bytes = grassetto(Package {
        workbook_tail: r#"<customWorkbookViews><customWorkbookView activeSheetId="0" maximized="1" windowHeight="0" windowWidth="0" guid="{0A}" name="Filtro 1"/></customWorkbookViews>"#,
        ..foglio(&contenuto)
    })
    .expect("le viste si tengono");
    let scritto = part(&bytes, "xl/worksheets/sheet1.xml");
    for atteso in [
        r#"guid="{0A}""#,
        r#"<filter val="3"/>"#,
        r#"filterViewId="12""#,
    ] {
        assert!(scritto.contains(atteso), "{atteso}\nmanca in\n{scritto}");
    }
    assert!(part(&bytes, "xl/workbook.xml").contains(r#"name="Filtro 1""#));
    // Il file scritto si rilegge, e una seconda modifica le tiene ancora.
    let (mut provider, session) = open(&bytes, &GridJournal::new());
    give(
        &mut provider,
        &session.instance,
        &session.revision,
        command("home.italic", "{}", "B1"),
    )
    .expect("la seconda modifica");
}
