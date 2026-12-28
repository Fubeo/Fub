//! Le prove di `component.rs`.

use super::{
    enter_instance, is_supported_format_export, resolve_format_indices, select_supported_export,
    unsupported_versioned_export, wasi_random_bytes, wasi_random_interface, FORMAT_EXPORT,
    FORMAT_INTERFACE, WASI_RANDOM_LIMIT,
};
use crate::borrow::State;
use crate::limits::RANDOM_BUDGET;
use std::sync::Mutex;

/// Una famiglia che comincia come una servita non è servita: prima il
/// confronto era sul prefisso, e il componente si montava per cadere alla
/// prima chiamata.
#[test]
fn a_family_whose_name_only_starts_like_a_served_one_is_refused() {
    let served = super::FAMILIES_SERVED[0];
    let load = |import: &str| {
        // Un componente col solo import: un'istanza vuota (sezione dei tipi)
        // e il suo nome (sezione degli import).
        let mut bytes = b"\0asm\x0d\0\x01\0\x07\x03\x01\x42\0\x0a".to_vec();
        let name = u8::try_from(import.len()).expect("nome corto");
        bytes.extend([name + 5, 1, 0, name]);
        bytes.extend(import.as_bytes());
        bytes.extend([5, 0]);
        super::Component::from_bytes(&bytes).map(|_| ())
    };
    let lookalike = format!("{served}-nuova@0.2.0");
    match load(&lookalike) {
        Err(super::LoadError::UnservedFamilies(names)) => assert_eq!(names, lookalike),
        other => panic!("attesa una famiglia non servita: {other:?}"),
    }
    let import = format!("{served}@0.2.0");
    assert!(
        !matches!(
            load(&import),
            Err(super::LoadError::UnservedFamilies(_) | super::LoadError::Compilation(_))
        ),
        "{import} è servita"
    );
}

/// La scadenza e la memoria finita si dicono anche dove l'errore è una
/// stringa: lettura, resa e scrittura di un formato, e montaggio.
#[test]
fn the_cause_of_a_crash_is_named_in_plain_words() {
    let timeout = super::crash_text(&wasmtime::Trap::Interrupt.into());
    assert!(timeout.contains("entro il tempo concesso"), "{timeout}");
    let memory = super::crash_text(
        &crate::limits::MemoryBudgetExceeded {
            asked: 1,
            used: 2,
            ceiling: 3,
        }
        .into(),
    );
    assert!(memory.contains("memoria dei componenti"), "{memory}");
    let other = super::crash_text(&wasmtime::Trap::UnreachableCodeReached.into());
    assert!(other.starts_with("il componente è caduto: "), "{other}");
}

/// `wasi:random` dà la lunghezza chiesta e byte che cambiano: prima dava
/// sempre gli stessi otto, a qualunque lunghezza (I70).
#[test]
fn wasi_random_serves_the_requested_length_and_never_repeats() {
    let mut state = State::empty();
    assert_eq!(wasi_random_bytes(&mut state, 0).unwrap().len(), 0);
    let first = wasi_random_bytes(&mut state, 32).unwrap();
    let second = wasi_random_bytes(&mut state, 32).unwrap();
    assert_eq!(first.len(), 32);
    assert_ne!(first, second, "two draws of 32 bytes do not coincide");
    assert_eq!(
        wasi_random_bytes(&mut state, WASI_RANDOM_LIMIT)
            .unwrap()
            .len(),
        64 * 1024
    );
    assert!(wasi_random_bytes(&mut state, WASI_RANDOM_LIMIT + 1).is_err());
}

/// Le richieste di una chiamata si sommano: un guest che chiede 64 KiB alla
/// volta in un ciclo si ferma al budget, con una trap, e il budget torna
/// pieno alla chiamata dopo (M8 dell'audit).
#[test]
fn wasi_random_has_a_cumulative_budget_per_call() {
    let engine = crate::limits::engine();
    let mut store = wasmtime::Store::new(&engine, State::empty());
    crate::limits::arm(&mut store);
    let rounds = RANDOM_BUDGET / WASI_RANDOM_LIMIT;
    assert!(rounds >= 2, "the budget holds more than one request");
    for _ in 0..rounds {
        wasi_random_bytes(store.data_mut(), WASI_RANDOM_LIMIT).unwrap();
    }
    let spent = wasi_random_bytes(store.data_mut(), 1).unwrap_err();
    assert!(
        spent.to_string().contains("ne restano 0"),
        "the trap says the budget is spent: {spent}"
    );
    // Anche i semi piccoli contano.
    assert!(wasi_random_bytes(store.data_mut(), 8).is_err());

    crate::limits::renew(&mut store);
    assert_eq!(
        wasi_random_bytes(store.data_mut(), 16).unwrap().len(),
        16,
        "a new call starts with a full budget"
    );
}

