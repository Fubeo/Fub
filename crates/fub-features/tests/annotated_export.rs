//! L'export delle annotazioni dei PDF: il PDF annotato e il PDF redatto.
//!
//! I PDF si costruiscono qui con `lopdf`, così ogni prova dice che cosa c'è
//! dentro: un testo per pagina, un commento del PDF, un titolo nei metadati.
//! Le prove guardano il file che esce come lo guarda un lettore: rilette con
//! `lopdf`, e cercando nei flussi decompressi il testo che la redazione deve
//! aver tolto.

#![cfg(feature = "draw")]

use fub_abi::format::{DocumentFormat, FormatCapabilities, FormatDescriptor};
use fub_abi::model::DocId;
use fub_abi::transfer::{
    ExportProvider, ExportReport, ExportRequest, ExportSelection, MemorySink, NoteLevel,
};
use fub_abi::PluginError;
use fub_features::{AnnotatedPdfExport, RedactedPdfExport, DRAW_ANNOTATED_PDF, DRAW_REDACTED_PDF};
use fub_sdk::testing::MemoryHost;
use lopdf::{
    dictionary, Dictionary, Document, EncryptionState, EncryptionVersion, Object, ObjectId,
    Permissions, Stream, StringFormat,
};
use sha2::{Digest, Sha256};

#[path = "annotated_export/limits.rs"]
mod limits;
#[path = "annotated_export/streams.rs"]
mod streams;

// ---------------------------------------------------------------------------
// Il banco
// ---------------------------------------------------------------------------

const PDF: &str = "Gare/Bando.pdf";
const ANNOTATIONS: &str = "Gare/Bando.pdf.fubann";

/// Un PDF di pagine 612 × 792 con un testo per pagina, due annotazioni del
/// PDF sulla prima e un titolo nei metadati. Le annotazioni non hanno un
/// aspetto scritto: il commento pdf.js non lo disegna sulla pagina, il
/// riquadro sì, con un aspetto suo.
fn source_document(texts: &[&str]) -> Document {
    let mut doc = Document::with_version("1.4");
    let pages = doc.new_object_id();
    let font = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
    });
    let resources = doc.add_object(dictionary! { "Font" => dictionary! { "F1" => font } });
    let mut kids = Vec::new();
    for (index, text) in texts.iter().enumerate() {
        let content = format!("BT /F1 24 Tf 72 700 Td ({text}) Tj ET");
        let content = doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()));
        let mut page = dictionary! {
            "Type" => "Page",
            "Parent" => pages,
            "Contents" => content,
            "Resources" => resources,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        };
        if index == 0 {
            let comment = doc.add_object(dictionary! {
                "Type" => "Annot",
                "Subtype" => "Text",
                "Rect" => vec![300.into(), 300.into(), 320.into(), 320.into()],
                "Contents" => Object::String(b"SEGRETO nel commento".to_vec(), StringFormat::Literal),
            });
            let square = doc.add_object(dictionary! {
                "Type" => "Annot",
                "Subtype" => "Square",
                "Rect" => vec![400.into(), 400.into(), 500.into(), 450.into()],
                "Contents" => Object::String(b"SEGRETO nel riquadro".to_vec(), StringFormat::Literal),
            });
            page.set(
                "Annots",
                vec![Object::Reference(comment), Object::Reference(square)],
            );
        }
        kids.push(Object::Reference(doc.add_object(page)));
    }
    let count = kids.len() as i64;
    doc.objects.insert(
        pages,
        Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => count }),
    );
    let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages });
    let info = doc.add_object(dictionary! {
        "Title" => Object::String(b"SEGRETO nel titolo".to_vec(), StringFormat::Literal),
    });
    doc.trailer.set("Root", catalog);
    doc.trailer.set("Info", info);
    let id = Object::String(vec![0x42; 16], StringFormat::Hexadecimal);
    doc.trailer.set("ID", vec![id.clone(), id]);
    doc
}

fn save(mut doc: Document) -> Vec<u8> {
    let mut out = Vec::new();
    doc.save_to(&mut out).unwrap();
    out
}

fn source_pdf() -> Vec<u8> {
    save(source_document(&["SEGRETO", "PUBBLICO"]))
}

fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .fold(String::from("sha256:"), |mut text, byte| {
            text.push_str(&format!("{byte:02x}"));
            text
        })
}

/// Le annotazioni del PDF: una copertura sul testo della prima pagina e una
/// nota sulla seconda.
fn annotations(root: &str) -> String {
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\"{root}>\
         <g id=\"p0001\" fub:page=\"1\" fub:page-size=\"612 792\"><rect x=\"60\" y=\"60\" width=\"220\" height=\"50\" fill=\"#000000\"/></g>\
         <g id=\"p0002\" fub:page=\"2\" fub:page-size=\"612 792\"><text id=\"n1\" x=\"72\" y=\"200\" font-size=\"14\" fub:note=\"Da verificare&#10;con l'ufficio\">Verifica</text></g>\
         </svg>"
    )
}

fn anchored(pdf: &[u8]) -> String {
    annotations(&format!(" fub:digest=\"{}\" fub:pages=\"2\"", digest(pdf)))
}

fn host(pdf: &[u8], annotations: &str) -> MemoryHost {
    MemoryHost::new()
        .with_format(
            "fubann",
            DocumentFormat {
                descriptor: FormatDescriptor::text("fubann", "PDF annotations", &["fubann"]),
                capabilities: FormatCapabilities::default(),
            },
        )
        .with_binary_document(PDF, pdf)
        .with_document(ANNOTATIONS, annotations)
}

fn export(
    provider: &dyn ExportProvider,
    host: &MemoryHost,
    target: &str,
    docs: &[&str],
    options: serde_json::Value,
) -> Result<ExportReport, PluginError> {
    let request = ExportRequest::new(
        target,
        ExportSelection::Documents(docs.iter().map(|doc| DocId::new(*doc)).collect()),
    )
    .with_options(options);
    provider.export(&request, host, &mut MemorySink::default())
}

fn annotated(host: &MemoryHost) -> Result<ExportReport, PluginError> {
    export(
        &AnnotatedPdfExport,
        host,
        DRAW_ANNOTATED_PDF,
        &[ANNOTATIONS],
        serde_json::Value::Null,
    )
}

fn redacted(host: &MemoryHost) -> Result<ExportReport, PluginError> {
    export(
        &RedactedPdfExport,
        host,
        DRAW_REDACTED_PDF,
        &[ANNOTATIONS],
        serde_json::Value::Null,
    )
}

