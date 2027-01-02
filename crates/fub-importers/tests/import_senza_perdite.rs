//! Un import che si ferma a metà non perde niente e non lascia niente in giro.
//!
//! Qui stanno i guasti che capitano **dopo** una scrittura riuscita (la
//! ricevuta che non si salva), le note scritte fuori dal piano e i limiti del
//! nostro registro: casi in cui è Fub a dover rimettere le cose a posto.

use fub_abi::model::DocId;
use fub_abi::traits::{
    DataRead, DataWrite, HostApi, HostQuery, IndexQuery, IndexResult, VaultRead, VaultStructure,
    VaultWrite,
};
use fub_abi::transfer::{
    ConflictPolicy, ImportMode, ImportOutcome, ImportProvider, ImportReport, ImportRequest,
    ImportSource, ImportedDocument,
};
use fub_abi::PluginError;
use fub_importers::common::content_hash_hex;
use fub_importers::migration;
use fub_importers::pipeline::StagingManifest;
use fub_importers::receipts;
use fub_importers::{
    ArchiveImport, CsvImport, GenericXmlImport, HtmlImport, JsonImport, TomboyImport,
};
use fub_sdk::testing::MemoryHost;

/// Tutti i file che l'host tiene, note e allegati.
fn files(host: &MemoryHost) -> Vec<String> {
    match host
        .query_index(IndexQuery::Entries {
            of_kind: None,
            within: None,
            page: None,
        })
        .unwrap()
    {
        IndexResult::Entries(page) => page.items.into_iter().map(|e| e.id.to_string()).collect(),
        other => panic!("risposta fuori tema: {}", other.kind_name()),
    }
}

fn receipt_path(job: &str, doc: &str) -> String {
    format!(
        "imports/receipts/{job}/{}.json",
        content_hash_hex(doc.as_bytes())
    )
}

/// Uno ZIP senza compressione con le voci date.
pub(crate) fn stored_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = Vec::new();
    let mut directory = Vec::new();
    for (name, body) in entries {
        let mut crc = flate2::Crc::new();
        crc.update(body);
        let offset = zip.len() as u32;
        let mut fields = Vec::new();
        fields.extend_from_slice(&[0; 8]); // flag, metodo, ora, data
        for value in [crc.sum(), body.len() as u32, body.len() as u32] {
            fields.extend_from_slice(&value.to_le_bytes());
        }
        fields.extend_from_slice(&(name.len() as u16).to_le_bytes());
        fields.extend_from_slice(&[0; 2]);
        zip.extend_from_slice(b"PK\x03\x04\x14\0");
        zip.extend_from_slice(&fields);
        zip.extend_from_slice(name.as_bytes());
        zip.extend_from_slice(body);
        directory.extend_from_slice(b"PK\x01\x02\x14\0\x14\0");
        directory.extend_from_slice(&fields);
        directory.extend_from_slice(&[0; 10]); // commento, disco, attributi
        directory.extend_from_slice(&offset.to_le_bytes());
        directory.extend_from_slice(name.as_bytes());
    }
    let start = zip.len() as u32;
    zip.extend_from_slice(&directory);
    zip.extend_from_slice(b"PK\x05\x06\0\0\0\0");
    for _ in 0..2 {
        zip.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    }
    zip.extend_from_slice(&(directory.len() as u32).to_le_bytes());
    zip.extend_from_slice(&start.to_le_bytes());
    zip.extend_from_slice(&[0; 2]);
    zip
}

