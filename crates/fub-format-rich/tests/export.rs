//! Esportare una copia: le sei destinazioni scrivono con gli esportatori di
//! WordCraft, il documento resta com'è e il rapporto dice ciò che la copia non
//! porta, misurato rileggendola.

use crate::common;

use common::{sample, text};
use fub_abi::traits::CommandProvider;
use fub_abi::transfer::{
    ExportProvider, ExportReport, ExportRequest, ExportSelection, MemorySink, NoteLevel,
    TransferNote,
};
use fub_abi::{DocId, DocumentFormat, FormatProvider, InvokeMode, PluginError};
use fub_format_rich::export::{Inventory, Item, RichCommands, RichExport, Target};
use fub_format_rich::{Codec, RichProvider};
use fub_sdk::testing::MemoryHost;
use wordcraft_doc::para::NoteKind;
use wordcraft_doc::{para_block, CharProps, Comment, Document, InlineObject, PartKind};

fn docx(document: &Document) -> Vec<u8> {
    common::bytes(document)
}

/// Un banco con i formati di videoscrittura nel registro, come li monta
/// l'host: il provider riconosce un documento dal suo formato.
fn bench() -> MemoryHost {
    let mut host = MemoryHost::new();
    for codec in Codec::ALL {
        let provider = RichProvider::new(codec);
        let descriptor = provider.descriptor();
        for ext in &descriptor.extensions {
            host = host.with_format(
                ext,
                DocumentFormat {
                    descriptor: descriptor.clone(),
                    capabilities: provider.capabilities(),
                },
            );
        }
    }
    host
}

fn export(host: &MemoryHost, target: Target, docs: &[&str]) -> Result<ExportReport, PluginError> {
    export_with(host, target, docs, serde_json::Value::Null)
}

fn export_with(
    host: &MemoryHost,
    target: Target,
    docs: &[&str],
    options: serde_json::Value,
) -> Result<ExportReport, PluginError> {
    let request = ExportRequest::new(
        target.id(),
        ExportSelection::Documents(docs.iter().map(|doc| DocId::new(*doc)).collect()),
    )
    .with_options(options);
    RichExport.export(&request, host, &mut MemorySink::default())
}

fn warnings(report: &ExportReport) -> Vec<&TransferNote> {
    report
        .log
        .iter()
        .filter(|note| note.level == NoteLevel::Warning)
        .collect()
}

/// Le voci che mancano nella copia, una per riga.
fn lost(report: &ExportReport) -> String {
    warnings(report)
        .iter()
        .filter(|note| {
            let key = note.text.as_ref().map(|text| text.key.as_str());
            key.is_some_and(|key| key.starts_with("rich.export.missing."))
        })
        .map(|note| note.message.clone())
        .collect::<Vec<_>>()
        .join("\n")
}

fn commented() -> Document {
    let mut document = sample();
    let part = document.add_part(
        PartKind::Comment,
        vec![para_block(text("Da rivedere.", CharProps::default()))],
    );
    document.comments.insert(
        1,
        Comment {
            author: "Redazione".into(),
            part,
            ..Default::default()
        },
    );
    let wordcraft_doc::Block::Para(para) = std::sync::Arc::make_mut(&mut document.body[1]) else {
        panic!("not a paragraph");
    };
    para.insert_object(
        0,
        InlineObject::CommentStart { id: 1 },
        &CharProps::default(),
    )
    .unwrap();
    let end = para.len();
    para.insert_object(
        end,
        InlineObject::CommentEnd { id: 1 },
        &CharProps::default(),
    )
    .unwrap();
    document
}

#[test]
fn every_target_is_a_single_file_with_its_extension() {
    let targets = RichExport.targets();
    let ids: Vec<&str> = targets.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "rich.copy.html",
            "rich.copy.txt",
            "rich.copy.latex",
            "rich.copy.rtf",
            "rich.copy.odt",
            "rich.copy.wordxml"
        ]
    );
    let extensions: Vec<_> = targets
        .iter()
        .map(|t| t.extension.as_deref().unwrap())
        .collect();
    assert_eq!(extensions, ["html", "txt", "tex", "rtf", "odt", "xml"]);
}

