//! Taglia e Incolla nello stesso disegno: ciò che si copia com'è scritto
//! (un'immagine, le punte di una linea, un filtro, un collegamento) torna
//! uguale anche se l'originale non c'è più, o è cambiato dopo la copia
//! (`src/differenza_com_era.rs`).

#![cfg(feature = "completo")]

use std::collections::HashSet;

use crate::common::{self, applica::applica};
use crate::copia_aspetto::{senza, LIVELLO, SCELTO};
use crate::copia_immagine::{foglio, pixel_diversi};
use crate::livello_corrente::annulla_al_byte;
use fub_abi::{DrawingChange, DrawingLoss, DrawingLossKind, DrawingRefusal, DrawingSync};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

const PNG: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGP4z8DwHxkzkC4AADxAH+HggXe0AAAAAElFTkSuQmCC";

/// Un filtro dell'oggetto e uno condiviso, che se ne vanno con chi li usa.
const FILTRI: &str = r##"<filter id="rf1f1f1f1" fub:role="private" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="4"/></filter>
<filter id="rf2f2f2f2" fub:role="shared" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="2"/></filter>
</defs>"##;

fn pagina(dentro: &str) -> String {
    foglio(dentro).replace("</defs>", FILTRI)
}

/// Un disegno aperto e il suo file, che segue ogni comando come nell'editor.
struct Aperto {
    d: Disegno,
    testo: String,
}

impl Aperto {
    fn di(testo: &str) -> Aperto {
        let ds = common::disegni_con_inter();
        ds.filtra(Filtro::Tutte);
        let (d, _) = Disegno::apri_con(&ds, testo).expect("si apre");
        let testo = testo.to_string();
        Aperto { d, testo }
    }

    fn scrivi(&mut self, testo: String) {
        let sync = DrawingSync {
            revision: self.d.revisione() + 1,
            change: DrawingChange::Text {
                text: testo.clone(),
            },
        };
        self.d.sincronizza(sync).expect("il testo passa");
        let attesa = std::time::Duration::from_secs(30);
        assert!(self.d.aspetta_il_reimport(attesa));
        self.testo = testo;
    }

    /// Il comando, in un passo solo di Annulla.
    fn fa(&mut self, id: &str, scelti: &[&str], valore: Value) -> Result<(), DrawingRefusal> {
        let esito = common::esegui(&mut self.d, id, scelti, valore).expect("risponde");
        if let Some(no) = esito.refused {
            assert!(esito.ops.is_none(), "un rifiuto non scrive niente");
            return Err(no);
        }
        if let Some(ops) = &esito.ops {
            let ops: Value = serde_json::from_str(ops).unwrap();
            assert_eq!(ops.as_array().map(Vec::len), Some(1), "{id}: un passo");
            let dopo = senza_le_orfane(applica(&self.testo, &ops).expect("si applica"));
            annulla_al_byte(&common::disegni(), &self.testo, &dopo);
            self.scrivi(dopo);
        }
        Ok(())
    }

    fn incolla(&mut self) -> Result<(), DrawingRefusal> {
        self.fa("edit.pasteInPlace", &[], json!({}))
    }
}

/// Il client toglie dal file le risorse private e condivise con chi le usa
/// per ultimo.
fn senza_le_orfane(mut testo: String) -> String {
    loop {
        let orfana = ["private", "shared"].iter().find_map(|ruolo| {
            testo
                .split(&format!("\" fub:role=\"{ruolo}\""))
                .filter_map(|prima| prima.rsplit_once("id=\"").map(|x| x.1))
                .find(|id| {
                    id.starts_with('r')
                        && id.len() == 9
                        && !testo.contains(&format!("url(#{id})"))
                        && !testo.contains(&format!("href=\"#{id}\""))
                })
                .map(str::to_string)
        });
        match orfana {
            Some(id) => testo = senza(&testo, &id),
            None => return testo,
        }
    }
}

fn immagine(id: &str, a: &str) -> String {
    format!(
        r##"<image id="{id}" x="20" y="10" width="40" height="30" href="{PNG}"{a}><title>Una foto</title></image>"##
    )
}

