//! L'export di Notion dentro un archivio («Export → Markdown & CSV»).
//!
//! Notion scrive un albero di file che non è ancora un vault:
//!
//! - ogni nome finisce con l'id della pagina, 32 cifre esadecimali
//!   (`Decisioni 1a2b….md`, `Specifiche 1a2b…/`), e i link lo ripetono;
//! - un database esce due volte: il `.csv` con una riga per voce e la cartella
//!   con una pagina `.md` per riga, che ripete in testa le proprietà come
//!   `Chiave: valore`;
//! - nel CSV le date sono in inglese (`December 8, 2026`, anche con l'ora, il
//!   fuso o come intervallo `… → …`, vedi [`crate::notion_dates`]) e i
//!   numeri testo;
//! - un callout è un blocco `<aside>`.
//!
//! Qui l'archivio diventa note di Markdown nativo, senza formati nuovi:
//!
//! - l'id si toglie da ogni nome; due pagine sorelle con lo stesso titolo
//!   diventano `Titolo` e `Titolo 2`, nell'ordine dei loro id, e i link
//!   seguono il nome nuovo;
//! - il `.csv` resta un file del vault, col suo nome pulito, così il link che
//!   lo chiama lo apre; ogni riga diventa **una** nota, nella cartella del
//!   database: la pagina della riga con le colonne del CSV come proprietà, o,
//!   se la pagina manca, una nota con le sole proprietà;
//! - una colonna in cui ogni valore è un numero diventa numeri, una in cui
//!   ogni valore è una data di Notion diventa date ISO (un intervallo dà due
//!   proprietà, l'inizio nella colonna e la fine in `«colonna» fine`), una di
//!   soli `Yes`/`No` diventa vero/falso; basta un valore che non si legge e la
//!   colonna resta testo, così nessun valore cambia o si perde, e una colonna
//!   di date di Notion con un valore che non lo è si segnala col conto;
//! - `<aside>` diventa il richiamo `> [!note]`.
//!
//! L'archivio grande che la finestra divide in parti arriva qui una parte
//! alla volta: il nome pulito di un file dipende solo dai suoi fratelli nella
//! stessa parte, e un link a un file di un'altra parte perde gli id con la
//! stessa regola.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use fub_abi::rules::path::resolution_key;
use fub_abi::text::{Arg, Message};
use fub_abi::PluginError;

use crate::common::{
    plain_number as number, sanitize_component, title_file_stem, yaml_key, yaml_text,
};
use crate::csv::{parse_table, CsvTable};
use crate::notes;
use crate::notion::percent_decode;
use crate::notion_dates::{claim_end_key, end_key, is_long_form, notion_value, NotionDate};
use crate::prose::LineKind;

/// Il tipo di una colonna del CSV, deciso da tutti i suoi valori.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Text,
    Number,
    Date,
    Bool,
}

/// Un nome di Notion spezzato: `base`, l'id (vuoto se non c'è), la coda che
/// segue l'id (`_all` per il CSV con tutte le righe) e l'estensione.
struct Parts {
    base: String,
    id: String,
    tail: String,
    ext: Option<String>,
}

/// L'estensione di un nome dell'export, senza distinguere le maiuscole:
/// `ext` è scritta minuscola, e le estensioni che contano (`md`, `markdown`,
/// `csv`) sono ASCII. È l'unico confronto di nomi del modulo che piega il
/// caso; gli id e i titoli si confrontano come sono scritti.
pub(crate) fn has_extension(name: &str, ext: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(stem, found)| !stem.is_empty() && found.eq_ignore_ascii_case(ext))
}

