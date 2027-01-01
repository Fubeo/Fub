//! Le frasi del motore in inglese (`frasi.tsv`): nessuna frase per la persona senza la sua riga,
//! nessuna riga senza la sua frase, e la traduzione in un posto solo.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use fub_disegno::frasi::{nella_lingua, righe};
use fub_disegno::lingua::Lingua;
use regex::Regex;

/// I file le cui frasi non arrivano a chi disegna, col perché.
const NON_PER_LA_PERSONA: &[(&str, &str)] = &[
    ("catalogo.rs", "la lettura della mappa, a build fatta"),
    ("famiglie/mappa.rs", "la lettura della mappa, a build fatta"),
    ("famiglie/mod.rs", "nomi di famiglie, per il registro"),
    ("famiglie/tests.rs", "test"),
    ("disco.rs", "il rifiuto interno dei file"),
    ("sincronia.rs", "errori interni"),
    ("preferenze.rs", "chiavi saltate, per il registro"),
    ("profilo/", "invarianti del grafo"),
    (
        "simboli.rs",
        "diventa un `DrawingRefusal`, che traduce il client",
    ),
    (
        "trasparenza.rs",
        "diventa un `DrawingRefusal`, che traduce il client",
    ),
    (
        "espansa.rs",
        "diventa un `DrawingRefusal`, che traduce il client",
    ),
    (
        "differenza",
        "diventa un `DrawingRefusal`, che traduce il client",
    ),
];

/// Le frasi interne negli altri file: errori che non nascono da un gesto della persona.
const INTERNE: &[&str] = &[
    "il motore non ha più il comando",
    "del motore non nomina più il parametro",
    "del motore non accetta",
    "la sessione non ha il documento",
    "il motore del disegno non ha i caratteri",
    "il catalogo dei comandi del disegno",
    "il motore si è fermato: {}",
    // Il perché delle guide dentro un `DrawingRefusal`: la persona legge la frase intera.
    "le guide del file sono fuori grammatica: non cambiano",
    "il disegno è ruotato o inclinato: le guide non cambiano",
];

fn sorgenti(cartella: &Path, fuori: &mut Vec<PathBuf>) {
    for voce in std::fs::read_dir(cartella).unwrap() {
        let percorso = voce.unwrap().path();
        if percorso.is_dir() {
            sorgenti(&percorso, fuori);
        } else if percorso.extension().is_some_and(|e| e == "rs") {
            fuori.push(percorso);
        }
    }
}

/// Una frase con ogni segnaposto scritto `{}`, per confrontare codice e tabella.
fn nuda(frase: &str) -> String {
    // «la ricetta …» è una riga sola, e ciò che la segue ne ha una sua.
    let frase = match frase.strip_prefix("{AVVISO}") {
        Some(resto) if !resto.starts_with('{') => resto.to_string(),
        Some(resto) => format!("la ricetta {resto}"),
        None => frase.to_string(),
    };
    let nuda = Regex::new(r"\{[^{}]*\}")
        .unwrap()
        .replace_all(&frase, "{}")
        .into_owned();
    // Il nome del comando in testa non si traduce.
    match nuda.strip_prefix("{}: ") {
        Some(resto) => resto.to_string(),
        None => nuda,
    }
}

