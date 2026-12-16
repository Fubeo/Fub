//! **Andata e ritorno su un archivio vero, in copia.**
//!
//! Con `FUB_ARCHIVIO=<cartella>` il test copia la cartella in una cartella
//! temporanea, ci apre l'host con tutti i formati di serie e, per ogni file:
//!
//! 1. lo legge come lo leggono l'anteprima, la CLI e i lavori (senza chiave);
//! 2. lo apre come la shell (sotto una chiave), lo riscrive **con lo stesso
//!    testo** che ha letto, e lo chiude.
//!
//! Chiuso l'host, ogni file fuori dalla cartella `.fub` (e salvo i compagni di
//! lock `.nome.lock`, che sono di Fub) deve avere gli stessi
//! byte di prima: aprire e salvare senza cambiare niente non tocca il file di
//! chi usa Fub. Un file cambiato, sparito o comparso fa fallire il test, con
//! l'elenco; la tabella per estensione dice quanti file si sono letti, aperti
//! e riscritti, e quanti il formato rifiuta (un rifiuto non è un errore: è un
//! file che Fub non apre, e che quindi non scrive).
//!
//! La cartella data **non si scrive mai**: si lavora solo sulla copia. Senza la
//! variabile il test non fa niente, perché un archivio vero non sta nel
//! repository; lo si fa girare a mano (vedi `docs/architecture/document-model.md`).

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::edit::WriteBase;
use fub_abi::model::DocId;
use fub_host::{Host, OpenKey};

const VARIABILE: &str = "FUB_ARCHIVIO";

/// La cartella che Fub tiene per sé nell'archivio (indice, bozze): i suoi
/// byte cambiano per costruzione, e non sono file di chi usa Fub.
const DI_FUB: &str = ".fub";

/// Il compagno di lock che il kernel tiene accanto a un file mentre lo scrive
/// (`.nome.lock`, la forma di `is_write_lock` in
/// `crates/fub-kernel/src/storage/fs_storage.rs`): è di Fub, non di chi lo usa,
/// e un host che si apre toglie quelli rimasti da un altro.
fn di_servizio(rel: &str) -> bool {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    name.strip_prefix('.')
        .and_then(|rest| rest.strip_suffix(".lock"))
        .is_some_and(|base| !base.is_empty())
}

/// I byte di ogni file dell'archivio, per percorso relativo con `/`, salvo
/// quelli della cartella di Fub e i compagni di lock.
fn fotografia(root: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut out = BTreeMap::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(dir) = pending.pop() {
        for entry in fs::read_dir(&dir).expect("la cartella si legge") {
            let entry = entry.expect("la voce si legge");
            let path = entry.path();
            let rel = path
                .strip_prefix(root)
                .expect("dentro la radice")
                .to_string_lossy()
                .replace('\\', "/");
            if rel == DI_FUB || rel.starts_with(&format!("{DI_FUB}/")) {
                continue;
            }
            let kind = entry.file_type().expect("il tipo si legge");
            if kind.is_dir() {
                pending.push(path);
            } else if kind.is_file() && !di_servizio(&rel) {
                out.insert(rel, fs::read(&path).expect("il file si legge"));
            }
        }
    }
    out
}

fn copia(from: &Path, to: &Path) {
    fs::create_dir_all(to).expect("la copia si crea");
    for entry in fs::read_dir(from).expect("la cartella si legge") {
        let entry = entry.expect("la voce si legge");
        let kind = entry.file_type().expect("il tipo si legge");
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copia(&entry.path(), &target);
        } else if kind.is_file() {
            fs::copy(entry.path(), &target).expect("il file si copia");
        }
    }
}

#[derive(Default)]
struct Conto {
    file: usize,
    letti: usize,
    aperti: usize,
    riscritti: usize,
    rifiuti: BTreeMap<String, usize>,
}

fn estensione(rel: &str) -> String {
    Utf8Path::new(rel)
        .extension()
        .map(str::to_lowercase)
        .unwrap_or_else(|| "(nessuna)".to_string())
}

