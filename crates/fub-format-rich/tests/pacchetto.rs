//! L'apertura di un documento come pacchetto per l'editor dei documenti
//! ([`fub_format_rich::open_package`]): un `.docx` è il suo pacchetto, con le
//! prove del codec Word; gli altri formati si convertono e restano in sola
//! lettura.

use crate::common::storie;

use std::path::PathBuf;

use fub_format_rich::projection::MissingWhat;
use fub_format_rich::{
    open_package, open_package_unremembered, open_unremembered, save_package, Codec, ReadOnly,
    RichError, Saved,
};
use wordcraft_doc::StoryRef;

fn corpus(path: &str) -> Vec<u8> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/corpus");
    std::fs::read(root.join(path)).unwrap()
}

#[test]
fn un_docx_scrivibile_è_il_suo_pacchetto() {
    let file = storie::original();
    let opened = open_package(Codec::Docx, &file).unwrap();
    assert_eq!(opened.converted, None, "un .docx non si copia");
    assert_eq!(opened.readonly, None);
    assert!(!opened.body_only);
    assert!(opened.missing.is_empty());
    // Ciò che il pacchetto dice si salva: lo stesso pacchetto non cambia niente.
    assert_eq!(
        save_package(Codec::Docx, &file, &file).unwrap(),
        Saved::Unchanged
    );
}

#[test]
fn la_sola_lettura_del_pacchetto_è_quella_della_superficie() {
    // Per ogni .docx del corpus che la superficie apre, il pacchetto dice la
    // stessa sola lettura, a meno di quella che viene dalla proiezione.
    for name in [
        "docx/protetto.docx",
        "docx/revisioni-formato.docx",
        "docx/commenti.docx",
        "docx/senza-perdite.docx",
        "docx/altchunk.docx",
        "docx/oggetti.docx",
    ] {
        let bytes = corpus(name);
        let surface = open_unremembered(Codec::Docx, &bytes).unwrap().readonly;
        let package = open_package_unremembered(Codec::Docx, &bytes).unwrap();
        let expected = surface.filter(|reason| *reason != ReadOnly::Projection);
        assert_eq!(package.readonly, expected, "{name}");
    }
}

#[test]
fn un_docx_protetto_o_con_revisioni_di_formato_non_si_salva() {
    let protected = open_package(Codec::Docx, &corpus("docx/protetto.docx")).unwrap();
    assert_eq!(protected.readonly, Some(ReadOnly::Protected));
    let revisions = open_package(Codec::Docx, &corpus("docx/revisioni-formato.docx")).unwrap();
    assert_eq!(revisions.readonly, Some(ReadOnly::Revisions));
    assert!(
        revisions
            .missing
            .iter()
            .any(|missing| missing.what == MissingWhat::Format),
        "{:?}",
        revisions.missing
    );
}

/// Un `.rtf` dice la sua lingua con `\deflang` (l'id di Windows: 1040 è
/// l'italiano): il pacchetto la porta, e con lei il controllo ortografico.
/// Senza, o con una che la tabella non conosce, resta quella del modello.
#[test]
fn un_rtf_porta_la_sua_lingua() {
    let italiano =
        br"{\rtf1\ansi\deff0\deflang1040{\fonttbl{\f0 Calibri;}} Elenco delle opere\par}";
    let opened = open_package(Codec::Rtf, italiano).unwrap();
    assert_eq!(opened.lang.as_deref(), Some("it-IT"));
    let converted = Codec::Docx.read(&opened.converted.unwrap()).unwrap();
    assert_eq!(converted.styles.default_chr.lang.as_deref(), Some("it-IT"));
    let senza = open_package(Codec::Rtf, br"{\rtf1\ansi Elenco\par}").unwrap();
    assert_eq!(senza.lang.as_deref(), Some("en-US"));
}

#[test]
fn un_importato_si_converte_e_resta_in_sola_lettura() {
    for (codec, name) in [
        (Codec::Rtf, "rtf/semplice.rtf"),
        (Codec::Doc, "doc/semplice.doc"),
        (Codec::Odt, "odt/semplice.odt"),
    ] {
        let bytes = corpus(name);
        let opened = open_package(codec, &bytes).unwrap();
        assert_eq!(opened.readonly, Some(ReadOnly::Import), "{name}");
        let converted = opened.converted.expect(name);
        // Il pacchetto è un .docx che il codec Word legge, con lo stesso testo
        // che l'importatore ha letto dal file.
        let package = Codec::Docx.read(&converted).unwrap();
        let file = codec.read(&bytes).unwrap();
        assert_eq!(
            package.plain_text(StoryRef::Body),
            file.plain_text(StoryRef::Body),
            "{name}"
        );
        // Il file non si scrive dal pacchetto.
        assert!(
            matches!(
                save_package(codec, &bytes, &converted),
                Err(RichError::ReadOnly(ReadOnly::Import) | RichError::NoWriter(_))
            ),
            "{name}"
        );
    }
}

#[test]
fn un_file_che_non_si_legge_non_si_apre() {
    let error = open_package(Codec::Docx, &corpus("docx/ostile-troncato.docx")).unwrap_err();
    assert!(matches!(error, RichError::Codec(_)), "{error:?}");
}
