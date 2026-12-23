//! La corrispondenza fra un `.odt` e il pacchetto Word in cui si apre: i casi
//! buoni, e quelli in cui deve dire di no. Il giro su tutto il corpus è in
//! `corpus.rs` (la voce `corrispondenza` degli esiti attesi).

use std::io::{Cursor, Write};

use fub_format_rich::corrispondenza::{
    corrispondenza, corrispondenza_con, Cella, Coppia, Esito, Motivo, Origine,
};
use fub_format_rich::projection::AtomKind;
use fub_format_rich::{Codec, ReadOnly};

const SPAZI: &str = "xmlns:office=\"urn:oasis:names:tc:opendocument:xmlns:office:1.0\" \
    xmlns:style=\"urn:oasis:names:tc:opendocument:xmlns:style:1.0\" \
    xmlns:text=\"urn:oasis:names:tc:opendocument:xmlns:text:1.0\" \
    xmlns:table=\"urn:oasis:names:tc:opendocument:xmlns:table:1.0\" \
    xmlns:draw=\"urn:oasis:names:tc:opendocument:xmlns:drawing:1.0\" \
    xmlns:svg=\"urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0\" \
    xmlns:dc=\"http://purl.org/dc/elements/1.1/\" \
    xmlns:loext=\"urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0\" \
    xmlns:xlink=\"http://www.w3.org/1999/xlink\" \
    xmlns:fo=\"urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0\" \
    office:version=\"1.3\"";

/// Un `.odt` minimo con questo corpo.
pub fn odt(corpo: &str) -> Vec<u8> {
    odt_con("", corpo)
}

