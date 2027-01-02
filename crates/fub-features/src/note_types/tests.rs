//! Test dei tipi di nota: le parole dei tipi, le proprietà, i modelli.

use super::*;
use fub_abi::traits::VaultRead;

fn refs(paths: &[&str]) -> Vec<TypeRef> {
    paths.iter().map(|p| TypeRef::of(DocId::new(*p))).collect()
}

#[test]
fn a_link_a_path_and_a_bare_name_find_the_same_type() {
    let types = refs(&["Tipi/Libro.md", "Tipi/Lavoro/Progetto.md"]);
    let libro = Resolution::Found(types[0].clone());
    for wanted in [
        "Tipi/Libro",
        "tipi/libro",
        "Tipi/Libro.md",
        "Libro",
        "libro",
    ] {
        assert_eq!(resolve(&types, Some("Tipi"), wanted), libro, "{wanted}");
    }
    assert_eq!(
        resolve(&types, Some("Tipi"), "Lavoro/Progetto"),
        Resolution::Found(types[1].clone())
    );
    assert_eq!(resolve(&types, Some("Tipi"), "Film"), Resolution::Missing);
    assert_eq!(
        resolve(&types, Some("Tipi"), "Altro/Libro"),
        Resolution::Missing
    );
}

#[test]
fn two_types_with_one_name_need_the_path() {
    let types = refs(&["Tipi/Casa/Progetto.md", "Tipi/Lavoro/Progetto.md"]);
    assert_eq!(
        resolve(&types, Some("Tipi"), "Progetto"),
        Resolution::Ambiguous(vec![
            DocId::new("Tipi/Casa/Progetto.md"),
            DocId::new("Tipi/Lavoro/Progetto.md")
        ])
    );
    assert_eq!(
        resolve(&types, Some("Tipi"), "[[Tipi/Casa/Progetto]]"),
        Resolution::Missing,
        "resolve riceve un nome, non un link: lo toglie wanted_of_*"
    );
    assert_eq!(
        resolve(&types, Some("Tipi"), "Tipi/Casa/Progetto"),
        Resolution::Found(types[0].clone())
    );
}

#[test]
fn the_value_of_tipo_reads_as_link_or_text() {
    let wanted = |v: serde_json::Value| wanted_of_json(&v);
    assert_eq!(
        wanted(serde_json::json!("[[Tipi/Libro]]")),
        Some("Tipi/Libro".into())
    );
    assert_eq!(
        wanted(serde_json::json!("[[Tipi/Libro|il libro]]")),
        Some("Tipi/Libro".into())
    );
    assert_eq!(wanted(serde_json::json!("Libro")), Some("Libro".into()));
    assert_eq!(
        wanted(serde_json::json!(["[[Tipi/Libro]]"])),
        Some("Tipi/Libro".into())
    );
    assert_eq!(wanted(serde_json::json!(["Libro", "Film"])), None);
    assert_eq!(wanted(serde_json::json!(3)), None);
    assert_eq!(wanted(serde_json::json!("  ")), None);
    assert_eq!(
        wanted_of_value(&PropertyValue::Link(LinkTarget::wiki("Tipi/Libro"))),
        Some("Tipi/Libro".into())
    );
}

/// Due link in `tipo` sono un testo: la nota non prende il tipo del primo.
#[test]
fn two_links_in_tipo_name_no_type() {
    for text in ["[[Tipi/Libro|a]] e [[Altro]]", "[[Tipi/Libro]] e [[Altro]]"] {
        assert_eq!(wanted_of_text(text).as_deref(), Some(text));
    }
    assert_eq!(
        wanted_of_text("[[Tipi/Libro|a]]").as_deref(),
        Some("Tipi/Libro")
    );
}

#[test]
fn property_words_in_italian_and_registry_ids() {
    assert_eq!(property_kind("Numero"), Some(PropertyType::Number));
    assert_eq!(property_kind("checkbox"), Some(PropertyType::Checkbox));
    assert_eq!(property_kind("data e ora"), Some(PropertyType::DateTime));
    assert_eq!(property_kind("Persone"), Some(PropertyType::People));
    assert_eq!(property_kind("people"), Some(PropertyType::People));
    assert_eq!(property_kind("tabella"), None);
    // Ogni nome che l'interfaccia mostra, e ogni id, dice il suo tipo.
    for kind in crate::property_kinds::PROPERTY_KINDS {
        assert_eq!(property_kind(&kind_id(kind)), Some(kind));
        for (language, _) in crate::property_kinds::KindLanguage::ALL {
            let name = crate::property_kinds::kind_name(kind, language);
            assert_eq!(property_kind(name), Some(kind), "{name}");
        }
    }
}

