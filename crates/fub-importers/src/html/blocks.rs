//! Struttura a blocchi della conversione HTML→Markdown: righe vuote fra i
//! blocchi, voci di elenco appena aperte, tabelle e citazioni (gemella delle
//! funzioni omonime in `apps/clipper/src/convert.js`).

use super::inline::{InlineState, LINE_ESCAPE};
use super::style::italic_marks;
use super::{MAX_LIST_INDENT, MAX_LIST_START};

/// Livelli di citazione oltre i quali il testo non rientra più: il segno `> `
/// si ripete per livello su ogni riga, e senza tetto pochi MiB di
/// `<blockquote>` annidati diventerebbero GB. Il testo resta intero.
const MAX_QUOTE_DEPTH: usize = 16;

/// Celle vuote che una conversione può aggiungere per `colspan` e `rowspan`:
/// oltre, le celle restano una dopo l'altra. Senza tetto pochi byte di pagina
/// diventerebbero milioni di celle.
const MAX_FILL: usize = 50_000;

/// Una cella: il suo tratto di `out` e quante colonne e righe occupa.
type Cell = (usize, usize, usize, usize);

/// Una tabella aperta. Le celle sono tratti di `out`, separati da righe vuote:
/// una tabella che non si può scrivere in Markdown resta così un seguito di
/// paragrafi, senza altro lavoro.
struct Table {
    start: usize,
    rows: Vec<Vec<Cell>>,
    /// Inizio, colonne e righe della cella aperta.
    cell: Option<(usize, usize, usize)>,
    /// Contiene un blocco che una cella Markdown non porta (titolo, codice,
    /// citazione, riga orizzontale, altra tabella): di solito impagina.
    layout: bool,
    /// Contenitori, rientro e cambi di rientro fuori dalla tabella: ciò che una
    /// cella lascia aperto finisce con lei.
    frames: usize,
    prefix: usize,
    marks: usize,
}

/// Un elenco aperto, anche di definizioni.
struct List {
    /// Il numero della prossima voce, se è numerato.
    next: Option<u64>,
    /// Lunghezza del rientro davanti ai segni.
    base: usize,
    /// Larghezza del segno dell'ultima voce: di tanto rientra il suo seguito.
    width: usize,
    /// Lunghezza di `out` all'inizio dell'ultimo termine, se c'è.
    term: Option<usize>,
}

/// Un contenitore aperto, citazione o elenco, e il rientro fuori da lui.
struct Frame {
    start: usize,
    list: Option<List>,
}

#[derive(Default)]
pub(super) struct Blocks {
    /// Indici in `out` dei blocchi di codice, che la pulizia non tocca.
    code: Vec<usize>,
    /// Cambi di rientro: indice in `out` e ciò che da lì apre ogni riga.
    marks: Vec<(usize, String)>,
    /// Ciò che apre una riga adesso: `> ` per le citazioni, spazi per le voci.
    prefix: String,
    frames: Vec<Frame>,
    /// Posti in `frames` degli elenchi e delle citazioni.
    lists: Vec<usize>,
    quotes: Vec<usize>,
    /// Lunghezza di `out` subito dopo il segno di una voce di elenco: finché
    /// non cresce, il primo blocco della voce resta sulla riga del segno.
    fresh_item: Option<usize>,
    /// La voce fresca è una casella sola, che finisce col suo blocco.
    lone_box: bool,
    /// Lunghezza di `out` subito dopo i `#` di un titolo ancora aperto.
    heading: Option<usize>,
    /// Lunghezza di `out` alla fine di un elenco: il testo che segue subito
    /// continuerebbe l'ultima voce.
    after_list: Option<usize>,
    /// Celle vuote ancora disponibili per `colspan` e `rowspan`.
    fill: usize,
    tables: Vec<Table>,
}

impl Blocks {
    pub(super) fn new() -> Self {
        Self {
            fill: MAX_FILL,
            ..Self::default()
        }
    }

