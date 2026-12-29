//! I commenti dentro il valore di una chiave che si riscrive.
//!
//! La toppa riscrive il valore dal modello, che i commenti non li ha: qui si
//! rimettono accanto alla riga che avevano. Un commento non cambia l'albero
//! YAML, e la rilettura finale della toppa lo controlla comunque.

use serde_json::Value;

use super::{code_of, comment_of, content, indent_of, is_blank, is_comment, Doc};

/// Rimette in `rows` (la chiave e il suo valore come li scrive `render_key`) i
/// commenti che il valore aveva nelle righe `lines` del file. `col` è la
/// colonna della chiave.
pub(super) fn keep_comments(
    rows: &mut Vec<String>,
    doc: &Doc<'_>,
    lines: std::ops::Range<usize>,
    value: &Value,
    col: usize,
) {
    if !keep_item_comments(rows, doc, lines.clone(), value, col) {
        keep_nested_comments(rows, doc, lines);
    }
}

/// Una voce di una lista di scalari scritta nel file: il suo valore, le righe
/// di commento sopra (con le righe vuote fra loro e la voce) e il commento in
/// coda alla sua riga.
struct ItemComments {
    value: Value,
    above: Vec<String>,
    inline: String,
}

/// Se la riga apre un testo su più righe (`value: |-`): lì sotto un `#` è testo.
/// Un valore che finisce con una parola come `>10` non lo apre.
fn opens_block_text(code: &str) -> bool {
    let mut words = code.split_whitespace().rev();
    let Some(mark) = words.next().and_then(|last| last.strip_prefix(['|', '>'])) else {
        return false;
    };
    mark.len() <= 2
        && mark.chars().all(|c| matches!(c, '+' | '-' | '1'..='9'))
        && words.next().is_none_or(|before| {
            before == "-" || before.ends_with(':') || before.starts_with(['!', '&'])
        })
}

/// Le voci della lista di scalari scritta nelle righe `lines`, coi loro
/// commenti. `None` se le righe non sono soltanto voci di una riga, commenti e
/// righe vuote (una lista di mappe, un valore su più righe): allora non si
/// prova a riconoscere niente.
fn scalar_items(doc: &Doc<'_>, lines: std::ops::Range<usize>) -> Option<Vec<ItemComments>> {
    let mut items = Vec::new();
    let mut above = Vec::new();
    for index in lines {
        let text = content(doc.lines[index]);
        if is_blank(text) {
            // Un commento staccato da una riga vuota (il titolo di un gruppo
            // di colonne) va con la voce sotto, riga vuota compresa: si sposta
            // con lei invece di sparire. Una riga vuota senza commento sopra
            // non si tiene, come prima della riscrittura.
            if !above.is_empty() {
                above.push(String::new());
            }
            continue;
        }
        if is_comment(text) {
            above.push(text.trim_start().to_string());
            continue;
        }
        let rest = text.trim_start().strip_prefix("- ")?;
        let code = code_of(rest).trim();
        if opens_block_text(code) {
            return None;
        }
        let value: Value = serde_yaml_ng::from_str(code).ok()?;
        if value.is_array() || value.is_object() {
            return None;
        }
        items.push(ItemComments {
            value,
            above: std::mem::take(&mut above),
            inline: comment_of(rest).to_string(),
        });
    }
    Some(items)
}

/// Una lista di scalari riscritta (`order` con una colonna spostata) rimette
/// accanto a ogni voce i commenti che aveva nel file: le righe di commento
/// subito sopra e quello in coda. La voce si riconosce dal valore, non dal
/// posto; una voce tolta si porta via i suoi. `rows` è la chiave seguita da
/// una riga per voce, come la scrive `render_key`. Falso se la forma non è
/// questa: allora `rows` non è cambiato.
fn keep_item_comments(
    rows: &mut Vec<String>,
    doc: &Doc<'_>,
    lines: std::ops::Range<usize>,
    value: &Value,
    col: usize,
) -> bool {
    let Value::Array(values) = value else {
        return false;
    };
    if rows.len() != values.len() + 1 || values.iter().any(|v| v.is_array() || v.is_object()) {
        return false;
    }
    let Some(mut old) = scalar_items(doc, lines) else {
        return false;
    };
    let indent = " ".repeat(col + 2);
    let mut out = vec![rows[0].clone()];
    for (row, value) in rows[1..].iter().zip(values) {
        match old.iter().position(|item| &item.value == value) {
            Some(found) => {
                let item = old.remove(found);
                out.extend(item.above.into_iter().map(|line| {
                    if line.is_empty() {
                        line
                    } else {
                        format!("{indent}{line}")
                    }
                }));
                out.push(format!("{row}{}", item.inline));
            }
            None => out.push(row.clone()),
        }
    }
    *rows = out;
    true
}

/// Una riga di un valore annidato (`sort`, `filters`, `fub`), con ciò che le sta
/// sotto e i commenti che porta.
struct Row {
    /// Il suo posto fra le righe di contenuto del valore.
    at: usize,
    /// Che cosa dice la riga da sola: una voce di lista o una coppia.
    says: Value,
    /// Che cosa dice con le righe sotto: `condition: {…}` su una riga e la
    /// stessa condizione distesa su più righe sono uguali.
    whole: Value,
    above: Vec<String>,
    inline: String,
    under: Vec<Row>,
}

impl Row {
    fn is_item(&self) -> bool {
        self.says.is_array()
    }

    /// Il nome della coppia, fuori dalle liste.
    fn name(&self) -> Option<&String> {
        self.says.as_object()?.keys().next()
    }

