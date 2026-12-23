//! I numeri degli elenchi e le sezioni di un `.odt` attorno a ciò che si
//! scrive: una modifica non rinumera chi non ha toccato, e il testo nuovo sta
//! dove il pacchetto lo mostra.

use wordcraft_doc::numbering::Counters;
use wordcraft_doc::{Block, Document, Path};

use fub_format_rich::{Codec, Saved};

use crate::common::storie::worker;
use crate::salvataggio_odt::{contenuto, pacchetto, salva, scritto};
use crate::struttura_odt::{dopo, invio, odt_con_stili, pos, posti, props};

/// Un elenco di primo livello con questi attributi.
fn elenco(attrs: &str, voci: &[&str]) -> String {
    let voci: String = (voci.iter())
        .map(|v| format!("<text:list-item><text:p>{v}</text:p></text:list-item>"))
        .collect();
    format!("<text:list {attrs}text:style-name=\"L1\">{voci}</text:list>")
}

fn p(testo: &str) -> String {
    format!("<text:p>{testo}</text:p>")
}

/// Come si vedono i paragrafi del pacchetto: numero e testo.
fn visti(pacchetto: &[u8]) -> Vec<String> {
    let d = Codec::Docx.read(pacchetto).unwrap();
    let mut conti = Counters::default();
    (d.body.iter())
        .filter_map(|b| match &**b {
            Block::Para(p) => Some(p),
            Block::Table(_) => None,
        })
        .map(|p| {
            let n = p.props.numbering.filter(|n| n.num != 0);
            let label = n.and_then(|n| conti.next_label(&d.numbering, n.num, n.level));
            match label {
                Some((label, _)) => format!("{label} {}", p.text),
                None => p.text.clone(),
            }
        })
        .collect()
}

/// Il file dopo il gesto, che riaperto si vede come il pacchetto voluto.
fn salvato(corpo: &str, gesto: impl Fn(&mut Document)) -> (Vec<String>, String) {
    let file = odt_con_stili("", corpo);
    let voluto = worker(&pacchetto(&file), |d| gesto(d));
    let nuovo = scritto(&file, &voluto);
    assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    let vede = visti(&pacchetto(&nuovo));
    assert_eq!(vede, visti(&voluto), "{}", contenuto(&nuovo));
    (vede, contenuto(&nuovo))
}

fn scrivi(d: &mut Document, n: usize, testo: &str) {
    let path = posti(d)[n].clone();
    d.insert_text(&pos(&path, 0), testo, &Default::default())
        .unwrap();
}

const DA_CINQUE: &str = "<text:list xml:id=\"a\" text:style-name=\"L1\">\
    <text:list-item text:start-value=\"5\"><text:p>uno</text:p></text:list-item></text:list>";

#[test]
fn chi_apre_vede_continuare_un_elenco_che_riparte() {
    let corpo = [
        DA_CINQUE,
        &p("fra"),
        &elenco("text:continue-list=\"a\" ", &["due", "tre"]),
        &p("fine"),
    ]
    .concat();
    let file = odt_con_stili("", &corpo);
    assert_eq!(
        visti(&pacchetto(&file)),
        ["5. uno", "fra", "6. due", "7. tre", "fine"]
    );
}

/// Una ripartenza in un sottoelenco vale per quel sottoelenco.
#[test]
fn chi_apre_vede_ricominciare_il_sottoelenco_dopo() {
    let sotto = |attrs: &str, testi: [&str; 2]| {
        format!(
            "<text:list><text:list-item{attrs}><text:p>{}</text:p></text:list-item>\
             <text:list-item><text:p>{}</text:p></text:list-item></text:list>",
            testi[0], testi[1]
        )
    };
    let corpo = format!(
        "<text:list text:style-name=\"L1\"><text:list-item><text:p>uno</text:p>{}\
         </text:list-item><text:list-item><text:p>due</text:p>{}</text:list-item></text:list>",
        sotto(" text:start-value=\"4\"", ["a", "b"]),
        sotto("", ["c", "d"])
    );
    let file = odt_con_stili("", &corpo);
    assert_eq!(
        visti(&pacchetto(&file)),
        ["1. uno", "d. a", "e. b", "2. due", "a. c", "b. d"]
    );
}

#[test]
fn una_parola_lontana_non_rinumera_un_altro_elenco() {
    let sotto = "<text:list text:style-name=\"L1\"><text:list-item><text:p>uno</text:p>\
        <text:list><text:list-item text:start-value=\"4\"><text:p>dentro</text:p></text:list-item>\
        </text:list></text:list-item></text:list>";
    for (testa, attrs) in [
        (DA_CINQUE, "text:continue-list=\"a\" "),
        (DA_CINQUE, "text:continue-numbering=\"true\" "),
        (sotto, "text:continue-numbering=\"true\" "),
    ] {
        let corpo = [
            testa,
            &p("fra"),
            &elenco(attrs, &["due", "tre"]),
            &p("fine"),
        ]
        .concat();
        let (_, nuovo) = salvato(&corpo, |d| {
            let ultimo = posti(d).len() - 1;
            scrivi(d, ultimo, "La ");
        });
        assert_eq!(nuovo, corpo.replace("fine", "La fine"));
    }
}

