//! Struttura a blocchi della conversione HTML→Markdown: righe vuote fra i
//! blocchi, voci di elenco appena aperte, tabelle e citazioni (gemella delle
//! funzioni omonime in `apps/clipper/src/convert.js`).

use super::{clean_stretch, inline::InlineState};

/// Livelli di citazione oltre i quali il testo non rientra più: il segno `> `
/// si ripete per livello su ogni riga, e senza tetto pochi MiB di
/// `<blockquote>` annidati diventerebbero GB. Il testo resta intero.
const MAX_QUOTE_DEPTH: usize = 16;

/// Una tabella aperta. Le celle sono tratti di `out`, separati da righe vuote:
/// una tabella che non si può scrivere in Markdown resta così un seguito di
/// paragrafi, senza altro lavoro.
struct Table {
    start: usize,
    rows: Vec<Vec<(usize, usize)>>,
    cell: Option<usize>,
    /// Contiene un blocco che una cella Markdown non porta (titolo, codice,
    /// citazione, riga orizzontale, altra tabella): di solito impagina.
    layout: bool,
}

#[derive(Default)]
pub(super) struct Blocks {
    /// Indici in `out` dei blocchi di codice, che la pulizia non tocca.
    code: Vec<usize>,
    /// Cambi di livello delle citazioni: indice in `out` e livello da lì in poi.
    quotes: Vec<(usize, usize)>,
    quote_depth: usize,
    /// Lunghezza di `out` subito dopo il segno di una voce di elenco: finché
    /// non cresce, il primo blocco della voce resta sulla riga del segno.
    fresh_item: Option<usize>,
    /// La voce fresca è una casella sola, che finisce col suo blocco.
    lone_box: bool,
    tables: Vec<Table>,
}

impl Blocks {
    fn in_fresh_item(&self, out: &[String]) -> bool {
        self.fresh_item == Some(out.len())
    }

    fn blank(out: &mut Vec<String>) {
        if out.last().is_some_and(|s| s != "\n\n") {
            out.push("\n\n".to_string());
        }
    }

    /// Riga vuota prima di un blocco che può stare sulla riga del segno.
    pub(super) fn open(&self, out: &mut Vec<String>) {
        if !self.in_fresh_item(out) {
            Self::blank(out);
        }
    }

    /// Riga vuota dopo un blocco; un blocco vuoto non stacca la sua voce.
    pub(super) fn close(&mut self, out: &mut Vec<String>) {
        if !self.in_fresh_item(out) || self.lone_box {
            self.item_close();
            out.push("\n\n".to_string());
        }
    }

    /// Dopo una voce rimasta vuota il blocco seguente non è suo.
    pub(super) fn item_close(&mut self) {
        self.fresh_item = None;
        self.lone_box = false;
    }

    pub(super) fn item(&mut self, out: &mut Vec<String>, marker: String) {
        out.push(marker);
        self.fresh_item = Some(out.len());
        self.lone_box = false;
    }

    /// Una casella da spuntare: in testa a una voce ne prende il segno, a
    /// inizio riga apre una voce sua, in mezzo al testo resta fra quadre.
    pub(super) fn checkbox(
        &mut self,
        state: &mut InlineState,
        out: &mut Vec<String>,
        checked: bool,
    ) {
        let mark = if checked { "[x] " } else { "[ ] " };
        if self.in_fresh_item(out) {
            self.item(out, mark.to_string());
        } else if out.last().is_none_or(|s| s.ends_with('\n')) {
            state.block(out);
            self.item(out, format!("- {mark}"));
            self.lone_box = true;
        } else {
            state.inline(out, mark.trim_end().to_string());
            state.pending_space = true;
        }
    }

    /// Un blocco che non sta sulla riga di una voce né in una cella.
    pub(super) fn standalone(&mut self, out: &mut Vec<String>) {
        Self::blank(out);
        self.not_a_cell();
    }

    pub(super) fn not_a_cell(&mut self) {
        if let Some(table) = self.tables.last_mut() {
            table.layout = true;
        }
    }

    pub(super) fn code_block(&mut self, out: &mut Vec<String>, piece: String) {
        self.code.push(out.len());
        out.push(piece);
        out.push("\n\n".to_string());
    }

    pub(super) fn quote_open(&mut self, out: &mut Vec<String>) {
        self.standalone(out);
        self.quote_depth += 1;
        self.quotes.push((out.len(), self.quote_depth));
    }

    pub(super) fn quote_close(&mut self, out: &mut Vec<String>) {
        self.standalone(out);
        if self.quote_depth > 0 {
            self.quote_depth -= 1;
            self.quotes.push((out.len(), self.quote_depth));
        }
    }

    pub(super) fn table_open(&mut self, out: &mut Vec<String>) {
        self.standalone(out);
        self.tables.push(Table {
            start: out.len(),
            rows: Vec::new(),
            cell: None,
            layout: false,
        });
    }

