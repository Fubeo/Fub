//! Le definizioni di riferimento: dove stanno, attraverso i contenitori, e
//! il sorgente in ombra che le ritrova.

use std::borrow::Cow;

use super::*;

// ---------------------------------------------------------------------------
// Reference definitions
// ---------------------------------------------------------------------------
//
// comrak non lascia un nodo per una reference definition: le consuma dentro il
// paragrafo (`resolve_reference_link_definitions`) e stacca il paragrafo di
// sola definizione (`finalize_borrowed`). Questo pre-pass le rilegge dalla
// sorgente **prima** della conversione, con la stessa grammatica del parser
// comrak: i paragrafi **misti** restano nell'albero e si riscontano i loro
// sourcepos (per comrak il contenuto dopo lo sconto ricomincia dalla riga del
// primo `[`, e i nodi inline che ne nascono portano riga e colonna di lì — la
// verità è che la riga e la colonna sono quelle del sorgente, `n` righe più in
// là); quelli di **sola** definizione — che nell'albero non ci sono più — si
// rileggono da un'ombra della sorgente in cui comrak non le riconosce (vedi
// [`ombra_sorgente`]).

/// Un livello di contenitore: quanto di ogni riga di paragrafo appartiene al
/// contenitore e non al testo. Serve a ricostruire il `line_offsets` di comrak
/// (che è privato) per correggere le colonne degli inline residui.
#[derive(Clone, Copy)]
struct Container {
    rule: Continues,
    /// La riga del sorgente su cui si apre.
    line: usize,
    /// La colonna, con i tab spianati, dove comincia il suo contenuto su
    /// quella riga.
    content: usize,
}

/// Come una riga successiva continua un contenitore.
#[derive(Clone, Copy)]
enum Continues {
    /// Con un altro `>`, e uno spazio facoltativo.
    Quote,
    /// Con un rientro di almeno tante **colonne**: un tab ne vale fino a
    /// quattro pur essendo un byte solo.
    Indent(usize),
}

/// Una definizione letta dalla sorgente, già tradotta in byte e decodificata.
pub(super) struct Definition {
    pub(super) span: Span,
    pub(super) label: String,
    pub(super) url: String,
    /// La destinazione com'è scritta, senza le parentesi angolari.
    pub(super) dest: Span,
    pub(super) title: Option<String>,
}

/// Il recupero: cammina l'albero, per ogni paragrafo legge le definizioni in
/// testa e risconta i sourcepos del contenuto residuo; i paragrafi di **sola**
/// definizione — che comrak ha già staccato — si rileggono dall'ombra della
/// sorgente (vedi [`gira_ombra`]).
pub(super) fn recover_definitions<'a>(
    root: &'a AstNode<'a>,
    source: &str,
    offsets: &Offsets<'_>,
    options: &Options<'_>,
) -> Vec<Definition> {
    // Una definizione comincia con `[etichetta]:`, i due caratteri attaccati
    // anche quando l'etichetta va a capo: senza `]:` nella sorgente non ce n'è
    // nessuna, e non si paga il secondo parse dell'ombra.
    let mut defs = Vec::new();
    let mut containers: Vec<Container> = Vec::new();
    if !source.contains("]:") {
        // I sourcepos di un capoverso si correggono anche senza definizioni.
        if source.contains('\t')
            || root
                .descendants()
                .any(|node| ends_by_newlines(node) || may_swallow_newlines(node))
        {
            walk_definitions(root, source, offsets, &mut defs, &mut containers);
        }
        return defs;
    }
    // L'ombra si paga solo se una riga può aprire un paragrafo con
    // `[etichetta]:`: una nota a piè di pagina `[^1]:` o un `a[i]:` nel codice
    // non bastano più a rifare il parse di tutta la nota (vedi
    // [`may_hide_definitions`]).
    let shadow_needed =
        shadow_forced() || may_hide_definitions(source, options.extension.footnotes);
    // Gli span dei paragrafi **prima** della correzione dei misti: è contro
    // questi che l'ombra decide se un suo paragrafo è un paragrafo vero.
    let mut real_spans = Vec::new();
    let mut real_notes = HashSet::new();
    if shadow_needed {
        paragraph_spans(root, offsets, &mut real_spans, &mut real_notes);
        // L'albero non è in ordine di sorgente: comrak porta in fondo al
        // documento le note citate, e i loro paragrafi arrivano dopo quelli
        // che nel file stanno più giù. `walk_shadow` cerca per bisezione, e
        // su una lista fuori ordine mancava il paragrafo vero che copre il
        // suo: la definizione, già letta dal giro vero, entrava due volte
        // (#507). I paragrafi non si annidano, quindi in ordine di inizio
        // sono in ordine anche di fine.
        real_spans.sort_unstable_by_key(|s| s.start);
    }
    walk_definitions(root, source, offsets, &mut defs, &mut containers);
    if !shadow_needed {
        return defs;
    }
    count_shadow_parse();
    // I paragrafi di **sola** definizione comrak li stacca in
    // `finalize_borrowed` (l'arm `Paragraph`): nell'albero vero non ci sono, e
    // il giro sopra non li ha visti — senza un recupero, `[rif]: nota.md` da
    // solo produceva `body: []`. Si rileggono da un'ombra della sorgente a
    // lunghezza uguale in cui comrak non riconosce le definizioni: lì quei
    // paragrafi restano, e la fetta si legge dal vero con lo stesso span.
    let shadow = shadow_source(source, options.extension.footnotes);
    let arena = Arena::new();
    let shadow_root = comrak::parse_document(&arena, text_policy::strip_bom(&shadow), options);
    walk_shadow(
        shadow_root,
        source,
        offsets,
        &real_spans,
        &real_notes,
        &mut defs,
        &mut Vec::new(),
    );
    defs
}

