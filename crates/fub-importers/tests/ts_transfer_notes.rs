//! Le frasi del rapporto d'import, generate per la finestra del client.
//!
//! Il rapporto di un trasferimento arriva alla shell come JSON nell'esito del
//! job, e il kernel non lo risolve: ogni riga porta la chiave con i suoi
//! argomenti (`TransferNote::text`) e la finestra la compone nella lingua di
//! chi guarda. Le frasi le scrive Rust accanto a chi le dice
//! (`fub_importers::notes`, `fub_format_markdown::IMPORT_PHRASES`); il client ne
//! riceve una copia generata, e questo test la tiene allineata: diventa rosso
//! se il file non è quello che uscirebbe adesso.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde_json::{json, Map, Value};

const RIGENERA: &str = "UPDATE_MIRROR=1 cargo test -p fub-importers --test ts_transfer_notes";
const PERCORSO: &str = "apps/client/src/ui/transfer-notes.generated.json";

fn radice() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn genera() -> String {
    let mut frasi = BTreeMap::<&str, (&str, &str)>::new();
    let tutte = fub_importers::notes::phrases()
        .copied()
        .chain(fub_format_markdown::IMPORT_PHRASES.iter().copied());
    for (chiave, italiano, inglese) in tutte {
        let prima = frasi.insert(chiave, (italiano, inglese));
        assert!(prima.is_none(), "la chiave {chiave} è dichiarata due volte");
    }
    let mut testi = Map::new();
    for (chiave, (italiano, inglese)) in frasi {
        testi.insert(chiave.to_string(), json!({ "it": italiano, "en": inglese }));
    }
    let file = json!({
        "_": format!("File generato da crates/fub-importers/tests/ts_transfer_notes.rs, non modificare a mano; rigenera con {RIGENERA}"),
        "testi": Value::Object(testi),
    });
    let mut testo = serde_json::to_string_pretty(&file).expect("JSON");
    testo.push('\n');
    testo
}

#[test]
fn le_frasi_del_rapporto_sono_quelle_generate() {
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
