//! La lettera di prestito del simulatore (`PLAN-ui/src/docx-model.js`,
//! `dxSampleLettera`): revisioni, un commento con la risposta, note a piè di
//! pagina e di chiusura, un'immagine e una casella ancorate, un'equazione, una
//! tabella, elenchi, una citazione, e una seconda sezione a due colonne con
//! la numerazione delle pagine che ricomincia.

use super::pacchetto::{docx, png, Comment, Parts, Props};
use super::testo::*;

const ME: &str = "Biblioteca civica";
const ELENA: &str = "Elena Ferri";
const IERI: &str = "2026-11-19T17:52:00Z";
const OGGI: &str = "2026-11-20T09:10:00Z";

/// Un punto in EMU.
const PT: u32 = 12_700;

pub fn lettera() -> Vec<u8> {
    docx(&parts())
}

fn parts() -> Parts {
    let mut body = String::new();
    body.push_str(&p(
        "",
        &(jc("right") + &spacing(0, 16)),
        &t("Verona, 20 novembre 2026"),
    ));
    body.push_str(&p(
        "",
        &spacing(0, 16),
        &t("Al Museo Rossi\nalla c.a. della dott.ssa Elena Ferri"),
    ));
    body.push_str(&p(
        "",
        &spacing(0, 14),
        &(b("Oggetto:") + &t(" richiesta di prestito per la «Mostra di primavera»")),
    ));
    body.push_str(&para("Gentile dottoressa,"));
    body.push_str(&p(
        "",
        "",
        &(barche()
            + &t("per la mostra che apriremo il 21 marzo 2027 chiediamo in prestito l'olio su tela «Le barche» (1921)")
            + &footnote(1)
            + &t(", che chiuderebbe il percorso sulla parete lunga della sala grande.")),
    ));
    body.push_str(&p(
        "",
        "",
        &(t("L'opera viaggerebbe nella sua cassa, ")
            + &ins(
                1,
                ME,
                IERI,
                &t("con assicurazione chiodo a chiodo a nostro carico"),
            )
            + &t("; in sala la luce non supera i ")
            + &del(2, ELENA, OGGI, "duecento")
            + &ins(3, ELENA, OGGI, &t("centocinquanta"))
            + &t(" lux")
            + &footnote(2)
            + &t(" e la temperatura resta fra 18 e 22 gradi.")),
    ));
    body.push_str(&p(
        "",
        "",
        &(t("Il ritiro potrebbe avvenire nella ")
            + &commented(&[0, 1], &t("seconda settimana di marzo"))
            + &t("; la restituzione ")
            + &hl("entro il 30 giugno")
            + &t(".")),
    ));
    body.push_str(&p(
        "",
        "",
        &(t("Restiamo a disposizione per il verbale di consegna")
            + &endnote(1)
            + &t(" e per ogni condizione che vorrà indicarci.")),
    ));
    body.push_str(&p(
        "",
        &spacing(10, 8),
        &(t("Con i migliori saluti,\n") + &i("la direzione")),
    ));

    // Allegato A, su una pagina nuova.
    body.push_str(&p("Heading1", PAGE_BREAK_BEFORE, &t("Allegato A")));
    body.push_str(&p(
        "",
        "",
        &(in_breve() + &t("Le opere che chiediamo in prestito, con il valore da assicurare e le condizioni della sala.")),
    ));
    body.push_str(&h(2, "Le opere"));
    body.push_str(&opere());
    body.push_str(&p(
        "",
        &spacing(8, 8),
        &t("Il valore da assicurare è la somma dei valori delle tre opere:"),
    ));
    body.push_str(&p("", &(jc("center") + &spacing(2, 10)), EQUATION));
    body.push_str(&h(2, "Le condizioni della sala"));
    for item in [
        "Luce: non oltre 150 lux, senza ultravioletti.",
        "Temperatura fra 18 e 22 gradi; umidità relativa fra il 45 e il 55 per cento.",
        "Sorveglianza negli orari di apertura; di notte, allarme collegato.",
    ] {
        body.push_str(&li(1, 0, &t(item)));
    }
    body.push_str(&p(
        "Quote",
        "",
        &t("Il prestatore può ritirare l'opera in ogni momento, con un preavviso di dieci giorni."),
    ));
    body.push_str(&h(2, "I tempi"));
    body.push_str(&li(2, 0, &t("Ritiro: seconda settimana di marzo.")));
    body.push_str(&li(2, 0, &t("Allestimento: dal 15 al 19 marzo.")));
    // L'ultimo paragrafo della prima sezione porta la sezione.
    body.push_str(&p(
        "ListParagraph",
        &format!(
            r#"<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>{}"#,
            section(&running(Some(1), Some(1)), "", "")
        ),
        &t("Restituzione: entro il 30 giugno."),
    ));

    // Allegato B: la seconda sezione, a due colonne, da pagina 1.
    body.push_str(&h(1, "Allegato B"));
    body.push_str(&p(
        "",
        &spacing(0, 10),
        &t("A chi chiediamo le opere, e chi risponde per ciascuna. L'elenco segue l'ordine del percorso in sala."),
    ));
    for (name, text) in [
        ("Museo Rossi", "Via dei Mille 12, Verona. Risponde la dott.ssa Elena Ferri, conservatrice. Presta «Le barche»."),
        ("Collezione Bassi", "Corso Porta Nuova 4, Verona. Risponde il signor Andrea Bassi. Presta il «Ritratto di S.»."),
        ("Archivio del porto", "Lungolago 1, Bardolino. Risponde l'archivista, Marta Gelmini. Presta la «Veduta del porto»."),
        ("Assicurazione", "Polizza chiodo a chiodo con Assicura Arte, n. 2026/118: copre trasporto, allestimento e sosta in sala."),
        ("Trasporto", "Ditta Trasporti d'arte Leoni, con furgone climatizzato e due accompagnatori per ogni viaggio."),
        ("Allestimento", "Lo studio Fontana prepara le pareti, la luce e le didascalie; il cantiere dura cinque giorni."),
    ] {
        body.push_str(&h(3, name));
        body.push_str(&p("", &spacing(0, 8), &t(text)));
    }
    body.push_str(&section(
        &running(Some(2), Some(1)),
        "nextPage",
        r#"<w:pgNumType w:start="1"/><w:cols w:num="2" w:space="708"/>"#,
    ));

    Parts {
        body,
        headers: vec![
            p("Header", "", &t("Biblioteca civica · Sala delle mostre")),
            p("Header", "", &t("Allegato B · I prestatori")),
        ],
        footers: vec![p("Footer", "", &(t("Lettera di prestito\t") + &page_field()))],
        footnotes: vec![
            "Inventario 1921/14. Il quadro è già stato prestato nel 2019 al Museo di Trento, alle stesse condizioni.".into(),
            "La luce si misura col luxmetro all'altezza dell'opera, a sala aperta.".into(),
        ],
        endnotes: vec!["Il modello del verbale è quello della Soprintendenza, edizione 2024.".into()],
        comments: vec![
            Comment {
                id: 0,
                author: ELENA,
                initials: "EF",
                date: "2026-11-20T09:14:00Z",
                text: "Il trasportatore è libero solo l'11 e il 12: lo scriviamo?",
                parent: None,
                done: false,
            },
            Comment {
                id: 1,
                author: ME,
                initials: "BC",
                date: "2026-11-20T09:40:00Z",
                text: "Sì, propongo giovedì 11.",
                parent: Some(0),
                done: false,
            },
        ],
        media: vec![("barche.png", png(148, 111))],
        props: Props {
            title: "Richiesta di prestito",
            subject: "Mostra di primavera",
            ..Props::default()
        },
        track: false,
    }
}