fn is_notion_id(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

fn split_name(component: &str, is_file: bool) -> Parts {
    let (stem, ext) = match component.rsplit_once('.') {
        Some((stem, ext)) if is_file && !stem.is_empty() => (stem, Some(ext.to_string())),
        _ => (component, None),
    };
    let (stem, tail) = match stem.strip_suffix("_all") {
        Some(rest) if has_extension(component, "csv") => (rest, "_all"),
        _ => (stem, ""),
    };
    if let Some((base, id)) = stem.rsplit_once(' ') {
        if is_notion_id(id) && !base.trim().is_empty() {
            return Parts {
                base: base.trim_end().to_string(),
                id: id.to_string(),
                tail: tail.to_string(),
                ext,
            };
        }
    }
    Parts {
        base: format!("{stem}{tail}"),
        id: String::new(),
        tail: String::new(),
        ext,
    }
}

fn join_name(base: &str, tail: &str, ext: Option<&str>) -> String {
    match ext {
        Some(ext) => format!("{base}{tail}.{ext}"),
        None => format!("{base}{tail}"),
    }
}

/// Il nome senza id, per un path che l'archivio (o questa sua parte) non ha.
fn clean_component(component: &str, is_file: bool) -> String {
    let parts = split_name(component, is_file);
    join_name(&parts.base, &parts.tail, parts.ext.as_deref())
}

fn parent(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

fn last(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn join(dir: &str, name: &str) -> String {
    if dir.is_empty() {
        name.to_string()
    } else {
        format!("{dir}/{name}")
    }
}

/// Un database: il CSV da cui vengono le righe e le note che ne nascono.
struct Database {
    /// Il CSV, così come è nell'archivio.
    csv: String,
    /// La cartella pulita delle sue righe.
    folder: String,
    table: Option<CsvTable>,
    kinds: Vec<Kind>,
    /// Per ogni riga, la pagina che la porta (voce dell'archivio).
    page_of_row: Vec<Option<String>>,
    /// Per ogni riga senza pagina, il path pulito della nota che nasce.
    note_of_row: Vec<Option<String>>,
    /// Il perché di un CSV che non si legge.
    error: Option<PluginError>,
}

/// Il piano dell'export: i nomi nuovi e i database.
pub(crate) struct Layout {
    /// Ogni file dell'archivio → il path pulito, relativo alla destinazione.
    files: HashMap<String, String>,
    /// Ogni cartella dell'archivio → il path pulito.
    dirs: HashMap<String, String>,
    /// I database, per voce del CSV che porta le righe.
    databases: BTreeMap<String, Database>,
    /// I CSV con la sola vista di un database che ha anche `_all.csv`: restano
    /// file, le righe le porta l'altro.
    views: HashSet<String>,
    /// Le pagine che sono la riga di un database: voce → (CSV, riga).
    rows: HashMap<String, (String, usize)>,
    /// Quante voci hanno perso l'id nel nome.
    renamed: usize,
}

/// Il risultato di una pagina convertita: il Markdown e ciò che va detto.
pub(crate) struct Converted {
    pub markdown: String,
    pub warnings: Vec<Message>,
}

/// Una nota che nasce da una riga del CSV senza pagina.
pub(crate) struct RowNote {
    pub path: String,
    pub markdown: String,
    pub line: usize,
}

/// Il CSV di un database, pronto da scrivere.
pub(crate) struct DatabaseEntry {
    pub notes: Vec<RowNote>,
    pub info: Vec<Message>,
    pub warnings: Vec<Message>,
}

impl Layout {
    /// Un export di Notion si riconosce dai nomi: almeno una pagina `.md` o un
    /// database `.csv` col suo id in fondo, oppure la cartella `Export-<uuid>`
    /// sopra a tutto: la seconda parte di un export diviso può avere soltanto
    /// immagini. `names` sono le voci file, già
    /// passate dai controlli di sicurezza dell'archivio.
    pub(crate) fn detect(names: &[&str]) -> Option<Layout> {
        let notion = names.iter().any(|name| {
            let parts = split_name(last(name), true);
            let page = has_extension(name, "md") || has_extension(name, "csv");
            (!parts.id.is_empty() && page)
                || name
                    .split_once('/')
                    .is_some_and(|(top, _)| is_export_root(top))
        });
        notion.then(|| Layout::plan(names))
    }

    fn plan(names: &[&str]) -> Layout {
        // Notion chiude tutto in `Export-<uuid>/`: una cartella che non dice
        // niente a chi legge, e che si toglie solo se contiene ogni voce. Lo
        // stesso vale per la cartella con un altro nome che nasce quando
        // l'export si estrae e si ricomprime («Esportazione Notion…»): una
        // cartella sola sopra a tutto, senza l'id di una pagina, è un
        // involucro. La cartella di una pagina (col suo id) resta.
        let root = names
            .first()
            .and_then(|name| name.split_once('/'))
            .map(|(top, _)| top.to_string())
            .filter(|top| is_export_root(top) || split_name(top, false).id.is_empty())
            .filter(|top| {
                names.iter().all(|name| {
                    name.strip_prefix(top.as_str())
                        .is_some_and(|r| r.starts_with('/'))
                })
            });
        // I figli di ogni cartella dell'archivio, file e cartelle.
        let mut children: BTreeMap<String, BTreeSet<(String, bool)>> = BTreeMap::new();
        for name in names {
            let mut dir = String::new();
            let components: Vec<&str> = name.split('/').collect();
            for (i, component) in components.iter().enumerate() {
                let is_file = i + 1 == components.len();
                children
                    .entry(dir.clone())
                    .or_default()
                    .insert((component.to_string(), is_file));
                dir = join(&dir, component);
            }
        }
        // Il nome nuovo di ogni figlio, deciso fra fratelli: pagina, cartella e
        // CSV dello stesso id restano insieme; id diversi con lo stesso titolo
        // prendono `Titolo 2`, `Titolo 3` nell'ordine degli id.
        let mut renamed_child: HashMap<(String, String, bool), String> = HashMap::new();
        let mut renamed = 0usize;
        for (dir, kids) in &children {
            let mut ids: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
            let mut bases: HashSet<String> = HashSet::new();
            for (component, is_file) in kids {
                let parts = split_name(component, *is_file);
                bases.insert(resolution_key(&parts.base));
                ids.entry(resolution_key(&parts.base))
                    .or_default()
                    .insert(parts.id.clone());
            }
            let mut chosen: HashMap<(String, String), String> = HashMap::new();
            for (key, ids) in &ids {
                // Un file senza id (vuoto) ordina per primo e tiene il suo nome.
                for (n, id) in ids.iter().enumerate() {
                    if n == 0 {
                        continue;
                    }
                    let mut k = n + 1;
                    let suffix = loop {
                        let candidate = format!("{key} {k}");
                        if !bases.contains(&candidate) {
                            bases.insert(candidate);
                            break k;
                        }
                        k += 1;
                    };
                    chosen.insert((key.clone(), id.clone()), suffix.to_string());
                }
            }
            for (component, is_file) in kids {
                let parts = split_name(component, *is_file);
                let base = match chosen.get(&(resolution_key(&parts.base), parts.id.clone())) {
                    Some(suffix) => format!("{} {suffix}", parts.base),
                    None => parts.base.clone(),
                };
                let name = join_name(&base, &parts.tail, parts.ext.as_deref());
                let name = sanitize_component(&name).unwrap_or_else(|| component.clone());
                if name != *component {
                    renamed += 1;
                }
                renamed_child.insert((dir.clone(), component.clone(), *is_file), name);
            }
        }
        let mut files = HashMap::new();
        let mut dirs = HashMap::new();
        for name in names {
            let components: Vec<&str> = name.split('/').collect();
            let mut original = String::new();
            let mut clean = String::new();
            for (i, component) in components.iter().enumerate() {
                let is_file = i + 1 == components.len();
                let key = (original.clone(), component.to_string(), is_file);
                let new = renamed_child
                    .get(&key)
                    .cloned()
                    .unwrap_or_else(|| component.to_string());
                original = join(&original, component);
                let at_root = i == 0 && !is_file && root.as_deref() == Some(*component);
                if !at_root {
                    clean = join(&clean, &new);
                }
                if is_file {
                    files.insert(original.clone(), clean.clone());
                } else {
                    dirs.insert(original.clone(), clean.clone());
                }
            }
        }
        // I database: ogni CSV con l'id, e la cartella delle sue righe (lo
        // stesso nome senza estensione). Con `_all.csv` accanto, le righe
        // vengono da quello: è il CSV con tutte le voci, non solo la vista.
        let mut databases = BTreeMap::new();
        let mut views = HashSet::new();
        let mut by_folder: BTreeMap<String, String> = BTreeMap::new();
        for name in names {
            let parts = split_name(last(name), true);
            if parts.id.is_empty() || !has_extension(name, "csv") {
                continue;
            }
            let folder = join(parent(name), &format!("{} {}", parts.base, parts.id));
            match by_folder.get(&folder) {
                Some(existing) if !parts.tail.is_empty() => {
                    databases.remove(existing);
                    views.insert(existing.clone());
                }
                Some(_) => {
                    views.insert(name.to_string());
                    continue;
                }
                None => {}
            }
            by_folder.insert(folder.clone(), name.to_string());
            let clean_csv = files.get(*name).cloned().unwrap_or_default();
            let clean_folder = dirs.get(&folder).cloned().unwrap_or_else(|| {
                let stem = clean_csv
                    .rsplit_once('.')
                    .map_or(clean_csv.as_str(), |(s, _)| s);
                stem.strip_suffix(parts.tail.as_str())
                    .unwrap_or(stem)
                    .to_string()
            });
            databases.insert(
                name.to_string(),
                Database {
                    csv: name.to_string(),
                    folder: clean_folder,
                    table: None,
                    kinds: Vec::new(),
                    page_of_row: Vec::new(),
                    note_of_row: Vec::new(),
                    error: None,
                },
            );
        }
        Layout {
            files,
            dirs,
            databases,
            views,
            rows: HashMap::new(),
            renamed,
        }
    }

    /// La cartella dell'archivio delle righe di un database.
    fn row_folder(csv: &str) -> String {
        let parts = split_name(last(csv), true);
        join(parent(csv), &format!("{} {}", parts.base, parts.id))
    }

    /// Le voci da leggere prima delle altre: i CSV dei database e le pagine
    /// nelle loro cartelle, che servono per unire righe e pagine.
    pub(crate) fn needs_content(&self, name: &str) -> bool {
        self.databases.contains_key(name)
            || self
                .databases
                .keys()
                .any(|csv| parent(name) == Layout::row_folder(csv) && has_extension(name, "md"))
    }

    /// Legge i database e unisce ogni riga alla sua pagina. `content` dà il
    /// testo di una voce letta prima (`None` se non c'è o non è UTF-8).
    pub(crate) fn read<'a>(&mut self, content: impl Fn(&str) -> Option<&'a str>) {
        let names: Vec<String> = self.files.keys().cloned().collect();
        let mut taken: HashSet<String> = self.files.values().map(|p| resolution_key(p)).collect();
        let mut rows = HashMap::new();
        for database in self.databases.values_mut() {
            let Some(text) = content(&database.csv) else {
                continue;
            };
            let table = match parse_table(text, last(&database.csv), None) {
                Ok(table) => table,
                Err(error) => {
                    database.error = Some(error);
                    continue;
                }
            };
            database.kinds = (0..table.headers.len())
                .map(|column| column_kind(table.rows.iter().map(|row| row[column].as_str())))
                .collect();
            // Le pagine della cartella, col loro titolo: l'H1 che Notion
            // scrive in cima, o il nome pulito se manca.
            let folder = Layout::row_folder(&database.csv);
            let mut pages: Vec<(String, String, String)> = names
                .iter()
                .filter(|name| parent(name) == folder && has_extension(name, "md"))
                .map(|name| {
                    let clean = self.files.get(name).cloned().unwrap_or_default();
                    let stem = last(&clean).trim_end_matches(".md").to_string();
                    let title = content(name)
                        .and_then(heading)
                        .unwrap_or_else(|| stem.clone());
                    (name.clone(), title, stem)
                })
                .collect();
            pages.sort();
            let mut free: Vec<bool> = vec![true; pages.len()];
            let mut page_of_row = Vec::with_capacity(table.rows.len());
            for row in &table.rows {
                let title = row.first().map(|t| t.trim()).unwrap_or("");
                let safe = title_file_stem(title).unwrap_or_default();
                let found = (0..pages.len())
                    .find(|&i| free[i] && pages[i].1 == title)
                    .or_else(|| {
                        (0..pages.len()).find(|&i| {
                            free[i] && resolution_key(&pages[i].2) == resolution_key(&safe)
                        })
                    });
                if let Some(i) = found {
                    free[i] = false;
                }
                page_of_row.push(found.map(|i| pages[i].0.clone()));
            }
            let mut note_of_row = Vec::with_capacity(table.rows.len());
            for (index, (row, page)) in table.rows.iter().zip(&page_of_row).enumerate() {
                if let Some(page) = page {
                    rows.insert(page.clone(), (database.csv.clone(), index));
                    note_of_row.push(None);
                    continue;
                }
                let title = row.first().map(|t| t.trim()).unwrap_or("");
                let stem = title_file_stem(title).unwrap_or_else(|| format!("row {}", index + 1));
                let mut path = join(&database.folder, &format!("{stem}.md"));
                let mut n = 2;
                while !taken.insert(resolution_key(&path)) {
                    path = join(&database.folder, &format!("{stem} {n}.md"));
                    n += 1;
                }
                note_of_row.push(Some(path));
            }
            database.table = Some(table);
            database.page_of_row = page_of_row;
            database.note_of_row = note_of_row;
        }
        self.rows = rows;
    }

    /// Il path pulito di una voce file dell'archivio.
    pub(crate) fn target(&self, name: &str) -> String {
        self.files.get(name).cloned().unwrap_or_else(|| {
            name.split('/')
                .enumerate()
                .map(|(i, c)| clean_component(c, i + 1 == name.split('/').count()))
                .collect::<Vec<_>>()
                .join("/")
        })
    }

    /// Le righe sostituite dal nome pulito: lo si dice una volta nel rapporto.
    pub(crate) fn renamed(&self) -> usize {
        self.renamed
    }

    /// Il CSV di un database, con tutte le voci o con la sola vista.
    pub(crate) fn is_database(&self, name: &str) -> bool {
        self.databases.contains_key(name) || self.views.contains(name)
    }

    /// Il CSV di un database: le note delle righe senza pagina e il rapporto.
    pub(crate) fn database(&self, name: &str) -> Option<DatabaseEntry> {
        let database = self.databases.get(name)?;
        let shown = self.target(name);
        if let Some(error) = &database.error {
            return Some(DatabaseEntry {
                notes: Vec::new(),
                info: Vec::new(),
                warnings: vec![
                    notes::message(
                        notes::NOTION_DATABASE_FAILED,
                        vec![Arg::text("name", shown)],
                    ),
                    notes::failure(error),
                ],
            });
        }
        let Some(table) = &database.table else {
            return Some(DatabaseEntry {
                notes: Vec::new(),
                info: Vec::new(),
                warnings: vec![notes::message(
                    notes::NOTION_DATABASE_NOT_TEXT,
                    vec![Arg::text("name", shown)],
                )],
            });
        };
        let mut notes = Vec::new();
        for (index, path) in database.note_of_row.iter().enumerate() {
            let Some(path) = path else { continue };
            let row = &table.rows[index];
            let title = row.first().map(|t| t.trim()).unwrap_or("");
            let (front, sections) = properties(table, &database.kinds, row);
            let mut body = format!("# {}\n", heading_text(title));
            for section in sections {
                body.push('\n');
                body.push_str(&section);
            }
            notes.push(RowNote {
                path: path.clone(),
                markdown: format!("{front}{body}"),
                line: table.lines.get(index).copied().unwrap_or(index + 2),
            });
        }
        let joined = database.page_of_row.iter().filter(|p| p.is_some()).count();
        let mut info = vec![notes::message(
            notes::NOTION_DATABASE_ROWS,
            vec![
                Arg::text("name", shown.as_str()),
                notes::count("rows", table.rows.len()),
                notes::count("joined", joined),
                notes::count("alone", notes.len()),
            ],
        )];
        let typed = |kind: Kind| {
            table
                .headers
                .iter()
                .zip(&database.kinds)
                .skip(1)
                .filter(|(_, k)| **k == kind)
                .map(|(h, _)| format!("`{h}`"))
                .collect::<Vec<_>>()
        };
        for (kind, key) in [
            (Kind::Number, notes::NOTION_COLUMNS_NUMBERS),
            (Kind::Date, notes::NOTION_COLUMNS_DATES),
            (Kind::Bool, notes::NOTION_COLUMNS_BOOLEANS),
        ] {
            let columns = typed(kind);
            if !columns.is_empty() {
                info.push(notes::message(
                    key,
                    vec![
                        Arg::text("name", shown.as_str()),
                        Arg::text("columns", columns.join(", ")),
                    ],
                ));
            }
        }
        // Le colonne di date con un intervallo: dove va la fine.
        for (column, header) in table.headers.iter().enumerate().skip(1) {
            let ranges = database.kinds.get(column) == Some(&Kind::Date)
                && table.rows.iter().any(|row| {
                    row.get(column).is_some_and(|cell| {
                        matches!(notion_value(cell.trim()), Some(NotionDate::Range(..)))
                    })
                });
            if ranges {
                info.push(notes::message(
                    notes::NOTION_COLUMN_DATE_RANGES,
                    vec![
                        Arg::text("database", shown.as_str()),
                        Arg::text("header", header.as_str()),
                        Arg::text("end", end_key(&table.headers, header)),
                    ],
                ));
            }
        }
        let warnings = mixed_date_columns(table, &database.kinds)
            .into_iter()
            .map(|(header, others, total, example)| {
                notes::message(
                    notes::NOTION_COLUMN_MIXED_DATES,
                    vec![
                        Arg::text("database", shown.as_str()),
                        Arg::text("header", header),
                        notes::count("others", others),
                        notes::count("total", total),
                        Arg::text("example", example),
                    ],
                )
            })
            .collect();
        Some(DatabaseEntry {
            notes,
            info,
            warnings,
        })
    }

    /// Una pagina Markdown dell'export: i link seguono i nomi puliti, i
    /// callout diventano richiami e una pagina riga prende le sue proprietà.
    pub(crate) fn page(&self, name: &str, text: &str) -> Converted {
        let mut warnings = Vec::new();
        let text = text.strip_prefix('\u{feff}').unwrap_or(text);
        let body = self.rewrite_links(name, text);
        let body = asides(&body, &mut warnings);
        let markdown = match self.rows.get(name) {
            Some((csv, index)) => {
                let database = &self.databases[csv];
                let table = database
                    .table
                    .as_ref()
                    .expect("a row comes from a read table");
                let row = &table.rows[*index];
                let (front, sections) = properties(table, &database.kinds, row);
                let mut body = without_property_lines(&body, &table.headers, row);
                for section in sections {
                    if !body.ends_with("\n\n") {
                        body.push_str(if body.ends_with('\n') { "\n" } else { "\n\n" });
                    }
                    body.push_str(&section);
                }
                format!("{front}{body}")
            }
            None => body,
        };
        Converted { markdown, warnings }
    }

    /// I link Markdown relativi che portano a una voce dell'export puntano al
    /// suo nome pulito, relativo alla pagina nella sua cartella nuova.
    fn rewrite_links(&self, from: &str, text: &str) -> String {
        let from_dir = parent(from);
        let new_dir = parent(&self.target(from)).to_string();
        let mut out = String::with_capacity(text.len());
        let mut fence: Option<String> = None;
        for line in text.split_inclusive('\n') {
            let trimmed = line.trim_start();
            if let Some(open) = &fence {
                if trimmed.starts_with(open.as_str()) {
                    fence = None;
                }
                out.push_str(line);
                continue;
            }
            if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
                let mark = trimmed.chars().next().unwrap_or('`');
                fence = Some(trimmed.chars().take_while(|c| *c == mark).collect());
                out.push_str(line);
                continue;
            }
            out.push_str(&self.rewrite_line(line, from_dir, &new_dir));
        }
        out
    }

    fn rewrite_line(&self, line: &str, from_dir: &str, new_dir: &str) -> String {
        let mut out = String::with_capacity(line.len());
        let mut rest = line;
        while let Some(at) = rest.find("](") {
            out.push_str(&rest[..at + 2]);
            rest = &rest[at + 2..];
            let Some((dest, len)) = destination(rest) else {
                continue;
            };
            match self.relink(dest, from_dir, new_dir) {
                Some(new) => out.push_str(&new),
                None => out.push_str(&rest[..len]),
            }
            rest = &rest[len..];
        }
        out.push_str(rest);
        out
    }

    /// Il link nuovo di `dest`, o `None` se resta com'è (un URL, un'ancora,
    /// un path che non è dell'export e non ha id).
    fn relink(&self, dest: &str, from_dir: &str, new_dir: &str) -> Option<String> {
        let inner = dest
            .strip_prefix('<')
            .and_then(|d| d.strip_suffix('>'))
            .unwrap_or(dest);
        if inner.is_empty() || inner.starts_with(['#', '/']) || inner.contains(':') {
            return None;
        }
        let (path, fragment) = match inner.split_once('#') {
            Some((path, fragment)) => (path, Some(fragment)),
            None => (inner, None),
        };
        let decoded = percent_decode(path);
        let resolved = normalize(&join(from_dir, &decoded))?;
        let target = match self.files.get(&resolved) {
            Some(clean) => clean.clone(),
            None => match self.dirs.get(&resolved) {
                Some(clean) => clean.clone(),
                None => {
                    // Un file di un'altra parte dell'archivio: lo stesso nome
                    // senza id, che è quello che riceverà.
                    let components: Vec<&str> = decoded.split('/').collect();
                    let count = components.len();
                    let cleaned: Vec<String> = components
                        .iter()
                        .enumerate()
                        .map(|(i, c)| clean_component(c, i + 1 == count))
                        .collect();
                    if cleaned.iter().zip(&components).all(|(a, b)| a == b) {
                        return None;
                    }
                    let relative = cleaned.join("/");
                    return Some(link_text(&relative, fragment));
                }
            },
        };
        Some(link_text(&relative_path(new_dir, &target), fragment))
    }
}

fn is_export_root(top: &str) -> bool {
    let Some(rest) = top.strip_prefix("Export-") else {
        return false;
    };
    let hex: String = rest.chars().filter(|c| *c != '-').collect();
    is_notion_id(&hex) && rest.len() == 36
}

/// La destinazione di un link che comincia subito dopo `](`: il testo e
/// quanti byte occupa. Le parentesi annidate e la forma `<…>` contano.
fn destination(rest: &str) -> Option<(&str, usize)> {
    if rest.starts_with('<') {
        let end = rest.find('>')?;
        return Some((&rest[..=end], end + 1));
    }
    let mut depth = 0usize;
    for (i, c) in rest.char_indices() {
        match c {
            '(' => depth += 1,
            ')' if depth == 0 => return Some((&rest[..i], i)),
            ')' => depth -= 1,
            ' ' | '\t' | '\n' if depth == 0 => return Some((&rest[..i], i)),
            _ => {}
        }
    }
    None
}

/// Un path relativo con `.` e `..` risolti; `None` se esce dalla radice.
fn normalize(path: &str) -> Option<String> {
    let mut out: Vec<&str> = Vec::new();
    for component in path.split('/') {
        match component {
            "" | "." => {}
            ".." => {
                out.pop()?;
            }
            other => out.push(other),
        }
    }
    Some(out.join("/"))
}

/// Il path di `target` visto dalla cartella `dir` (entrambi dalla radice).
fn relative_path(dir: &str, target: &str) -> String {
    let from: Vec<&str> = dir.split('/').filter(|c| !c.is_empty()).collect();
    let to: Vec<&str> = target.split('/').filter(|c| !c.is_empty()).collect();
    let common = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
    let mut parts: Vec<&str> = vec![".."; from.len() - common];
    parts.extend(&to[common..]);
    parts.join("/")
}

/// La destinazione scritta: gli spazi e i caratteri che chiuderebbero il link
/// in percentuale, come li scrive Notion; il resto com'è.
fn link_text(path: &str, fragment: Option<&str>) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        match c {
            ' ' => out.push_str("%20"),
            '%' => out.push_str("%25"),
            '(' => out.push_str("%28"),
            ')' => out.push_str("%29"),
            '<' => out.push_str("%3C"),
            '>' => out.push_str("%3E"),
            '#' => out.push_str("%23"),
            '?' => out.push_str("%3F"),
            c => out.push(c),
        }
    }
    if let Some(fragment) = fragment {
        out.push('#');
        out.push_str(fragment);
    }
    out
}

