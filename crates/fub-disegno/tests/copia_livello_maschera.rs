//! Duplica livello di un livello con la maschera, il ritaglio o il filtro:
//! la copia si vede come l'originale (`src/differenza_effetti.rs`). Una
//! definizione privata di Fub si copia, quella di un altro programma si
//! condivide (formato delle risorse, §7).

#![cfg(feature = "completo")]

use crate::common::{self, applica::applica};
use fub_abi::{DrawingCommandRequest, DrawingOutcome};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::Disegno;
use fub_testkit::pixel::{confronta, disegna, Opzioni};
use serde_json::{json, Value};

const DUE: &str = "l2b2b2b2b";

/// Una maschera privata che usa una sfumatura privata, una di un altro
/// programma, un campione, e lo stesso per i filtri e i ritagli.
const DEFS: &str = r##"<defs id="fub-defs">
<linearGradient id="rg1g1g1g1" fub:role="private" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#000000"/></linearGradient>
<mask id="rm1m1m1m1" fub:role="private" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200"><title>Mezza &amp; tonda</title><rect id="rn1n1n1n1" x="0" y="0" width="45" height="100" fill="url(#rg1g1g1g1)"/></mask>
<mask id="altra"><rect x="0" y="0" width="45" height="100" fill="#ffffff"/></mask>
<mask id="rs1s1s1s1" fub:role="shared"><rect x="0" y="0" width="45" height="100" fill="#ffffff"/></mask>
<filter id="rf1f1f1f1" fub:role="private" filterUnits="userSpaceOnUse" x="0" y="0" width="300" height="300" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="sfoca" filterUnits="userSpaceOnUse" x="0" y="0" width="300" height="300" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3"/></filter>
<clipPath id="rc1c1c1c1" fub:role="private" clipPathUnits="userSpaceOnUse"><rect id="rd1d1d1d1" x="0" y="0" width="45" height="100" fill="#000000"/></clipPath>
<clipPath id="tondo"><circle cx="40" cy="30" r="15"/></clipPath>
<clipPath id="doppio" clip-path="url(#tondo)"><rect x="0" y="0" width="45" height="100"/></clipPath>
</defs>"##;

/// Due livelli: «Due», con gli attributi `piu`, sta sopra «Uno» o, con
/// `sotto`, dentro di lui. «Uno» ha gli attributi `uno`.
fn disegno(uno: &str, piu: &str, sotto: bool) -> String {
    let due = format!(
        "<g id=\"{DUE}\" fub:layer=\"Due\"{piu}>\n<rect id=\"ob2b2b2b2\" x=\"20\" y=\"10\" width=\"40\" height=\"40\" fill=\"#56b4e9\"/>\n</g>"
    );
    let (dentro, accanto) = if sotto {
        (due.as_str(), "")
    } else {
        ("", due.as_str())
    };
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 400 300\" width=\"400\" height=\"300\">\n{DEFS}\n<rect id=\"fub-paper\" fub:role=\"paper\" x=\"0\" y=\"0\" width=\"400\" height=\"300\" fill=\"#ffffff\"/>\n<g id=\"l1a1a1a1a\" fub:layer=\"Uno\"{uno}>\n<rect id=\"oa1a1a1a1\" x=\"10\" y=\"10\" width=\"40\" height=\"40\" fill=\"#56b4e9\"/>\n{dentro}</g>\n{accanto}\n</svg>\n"
    )
}

fn apri(svg: &str) -> Disegno {
    let ds = common::disegni();
    ds.filtra(Filtro::Tutte);
    Disegno::apri_con(&ds, svg).expect("il disegno si apre").0
}

fn duplica(svg: &str, id: &str) -> DrawingOutcome {
    let mut d = apri(svg);
    let nodo = common::nodo(&mut d, id);
    d.comando(DrawingCommandRequest {
        revision: 0,
        id: "disegno.layer.duplicate".into(),
        selection: vec![],
        value: json!({"ids": [nodo]}),
        preview: false,
    })
    .expect("il comando risponde")
}

/// Il file dopo Duplica livello di `id`.
fn duplicato(svg: &str, id: &str) -> String {
    let esito = duplica(svg, id);
    assert!(esito.refused.is_none(), "{:?}", esito.refused);
    let ops: Value = serde_json::from_str(esito.ops.as_ref().expect("un passo")).unwrap();
    assert_eq!(ops.as_array().map(Vec::len), Some(1), "un passo solo");
    let nuovo = applica(svg, &ops).expect("si applica");
    apri(&nuovo);
    nuovo
}