    pub(super) fn in_fresh_item(&self, out: &[String]) -> bool {
        self.fresh_item == Some(out.len())
    }

    fn blank(out: &mut Vec<String>) {
        if out.last().is_some_and(|s| s != "\n\n") {
            out.push("\n\n".to_string());
        }
    }

    /// Riga vuota prima di un blocco che può stare sulla riga del segno.
    pub(super) fn open(&mut self, out: &mut Vec<String>) {
        if self.heading != Some(out.len()) {
            self.heading = None;
            if !self.in_fresh_item(out) {
                Self::blank(out);
            }
        }
    }

    /// Prima del testo: staccato dall'elenco appena finito.
    pub(super) fn before_text(&mut self, out: &mut Vec<String>) {
        if self.after_list.take() == Some(out.len()) {
            Self::blank(out);
        }
    }

    pub(super) fn heading_open(&mut self, out: &mut Vec<String>, level: usize) {
        self.heading = None;
        self.not_a_cell();
        self.open(out);
        out.push(format!("{} ", "#".repeat(level)));
        self.heading = Some(out.len());
    }

    /// Un titolo rimasto vuoto non lascia i suoi `#`.
    pub(super) fn heading_close(&mut self, out: &mut Vec<String>) {
        if self.heading.take() == Some(out.len()) {
            out.pop();
        } else {
            out.push("\n\n".to_string());
        }
    }

    /// Un titolo sta su una riga: dentro, un a capo è uno spazio.
    pub(super) fn in_heading(&self) -> bool {
        self.heading.is_some()
    }

    /// Da qui le righe cominciano con `prefix`.
    fn mark(&mut self, out: &[String]) {
        let last = self.marks.last().map_or("", |(_, prefix)| prefix.as_str());
        if last != self.prefix {
            self.marks.push((out.len(), self.prefix.clone()));
        }
    }

    /// Chiude i contenitori dal posto `keep` in poi.
    fn cut(&mut self, keep: usize) {
        self.frames.truncate(keep);
        for places in [&mut self.lists, &mut self.quotes] {
            while places.last().is_some_and(|&at| at >= keep) {
                places.pop();
            }
        }
    }

    /// Il primo contenitore che la cella aperta può chiudere.
    fn floor(&self) -> usize {
        self.tables.last().map_or(0, |table| table.frames)
    }

    fn list_place(&self) -> Option<usize> {
        self.lists.last().copied().filter(|&at| at >= self.floor())
    }

    /// Torna davanti ai segni dell'elenco più interno, chiudendo la voce.
    fn back_to_list(&mut self, out: &[String]) -> Option<usize> {
        let at = self.list_place()?;
        self.cut(at + 1);
        let base = self.frames[at].list.as_ref().map_or(0, |list| list.base);
        self.prefix.truncate(base);
        self.mark(out);
        Some(at)
    }

    /// Dopo il segno di una voce: il suo seguito rientra quanto il segno, fino
    /// al tetto di livelli.
    fn indent(&mut self, out: &[String], at: usize, width: usize) {
        let width = if self.lists.len() <= MAX_LIST_INDENT {
            width
        } else {
            0
        };
        if let Some(list) = self.frames[at].list.as_mut() {
            list.width = width;
        }
        self.prefix.push_str(&" ".repeat(width));
        self.mark(out);
    }

    /// Apre un elenco. Uno scritto fra due voci, e non dentro una, sta sotto la
    /// voce che lo precede.
    pub(super) fn list_open(&mut self, out: &mut Vec<String>, start: Option<u64>) {
        self.open(out);
        let outer = self.prefix.len();
        if let Some(list) = self
            .list_place()
            .and_then(|at| self.frames[at].list.as_ref())
        {
            if self.prefix.len() == list.base {
                self.prefix.push_str(&" ".repeat(list.width));
            }
        }
        self.lists.push(self.frames.len());
        self.frames.push(Frame {
            start: outer,
            list: Some(List {
                next: start,
                base: self.prefix.len(),
                width: 0,
                term: None,
            }),
        });
        self.mark(out);
    }

