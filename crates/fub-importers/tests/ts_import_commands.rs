//! Le frasi dei comandi d'importazione, generate per l'host finto del client.
//!
//! L'host vero risolve titoli, piani, esiti ed errori dei comandi `import.*`
//! col catalogo dell'importatore (`fub_importers::command_strings`) nella
//! lingua di chi guarda; l'host finto del banco e dei test non esegue il
//! pacchetto, e senza una copia delle frasi le avrebbe scritte a mano, cioè
//! diverse. Ne riceve una copia generata, e questo test la tiene allineata:
//! diventa rosso se il file non è quello che uscirebbe adesso.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde_json::{json, Map, Value};

const RIGENERA: &str = "UPDATE_MIRROR=1 cargo test -p fub-importers --test ts_import_commands";
const PERCORSO: &str = "apps/client/src/host/import-commands.generated.json";

fn radice() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn genera() -> String {
    let cataloghi = fub_importers::command_strings::catalog();
    let lingua = |tag: &str| {
        cataloghi
            .iter()
            .find(|catalogo| catalogo.locale == tag)
            .unwrap_or_else(|| panic!("manca il catalogo {tag}"))
    };
    let (it, en) = (lingua("it"), lingua("en"));
    let mut frasi = BTreeMap::<&str, (&str, &str)>::new();
    for (chiave, italiano) in &it.entries {
        let inglese = en
            .entries
            .get(chiave)
            .unwrap_or_else(|| panic!("{chiave} non ha l'inglese"));
        frasi.insert(chiave, (italiano, inglese));
    }
    assert_eq!(frasi.len(), en.entries.len(), "una frase solo in inglese");
    let mut testi = Map::new();
    for (chiave, (italiano, inglese)) in frasi {
        testi.insert(chiave.to_string(), json!({ "it": italiano, "en": inglese }));
    }
    let file = json!({
        "_": format!("File generato da crates/fub-importers/tests/ts_import_commands.rs, non modificare a mano; rigenera con {RIGENERA}"),
        "testi": Value::Object(testi),
    });
    let mut testo = serde_json::to_string_pretty(&file).expect("JSON");
    testo.push('\n');
    testo
}

#[test]
fn le_frasi_dei_comandi_sono_quelle_generate() {
    let atteso = genera();
    let percorso = radice().join(PERCORSO);
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        std::fs::write(&percorso, &atteso).expect("scrive il file generato");
    }
    let presente = std::fs::read_to_string(&percorso).unwrap_or_default();
    assert!(
        presente == atteso,
        "{PERCORSO} non è aggiornato: rigenera con {RIGENERA}"
    );
}