/// Un TAR con le voci date.
fn tar(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    for (name, body) in entries {
        let mut header = [0u8; 512];
        header[..name.len()].copy_from_slice(name.as_bytes());
        header[100..108].copy_from_slice(b"0000644\0");
        header[124..136].copy_from_slice(format!("{:011o}\0", body.len()).as_bytes());
        header[148..156].fill(b' ');
        header[156] = b'0';
        header[257..265].copy_from_slice(b"ustar\x0000");
        let sum: u32 = header.iter().map(|byte| u32::from(*byte)).sum();
        header[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
        out.extend_from_slice(&header);
        out.extend_from_slice(body);
        out.resize(out.len().div_ceil(512) * 512, 0);
    }
    out.resize(out.len() + 1024, 0);
    out
}

/// La nota c'era, l'import la sostituisce, e la ricevuta che lo prova non si
/// salva. L'import si ferma prima di toccarla. Se l'errore diventasse un avviso
/// del rapporto, la nota passerebbe per mai toccata e la copia di prima si
/// butterebbe.
#[test]
fn una_ricevuta_che_non_si_salva_non_fa_perdere_il_testo_di_prima() {
    let markdown: &[(&str, &[u8])] = &[("Nota.md", b"testo importato\n")];
    let cases: Vec<(Box<dyn ImportProvider>, &str, Vec<u8>)> = vec![
        (
            Box::new(TomboyImport),
            "a.note",
            b"<note version=\"0.3\" xmlns=\"http://beatniksoftware.com/tomboy\"><title>Nota</title><text xml:space=\"preserve\"><note-content version=\"0.1\">Nota\n\nimportato</note-content></text></note>".to_vec(),
        ),
        (
            Box::new(GenericXmlImport),
            "Nota.xml",
            b"<r><v>importato</v></r>".to_vec(),
        ),
        (
            Box::new(GenericXmlImport),
            "Nota.opml",
            b"<opml version=\"2.0\"><body><outline text=\"importato\"/></body></opml>".to_vec(),
        ),
        (
            Box::new(HtmlImport),
            "Nota.html",
            b"<html><body><p>importato</p></body></html>".to_vec(),
        ),
        (
            Box::new(JsonImport),
            "bear.json",
            br#"{"notes":[{"title":"Nota","text":"importato"}]}"#.to_vec(),
        ),
        (Box::new(CsvImport), "t.csv", b"title,n\nNota,1\n".to_vec()),
        (Box::<ArchiveImport>::default(), "a.zip", stored_zip(markdown)),
        (Box::<ArchiveImport>::default(), "a.tar", tar(markdown)),
    ];
    for (mut provider, name, bytes) in cases {
        let source = ImportSource::from_bytes(name, bytes);
        let request = ImportRequest::apply().on_conflict(ConflictPolicy::Replace);
        // Che nota scriverebbe: la si semina col testo della persona.
        let target = provider
            .import(&source, &ImportRequest::preview(), &mut MemoryHost::new())
            .unwrap_or_else(|e| panic!("{name}: {e}"))
            .documents[0]
            .doc
            .to_string();
        let mut host = MemoryHost::new().with_document(&target, "testo della persona\n");
        host.denies_write(&receipt_path("job", &target));
        StagingManifest::prepare("job", &source, &request, provider.as_mut(), &mut host, 42)
            .unwrap_or_else(|e| panic!("{name}: {e}"));

        migration::commit("job", provider.as_mut(), &mut host).unwrap_err();

        // Si ferma prima di scrivere: la nota è ancora quella, e l'import si
        // può rifare.
        assert_eq!(
            host.read_document(&DocId::new(target.as_str())).unwrap(),
            "testo della persona\n",
            "{name}"
        );
        assert_eq!(migration::status("job", &host).unwrap(), "staged", "{name}");
        assert_eq!(files(&host), [target], "{name}");
    }
}

/// Che cosa succede dopo che l'importer ha scritto.
#[derive(Clone, Copy, PartialEq)]
enum After {
    Nothing,
    /// La persona modifica la nota finita fuori dal piano.
    Edit,
    /// Fub si chiude di colpo.
    Crash,
}

fn table() -> ImportSource {
    ImportSource::from_bytes("t.csv", b"title,n\nNota,1\n".to_vec())
}

/// Il nome che il piano dà alla nota di [`table`].
fn planned() -> DocId {
    CsvImport
        .import(&table(), &ImportRequest::preview(), &mut MemoryHost::new())
        .unwrap()
        .documents[0]
        .doc
        .clone()
}

/// Il CSV di sempre, con un altro scrittore che prende il nome del
/// piano fra il controllo e la scrittura.
struct Overtaken(After);

impl ImportProvider for Overtaken {
    fn can_handle(&self, source: &ImportSource) -> bool {
        CsvImport.can_handle(source)
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let apply = request.mode == ImportMode::Apply;
        if apply {
            host.create_document(&planned(), "di un altro\n")?;
        }
        let report = CsvImport.import(source, request, host)?;
        if apply && self.0 == After::Edit {
            let doc = report.documents[0].doc.clone();
            let base = host.document_revision(&doc)?;
            host.write_document_bytes(&doc, b"poi la persona ci ha scritto\n", Some(base))?;
        }
        assert!(!(apply && self.0 == After::Crash), "Fub si chiude qui");
        Ok(report)
    }
}

fn overtaken(after: After, on_conflict: ConflictPolicy) -> (MemoryHost, Result<(), PluginError>) {
    let mut host = MemoryHost::new();
    let request = ImportRequest::apply().on_conflict(on_conflict);
    let mut provider = Overtaken(after);
    StagingManifest::prepare("job", &table(), &request, &mut provider, &mut host, 42).unwrap();
    let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        migration::commit("job", &mut provider, &mut host).map(|_| ())
    }))
    .unwrap_or(Ok(()));
    (host, outcome)
}