    /// Chiude la cella aperta, se c'è. Prima va chiamato `InlineState::block`,
    /// che chiude l'enfasi dentro la cella.
    pub(super) fn cell_close(&mut self, out: &mut Vec<String>) {
        if let Some(table) = self.tables.last_mut() {
            if let Some(start) = table.cell.take() {
                if table.rows.is_empty() {
                    table.rows.push(Vec::new());
                }
                if let Some(row) = table.rows.last_mut() {
                    row.push((start, out.len()));
                }
            }
        }
        Self::blank(out);
    }

    pub(super) fn row(&mut self, out: &mut Vec<String>) {
        self.cell_close(out);
        if let Some(table) = self.tables.last_mut() {
            table.rows.push(Vec::new());
        }
    }

    pub(super) fn cell_open(&mut self, out: &mut Vec<String>) {
        self.cell_close(out);
        if let Some(table) = self.tables.last_mut() {
            table.cell = Some(out.len());
        }
    }

    /// Chiude la tabella più interna: con almeno due celle e senza blocchi che
    /// una cella non porta diventa una tabella Markdown con la prima riga per
    /// testata, larga quanto la riga più lunga (le celle in più di una riga
    /// sparirebbero). Il testo fuori dalle celle, come la didascalia, va prima.
    pub(super) fn table_close(&mut self, state: &mut InlineState, out: &mut Vec<String>) {
        self.cell_close(out);
        let Some(table) = self.tables.pop() else {
            return;
        };
        if table.layout || table.rows.iter().map(Vec::len).sum::<usize>() < 2 {
            return;
        }
        let mut outside = String::new();
        let mut rows: Vec<Vec<String>> = Vec::new();
        let mut at = table.start;
        for row in &table.rows {
            let mut cells = Vec::with_capacity(row.len());
            for &(start, end) in row {
                outside.push_str(&out[at..start].concat());
                cells.push(cell_text(&out[start..end].concat()));
                at = end;
            }
            if cells.iter().any(|cell| !cell.is_empty()) {
                rows.push(cells);
            }
        }
        outside.push_str(&out[at..].concat());
        out.truncate(table.start);
        state.forget_positions();
        self.fresh_item = None;
        let outside = clean_stretch(&outside);
        if !outside.is_empty() {
            out.push(outside);
            out.push("\n\n".to_string());
        }
        let width = rows.iter().map(Vec::len).max().unwrap_or(0);
        if width == 0 {
            return;
        }
        rows[0].resize(width, String::new());
        let mut text = String::new();
        for (index, row) in rows.iter().enumerate() {
            text.push_str(&format!("| {} |\n", row.join(" | ")));
            if index == 0 {
                text.push_str(&format!("|{}\n", " --- |".repeat(width)));
            }
        }
        out.push(text);
        out.push("\n\n".to_string());
    }

    /// Chiude le tabelle rimaste aperte e unisce i pezzi: pulisce solo i
    /// tratti fra i blocchi di codice, che entrano così come sono, e mette i
    /// segni di citazione sulle righe del solo testo citato.
    pub(super) fn finish(mut self, state: &mut InlineState, mut out: Vec<String>) -> String {
        while !self.tables.is_empty() {
            self.table_close(state, &mut out);
        }
        let mut md = Joined::default();
        let mut quotes = self.quotes.into_iter().peekable();
        let mut start = 0usize;
        for code in self.code.into_iter().chain([out.len()]) {
            while let Some((at, depth)) = quotes.next_if(|&(at, _)| at <= code) {
                md.push(&clean_stretch(&out[start..at].concat()));
                md.set_depth(depth);
                start = at;
            }
            md.push(&clean_stretch(&out[start..code].concat()));
            if let Some(block) = out.get(code) {
                md.push(block);
            }
            start = code + 1;
        }
        md.text
    }
}

/// Il testo di una cella su una riga sola: gli a capo diventano `<br />`, come
/// li scrive l'editor delle tabelle, e le barre non dividono la cella.
fn cell_text(raw: &str) -> String {
    raw.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("<br />")
        .replace('|', "\\|")
}

/// I tratti già puliti, uniti da una riga vuota.
#[derive(Default)]
struct Joined {
    text: String,
    depth: usize,
    /// Livello più basso visto dopo l'ultimo tratto: la riga vuota porta quello,
    /// così due citazioni vicine non diventano una sola.
    gap: usize,
}

impl Joined {
    fn set_depth(&mut self, depth: usize) {
        self.depth = depth.min(MAX_QUOTE_DEPTH);
        self.gap = self.gap.min(self.depth);
    }

    fn push(&mut self, part: &str) {
        if part.is_empty() {
            return;
        }
        if !self.text.is_empty() {
            self.text.push('\n');
            self.text.push_str(&"> ".repeat(self.gap));
            self.text.push('\n');
        }
        let prefix = "> ".repeat(self.depth);
        for (index, line) in part.split('\n').enumerate() {
            if index > 0 {
                self.text.push('\n');
            }
            self.text.push_str(&prefix);
            self.text.push_str(line);
        }
        self.gap = self.depth;
    }
}
