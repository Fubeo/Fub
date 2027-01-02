//! Pannello delle proprietà della nota, vista globale e comandi.
//!
//! Le proprietà restano nel frontmatter sorgente. Il registro del vault ne
//! interpreta i valori; gli edit sulle chiavi esistenti sono lessicali e
//! preservano tutte le parti non toccate del YAML e del corpo.

use crate::frontmatter::{
    bounds, closing, entries, read, reread, written_key, written_value, Entry, Map,
};
use fub_abi::command::{
    Args, Choice, CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope,
    CommandSpec, Failure, InvokeMode, ParamKind, ParamSpec, Partial, PlannedEdit, Undo, UndoStep,
};
use fub_abi::edit::{EditRequest, TextEdit};
use fub_abi::error::PluginError;
use fub_abi::event::{EventKind, EventMask};
use fub_abi::model::{
    DateFormats, DateOrder, DocId, DocumentModel, LinkTarget, OptionMatch, PropertyColor,
    PropertyOption, PropertyScalar, PropertyType, PropertyTypes, PropertyValue, RelationTarget,
    Span, StatusGroup,
};
use fub_abi::query::{QueryExpr, QueryPredicate};
use fub_abi::session::{ContextKind, ContextMask};
use fub_abi::settings::SettingValue;
use fub_abi::text::{Arg, StringCatalog, Text};
use fub_abi::traits::{
    CommandProvider, Excerpts, HostApi, IndexQuery, IndexResult, PropertyFilter, PropertySelect,
    PropertyTest, ReadApi, ViewInstance, ViewInterests, ViewProvider, ViewSpec, ViewSurface,
};
use fub_abi::ui::{
    ActionRef, Intent, UiAction, UiKind, UiNode, UiOption, ViewUpdate, DATE_TIME_NS,
};

mod catalog;
mod commands;
mod relation;
mod type_page;
mod types;
mod view;

pub use catalog::catalog;
pub use commands::PropertiesCommands;
pub use relation::{linked_from, LinkedFrom};
pub use type_page::NOTE_TYPE_PAGE_VIEW;
pub use view::PropertiesView;
use view::{date_formats, frontmatter_span, property_types, show_date, show_link, show_list};

/// Id del componente (spazio dati/registrazione).
pub const PROPERTIES_ID: &str = "fub.properties";
/// Id della vista locale della nota.
pub const PROPERTIES_VIEW: &str = "properties";
/// Id della vista globale del vault.
pub const GLOBAL_PROPERTIES_VIEW: &str = "properties.global";
/// Id del contatore nella banda di stato: quante proprietà ha la nota attiva.
pub const PROPERTIES_STATUS_VIEW: &str = "properties.status";
/// Imposta (o aggiunge) una chiave del frontmatter.
pub const NOTES_PROPERTY_SET: &str = "note.property.set";
/// Toglie una chiave del frontmatter.
pub const NOTES_PROPERTY_REMOVE: &str = "note.property.remove";
/// Dichiara il tipo di una proprietà per questo vault.
pub const PROPERTY_TYPE_SET: &str = "property.type.set";
/// Rinomina una chiave frontmatter in tutte le note che la portano.
pub const PROPERTY_KEY_RENAME: &str = "property.key.rename";
/// Toglie una chiave frontmatter da tutte le note che la portano.
pub const PROPERTY_KEY_DELETE: &str = "property.key.delete";
/// Aggiunge un alias alla nota, nella lista `aliases` del frontmatter.
pub const NOTES_ALIAS_ADD: &str = "note.alias.add";
/// Toglie tutto il frontmatter della nota.
pub const NOTES_PROPERTIES_CLEAR: &str = "note.properties.clear";
/// Converte le chiavi vecchie di Obsidian (`tag`, `alias`, `cssclass`) nelle
/// plurali, su tutto il vault.
pub const PROPERTY_KEYS_MIGRATE: &str = "property.keys.migrate";
/// Aggiunge, rinomina o colora un'opzione di una proprietà Selezione o Stato
/// nel registro dei tipi del vault.
pub const PROPERTY_OPTION_SET: &str = "property.option.set";
/// Cambia il tipo della nota (E5): `tipo` diventa il link al tipo, e le
/// proprietà del tipo che mancano si aggiungono; non si toglie niente.
pub const NOTES_TYPE_SET: &str = "note.type.set";
/// I tipi di nota del vault coi conteggi (E5), per il cassetto e per «Nuova
/// nota»: un comando di sola lettura il cui esito porta i dati
/// (`CommandEffect::Custom`, spazio [`NOTE_TYPES_NS`]).
pub const NOTES_TYPE_LIST: &str = "note.type.list";
/// Il tipo che un valore di `tipo` nomina, com'è adesso (E5): icona, proprietà
/// in evidenza, o che cosa non va. Sola lettura, come [`NOTES_TYPE_LIST`].
pub const NOTES_TYPE_GET: &str = "note.type.get";
/// Lo spazio dell'esito di [`NOTES_TYPE_LIST`] e [`NOTES_TYPE_GET`].
pub const NOTE_TYPES_NS: &str = "fub.note_types";
/// Rimette il registro dei tipi com'era, se nessuno l'ha cambiato nel
/// frattempo: è l'annullo di [`PROPERTY_OPTION_SET`] e di
/// [`PROPERTY_TARGET_SET`].
pub const PROPERTY_TYPES_RESTORE: &str = "property.types.restore";
/// Dice, o toglie, il bersaglio di una Relazione nel registro dei tipi: un
/// tipo (`[[Tipi/Libro]]`) o una cartella.
pub const PROPERTY_TARGET_SET: &str = "property.target.set";
const TARGET: &str = "target";
const P_TARGET_SET: &str = "p_target_set";
const P_TARGET_CLEAR: &str = "p_target_clear";
const P_TARGET_SAME: &str = "p_target_same";
const U_TARGET: &str = "u_target";
const E_NOT_RELATION: &str = "e_not_relation";
const E_TARGET: &str = "e_target";
const E_LINKED_FROM: &str = "e_linked_from";