/// Se l'ombra può trovare una definizione che il giro sull'albero vero non
/// vede: un **sovrainsieme** esatto dei casi in cui il secondo parse cambia il
/// risultato.
///
/// L'ombra aggiunge una definizione solo da un suo paragrafo che nessun
/// paragrafo vero copre, e solo se la fetta vera di quel paragrafo comincia
/// con `[etichetta]:` (`definitions_from_content` legge in testa). Un paragrafo
/// comincia all'inizio di una riga, dopo i marcatori dei contenitori: rientro,
/// `>` delle citazioni, marcatori di lista (`-`, `+`, `*`, `1.`, `1)`), `:`
/// delle definition list, e gruppi fra parentesi quadre — la casella di un
/// task `[ ]` e l'etichetta di una nota `[^1]:`, dopo cui comincia il suo
/// contenuto, e i `U+FEFF`. Qui il prefisso ammesso è più largo di quello di comrak (ogni
/// combinazione di quei byte, gruppi qualsiasi sulla stessa riga): un falso sì
/// costa solo il parse di oggi, un falso no perderebbe una definizione.
///
/// Con le footnote attive l'apertura di una nota (`[^1]:`, vedi
/// [`footnote_opener`]) non è una candidata: l'ombra lascia intatto ogni `[^`,
/// e quel blocco lo legge come il vero. `[^a b]:` invece comrak non lo prende
/// per una nota, e resta una candidata come le altre. Se
/// nessuna candidata c'è, gli unici `[` che l'ombra cambia stanno a metà riga
/// (link, wikilink, codice) e non spostano nessun paragrafo che cominci con
/// `[etichetta]:` — è ciò che `shadow_gate_agrees_with_the_shadow` prova sul
/// corpus generato.
fn may_hide_definitions(source: &str, footnotes: bool) -> bool {
    const BOM_BYTES: &[u8] = "\u{feff}".as_bytes();
    let b = source.as_bytes();
    // `prefix`: tutto ciò che sta prima su questa riga può essere marcatore
    // di contenitore. `depth`: dentro un gruppo fra quadre ogni byte va bene.
    let mut prefix = true;
    let mut depth = 0usize;
    let mut at = 0;
    while at < b.len() {
        let c = b[at];
        if matches!(c, b'\n' | b'\r') {
            prefix = true;
            depth = 0;
            at += 1;
            continue;
        }
        if !prefix {
            at += 1;
            continue;
        }
        // Un `U+FEFF` davanti non è testo né per noi né per comrak, che toglie
        // il suo anche dopo il nostro: in un prefisso non chiude niente.
        if depth == 0 && b[at..].starts_with(BOM_BYTES) {
            at += BOM_BYTES.len();
            continue;
        }
        if c == b'[' {
            let footnote = footnotes && footnote_opener(&b[at..]);
            if !footnote
                && definition_text::label_at(source, at)
                    .is_some_and(|(after, _)| b.get(after) == Some(&b':'))
            {
                return true;
            }
            depth += 1;
        } else if depth > 0 {
            match c {
                b']' => depth -= 1,
                // Un escape non chiude il gruppo: `\]` resta dentro (un
                // terminatore di riga dopo la barra resta un terminatore).
                b'\\' if !matches!(b.get(at + 1), Some(b'\n' | b'\r')) => at += 1,
                _ => {}
            }
        } else if !matches!(
            c,
            b' ' | b'\t' | b'>' | b'-' | b'+' | b'*' | b'.' | b')' | b':' | b'0'..=b'9'
        ) {
            prefix = false;
        }
        at += 1;
    }
    false
}

/// Se `b` comincia con l'apertura di una nota come la riconosce comrak
/// (`scanners::footnote_definition`): `[^`, un'etichetta senza `]`, spazi,
/// tab o terminatori, `]:`. `[^a b]:` non lo è, e per comrak può essere una
/// definizione di riferimento con etichetta `^a b`.
///
/// Lo scorrimento si ferma anche al `[` dopo: comrak accetterebbe `[^a[b]:`
/// come nota, ma qui un no in più vuol dire solo provare la candidata, e
/// fermarsi lì tiene lineare una riga di `[^[^[^…`.
fn footnote_opener(b: &[u8]) -> bool {
    let Some(rest) = b.strip_prefix(b"[^") else {
        return false;
    };
    let label = rest
        .iter()
        .take_while(|&&c| !matches!(c, b']' | b'[' | b' ' | b'\t' | b'\r' | b'\n'))
        .count();
    label > 0 && rest[label..].starts_with(b"]:")
}

#[cfg(test)]
thread_local! {
    /// Quante volte questo thread ha rifatto il parse dell'ombra.
    static SHADOW_PARSES: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// Forza l'ombra a ogni parse, per confrontare il filtro con il recupero
    /// senza filtro.
    static FORCE_SHADOW: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
fn shadow_forced() -> bool {
    FORCE_SHADOW.with(std::cell::Cell::get)
}

#[cfg(not(test))]
fn shadow_forced() -> bool {
    false
}

#[cfg(test)]
fn count_shadow_parse() {
    SHADOW_PARSES.with(|n| n.set(n.get() + 1));
}

#[cfg(not(test))]
fn count_shadow_parse() {}

/// Quanto `walk_definitions` deve sapere di un nodo.
enum WalkKind {
    Paragraph,
    /// Un contenitore con un prefisso di riga: `None` per la voce di compito,
    /// di cui comrak non conserva il rientro.
    Container(Option<Continues>),
    Other,
}

/// Solo il genere del nodo, senza clonare il suo valore (testo, codice): il
/// prestito si rilascia subito, perché il ramo del paragrafo misto riscrive il
/// sourcepos con `borrow_mut`.
fn walk_kind<'a>(node: &'a AstNode<'a>) -> WalkKind {
    match &node.data.borrow().value {
        // Anche il titolo sottolineato era un paragrafo, e le definizioni che
        // ha in testa comrak le toglie allo stesso modo.
        NodeValue::Paragraph => WalkKind::Paragraph,
        NodeValue::Heading(heading) if heading.setext => WalkKind::Paragraph,
        NodeValue::BlockQuote | NodeValue::Alert(_) => WalkKind::Container(Some(Continues::Quote)),
        NodeValue::Item(item) => {
            WalkKind::Container(Some(Continues::Indent(item.marker_offset + item.padding)))
        }
        NodeValue::TaskItem(_) => WalkKind::Container(None),
        NodeValue::DescriptionItem(item) => {
            WalkKind::Container(Some(Continues::Indent(item.marker_offset + item.padding)))
        }
        NodeValue::FootnoteDefinition(_) => WalkKind::Container(Some(Continues::Indent(4))),
        _ => WalkKind::Other,
    }
}

