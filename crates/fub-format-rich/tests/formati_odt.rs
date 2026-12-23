//! I formati diretti che uno stile automatico di paragrafo dà al testo di un
//! `.odt`, anche quelli che il codec non legge: quando i paragrafi si fondono e
//! si dividono ognuno resta al testo che lo aveva.

use std::collections::HashMap;

use wordcraft_doc::{CharProps, Document, StoryRef};

use fub_format_rich::Saved;

use crate::common::storie::{text, worker};
use crate::salvataggio_odt::{contenuto, pacchetto, salva, scritto};
use crate::struttura_odt::{fatto, fondi, lungo, odt_con_tutti, pos, posti, props, GESTI};

const STILI: &str = "<style:style style:name=\"SZ\" style:family=\"paragraph\">\
    <style:text-properties fo:font-size=\"14pt\" fo:color=\"#ff0000\"/></style:style>\
    <style:style style:name=\"LG\" style:family=\"paragraph\"><style:text-properties \
    fo:language=\"fr\" fo:country=\"FR\" style:text-blinking=\"true\"/></style:style>\
    <style:style style:name=\"TK\" style:family=\"paragraph\"><style:text-properties \
    style:text-blinking=\"true\" fo:hyphenation-remain-char-count=\"4\"/></style:style>";

fn dopo(corpo: &str, gesto: impl Fn(&mut Document)) -> String {
    let file = odt_con_tutti(STILI, "", corpo);
    let voluto = worker(&pacchetto(&file), |d| gesto(d));
    let nuovo = scritto(&file, &voluto);
    assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    contenuto(&nuovo)
}

fn invio(d: &mut Document, n: usize) {
    let path = posti(d)[n].clone();
    let fine = lungo(d, &path).unwrap();
    d.split_paragraph(&pos(&path, fine)).unwrap();
}

fn unisci(d: &mut Document, n: usize) {
    let path = posti(d)[n].clone();
    fondi(d, &path).unwrap();
}

#[test]
fn dimensione_e_colore_di_un_paragrafo_non_passano_all_altro() {
    let corpo = "<text:p text:style-name=\"SZ\">uno due</text:p><text:p>tre</text:p>";
    let xml = dopo(corpo, |d| unisci(d, 0));
    assert_eq!(
        xml,
        "<text:p text:style-name=\"FubP1\"><text:span text:style-name=\"FubT1\">uno due\
         </text:span><text:span text:style-name=\"FubT2\">tre</text:span></text:p>"
    );
}

/// Il pacchetto dice la lingua: chi scrive col formato del paragrafo continua
/// in francese e nello stesso stile, chi scrive senza formato no.
#[test]
fn il_testo_nuovo_dopo_un_paragrafo_in_francese() {
    let corpo = "<text:p text:style-name=\"LG\">uno due</text:p><text:p>tre</text:p>";
    for (copia, stile) in [(true, " text:style-name=\"LG\""), (false, "")] {
        let xml = dopo(corpo, |d| {
            let path = posti(d)[0].clone();
            let suo = match copia {
                true => d.para(StoryRef::Body, &path).unwrap().runs[0].props.clone(),
                false => CharProps::default(),
            };
            let n = lungo(d, &path).unwrap();
            let q = d.split_paragraph(&pos(&path, n)).unwrap();
            d.insert_text(&q, "nuovo", &suo).unwrap();
        });
        assert_eq!(
            xml,
            format!(
                "<text:p text:style-name=\"LG\">uno due</text:p><text:p{stile}>nuovo\
                 </text:p><text:p>tre</text:p>"
            )
        );
    }
}