fn only_artifact(report: &ExportReport) -> (String, Vec<u8>) {
    assert_eq!(report.artifacts.len(), 1, "{:?}", report.log);
    let artifact = &report.artifacts[0];
    (
        artifact.path.clone(),
        artifact.as_bytes().expect("in memoria").to_vec(),
    )
}

fn error_key(error: &PluginError) -> String {
    match error {
        PluginError::BadArgs(text) => text.as_message().expect("un messaggio").key.clone(),
        other => panic!("non un BadArgs: {other:?}"),
    }
}

fn messages(report: &ExportReport, level: NoteLevel) -> Vec<String> {
    report
        .log
        .iter()
        .filter(|note| note.level == level)
        .map(|note| note.message.clone())
        .collect()
}

fn page_ids(doc: &Document) -> Vec<ObjectId> {
    doc.get_pages().into_values().collect()
}

fn dict<'a>(doc: &'a Document, value: &'a Object) -> &'a Dictionary {
    match value {
        Object::Reference(id) => doc.get_dictionary(*id).unwrap(),
        Object::Dictionary(dict) => dict,
        other => panic!("non un dizionario: {other:?}"),
    }
}

/// Tutto il testo del file: i byte, ogni flusso decompresso e ogni stringa,
/// in chiaro.
fn everything(bytes: &[u8]) -> Vec<u8> {
    let doc = Document::load_mem(bytes).unwrap();
    let mut all = bytes.to_vec();
    for object in doc.objects.values() {
        match object {
            Object::Stream(stream) => {
                all.extend(
                    stream
                        .decompressed_content()
                        .unwrap_or_else(|_| stream.content.clone()),
                );
            }
            Object::String(text, _) => all.extend(text),
            Object::Dictionary(dict) => {
                for (_, value) in dict.iter() {
                    if let Object::String(text, _) = value {
                        all.extend(text);
                    }
                }
            }
            _ => {}
        }
    }
    all
}

fn contains(haystack: &[u8], needle: &str) -> bool {
    haystack
        .windows(needle.len())
        .any(|window| window == needle.as_bytes())
}

// ---------------------------------------------------------------------------
// Il PDF annotato
// ---------------------------------------------------------------------------

#[test]
fn the_annotated_pdf_is_the_original_with_an_update() {
    let pdf = source_pdf();
    let host = host(&pdf, &anchored(&pdf));
    let report = annotated(&host).unwrap();
    let (path, bytes) = only_artifact(&report);
    assert_eq!(path, "Gare/Bando (annotated).pdf");
    // L'originale resta intero, byte per byte, in testa.
    assert!(bytes.starts_with(&pdf));
    assert!(bytes.len() > pdf.len());

    let doc = Document::load_mem(&bytes).unwrap();
    // Il livello delle annotazioni, col nome del file perché non hanno un
    // titolo.
    let catalog = doc.catalog().unwrap();
    let properties = dict(&doc, catalog.get(b"OCProperties").unwrap());
    let groups = properties.get(b"OCGs").unwrap().as_array().unwrap();
    let layer = groups.last().unwrap().as_reference().unwrap();
    let name = doc.get_dictionary(layer).unwrap().get(b"Name").unwrap();
    assert_eq!(name.as_str().unwrap(), b"Bando.pdf.fubann");

    let pages = page_ids(&doc);
    // La prima pagina disegna lo XObject delle annotazioni, nel livello.
    let first = doc.get_dictionary(pages[0]).unwrap();
    let resources = dict(&doc, first.get(b"Resources").unwrap());
    let xobjects = dict(&doc, resources.get(b"XObject").unwrap());
    let (_, drawing) = xobjects.iter().next().expect("lo XObject del disegno");
    let drawing = doc
        .get_object(drawing.as_reference().unwrap())
        .unwrap()
        .as_stream()
        .unwrap();
    assert_eq!(
        drawing.dict.get(b"OC").unwrap().as_reference().unwrap(),
        layer
    );
    // Le annotazioni del PDF restano dov'erano.
    assert_eq!(first.get(b"Annots").unwrap().as_array().unwrap().len(), 2);

    // La nota della seconda pagina è una nota del PDF, col corpo e l'id.
    let second = doc.get_dictionary(pages[1]).unwrap();
    let annots = second.get(b"Annots").unwrap().as_array().unwrap();
    assert_eq!(annots.len(), 1);
    let note = dict(&doc, &annots[0]);
    assert_eq!(note.get(b"Subtype").unwrap().as_name().unwrap(), b"Text");
    assert_eq!(note.get(b"NM").unwrap().as_str().unwrap(), b"n1");
    assert_eq!(
        note.get(b"Contents").unwrap().as_str().unwrap(),
        b"Da verificare\ncon l'ufficio"
    );
    assert_eq!(note.get(b"OC").unwrap().as_reference().unwrap(), layer);

    // Il log ricorda che la copertura nasconde soltanto alla vista.
    let warnings = messages(&report, NoteLevel::Warning);
    assert!(
        warnings.iter().any(|m| m.starts_with("Page 1 has covers")),
        "{warnings:?}"
    );
}

#[test]
fn the_annotated_pdf_is_named_by_its_title_and_suffix() {
    let pdf = source_pdf();
    let source = anchored(&pdf).replacen("<g ", "<title>Revisione di marzo</title><g ", 1);
    let host = host(&pdf, &source);
    let report = export(
        &AnnotatedPdfExport,
        &host,
        DRAW_ANNOTATED_PDF,
        &[ANNOTATIONS],
        serde_json::json!({ "suffix": "annotato" }),
    )
    .unwrap();
    let (path, bytes) = only_artifact(&report);
    assert_eq!(path, "Gare/Bando (annotato).pdf");
    let doc = Document::load_mem(&bytes).unwrap();
    let properties = dict(&doc, doc.catalog().unwrap().get(b"OCProperties").unwrap());
    let layer = properties
        .get(b"OCGs")
        .unwrap()
        .as_array()
        .unwrap()
        .last()
        .unwrap();
    let name = dict(&doc, layer).get(b"Name").unwrap();
    // Il titolo, se il modello lo dà; nel vault finto il modello non c'è, e
    // vale il nome del file.
    assert!(
        [b"Revisione di marzo".as_slice(), b"Bando.pdf.fubann"].contains(&name.as_str().unwrap()),
        "{name:?}"
    );
}