/// Il titolo di una pagina di Notion: il primo `# ` in cima.
fn heading(text: &str) -> Option<String> {
    text.trim_start_matches('\u{feff}')
        .lines()
        .find(|line| !line.trim().is_empty())
        .and_then(|line| line.strip_prefix("# "))
        .map(|title| title.trim().to_string())
}

/// Un titolo come testo di un H1: i caratteri che diventerebbero sintassi si
/// proteggono.
fn heading_text(title: &str) -> String {
    let escaped = crate::notion::escape(title);
    if escaped.is_empty() {
        "\\#".into()
    } else {
        escaped
    }
}

/// Il tipo di una colonna: quello che **ogni** valore non vuoto legge.
fn column_kind<'a>(values: impl Iterator<Item = &'a str>) -> Kind {
    let mut kinds = [true; 3];
    let mut any = false;
    for value in values {
        let value = value.trim();
        if value.is_empty() {
            continue;
        }
        any = true;
        kinds[0] &= number(value).is_some();
        kinds[1] &= notion_value(value).is_some();
        kinds[2] &= matches!(value, "Yes" | "No");
    }
    match (any, kinds) {
        (false, _) => Kind::Text,
        (true, [true, _, _]) => Kind::Number,
        (true, [_, true, _]) => Kind::Date,
        (true, [_, _, true]) => Kind::Bool,
        _ => Kind::Text,
    }
}

