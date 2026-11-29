//! Il gergo del codice che non arriva a chi legge, dal lato dei componenti.
//!
//! Il client ha il suo glossario (`apps/client/src/i18n/gergo.ts`) e lo cerca
//! nel catalogo italiano dell'app. Ma molte frasi che si vedono non stanno lì:
//! il segnaposto del pannello Struttura, quello dei Collegamenti, gli errori e
//! le descrizioni dei comandi arrivano dai cataloghi dei componenti, e così
//! «Nessun heading.» era arrivato nel pannello di una persona che scrive in
//! italiano. Qui si guardano i cataloghi italiani di ogni feature ufficiale e
//! delle famiglie del kernel, con le stesse parole del glossario del client
//! che hanno senso da questo lato.
//!
//! Si guarda il testo che si legge: i segnaposto (`{heading}`), i nomi fra «»
//! (un valore che si scrive così com'è, come «embed» fra le scelte di un
//! comando) e il codice fra backtick restano fuori.

use fub_abi::text::StringCatalog;

/// Una parola di gergo e la parola che l'app usa già al suo posto.
struct Gergo {
    /// Le forme della parola, minuscole, a parola intera.
    forme: &'static [&'static str],
    invece: &'static str,
}

const GERGO: &[Gergo] = &[
    Gergo {
        forme: &["heading", "headings"],
        invece: "«titolo»",
    },
    Gergo {
        forme: &["backlink", "backlinks"],
        invece: "«collegamenti entranti»",
    },
    Gergo {
        forme: &["embed", "embeds", "embedded"],
        invece: "«trasclusione»",
    },
    Gergo {
        forme: &["frontmatter"],
        invece: "«proprietà»",
    },
    Gergo {
        forme: &["inline"],
        invece: "«nel testo»",
    },
    Gergo {
        forme: &["plugin", "plugins"],
        invece: "«componente» (il lessico dei menu, `lexicon.ts`)",
    },
    Gergo {
        forme: &["shell"],
        invece: "«la finestra»",
    },
    Gergo {
        forme: &["renderer", "rendering", "render"],
        invece: "«disegnare», «resa»",
    },
    Gergo {
        forme: &["null", "undefined"],
        invece: "una frase che dice che cosa manca",
    },
];

/// Le frasi che dicono una parola del glossario apposta, con il perché:
/// `(componente, chiave, perché)`. Un'eccezione nomina una frase, non vale per
/// quelle nuove.
const AMMESSE: &[(&str, &str, &str)] = &[
    (
        "fub.base",
        "base.view.set.value.desc",
        "il parametro si scrive in JSON: `null` è il valore che toglie la chiave",
    ),
    // Le tre frasi di «Estrai in una nota» chiamano la trasclusione col nome
    // del suo valore (`embed`): le riscrive il lavoro sulle parole dei
    // modelli, che tiene quel catalogo.
    (
        "fub.template",
        "note.extract.desc",
        "frase dei modelli, da riscrivere con «trasclusione» insieme al resto del catalogo",
    ),
    (
        "fub.template",
        "note.extract.replace.desc",
        "elenca i valori del parametro (`link`, `embed`), che si scrivono così",
    ),
    (
        "fub.template",
        "note.extract.replace.embed",
        "frase dei modelli, da riscrivere con «Trasclusione» insieme al resto del catalogo",
    ),
    (
        "fub.template",
        "e_bad_frontmatter",
        "frase dei modelli, da riscrivere con «proprietà» insieme al resto del catalogo",
    ),
    (
        "fub.template",
        "e_bad_frontmatter_map",
        "frase dei modelli, da riscrivere con «proprietà» insieme al resto del catalogo",
    ),
    (
        "fub.template",
        "note.insert_template.desc",
        "frase dei modelli, da riscrivere con «proprietà» insieme al resto del catalogo",
    ),
    // Due frasi che stanno nei testi delle Impostazioni e dei comandi, che un
    // lavoro a parte sta riscrivendo: le correggerà lì.
    (
        "fub.proof",
        "proof.language.desc",
        "testo delle Impostazioni, in riscrittura: «nelle proprietà» al posto del frontmatter",
    ),
    (
        "fub.commands",
        "note.create.properties.desc",
        "descrizione di un parametro dei comandi, in riscrittura col suo catalogo",
    ),
];

