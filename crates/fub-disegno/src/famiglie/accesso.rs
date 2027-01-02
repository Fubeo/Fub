//! Che cosa un comando può toccare: la sola lettura, i blocchi e gli oggetti che gli argomenti
//! nominano. Ogni comando del motore passa da qui, in `esegui` e nell'elenco: una famiglia aggiunge
//! le regole sue, e non ripete queste.

use fub_abi::{DrawingDisabledReason, DrawingRefusal, PluginError};
use serde_json::Value;
use vectorcraft_doc::NodeId;

use crate::apertura::Copia;

/// Che cosa un comando fa del disegno.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Uso {
    /// Legge, copia o cambia le preferenze: vale in sola lettura e con un oggetto bloccato scelto.
    Legge,
    /// Cambia la selezione e basta: come [`Uso::Legge`].
    Sceglie,
    /// Cambia il file, ma su ciò che dicono gli argomenti e non sulla selezione, con controlli suoi
    /// sui blocchi (le righe della scheda Livelli), o toglie i blocchi: un oggetto bloccato scelto non
    /// lo ferma.
    PerRiga,
    /// Cambia il file: né in sola lettura, né su un oggetto bloccato, scelto o nominato.
    Cambia,
}

impl Uso {
    pub(super) fn cambia_il_file(self) -> bool {
        matches!(self, Uso::PerRiga | Uso::Cambia)
    }
}

/// L'uso del comando `id`. Uno che il motore non mette nella cronologia, o che la famiglia dice una
/// lettura (`legge`), legge; e così le poche righe qui sotto. Tutti gli altri cambiano il file, anche
/// quelli nuovi: è la regola più stretta.
pub(super) fn uso(id: &str, legge: bool) -> Uso {
    let senza_cronologia = vectorcraft_engine::find_command(id).is_some_and(|c| !c.journal);
    match id {
        // Le letture di Ricolora aprono una finestra che scrive: vanno dove va la scrittura.
        _ if super::colore::LETTURE_DELLA_SCELTA.contains(&id) => Uso::Cambia,
        // Preparano un incolla: in sola lettura non servono, l'oggetto scelto non c'entra.
        "clipboard.importSvg"
        | "clipboard.importImage"
        | "clipboard.importText"
        | "clipboard.conflicts" => Uso::PerRiga,
        // Copiare non cambia il file; i temi e le librerie di campioni stanno nelle preferenze.
        "edit.copy"
        | "colorTheme.save"
        | "colorTheme.delete"
        | "swatch.library.save"
        | "swatch.library.load" => Uso::Legge,
        _ if legge || senza_cronologia => Uso::Legge,
        // Trova successivo sceglie il testo trovato: le parole non cambiano.
        "layer.selectAll" | "edit.findNext" => Uso::Sceglie,
        _ if id.starts_with("select.") => Uso::Sceglie,
        // Questi, senza righe negli argomenti, prendono gli oggetti scelti.
        "layer.collectInNew"
        | "layer.hideOthers"
        | "layer.lockOthers"
        | "layer.clippingMask.toggle" => Uso::Cambia,
        "object.unlockAll" | "node.move" => Uso::PerRiga,
        _ if id.starts_with("layer.") => Uso::PerRiga,
        _ => Uso::Cambia,
    }
}

/// Perché il comando è spento, dato il `perche` della famiglia: la sola lettura spegne ogni comando
/// che cambia il file e nessun altro, come in `esegui`.
pub(super) fn spento(
    uso: Uso,
    copia: &Copia,
    perche: Option<DrawingDisabledReason>,
) -> Option<DrawingDisabledReason> {
    match perche {
        Some(DrawingDisabledReason::ReadOnly) if !uso.cambia_il_file() => None,
        None if uso.cambia_il_file() && !copia.modificabile => {
            Some(DrawingDisabledReason::ReadOnly)
        }
        perche => perche,
    }
}

/// Le chiavi degli argomenti il cui numero è un nodo del motore, a ogni profondità.
const CHIAVI_DEI_NODI: [&str; 9] = [
    "id", "ids", "group", "path", "parent", "node", "layer", "source", "key",
];

/// Gli oggetti che gli argomenti di un comando nominano, come numeri del motore.
#[derive(Default)]
pub(super) struct Nominati {
    /// Il rifiuto se uno è bloccato, da sé o per un antenato, o è la carta.
    pub(super) rifiuto: Option<DrawingRefusal>,
    /// I loro id nel file, per le regole della famiglia sugli oggetti scelti.
    pub(super) del_file: Vec<String>,
}

