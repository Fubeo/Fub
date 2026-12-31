//! I comandi delle proprietà della nota e del vault: impostare, togliere,
//! tipizzare, rinominare, cancellare, alias e migrazione delle chiavi.

use super::*;
use crate::property_kinds::{kind_id, kind_key, PROPERTY_KINDS};

/// I comandi delle proprietà della nota e del vault.
pub struct PropertiesCommands;

impl CommandProvider for PropertiesCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![
            command(NOTES_PROPERTY_SET)
                .with_param(parameter(NOTES_PROPERTY_SET, DOC, ParamKind::Document))
                .with_param(parameter(NOTES_PROPERTY_SET, KEY, ParamKind::Text).required())
                .with_param(parameter(NOTES_PROPERTY_SET, VALUE, ParamKind::Text).required())
                .with_param(parameter(NOTES_PROPERTY_SET, "expected", ParamKind::Text))
                .with_param(parameter(
                    NOTES_PROPERTY_SET,
                    "expected_revision",
                    ParamKind::Text,
                ))
                .with_scope(CommandScope::writing(CommandReach::Document)),
            command(NOTES_PROPERTY_REMOVE)
                .with_param(parameter(NOTES_PROPERTY_REMOVE, DOC, ParamKind::Document))
                .with_param(parameter(NOTES_PROPERTY_REMOVE, KEY, ParamKind::Text).required())
                .with_param(parameter(
                    NOTES_PROPERTY_REMOVE,
                    "expected",
                    ParamKind::Text,
                ))
                .with_param(parameter(
                    NOTES_PROPERTY_REMOVE,
                    "expected_revision",
                    ParamKind::Text,
                ))
                .with_scope(CommandScope::writing(CommandReach::Document)),
            command(PROPERTY_TYPE_SET)
                .with_param(parameter(PROPERTY_TYPE_SET, KEY, ParamKind::Text).required())
                .with_param(
                    parameter(
                        PROPERTY_TYPE_SET,
                        "type",
                        // Il dialogo offre i tipi col loro nome, nell'ordine
                        // dei menu; nel registro va l'id (`select`).
                        ParamKind::Choice(
                            PROPERTY_KINDS
                                .iter()
                                .map(|kind| Choice::new(kind_id(*kind), Text::key(kind_key(*kind))))
                                .collect(),
                        ),
                    )
                    .required(),
                )
                .with_scope(CommandScope::writing(CommandReach::Settings).irreversible()),
            command(PROPERTY_KEY_RENAME)
                .with_param(parameter(PROPERTY_KEY_RENAME, OLD_KEY, ParamKind::Text).required())
                .with_param(parameter(PROPERTY_KEY_RENAME, NEW_KEY, ParamKind::Text).required())
                .with_scope(CommandScope::writing(CommandReach::Vault)),
            command(PROPERTY_KEY_DELETE)
                .with_param(parameter(PROPERTY_KEY_DELETE, KEY, ParamKind::Text).required())
                .with_scope(CommandScope::writing(CommandReach::Vault)),
            command(PROPERTY_KEYS_MIGRATE).with_scope(CommandScope::writing(CommandReach::Vault)),
            command(NOTES_ALIAS_ADD)
                .with_param(parameter(NOTES_ALIAS_ADD, ALIAS, ParamKind::Text).required())
                .with_param(parameter(NOTES_ALIAS_ADD, DOC, ParamKind::Document))
                .with_scope(CommandScope::writing(CommandReach::Document)),
            command(NOTES_PROPERTIES_CLEAR)
                .with_param(parameter(NOTES_PROPERTIES_CLEAR, DOC, ParamKind::Document))
                .with_scope(CommandScope::writing(CommandReach::Document)),
            command(PROPERTY_OPTION_SET)
                .with_param(parameter(PROPERTY_OPTION_SET, KEY, ParamKind::Text).required())
                .with_param(parameter(PROPERTY_OPTION_SET, OPTION, ParamKind::Text).required())
                .with_param(parameter(PROPERTY_OPTION_SET, NAME, ParamKind::Text))
                .with_param(parameter(
                    PROPERTY_OPTION_SET,
                    COLOR,
                    ParamKind::Choice(
                        PropertyColor::ALL
                            .iter()
                            .map(|color| {
                                Choice::new(
                                    color.as_key(),
                                    Text::key(format!(
                                        "{PROPERTY_OPTION_SET}.{COLOR}.{}",
                                        color.as_key()
                                    )),
                                )
                            })
                            .collect(),
                    ),
                ))
                .with_param(parameter(
                    PROPERTY_OPTION_SET,
                    GROUP,
                    ParamKind::Choice(
                        StatusGroup::ALL
                            .iter()
                            .map(|group| {
                                Choice::new(
                                    group.as_key(),
                                    Text::key(format!(
                                        "{PROPERTY_OPTION_SET}.{GROUP}.{}",
                                        group.as_key()
                                    )),
                                )
                            })
                            .collect(),
                    ),
                ))
                .with_param(parameter(PROPERTY_OPTION_SET, EXPECTED, ParamKind::Text))
                .with_scope(CommandScope::writing(CommandReach::Settings)),
            command(PROPERTY_TARGET_SET)
                .with_param(parameter(PROPERTY_TARGET_SET, KEY, ParamKind::Text).required())
                .with_param(parameter(PROPERTY_TARGET_SET, TARGET, ParamKind::Text))
                .with_param(parameter(PROPERTY_TARGET_SET, EXPECTED, ParamKind::Text))
                .with_scope(CommandScope::writing(CommandReach::Settings)),
            command(NOTES_TYPE_SET)
                .with_param(parameter(NOTES_TYPE_SET, DOC, ParamKind::Document))
                .with_param(parameter(NOTES_TYPE_SET, types::TYPE, ParamKind::Text).required())
                .with_param(parameter(
                    NOTES_TYPE_SET,
                    types::EXPECTED_REVISION,
                    ParamKind::Text,
                ))
                .with_scope(CommandScope::writing(CommandReach::Document)),
            command(NOTES_TYPE_LIST).with_scope(CommandScope::read_only()),
            command(NOTES_TYPE_GET)
                .with_param(parameter(NOTES_TYPE_GET, types::TYPE, ParamKind::Text).required())
                .with_scope(CommandScope::read_only()),
            command(PROPERTY_TYPES_RESTORE)
                .with_param(parameter(PROPERTY_TYPES_RESTORE, VALUE, ParamKind::Text).required())
                .with_param(parameter(PROPERTY_TYPES_RESTORE, EXPECTED, ParamKind::Text).required())
                .with_param(parameter(PROPERTY_TYPES_RESTORE, KEY, ParamKind::Text))
                .with_scope(CommandScope::writing(CommandReach::Settings)),
        ]
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        match command {
            NOTES_PROPERTY_SET | NOTES_PROPERTY_REMOVE => {
                let expected = expected_property(&args)?;
                let expected_revision = args
                    .get("expected_revision")
                    .and_then(serde_json::Value::as_str);
                if command == NOTES_PROPERTY_SET {
                    set(Args::new(&args), expected, expected_revision, mode, host)
                } else {
                    remove(Args::new(&args), expected, expected_revision, mode, host)
                }
            }
            PROPERTY_TYPE_SET => set_property_type(Args::new(&args), mode, host),
            PROPERTY_KEY_RENAME => rename_property_key(Args::new(&args), mode, host),
            PROPERTY_KEY_DELETE => delete_property_key(Args::new(&args), mode, host),
            PROPERTY_KEYS_MIGRATE => migrate_property_keys(mode, host),
            NOTES_ALIAS_ADD => add_alias(Args::new(&args), mode, host),
            NOTES_PROPERTIES_CLEAR => clear_properties(Args::new(&args), mode, host),
            PROPERTY_OPTION_SET => set_property_option(Args::new(&args), mode, host),
            PROPERTY_TARGET_SET => set_relation_target(Args::new(&args), mode, host),
            PROPERTY_TYPES_RESTORE => restore_property_types(Args::new(&args), mode, host),
            NOTES_TYPE_SET => types::set_note_type(Args::new(&args), mode, host),
            NOTES_TYPE_LIST => types::list_note_types(host),
            NOTES_TYPE_GET => types::get_note_type(Args::new(&args), host),
            other => Err(PluginError::UnknownCommand(other.to_string().into())),
        }
    }
}

