//! Il livello corrente dei comandi: sta nel client, nella sessione del documento, e arriva nel valore
//! del comando (`layer`, l'id di Fub del livello). Il ponte lo toglie prima del motore, che non lo
//! conosce, e mette lì ciò che il comando crea, inserisce o sposta, come fa il gesto di uno strumento.

use fub_abi::{DrawingRefusal, PluginError};
use fub_scene::Role;
use serde_json::Value;
use vectorcraft_doc::NodeId;

use crate::apertura::Copia;

/// Sposta sul livello corrente (K6 T11).
const SUL_LIVELLO_CORRENTE: &str = "object.arrange.sendToCurrentLayer";

/// Nuovo livello: nasce accanto al livello corrente, che resta com'è. Per questo vale anche uno
/// nascosto o bloccato.
const NUOVO_LIVELLO: &str = "layer.new";

/// I comandi che mettono nel disegno un oggetto nuovo, e lo mettono nel livello corrente. Il client
/// ne ha lo stesso elenco (`motore/livello-gesto.ts`, `METTONO_NEL_LIVELLO`): una prova li confronta.
pub const METTONO_NEL_LIVELLO: &[&str] = &[
    "dimension.create",
    "edit.paste",
    "edit.pasteInBack",
    "edit.pasteInFront",
    "edit.pasteInPlace",
    "edit.pasteOnAllArtboards",
    "edit.pasteWithoutFormatting",
    "graph.create",
    "path.blob",
    "path.create",
    "path.freehand",
    "shape.arc",
    "shape.ellipse",
    "shape.flare",
    "shape.line",
    "shape.polarGrid",
    "shape.polygon",
    "shape.rectangle",
    "shape.rectangularGrid",
    "shape.spiral",
    "shape.star",
    "symbol.addFromLibrary",
    "symbol.place",
    "text.create",
];

/// I comandi che, con qualcosa di scelto, mettono accanto a quello e non nel livello corrente.
const ACCANTO_AI_SCELTI: &[&str] = &["edit.pasteInBack", "edit.pasteInFront"];

/// Il campo del valore con l'id di Fub del livello corrente.
const CAMPO_LIVELLO: &str = "layer";

/// Toglie dal valore del comando `id` il livello corrente, e lo rende: `None` se il comando non lo usa
/// o il client non ne ha uno con un id. Un livello che non è un testo è `BadArgs`.
pub(super) fn togli(id: &str, valore: &mut Value) -> Result<Option<String>, PluginError> {
    if id != SUL_LIVELLO_CORRENTE && id != NUOVO_LIVELLO && !METTONO_NEL_LIVELLO.contains(&id) {
        return Ok(None);
    }
    match valore
        .as_object_mut()
        .and_then(|campi| campi.remove(CAMPO_LIVELLO))
    {
        None => Ok(None),
        Some(Value::String(livello)) => Ok(Some(livello)),
        Some(_) => Err(PluginError::BadArgs(
            "il livello corrente è l'id di un livello, scritto come testo".into(),
        )),
    }
}

/// Il livello del motore dove il comando `id` mette ciò che crea o sposta, dato il livello corrente
/// `scelto`: quello, se c'è; se non c'è più, o il client non ne ha uno, il più alto né nascosto né
/// bloccato. Il livello corrente nascosto è `hidden`, bloccato `locked`, e nessun livello dove andare
/// `locked`. Per Nuovo livello è quello accanto a cui nasce, comunque sia, se c'è. `None` lascia
/// fare al motore: il comando non mette niente nel livello corrente, o il disegno non ha livelli.
pub(super) fn trova(
    id: &str,
    copia: &Copia,
    selezione: &[String],
    scelto: Option<&str>,
) -> Result<Option<NodeId>, DrawingRefusal> {
    // Un livello corrente che non c'è più vale come nessuno.
    let scelto = scelto.filter(|id| {
        let e = copia
            .mappa
            .dell_id(id)
            .and_then(|i| copia.mappa.elemento(i));
        e.is_some_and(|e| e.ruolo == Role::Layer)
    });
    if id == NUOVO_LIVELLO {
        let e = scelto
            .and_then(|id| copia.mappa.dell_id(id))
            .and_then(|i| copia.mappa.elemento(i));
        return e
            .map(|e| e.nodo.ok_or(DrawingRefusal::Unmapped))
            .transpose();
    }
    let sposta = id == SUL_LIVELLO_CORRENTE;
    let accanto = !selezione.is_empty() && ACCANTO_AI_SCELTI.contains(&id);
    if !sposta && (accanto || !METTONO_NEL_LIVELLO.contains(&id)) {
        return Ok(None);
    }
    match copia.mappa.livello_dove_disegnare(scelto)? {
        Some(e) => e.nodo.ok_or(DrawingRefusal::Unmapped).map(Some),
        // Senza livelli di Fub, chi sposta va in cima alla radice, il livello che l'import crea.
        None if sposta => copia
            .documento
            .layers
            .iter()
            .map(|l| l.id)
            .find(|id| copia.mappa.e_radice(*id))
            .ok_or(DrawingRefusal::Unmapped)
            .map(Some),
        None => Ok(None),
    }
}