#[test]
fn a_line_is_written_as_a_person_would() {
    assert_eq!(
        frontmatter_line("autore", &serde_json::Value::Null),
        "autore:"
    );
    assert_eq!(
        frontmatter_line("letto", &serde_json::json!(false)),
        "letto: false"
    );
    assert_eq!(
        frontmatter_line("tipo", &serde_json::json!("[[Tipi/Libro]]")),
        "tipo: \"[[Tipi/Libro]]\""
    );
    assert_eq!(
        frontmatter_line("data di uscita", &serde_json::json!([])),
        "\"data di uscita\": []"
    );
    assert_eq!(
        frontmatter_line("true", &serde_json::Value::Null),
        "\"true\":"
    );
}

fn key_of(state: &TypeState) -> String {
    state_text(state)
        .map(|t| match t {
            Text::Message(m) => m.key,
            Text::Literal(s) => s,
        })
        .unwrap_or_default()
}

fn state(host: &fub_sdk::testing::MemoryHost, doc: &str) -> TypeState {
    let model = host.read_model(&DocId::new(doc)).unwrap();
    state_of(host, &model).unwrap()
}

#[test]
fn a_typed_note_reads_its_type_from_the_folder() {
    let host = vault(&[
        ("Tipi/Libro.md", LIBRO),
        ("Dune.md", "---\ntipo: \"[[Tipi/Libro]]\"\n---\n"),
    ]);
    let TypeState::Typed(found) = state(&host, "Dune.md") else {
        panic!("il tipo c'è e si legge")
    };
    assert_eq!(found.reference.link, "Tipi/Libro");
    assert_eq!(found.icon.as_deref(), Some("book"));
    assert_eq!(found.folder.as_deref(), Some("Biblioteca"));
    assert_eq!(found.featured, vec!["autore".to_string()]);
    let keys: Vec<_> = found.properties.iter().map(|p| p.key.as_str()).collect();
    assert_eq!(keys, ["autore", "letto", "generi"]);
    assert_eq!(found.properties[1].kind, Some(PropertyType::Checkbox));
    assert_eq!(found.template, "# {{title}}\n\nNote di lettura.\n");
}

#[test]
fn tipo_written_as_plain_text_is_still_read() {
    let host = vault(&[
        ("Tipi/Libro.md", LIBRO),
        ("Dune.md", "---\ntipo: Libro\n---\n"),
    ]);
    assert!(matches!(state(&host, "Dune.md"), TypeState::Typed(_)));
}

#[test]
fn a_missing_type_leaves_the_note_and_says_so() {
    // Senza la cartella dei tipi: è il caso «la cartella non c'è».
    let host = vault(&[("Dune.md", "---\ntipo: \"[[Tipi/Libro]]\"\n---\ntesto\n")]);
    let now = state(&host, "Dune.md");
    assert_eq!(
        now,
        TypeState::Missing {
            wanted: "Tipi/Libro".into()
        }
    );
    assert_eq!(key_of(&now), S_MISSING);
    assert!(counts(&host).unwrap().is_empty());
    assert!(
        matches!(find_type(&host, "Libro"), Err(PluginError::BadArgs(Text::Message(m))) if m.key == E_MISSING)
    );
}

#[test]
fn two_types_with_one_name_are_ambiguous_until_the_path_says_which() {
    let host = vault(&[
        ("Tipi/Casa/Progetto.md", "---\nproperties: [stanza]\n---\n"),
        (
            "Tipi/Lavoro/Progetto.md",
            "---\nproperties: [cliente]\n---\n",
        ),
        ("Bagno.md", "---\ntipo: Progetto\n---\n"),
        ("Sito.md", "---\ntipo: \"[[Tipi/Lavoro/Progetto]]\"\n---\n"),
    ]);
    let bagno = state(&host, "Bagno.md");
    assert!(matches!(bagno, TypeState::Ambiguous { ref candidates, .. } if candidates.len() == 2));
    assert_eq!(key_of(&bagno), E_AMBIGUOUS);
    let TypeState::Typed(found) = state(&host, "Sito.md") else {
        panic!("il percorso sceglie")
    };
    assert_eq!(found.properties[0].key, "cliente");
    assert!(
        matches!(find_type(&host, "Progetto"), Err(PluginError::BadArgs(Text::Message(m))) if m.key == E_AMBIGUOUS)
    );
}

