//! Le frasi dei rapporti d'import e d'export, generate per il client.
//!
//! Il rapporto di un trasferimento arriva alla shell come JSON nell'esito del
//! job, e il kernel non lo risolve: ogni riga porta la chiave con i suoi
//! argomenti (`TransferNote::text`) e il client la compone nella lingua di
//! chi guarda. Le frasi le scrive Rust accanto a chi le dice
//! (`fub_importers::notes`, `fub_format_markdown::PHRASES`,
//! `fub_format_xlsx::export::PHRASES`, `fub_format_rich::export::PHRASES`,
//! `fub_features::draw::transfer_phrases`);
//! il client ne riceve una copia generata, e questo test la tiene allineata:
//! diventa rosso se il file non è quello che uscirebbe adesso.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

use serde_json::{json, Map, Value};

const RIGENERA: &str = "UPDATE_MIRROR=1 cargo test -p fub-importers --test ts_transfer_notes";
const PERCORSO: &str = "apps/client/src/ui/transfer-notes.generated.json";

fn radice() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// I segnaposto `{nome}` di una frase.
fn segnaposto(frase: &str) -> BTreeSet<&str> {
    frase
        .split('{')
        .skip(1)
        .filter_map(|resto| resto.split_once('}'))
        .map(|(nome, _)| nome)
        .collect()
}

fn genera() -> String {
    let mut frasi = BTreeMap::<&str, (&str, &str)>::new();
    let tutte = fub_importers::notes::phrases()
        .copied()
        .chain(fub_format_markdown::PHRASES.iter().copied())
        .chain(fub_format_xlsx::export::PHRASES.iter().copied())
        .chain(fub_format_rich::export::PHRASES.iter().copied())
        .chain(fub_features::draw::transfer_phrases().copied());
    for (chiave, italiano, inglese) in tutte {
        let prima = frasi.insert(chiave, (italiano, inglese));
        assert!(prima.is_none(), "la chiave {chiave} è dichiarata due volte");
        assert_eq!(
            segnaposto(italiano),
            segnaposto(inglese),
            "{chiave}: le due lingue non dicono le stesse cose"
        );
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