/// Le stringhe del codice, senza commenti e senza i test in fondo: il file e la frase nuda.
fn stringhe() -> Vec<(String, String)> {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut file = Vec::new();
    sorgenti(&src, &mut file);
    let stringa = Regex::new(r#""((?:[^"\\]|\\[\s\S])*)""#).unwrap();
    let a_capo = Regex::new(r"\\\n\s*").unwrap();
    let mut fuori = Vec::new();
    for f in file {
        let nome = f
            .strip_prefix(&src)
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/");
        let testo = std::fs::read_to_string(&f).unwrap().replace("\r\n", "\n");
        let codice: String = testo
            .split("#[cfg(test)]\nmod ")
            .next()
            .unwrap()
            .lines()
            .map(|l| {
                if l.trim_start().starts_with("//") {
                    "\n".into()
                } else {
                    format!("{l}\n")
                }
            })
            .collect();
        for c in stringa.captures_iter(&codice) {
            let s = a_capo.replace_all(&c[1], "").replace("\\\"", "\"");
            fuori.push((nome.clone(), nuda(&s)));
        }
    }
    fuori
}

fn italiana(frase: &str) -> bool {
    let parola = Regex::new(
        r"(?i)[àèéìòù]|\b(il|lo|la|gli|le|un|una|non|di|del|della|che|è|sono|con|per|scegli|seleziona)\b",
    )
    .unwrap();
    frase.trim().contains(' ') && !frase.contains('\n') && parola.is_match(frase)
}

#[test]
fn ogni_frase_per_la_persona_ha_il_suo_inglese() {
    let tabella: HashSet<String> = righe().map(|(it, _)| nuda(it)).collect();
    let mut senza: Vec<String> = stringhe()
        .into_iter()
        .filter(|(file, frase)| {
            italiana(frase)
                && frase != "la ricetta "
                && !tabella.contains(frase)
                && !NON_PER_LA_PERSONA.iter().any(|(f, _)| file.starts_with(f))
                && !INTERNE.iter().any(|i| frase.contains(i))
        })
        .map(|(file, frase)| format!("{file}: {frase}"))
        .collect();
    senza.sort();
    senza.dedup();
    assert!(
        senza.is_empty(),
        "aggiungi queste frasi a frasi.tsv col loro inglese:\n{}",
        senza.join("\n")
    );
}

#[test]
fn ogni_riga_della_tabella_e_una_frase_del_codice_con_gli_stessi_segnaposti() {
    let codice: HashSet<String> = stringhe().into_iter().map(|(_, f)| f).collect();
    let segnaposti = Regex::new(r"\{[^{}]*\}").unwrap();
    let mut viste = HashSet::new();
    for (it, en) in righe() {
        assert!(codice.contains(&nuda(it)), "nessuno scrive più: {it}");
        assert!(viste.insert(it), "due righe per: {it}");
        assert!(
            !en.trim().is_empty() && !en.contains('\t'),
            "l'inglese di: {it}"
        );
        let di = |s: &str| -> Vec<String> {
            segnaposti
                .find_iter(s)
                .map(|m| m.as_str().to_string())
                .collect()
        };
        assert_eq!(di(it), di(en), "i segnaposti di: {it}");
        assert!(!en.contains(['«', '»']), "le virgolette inglesi di: {it}");
    }
}

#[test]
fn una_frase_si_traduce_con_i_suoi_nomi() {
    let en = |s: &str| nella_lingua(Lingua::En, s);
    assert_eq!(
        en("Non c'è il campione «Blu: il mio» in «Libreria».").as_deref(),
        Some("There is no swatch “Blu: il mio” in “Libreria”.")
    );
    // Un nome con dentro i segni che chiudono il segnaposto.
    assert_eq!(
        en("Non c'è il campione «a» in «b» in «Libreria».").as_deref(),
        Some("There is no swatch “a” in “b» in «Libreria”.")
    );
    // Un pezzo che è a sua volta una frase.
    assert_eq!(
        en("Nel disegno non ci sono testi con il carattere «Georgia» nello stile «Italic».")
            .as_deref(),
        Some("There is no text in the drawing with the font “Georgia” in the style “Italic”.")
    );
    assert_eq!(
        en("la ricetta è di una versione più nuova (9): resta com'è").as_deref(),
        Some("the recipe is of a newer version (9): it stays as it is")
    );
    // Il nome del comando in testa resta.
    assert_eq!(
        en("disegno.path.join: il valore è un oggetto").as_deref(),
        Some("disegno.path.join: the value must be an object")
    );
}

#[test]
fn una_frase_che_la_tabella_non_ha_resta_com_e() {
    assert_eq!(nella_lingua(Lingua::En, "«nome»"), None);
    assert_eq!(nella_lingua(Lingua::En, "blob: unknown"), None);
    assert_eq!(nella_lingua(Lingua::En, ""), None);
    assert_eq!(nella_lingua(Lingua::It, "Scegli il campione."), None);
}