/// Il tag di apertura del livello di nome `nome` che non è `originale`.
fn livello<'a>(svg: &'a str, nome: &str, originale: &str) -> &'a str {
    svg.split('<')
        .find(|t| {
            t.contains(&format!("fub:layer=\"{nome}\""))
                && !t.contains(&format!("id=\"{originale}\""))
        })
        .unwrap_or_else(|| panic!("manca il livello {nome}: {svg}"))
}

fn attributo<'a>(tag: &'a str, nome: &str) -> Option<&'a str> {
    tag.split(&format!(" {nome}=\"")).nth(1)?.split('"').next()
}

/// L'id a cui rimanda l'attributo `nome` del tag.
fn rimando<'a>(tag: &'a str, nome: &str) -> &'a str {
    attributo(tag, nome)
        .and_then(|v| v.strip_prefix("url(#")?.strip_suffix(')'))
        .unwrap_or_else(|| panic!("manca {nome}: <{tag}"))
}

/// La risorsa `id` com'è scritta, senza spazi fra gli elementi.
fn risorsa(svg: &str, id: &str) -> String {
    let da = svg
        .find(&format!(" id=\"{id}\""))
        .and_then(|i| svg[..i].rfind('<'))
        .unwrap_or_else(|| panic!("manca la risorsa {id}: {svg}"));
    let tag = svg[da + 1..].split(' ').next().unwrap();
    let fine = format!("</{tag}>");
    let a = da + svg[da..].find(&fine).expect("la risorsa si chiude") + fine.len();
    svg[da..a].split_inclusive('>').map(str::trim).collect()
}

/// `risorsa` con gli attributi di ogni tag in ordine e senza id.
fn senza_id(risorsa: &str) -> Vec<String> {
    risorsa
        .split('<')
        .map(|t| {
            let (tag, dopo) = t.split_once('>').unwrap_or((t, ""));
            let mut a: Vec<&str> = tag
                .trim_end_matches('/')
                .split("\" ")
                .flat_map(|p| p.splitn(2, ' '))
                .map(|p| p.trim_end_matches('"'))
                .filter(|p| !p.starts_with("id=") && !p.contains("url(#"))
                .collect();
            a.sort_unstable();
            format!("{}>{dopo}", a.join(" "))
        })
        .collect()
}

#[test]
fn la_copia_di_un_livello_ha_una_definizione_privata_sua() {
    for sotto in [false, true] {
        for (nome, id) in [
            ("mask", "rm1m1m1m1"),
            ("filter", "rf1f1f1f1"),
            ("clip-path", "rc1c1c1c1"),
        ] {
            let svg = disegno("", &format!(" {nome}=\"url(#{id})\""), sotto);
            let dopo = duplicato(&svg, DUE);
            let suo = rimando(livello(&dopo, "Due copia", DUE), nome);
            assert_ne!(suo, id, "{nome} sotto={sotto}");
            assert!(risorsa(&dopo, suo).contains("fub:role=\"private\""));
            if nome != "clip-path" {
                assert_eq!(
                    senza_id(&risorsa(&dopo, suo)),
                    senza_id(&risorsa(&svg, id)),
                    "{nome} sotto={sotto}"
                );
            }
            // L'originale resta com'era.
            assert_eq!(risorsa(&dopo, id), risorsa(&svg, id));
            assert_eq!(rimando(livello(&dopo, "Due", ""), nome), id);
        }
    }
}

#[test]
fn la_maschera_copiata_porta_la_sua_sfumatura() {
    let svg = disegno("", " mask=\"url(#rm1m1m1m1)\"", false);
    let dopo = duplicato(&svg, DUE);
    let maschera = risorsa(&dopo, rimando(livello(&dopo, "Due copia", DUE), "mask"));
    let forma = maschera.split('<').find(|t| t.starts_with("rect")).unwrap();
    let sfumatura = rimando(forma, "fill");
    assert_ne!(sfumatura, "rg1g1g1g1");
    assert_ne!(attributo(forma, "id"), Some("rn1n1n1n1"));
    assert_eq!(
        senza_id(&risorsa(&dopo, sfumatura)),
        senza_id(&risorsa(&svg, "rg1g1g1g1"))
    );
    // Chi è usato viene prima di chi lo usa.
    let dove = |id: &str| dopo.find(&format!(" id=\"{id}\"")).unwrap();
    assert!(dove(sfumatura) < dopo.find(&maschera[..30]).unwrap_or(usize::MAX));
}