/// Il testo che si legge, senza ciò che è un nome: segnaposto, «nomi» e
/// `codice`.
fn read_words(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut closing: Vec<char> = Vec::new();
    for c in text.chars() {
        match (closing.last(), c) {
            (Some(&end), c) if c == end => {
                closing.pop();
                out.push(' ');
            }
            (_, '{') => closing.push('}'),
            (_, '«') => closing.push('»'),
            (None, '`') => closing.push('`'),
            (None, c) => out.push(c),
            _ => {}
        }
    }
    out
}

/// Le voci del glossario che `text` dice come parole dell'interfaccia.
fn gergo_in(text: &str) -> Vec<&'static Gergo> {
    let read = read_words(text).to_lowercase();
    let words: Vec<&str> = read.split(|c: char| !c.is_alphanumeric()).collect();
    GERGO
        .iter()
        .filter(|voce| voce.forme.iter().any(|forma| words.contains(forma)))
        .collect()
}

/// I cataloghi italiani che si leggono: di ogni feature ufficiale e delle
/// famiglie del kernel.
fn italian_catalogs() -> Vec<(&'static str, StringCatalog)> {
    let mut out = Vec::new();
    for feature in fub_features::every_official_feature() {
        for catalog in (feature.catalog)() {
            if catalog.locale == "it" {
                out.push((feature.id, catalog));
            }
        }
    }
    for catalog in fub_kernel::families::Family::all_catalogs() {
        if catalog.locale == "it" {
            out.push(("kernel", catalog));
        }
    }
    out
}

fn ammessa(component: &str, key: &str) -> bool {
    AMMESSE.iter().any(|(c, k, _)| *c == component && *k == key)
}

#[test]
fn the_code_jargon_does_not_reach_the_italian_catalogs() {
    let mut found = Vec::new();
    for (component, catalog) in italian_catalogs() {
        for (key, text) in &catalog.entries {
            if ammessa(component, key) {
                continue;
            }
            for voce in gergo_in(text) {
                found.push(format!("{component} · {key}: «{text}» → {}", voce.invece));
            }
        }
    }
    assert!(
        found.is_empty(),
        "parole del codice nelle frasi italiane dei componenti:\n  {}",
        found.join("\n  ")
    );
}

#[test]
fn every_exception_names_a_sentence_that_still_says_the_word() {
    let catalogs = italian_catalogs();
    for (component, key, why) in AMMESSE {
        assert!(
            !why.is_empty(),
            "{component} · {key}: un'eccezione dice perché"
        );
        // Un componente spento dalle feature di questa build non ha catalogo:
        // la sua eccezione si controlla nelle build che lo accendono.
        if !catalogs.iter().any(|(c, _)| c == component) {
            continue;
        }
        let text = catalogs
            .iter()
            .filter(|(c, _)| c == component)
            .find_map(|(_, catalog)| catalog.entries.get(*key))
            .unwrap_or_else(|| {
                panic!("{component} · {key}: la frase non c'è più, togli l'eccezione")
            });
        assert!(
            !gergo_in(text).is_empty(),
            "{component} · {key}: «{text}» non dice più la parola, togli l'eccezione"
        );
    }
}

#[test]
fn the_jargon_is_seen_and_names_are_not() {
    assert_eq!(gergo_in("Nessun heading.").len(), 1);
    assert_eq!(gergo_in("Nessun backlink.").len(), 1);
    assert_eq!(gergo_in("Note inline").len(), 1);
    assert_eq!(gergo_in("Toglie tutto il frontmatter della nota.").len(), 1);
    assert_eq!(
        gergo_in("Questa shell non sa disegnare: le manca il renderer.").len(),
        2
    );
    assert!(gergo_in("Nessun titolo «{heading}» in questa nota.").is_empty());
    assert!(gergo_in("Al posto del blocco resta «link», «embed» o «none».").is_empty());
    assert!(gergo_in("Cosa inserisce `note.embed`.").is_empty());
    assert!(gergo_in("Nessun collegamento entrante.").is_empty());
}