/// Il frontmatter di una riga e le celle che vanno nel corpo (lunghe o su più
/// righe, come per ogni CSV). La prima colonna è il titolo: sta nel nome del
/// file e nell'H1, non fra le proprietà.
fn properties(table: &CsvTable, kinds: &[Kind], row: &[String]) -> (String, Vec<String>) {
    let mut front = String::new();
    let mut sections = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (column, header) in table.headers.iter().enumerate().skip(1) {
        let cell = row.get(column).map(String::as_str).unwrap_or("");
        let value = cell.trim();
        if value.is_empty() {
            continue;
        }
        let mut key = if header.is_empty() {
            format!("col_{column}")
        } else {
            header.clone()
        };
        let mut n = 2;
        while !seen.insert(resolution_key(&key)) {
            key = format!("{header}_{n}");
            n += 1;
        }
        if cell.contains('\n') || cell.contains('\r') || cell.len() > 500 {
            sections.push(format!("## {key}\n\n{cell}\n"));
            continue;
        }
        let kind = kinds.get(column).copied().unwrap_or(Kind::Text);
        if kind == Kind::Date {
            if let Some(NotionDate::Range(start, end)) = notion_value(value) {
                // L'intervallo diventa due date: l'inizio nella colonna, la
                // fine nella proprietà accanto, come le legge la linea del
                // tempo della Base (`start` ed `end`).
                let end_name = claim_end_key(&table.headers, &key, &mut seen);
                front.push_str(&format!("{}: {start}\n", yaml_key(&key)));
                front.push_str(&format!("{}: {end}\n", yaml_key(&end_name)));
                continue;
            }
        }
        let written = match kind {
            Kind::Number => number(value).map(str::to_string),
            Kind::Date => match notion_value(value) {
                Some(NotionDate::Single(day)) => Some(day),
                _ => None,
            },
            Kind::Bool => Some(if value == "Yes" { "true" } else { "false" }.to_string()),
            Kind::Text => None,
        }
        .unwrap_or_else(|| yaml_text(cell));
        front.push_str(&format!("{}: {written}\n", yaml_key(&key)));
    }
    let front = if front.is_empty() {
        String::new()
    } else {
        format!("---\n{front}---\n\n")
    };
    (front, sections)
}