fn command(id: &str) -> CommandSpec {
    CommandSpec::new(id, Text::key(format!("{id}.title")))
        .describing(Text::key(format!("{id}.desc")))
}

fn parameter(command: &str, name: &str, kind: ParamKind) -> ParamSpec {
    ParamSpec::new(name, Text::key(format!("{command}.{name}.title")), kind)
        .describing(Text::key(format!("{command}.{name}.desc")))
}

/// Il documento su cui scrivere, e solo se il suo formato ha un frontmatter:
/// scriverne uno davanti a un `.base` o a un canvas lo corrompe.
pub(super) fn doc_from(args: Args<'_>, host: &dyn HostApi) -> Result<DocId, PluginError> {
    let doc =
        crate::formats::document_with(&args, DOC, host, fub_abi::options::syntax::FRONTMATTER)?
            .or_else(|| host.active_context().and_then(|c| c.doc))
            .ok_or_else(|| PluginError::BadArgs(Text::key(AND_NO_NOTES)))?;
    crate::formats::require(host, &doc, fub_abi::options::syntax::FRONTMATTER)?;
    Ok(doc)
}

fn key_from(args: Args<'_>) -> Result<String, PluginError> {
    let key = args.text(KEY).unwrap_or("").trim();
    if key.is_empty() {
        Err(PluginError::BadArgs(Text::key(E_EMPTY_KEY)))
    } else {
        Ok(key.to_string())
    }
}

/// Optional for existing callers; Base supplies the tagged observed value.
/// `absent` and present YAML null (`PropertyValue::Empty`) never collapse.
fn expected_property(
    args: &serde_json::Value,
) -> Result<Option<Option<PropertyValue>>, PluginError> {
    let Some(raw) = args.get("expected") else {
        return Ok(None);
    };
    let source = raw.as_str().ok_or_else(|| {
        PluginError::BadArgs(Text::from("expected deve essere JSON tagged testuale"))
    })?;
    let expected: serde_json::Value = serde_json::from_str(source)
        .map_err(|error| PluginError::BadArgs(Text::from(format!("expected JSON: {error}"))))?;
    let object = expected
        .as_object()
        .ok_or_else(|| PluginError::BadArgs(Text::from("expected deve essere oggetto tagged")))?;
    match object.get("kind").and_then(serde_json::Value::as_str) {
        Some("absent") if object.len() == 1 => Ok(Some(None)),
        Some("value") if object.len() == 2 => {
            let value = object
                .get("value")
                .ok_or_else(|| PluginError::BadArgs(Text::from("expected.value mancante")))?;
            let value =
                serde_json::from_value::<PropertyValue>(value.clone()).map_err(|error| {
                    PluginError::BadArgs(Text::from(format!("expected.value: {error}")))
                })?;
            Ok(Some(Some(value)))
        }
        _ => Err(PluginError::BadArgs(Text::from(
            "expected deve essere absent o value",
        ))),
    }
}

/// La nota non è più quella che chi chiama ha letto.
fn note_changed(doc: &DocId) -> PluginError {
    PluginError::Conflict(Text::message(
        E_NOTE_CHANGED,
        vec![Arg::text(DOC, doc.as_str())],
    ))
}

fn check_expected(
    model: &DocumentModel,
    host: &dyn HostApi,
    key: &str,
    expected: &Option<Option<PropertyValue>>,
) -> Result<(), PluginError> {
    if let Some(expected) = expected {
        let current =
            model
                .frontmatter
                .property_with_types(key, &date_formats(host), &property_types(host));
        if &current != expected {
            return Err(PluginError::Conflict(Text::message(
                E_PROPERTY_CHANGED,
                vec![Arg::text(KEY, key)],
            )));
        }
    }
    Ok(())
}

/// Il valore letto ha dentro oggetti, o elenchi in un elenco: ciò che si scrive
/// in una cella non lo sa ridire, e il resto andrebbe perso. Un valore semplice
/// che non va col suo tipo dichiarato resta da correggere.
fn nested(observed: &PropertyValue) -> bool {
    use serde_json::Value as Json;
    let deep = |v: &Json| v.is_object() || v.is_array();
    match observed {
        PropertyValue::Unknown(v) if bare_link(v) => false,
        PropertyValue::List(items) if matches!(items.as_slice(), [PropertyScalar::Unknown(v)] if bare_link_inner(v)) => {
            false
        }
        PropertyValue::Unknown(Json::Array(items)) => items.iter().any(deep),
        PropertyValue::Unknown(v) => v.is_object(),
        PropertyValue::List(items) => items
            .iter()
            .any(|item| matches!(item, PropertyScalar::Unknown(v) if deep(v))),
        _ => false,
    }
}