fn walk_definitions<'a>(
    node: &'a AstNode<'a>,
    source: &str,
    offsets: &Offsets<'_>,
    defs: &mut Vec<Definition>,
    containers: &mut Vec<Container>,
) {
    let kind = walk_kind(node);
    let span = span_of(node, offsets);
    match kind {
        WalkKind::Paragraph => {
            let Some(slice) = source.get(span.start..span.end) else {
                return;
            };
            // Definizioni in testa, come le consuma comrak: una dopo l'altra,
            // finché la riga non comincia più con `[`.
            let before = defs.len();
            let content = Content::of(slice, span.start, containers);
            let pos = definitions_from_content(&content, defs);
            // Qui arrivano solo i paragrafi **misti**: quello di sola
            // definizione comrak lo stacca in `finalize_borrowed`, e lo
            // rilegge l'ombra (`gira_ombra`). Il contenuto residuo comincia
            // alla riga `n`+1, alla colonna del primo byte di contenuto di lì.
            let n = if defs.len() == before {
                0
            } else if content.text[pos..].is_empty() {
                // Difensivo: comrak ha già staccato il paragrafo vuoto, e se
                // un residuo vuoto arrivasse qui non ci sarebbe nulla da
                // riscontare.
                return;
            } else {
                terminators_in(&content.text[..pos])
            };
            let mut sp = node.data.borrow().sourcepos;
            let row_zero = sp.start.line;
            let rows = rows_of(sp.start.column, slice, containers);
            if n > 0 {
                let prefix = rows.get(n).map_or(0, |row| row.prefix);
                sp.start.line += n;
                let row_start = offsets.byte(sp.start.line, 1) + prefix;
                sp.start.column = 1 + prefix + blanks(&source.as_bytes()[row_start..]);
                node.data.borrow_mut().sourcepos = sp;
            } else if rows.iter().all(|row| row.added == 0)
                && !node.descendants().any(ends_by_newlines)
                && !swallows_newlines(node, rows.len())
            {
                return;
            }
            let mut shift = Shift {
                rows,
                row_zero,
                anchor: (0, n),
            };
            for child in node.children() {
                shift.apply(child);
            }
        }
        WalkKind::Container(rule) => {
            containers.push(open_container(node, rule, source, offsets, containers));
            for child in node.children() {
                walk_definitions(child, source, offsets, defs, containers);
            }
            containers.pop();
        }
        WalkKind::Other => {
            // Gli altri nodi non aggiungono marcatori di riga propri; i figli
            // si visitano uguale.
            for child in node.children() {
                walk_definitions(child, source, offsets, defs, containers);
            }
        }
    }
}

/// Gli span dei paragrafi dell'albero vero, **prima** che la correzione dei
/// misti li sposti: è contro questi che l'ombra decide se un suo paragrafo è
/// un paragrafo vero (già letto dal giro principale) o uno staccato da comrak.
/// Accanto, dove comincia ogni nota a piè di pagina rimasta nell'albero.
fn paragraph_spans<'a>(
    node: &'a AstNode<'a>,
    offsets: &Offsets<'_>,
    spans: &mut Vec<Span>,
    notes: &mut HashSet<usize>,
) {
    match node.data.borrow().value {
        NodeValue::Paragraph => {
            spans.push(span_of(node, offsets));
            return;
        }
        NodeValue::FootnoteDefinition(_) => {
            notes.insert(span_of(node, offsets).start);
        }
        _ => {}
    }
    for child in node.children() {
        paragraph_spans(child, offsets, spans, notes);
    }
}

/// L'ombra a lunghezza uguale: ogni `[` diventa una `x`.
///
/// Le reference definition sono l'unico costrutto che comrak consuma dentro un
/// paragrafo, e le riconosce dal primo carattere: senza `[` i paragrafi di
/// sola definizione restano paragrafi, con gli **stessi** span — la lunghezza
/// non cambia, quindi le posizioni dell'ombra sono quelle del vero.
///
/// `[^` resta intatto quando le footnote sono attive: lì non è una definizione
/// da recuperare ma un blocco `FootnoteDefinition`, che l'ombra deve
/// conservare come il vero — sennò una nota tornerebbe come reference
/// definition.
fn shadow_source(source: &str, footnotes: bool) -> String {
    let b = source.as_bytes();
    let mut shadow = Vec::with_capacity(b.len());
    for (the, &c) in b.iter().enumerate() {
        if c == b'[' && !(footnotes && b.get(the + 1) == Some(&b'^')) {
            shadow.push(b'x');
        } else {
            shadow.push(c);
        }
    }
    // La sostituzione è byte-per-byte a lunghezza uguale, e l'unico byte
    // cambiato è `[` (un byte): la stringa resta UTF-8 valida.
    String::from_utf8(shadow).expect("shadow is a permutation of the source")
}