/// Il primo pezzo di un errore, perché la tabella raggruppi i rifiuti simili.
fn motivo(error: impl std::fmt::Debug) -> String {
    let text = format!("{error:?}");
    text.chars().take(90).collect()
}

#[test]
fn aprire_e_salvare_senza_cambiare_niente_non_tocca_i_file() {
    let Some(origine) = std::env::var_os(VARIABILE) else {
        eprintln!("{VARIABILE} non è impostata: niente da provare");
        return;
    };
    let origine = Path::new(&origine);
    assert!(origine.is_dir(), "{VARIABILE} deve indicare una cartella");

    let lavoro = tempfile::tempdir().expect("cartella temporanea");
    let root = lavoro.path().join("archivio");
    copia(origine, &root);
    let root = Utf8PathBuf::from_path_buf(root.canonicalize().unwrap()).expect("percorso UTF-8");
    let prima = fotografia(root.as_std_path());

    let config = tempfile::tempdir().expect("cartella di configurazione");
    let host = Host::without_watcher()
        .with_config_dir(&Utf8PathBuf::from_path_buf(config.path().to_path_buf()).unwrap());
    host.open(&root).expect("l'archivio si apre");
    let vault = Some(root.as_str());
    host.wait_indexed(vault).expect("l'archivio si indicizza");

    let mut conti: BTreeMap<String, Conto> = BTreeMap::new();
    for (n, rel) in prima.keys().enumerate() {
        let conto = conti.entry(estensione(rel)).or_default();
        conto.file += 1;
        let id = DocId::new(rel.as_str());

        match host.read_document(vault, &id) {
            Ok(_) => conto.letti += 1,
            Err(error) => {
                *conto
                    .rifiuti
                    .entry(format!("lettura: {}", motivo(error)))
                    .or_default() += 1;
                continue;
            }
        }

        let key = OpenKey::parse(&format!("archivio-{n}")).expect("chiave ben formata");
        let (text, revision, _format) = match host.open_document_with_format(vault, &id, &key) {
            Ok(opened) => opened,
            Err(error) => {
                *conto
                    .rifiuti
                    .entry(format!("apertura: {}", motivo(error)))
                    .or_default() += 1;
                continue;
            }
        };
        conto.aperti += 1;
        match host.write_open_document(vault, &id, &text, WriteBase::DescendsFrom(revision), &key) {
            Ok(_) => conto.riscritti += 1,
            Err(error) => {
                *conto
                    .rifiuti
                    .entry(format!("scrittura: {}", motivo(error)))
                    .or_default() += 1;
            }
        }
        host.document_closed(vault, &key)
            .expect("la chiave si chiude");
    }
    let errori = host.close();
    let dopo = fotografia(root.as_std_path());

    eprintln!("estensione   file  letti aperti riscritti");
    for (ext, conto) in &conti {
        eprintln!(
            "{ext:<12} {:>5} {:>6} {:>6} {:>9}",
            conto.file, conto.letti, conto.aperti, conto.riscritti
        );
        for (perche, quanti) in &conto.rifiuti {
            eprintln!("    {quanti} × {perche}");
        }
    }
    if !errori.is_empty() {
        eprintln!("chiusura dell'host: {errori:?}");
    }

    let mut cambiati = Vec::new();
    for (rel, bytes) in &prima {
        match dopo.get(rel) {
            None => cambiati.push(format!("sparito: {rel}")),
            Some(after) if after != bytes => cambiati.push(format!(
                "cambiato: {rel} ({} → {} byte)",
                bytes.len(),
                after.len()
            )),
            Some(_) => {}
        }
    }
    for rel in dopo.keys().filter(|rel| !prima.contains_key(*rel)) {
        cambiati.push(format!("comparso: {rel}"));
    }
    assert!(
        cambiati.is_empty(),
        "aprire e salvare senza modifiche ha toccato {} file:\n{}",
        cambiati.len(),
        cambiati.join("\n")
    );
}