#[test]
fn tolto_il_primo_elenco_chi_lo_continuava_dice_da_dove_parte() {
    let corpo = [
        DA_CINQUE,
        &p("fra"),
        &elenco("text:continue-list=\"a\" ", &["due", "tre"]),
        &p("fine"),
    ]
    .concat();
    let (vede, nuovo) = salvato(&corpo, |d| {
        d.body.remove(0);
    });
    assert_eq!(vede, ["fra", "5. due", "6. tre", "fine"]);
    assert!(!nuovo.contains("continue-list"), "{nuovo}");
}

/// La prima voce di un elenco che parte da cinque: tolta, resa normale,
/// annidata, o divisa all'inizio.
#[test]
fn la_prima_voce_di_un_elenco_che_parte_da_cinque() {
    let corpo = [
        "<text:list text:style-name=\"L1\"><text:list-item text:start-value=\"5\">\
         <text:p>uno</text:p></text:list-item><text:list-item><text:p>due</text:p>\
         </text:list-item><text:list-item><text:p>tre</text:p></text:list-item></text:list>",
        &p("fine"),
    ]
    .concat();
    let (vede, nuovo) = salvato(&corpo, |d| {
        d.body.remove(0);
    });
    assert_eq!(vede, ["5. due", "6. tre", "fine"]);
    assert_eq!(nuovo.matches("start-value").count(), 1, "{nuovo}");
    salvato(&corpo, |d| {
        props(d, &Path::top(0), |x| x.numbering = None).unwrap()
    });
    salvato(&corpo, |d| {
        props(d, &Path::top(0), |x| {
            x.numbering.as_mut().unwrap().level = 1
        })
        .unwrap()
    });
    let (vede, _) = salvato(&corpo, |d| {
        d.split_paragraph(&pos(&Path::top(0), 0)).unwrap();
    });
    assert_eq!(vede, ["5. ", "6. uno", "7. due", "8. tre", "fine"]);
    let (vede, _) = salvato(&corpo, |d| invio(d, &Path::top(2), "quattro").unwrap());
    assert_eq!(vede[3], "8. quattro");
}

#[test]
fn togliere_una_voce_di_terzo_livello_non_sposta_le_altre() {
    let corpo = [
        "<text:list text:style-name=\"L1\"><text:list-item text:start-value=\"5\">\
         <text:p>uno</text:p><text:list><text:list-item><text:list><text:list-item>\
         <text:p>in fondo</text:p></text:list-item></text:list></text:list-item></text:list>\
         </text:list-item></text:list>",
        &p("fra"),
        &elenco(
            "text:continue-numbering=\"true\" ",
            &["due", "tre", "quattro"],
        ),
        &p("fine"),
    ]
    .concat();
    let (vede, _) = salvato(&corpo, |d| {
        d.body.remove(1);
    });
    assert_eq!(
        vede,
        ["5. uno", "fra", "6. due", "7. tre", "8. quattro", "fine"]
    );
}

#[test]
fn il_testo_nuovo_dopo_una_sezione_sta_fuori() {
    let corpo = "<text:p>prima</text:p><text:section text:name=\"S\"><text:p>uno</text:p>\
        <text:p>due</text:p></text:section><text:p>fine</text:p>";
    let nuova = |n: usize| dopo(corpo, |d| invio(d, &Path::top(n), "nuovo").unwrap());
    assert!(nuova(2).contains("<text:p>due</text:p></text:section><text:p>nuovo</text:p>"));
    assert!(nuova(1).contains("<text:p>uno</text:p><text:p>nuovo</text:p><text:p>due"));
    assert!(nuova(0).contains("<text:p>nuovo</text:p><text:section"));
    // La metà di un paragrafo della sezione è della sezione.
    let diviso = dopo(corpo, |d| {
        d.split_paragraph(&pos(&Path::top(2), 1)).unwrap();
    });
    assert!(
        diviso.contains("<text:p>ue</text:p></text:section>"),
        "{diviso}"
    );
    // Una sezione che comincia il documento.
    let testa = &corpo[corpo.find("<text:section").unwrap()..];
    let sopra = dopo(testa, |d| {
        d.split_paragraph(&pos(&Path::top(0), 0)).unwrap();
        d.insert_text(&pos(&Path::top(0), 0), "titolo", &Default::default())
            .unwrap();
    });
    assert!(
        sopra.starts_with("<text:p>titolo</text:p><text:section"),
        "{sopra}"
    );
}