/// Il giro sull'ombra: legge le definizioni dei paragrafi che nessun paragrafo
/// vero copre — sono quelli che comrak ha staccato perché di **sola**
/// definizione. La fetta si legge dal vero (l'ombra ha gli stessi span), e per
/// loro non c'è alcun sourcepos da correggere: contenuto residuo non ce n'è.
///
/// Una nota che nell'albero vero non c'è (`real_notes`) si salta: la richiama
/// soltanto un `[^1]` che nel vero sta dentro una definizione, e che l'ombra
/// legge come testo. Per il documento nessuno la richiama, e le sue definizioni
/// le rilegge già `recover_unreferenced_footnotes`.
fn walk_shadow<'a>(
    node: &'a AstNode<'a>,
    source: &str,
    offsets: &Offsets<'_>,
    real_spans: &[Span],
    real_notes: &HashSet<usize>,
    defs: &mut Vec<Definition>,
    containers: &mut Vec<Container>,
) {
    if matches!(node.data.borrow().value, NodeValue::FootnoteDefinition(_))
        && !real_notes.contains(&span_of(node, offsets).start)
    {
        return;
    }
    if matches!(node.data.borrow().value, NodeValue::Paragraph) {
        let span = span_of(node, offsets);
        // `real_spans` è ordinato per inizio e disgiunto (ordinato in
        // `recover_definitions`): il solo candidato a contenere `span` è il
        // primo che non finisce prima di lui.
        let idx = real_spans.partition_point(|r| r.end <= span.start);
        if real_spans.get(idx).is_some_and(|r| contains_span(*r, span)) {
            return;
        }
        if let Some(slice) = source.get(span.start..span.end) {
            definitions_from_content(&Content::of(slice, span.start, containers), defs);
        }
        return;
    }
    let opened = match walk_kind(node) {
        WalkKind::Container(rule) => {
            containers.push(open_container(node, rule, source, offsets, containers));
            true
        }
        WalkKind::Paragraph | WalkKind::Other => false,
    };
    for child in node.children() {
        walk_shadow(
            child, source, offsets, real_spans, real_notes, defs, containers,
        );
    }
    if opened {
        containers.pop();
    }
}

/// Il testo di un paragrafo come lo legge comrak: dalla seconda riga in poi
/// senza i marcatori dei contenitori (`> `, il rientro di una voce), e con la
/// strada per tornare alle posizioni della sorgente.
pub(super) struct Content<'a> {
    pub(super) text: Cow<'a, str>,
    /// Dove comincia ogni riga, nel testo e nella sorgente.
    rows: Vec<(usize, usize)>,
}

impl<'a> Content<'a> {
    fn of(slice: &'a str, base: usize, containers: &[Container]) -> Self {
        let mut content = Content {
            text: Cow::Borrowed(slice),
            rows: vec![(0, base)],
        };
        // Quasi tutti i paragrafi: niente da leggere in testa, o una riga sola.
        if !slice.starts_with('[') || !slice.contains(['\n', '\r']) {
            return content;
        }
        let mut text = String::with_capacity(slice.len());
        let mut copied = 0;
        for row in lines_of(slice).skip(1) {
            // `lines_of` presta le righe dalla fetta: la distanza è il posto.
            let at = row.as_ptr() as usize - slice.as_ptr() as usize;
            text.push_str(&slice[copied..at]);
            copied = at + row_prefix(row, containers).prefix;
            content.rows.push((text.len(), base + copied));
        }
        text.push_str(&slice[copied..]);
        content.text = Cow::Owned(text);
        content
    }

    /// La posizione nella sorgente del byte `at` del testo.
    pub(super) fn in_source(&self, at: usize) -> usize {
        let row = self.rows.partition_point(|(text, _)| *text <= at) - 1;
        let (text, source) = self.rows[row];
        source + (at - text)
    }
}

/// Quante righe hanno consumato le definizioni: il numero di terminatori nella
/// fetta consumata (`\r\n` è **un** terminatore).
fn terminators_in(slice: &str) -> usize {
    let b = slice.as_bytes();
    let mut n = 0;
    let mut the = 0;
    while the < b.len() {
        match b[the] {
            b'\n' => {
                n += 1;
                the += 1;
            }
            b'\r' => {
                n += 1;
                the += 1;
                if b.get(the) == Some(&b'\n') {
                    the += 1;
                }
            }
            _ => the += 1,
        }
    }
    n
}

/// Quanto di una riga di paragrafo comrak ha tolto dal contenuto, e quanto ci ha
/// messo.
#[derive(Clone, Copy, Default)]
struct Row {
    /// I byte di marcatore e rientro consumati: il suo `line_offsets`, che il
    /// crate tiene privato.
    prefix: usize,
    /// Gli spazi che nel contenuto stanno al posto di un tab consumato a metà.
    added: usize,
    /// Quanti byte ne restano nel contenuto, col terminatore.
    len: usize,
}

/// Le righe del paragrafo. `column` è la colonna dove comincia la prima: lì il
/// prefisso è tutto ciò che la precede, coi marcatori che aprono i contenitori.
fn rows_of(column: usize, slice: &str, containers: &[Container]) -> Vec<Row> {
    lines_of(slice)
        .enumerate()
        .map(|(k, line)| {
            let mut row = match k {
                0 => Row {
                    prefix: column - 1,
                    ..Row::default()
                },
                _ => row_prefix(line, containers),
            };
            // Il prefisso della prima riga sta fuori dalla fetta.
            let cut = if k == 0 { 0 } else { row.prefix };
            let end = line.as_ptr() as usize - slice.as_ptr() as usize + line.len();
            let terminator = match &slice.as_bytes()[end..] {
                [b'\r', b'\n', ..] => 2,
                [_, ..] => 1,
                [] => 0,
            };
            row.len = line.len().saturating_sub(cut) + row.added + terminator;
            row
        })
        .collect()
}

/// Le righe di una fetta, senza i terminatori.
fn lines_of(slice: &str) -> impl Iterator<Item = &str> {
    let mut rest = Some(slice);
    std::iter::from_fn(move || {
        let current = rest.take()?;
        if current.is_empty() {
            return None;
        }
        let bytes = current.as_bytes();
        let end = bytes
            .iter()
            .position(|&c| matches!(c, b'\r' | b'\n'))
            .unwrap_or(current.len());
        if end < current.len() {
            let width = if bytes[end] == b'\r' && bytes.get(end + 1) == Some(&b'\n') {
                2
            } else {
                1
            };
            rest = Some(&current[end + width..]);
        }
        Some(&current[..end])
    })
}