#[test]
fn a_type_whose_frontmatter_does_not_read_is_named_not_guessed() {
    let host = vault(&[
        ("Tipi/Rotto.md", "---\nproperties: [a\n---\n"),
        ("Tipi/Storto.md", "---\nproperties: 3\n---\n"),
        ("Tipi/Fuori.md", "---\nfolder: ../fuori\n---\n"),
        ("A.md", "---\ntipo: Rotto\n---\n"),
        ("B.md", "---\ntipo: Storto\n---\n"),
        ("C.md", "---\ntipo: Fuori\n---\n"),
    ]);
    assert!(matches!(
        state(&host, "A.md"),
        TypeState::Unreadable {
            why: Unreadable::Yaml(_),
            ..
        }
    ));
    assert_eq!(key_of(&state(&host, "A.md")), E_YAML);
    assert!(matches!(
        state(&host, "B.md"),
        TypeState::Unreadable {
            why: Unreadable::Field {
                expected: Expected::Properties,
                ..
            },
            ..
        }
    ));
    assert!(matches!(
        state(&host, "C.md"),
        TypeState::Unreadable {
            why: Unreadable::Folder(_),
            ..
        }
    ));
    let err = find_type(&host, "Rotto").unwrap_err();
    assert!(
        matches!(&err, PluginError::BadArgs(Text::Message(m)) if m.key == E_YAML),
        "{err:?}"
    );
}

#[test]
fn tipo_that_names_no_type_is_a_property_of_the_person() {
    // `tipo` è una chiave comune (Obsidian, chi tiene schede di clienti): un
    // valore che non porta a un tipo, senza la cartella dei tipi nel nome, non
    // è un tipo perso. Nessun avviso, e la nota non cambia.
    let host = vault(&[
        ("Tipi/Libro.md", LIBRO),
        ("Rossi.md", "---\ntipo: cliente\nforma: srl\n---\n"),
        ("Verifica.md", "---\ntipo: scritta\n---\n"),
        ("Collegata.md", "---\ntipo: \"[[Cliente]]\"\n---\n"),
        ("Altrove.md", "---\ntipo: \"[[Archivio/Libro]]\"\n---\n"),
        ("Numero.md", "---\ntipo: 3\n---\n"),
        ("Elenco.md", "---\ntipo: [lavoro, casa]\n---\n"),
        ("Dune.md", "---\ntipo: \"[[Tipi/Libro]]\"\n---\n"),
        ("Emma.md", "---\ntipo: libro\n---\n"),
        ("Perso.md", "---\ntipo: \"[[Tipi/Quadro]]\"\n---\n"),
        ("Scritto.md", "---\ntipo: tipi/quadro\n---\n"),
    ]);
    for doc in [
        "Rossi.md",
        "Verifica.md",
        "Collegata.md",
        "Altrove.md",
        "Numero.md",
        "Elenco.md",
    ] {
        let now = state(&host, doc);
        assert_eq!(now, TypeState::Untyped, "{doc}");
        assert_eq!(state_text(&now), None, "{doc}");
    }
    // Il tipo di Fub va come prima, nelle due forme.
    assert!(matches!(state(&host, "Dune.md"), TypeState::Typed(_)));
    assert!(matches!(state(&host, "Emma.md"), TypeState::Typed(_)));
    // Un tipo nominato col percorso dei tipi e sparito si dice ancora.
    for doc in ["Perso.md", "Scritto.md"] {
        let now = state(&host, doc);
        assert!(matches!(now, TypeState::Missing { .. }), "{doc}: {now:?}");
        assert_eq!(key_of(&now), S_MISSING);
    }
}

