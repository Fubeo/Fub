//! Stato inline della conversione HTML→Markdown: spazi in sospeso, segni di
//! enfasi aperti o pendenti e raccolta del codice in linea.

use super::esc_text;

/// Stato degli spazi, dei segni di enfasi pendenti e del codice in linea
/// durante la conversione in Markdown (gemello delle funzioni omonime in
/// `apps/clipper/src/convert.js`).
pub(super) struct InlineState {
    pub(super) pending_space: bool,
    depth: [usize; 4],
    pending: Vec<&'static str>,
    opened: Vec<&'static str>,
    /// Numero di segni di chiusura consecutivi appena scritti in fondo a `out`.
    closers: usize,
    /// Lunghezza di `out` subito dopo le chiusure contate in `closers`.
    closers_end: usize,
    pub(super) code_depth: usize,
    code_text: String,
    /// Testo senza recinto, pezzo esatto e lunghezza di `out` dell'ultimo
    /// tratto di codice emesso, per fondere due tratti contigui in uno solo.
    last_code_text: String,
    last_code_piece: String,
    last_code_end: usize,
}

impl InlineState {
    pub(super) fn new() -> Self {
        Self {
            pending_space: false,
            depth: [0; 4],
            pending: Vec::new(),
            opened: Vec::new(),
            closers: 0,
            closers_end: 0,
            code_depth: 0,
            code_text: String::new(),
            last_code_text: String::new(),
            last_code_piece: String::new(),
            last_code_end: 0,
        }
    }

    fn marker_slot(marker: &str) -> usize {
        match marker {
            "**" => 0,
            "_" => 1,
            "~~" => 2,
            "==" => 3,
            _ => unreachable!("segno di enfasi sconosciuto: {marker}"),
        }
    }

