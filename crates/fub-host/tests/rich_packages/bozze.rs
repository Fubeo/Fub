//! **Le bozze del pacchetto attraverso l'host vero**: il buffer di crash
//! dell'editor dei documenti. Il pacchetto torna com'è andato, con la sua
//! base; il tetto lascia la bozza di prima; una bozza che non si legge si
//! sposta a parte e non si cancella; una dell'editor di prima, che scriveva
//! la proiezione, si legge convertita.

use super::*;

const MAX: usize = fub_host::document_package::DRAFT_PACKAGE_MAX_BYTES as usize;

fn lettera() -> DocId {
    DocId::new("Lettera.docx")
}

impl Vault {
    fn save_draft(&self, base: &Revision, package: &[u8]) -> Result<(), PackageFailure> {
        self.host
            .save_document_draft(None, &lettera(), base, package)
    }

    fn read_draft(&self) -> Result<Option<fub_host::DraftPackage>, PackageFailure> {
        self.host.read_document_draft_package(None, &lettera())
    }

    /// I testi delle bozze sul disco, orfane comprese.
    fn drafts_on_disk(&self) -> Vec<(String, String)> {
        let dir = fub_kernel::drafts::drafts_dir(&self.root);
        let mut out: Vec<(String, String)> = std::fs::read_dir(&dir)
            .map(|entries| {
                entries
                    .map(|entry| {
                        let path = entry.unwrap().path();
                        let name = path.file_name().unwrap().to_string_lossy().into_owned();
                        (name, std::fs::read_to_string(&path).unwrap_or_default())
                    })
                    .collect()
            })
            .unwrap_or_default();
        out.sort();
        out
    }
}

#[test]
fn il_pacchetto_della_bozza_torna_com_era_con_la_sua_base() {
    let vault = Vault::with(&[]);
    assert_eq!(vault.read_draft().unwrap(), None, "nessuna bozza");
    let (revision, _) = vault.meta("Lettera.docx");
    let first = with_paragraphs(&vault.on_disk("Lettera.docx"), &["Cara Anna,", "prima."]);
    let second = with_paragraphs(&vault.on_disk("Lettera.docx"), &["Cara Anna,", "dopo."]);

    vault.save_draft(&revision, &first).unwrap();
    vault.save_draft(&revision, &second).unwrap();
    let draft = vault.read_draft().unwrap().expect("la bozza c'è");
    assert_eq!(draft.bytes, second, "l'ultima bozza, byte per byte");
    assert_eq!(draft.base, revision);
    assert!(draft.at > 0);
    // Il file non si tocca.
    assert_eq!(
        texts(&vault.on_disk("Lettera.docx")),
        ["Cara Anna,", "ti scrivo."]
    );
}

#[test]
fn oltre_il_tetto_resta_la_bozza_di_prima() {
    let vault = Vault::with(&[]);
    let (revision, _) = vault.meta("Lettera.docx");
    let kept = with_paragraphs(&vault.on_disk("Lettera.docx"), &["Tenuta."]);
    vault.save_draft(&revision, &kept).unwrap();

    let error = package_error(vault.save_draft(&revision, &vec![0u8; MAX + 1]));
    assert_eq!(error, DocumentPackageError::TooLarge { limit: MAX as u32 });
    assert_eq!(vault.read_draft().unwrap().unwrap().bytes, kept);
}

#[test]
fn una_bozza_di_una_versione_più_nuova_si_sposta_a_parte() {
    let vault = Vault::with(&[]);
    let (revision, _) = vault.meta("Lettera.docx");
    let newer = "fub-docx-pacchetto 2\nUEsDBA==";
    vault
        .host
        .save_draft(None, &lettera(), newer, Some(revision), None)
        .unwrap();

    assert_eq!(vault.read_draft().unwrap(), None, "non si offre");
    let on_disk = vault.drafts_on_disk();
    assert_eq!(on_disk.len(), 1, "{on_disk:?}");
    assert!(on_disk[0].0.contains("recovery"), "{on_disk:?}");
    assert!(
        on_disk[0].1.contains("fub-docx-pacchetto 2"),
        "il testo resta intero"
    );
    assert_eq!(vault.read_draft().unwrap(), None);
}

#[test]
fn una_bozza_che_non_si_legge_si_sposta_a_parte_e_lo_dice() {
    let vault = Vault::with(&[]);
    let (revision, _) = vault.meta("Lettera.docx");
    for broken in ["fub-docx-pacchetto 1\n!!non base64!!", "testo qualsiasi"] {
        vault
            .host
            .save_draft(None, &lettera(), broken, Some(revision.clone()), None)
            .unwrap();
        assert_eq!(
            package_error(vault.read_draft()),
            DocumentPackageError::UnreadablePackage
        );
        // Spostata, non cancellata: la seconda lettura non la vede più.
        assert_eq!(vault.read_draft().unwrap(), None);
    }
    let on_disk = vault.drafts_on_disk();
    assert_eq!(on_disk.len(), 2, "{on_disk:?}");
    assert!(on_disk
        .iter()
        .any(|(_, text)| text.contains("!!non base64!!")));
    assert!(on_disk
        .iter()
        .any(|(_, text)| text.contains("testo qualsiasi")));
}