/// Chiavi del core: il formato di data e il registro dei tipi del vault.
const DATE_FORMAT_KEY: &str = "properties.date-format";
const TYPES_KEY: &str = "properties.types";

const SET: &str = "set";
const REMOVE: &str = "remove";
const ADD: &str = "add";
const KEY: &str = "key";
const VALUE: &str = "value";
const DOC: &str = "doc";
const NEW_KEY: &str = "new_key";
const NEW_VALUE: &str = "new_value";
const OLD_KEY: &str = "old_key";
const FILTER: &str = "filter";
const FILTER_FIELD: &str = "property_filter";
const FILTER_STATE: &str = "property.filter";
const OPEN: &str = "open";

const VIEW_TITLE: &str = "view_title";
const EMPTY_NO_NOTES: &str = "empty_no_note";
const EMPTY_NO_PROPS: &str = "empty_no_props";
/// Il file aperto non lo rivendica nessun formato (un PDF, un'immagine): non
/// ha un frontmatter, quindi non ha proprietà da mostrare né da aggiungere.
const EMPTY_NO_FORMAT: &str = "empty_no_format";
const ADD_KEY_LABEL: &str = "add_key_label";
const ADD_VALUE_LABEL: &str = "add_value_label";
const ADD_SUBMIT: &str = "add_submit";
/// La sezione, chiusa, che tiene il modulo per una proprietà nuova.
const ADD_SECTION: &str = "add_section";
const REMOVE_LABEL: &str = "remove_label";
const E_EMPTY_KEY: &str = "e_empty_key";
/// Una proprietà rinominata con il suo stesso nome.
const E_SAME_KEY: &str = "e_same_key";
/// Il nome nuovo di una proprietà ha già, nel vault, un tipo diverso.
const E_KEY_OTHER_TYPE: &str = "e_key_other_type";
/// Il nome nuovo di una proprietà è già di un'altra, nella stessa nota.
const E_KEY_TAKEN: &str = "e_key_taken";
/// Un testo al posto di una proprietà che è un oggetto YAML.
const E_OBJECT: &str = "e_object";
const AND_NO_NOTES: &str = "e_no_note";
const E_YAML: &str = "e_yaml";
/// La scrittura cambierebbe anche altre proprietà: non si fa.
const E_UNSAFE: &str = "e_unsafe";
const P_SET: &str = "p_set";
const P_REMOVE: &str = "p_remove";
const P_REMOVE_MISSING: &str = "p_remove_missing";
const U_SET: &str = "u_set";
const U_REMOVE: &str = "u_remove";
const SOURCE_ONLY: &str = "source_only";
const GLOBAL_TITLE: &str = "global_title";
const STATUS_TITLE: &str = "status_title";
const STATUS_COUNT: &str = "status_count";
const GLOBAL_EMPTY: &str = "global_empty";
const GLOBAL_FILTER: &str = "global_filter";
const GLOBAL_COUNT: &str = "global_count";
const GLOBAL_VALUE_COUNT: &str = "global_value_count";
const GLOBAL_DOCS: &str = "global_docs";
const P_TYPE: &str = "p_type";
const P_RENAME: &str = "p_rename";
const U_RENAME: &str = "u_rename";
const P_DELETE: &str = "p_delete";
const U_DELETE: &str = "u_delete";
const P_MIGRATE: &str = "p_migrate";
const P_NO_NOTE: &str = "p_no_note";
const P_NOTHING_OLD: &str = "p_nothing_old";
const U_MIGRATE: &str = "u_migrate";
const OPTION: &str = "option";
const NAME: &str = "name";
const COLOR: &str = "color";
const GROUP: &str = "group";
const EXPECTED: &str = "expected";
const P_OPTION_ADD: &str = "p_option_add";
const P_OPTION_SET: &str = "p_option_set";
const P_OPTION_SAME: &str = "p_option_same";
const U_OPTION: &str = "u_option";
const P_TYPES_RESTORE: &str = "p_types_restore";
const U_TYPES_RESTORE: &str = "u_types_restore";
const E_NOT_CHOICE: &str = "e_not_choice";
const E_OPTION_EMPTY: &str = "e_option_empty";
const E_OPTION_TAKEN: &str = "e_option_taken";
const E_OPTION_MISSING: &str = "e_option_missing";
const E_COLOR: &str = "e_color";
const E_GROUP: &str = "e_group";
const E_GROUP_NOT_STATUS: &str = "e_group_not_status";
const E_TYPES_CHANGED: &str = "e_types_changed";
const E_TYPES_UNREADABLE: &str = "e_types_unreadable";
const E_TYPES_SERIALIZE: &str = "e_types_serialize";
const E_TYPE_UNKNOWN: &str = "e_type_unknown";
/// Il valore scritto non è del tipo che la proprietà ha nel registro.
const E_VALUE_OTHER_TYPE: &str = "e_value_other_type";
/// Il «Valore precedente» di un comando non è nessuna delle forme che ha.
const E_EXPECTED_UNREADABLE: &str = "e_expected_unreadable";