fn no_receipts(host: &MemoryHost) -> bool {
    host.data_list("imports/receipts/job").unwrap().is_empty()
}

/// Il nome del piano è stato preso: l'importer ne sceglie un altro, che il
/// registro non aveva. L'import torna indietro e toglie anche quella nota, con
/// la sua ricevuta.
#[test]
fn una_nota_scritta_fuori_dal_piano_si_toglie_col_ritorno_indietro() {
    let (host, outcome) = overtaken(After::Nothing, ConflictPolicy::Rename);
    outcome.unwrap_err();
    assert_eq!(migration::status("job", &host).unwrap(), "staged");
    assert_eq!(files(&host), [planned().to_string()]);
    assert_eq!(host.read_document(&planned()).unwrap(), "di un altro\n");
    assert!(no_receipts(&host));
}

/// Dopo una chiusura improvvisa il ritorno indietro si ferma finché la nota di
/// un altro sta sul nome del piano; tolta quella, trova dalla sua ricevuta la
/// nota finita fuori dal piano.
#[test]
fn dopo_una_chiusura_improvvisa_prima_si_sistema_la_nota_di_un_altro() {
    let (mut host, _) = overtaken(After::Crash, ConflictPolicy::Rename);
    assert_eq!(files(&host).len(), 2);
    assert_eq!(
        migration::status("job", &host).unwrap(),
        "recovery_required"
    );
    // Quella col nome del piano è di un altro, e niente prova di chi sia: la
    // persona la sposta.
    assert!(migration::rollback("job", &mut host).is_err());
    assert_eq!(files(&host).len(), 2, "tutto o niente");
    host.trash_document(&planned()).unwrap();
    migration::rollback("job", &mut host).unwrap();
    assert!(files(&host).is_empty(), "{:?}", files(&host));
    assert!(no_receipts(&host));
}

/// La ricevuta di una nota fuori dal piano non si salva: la nota non resta nel
/// vault senza che nessuno la nomini.
#[test]
fn senza_ricevuta_una_nota_fuori_dal_piano_non_resta() {
    let (host, _) = overtaken(After::Crash, ConflictPolicy::Rename);
    let off_plan = files(&host)
        .into_iter()
        .find(|doc| *doc != planned().to_string())
        .unwrap();
    let mut host = MemoryHost::new();
    host.denies_write(&receipt_path("job", &off_plan));
    let request = ImportRequest::apply().on_conflict(ConflictPolicy::Rename);
    let mut provider = Overtaken(After::Nothing);
    StagingManifest::prepare("job", &table(), &request, &mut provider, &mut host, 42).unwrap();
    migration::commit("job", &mut provider, &mut host).unwrap_err();
    assert_eq!(files(&host), [planned().to_string()]);
}

