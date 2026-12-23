//! I comandi veri dell'editor su un `.odt`: ognuno, fatto dal motore su una
//! parola di un documento di LibreOffice, si salva nel file, o è rifiutato col
//! suo motivo. Un comando che non lascia niente e non dice niente è un errore.

use std::path::PathBuf;

use fub_format_rich::salvataggio::Rifiuto;
use fub_format_rich::{open_package, save_package, Codec, RichError, Saved};
use serde_json::{json, Value};
use wordcraft_doc::{Block, Document, Pos};
use wordcraft_engine::{Selection, Session};

fn documento() -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/odt/libreoffice.odt");
    std::fs::read(path).expect("il documento di prova")
}

fn aperto(odt: &[u8]) -> Vec<u8> {
    (open_package(Codec::Odt, odt).expect("si apre").converted).expect("un pacchetto")
}

/// Il testo di ogni paragrafo del corpo e delle celle.
fn testi(document: &Document) -> Vec<String> {
    fn di(blocks: &[std::sync::Arc<Block>], out: &mut Vec<String>) {
        for block in blocks {
            match &**block {
                Block::Para(para) => out.push(para.text.clone()),
                Block::Table(table) => {
                    for cell in table.rows.iter().flat_map(|row| &row.cells) {
                        di(&cell.blocks, out);
                    }
                }
            }
        }
    }
    let mut out = Vec::new();
    di(&document.body, &mut out);
    out
}

/// Dove si fa un comando.
#[derive(Clone, Copy)]
enum Dove {
    /// Una parola in mezzo a un paragrafo.
    Parola,
    /// Il cursore in quella parola.
    Cursore,
    /// Una parola in una voce d'elenco.
    Voce,
    /// La parola del link che c'è già.
    Link,
    /// Il cursore in fondo al paragrafo, dopo la sua nota.
    DopoLaNota,
    /// Il cursore nella prima cella.
    Cella,
}

fn selezione(document: &Document, dove: Dove) -> Selection {
    let trova = |parola: &str| {
        (document.body.iter().enumerate())
            .find_map(|(n, block)| match &**block {
                Block::Para(para) => para.text.find(parola).map(|at| (n, at, parola.len())),
                Block::Table(_) => None,
            })
            .expect("la parola c'è")
    };
    let (n, da, quanti) = match dove {
        Dove::Parola => trova("paragrafo"),
        Dove::Cursore => {
            let (n, at, _) = trova("paragrafo");
            (n, at + 3, 0)
        }
        Dove::Voce => trova("voce"),
        Dove::Link => trova("collegamento"),
        Dove::DopoLaNota => {
            let (n, ..) = trova("collegamento");
            let Block::Para(para) = &*document.body[n] else {
                unreachable!()
            };
            (n, para.text.len(), 0)
        }
        Dove::Cella => {
            let n = (document.body.iter())
                .position(|block| matches!(&**block, Block::Table(_)))
                .expect("una tabella");
            let mut pos = Pos::body(n, 0);
            pos.path.0.extend([0, 0, 0]);
            return Selection::caret(pos);
        }
    };
    Selection {
        anchor: Pos::body(n, da),
        focus: Pos::body(n, da + quanti),
    }
}

fn sessione(odt: &[u8]) -> Session {
    let base = aperto(odt);
    let document = wordcraft_engine::io::open_bytes("documento.docx", &base).expect("si apre");
    let mut session = Session::new(document);
    session.prefs.check_spelling = false;
    session
}

/// Il formato `id` messo su una parola, salvato, e tolto dal file riaperto.
fn tolto(odt: &[u8], id: &str, params: Value) -> String {
    let mut session = sessione(odt);
    session.sel = selezione(&session.doc, Dove::Parola);
    session.run(id, &params).expect("il comando");
    let voluto = wordcraft_docx::write(&session.doc).expect("il pacchetto");
    let Ok(Saved::Bytes(nuovo)) = save_package(Codec::Odt, odt, &voluto) else {
        return "non si salva".into();
    };
    let togli = [
        ("insert.removeLink", json!({})),
        ("format.clear", json!({})),
    ];
    let da = usize::from(id != "insert.link");
    esito(&nuovo, Dove::Parola, &togli[da..])
}

