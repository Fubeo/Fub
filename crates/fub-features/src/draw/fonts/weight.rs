//! Quanto è grande una tabella una volta copiata: più parti di un carattere
//! possono puntare agli stessi byte, e chi le copia li ripete ogni volta.

use skrifa::raw::tables::name::Name;
use skrifa::raw::traversal::{FieldType, SomeArray, SomeTable};

/// Quante volte i byte del file può pesare una tabella copiata. In un
/// carattere vero le parti condivise sono poche: la copia pesa quasi uguale.
const MAX_REPEAT: usize = 8;
/// Sotto queste parti si copia comunque.
const ALWAYS_FINE: usize = 100_000;

/// Quante parti può avere la copia di una tabella di `bytes` byte.
fn allowed(bytes: usize) -> usize {
    bytes.saturating_mul(MAX_REPEAT).max(ALWAYS_FINE)
}

/// Ciò che resta da contare: una tabella o un elenco, e da dove riprendere.
enum Open<'a> {
    Table(Box<dyn SomeTable<'a> + 'a>, usize),
    Array(Box<dyn SomeArray<'a> + 'a>, usize),
}

/// Se copiare `table`, che nel file occupa `bytes` byte, resta nei limiti.
/// Conta le parti come le ripeterebbe la copia, senza copiarle, e si ferma
/// appena sono troppe.
pub(super) fn copies_small<'a>(table: impl SomeTable<'a> + 'a, bytes: usize) -> bool {
    let most = allowed(bytes);
    let mut parts = 0usize;
    // Un elenco e non una funzione che richiama se stessa: le parti annidate
    // possono essere centinaia di migliaia.
    let mut open = vec![Open::Table(Box::new(table), 0)];
    while let Some(top) = open.last_mut() {
        let next = match top {
            Open::Table(table, at) => {
                *at += 1;
                table.get_field(*at - 1).map(|field| field.value)
            }
            Open::Array(array, at) => {
                *at += 1;
                array.get(*at - 1)
            }
        };
        let Some(value) = next else {
            open.pop();
            continue;
        };
        parts += 1;
        match value {
            FieldType::ResolvedOffset(offset) => {
                open.extend(offset.target.ok().map(|table| Open::Table(table, 0)));
            }
            FieldType::ArrayOffset(offset) => {
                parts += offset
                    .target
                    .ok()
                    .map_or(0, |array| enter(array, &mut open));
            }
            FieldType::Record(record) => open.push(Open::Table(Box::new(record), 0)),
            FieldType::Array(array) => parts += enter(array, &mut open),
            _ => {}
        }
        if parts > most {
            return false;
        }
    }
    true
}

/// Apre `array`; uno di soli numeri si conta tutto insieme, e rende quanti.
fn enter<'a>(array: Box<dyn SomeArray<'a> + 'a>, open: &mut Vec<Open<'a>>) -> usize {
    match array.get(0) {
        None => 0,
        Some(
            FieldType::ResolvedOffset(_)
            | FieldType::ArrayOffset(_)
            | FieldType::Record(_)
            | FieldType::Array(_),
        ) => {
            open.push(Open::Array(array, 0));
            0
        }
        Some(_) => array.len(),
    }
}

/// Se copiare i nomi di `name` resta nei limiti: ogni nome indica un pezzo di
/// testo, e tutti possono indicare lo stesso.
pub(super) fn names_copy_small(name: &Name) -> bool {
    let bytes: usize = name
        .name_record()
        .iter()
        .map(|record| usize::from(record.length()))
        .sum();
    bytes <= allowed(name.offset_data().len())
}