#[test]
fn a_copy_reads_back_in_its_format_and_the_source_is_unchanged() {
    let source = docx(&sample());
    let host = bench().with_binary_document("Documenti/Lettera.docx", &source);
    for target in Target::ALL {
        let report = export(&host, target, &["Documenti/Lettera.docx"]).unwrap();
        assert_eq!(report.artifacts.len(), 1, "{target:?}");
        let artifact = &report.artifacts[0];
        assert_eq!(
            artifact.path,
            format!("Documenti/Lettera.{}", target.extension())
        );
        let bytes = artifact.as_bytes().unwrap();
        let copy = match target {
            Target::WordXml => wordcraft_docx::read_xml(bytes).unwrap(),
            target => wordcraft_formats::import(target.extension(), bytes)
                .unwrap()
                .unwrap(),
        };
        let words: String = copy
            .body
            .iter()
            .filter_map(|block| match &**block {
                wordcraft_doc::Block::Para(para) => Some(para.plain_text()),
                wordcraft_doc::Block::Table(_) => None,
            })
            .collect::<Vec<_>>()
            .join("\n");
        assert!(words.contains("Il titolo"), "{target:?}: {words}");
        assert!(words.contains("Una prosa forte"), "{target:?}: {words}");
        // Un documento Word si legge per intero: nessun avviso sull'importatore.
        assert!(
            !report
                .log
                .iter()
                .any(|note| note.message.contains("only part of this format")),
            "{target:?}"
        );
    }
    // Esportare legge soltanto: i byte del documento sono quelli di prima.
    assert_eq!(
        fub_abi::traits::VaultRead::read_document_bytes(
            &host,
            &DocId::new("Documenti/Lettera.docx")
        )
        .unwrap(),
        source
    );
    assert_eq!(host.writes_on("Documenti/Lettera.docx"), (0, 0));
}

#[test]
fn plain_text_says_what_it_does_not_carry() {
    let host = bench().with_binary_document("Lettera.docx", &docx(&sample()));
    let report = export(&host, Target::Txt, &["Lettera.docx"]).unwrap();
    let lost = lost(&report);
    for item in [
        "headings that are no longer headings in the TXT copy: 1 of 1",
        "list items that are no longer in a list in the TXT copy: 2 of 2",
        "tables that are no longer tables in the TXT copy: 1 of 1",
        "links that are no longer links in the TXT copy: 1 of 1",
        "images missing from the TXT copy: 1 of 1",
        "characters that lose bold",
    ] {
        assert!(lost.contains(item), "{item} not in: {lost}");
    }
    // Le parole ci sono tutte.
    assert!(!lost.contains("words"), "{lost}");
    assert!(report
        .log
        .iter()
        .all(|note| note.entry.as_deref() == Some("Lettera.docx")));
}

fn copy_text(report: &ExportReport) -> String {
    String::from_utf8(report.artifacts[0].as_bytes().unwrap().to_vec()).unwrap()
}