/// Le chiavi singolari che Obsidian ha sostituito con le plurali (1.4).
const LEGACY_KEYS: [(&str, &str); 3] = [
    ("tag", "tags"),
    ("alias", "aliases"),
    ("cssclass", "cssclasses"),
];
const ALIAS: &str = "alias";
const ALIASES: &str = "aliases";
const P_ALIAS: &str = "p_alias";
const P_ALIAS_PRESENT: &str = "p_alias_present";
const U_ALIAS: &str = "u_alias";
const P_CLEAR: &str = "p_clear";
const P_CLEAR_NONE: &str = "p_clear_none";
const U_CLEAR: &str = "u_clear";
const FAILED: &str = "failed";
/// La nota del giorno di una proprietà data: il percorso inverso di
/// `note.daily`, che la data la scrive nella giornaliera. Il comando si chiama
/// per id, come ogni comando di un'altra feature: con i modelli spenti non c'è,
/// e il pannello lo dice.
const DAILY: &str = "daily";
const DAILY_COMMAND: &str = "note.daily";
const DAILY_LABEL: &str = "daily_label";
const E_DAILY: &str = "e_daily";
const E_DAILY_OFF: &str = "e_daily_off";
/// Le altre note dello stesso giorno: il verso che manca a `note.daily`, da una
/// giornaliera (che ha la sua `date`) o da qualunque nota con una data. Il
/// giorno aperto vive nello stato della view, e la lista si ricalcola a ogni
/// resa: è la stessa lettura dell'indice che fa la vista globale.
const SAME_DAY: &str = "same_day";
const SAME_DAY_STATE: &str = "property.same_day";
const SAME_DAY_LABEL: &str = "same_day_label";
const SAME_DAY_TITLE: &str = "same_day_title";
const SAME_DAY_NONE: &str = "same_day_none";
const SAME_DAY_MORE: &str = "same_day_more";
const SAME_DAY_MORE_ONE: &str = "same_day_more.one";
/// Quante note dello stesso giorno si mostrano; le altre si contano.
const SAME_DAY_ROWS: usize = 50;
/// Una nota con la chiave al singolare e al plurale insieme: la conversione
/// non sceglie per l'utente.
const E_BOTH_FORMS: &str = "e_both_forms";
/// Il tipo della nota (E5).
const E_NOTE_CHANGED: &str = "e_note_changed";
/// La proprietà non ha più il valore che chi chiama ha letto.
const E_PROPERTY_CHANGED: &str = "e_property_changed";
const P_NOTE_TYPE: &str = "p_note_type";
const P_TYPE_SAME: &str = "p_type_same";
const U_NOTE_TYPE: &str = "u_note_type";
const A_COUNT: &str = "count";

fn global_action(action: UiAction, host: &mut dyn HostApi) -> Result<ViewUpdate, PluginError> {
    match action.action.0.as_str() {
        FILTER => {
            let value = action.text_field(FILTER_FIELD).unwrap_or_default();
            host.set_view_state(
                FILTER_STATE,
                (!value.is_empty()).then(|| serde_json::json!(value)),
            )?;
            Ok(ViewUpdate::Replace {
                root: global_tree(host)?,
            })
        }
        OPEN => {
            let Some(doc) = action.payload.get(DOC).and_then(|v| v.as_str()) else {
                return Ok(ViewUpdate::None);
            };
            Ok(ViewUpdate::Navigate {
                doc_id: doc.to_string(),
            })
        }
        _ => Ok(ViewUpdate::None),
    }
}

fn property_display(value: &PropertyValue) -> String {
    match value {
        PropertyValue::Text(text) => text.clone(),
        PropertyValue::Number(number) => number.to_string(),
        PropertyValue::Bool(value) => value.to_string(),
        PropertyValue::Date(date) => show_date(date),
        PropertyValue::Link(link) => show_link(link),
        PropertyValue::List(items) => show_list(items),
        PropertyValue::Empty => "null".to_string(),
        PropertyValue::Unknown(value) => value.to_string(),
    }
}

