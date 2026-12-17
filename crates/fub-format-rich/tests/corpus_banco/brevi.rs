//! I documenti brevi del banco: il verbale (`.odt`) e l'elenco vecchio
//! (`.rtf`) del simulatore (`dxSampleVerbale`, `dxSampleVecchio`), il file
//! rotto, e i tre documenti che mostrano una parte sola: i commenti con le
//! risposte, le revisioni, le proprietà.

use super::lettera::lettera;
use super::pacchetto::{docx, Comment, Parts, Props};
use super::testo::*;

const ME: &str = "Biblioteca civica";
const ELENA: &str = "Elena Ferri";
const MARTA: &str = "Marta Gelmini";
const ANDREA: &str = "Andrea Bassi";

/// Il modello WordCraft di un `.docx` scritto qui, per gli esportatori.
fn model(parts: &Parts) -> wordcraft_doc::Document {
    wordcraft_docx::read(&docx(parts)).expect("il docx del banco si legge")
}

fn verbale_parts() -> Parts {
    let mut body = String::new();
    body.push_str(&h(1, "Verbale di consegna"));
    body.push_str(&p(
        "",
        "",
        &(t("Oggi, ")
            + &hl("…… marzo 2027")
            + &t(", nella sala grande della Biblioteca civica, il Museo Rossi consegna l'opera descritta qui sotto.")),
    ));
    let rows: Vec<Vec<String>> = [
        ("Opera", "«Le barche», olio su tela"),
        ("Anno", "1921"),
        ("Misure", "74 × 98 cm, con cornice 92 × 116"),
        ("Inventario", "1921/14"),
    ]
    .iter()
    .map(|(label, value)| {
        vec![
            p("", &spacing(0, 0), &b(label)),
            p("", &spacing(0, 0), &t(value)),
        ]
    })
    .collect();
    body.push_str(&table(
        &[3084, 6554],
        &rows,
        false,
        None,
        HORIZONTAL_BORDERS,
    ));
    body.push_str(&h(2, "Lo stato dell'opera"));
    body.push_str(&p(
        "ListParagraph",
        &(r#"<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>"#.to_owned()
            + &spacing(0, 2)),
        &t("Cornice integra, nessun distacco di colore."),
    ));
    body.push_str(&p(
        "ListParagraph",
        &(r#"<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>"#.to_owned()
            + &spacing(0, 2)),
        &t("Retro: etichetta della mostra del 2019 al Museo di Trento."),
    ));
    body.push_str(&li(
        1,
        0,
        &t("Cassa aperta alla presenza di entrambe le parti."),
    ));
    body.push_str(&p(
        "",
        &spacing(28, 8),
        &t("Per il Museo Rossi\t\t\tPer la Biblioteca civica"),
    ));
    body.push_str(&para("…………………………\t\t\t…………………………"));
    body.push_str(&section(&running(Some(1), None), "", ""));
    Parts {
        body,
        headers: vec![p("Header", "", &t("Biblioteca civica · Verbale"))],
        props: Props {
            title: "Verbale di consegna",
            ..Props::default()
        },
        ..Parts::default()
    }
}

/// Il verbale, in OpenDocument: lo scrive l'esportatore ODT di WordCraft
/// (il codec ODT di Fub legge, non scrive).
pub fn verbale() -> Vec<u8> {
    wordcraft_formats::odt::export(&model(&verbale_parts())).expect("l'odt del verbale")
}