/// Due note a piè di pagina (la prima con il segno che Word mette nella nota,
/// la seconda richiamata da una tabella) e una di chiusura.
fn with_notes() -> Document {
    let mut document = sample();
    document.parts.clear();
    document.body = vec![
        para_block(text("Prima frase", CharProps::default())),
        para_block(text("Seconda frase", CharProps::default())),
    ];
    let refer = |paragraph: &mut wordcraft_doc::Paragraph, kind, id| {
        let end = paragraph.len();
        paragraph
            .insert_object(
                end,
                InlineObject::NoteRef {
                    kind,
                    id,
                    custom: String::new(),
                },
                &CharProps::default(),
            )
            .unwrap();
    };
    let first = document.add_part(PartKind::Footnote, Vec::new());
    let mut own = wordcraft_doc::Paragraph::new();
    refer(&mut own, NoteKind::Footnote, first);
    let end = own.len();
    own.insert_text(end, " Nota del corpo.", &CharProps::default())
        .unwrap();
    document.parts.get_mut(&first).unwrap().blocks = vec![
        para_block(own),
        para_block(text("Secondo capoverso.", CharProps::default())),
    ];
    let cell = document.add_part(
        PartKind::Footnote,
        vec![para_block(text("Nota della cella.", CharProps::default()))],
    );
    let last = document.add_part(
        PartKind::Endnote,
        vec![para_block(text("Nota di chiusura.", CharProps::default()))],
    );
    for (block, kind, id) in [(0, NoteKind::Footnote, first), (1, NoteKind::Endnote, last)] {
        let wordcraft_doc::Block::Para(para) = std::sync::Arc::make_mut(&mut document.body[block])
        else {
            panic!("not a paragraph");
        };
        refer(para, kind, id);
    }
    let mut table = wordcraft_doc::Table::new(1, 1, 200.0);
    let mut inside = text("Cella", CharProps::default());
    refer(&mut inside, NoteKind::Footnote, cell);
    table.rows[0].cells[0].blocks = vec![para_block(inside)];
    document
        .body
        .insert(1, std::sync::Arc::new(wordcraft_doc::Block::Table(table)));
    document
}

#[test]
fn notes_are_printed_at_the_end_where_the_format_has_none() {
    let host = bench().with_binary_document("Lettera.docx", &docx(&with_notes()));
    for (target, expected) in [
        (
            Target::Html,
            &[
                "Prima frase<sup>1</sup>",
                "Cella<sup>2</sup>",
                "Seconda frase<sup>i</sup>",
                "<sup>1</sup> Nota del corpo.",
                "Secondo capoverso.",
                "<sup>2</sup> Nota della cella.",
                "<sup>i</sup> Nota di chiusura.",
            ][..],
        ),
        (
            Target::Txt,
            &[
                "Prima frase[1]",
                "Cella[2]",
                "Seconda frase[i]",
                "[1] Nota del corpo.",
                "Secondo capoverso.",
                "[2] Nota della cella.",
                "[i] Nota di chiusura.",
            ],
        ),
        (
            Target::Latex,
            &[
                "Prima frase\\textsuperscript{1}",
                "Seconda frase\\textsuperscript{i}",
                "\\textsuperscript{1} Nota del corpo.",
                "\\textsuperscript{2} Nota della cella.",
                "\\textsuperscript{i} Nota di chiusura.",
            ],
        ),
    ] {
        let report = export(&host, target, &["Lettera.docx"]).unwrap();
        let copy = copy_text(&report);
        if target == Target::Html {
            assert!(copy.contains("<title>Lettera</title>"), "{copy}");
        }
        let mut from = 0;
        for piece in expected {
            let at = copy[from..]
                .find(piece)
                .unwrap_or_else(|| panic!("{piece} not in order in: {copy}"));
            from += at + piece.len();
        }
        let lost = lost(&report);
        assert!(
            !lost.contains("notes") && !lost.contains("words"),
            "{target:?}: {lost}"
        );
        for said in ["2 footnotes at the end", "1 endnote at the end"] {
            assert!(
                report
                    .log
                    .iter()
                    .any(|note| note.level == NoteLevel::Info && note.message.starts_with(said)),
                "{said}: {:?}",
                report.log
            );
        }
    }
}