/// Gli attributi che il codec non legge restano al testo che li aveva, in
/// qualunque verso si fondano i paragrafi.
#[test]
fn gli_attributi_non_letti_seguono_il_loro_testo() {
    let para = |stile: &str, t: &str| format!("<text:p text:style-name=\"{stile}\">{t}</text:p>");
    for (primo, secondo) in [("TK", "LG"), ("LG", "TK")] {
        let corpo = para(primo, "uno") + &para(secondo, "due");
        let file = odt_con_tutti(STILI, "", &corpo);
        let voluto = worker(&pacchetto(&file), |d| unisci(d, 0));
        let nuovo = scritto(&file, &voluto);
        assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
        let trovati = attributi(&text(&nuovo, "content.xml"));
        for (stile, parola) in [(primo, "uno"), (secondo, "due")] {
            let suoi = match stile {
                "TK" => [
                    "hyphenation-remain-char-count=\"4\"",
                    "text-blinking=\"true\"",
                ],
                _ => ["language=\"fr\"", "text-blinking=\"true\""],
            };
            let detti = &trovati[parola];
            for suo in suoi {
                assert!(detti.contains(suo), "{primo}, {parola}: {detti}");
            }
            let altrui = if stile == "TK" {
                "language=\"fr\""
            } else {
                "hyphenation"
            };
            assert!(!detti.contains(altrui), "{primo}, {parola}: {detti}");
        }
    }
}

/// Di ogni testo, le proprietà di testo degli stili automatici che lo vestono.
fn attributi(xml: &str) -> HashMap<String, String> {
    let stile = |nome: &str| {
        let da = xml
            .find(&format!("<style:style style:name=\"{nome}\""))
            .unwrap();
        let fine = xml[da..].find("</style:style>").unwrap();
        xml[da..da + fine].to_string()
    };
    let corpo = &xml[xml.find("<office:text>").unwrap()..];
    let mut aperti: Vec<String> = Vec::new();
    let mut out = HashMap::new();
    for pezzo in corpo.split('<').skip(1) {
        let (tag, testo) = pezzo.split_once('>').unwrap();
        if tag.starts_with('/') {
            aperti.pop();
        } else if !tag.ends_with('/') {
            let nome = tag
                .split_once("text:style-name=\"")
                .and_then(|(_, r)| r.split('"').next());
            aperti.push(nome.map(stile).unwrap_or_default());
        }
        if !testo.is_empty() {
            out.insert(testo.to_string(), aperti.concat());
        }
    }
    out
}

#[test]
fn una_voce_senza_stile_resa_normale_lo_è_già() {
    let corpo = "<text:list text:style-name=\"L1\"><text:list-item><text:p>uno</text:p>\
        </text:list-item></text:list><text:p>due</text:p>";
    let file = odt_con_tutti(STILI, "", corpo);
    let voluto = worker(&pacchetto(&file), |d| {
        let path = posti(d)[0].clone();
        props(d, &path, |p| p.style = None).unwrap();
    });
    assert_eq!(salva(&file, &voluto), Ok(Saved::Unchanged));
}

#[test]
fn tolto_il_primo_paragrafo_di_una_voce_l_altro_resta_senza_numero() {
    let corpo = "<text:p>prima</text:p><text:list text:style-name=\"L1\"><text:list-item>\
        <text:p>uno</text:p><text:p>ancora uno</text:p></text:list-item><text:list-item>\
        <text:p>due</text:p></text:list-item></text:list>";
    let xml = dopo(corpo, |d| {
        d.body.remove(1);
    });
    let (fuori, elenco) = xml.split_once("<text:list ").unwrap();
    assert!(fuori.contains(">ancora uno</text:p>"), "{xml}");
    assert!(!elenco.contains("ancora"), "{xml}");
}

// ── Le pagine e le colonne ─────────────────────────────────────────────────

const CAPITOLO: &str = "<style:style style:name=\"Standard\" style:family=\"paragraph\"/>\
    <style:style style:name=\"Capitolo\" style:family=\"paragraph\" \
    style:parent-style-name=\"Standard\" style:master-page-name=\"Largo\"/>";

