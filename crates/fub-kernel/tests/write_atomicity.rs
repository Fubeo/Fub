//! `write_document` è atomico rispetto al parse: il parse è puro e viene
//! PRIMA della scrittura, così un sorgente che il provider rifiuta non lascia
//! il disco avanti rispetto a modelli/grafo/indici — né un file nuovo, né una
//! sovrascrittura, con il chiamante che riceve `Err` pur avendo scritto.

use fub_abi::edit::WriteBase;
use fub_abi::error::FormatError;
use fub_abi::format::{
    DocumentSource, FormatCapabilities, FormatDescriptor, ParseContext, RenderOptions,
};
use fub_abi::model::{DocId, DocumentModel};
use fub_abi::FormatProvider;
use fub_testkit::{Bench, Mounted};

/// Un provider che rifiuta i sorgenti contenenti `BOOM`: il markdown vero non
/// fallisce mai il parse, ma il contratto lo permette — e l'atomicità di
/// `write_document` deve valere per qualunque provider, non per il più docile.
struct FallibleProvider;

impl FormatProvider for FallibleProvider {
    fn descriptor(&self) -> FormatDescriptor {
        FormatDescriptor::text("fallibile", "Fallible format (test)", &["fal"])
    }

    fn capabilities(&self) -> FormatCapabilities {
        FormatCapabilities::default()
    }

    fn parse(
        &self,
        source: &DocumentSource,
        ctx: &ParseContext,
    ) -> Result<DocumentModel, FormatError> {
        let source = source.text().unwrap_or_default();
        if source.contains("BOOM") {
            return Err(FormatError::Parse("source rejected".into()));
        }
        let mut model = DocumentModel::empty(DocId::new(ctx.doc_id.clone()));
        model.text = source.to_string();
        Ok(model)
    }

    fn render_html(
        &self,
        model: &DocumentModel,
        _opts: &RenderOptions,
    ) -> Result<String, FormatError> {
        Ok(model.text.clone())
    }

    fn serialize(&self, model: &DocumentModel) -> Result<String, FormatError> {
        Ok(model.text.clone())
    }
}

fn vault() -> Mounted {
    Bench::new()
        .with_format(Box::new(FallibleProvider))
        .mounts()
}

#[test]
fn a_failed_parse_writes_nothing_to_disk() {
    let mut ws = vault();
    let root = ws.root().to_path_buf();

    let err = ws.write_document(&DocId::new("nuova.fal"), "BOOM", WriteBase::Dictated);
    assert!(err.is_err(), "the rejected parse must reach the caller");

    assert!(
        !root.join("nuova.fal").exists(),
        "an `Err` with the file already written is the non-atomicity the fix closes"
    );
    assert!(!ws.documents().contains(&DocId::new("nuova.fal")));
}

#[test]
fn a_failed_overwrite_leaves_the_old_content_everywhere() {
    let mut ws = vault();
    ws.write_document(
        &DocId::new("nota.fal"),
        "first version",
        WriteBase::Dictated,
    )
    .unwrap();

    assert!(ws
        .write_document(&DocId::new("nota.fal"), "second BOOM", WriteBase::Dictated)
        .is_err());

    // Disco e stato del workspace raccontano la stessa storia: quella
    // vecchia. Il render riparsa dal disco (split metadata/body), quindi
    // passa dallo stesso provider che ha rifiutato la scrittura.
    assert_eq!(
        ws.read_source(&DocId::new("nota.fal")).unwrap(),
        "first version"
    );
    assert_eq!(
        ws.render_preview(&DocId::new("nota.fal")).unwrap().html,
        "first version"
    );
}