    /// La riga da sola basta a riconoscere la voce: `- key: prop.data` sì,
    /// `- condition:` no.
    fn tells(&self) -> bool {
        match self.says.get(0) {
            Some(Value::Object(pair)) => pair.values().all(|value| !value.is_null()),
            Some(value) => !value.is_null(),
            None => false,
        }
    }
}

/// Le righe `texts` di un valore annidato, come albero. `None` se una non si
/// legge da sola (un testo su più righe): lì un `#` può essere testo, e non si
/// prova a riconoscere niente.
fn nested_rows(texts: &[&str]) -> Option<Vec<Row>> {
    struct Line {
        depth: usize,
        text: usize,
        says: Value,
        above: Vec<String>,
        inline: String,
    }
    let mut lines = Vec::new();
    let mut above = Vec::new();
    for (index, text) in texts.iter().enumerate() {
        if is_blank(text) {
            if !above.is_empty() {
                above.push(String::new());
            }
            continue;
        }
        if is_comment(text) {
            above.push(text.trim_start().to_string());
            continue;
        }
        let code = code_of(text).trim();
        if opens_block_text(code) {
            return None;
        }
        let says: Value = serde_yaml_ng::from_str(code).ok()?;
        if !says.is_array() && !says.is_object() {
            return None;
        }
        lines.push(Line {
            // Una lista può stare alla stessa colonna della chiave che la apre:
            // il trattino vale mezzo rientro in più.
            depth: indent_of(text) * 2 + usize::from(says.is_array()),
            text: index,
            says,
            above: std::mem::take(&mut above),
            inline: comment_of(text).to_string(),
        });
    }
    fn tree(texts: &[&str], lines: &[Line], base: usize) -> Option<Vec<Row>> {
        let mut rows = Vec::new();
        let mut at = 0;
        while at < lines.len() {
            let line = &lines[at];
            let next = (at + 1..lines.len())
                .find(|&next| lines[next].depth <= line.depth)
                .unwrap_or(lines.len());
            let whole = texts[line.text..=lines[next - 1].text].join("\n");
            rows.push(Row {
                at: base + at,
                says: line.says.clone(),
                whole: serde_yaml_ng::from_str(&whole).ok()?,
                above: line.above.clone(),
                inline: line.inline.clone(),
                under: tree(texts, &lines[at + 1..next], base + at + 1)?,
            });
            at = next;
        }
        Some(rows)
    }
    tree(texts, &lines, 0)
}

/// Chi eredita da chi: per ogni riga di `new` che ne ritrova una di `old`, i
/// commenti di quella, al suo posto in `heirs`.
///
/// Una coppia si riconosce dal nome. Una voce di lista da ciò che dice, anche
/// spostata; poi dalla sua prima riga; poi dal posto, se la voce prima è la
/// stessa e questa è nuova: è una voce cambiata. Una tolta porta via i suoi.
fn inherit<'r>(old: &'r [Row], new: &[Row], heirs: &mut [Option<&'r Row>]) {
    let mut went: Vec<Option<usize>> = vec![None; old.len()];
    let mut taken = vec![false; new.len()];
    let same: [fn(&Row, &Row) -> bool; 2] = [
        |a, b| match (a.name(), b.name()) {
            (None, None) => a.whole == b.whole,
            (a, b) => a == b,
        },
        |a, b| a.is_item() && a.tells() && a.says == b.says,
    ];
    for same in same {
        for (from, row) in old.iter().enumerate() {
            if went[from].is_none() {
                went[from] = (0..new.len()).find(|&to| !taken[to] && same(row, &new[to]));
                if let Some(to) = went[from] {
                    taken[to] = true;
                }
            }
        }
    }
    for from in 0..old.len() {
        if went[from].is_none() && old[from].is_item() {
            let to = match from.checked_sub(1) {
                None => Some(0),
                Some(before) => went[before].map(|to| to + 1),
            };
            went[from] = to.filter(|&to| to < new.len() && !taken[to] && new[to].is_item());
            if let Some(to) = went[from] {
                taken[to] = true;
            }
        }
    }
    for (row, to) in old.iter().zip(went) {
        if let Some(to) = to {
            heirs[new[to].at] = Some(row);
            inherit(&row.under, &new[to].under, heirs);
        }
    }
}

/// Il valore riscritto ha mappe, o liste di mappe: ogni riga di prima ritrova la
/// sua ([`inherit`]) e le rende i commenti.
fn keep_nested_comments(rows: &mut Vec<String>, doc: &Doc<'_>, lines: std::ops::Range<usize>) {
    let texts: Vec<&str> = lines.map(|index| content(doc.lines[index])).collect();
    let Some(old) = nested_rows(&texts) else {
        return;
    };
    let texts: Vec<&str> = rows[1..].iter().map(String::as_str).collect();
    let Some(new) = nested_rows(&texts) else {
        return;
    };
    let mut heirs = vec![None; texts.len()];
    inherit(&old, &new, &mut heirs);
    let mut out = vec![rows[0].clone()];
    for (row, from) in rows[1..].iter().zip(heirs) {
        let Some(from) = from else {
            out.push(row.clone());
            continue;
        };
        let indent = &row[..indent_of(row)];
        out.extend(from.above.iter().map(|line| {
            if line.is_empty() {
                String::new()
            } else {
                format!("{indent}{line}")
            }
        }));
        out.push(format!("{row}{}", from.inline));
    }
    *rows = out;
}