#[test]
fn a_changed_pdf_is_annotated_with_a_warning() {
    let pdf = source_pdf();
    let older = annotations(&format!(
        " fub:digest=\"{}\" fub:pages=\"2\"",
        digest(b"un'altra versione")
    ));
    let host = host(&pdf, &older);
    let report = annotated(&host).unwrap();
    only_artifact(&report);
    let warnings = messages(&report, NoteLevel::Warning);
    assert!(
        warnings
            .iter()
            .any(|m| m.contains("another version of Gare/Bando.pdf")),
        "{warnings:?}"
    );
}

#[test]
fn a_pdf_that_opens_without_a_password_is_annotated() {
    let mut doc = source_document(&["SEGRETO", "PUBBLICO"]);
    let state = EncryptionState::try_from(EncryptionVersion::V2 {
        document: &doc,
        owner_password: "proprietario",
        user_password: "",
        key_length: 128,
        permissions: Permissions::PRINTABLE,
    })
    .unwrap();
    doc.encrypt(&state).unwrap();
    let pdf = save(doc);
    let host = host(&pdf, &anchored(&pdf));
    let report = annotated(&host).unwrap();
    let (_, bytes) = only_artifact(&report);
    // Il file si riapre, cifrato come l'originale, con le note leggibili.
    let doc = Document::load_mem(&bytes).unwrap();
    let pages = page_ids(&doc);
    let annots = doc
        .get_dictionary(pages[1])
        .unwrap()
        .get(b"Annots")
        .unwrap();
    let note = dict(&doc, &annots.as_array().unwrap()[0]);
    assert_eq!(
        note.get(b"Contents").unwrap().as_str().unwrap(),
        b"Da verificare\ncon l'ufficio"
    );
}

// ---------------------------------------------------------------------------
// Il PDF redatto
// ---------------------------------------------------------------------------

#[test]
fn the_redacted_pdf_has_no_trace_of_what_is_covered() {
    let pdf = source_pdf();
    assert!(contains(&everything(&pdf), "SEGRETO"));
    let host = host(&pdf, &anchored(&pdf));
    let report = redacted(&host).unwrap();
    let (path, bytes) = only_artifact(&report);
    assert_eq!(path, "Gare/Bando (redacted).pdf");

    let all = everything(&bytes);
    assert_nothing_covered("la pagina coperta", &bytes);
    assert!(
        !contains(&all, "SEGRETO"),
        "il testo coperto, il commento o il titolo sono rimasti"
    );
    assert!(
        contains(&all, "PUBBLICO"),
        "la pagina senza coperture si copia col suo testo"
    );

    let doc = Document::load_mem(&bytes).unwrap();
    let pages = page_ids(&doc);
    assert_eq!(pages.len(), 2);
    // La prima pagina è un'immagine della misura della pagina.
    let first = doc.get_dictionary(pages[0]).unwrap();
    let media: Vec<f32> = first
        .get(b"MediaBox")
        .unwrap()
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_float().unwrap())
        .collect();
    assert_eq!(media, [0.0, 0.0, 612.0, 792.0]);
    let resources = dict(&doc, first.get(b"Resources").unwrap());
    let xobjects = dict(&doc, resources.get(b"XObject").unwrap());
    let image = xobjects.get(b"Fub").unwrap().as_reference().unwrap();
    let image = doc.get_object(image).unwrap().as_stream().unwrap();
    assert_eq!(
        image.dict.get(b"Subtype").unwrap().as_name().unwrap(),
        b"Image"
    );
    // 200 punti per pollice: 612 punti sono 1700 pixel.
    assert_eq!(image.dict.get(b"Width").unwrap().as_i64().unwrap(), 1700);
    assert!(
        first.get(b"Annots").is_err(),
        "le annotazioni del PDF non restano annotazioni"
    );

    // Del documento restano le pagine: niente titolo, il produttore è Fub.
    let info = dict(&doc, doc.trailer.get(b"Info").unwrap());
    assert!(info.get(b"Title").is_err());
    assert_eq!(info.get(b"Producer").unwrap().as_str().unwrap(), b"Fub");

    // La nota della seconda pagina resta una nota.
    let second = doc.get_dictionary(pages[1]).unwrap();
    let annots = second.get(b"Annots").unwrap().as_array().unwrap();
    assert_eq!(annots.len(), 1);

    let infos = messages(&report, NoteLevel::Info);
    assert!(
        infos
            .iter()
            .any(|m| m.starts_with("Page 1 became an image at 200 dpi")),
        "{infos:?}"
    );
    let warnings = messages(&report, NoteLevel::Warning);
    assert!(
        warnings
            .iter()
            .any(|m| m.contains("no appearance of its own")),
        "il riquadro senza aspetto manca, e il log lo dice: {warnings:?}"
    );
}

#[test]
fn the_same_annotations_give_the_same_redacted_bytes() {
    let pdf = source_pdf();
    let host = host(&pdf, &anchored(&pdf));
    let once = only_artifact(&redacted(&host).unwrap()).1;
    let twice = only_artifact(&redacted(&host).unwrap()).1;
    assert_eq!(once, twice);
}

#[test]
fn the_resolution_is_an_option() {
    let pdf = source_pdf();
    let host = host(&pdf, &anchored(&pdf));
    let report = export(
        &RedactedPdfExport,
        &host,
        DRAW_REDACTED_PDF,
        &[ANNOTATIONS],
        serde_json::json!({ "dpi": 72, "suffix": "redatto" }),
    )
    .unwrap();
    let (path, bytes) = only_artifact(&report);
    assert_eq!(path, "Gare/Bando (redatto).pdf");
    let doc = Document::load_mem(&bytes).unwrap();
    let first = doc.get_dictionary(page_ids(&doc)[0]).unwrap();
    let resources = dict(&doc, first.get(b"Resources").unwrap());
    let image = dict(&doc, resources.get(b"XObject").unwrap())
        .get(b"Fub")
        .unwrap()
        .as_reference()
        .unwrap();
    let image = doc.get_object(image).unwrap().as_stream().unwrap();
    assert_eq!(image.dict.get(b"Width").unwrap().as_i64().unwrap(), 612);

    let error = export(
        &RedactedPdfExport,
        &host,
        DRAW_REDACTED_PDF,
        &[ANNOTATIONS],
        serde_json::json!({ "dpi": 1200 }),
    )
    .unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_dpi");
}