#[test]
fn la_copia_condivide_la_definizione_che_non_e_privata() {
    for sotto in [false, true] {
        for (nome, id) in [
            ("mask", "altra"),
            ("mask", "rs1s1s1s1"),
            ("filter", "sfoca"),
        ] {
            let svg = disegno("", &format!(" {nome}=\"url(#{id})\""), sotto);
            let dopo = duplicato(&svg, DUE);
            assert_eq!(rimando(livello(&dopo, "Due copia", DUE), nome), id);
            let definizioni = |t: &str| t.matches("<mask ").count() + t.matches("<filter ").count();
            assert_eq!(definizioni(&dopo), definizioni(&svg), "{nome} {id}");
        }
    }
}

#[test]
fn maschera_ritaglio_e_filtro_insieme_restano_tutti() {
    let piu = " clip-path=\"url(#tondo)\" mask=\"url(#altra)\" filter=\"url(#rf1f1f1f1)\"";
    for sotto in [false, true] {
        let dopo = duplicato(&disegno("", piu, sotto), DUE);
        let copia = livello(&dopo, "Due copia", DUE);
        assert_eq!(rimando(copia, "mask"), "altra");
        assert_ne!(rimando(copia, "filter"), "rf1f1f1f1");
        rimando(copia, "clip-path");
        // L'oggetto resta una forma, senza una seconda sfocatura.
        let dentro = dopo.split(copia).nth(1).unwrap().trim_start_matches('>');
        assert!(dentro.trim_start().starts_with("<rect "), "{dentro}");
    }
}

#[test]
fn un_sottolivello_con_la_maschera_si_copia_col_livello_che_lo_contiene() {
    let svg = disegno("", " mask=\"url(#rm1m1m1m1)\"", true);
    let dopo = duplicato(&svg, "l1a1a1a1a");
    let copia = livello(&dopo, "Due", DUE);
    assert_ne!(rimando(copia, "mask"), "rm1m1m1m1");
}

/// La maschera vale nello spazio del livello, con la sua `transform`: la
/// copia la tiene, e i suoi oggetti stanno dentro come nell'originale.
#[test]
fn un_livello_trasformato_con_la_maschera_tiene_il_suo_spazio() {
    for piu in ["", " clip-path=\"url(#tondo)\""] {
        for sotto in [false, true] {
            let piu = format!(" mask=\"url(#altra)\"{piu} transform=\"rotate(10)\"");
            let svg = disegno("", &piu, sotto);
            let dopo = duplicato(&svg, DUE);
            let copia = livello(&dopo, "Due copia", DUE);
            assert_eq!(attributo(copia, "transform"), Some("rotate(10)"), "{copia}");
            let dentro = dopo.split(copia).nth(1).unwrap();
            let quadro = dentro.split('<').find(|t| t.starts_with("rect")).unwrap();
            assert_eq!(attributo(quadro, "transform"), None, "{quadro}");
            assert_eq!(attributo(quadro, "x"), Some("20"), "{quadro}");
        }
    }
    // Il livello di sopra è trasformato e la sua copia no: la porta il
    // sottolivello con la maschera.
    let svg = disegno(
        " transform=\"translate(5 7)\"",
        " mask=\"url(#altra)\" transform=\"scale(2)\"",
        true,
    );
    let dopo = duplicato(&svg, "l1a1a1a1a");
    assert_eq!(
        attributo(livello(&dopo, "Uno copia", ""), "transform"),
        None
    );
    let copia = livello(&dopo, "Due", DUE);
    assert_eq!(attributo(copia, "transform"), Some("matrix(2 0 0 2 5 7)"));
}

/// Tolto l'originale, la copia si riapre con la sua maschera; un'altra
/// Duplica copia la definizione della copia.
#[test]
fn la_copia_non_dipende_dall_originale() {
    for (nome, id) in [("mask", "rm1m1m1m1"), ("filter", "rf1f1f1f1")] {
        let svg = disegno("", &format!(" {nome}=\"url(#{id})\""), false);
        let mut dopo = duplicato(&svg, DUE);
        // Come fa la scena: l'originale con la sua definizione privata.
        let da = dopo.find(&format!("<g id=\"{DUE}\"")).unwrap();
        let a = da + dopo[da..].find("</g>").unwrap() + 4;
        dopo.replace_range(da..a, "");
        let dopo = dopo.replace(&risorsa(&svg, id), "");
        assert!(!dopo.contains(id), "{dopo}");
        let copia = livello(&dopo, "Due copia", DUE);
        let suo = attributo(copia, "id").unwrap();
        let ancora = duplicato(&dopo, suo);
        let nuovo = rimando(livello(&ancora, "Due copia copia", suo), nome);
        assert_eq!(
            senza_id(&risorsa(&ancora, nuovo)),
            senza_id(&risorsa(&svg, id))
        );
    }
}