/// Un `.odt` minimo con questi stili automatici e questo corpo.
pub fn odt_con(stili: &str, corpo: &str) -> Vec<u8> {
    let content = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<office:document-content {SPAZI}>\
         <office:automatic-styles>{stili}</office:automatic-styles><office:body><office:text>{corpo}</office:text></office:body>\
         </office:document-content>"
    );
    let manifest = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<manifest:manifest \
         xmlns:manifest=\"urn:oasis:names:tc:opendocument:xmlns:manifest:1.0\">\
         <manifest:file-entry manifest:full-path=\"/\" \
         manifest:media-type=\"application/vnd.oasis.opendocument.text\"/></manifest:manifest>";
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (nome, dati) in [
        ("mimetype", "application/vnd.oasis.opendocument.text"),
        ("content.xml", &content),
        ("META-INF/manifest.xml", manifest),
    ] {
        let opzioni = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        zip.start_file(nome, opzioni).unwrap();
        zip.write_all(dati.as_bytes()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// Il pacchetto Word in cui si apre un `.odt` con questo corpo.
fn pacchetto(corpo: &str) -> Vec<u8> {
    let letto = Codec::Odt.read(&odt(corpo)).unwrap();
    Codec::Docx.write(&letto).unwrap()
}

fn completa(corpo: &str) -> Vec<Coppia> {
    match corrispondenza(&odt(corpo)).unwrap() {
        Esito::Completa(coppie) => coppie,
        Esito::SolaLettura(motivo) => panic!("{motivo:?}"),
    }
}

/// Il motivo del rifiuto fra un `.odt` e il pacchetto di un altro corpo.
fn rifiuto(nell_odt: &str, nel_pacchetto: &str) -> Motivo {
    match corrispondenza_con(&odt(nell_odt), &pacchetto(nel_pacchetto)).unwrap() {
        Esito::Completa(coppie) => panic!("accoppiati: {coppie:?}"),
        Esito::SolaLettura(motivo) => motivo,
    }
}

fn p(testi: &[&str]) -> String {
    testi
        .iter()
        .map(|t| format!("<text:p>{t}</text:p>"))
        .collect()
}

fn origini(coppie: &[Coppia]) -> Vec<Origine> {
    coppie.iter().map(|c| c.origine).collect()
}

#[test]
fn paragrafi_uguali_e_vuoti_si_accoppiano_nell_ordine() {
    let coppie = completa(&p(&["a", "a", "", "", "a", ""]));
    let attese: Vec<_> = (0..6).map(Origine::Blocco).collect();
    assert_eq!(origini(&coppie), attese);
}

#[test]
fn un_paragrafo_uguale_in_più_è_ambiguo() {
    let motivo = Motivo::Ambiguo {
        docx: vec![2],
        odt: vec![2],
    };
    assert_eq!(
        rifiuto(&p(&["a", "a", "a", "b"]), &p(&["a", "a", "b"])),
        motivo
    );
    assert_eq!(
        rifiuto(&p(&["a", "a", "b"]), &p(&["a", "a", "a", "b"])),
        motivo
    );
}

#[test]
fn un_paragrafo_vuoto_in_più_è_ambiguo_fra_i_vuoti() {
    assert_eq!(
        rifiuto(&p(&["a", "", "", "b"]), &p(&["a", "", "b"])),
        Motivo::Ambiguo {
            docx: vec![2],
            odt: vec![2]
        }
    );
    // Accanto a niente di uguale si sa quale manca, ed è un no lo stesso.
    assert_eq!(
        rifiuto(&p(&["a", "", "b"]), &p(&["a", "b"])),
        Motivo::SoloOdt { odt: vec![1] }
    );
}

#[test]
fn un_blocco_che_un_lato_solo_vede() {
    assert_eq!(
        rifiuto(&p(&["a", "solo qui", "b"]), &p(&["a", "b"])),
        Motivo::SoloOdt { odt: vec![1] }
    );
    assert_eq!(
        rifiuto(&p(&["a", "b"]), &p(&["a", "solo qui", "b"])),
        Motivo::SoloDocx { docx: vec![1] }
    );
    assert_eq!(
        rifiuto(&p(&["a"]), &p(&["a", "in fondo"])),
        Motivo::SoloDocx { docx: vec![1] }
    );
}

#[test]
fn testi_diversi_non_si_accoppiano_mai() {
    assert_eq!(
        rifiuto(&p(&["a", "uno", "b"]), &p(&["a", "due", "b"])),
        Motivo::Testo {
            docx: vec![1],
            odt: vec![1]
        }
    );
    assert_eq!(
        rifiuto(&p(&["uno", "due"]), &p(&["due", "uno"])),
        Motivo::SoloDocx { docx: vec![0] }
    );
}

#[test]
fn lo_stesso_testo_con_un_altra_struttura_non_si_accoppia() {
    let motivo = Motivo::Struttura {
        docx: vec![0],
        odt: vec![0],
    };
    assert_eq!(
        rifiuto("<text:h text:outline-level=\"1\">a</text:h>", &p(&["a"])),
        motivo
    );
    let una = "<table:table><table:table-column/><table:table-row><table:table-cell>\
        <text:p>a</text:p></table:table-cell></table:table-row></table:table><text:p>b</text:p>";
    assert_eq!(rifiuto(una, &p(&["a", "b"])), motivo);
}

#[test]
fn una_tabella_si_accoppia_cella_per_cella() {
    let corpo = "<table:table><table:table-column table:number-columns-repeated=\"2\"/>\
        <table:table-row><table:table-cell table:number-rows-spanned=\"2\"><text:p>alta</text:p>\
        </table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row>\
        <table:table-row><table:covered-table-cell/><table:table-cell/></table:table-row>\
        </table:table>";
    let coppie = completa(&format!("{corpo}<text:p>dopo</text:p>"));
    assert_eq!(origini(&coppie), [Origine::Blocco(0), Origine::Blocco(1)]);
    let righe = &coppie[0].righe;
    assert!(matches!(
        &righe[0][..],
        [Cella::Vera(0, _), Cella::Vera(1, _)]
    ));
    let [Cella::Coperta, Cella::Vera(0, vuota)] = &righe[1][..] else {
        panic!("{righe:?}");
    };
    assert_eq!(origini(vuota), [Origine::Aggiunto]);
    // Una cella che cambia testo porta il suo posto.
    let altra = corpo.replace(">b<", ">c<");
    assert_eq!(
        rifiuto(corpo, &altra),
        Motivo::Testo {
            docx: vec![0],
            odt: vec![0]
        }
    );
}

#[test]
fn gli_oggetti_si_accoppiano_per_nome_e_per_punto() {
    let corpo = "<text:p>un <text:bookmark text:name=\"qui\"/>punto e \
        <text:bookmark-start text:name=\"x\"/>un tratto<text:bookmark-end text:name=\"x\"/></text:p>";
    let coppie = completa(corpo);
    assert_eq!(coppie[0].oggetti, [1, 1, 3, 5]);
    assert_eq!(coppie[0].nascosti, []);
    let oggetto = Motivo::Oggetto {
        docx: vec![0],
        odt: vec![0],
        specie: AtomKind::Marker,
    };
    // Un altro nome, e lo stesso nome in un altro punto.
    assert_eq!(rifiuto(corpo, &corpo.replace("\"qui\"", "\"la\"")), oggetto);
    let spostato = "<text:p>un punto<text:bookmark text:name=\"qui\"/> e \
        <text:bookmark-start text:name=\"x\"/>un tratto<text:bookmark-end text:name=\"x\"/></text:p>";
    assert_eq!(rifiuto(corpo, spostato), oggetto);
}

#[test]
fn fra_oggetti_uguali_allo_stesso_punto_non_si_tira_a_indovinare() {
    let forma = |w: &str| {
        format!("<draw:rect text:anchor-type=\"as-char\" svg:width=\"{w}\" svg:height=\"1cm\"/>")
    };
    let due = |a, b| format!("<text:p>x{}{}</text:p>", forma(a), forma(b));
    // Misure diverse li distinguono.
    let coppie = completa(&due("1cm", "3cm"));
    assert_eq!(coppie[0].oggetti, [1, 2]);
    assert_eq!(
        corrispondenza(&odt(&due("1cm", "1cm"))).unwrap(),
        Esito::SolaLettura(Motivo::Oggetto {
            docx: vec![0],
            odt: vec![0],
            specie: AtomKind::Shape
        })
    );
}

#[test]
fn un_oggetto_che_nel_pacchetto_diventa_testo_è_un_testo_diverso() {
    for oggetto in [
        "<text:placeholder text:placeholder-type=\"text\">nome</text:placeholder>",
        "<text:ruby><text:ruby-base>base</text:ruby-base><text:ruby-text>glossa</text:ruby-text>\
         </text:ruby>",
    ] {
        assert_eq!(
            corrispondenza(&odt(&format!("<text:p>un {oggetto} qui</text:p>"))).unwrap(),
            Esito::SolaLettura(Motivo::Testo {
                docx: vec![0],
                odt: vec![0]
            })
        );
    }
}

#[test]
fn un_oggetto_che_il_pacchetto_non_mostra_si_ricorda() {
    let coppie = completa("<text:p>prima<text:soft-page-break/> dopo</text:p>");
    assert_eq!(coppie[0].oggetti, Vec::<usize>::new());
    assert_eq!(coppie[0].nascosti, [(1, AtomKind::Marker)]);
}

#[test]
fn le_voci_di_un_sommario_sono_chiuse() {
    let indice = |voce: &str| {
        format!(
            "<text:p>a</text:p><text:table-of-content text:name=\"S\">\
             <text:table-of-content-source text:outline-level=\"1\"/><text:index-body>\
             <text:index-title text:name=\"T\"><text:p>Sommario</text:p></text:index-title>\
             <text:p>{voce}<text:tab/>1</text:p></text:index-body></text:table-of-content>\
             <text:p>b</text:p>"
        )
    };
    assert_eq!(
        origini(&completa(&indice("Uno"))),
        [
            Origine::Blocco(0),
            Origine::Indice,
            Origine::Indice,
            Origine::Blocco(1)
        ]
    );
    assert_eq!(
        rifiuto(&indice("Uno"), &indice("Due")),
        Motivo::Testo {
            docx: vec![2],
            odt: vec![2]
        }
    );
}

#[test]
fn un_file_che_il_codec_non_scrive_dice_perché() {
    let tracciato = "<text:tracked-changes><text:changed-region text:id=\"c\"><text:insertion>\
        <office:change-info><dc:creator>Ada Rossi</dc:creator><dc:date>2026-01-01T00:00:00</dc:date>\
        </office:change-info></text:insertion></text:changed-region></text:tracked-changes>\
        <text:p>a</text:p>";
    for (corpo, perche) in [
        (tracciato, ReadOnly::Revisions),
        // Una voce d'elenco vuota: la legge soltanto l'importatore.
        ("<text:list><text:list-item/></text:list>", ReadOnly::Import),
    ] {
        assert_eq!(
            corrispondenza(&odt(corpo)).unwrap(),
            Esito::SolaLettura(Motivo::Codec { perche })
        );
    }
}

#[test]
fn un_documento_senza_blocchi_ha_un_paragrafo_aggiunto() {
    assert_eq!(
        origini(&completa("<text:sequence-decls/>")),
        [Origine::Aggiunto]
    );
}