/// Il nome del rifiuto, o «salvato».
fn esito(odt: &[u8], dove: Dove, comandi: &[(&str, Value)]) -> String {
    let mut session = sessione(odt);
    session.sel = selezione(&session.doc, dove);
    let prima = session.doc.clone();
    for (id, params) in comandi {
        if let Err(errore) = session.run(id, params) {
            return format!("il comando {id} non va: {errore:?}");
        }
    }
    if session.doc.body == prima.body {
        return "il comando non cambia il corpo".into();
    }
    let voluto = wordcraft_docx::write(&session.doc).expect("il pacchetto");
    match save_package(Codec::Odt, odt, &voluto) {
        Ok(Saved::Bytes(nuovo)) => {
            let riletto = wordcraft_docx::read(&aperto(&nuovo)).expect("si rilegge");
            assert_eq!(testi(&riletto), testi(&session.doc), "{comandi:?}");
            assert_eq!(
                save_package(Codec::Odt, &nuovo, &voluto),
                Ok(Saved::Unchanged),
                "{comandi:?}: il secondo salvataggio scrive"
            );
            "salvato".into()
        }
        Ok(Saved::Unchanged) => "perso in silenzio".into(),
        Err(RichError::Rifiuto(rifiuto)) => match rifiuto {
            Rifiuto::Formato { .. } => "formato",
            Rifiuto::Paragrafo { .. } => "paragrafo",
            Rifiuto::Oggetto { .. } => "oggetto",
            Rifiuto::Nascosto { .. } => "nascosto",
            Rifiuto::Tabella { .. } => "tabella",
            Rifiuto::Blocchi { .. } => "blocchi",
            Rifiuto::Carattere { .. } => "carattere",
            Rifiuto::Revisione { .. } => "revisione",
            Rifiuto::Indice { .. } => "indice",
            Rifiuto::FuoriDalCorpo => "fuori dal corpo",
            altro => return format!("{altro:?}"),
        }
        .into(),
        Err(altro) => format!("{altro:?}"),
    }
}

