//! I segni che Word mette su righe, celle e paragrafi di una tabella con uno
//! stile (`w:cnfStyle`): dicono in quali parti dello stile stanno (la prima
//! riga, una fascia dispari…), e Word li ricalcola dal loro posto. Il codec li
//! tiene e li corregge dove non sono più veri, anche quelli che un file aveva
//! già sbagliati: due blocchi che differiscono soltanto lì sono lo stesso
//! blocco.

use std::sync::Arc;

use wordcraft_doc::{Block, Document, Part};

use crate::fidelity::each_paragraph;

fn marked(block: &Block) -> bool {
    let mut found = false;
    each_paragraph(block, &mut |paragraph| {
        found |= paragraph.props.cnf.is_some();
    });
    found || marked_rows(block)
}

fn marked_rows(block: &Block) -> bool {
    let Block::Table(table) = block else {
        return false;
    };
    table.rows.iter().any(|row| {
        row.props.cnf.is_some()
            || row
                .cells
                .iter()
                .any(|cell| cell.props.cnf.is_some() || cell.blocks.iter().any(|b| marked_rows(b)))
    })
}

fn strip(block: &mut Block) {
    match block {
        Block::Para(paragraph) => {
            paragraph.props.cnf = None;
            paragraph.touch();
        }
        Block::Table(table) => {
            for row in &mut table.rows {
                row.props.cnf = None;
                for cell in &mut row.cells {
                    cell.props.cnf = None;
                    strip_all(&mut cell.blocks);
                }
            }
        }
    }
}

fn strip_all(blocks: &mut [Arc<Block>]) {
    for block in blocks {
        if marked(block) {
            strip(Arc::make_mut(block));
        }
    }
}

/// Toglie i segni da tutto il documento.
pub(crate) fn forget(document: &mut Document) {
    strip_all(&mut document.body);
    for part in document.parts.values_mut() {
        strip_all(&mut part.blocks);
    }
}

/// Lo stesso blocco, salvo i segni.
pub(crate) fn same_block(a: &Block, b: &Block) -> bool {
    if a == b {
        return true;
    }
    if !marked(a) && !marked(b) {
        return false;
    }
    let (mut a, mut b) = (a.clone(), b.clone());
    strip(&mut a);
    strip(&mut b);
    a == b
}

/// La stessa storia, salvo i segni.
pub(crate) fn same_part(a: Option<&Part>, b: Option<&Part>) -> bool {
    if a == b {
        return true;
    }
    let (Some(a), Some(b)) = (a, b) else {
        return false;
    };
    if !a.blocks.iter().chain(&b.blocks).any(|block| marked(block)) {
        return false;
    }
    let (mut a, mut b) = (a.clone(), b.clone());
    strip_all(&mut a.blocks);
    strip_all(&mut b.blocks);
    a == b
}
