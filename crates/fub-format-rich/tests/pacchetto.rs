//! L'apertura di un documento come pacchetto per l'editor dei documenti
//! ([`fub_format_rich::open_package`]): un `.docx` è il suo pacchetto, con le
//! prove del codec Word; gli altri formati si convertono e restano in sola
//! lettura.

use crate::common::storie;

use std::path::PathBuf;
use std::sync::Arc;

use fub_format_rich::projection::MissingWhat;
use fub_format_rich::{
    open_package, open_package_unremembered, open_unremembered, save_package, Codec, ReadOnly,
    RichError, Saved,
};
use wordcraft_doc::{Block, CharProps, StoryRef};

fn corpus(path: &str) -> Vec<u8> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/corpus");
    std::fs::read(root.join(path)).unwrap()
}

/// I `.docx` del corpus che si aprono scrivibili.
fn writable() -> Vec<(String, Vec<u8>)> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/corpus/docx");
    let mut files: Vec<(String, Vec<u8>)> = std::fs::read_dir(root)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .filter(|name| name.ends_with(".docx"))
        .map(|name| (corpus(&format!("docx/{name}")), name))
        .filter(|(bytes, _)| {
            open_package_unremembered(Codec::Docx, bytes).is_ok_and(|o| o.readonly.is_none())
        })
        .map(|(bytes, name)| (name, bytes))
        .collect();
    files.sort();
    assert!(files.len() >= 14, "scrivibili: {}", files.len());
    files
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

/// Il pacchetto che l'editor scrive senza modifiche è il documento del file:
/// ciò che il codec mette di suo in ogni pacchetto (la tabella dei caratteri
/// di un file che non ne ha, le impostazioni riscritte, il segno sugli stili
/// predefiniti, l'id dei commenti) non è una modifica di chi scrive.
#[test]
fn un_pacchetto_scritto_senza_modifiche_non_cambia_il_file() {
    let mut failed = Vec::new();
    for (name, file) in writable() {
        let package = storie::worker(&file, |_| {});
        match save_package(Codec::Docx, &file, &package) {
            Ok(Saved::Unchanged) => {}
            Ok(Saved::Bytes(out)) => {
                failed.push(format!("{name}: cambia {:?}", storie::changed(&file, &out)));
            }
            Err(error) => failed.push(format!("{name}: {error:?}")),
        }
    }
    assert!(failed.is_empty(), "{failed:#?}");
}

/// Una parola in più cambia soltanto il testo: ogni altra parte resta i byte
/// del file e nessuna si aggiunge, anche nei file che si salvano soltanto per
/// innesto.
#[test]
fn una_parola_nel_pacchetto_cambia_soltanto_il_testo() {
    let mut failed = Vec::new();
    for (name, file) in writable() {
        let document = Codec::Docx.read(&file).unwrap();
        let written = (0..document.body.len())
            .filter(|at| (document.body[*at].as_para()).is_some_and(|p| !p.text.is_empty()))
            .find_map(|at| {
                let package = storie::worker(&file, |d| {
                    let Block::Para(paragraph) = Arc::make_mut(&mut d.body[at]) else {
                        unreachable!()
                    };
                    paragraph
                        .insert_text(0, "Fub ", &CharProps::default())
                        .unwrap();
                });
                match save_package(Codec::Docx, &file, &package) {
                    // Un blocco chiuso resta com'è: vale il primo che si scrive.
                    Err(RichError::Locked(Some(_))) => None,
                    other => Some(other),
                }
            });
        match written {
            Some(Ok(Saved::Bytes(out))) => {
                let changed: Vec<String> = storie::changed(&file, &out).into_iter().collect();
                let text = Codec::Docx.read(&out).unwrap().plain_text(StoryRef::Body);
                if changed != ["word/document.xml"] || !text.contains("Fub ") {
                    failed.push(format!("{name}: cambia {changed:?}"));
                }
            }
            other => failed.push(format!("{name}: {other:?}")),
        }
    }
    assert!(failed.is_empty(), "{failed:#?}");
}

