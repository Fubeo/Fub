//! Le funzioni dei fogli per la shell:
//! `apps/client/src/editors/grid/funzioni.generated.json` porta i nomi delle
//! funzioni che il motore calcola e la tabella dei nomi italiani che
//! l'ingresso di una formula traduce (`nomi_italiani.rs`). La shell li usa
//! per suggerire il nome giusto quando una formula mostra `#NAME?`. Lo
//! scrive questo file con `UPDATE_MIRROR=1`, e il test fallisce se è stantio.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

use fub_format_xlsx::nomi_italiani::ITALIANO;
use serde_json::json;

const RIGENERA: &str = "UPDATE_MIRROR=1 cargo test -p fub-format-xlsx --test ts_funzioni";

#[test]
fn funzioni_per_la_shell() {
    let funzioni: BTreeSet<String> = gridcraft_engine::cmd::formulas::function_list()
        .iter()
        .filter_map(|funzione| funzione["name"].as_str().map(str::to_string))
        .collect();
    assert!(funzioni.contains("AVERAGE") && funzioni.contains("SUBTOTAL"));
    let italiano: BTreeMap<&str, &str> = ITALIANO
        .iter()
        .map(|(canonico, italiano)| (*italiano, *canonico))
        .collect();
    for canonico in italiano.values() {
        assert!(funzioni.contains(*canonico), "{canonico}");
    }
    let atteso = serde_json::to_string_pretty(&json!({
        "$generato": format!(
            "File generato da crates/fub-format-xlsx/tests/ts_funzioni.rs, non modificare a mano; rigenera con {RIGENERA}"
        ),
        "funzioni": funzioni,
        "italiano": italiano,
    }))
    .unwrap()
        + "\n";
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/editors/grid/funzioni.generated.json");
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        std::fs::write(&path, &atteso).expect("scrive le funzioni");
    }
    let scritto = std::fs::read_to_string(&path).unwrap_or_default();
    assert!(
        scritto == atteso,
        "{} è stantio: rigenera con {RIGENERA}",
        path.display()
    );
}
