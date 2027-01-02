//! Le tabelle di un `.odt`: righe, colonne e celle unite.

use super::*;

#[test]
fn le_celle_unite_contano_tutte_le_loro_colonne() {
    // LibreOffice scrive due celle coperte di fila come una ripetuta: tolta la
    // riga delle tre celle, la tabella resta di tre colonne.
    let bytes = odt(concat!(
        "<table:table table:name=\"Tabella1\"><table:table-column table:number-columns-repeated=\"3\"/>",
        "<table:table-row><table:table-cell table:number-columns-spanned=\"3\"><text:p>unite</text:p>",
        "</table:table-cell><table:covered-table-cell table:number-columns-repeated=\"2\"/></table:table-row>",
        "<table:table-row><table:table-cell><text:p>1</text:p></table:table-cell>",
        "<table:table-cell><text:p>2</text:p></table:table-cell>",
        "<table:table-cell><text:p>3</text:p></table:table-cell></table:table-row></table:table>",
    ));
    let start = projection(&bytes);
    let mut without = start.clone();
    let Block::Table(table) = &mut without.blocks[0] else {
        panic!("not a table");
    };
    table.rows.pop();
    let out = body(&saved(&bytes, &without));
    assert!(
        out.contains("<table:table-column table:number-columns-repeated=\"3\"/>"),
        "{out}"
    );

    // Una tabella nuova: due celle unite nella riga più larga.
    let mut fresh = start;
    let Block::Table(table) = &mut fresh.blocks[0] else {
        panic!("not a table");
    };
    table.k = None;
    let mut cell = table.rows[1].cells[0].clone();
    cell.k = None;
    let united = Cell {
        span: Some(2),
        ..cell.clone()
    };
    table.rows = vec![Row {
        k: None,
        cells: vec![united, cell],
    }];
    let out = body(&saved(&bytes, &fresh));
    assert!(
        out.contains("<table:table-column table:number-columns-repeated=\"3\"/>"),
        "{out}"
    );
}

#[test]
fn le_colonne_uguali_si_aggiungono_e_si_tolgono_quelle_diverse_no() {
    let bytes = odt(TABLE);
    let mut projection = projection(&bytes);
    let Block::Table(table) = &mut projection.blocks[0] else {
        panic!("not a table");
    };
    // Una colonna in fondo, come la aggiunge la shell: soltanto dove le righe
    // hanno tutte le stesse celle, e la cella copia la vicina.
    table.rows.remove(1);
    for row in &mut table.rows {
        let mut cell = row.cells[0].clone();
        cell.blocks.clear();
        row.cells.push(cell);
    }
    let out = saved(&bytes, &projection);
    assert!(body(&out).contains("<table:table-column table:number-columns-repeated=\"3\"/>"));
    let mut reopened = self::projection(&out);
    let Block::Table(table) = &mut reopened.blocks[0] else {
        panic!("not a table");
    };
    assert_eq!(table.rows[0].cells.len(), 3);
    for row in &mut table.rows {
        row.cells.pop();
    }
    let back = saved(&out, &reopened);
    assert!(body(&back).contains("<table:table-column table:number-columns-repeated=\"2\"/>"));
    // Colonne di larghezze diverse: quale sia cambiata non si sa.
    let differ = TABLE.replace(
        "<table:table-column table:number-columns-repeated=\"2\"/>",
        "<table:table-column table:style-name=\"Tabella1.A\"/><table:table-column table:style-name=\"Tabella1.B\"/>",
    );
    let bytes = odt(&differ);
    let mut projection = self::projection(&bytes);
    let Block::Table(table) = &mut projection.blocks[0] else {
        panic!("not a table");
    };
    table.rows.remove(1);
    for row in &mut table.rows {
        let cell = row.cells[0].clone();
        row.cells.push(cell);
    }
    assert!(matches!(
        save(Codec::Odt, &bytes, &projection.to_json().unwrap()),
        Err(RichError::Codec(reason)) if reason.contains("columns differ")
    ));
}

#[test]
fn le_celle_si_uniscono_e_si_dividono_in_larghezza() {
    let bytes = odt(TABLE);
    let mut projection = projection(&bytes);
    let Block::Table(table) = &mut projection.blocks[0] else {
        panic!("not a table");
    };
    assert_eq!(table.rows[1].cells[0].span, Some(2));
    // La riga unita si divide, l'ultima si unisce.
    let mut copy = table.rows[1].cells[0].clone();
    copy.blocks.clear();
    table.rows[1].cells[0].span = None;
    copy.span = None;
    table.rows[1].cells.push(copy);
    table.rows[2].cells[0].span = Some(2);
    table.rows[2].cells.remove(1);
    let out = saved(&bytes, &projection);
    let body = body(&out);
    // Le colonne restano due, e c'è ancora una sola cella coperta.
    assert!(body.contains("<table:table-column table:number-columns-repeated=\"2\"/>"));
    assert_eq!(
        body.matches("<table:covered-table-cell/>").count(),
        1,
        "{body}"
    );
    let reopened = self::projection(&out);
    let Block::Table(table) = &reopened.blocks[0] else {
        panic!("not a table");
    };
    let spans: Vec<Vec<Option<u32>>> = table
        .rows
        .iter()
        .map(|row| row.cells.iter().map(|c| c.span).collect())
        .collect();
    assert_eq!(spans, [vec![None, None], vec![None, None], vec![Some(2)]]);
    // Con celle unite in altezza le coperte non sono soltanto sue: no.
    let tall = odt(concat!(
        "<table:table table:name=\"T\"><table:table-column table:number-columns-repeated=\"2\"/>",
        "<table:table-row><table:table-cell table:number-rows-spanned=\"2\"><text:p>a</text:p>",
        "</table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row>",
        "<table:table-row><table:covered-table-cell/><table:table-cell><text:p>c</text:p>",
        "</table:table-cell></table:table-row></table:table>"
    ));
    let mut projection = self::projection(&tall);
    let Block::Table(table) = &mut projection.blocks[0] else {
        panic!("not a table");
    };
    table.rows[0].cells[0].span = Some(2);
    table.rows[0].cells.remove(1);
    assert!(matches!(
        save(Codec::Odt, &tall, &projection.to_json().unwrap()),
        Err(RichError::Codec(reason)) if reason.contains("merged across rows")
    ));
}