#[test]
fn a_note_whose_mark_is_deleted_stays_out_and_is_said() {
    let mut document = with_notes();
    document.revisions.push(wordcraft_doc::Revision {
        kind: wordcraft_doc::RevisionKind::Delete,
        author: "Ada".into(),
        ..Default::default()
    });
    let wordcraft_doc::Block::Para(para) = std::sync::Arc::make_mut(&mut document.body[0]) else {
        panic!("not a paragraph");
    };
    let end = para.len();
    para.format(end - '\u{FFFC}'.len_utf8(), end, &|props| {
        props.del = Some(0);
    })
    .unwrap();
    let host = bench().with_binary_document("Lettera.docx", &docx(&document));
    let report = export(&host, Target::Txt, &["Lettera.docx"]).unwrap();
    let copy = copy_text(&report);
    assert!(!copy.contains("Nota del corpo."), "{copy}");
    assert!(copy.contains("Cella[1]"), "{copy}");
    assert!(
        lost(&report).contains("footnotes missing from the TXT copy: 1 of 2"),
        "{:?}",
        report.log
    );
}

#[test]
fn a_heading_and_a_highlight_that_arrive_are_not_called_lost() {
    let mut document = sample();
    document.body.push(para_block(text(
        "Evidenziato",
        CharProps {
            highlight: Some(wordcraft_doc::props::Highlight::Yellow),
            ..Default::default()
        },
    )));
    let host = bench().with_binary_document("Lettera.docx", &docx(&document));
    for target in [Target::Html, Target::Rtf, Target::Odt] {
        let report = export(&host, target, &["Lettera.docx"]).unwrap();
        let lost = lost(&report);
        assert!(
            !lost.contains("highlighting") && !lost.contains("bold"),
            "{target:?}: {lost}"
        );
    }
    let latex = export(&host, Target::Latex, &["Lettera.docx"]).unwrap();
    assert!(!lost(&latex).contains("bold"), "{}", lost(&latex));
    // LaTeX l'evidenziatore lo perde davvero.
    assert!(lost(&latex).contains("highlighting"), "{}", lost(&latex));
}

#[test]
fn word_xml_carries_what_a_docx_carries() {
    let host = bench().with_binary_document("Lettera.docx", &docx(&commented()));
    let report = export(&host, Target::WordXml, &["Lettera.docx"]).unwrap();
    assert_eq!(warnings(&report), Vec::<&TransferNote>::new());
    assert!(report.log.is_empty(), "{:?}", report.log);
}

#[test]
fn comments_are_lost_or_printed_at_the_end() {
    let host = bench().with_binary_document("Lettera.docx", &docx(&commented()));
    let without = export(&host, Target::Html, &["Lettera.docx"]).unwrap();
    assert!(
        lost(&without).contains("comments missing from the HTML copy: 1 of 1"),
        "{}",
        lost(&without)
    );

    let with = export_with(
        &host,
        Target::Html,
        &["Lettera.docx"],
        serde_json::json!({"comments": true}),
    )
    .unwrap();
    assert!(!lost(&with).contains("comments"), "{}", lost(&with));
    assert!(with
        .log
        .iter()
        .any(|note| note.level == NoteLevel::Info
            && note.message.starts_with("1 comment at the end")));
    let html = String::from_utf8(with.artifacts[0].as_bytes().unwrap().to_vec()).unwrap();
    assert!(html.contains("Da rivedere."), "{html}");
}

#[test]
fn an_imported_document_says_it_starts_from_less() {
    let rtf = wordcraft_formats::rtf::export(&sample()).expect("RTF scritto");
    let host = bench().with_binary_document("Vecchio.rtf", rtf.as_bytes());
    let report = export(&host, Target::Html, &["Vecchio.rtf"]).unwrap();
    assert!(warnings(&report)
        .iter()
        .any(|note| note.message.contains("only part of this format")));
}

