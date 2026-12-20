//! Le due fixture che legano la proiezione della shell a quella del codec, nei
//! due versi.
//!
//! - `rich-projection.json` è la proiezione che il codec dà di un `.docx` con
//!   un po' di tutto: la shell la legge, la riscrive identica senza modifiche
//!   e ci lavora sopra (`apps/client/src/editors/rich/*.test.ts`). La scrive
//!   questo file con `UPDATE_MIRROR=1`.
//! - `rich-edited.json` è la stessa proiezione dopo le modifiche che il test
//!   della shell fa con i suoi comandi. La scrive la shell come snapshot
//!   (`npx vitest run src/editors/rich/fixture.test.ts -u`), e qui si salva sui byte
//!   di partenza: ciò che la superficie scrive, il codec lo accetta e lo
//!   rilegge com'era voluto.
//!
//! - `rich-closed.json` è la proiezione di un `.docx` con un paragrafo e una
//!   tabella che il codec perderebbe, quindi chiusi: la shell la riscrive
//!   identica, segni compresi. La scrive questo file con `UPDATE_MIRROR=1`.
//!
//! Rigenerare la prima rende stantia la seconda: il test della shell lo dice.

mod common;

use std::path::PathBuf;

use common::{bytes, sample, text};
use fub_format_rich::projection::{
    Align, AtomKind, Block, Inline, Layout, Line, Look, Mark, PageField, Piece, Projection, Role,
};
use fub_format_rich::{open, save, Codec, Saved};
use serde_json::{json, Value};
use wordcraft_doc::{
    para_block, CharProps, Comment, Document, InlineObject, Paragraph, PartKind, Revision,
    RevisionKind, SectionProps,
};

fn fixture(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/__fixtures__")
        .join(name)
}

/// L'esempio comune, con ciò che serve in più alla superficie: un salto
/// pagina in un paragrafo, la fine di una sezione, un paragrafo con
/// revisioni tracciate, uno con un commento, un ultimo paragrafo e
/// l'intestazione con il numero di pagina.
fn document() -> Document {
    let mut d = sample();
    // L'intestazione dell'ultima sezione, con il numero di pagina.
    let mut header = text("Lettera — pagina ", CharProps::default());
    let at = header.len();
    header
        .insert_object(
            at,
            InlineObject::Field {
                instr: "PAGE".into(),
                result: "1".into(),
                locked: false,
                dirty: false,
                code: false,
                form: String::new(),
            },
            &CharProps::default(),
        )
        .unwrap();
    let header = d.add_part(PartKind::Header, vec![para_block(header)]);
    d.last_section.headers.default = Some(header);
    d.body.push(para_block(text(
        "Prima\u{c}dopo il salto",
        CharProps::default(),
    )));
    let mut end = text("Fine della prima sezione", CharProps::default());
    end.section = Some(Box::new(SectionProps::default()));
    d.body.push(para_block(end));
    d.revisions = vec![
        Revision::new(RevisionKind::Insert, "Ada", "2026-10-18T10:00:00Z"),
        Revision::new(RevisionKind::Delete, "Bea", "2026-10-18T11:00:00Z"),
    ];
    let mut tracked = Paragraph::new();
    tracked.mark.ins = Some(0);
    for (piece, ins, del) in [
        ("Revisione: ", None, None),
        ("nuova", Some(0), None),
        (" ", None, None),
        ("vecchia", None, Some(1)),
    ] {
        let props = CharProps {
            ins,
            del,
            ..Default::default()
        };
        let at = tracked.len();
        tracked.insert_text(at, piece, &props).unwrap();
    }
    d.body.push(para_block(tracked));
    // Un commento su «questo passo», con una risposta.
    for (id, author, said, parent) in [
        (1, "Redazione", "Da rivedere.", None),
        (2, "Ada", "Fatto.", Some(1)),
    ] {
        let part = d.add_part(
            PartKind::Comment,
            vec![para_block(text(said, CharProps::default()))],
        );
        d.comments.insert(
            id,
            Comment {
                author: author.into(),
                date: "2026-10-18T12:00:00Z".into(),
                parent,
                part,
                ..Default::default()
            },
        );
    }
    let mut commented = text("Commento: questo passo.", CharProps::default());
    let start = "Commento: ".len();
    commented
        .insert_object(
            start,
            InlineObject::CommentStart { id: 1 },
            &CharProps::default(),
        )
        .unwrap();
    let end = commented.len() - 1;
    commented
        .insert_object(
            end,
            InlineObject::CommentEnd { id: 1 },
            &CharProps::default(),
        )
        .unwrap();
    d.body.push(para_block(commented));
    d.body.push(para_block(text("Fine.", CharProps::default())));
    d
}