/// Fub si chiude fra la nota fuori dal piano e la sua ricevuta.
struct HalfWritten;

impl ImportProvider for HalfWritten {
    fn can_handle(&self, _: &ImportSource) -> bool {
        true
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        if request.mode != ImportMode::Apply {
            return CsvImport.import(source, request, host);
        }
        let doc = DocId::new("Altra.md");
        receipts::intend(host, request, &doc, b"importata\n")?;
        host.create_document(&doc, "importata\n")?;
        panic!("Fub si chiude qui");
    }
}

fn half_written() -> MemoryHost {
    let mut host = MemoryHost::new();
    let request = ImportRequest::apply();
    let mut provider = HalfWritten;
    StagingManifest::prepare("job", &table(), &request, &mut provider, &mut host, 42).unwrap();
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        migration::commit("job", &mut provider, &mut host)
    }))
    .unwrap_err();
    assert_eq!(files(&host), ["Altra.md"]);
    host
}

#[test]
fn una_nota_scritta_a_meta_si_toglie_se_ha_ancora_i_nostri_byte() {
    let mut host = half_written();
    migration::rollback("job", &mut host).unwrap();
    assert!(files(&host).is_empty());
    assert!(no_receipts(&host));

    // Tolta dalla persona: niente da fare, e niente da dire.
    let mut host = half_written();
    host.trash_document(&DocId::new("Altra.md")).unwrap();
    migration::rollback("job", &mut host).unwrap();

    // Con altri byte non si sa di chi sia: resta, e l'errore la nomina.
    let mut host = half_written();
    let doc = DocId::new("Altra.md");
    let base = host.document_revision(&doc).unwrap();
    host.write_document_bytes(&doc, b"della persona\n", Some(base))
        .unwrap();
    let error = migration::rollback("job", &mut host).unwrap_err();
    assert!(format!("{error:?}").contains("Altra.md"), "{error:?}");
    assert_eq!(host.read_document(&doc).unwrap(), "della persona\n");
}

/// Una ricevuta rimasta da un ritorno indietro interrotto non è di questa
/// importazione: la nota che nomina è della persona, che ci sia ancora o no.
#[test]
fn una_ricevuta_rimasta_non_entra_nell_importazione_dopo() {
    let mine = "Mia.md";
    let leftover = |host: &mut MemoryHost| {
        let receipt = serde_json::json!({
            "doc": mine,
            "revision": fub_abi::edit::Revision::of("mia\n").0,
        });
        host.data_write(
            &receipt_path("job", mine),
            &serde_json::to_vec(&receipt).unwrap(),
        )
        .unwrap();
    };
    for (present, after_commit) in [(false, false), (true, false), (false, true), (true, true)] {
        let what = format!("nota presente: {present}, dopo il commit: {after_commit}");
        let mut host = MemoryHost::new();
        if present {
            host = host.with_document(mine, "mia\n");
        }
        if !after_commit {
            leftover(&mut host);
        }
        let request = ImportRequest::apply();
        StagingManifest::prepare("job", &table(), &request, &mut CsvImport, &mut host, 42).unwrap();
        let first = migration::commit("job", &mut CsvImport, &mut host)
            .unwrap_or_else(|e| panic!("{what}: {e}"));
        assert_eq!(files(&host).len(), 1 + usize::from(present), "{what}");
        if after_commit {
            leftover(&mut host);
        }
        // Ripeterlo rende lo stesso rapporto, senza altre scritture.
        let again = migration::commit("job", &mut CsvImport, &mut host).unwrap();
        assert_eq!(again.documents, first.documents, "{what}");
        migration::rollback("job", &mut host).unwrap_or_else(|e| panic!("{what}: {e}"));
        assert_eq!(files(&host).contains(&mine.to_string()), present, "{what}");
        assert_eq!(files(&host).len(), usize::from(present), "{what}");
        assert!(no_receipts(&host), "{what}");
    }
}