/// **E una rinomina che fallisce non è successa.** Il parse stava *dopo* la
/// `rename`, quindi un sorgente che il provider rifiuta lasciava il disco col
/// nome nuovo e la memoria col vecchio: il chiamante riceveva `Err`, un secondo
/// tentativo rispondeva `NotFound` sul nome vecchio, e la nota spariva dalla
/// vista fino alla riapertura del vault.
///
/// Il sorgente si guasta **alle spalle del kernel** — è quel che fa un altro
/// programma mentre Fub guarda altrove — perché per il resto il kernel non
/// tiene in vault un testo che il suo provider rifiuta: lo prova il primo caso
/// di questo file.
#[test]
fn a_failed_rename_leaves_the_notes_where_it_was() {
    let mut ws = vault();
    let root = ws.root().to_path_buf();
    let from = DocId::new("nota.fal");
    let to = DocId::new("renamed.fal");
    ws.write_document(&from, "first version", WriteBase::Dictated)
        .unwrap();

    ws.write("nota.fal", "BOOM");

    assert!(
        ws.rename_document(&from, &to).is_err(),
        "the rejected parse must reach the caller"
    );

    assert!(
        root.join("nota.fal").exists(),
        "an `Err` with the file already moved is the non-atomicity this fix closes"
    );
    assert!(!root.join("renamed.fal").exists());
    // E la memoria non è rimasta indietro rispetto a niente: il documento è
    // ancora quello di prima, e un secondo tentativo trova ancora il nome
    // vecchio invece di un `NotFound`.
    assert!(ws.documents().contains(&from));
    assert!(!ws.documents().contains(&to));
}

#[test]
fn raw_write_keeps_the_preimage_across_detached_work() {
    let mut ws = vault();
    let id = DocId::new("nota.fal");
    let original = b"\xef\xbb\xbffirst\r\n";
    let base = ws.write_document_bytes(&id, original, None).unwrap();
    assert_eq!(
        std::fs::read(ws.root().join(id.as_str())).unwrap(),
        original
    );
    assert_eq!(ws.document_revision(&id).unwrap(), base);

    let prepared = ws.prepare_document_bytes_write(&id, Some(base)).unwrap();
    let model = prepared.parse(b"my edit\r\n").unwrap();
    ws.write_byte(id.as_str(), b"external edit\r\n");

    let result = ws.commit_document_bytes_write(prepared, b"my edit\r\n", model, Ok(()));
    assert!(matches!(result, Err(fub_kernel::KernelError::Stale(_))));
    assert_eq!(
        std::fs::read(ws.root().join(id.as_str())).unwrap(),
        b"external edit\r\n",
    );
}

#[test]
fn raw_creation_cannot_replace_a_file_created_after_preflight() {
    let mut ws = vault();
    let id = DocId::new("allegato.bin");
    let prepared = ws.prepare_document_bytes_write(&id, None).unwrap();
    let model = prepared.parse(&[0, 255]).unwrap();
    ws.write_byte(id.as_str(), &[1, 254]);

    let result = ws.commit_document_bytes_write(prepared, &[0, 255], model, Ok(()));
    assert!(matches!(
        result,
        Err(fub_kernel::KernelError::AlreadyExists(_))
    ));
    assert_eq!(
        std::fs::read(ws.root().join(id.as_str())).unwrap(),
        [1, 254],
    );
}

#[test]
fn text_creation_cannot_replace_a_file_created_after_preflight() {
    let mut ws = vault();
    let id = DocId::new("Created.fal");
    let prepared = ws.prepare_document_creation(&id).unwrap();
    let model = prepared.parse("da Fub").unwrap();
    // Un file manager, una sincronizzazione o un altro editor posano il file
    // fra la preparazione e il commit.
    ws.write_byte(id.as_str(), b"scritto da fuori");

    let result = ws.commit_document_write(prepared, "da Fub", model, Ok(()));
    assert!(
        matches!(result, Err(fub_kernel::KernelError::AlreadyExists(_))),
        "la creazione ha sostituito un file sopraggiunto",
    );
    assert_eq!(
        std::fs::read(ws.root().join(id.as_str())).unwrap(),
        b"scritto da fuori",
    );
}

#[test]
fn dictated_write_to_a_free_path_stays_a_creation() {
    let mut ws = vault();
    let id = DocId::new("nuova.fal");
    let prepared = ws.prepare_document_write(&id, WriteBase::Dictated).unwrap();
    let model = prepared.parse("dettato").unwrap();
    ws.write_byte(id.as_str(), b"arrivato prima");

    let result = ws.commit_document_write(prepared, "dettato", model, Ok(()));
    assert!(matches!(
        result,
        Err(fub_kernel::KernelError::AlreadyExists(_))
    ));
    assert_eq!(
        std::fs::read(ws.root().join(id.as_str())).unwrap(),
        b"arrivato prima",
    );

    // Su un file che c'era già la scrittura dettata resta una sovrascrittura.
    let prepared = ws.prepare_document_write(&id, WriteBase::Dictated).unwrap();
    let model = prepared.parse("dettato").unwrap();
    let pending = ws
        .commit_document_write(prepared, "dettato", model, Ok(()))
        .unwrap();
    ws.finalize_document_write(pending.invoke_indexes())
        .unwrap();
    assert_eq!(
        std::fs::read(ws.root().join(id.as_str())).unwrap(),
        b"dettato",
    );
}

