//! Un posto del testo attraverso una modifica: il motore non lo sposta, e qui si
//! ritrova confrontando la storia com'era e com'è. I blocchi non toccati sono gli
//! stessi in memoria: si confronta il testo soltanto dove è cambiato.

use std::sync::Arc;

use wordcraft_doc::{Block, Blocks, Table};

/// Dove sta adesso, in `new`, il posto `(path, off)` di `old`. Se il testo intorno
/// non c'è più, dove la modifica comincia.
pub(crate) fn carry(old: &Blocks, new: &Blocks, path: &[u32], off: usize) -> (Vec<u32>, usize) {
    let Some((first, rest)) = path.split_first() else {
        return (vec![0], 0);
    };
    let at = *first as usize;
    let same = |(a, b): &(&Arc<Block>, &Arc<Block>)| Arc::ptr_eq(a, b) || a == b;
    let head = old.iter().zip(new).take_while(same).count();
    if at < head {
        return (path.to_vec(), off);
    }
    let room = old.len().min(new.len()) - head;
    let back = old.iter().rev().zip(new.iter().rev());
    let tail = back.take(room).take_while(same).count();
    if at >= old.len() - tail {
        let mut path = path.to_vec();
        path[0] = (at + new.len() - old.len()) as u32;
        return (path, off);
    }
    let was = &old[head..old.len() - tail];
    let now = &new[head..new.len() - tail];
    if let ([row, cell, inner @ ..], true) = (rest, was.len() == now.len()) {
        // La stessa tabella, con le stesse celle: è cambiato ciò che c'è dentro.
        if let Some((a, b)) = cells(&was[at - head], &now[at - head], *row, *cell) {
            let (inner, off) = carry(a, b, inner, off);
            return ([&[*first, *row, *cell], inner.as_slice()].concat(), off);
        }
    }
    let inside = if rest.is_empty() { off } else { 0 };
    let start: usize = was[..at - head].iter().map(|b| text(b).len() + 1).sum();
    let mut left = through(&joined(was), &joined(now), start + inside);
    for (i, block) in now.iter().enumerate() {
        let len = text(block).len();
        if left <= len {
            return into(block, head + i, left);
        }
        left -= len + 1;
    }
    // Tolto con tutto il suo paragrafo: comincia quello dopo, o finisce quello prima.
    match (new.get(head), head.checked_sub(1)) {
        (Some(block), _) => into(block, head, 0),
        (None, Some(last)) => into(&new[last], last, text(&new[last]).len()),
        (None, None) => (vec![0], 0),
    }
}

/// Le due versioni di una cella, se le tabelle hanno le stesse righe e celle.
fn cells<'a>(a: &'a Block, b: &'a Block, row: u32, cell: u32) -> Option<(&'a Blocks, &'a Blocks)> {
    let (a, b) = (a.as_table()?, b.as_table()?);
    let sizes = |t: &Table| t.rows.iter().map(|r| r.cells.len()).collect::<Vec<_>>();
    if sizes(a) != sizes(b) {
        return None;
    }
    let get = |t: &'a Table| {
        let row = t.rows.get(row as usize)?;
        Some(&row.cells.get(cell as usize)?.blocks)
    };
    Some((get(a)?, get(b)?))
}

/// Il testo di un blocco; una tabella vale un carattere.
fn text(block: &Block) -> &str {
    block.as_para().map_or("\u{1}", |p| &p.text)
}

fn joined(blocks: &[Arc<Block>]) -> String {
    let texts: Vec<&str> = blocks.iter().map(|b| text(b)).collect();
    texts.join("\n")
}

/// Il posto `off` del blocco `i`; dentro una tabella, il suo primo paragrafo.
fn into(block: &Block, i: usize, off: usize) -> (Vec<u32>, usize) {
    let Some(table) = block.as_table() else {
        return (vec![i as u32], off);
    };
    let first = table.rows.first().and_then(|r| r.cells.first());
    match first.and_then(|c| c.blocks.first()) {
        Some(block) => {
            let (inner, off) = into(block, 0, 0);
            ([&[i as u32, 0, 0], inner.as_slice()].concat(), off)
        }
        None => (vec![i as u32], 0),
    }
}

/// Il posto `at` del testo `old` nel testo `new`: l'inizio e la fine uguali lo
/// portano con sé, in mezzo vale dove cominciano a essere diversi.
fn through(old: &str, new: &str, at: usize) -> usize {
    let pairs = old.chars().zip(new.chars());
    let start: usize = pairs
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .sum();
    if at <= start {
        return at;
    }
    let pairs = old[start..].chars().rev().zip(new[start..].chars().rev());
    let end: usize = pairs
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .sum();
    if at >= old.len() - end {
        at + new.len() - old.len()
    } else {
        start
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wordcraft_doc::{para_block, Cell, Paragraph, Row};

    fn story(texts: &[&str]) -> Blocks {
        let para = |text: &&str| {
            let mut para = Paragraph::new();
            para.text = (*text).to_owned();
            para_block(para)
        };
        texts.iter().map(para).collect()
    }

    fn table(texts: &[&str]) -> Arc<Block> {
        let cell = |text: &&str| Cell {
            blocks: story(&[*text]),
            ..Cell::empty()
        };
        Arc::new(Block::Table(Table {
            rows: vec![Row {
                cells: texts.iter().map(cell).collect(),
                ..Row::default()
            }],
            ..Table::default()
        }))
    }

    #[test]
    fn a_place_follows_the_text_around_it() {
        let old = story(&["uno", "due", "è tre", "due"]);
        for (new, path, off) in [
            // Tre a capo in cima, e un paragrafo tolto prima.
            (vec!["", "", "", "uno", "due", "è tre", "due"], 5, 3),
            (vec!["due", "è tre", "due"], 1, 3),
            // Scritto prima e dopo, nello stesso paragrafo.
            (vec!["uno", "due", "così è tre", "due"], 2, 9),
            (vec!["uno", "due", "è tre quattro", "due"], 2, 3),
            // Il paragrafo diviso, unito a quello prima, tolto.
            (vec!["uno", "due", "è", " tre", "due"], 3, 1),
            (vec!["uno", "dueè tre", "due"], 1, 6),
            (vec!["uno", "due", "due"], 2, 0),
            (vec!["uno", "due"], 1, 3),
            (vec![], 0, 0),
        ] {
            let (to, at) = carry(&old, &story(&new), &[2], 3);
            assert_eq!((to, at), (vec![path], off), "{new:?}");
        }
    }

    #[test]
    fn a_place_in_a_cell_follows_the_cell() {
        let mut old = story(&["uno"]);
        old.push(table(&["prima", "seconda"]));
        let mut new = story(&["", "uno"]);
        new.push(old[1].clone());
        assert_eq!(carry(&old, &new, &[1, 0, 1, 0], 4), (vec![2, 0, 1, 0], 4));
        new = story(&["uno"]);
        new.push(table(&["cambiata", "la seconda"]));
        assert_eq!(carry(&old, &new, &[1, 0, 1, 0], 4), (vec![1, 0, 1, 0], 7));
        // Tolta la tabella, il paragrafo che resta.
        assert_eq!(
            carry(&old, &story(&["uno"]), &[1, 0, 1, 0], 4),
            (vec![0], 3)
        );
    }
}