/// L'elenco del 2019, in RTF: lo scrive l'esportatore RTF di WordCraft.
pub fn vecchio() -> Vec<u8> {
    let mut body = String::new();
    body.push_str(&h(1, "Elenco delle opere, 2019"));
    body.push_str(&para(
        "Le opere della mostra «Il lago dipinto», Museo di Trento, dal 4 maggio al 1° settembre 2019.",
    ));
    for item in [
        "«Le barche», olio su tela, 1921 — Museo Rossi",
        "«Mattino a Lazise», olio su tavola, 1915 — collezione privata",
        "«Veduta del porto», acquerello, 1913 — Archivio del porto",
        "«Pescatori», carboncino, 1910 — Collezione Bassi",
    ] {
        body.push_str(&p(
            "ListParagraph",
            &(r#"<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>"#.to_owned()
                + &spacing(0, 2)),
            &t(item),
        ));
    }
    body.push_str(&p(
        "",
        &spacing(10, 8),
        &t("Il catalogo è esaurito; una copia sta nella biblioteca del museo."),
    ));
    body.push_str(&section("", "", ""));
    let parts = Parts {
        body,
        props: Props {
            title: "Elenco delle opere, 2019",
            ..Props::default()
        },
        ..Parts::default()
    };
    let rtf = wordcraft_formats::rtf::export(&model(&parts)).expect("l'rtf dell'elenco");
    // L'esportatore di WordCraft scrive sempre l'inglese (`\deflang1033`); Word
    // per un elenco in italiano scrive 1040. Il lettore RTF oggi la lingua non
    // la legge: il pacchetto dice `en-US` lo stesso (`meta.json`).
    assert!(
        rtf.contains("\\deflang1033"),
        "l'rtf dell'elenco non dice la lingua"
    );
    rtf.replacen("\\deflang1033", "\\deflang1040", 1)
        .into_bytes()
}

/// La lettera troncata a metà: lo zip non ha più l'indice in fondo, e non si
/// apre.
pub fn rotto() -> Vec<u8> {
    let mut bytes = lettera();
    bytes.truncate(bytes.len() / 2);
    bytes
}

/// Il programma della mostra, con tre discussioni: una con due risposte, una
/// chiusa, una senza risposta.
pub fn commenti() -> Vec<u8> {
    let mut body = String::new();
    body.push_str(&h(1, "La mostra di primavera: il programma"));
    body.push_str(&p(
        "",
        "",
        &(commented(&[0, 1, 2], &t("La mostra apre il 21 marzo 2027"))
            + &t(" e chiude il 30 giugno; l'ingresso è libero, come per tutte le mostre della biblioteca.")),
    ));
    body.push_str(&p(
        "",
        "",
        &(t("Le visite guidate sono ")
            + &commented(&[3, 4], &t("il sabato alle 16"))
            + &t(", su prenotazione, per gruppi di venti persone al massimo.")),
    ));
    body.push_str(&p(
        "",
        "",
        &(t("Il catalogo esce in aprile, con ")
            + &commented(&[5], &t("le schede delle tre opere"))
            + &t(" e un saggio sul lago nella pittura del primo Novecento.")),
    ));
    body.push_str(&h(2, "Chi fa che cosa"));
    for item in [
        "Il Museo Rossi presta «Le barche» e scrive la scheda.",
        "La biblioteca cura l'allestimento, le visite e il comunicato.",
        "Lo studio Fontana prepara le pareti e la luce.",
    ] {
        body.push_str(&li(1, 0, &t(item)));
    }
    body.push_str(&section("", "", ""));
    let comment = |id, author, initials, date, text, parent, done| Comment {
        id,
        author,
        initials,
        date,
        text,
        parent,
        done,
    };
    docx(&Parts {
        body,
        comments: vec![
            comment(
                0,
                MARTA,
                "MG",
                "2026-11-18T10:02:00Z",
                "Il 21 è domenica: apriamo sabato 20?",
                None,
                false,
            ),
            comment(
                1,
                ME,
                "BC",
                "2026-11-18T11:15:00Z",
                "Meglio di sì, la sala è libera dal 19.",
                Some(0),
                false,
            ),
            comment(
                2,
                MARTA,
                "MG",
                "2026-11-18T11:40:00Z",
                "Allora lo scrivo nel comunicato.",
                Some(0),
                false,
            ),
            comment(
                3,
                ANDREA,
                "AB",
                "2026-11-17T16:20:00Z",
                "Anche la domenica mattina?",
                None,
                true,
            ),
            comment(
                4,
                ME,
                "BC",
                "2026-11-17T17:05:00Z",
                "Sì, alle 11: l'ho aggiunto al calendario.",
                Some(3),
                true,
            ),
            comment(
                5,
                ELENA,
                "EF",
                "2026-11-19T09:30:00Z",
                "Le schede le scriviamo noi, o il curatore?",
                None,
                false,
            ),
        ],
        props: Props {
            title: "Il programma della mostra",
            ..Props::default()
        },
        ..Parts::default()
    })
}