/// `[[Torino]]` scritto senza virgolette: per YAML un elenco con dentro un
/// elenco di una voce, per chi l'ha scritto un collegamento. Un altro valore lo
/// sostituisce senza perdere niente.
fn bare_link(value: &serde_json::Value) -> bool {
    matches!(value.as_array().map(Vec::as_slice), Some([inner]) if bare_link_inner(inner))
}

fn bare_link_inner(value: &serde_json::Value) -> bool {
    matches!(
        value.as_array().map(Vec::as_slice),
        Some([page]) if !page.is_object() && !page.is_array()
    )
}

/// [`nested`] sul valore com'è nel frontmatter.
fn nested_json(value: &serde_json::Value) -> bool {
    match value {
        serde_json::Value::Object(_) => true,
        _ if bare_link(value) => false,
        serde_json::Value::Array(items) => {
            items.iter().any(|item| item.is_object() || item.is_array())
        }
        _ => false,
    }
}

/// Un testo scritto al posto di un valore letto tiene la specie di quel
/// valore: chi scrive in una cella manda fra virgolette ciò che la persona ha
/// digitato, e dice con `expected` che cosa c'era. Il tipo dichiarato vince
/// sul valore letto; senza l'uno né l'altro il testo resta testo (`None`).
///
/// Un numero e un sì/no si leggono come li leggerebbe YAML: `007` resta testo,
/// e così un intero con più cifre di quante un numero ne tenga. Un elenco
/// resta un elenco, di quella sola voce.
fn keeping_kind(
    text: &str,
    declared: Option<PropertyType>,
    expected: Option<&Option<PropertyValue>>,
) -> Option<serde_json::Value> {
    use serde_json::Value as Json;
    let observed = expected.and_then(Option::as_ref);
    let as_number = || {
        let digits = text.trim().trim_start_matches(['+', '-']);
        let whole = !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit());
        match parse_yaml_value(text) {
            Json::Number(n) if !(whole && n.is_f64()) => Some(Json::Number(n)),
            _ => None,
        }
    };
    let as_bool = || match parse_yaml_value(text) {
        Json::Bool(b) => Some(Json::Bool(b)),
        _ => None,
    };
    match (declared, observed) {
        (Some(PropertyType::Number), _) | (None, Some(PropertyValue::Number(_))) => as_number(),
        (Some(PropertyType::Checkbox), _) | (None, Some(PropertyValue::Bool(_))) => as_bool(),
        (
            None
            | Some(
                PropertyType::List
                | PropertyType::Tags
                | PropertyType::Relation
                | PropertyType::People,
            ),
            Some(PropertyValue::List(_)),
        ) => Some(Json::Array(vec![Json::String(text.to_string())])),
        // Una cella vuota di una proprietà a elenco: la prima voce apre
        // l'elenco.
        (
            Some(
                PropertyType::List
                | PropertyType::Tags
                | PropertyType::Relation
                | PropertyType::People,
            ),
            None | Some(PropertyValue::Empty),
        ) if expected.is_some() => Some(Json::Array(vec![Json::String(text.to_string())])),
        _ => None,
    }
}

fn set(
    args: Args<'_>,
    expected: Option<Option<PropertyValue>>,
    expected_revision: Option<&str>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = doc_from(args, host)?;
    let key = key_from(args)?;
    if matches!(&expected, Some(Some(observed)) if nested(observed)) {
        return Err(PluginError::BadArgs(Text::message(
            E_OBJECT,
            vec![Arg::text(KEY, &key)],
        )));
    }
    let grezzo = args.text(VALUE).unwrap_or("");
    let mut value = typed_value(grezzo);
    let declared = property_types(host).resolve(&key);
    // Testo, Selezione, Stato e Url sono testi: `3` o `true` scritti in una
    // di queste si salvano come la stringa digitata, non come numero.
    let textual = matches!(
        declared,
        Some(PropertyType::Text | PropertyType::Select | PropertyType::Status | PropertyType::Url)
    );
    if textual && !value.is_string() {
        value = serde_json::Value::String(grezzo.to_string());
    }
    if let serde_json::Value::String(text) = &value {
        if let Some(kept) = keeping_kind(text, declared, expected.as_ref()) {
            value = kept;
        }
    }
    let mut candidate = fub_abi::model::Frontmatter::default();
    candidate.0.insert(key.clone(), value.clone());
    if declared.is_some()
        && matches!(
            candidate.property_with_types(&key, &date_formats(host), &property_types(host)),
            Some(PropertyValue::Unknown(_))
        )
    {
        return Err(PluginError::BadArgs(
            format!("valore incompatibile con il tipo dichiarato per {key}").into(),
        ));
    }
    rewrite(
        &key,
        &expected,
        expected_revision,
        host,
        &doc,
        mode,
        Text::message(
            P_SET,
            vec![Arg::text(KEY, &key), Arg::text(DOC, doc.as_str())],
        ),
        Text::message(
            U_SET,
            vec![Arg::text(KEY, &key), Arg::text(DOC, doc.as_str())],
        ),
        |map| {
            // Un valore annidato non si cambia con un testo, anche se chi
            // chiama non dice con `expected` che cosa aveva letto: lo
            // sostituisce soltanto un altro valore annidato.
            if map.get(&key).is_some_and(nested_json) && !nested_json(&value) {
                return Err(PluginError::BadArgs(Text::message(
                    E_OBJECT,
                    vec![Arg::text(KEY, &key)],
                )));
            }
            map.insert(key.clone(), value.clone());
            Ok(())
        },
    )
}