/// Un `.docx` con un paragrafo vuoto, `AAA`, un paragrafo che porta soltanto
/// un oggetto incorporato (che il lettore non vede e quindi nel modello vale
/// quanto il paragrafo vuoto) e `BBB`, chiuso da commento e nota del file di
/// prova.
fn file_con_oggetto() -> Vec<u8> {
    let body = format!(
        r#"<w:p/><w:p><w:r><w:t>AAA</w:t></w:r></w:p><w:p><w:r><w:object w:dxaOrig="1440" w:dyaOrig="1440"/></w:r></w:p><w:p><w:r><w:t>BBB</w:t></w:r></w:p>{}{}"#,
        storie::COMMENTED,
        storie::NOTED
    );
    storie::file(&body, storie::HEADER)
}

/// Un paragrafo che porta soltanto un oggetto incorporato resta al suo posto
/// fra `AAA` e `BBB` quando cambia il testo dopo, senza saltare sul paragrafo
/// vuoto in cima al documento.
#[test]
fn un_oggetto_incorporato_resta_al_suo_posto() {
    let file = file_con_oggetto();
    let package = storie::worker(&file, |d| {
        let Block::Para(paragraph) = Arc::make_mut(&mut d.body[3]) else {
            unreachable!()
        };
        assert_eq!(paragraph.text, "BBB");
        paragraph
            .insert_text(0, "Fub ", &CharProps::default())
            .unwrap();
    });
    let Saved::Bytes(out) = save_package(Codec::Docx, &file, &package).unwrap() else {
        panic!("il salvataggio non ha scritto");
    };
    let xml = storie::text(&out, "word/document.xml");
    let aaa = xml.find("AAA").expect("AAA nel documento");
    let object = xml.find("<w:object").expect("oggetto nel documento");
    let fub = xml.find("Fub").expect("testo aggiunto nel documento");
    assert!(aaa < object && object < fub, "{xml}");
    assert_eq!(xml.matches("<w:object").count(), 1, "{xml}");
}

/// Se l'editor toglie il paragrafo chiuso con l'oggetto incorporato, il
/// salvataggio si ferma invece di spostarlo su un altro paragrafo vuoto.
#[test]
fn un_oggetto_tolto_ferma_il_salvataggio() {
    let file = file_con_oggetto();
    let package = storie::worker(&file, |d| {
        d.body.remove(2);
    });
    assert_eq!(
        save_package(Codec::Docx, &file, &package),
        Err(RichError::Locked(Some(2)))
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

/// Prima la protezione, che è di chi l'ha scritto; le revisioni che Fub non
/// riscrive si dicono in più, solo se ci sono. In nessuno dei due casi si salva.
#[test]
fn un_docx_protetto_dice_prima_la_protezione_e_poi_le_revisioni() {
    let plain = open_package_unremembered(Codec::Docx, &corpus("docx/protetto.docx")).unwrap();
    assert!(plain.missing.is_empty(), "{:?}", plain.missing);

    let tracked = corpus("docx/revisioni-formato.docx");
    let mut document = Codec::Docx.read(&tracked).unwrap();
    document.settings.protection = Some("readOnly".into());
    let both = Codec::Docx.write(&document).unwrap();
    let opened = open_package_unremembered(Codec::Docx, &both).unwrap();
    assert_eq!(opened.readonly, Some(ReadOnly::Protected));
    let revisions = open_package_unremembered(Codec::Docx, &tracked).unwrap();
    assert!(!revisions.missing.is_empty());
    assert_eq!(opened.missing, revisions.missing);
    assert_eq!(
        open_unremembered(Codec::Docx, &both).unwrap().readonly,
        Some(ReadOnly::Protected)
    );

    // Né con un pacchetto cambiato, né con uno a cui si è tolta la protezione.
    for package in [&both, &tracked] {
        assert!(matches!(
            save_package(Codec::Docx, &both, package),
            Err(RichError::ReadOnly(ReadOnly::Protected))
        ));
    }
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
