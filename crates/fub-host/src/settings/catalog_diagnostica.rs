//! I testi del gruppo Diagnostica delle impostazioni (il log, la sonda delle
//! prestazioni, i guasti della pagina), in ogni lingua: fuori da `catalog.rs`,
//! che è al suo tetto di righe.

use super::*;

/// Le righe italiane della Diagnostica, coi nomi dei livelli del log.
pub(super) fn diagnostica_it(it: StringCatalog) -> StringCatalog {
    let mut it = it
        .with("host.wasm.too_many_instances", "Ci sono già {max} componenti attivi insieme, il massimo. Spegni un componente o chiudi un vault e riprova.")
        .with("host.wasm.install.not_a_component", "Il file non è un componente di Fub, o è rovinato ({detail}).")
        .with("host.wasm.install.unserved", "Il componente usa parti che questa versione di Fub non ha: {names}.")
        .with("host.wasm.install.abi", "Il componente è fatto per un'altra versione di Fub: chiede il contratto {version}, e qui c'è il {here}.")
        .with("host.wasm.install.already_there", "«{id}» c'è già, alla versione {installed}. Per mettere la {candidate}, prima togli quella installata.")
        .with("host.wasm.install.changed", "I componenti installati sono cambiati nel frattempo. Riprova.")
        .with("host.wasm.install.missing", "Il componente non è più installato.")
        .with("host.wasm.install.damaged", "Il file installato del componente è cambiato o rovinato. Toglilo e installalo di nuovo.")
        .with(C_GROUP_DIAGNOSTICS, "Diagnostica")
        .with(C_LOG_LEVEL, "Livello del log")
        .with(
            C_LOG_LEVEL_DESC,
            "Quanto dettaglio va nel file di log. Il predefinito tiene ciò che \
             serve a capire cosa è successo dopo, senza rumore; alzatelo solo \
             per cercare un difetto.",
        )
        .with(C_LOG_VERBOSE, "Componenti verbosi")
        .with(
            C_LOG_VERBOSE_DESC,
            "Gli id dei componenti di cui vedere tutto, fino al debug, qualunque \
             sia il livello. È il modo di seguire un solo componente senza \
             alzare il rumore di tutti gli altri.",
        )
        .with(C_PERF_PROBE, "Sonda delle prestazioni")
        .with(
            C_PERF_PROBE_DESC,
            "Misura quanto passa da un tasto, un clic o un tratto di penna al \
             fotogramma che lo mostra, e conta i fotogrammi lunghi. I numeri \
             restano su questo computer: servono ai banchi di misura.",
        )
        .with(C_LOG_CLIENT_ERRORS, "Guasti della pagina nel log")
        .with(
            C_LOG_CLIENT_ERRORS_DESC,
            "Scrive nel file di log di questo computer gli errori \
             dell'interfaccia che nessuno ha gestito, per capire dopo che cosa \
             è andato storto. Le righe restano sul disco: Fub non le manda da \
             nessuna parte.",
        );
    for level in fub_kernel::log::Level::ALL {
        it = it.with(
            format!("{C_LOG_LEVEL}{}", level.as_str()),
            level_label_it(level),
        );
    }
    it
}

/// Come [`diagnostica_it`], in inglese.
pub(super) fn diagnostica_en(en: StringCatalog) -> StringCatalog {
    let mut en = en
        .with("host.wasm.too_many_instances", "{max} components are already active at once, the maximum. Turn off a component or close a vault and try again.")
        .with("host.wasm.install.not_a_component", "The file is not a Fub component, or it is damaged ({detail}).")
        .with("host.wasm.install.unserved", "The component uses parts that this version of Fub does not have: {names}.")
        .with("host.wasm.install.abi", "The component is made for another version of Fub: it asks for contract {version}, and this is {here}.")
        .with("host.wasm.install.already_there", "“{id}” is already installed, at version {installed}. To install {candidate}, remove the installed one first.")
        .with("host.wasm.install.changed", "The installed components changed in the meantime. Try again.")
        .with("host.wasm.install.missing", "The component is no longer installed.")
        .with("host.wasm.install.damaged", "The component's installed file was changed or damaged. Remove it and install it again.")
        .with(C_GROUP_DIAGNOSTICS, "Diagnostics")
        .with(C_LOG_LEVEL, "Log level")
        .with(
            C_LOG_LEVEL_DESC,
            "How much detail goes into the log file. The default keeps what you \
             need to understand what happened later, without noise; raise it only \
             to chase a defect.",
        )
        .with(C_LOG_VERBOSE, "Verbose components")
        .with(
            C_LOG_VERBOSE_DESC,
            "The ids of the components to see in full, down to debug, whatever the \
             global level. It is how you follow a single component without raising \
             the noise of all the others.",
        )
        .with(C_PERF_PROBE, "Performance probe")
        .with(
            C_PERF_PROBE_DESC,
            "Measures the time from a key, a click or a pen stroke to the frame \
             that shows it, and counts the long frames. The numbers stay on this \
             computer: they feed the measurement benches.",
        )
        .with(C_LOG_CLIENT_ERRORS, "Page faults in the log")
        .with(
            C_LOG_CLIENT_ERRORS_DESC,
            "Writes to this computer's log file the interface errors that \
             nothing handled, to understand later what went wrong. The lines \
             stay on disk: Fub does not send them anywhere.",
        );
    for level in fub_kernel::log::Level::ALL {
        en = en.with(
            format!("{C_LOG_LEVEL}{}", level.as_str()),
            level_label_en(level),
        );
    }
    en
}

/// L'etichetta italiana di un gradino del log. È prosa e non il nome tecnico:
/// «info» dice poco a chi non sviluppa, «Info, avvisi ed errori» dice cosa
/// finisce nel file.
pub(super) fn level_label_it(level: fub_kernel::log::Level) -> &'static str {
    match level {
        fub_kernel::log::Level::Off => "Spento",
        fub_kernel::log::Level::Error => "Solo gli errori",
        fub_kernel::log::Level::Warn => "Errori e avvisi",
        fub_kernel::log::Level::Info => "Info, avvisi ed errori",
        fub_kernel::log::Level::Debug => "Debug",
        fub_kernel::log::Level::Trace => "Tutto (trace)",
    }
}

/// Come [`level_label_it`], in inglese.
pub(super) fn level_label_en(level: fub_kernel::log::Level) -> &'static str {
    match level {
        fub_kernel::log::Level::Off => "Off",
        fub_kernel::log::Level::Error => "Errors only",
        fub_kernel::log::Level::Warn => "Errors and warnings",
        fub_kernel::log::Level::Info => "Info, warnings and errors",
        fub_kernel::log::Level::Debug => "Debug",
        fub_kernel::log::Level::Trace => "Everything (trace)",
    }
}