/// Il comunicato, con le modifiche registrate di due persone: inserimenti,
/// cancellazioni e un cambio di formato. Il registro resta acceso.
pub fn revisioni() -> Vec<u8> {
    const IERI: &str = "2026-11-19T15:30:00Z";
    const OGGI: &str = "2026-11-20T10:05:00Z";
    let mut body = String::new();
    body.push_str(&h(1, "Comunicato stampa"));
    body.push_str(&p(
        "",
        "",
        &(t("Dal ")
            + &del(1, MARTA, IERI, "21")
            + &ins(2, MARTA, IERI, &t("20"))
            + &t(" marzo al 30 giugno 2027 la Biblioteca civica ospita la ")
            + &format_change(3, ELENA, OGGI, "<w:b/><w:bCs/>", "", "Mostra di primavera")
            + &t(", con tre opere sul lago di Garda prestate da musei e collezioni della città.")),
    ));
    body.push_str(&p(
        "",
        "",
        &(t("Al centro della sala c'è «Le barche» (1921) del Museo Rossi")
            + &ins(
                4,
                ELENA,
                OGGI,
                &t(", esposta per la prima volta dopo il restauro"),
            )
            + &t(". ")
            + &del(5, ELENA, OGGI, "Accanto, due opere minori. ")
            + &t("L'ingresso è libero, dal martedì alla domenica.")),
    ));
    body.push_str(&p(
        "",
        "",
        &(t("Le visite guidate sono il sabato alle 16")
            + &ins(6, MARTA, IERI, &t(" e la domenica alle 11"))
            + &t("; si prenotano allo sportello o al telefono.")),
    ));
    body.push_str(&p(
        "",
        &jc("right"),
        &format_change(
            7,
            MARTA,
            IERI,
            "<w:i/><w:iCs/>",
            "",
            "Ufficio stampa della Biblioteca civica",
        ),
    ));
    body.push_str(&section("", "", ""));
    docx(&Parts {
        body,
        props: Props {
            title: "Comunicato stampa",
            ..Props::default()
        },
        track: true,
        ..Parts::default()
    })
}

/// La scheda dell'opera, con tutte le proprietà del documento compilate.
pub fn info() -> Vec<u8> {
    let mut body = String::new();
    body.push_str(&p("Title", "", &t("Le barche")));
    body.push_str(&p(
        "",
        "",
        &i("Olio su tela, 74 × 98 cm, 1921. Museo Rossi, inventario 1921/14."),
    ));
    body.push_str(&para(
        "Tre barche a vela tirate in secca sulla riva di Lazise, nella luce bassa del tardo pomeriggio. Il lago occupa la metà alta del quadro, con il monte Baldo appena accennato all'orizzonte.",
    ));
    body.push_str(&para(
        "Il quadro è stato restaurato nel 2024: la pulitura ha ritrovato l'azzurro del cielo, che una vernice ingiallita aveva spento.",
    ));
    body.push_str(&h(2, "Mostre"));
    body.push_str(&li(1, 0, &t("«Il lago dipinto», Museo di Trento, 2019.")));
    body.push_str(&li(
        1,
        0,
        &t("«Mostra di primavera», Biblioteca civica, 2027."),
    ));
    body.push_str(&section("", "", ""));
    docx(&Parts {
        body,
        props: Props {
            title: "Scheda: «Le barche»",
            subject: "Mostra di primavera",
            creator: ELENA,
            keywords: "mostra; prestito; Le barche",
            description: "La scheda dell'opera per il catalogo della mostra.",
            last_modified_by: ME,
            revision: 7,
            created: "2026-10-02T08:30:00Z",
            modified: "2026-11-18T16:05:00Z",
            company: "Museo Rossi",
            category: "Schede",
        },
        ..Parts::default()
    })
}