fn source_of(name: &str) -> String {
    let path = fixture(name);
    let raw = std::fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    let value: Value = serde_json::from_str(&raw).expect("fixture JSON");
    value["source"].as_str().expect("campo source").to_string()
}

#[test]
fn la_fixture_della_shell_è_la_proiezione_del_codec() {
    let opened = open(Codec::Docx, &bytes(&document())).unwrap();
    assert_eq!(opened.readonly, None, "l'esempio si deve poter modificare");
    let path = fixture("rich-projection.json");
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        let mut out =
            serde_json::to_string_pretty(&json!({ "source": opened.projection })).unwrap();
        out.push('\n');
        std::fs::write(&path, out).expect("scrive la fixture");
        return;
    }
    assert_eq!(
        source_of("rich-projection.json"),
        opened.projection,
        "la fixture della shell è stantia: rigenerala con \
         `UPDATE_MIRROR=1 cargo test -p fub-format-rich --test ts_projection`, \
         poi rigenera `rich-edited.json` dalla shell"
    );
}

/// Un `.docx` scritto a mano: un paragrafo e una tabella con il suggerimento
/// dei caratteri dell'Asia orientale (`w:hint`, storytold/wordcraft#3541), che il codec non tiene, fra
/// due paragrafi che tiene.
fn closed_docx() -> Vec<u8> {
    use std::io::Write;
    let lost = r#"<w:r><w:rPr><w:rFonts w:hint="eastAsia"/></w:rPr><w:t>chiuso</w:t></w:r>"#;
    let body = format!(
        "<w:p><w:r><w:t>Aperto</w:t></w:r></w:p>\
         <w:p>{lost}</w:p>\
         <w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w=\"2000\"/></w:tblGrid>\
         <w:tr><w:tc><w:p>{lost}</w:p></w:tc></w:tr></w:tbl>\
         <w:p><w:r><w:t>Ancora aperto</w:t></w:r></w:p><w:sectPr/>"
    );
    let entries = [
        (
            "[Content_Types].xml",
            r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#.to_string(),
        ),
        (
            "_rels/.rels",
            r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#.to_string(),
        ),
        (
            "word/document.xml",
            format!(
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>"#
            ),
        ),
    ];
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, xml) in entries {
        zip.start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(xml.as_bytes()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

#[test]
fn la_fixture_dei_blocchi_chiusi_è_la_proiezione_del_codec() {
    let opened = open(Codec::Docx, &closed_docx()).unwrap();
    assert_eq!(
        opened.readonly, None,
        "i blocchi chiusi non chiudono il file"
    );
    let p = Projection::from_json(&opened.projection).unwrap();
    let locked: Vec<bool> = p
        .blocks
        .iter()
        .map(|block| match block {
            Block::Para(para) => para.locked,
            Block::Table(table) => table.locked,
        })
        .collect();
    assert_eq!(locked, [false, true, true, false]);
    assert!(p.body_only);
    let path = fixture("rich-closed.json");
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        let mut out =
            serde_json::to_string_pretty(&json!({ "source": opened.projection })).unwrap();
        out.push('\n');
        std::fs::write(&path, out).expect("scrive la fixture");
        return;
    }
    assert_eq!(
        source_of("rich-closed.json"),
        opened.projection,
        "la fixture dei blocchi chiusi è stantia: rigenerala con \
         `UPDATE_MIRROR=1 cargo test -p fub-format-rich --test ts_projection`"
    );
}

/// `Senza perdite.docx` del corpus: titoli, una nota, un elenco, una tabella
/// con celle unite, due sezioni. Il file su cui il tester ha visto IMP-150.
fn senza_perdite() -> Vec<u8> {
    let path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/corpus/docx/senza-perdite.docx");
    std::fs::read(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}

/// Salva una dopo l'altra le proiezioni `saves` sui byte che ogni salvataggio
/// lascia, come fa l'app, e rilegge l'ultimo file.
fn save_chain(start: &[u8], saves: &[String]) -> String {
    let mut current = start.to_vec();
    for (i, json) in saves.iter().enumerate() {
        match save(Codec::Docx, &current, json)
            .unwrap_or_else(|error| panic!("salvataggio {i}: {error:?}"))
        {
            Saved::Bytes(out) => current = out,
            Saved::Unchanged => {}
        }
    }
    open(Codec::Docx, &current).unwrap().projection
}

#[test]
fn la_fixture_di_senza_perdite_è_la_proiezione_del_codec() {
    let opened = open(Codec::Docx, &senza_perdite()).unwrap();
    assert_eq!(opened.readonly, None, "il file si deve poter modificare");
    let path = fixture("rich-senza-perdite.json");
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        let mut out =
            serde_json::to_string_pretty(&json!({ "source": opened.projection })).unwrap();
        out.push('\n');
        std::fs::write(&path, out).expect("scrive la fixture");
        return;
    }
    assert_eq!(
        source_of("rich-senza-perdite.json"),
        opened.projection,
        "la fixture di Senza perdite è stantia: rigenerala con \
         `UPDATE_MIRROR=1 cargo test -p fub-format-rich --test ts_projection`"
    );
}

/// IMP-150, sul file: dopo «tutto sostituito da XYZ» salvato, la proiezione
/// di partenza salvata sopra riporta il contenuto di prima (gli stessi
/// paragrafi, celle unite comprese, la nota, le sezioni).
#[test]
fn salvare_xyz_e_poi_l_originale_torna_al_contenuto_di_partenza() {
    let start = senza_perdite();
    let base = open(Codec::Docx, &start).unwrap().projection;
    let mut xyz: Value = serde_json::from_str(&base).unwrap();
    xyz["blocks"] =
        json!([{ "t": "para", "role": { "kind": "body" }, "c": [{ "t": "text", "x": "XYZ" }] }]);
    let xyz = xyz.to_string();
    let reopened = save_chain(&start, &[xyz, base.clone()]);
    assert_eq!(reopened, base);
}

/// IMP-150, la raffica: le proiezioni che la shell ha salvato per strada e
/// quella dopo l'annulla di tutto (`rich-annulla.json`, snapshot di
/// `apps/client/src/editors/rich/undo.test.ts`), salvate in fila sul file,
/// lo riportano al contenuto di partenza.
#[test]
fn la_raffica_annullata_salva_il_file_di_partenza() {
    let path = fixture("rich-annulla.json");
    let raw = std::fs::read_to_string(&path).unwrap();
    let value: Value = serde_json::from_str(&raw).unwrap();
    let start = senza_perdite();
    let base = open(Codec::Docx, &start).unwrap().projection;
    assert_eq!(
        value["base"].as_str(),
        Some(base.as_str()),
        "rich-annulla.json è stantia: rigenerala con \
         `npx vitest run src/editors/rich/undo.test.ts -u`"
    );
    let saves: Vec<String> = value["saves"]
        .as_array()
        .expect("campo saves")
        .iter()
        .map(|s| s.as_str().unwrap().to_string())
        .collect();
    assert!(saves.len() > 2, "la raffica salva più volte per strada");
    assert_ne!(saves[0], base, "la raffica cambia il documento");
    assert_eq!(
        saves.last(),
        Some(&base),
        "l'annulla di tutto torna alla proiezione di partenza"
    );
    assert_eq!(save_chain(&start, &saves), base);
}

/// Chi scrive alla fine del paragrafo che chiude una sezione, va a capo e
/// continua: ogni salvataggio parte dai byte di quello prima, che ha già
/// scritto per esteso le proprietà della sezione, e la sezione passa al
/// paragrafo nuovo senza perderle.
#[test]
fn un_invio_alla_fine_di_una_sezione_si_salva_e_il_testo_dopo_resta() {
    let start = senza_perdite();
    let base: Value = serde_json::from_str(&open(Codec::Docx, &start).unwrap().projection).unwrap();
    let blocks = base["blocks"].as_array().unwrap();
    let at = blocks
        .iter()
        .position(|block| block.get("sect").is_some())
        .expect("senza-perdite.docx ha una sezione a metà");
    let typed = |text: &str| {
        let mut block = blocks[at].clone();
        block["c"][0]["x"] = json!(text);
        block
    };
    // Il paragrafo di prima, senza la sezione, e quello nuovo che la chiude.
    let split = |after: &str| {
        let mut first = typed("Fine. Ab");
        let mut second = typed(after);
        for key in ["sect", "page", "header"] {
            first.as_object_mut().unwrap().remove(key);
        }
        if after.is_empty() {
            second.as_object_mut().unwrap().remove("c");
        }
        vec![first, second]
    };
    let states: Vec<String> = [
        vec![typed("Fine. A")],
        vec![typed("Fine. Ab")],
        split(""),
        split("N"),
        split("Nuova"),
    ]
    .into_iter()
    .map(|new| {
        let mut state = base.clone();
        state["blocks"].as_array_mut().unwrap().splice(at..=at, new);
        state.to_string()
    })
    .collect();
    let saved: Value = serde_json::from_str(&save_chain(&start, &states)).unwrap();
    let after = saved["blocks"].as_array().unwrap();
    assert_eq!(after.len(), blocks.len() + 1);
    assert_eq!(after[at]["c"][0]["x"], "Fine. Ab");
    assert!(after[at].get("sect").is_none());
    assert_eq!(after[at + 1]["c"][0]["x"], "Nuova");
    assert_eq!(after[at + 1]["page"], blocks[at]["page"]);
    assert!(after[at + 1].get("sect").is_some());
}

/// #492: un surrogato rimasto solo nel documento della shell
/// (`rich-surrogato.json`, snapshot di
/// `apps/client/src/editors/rich/surrogates.test.ts`) arriva come U+FFFD, e
/// il salvataggio del `.docx` riesce senza perdere il testo intorno.
#[test]
fn un_surrogato_solo_non_fa_fallire_il_salvataggio() {
    let path = fixture("rich-surrogato.json");
    let raw = std::fs::read_to_string(&path).unwrap();
    let value: Value = serde_json::from_str(&raw).unwrap();
    let start = senza_perdite();
    let base = open(Codec::Docx, &start).unwrap().projection;
    assert_eq!(
        value["base"].as_str(),
        Some(base.as_str()),
        "rich-surrogato.json è stantia: rigenerala con \
         `npx vitest run src/editors/rich/surrogates.test.ts -u`"
    );
    let source = value["source"].as_str().expect("campo source").to_string();
    let reopened = save_chain(&start, &[source]);
    let projection = Projection::from_json(&reopened).unwrap();
    let Block::Para(first) = &projection.blocks[0] else {
        panic!("il primo blocco è un paragrafo");
    };
    let text: String = first
        .c
        .iter()
        .filter_map(|inline| match inline {
            Inline::Text { x, .. } => Some(x.as_str()),
            _ => None,
        })
        .collect();
    assert!(
        text.starts_with("a\u{fffd}b"),
        "il testo scritto resta, il surrogato solo è U+FFFD: {text:?}"
    );
    let Block::Para(was) = &Projection::from_json(&base).unwrap().blocks[0] else {
        panic!("il primo blocco è un paragrafo");
    };
    let before: String = was
        .c
        .iter()
        .filter_map(|inline| match inline {
            Inline::Text { x, .. } => Some(x.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(
        text,
        format!("a\u{fffd}b{before}"),
        "nessun altro testo cambia"
    );
}

fn plain(blocks: &[Block], index: usize) -> (Role, String, Vec<(String, Vec<Mark>)>) {
    let Block::Para(para) = &blocks[index] else {
        panic!("il blocco {index} è una tabella");
    };
    let mut all = String::new();
    let mut runs = Vec::new();
    for inline in &para.c {
        if let Inline::Text { x, m, .. } = inline {
            all.push_str(x);
            runs.push((x.clone(), m.clone()));
        }
    }
    (para.role, all, runs)
}

#[test]
fn ciò_che_la_superficie_scrive_il_codec_lo_salva() {
    let original = bytes(&document());
    let edited = source_of("rich-edited.json");
    let out =
        match save(Codec::Docx, &original, &edited).expect("la proiezione della shell si salva") {
            Saved::Bytes(out) => out,
            Saved::Unchanged => panic!("le modifiche della shell non hanno scritto niente"),
        };
    let reopened = open(Codec::Docx, &out).unwrap();
    assert_eq!(
        reopened.readonly, None,
        "il documento salvato resta modificabile"
    );
    let p = Projection::from_json(&reopened.projection).unwrap();

    // La parola scritta in fondo al secondo paragrafo.
    let (_, prose, _) = plain(&p.blocks, 1);
    assert!(prose.ends_with("link. Scritto dalla shell."), "{prose}");
    // L'aspetto messo su «dalla shell».
    let Block::Para(para) = &p.blocks[1] else {
        unreachable!()
    };
    let styled = para
        .c
        .iter()
        .find_map(|i| match i {
            Inline::Text { x, m, f, .. } if x == "dalla shell" => Some((m.clone(), f.clone())),
            _ => None,
        })
        .expect("il tratto con l'aspetto della shell");
    assert_eq!(
        styled,
        (
            vec![Mark::H, Mark::SmallCaps],
            Look {
                font: Some("Courier New".into()),
                size: Some(18.0),
                color: Some("#c00000".into()),
                hl: Some("#00ffff".into()),
            }
        )
    );
    // Il grassetto messo su «Figura».
    let figure = p
        .blocks
        .iter()
        .position(|b| matches!(b, Block::Para(para) if para.c.iter().any(|i| matches!(i, Inline::Text { x, .. } if x.contains("Figura")))))
        .expect("il paragrafo della figura");
    let (_, _, runs) = plain(&p.blocks, figure);
    assert!(
        runs.iter()
            .any(|(x, m)| x == "Figura" && m.contains(&Mark::B)),
        "{runs:?}"
    );
    // Oggetti e nota restano dove erano.
    let Block::Para(para) = &p.blocks[figure] else {
        unreachable!()
    };
    let atoms: Vec<_> = para
        .c
        .iter()
        .filter_map(|i| match i {
            Inline::Atom { kind, .. } => Some(*kind),
            _ => None,
        })
        .collect();
    assert_eq!(atoms.len(), 2, "immagine e nota: {atoms:?}");
    // La riga aggiunta alla tabella.
    let table = p
        .blocks
        .iter()
        .find_map(|b| match b {
            Block::Table(table) => Some(table),
            _ => None,
        })
        .expect("la tabella");
    assert_eq!(table.rows.len(), 3);
    // E la colonna aggiunta: tre celle in ogni riga, con le proprietà.
    assert!(table
        .rows
        .iter()
        .all(|row| row.cells.len() == 3 && row.cells.iter().all(|c| c.k.is_some())));
    // La tabella nuova, dopo il paragrafo del salto: ora ha le sue proprietà.
    let fresh = p
        .blocks
        .iter()
        .filter_map(|b| match b {
            Block::Table(table) => Some(table),
            _ => None,
        })
        .nth(1)
        .expect("la tabella nuova");
    assert_eq!(fresh.rows.len(), 2);
    // La prima cella copre due colonne: due celle nella prima riga, tre
    // nell'altra.
    let shape: Vec<Vec<Option<u32>>> = fresh
        .rows
        .iter()
        .map(|row| row.cells.iter().map(|c| c.span).collect())
        .collect();
    assert_eq!(shape, [vec![Some(2), None], vec![None, None, None]]);
    assert!(fresh.k.is_some() && fresh.rows[1].cells[2].k.is_some());
    let Block::Para(first) = &fresh.rows[0].cells[0].blocks[0] else {
        panic!("la prima cella")
    };
    assert!(matches!(&first.c[..], [Inline::Text { x, .. }] if x == "nuova"));
    // La prosa torna alla prima riga dello stile e tiene lo spazio dopo.
    assert_eq!(
        para_of(&p, "Una prosa").p,
        Layout {
            after: Some(14.0),
            ..Layout::default()
        }
    );
    // I link: uno cambiato, uno nuovo che prende lo stile dei collegamenti.
    let href = |text: &str| {
        para_of(&p, text).c.iter().find_map(|i| match i {
            Inline::Text { x, href, .. } if x == text => href.clone(),
            _ => None,
        })
    };
    assert_eq!(href("link").as_deref(), Some("https://fub.app/nuovo"));
    assert_eq!(href("Prima").as_deref(), Some("https://fub.app/prima"));
    // Le revisioni della shell: l'inserimento accettato resta testo,
    // l'eliminazione accettata se ne va; il segno di fine inserito resta.
    let tracked = para_of(&p, "Revisione");
    assert_eq!(tracked.ins.as_ref().map(|rev| rev.by.as_str()), Some("Ada"));
    assert!(matches!(
        &tracked.c[..],
        [Inline::Text { x, ins: None, del: None, .. }] if x == "Revisione: nuova "
    ));
    // I commenti della shell: una risposta e il filo risolto, un commento
    // nuovo su «Fine»; riletti, sono commenti come gli altri.
    let comments: Vec<_> = p
        .comments
        .iter()
        .map(|c| {
            (
                c.id,
                c.by.as_str(),
                c.parent,
                c.done,
                c.text.as_str(),
                c.k.is_some(),
            )
        })
        .collect();
    assert_eq!(
        comments,
        [
            (1, "Redazione", None, true, "Da rivedere.", true),
            (2, "Ada", Some(1), true, "Fatto.", true),
            (3, "Bea", Some(1), true, "Risposta\ndella shell.", true),
            (4, "Bea", None, false, "Un commento nuovo.", true),
        ]
    );
    let anchors = |para: &fub_format_rich::projection::Para| -> Vec<(u32, bool)> {
        para.c
            .iter()
            .filter_map(|i| match i {
                Inline::Atom { comment, .. } => comment.map(|a| (a.id, a.end)),
                _ => None,
            })
            .collect()
    };
    assert_eq!(
        anchors(para_of(&p, "questo passo")),
        [(1, false), (3, false), (1, true), (3, true)]
    );
    let Some(Block::Para(last)) = p.blocks.last() else {
        panic!("l'ultimo blocco non è un paragrafo");
    };
    assert_eq!(anchors(last), [(4, false), (4, true)]);
    // Il paragrafo del salto ha lo stile Sottotitolo.
    assert_eq!(para_of(&p, "dopo il salto").s.as_deref(), Some("Subtitle"));
    // In fondo al paragrafo del salto: l'immagine e le due note della shell,
    // ora tenute come ogni altro oggetto.
    let shell: Vec<(AtomKind, bool)> = para_of(&p, "dopo il salto")
        .c
        .iter()
        .filter_map(|i| match i {
            Inline::Atom { kind, k, .. } => Some((*kind, k.is_some())),
            _ => None,
        })
        .collect();
    assert_eq!(
        shell,
        [
            (AtomKind::Image, true),
            (AtomKind::Note, true),
            (AtomKind::Note, true)
        ]
    );
    let document = wordcraft_docx::read(&out).unwrap();
    let story = |kind: PartKind| {
        document
            .parts
            .values()
            .filter(|part| part.kind == kind)
            .map(|part| part.blocks[0].as_para().unwrap().plain_text())
            .collect::<Vec<_>>()
    };
    assert!(story(PartKind::Footnote)
        .iter()
        .any(|t| t.ends_with(" Una nota della shell.")));
    assert!(story(PartKind::Endnote)
        .iter()
        .any(|t| t.ends_with(" In chiusura.")));
    assert!(document
        .media
        .values()
        .any(|bytes| bytes.as_slice() == common::PNG));
    // Il sommario: il suo titolo finisce con il campo da rifare, e le voci
    // hanno gli stili di Word.
    let styled = |style: &str| {
        document
            .body
            .iter()
            .filter_map(|block| block.as_para())
            .filter(|para| para.props.style.as_deref() == Some(style))
            .collect::<Vec<_>>()
    };
    let [head] = styled("TOCHeading")[..] else {
        panic!("il sommario non c'è");
    };
    assert!(matches!(
        head.objects.last(),
        Some(InlineObject::Field { instr, dirty: true, .. }) if instr.starts_with("TOC \\o \"1-3\"")
    ));
    assert_eq!(styled("TOC1").len(), 1);
    assert!(!styled("TOC2").is_empty());
    // Il paragrafo della sezione: centrato, rientrato, interlinea e spazio.
    let section = para_of(&p, "Fine della prima sezione");
    assert_eq!(section.align, Some(Align::Center));
    assert_eq!(
        section.p,
        Layout {
            left: Some(36.0),
            before: Some(6.0),
            line: Some(Line::Multiple(1.5)),
            ..Layout::default()
        }
    );
    // Registrando, Bea ha scritto in fondo alla sezione: un suo inserimento.
    assert!(p.track, "il documento registra le modifiche");
    assert!(section.c.iter().any(|inline| matches!(
        inline,
        Inline::Text { x, ins: Some(rev), .. } if x == " rivista" && rev.by == "Bea"
    )));
    // La prima sezione è girata, con due colonne; l'ultima ha i margini stretti.
    let page = section
        .page
        .as_deref()
        .expect("la pagina della prima sezione");
    assert!(page.w > page.h, "{page:?}");
    assert_eq!(page.cols, 2);
    let last = p.page.expect("la pagina dell'ultima sezione");
    assert_eq!(
        (last.top, last.bottom, last.left, last.right),
        (36.0, 36.0, 36.0, 36.0)
    );
    // L'intestazione dell'ultima sezione ha il testo nuovo e i suoi numeri; la
    // prima sezione ha un piè di pagina di due righe.
    let page = Piece::Field {
        field: PageField::Page,
    };
    assert_eq!(
        p.header.as_ref().map(|header| &header.lines[..]),
        Some(
            &[vec![
                Piece::Text("Lettera, pagina ".into()),
                page.clone(),
                Piece::Text(" di ".into()),
                Piece::Field {
                    field: PageField::Pages
                },
            ]][..]
        )
    );
    assert_eq!(
        section.footer.as_ref().map(|footer| &footer.lines[..]),
        Some(&[vec![Piece::Text("Prima sezione".into())], vec![page]][..])
    );
    // L'ultimo paragrafo è un titolo di secondo livello, e la sezione resta.
    let (role, last, _) = plain(&p.blocks, p.blocks.len() - 1);
    assert_eq!((role, last.as_str()), (Role::Heading { level: 2 }, "Fine."));
    assert!(p
        .blocks
        .iter()
        .any(|b| matches!(b, Block::Para(para) if para.sect.is_some())));
}

/// Il paragrafo del documento che contiene `text`.
fn para_of<'a>(p: &'a Projection, text: &str) -> &'a fub_format_rich::projection::Para {
    p.blocks
        .iter()
        .find_map(|b| match b {
            Block::Para(para)
                if para
                    .c
                    .iter()
                    .any(|i| matches!(i, Inline::Text { x, .. } if x.contains(text))) =>
            {
                Some(para)
            }
            _ => None,
        })
        .unwrap_or_else(|| panic!("il paragrafo con «{text}»"))
}

/// Ogni motivo di sola lettura, una volta: il `match` senza ramo di riserva
/// non compila finché un motivo nuovo non entra anche qui.
fn every_read_only_reason() -> Vec<fub_format_rich::ReadOnly> {
    use fub_format_rich::ReadOnly;
    let all = [
        ReadOnly::Revisions,
        ReadOnly::TrackChanges,
        ReadOnly::Protected,
        ReadOnly::Projection,
        ReadOnly::Codec,
        ReadOnly::Import,
    ];
    for reason in all {
        match reason {
            ReadOnly::Revisions
            | ReadOnly::TrackChanges
            | ReadOnly::Protected
            | ReadOnly::Projection
            | ReadOnly::Codec
            | ReadOnly::Import => {}
        }
    }
    all.to_vec()
}

#[test]
fn la_shell_conosce_ogni_motivo_di_sola_lettura() {
    // `READ_ONLY_REASONS` in `projection.ts` è la lista con cui la shell
    // accetta il campo: un motivo che manca lì rende illeggibile la proiezione.
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/editors/rich/projection.ts");
    let source = std::fs::read_to_string(&path).unwrap();
    let start = source
        .find("export const READ_ONLY_REASONS")
        .expect("READ_ONLY_REASONS in projection.ts");
    let list = &source[start..start + source[start..].find("];").unwrap()];
    let listed: Vec<&str> = list.split('"').skip(1).step_by(2).collect();
    let wanted: Vec<String> = every_read_only_reason()
        .into_iter()
        .map(|reason| {
            serde_json::to_value(reason)
                .unwrap()
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect();
    assert_eq!(listed, wanted, "{}", path.display());
}

#[test]
fn la_shell_conosce_ogni_voce_di_che_cosa_manca() {
    use fub_format_rich::projection::MissingWhat;
    // Il `match` senza ramo di riserva non compila finché una voce nuova non
    // entra anche qui; `MISSING_WHATS` in `projection.ts` è la lista con cui
    // la shell accetta il campo.
    let all = [
        MissingWhat::Format,
        MissingWhat::Header,
        MissingWhat::Footer,
        MissingWhat::Note,
        MissingWhat::Comment,
        MissingWhat::TextBox,
        MissingWhat::Changed,
        MissingWhat::Outside,
    ];
    for what in all {
        match what {
            MissingWhat::Format
            | MissingWhat::Header
            | MissingWhat::Footer
            | MissingWhat::Note
            | MissingWhat::Comment
            | MissingWhat::TextBox
            | MissingWhat::Changed
            | MissingWhat::Outside => {}
        }
    }
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/editors/rich/projection.ts");
    let source = std::fs::read_to_string(&path).unwrap();
    let start = source
        .find("export const MISSING_WHATS")
        .expect("MISSING_WHATS in projection.ts");
    let list = &source[start..start + source[start..].find("];").unwrap()];
    let listed: Vec<&str> = list.split('"').skip(1).step_by(2).collect();
    let wanted: Vec<String> = all
        .iter()
        .map(|what| {
            serde_json::to_value(what)
                .unwrap()
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect();
    assert_eq!(listed, wanted, "{}", path.display());
}