    pub(super) fn list_close(&mut self, out: &mut Vec<String>) {
        if let Some(at) = self.list_place() {
            self.prefix.truncate(self.frames[at].start);
            self.cut(at);
            self.mark(out);
        }
        self.item_close();
        out.push("\n".to_string());
        self.after_list = Some(out.len());
    }

    /// Apre una voce; vero se il suo elenco è oltre il tetto di livelli.
    pub(super) fn list_item(&mut self, out: &mut Vec<String>) -> bool {
        self.heading = None;
        let Some(at) = self.back_to_list(out) else {
            self.item(out, "\n- ".to_string());
            return false;
        };
        let marker = match self.frames[at].list.as_mut().and_then(|l| l.next.as_mut()) {
            Some(n) => {
                let marker = format!("{n}. ");
                *n = (*n + 1).min(MAX_LIST_START);
                marker
            }
            None => "- ".to_string(),
        };
        let width = marker.len();
        self.item(out, format!("\n{marker}"));
        self.indent(out, at, width);
        self.lists.len() > MAX_LIST_INDENT + 1
    }

    pub(super) fn list_item_close(&mut self, out: &[String]) {
        self.back_to_list(out);
        self.item_close();
    }

    pub(super) fn term_open(&mut self, out: &mut Vec<String>) {
        let at = self.back_to_list(out);
        self.open(out);
        if let Some(list) = at.and_then(|at| self.frames[at].list.as_mut()) {
            list.term = Some(out.len());
        }
    }

    /// Una definizione comincia con `: ` se ha un termine prima di sé.
    pub(super) fn definition_open(&mut self, out: &mut Vec<String>) {
        let at = self.back_to_list(out);
        self.open(out);
        let Some(at) = at else { return };
        let term = self.frames[at].list.as_ref().and_then(|list| list.term);
        if term.is_some_and(|term| out.len() > term) {
            self.item(out, ": ".to_string());
            self.indent(out, at, 2);
        }
    }

    pub(super) fn definition_close(&mut self, out: &mut Vec<String>) {
        self.close(out);
        self.back_to_list(out);
        self.item_close();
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
        self.heading = None;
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
        self.heading = None;
        self.not_a_cell();
        self.open(out);
        let start = self.prefix.len();
        self.quotes.push(self.frames.len());
        self.frames.push(Frame { start, list: None });
        if self.quotes.len() <= MAX_QUOTE_DEPTH {
            if self.in_fresh_item(out) {
                out.push("> ".to_string());
                self.fresh_item = Some(out.len());
            }
            self.prefix.push_str("> ");
        }
        self.mark(out);
    }

    pub(super) fn quote_close(&mut self, out: &mut Vec<String>) {
        self.standalone(out);
        let floor = self.floor();
        if let Some(at) = self.quotes.last().copied().filter(|&at| at >= floor) {
            self.prefix.truncate(self.frames[at].start);
            self.cut(at);
            self.mark(out);
        }
    }

    pub(super) fn table_open(&mut self, out: &mut Vec<String>) {
        self.heading = None;
        self.not_a_cell();
        self.open(out);
        self.tables.push(Table {
            start: out.len(),
            rows: Vec::new(),
            cell: None,
            layout: false,
            frames: self.frames.len(),
            prefix: self.prefix.len(),
            marks: self.marks.len(),
        });
    }

    /// Chiude la cella aperta, se c'è. Prima va chiamato `InlineState::block`,
    /// che chiude l'enfasi dentro la cella.
    pub(super) fn cell_close(&mut self, out: &mut Vec<String>) {
        if let Some(table) = self.tables.last_mut() {
            if let Some((start, across, down)) = table.cell.take() {
                if table.rows.is_empty() {
                    table.rows.push(Vec::new());
                }
                if let Some(row) = table.rows.last_mut() {
                    row.push((start, out.len(), across, down));
                }
                let (frames, prefix) = (table.frames, table.prefix);
                self.cut(frames);
                self.prefix.truncate(prefix);
                self.mark(out);
            }
        }
        self.open(out);
    }

