//! Il segno di modello: i valori delle proprietà con cui chi scrive dice «questa
//! nota è un modello» (`categoria: modello`, `tags: [template]`).
//!
//! Fub riconosce un modello dalla cartella (`Templates/`), ma un vault spesso lo
//! dice anche nelle proprietà, perché una Base o una ricerca separi i modelli
//! dalle note. Copiato com'è, quel segno farebbe della nota nuova un altro
//! modello. La regola: una nota che nasce da un modello perde **solo il valore**
//! che lo segna; la proprietà resta, vuota se era quel valore soltanto, e le
//! altre proprietà del modello arrivano intatte. Si tiene la chiave perché chi
//! usa `categoria` per i modelli la usa anche per le note: la nota nuova offre
//! il posto dove scrivere la sua.
//!
//! I valori che segnano un modello sono un'impostazione del vault
//! ([`MARKS_KEY`]): un elenco separato da virgole, senza maiuscole e senza il
//! `#` dei tag; vuoto, si copia tutto com'è.

use super::*;

/// I valori delle proprietà che segnano un modello.
pub const MARKS_KEY: &str = "template.marks";
/// Le due parole con cui un vault italiano o inglese chiama un modello.
pub const MARKS_DEFAULT: &str = "modello, template";

/// I valori che segnano un modello, come li confronta [`is_mark`].
pub(super) fn marks(host: &dyn ReadApi) -> Vec<String> {
    let raw = match host.setting(MARKS_KEY) {
        Ok(fub_abi::settings::SettingValue::Text(s)) => s,
        _ => MARKS_DEFAULT.to_string(),
    };
    raw.split(',')
        .map(normalized)
        .filter(|s| !s.is_empty())
        .collect()
}

/// Un valore come si confronta: senza spazi ai lati, senza il `#` di un tag,
/// in minuscolo.
fn normalized(raw: &str) -> String {
    raw.trim().trim_start_matches('#').trim().to_lowercase()
}

fn is_mark(value: &serde_json::Value, marks: &[String]) -> bool {
    value
        .as_str()
        .is_some_and(|s| marks.iter().any(|m| *m == normalized(s)))
}

/// Il valore di una proprietà senza il segno di modello, se lo portava: un
/// testo che è il segno diventa vuoto (`""`), un elenco perde le voci che lo
/// sono e tiene le altre. `None`: niente da togliere. Le mappe annidate non si
/// guardano: un segno è un valore di primo livello o una voce di un elenco.
pub(super) fn unmarked(value: &serde_json::Value, marks: &[String]) -> Option<serde_json::Value> {
    match value {
        serde_json::Value::String(_) if is_mark(value, marks) => {
            Some(serde_json::Value::String(String::new()))
        }
        serde_json::Value::Array(items) if items.iter().any(|item| is_mark(item, marks)) => {
            Some(serde_json::Value::Array(
                items
                    .iter()
                    .filter(|item| !is_mark(item, marks))
                    .cloned()
                    .collect(),
            ))
        }
        _ => None,
    }
}

/// Toglie il segno di modello dalle proprietà di `doc`, una nota appena nata da
/// un modello. Le proprietà si riscrivono con `note.property.set` (lo YAML resta
/// di PropertiesOwner, mai uno splice a mano), ognuna contro la revisione appena
/// letta. Un formato senza frontmatter non ha niente da togliere. I guasti si
/// contano e si dicono, uno per proprietà: la nota c'è già, e la creazione non
/// si disfa per un segno rimasto.
pub(super) fn strip_marks(host: &mut dyn HostApi, doc: &DocId) -> Vec<Failure> {
    let marks = marks(host);
    if marks.is_empty() || !crate::formats::understands(host, doc, syntax::FRONTMATTER) {
        return Vec::new();
    }
    let mut failed = Vec::new();
    let mut tried: BTreeSet<String> = BTreeSet::new();
    // Un giro per proprietà, e ognuno rilegge: la scrittura di prima ha
    // cambiato la revisione. La revisione viene prima del modello, così un
    // valore scritto da altri nel frattempo è un conflitto e non si perde.
    loop {
        let read = host
            .document_revision(doc)
            .and_then(|revision| Ok((revision, host.read_model(doc)?)));
        let (revision, model) = match read {
            Ok(read) => read,
            Err(and) => {
                failed.push(Failure::other(and));
                break;
            }
        };
        let marked = model.frontmatter.0.iter().find_map(|(key, value)| {
            let clean = unmarked(value, &marks).filter(|_| !tried.contains(key))?;
            Some((key.clone(), clean))
        });
        let Some((key, clean)) = marked else { break };
        // Un testo vuoto si scrive vuoto: `""` letto come YAML è il nulla, e
        // una proprietà di tipo testo lo tiene come testo vuoto.
        let value = match &clean {
            serde_json::Value::String(s) if s.is_empty() => String::new(),
            other => other.to_string(),
        };
        if let Err(and) = host.run_command(
            PROP_SET,
            serde_json::json!({
                DOC: doc.as_str(),
                "key": key,
                "value": value,
                "expected_revision": revision.0,
            }),
        ) {
            failed.push(Failure::other(and));
        }
        tried.insert(key);
    }
    failed
}

/// Le proprietà che un modello porta in una nota esistente (`note.insert_template`),
/// senza il segno di modello: stesse coppie `(chiave, valore JSON)`, col valore
/// pulito dove serviva. Una proprietà che era soltanto il segno (un testo, o un
/// elenco che resta vuoto) non si porta: nella nota che la riceve non c'era, e
/// una chiave vuota inventata non serve.
pub(super) fn unmarked_properties(
    host: &dyn ReadApi,
    props: Vec<(String, String)>,
) -> Vec<(String, String)> {
    let marks = marks(host);
    if marks.is_empty() {
        return props;
    }
    props
        .into_iter()
        .filter_map(|(key, raw)| {
            let Ok(value) = serde_json::from_str::<serde_json::Value>(&raw) else {
                return Some((key, raw));
            };
            match unmarked(&value, &marks) {
                None => Some((key, raw)),
                Some(serde_json::Value::String(s)) if s.is_empty() => None,
                Some(serde_json::Value::Array(items)) if items.is_empty() => None,
                Some(clean) => Some((key, clean.to_string())),
            }
        })
        .collect()
}