#[test]
fn opaque_bytes_change_an_entry_not_an_invented_document() {
    let mut ws = Bench::new().with_spy().mounts();
    ws.forgets_events();
    let id = DocId::new("allegato.bin");
    let bytes: Vec<u8> = (0..=255).collect();

    let revision = ws.write_document_bytes(&id, &bytes, None).unwrap();

    assert_eq!(std::fs::read(ws.root().join(id.as_str())).unwrap(), bytes);
    assert_eq!(ws.document_revision(&id).unwrap(), revision);
    assert!(!ws.documents().contains(&id));
    let events = ws.events();
    assert!(events.iter().any(|event| matches!(
        event,
        fub_abi::Event::EntryChanged { id: changed, .. } if changed == &id
    )));
    assert!(!events.iter().any(|event| matches!(
        event,
        fub_abi::Event::DocumentChanged { id: changed, .. } if changed == &id
    )));
}

/// I ganci di scrittura girano dopo la preparazione: un nome già preso, anche
/// scritto in un'altra forma Unicode, si rifiuta prima.
#[test]
fn a_new_file_whose_normalized_name_is_taken_is_refused_before_the_hooks() {
    let mut ws = vault();
    ws.write_document_bytes(&DocId::new("caff\u{e8}.fal"), b"uno\n", None)
        .unwrap();

    let refused = ws.prepare_document_bytes_write(&DocId::new("caffe\u{300}.fal"), None);

    assert!(matches!(
        refused.err(),
        Some(fub_kernel::KernelError::AlreadyExists(_))
    ));
}

/// Depositare byte è riportare un file com'era: una copia di sicurezza che ne
/// rimette uno illeggibile non può fermarsi lì. Nasce senza modello, come
/// all'apertura del vault.
#[test]
fn a_new_file_its_format_cannot_read_is_still_born_byte_for_byte() {
    let mut ws = vault();
    for (name, bytes) in [
        ("latino.fal", b"caff\xe8".as_slice()),
        ("rifiutata.fal", b"BOOM".as_slice()),
    ] {
        let id = DocId::new(name);
        let born = ws
            .write_document_bytes(&id, bytes, None)
            .unwrap_or_else(|error| panic!("{name} nasce: {error}"));
        assert_eq!(std::fs::read(ws.root().join(name)).unwrap(), bytes);
        assert_eq!(born, fub_abi::Revision::of_bytes(bytes));

        // Una riscrittura illeggibile resta un rifiuto, e non tocca il disco.
        assert!(ws
            .write_document_bytes(&id, b"BOOM \xff", Some(born))
            .is_err());
        assert_eq!(std::fs::read(ws.root().join(name)).unwrap(), bytes);
    }
}

/// Lo stesso file, cestinato, torna com'era andato: il suo formato non lo
/// legge, ma resta un file del vault.
#[test]
fn a_file_its_format_cannot_read_comes_back_from_the_trash() {
    let mut ws = vault();
    for (name, bytes) in [
        ("latino.fal", b"caff\xe8".as_slice()),
        ("rifiutata.fal", b"BOOM".as_slice()),
    ] {
        let id = DocId::new(name);
        ws.write_document_bytes(&id, bytes, None).expect("nasce");
        let trashed = ws.delete_document(&id).expect("si cestina");
        assert!(!ws.root().join(name).exists());
        let back = fub_testkit::restore_document(&mut ws, &trashed, None)
            .unwrap_or_else(|error| panic!("{name} torna: {error}"));
        assert_eq!(back, id);
        assert_eq!(std::fs::read(ws.root().join(name)).unwrap(), bytes);
    }
}