#[test]
fn a_changed_pdf_is_not_redacted() {
    let pdf = source_pdf();
    let older = annotations(&format!(
        " fub:digest=\"{}\" fub:pages=\"2\"",
        digest(b"un'altra versione")
    ));
    let error = redacted(&host(&pdf, &older)).unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_changed");
    // Senza impronta, un numero di pagine diverso dice lo stesso.
    let fewer = annotations(" fub:pages=\"3\"");
    let error = redacted(&host(&pdf, &fewer)).unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_changed");
    // Annotazioni non ancora legate a una versione si redigono.
    only_artifact(&redacted(&host(&pdf, &annotations(""))).unwrap());
}

#[test]
fn opaque_marks_that_are_not_covers_are_reported() {
    let pdf = source_pdf();
    let source = anchored(&pdf).replace(
        "<rect x=\"60\" y=\"60\" width=\"220\" height=\"50\" fill=\"#000000\"/>",
        "<path d=\"M60 60 H280 V110 H60 Z\" fill=\"#000000\"/>",
    );
    let report = redacted(&host(&pdf, &source)).unwrap();
    let (_, bytes) = only_artifact(&report);
    // Senza copertura la pagina non si redige: il testo resta, e il log lo
    // dice due volte.
    assert!(contains(&everything(&bytes), "SEGRETO"));
    let warnings = messages(&report, NoteLevel::Warning);
    assert!(
        warnings
            .iter()
            .any(|m| m.starts_with("no page has a cover")),
        "{warnings:?}"
    );
    assert!(
        warnings
            .iter()
            .any(|m| m.starts_with("Page 1 has opaque marks that are not covers")),
        "{warnings:?}"
    );
}

// ---------------------------------------------------------------------------
// Ciò che non si esporta
// ---------------------------------------------------------------------------

#[test]
fn what_cannot_be_exported_says_why() {
    let pdf = source_pdf();
    // Una selezione senza annotazioni.
    let host_ = host(&pdf, &anchored(&pdf));
    let error = export(
        &AnnotatedPdfExport,
        &host_,
        DRAW_ANNOTATED_PDF,
        &[PDF],
        serde_json::Value::Null,
    )
    .unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_none_selected");

    // Un PDF che non c'è.
    let elsewhere = annotations(" fub:annotates=\"Altro.pdf\"");
    let error = annotated(&host(&pdf, &elsewhere)).unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_pdf_missing");

    // Un indirizzo che non è del vault.
    let external = annotations(" fub:annotates=\"https://example.org/Bando.pdf\"");
    let error = annotated(&host(&pdf, &external)).unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_no_pdf");

    // Un PDF rotto.
    let error = annotated(&host(b"%PDF-1.7\nniente", &annotations(""))).unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_pdf_damaged");

    // Un PDF che chiede la password.
    let mut doc = source_document(&["SEGRETO"]);
    let state = EncryptionState::try_from(EncryptionVersion::V2 {
        document: &doc,
        owner_password: "proprietario",
        user_password: "utente",
        key_length: 128,
        permissions: Permissions::PRINTABLE,
    })
    .unwrap();
    doc.encrypt(&state).unwrap();
    let locked = save(doc);
    let error = redacted(&host(&locked, &annotations(""))).unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_pdf_locked");
}

#[test]
fn the_other_documents_are_skipped_and_the_others_still_export() {
    let pdf = source_pdf();
    let host = host(&pdf, &anchored(&pdf))
        .with_document("Rotte.pdf.fubann", "<svg")
        .with_document("Nota.md", "# Nota");
    let report = export(
        &AnnotatedPdfExport,
        &host,
        DRAW_ANNOTATED_PDF,
        &[ANNOTATIONS, "Rotte.pdf.fubann", "Nota.md"],
        serde_json::Value::Null,
    )
    .unwrap();
    only_artifact(&report);
    let infos = messages(&report, NoteLevel::Info);
    assert!(
        infos
            .iter()
            .any(|m| m.starts_with("1 selected document is not")),
        "{infos:?}"
    );
    let failed: Vec<_> = report
        .log
        .iter()
        .filter(|note| note.entry.as_deref() == Some("Rotte.pdf.fubann"))
        .collect();
    assert_eq!(failed.len(), 1, "{:?}", report.log);
}

#[test]
fn note_colors_export_with_matching_c_and_icon_appearance() {
    let pdf = source_pdf();
    let fubann = include_str!("fixtures/note_colors.pdf.fubann");
    let host = host(&pdf, fubann);
    let report = annotated(&host).unwrap();
    let (_, bytes) = only_artifact(&report);
    let doc = Document::load_mem(&bytes).unwrap();
    let first = doc.get_dictionary(page_ids(&doc)[0]).unwrap();
    let annots = first.get(b"Annots").unwrap().as_array().unwrap();
    // Le prime 2 annotazioni sono quelle del PDF originale; le 7 aggiunte sono le nostre note.
    let added: Vec<_> = annots
        .iter()
        .map(|r| doc.get_dictionary(r.as_reference().unwrap()).unwrap())
        .filter(|d| d.get(b"NM").is_ok())
        .collect();
    assert_eq!(added.len(), 7, "devono uscire tutte e sette le note");

    let expected: [(&str, [f32; 3]); 7] = [
        ("n1", [255.0 / 255.0, 224.0 / 255.0, 102.0 / 255.0]), // yellow
        ("n2", [185.0 / 255.0, 236.0 / 255.0, 201.0 / 255.0]), // mint
        ("n3", [255.0 / 255.0, 194.0 / 255.0, 209.0 / 255.0]), // pink
        ("n4", [191.0 / 255.0, 227.0 / 255.0, 255.0 / 255.0]), // blue
        ("n5", [220.0 / 255.0, 203.0 / 255.0, 255.0 / 255.0]), // lilac
        ("n6", [255.0 / 255.0, 208.0 / 255.0, 166.0 / 255.0]), // peach
        ("n7", [255.0 / 255.0, 224.0 / 255.0, 102.0 / 255.0]), // default yellow
    ];

    for (note, (name, rgb)) in added.iter().zip(expected.iter()) {
        assert_eq!(note.get(b"Subtype").unwrap().as_name().unwrap(), b"Text");
        assert_eq!(note.get(b"NM").unwrap().as_str().unwrap(), name.as_bytes());
        let c: Vec<f32> = note
            .get(b"C")
            .unwrap()
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_float().unwrap())
            .collect();
        assert_eq!(c.len(), 3);
        for (got, want) in c.iter().zip(rgb.iter()) {
            assert!((got - want).abs() < 1e-3, "{name}: /C {c:?} != {rgb:?}");
        }
        let ap = dict(&doc, note.get(b"AP").unwrap());
        let form = doc
            .get_object(ap.get(b"N").unwrap().as_reference().unwrap())
            .unwrap()
            .as_stream()
            .unwrap();
        let raw = form
            .decompressed_content()
            .unwrap_or_else(|_| form.content.clone());
        let text = String::from_utf8_lossy(&raw);
        let fill = format!("{:.3} {:.3} {:.3} rg", rgb[0], rgb[1], rgb[2]);
        assert!(
            text.contains(&fill),
            "{name}: aspetto senza «{fill}»: {text}"
        );
    }
}