/// All rows and facets come from the indexed data channel; no vault file walk.
fn global_tree(host: &dyn ReadApi) -> Result<UiNode, PluginError> {
    let filter = host
        .view_state(FILTER_STATE)?
        .and_then(|v| v.as_str().map(str::to_lowercase))
        .unwrap_or_default();
    let mut by_key: std::collections::BTreeMap<String, Vec<(DocId, PropertyValue)>> =
        std::collections::BTreeMap::new();
    let documents = host
        .query_index(IndexQuery::Documents {
            matching: QueryExpr::all(),
            sort: None,
            select: PropertySelect::All,
            page: None,
            excerpts: Excerpts::Omit,
        })?
        .documents()?;
    for doc in documents.items {
        for property in doc.properties {
            by_key
                .entry(property.key)
                .or_default()
                .push((doc.doc.clone(), property.value));
        }
    }
    let mut children = vec![UiNode::new(UiKind::TextInput {
        field: FILTER_FIELD.to_string(),
        label: Some(Text::key(GLOBAL_FILTER)),
        value: filter.clone(),
        placeholder: None,
        action: Some(ActionRef::new(FILTER)),
    })];
    for (key, docs) in by_key {
        let key_matches = key.to_lowercase().contains(&filter);
        let matching_docs: Vec<_> = docs
            .iter()
            .filter(|(_, value)| {
                key_matches || property_display(value).to_lowercase().contains(&filter)
            })
            .collect();
        if matching_docs.is_empty() {
            continue;
        }
        let facets = match host.query_index(IndexQuery::PropertyValues {
            key: key.clone(),
            matching: QueryExpr::all(),
            page: None,
        })? {
            IndexResult::PropertyValues(page) => page.items,
            other => {
                return Err(PluginError::Internal(
                    format!("property facets: {}", other.kind_name()).into(),
                ))
            }
        };
        let mut entries = vec![UiNode::new(UiKind::Text {
            content: Text::message(
                GLOBAL_COUNT,
                vec![
                    Arg::text(KEY, &key),
                    Arg::text("count", docs.len().to_string()),
                ],
            ),
        })];
        entries.extend(facets.into_iter().filter_map(|facet| {
            let value = property_display(&facet.value);
            (key_matches || value.to_lowercase().contains(&filter)).then(|| {
                UiNode::new(UiKind::Text {
                    content: Text::message(
                        GLOBAL_VALUE_COUNT,
                        vec![
                            Arg::text(VALUE, value),
                            Arg::text("count", facet.count.to_string()),
                        ],
                    ),
                })
            })
        }));
        entries.push(UiNode::list(
            matching_docs
                .into_iter()
                .map(|(doc, _)| {
                    UiNode::list_item(
                        Text::message(GLOBAL_DOCS, vec![Arg::text(DOC, doc.as_str())]),
                        None,
                        Some(ActionRef::with(
                            OPEN,
                            serde_json::json!({ DOC: doc.as_str() }),
                        )),
                    )
                    .with_key(doc.as_str())
                })
                .collect(),
        ));
        children.push(UiNode::keyed(
            key,
            UiKind::Stack {
                dir: fub_abi::ui::Axis::Column,
                gap: 1,
                children: entries,
            },
        ));
    }
    if children.len() == 1 {
        children.push(UiNode::empty_state(Text::key(GLOBAL_EMPTY)));
    }
    Ok(UiNode::column(1, children))
}

/// Parsa un frammento YAML in JSON. Se non è YAML, resta una stringa.
pub(crate) fn parse_yaml_value(s: &str) -> serde_json::Value {
    let t = s.trim();
    // `[[page]]` è YAML flow-sequence, non un wikilink. Si tiene stringa
    // **prima** del parse, altrimenti diventa `[["page"]]`.
    if t.starts_with("[[") && t.ends_with("]]") {
        return serde_json::Value::String(t.to_string());
    }
    // Uno YAML che il parser pagherebbe troppo resta testo, come uno rotto.
    if !fub_abi::rules::yaml::within_budget(s) {
        return serde_json::Value::String(s.to_string());
    }
    match serde_yaml_ng::from_str::<serde_json::Value>(s) {
        Ok(v) => v,
        Err(_) => serde_json::Value::String(s.to_string()),
    }
}

