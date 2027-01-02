//! Gli import che il contratto non serve: una trap per ciascuno, tranne il caso
//! di `wasi:random`, dato dal generatore del sistema.

use wasmtime::component::types::ComponentItem;
use wasmtime::component::{Component as WasmtimeComponent, Linker, ResourceType, Val};
use wasmtime::Engine;

use super::{names_interface, FAMILIES_SERVED};
use crate::borrow::State;

/// Il tetto di una richiesta a `wasi:random`: un guest che vuole un seme o una
/// chiave chiede decine di byte, e una lunghezza da gigabyte è un guasto da
/// fermare prima di allocarla, non da servire.
pub(super) const WASI_RANDOM_LIMIT: u64 = 64 * 1024;

/// `len` byte dal generatore crittografico del sistema, o una trap se la
/// richiesta supera [`WASI_RANDOM_LIMIT`], se la chiamata in corso ha già
/// speso il suo budget (`crate::limits::RANDOM_BUDGET`) o se il sistema non ne
/// dà.
pub(super) fn wasi_random_bytes(state: &mut State, len: u64) -> wasmtime::Result<Vec<u8>> {
    use ring::rand::SecureRandom;
    if len > WASI_RANDOM_LIMIT {
        return Err(wasmtime::Error::msg(format!(
            "get-random-bytes: {len} byte richiesti, il limite è {WASI_RANDOM_LIMIT}"
        )));
    }
    state.take_random(len).map_err(wasmtime::Error::new)?;
    let mut bytes = vec![0u8; len as usize];
    ring::rand::SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| wasmtime::Error::msg("il sistema non ha dato byte casuali"))?;
    Ok(bytes)
}

/// L'interfaccia di `wasi:random` 0.2 che `name` importa (`random` o
/// `insecure-seed`), a qualunque patch: la std di Rust ne cambia la versione
/// con la toolchain, e le forme delle due interfacce non cambiano nella 0.2.
pub(super) fn wasi_random_interface(name: &str) -> Option<&str> {
    let (interface, version) = name.strip_prefix("wasi:random/")?.split_once('@')?;
    let patch = version.strip_prefix("0.2.")?;
    let known = matches!(interface, "random" | "insecure-seed");
    (known && !patch.is_empty() && patch.bytes().all(|b| b.is_ascii_digit())).then_some(interface)
}

/// Scrive l'esito di una funzione servita a mano. La forma dell'import la
/// dichiara il componente, non WASI: se dichiara di non aspettarsi niente, non
/// c'è un posto dove scrivere, ed è un errore suo e non un panico dell'host.
fn answer(results: &mut [Val], value: Val) -> wasmtime::Result<()> {
    match results {
        [slot] => {
            *slot = value;
            Ok(())
        }
        _ => Err(wasmtime::Error::msg(
            "wasi:random: l'import dichiara un esito diverso da quello di WASI",
        )),
    }
}

/// Tappa con trap gli import non serviti dal contratto, senza aprire WASI sul
/// sistema operativo dell'host.
pub(super) fn cap_the_rest(
    linker: &mut Linker<State>,
    engine: &Engine,
    component: &WasmtimeComponent,
) -> wasmtime::Result<()> {
    let ty = component.component_type();
    for (name, item) in ty.imports(engine) {
        let random = wasi_random_interface(name);
        if random == Some("insecure-seed") {
            // Il seme delle `HashMap` della std di Rust dalla 1.95: lo si dà
            // dal generatore del sistema, che basta anche al caso «insicuro».
            let mut instance = linker.instance(name)?;
            instance.func_new("insecure-seed", |mut store, _, _, results| {
                let bytes = wasi_random_bytes(store.data_mut(), 16)?;
                let word = |at: usize| {
                    let mut word = [0u8; 8];
                    word.copy_from_slice(&bytes[at..at + 8]);
                    Val::U64(u64::from_le_bytes(word))
                };
                answer(results, Val::Tuple(vec![word(0), word(8)]))
            })?;
            continue;
        }
        if random == Some("random") {
            // Il caso **sicuro** che WASI promette, dal generatore del sistema:
            // un guest che ci fa un uuid o una chiave non deve ricevere sempre
            // gli stessi byte (I70). Nessun'altra porta di WASI si apre.
            let mut instance = linker.instance(name)?;
            instance.func_new("get-random-bytes", |mut store, _, params, results| {
                let Some(Val::U64(len)) = params.first() else {
                    return Err(wasmtime::Error::msg(
                        "get-random-bytes: argomento non valido",
                    ));
                };
                let bytes = wasi_random_bytes(store.data_mut(), *len)?;
                answer(results, Val::List(bytes.into_iter().map(Val::U8).collect()))
            })?;
            instance.func_new("get-random-u64", |mut store, _, _, results| {
                let bytes = wasi_random_bytes(store.data_mut(), 8)?;
                let mut word = [0u8; 8];
                word.copy_from_slice(&bytes);
                answer(results, Val::U64(u64::from_le_bytes(word)))
            })?;
            continue;
        }
        if FAMILIES_SERVED
            .iter()
            .any(|served| names_interface(name, served))
        {
            continue;
        }
        let ComponentItem::ComponentInstance(interface) = item.ty else {
            continue;
        };
        let mut functions = Vec::new();
        let mut resources = Vec::new();
        for (entry, item) in interface.exports(engine) {
            match item.ty {
                ComponentItem::ComponentFunc(_) => functions.push(entry.to_string()),
                ComponentItem::Resource(_) => resources.push(entry.to_string()),
                _ => {}
            }
        }
        let mut instance = linker.instance(name)?;
        for resource in resources {
            instance.resource(&resource, ResourceType::host::<()>(), |_, _| Ok(()))?;
        }
        for function in functions {
            let label = format!("{name}#{function}");
            instance.func_new(&function, move |_, _, _, _| {
                Err(wasmtime::Error::msg(format!(
                    "this host does not serve `{label}`"
                )))
            })?;
        }
    }
    Ok(())
}