/// Una colonna che Notion scriveva come data ma con un valore che non lo è
/// resta testo, intera: lo si dice col conto e col primo valore che non si
/// legge, così la persona sa dove guardare. Una colonna di testo con
/// qualche data ISO scritta a mano non è una data di Notion e non si segnala.
fn mixed_date_columns(table: &CsvTable, kinds: &[Kind]) -> Vec<(String, usize, usize, String)> {
    let mut found = Vec::new();
    for (column, header) in table.headers.iter().enumerate().skip(1) {
        if kinds.get(column).copied() != Some(Kind::Text) {
            continue;
        }
        let values: Vec<&str> = table
            .rows
            .iter()
            .filter_map(|row| row.get(column))
            .map(|cell| cell.trim())
            .filter(|cell| !cell.is_empty())
            .collect();
        if !values.iter().any(|value| is_long_form(value)) {
            continue;
        }
        let others: Vec<&str> = values
            .iter()
            .copied()
            .filter(|value| notion_value(value).is_none())
            .collect();
        if let Some(first) = others.first() {
            let mut example: String = first.chars().take(40).collect();
            if first.chars().count() > 40 {
                example.push('…');
            }
            found.push((header.clone(), others.len(), values.len(), example));
        }
    }
    found
}

/// Le righe `Chiave: valore` che Notion scrive sotto il titolo di una pagina
/// riga (o in cima, prima del titolo), quando ripetono una colonna del CSV
/// col suo stesso valore: ora sono proprietà. Una riga che dice altro resta
/// nel corpo, e un paragrafo che non è fatto solo di `Chiave: valore` non si
/// tocca.
fn without_property_lines(body: &str, headers: &[String], row: &[String]) -> String {
    let lines: Vec<&str> = body.split_inclusive('\n').collect();
    let Some(first) = lines.iter().position(|l| !l.trim().is_empty()) else {
        return body.to_string();
    };
    let mut start = first;
    if lines[first].starts_with("# ") {
        start += 1;
        while start < lines.len() && lines[start].trim().is_empty() {
            start += 1;
        }
    }
    let end = (start..lines.len())
        .find(|&i| lines[i].trim().is_empty())
        .unwrap_or(lines.len());
    let block = &lines[start..end];
    if block.is_empty() || !block.iter().all(|line| line.contains(": ")) {
        return body.to_string();
    }
    let kept: Vec<&str> = block
        .iter()
        .copied()
        .filter(|line| {
            let (key, value) = line.split_once(": ").expect("checked above");
            headers
                .iter()
                .position(|h| h == key.trim())
                .and_then(|column| row.get(column))
                .is_none_or(|cell| cell.trim() != value.trim())
        })
        .collect();
    let mut out: String = lines[..start].concat();
    out.push_str(&kept.concat());
    let mut rest = end;
    if kept.is_empty() {
        while rest < lines.len() && lines[rest].trim().is_empty() {
            rest += 1;
        }
    }
    out.push_str(&lines[rest..].concat());
    out
}