/// Il valore di un testo digitato da una persona: quello che YAML vi legge, ma
/// mai con qualcosa in meno. `#idea` (per YAML niente), `Rosso # 2` (per YAML
/// `Rosso`), `Nota: bene` (per YAML un oggetto) e un intero con più cifre di
/// quante un numero ne tenga restano il testo digitato.
///
/// Numeri, sì/no, `null`, `~` ed elenchi tengono la loro specie. Un oggetto si
/// scrive soltanto in JSON, che nessuno digita per caso: è la forma con cui un
/// modello passa i suoi valori annidati.
pub(super) fn typed_value(typed: &str) -> serde_json::Value {
    use serde_json::Value as Json;
    let text = typed.trim();
    let value = parse_yaml_value(typed);
    let json = matches!(
        serde_json::from_str(text),
        Ok(Json::Array(_) | Json::Object(_) | Json::String(_))
    );
    if text.is_empty() || json {
        return value;
    }
    let digits = text.trim_start_matches(['+', '-']);
    let whole = !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit());
    let null = |text: &str| matches!(text, "null" | "Null" | "NULL" | "~");
    let kept = match &value {
        Json::Null => null(text),
        Json::Object(_) => false,
        Json::Number(n) => !(whole && n.is_f64()),
        // Un elenco digitato non ha oggetti dentro, né voci che non si vedono:
        // un `-` da solo sarebbe un elenco di niente.
        Json::Array(items) => !items
            .iter()
            .any(|item| item.is_object() || (item.is_null() && !text.starts_with('['))),
        // Un testo nudo è quello digitato: un `&`, un `>` o un a capo che YAML
        // si tiene per sé farebbero cambiare le parole.
        Json::String(read) => text.starts_with(['"', '\'']) || read == text,
        Json::Bool(_) => true,
    };
    if kept && crate::frontmatter::lex(text).comments.is_empty() {
        value
    } else {
        Json::String(typed.to_string())
    }
}

fn yaml_error(reason: impl ToString) -> PluginError {
    PluginError::BadArgs(Text::message(
        E_YAML,
        vec![Arg::text("reason", reason.to_string())],
    ))
}

/// Le proprietà scritte in `source`, col loro posto, poi l'inizio della prima
/// riga del frontmatter e di quella che lo chiude.
fn written_entries(source: &str) -> Result<(Vec<Entry>, usize, usize), PluginError> {
    let unreadable = || yaml_error("delimitatori frontmatter non validi");
    let (block, _) = bounds(source).ok_or_else(unreadable)?;
    let entries = entries(source, &block)
        .ok_or_else(|| yaml_error("una stringa fra virgolette non si chiude"))?;
    Ok((entries, block.start, closing(source, &block)))
}

/// La nota ha un frontmatter in cui scrivere, anche vuoto? No, se non comincia
/// con uno o se fra i due `---` c'è una frase o un elenco: una proprietà nuova
/// va in un blocco suo, sopra. Uno YAML rotto è un errore.
///
/// Sotto un blocco vuoto il modello può leggere proprietà fino al `---` dopo:
/// scrivere nel blocco le farebbe diventare testo, quindi si rifiuta.
fn has_frontmatter(source: &str, model: &DocumentModel, key: &str) -> Result<bool, PluginError> {
    let Some((block, _)) = bounds(source) else {
        return Ok(false);
    };
    let Some(map) = read(&source[block.start..closing(source, &block)]).map_err(yaml_error)? else {
        return Ok(false);
    };
    if map.is_empty() && !model.frontmatter.0.is_empty() {
        return Err(unsafe_edit(key));
    }
    Ok(true)
}

fn unsafe_edit(key: &str) -> PluginError {
    PluginError::BadArgs(Text::message(E_UNSAFE, vec![Arg::text(KEY, key)]))
}

/// La sola proprietà scritta con questo nome; due sono un errore, perché non si
/// sa quale vale.
fn written_entry<'a>(entries: &'a [Entry], key: &str) -> Result<Option<&'a Entry>, PluginError> {
    let mut found = entries
        .iter()
        .filter(|entry| entry.key.name.as_deref() == Some(key));
    let entry = found.next();
    if found.next().is_some() {
        return Err(yaml_error(format!(
            "proprietà «{key}» dichiarata più volte"
        )));
    }
    Ok(entry)
}

/// La rete sotto ogni scrittura: con gli `edits` il frontmatter si rilegge e le
/// sue proprietà sono quelle di prima, cambiate soltanto come fa `change`. Di
/// `key`, quella che si scrive, conta che ci sia o no: il valore è di chi
/// scrive. Altrimenti non si scrive niente, e chi scrive lo dice.
fn only_this_changes(
    source: &str,
    edits: &[TextEdit],
    key: &str,
    change: impl FnOnce(&mut Map),
) -> Result<(), PluginError> {
    let (mut wanted, after) = reread(source, edits).map_err(yaml_error)?;
    change(&mut wanted);
    // Senza più proprietà il blocco può non esserci.
    let mut after = match after {
        None if wanted.is_empty() => Map::new(),
        after => after.ok_or_else(|| unsafe_edit(key))?,
    };
    if after.remove(key).is_some() == wanted.remove(key).is_some() && after == wanted {
        return Ok(());
    }
    Err(unsafe_edit(key))
}