// ---------------------------------------------------------------------------
// Che cosa c'è nel PDF redatto
// ---------------------------------------------------------------------------

/// Ciò che un PDF di prova scrive in tutto quello che appartiene solo alla
/// pagina coperta.
const COVERED: &str = "SEGRETO";

/// Le annotazioni con una copertura sulla prima pagina e nient'altro.
fn covered_first(pdf: &[u8]) -> String {
    covered_with(pdf, "")
}

/// Come [`covered_first`], con `more` prima della copertura.
fn covered_with(pdf: &[u8], more: &str) -> String {
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" fub:digest=\"{}\">\
         <g id=\"p0001\" fub:page=\"1\" fub:page-size=\"200 200\">{more}<rect x=\"0\" y=\"0\" width=\"100\" height=\"100\" fill=\"#000000\"/></g>\
         </svg>",
        digest(pdf)
    )
}

/// Un PDF di pagine 200 × 200, una per ogni contenuto, con le risorse sul
/// nodo `/Pages`: ogni pagina le eredita tutte.
struct Bench {
    doc: Document,
    pages: ObjectId,
    kids: Vec<ObjectId>,
}

impl Bench {
    fn new(contents: &[&str], resources: impl FnOnce(&mut Document) -> Dictionary) -> Bench {
        let mut doc = Document::with_version("1.7");
        let pages = doc.new_object_id();
        let resources = resources(&mut doc);
        let resources = doc.add_object(resources);
        let kids: Vec<ObjectId> = contents
            .iter()
            .map(|content| {
                let content = stream(&mut doc, Dictionary::new(), content);
                doc.add_object(
                    dictionary! { "Type" => "Page", "Parent" => pages, "Contents" => content },
                )
            })
            .collect();
        doc.objects.insert(
            pages,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids.iter().map(|id| Object::Reference(*id)).collect::<Vec<_>>(),
                "Count" => kids.len() as i64,
                "Resources" => resources,
                "MediaBox" => vec![0.into(), 0.into(), 200.into(), 200.into()],
            }),
        );
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages });
        doc.trailer.set("Root", catalog);
        Bench { doc, pages, kids }
    }

    fn page(&mut self, index: usize) -> &mut Dictionary {
        self.doc.get_dictionary_mut(self.kids[index]).unwrap()
    }

    fn catalog(&mut self) -> &mut Dictionary {
        self.doc.catalog_mut().unwrap()
    }
}

fn stream(doc: &mut Document, dict: Dictionary, content: &str) -> ObjectId {
    doc.add_object(Stream::new(dict, content.as_bytes().to_vec()).with_compression(false))
}

fn square(size: i64) -> Vec<Object> {
    vec![0.into(), 0.into(), size.into(), size.into()]
}

/// Un'immagine di 7 × 1 pixel i cui byte sono `pixels`.
fn image(doc: &mut Document, pixels: &str) -> ObjectId {
    assert_eq!(pixels.len(), 7);
    let dict = dictionary! {
        "Type" => "XObject", "Subtype" => "Image", "Width" => 7, "Height" => 1,
        "ColorSpace" => "DeviceGray", "BitsPerComponent" => 8,
    };
    stream(doc, dict, pixels)
}

fn form(doc: &mut Document, resources: Option<Object>, content: &str) -> ObjectId {
    let mut dict = dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => square(200) };
    if let Some(resources) = resources {
        dict.set("Resources", resources);
    }
    stream(doc, dict, content)
}

fn secret(what: &str) -> Object {
    Object::string_literal(format!("{COVERED} {what}"))
}

/// La regola del PDF redatto: ciò che appartiene solo a una pagina coperta
/// non è in nessun oggetto del file, né nelle chiavi, né nei nomi, né nelle
/// stringhe, né nei flussi decompressi; e ogni oggetto è di una pagina, cioè
/// si raggiunge dal catalogo.
fn assert_nothing_covered(what: &str, bytes: &[u8]) {
    fn walk(object: &Object, found: &mut Vec<Vec<u8>>, next: &mut Vec<ObjectId>) {
        let dict = match object {
            Object::Reference(id) => return next.push(*id),
            Object::Name(bytes) | Object::String(bytes, _) => return found.push(bytes.clone()),
            Object::Array(items) => return items.iter().for_each(|i| walk(i, found, next)),
            Object::Stream(stream) => {
                found.push(stream.content.clone());
                if let Ok(content) = stream.decompressed_content() {
                    found.push(content);
                }
                &stream.dict
            }
            Object::Dictionary(dict) => dict,
            _ => return,
        };
        for (key, value) in dict.iter() {
            found.push(key.clone());
            walk(value, found, next);
        }
    }
    assert!(!contains(bytes, COVERED), "{what}: nei byte del file");
    let doc = Document::load_mem(bytes).unwrap();
    let mut next = Vec::new();
    let mut found = Vec::new();
    walk(
        &Object::Dictionary(doc.trailer.clone()),
        &mut found,
        &mut next,
    );
    let mut reached = std::collections::BTreeSet::new();
    while let Some(id) = next.pop() {
        if reached.insert(id) {
            let object = doc.objects.get(&id).unwrap_or(&Object::Null);
            found.clear();
            walk(object, &mut found, &mut next);
            for bytes in &found {
                assert!(!contains(bytes, COVERED), "{what}: nell'oggetto {object:?}");
            }
        }
    }
    let lost: Vec<_> = doc
        .objects
        .iter()
        // La tabella dei riferimenti sta fuori dal catalogo per definizione.
        .filter(|(id, object)| {
            let table = object.as_stream().is_ok_and(|stream| {
                stream.dict.get(b"Type").and_then(Object::as_name).ok() == Some(b"XRef".as_slice())
            });
            !table && !reached.contains(id)
        })
        .collect();
    assert!(lost.is_empty(), "{what}: oggetti di nessuno, {lost:?}");
}