/// Se la persona ha già scritto in quella nota, il ritorno indietro non la
/// tocca e l'errore la nomina.
#[test]
fn una_nota_fuori_dal_piano_modificata_dopo_resta_e_l_errore_la_nomina() {
    let (host, outcome) = overtaken(After::Edit, ConflictPolicy::Rename);
    let error = outcome.unwrap_err();
    let off_plan = files(&host)
        .into_iter()
        .find(|doc| *doc != planned().to_string())
        .expect("la nota fuori dal piano");
    let named = error
        .message()
        .as_message()
        .and_then(|message| message.arg("doc").cloned());
    assert!(format!("{named:?}").contains(&off_plan), "{error:?}");
    assert_eq!(
        host.read_document(&DocId::new(off_plan.as_str())).unwrap(),
        "poi la persona ci ha scritto\n"
    );
    assert_eq!(
        migration::status("job", &host).unwrap(),
        "recovery_required"
    );
}

/// Con «sostituisci», una nota apparsa dopo l'anteprima non ha una copia di
/// prima: l'import non la copre.
#[test]
fn una_nota_apparsa_dopo_l_anteprima_non_si_sostituisce() {
    let (host, outcome) = overtaken(After::Nothing, ConflictPolicy::Replace);
    outcome.unwrap_err();
    assert_eq!(files(&host), [planned().to_string()]);
    assert_eq!(host.read_document(&planned()).unwrap(), "di un altro\n");
}

/// Un importer che scrive tante note, senza ricevute.
struct Many(usize);

impl ImportProvider for Many {
    fn can_handle(&self, _: &ImportSource) -> bool {
        true
    }

    fn import(
        &mut self,
        _: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let mut report = ImportReport::new(request.mode);
        for index in 0..self.0 {
            let doc = DocId::new(format!("{index}.md"));
            if request.mode == ImportMode::Apply {
                host.create_document(&doc, "x")?;
            }
            report.documents.push(ImportedDocument {
                doc,
                outcome: ImportOutcome::Created,
                entry: None,
            });
        }
        Ok(report)
    }
}

/// Un'importazione grande e riuscita resta fatta: il registro tiene più di
/// quanto l'anteprima accettata può chiedere, e si rilegge.
#[test]
fn un_importazione_grande_non_si_annulla_per_il_suo_registro() {
    let mut host = MemoryHost::new();
    let source = ImportSource::from_bytes("grande", b"x".to_vec());
    let mut provider = Many(6000);
    StagingManifest::prepare(
        "job",
        &source,
        &ImportRequest::apply(),
        &mut provider,
        &mut host,
        42,
    )
    .unwrap();
    migration::commit("job", &mut provider, &mut host).unwrap();
    assert_eq!(migration::status("job", &host).unwrap(), "committed");
    let saved = host
        .data_read("imports/commit-receipts/job.json")
        .unwrap()
        .unwrap();
    assert!(saved.len() > 1024 * 1024, "{}", saved.len());
    migration::rollback("job", &mut host).unwrap();
    assert!(files(&host).is_empty());
}

/// Un importer di terzi che, trovando il nome occupato, ne sostituisce un altro
/// che il piano non aveva.
struct OffPlanReplace;

impl ImportProvider for OffPlanReplace {
    fn can_handle(&self, _: &ImportSource) -> bool {
        true
    }