/// «Le barche», ancorata a destra del paragrafo, col testo attorno.
fn barche() -> String {
    let (w, h, x, y) = (148 * PT, 111 * PT, 303 * PT, 2 * PT);
    format!(
        r#"<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>{x}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>{y}</wp:posOffset></wp:positionV><wp:extent cx="{w}" cy="{h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="1" name="Le barche" descr="«Le barche», olio su tela, 1921"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="barche.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{w}" cy="{h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>"#
    )
}

/// La casella «In breve», ancorata a destra, col fondo e il filo.
fn in_breve() -> String {
    let (w, h, x) = (151 * PT, 57 * PT, 300 * PT);
    let content = p("", &spacing(0, 4), &b("In breve"))
        + &p("", &spacing(0, 0), &t("3 opere, 88.700 € da assicurare."))
        + &p(
            "",
            &spacing(0, 0),
            &t("In sala dal 21 marzo al 30 giugno 2027."),
        );
    format!(
        r#"<w:r><w:drawing><wp:anchor distT="45720" distB="45720" distL="114300" distR="114300" simplePos="0" relativeHeight="251660288" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>{x}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="{w}" cy="{h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="2" name="In breve"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{w}" cy="{h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="F6F1E6"/></a:solidFill><a:ln w="6350"><a:solidFill><a:srgbClr val="CFC4AB"/></a:solidFill></a:ln></wps:spPr><wps:txbx><w:txbxContent>{content}</w:txbxContent></wps:txbx><wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="t" anchorCtr="0"><a:spAutoFit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>"#
    )
}

/// La somma dei valori, come la scrive l'editor delle equazioni di Word.
const EQUATION: &str = r#"<m:oMath><m:r><m:t>V=</m:t></m:r><m:nary><m:naryPr><m:chr m:val="∑"/><m:limLoc m:val="undOvr"/><m:supHide m:val="1"/></m:naryPr><m:sub><m:r><m:t>i</m:t></m:r></m:sub><m:sup/><m:e><m:sSub><m:e><m:r><m:t>v</m:t></m:r></m:e><m:sub><m:r><m:t>i</m:t></m:r></m:sub></m:sSub></m:e></m:nary><m:r><m:t>=48 000+31 500+9 200=88 700 €</m:t></m:r></m:oMath>"#;

/// La tabella delle opere: la prima riga è l'intestazione, con il fondo.
fn opere() -> String {
    let rows = [
        ["N.", "Opera", "Anno", "Valore assicurato"],
        ["1", "Le barche, olio su tela", "1921", "48.000 €"],
        ["2", "Ritratto di S., olio su tavola", "1908", "31.500 €"],
        ["3", "Veduta del porto, acquerello", "1913", "9.200 €"],
    ];
    let cells: Vec<Vec<String>> = rows
        .iter()
        .enumerate()
        .map(|(r, row)| {
            row.iter()
                .enumerate()
                .map(|(c, text)| {
                    let run = if r == 0 { b(text) } else { t(text) };
                    let ppr = if c == 3 { jc("right") } else { String::new() };
                    p("", &(spacing(0, 0) + &ppr), &run)
                })
                .collect()
        })
        .collect();
    table(&[771, 4819, 1349, 2699], &cells, true, Some("EFE9DC"), "")
}