/// Chi divide un capitolo il cui stile comincia una pagina non ne comincia
/// un'altra: la seconda metà lo dice, e lo stile resta quello.
#[test]
fn invio_in_un_capitolo_non_comincia_una_pagina() {
    let corpo = "<text:p>prima</text:p><text:p text:style-name=\"Capitolo\">Il primo</text:p>\
        <text:p>dopo</text:p>";
    let file = odt_con_tutti(STILI, CAPITOLO, corpo);
    let voluto = worker(&pacchetto(&file), |d| invio(d, 1));
    let nuovo = scritto(&file, &voluto);
    assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    let xml = text(&nuovo, "content.xml");
    assert!(
        xml.contains("style:parent-style-name=\"Capitolo\" style:master-page-name=\"\""),
        "{xml}"
    );
    assert!(contenuto(&nuovo).contains("<text:p text:style-name=\"Capitolo\">Il primo</text:p>"));
}

const SALTI: &str = "<style:style style:name=\"PF\" style:family=\"paragraph\">\
    <style:paragraph-properties fo:break-after=\"page\"/></style:style>\
    <style:style style:name=\"PC\" style:family=\"paragraph\">\
    <style:paragraph-properties fo:break-before=\"column\"/></style:style>\
    <style:style style:name=\"DC\" style:family=\"paragraph\"><style:paragraph-properties>\
    <style:drop-cap style:lines=\"3\" style:length=\"1\"/></style:paragraph-properties>\
    </style:style>";

/// Un documento con un salto o un capolettera si salva per ogni gesto fatto
/// lontano da lì, e quel paragrafo resta byte per byte.
#[test]
fn un_salto_o_un_capolettera_non_ferma_le_modifiche_lontane() {
    // Un capolettera corto è un caso a sé: il pacchetto lo unirebbe a chi segue.
    for (stile, testo) in [
        ("PF", "Un paragrafo che è lungo"),
        ("PC", "Un paragrafo che è lungo"),
        ("DC", "Un paragrafo che è lungo"),
        ("DC", "Corto"),
    ] {
        let strano = format!("<text:p text:style-name=\"{stile}\">{testo}</text:p>");
        let corpo = format!(
            "<text:p>primo due</text:p><text:p>prima</text:p>{strano}<text:p>dopo due</text:p>\
             <text:p>quinto sei</text:p><text:p>ultimo tre</text:p>"
        );
        let file = odt_con_tutti(SALTI, "", &corpo);
        let base = pacchetto(&file);
        for (nome, gesto) in GESTI {
            for n in [0, 4] {
                let Some(voluto) = fatto(&base, n, *gesto) else {
                    continue;
                };
                let nuovo = scritto(&file, &voluto);
                assert!(contenuto(&nuovo).contains(&strano), "{stile}, {nome}, {n}");
                assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
            }
        }
    }
}

/// Il salto dopo un paragrafo passa a chi il pacchetto lo mostra.
#[test]
fn invio_dopo_un_paragrafo_che_rompe_la_pagina() {
    let corpo = "<text:p text:style-name=\"PF\">uno</text:p><text:p>due</text:p>";
    let file = odt_con_tutti(SALTI, "", corpo);
    let voluto = worker(&pacchetto(&file), |d| invio(d, 0));
    let nuovo = scritto(&file, &voluto);
    assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    assert_eq!(
        contenuto(&nuovo),
        "<text:p text:style-name=\"FubP1\">uno</text:p><text:p text:style-name=\"FubP1\"></text:p>\
         <text:p text:style-name=\"FubP2\">due</text:p>"
    );
    let xml = text(&nuovo, "content.xml");
    assert!(xml.contains("fo:break-after=\"auto\""), "{xml}");
    assert!(xml.contains("fo:break-before=\"page\""), "{xml}");
}

/// Chi toglie una colonna nuova toglie anche lo stile che la chiedeva.
#[test]
fn una_colonna_nuova_si_toglie() {
    let corpo = "<text:p>uno</text:p><text:p text:style-name=\"PC\">due</text:p>";
    let file = odt_con_tutti(SALTI, "", corpo);
    let voluto = worker(&pacchetto(&file), |d| {
        let path = posti(d)[1].clone();
        (d.para_mut(StoryRef::Body, &path).unwrap())
            .delete(0, 1)
            .unwrap();
    });
    let nuovo = scritto(&file, &voluto);
    assert_eq!(
        contenuto(&nuovo),
        "<text:p>uno</text:p><text:p>due</text:p>"
    );
}