fn remove(
    args: Args<'_>,
    expected: Option<Option<PropertyValue>>,
    expected_revision: Option<&str>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = doc_from(args, host)?;
    let key = key_from(args)?;
    if let Some(expected_revision) = expected_revision {
        if host.document_revision(&doc)?.0 != expected_revision {
            return Err(note_changed(&doc));
        }
    }
    let model = host.read_model(&doc)?;
    check_expected(&model, host, &key, &expected)?;
    if model.frontmatter.get(&key).is_none() {
        return Ok(CommandOutcome::notify(Text::message(
            P_REMOVE_MISSING,
            vec![Arg::text(KEY, &key), Arg::text(DOC, doc.as_str())],
        )));
    }
    rewrite(
        &key,
        &expected,
        expected_revision,
        host,
        &doc,
        mode,
        Text::message(
            P_REMOVE,
            vec![Arg::text(KEY, &key), Arg::text(DOC, doc.as_str())],
        ),
        Text::message(
            U_REMOVE,
            vec![Arg::text(KEY, &key), Arg::text(DOC, doc.as_str())],
        ),
        |map| {
            map.remove(&key);
            Ok(())
        },
    )
}

#[allow(clippy::too_many_arguments)]
fn rewrite(
    key: &str,
    expected: &Option<Option<PropertyValue>>,
    expected_revision: Option<&str>,
    host: &mut dyn HostApi,
    doc: &DocId,
    mode: InvokeMode,
    summary: Text,
    undo_label: Text,
    mut mutate: impl FnMut(&mut serde_json::Map<String, serde_json::Value>) -> Result<(), PluginError>,
) -> Result<CommandOutcome, PluginError> {
    // Snapshot the revision *before* reading. A concurrent change after it
    // fails the EditRequest CAS instead of blessing stale model/source bytes.
    let revision = host.document_revision(doc)?;
    if expected_revision.is_some_and(|expected| revision.0 != expected) {
        return Err(note_changed(doc));
    }
    let source = host.read_document(doc)?;
    let model = host.read_model(doc)?;
    check_expected(&model, host, key, expected)?;
    let mut map = model.frontmatter.0.clone();
    mutate(&mut map)?;
    let edit = edit_property_frontmatter(&source, &model, key, map.get(key))?;
    let request = EditRequest::new(revision, vec![edit]);
    if mode.is_dry_run() {
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan::of_edits(
                summary,
                vec![PlannedEdit::new(doc.clone(), request)],
            ))),
        );
    }
    let report = host.apply_edit(doc, request)?;
    Ok(CommandOutcome::notify(summary)
        .undoable(Undo::of_edits(
            undo_label,
            vec![PlannedEdit::new(doc.clone(), report.inverse())],
        ))
        .with_effect(CommandEffect::Done))
}
fn set_property_type(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let key = key_from(args)?;
    let raw_type = args.text("type").unwrap_or("");
    let kind: PropertyType = serde_json::from_value(serde_json::json!(raw_type)).map_err(|_| {
        PluginError::BadArgs(format!("tipo proprietà non riconosciuto: {raw_type}").into())
    })?;
    let mut types = writable_property_types(host)?;
    types.types.insert(key.clone(), kind);
    let value = serde_json::to_string(&types)
        .map_err(|e| PluginError::Internal(format!("{TYPES_KEY}: {e}").into()))?;
    let summary = Text::message(
        format!("{P_TYPE}.{}", kind_id(kind)),
        vec![Arg::text(KEY, key)],
    );
    if mode.is_dry_run() {
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan {
                summary,
                ..CommandPlan::default()
            })),
        );
    }
    host.set_setting(TYPES_KEY, SettingValue::Text(value))?;
    Ok(CommandOutcome::notify(summary))
}
fn writable_property_types(host: &dyn HostApi) -> Result<PropertyTypes, PluginError> {
    // Render may use the default interpretation on corrupt/future metadata;
    // mutation must not erase that authoritative raw setting.
    match host.setting(TYPES_KEY)? {
        SettingValue::Text(raw) if raw.trim().is_empty() => Ok(PropertyTypes::default()),
        SettingValue::Text(raw) => serde_json::from_str::<PropertyTypes>(&raw)
            .map_err(|e| PluginError::BadArgs(format!("{TYPES_KEY}: {e}").into())),
        _ => Err(PluginError::BadArgs(
            format!("{TYPES_KEY}: expected text").into(),
        )),
    }
}

/// Il testo del registro com'è adesso: è la «revisione» del registro, che
/// `expected` confronta e l'annullo rimette.
fn property_types_raw(host: &dyn HostApi) -> Result<String, PluginError> {
    match host.setting(TYPES_KEY)? {
        SettingValue::Text(raw) => Ok(raw),
        _ => Err(PluginError::BadArgs(Text::message(
            E_TYPES_UNREADABLE,
            vec![Arg::text(KEY, TYPES_KEY)],
        ))),
    }
}

/// Il registro deve essere ancora quello che il chiamante ha letto.
fn check_types_unchanged(current: &str, expected: Option<&str>) -> Result<(), PluginError> {
    if expected.is_some_and(|expected| expected != current) {
        return Err(PluginError::Conflict(Text::key(E_TYPES_CHANGED)));
    }
    Ok(())
}