/// La pagina `index` (da 0) disegnata a 72 punti per pollice, RGBA.
fn drawn(bytes: &[u8], index: usize) -> Vec<u8> {
    use hayro::hayro_interpret::InterpreterSettings;
    let pdf = hayro::hayro_syntax::Pdf::new(std::sync::Arc::new(bytes.to_vec())).unwrap();
    let settings = InterpreterSettings {
        render_annotations: false,
        ..InterpreterSettings::default()
    };
    hayro::render(
        &pdf.pages()[index],
        &hayro::RenderCache::new(),
        &settings,
        &hayro::RenderSettings {
            x_scale: 1.0,
            y_scale: 1.0,
            width: Some(200),
            height: Some(200),
            bg_color: hayro::vello_cpu::color::palette::css::WHITE,
        },
    )
    .data_as_u8_slice()
    .to_vec()
}

/// Il colore a (`x`, `y`) dall'alto di una pagina di [`drawn`].
fn at(pixels: &[u8], x: usize, y: usize) -> [u8; 3] {
    let start = (y * 200 + x) * 4;
    pixels[start..start + 3].try_into().unwrap()
}

/// Redige `bench`, con la prima pagina coperta: niente di lei nel file, e la
/// seconda è un contenuto, non un'immagine, disegnato come prima.
fn assert_redacts(what: &str, bench: Bench) -> Vec<u8> {
    let pdf = save(bench.doc);
    assert!(
        contains(&everything(&pdf), COVERED),
        "{what}: la prova non prova niente"
    );
    let report = redacted(&host(&pdf, &covered_first(&pdf))).unwrap();
    let bytes = only_artifact(&report).1;
    assert_nothing_covered(what, &bytes);
    let infos = messages(&report, NoteLevel::Info);
    assert!(
        infos.iter().any(|m| m.starts_with("Page 1 became")),
        "{what}: {infos:?}"
    );
    let warnings = messages(&report, NoteLevel::Warning);
    assert!(
        !warnings.iter().any(|m| m.contains("could not be read")),
        "{what}: {warnings:?}"
    );
    let before = drawn(&pdf, 1);
    assert!(
        before.iter().any(|v| *v != 255),
        "{what}: la seconda pagina è bianca"
    );
    assert!(
        before == drawn(&bytes, 1),
        "{what}: la seconda pagina è cambiata"
    );
    bytes
}

#[test]
fn a_page_brings_only_the_images_and_forms_it_draws() {
    let bench = Bench::new(
        &[
            "100 0 0 100 0 0 cm /A Do /B Do",
            "q 100 0 0 100 20 20 cm /C#31 Do Q /D Do",
        ],
        |doc| {
            let a = image(doc, COVERED);
            let b = form(doc, None, "(SEGRETO nel modulo) pop");
            let c = image(doc, "PALESE!");
            let d = form(doc, None, "0.5 g 150 150 20 20 re f");
            dictionary! { "XObject" => dictionary! { "A" => a, "B" => b, "C1" => c, "D" => d, "SEGRETO" => a } }
        },
    );
    let bytes = assert_redacts("immagini e moduli", bench);
    assert!(contains(&everything(&bytes), "PALESE!"));
}

#[test]
fn every_kind_of_resource_is_copied_by_name() {
    let glyph = |doc: &mut Document, text: &str| {
        stream(
            doc,
            Dictionary::new(),
            &format!("1000 0 d0 0 0 600 600 re f % {text}"),
        )
    };
    let mut bench = Bench::new(
        &[
            "/P1 gs /Pattern cs /P1 scn 0 0 9 9 re f /P1 sh /P1 cs 1 scn /OC /P1 BDC EMC \
             BT /P1 9 Tf (A) Tj /T 20 Tf (S) Tj ET",
            "/P2 gs /Pattern cs /P2 scn 0 0 50 50 re f /Cs cs 1 scn 60 0 30 30 re f \
             /OC /P2 BDC 100 0 30 30 re f EMC q 0 100 40 40 re W n /P2 sh Q \
             BT 100 150 Td /P2 20 Tf (A) Tj /T 20 Tf [(P) 3 <50>] TJ ET \
             q 10 0 0 10 150 150 cm BI /W 1 /H 1 /BPC 8 /CS /Cs ID x EI Q",
        ],
        |doc| {
            let mut kinds: Vec<Dictionary> = (0..7).map(|_| Dictionary::new()).collect();
            for (name, text) in [("P1", COVERED), ("P2", "PALESE")] {
                let tint = |doc: &mut Document| {
                    let tint = dictionary! { "FunctionType" => 4, "Domain" => vec![0.into(), 1.into()], "Range" => vec![0.into(), 1.into()] };
                    stream(doc, tint, &format!("{{ 0.5 mul }} % {text}"))
                };
                let program = stream(doc, dictionary! { "Subtype" => "Type1C" }, text);
                let descriptor = doc.add_object(dictionary! { "Type" => "FontDescriptor", "FontName" => text, "Flags" => 32, "FontFile3" => program });
                let font = doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "FontDescriptor" => descriptor });
                let tile = stream(
                    doc,
                    dictionary! {
                        "Type" => "Pattern", "PatternType" => 1, "PaintType" => 1, "TilingType" => 1,
                        "BBox" => square(10), "XStep" => 10, "YStep" => 10,
                        "Resources" => dictionary! { "Font" => dictionary! { "F" => font } },
                    },
                    &format!("0.3 g 0 0 5 5 re f % {text}"),
                );
                let function = tint(doc);
                let separation = Object::Array(vec![
                    "Separation".into(),
                    Object::Name(text.into()),
                    "DeviceGray".into(),
                    function.into(),
                ]);
                let shading = doc.add_object(dictionary! {
                    "ShadingType" => 2, "ColorSpace" => separation.clone(),
                    "Coords" => square(40), "Extend" => vec![true.into(), true.into()],
                    "Function" => dictionary! { "FunctionType" => 2, "Domain" => vec![0.into(), 1.into()], "N" => 1 },
                });
                let mut group =
                    dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => square(200) };
                group.set(
                    "Group",
                    dictionary! { "S" => "Transparency", "CS" => "DeviceGray" },
                );
                let group = stream(doc, group, &format!("0.7 g 0 0 200 200 re f % {text}"));
                let state = doc.add_object(dictionary! { "Type" => "ExtGState", "ca" => 0.5, "SMask" => dictionary! { "S" => "Luminosity", "G" => group } });
                let layer = doc.add_object(
                    dictionary! { "Type" => "OCG", "Name" => Object::string_literal(text) },
                );
                for (dict, value) in kinds.iter_mut().zip([
                    font.into(),
                    tile.into(),
                    shading.into(),
                    state.into(),
                    separation,
                    layer.into(),
                ] as [Object; 6])
                {
                    dict.set(
                        if name == "P2" && matches!(value, Object::Array(_)) {
                            "Cs"
                        } else {
                            name
                        },
                        value,
                    );
                }
            }
            let (covered, shown) = (glyph(doc, COVERED), glyph(doc, "PALESE"));
            let type3 = doc.add_object(dictionary! {
                "Type" => "Font", "Subtype" => "Type3", "FontBBox" => square(1000),
                "FontMatrix" => vec![0.001.into(), 0.into(), 0.into(), 0.001.into(), 0.into(), 0.into()],
                "FirstChar" => 80, "LastChar" => 83, "Widths" => vec![Object::Integer(1000); 4],
                "Encoding" => dictionary! { "Differences" => vec![80.into(), "p".into(), 83.into(), "s".into()] },
                "CharProcs" => dictionary! { "p" => shown, "s" => covered },
            });
            kinds[0].set("T", type3);
            let mut resources = Dictionary::new();
            for (key, dict) in [
                "Font",
                "Pattern",
                "Shading",
                "ExtGState",
                "ColorSpace",
                "Properties",
            ]
            .into_iter()
            .zip(kinds)
            {
                resources.set(key, dict);
            }
            resources
        },
    );
    let layers: Vec<Object> = bench
        .doc
        .objects
        .iter()
        .filter(|(_, object)| {
            object.as_dict().is_ok_and(|dict| {
                dict.get(b"Type").and_then(Object::as_name).ok() == Some(b"OCG".as_slice())
            })
        })
        .map(|(id, _)| Object::Reference(*id))
        .collect();
    assert_eq!(layers.len(), 2);
    let order = vec![
        Object::Array(vec![secret("titolo dei livelli"), layers[0].clone()]),
        layers[1].clone(),
    ];
    bench.catalog().set(
        "OCProperties",
        dictionary! {
            "OCGs" => layers.clone(),
            "D" => dictionary! { "Name" => secret("configurazione"), "Order" => order, "ON" => layers },
        },
    );
    let bytes = assert_redacts("ogni categoria", bench);
    let doc = Document::load_mem(&bytes).unwrap();
    let properties = dict(&doc, doc.catalog().unwrap().get(b"OCProperties").unwrap());
    assert_eq!(
        properties.get(b"OCGs").unwrap().as_array().unwrap().len(),
        1
    );
    assert!(contains(&everything(&bytes), "PALESE"));
}