#[test]
fn una_bozza_senza_base_si_sposta_a_parte() {
    let vault = Vault::with(&[]);
    let (revision, _) = vault.meta("Lettera.docx");
    let package = vault.on_disk("Lettera.docx");
    vault.save_draft(&revision, &package).unwrap();
    // La stessa bozza riscritta senza base, come la scriveva la sessione per
    // un documento mai salvato.
    let text = vault.drafts_on_disk()[0].1.clone();
    let text: serde_json::Value = serde_json::from_str(&text).unwrap();
    vault
        .host
        .save_draft(None, &lettera(), text["text"].as_str().unwrap(), None, None)
        .unwrap();
    assert_eq!(
        package_error(vault.read_draft()),
        DocumentPackageError::UnreadablePackage
    );
    assert_eq!(vault.drafts_on_disk().len(), 1, "resta, a parte");
}

#[test]
fn una_bozza_dell_editor_di_prima_si_legge_convertita() {
    let vault = Vault::with(&[]);
    let (revision, _) = vault.meta("Lettera.docx");
    let bytes = vault.on_disk("Lettera.docx");
    let mut projection = Projection::from_json(
        &fub_format_rich::open(Codec::Docx, &bytes)
            .unwrap()
            .projection,
    )
    .unwrap();
    projection.blocks = vec![paragraph("Cara Anna,"), paragraph("ti scrivevo prima.")];
    vault
        .host
        .save_draft(
            None,
            &lettera(),
            &projection.to_json().unwrap(),
            Some(revision.clone()),
            None,
        )
        .unwrap();

    let draft = vault.read_draft().unwrap().expect("convertita");
    assert_eq!(draft.base, revision);
    assert_eq!(texts(&draft.bytes), ["Cara Anna,", "ti scrivevo prima."]);
    // La bozza di prima resta dov'è finché la sessione non ne scrive una nuova.
    assert_eq!(vault.drafts_on_disk().len(), 1);
    assert_eq!(
        texts(&vault.on_disk("Lettera.docx")),
        ["Cara Anna,", "ti scrivo."]
    );
}

#[test]
fn una_bozza_dell_editor_di_prima_su_un_odt_diventa_un_docx() {
    let vault = Vault::with(&[("Verbale.odt", odt())]);
    let id = DocId::new("Verbale.odt");
    let (revision, _) = vault.meta("Verbale.odt");
    let opened = fub_format_rich::open(Codec::Odt, &vault.on_disk("Verbale.odt")).unwrap();
    assert_eq!(opened.readonly, None, "l'editor di prima scriveva gli .odt");
    let mut projection = Projection::from_json(&opened.projection).unwrap();
    projection.blocks = vec![paragraph("Verbale"), paragraph("Assente Bruno.")];
    vault
        .host
        .save_draft(
            None,
            &id,
            &projection.to_json().unwrap(),
            Some(revision),
            None,
        )
        .unwrap();
    let draft = vault
        .host
        .read_document_draft_package(None, &id)
        .unwrap()
        .expect("convertita");
    assert_eq!(texts(&draft.bytes), ["Verbale", "Assente Bruno."]);
    assert_eq!(vault.on_disk("Verbale.odt"), odt(), "il file non si tocca");
}

/// L'editor di prima apriva gli .rtf in sola lettura e non ne scriveva
/// bozze: una che c'è lo stesso non si applica, e resta a parte intera.
#[test]
fn una_bozza_dell_editor_di_prima_su_un_rtf_si_sposta_a_parte() {
    let vault = Vault::with(&[("Verbale.rtf", rtf())]);
    let id = DocId::new("Verbale.rtf");
    let (revision, _) = vault.meta("Verbale.rtf");
    let opened = fub_format_rich::open(Codec::Rtf, &vault.on_disk("Verbale.rtf")).unwrap();
    let mut projection = Projection::from_json(&opened.projection).unwrap();
    projection.blocks = vec![paragraph("Verbale"), paragraph("Assente Bruno.")];
    let text = projection.to_json().unwrap();
    vault
        .host
        .save_draft(None, &id, &text, Some(revision), None)
        .unwrap();

    assert_eq!(
        package_error(vault.host.read_document_draft_package(None, &id)),
        DocumentPackageError::UnreadablePackage
    );
    let on_disk = vault.drafts_on_disk();
    assert_eq!(on_disk.len(), 1, "{on_disk:?}");
    assert!(on_disk[0].0.contains("recovery"), "{on_disk:?}");
    assert!(
        on_disk[0].1.contains("Assente Bruno."),
        "la bozza resta intera"
    );
}

#[test]
fn una_bozza_dell_editor_di_prima_su_un_file_che_non_si_apre_più_si_sposta_a_parte() {
    let vault = Vault::with(&[]);
    let (revision, _) = vault.meta("Lettera.docx");
    let bytes = vault.on_disk("Lettera.docx");
    let projection = fub_format_rich::open(Codec::Docx, &bytes)
        .unwrap()
        .projection;
    vault
        .host
        .save_draft(None, &lettera(), &projection, Some(revision), None)
        .unwrap();
    std::fs::write(vault.root.join("Lettera.docx"), b"non uno zip").unwrap();

    assert_eq!(
        package_error(vault.read_draft()),
        DocumentPackageError::UnreadablePackage
    );
    let on_disk = vault.drafts_on_disk();
    assert_eq!(on_disk.len(), 1, "{on_disk:?}");
    assert!(on_disk[0].0.contains("recovery"), "{on_disk:?}");
    assert!(
        on_disk[0].1.contains("fub-rich"),
        "la proiezione resta intera"
    );
}