/// Aggiunge, rinomina, colora o raggruppa un'opzione di Selezione o di Stato.
///
/// L'opzione `option` si aggiunge in fondo se non c'è; se c'è, `name` la
/// rinomina, `color` e `group` la cambiano. I valori già scritti nelle note
/// non si toccano: un'opzione rinominata lascia i vecchi valori fuori dalle
/// opzioni, testo segnato. Il registro si legge con la stessa regola di
/// [`writable_property_types`]: illeggibile o di una versione futura, non si
/// riscrive. L'annullo rimette il testo di prima con
/// `property.types.restore`, solo se nessuno l'ha cambiato nel frattempo.
fn set_property_option(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let key = key_from(args)?;
    let option = args.text(OPTION).unwrap_or("").trim().to_string();
    if option.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_OPTION_EMPTY)));
    }
    let rename = match args.text(NAME).map(str::trim) {
        Some("") => return Err(PluginError::BadArgs(Text::key(E_OPTION_EMPTY))),
        other => other.map(str::to_string),
    };
    let color = match args.text(COLOR) {
        None => None,
        Some(raw) => Some(PropertyColor::from_key(raw).ok_or_else(|| {
            PluginError::BadArgs(Text::message(E_COLOR, vec![Arg::text(VALUE, raw)]))
        })?),
    };
    let group = match args.text(GROUP) {
        None => None,
        Some(raw) => Some(StatusGroup::from_key(raw).ok_or_else(|| {
            PluginError::BadArgs(Text::message(E_GROUP, vec![Arg::text(VALUE, raw)]))
        })?),
    };
    let before = property_types_raw(host)?;
    check_types_unchanged(&before, args.text(EXPECTED))?;
    let mut types = writable_property_types(host).map_err(|_| {
        PluginError::BadArgs(Text::message(
            E_TYPES_UNREADABLE,
            vec![Arg::text(KEY, TYPES_KEY)],
        ))
    })?;
    let kind = types.resolve(&key);
    if !kind.is_some_and(PropertyType::has_options) {
        return Err(PluginError::BadArgs(Text::message(
            E_NOT_CHOICE,
            vec![Arg::text(KEY, &key)],
        )));
    }
    if group.is_some() && kind != Some(PropertyType::Status) {
        return Err(PluginError::BadArgs(Text::message(
            E_GROUP_NOT_STATUS,
            vec![Arg::text(KEY, &key)],
        )));
    }
    let list = types.options.entry(key.clone()).or_default();
    let (summary_key, name) = match list.iter().position(|o| o.name == option) {
        None => {
            if rename.is_some() {
                return Err(PluginError::NotFound(Text::message(
                    E_OPTION_MISSING,
                    vec![Arg::text(KEY, &key), Arg::text(OPTION, &option)],
                )));
            }
            list.push(PropertyOption {
                name: option.clone(),
                color: color.map(|c| c.as_key().to_string()),
                group: group.map(|g| g.as_key().to_string()),
            });
            (P_OPTION_ADD, option.clone())
        }
        Some(at) => {
            if let Some(new) = &rename {
                if *new != option && list.iter().any(|o| o.name == *new) {
                    return Err(PluginError::Conflict(Text::message(
                        E_OPTION_TAKEN,
                        vec![Arg::text(KEY, &key), Arg::text(OPTION, new)],
                    )));
                }
            }
            let entry = &mut list[at];
            if let Some(new) = &rename {
                entry.name = new.clone();
            }
            if let Some(color) = color {
                entry.color = Some(color.as_key().to_string());
            }
            if let Some(group) = group {
                entry.group = Some(group.as_key().to_string());
            }
            (P_OPTION_SET, entry.name.clone())
        }
    };
    let after = serde_json::to_string(&types).map_err(|e| {
        PluginError::Internal(Text::message(
            E_TYPES_SERIALIZE,
            vec![Arg::text("reason", e.to_string())],
        ))
    })?;
    let named = || vec![Arg::text(KEY, &key), Arg::text(OPTION, &name)];
    if after == before {
        return Ok(CommandOutcome::notify(Text::message(
            P_OPTION_SAME,
            named(),
        )));
    }
    let summary = Text::message(summary_key, named());
    if mode.is_dry_run() {
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan {
                summary,
                ..CommandPlan::default()
            })),
        );
    }
    host.set_setting(TYPES_KEY, SettingValue::Text(after.clone()))?;
    Ok(CommandOutcome::notify(summary)
        .undoable(Undo::by_command(
            Text::message(U_OPTION, named()),
            PROPERTY_TYPES_RESTORE,
            serde_json::json!({ VALUE: before, EXPECTED: after }),
        ))
        .with_effect(CommandEffect::Done))
}

/// Dice, o toglie, il bersaglio di una Relazione.
///
/// `target` è un tipo (`[[Tipi/Libro]]`) o una cartella del vault; vuoto o
/// assente toglie il bersaglio, e la scelta torna fra tutte le note. Si
/// scrive la forma letta ([`RelationTarget::as_key`]): `/Libri/` diventa
/// `Libri`. Le note non cambiano: un link già scritto fuori dal bersaglio
/// resta un link. Il registro si legge con la regola di
/// [`writable_property_types`] e l'annullo è `property.types.restore`, come
/// per le opzioni.
fn set_relation_target(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let key = key_from(args)?;
    let raw = args.text(TARGET).unwrap_or("").trim();
    let target = match raw {
        "" => None,
        raw => Some(RelationTarget::parse(raw).ok_or_else(|| {
            PluginError::BadArgs(Text::message(E_TARGET, vec![Arg::text(VALUE, raw)]))
        })?),
    };
    let before = property_types_raw(host)?;
    check_types_unchanged(&before, args.text(EXPECTED))?;
    let mut types = writable_property_types(host).map_err(|_| {
        PluginError::BadArgs(Text::message(
            E_TYPES_UNREADABLE,
            vec![Arg::text(KEY, TYPES_KEY)],
        ))
    })?;
    if types.resolve(&key) != Some(PropertyType::Relation) {
        return Err(PluginError::BadArgs(Text::message(
            E_NOT_RELATION,
            vec![Arg::text(KEY, &key)],
        )));
    }
    let summary = match &target {
        Some(target) => {
            let written = target.as_key();
            types.targets.insert(key.clone(), written.clone());
            Text::message(
                P_TARGET_SET,
                vec![Arg::text(KEY, &key), Arg::text(TARGET, written)],
            )
        }
        None => {
            types.targets.remove(&key);
            Text::message(P_TARGET_CLEAR, vec![Arg::text(KEY, &key)])
        }
    };
    let after = serde_json::to_string(&types).map_err(|e| {
        PluginError::Internal(Text::message(
            E_TYPES_SERIALIZE,
            vec![Arg::text("reason", e.to_string())],
        ))
    })?;
    if after == before {
        return Ok(CommandOutcome::notify(Text::message(
            P_TARGET_SAME,
            vec![Arg::text(KEY, &key)],
        )));
    }
    if mode.is_dry_run() {
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan {
                summary,
                ..CommandPlan::default()
            })),
        );
    }
    host.set_setting(TYPES_KEY, SettingValue::Text(after.clone()))?;
    Ok(CommandOutcome::notify(summary)
        .undoable(Undo::by_command(
            Text::message(U_TARGET, vec![Arg::text(KEY, &key)]),
            PROPERTY_TYPES_RESTORE,
            serde_json::json!({ VALUE: before, EXPECTED: after }),
        ))
        .with_effect(CommandEffect::Done))
}