/// Gli oggetti nominati negli `argomenti` già tradotti per il motore: ogni id passa dalla stessa
/// verifica degli oggetti scelti. Un numero che il documento non ha lo dice il motore. I comandi
/// `layer.*` hanno i controlli loro (un livello bloccato si duplica e si tiene acceso); nei campioni
/// e in Ricolora `group` e `key` sono colori, non oggetti.
pub(super) fn nominati(id: &str, copia: &Copia, argomenti: &Value) -> Nominati {
    let mut fuori = Nominati::default();
    let di_colori = ["swatch.", "recolor.", "colorTheme."];
    if id.starts_with("layer.") || di_colori.iter().any(|p| id.starts_with(p)) {
        return fuori;
    }
    // Sbloccare o mostrare un oggetto per nome non è cambiarlo da bloccato: da soli passano sempre. Con
    // altre proprietà la chiamata passa se sblocca lei l'oggetto, e nessun antenato lo tiene fermo.
    let proprieta = argomenti
        .as_object()
        .filter(|_| id == "object.setProps")
        .into_iter()
        .flatten()
        .filter(|(k, _)| !matches!(k.as_str(), "id" | "ids"));
    let libera = |(k, v): (&String, &Value)| {
        matches!(
            (k.as_str(), v),
            ("locked", Value::Bool(false)) | ("visible", Value::Bool(true))
        )
    };
    let sblocca = id == "object.setProps" && argomenti.get("locked") == Some(&Value::Bool(false));
    let solo_libera = proprieta.clone().count() > 0 && proprieta.clone().all(libera);
    let da_se = |i: usize, n: u64| {
        let genitore = copia.mappa.elemento(i).and_then(|e| e.genitore);
        copia.mappa.del_nodo(NodeId(n)) == Some(i)
            && !genitore.is_some_and(|g| copia.mappa.bloccato(g))
    };
    let mut numeri = Vec::new();
    raccogli(argomenti, false, &mut numeri);
    for n in numeri {
        // Un nodo che il file non nomina (dentro una ricetta) vale come il più vicino che c'è.
        let Some(i) = copia
            .documento
            .ancestry(NodeId(n))
            .and_then(|a| a.into_iter().rev().find_map(|a| copia.mappa.del_nodo(a)))
        else {
            continue;
        };
        let elemento = copia.mappa.elemento(i);
        let carta = elemento.is_some_and(|e| e.ruolo == fub_scene::Role::Paper);
        let fermo = carta || (copia.mappa.bloccato(i) && !(sblocca && da_se(i, n)));
        if fermo && !solo_libera {
            fuori.rifiuto = Some(DrawingRefusal::Locked);
        }
        if let Some(file) = elemento.and_then(|e| e.id.clone()) {
            fuori.del_file.push(file);
        }
    }
    fuori
}

/// I numeri sotto una chiave di [`CHIAVI_DEI_NODI`]; `di_nodi` vero dentro una di esse.
fn raccogli(v: &Value, di_nodi: bool, numeri: &mut Vec<u64>) {
    match v {
        Value::Number(n) if di_nodi => numeri.extend(n.as_u64()),
        Value::Array(voci) => voci.iter().for_each(|v| raccogli(v, di_nodi, numeri)),
        Value::Object(campi) => campi
            .iter()
            .filter(|(k, _)| !matches!(k.as_str(), "params" | "options" | "data"))
            .for_each(|(k, v)| raccogli(v, CHIAVI_DEI_NODI.contains(&k.as_str()), numeri)),
        _ => {}
    }
}

/// L'id del file `file` come nodo del motore, o l'argomento che non lo è. Se è bloccato lo dice
/// [`nominati`], sul numero.
pub(crate) fn nodo_del_file(copia: &Copia, file: &str) -> Result<NodeId, PluginError> {
    nodi_da_leggere(copia, &[file.to_string()])
        .ok()
        .and_then(|n| n.first().copied())
        .ok_or_else(|| PluginError::BadArgs(format!("«{file}» non è nel disegno.").into()))
}

/// Perché la selezione spegne un comando che la usa, o `None` se va bene: un
/// pezzo che il motore non ha è `unmapped`, uno bloccato è di sola lettura. È
/// la stessa regola che `esegui` applica a ogni comando (le famiglie che
/// chiedono la selezione la riusano, senza ripeterla).
pub(crate) fn selezione_spenta(
    copia: &Copia,
    selezione: &[String],
) -> Option<DrawingDisabledReason> {
    match nodi_scelti(copia, selezione) {
        Ok(_) => None,
        Err(DrawingRefusal::Locked) => Some(DrawingDisabledReason::ReadOnly),
        Err(_) => Some(DrawingDisabledReason::Unmapped),
    }
}

/// Gli oggetti del motore della selezione di Fub: un id che la mappa non ha,
/// o che il motore non sa modificare, è `unmapped`; uno bloccato (lui o un
/// antenato) `locked`, e così la carta, che non si cambia (nel motore o
/// fuori, vedi `apertura::CARTA_FUORI`).
pub(crate) fn nodi_scelti(
    copia: &Copia,
    selezione: &[String],
) -> Result<Vec<NodeId>, DrawingRefusal> {
    let mappa = &copia.mappa;
    selezione
        .iter()
        .map(|id| {
            let i = mappa.dell_id(id).ok_or(DrawingRefusal::Unmapped)?;
            let e = mappa.elemento(i).ok_or(DrawingRefusal::Unmapped)?;
            if e.ruolo == fub_scene::Role::Paper {
                return Err(DrawingRefusal::Locked);
            }
            let nodo = e.nodo.ok_or(DrawingRefusal::Unmapped)?;
            if mappa.bloccato(i) {
                return Err(DrawingRefusal::Locked);
            }
            Ok(nodo)
        })
        .collect()
}

/// Come [`nodi_scelti`], per una lettura o una scelta: un oggetto bloccato c'è come gli altri. La
/// carta, che per il motore può non esserci, si salta.
pub(crate) fn nodi_da_leggere(
    copia: &Copia,
    selezione: &[String],
) -> Result<Vec<NodeId>, DrawingRefusal> {
    let mappa = &copia.mappa;
    selezione
        .iter()
        .map(|id| mappa.dell_id(id).and_then(|i| mappa.elemento(i)))
        .filter(|e| e.is_none_or(|e| e.ruolo != fub_scene::Role::Paper))
        .map(|e| e.and_then(|e| e.nodo).ok_or(DrawingRefusal::Unmapped))
        .collect()
}