/// Rename only the top-level key token: values, nested YAML, whitespace,
/// quoting of unrelated entries, comments and body bytes remain untouched.
fn edit_property_key(source: &str, old: &str, new: &str) -> Result<TextEdit, PluginError> {
    let (entries, ..) = written_entries(source)?;
    if written_entry(&entries, new)?.is_some() {
        return Err(PluginError::Conflict(Text::message(
            E_KEY_TAKEN,
            vec![Arg::text(KEY, new)],
        )));
    }
    let entry = written_entry(&entries, old)?
        .ok_or_else(|| yaml_error(format!("chiave «{old}» non rappresentabile nel sorgente")))?;
    let token = entry.key.token.clone();
    let replacement = match source[token.clone()].chars().next() {
        Some('"') => written_value(&serde_json::json!(new)),
        // Fra apici un a capo o un segno di controllo non si sa scrivere.
        Some('\'') if !new.contains(char::is_control) => {
            format!("'{}'", new.replace('\'', "''"))
        }
        _ => written_key(new),
    };
    let edit = TextEdit::replace(Span::new(token.start, token.end), replacement);
    only_this_changes(source, std::slice::from_ref(&edit), old, |map| {
        if let Some(value) = map.remove(old) {
            map.insert(new.to_string(), value);
        }
    })?;
    Ok(edit)
}

/// Il valore nuovo nella forma di quello che sostituisce: un testo scritto
/// senza virgolette resta senza, se YAML lo rilegge uguale. Un testo che un
/// altro programma prenderebbe per un numero, un sì/no o una data le prende,
/// tranne una data al posto di una data.
fn encoded_value_like(value: &serde_json::Value, before: &str) -> String {
    let before = before.trim();
    if let serde_json::Value::String(text) = value {
        let was_plain = !before.starts_with(['"', '\'', '[', '{', '|', '>', '&', '*', '!']);
        let other_kind = text.starts_with(|c: char| c.is_ascii_digit() || "+-.".contains(c))
            || matches!(
                text.as_str(),
                "y" | "Y"
                    | "n"
                    | "N"
                    | "yes"
                    | "Yes"
                    | "YES"
                    | "no"
                    | "No"
                    | "NO"
                    | "on"
                    | "On"
                    | "ON"
                    | "off"
                    | "Off"
                    | "OFF"
            );
        if was_plain && (!other_kind || starts_with_day(text) && starts_with_day(before)) {
            let same = serde_yaml_ng::to_string(value)
                .is_ok_and(|yaml| yaml.trim_end_matches('\n') == text);
            if same && parse_yaml_value(text) == *value {
                return text.clone();
            }
        }
    }
    written_value(value)
}

fn starts_with_day(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() >= 10
        && bytes[..10].iter().enumerate().all(|(at, b)| match at {
            4 | 7 => *b == b'-',
            _ => b.is_ascii_digit(),
        })
}

/// Produces one lexical top-level property edit. Existing key spelling, order,
/// unrelated comments, quoting, and every body byte remain untouched.
fn edit_property_frontmatter(
    source: &str,
    model: &DocumentModel,
    key: &str,
    value: Option<&serde_json::Value>,
) -> Result<TextEdit, PluginError> {
    let edit = property_edit(source, model, key, value)?;
    only_this_changes(source, std::slice::from_ref(&edit), key, |map| {
        match value {
            Some(value) => map.insert(key.to_string(), value.clone()),
            None => map.remove(key),
        };
    })?;
    Ok(edit)
}

fn property_edit(
    source: &str,
    model: &DocumentModel,
    key: &str,
    value: Option<&serde_json::Value>,
) -> Result<TextEdit, PluginError> {
    if !has_frontmatter(source, model, key)? {
        let map = value
            .map(|value| (key.to_string(), value.clone()))
            .into_iter()
            .collect();
        return new_frontmatter(source, &map);
    }

    let (entries, first, closing) = written_entries(source)?;
    let eol = if source[..closing].ends_with("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    if let Some(entry) = written_entry(&entries, key)? {
        return Ok(match value {
            Some(value) => {
                let before = entry.comment.as_ref().map_or(entry.end, |c| c.start);
                let value = encoded_value_like(value, &source[entry.value..before]);
                let replacement = entry.comment.clone().map_or_else(
                    || format!(" {value}"),
                    |comment| format!(" {value} {}", &source[comment]),
                );
                TextEdit::replace(Span::new(entry.value, entry.end), replacement)
            }
            None => {
                let end = source[entry.end..closing]
                    .find('\n')
                    .map_or(entry.end, |offset| entry.end + offset + 1);
                let blank = |around: std::ops::Range<usize>| source[around].trim().is_empty();
                let empty = blank(first..entry.key.line) && blank(end..closing);
                let whole = frontmatter_span(source);
                let text_opens_one = source[whole.end..]
                    .lines()
                    .next()
                    .is_some_and(|line| line.trim() == "---");
                if empty && !text_opens_one {
                    // Due `---` rimaste sole non dicono niente.
                    return Ok(TextEdit::replace(whole, String::new()));
                }
                // Il testo che comincia con `---` diventerebbe lui il blocco:
                // questo resta, con una riga, perché due `---` attaccati non
                // sono più un frontmatter.
                TextEdit::replace(
                    Span::new(entry.key.line, end),
                    if empty { eol } else { "" }.to_string(),
                )
            }
        });
    }
    if model.frontmatter.get(key).is_some() {
        return Err(yaml_error(format!(
            "proprietà «{key}» non rappresentabile come chiave YAML semplice"
        )));
    }

    let Some(value) = value else {
        return Err(yaml_error(format!(
            "proprietà «{key}» non trovata nella sorgente"
        )));
    };
    Ok(TextEdit::insert(
        closing,
        format!("{}: {}{eol}", written_key(key), written_value(value)),
    ))
}