/// Rimette nel registro il testo `value`, solo se adesso vale `expected`.
///
/// È l'annullo di [`set_property_option`]: il testo di prima torna byte per
/// byte, e un registro cambiato nel frattempo (da un altro comando, a mano)
/// non si sovrascrive. `value` deve essere un registro che questo Fub sa
/// leggere, o vuoto: un testo illeggibile non entra nel registro da qui.
///
/// Con `key` è l'annullo di una rinomina, che ha già rimesso le note: di un
/// registro cambiato nel frattempo si rimette la sola voce di `key`
/// ([`restored_entry`]), e se non c'è da rimettere niente non è un errore.
fn restore_property_types(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let value = args.text(VALUE).unwrap_or("");
    let expected = args.text(EXPECTED).unwrap_or("");
    let key = args.text(KEY);
    let current = property_types_raw(host)?;
    if key.is_none() {
        check_types_unchanged(&current, Some(expected))?;
    }
    if !value.trim().is_empty() && serde_json::from_str::<PropertyTypes>(value).is_err() {
        return Err(PluginError::BadArgs(Text::message(
            E_TYPES_UNREADABLE,
            vec![Arg::text(KEY, TYPES_KEY)],
        )));
    }
    let summary = Text::key(P_TYPES_RESTORE);
    let entry = key
        .filter(|_| current != expected)
        .map(|key| restored_entry(key, &current, value, expected));
    let value = match &entry {
        Some(None) => return Ok(CommandOutcome::notify(summary)),
        Some(Some(merged)) => merged.as_str(),
        None => value,
    };
    if value == current {
        return Ok(CommandOutcome::notify(summary));
    }
    if mode.is_dry_run() {
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan {
                summary,
                ..CommandPlan::default()
            })),
        );
    }
    host.set_setting(TYPES_KEY, SettingValue::Text(value.to_string()))?;
    let mut back = serde_json::json!({ VALUE: current, EXPECTED: value });
    if let Some(key) = key {
        back[KEY] = serde_json::json!(key);
    }
    Ok(CommandOutcome::notify(summary)
        .undoable(Undo::by_command(
            Text::key(U_TYPES_RESTORE),
            PROPERTY_TYPES_RESTORE,
            back,
        ))
        .with_effect(CommandEffect::Done))
}

/// Il registro `current` con la voce di `key` (tipo, opzioni e bersaglio) com'è
/// in `value`; il resto non cambia. `None` se quella voce non è più quella di
/// `expected`, perché qualcuno l'ha cambiata, o se il registro di adesso non si
/// legge.
fn restored_entry(key: &str, current: &str, value: &str, expected: &str) -> Option<String> {
    fn entry<'a>(
        types: &'a PropertyTypes,
        key: &str,
    ) -> (
        Option<&'a PropertyType>,
        Option<&'a Vec<PropertyOption>>,
        Option<&'a String>,
    ) {
        (
            types.types.get(key),
            types.options.get(key),
            types.targets.get(key),
        )
    }
    fn put<T: Clone>(
        map: &mut std::collections::BTreeMap<String, T>,
        key: &str,
        value: Option<&T>,
    ) {
        match value {
            Some(value) => map.insert(key.to_string(), value.clone()),
            None => map.remove(key),
        };
    }
    let parse = |raw: &str| match raw.trim() {
        "" => Some(PropertyTypes::default()),
        raw => serde_json::from_str(raw).ok(),
    };
    let mut types: PropertyTypes = parse(current)?;
    let (before, written) = (parse(value)?, parse(expected)?);
    if entry(&types, key) != entry(&written, key) {
        return None;
    }
    let (kind, options, target) = entry(&before, key);
    put(&mut types.types, key, kind);
    put(&mut types.options, key, options);
    put(&mut types.targets, key, target);
    serde_json::to_string(&types).ok()
}

fn rename_property_key(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let old = args.text(OLD_KEY).unwrap_or("").trim();
    let new = args.text(NEW_KEY).unwrap_or("").trim();
    if old.is_empty() || new.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_EMPTY_KEY)));
    }
    if old == new {
        return Err(PluginError::BadArgs(Text::message(
            E_SAME_KEY,
            vec![Arg::text(KEY, new)],
        )));
    }
    // Un tipo incompatibile si dice prima di toccare le note.
    let carried = carried_type(host, old, new)?;
    let docs = host
        .query_index(IndexQuery::Documents {
            matching: QueryExpr::of(QueryPredicate::Property {
                filter: PropertyFilter {
                    key: old.to_string(),
                    test: PropertyTest::Exists,
                },
            }),
            sort: None,
            select: PropertySelect::None,
            page: None,
            excerpts: Excerpts::Omit,
        })?
        .documents()?
        .items;
    let attempted = docs.len();
    let mut plans = Vec::with_capacity(attempted);
    let mut failures = Vec::new();
    // Capture all revisions before applying any edit. A change during the
    // operation fails the per-document CAS instead of overwriting newer text.
    for entry in docs {
        let doc = entry.doc;
        let prepared = (|| -> Result<Option<PlannedEdit>, PluginError> {
            crate::formats::require(host, &doc, fub_abi::options::syntax::FRONTMATTER)?;
            let revision = host.document_revision(&doc)?;
            let source = host.read_document(&doc)?;
            let model = host.read_model(&doc)?;
            if model.frontmatter.get(old).is_none() {
                return Ok(None); // already renamed: safe to rerun
            }
            if model.frontmatter.get(new).is_some() {
                return Err(PluginError::Conflict(Text::message(
                    E_KEY_TAKEN,
                    vec![Arg::text(KEY, new)],
                )));
            }
            let edit = edit_property_key(&source, old, new)?;
            Ok(Some(PlannedEdit::new(
                doc.clone(),
                EditRequest::new(revision, vec![edit]),
            )))
        })();
        match prepared {
            Ok(Some(edit)) => plans.push(edit),
            Ok(None) => {}
            Err(error) => failures.push(Failure::of(doc, error)),
        }
    }
    let summary = |count: usize| {
        Text::message(
            P_RENAME,
            vec![
                Arg::text(OLD_KEY, old),
                Arg::text(NEW_KEY, new),
                Arg::text("count", count.to_string()),
            ],
        )
    };
    if mode.is_dry_run() {
        let planned = plans.len();
        return Ok(CommandOutcome::done()
            .with_effect(CommandEffect::Plan(CommandPlan::of_edits(
                summary(planned),
                plans,
            )))
            .partially(Partial::of(attempted, planned, failures)));
    }
    // Il registro si scrive prima delle note, perché un suo rifiuto fermi tutto
    // quando non è ancora cambiato niente; se poi nessuna nota cambia, torna
    // com'era: la chiave nuova non è entrata da nessuna parte.
    let carried = carried.filter(|_| !plans.is_empty());
    if let Some((_, after)) = &carried {
        host.set_setting(TYPES_KEY, SettingValue::Text(after.clone()))?;
    }
    let mut inverses = Vec::new();
    for planned in plans {
        match host.apply_edit(&planned.doc, planned.edit) {
            Ok(report) => inverses.push(PlannedEdit::new(planned.doc, report.inverse())),
            Err(error) => failures.push(Failure::of(planned.doc, error)),
        }
    }
    let changed = inverses.len();
    inverses.reverse();
    let mut undo = Undo::of_edits(
        Text::message(
            U_RENAME,
            vec![Arg::text(OLD_KEY, old), Arg::text(NEW_KEY, new)],
        ),
        inverses,
    );
    if let Some((before, after)) = carried {
        if changed == 0 {
            host.set_setting(TYPES_KEY, SettingValue::Text(before))?;
        } else {
            // L'annullo rimette in fondo la voce di `new`: prima le note, che
            // l'host controlla tutte insieme.
            undo.steps.push(UndoStep::Command {
                command: PROPERTY_TYPES_RESTORE.into(),
                args: serde_json::json!({ VALUE: before, EXPECTED: after, KEY: new }),
            });
        }
    }
    let mut outcome = CommandOutcome::notify(summary(changed))
        .partially(Partial::of(attempted, changed, failures));
    if !undo.is_empty() {
        outcome = outcome.undoable(undo);
    }
    Ok(outcome)
}