/// Quanti spazi e tab in testa.
fn blanks(b: &[u8]) -> usize {
    b.iter().take_while(|&&c| c == b' ' || c == b'\t').count()
}

/// Un punto della riga, in byte e in colonne: dentro un tab consumato a metà la
/// colonna avanza e il byte resta sul tab.
#[derive(Clone, Copy, Default)]
struct Cursor {
    at: usize,
    column: usize,
    /// Il tab sotto il cursore è consumato in parte.
    halved: bool,
}

impl Cursor {
    /// La colonna dopo il carattere sotto il cursore.
    fn next_column(self, b: &[u8]) -> usize {
        if b.get(self.at) == Some(&b'\t') {
            self.column + 4 - self.column % 4
        } else {
            self.column + 1
        }
    }

    /// Avanza di `columns` colonne, fermandosi in mezzo a un tab se serve.
    fn advance(&mut self, b: &[u8], columns: usize) {
        let goal = self.column + columns;
        while self.column < goal && self.at < b.len() {
            let next = self.next_column(b);
            if next > goal {
                self.column = goal;
                self.halved = true;
            } else {
                self.column = next;
                self.halved = false;
                self.at += 1;
            }
        }
    }

    /// Il primo carattere non bianco da qui in poi.
    fn first_nonspace(mut self, b: &[u8]) -> Self {
        while matches!(b.get(self.at), Some(b' ' | b'\t')) {
            self.column = self.next_column(b);
            self.at += 1;
        }
        self
    }
}

/// Consuma dalla riga i prefissi dei contenitori, come li riconosce comrak.
/// `false` se uno non continua: la riga è pigra, e il cursore resta lì.
fn skip_containers(b: &[u8], containers: &[Container]) -> (Cursor, bool) {
    let mut cursor = Cursor::default();
    for container in containers {
        let text = cursor.first_nonspace(b);
        let indent = text.column - cursor.column;
        match container.rule {
            Continues::Quote if indent <= 3 && b.get(text.at) == Some(&b'>') => {
                cursor = text;
                cursor.advance(b, 1);
                if matches!(b.get(cursor.at), Some(b' ' | b'\t')) {
                    cursor.advance(b, 1);
                }
            }
            Continues::Indent(columns) if indent >= columns => cursor.advance(b, columns),
            _ => return (cursor, false),
        }
    }
    (cursor, true)
}

/// Quanto di una riga successiva alla prima sta fuori dal contenuto del
/// paragrafo: i prefissi dei contenitori e il rientro. Di una riga pigra comrak
/// tiene il rientro nel contenuto, e un tab consumato a metà ci entra come
/// spazi.
fn row_prefix(row: &str, containers: &[Container]) -> Row {
    let b = row.as_bytes();
    let (cursor, all) = skip_containers(b, containers);
    if all {
        return Row {
            prefix: cursor.first_nonspace(b).at,
            ..Row::default()
        };
    }
    let halved = b.get(cursor.at) == Some(&b'\t') && cursor.halved;
    Row {
        prefix: cursor.at + usize::from(halved),
        added: if halved {
            cursor.next_column(b) - cursor.column
        } else {
            0
        },
        len: 0,
    }
}

/// Il contenitore che `node` apre, dentro quelli già aperti.
fn open_container<'a>(
    node: &'a AstNode<'a>,
    rule: Option<Continues>,
    source: &str,
    offsets: &Offsets<'_>,
    containers: &[Container],
) -> Container {
    let start = node.data.borrow().sourcepos.start;
    let line_start = offsets.byte(start.line, 1);
    let b = &source.as_bytes()[line_start..offsets.line_end(start.line).max(line_start)];
    // Dove cominciano le colonne sue: dopo il contenitore che lo racchiude,
    // aperto su questa stessa riga o su una precedente.
    let before = containers.partition_point(|c| c.line < start.line);
    let base = match containers[before..].last() {
        Some(outer) => outer.content,
        None => skip_containers(b, containers).0.column,
    };
    let mut marker = Cursor::default();
    while marker.at + 1 < start.column && marker.at < b.len() {
        marker.column = marker.next_column(b);
        marker.at += 1;
    }
    let content = match rule {
        Some(Continues::Indent(columns)) => base + columns,
        Some(Continues::Quote) => {
            marker.advance(b, 1);
            if matches!(b.get(marker.at), Some(b' ' | b'\t')) {
                marker.advance(b, 1);
            }
            marker.column
        }
        // `- [ ] x`: il contenuto comincia dopo il marcatore e i suoi spazi.
        None => {
            while b.get(marker.at).is_some_and(|c| !matches!(c, b' ' | b'\t')) {
                marker.advance(b, 1);
            }
            marker.first_nonspace(b).column
        }
    };
    Container {
        rule: rule.unwrap_or(Continues::Indent(content.saturating_sub(base))),
        line: start.line,
        content,
    }
}

/// `true` se la fine del nodo comrak l'ha contata dagli a capo che contiene
/// (`adjust_node_newlines`).
fn ends_by_newlines<'a>(node: &'a AstNode<'a>) -> bool {
    let ast = node.data.borrow();
    ast.sourcepos.end.line > ast.sourcepos.start.line
        && matches!(
            ast.value,
            NodeValue::Code(_) | NodeValue::Math(_) | NodeValue::HtmlInline(_)
        )
}

/// `true` se comrak può averci letto dentro un a capo senza contarlo: la
/// destinazione, il titolo o l'etichetta di un link.
fn may_swallow_newlines<'a>(node: &'a AstNode<'a>) -> bool {
    matches!(
        node.data.borrow().value,
        NodeValue::Link(_) | NodeValue::Image(_)
    )
}