#[test]
fn a_copy_in_the_same_format_is_not_made() {
    let rtf = wordcraft_formats::rtf::export(&sample()).expect("RTF scritto");
    let host = bench()
        .with_binary_document("Vecchio.rtf", rtf.as_bytes())
        .with_binary_document("Lettera.docx", &docx(&sample()));
    assert!(matches!(
        export(&host, Target::Rtf, &["Vecchio.rtf"]),
        Err(PluginError::BadArgs(_))
    ));
    let report = export(&host, Target::Rtf, &["Lettera.docx", "Vecchio.rtf"]).unwrap();
    assert_eq!(report.artifacts.len(), 1);
    assert_eq!(report.artifacts[0].path, "Lettera.rtf");
    assert!(report
        .log
        .iter()
        .any(|note| note.entry.as_deref() == Some("Vecchio.rtf")
            && note.message.contains("already in the RTF format")));
}

#[test]
fn other_documents_stay_out_and_names_never_collide() {
    let bytes = docx(&sample());
    let odt = wordcraft_formats::odt::export(&sample()).unwrap();
    let host = bench()
        .with_binary_document("Lettera.docx", &bytes)
        .with_binary_document("Lettera.odt", &odt)
        .with_document("Appunti.md", "# Appunti\n");
    let request = ExportRequest::new(Target::Html.id(), ExportSelection::Folder(String::new()));
    let report = RichExport
        .export(&request, &host, &mut MemorySink::default())
        .unwrap();
    let paths: Vec<&str> = report.artifacts.iter().map(|a| a.path.as_str()).collect();
    assert_eq!(paths, ["Lettera.docx.html", "Lettera.odt.html"]);
    assert!(report
        .log
        .iter()
        .any(|note| note.entry.as_deref() == Some("Appunti.md") && note.level == NoteLevel::Info));
    // Soltanto documenti che non sono di videoscrittura: niente da esportare.
    let only = bench().with_document("Appunti.md", "# Appunti\n");
    assert!(matches!(
        RichExport.export(&request, &only, &mut MemorySink::default()),
        Err(PluginError::BadArgs(_))
    ));
}

#[test]
fn an_unreadable_document_is_a_note_not_a_failure_of_the_others() {
    let host = bench()
        .with_binary_document("Lettera.docx", &docx(&sample()))
        .with_binary_document("Rotto.docx", b"non sono uno zip");
    let report = export(&host, Target::Txt, &["Lettera.docx", "Rotto.docx"]).unwrap();
    assert_eq!(report.artifacts.len(), 1);
    assert!(warnings(&report)
        .iter()
        .any(|note| note.entry.as_deref() == Some("Rotto.docx")));
    assert!(matches!(
        export(&host, Target::Txt, &["Rotto.docx"]),
        Err(PluginError::BadArgs(_))
    ));
}

#[test]
fn an_unknown_target_is_refused() {
    let host = bench().with_binary_document("Lettera.docx", &docx(&sample()));
    let request = ExportRequest::new(
        "rich.copy.pdf",
        ExportSelection::Documents(vec![DocId::new("Lettera.docx")]),
    );
    assert!(matches!(
        RichExport.export(&request, &host, &mut MemorySink::default()),
        Err(PluginError::BadArgs(_))
    ));
}

#[test]
fn the_inventory_counts_what_the_sample_has() {
    let inventory = Inventory::of(&commented());
    for (item, n) in [
        (Item::Headings, 1),
        (Item::ListItems, 2),
        (Item::Tables, 1),
        (Item::Links, 1),
        (Item::Images, 1),
        (Item::Footnotes, 1),
        (Item::Comments, 1),
        // Il titolo ha lo stile Strong, e «forte» è in grassetto.
        (Item::Bold, "Iltitolo".len() + "forte".len()),
    ] {
        assert_eq!(inventory.count(item), n, "{item:?}");
    }
}

