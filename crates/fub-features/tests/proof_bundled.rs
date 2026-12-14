//! Il correttore incluso non legge la macchina: l'inglese viene dai dizionari
//! SCOWL incorporati anche con un dizionario inglese nella cartella dei
//! dizionari, e una lingua dei pacchetti (il francese) resta senza strumenti
//! anche se la cartella ne ha il dizionario. I dizionari SCOWL letti stanno
//! nella misura del budget e si lasciano cadere.
//!
//! È un eseguibile a parte: la cartella dei dizionari e i dizionari letti sono
//! stato del processo.
#![cfg(feature = "proof")]

use fub_abi::traits::{IndexProvider, IndexQuery, IndexResult};
use fub_features::proof::{dictionary_bytes, empty_dictionaries};
use fub_features::{ProofIndex, PROOF_ID};
use serde_json::{json, Value};

fn check(index: &ProofIndex, language: &str, text: &str) -> Value {
    let Ok(IndexResult::Custom(value)) = index.query(IndexQuery::Custom {
        ns: PROOF_ID.into(),
        query: json!({"op": "check", "version": 1, "language": language, "segments": [text]}),
    }) else {
        panic!("check must answer");
    };
    value
}

#[test]
fn il_correttore_incluso_non_legge_la_macchina_e_libera_l_inglese() {
    let dir = tempfile::tempdir().unwrap();
    for (name, dic) in [
        ("en_US", "2\nteh\nzzyzx\n"),
        ("fr_FR", "3\nceci\ntres\nbien\n"),
    ] {
        std::fs::write(dir.path().join(format!("{name}.aff")), "SET UTF-8\n").unwrap();
        std::fs::write(dir.path().join(format!("{name}.dic")), dic).unwrap();
    }
    std::env::set_var("WORDCRAFT_DICTIONARIES", dir.path());
    let index = ProofIndex::bundled_only();

    let french = check(&index, "fr-FR", "Ceci n'est pas une pipe, tres bien");
    assert_eq!(french["language"]["grammar"], false, "{french}");
    assert_eq!(french["language"]["spelling"], false, "{french}");
    assert_eq!(french["segments"][0], json!([]), "{french}");

    let text = "I saw teh house.";
    let english = check(&index, "en-US", text);
    assert_eq!(english["language"]["spelling"], true, "{english}");
    assert_eq!(
        english["segments"][0].as_array().map(Vec::len),
        Some(1),
        "«teh» è un errore: la cartella non conta ({english})"
    );

    let letti = dictionary_bytes();
    assert!(letti > 0, "il dizionario SCOWL letto si conta");
    assert!(empty_dictionaries() >= letti);
    assert_eq!(dictionary_bytes(), 0, "e si lascia cadere");
    assert_eq!(
        check(&index, "en-US", text),
        english,
        "rilegge e risponde uguale"
    );
}