#[test]
fn what_a_form_uses_follows_the_same_rule() {
    // Il modulo della seconda pagina ha un suo dizionario di risorse, lo
    // stesso della prima; dentro ce n'è uno senza risorse, che usa quelle di
    // chi lo disegna; e un'annotazione ha un aspetto con le stesse risorse.
    let mut bench = Bench::new(&["/A Do", "/F Do"], |doc| {
        let a = image(doc, COVERED);
        let b = image(doc, "PALESE!");
        let inner = form(doc, None, "q 50 0 0 50 0 0 cm /B Do Q");
        let shared = doc.add_object(
            dictionary! { "XObject" => dictionary! { "A" => a, "B" => b, "I" => inner } },
        );
        let outer = form(doc, Some(shared.into()), "/I Do q 1 0 0 1 60 60 cm /I Do Q");
        dictionary! { "XObject" => dictionary! { "A" => a, "F" => outer } }
    });
    let shared = bench
        .doc
        .objects
        .values()
        .find_map(|object| {
            object
                .as_stream()
                .ok()?
                .dict
                .get(b"Resources")
                .ok()
                .cloned()
        })
        .unwrap();
    let stamp = form(&mut bench.doc, Some(shared), "q 20 0 0 20 0 0 cm /B Do Q");
    let stamp = bench.doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Stamp", "AP" => dictionary! { "N" => stamp },
        "Rect" => vec![100.into(), 100.into(), 180.into(), 180.into()],
    });
    bench.page(1).set("Annots", vec![stamp.into()]);
    let pdf = save(bench.doc);
    let bytes = only_artifact(&redacted(&host(&pdf, &covered_first(&pdf))).unwrap()).1;
    assert_nothing_covered("moduli annidati", &bytes);
    let pixels = drawn(&bytes, 1);
    // I due disegni del modulo e il timbro, sul terzo pixel dell'immagine.
    let gray = [b'L'; 3];
    assert_eq!(at(&pixels, 17, 180), gray);
    assert_eq!(at(&pixels, 77, 120), gray);
    assert_eq!(at(&pixels, 102, 98), gray);
}

#[test]
fn an_object_does_not_bring_what_it_only_refers_to() {
    let mut bench = Bench::new(&["/A Do", "100 0 0 100 0 0 cm /B Do"], |doc| {
        let a = image(doc, COVERED);
        let b = image(doc, "PALESE!");
        dictionary! { "XObject" => dictionary! { "A" => a, "B" => b } }
    });
    let content = bench.page(0).get(b"Contents").unwrap().clone();
    let hidden = stream(&mut bench.doc, Dictionary::new(), "SEGRETO nei metadati");
    // Una pagina senza `/Type` e il suo contenuto, raggiunti da ogni parte.
    let page = bench
        .doc
        .add_object(dictionary! { "Contents" => content, "Title" => secret("pagina") });
    let names = [
        "Metadata",
        "PieceInfo",
        "AF",
        "StructParent",
        "Parent",
        "P",
        "OPI",
        "Alternates",
        "Thumb",
        "B",
        "AA",
        "Altro",
    ];
    let image = bench
        .doc
        .objects
        .iter()
        .find_map(|(id, object)| (object.as_stream().ok()?.content == b"PALESE!").then_some(*id))
        .unwrap();
    let link = bench.doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Link",
        "Rect" => vec![0.into(), 0.into(), 50.into(), 50.into()],
        "BS" => dictionary! { "W" => 1, "Altro" => page }, "C" => hidden, "Contents" => secret("link"),
        "A" => dictionary! { "S" => "URI", "URI" => Object::string_literal("https://example.org"), "Next" => page },
    });
    let first = bench.kids[0];
    let jump = bench.doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Link",
        "Rect" => vec![0.into(), 60.into(), 50.into(), 90.into()],
        "Dest" => vec![first.into(), "XYZ".into(), page.into(), hidden.into(), Object::Null],
    });
    let lost = bench.doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Link",
        "Rect" => vec![0.into(), 60.into(), 50.into(), 90.into()],
        "Dest" => vec![page.into(), "Fit".into()],
    });
    for name in names {
        for target in [image, bench.kids[1], bench.pages] {
            let dict = match bench.doc.get_object_mut(target).unwrap() {
                Object::Stream(stream) => &mut stream.dict,
                other => other.as_dict_mut().unwrap(),
            };
            if !dict.has(name.as_bytes()) {
                dict.set(name, vec![Object::Reference(page), hidden.into()]);
            }
        }
    }
    bench
        .page(1)
        .set("Annots", vec![link.into(), jump.into(), lost.into()]);
    for name in [
        "Outlines",
        "Names",
        "AcroForm",
        "Metadata",
        "PieceInfo",
        "AF",
        "StructTreeRoot",
    ] {
        bench.catalog().set(name, page);
    }
    let bytes = assert_redacts("riferimenti di lato", bench);
    let doc = Document::load_mem(&bytes).unwrap();
    let pages = page_ids(&doc);
    let annots = doc
        .get_dictionary(pages[1])
        .unwrap()
        .get(b"Annots")
        .unwrap()
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(annots.len(), 2, "il collegamento e il salto restano");
    let dest = dict(&doc, &annots[1]).get(b"Dest").unwrap();
    assert_eq!(
        dest.as_array().unwrap()[0],
        Object::Reference(pages[0]),
        "una destinazione può essere la pagina coperta"
    );
}