/// Il budget non si supera arrivandoci a pezzi disuguali: la richiesta che
/// non entra intera è rifiutata senza consumare, quella esatta passa.
#[test]
fn wasi_random_budget_edges() {
    let mut state = State::empty();
    let partial = RANDOM_BUDGET - 10;
    let mut asked = 0;
    while asked + WASI_RANDOM_LIMIT <= partial {
        wasi_random_bytes(&mut state, WASI_RANDOM_LIMIT).unwrap();
        asked += WASI_RANDOM_LIMIT;
    }
    wasi_random_bytes(&mut state, partial - asked).unwrap();
    assert!(wasi_random_bytes(&mut state, 11).is_err());
    assert_eq!(wasi_random_bytes(&mut state, 10).unwrap().len(), 10);
    assert!(wasi_random_bytes(&mut state, 1).is_err());
}

/// `random` e `insecure-seed` si servono a ogni patch della 0.2: la std
/// della 1.89 importa `random@0.2.3`, quella della 1.95
/// `insecure-seed@0.2.4` e `@0.2.6`.
#[test]
fn wasi_random_is_served_at_every_patch_of_0_2() {
    assert_eq!(
        wasi_random_interface("wasi:random/random@0.2.3"),
        Some("random")
    );
    assert_eq!(
        wasi_random_interface("wasi:random/random@0.2.6"),
        Some("random")
    );
    assert_eq!(
        wasi_random_interface("wasi:random/insecure-seed@0.2.4"),
        Some("insecure-seed")
    );
    assert_eq!(wasi_random_interface("wasi:random/insecure@0.2.6"), None);
    assert_eq!(wasi_random_interface("wasi:random/random@0.3.0"), None);
    assert_eq!(wasi_random_interface("wasi:random/random@0.2."), None);
    assert_eq!(wasi_random_interface("wasi:random/random@0.2.x"), None);
    assert_eq!(wasi_random_interface("wasi:cli/environment@0.2.6"), None);
}
#[test]
fn instance_guard_rejects_reentry_and_cleans_up_nested_instances() {
    let first = Mutex::new(());
    let second = Mutex::new(());
    let first_id = &first as *const Mutex<()> as *const ();
    let second_id = &second as *const Mutex<()> as *const ();

    let first_guard = enter_instance(first_id).expect("first entry should succeed");
    assert!(enter_instance(first_id).is_err());
    let second_guard = enter_instance(second_id).expect("nested distinct entry should succeed");
    drop(second_guard);
    assert!(enter_instance(first_id).is_err());
    drop(first_guard);
    assert!(enter_instance(first_id).is_ok());
}
#[test]
fn format_export_accepts_only_canonical_compatible_versions() {
    assert!(is_supported_format_export(FORMAT_EXPORT));
    assert!(is_supported_format_export("fub:abi/format"));
    assert!(is_supported_format_export("fub:abi/format@0.1.0"));
    assert!(is_supported_format_export("fub:abi/format@0.1.2"));
    assert!(is_supported_format_export("fub:abi/format@0.2.0"));
    assert!(!is_supported_format_export("fub:abi/format@1.1.1"));
    assert!(!is_supported_format_export("fub:abi/format@9.9.9"));
    assert!(!is_supported_format_export("fub:abi/format@"));
    assert!(!is_supported_format_export("fub:abi/format@0.1"));
    assert!(!is_supported_format_export("fub:abi/format@0.1.x"));
    assert!(!is_supported_format_export("fub:abi/format@0.1.1.extra"));
    assert!(!is_supported_format_export("fub:abi/formatting@0.1.1"));
    assert!(!is_supported_format_export("fub:abi/format-extra@0.1.1"));
    assert!(unsupported_versioned_export(
        "fub:abi/format@9.9.9",
        FORMAT_INTERFACE
    ));
    assert!(!unsupported_versioned_export(
        "fub:abi/format@0.1.2",
        FORMAT_INTERFACE
    ));
    assert!(!is_supported_format_export("foreign:fub/abi/format@0.1.1"));
}

#[test]
fn export_fallback_is_deterministic_and_prefers_canonical() {
    let names = [
        "fub:abi/format@0.1.0",
        "fub:abi/format@0.1.2",
        "fub:abi/format@9.9.9",
        "fub:abi/format@0.2.0",
    ];
    assert_eq!(
        select_supported_export(names, FORMAT_INTERFACE, FORMAT_EXPORT),
        Some("fub:abi/format@0.2.0")
    );
    assert_eq!(
        select_supported_export(
            ["fub:abi/format@0.1.0", "fub:abi/format@0.1.1"],
            FORMAT_INTERFACE,
            FORMAT_EXPORT
        ),
        Some("fub:abi/format@0.1.1")
    );
    assert_eq!(
        select_supported_export(
            ["fub:abi/format@9.9.9", "fub:abi/format@0.3.0"],
            FORMAT_INTERFACE,
            FORMAT_EXPORT
        ),
        None
    );
}

#[test]
fn malformed_format_indices_fail_only_when_identity_is_present() {
    assert!(resolve_format_indices(true, || -> Result<(), &str> { Err("malformed") }).is_err());
    assert_eq!(
        resolve_format_indices(false, || -> Result<(), &str> { Err("not exported") }).unwrap(),
        None
    );
}
