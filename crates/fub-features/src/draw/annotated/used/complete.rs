//! Se di ciò che una pagina usa c'è tutto: un flusso che `lopdf` non ha letto
//! si copierebbe vuoto, e il disegno mancherebbe senza che nessuno lo dica.

use std::collections::HashMap;

use lopdf::{Document, Object};

use super::{dictionary, entry, loaded, object_keys, place, resolved, Kind, Place};

/// Gli oggetti già guardati; falso per quelli di un giro in cui mancava
/// qualcosa.
pub(super) type Looked = HashMap<(Place, Kind), bool>;

/// Se ogni flusso che `value`, copiato come `kind`, porta con sé è stato
/// letto. Un riferimento a qualcosa che non c'è non conta.
pub(super) fn complete(
    doc: &Document,
    value: &Object,
    kind: Kind,
    looked: &mut Looked,
) -> Result<(), String> {
    let mut passed = Vec::new();
    if walk(doc, value, kind, looked, &mut passed) {
        return Ok(());
    }
    // Quali portano a ciò che manca non si sa: così ognuno si guarda una volta
    // sola.
    for key in passed {
        looked.insert(key, false);
    }
    Err("a part of it has no length".to_string())
}

fn walk(
    doc: &Document,
    value: &Object,
    kind: Kind,
    looked: &mut Looked,
    passed: &mut Vec<(Place, Kind)>,
) -> bool {
    let mut todo = vec![(value, kind)];
    while let Some((value, kind)) = todo.pop() {
        let Some(value) = resolved(doc, value) else {
            continue;
        };
        if let Object::Array(items) = value {
            todo.extend(items.iter().map(|item| (item, kind)));
            continue;
        }
        let Some(dict) = dictionary(value) else {
            continue;
        };
        let key = (place(value), kind);
        match looked.get(&key) {
            Some(true) => continue,
            Some(false) => return false,
            None => {}
        }
        looked.insert(key, true);
        passed.push(key);
        if let Object::Stream(stream) = value {
            // I dati in un altro file, o con i parametri sotto l'altro nome,
            // non si copiano.
            if !loaded(doc, value) || stream.dict.has(b"F") || stream.dict.has(b"DP") {
                return false;
            }
            todo.extend(entry(doc, dict, b"DecodeParms").map(|value| (value, Kind::Filter)));
        }
        if kind == Kind::Colors {
            todo.extend(dict.iter().map(|(_, value)| (value, Kind::Color)));
        }
        for (key, kind) in object_keys(kind) {
            todo.extend(dict.get(key.as_bytes()).ok().map(|value| (value, *kind)));
        }
    }
    true
}