    fn import(
        &mut self,
        _: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let mut report = ImportReport::new(request.mode);
        let (doc, outcome) = match request.mode {
            ImportMode::Apply => ("Altra.md", ImportOutcome::Replaced),
            _ => ("Nota.md", ImportOutcome::Created),
        };
        let doc = DocId::new(doc);
        if request.mode == ImportMode::Apply {
            let base = host.document_revision(&doc)?;
            host.write_document_bytes(&doc, b"importata\n", Some(base))?;
        }
        report.documents.push(ImportedDocument {
            doc,
            outcome,
            entry: None,
        });
        Ok(report)
    }
}

/// Di una nota sostituita fuori dal piano non c'è una copia di prima: il
/// ritorno indietro non la cancella, si ferma e la nomina.
#[test]
fn una_nota_sostituita_fuori_dal_piano_non_si_cancella() {
    let mut host = MemoryHost::new().with_document("Altra.md", "prima\n");
    let mut provider = OffPlanReplace;
    let request = ImportRequest::apply();
    StagingManifest::prepare("job", &table(), &request, &mut provider, &mut host, 42).unwrap();
    let error = migration::commit("job", &mut provider, &mut host).unwrap_err();
    assert!(format!("{error:?}").contains("Altra.md"), "{error:?}");
    assert_eq!(files(&host), ["Altra.md"]);
    assert_eq!(
        migration::status("job", &host).unwrap(),
        "recovery_required"
    );
}

/// Un file rovinato in uno ZIP non ferma gli altri.
#[test]
fn un_file_rovinato_in_uno_zip_non_ferma_gli_altri() {
    let mut zip = stored_zip(&[("a.md", b"alfa\n"), ("b.md", b"beta\n")]);
    let at = zip.windows(4).position(|w| w == b"alfa").unwrap();
    zip[at] = b'A';
    let mut host = MemoryHost::new();
    let source = ImportSource::from_bytes("x.zip", zip);
    let report = ArchiveImport
        .import(&source, &ImportRequest::apply(), &mut host)
        .unwrap();
    assert_eq!(files(&host), ["b.md"]);
    let failed = |d: &&ImportedDocument| matches!(d.outcome, ImportOutcome::Failed(_));
    assert_eq!(report.documents.iter().filter(failed).count(), 1);
}

/// Un XML molto annidato con tanti testi: di ognuno la nota dice tutto il
/// percorso, quindi quello che si tiene ha un limite, e il rapporto lo dice.
#[test]
fn un_xml_troppo_lungo_si_tronca_e_lo_dice() {
    let names: Vec<String> = (0..200)
        .map(|at| format!("n{at}{}", "x".repeat(1000)))
        .collect();
    let mut deep: String = names.iter().map(|n| format!("<{n}>")).collect();
    deep.push_str(&"<a>v</a>".repeat(1000));
    deep.extend(names.iter().rev().map(|n| format!("</{n}>")));
    // Percorsi lunghi, e tante righe corte: conta ciò che si scrive.
    let short = format!("<r>{}</r>", "<a>v</a>".repeat(4_000_000));
    for xml in [deep, short] {
        let mut host = MemoryHost::new();
        let report = GenericXmlImport
            .import(
                &ImportSource::from_bytes("x.xml", xml.into_bytes()),
                &ImportRequest::apply(),
                &mut host,
            )
            .unwrap();
        let note = host.read_document(&report.documents[0].doc).unwrap();
        let limit = 32 * 1024 * 1024;
        assert!(note.len() > limit / 2, "{}", note.len());
        assert!(note.len() < limit + 1024, "{}", note.len());
        assert_eq!(report.log.len(), 1, "{:?}", report.log);
    }
}

/// Un id che non è di un'importazione non risponde come se lo fosse.
#[test]
fn un_id_di_lavoro_non_valido_si_rifiuta_ovunque() {
    let mut host = MemoryHost::new();
    for job in ["", "a/b", "a b"] {
        assert!(migration::status(job, &host).is_err(), "status {job:?}");
        assert!(
            migration::rollback(job, &mut host).is_err(),
            "rollback {job:?}"
        );
        assert!(
            migration::abandon(job, &mut host).is_err(),
            "abandon {job:?}"
        );
    }
}