#[test]
fn the_command_refuses_what_it_cannot_export_before_queuing() {
    let mut host = bench().with_binary_document("Vecchio.rtf", b"{\\rtf1 x}");
    let invoke = |host: &mut MemoryHost, args: serde_json::Value| {
        RichCommands.invoke("rich.export-copy", args, InvokeMode::Apply, host)
    };
    for args in [
        serde_json::json!({"doc": "Appunti.md", "format": "html"}),
        serde_json::json!({"doc": "Vecchio.rtf", "format": "rtf"}),
        serde_json::json!({"doc": "Vecchio.rtf", "format": "pdf"}),
        serde_json::json!({"doc": "Vecchio.rtf"}),
    ] {
        assert!(
            matches!(
                invoke(&mut host, args.clone()),
                Err(PluginError::BadArgs(_))
            ),
            "{args}"
        );
    }
    // Il resto passa da `export.run`, che questo banco non ha.
    assert_eq!(
        invoke(
            &mut host,
            serde_json::json!({"doc": "Vecchio.rtf", "format": "html", "comments": true})
        ),
        Err(PluginError::UnknownCommand("export.run".into()))
    );
}

/// Il documento con le note e una casella di testo che ne ha una sua, in testa al primo capoverso.
fn with_noted_box(hidden: bool, anchor: &CharProps) -> Document {
    let mut document = with_notes();
    let noted = document.add_part(
        PartKind::Footnote,
        vec![para_block(text(
            "Nota della casella.",
            CharProps::default(),
        ))],
    );
    let mut inside = text("Testo della casella", CharProps::default());
    let end = inside.len();
    inside
        .insert_object(
            end,
            InlineObject::NoteRef {
                kind: NoteKind::Footnote,
                id: noted,
                custom: String::new(),
            },
            &CharProps::default(),
        )
        .unwrap();
    let story = document.add_part(PartKind::TextBox, vec![para_block(inside)]);
    let wordcraft_doc::Block::Para(para) = std::sync::Arc::make_mut(&mut document.body[0]) else {
        panic!("not a paragraph");
    };
    let shape = InlineObject::Shape {
        kind: wordcraft_doc::para::ShapeKind::TextBox,
        w: 160.0,
        h: 60.0,
        fill: None,
        stroke: None,
        stroke_width: 1.0,
        float: wordcraft_doc::para::Float {
            wrap: wordcraft_doc::para::Wrap::Square,
            hidden,
            ..Default::default()
        },
        story: Some(story),
        freeform: None,
        effects: Default::default(),
        extra: Default::default(),
    };
    para.insert_object(0, shape, anchor).unwrap();
    document
}

/// Una casella che la pagina non mostra non finisce nella copia dalla sua nota. Il suo numero manca come
/// sulla pagina: nascosta lei non lo prende, nascosto il testo dove sta sì.
#[test]
fn the_note_of_a_hidden_text_box_stays_out_of_the_copy() {
    let shown = CharProps::default();
    let vanish = CharProps {
        hidden: Some(true),
        ..Default::default()
    };
    for (document, printed, first) in [
        (with_noted_box(false, &shown), true, 2),
        (with_noted_box(true, &shown), false, 1),
        (with_noted_box(false, &vanish), false, 2),
    ] {
        let host = bench().with_binary_document("Lettera.docx", &docx(&document));
        for target in [Target::Txt, Target::Html, Target::Latex] {
            let report = export(&host, target, &["Lettera.docx"]).unwrap();
            let copy = copy_text(&report);
            assert_eq!(copy.contains("Nota della casella."), printed, "{copy}");
            let (open, close) = match target {
                Target::Txt => ("[", "]"),
                Target::Html => ("<sup>", "</sup>"),
                _ => ("\\textsuperscript{", "}"),
            };
            for (mark, number) in [("Prima frase", first), ("Cella", first + 1)] {
                let mark = format!("{mark}{open}{number}{close}");
                assert!(copy.contains(&mark), "{mark} not in: {copy}");
            }
            assert_eq!(
                lost(&report).contains("footnotes missing from"),
                !printed,
                "{:?}",
                report.log
            );
        }
    }
}