/// L'edit che inserisce un blocco frontmatter in testa, con gli a capo della
/// nota. Il resto resta intatto.
fn new_frontmatter(source: &str, map: &Map) -> Result<TextEdit, PluginError> {
    let start = source_start(source);
    let eol = note_eol(source);
    let mut text = serialize_block(map)?.replace('\n', eol);
    if start < source.len() {
        text.push_str(eol);
    }
    Ok(TextEdit::insert(start, text))
}

/// Gli a capo di un blocco nuovo sopra la nota. Con un CRLF nella nota devono
/// essere CRLF: il `---` che chiude si cerca prima così, e un blocco con LF
/// finirebbe a una linea `---` del testo.
fn note_eol(source: &str) -> &'static str {
    if source.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

pub(crate) fn source_start(source: &str) -> usize {
    if source.starts_with('\u{FEFF}') {
        '\u{FEFF}'.len_utf8()
    } else {
        0
    }
}

pub(crate) fn serialize_block(
    map: &serde_json::Map<String, serde_json::Value>,
) -> Result<String, PluginError> {
    if map.is_empty() {
        return Ok("---\n\n---\n".to_string());
    }
    let yaml =
        serde_yaml_ng::to_string(&serde_json::Value::Object(map.clone())).map_err(|and| {
            PluginError::BadArgs(Text::message(
                E_YAML,
                vec![Arg::text("reason", and.to_string())],
            ))
        })?;
    let yaml = yaml
        .trim_start_matches("---")
        .trim_start_matches('\n')
        .trim_start_matches('\r');
    Ok(format!("---\n{yaml}---\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un elenco nel campo di una proprietà sta su una riga e, riletto, ridà
    /// lo stesso elenco: l'`<input>` toglie gli a capo, e lo YAML a blocchi
    /// tornava indietro come il testo `- mostra- tema`.
    #[test]
    fn a_list_shows_on_one_line_and_reads_back_the_same() {
        use fub_abi::model::PropertyScalar as S;
        let cases = [
            (
                vec![S::Text("mostra".into()), S::Text("tema".into())],
                "[mostra, tema]",
            ),
            (
                vec![S::Text("a, b".into()), S::Text("c".into())],
                r#"["a, b","c"]"#,
            ),
            (vec![S::Text("42".into())], r#"["42"]"#),
            (vec![S::Number(3.0), S::Bool(true)], "[3.0, true]"),
            (vec![], "[]"),
        ];
        for (items, shown) in cases {
            let text = show_list(&items);
            assert_eq!(text, shown);
            assert!(!text.contains('\n'));
            let back = parse_yaml_value(&text);
            let wanted: Vec<serde_json::Value> =
                items.iter().map(view::scalar_to_json_for_test).collect();
            assert_eq!(back, serde_json::Value::Array(wanted), "{text}");
        }
    }

    /// La lista nuova si calcola su quella letta: se un altro ci aggiunge un
    /// alias nel frattempo, il suo non si perde.
    #[test]
    fn an_alias_does_not_replace_the_one_written_while_the_note_is_read() {
        use fub_abi::traits::{CommandProvider, VaultRead};
        let new = "---\naliases: [Immanuel, Il filosofo]\n---\n";
        let mut host = crate::note_types::vault(&[("Kant.md", "---\naliases: [Immanuel]\n---\n")]);
        host.rewritten_by_others_once_read("Kant.md", new);
        let answer = PropertiesCommands.invoke(
            NOTES_ALIAS_ADD,
            serde_json::json!({ "doc": "Kant.md", "alias": "Emanuele" }),
            fub_abi::command::InvokeMode::Apply,
            &mut host,
        );
        assert_eq!(host.read_document(&DocId::new("Kant.md")).unwrap(), new);
        assert!(matches!(answer, Err(PluginError::Conflict(_))));
    }

    #[test]
    fn serializes_empty_holds_the_delimiters() {
        let s = serialize_block(&serde_json::Map::new()).unwrap();
        assert_eq!(s, "---\n\n---\n");
    }

    #[test]
    fn serialize_preserves_key_order() {
        let mut m = serde_json::Map::new();
        m.insert("title".into(), serde_json::json!("ciao"));
        m.insert("done".into(), serde_json::json!(true));
        let s = serialize_block(&m).unwrap();
        let the_title = s.find("title").expect("title");
        let the_done = s.find("done").expect("done");
        assert!(the_title < the_done, "{s}");
        assert!(s.starts_with("---\n"));
        assert!(s.contains("ciao"));
    }

    #[test]
    fn parse_yaml_fallback_a_string() {
        assert_eq!(parse_yaml_value("true"), serde_json::json!(true));
        assert_eq!(parse_yaml_value("3"), serde_json::json!(3));
        assert_eq!(parse_yaml_value("[[page]]"), serde_json::json!("[[page]]"));
        // Oltre il tetto di `rules::yaml` il valore resta testo senza passare
        // dal parser, che su centomila `[` impiegherebbe secondi.
        let deep = "[".repeat(100_000);
        assert_eq!(parse_yaml_value(&deep), serde_json::json!(deep));
    }

    #[test]
    fn wikilink_a_hand() {
        assert_eq!(show_link(&LinkTarget::wiki("page")), "[[page]]");
        assert_eq!(
            show_link(&LinkTarget::Wiki {
                page: "page".into(),
                heading: Some("H".into()),
                block: None,
            }),
            "[[page#H]]"
        );
        assert_eq!(
            show_link(&LinkTarget::Wiki {
                page: "page".into(),
                heading: None,
                block: Some("b".into()),
            }),
            "[[page#^b]]"
        );
        assert_eq!(
            show_link(&LinkTarget::Url("https://esempio.test".into())),
            "https://esempio.test"
        );
    }

    #[test]
    fn bom_not_enters_in_the_span() {
        let s = "\u{FEFF}# ciao\n";
        assert_eq!(source_start(s), 3);
        assert_eq!(source_start("# ciao\n"), 0);
    }

    #[test]
    fn insert_without_frontmatter_leaves_the_body() {
        let source = "# Hello\n\nresto\n";
        let mut m = serde_json::Map::new();
        m.insert("title".into(), serde_json::json!("x"));
        let edit = new_frontmatter(source, &m).unwrap();
        assert_eq!(edit.span.start, 0);
        assert_eq!(edit.span.end, 0);
        let mut out = source.to_string();
        out.insert_str(0, &edit.text);
        assert!(out.ends_with("# Hello\n\nresto\n"), "{out}");
        assert!(out.starts_with("---\n"));
        let body = &out[edit.text.len()..];
        assert_eq!(body, source);
    }

    fn apply(source: &str, edit: &TextEdit) -> String {
        format!(
            "{}{}{}",
            &source[..edit.span.start],
            edit.text,
            &source[edit.span.end..]
        )
    }

    fn frontmatter_model(values: serde_json::Map<String, serde_json::Value>) -> DocumentModel {
        let mut model = DocumentModel::empty(DocId::new("a.md"));
        model.frontmatter_present = true;
        model.frontmatter.0 = values;
        model
    }

    #[test]
    fn property_edit_preserves_unrelated_yaml_and_body_bytes() {
        let source = "\u{FEFF}---\r\ntitle: 'Vecchio' # titolo\r\n# resta qui\r\nnested:\r\n  child: true\r\nuntouched: \"citato\" # intatto\r\n---\r\n# Corpo\r\n";
        let mut values = serde_json::Map::new();
        values.insert("title".into(), serde_json::json!("Vecchio"));
        values.insert("nested".into(), serde_json::json!({ "child": true }));
        values.insert("untouched".into(), serde_json::json!("citato"));
        let model = frontmatter_model(values);

        let edit =
            edit_property_frontmatter(source, &model, "title", Some(&serde_json::json!("Nuovo")))
                .unwrap();
        let out = apply(source, &edit);
        assert!(out.contains("title: \"Nuovo\" # titolo\r\n"), "{out:?}");
        assert!(
            out.contains("# resta qui\r\nnested:\r\n  child: true\r\n"),
            "{out:?}"
        );
        assert!(
            out.contains("untouched: \"citato\" # intatto\r\n"),
            "{out:?}"
        );
        assert!(out.ends_with("---\r\n# Corpo\r\n"), "{out:?}");
    }

    #[test]
    fn property_add_and_remove_are_targeted_and_keep_crlf() {
        let source = "---\r\none: 1\r\n# separatore\r\ntwo: 2\r\n---\r\ncorpo\r\n";
        let mut values = serde_json::Map::new();
        values.insert("one".into(), serde_json::json!(1));
        values.insert("two".into(), serde_json::json!(2));
        let model = frontmatter_model(values);

        let removed = edit_property_frontmatter(source, &model, "one", None).unwrap();
        let without = apply(source, &removed);
        assert!(!without.contains("one:"), "{without:?}");
        assert!(
            without.contains("# separatore\r\ntwo: 2\r\n"),
            "{without:?}"
        );
        assert!(without.ends_with("---\r\ncorpo\r\n"), "{without:?}");

        let added =
            edit_property_frontmatter(source, &model, "new key", Some(&serde_json::json!([1, 2])))
                .unwrap();
        let with = apply(source, &added);
        assert!(with.contains("\"new key\": [1,2]\r\n---\r\n"), "{with:?}");
        assert!(with.ends_with("---\r\ncorpo\r\n"), "{with:?}");
    }

    #[test]
    fn unknown_yaml_shape_fails_instead_of_rewriting_the_block() {
        let source = "---\n? [complex, key]\n: value\n---\nbody\n";
        let mut values = serde_json::Map::new();
        values.insert("complex".into(), serde_json::json!("value"));
        let model = frontmatter_model(values);
        let error =
            edit_property_frontmatter(source, &model, "complex", Some(&serde_json::json!("next")))
                .unwrap_err();
        assert!(matches!(error, PluginError::BadArgs(_)));
    }
}