/// UX-1801: `tipo` scritto come testo semplice, come la proprietà Tipo di
/// Notion o di un CSV importato (`tipo: fornitore`), è una proprietà
/// qualunque se nessun tipo porta quel nome: nessun avviso. Lo stesso un
/// numero o un elenco di testi. Un link nella cartella dei tipi che non c'è
/// lo dice, anche scritto senza virgolette.
#[test]
fn plain_text_tipo_without_a_type_is_an_ordinary_property() {
    let host = vault(&[
        ("Tipi/Libro.md", LIBRO),
        ("Acme.md", "---\ntipo: fornitore\n---\n"),
        ("Beta.md", "---\ntipo: \"fornitore\"\n---\n"),
        ("Gamma.md", "---\ntipo: [cliente, fornitore]\n---\n"),
        ("Delta.md", "---\ntipo: 3\n---\n"),
        ("Rinominato.md", "---\ntipo: \"[[Tipi/Romanzo]]\"\n---\n"),
        ("Nudo.md", "---\ntipo: [[Tipi/Romanzo]]\n---\n"),
        ("Dune.md", "---\ntipo: libro\n---\n"),
    ]);
    for doc in ["Acme.md", "Beta.md", "Gamma.md", "Delta.md"] {
        assert_eq!(state(&host, doc), TypeState::Untyped, "{doc}");
        assert!(state_text(&state(&host, doc)).is_none(), "{doc}");
    }
    for doc in ["Rinominato.md", "Nudo.md"] {
        assert_eq!(
            state(&host, doc),
            TypeState::Missing {
                wanted: "Tipi/Romanzo".into()
            },
            "{doc}"
        );
    }
    assert!(matches!(state(&host, "Dune.md"), TypeState::Typed(_)));
}

#[test]
fn the_types_folder_follows_the_setting() {
    let docs = [
        ("Tipi/Libro.md", LIBRO),
        ("Modelli/Tipi/Film.md", "---\nproperties: [regista]\n---\n"),
        ("Dune.md", "---\ntipo: Libro\n---\n"),
        ("Alien.md", "---\ntipo: \"[[Modelli/Tipi/Film]]\"\n---\n"),
    ];
    let moved = with_types_folder(vault(&docs), "/Modelli/Tipi/");
    assert_eq!(types_folder(&moved).as_deref(), Some("Modelli/Tipi"));
    assert!(matches!(state(&moved, "Alien.md"), TypeState::Typed(_)));
    // `Libro` in testo semplice non porta più a un tipo: è una proprietà.
    assert_eq!(state(&moved, "Dune.md"), TypeState::Untyped);
    let listed: Vec<_> = counts(&moved)
        .unwrap()
        .into_iter()
        .map(|c| c.reference.link)
        .collect();
    assert_eq!(listed, ["Modelli/Tipi/Film"]);

    let off = with_types_folder(vault(&docs), "  ");
    assert_eq!(types_folder(&off), None);
    assert!(
        matches!(find_type(&off, "Libro"), Err(PluginError::BadArgs(Text::Message(m))) if m.key == E_OFF)
    );
    assert!(counts(&off).unwrap().is_empty());
    // Con i tipi spenti nessuna nota ha un tipo, e nessuna lo perde.
    assert_eq!(state(&off, "Alien.md"), TypeState::Untyped);
    let outside = with_types_folder(vault(&docs), "../Tipi");
    assert_eq!(types_folder(&outside), None);
}

#[test]
fn the_list_of_types_counts_the_notes_of_each() {
    let host = vault(&[
        ("Tipi/Libro.md", LIBRO),
        ("Tipi/Film.md", "---\nicon: film\n---\n"),
        ("Tipi/Rotto.md", "---\nicon: [a\n---\n"),
        ("Dune.md", "---\ntipo: \"[[Tipi/Libro]]\"\n---\n"),
        ("Emma.md", "---\ntipo: libro\n---\n"),
        ("Alien.md", "---\ntipo: Film\n---\n"),
        ("Perso.md", "---\ntipo: Quadro\n---\n"),
        ("Libera.md", "senza tipo\n"),
    ]);
    let list = counts(&host).unwrap();
    let rows: Vec<_> = list
        .iter()
        .map(|c| {
            (
                c.reference.name.as_str(),
                c.notes,
                c.icon.as_deref(),
                c.unreadable.is_some(),
            )
        })
        .collect();
    assert_eq!(
        rows,
        [
            ("Film", 1, Some("film"), false),
            ("Libro", 2, Some("book"), false),
            ("Rotto", 0, None, true),
        ]
    );
}