#[test]
fn a_page_that_cannot_be_read_becomes_an_image() {
    for (what, content) in [
        ("operatore sconosciuto", "/B Do 1 2 boh"),
        ("stringa aperta", "/B Do (testo"),
        ("nome rotto", "/B Do /X#zz gs"),
    ] {
        let bench = Bench::new(&["/A Do", content], |doc| {
            let a = image(doc, COVERED);
            let b = form(doc, None, "0 0 100 100 re f");
            dictionary! { "XObject" => dictionary! { "A" => a, "B" => b } }
        });
        let pdf = save(bench.doc);
        let report = redacted(&host(&pdf, &covered_first(&pdf))).unwrap();
        let bytes = only_artifact(&report).1;
        assert_nothing_covered(what, &bytes);
        let warnings = messages(&report, NoteLevel::Warning);
        assert!(
            warnings
                .iter()
                .any(|m| m.starts_with("Page 2 became an image")),
            "{what}: {warnings:?}"
        );
        assert_eq!(at(&drawn(&bytes, 1), 50, 150), [0; 3], "{what}");
    }
}

#[test]
fn a_note_under_a_cover_is_not_exported() {
    let bench = Bench::new(&["", ""], |_| Dictionary::new());
    let pdf = save(bench.doc);
    let note = |x: u32, body: &str| {
        format!("<text x=\"{x}\" y=\"50\" font-size=\"10\" fub:note=\"{body}\">Nota</text>")
    };
    let under = note(10, "SEGRETO sotto") + &note(150, "PALESE accanto");
    let source = covered_with(&pdf, &under).replacen(
        "fill=\"#000000\"/>",
        &format!("fill=\"#000000\"/>{}", note(20, "PALESE sopra")),
        1,
    );
    let report = redacted(&host(&pdf, &source)).unwrap();
    let bytes = only_artifact(&report).1;
    assert_nothing_covered("note coperte", &bytes);
    let all = everything(&bytes);
    assert!(contains(&all, "PALESE accanto") && contains(&all, "PALESE sopra"));
    let infos = messages(&report, NoteLevel::Info);
    assert!(
        infos.iter().any(|m| m.starts_with("1 note is under")),
        "{infos:?}"
    );
}

#[test]
fn a_hidden_layer_stays_hidden_in_the_image() {
    // Lo stesso livello spento, detto in ogni modo che un PDF conosce: il
    // gruppo, un'appartenenza dietro un riferimento o scritta sul posto, con
    // una regola o con un'espressione.
    let mut bench = Bench::new(
        &[
            "/OC /G BDC 110 0 10 10 re f EMC /OC /R BDC 120 0 10 10 re f EMC \
             /OC /D BDC 130 0 10 10 re f EMC /OC /E BDC 140 0 10 10 re f EMC \
             /OC /ER BDC 150 0 10 10 re f EMC /OC /N BDC 160 0 10 10 re f EMC \
             /F Do 180 0 10 10 re f",
            "",
        ],
        |doc| {
            let group = doc.add_object(
                dictionary! { "Type" => "OCG", "Name" => Object::string_literal("Bozza") },
            );
            let direct = dictionary! { "Type" => "OCMD", "OCGs" => group };
            let expression =
                dictionary! { "Type" => "OCMD", "VE" => vec!["And".into(), group.into()] };
            let shown = dictionary! { "Type" => "OCMD", "VE" => vec!["Not".into(), group.into()] };
            let by_rule = doc.add_object(direct.clone());
            let by_expression = doc.add_object(expression.clone());
            let inner = form(
                doc,
                Some(dictionary! { "Properties" => dictionary! { "D" => direct.clone() } }.into()),
                "/OC /D BDC 170 0 10 10 re f EMC",
            );
            dictionary! {
                "Properties" => dictionary! {
                    "G" => group, "R" => by_rule, "D" => direct, "E" => expression,
                    "ER" => by_expression, "N" => shown,
                },
                "XObject" => dictionary! { "F" => inner },
            }
        },
    );
    let group = bench
        .doc
        .objects
        .iter()
        .find_map(|(id, object)| object.as_dict().ok()?.has(b"Name").then_some(*id))
        .unwrap();
    bench.catalog().set(
        "OCProperties",
        dictionary! { "OCGs" => vec![group.into()], "D" => dictionary! { "OFF" => vec![group.into()] } },
    );
    let pdf = save(bench.doc);
    let bytes = only_artifact(&redacted(&host(&pdf, &covered_first(&pdf))).unwrap()).1;
    let pixels = drawn(&bytes, 0);
    for (x, what) in [
        (115, "gruppo"),
        (125, "regola"),
        (135, "regola sul posto"),
        (145, "espressione sul posto"),
        (155, "espressione"),
        (175, "dentro un modulo"),
    ] {
        assert_eq!(at(&pixels, x, 195), [255; 3], "{what}");
    }
    assert_eq!(at(&pixels, 165, 195), [0; 3], "«non spento» si vede");
    assert_eq!(
        at(&pixels, 185, 195),
        [0; 3],
        "ciò che non ha livello si vede"
    );
}
