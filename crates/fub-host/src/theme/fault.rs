//! Perché la forma di un tema non va, come frase del catalogo del core: chi
//! scrive o installa un tema la legge nella lingua dell'app.

use super::bundle::ThemeError;
use fub_abi::text::{Arg, Message, Strings, Text};

/// Un difetto del tema: la chiave `host.theme.fault.<nome>` coi suoi
/// argomenti, e per il log il particolare tecnico quando la frase non lo porta.
///
/// Il `Display` è la frase inglese, per il log: a chi guarda arriva
/// [`ThemeFault::into_text`], risolto dall'host nella sua lingua.
#[derive(Clone, Debug, PartialEq)]
pub struct ThemeFault {
    message: Message,
    log: Option<String>,
}

impl ThemeFault {
    /// La frase da risolvere nella lingua di chi guarda.
    pub fn into_text(self) -> Text {
        Text::Message(self.message)
    }
}

impl std::fmt::Display for ThemeFault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let catalogs = crate::settings::core_catalog_assembled();
        let english = fub_abi::Locale {
            language: "en".into(),
            ..Default::default()
        };
        let text = Text::Message(self.message.clone());
        f.write_str(&Strings::new(&catalogs, "en", &english).render(&text))?;
        match &self.log {
            Some(log) => write!(f, " ({log})"),
            None => Ok(()),
        }
    }
}

/// Il rifiuto `host.theme.fault.<name>`, coi suoi argomenti.
pub(super) fn fault(name: &str, args: &[(&str, &dyn std::fmt::Display)]) -> ThemeError {
    ThemeError::Malformed(ThemeFault {
        message: Message {
            key: format!("host.theme.fault.{name}"),
            args: args
                .iter()
                .map(|(name, value)| Arg::text(*name, value.to_string()))
                .collect(),
        },
        log: None,
    })
}

/// Come [`fault`] senza argomenti, col particolare tecnico per il solo log.
pub(super) fn fault_logged(name: &str, log: impl Into<String>) -> ThemeError {
    match fault(name, &[]) {
        ThemeError::Malformed(fault) => ThemeError::Malformed(ThemeFault {
            log: Some(log.into()),
            ..fault
        }),
        other => other,
    }
}

/// Un limite in byte come lo legge una persona: «2 MiB», «256 KiB».
pub(super) fn readable_size(bytes: u64) -> String {
    const KIB: u64 = 1024;
    match bytes {
        b if b >= KIB * KIB && b % (KIB * KIB) == 0 => format!("{} MiB", b / (KIB * KIB)),
        b if b >= KIB && b % KIB == 0 => format!("{} KiB", b / KIB),
        b => format!("{b} B"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    /// Ogni difetto che il codice nomina è nel catalogo, e ogni difetto del
    /// catalogo lo nomina qualcuno.
    #[test]
    fn every_fault_has_its_phrase() {
        let sources = [
            include_str!("../theme.rs"),
            include_str!("assets.rs"),
            include_str!("author.rs"),
            include_str!("bundle.rs"),
            include_str!("discover.rs"),
            include_str!("files.rs"),
            include_str!("install.rs"),
            include_str!("pointer.rs"),
        ];
        let mut named = BTreeSet::new();
        for source in sources {
            for call in ["fault(", "fault_logged("] {
                for rest in source.split(call).skip(1) {
                    if let Some(name) = rest.trim_start().strip_prefix('"') {
                        named.insert(name.split('"').next().unwrap().to_owned());
                    }
                }
            }
        }
        let catalogs = crate::settings::core_catalog_assembled();
        for language in ["it", "en"] {
            let phrases: BTreeSet<String> = catalogs
                .iter()
                .filter(|catalog| catalog.locale == language)
                .flat_map(|catalog| catalog.entries.keys())
                .filter_map(|key| key.strip_prefix("host.theme.fault."))
                .map(str::to_owned)
                .collect();
            assert_eq!(named, phrases, "{language}");
        }
    }

    #[test]
    fn a_limit_reads_in_round_units() {
        assert_eq!(readable_size(2 * 1024 * 1024), "2 MiB");
        assert_eq!(readable_size(256 * 1024), "256 KiB");
        assert_eq!(readable_size(1500), "1500 B");
    }
}
