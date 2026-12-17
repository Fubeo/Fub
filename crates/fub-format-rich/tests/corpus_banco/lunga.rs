//! Il documento lungo delle misure: 48 capitoli, ognuno su una pagina sua
//! (il titolo comincia la pagina e il testo non arriva in fondo), con
//! l'intestazione e il piè «Pagina N di M».

use super::pacchetto::{docx, Parts, Props};
use super::testo::*;

/// Quante pagine.
pub const PAGES: usize = 48;

/// Le frasi da cui si compone il testo: sempre le stesse, in un ordine che
/// cambia da paragrafo a paragrafo.
const SENTENCES: [&str; 12] = [
    "Il fondo antico della biblioteca conta poco più di tremila volumi, arrivati in tre lasciti fra il 1860 e il 1931.",
    "Ogni volume ha una scheda: l'autore, il titolo, lo stampatore, l'anno, la legatura e lo stato della carta.",
    "Le schede del primo lascito sono scritte a mano, in un corsivo regolare che si legge senza fatica.",
    "Le legature in pergamena sono le più robuste; quelle in mezza pelle soffrono l'umidità della sala a nord.",
    "Nel 1987 un'alluvione ha bagnato i palchetti bassi, e cinquantadue volumi sono stati asciugati uno per uno.",
    "I timbri di possesso raccontano dove sono passati i libri prima di arrivare qui, a volte per tre o quattro mani.",
    "Le note a margine sono spesso più interessanti del testo: conti, ricette, nomi di battesimo, il prezzo pagato.",
    "La sala di lettura apre il martedì e il giovedì; i volumi si consultano con i guanti, sul leggio di legno.",
    "Le fotografie delle pagine si chiedono allo sportello e si ricevono per posta elettronica in una settimana.",
    "Il catalogo in rete riporta le schede del primo e del secondo lascito; il terzo è ancora da riversare.",
    "Gli incunaboli sono sei, tutti stampati a Venezia fra il 1478 e il 1499, e stanno nell'armadio blindato.",
    "Chi studia il fondo trova nella guida l'elenco delle collocazioni, con le vecchie segnature accanto alle nuove.",
];

fn paragraph(chapter: usize, index: usize) -> String {
    (0..4)
        .map(|n| SENTENCES[(chapter * 7 + index * 3 + n * 5) % SENTENCES.len()])
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn lunga() -> Vec<u8> {
    let mut body = String::new();
    for chapter in 0..PAGES {
        let ppr = if chapter == 0 { "" } else { PAGE_BREAK_BEFORE };
        body.push_str(&p(
            "Heading1",
            ppr,
            &t(&format!("Capitolo {}", chapter + 1)),
        ));
        for index in 0..5 {
            body.push_str(&para(&paragraph(chapter, index)));
        }
    }
    body.push_str(&section(&running(Some(1), Some(1)), "", ""));
    docx(&Parts {
        body,
        headers: vec![p(
            "Header",
            "",
            &t("Il fondo antico · Guida per chi studia"),
        )],
        footers: vec![p(
            "Footer",
            &jc("right"),
            &(t("Pagina ") + &page_field() + &t(" di ") + &pages_field()),
        )],
        props: Props {
            title: "Il fondo antico",
            ..Props::default()
        },
        ..Parts::default()
    })
}