/// Ciò che il motore non legge non si copia a metà: il comando si rifiuta.
#[test]
fn cio_che_il_motore_non_legge_si_rifiuta() {
    for piu in [
        " style=\"mask: url(#altra)\"",
        " mask=\"url(#altra)\" style=\"mask: none\"",
        " style=\"filter: blur(3px)\"",
        // Un ritaglio ritagliato a sua volta: il motore ne fa due gruppi.
        " clip-path=\"url(#doppio)\" filter=\"url(#sfoca)\"",
    ] {
        let esito = duplica(&disegno("", piu, false), DUE);
        assert!(esito.refused.is_some(), "{piu}");
        assert!(esito.ops.is_none(), "{piu}");
    }
}

/// Il file senza il `<g>` del livello `id`.
fn senza(svg: &str, id: &str) -> String {
    let da = svg.find(&format!("<g id=\"{id}\"")).unwrap();
    let (mut a, mut aperti) = (da, 0);
    loop {
        let apre = svg[a..].find("<g ").map_or(usize::MAX, |i| a + i);
        let chiude = a + svg[a..].find("</g>").unwrap();
        if apre < chiude {
            (a, aperti) = (apre + 3, aperti + 1);
        } else {
            (a, aperti) = (chiude + 4, aperti - 1);
        }
        if aperti == 0 {
            return format!("{}{}", &svg[..da], &svg[a..]);
        }
    }
}

/// La copia da sola si disegna come l'originale da solo, a pixel.
#[test]
fn la_copia_si_disegna_come_l_originale() {
    let opzioni = Opzioni {
        larghezza: 800,
        facce: &[],
    };
    let mut diversi = Vec::new();
    for piu in [
        " mask=\"url(#rm1m1m1m1)\"",
        " mask=\"url(#altra)\"",
        " filter=\"url(#rf1f1f1f1)\"",
        " filter=\"url(#sfoca)\"",
        " clip-path=\"url(#tondo)\"",
        " clip-path=\"url(#tondo)\" filter=\"url(#rf1f1f1f1)\"",
        " clip-path=\"url(#tondo)\" mask=\"url(#rm1m1m1m1)\" filter=\"url(#rf1f1f1f1)\"",
    ] {
        for transform in ["", " transform=\"rotate(10) scale(2 1)\""] {
            for (sotto, id) in [(false, DUE), (true, DUE), (true, "l1a1a1a1a")] {
                let svg = disegno(
                    " transform=\"translate(5 7)\"",
                    &format!("{piu}{transform}"),
                    sotto,
                );
                let dopo = senza(&duplicato(&svg, id), id);
                let a = disegna(&svg, &opzioni).unwrap();
                let b = disegna(&dopo, &opzioni).unwrap();
                let n = confronta(&a, &b, 8, None).unwrap().diversi;
                if n > 20 {
                    diversi.push(format!("{n} pixel: {piu}{transform} sotto={sotto} {id}"));
                }
            }
        }
    }
    assert!(diversi.is_empty(), "{diversi:#?}");
}

#[test]
fn la_copia_di_un_livello_e_un_livello_nuovo_parlano_la_lingua_di_chi_disegna() {
    use fub_disegno::catalogo::Lingua;
    let svg = disegno("", "", false);
    let dopo = |lingua: Lingua, id: &str| {
        let mut d = apri(&svg);
        d.parla(lingua);
        let valore = if id == "layer.duplicate" {
            json!({"ids": [common::nodo(&mut d, DUE)]})
        } else {
            json!({})
        };
        let esito = d
            .comando(DrawingCommandRequest {
                revision: 0,
                id: format!("disegno.{id}"),
                selection: vec![],
                value: valore,
                preview: false,
            })
            .expect("il comando risponde");
        let ops: Value = serde_json::from_str(esito.ops.as_ref().expect("un passo")).unwrap();
        applica(&svg, &ops).expect("si applica")
    };
    for (lingua, id, nome) in [
        (Lingua::It, "layer.duplicate", "Due copia"),
        (Lingua::En, "layer.duplicate", "Due copy"),
        (Lingua::It, "layer.new", "Livello 3"),
        (Lingua::En, "layer.new", "Layer 3"),
    ] {
        let svg = dopo(lingua, id);
        livello(&svg, nome, DUE);
        livello(&svg, "Uno", "");
        livello(&svg, "Due", "");
    }
}
