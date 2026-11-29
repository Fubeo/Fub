//! **Le Impostazioni parlano italiano, non il codice** (UX-028).
//!
//! Il pannello diceva «Versioning», «Snapshot da tenere», «Solo ISO-8601»,
//! «BCP-47», «IANA»: parole di chi scrive il programma, non di chi lo usa. Un
//! termine tecnico può servire, ma sta nella descrizione e accanto alla parola
//! di tutti i giorni («lo standard ISO 8601»), mai al posto del titolo.
//!
//! Il banco legge ciò che legge chi apre il pannello in italiano: i nomi, i
//! gruppi e i sottogruppi di `core_settings()` e di ogni feature ufficiale,
//! risolti coi cataloghi che il montaggio usa davvero. Non è un dizionario di
//! tutto l'inglese: elenca le parole che erano scappate, perché non tornino.
use fub_abi::locale::Locale;
use fub_abi::settings::SettingSpec;
use fub_abi::text::{StringCatalog, Strings};

/// Le parole che un titolo (nome, gruppo, sottogruppo) non dice.
const NOT_IN_A_TITLE: [&str; 6] = [
    "Versioning",
    "Snapshot",
    "ISO-8601",
    "BCP-47",
    "IANA",
    "CSS",
];

/// Le sigle che neanche una descrizione dice: chi legge non sa che cosa siano,
/// e la frase si scrive con un esempio (`Europe/Rome`, `it-IT`).
const NOT_IN_A_DESCRIPTION: [&str; 2] = ["BCP-47", "IANA"];

/// Le righe di un bundle come le legge chi ha il pannello in italiano.
fn said_in_italian(specs: Vec<SettingSpec>, catalogs: &[StringCatalog]) -> Vec<SettingSpec> {
    let locale = Locale {
        language: "it".to_string(),
        ..Locale::default()
    };
    let strings = Strings::new(catalogs, "it", &locale);
    specs
        .into_iter()
        .map(|mut spec| {
            strings.localize(&mut spec);
            spec
        })
        .collect()
}

/// Ogni riga del pannello, del core e delle feature ufficiali, già detta.
fn every_row() -> Vec<SettingSpec> {
    let mut rows = said_in_italian(
        fub_host::settings::core_settings(),
        &fub_host::settings::core_catalog_assembled(),
    );
    for feature in fub_features::every_official_feature() {
        rows.extend(said_in_italian(
            fub_host::settings::settings_assembled(feature),
            &fub_host::settings::catalog_assembled(feature),
        ));
    }
    rows
}

#[test]
fn i_titoli_non_dicono_le_parole_del_codice() {
    let mut found = Vec::new();
    for spec in every_row() {
        for title in [&spec.label, &spec.group, &spec.subgroup] {
            let title = title.to_string();
            for word in NOT_IN_A_TITLE {
                if title.contains(word) {
                    found.push(format!("{}: «{title}» dice «{word}»", spec.key));
                }
            }
        }
    }
    assert!(found.is_empty(), "{found:#?}");
}

#[test]
fn le_descrizioni_non_dicono_sigle_che_nessuno_conosce() {
    let mut found = Vec::new();
    for spec in every_row() {
        let description = spec.description.to_string();
        for word in NOT_IN_A_DESCRIPTION {
            if description.contains(word) {
                found.push(format!("{}: la descrizione dice «{word}»", spec.key));
            }
        }
    }
    assert!(found.is_empty(), "{found:#?}");
}