#[test]
fn le_righe_di_una_tabella_si_aggiungono_e_si_tolgono() {
    let bytes = odt(TABLE);
    let mut projection = projection(&bytes);
    let Block::Table(table) = &mut projection.blocks[0] else {
        panic!("not a table");
    };
    assert_eq!(table.rows.len(), 3);
    assert_eq!(table.rows[1].cells.len(), 1);
    assert!(table.rows[2].cells[1].blocks.is_empty());
    // Una riga nuova copia quella accanto; la riga unita se ne va.
    let mut row = table.rows[2].clone();
    if let Block::Para(p) = &mut row.cells[0].blocks[0] {
        p.c = vec![Inline::Text {
            ins: None,
            del: None,
            x: "2".into(),
            k: None,
            m: Vec::new(),
            href: None,
            f: Look::default(),
        }];
    }
    table.rows.push(row);
    table.rows.remove(1);
    let out = saved(&bytes, &projection);
    let body = body(&out);
    assert_eq!(
        body.matches("<table:table-header-rows>").count(),
        1,
        "{body}"
    );
    assert!(!body.contains("unite"));
    let reopened = self::projection(&out);
    let Block::Table(table) = &reopened.blocks[0] else {
        panic!("not a table");
    };
    let firsts: Vec<String> = table
        .rows
        .iter()
        .map(|r| match &r.cells[0].blocks[0] {
            Block::Para(p) => words(p),
            Block::Table(_) => panic!(),
        })
        .collect();
    assert_eq!(firsts, ["A", "1", "2"]);
}

#[test]
fn le_righe_unite_non_si_spostano() {
    let bytes = odt(concat!(
        "<table:table table:name=\"T\"><table:table-column/>",
        "<table:table-row><table:table-cell table:number-rows-spanned=\"2\"><text:p>a</text:p>",
        "</table:table-cell></table:table-row>",
        "<table:table-row><table:covered-table-cell/><table:table-cell><text:p>b</text:p>",
        "</table:table-cell></table:table-row></table:table>"
    ));
    let mut projection = projection(&bytes);
    let Block::Table(table) = &mut projection.blocks[0] else {
        panic!("not a table");
    };
    table.rows.swap(0, 1);
    assert!(matches!(
        save(Codec::Odt, &bytes, &projection.to_json().unwrap()),
        Err(RichError::Codec(_))
    ));
    // Il testo delle celle invece si scrive.
    let mut projection = self::projection(&bytes);
    let Block::Table(table) = &mut projection.blocks[0] else {
        panic!("not a table");
    };
    if let Block::Para(p) = &mut table.rows[1].cells[0].blocks[0] {
        if let Inline::Text { x, .. } = &mut p.c[0] {
            x.push_str("bis");
        }
    }
    assert!(body(&saved(&bytes, &projection)).contains("bbis"));
}

#[test]
fn una_cella_coperta_ripetuta_un_numero_assurdo_di_volte_non_cambia_le_colonne() {
    // Nella prima riga, prima di una cella: il file si apre lo stesso.
    let bytes = odt(concat!(
        "<table:table table:name=\"T\"><table:table-column table:number-columns-repeated=\"2\"/>",
        "<table:table-row><table:covered-table-cell table:number-columns-repeated=\"18446744073709551615\"/>",
        "<table:table-cell><text:p>a</text:p></table:table-cell></table:table-row></table:table>",
    ));
    projection(&bytes);
    // Dietro una cella unita: tolta la sua riga, la differenza non si conta e
    // il salvataggio si ferma, invece di scrivere colonne inventate.
    let bytes = odt(concat!(
        "<table:table table:name=\"T\"><table:table-column table:number-columns-repeated=\"2\"/>",
        "<table:table-row><table:table-cell table:number-columns-spanned=\"2\"><text:p>a</text:p>",
        "</table:table-cell><table:covered-table-cell table:number-columns-repeated=\"18446744073709551614\"/>",
        "</table:table-row><table:table-row><table:table-cell><text:p>1</text:p></table:table-cell>",
        "<table:table-cell><text:p>2</text:p></table:table-cell></table:table-row></table:table>",
    ));
    let mut without = projection(&bytes);
    let Block::Table(table) = &mut without.blocks[0] else {
        panic!("not a table");
    };
    table.rows.remove(0);
    assert!(matches!(
        save(Codec::Odt, &bytes, &without.to_json().unwrap()),
        Err(RichError::Codec(reason)) if reason.contains("too many covered cells")
    ));
}