/// Il registro in cui `new` ha il tipo di `old`: il testo di adesso e quello da
/// scrivere, o `None` se non cambia. La voce di `old` resta, come il tipo di
/// una chiave cancellata.
fn carried_type(
    host: &dyn HostApi,
    old: &str,
    new: &str,
) -> Result<Option<(String, String)>, PluginError> {
    let before = property_types_raw(host)?;
    let mut types = writable_property_types(host)?;
    let known = types.clone();
    let Some(kind) = types.resolve(old) else {
        return Ok(None);
    };
    if types.resolve(new).is_some_and(|existing| existing != kind) {
        return Err(PluginError::Conflict(Text::message(
            E_KEY_OTHER_TYPE,
            vec![Arg::text(KEY, new)],
        )));
    }
    types.types.insert(new.to_string(), kind);
    // Le opzioni di una Selezione o di uno Stato e il bersaglio di una
    // Relazione seguono il tipo, anche se la chiave nuova lo aveva già: senza,
    // ogni valore sarebbe fuori dalle opzioni. Quelli che ha già restano suoi.
    if let Some(options) = types.options.get(old).cloned() {
        types.options.entry(new.to_string()).or_insert(options);
    }
    if let Some(target) = types.targets.get(old).cloned() {
        types.targets.entry(new.to_string()).or_insert(target);
    }
    if types == known {
        return Ok(None);
    }
    let after = serde_json::to_string(&types)
        .map_err(|e| PluginError::Internal(format!("{TYPES_KEY}: {e}").into()))?;
    Ok(Some((before, after)))
}

/// Un alias in più, accodato alla lista: un `aliases` scritto come stringa
/// diventa una lista con il vecchio valore davanti. Un vault che usa la chiave
/// singolare `alias` la tiene, se `aliases` non c'è.
fn add_alias(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = doc_from(args, host)?;
    let alias = args.text(ALIAS).unwrap_or("").trim().to_string();
    if alias.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_EMPTY_KEY)));
    }
    // La lista si calcola su questa revisione: se un altro ci scrive prima di
    // noi è un conflitto, non il suo alias perso.
    let revision = host.document_revision(&doc)?;
    let model = host.read_model(&doc)?;
    let key =
        if model.frontmatter.0.get(ALIASES).is_none() && model.frontmatter.0.get(ALIAS).is_some() {
            ALIAS
        } else {
            ALIASES
        };
    let mut list = match model.frontmatter.0.get(key) {
        None | Some(serde_json::Value::Null) => Vec::new(),
        Some(serde_json::Value::Array(items)) => items.clone(),
        Some(other) => vec![other.clone()],
    };
    let named = vec![Arg::text(ALIAS, &alias), Arg::text(DOC, doc.as_str())];
    if list
        .iter()
        .any(|item| item.as_str() == Some(alias.as_str()))
    {
        return Ok(CommandOutcome::notify(Text::message(
            P_ALIAS_PRESENT,
            named,
        )));
    }
    list.push(serde_json::Value::String(alias.clone()));
    let value = serde_json::Value::Array(list);
    rewrite(
        key,
        &None,
        Some(&revision.0),
        host,
        &doc,
        mode,
        Text::message(P_ALIAS, named),
        Text::message(U_ALIAS, vec![Arg::text(ALIAS, &alias)]),
        |map| {
            map.insert(key.to_string(), value.clone());
            Ok(())
        },
    )
}

/// Il blocco intero, dai delimitatori al terminatore della riga di chiusura: il
/// corpo resta byte per byte. Un frontmatter vuoto (`---` e `---`) si toglie
/// anche lui; una nota senza blocco non si tocca, e nemmeno un blocco con solo
/// un commento: non ha proprietà, e `# …` fra due righe può essere un titolo.
fn clear_properties(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = doc_from(args, host)?;
    let revision = host.document_revision(&doc)?;
    let source = host.read_document(&doc)?;
    let named = || vec![Arg::text(DOC, doc.as_str())];
    let span = frontmatter_span(&source);
    let only_a_comment = bounds(&source).is_some_and(|(block, _)| {
        let inside = &source[block];
        !inside.trim().is_empty() && matches!(read(inside), Ok(Some(map)) if map.is_empty())
    });
    if span.start == span.end || only_a_comment {
        return Ok(CommandOutcome::notify(Text::message(P_CLEAR_NONE, named())));
    }
    let request = EditRequest::new(revision, vec![TextEdit::replace(span, String::new())]);
    if mode.is_dry_run() {
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan::of_edits(
                Text::message(P_CLEAR, named()),
                vec![PlannedEdit::new(doc.clone(), request)],
            ))),
        );
    }
    let report = host.apply_edit(&doc, request)?;
    Ok(CommandOutcome::notify(Text::message(P_CLEAR, named()))
        .undoable(Undo::of_edits(
            Text::message(U_CLEAR, named()),
            vec![PlannedEdit::new(doc.clone(), report.inverse())],
        ))
        .with_effect(CommandEffect::Done))
}

