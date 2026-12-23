//! Un conto con la sua forma, singolare o plurale: la regola che le viste
//! condividono per le righe come «e altre 3 note». Non nomina nessuna feature.

use fub_abi::text::{Arg, Text};

/// `one` per una cosa sola, `many` (col conto in `{count}`) per tutte le
/// altre (UX-031).
pub(crate) fn counted(one: &str, many: &str, count: usize) -> Text {
    if count == 1 {
        Text::key(one)
    } else {
        let count = i64::try_from(count).unwrap_or(i64::MAX);
        Text::message(many, vec![Arg::int("count", count)])
    }
}