#[test]
fn the_registry_wins_over_the_type_and_the_page_says_so() {
    let host = vault(&[("Tipi/Libro.md", LIBRO)]);
    let found = find_type(&host, "[[Tipi/Libro]]").unwrap();
    let mut registry = PropertyTypes::default();
    registry.types.insert("autore".into(), PropertyType::List);
    assert_eq!(
        found.properties[0].effective(&registry),
        Some(PropertyType::List)
    );
    let said = conflict_texts(&found, &registry);
    assert_eq!(said.len(), 1);
    assert!(matches!(&said[0], Text::Message(m) if m.key == format!("{S_CONFLICT}.list")));
    assert_eq!(
        found.properties[0].empty_value(&registry),
        serde_json::json!([])
    );
    assert_eq!(
        found.properties[1].empty_value(&registry),
        serde_json::json!(false)
    );
    // Persone e Relazione nascono come un elenco vuoto, come nella testata.
    for kind in [PropertyType::People, PropertyType::Relation] {
        registry.types.insert("autore".into(), kind);
        assert_eq!(
            found.properties[0].empty_value(&registry),
            serde_json::json!([])
        );
    }
}

#[test]
fn a_type_that_changed_since_it_was_read_stops_the_command() {
    let host = vault(&[("Tipi/Libro.md", LIBRO)]);
    let found = find_type(&host, "Libro").unwrap();
    let now = host.document_revision(&found.reference.doc).unwrap();
    assert!(check_revision(&host, &found, Some(now.as_str())).is_ok());
    assert!(check_revision(&host, &found, None).is_ok());
    assert!(matches!(
        check_revision(&host, &found, Some("vecchia")),
        Err(PluginError::Conflict(_))
    ));
}

/// Un generatore piccolo e ripetibile (xorshift64*): seme fisso, così un
/// rosso si rifà uguale.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, faces: usize) -> usize {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) % faces as u64) as usize
    }
}

/// La risoluzione com'era scritta prima delle chiavi calcolate una volta:
/// ogni chiave rifatta a ogni confronto.
fn resolve_by_hand(types: &[TypeRef], folder: Option<&str>, wanted: &str) -> Resolution {
    let key = fub_abi::rules::path::resolution_key;
    let wanted = key(wanted);
    let pick = |hits: Vec<&TypeRef>| match hits.as_slice() {
        [] => None,
        [one] => Some(Resolution::Found((*one).clone())),
        many => Some(Resolution::Ambiguous(
            many.iter().map(|t| t.doc.clone()).collect(),
        )),
    };
    let full = types
        .iter()
        .filter(|t| key(&t.link) == wanted || key(t.doc.as_str()) == wanted)
        .collect();
    if let Some(found) = pick(full) {
        return found;
    }
    if let Some(folder) = folder {
        let inside = format!("{}/{wanted}", key(folder));
        if let Some(found) = pick(types.iter().filter(|t| key(&t.link) == inside).collect()) {
            return found;
        }
    }
    if !wanted.contains('/') {
        if let Some(found) = pick(types.iter().filter(|t| key(&t.name) == wanted).collect()) {
            return found;
        }
    }
    Resolution::Missing
}

/// I tipi del vault a caso: omonimi in sottocartelle, maiuscole diverse.
const TYPE_PATHS: [&str; 6] = [
    "Tipi/Libro.md",
    "Tipi/Film.md",
    "Tipi/Lavoro/Progetto.md",
    "Tipi/Casa/Progetto.md",
    "Tipi/Casa/Libro.md",
    "Tipi/Quadro.md",
];

/// Un valore di `tipo` a caso, nelle forme che una persona scrive.
fn random_wanted(dice: &mut Dice) -> String {
    let names = [
        "Libro",
        "libro",
        "LIBRO",
        "Film",
        "Progetto",
        "Quadro",
        "Statua",
        "Casa/Libro",
        "Lavoro/Progetto",
        "Tipi/Libro",
        "Tipi/Casa/Progetto.md",
        "tipi/film",
        "Altro/Libro",
    ];
    names[dice.roll(names.len())].to_string()
}