/// `<aside>…</aside>` (il callout dell'export) diventa `> [!note]`, col testo
/// citato riga per riga com'era. Un `<aside>` senza chiusura resta com'è, e lo
/// si dice; quelli scritti dentro un blocco di codice sono testo della persona.
fn asides(text: &str, warnings: &mut Vec<Message>) -> String {
    const OPEN: &str = "<aside>";
    const CLOSE: &str = "</aside>";
    if !text.contains(OPEN) {
        return text.to_string();
    }
    // Per CommonMark un `<aside>` apre un blocco HTML, che nasconde i recinti
    // delle righe dopo. Nella nota però quel testo sarà prosa: si legge con una
    // parola sola al posto dei tag, lunga uguale (con righe vuote) perché le
    // posizioni restino quelle.
    let blank = |tag: &str| format!("x{}", "\n".repeat(tag.len() - 1));
    let masked = text
        .replace(OPEN, &blank(OPEN))
        .replace(CLOSE, &blank(CLOSE));
    let read = crate::prose::read(&masked);
    let in_code = |at: usize| {
        let line = read.partition_point(|line| line.next <= at);
        read.get(line)
            .is_some_and(|line| matches!(line.kind, LineKind::Fence | LineKind::Code))
    };

    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    let mut starts = Vec::with_capacity(lines.len());
    let mut at = 0;
    for line in &lines {
        starts.push(at);
        at += line.len();
    }
    let mut out = String::with_capacity(text.len());
    let mut may_close = true;
    let mut i = 0;
    while i < lines.len() {
        let indent = lines[i].len() - lines[i].trim_start().len();
        let opens = lines[i][indent..].starts_with(OPEN) && !in_code(starts[i] + indent);
        if !opens {
            out.push_str(lines[i]);
            i += 1;
            continue;
        }
        // Le righe di dentro, ognuna con la sua fine di riga.
        let mut inner: Vec<&str> = Vec::new();
        let mut from = indent + OPEN.len();
        let mut j = i;
        let closed = loop {
            let Some(line) = lines.get(j).filter(|_| may_close) else {
                break false;
            };
            if let Some(before) = line.trim_end().strip_suffix(CLOSE) {
                if before.len() >= from && !in_code(starts[j] + before.len()) {
                    inner.push(&before[from..]);
                    break true;
                }
            }
            inner.push(&line[from..]);
            from = 0;
            j += 1;
        };
        if !closed {
            // Da qui in poi non c'è una chiusura per nessuno: non si ricerca.
            may_close = false;
            warnings.push(notes::message(notes::NOTION_ASIDE_UNCLOSED, Vec::new()));
            out.push_str(lines[i]);
            i += 1;
            continue;
        }
        let filled = |line: &&str| !line.trim().is_empty();
        let first = inner.iter().position(filled).unwrap_or(inner.len());
        let last = inner.iter().rposition(filled).map_or(first, |at| at + 1);
        out.push_str("> [!note]\n");
        for content in &inner[first..last] {
            out.push('>');
            if !content.trim_end_matches(['\n', '\r']).is_empty() {
                out.push(' ');
            }
            out.push_str(content);
            if !content.ends_with('\n') {
                out.push('\n');
            }
        }
        i = j + 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID_A: &str = "0123456789abcdef0123456789abcdef";
    const ID_B: &str = "fedcba9876543210fedcba9876543210";

    #[test]
    fn the_id_leaves_the_name_and_same_titles_get_a_number() {
        let names = [
            format!("Note {ID_A}.md"),
            format!("Note {ID_B}.md"),
            format!("Note {ID_B}/Figlia {ID_A}.md"),
            "figura.png".to_string(),
        ];
        let refs: Vec<&str> = names.iter().map(String::as_str).collect();
        let layout = Layout::detect(&refs).expect("a Notion export");
        assert_eq!(layout.target(&names[0]), "Note.md");
        assert_eq!(layout.target(&names[1]), "Note 2.md");
        assert_eq!(layout.target(&names[2]), "Note 2/Figlia.md");
        assert_eq!(layout.target(&names[3]), "figura.png");
    }

    #[test]
    fn an_archive_without_ids_is_not_notion() {
        assert!(Layout::detect(&["a/b.md", "c.csv"]).is_none());
    }

    #[test]
    fn the_export_root_folder_goes_away() {
        let names = [
            format!("Export-3e9d1f0a-7b2c-4d6e-8f10-a5b6c7d8e9f0/Pagina {ID_A}.md"),
            "Export-3e9d1f0a-7b2c-4d6e-8f10-a5b6c7d8e9f0/foto.png".to_string(),
        ];
        let refs: Vec<&str> = names.iter().map(String::as_str).collect();
        let layout = Layout::detect(&refs).unwrap();
        assert_eq!(layout.target(&names[0]), "Pagina.md");
        assert_eq!(layout.target(&names[1]), "foto.png");
    }

    #[test]
    fn a_wrapping_folder_with_another_name_goes_away_but_a_page_folder_stays() {
        // L'export estratto e ricompresso: la cartella sopra a tutto ha il
        // nome che le ha dato chi l'ha ricompresso (IMP-710).
        let names = [
            format!("Esportazione Notion del team/Pagina {ID_A}.md"),
            format!("Esportazione Notion del team/Pagina {ID_A}/Figlia {ID_B}.md"),
            "Esportazione Notion del team/foto.png".to_string(),
        ];
        let refs: Vec<&str> = names.iter().map(String::as_str).collect();
        let layout = Layout::detect(&refs).unwrap();
        assert_eq!(layout.target(&names[0]), "Pagina.md");
        assert_eq!(layout.target(&names[1]), "Pagina/Figlia.md");
        assert_eq!(layout.target(&names[2]), "foto.png");

        // Una cartella con l'id è una pagina: tiene il suo titolo.
        let names = [format!("Diario {ID_A}/Oggi {ID_B}.md")];
        let refs: Vec<&str> = names.iter().map(String::as_str).collect();
        let layout = Layout::detect(&refs).unwrap();
        assert_eq!(layout.target(&names[0]), "Diario/Oggi.md");

        // Una voce fuori dalla cartella: la cartella resta.
        let names = [
            format!("Cartella/Pagina {ID_A}.md"),
            "altro.png".to_string(),
        ];
        let refs: Vec<&str> = names.iter().map(String::as_str).collect();
        let layout = Layout::detect(&refs).unwrap();
        assert_eq!(layout.target(&names[0]), "Cartella/Pagina.md");
    }

    #[test]
    fn a_column_is_typed_only_when_every_value_reads() {
        assert_eq!(column_kind(["450", "", "12.5"].into_iter()), Kind::Number);
        assert_eq!(column_kind(["450", "n/d"].into_iter()), Kind::Text);
        assert_eq!(column_kind(["007"].into_iter()), Kind::Text);
        assert_eq!(column_kind(["1,500"].into_iter()), Kind::Text);
        assert_eq!(
            column_kind(["December 8, 2026", "2026-01-02"].into_iter()),
            Kind::Date
        );
        assert_eq!(column_kind(["Yes", "No"].into_iter()), Kind::Bool);
        assert_eq!(column_kind(["", ""].into_iter()), Kind::Text);
    }

    /// Valori presi dall'export di prova «Fatture» (i nomi dei clienti sono
    /// di fantasia), con un intervallo e un valore che non è una data.
    const SPRINTS: &str = "Nome,Periodo,Periodo fine,Scadenza,Creato\n\
         Sprint 3,\"November 2, 2026 → November 13, 2026\",x,\"October 2, 2026\",\"October 1, 2026 3:30 PM (GMT+2)\"\n\
         Sprint 4,\"November 16, 2026\",,presto,\"October 1, 2026 9:05 AM (GMT+2)\"\n\
         Sprint 5,\"November 30, 2026 9:00 AM → 5:00 PM\",,\"December 4, 2026\",\"2026-10-01\"\n";

    fn sprint_rows() -> (CsvTable, Vec<Kind>) {
        let table = parse_table(SPRINTS, "a.csv", None).expect("the CSV reads");
        let kinds = (0..table.headers.len())
            .map(|column| column_kind(table.rows.iter().map(|row| row[column].as_str())))
            .collect();
        (table, kinds)
    }

    #[test]
    fn a_range_becomes_start_and_end_and_a_zone_becomes_an_offset() {
        let (table, kinds) = sprint_rows();
        assert_eq!(kinds[1], Kind::Date);
        assert_eq!(kinds[3], Kind::Text);
        assert_eq!(kinds[4], Kind::Date);
        let (front, _) = properties(&table, &kinds, &table.rows[0]);
        // «Periodo fine» è già una colonna: la fine prende «Periodo fine 2».
        assert_eq!(
            front,
            "---\nPeriodo: 2026-11-02\nPeriodo fine 2: 2026-11-13\nPeriodo fine: x\n\
             Scadenza: October 2, 2026\nCreato: 2026-10-01T15:30+02:00\n---\n\n"
        );
        let (front, _) = properties(&table, &kinds, &table.rows[1]);
        assert!(front.contains("Periodo: 2026-11-16\n"), "{front}");
        assert!(!front.contains("Periodo fine 2"), "{front}");
        let (front, _) = properties(&table, &kinds, &table.rows[2]);
        assert!(
            front.contains("Periodo: 2026-11-30T09:00\nPeriodo fine 2: 2026-11-30T17:00\n"),
            "{front}"
        );
        assert!(front.contains("Creato: 2026-10-01\n"), "{front}");
    }

    #[test]
    fn a_notion_date_column_with_one_other_value_stays_text_and_says_so() {
        let (table, kinds) = sprint_rows();
        assert_eq!(
            mixed_date_columns(&table, &kinds),
            vec![("Scadenza".to_string(), 1, 3, "presto".to_string())]
        );
        // Una colonna di testo con una sola data ISO scritta a mano non si
        // segnala: non era una data di Notion.
        let table = parse_table("Nome,Nota\na,2026-10-02\nb,ciao\n", "a.csv", None).expect("reads");
        let kinds = vec![Kind::Text, Kind::Text];
        assert!(mixed_date_columns(&table, &kinds).is_empty());
    }

    #[test]
    fn an_aside_becomes_a_note_callout() {
        let mut warnings = Vec::new();
        let out = asides(
            "Prima\n\n<aside>\n💡 Qui le specifiche.\n\nSeconda riga.\n</aside>\n\nDopo\n",
            &mut warnings,
        );
        assert_eq!(
            out,
            "Prima\n\n> [!note]\n> 💡 Qui le specifiche.\n>\n> Seconda riga.\n\nDopo\n"
        );
        assert!(warnings.is_empty());
        // Gli a capo voluti (due spazi in fondo) restano.
        assert_eq!(
            asides("<aside>\nuna  \ndue\n</aside>\n", &mut warnings),
            "> [!note]\n> una  \n> due\n"
        );
        let open = asides("<aside>\nsenza fine\n", &mut warnings);
        assert_eq!(open, "<aside>\nsenza fine\n");
        assert_eq!(warnings.len(), 1);
    }

    /// Molti `<aside>` mai chiusi non si cercano la chiusura uno per uno.
    #[test]
    fn many_open_asides_cost_their_length() {
        for piece in ["<aside>\n", "<aside>\na\n\n", "<aside>\na\n</aside>\n"] {
            let grows = crate::prose::growth(4_000, |n| {
                std::hint::black_box(asides(&piece.repeat(n), &mut Vec::new()));
            });
            assert!(grows < 10.0, "{piece:?}: {grows:.1} volte");
        }
    }

    /// Un `<aside>` scritto dentro un blocco di codice è un esempio della
    /// persona: resta, e non chiude quello che lo contiene.
    #[test]
    fn an_aside_inside_code_is_left_alone() {
        let mut warnings = Vec::new();
        let html = "```html\n<aside>\n  a  \n</aside>\n```\n";
        assert_eq!(asides(html, &mut warnings), html);
        let indented = "Prima\n\n    <aside>\n    a\n    </aside>\n";
        assert_eq!(asides(indented, &mut warnings), indented);
        assert_eq!(
            asides(
                "<aside>\n💡 Così:\n```html\n<b>  \n  \n</aside>\n```\nfine\n</aside>\nDopo\n",
                &mut warnings
            ),
            "> [!note]\n> 💡 Così:\n> ```html\n> <b>  \n>   \n> </aside>\n> ```\n> fine\nDopo\n"
        );
        assert!(warnings.is_empty(), "{warnings:?}");
    }

    #[test]
    fn links_follow_the_clean_names_from_their_folder() {
        let names = [
            format!("Home {ID_A}.md"),
            format!("Home {ID_A}/Figlia {ID_B}.md"),
        ];
        let refs: Vec<&str> = names.iter().map(String::as_str).collect();
        let layout = Layout::detect(&refs).unwrap();
        let home = layout.page(
            &names[0],
            &format!(
                "[Figlia](Home%20{ID_A}/Figlia%20{ID_B}.md#parte) [sito](https://example.com/a%20b) [altrove](Altro%20{ID_B}.md)\n```\n[x](Home%20{ID_A}/Figlia%20{ID_B}.md)\n```\n"
            ),
        );
        assert_eq!(
            home.markdown,
            format!(
                "[Figlia](Home/Figlia.md#parte) [sito](https://example.com/a%20b) [altrove](Altro.md)\n```\n[x](Home%20{ID_A}/Figlia%20{ID_B}.md)\n```\n"
            )
        );
        let child = layout.page(&names[1], &format!("[su](../Home%20{ID_A}.md)\n"));
        assert_eq!(child.markdown, "[su](../Home.md)\n");
    }

    #[test]
    fn property_lines_that_repeat_the_csv_leave_the_body() {
        let headers = vec!["Nome".to_string(), "Stato".to_string(), "Nota".to_string()];
        let row = vec!["A".to_string(), "Fatto".to_string(), "x".to_string()];
        assert_eq!(
            without_property_lines(
                "# A\n\nStato: Fatto\nNota: diversa\n\nTesto\n",
                &headers,
                &row
            ),
            "# A\n\nNota: diversa\n\nTesto\n"
        );
        assert_eq!(
            without_property_lines("# A\n\nStato: Fatto\n\nTesto\n", &headers, &row),
            "# A\n\nTesto\n"
        );
        assert_eq!(
            without_property_lines("Stato: Fatto\n\n# A\n\nTesto\n", &headers, &row),
            "# A\n\nTesto\n"
        );
        // Un paragrafo che non è un elenco di proprietà resta intero.
        assert_eq!(
            without_property_lines("# A\n\nStato: Fatto\nil resto\n", &headers, &row),
            "# A\n\nStato: Fatto\nil resto\n"
        );
    }
}
