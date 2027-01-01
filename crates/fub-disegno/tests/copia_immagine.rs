//! La copia di un'immagine, sola, in un gruppo o nel suo livello: la stessa
//! figura, coi byte o il percorso com'erano scritti, un id nuovo, e Annulla al
//! byte. Una ricetta non può portare un'immagine (`src/ricetta.rs`), quindi la
//! copia non ci può passare.

#![cfg(feature = "completo")]

use std::collections::HashSet;

use crate::casi::facce;
use crate::common;
use crate::copia_aspetto::{copiato, senza, LIVELLO, MODI, SCELTO};
use crate::livello_corrente::annulla_al_byte;
use fub_testkit::pixel::{confronta, disegna, Opzioni};

/// Un quadrato rosso di quattro pixel per lato.
const PNG: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGP4z8DwHxkzkC4AADxAH+HggXe0AAAAAElFTkSuQmCC";

pub(crate) fn foglio(dentro: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
<defs id="fub-defs">
<marker id="punta" markerWidth="6" markerHeight="6" refX="3" refY="3"><circle cx="3" cy="3" r="3"/></marker>
<marker id="rp1p1p1p1" fub:role="private" markerWidth="6" markerHeight="6" refX="3" refY="3"><path d="M0 0 L6 3 L0 6 Z"/></marker>
<marker id="rlink1001" fub:role="shared" fub:marker="triangle medium end" refX="3.44" refY="3" markerWidth="5.34" markerHeight="6" orient="auto"><path d="M4.84 3 L0.51 5.5 L0.51 0.5 Z" fill="#000000"/></marker>
<filter id="stretto" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3"/></filter>
</defs>
<rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
<g id="{LIVELLO}" fub:layer="Uno">
{dentro}
</g>
</svg>
"##
    )
}

/// Un'immagine col titolo.
fn immagine(id: &str, href: &str, a: &str) -> String {
    format!(
        r##"<image id="{id}" x="20" y="10" width="40" height="30" href="{href}"{a}><title>Una foto</title></image>"##
    )
}

fn gruppo(dentro: &str) -> String {
    format!(
        r##"<g id="{SCELTO}">{dentro}<rect id="oc2c2c2c2" x="50" y="30" width="30" height="30" fill="#e69f00"/></g>"##
    )
}

const ASPETTI: [&str; 4] = [
    "",
    r#" opacity="0.5""#,
    r#" preserveAspectRatio="none""#,
    r#" opacity="0.5" transform="rotate(10)""#,
];

/// I pixel dei due fogli che differiscono. Chi disegna per i test non decodifica
/// le immagini: un rettangolo nello stesso posto ne dice il riquadro, la matrice
/// e l'opacità.
pub(crate) fn pixel_diversi(a: &str, b: &str) -> u64 {
    let riquadri = |svg: &str| {
        svg.replace("<image ", "<rect ")
            .replace("</image>", "</rect>")
    };
    let (a, b) = (&riquadri(a), &riquadri(b));
    let facce = facce();
    let opzioni = Opzioni {
        larghezza: 800,
        facce: &facce,
    };
    let (a, b) = (disegna(a, &opzioni).unwrap(), disegna(b, &opzioni).unwrap());
    confronta(&a, &b, 8, None).unwrap().diversi
}

/// La copia di `dentro` in ogni modo: gli stessi pixel, ogni cosa di `tiene`
/// due volte nel file, id unici, e Annulla al byte.
pub(crate) fn copia_bene(dentro: &str, tiene: &[&str]) {
    copia_bene_con(&MODI, dentro, tiene);
}

/// [`copia_bene`] nei soli `modi`.
pub(crate) fn copia_bene_con(modi: &[&str], dentro: &str, tiene: &[&str]) {
    for modo in modi.iter().copied() {
        let svg = foglio(dentro);
        let dopo = copiato(&svg, modo);
        for cosa in tiene {
            assert_eq!(dopo.matches(cosa).count(), 2, "{modo}, {cosa}: {dopo}");
        }
        let mut visti = HashSet::new();
        for id in dopo.split(" id=\"").skip(1) {
            let id = id.split('"').next().unwrap();
            assert!(visti.insert(id), "{modo}, {id}: {dopo}");
        }

        let tolto = if modo == "livello" { LIVELLO } else { SCELTO };
        let atteso = if modo == "sposta" {
            foglio(&format!(r#"<g transform="translate(100 0)">{dentro}</g>"#))
        } else {
            svg.clone()
        };
        let sola = senza(&dopo, tolto);
        // Un arrotondamento della `transform` ne cambia pochi.
        let diversi = pixel_diversi(&sola, &atteso);
        assert!(diversi <= 5, "{modo}: {diversi}, {sola}");

        annulla_al_byte(&common::disegni(), &svg, &dopo);
    }
}

/// Le misure e i byte com'erano scritti, e gli attributi di `a` senza la
/// `transform`, che dice il posto nuovo.
fn tenuti<'a>(href: &'a str, a: &'a str) -> Vec<&'a str> {
    let mut tenuti = vec![
        href,
        "width=\"40\" height=\"30\"",
        "<title>Una foto</title>",
    ];
    tenuti.extend(
        a.split_inclusive("\" ")
            .map(str::trim)
            .filter(|x| !x.is_empty() && !x.starts_with("transform")),
    );
    tenuti
}

/// Senza questo il confronto dei pixel non direbbe niente.
#[test]
fn il_confronto_vede_l_immagine() {
    let con = foglio(&immagine(SCELTO, PNG, ""));
    assert!(pixel_diversi(&con, &foglio("")) > 1000);
}

#[test]
fn un_immagine_si_copia_uguale() {
    for a in ASPETTI {
        copia_bene(&immagine(SCELTO, PNG, a), &tenuti(PNG, a));
    }
}

/// Il motore non ha i byte di un'immagine del vault: la copia ne tiene il
/// percorso.
#[test]
fn un_immagine_del_vault_si_copia_col_suo_percorso() {
    let href = "immagini/foto.png";
    copia_bene(&immagine(SCELTO, href, ""), &tenuti(href, ""));
}

#[test]
fn un_gruppo_con_un_immagine_si_copia_uguale() {
    for a in ASPETTI {
        copia_bene(&gruppo(&immagine("oc1c1c1c1", PNG, a)), &tenuti(PNG, a));
    }
}

/// Il filtro e l'immagine sullo stesso oggetto.
#[test]
fn un_immagine_col_filtro_si_copia_uguale() {
    let a = r#" filter="url(#stretto)""#;
    for dentro in [
        immagine(SCELTO, PNG, a),
        gruppo(&immagine("oc1c1c1c1", PNG, a)),
    ] {
        copia_bene(&dentro, &tenuti(PNG, a));
    }
}

/// Senza un id non si sceglie, ma col suo livello si copia.
#[test]
fn un_immagine_senza_id_si_copia_col_suo_livello() {
    let senza_id = immagine(SCELTO, PNG, "").replace(&format!(" id=\"{SCELTO}\""), "");
    copia_bene_con(&["livello"], &senza_id, &tenuti(PNG, ""));
}
