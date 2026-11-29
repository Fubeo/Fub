//! I nomi dei tipi di proprietà, detti a chi usa Fub: **una tavola sola**.
//!
//! Un tipo ha lo stesso nome in ogni posto che lo mostra: il dialogo
//! «Dichiara tipo proprietà», l'esito del comando, l'avviso di un tipo in
//! conflitto, il pannello Proprietà, il menu Tipo della testata e il menu della
//! colonna di una Base. I nomi italiani sono quelli del prototipo approvato
//! della cornice (`TYPES` nell'editor); «Data e ora» ed «Elenco», che il
//! prototipo non nomina, sono le parole che la testata usava già.
//!
//! La shell non legge una costante Rust: le stesse righe le riceve come file
//! generato (`apps/client/src/i18n/catalog-{it,en}-tipi.ts`, da
//! `tests/ts_property_kinds.rs`), e le mette nel suo catalogo con le chiavi
//! [`kind_key`]. Il nome si cambia qui e si rigenera, mai a mano di là.
//!
//! L'id che sta nei file (`select`, `date_time`) non cambia: è il formato del
//! registro dei tipi, e questa tavola ne dice soltanto il nome.

use fub_abi::model::PropertyType;
use fub_abi::text::StringCatalog;

/// I tipi nell'ordine dei menu del prototipo: Testo e Numero, poi le scelte,
/// la Casella, le date, le liste e i link, l'indirizzo in fondo. È l'ordine
/// del menu Tipo della testata (`MENU_TYPES` in `page/properties/kind.ts`).
pub const PROPERTY_KINDS: [PropertyType; 12] = [
    PropertyType::Text,
    PropertyType::Number,
    PropertyType::Select,
    PropertyType::Status,
    PropertyType::Checkbox,
    PropertyType::Date,
    PropertyType::DateTime,
    PropertyType::List,
    PropertyType::Tags,
    PropertyType::People,
    PropertyType::Relation,
    PropertyType::Url,
];

/// Le lingue in cui la tavola è scritta; le altre ripiegano sull'italiano,
/// come il resto del catalogo.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KindLanguage {
    It,
    En,
}

impl KindLanguage {
    /// Tutte, con il codice del loro catalogo.
    pub const ALL: [(KindLanguage, &'static str); 2] =
        [(KindLanguage::It, "it"), (KindLanguage::En, "en")];

    fn of(locale: &str) -> Option<KindLanguage> {
        Self::ALL
            .iter()
            .find(|(_, code)| *code == locale)
            .map(|(language, _)| *language)
    }
}

/// Il nome di un tipo. Il `match` senza `_` è la garanzia: un tipo nuovo non
/// compila finché non ha il suo nome in tutte e due le lingue.
pub fn kind_name(kind: PropertyType, language: KindLanguage) -> &'static str {
    use KindLanguage::{En, It};
    match (kind, language) {
        (PropertyType::Text, It) => "Testo",
        (PropertyType::Text, En) => "Text",
        (PropertyType::Number, It) => "Numero",
        (PropertyType::Number, En) => "Number",
        (PropertyType::Select, It) => "Selezione",
        (PropertyType::Select, En) => "Select",
        (PropertyType::Status, It) => "Stato",
        (PropertyType::Status, En) => "Status",
        (PropertyType::Checkbox, It) => "Casella",
        (PropertyType::Checkbox, En) => "Checkbox",
        (PropertyType::Date, It) => "Data",
        (PropertyType::Date, En) => "Date",
        (PropertyType::DateTime, It) => "Data e ora",
        (PropertyType::DateTime, En) => "Date and time",
        (PropertyType::List, It) => "Elenco",
        (PropertyType::List, En) => "List",
        (PropertyType::Tags, It) => "Etichette",
        (PropertyType::Tags, En) => "Tags",
        (PropertyType::People, It) => "Persone",
        (PropertyType::People, En) => "People",
        (PropertyType::Relation, It) => "Relazione",
        (PropertyType::Relation, En) => "Relation",
        (PropertyType::Url, It) => "URL",
        (PropertyType::Url, En) => "URL",
    }
}

/// L'id del registro di un tipo (`number`, `date_time`): la forma di serde,
/// quella scritta nei file.
pub fn kind_id(kind: PropertyType) -> String {
    serde_json::to_value(kind)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}

/// La chiave del catalogo col nome di un tipo: `property.kind.date_time`. La
/// stessa chiave sta nel catalogo della shell.
pub fn kind_key(kind: PropertyType) -> String {
    format!("property.kind.{}", kind_id(kind))
}

/// Mette nei cataloghi di italiano e inglese il nome di ogni tipo, e una voce
/// per ogni modello che nomina un tipo (`{kind}` dentro `templates`, sotto la
/// chiave `<prefisso>.<id>`): l'argomento di un messaggio è un testo fermo,
/// non una chiave, quindi una frase che dice un tipo ne ha una per tipo.
pub fn speak_kinds(catalogs: &mut [StringCatalog], templates: &[(&str, &str, &str)]) {
    for catalog in catalogs.iter_mut() {
        let Some(language) = KindLanguage::of(&catalog.locale) else {
            continue;
        };
        for kind in PROPERTY_KINDS {
            let name = kind_name(kind, language);
            catalog.entries.insert(kind_key(kind), name.to_string());
            for (prefix, it, en) in templates {
                let template = match language {
                    KindLanguage::It => it,
                    KindLanguage::En => en,
                };
                catalog.entries.insert(
                    format!("{prefix}.{}", kind_id(kind)),
                    template.replace("{kind}", name),
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_kind_is_listed_once() {
        let all = [
            PropertyType::Text,
            PropertyType::List,
            PropertyType::Number,
            PropertyType::Checkbox,
            PropertyType::Date,
            PropertyType::DateTime,
            PropertyType::Tags,
            PropertyType::Select,
            PropertyType::Status,
            PropertyType::Url,
            PropertyType::Relation,
            PropertyType::People,
        ];
        for kind in all {
            assert_eq!(
                PROPERTY_KINDS.iter().filter(|k| **k == kind).count(),
                1,
                "{kind:?}"
            );
        }
    }

    #[test]
    fn a_name_is_never_the_id_written_in_the_file() {
        for kind in PROPERTY_KINDS {
            let id = kind_id(kind);
            for (language, _) in KindLanguage::ALL {
                let name = kind_name(kind, language);
                assert_ne!(name, id, "{kind:?}");
                assert!(!name.contains('_'), "{name}");
            }
        }
    }
}