/// `true` se in un paragrafo di `rows` righe comrak ha contato meno a capo di
/// quanti ce ne sono: gli altri li ha letti dentro un link.
fn swallows_newlines<'a>(paragraph: &'a AstNode<'a>, rows: usize) -> bool {
    if rows < 2 || !paragraph.descendants().any(may_swallow_newlines) {
        return false;
    }
    let counted: usize = paragraph.descendants().map(newlines_counted).sum();
    counted + 1 < rows
}

/// Gli a capo di cui comrak ha tenuto conto leggendo questo nodo.
fn newlines_counted<'a>(node: &'a AstNode<'a>) -> usize {
    if ends_by_newlines(node) {
        let sp = node.data.borrow().sourcepos;
        return sp.end.line - sp.start.line;
    }
    usize::from(matches!(
        node.data.borrow().value,
        NodeValue::SoftBreak | NodeValue::LineBreak
    ))
}

/// La correzione dei sourcepos dentro un paragrafo.
struct Shift {
    rows: Vec<Row>,
    /// La riga del sorgente dove comincia il paragrafo intero.
    row_zero: usize,
    /// Una riga come la conta comrak (dall'inizio del paragrafo) e la riga del
    /// paragrafo che è davvero. All'inizio le separano le definizioni in testa;
    /// poi, ogni a capo letto dentro un link, che comrak non conta.
    anchor: (usize, usize),
}

impl Shift {
    fn row(&self, k: usize) -> Row {
        self.rows.get(k).copied().unwrap_or_default()
    }

    /// La riga del paragrafo e la colonna vere di un punto che comrak mette
    /// alla riga `line`, contata col prefisso della riga `used`.
    fn place(&self, line: usize, column: usize, used: usize) -> (usize, usize) {
        let (counted, real) = self.anchor;
        let mut k = real + line.saturating_sub(counted);
        // Dopo un a capo non contato la colonna continua oltre la fine della
        // riga: quel che avanza sta sulle successive.
        let mut at = column.saturating_sub(self.row(used).prefix + 1);
        while k + 1 < self.rows.len() && at >= self.row(k).len {
            at -= self.row(k).len;
            k += 1;
        }
        let row = self.row(k);
        (k, (at + row.prefix + 1).saturating_sub(row.added).max(1))
    }

    /// Nell'ordine del sorgente: gli a capo che un nodo contiene spostano la
    /// sua fine e tutto ciò che viene dopo.
    fn apply<'a>(&mut self, node: &'a AstNode<'a>) {
        let mut sp = node.data.borrow().sourcepos;
        // `comrak` toglie le definizioni dal contenuto ma non le loro righe dal
        // suo `line_offsets`: la riga `k` del residuo porta il prefisso della
        // riga `k` del paragrafo intero, mentre sta sulla riga `k + n`.
        let start = sp.start.line.saturating_sub(self.row_zero);
        let end = sp.end.line.saturating_sub(self.row_zero);
        let by_newlines = ends_by_newlines(node);
        let newlines = newlines_counted(node);
        let (row, column) = self.place(start, sp.start.column, start);
        sp.start.line = self.row_zero + row;
        sp.start.column = column;
        for child in node.children() {
            self.apply(child);
        }
        if by_newlines {
            self.anchor = (end, row + newlines);
        }
        // La fine di un codice, di una formula o di un tag su più righe prende
        // il prefisso contando le righe dal nodo invece che dal paragrafo.
        let end_used = if by_newlines { newlines } else { end };
        let (end_row, column) = self.place(end, sp.end.column, end_used);
        sp.end.line = self.row_zero + end_row;
        sp.end.column = column;
        if newlines > 0 && !by_newlines {
            self.anchor = (start + 1, row + 1);
        }
        node.data.borrow_mut().sourcepos = sp;
    }
}

#[cfg(test)]
mod tests {
    use super::{FORCE_SHADOW, SHADOW_PARSES};
    use fub_abi::format::ParseContext;
    use fub_abi::model::Block;

    /// Il parse di una nota e quante ombre ha rifatto.
    fn parse_counting(source: &str) -> (String, usize) {
        SHADOW_PARSES.with(|n| n.set(0));
        let model = super::super::parse_markdown(source, &ParseContext::obsidian("nota.md"));
        (
            format!("{model:?}"),
            SHADOW_PARSES.with(std::cell::Cell::get),
        )
    }

    /// Lo stesso parse con l'ombra rifatta sempre, come prima del filtro.
    fn parse_forced(source: &str) -> String {
        FORCE_SHADOW.with(|f| f.set(true));
        let model = super::super::parse_markdown(source, &ParseContext::obsidian("nota.md"));
        FORCE_SHADOW.with(|f| f.set(false));
        format!("{model:?}")
    }