#[test]
fn ogni_comando_si_salva_o_dice_perche_no() {
    wordcraft_fonts::FontDb::init_test_fonts();
    let odt = documento();
    use Dove::*;
    let tabella: Vec<(Dove, &str, Value, &str)> = vec![
        // Il testo.
        (Cursore, "text.insert", json!({"text": "nuovo"}), "salvato"),
        (Parola, "text.insert", json!({"text": "nuovo"}), "salvato"),
        (
            DopoLaNota,
            "text.insert",
            json!({"text": " Poi."}),
            "salvato",
        ),
        (Cella, "text.insert", json!({"text": "nuovo "}), "salvato"),
        (Parola, "text.delete", json!({}), "salvato"),
        (Cursore, "text.newParagraph", json!({}), "salvato"),
        (Cursore, "text.lineBreak", json!({}), "salvato"),
        (Cursore, "text.insertTab", json!({}), "salvato"),
        (Cursore, "text.nbsp", json!({}), "salvato"),
        (Cursore, "text.nbHyphen", json!({}), "salvato"),
        (Cursore, "text.optionalHyphen", json!({}), "salvato"),
        (Cursore, "text.pageBreak", json!({}), "carattere"),
        (Cursore, "insert.pageBreak", json!({}), "carattere"),
        (Cursore, "insert.symbol", json!({"char": "©"}), "salvato"),
        (
            Cursore,
            "edit.replaceAll",
            json!({"text": "paragrafo", "with": "brano"}),
            "salvato",
        ),
        // Il carattere.
        (Parola, "format.bold", json!({}), "salvato"),
        (Parola, "format.italic", json!({}), "salvato"),
        (Parola, "format.underline", json!({}), "salvato"),
        (Parola, "format.doubleUnderline", json!({}), "formato"),
        (Parola, "format.strikethrough", json!({}), "salvato"),
        (Parola, "format.doubleStrikethrough", json!({}), "formato"),
        (
            Parola,
            "format.font",
            json!({"name": "Courier New"}),
            "salvato",
        ),
        (Parola, "format.font", json!({"name": "SimSun"}), "salvato"),
        (Parola, "format.size", json!({"size": 20.0}), "salvato"),
        (Parola, "format.growFont", json!({}), "salvato"),
        (Parola, "format.shrinkFont", json!({}), "salvato"),
        (
            Parola,
            "format.color",
            json!({"color": "FF0000"}),
            "salvato",
        ),
        (
            Parola,
            "format.highlight",
            json!({"color": "yellow"}),
            "salvato",
        ),
        (
            Parola,
            "format.shading",
            json!({"color": "DDEEFF"}),
            "salvato",
        ),
        (Parola, "format.superscript", json!({}), "salvato"),
        (Parola, "format.subscript", json!({}), "salvato"),
        (Parola, "format.smallCaps", json!({}), "salvato"),
        (Parola, "format.allCaps", json!({}), "salvato"),
        (
            Parola,
            "format.changeCase",
            json!({"mode": "upper"}),
            "salvato",
        ),
        (Link, "format.clear", json!({}), "formato"),
        (Parola, "format.hidden", json!({}), "formato"),
        (Parola, "format.outline", json!({}), "formato"),
        (Parola, "format.shadow", json!({}), "formato"),
        (Parola, "format.spacing", json!({"points": 2.0}), "formato"),
        (Parola, "format.scale", json!({"percent": 150.0}), "formato"),
        (Parola, "format.position", json!({"points": 3.0}), "formato"),
        (
            Parola,
            "format.charStyle",
            json!({"style": "Strong"}),
            "formato",
        ),
        (
            Parola,
            "insert.link",
            json!({"url": "https://a.example/"}),
            "salvato",
        ),
        (
            Cursore,
            "insert.link",
            json!({"url": "https://a.example/", "text": "qui"}),
            "salvato",
        ),
        (
            Link,
            "insert.link",
            json!({"url": "https://b.example/"}),
            "salvato",
        ),
        (Link, "insert.removeLink", json!({}), "salvato"),
        (Link, "format.bold", json!({}), "salvato"),
        // Il paragrafo.
        (
            Cursore,
            "para.style",
            json!({"style": "Heading2"}),
            "salvato",
        ),
        (
            Cursore,
            "styles.apply",
            json!({"style": "Heading1"}),
            "salvato",
        ),
        (
            Cursore,
            "styles.apply",
            json!({"style": "Quote"}),
            "salvato",
        ),
        (
            Cursore,
            "styles.apply",
            json!({"style": "Title"}),
            "salvato",
        ),
        (Cursore, "para.heading3", json!({}), "salvato"),
        (Voce, "para.normal", json!({}), "salvato"),
        (Cursore, "para.alignCenter", json!({}), "salvato"),
        (Cursore, "para.alignRight", json!({}), "salvato"),
        (Cursore, "para.justify", json!({}), "salvato"),
        (Cursore, "para.indent", json!({}), "salvato"),
        (
            Cursore,
            "para.spacing",
            json!({"before": 12.0, "after": 6.0}),
            "salvato",
        ),
        (
            Cursore,
            "para.lineSpacing",
            json!({"value": 1.5}),
            "salvato",
        ),
        (Cursore, "para.double", json!({}), "salvato"),
        (Cursore, "para.hangingIndent", json!({}), "salvato"),
        (Cursore, "para.pageBreakBefore", json!({}), "salvato"),
        (Cursore, "para.keepNext", json!({}), "paragrafo"),
        (
            Cursore,
            "para.shading",
            json!({"color": "FFFF00"}),
            "paragrafo",
        ),
        (Cursore, "para.borders", json!({"kind": "box"}), "paragrafo"),
        (Cursore, "para.rtl", json!({}), "paragrafo"),
        (
            Cursore,
            "para.tabs",
            json!({"tabs": [{"pos": 72.0}]}),
            "paragrafo",
        ),
        (Cursore, "para.moveDown", json!({}), "salvato"),
        (Cursore, "para.moveUp", json!({}), "salvato"),
        // Gli elenchi.
        (Cursore, "para.bullets", json!({}), "salvato"),
        (Cursore, "para.numbering", json!({}), "salvato"),
        (Cursore, "para.multilevel", json!({}), "salvato"),
        (Voce, "para.bullets", json!({}), "salvato"),
        (Voce, "para.numbering", json!({}), "salvato"),
        (Voce, "para.listLevel", json!({"level": 1}), "salvato"),
        (Voce, "para.demote", json!({}), "salvato"),
        (Voce, "text.newParagraph", json!({}), "salvato"),
        // Ciò che un salvataggio sull'`.odt` non porta.
        (
            Cursore,
            "insert.table",
            json!({"rows": 2, "cols": 2}),
            "blocchi",
        ),
        (Cella, "table.insertRowBelow", json!({}), "tabella"),
        (Cella, "table.deleteRow", json!({}), "tabella"),
        (Cella, "table.insertColumnRight", json!({}), "tabella"),
        (
            Parola,
            "insert.bookmark",
            json!({"name": "segno"}),
            "oggetto",
        ),
        (
            Parola,
            "review.newComment",
            json!({"text": "ma"}),
            "oggetto",
        ),
        (Cursore, "insert.horizontalLine", json!({}), "paragrafo"),
        (Cursore, "insert.dateField", json!({}), "oggetto"),
    ];
    // Un elenco numerato dall'editor, coi suoi comandi uno sull'altro.
    let numerato = [
        ("para.numbering", json!({})),
        ("text.newParagraph", json!({})),
        ("text.insert", json!({"text": "due"})),
    ];
    let poi = [
        ("para.restartNumbering", "salvato"),
        ("para.demote", "salvato"),
        ("para.numbering", "salvato"),
        ("para.normal", "salvato"),
        ("para.indent", "salvato"),
        ("text.backspace", "salvato"),
    ];
    let mut diversi = Vec::new();
    // Un formato tolto dopo che è stato salvato.
    for (id, params) in [
        ("format.color", json!({"color": "FF0000"})),
        ("format.font", json!({"name": "Courier New"})),
        ("format.superscript", json!({})),
        ("insert.link", json!({"url": "https://a.example/"})),
    ] {
        let avuto = tolto(&odt, id, params);
        if avuto != "salvato" {
            diversi.push(format!("{id}, salvato e poi tolto: {avuto}"));
        }
    }
    for (id, atteso) in poi {
        let mut comandi = numerato.to_vec();
        comandi.push((id, json!({})));
        let avuto = esito(&odt, Cursore, &comandi);
        println!("elenco numerato, poi {id}: {avuto}");
        if avuto != atteso {
            diversi.push(format!("elenco numerato, {id}: {avuto}, atteso {atteso}"));
        }
    }
    for (dove, id, params, atteso) in tabella {
        let avuto = esito(&odt, dove, &[(id, params.clone())]);
        println!("{id} {params}: {avuto}");
        if avuto != atteso {
            diversi.push(format!("{id} {params}: {avuto}, atteso {atteso}"));
        }
    }
    assert!(diversi.is_empty(), "{}", diversi.join("\n"));
}