/// Il gemello di [`rename_property_key`]: stesse revisioni fissate prima di
/// scrivere, stesso esito parziale, e un annullo che rimette ogni valore. Il
/// tipo dichiarato resta: la chiave può tornare, e il registro non è un dato
/// delle note.
fn delete_property_key(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let key = key_from(args)?;
    let docs = host
        .query_index(IndexQuery::Documents {
            matching: QueryExpr::of(QueryPredicate::Property {
                filter: PropertyFilter {
                    key: key.clone(),
                    test: PropertyTest::Exists,
                },
            }),
            sort: None,
            select: PropertySelect::None,
            page: None,
            excerpts: Excerpts::Omit,
        })?
        .documents()?
        .items;
    let attempted = docs.len();
    let mut plans = Vec::with_capacity(attempted);
    let mut failures = Vec::new();
    for entry in docs {
        let doc = entry.doc;
        let prepared = (|| -> Result<Option<PlannedEdit>, PluginError> {
            crate::formats::require(host, &doc, fub_abi::options::syntax::FRONTMATTER)?;
            let revision = host.document_revision(&doc)?;
            let source = host.read_document(&doc)?;
            let model = host.read_model(&doc)?;
            if model.frontmatter.get(&key).is_none() {
                return Ok(None); // già tolta: si può rilanciare
            }
            let edit = edit_property_frontmatter(&source, &model, &key, None)?;
            Ok(Some(PlannedEdit::new(
                doc.clone(),
                EditRequest::new(revision, vec![edit]),
            )))
        })();
        match prepared {
            Ok(Some(edit)) => plans.push(edit),
            Ok(None) => {}
            Err(error) => failures.push(Failure::of(doc, error)),
        }
    }
    let summary = |count: usize| {
        Text::message(
            P_DELETE,
            vec![
                Arg::text(KEY, key.as_str()),
                Arg::text("count", count.to_string()),
            ],
        )
    };
    if mode.is_dry_run() {
        let planned = plans.len();
        return Ok(CommandOutcome::done()
            .with_effect(CommandEffect::Plan(CommandPlan::of_edits(
                summary(planned),
                plans,
            )))
            .partially(Partial::of(attempted, planned, failures)));
    }
    let mut inverses = Vec::new();
    for planned in plans {
        match host.apply_edit(&planned.doc, planned.edit) {
            Ok(report) => inverses.push(PlannedEdit::new(planned.doc, report.inverse())),
            Err(error) => failures.push(Failure::of(planned.doc, error)),
        }
    }
    let changed = inverses.len();
    let mut outcome = CommandOutcome::notify(summary(changed))
        .partially(Partial::of(attempted, changed, failures));
    if !inverses.is_empty() {
        inverses.reverse();
        outcome = outcome.undoable(Undo::of_edits(
            Text::message(U_DELETE, vec![Arg::text(KEY, key.as_str())]),
            inverses,
        ));
    }
    Ok(outcome)
}

/// [`rename_property_key`] per le tre chiavi vecchie insieme: una nota sola
/// riceve le sue rinomine in una richiesta, così l'anteprima e l'annullo la
/// trattano intera. Una nota con entrambe le forme di una chiave non si tocca:
/// unire i due valori deciderebbe al posto di chi scrive.
fn migrate_property_keys(
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let mut docs: Vec<DocId> = Vec::new();
    for (old, _) in LEGACY_KEYS {
        let found = host
            .query_index(IndexQuery::Documents {
                matching: QueryExpr::of(QueryPredicate::Property {
                    filter: PropertyFilter {
                        key: old.to_string(),
                        test: PropertyTest::Exists,
                    },
                }),
                sort: None,
                select: PropertySelect::None,
                page: None,
                excerpts: Excerpts::Omit,
            })?
            .documents()?
            .items;
        for entry in found {
            if !docs.contains(&entry.doc) {
                docs.push(entry.doc);
            }
        }
    }
    let attempted = docs.len();
    let mut plans = Vec::with_capacity(attempted);
    let mut failures = Vec::new();
    for doc in docs {
        let prepared = (|| -> Result<Option<PlannedEdit>, PluginError> {
            crate::formats::require(host, &doc, fub_abi::options::syntax::FRONTMATTER)?;
            let revision = host.document_revision(&doc)?;
            let source = host.read_document(&doc)?;
            let model = host.read_model(&doc)?;
            let mut edits = Vec::new();
            for (old, new) in LEGACY_KEYS {
                if model.frontmatter.get(old).is_none() {
                    continue;
                }
                if model.frontmatter.get(new).is_some() {
                    return Err(PluginError::Conflict(Text::message(
                        E_BOTH_FORMS,
                        vec![
                            Arg::text(DOC, doc.as_str()),
                            Arg::text("old", old),
                            Arg::text("new", new),
                        ],
                    )));
                }
                edits.push(edit_property_key(&source, old, new)?);
            }
            if edits.is_empty() {
                return Ok(None); // già convertita: si può rilanciare
            }
            Ok(Some(PlannedEdit::new(
                doc.clone(),
                EditRequest::new(revision, edits),
            )))
        })();
        match prepared {
            Ok(Some(edit)) => plans.push(edit),
            Ok(None) => {}
            Err(error) => failures.push(Failure::of(doc, error)),
        }
    }
    let summary =
        |count: usize| Text::message(P_MIGRATE, vec![Arg::text("count", count.to_string())]);
    if mode.is_dry_run() {
        let planned = plans.len();
        return Ok(CommandOutcome::done()
            .with_effect(CommandEffect::Plan(CommandPlan::of_edits(
                summary(planned),
                plans,
            )))
            .partially(Partial::of(attempted, planned, failures)));
    }
    let mut inverses = Vec::new();
    for planned in plans {
        match host.apply_edit(&planned.doc, planned.edit) {
            Ok(report) => inverses.push(PlannedEdit::new(planned.doc, report.inverse())),
            Err(error) => failures.push(Failure::of(planned.doc, error)),
        }
    }
    let changed = inverses.len();
    let mut outcome = CommandOutcome::notify(summary(changed))
        .partially(Partial::of(attempted, changed, failures));
    if !inverses.is_empty() {
        inverses.reverse();
        outcome = outcome.undoable(Undo::of_edits(Text::key(U_MIGRATE), inverses));
    }
    Ok(outcome)
}