    /// Un a capo dentro un link non sposta ciò che lo segue: ogni coppia di
    /// pezzi, in ogni contenitore, dà gli span dei pezzi com'è scritta.
    #[test]
    fn a_newline_inside_a_link_does_not_move_what_follows() {
        const PIECES: [&str; 9] = [
            "[a](~x.md)",
            "![a](x.md \"t~u\")",
            "[a][r~s]",
            "[a~b](<x.md>)",
            "`c~d`",
            "<b~c>",
            "*e~[f](~y.md)*",
            "[[W]]",
            "[g](z.md)",
        ];
        for next in ["\n", "\r\n", "\n> ", "\n  ", "\n>   ", "\n> > "] {
            let first = match next.trim_start_matches(['\r', '\n']) {
                "  " => "- ",
                ">   " => "> - ",
                other => other,
            };
            for one in PIECES {
                for two in PIECES {
                    for between in [" è ", "~"] {
                        let text = format!("{one}{between}{two} [[Z]]~[z](z.md)");
                        let body = text.replace('~', next);
                        let source = format!("{first}{body}\n\n[r s]: x.md\n");
                        let ctx = ParseContext::obsidian("nota.md");
                        let model = super::super::parse_markdown(&source, &ctx).unwrap();
                        let links = [one, two, "[[Z]]", "[z](z.md)"]
                            .iter()
                            .filter(|piece| piece.contains('['))
                            .count();
                        assert_eq!(model.links.len(), links, "{source:?}");
                        // Con un a capo dopo la destinazione comrak chiude il
                        // link alla fine di quella.
                        for link in &model.links {
                            let found = &source[link.span.start..link.span.end];
                            assert!(
                                (found.starts_with('[') || found.starts_with("!["))
                                    && (found.ends_with([')', ']']) || found.ends_with("](x.md")),
                                "{source:?}: {found:?}"
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn a_footnote_alone_does_not_pay_the_shadow() {
        let src = "# Nota\n\nTesto con richiamo[^1] e un [link](altra.md).\n\n[^1]: La nota.\n";
        let (model, parses) = parse_counting(src);
        assert_eq!(parses, 0, "una nota a piè di pagina non è una definizione");
        assert_eq!(model, parse_forced(src));
    }

    #[test]
    fn brackets_in_code_do_not_pay_the_shadow() {
        let src = "```ts\nconst a = b[i]: number;\ntype T = { x[k]: string };\n```\n\n    arr[1]: x\n\nIn riga `a[i]: b` e [[wiki]] e [l](u).\n";
        let (model, parses) = parse_counting(src);
        assert_eq!(parses, 0, "`a[i]:` non può aprire un paragrafo");
        assert_eq!(model, parse_forced(src));
    }

    #[test]
    fn a_lone_definition_still_pays_the_shadow_and_is_kept() {
        for src in [
            "[rif]: nota.md\n",
            "> [rif]: nota.md\n",
            "- [rif]: nota.md\n",
            "1. > [rif]: nota.md\n",
            "  * [ ] [rif]: nota.md\n",
            "[^1]: [rif]: nota.md\n",
            "\u{feff}[rif]: nota.md\n",
            "Termine\n\n: [rif]: nota.md\n",
            "[rif\n]: nota.md\n",
        ] {
            let (model, parses) = parse_counting(src);
            // Una nota che nessuno richiama si rilegge a parte, con la sua ombra.
            let shadows = if src.starts_with("[^1]") { 2 } else { 1 };
            assert_eq!(
                parses, shadows,
                "{src:?}: una definizione da sola chiede l'ombra"
            );
            assert!(
                model.contains("nota.md"),
                "{src:?}: la definizione resta nel modello"
            );
            assert_eq!(model, parse_forced(src), "{src:?}");
        }
    }

    /// Gli span di tutte le definizioni del modello, a ogni profondità.
    fn definition_spans(source: &str) -> Vec<fub_abi::model::Span> {
        fn walk(blocks: &[Block], out: &mut Vec<fub_abi::model::Span>) {
            for block in blocks {
                match block {
                    Block::ReferenceDefinition { span, .. } => out.push(*span),
                    Block::Quote { blocks, .. } | Block::Custom { blocks, .. } => walk(blocks, out),
                    Block::List { items, .. } => {
                        for item in items {
                            walk(&item.blocks, out);
                        }
                    }
                    _ => {}
                }
            }
        }
        let model = super::super::parse_markdown(source, &ParseContext::obsidian("nota.md"))
            .expect("il parse non fallisce");
        let mut out = Vec::new();
        walk(&model.body, &mut out);
        out
    }

    /// #507: una nota citata, che comrak porta in fondo all'albero, metteva
    /// fuori ordine i paragrafi veri; l'ombra non trovava quello che copre il
    /// suo e rileggeva una definizione già letta.
    #[test]
    fn a_definition_after_a_cited_footnote_enters_once() {
        for src in [
            "\r\n[^1]: [!\r> # ```\n    *e*---\n[^a b]: >\n| - |[^1][[w]]^[^1]: [![!a",
            "[^1]: nota\n\n[rif]: u\ntesto[^1]\n",
        ] {
            let spans = definition_spans(src);
            assert_eq!(spans.len(), 1, "{src:?}: {spans:?}");
        }
    }

    /// Una nota richiamata solo dalla definizione che contiene: per comrak non
    /// la richiama nessuno, ma nell'ombra quel richiamo è testo. La definizione
    /// si leggeva dall'ombra e di nuovo con le note che nessuno richiama.
    #[test]
    fn a_definition_that_cites_its_own_footnote_enters_once() {
        for src in [
            "[^1]: [a]: u[^1]\n",
            "testo\n\n[^1]: [a]: u[^2]\n\n[^2]: [b]: v[^1]\n",
            "a\u{e9}\\- [^a b]: xa[i]: \t[^a b]: \u{feff}\n\\\n\n\n\n+ \r\n[^1]: [a]: u[^1]~~~\n# ",
        ] {
            let mut spans = definition_spans(src);
            let all = spans.len();
            spans.sort_unstable_by_key(|s| s.start);
            spans.dedup();
            assert_eq!(spans.len(), all, "{src:?}");
            assert_eq!(
                all,
                src.matches("]: u").count() + src.matches("]: v").count(),
                "{src:?}"
            );
        }
    }

    /// Una nota rientrata comincia dopo i suoi spazi: cercata dall'inizio della
    /// riga sembrava senza richiami, ed entrava una seconda volta.
    #[test]
    fn an_indented_cited_footnote_enters_once() {
        for src in [
            "x[^1]\n\n  [^1]: nota\n",
            "x[^1]\n\n  [^1]: [a]:\n  u\n",
            "[\n  [^1]: 1. + [a]:\n  u\n\nx[^1]\n",
        ] {
            let model = super::super::parse_markdown(src, &ParseContext::obsidian("nota.md"))
                .expect("il parse non fallisce");
            let notes = model
                .body
                .iter()
                .filter(|block| matches!(block, Block::Custom { .. }))
                .count();
            assert_eq!(notes, 1, "{src:?}: {:?}", model.body);
        }
    }

    /// Il posto di un'immagine dentro un link si contava dall'inizio
    /// dell'etichetta: il contesto mostrava l'inizio del paragrafo, non lei.
    #[test]
    fn an_image_inside_a_link_has_its_own_context() {
        let src = format!("{}[![Foto](a.png)](b.md)\n", "parola \u{e9} ".repeat(60));
        let model = super::super::parse_markdown(&src, &ParseContext::obsidian("nota.md"))
            .expect("il parse non fallisce");
        assert_eq!(model.links.len(), 2);
        for link in &model.links {
            let context = link.context.as_deref().unwrap_or_default();
            assert!(context.contains("Foto"), "{:?}: {context}", link.target);
        }
        // Il posto cadeva dentro una lettera accentata.
        let _ = definition_spans("\u{e9}\u{e9}[x\u{e9}![a](u)](v)\n");
    }

    #[test]
    fn the_gate_is_linear_on_a_line_of_openers() {
        for line in [
            "[^".repeat(200_000),
            "[".repeat(200_000),
            "- [^a".repeat(100_000),
        ] {
            let started = std::time::Instant::now();
            assert!(!super::may_hide_definitions(&line, true));
            assert!(
                started.elapsed() < std::time::Duration::from_secs(1),
                "{:?} per {} byte",
                started.elapsed(),
                line.len()
            );
        }
    }

    /// Il filtro contro il recupero senza filtro, su sorgenti generate dai
    /// pezzi che contano: quadre, due punti, marcatori di contenitore, note,
    /// codice, escape, terminatori. Il filtro può dire sì a vuoto, mai no
    /// quando l'ombra cambia il risultato. `FUB_FUZZ_CASI` ne alza il numero,
    /// come per i fuzzer del corpus.
    #[test]
    fn shadow_gate_agrees_with_the_shadow() {
        const PIECES: &[&str] = &[
            "[",
            "]",
            ":",
            "^",
            "[^1]",
            "[^1]: ",
            "[a]",
            "[a]: ",
            "[a]: u",
            " \"t\"",
            "[b]:\n",
            ": ",
            "> ",
            ">",
            "- ",
            "* ",
            "+ ",
            "1. ",
            "2) ",
            "- [ ] ",
            "[x] ",
            "  ",
            "    ",
            "\t",
            "a",
            "x",
            "a[i]: ",
            "(u)",
            "[[w]]",
            "`",
            "```\n",
            "\\",
            "\\[",
            "|",
            "| - |",
            "\n",
            "\n",
            "\n\n",
            "\r\n",
            "\r",
            "<u>",
            "'t'",
            "# ",
            "---\n",
            "> [!NOTE]\n",
            "\u{feff}",
            "é",
            "$",
            "*e*",
            "<div>\n",
            "===\n",
            "~~~\n",
            "$$\n",
            "[!",
            "]]",
            "-# ",
            ">>> ",
            "   [a]: <u v>",
            "[a]:\n  u\n",
            "[^a b]: ",
        ];
        let cases = std::env::var("FUB_FUZZ_CASI")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(2000)
            .max(2000)
            * 2;
        let mut state: u64 = std::env::var("FUB_FUZZ_SEME")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0x9e37_79b9_7f4a_7c15)
            | 1;
        let mut next = move || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state
        };
        let mut gated_off = 0;
        for case in 0..cases {
            let len = 1 + (next() % 24) as usize;
            let src: String = (0..len)
                .map(|_| PIECES[(next() % PIECES.len() as u64) as usize])
                .collect();
            let (model, parses) = parse_counting(&src);
            if parses == 0 {
                gated_off += 1;
            }
            assert_eq!(
                model,
                parse_forced(&src),
                "caso {case}: il filtro ha tolto un'ombra che serviva per {src:?}"
            );
            let mut spans = definition_spans(&src);
            let all = spans.len();
            spans.sort_unstable_by_key(|s| (s.start, s.end));
            spans.dedup();
            assert_eq!(
                spans.len(),
                all,
                "caso {case}: una definizione due volte nel modello per {src:?}"
            );
        }
        // Il confronto ha senso solo se il filtro ha davvero detto no spesso.
        assert!(
            gated_off * 4 > cases,
            "il filtro ha detto no solo {gated_off} volte su {cases}"
        );
    }

    /// La misura: una nota lunga con le note a piè di pagina, col filtro e
    /// con l'ombra rifatta sempre (com'era prima). Non è un controllo: si
    /// lancia a mano, in release, con
    /// `cargo test --release -p fub-format-markdown --lib -- --ignored --nocapture misura`.
    #[test]
    #[ignore = "misura a mano, non un controllo"]
    fn misura_il_parse_di_una_nota_con_le_note() {
        const GIRI: u32 = 30;
        let mut src = String::from("# Diario\n\n");
        for i in 0..2_000 {
            src.push_str(&format!(
                "Paragrafo {i} con un [link](nota{i}.md), [[wiki {i}]] e un richiamo[^{i}].\n\n"
            ));
        }
        src.push_str("```ts\nconst a = b[i]: number;\n```\n\n");
        for i in 0..2_000 {
            src.push_str(&format!("[^{i}]: La nota {i}.\n"));
        }
        let ctx = ParseContext::obsidian("nota.md");
        let (_, parses) = parse_counting(&src);
        assert_eq!(parses, 0);
        let time = |forced: bool| {
            FORCE_SHADOW.with(|f| f.set(forced));
            let started = std::time::Instant::now();
            for _ in 0..GIRI {
                std::hint::black_box(super::super::parse_markdown(&src, &ctx).unwrap());
            }
            FORCE_SHADOW.with(|f| f.set(false));
            started.elapsed() / GIRI
        };
        let before = time(true);
        let after = time(false);
        println!(
            "MISURA parse: {} KB, con l'ombra {before:?}, col filtro {after:?}",
            src.len() / 1024
        );
    }
}
