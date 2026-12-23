//! I casi della rilettura del salvataggio sull'`.odt`: ciò che si perdeva in
//! silenzio o si scriveva come un altro programma non lo legge.

use std::io::{Cursor, Write};
use std::sync::Arc;

use fub_format_rich::projection::AtomKind;
use fub_format_rich::salvataggio::{prova, Rifiuto};
use fub_format_rich::{Codec, Saved};
use serde_json::{json, Value};
use wordcraft_doc::props::Border;
use wordcraft_doc::{Block, CharProps, Document, Paragraph, Rgb, TextColor};

use crate::common::storie::{text, worker};
use crate::corrispondenza::{odt, odt_con};
use crate::salvataggio_odt::{
    cambia, contenuto, corpus, pacchetto, rifiuto, salva, scritto, sostituisci,
};

const LINK: &str = "https://b.example/";

/// Un `.odt` con questo `content.xml`, byte per byte.
fn grezzo(content: &[u8], commento: &str) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    zip.set_comment(commento).unwrap();
    for (nome, dati) in [
        ("mimetype", &b"application/vnd.oasis.opendocument.text"[..]),
        ("content.xml", content),
        ("META-INF/manifest.xml", b"<manifest:manifest xmlns:manifest=\"urn:oasis:names:tc:opendocument:xmlns:manifest:1.0\"></manifest:manifest>"),
    ] {
        let opzioni = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        zip.start_file(nome, opzioni).unwrap();
        zip.write_all(dati).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// Il `content.xml` dopo la modifica del primo paragrafo; salvato di nuovo
/// non cambia.
fn dopo(file: &[u8], edit: impl Fn(&mut Paragraph)) -> String {
    let voluto = cambia(&pacchetto(file), 0, edit);
    let nuovo = scritto(file, &voluto);
    assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    text(&nuovo, "content.xml")
}

fn formato(p: &mut Paragraph, testo: &str, come: &dyn Fn(&mut CharProps)) {
    let da = p.text.find(testo).unwrap();
    p.format(da, da + testo.len(), come).unwrap();
}

fn link(c: &mut CharProps) {
    c.link = Some(LINK.into());
}

/// Ciò che cambia su un'immagine non si perde in silenzio.
#[test]
fn un_formato_sopra_un_immagine_si_rifiuta() {
    let (_, file) = (corpus().into_iter())
        .find(|(nome, _)| nome.starts_with("immagini"))
        .unwrap();
    let base = pacchetto(&file);
    let mut con_immagini = Vec::new();
    worker(&base, |d| {
        crate::salvataggio_odt::paragrafi(d, &mut |n, p| {
            if p.text.contains('\u{fffc}') {
                con_immagini.push(n);
            }
        })
    });
    assert!(con_immagini.len() >= 5, "{con_immagini:?}");
    type Come = fn(&mut CharProps);
    let come: [(&str, Come); 3] = [
        ("link", link),
        ("nascosta", |c| c.hidden = Some(true)),
        ("posizione", |c| c.position = Some(6.0)),
    ];
    for &n in &con_immagini {
        for (nome, come) in come {
            let voluto = cambia(&base, n, |p| formato(p, "\u{fffc}", &come));
            assert!(
                matches!(rifiuto(&file, &voluto), Rifiuto::Formato { .. }),
                "{nome} sul paragrafo {n}"
            );
        }
        // Con le lettere attorno il link non si mette a metà.
        let voluto = cambia(&base, n, |p| {
            let fine = p.text.len();
            p.format(0, fine, &link).unwrap();
        });
        rifiuto(&file, &voluto);
    }
}

const CORPO: &str = "<office:body><office:text><text:p>uno due tre</text:p></office:text>\
                     </office:body></office:document-content>";
const OFFICE_E_TEXT: &str = "xmlns:office=\"urn:oasis:names:tc:opendocument:xmlns:office:1.0\" \
                             xmlns:text=\"urn:oasis:names:tc:opendocument:xmlns:text:1.0\"";

#[test]
fn un_file_che_dichiara_un_altra_codifica_non_si_salva() {
    for (codifica, buona) in [
        ("UTF-8", true),
        ("utf-8", true),
        ("ISO-8859-1", false),
        ("windows-1252", false),
        ("US-ASCII", false),
    ] {
        let content = format!(
            "<?xml version=\"1.0\" encoding=\"{codifica}\"?><office:document-content \
             {OFFICE_E_TEXT}>{CORPO}"
        );
        let file = grezzo(content.as_bytes(), "");
        let esito = prova(&file).unwrap();
        assert_eq!(esito.is_ok(), buona, "{codifica}: {esito:?}");
        if !buona {
            assert!(matches!(esito, Err(Rifiuto::Corrispondenza { .. })));
        }
    }
}

#[test]
fn i_prefissi_che_si_usano_si_dichiarano() {
    let file = grezzo(
        format!("<office:document-content {OFFICE_E_TEXT}>{CORPO}").as_bytes(),
        "",
    );
    let grassetto = dopo(&file, |p| {
        formato(p, "due", &|c| {
            c.bold = Some(true);
            c.bold_cs = Some(true);
        })
    });
    for prefisso in ["style", "fo"] {
        assert_eq!(
            grassetto.matches(&format!("xmlns:{prefisso}=")).count(),
            1,
            "{grassetto}"
        );
    }
    assert!(!grassetto.contains("xmlns:xlink="), "{grassetto}");
    assert!(dopo(&file, |p| formato(p, "due", &link)).contains("xmlns:xlink="));
    // Una parola non ne chiede nessuno: la radice resta com'era.
    let parola = dopo(&file, |p| sostituisci(p, "due", "sei"));
    assert!(parola.contains(&format!("<office:document-content {OFFICE_E_TEXT}>")));

    // Uno già usato senza dichiararlo: gli altri programmi non aprono il file.
    let rotto = CORPO.replace("<text:p>", "<text:p fo:x=\"1\">");
    let file = grezzo(
        format!("<office:document-content {OFFICE_E_TEXT}>{rotto}").as_bytes(),
        "",
    );
    assert!(prova(&file).unwrap().is_err());
}

#[test]
fn il_commento_dell_archivio_resta() {
    let file = grezzo(
        format!("<office:document-content {OFFICE_E_TEXT}>{CORPO}").as_bytes(),
        "un commento",
    );
    let voluto = cambia(&pacchetto(&file), 0, |p| sostituisci(p, "due", "sei"));
    let nuovo = scritto(&file, &voluto);
    let zip = zip::ZipArchive::new(Cursor::new(nuovo)).unwrap();
    assert_eq!(zip.comment(), b"un commento");
}

/// Un controllo o un'ancora senza testo ha un'identità: resta, o si rifiuta.
#[test]
fn un_controllo_e_un_ancora_vuoti_non_spariscono() {
    for vuoto in [
        "<loext:content-control loext:alias=\"nome\"/>",
        "<text:a xlink:type=\"simple\" xlink:href=\"\" office:name=\"ancora\"/>",
        "<text:a xlink:type=\"simple\" xlink:href=\"\" office:name=\"ancora\"><text:span/></text:a>",
    ] {
        let file = odt(&format!("<text:p>uno {vuoto}due tre</text:p>"));
        let lontano = dopo(&file, |p| sostituisci(p, "tre", "sei"));
        assert!(lontano.contains(vuoto), "{lontano}");
        let voluto = cambia(&pacchetto(&file), 0, |p| {
            let fine = p.text.len();
            p.delete(0, fine).unwrap();
            p.insert_text(0, "altro", &CharProps::default()).unwrap();
        });
        assert_eq!(
            rifiuto(&file, &voluto),
            Rifiuto::Nascosto {
                docx: vec![0],
                specie: AtomKind::Marker
            }
        );
    }
}

#[test]
fn un_link_sta_dentro_il_controllo_che_non_si_sdoppia() {
    let file = odt(
        "<text:p>uno <loext:content-control loext:alias=\"nome\" loext:id=\"7\">dato dopo\
         </loext:content-control> due</text:p>",
    );
    let content = dopo(&file, |p| formato(p, "dopo", &link));
    assert_eq!(content.matches("loext:id=\"7\"").count(), 1, "{content}");
    assert!(content.contains(LINK));
    // Diviso in due paragrafi sarebbero due controlli.
    let voluto = worker(&pacchetto(&file), |d| {
        let qui = wordcraft_doc::Pos::body(0, "uno dato".len());
        d.split_paragraph(&qui).unwrap();
    });
    assert!(matches!(rifiuto(&file, &voluto), Rifiuto::Oggetto { .. }));
}

#[test]
fn un_a_capo_tiene_i_suoi_attributi() {
    let a_capo = "<text:line-break loext:clear=\"all\"/>";
    let file = odt(&format!(
        "<text:p>uno{a_capo}due<text:line-break/>tre</text:p>"
    ));
    let content = dopo(&file, |p| sostituisci(p, "due", "sei"));
    assert!(
        content.contains(&format!("uno{a_capo}sei<text:line-break/>tre")),
        "{content}"
    );
    let content = dopo(&file, |p| {
        formato(p, "uno\ndue", &|c| c.italic = Some(true))
    });
    assert_eq!(content.matches(a_capo).count(), 1, "{content}");
}

/// Il testo della cella (r, c) della tabella che apre il documento.
fn cella(d: &mut Document, r: usize, c: usize, nuovo: &str) {
    let Block::Table(t) = Arc::make_mut(&mut d.body[0]) else {
        panic!("la tabella");
    };
    let Block::Para(p) = Arc::make_mut(&mut t.rows[r].cells[c].blocks[0]) else {
        panic!("il paragrafo");
    };
    let fine = p.text.len();
    p.delete(0, fine).unwrap();
    p.insert_text(0, nuovo, &CharProps::default()).unwrap();
}

/// Il valore scritto accanto al testo non resta quello vecchio.
#[test]
fn una_cella_col_testo_cambiato_perde_il_suo_valore() {
    let tipi = [
        "office:value-type=\"float\" office:value=\"12\" calcext:value-type=\"float\"",
        "office:value-type=\"currency\" office:currency=\"EUR\" office:value=\"30\"",
        "office:value-type=\"date\" office:date-value=\"2026-04-05\"",
        "office:value-type=\"string\"",
    ];
    let celle: String = tipi
        .iter()
        .map(|t| format!("<table:table-cell table:number-columns-spanned=\"1\" {t}><text:p>12</text:p></table:table-cell>"))
        .collect();
    let file = odt(&format!(
        "<table:table xmlns:calcext=\"urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0\">\
         <table:table-column table:number-columns-repeated=\"4\"/><table:table-row>{celle}\
         </table:table-row></table:table><text:p>fine</text:p>"
    ));
    let base = pacchetto(&file);
    for (c, tipo) in tipi.iter().enumerate() {
        let voluto = worker(&base, |d| cella(d, 0, c, "99"));
        let nuovo = scritto(&file, &voluto);
        assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
        let content = contenuto(&nuovo);
        for (altra, tipo) in tipi.iter().enumerate() {
            let resta = altra != c || *tipo == "office:value-type=\"string\"";
            assert_eq!(content.contains(tipo), resta, "{tipo}: {content}");
        }
        assert!(content.contains("<text:p>99</text:p>"), "{tipo}");
        // Soltanto l'aspetto: il valore è ancora quello che si legge.
        let voluto = worker(&base, |d| {
            let Block::Table(t) = Arc::make_mut(&mut d.body[0]) else {
                panic!("la tabella");
            };
            let Block::Para(p) = Arc::make_mut(&mut t.rows[0].cells[c].blocks[0]) else {
                panic!("il paragrafo");
            };
            formato(p, "12", &|c| c.italic = Some(true));
        });
        let content = contenuto(&scritto(&file, &voluto));
        assert!(tipi.iter().all(|t| content.contains(t)), "{content}");
    }
}

/// Il risultato di una formula non si scrive: qui non corrisponde nemmeno.
#[test]
fn una_cella_con_una_formula_si_rifiuta() {
    let formula = |formula: &str| {
        odt(&format!(
            "<table:table><table:table-column/><table:table-row><table:table-cell \
             table:formula=\"{formula}\" office:value-type=\"float\" office:value=\"2\">\
             <text:p>2</text:p></table:table-cell></table:table-row></table:table>\
             <text:p>fine</text:p>"
        ))
    };
    for file in [formula("ooow:1+1"), formula("ooow:&lt;A1&gt;"), formula("")] {
        let voluto = worker(&pacchetto(&file), |d| cella(d, 0, 0, "3"));
        assert!(matches!(
            rifiuto(&file, &voluto),
            Rifiuto::Tabella { .. } | Rifiuto::Corrispondenza { .. }
        ));
    }
}

#[test]
fn una_sezione_collegata_non_si_scrive() {
    let file = odt(
        "<text:p>prima</text:p><text:section text:name=\"S\"><text:section-source \
         xlink:type=\"simple\" xlink:href=\"../altro.odt\"/><text:p>uno due</text:p>\
         </text:section><text:p>dopo</text:p>",
    );
    let base = pacchetto(&file);
    let dentro = |p: &mut Paragraph| sostituisci(p, "due", "sei");
    let voluto = cambia(&base, 1, dentro);
    assert_eq!(
        rifiuto(&file, &voluto),
        Rifiuto::Collegata { docx: vec![1] }
    );
    // Insieme a una modifica fuori, il posto è quello della sezione.
    let insieme = cambia(&voluto, 0, |p| sostituisci(p, "prima", "ora"));
    assert_eq!(
        rifiuto(&file, &insieme),
        Rifiuto::Collegata { docx: vec![1] }
    );
    let fuori = cambia(&base, 0, |p| sostituisci(p, "prima", "ora"));
    assert!(contenuto(&scritto(&file, &fuori)).contains("<text:p>ora</text:p>"));
}

#[test]
fn un_barrato_doppio_si_toglie_e_un_nome_con_l_apostrofo_si_scrive() {
    let file = odt_con(
        "<style:style style:name=\"DS\" style:family=\"text\"><style:text-properties \
         style:text-line-through-type=\"double\" style:text-line-through-style=\"solid\"/>\
         </style:style>",
        "<text:p>uno <text:span text:style-name=\"DS\">due</text:span></text:p>",
    );
    dopo(&file, |p| {
        formato(p, "due", &|c| {
            c.strike = Some(false);
            c.double_strike = Some(false);
        })
    });
    let content = dopo(&odt("<text:p>uno due</text:p>"), |p| {
        formato(p, "due", &|c| c.font = Some("Dai's Font".into()))
    });
    assert!(!content.contains("'Dai's Font'"), "{content}");
}

/// Quanto costa un paragrafo lungo e una tabella grande. Si lancia a mano.
#[test]
#[ignore = "misura dei tempi"]
fn costo_di_un_paragrafo_lungo_e_di_una_tabella() {
    use std::time::Instant;
    let lungo = |n: usize| -> String {
        (0..n)
            .map(|i| char::from(b'a' + (i * 7 % 26) as u8))
            .collect()
    };
    let tempo = |nome: String, file: &[u8], voluto: &[u8]| {
        let da = Instant::now();
        let esito = salva(file, voluto).is_ok();
        println!("{nome}: {} ms, {esito}", da.elapsed().as_millis());
    };
    for n in [10_000, 20_000, 40_000, 80_000] {
        let file = odt("<text:p>uno due</text:p>");
        let voluto = cambia(&pacchetto(&file), 0, |p| {
            p.insert_text(4, &lungo(n), &CharProps::default()).unwrap();
        });
        tempo(format!("incollare {n} caratteri"), &file, &voluto);
        let file = odt(&format!("<text:p>{}</text:p>", lungo(n)));
        let voluto = cambia(&pacchetto(&file), 0, |p| {
            p.delete(0, n).unwrap();
            let bold = CharProps {
                bold: Some(true),
                ..Default::default()
            };
            p.insert_text(0, &lungo(n).to_uppercase(), &bold).unwrap();
        });
        tempo(format!("riscrivere {n} caratteri"), &file, &voluto);
    }
    for n in [500, 1000, 2000, 4000] {
        let riga = "<table:table-row><table:table-cell><text:p>aaa bbb</text:p></table:table-cell>\
                    <table:table-cell><text:p>aaa ccc</text:p></table:table-cell></table:table-row>";
        let file = odt(&format!(
            "<table:table><table:table-column table:number-columns-repeated=\"2\"/>{}\
             </table:table><text:p>fine</text:p>",
            riga.repeat(n)
        ));
        let base = pacchetto(&file);
        for quante in [1, 2 * n] {
            let voluto = worker(&base, |d| {
                crate::salvataggio_odt::paragrafi(d, &mut |i, p| {
                    if i < quante {
                        sostituisci(p, "aaa", "zzz");
                    }
                })
            });
            tempo(format!("{quante} celle di {n} righe"), &file, &voluto);
        }
    }
}

/// Le proprietà con `valori` sopra.
fn con<T: serde::Serialize + serde::de::DeserializeOwned>(props: &T, valori: &Value) -> T {
    let mut tutte = serde_json::to_value(props).unwrap();
    for (nome, valore) in valori.as_object().unwrap() {
        tutte[nome] = valore.clone();
    }
    let fatte: T = serde_json::from_value(tutte).unwrap();
    // Un nome che il modello non ha più non proverebbe niente.
    let rilette = serde_json::to_value(&fatte).unwrap();
    for nome in valori.as_object().unwrap().keys() {
        assert!(rilette.get(nome).is_some(), "{nome} non c'è nel modello");
    }
    fatte
}

/// `Unchanged` dice che non è cambiato niente: ogni proprietà di carattere e
/// di paragrafo o si scrive o si rifiuta. Ciò che si ignora di proposito è
/// l'elenco qui sotto, e nient'altro.
#[test]
fn nessuna_proprietà_si_perde_in_silenzio() {
    let carattere = [
        json!({"style": "Strong"}),
        json!({"font": "Courier New"}),
        json!({"size": 20.0}),
        json!({"bold": true}),
        json!({"italic": true}),
        json!({"underline": "wave"}),
        json!({"underline": "single", "underlineColor": Rgb(255, 0, 0)}),
        json!({"strike": true}),
        json!({"doubleStrike": true}),
        json!({"color": TextColor::Rgb(Rgb(255, 0, 0))}),
        json!({"highlight": "yellow"}),
        json!({"shading": Rgb(255, 0, 0)}),
        json!({"border": Border { width: 1.0, ..Default::default() }}),
        json!({"vertAlign": "superscript"}),
        json!({"caps": true}),
        json!({"smallCaps": true}),
        json!({"hidden": true}),
        json!({"webHidden": true}),
        json!({"snapToGrid": false}),
        json!({"spacing": 3.0}),
        json!({"scale": 150.0}),
        json!({"position": 6.0}),
        json!({"kern": 8.0}),
        json!({"emphasis": "dot"}),
        json!({"outline": true}),
        json!({"shadow": true}),
        json!({"emboss": true}),
        json!({"engrave": true}),
        json!({"lang": "de-DE"}),
        json!({"noProof": true}),
        json!({"rtl": true}),
        json!({"cs": true}),
        json!({"fontCs": "Courier New"}),
        json!({"fontEa": "SimSun"}),
        json!({"fontEaTheme": "majorEastAsia"}),
        json!({"sizeCs": 20.0}),
        json!({"boldCs": true}),
        json!({"italicCs": true}),
        json!({"langBidi": "ar-SA"}),
        json!({"langEa": "zh-CN"}),
        json!({"eastAsianLayout": {"combine": true}}),
        json!({"link": LINK}),
    ];
    let paragrafo = [
        json!({"style": "Heading1"}),
        json!({"align": "center"}),
        json!({"indentLeft": 20.0}),
        json!({"indentRight": 20.0}),
        json!({"indentFirst": 20.0}),
        json!({"indentLeftChars": 2.0}),
        json!({"indentRightChars": 2.0}),
        json!({"indentFirstChars": 2.0}),
        json!({"borders": {"top": Border { width: 1.0, ..Default::default() }}}),
        json!({"spaceBefore": 20.0}),
        json!({"spaceAfter": 20.0}),
        json!({"spaceBeforeAuto": true}),
        json!({"spaceAfterAuto": true}),
        json!({"contextualSpacing": true}),
        json!({"mirrorIndents": true}),
        json!({"adjustRightIndent": false}),
        json!({"keepNext": true}),
        json!({"keepLines": true}),
        json!({"pageBreakBefore": true}),
        json!({"widowControl": false}),
        json!({"outlineLevel": 2}),
        json!({"tabs": [{"pos": 100.0}]}),
        json!({"shading": Rgb(255, 0, 0)}),
        json!({"suppressHyphens": true}),
        json!({"suppressLineNumbers": true}),
        json!({"bidi": true}),
        json!({"dropCap": 3}),
        json!({"kinsoku": false}),
        json!({"wordWrap": false}),
        json!({"overflowPunct": false}),
        json!({"topLinePunct": true}),
        json!({"autoSpaceDE": false}),
        json!({"autoSpaceDN": false}),
        json!({"snapToGrid": false}),
        json!({"textAlignment": "top"}),
    ];
    let file = odt("<text:p>uno due tre</text:p><text:p>altro</text:p>");
    let base = pacchetto(&file);
    let mut ignorate = Vec::new();
    let mut guarda = |voluto: Vec<u8>, che: String| {
        // Ciò che il pacchetto non tiene non arriva nemmeno qui.
        if testi_e_formati(&base) == testi_e_formati(&voluto) {
            println!("{che}: il pacchetto non la tiene");
            return;
        }
        match salva(&file, &voluto) {
            Ok(Saved::Unchanged) => ignorate.push(che),
            Ok(Saved::Bytes(_)) => println!("{che}: scritta"),
            Err(errore) => println!("{che}: {errore:?}"),
        }
    };
    for valori in carattere {
        let voluto = cambia(&base, 0, |p| formato(p, "due", &|c| *c = con(c, &valori)));
        guarda(voluto, valori.to_string());
    }
    for valori in paragrafo {
        let voluto = cambia(&base, 0, |p| p.props = con(&p.props, &valori));
        guarda(voluto, valori.to_string());
    }
    // Le proprietà delle scritture complesse e asiatiche su lettere latine:
    // nessuno le vede, e i comandi dell'editor le mettono insieme alle altre.
    let di_altre_scritture = [
        json!({"fontCs": "Courier New"}),
        json!({"fontEa": "SimSun"}),
        json!({"fontEaTheme": "majorEastAsia"}),
        json!({"sizeCs": 20.0}),
        json!({"boldCs": true}),
        json!({"italicCs": true}),
    ];
    assert_eq!(ignorate, di_altre_scritture.map(|v| v.to_string()));
}

fn testi_e_formati(pacchetto: &[u8]) -> Document {
    let mut letto = Codec::Docx.read(pacchetto).unwrap();
    letto.normalize_runs();
    letto
}