#[test]
fn the_resolver_names_the_type_the_hand_resolution_names() {
    let types = refs(&TYPE_PATHS);
    let mut dice = Dice(0x7E57_2026_1120_0001);
    for folder in [Some("Tipi"), Some("tipi"), None] {
        let resolver = Resolver::new(&types, folder);
        for _ in 0..200 {
            let wanted = random_wanted(&mut dice);
            let expected = resolve_by_hand(&types, folder, &wanted);
            assert_eq!(resolve(&types, folder, &wanted), expected, "{wanted}");
            let picked = match resolver.position(&wanted) {
                Picked::Found(at) => Resolution::Found(types[at].clone()),
                Picked::Missing => Resolution::Missing,
                Picked::Ambiguous(many) => {
                    Resolution::Ambiguous(many.iter().map(|&at| types[at].doc.clone()).collect())
                }
            };
            assert_eq!(picked, expected, "{wanted}");
        }
    }
}

#[test]
fn the_notes_of_one_type_are_those_the_full_scan_gives_it() {
    let mut dice = Dice(0x7E57_2026_1120_0002);
    for round in 0..6 {
        let mut docs: Vec<(String, String)> = TYPE_PATHS
            .iter()
            .map(|path| ((*path).to_string(), LIBRO.to_string()))
            .collect();
        for i in 0..40 + round * 20 {
            let tipo = match dice.roll(4) {
                0 => format!("\"[[{}]]\"", random_wanted(&mut dice)),
                1 => format!("\"{}\"", random_wanted(&mut dice)),
                2 => random_wanted(&mut dice),
                _ => "3".to_string(),
            };
            let autore = match dice.roll(3) {
                0 => String::new(),
                n => format!("autore: Autore {n}\n"),
            };
            docs.push((
                format!("Note/{}/N{}.md", dice.roll(4), dice.roll(1_000) * 100 + i),
                format!("---\ntipo: {tipo}\n{autore}letto: true\n---\n"),
            ));
        }
        let pairs: Vec<(&str, &str)> = docs.iter().map(|(a, b)| (a.as_str(), b.as_str())).collect();
        let host = vault(&pairs);
        let types = type_refs(&host).unwrap();
        let folder = types_folder(&host);
        let extra = ["autore", "letto"];
        let full = typed_notes(&host, &types, folder.as_deref(), &extra).unwrap();
        for (of, all) in full.iter().enumerate() {
            for shown in [0, 1, 3, 50] {
                let (total, rows) =
                    notes_of_type(&host, &types, folder.as_deref(), of, &extra, shown).unwrap();
                assert_eq!(total, all.len(), "round {round}, type {of}");
                let expected: Vec<(String, Vec<(String, String)>)> = all
                    .iter()
                    .take(shown)
                    .map(|row| (row.doc.as_str().to_string(), columns(row)))
                    .collect();
                let got: Vec<(String, Vec<(String, String)>)> = rows
                    .iter()
                    .map(|row| (row.doc.as_str().to_string(), columns(row)))
                    .collect();
                assert_eq!(got, expected, "round {round}, type {of}, shown {shown}");
            }
        }
    }
}

/// Le colonne di una riga, in ordine di chiave: la pagina le cerca per
/// chiave, l'ordine in cui arrivano non conta.
fn columns(row: &DocumentMatch) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = row
        .properties
        .iter()
        .map(|p| (p.key.clone(), format!("{:?}", p.value)))
        .collect();
    out.sort();
    out
}

#[test]
fn every_word_has_both_languages() {
    let catalogs = speaking(vec![StringCatalog::new("it"), StringCatalog::new("en")]);
    assert_eq!(catalogs[0].entries.len(), catalogs[1].entries.len());
    for kind in [
        PropertyType::Text,
        PropertyType::List,
        PropertyType::Number,
        PropertyType::Checkbox,
        PropertyType::Date,
        PropertyType::DateTime,
        PropertyType::Tags,
        PropertyType::Select,
        PropertyType::Status,
        PropertyType::Url,
        PropertyType::Relation,
        PropertyType::People,
    ] {
        let key = format!("{S_CONFLICT}.{}", kind_id(kind));
        assert!(catalogs[0].entries.contains_key(&key), "{key}");
        assert!(catalogs[1].entries.contains_key(&key), "{key}");
    }
}