    pub(super) fn row(&mut self, out: &mut Vec<String>) {
        self.cell_close(out);
        if let Some(table) = self.tables.last_mut() {
            table.rows.push(Vec::new());
        }
    }

    pub(super) fn cell_open(&mut self, out: &mut Vec<String>, across: usize, down: usize) {
        self.cell_close(out);
        if let Some(table) = self.tables.last_mut() {
            table.cell = Some((out.len(), across, down));
        }
    }

    /// Chiude la tabella più interna: con almeno due celle e senza blocchi che
    /// una cella non porta diventa una tabella Markdown con la prima riga per
    /// testata, larga quanto la riga più lunga (le celle in più di una riga
    /// sparirebbero). Il testo fuori dalle celle, come la didascalia, va prima.
    /// Il Markdown non unisce le celle: una che occupa più colonne o più righe
    /// lascia vuoti gli altri suoi posti, così le vicine restano sotto la loro
    /// testata.
    pub(super) fn table_close(&mut self, state: &mut InlineState, out: &mut Vec<String>) {
        self.cell_close(out);
        let Some(table) = self.tables.pop() else {
            return;
        };
        if table.layout || table.rows.iter().map(Vec::len).sum::<usize>() < 2 {
            return;
        }
        italic_marks(&mut out[table.start..]);
        let mut outside = String::new();
        let mut rows: Vec<Vec<String>> = Vec::new();
        let mut at = table.start;
        // Per colonna, le righe ancora occupate da una cella cominciata sopra.
        let mut busy: Vec<usize> = Vec::new();
        for row in &table.rows {
            let mut cells = Vec::with_capacity(row.len());
            if busy.len() > self.fill {
                busy.clear();
            }
            self.fill -= busy.len();
            for &(start, end, across, down) in row {
                while let Some(rows) = busy.get_mut(cells.len()).filter(|rows| **rows > 0) {
                    *rows -= 1;
                    cells.push(String::new());
                }
                outside.push_str(&out[at..start].concat());
                let column = cells.len();
                cells.push(cell_text(&out[start..end]));
                at = end;
                if across - 1 <= self.fill {
                    self.fill -= across - 1;
                    cells.resize(column + across, String::new());
                }
                if down > 1 && cells.len() <= self.fill {
                    self.fill -= cells.len();
                    busy.resize(busy.len().max(cells.len()), 0);
                    busy[column..cells.len()].fill(down);
                }
                for rows in busy.iter_mut().take(cells.len()).skip(column) {
                    *rows = rows.saturating_sub(1);
                }
            }
            for rows in busy.iter_mut().skip(cells.len()) {
                *rows = rows.saturating_sub(1);
            }
            if cells.iter().any(|cell| !cell.is_empty()) {
                rows.push(cells);
            }
        }
        outside.push_str(&out[at..].concat());
        out.truncate(table.start);
        self.marks.truncate(table.marks);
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
        italic_marks(&mut out);
        let mut lines = Lines::default();
        let mut marks = self.marks.into_iter().peekable();
        let mut code = self.code.into_iter().peekable();
        for (index, piece) in out.iter().enumerate() {
            while let Some((_, prefix)) = marks.next_if(|&(at, _)| at <= index) {
                lines.set_prefix(prefix);
            }
            if code.next_if_eq(&index).is_some() {
                lines.push_code(piece);
            } else {
                lines.push(piece);
            }
        }
        lines.end();
        lines.text
    }
}