fn linea(id: &str, a: &str) -> String {
    format!(
        r##"<path id="{id}" d="M20 10 L60 40 L90 20" fill="none" stroke="#ff0000" stroke-width="2"{a}/>"##
    )
}

/// Gli oggetti da provare, e ciò che ognuno tiene scritto.
fn casi() -> Vec<(String, Vec<&'static str>)> {
    let punte = r##" marker-start="url(#rp1p1p1p1)" marker-end="url(#rlink1001)""##;
    let girata = r##" marker-end="url(#punta)" transform="matrix(0.8 0.6 -0.6 0.8 0 0)""##;
    let privato = r##" filter="url(#rf1f1f1f1)""##;
    let marker = r##"<path d="M0 0 L6 3 L0 6 Z"/></marker>"##;
    let sfoca = r##"<feGaussianBlur stdDeviation="4"/></filter>"##;
    let gruppo = format!(
        r##"<g id="{SCELTO}" transform="translate(10 5)">{}{}<rect id="oc2c2c2c2" x="50" y="60" width="30" height="30" fill="#e69f00"{privato}/></g>"##,
        immagine("oc1c1c1c1", r#" opacity="0.5""#),
        linea("oc3c3c3c3", punte),
    );
    vec![
        (immagine(SCELTO, ""), vec![PNG, "<title>Una foto</title>"]),
        (
            immagine(SCELTO, r#" opacity="0.5" transform="rotate(10)""#),
            vec![PNG, r#"opacity="0.5""#],
        ),
        (
            immagine(SCELTO, "").replace(PNG, "immagini/foto.png"),
            vec![r#"href="immagini/foto.png""#],
        ),
        (
            linea(SCELTO, punte),
            vec![
                marker,
                r##"marker-end="url(#rlink1001)""##,
                r##"fub:marker="triangle medium end""##,
            ],
        ),
        (linea(SCELTO, girata), vec![r##"marker-end="url(#punta)""##]),
        (
            format!(
                r##"<rect id="{SCELTO}" x="20" y="10" width="40" height="40" fill="#56b4e9"{privato}/>"##
            ),
            vec![sfoca],
        ),
        (
            format!(
                r##"<rect id="{SCELTO}" x="20" y="10" width="40" height="40" fill="#56b4e9" filter="url(#rf2f2f2f2)"/>"##
            ),
            vec![r##"id="rf2f2f2f2" fub:role="shared""##],
        ),
        (gruppo, vec![PNG, marker, sfoca, r##"url(#rlink1001)"##]),
        (
            format!(
                r##"<a id="{SCELTO}" href="note/una.md"><title>Una nota</title><rect id="oc1c1c1c1" x="20" y="10" width="40" height="40" fill="#56b4e9"/></a>"##
            ),
            vec![r#"href="note/una.md""#, "<title>Una nota</title>"],
        ),
    ]
}

fn id_unici(testo: &str) {
    let mut visti = HashSet::new();
    for id in testo.split(" id=\"").skip(1) {
        let id = id.split('"').next().unwrap();
        assert!(visti.insert(id), "{id}: {testo}");
    }
}

/// `a` si vede come `b`; un arrotondamento della `transform` cambia pochi
/// pixel.
fn si_vede_come(a: &str, b: &str) {
    let diversi = pixel_diversi(a, b);
    assert!(diversi <= 5, "{diversi}: {a}");
}

#[test]
fn tagliato_e_incollato_torna_uguale() {
    for (dentro, tiene) in casi() {
        let mut a = Aperto::di(&senza_le_orfane(pagina(&dentro)));
        let prima = a.testo.clone();
        assert_eq!(a.fa("edit.cut", &[SCELTO], json!({})), Ok(()), "{dentro}");
        assert!(!a.testo.contains(SCELTO), "{}", a.testo);
        // Due volte: la seconda trova le risorse rimesse dalla prima.
        for volte in 1..=2 {
            assert_eq!(a.incolla(), Ok(()), "{dentro}");
            for cosa in &tiene {
                // Una risorsa condivisa resta una sola.
                let condivisa = cosa.contains("shared") || cosa.contains("triangle");
                let attese = if condivisa { 1 } else { volte };
                assert_eq!(a.testo.matches(cosa).count(), attese, "{cosa}: {}", a.testo);
            }
            id_unici(&a.testo);
            if volte == 1 {
                si_vede_come(&a.testo, &prima);
            }
        }
        // Salvato e riaperto, ogni oggetto si legge ancora.
        let (_, aperto) = common::apri(&a.testo);
        let letti = |x: &DrawingLoss| {
            x.kind != DrawingLossKind::Unmapped || x.detail.starts_with("dentro <defs>")
        };
        assert!(aperto.losses.iter().all(letti), "{:?}", aperto.losses);
    }
}

/// L'incollato è com'era alla copia, non com'è l'originale adesso.
#[test]
fn l_originale_cambiato_dopo_la_copia_non_conta() {
    for (dentro, tiene) in casi() {
        let mut a = Aperto::di(&senza_le_orfane(pagina(&dentro)));
        let prima = a.testo.clone();
        // Copiare non cambia il disegno: `empty` non è un rifiuto.
        let copia = a.fa("edit.copy", &[SCELTO], json!({}));
        assert_eq!(copia, Err(DrawingRefusal::Empty), "{dentro}");
        let cambiato = a
            .testo
            .replace("width=\"40\"", "width=\"70\"")
            .replace("L90 20", "L120 80")
            .replace(r##" marker-end="url(#punta)""##, "")
            .replace(r##" filter="url(#rf1f1f1f1)""##, "");
        a.scrivi(senza_le_orfane(cambiato));
        assert_eq!(a.incolla(), Ok(()), "{dentro}");
        for cosa in &tiene {
            assert!(a.testo.contains(cosa), "{cosa}: {}", a.testo);
        }
        id_unici(&a.testo);
        let sola = senza_le_orfane(senza(&a.testo, SCELTO));
        si_vede_come(&sola, &prima);
    }
}

/// Nel gruppo nuovo la pittura sarebbe un'altra: l'incollato si porta la sua.
#[test]
fn la_pittura_del_gruppo_tagliato_resta() {
    let dentro = format!(
        r##"<g id="oc1c1c1c1" stroke="#0072b2" stroke-width="6" transform="translate(30 10)"><path id="{SCELTO}" d="M20 10 L60 40" fill="none" marker-end="url(#rp1p1p1p1)"/><rect id="oc2c2c2c2" x="150" y="60" width="30" height="30"/></g>"##
    );
    let mut a = Aperto::di(&senza_le_orfane(pagina(&dentro)));
    let prima = a.testo.clone();
    a.fa("edit.cut", &[SCELTO], json!({})).expect("si taglia");
    assert_eq!(a.incolla(), Ok(()));
    si_vede_come(&a.testo, &prima);
    assert!(a.testo.contains("marker-end"), "{}", a.testo);
}

/// Una risorsa di un altro programma che nel file non c'è più, o il carattere
/// che il gruppo di prima dava: meglio un no che un oggetto diverso.
#[test]
fn cio_che_non_si_sa_tenere_si_rifiuta() {
    let punta = linea(SCELTO, r##" marker-end="url(#punta)""##);
    let mut a = Aperto::di(&pagina(&punta));
    a.fa("edit.cut", &[SCELTO], json!({})).expect("si taglia");
    a.scrivi(senza(&a.testo, "punta"));
    let senza_punta = a.testo.clone();
    assert_eq!(a.incolla(), Err(DrawingRefusal::Unsupported));
    assert_eq!(a.testo, senza_punta);

    // Il carattere del gruppo vale anche per i testi, e il livello non lo dà.
    let nel_gruppo = format!(
        r##"<g id="oc1c1c1c1" font-family="serif">{}<rect id="oc2c2c2c2" x="150" y="60" width="30" height="30"/></g>"##,
        immagine(SCELTO, "")
    );
    let mut a = Aperto::di(&pagina(&nel_gruppo));
    a.fa("edit.cut", &[SCELTO], json!({})).expect("si taglia");
    assert_eq!(a.incolla(), Err(DrawingRefusal::Unsupported));
}

/// Un connettore tagliato coi suoi oggetti resta agganciato a loro.
#[test]
fn un_connettore_tagliato_coi_suoi_oggetti_resta_agganciato() {
    let dentro = format!(
        r##"<rect id="oc1c1c1c1" x="20" y="10" width="40" height="40" fill="#56b4e9"/>
<rect id="oc2c2c2c2" x="150" y="10" width="40" height="40" fill="#56b4e9"/>
<path id="{SCELTO}" d="M60 30 L150 30" fill="none" stroke="#000000" marker-end="url(#rlink1001)" fub:from="oc1c1c1c1 right" fub:to="oc2c2c2c2 left"/>"##
    );
    let mut a = Aperto::di(&senza_le_orfane(pagina(&dentro)));
    let prima = a.testo.clone();
    let tutti = ["oc1c1c1c1", "oc2c2c2c2", SCELTO];
    a.fa("edit.cut", &tutti, json!({})).expect("si taglia");
    assert_eq!(a.incolla(), Ok(()));
    si_vede_come(&a.testo, &prima);
    for capo in ["fub:from=\"", "fub:to=\""] {
        let id = a.testo.split(capo).nth(1).expect(capo);
        let id = id.split(' ').next().unwrap();
        assert!(!tutti.contains(&id), "{}", a.testo);
        assert!(a.testo.contains(&format!(" id=\"{id}\"")), "{}", a.testo);
    }
    assert!(a.testo.contains(LIVELLO));
}

/// Le forme del formato, le forme semplici e i testi: ciò che ognuno tiene
/// scritto. Il motore da solo ne scriverebbe un tracciato, o un testo piano.
fn forme() -> Vec<(String, Vec<&'static str>)> {
    let t = "<title>Un titolo</title><desc>Due parole</desc>";
    let semplici = [
        (
            "rect",
            r##"x="20" y="10" width="40" height="30" rx="5""##,
            vec!["<rect", r#"rx="5""#],
        ),
        (
            "rect",
            r##"x="20" y="10" width="40" height="30" transform="matrix(0.8 0.6 -0.6 0.8 0 0)" stroke="#ff0000" stroke-dasharray="6 4""##,
            vec!["<rect", "transform=", "stroke-dasharray"],
        ),
        ("circle", r##"cx="60" cy="50" r="20""##, vec!["<circle"]),
        (
            "ellipse",
            r##"cx="60" cy="50" rx="30" ry="20" opacity="0.5""##,
            vec!["<ellipse", r#"opacity="0.5""#],
        ),
        (
            "path",
            r##"fub:shape="star" fub:geom="60 50 20 5 0.382 0 0" d="M60 30 L80 50 L60 70 L40 50 Z""##,
            vec![r#"fub:shape="star""#, "fub:geom="],
        ),
        (
            "path",
            r##"fub:shape="arrow" fub:geom="20 10 120 50" d="M20 10 L120 50 M108 51 L120 50 L112 41" stroke="#ff0000" transform="matrix(0.8 0.6 -0.6 0.8 0 0)""##,
            vec![r#"fub:shape="arrow""#, "fub:geom="],
        ),
    ];
    let mut fuori: Vec<_> = semplici
        .into_iter()
        .map(|(tag, a, mut tiene)| {
            tiene.push("<title>Un titolo</title>");
            tiene.push("<desc>Due parole</desc>");
            (
                format!(r##"<{tag} id="{SCELTO}" {a} fill="#56b4e9">{t}</{tag}>"##),
                tiene,
            )
        })
        .collect();
    fuori.push((
        format!(
            r##"<text id="{SCELTO}" x="20" y="60" font-family="Inter" font-size="20" fill="#000000"><title>Un titolo</title><tspan x="20" dy="0">Due <tspan fill="#ff0000">parole</tspan></tspan><tspan x="20" dy="24">sotto</tspan></text>"##
        ),
        vec![r##"<tspan fill="#ff0000">parole</tspan>"##, "<title>Un titolo</title>"],
    ));
    fuori.push((
        format!(
            r##"<g id="{SCELTO}"><title>Un titolo</title><rect id="oc1c1c1c1" x="20" y="10" width="40" height="30" fill="#56b4e9"><title>Dentro</title></rect><circle id="oc2c2c2c2" cx="90" cy="30" r="10"/></g>"##
        ),
        vec!["<title>Un titolo</title>", "<title>Dentro</title>", "<rect", "<circle"],
    ));
    fuori
}

/// Quante volte `cosa` c'è in `testo` in più che in `prima`.
fn in_piu(testo: &str, prima: &str, cosa: &str) -> usize {
    testo.matches(cosa).count() - prima.matches(cosa).count()
}

#[test]
fn una_forma_tagliata_e_incollata_resta_una_forma() {
    for (dentro, tiene) in forme() {
        let mut a = Aperto::di(&pagina(&dentro));
        let prima = a.testo.clone();
        assert_eq!(a.fa("edit.cut", &[SCELTO], json!({})), Ok(()), "{dentro}");
        let vuoto = a.testo.clone();
        for volte in 1..=2 {
            assert_eq!(a.incolla(), Ok(()), "{dentro}");
            for cosa in &tiene {
                assert_eq!(in_piu(&a.testo, &vuoto, cosa), volte, "{cosa}: {}", a.testo);
            }
            id_unici(&a.testo);
            if volte == 1 {
                si_vede_come(&a.testo, &prima);
            }
        }
    }
}

#[test]
fn una_forma_cambiata_dopo_la_copia_si_incolla_com_era() {
    for (dentro, tiene) in forme() {
        let mut a = Aperto::di(&pagina(&dentro));
        let prima = a.testo.clone();
        let copia = a.fa("edit.copy", &[SCELTO], json!({}));
        assert_eq!(copia, Err(DrawingRefusal::Empty), "{dentro}");
        let senza_originale = senza(&a.testo, SCELTO);
        let cambiato = a
            .testo
            .replace("width=\"40\"", "width=\"70\"")
            .replace("r=\"", "r=\"1")
            .replace("rx=\"30", "rx=\"45")
            .replace("Un titolo", "Un altro")
            .replace("20 5 0.382", "30 5 0.382")
            .replace("L120 50", "L150 90")
            .replace("parole", "frasi");
        a.scrivi(cambiato);
        assert_eq!(a.incolla(), Ok(()), "{dentro}");
        let sola = senza(&a.testo, SCELTO);
        for cosa in &tiene {
            assert_eq!(in_piu(&sola, &senza_originale, cosa), 1, "{cosa}: {sola}");
        }
        id_unici(&a.testo);
        si_vede_come(&sola, &prima);
    }
}

/// Duplica segue l'oggetto di adesso, non quello preso con Copia.
#[test]
fn duplica_dopo_copia_segue_il_file() {
    let (dentro, _) = forme().swap_remove(4);
    let mut a = Aperto::di(&pagina(&dentro));
    let copia = a.fa("edit.copy", &[SCELTO], json!({}));
    assert_eq!(copia, Err(DrawingRefusal::Empty));
    let cambiato = a.testo.replace("20 5 0.382", "30 5 0.382");
    a.scrivi(cambiato.replace("Un titolo", "Un altro"));
    assert_eq!(a.fa("edit.duplicate", &[SCELTO], json!({})), Ok(()));
    assert_eq!(a.testo.matches("30 5 0.382").count(), 2, "{}", a.testo);
    assert_eq!(a.testo.matches("Un altro").count(), 2, "{}", a.testo);
}

/// La sfumatura che usava solo lei se ne va con lei: l'incollata non nomina
/// una risorsa che non c'è.
#[test]
fn una_forma_con_la_sua_sfumatura_non_nomina_cio_che_manca() {
    let sfumatura = r##"<linearGradient id="rf3f3f3f3" fub:role="private"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs>"##;
    let forma = forme()[4].0.replace("#56b4e9", "url(#rf3f3f3f3)");
    let mut a = Aperto::di(&pagina(&forma).replacen("</defs>", sfumatura, 1));
    let prima = a.testo.clone();
    a.fa("edit.cut", &[SCELTO], json!({})).expect("si taglia");
    assert!(!a.testo.contains("rf3f3f3f3"), "{}", a.testo);
    assert_eq!(a.incolla(), Ok(()));
    for nominata in a.testo.split("url(#").skip(1) {
        let id = nominata.split(')').next().unwrap();
        assert!(a.testo.contains(&format!("id=\"{id}\"")), "{}", a.testo);
    }
    si_vede_come(&a.testo, &prima);
}