    /// Scrive le chiusure di `markers` in ordine inverso prima di eventuali a
    /// capo forzati (`"  \n"`) in coda a `out`. Quando le accoda in fondo
    /// aggiorna `closers` e `closers_end`; quando le inserisce prima di un a
    /// capo azzera il conteggio.
    fn write_closers(&mut self, out: &mut Vec<String>, markers: &[&'static str]) {
        if markers.is_empty() {
            return;
        }
        let mut at = out.len();
        while at > 0 && out[at - 1] == "  \n" {
            at -= 1;
        }
        let closers = markers.iter().rev().map(|&m| m.to_string());
        if at == out.len() {
            if out.len() == self.closers_end {
                self.closers += markers.len();
            } else {
                self.closers = markers.len();
            }
            out.extend(closers);
            self.closers_end = out.len();
        } else {
            out.splice(at..at, closers);
            self.closers = 0;
        }
    }

    /// Emette il codice in linea raccolto in `code_text`, spostando fuori gli
    /// spazi ai bordi e scegliendo un recinto più lungo di ogni serie di
    /// backtick nel testo. Se il pezzo precedente in coda a `out` è l'ultimo
    /// tratto di codice scritto, li fonde in un tratto solo.
    pub(super) fn emit_code(&mut self, out: &mut Vec<String>) {
        if self.code_text.is_empty() {
            return;
        }
        let raw = std::mem::take(&mut self.code_text);
        let starts_space = raw.starts_with(' ');
        let ends_space = raw.ends_with(' ');
        let text = raw.trim_matches(' ');
        if text.is_empty() {
            self.pending_space = true;
            return;
        }
        if starts_space {
            self.pending_space = true;
        }
        self.flush(out);
        let text = if out.len() == self.last_code_end
            && out.last().is_some_and(|s| *s == self.last_code_piece)
        {
            out.pop();
            let mut joined = std::mem::take(&mut self.last_code_text);
            joined.push_str(text);
            joined
        } else {
            text.to_string()
        };
        let (mut max_run, mut run) = (0usize, 0usize);
        for b in text.bytes() {
            if b == b'`' {
                run += 1;
                max_run = max_run.max(run);
            } else {
                run = 0;
            }
        }
        let fence = "`".repeat(max_run + 1);
        let pad = if text.starts_with('`') || text.ends_with('`') {
            " "
        } else {
            ""
        };
        let piece = format!("{fence}{pad}{text}{pad}{fence}");
        out.push(piece.clone());
        self.last_code_text = text;
        self.last_code_piece = piece;
        self.last_code_end = out.len();
        self.pending_space = ends_space;
    }

    /// Scarica l'eventuale spazio in sospeso e i segni pendenti; se un segno
    /// riapre subito una chiusura appena scritta in coda a `out`, la rimuove
    /// invece di scrivere segni doppi.
    fn flush(&mut self, out: &mut Vec<String>) {
        self.emit_code(out);
        if self.pending_space
            && out
                .last()
                .is_some_and(|s| !s.ends_with(char::is_whitespace))
        {
            out.push(" ".to_string());
        }
        self.pending_space = false;
        for marker in self.pending.drain(..) {
            if self.closers > 0
                && out.len() == self.closers_end
                && out.last().is_some_and(|s| s == marker)
            {
                out.pop();
                self.closers -= 1;
                self.closers_end -= 1;
            } else {
                out.push(marker.to_string());
            }
            self.opened.push(marker);
        }
    }

    pub(super) fn text(&mut self, out: &mut Vec<String>, decoded: &str) {
        if self.code_depth > 0 {
            let mut in_ws = self.code_text.ends_with(' ');
            for c in decoded.chars() {
                if c.is_whitespace() {
                    if !in_ws {
                        self.code_text.push(' ');
                        in_ws = true;
                    }
                } else {
                    self.code_text.push(c);
                    in_ws = false;
                }
            }
            return;
        }
        self.emit_code(out);
        if decoded.trim().is_empty() {
            self.pending_space = true;
            return;
        }
        if decoded.starts_with(char::is_whitespace) {
            self.pending_space = true;
        }
        self.flush(out);
        let collapsed = decoded.split_whitespace().collect::<Vec<_>>().join(" ");
        out.push(esc_text(&collapsed));
        self.pending_space = decoded.ends_with(char::is_whitespace);
    }

    pub(super) fn open(&mut self, out: &mut Vec<String>, marker: &'static str) {
        if self.code_depth > 0 {
            return;
        }
        let slot = Self::marker_slot(marker);
        if self.depth[slot] == 0 {
            self.emit_code(out);
        }
        self.depth[slot] += 1;
        if self.depth[slot] == 1 {
            self.pending.push(marker);
        }
    }

    pub(super) fn close(&mut self, out: &mut Vec<String>, marker: &'static str) {
        if self.code_depth > 0 {
            return;
        }
        let slot = Self::marker_slot(marker);
        if self.depth[slot] == 0 {
            return;
        }
        self.depth[slot] -= 1;
        if self.depth[slot] > 0 {
            return;
        }
        self.emit_code(out);
        if let Some(at) = self.pending.iter().position(|&m| m == marker) {
            self.pending.remove(at);
        } else if let Some(at) = self.opened.iter().position(|&m| m == marker) {
            let to_close = self.opened[at..].to_vec();
            self.write_closers(out, &to_close);
            self.pending.splice(0..0, self.opened.drain(at + 1..));
            self.opened.pop();
        }
    }

    pub(super) fn inline(&mut self, out: &mut Vec<String>, piece: String) {
        self.flush(out);
        out.push(piece);
    }

    /// Da chiamare dopo aver accorciato `out`: le lunghezze ricordate non
    /// indicano più gli stessi pezzi.
    pub(super) fn forget_positions(&mut self) {
        self.closers = 0;
        self.closers_end = usize::MAX;
        self.last_code_end = usize::MAX;
    }

    pub(super) fn block(&mut self, out: &mut Vec<String>) {
        self.emit_code(out);
        if !self.opened.is_empty() {
            let to_close = std::mem::take(&mut self.opened);
            self.write_closers(out, &to_close);
            self.pending.splice(0..0, to_close);
        }
        self.pending_space = false;
    }
}