/// Pulisce un tratto di Markdown fuori dai blocchi di codice in tempo lineare:
/// toglie spazi e tab in fondo a ogni riga, lascia al più una riga vuota di
/// seguito e scarta le righe vuote in testa e in coda al tratto, tenendo il
/// rientro iniziale delle righe non vuote. Gemella di `cleanStretch` in
/// `apps/clipper/src/convert.js`.
fn clean_stretch(stretch: &str) -> String {
    let mut out = String::with_capacity(stretch.len());
    let mut pending_blank = false;
    for line in stretch.split('\n') {
        let trimmed = line.trim_end_matches([' ', '\t']);
        if trimmed.is_empty() {
            if !out.is_empty() {
                pending_blank = true;
            }
            continue;
        }
        if !out.is_empty() {
            out.push('\n');
            if pending_blank {
                out.push('\n');
            }
        }
        pending_blank = false;
        out.push_str(trimmed);
    }
    out
}

/// Il testo di una cella su una riga sola: gli a capo diventano `<br />`, come
/// li scrive l'editor delle tabelle, e le barre non dividono la cella. Una
/// cella non apre blocchi: la barra che proteggeva l'inizio della riga cade.
fn cell_text(pieces: &[String]) -> String {
    pieces
        .iter()
        .filter(|piece| *piece != LINE_ESCAPE)
        .map(String::as_str)
        .collect::<String>()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("<br />")
        .replace('|', "\\|")
}

/// Le righe della nota: toglie spazi e tab in fondo, lascia al più una riga
/// vuota di seguito e nessuna ai bordi, e apre ogni riga col rientro dei suoi
/// contenitori. I blocchi di codice entrano come sono, fra due righe vuote.
#[derive(Default)]
struct Lines {
    text: String,
    prefix: String,
    line: String,
    line_prefix: String,
    /// Il rientro comune a tutto ciò che è passato dopo l'ultima riga: la riga
    /// vuota porta le sue citazioni, così due vicine non diventano una sola.
    gap: String,
    blank: bool,
}

impl Lines {
    fn set_prefix(&mut self, prefix: String) {
        let same = self
            .gap
            .bytes()
            .zip(prefix.bytes())
            .take_while(|(a, b)| a == b)
            .count();
        self.gap.truncate(same);
        self.prefix = prefix;
    }

    fn push(&mut self, piece: &str) {
        for (index, part) in piece.split('\n').enumerate() {
            if index > 0 {
                self.end();
            }
            if self.line.is_empty() {
                self.line_prefix.clone_from(&self.prefix);
            }
            self.line.push_str(part);
        }
    }

    fn end(&mut self) {
        let line = std::mem::take(&mut self.line);
        let line = line.trim_end_matches([' ', '\t']);
        if line.is_empty() {
            self.blank = true;
            return;
        }
        self.write(line);
    }

    fn write(&mut self, line: &str) {
        if !self.text.is_empty() {
            self.text.push('\n');
            if self.blank {
                push_blank_prefix(&mut self.text, &self.gap);
                self.text.push('\n');
            }
        }
        self.blank = false;
        self.text.push_str(&self.line_prefix);
        self.text.push_str(line);
        self.gap.clone_from(&self.line_prefix);
    }

    fn push_code(&mut self, code: &str) {
        for (index, part) in code.split('\n').enumerate() {
            if index == 0 {
                // Sulla riga del segno, se la voce comincia col codice.
                if self.line.is_empty() {
                    self.blank = true;
                    self.line_prefix.clone_from(&self.prefix);
                }
                let first = std::mem::take(&mut self.line) + part;
                self.write(&first);
                self.line_prefix.clone_from(&self.prefix);
            } else if part.is_empty() {
                self.text.push('\n');
                push_blank_prefix(&mut self.text, &self.prefix);
            } else {
                self.write(part);
            }
        }
        self.blank = true;
    }
}

/// Il rientro di una riga vuota: solo le citazioni, senza gli spazi delle voci.
fn push_blank_prefix(text: &mut String, prefix: &str) {
    if let Some(end) = prefix.rfind('>') {
        text.push_str(&prefix[..=end]);
        text.push(' ');
    }
}
