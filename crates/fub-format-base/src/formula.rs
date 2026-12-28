//! Valutatore di formule limitato per `.base`: parser e interprete puri,
//! senza `eval`, con budget su passi/profondità e cicli rilevati dal chiamante
//! (grafo delle dipendenze fra formule, errore tipizzato sui cicli).
//!
//! Tipi: numeri (f64), stringhe, booleani, date/durate (millisecondi interi),
//! liste, oggetti piatti, file/link come record `{ path, label }`.
//! Namespace: `prop.<nome>` (proprietà della nota), `file.<campo>`
//! (metadati del file), `container.<campo>` (metadati del documento ospite),
//! `formula.<nome>` (altre formule della stessa base).
//!
//! Il riepilogo di una Relazione, `rollup(prop.libri, "sum", "pagine")`, legge
//! le proprietà delle note legate che il chiamante ha messo nel contesto
//! ([`RowContext::linked`]): un livello solo, mai le formule né i riepiloghi di
//! quelle note, quindi un giro di relazioni non gira.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use thiserror::Error;

mod args;
mod eval;
mod methods;
mod parse;

#[cfg(test)]
use args::civil_from_days;
use args::{
    aggregate_numbers, date_arg, eval_contains, eval_contains_all, eval_contains_any, eval_slice,
    format_date, link_target, list_arg, number_arg, parse_duration_ms, parse_iso_date_ms,
    relative_time, sort_key, start_of_day_ms, string_arg, tag_names,
};
use eval::{eval, function_arity, truthy};
use methods::{
    budgeted_join, budgeted_replace, budgeted_split, eval_date_field, eval_duration_field,
    eval_list_method, eval_text_method, parse_date_value, parse_duration_value, to_number,
};
use parse::Parser;

/// Limiti del valutatore (congelati con la matrice delle funzioni).
pub const MAX_FORMULA_BYTES: usize = 8 * 1024;
pub const MAX_FORMULA_DEPTH: usize = 32;
pub const MAX_FORMULA_STEPS: u64 = 50_000;
/// Quanti livelli il **parser** apre uno dentro l'altro: parentesi, segni,
/// anelli di una catena di operatori, campi, liste e argomenti contano uno
/// ciascuno. Non è un secondo limite semantico — quello resta
/// [`MAX_FORMULA_DEPTH`], che il valutatore applica — ma il tetto della
/// discesa ricorsiva: prima `((((…))))` in 8 KiB scendeva di una decina di
/// frame per parentesi ed esauriva lo stack prima di arrivare al valutatore.
/// È largo abbastanza da non rifiutare niente che il valutatore accetti.
const MAX_PARSE_DEPTH: usize = 4 * MAX_FORMULA_DEPTH;
/// Tetti sugli intermedi PRIMA di concat/allocazione (non solo JSON finale).
pub const MAX_TEXT_BYTES: usize = 256 * 1024;
pub const MAX_TEXT_LIST_ITEMS: usize = 10_000;
/// Il peso di un valore che una formula **costruisce**, tutto compreso
/// ([`BaseValue::weight`]): il tetto degli elementi conta un livello solo, e
/// una lista di liste cresce lo stesso. È quanto pesa al più la risposta di
/// una Base: un valore più grande non arriverebbe comunque a chi legge.
pub const MAX_VALUE_BYTES: usize = 8 * 1024 * 1024;
/// Quanti livelli di liste e oggetti ha un valore costruito: copiarlo e
/// liberarlo scende di un frame per livello.
pub const MAX_VALUE_DEPTH: usize = 64;
/// Quanto può costruire in tutto una valutazione, per passo di budget.
const BUILT_BYTES_PER_STEP: u64 = 64 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FormulaErrorCode {
    Parse,
    Name,
    Value,
    DivZero,
    Cycle,
    Budget,
}

impl FormulaErrorCode {
    pub fn display(self) -> &'static str {
        match self {
            Self::Parse => "#PARSE!",
            Self::Name => "#NAME?",
            Self::Value => "#VALUE!",
            Self::DivZero => "#DIV/0!",
            Self::Cycle => "#CYCLE!",
            Self::Budget => "#BUDGET!",
        }
    }
}

#[derive(Debug, Error)]
pub enum EvalError {
    #[error("formula: {0}")]
    Parse(String),
    #[error("nome sconosciuto: {0}")]
    Name(String),
    #[error("tipo non valido: {0}")]
    Value(String),
    #[error("divisione per zero")]
    DivZero,
    #[error("ciclo fra formule: {0}")]
    Cycle(String),
    #[error("budget formule esaurito")]
    Budget,
}

impl EvalError {
    pub fn code(&self) -> FormulaErrorCode {
        match self {
            Self::Parse(_) => FormulaErrorCode::Parse,
            Self::Name(_) => FormulaErrorCode::Name,
            Self::Value(_) => FormulaErrorCode::Value,
            Self::DivZero => FormulaErrorCode::DivZero,
            Self::Cycle(_) => FormulaErrorCode::Cycle,
            Self::Budget => FormulaErrorCode::Budget,
        }
    }
}

/// Valore di una formula (seriale sul confine custom).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
pub enum BaseValue {
    Empty,
    Number(f64),
    Text(String),
    Bool(bool),
    /// Millisecondi interi (date come epoch-ms, durate come ms).
    Date(i64),
    Duration(i64),
    List(Vec<BaseValue>),
    Object(BTreeMap<String, BaseValue>),
    /// File/link: record piatto, mai navigazione implicita.
    File {
        path: String,
        label: Option<String>,
    },
    Link {
        target: String,
        label: Option<String>,
    },
    Error(FormulaErrorCode),
}

impl BaseValue {
    /// I byte che il valore tiene in memoria, coi suoi elementi; `None` oltre
    /// [`MAX_VALUE_BYTES`] o [`MAX_VALUE_DEPTH`]. Si ferma al tetto: misurare
    /// non costa più di quanto è ammesso.
    pub fn weight(&self) -> Option<usize> {
        let mut left = MAX_VALUE_BYTES;
        self.take_from(&mut left)?;
        Some(MAX_VALUE_BYTES - left)
    }

    /// Toglie il peso del valore da un tetto diviso fra più valori; `None` se
    /// non ci sta.
    pub fn take_from(&self, left: &mut usize) -> Option<()> {
        self.weigh(left, 0)
    }

    /// Toglie da `left` il peso del valore, che sta a `depth` livelli.
    fn weigh(&self, left: &mut usize, depth: usize) -> Option<()> {
        if depth > MAX_VALUE_DEPTH {
            return None;
        }
        let label = |label: &Option<String>| label.as_ref().map_or(0, String::len);
        let text = match self {
            Self::Text(text) => text.len(),
            Self::File {
                path: name,
                label: l,
            }
            | Self::Link {
                target: name,
                label: l,
            } => name.len() + label(l),
            Self::List(items) => {
                for item in items {
                    item.weigh(left, depth + 1)?;
                }
                0
            }
            Self::Object(fields) => {
                for (key, value) in fields {
                    *left = left.checked_sub(size_of::<String>() + key.len())?;
                    value.weigh(left, depth + 1)?;
                }
                0
            }
            Self::Empty
            | Self::Number(_)
            | Self::Bool(_)
            | Self::Date(_)
            | Self::Duration(_)
            | Self::Error(_) => 0,
        };
        *left = left.checked_sub(size_of::<Self>() + text)?;
        Some(())
    }

    pub fn display(&self) -> String {
        self.display_capped(MAX_TEXT_BYTES)
    }

    /// Display con tetto: oltre il limite, errore di budget a chi chiama
    /// (nessuna stringa gigante materializzata per sbaglio).
    fn display_capped(&self, cap: usize) -> String {
        match self {
            Self::Empty => String::new(),
            Self::Number(n) => {
                // Solo gli interi dentro i64 passano dal cast: oltre si usa il
                // testo di f64 per evitare la saturazione a i64::MAX/MIN.
                if n.fract() == 0.0
                    && n.is_finite()
                    && *n >= i64::MIN as f64
                    && *n < (1u64 << 63) as f64
                {
                    format!("{}", *n as i64)
                } else {
                    format!("{n}")
                }
            }
            Self::Text(s) => s.clone(),
            Self::Bool(true) => "true".to_string(),
            Self::Bool(false) => "false".to_string(),
            Self::Date(ms) => format!("{ms}"),
            Self::Duration(ms) => format!("{ms}"),
            Self::List(items) => {
                let mut out = String::new();
                for (index, item) in items.iter().enumerate() {
                    if index > 0 {
                        out.push_str(", ");
                    }
                    out.push_str(&item.display_capped(cap.saturating_sub(out.len())));
                    if out.len() > cap {
                        out.truncate(out.floor_char_boundary(cap));
                        break;
                    }
                }
                out
            }
            Self::Object(map) => serde_json::to_string(map).unwrap_or_default(),
            Self::File { path, .. } => path.clone(),
            Self::Link { target, .. } => target.clone(),
            Self::Error(code) => code.display().to_string(),
        }
    }

    pub fn is_empty(&self) -> bool {
        matches!(self, Self::Empty)
            || matches!(self, Self::Text(s) if s.is_empty())
            || matches!(self, Self::List(v) if v.is_empty())
    }

    fn type_name(&self) -> &'static str {
        match self {
            Self::Empty => "empty",
            Self::Number(_) => "number",
            Self::Text(_) => "string",
            Self::Bool(_) => "bool",
            Self::Date(_) => "date",
            Self::Duration(_) => "duration",
            Self::List(_) => "list",
            Self::Object(_) => "object",
            Self::File { .. } => "file",
            Self::Link { .. } => "link",
            Self::Error(_) => "error",
        }
    }
}

/// Budget di valutazione (passi): condiviso fra tutte le formule di una riga.
#[derive(Clone, Debug)]
pub struct EvalBudget {
    pub steps_left: u64,
    /// Byte che le formule possono ancora costruire, buttati via compresi.
    built_left: u64,
}

impl EvalBudget {
    pub fn new(steps: u64) -> Self {
        Self {
            steps_left: steps,
            built_left: steps.saturating_mul(BUILT_BYTES_PER_STEP),
        }
    }

    /// Addebita un valore appena costruito.
    fn built(&mut self, value: &BaseValue) -> Result<(), EvalError> {
        let weight = value.weight().ok_or(EvalError::Budget)?;
        self.built_left = self
            .built_left
            .checked_sub(weight as u64)
            .ok_or(EvalError::Budget)?;
        Ok(())
    }

    fn step(&mut self) -> Result<(), EvalError> {
        match self.steps_left.checked_sub(1) {
            Some(left) => {
                self.steps_left = left;
                Ok(())
            }
            None => Err(EvalError::Budget),
        }
    }
}

/// Una nota legata da una Relazione, con le sue proprietà normalizzate.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LinkedNote {
    /// Il documento a cui il link risolve: due link scritti in modo diverso
    /// (`[[Dune]]`, `[[Libri/Dune]]`) che risolvono allo stesso documento sono
    /// la stessa nota legata.
    pub doc: String,
    pub props: BTreeMap<String, BaseValue>,
}

/// Le note legate, per pagina del link com'è scritta (`Dune` per `[[Dune]]`):
/// la risoluzione la fa chi chiama, con le regole del vault. Una pagina che non
/// c'è è un link rotto.
pub type LinkedNotes = BTreeMap<String, LinkedNote>;

/// I cinque riepiloghi di una Relazione, coi nomi che `rollup` accetta.
pub const ROLLUP_AGGREGATES: [&str; 5] = ["count", "sum", "average", "min", "max"];

/// Contesto di una riga: proprietà normalizzate, metadati file, formule già
/// valutate (il chiamante risolve l'ordine e i cicli).
#[derive(Clone, Debug, Default)]
pub struct RowContext {
    pub props: BTreeMap<String, BaseValue>,
    pub file: BTreeMap<String, BaseValue>,
    /// Metadati del documento che contiene la definizione, non della riga.
    pub container: BTreeMap<String, BaseValue>,
    pub formulas: BTreeMap<String, BaseValue>,
    /// Millisecondi epoch "adesso" (iniettati dall'host, mai orologio qui).
    pub now_ms: i64,
    /// Le note legate dalle Relazioni delle righe, condivise da tutte le righe
    /// di una derivazione: le legge solo `rollup`.
    pub linked: Arc<LinkedNotes>,
    /// Le note che legano la riga, per chiave (`linked_from.<chiave>`): le
    /// calcola `derive`; le formule non le leggono.
    pub linked_from: BTreeMap<String, BaseValue>,
}

/// AST della formula (non seriale: resta nel formato, al confine solo testo).
#[derive(Clone, Debug, PartialEq)]
pub enum FormulaAst {
    Number(f64),
    Text(String),
    Bool(bool),
    Empty,
    Ref(FormulaRef),
    Unary(UnaryOp, Box<FormulaAst>),
    Binary(BinaryOp, Box<FormulaAst>, Box<FormulaAst>),
    Call(String, Vec<FormulaAst>),
    Field(Box<FormulaAst>, String),
    List(Vec<FormulaAst>),
}

#[derive(Clone, Debug, PartialEq)]
pub enum FormulaRef {
    Prop(String),
    Container(String),
    File(String),
    Formula(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UnaryOp {
    Plus,
    Minus,
    Not,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BinaryOp {
    Add,
    Sub,
    Mul,
    Div,
    Mod,
    Eq,
    NotEq,
    Gt,
    Gte,
    Lt,
    Lte,
    And,
    Or,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Formula {
    pub source: String,
    pub ast: FormulaAst,
    /// Nomi `formula.<x>` referenziati (per il rilevamento cicli del chiamante).
    pub dependencies: Vec<String>,
    /// Chiavi `prop.<x>` / nude referenziate (per pianificare la select).
    pub prop_deps: Vec<String>,
    /// Chiavi `file.<x>` referenziate (sintetizzate dal client, mai in select).
    pub file_deps: Vec<String>,
    /// Chiavi `container.<x>` referenziate (metadati del documento ospite).
    pub container_deps: Vec<String>,
    /// Le Relazioni riepilogate da `rollup` (il primo argomento): il
    /// chiamante ne risolve i link e mette le note legate nel contesto.
    pub relation_deps: Vec<String>,
    /// Le proprietà delle note legate che `rollup` legge (il terzo argomento).
    pub linked_deps: Vec<String>,
}

impl Formula {
    pub fn parse(source: &str) -> Result<Self, EvalError> {
        if source.len() > MAX_FORMULA_BYTES {
            return Err(EvalError::Parse("formula troppo lunga".to_string()));
        }
        let mut parser = Parser::new(source);
        let ast = parser.parse_expr().map_err(EvalError::Parse)?;
        parser.expect_eof().map_err(EvalError::Parse)?;
        let mut dependencies = Vec::new();
        collect_formula_deps(&ast, &mut dependencies);
        dependencies.sort();
        dependencies.dedup();
        let mut prop_deps = Vec::new();
        let mut file_deps = Vec::new();
        let mut container_deps = Vec::new();
        collect_prop_file_deps(&ast, &mut prop_deps, &mut file_deps, &mut container_deps);
        prop_deps.sort();
        prop_deps.dedup();
        file_deps.sort();
        file_deps.dedup();
        container_deps.sort();
        container_deps.dedup();
        let mut relation_deps = Vec::new();
        let mut linked_deps = Vec::new();
        collect_rollups(&ast, &mut relation_deps, &mut linked_deps).map_err(EvalError::Parse)?;
        relation_deps.sort();
        relation_deps.dedup();
        linked_deps.sort();
        linked_deps.dedup();
        Ok(Self {
            source: source.to_string(),
            ast,
            dependencies,
            prop_deps,
            file_deps,
            container_deps,
            relation_deps,
            linked_deps,
        })
    }

    pub fn evaluate(&self, ctx: &RowContext, budget: &mut EvalBudget) -> BaseValue {
        match eval(&self.ast, ctx, budget, 0) {
            Ok(value) => value,
            Err(error) => BaseValue::Error(error.code()),
        }
    }
}

fn collect_formula_deps(ast: &FormulaAst, out: &mut Vec<String>) {
    match ast {
        FormulaAst::Ref(FormulaRef::Formula(name)) => out.push(name.clone()),
        FormulaAst::Unary(_, inner) => collect_formula_deps(inner, out),
        FormulaAst::Binary(_, l, r) => {
            collect_formula_deps(l, out);
            collect_formula_deps(r, out);
        }
        FormulaAst::Call(_, args) => {
            for arg in args {
                collect_formula_deps(arg, out);
            }
        }
        FormulaAst::Field(base, _) => collect_formula_deps(base, out),
        FormulaAst::List(items) => {
            for item in items {
                collect_formula_deps(item, out);
            }
        }
        _ => {}
    }
}

/// Chiavi `prop` (nude o `prop.<x>`) e `file.<x>` referenziate: servono al
/// chiamante per pianificare la select (prop) e sintetizzare i metadati
/// (file), mai per inventare valori.
fn collect_prop_file_deps(
    ast: &FormulaAst,
    props: &mut Vec<String>,
    files: &mut Vec<String>,
    containers: &mut Vec<String>,
) {
    match ast {
        FormulaAst::Ref(FormulaRef::Prop(name)) => props.push(name.clone()),
        FormulaAst::Ref(FormulaRef::File(name)) => files.push(name.clone()),
        FormulaAst::Ref(FormulaRef::Container(name)) => containers.push(name.clone()),
        FormulaAst::Unary(_, inner) => collect_prop_file_deps(inner, props, files, containers),
        FormulaAst::Binary(_, l, r) => {
            collect_prop_file_deps(l, props, files, containers);
            collect_prop_file_deps(r, props, files, containers);
        }
        FormulaAst::Call(_, args) => {
            for arg in args {
                collect_prop_file_deps(arg, props, files, containers);
            }
        }
        FormulaAst::Field(base, _) => collect_prop_file_deps(base, props, files, containers),
        FormulaAst::List(items) => {
            for item in items {
                collect_prop_file_deps(item, props, files, containers);
            }
        }
        _ => {}
    }
}

/// Le chiamate a `rollup`, controllate quando la formula si legge: la
/// Relazione è una proprietà scritta (`prop.libri` o `libri`), il riepilogo e
/// la proprietà delle note legate sono testi scritti. Così il piano sa, prima
/// di leggere una riga, quali link risolvere e quali proprietà chiedere.
fn collect_rollups(
    ast: &FormulaAst,
    relations: &mut Vec<String>,
    linked: &mut Vec<String>,
) -> Result<(), String> {
    match ast {
        FormulaAst::Call(name, args) if name == "rollup" => {
            if !(2..=3).contains(&args.len()) {
                return Err("rollup vuole 2..3 argomenti".into());
            }
            let Some(FormulaAst::Ref(FormulaRef::Prop(relation))) = args.first() else {
                return Err("rollup: il primo argomento è una proprietà (prop.<nome>)".into());
            };
            let aggregate = match args.get(1) {
                Some(FormulaAst::Text(aggregate))
                    if ROLLUP_AGGREGATES.contains(&aggregate.as_str()) =>
                {
                    aggregate
                }
                _ => {
                    return Err(format!(
                        "rollup: il secondo argomento è uno fra {}",
                        ROLLUP_AGGREGATES.join(", ")
                    ))
                }
            };
            match (args.get(2), aggregate.as_str()) {
                (Some(FormulaAst::Text(property)), _) if !property.is_empty() => {
                    linked.push(property.clone());
                }
                (None, "count") => {}
                _ => {
                    return Err(
                        "rollup: il terzo argomento è il nome scritto di una proprietà".into(),
                    )
                }
            }
            relations.push(relation.clone());
            Ok(())
        }
        FormulaAst::Unary(_, inner) => collect_rollups(inner, relations, linked),
        FormulaAst::Binary(_, l, r) => {
            collect_rollups(l, relations, linked)?;
            collect_rollups(r, relations, linked)
        }
        FormulaAst::Call(_, args) | FormulaAst::List(args) => args
            .iter()
            .try_for_each(|arg| collect_rollups(arg, relations, linked)),
        FormulaAst::Field(base, _) => collect_rollups(base, relations, linked),
        _ => Ok(()),
    }
}

/// Le note legate a cui i link di `value` risolvono (pagina senza `#…`),
/// una volta ciascuna, nell'ordine del valore.
///
/// Una voce che non è un link e un link rotto (una pagina che non è in
/// `linked`) non danno note; due link alla stessa nota sono una nota. È la
/// regola dei riepiloghi (`rollup`) e della colonna `linked_from.<chiave>`
/// di una Base, che la legge al contrario.
pub fn linked_notes_of<'a>(value: &BaseValue, linked: &'a LinkedNotes) -> Vec<&'a LinkedNote> {
    let items: &[BaseValue] = match value {
        BaseValue::List(items) => items,
        BaseValue::Empty => &[],
        single => std::slice::from_ref(single),
    };
    let mut seen = std::collections::BTreeSet::new();
    let mut notes = Vec::new();
    for item in items {
        let BaseValue::Link { target, .. } = item else {
            continue;
        };
        // `Dune#Trama` è la nota `Dune`: il riepilogo è della nota.
        let page = target.split('#').next().unwrap_or(target);
        if let Some(note) = linked.get(page) {
            if seen.insert(note.doc.as_str()) {
                notes.push(note);
            }
        }
    }
    notes
}

/// Il riepilogo di una Relazione sulle note legate.
///
/// Conta le note legate **trovate**: un link rotto (una pagina che il
/// chiamante non ha risolto) e una voce che non è un link non contano e non
/// danno valori; due link alla stessa nota sono una nota. Una nota che lega sé
/// stessa conta come le altre. Somma e media vogliono numeri, minimo e
/// massimo numeri o date della stessa specie: un valore pieno di un'altra
/// specie è `#VALUE!`, come nei riepiloghi della vista. Senza valori pieni il
/// risultato è vuoto; il conteggio è zero.
fn rollup(args: &[BaseValue], ctx: &RowContext) -> Result<BaseValue, EvalError> {
    let aggregate = string_arg(&args[1], "rollup")?;
    let notes = linked_notes_of(&args[0], &ctx.linked);
    if aggregate == "count" {
        return Ok(BaseValue::Number(notes.len() as f64));
    }
    let property = match args.get(2) {
        Some(property) => string_arg(property, "rollup")?,
        None => return Err(EvalError::Value("rollup: manca la proprietà".into())),
    };
    let filled: Vec<&BaseValue> = notes
        .iter()
        .filter_map(|note| note.props.get(&property))
        .filter(|value| !value.is_empty())
        .collect();
    let wrong = |found: &BaseValue| {
        EvalError::Value(format!(
            "rollup {aggregate} su {} di una nota legata",
            found.type_name()
        ))
    };
    match aggregate.as_str() {
        "sum" | "average" => {
            let mut numbers = Vec::with_capacity(filled.len());
            for value in &filled {
                match value {
                    BaseValue::Number(n) => numbers.push(*n),
                    other => return Err(wrong(other)),
                }
            }
            if numbers.is_empty() {
                return Ok(BaseValue::Empty);
            }
            let sum = numbers.iter().sum::<f64>();
            if !sum.is_finite() {
                return Err(EvalError::Value("rollup: somma fuori misura".into()));
            }
            Ok(BaseValue::Number(if aggregate == "sum" {
                sum
            } else {
                sum / numbers.len() as f64
            }))
        }
        "min" | "max" => {
            let mut numbers = Vec::new();
            let mut dates = Vec::new();
            for value in &filled {
                match value {
                    BaseValue::Number(n) => numbers.push(*n),
                    BaseValue::Date(ms) => dates.push(*ms),
                    other => return Err(wrong(other)),
                }
            }
            let min = aggregate == "min";
            match (numbers.is_empty(), dates.is_empty()) {
                (true, true) => Ok(BaseValue::Empty),
                (false, true) => Ok(BaseValue::Number(
                    numbers
                        .into_iter()
                        .reduce(if min { f64::min } else { f64::max })
                        .unwrap_or_default(),
                )),
                (true, false) => Ok(BaseValue::Date(
                    if min {
                        dates.into_iter().min()
                    } else {
                        dates.into_iter().max()
                    }
                    .unwrap_or_default(),
                )),
                (false, false) => Err(EvalError::Value(format!(
                    "rollup {aggregate} su numeri e date insieme"
                ))),
            }
        }
        other => Err(EvalError::Value(format!(
            "rollup: riepilogo sconosciuto `{other}`"
        ))),
    }
}

fn call_known(name: &str, args: Vec<BaseValue>, ctx: &RowContext) -> Result<BaseValue, EvalError> {
    match name {
        "rollup" => rollup(&args, ctx),
        // `if` non arriva qui: è una forma speciale di `eval_call`, che valuta
        // solo il ramo scelto.
        "number" => to_number(&args[0]),
        "text" | "string" => Ok(BaseValue::Text(args[0].display())),
        "bool" => Ok(BaseValue::Bool(truthy(&args[0]))),
        "date" => parse_date_value(&args[0]),
        "duration" => parse_duration_value(&args[0]),
        "title" => Ok(BaseValue::Text(title_case(&string_arg(&args[0], name)?))),
        "repeat" => {
            let text = string_arg(&args[0], name)?;
            let times = number_arg(&args[1], name)?;
            if !(0.0..=MAX_TEXT_BYTES as f64).contains(&times) {
                return Err(EvalError::Value("repeat fuori misura".to_string()));
            }
            let times = times as usize;
            if text.len().saturating_mul(times) > MAX_TEXT_BYTES {
                return Err(EvalError::Value("stringa oltre il limite".to_string()));
            }
            Ok(BaseValue::Text(text.repeat(times)))
        }
        "matches" => {
            let text = string_arg(&args[0], name)?;
            let pattern = string_arg(&args[1], name)?;
            // Il motore `regex` non fa backtracking: il costo è lineare nel
            // testo, e la dimensione del programma ha un tetto.
            let regex = regex::RegexBuilder::new(&pattern)
                .size_limit(1 << 20)
                .build()
                .map_err(|e| EvalError::Value(format!("espressione regolare: {e}")))?;
            Ok(BaseValue::Bool(regex.is_match(&text)))
        }
        "escapeHTML" | "escape_html" => {
            let out = fub_abi::html::escape(&string_arg(&args[0], name)?);
            if out.len() > MAX_TEXT_BYTES {
                return Err(EvalError::Value("stringa oltre il limite".to_string()));
            }
            Ok(BaseValue::Text(out))
        }
        "toFixed" | "to_fixed" => {
            let value = number_arg(&args[0], name)?;
            let digits = number_arg(&args[1], name)?;
            if !(0.0..=20.0).contains(&digits) || digits.fract() != 0.0 {
                return Err(EvalError::Value("toFixed vuole 0..20 cifre".to_string()));
            }
            Ok(BaseValue::Text(format!("{value:.*}", digits as usize)))
        }
        "format" => {
            let ms = date_arg(&args[0], name)?;
            Ok(BaseValue::Text(format_date(
                ms,
                &string_arg(&args[1], name)?,
            )))
        }
        "time" => Ok(BaseValue::Text(format_date(
            date_arg(&args[0], name)?,
            "HH:mm:ss",
        ))),
        "relative" => Ok(BaseValue::Text(relative_time(
            date_arg(&args[0], name)?,
            ctx.now_ms,
        ))),
        "hasTag" | "has_tag" => {
            let tags = tag_names(&args[0]);
            let wanted = args[1..]
                .iter()
                .map(|v| string_arg(v, name))
                .collect::<Result<Vec<_>, _>>()?;
            // Un tag cercato nomina anche i suoi discendenti: `a` trova `a/b`.
            Ok(BaseValue::Bool(wanted.iter().any(|want| {
                let want = want.trim_start_matches('#');
                tags.iter()
                    .any(|tag| tag == want || tag.starts_with(&format!("{want}/")))
            })))
        }
        "hasProperty" | "has_property" => {
            let key = string_arg(&args[0], name)?;
            Ok(BaseValue::Bool(
                ctx.props
                    .get(&key)
                    .is_some_and(|v| !matches!(v, BaseValue::Empty)),
            ))
        }
        "hasLink" | "has_link" | "linksTo" | "links_to" => {
            let wanted = link_target(&args[1]);
            let found = match &args[0] {
                BaseValue::List(items) => items.iter().any(|item| link_target(item) == wanted),
                single => link_target(single) == wanted,
            };
            Ok(BaseValue::Bool(found))
        }
        "inFolder" | "in_folder" => {
            let path = match &args[0] {
                BaseValue::File { path, .. } => path.clone(),
                BaseValue::Link { target, .. } => target.clone(),
                other => string_arg(other, name)?,
            };
            let folder = string_arg(&args[1], name)?;
            let folder = folder.trim_matches('/');
            Ok(BaseValue::Bool(
                folder.is_empty() || path.starts_with(&format!("{folder}/")),
            ))
        }
        "asLink" | "as_link" => {
            let target = match &args[0] {
                BaseValue::File { path, .. } => path.clone(),
                BaseValue::Link { target, .. } => target.clone(),
                other => string_arg(other, name)?,
            };
            let label = if args.len() > 1 {
                Some(string_arg(&args[1], name)?)
            } else {
                None
            };
            Ok(BaseValue::Link { target, label })
        }
        "asFile" | "as_file" => {
            let path = match &args[0] {
                BaseValue::File { path, .. } => path.clone(),
                BaseValue::Link { target, .. } => target.clone(),
                other => string_arg(other, name)?,
            };
            Ok(BaseValue::File { path, label: None })
        }
        "link" => {
            let target = string_arg(&args[0], name)?;
            let label = if args.len() > 1 {
                Some(string_arg(&args[1], name)?)
            } else {
                None
            };
            Ok(BaseValue::Link { target, label })
        }
        "file" => {
            let path = string_arg(&args[0], name)?;
            Ok(BaseValue::File { path, label: None })
        }
        "list" => match &args[0] {
            BaseValue::List(v) => Ok(BaseValue::List(v.clone())),
            BaseValue::Empty => Ok(BaseValue::List(Vec::new())),
            other => Ok(BaseValue::List(vec![other.clone()])),
        },
        "folder" => {
            let path = match &args[0] {
                BaseValue::File { path, .. } => path.as_str(),
                BaseValue::Link { target, .. } => target.as_str(),
                BaseValue::Text(path) => path.as_str(),
                other => return Err(EvalError::Value(format!("folder su {}", other.type_name()))),
            };
            Ok(BaseValue::Text(
                path.rsplit_once('/')
                    .map(|(folder, _)| folder)
                    .unwrap_or("")
                    .to_string(),
            ))
        }
        "tags" => match &args[0] {
            BaseValue::List(items) if items.len() <= MAX_TEXT_LIST_ITEMS => {
                Ok(BaseValue::List(items.clone()))
            }
            BaseValue::List(_) => Err(EvalError::Budget),
            BaseValue::Text(text) => {
                if text
                    .bytes()
                    .filter(|byte| *byte == b',')
                    .take(MAX_TEXT_LIST_ITEMS)
                    .count()
                    >= MAX_TEXT_LIST_ITEMS
                {
                    return Err(EvalError::Budget);
                }
                let items = text
                    .split(',')
                    .map(str::trim)
                    .filter(|tag| !tag.is_empty())
                    .map(|tag| BaseValue::Text(tag.to_string()))
                    .collect::<Vec<_>>();
                Ok(BaseValue::List(items))
            }
            BaseValue::Empty => Ok(BaseValue::List(Vec::new())),
            other => Err(EvalError::Value(format!("tags su {}", other.type_name()))),
        },
        "object" => {
            if !args.len().is_multiple_of(2) {
                return Err(EvalError::Value("object vuole coppie chiave/valore".into()));
            }
            let mut out = BTreeMap::new();
            for pair in args.chunks_exact(2) {
                let key = string_arg(&pair[0], name)?;
                if key.len() > MAX_TEXT_BYTES {
                    return Err(EvalError::Budget);
                }
                out.insert(key, pair[1].clone());
            }
            Ok(BaseValue::Object(out))
        }
        "keys" | "values" => match &args[0] {
            BaseValue::Object(map) if map.len() <= MAX_TEXT_LIST_ITEMS => {
                Ok(BaseValue::List(if name == "keys" {
                    map.keys().cloned().map(BaseValue::Text).collect()
                } else {
                    map.values().cloned().collect()
                }))
            }
            BaseValue::Object(_) => Err(EvalError::Budget),
            other => Err(EvalError::Value(format!("{name} su {}", other.type_name()))),
        },
        "get" | "has" => match &args[0] {
            BaseValue::Object(map) => {
                let key = string_arg(&args[1], name)?;
                Ok(if name == "get" {
                    map.get(&key).cloned().unwrap_or(BaseValue::Empty)
                } else {
                    BaseValue::Bool(map.contains_key(&key))
                })
            }
            other => Err(EvalError::Value(format!("{name} su {}", other.type_name()))),
        },
        "is_empty" | "isEmpty" => Ok(BaseValue::Bool(args[0].is_empty())),
        "is_truthy" | "isTruthy" => Ok(BaseValue::Bool(truthy(&args[0]))),
        "type_of" | "isType" => {
            if args.len() == 1 {
                return Ok(BaseValue::Text(args[0].type_name().to_string()));
            }
            let wanted = string_arg(&args[1], name)?;
            Ok(BaseValue::Bool(args[0].type_name() == wanted))
        }
        "min" | "max" | "sum" | "average" | "avg" => aggregate_numbers(name, args),
        "round" => {
            let n = number_arg(&args[0], name)?;
            let digits = if args.len() > 1 {
                number_arg(&args[1], name)? as i32
            } else {
                0
            };
            let factor = 10f64.powi(digits.clamp(-6, 6));
            Ok(BaseValue::Number((n * factor).round() / factor))
        }
        "floor" => Ok(BaseValue::Number(number_arg(&args[0], name)?.floor())),
        "ceil" => Ok(BaseValue::Number(number_arg(&args[0], name)?.ceil())),
        "abs" => Ok(BaseValue::Number(number_arg(&args[0], name)?.abs())),
        "today" => Ok(BaseValue::Date(start_of_day_ms(ctx.now_ms))),
        "now" => Ok(BaseValue::Date(ctx.now_ms)),
        // Stringhe e liste: primo argomento = ricevente del metodo.
        "lower" => Ok(BaseValue::Text(string_arg(&args[0], name)?.to_lowercase())),
        "upper" => Ok(BaseValue::Text(string_arg(&args[0], name)?.to_uppercase())),
        "trim" => Ok(BaseValue::Text(
            string_arg(&args[0], name)?.trim().to_string(),
        )),
        "length" | "len" => match &args[0] {
            BaseValue::Text(s) => Ok(BaseValue::Number(s.chars().count() as f64)),
            BaseValue::List(v) => Ok(BaseValue::Number(v.len() as f64)),
            BaseValue::Object(m) => Ok(BaseValue::Number(m.len() as f64)),
            BaseValue::Empty => Ok(BaseValue::Number(0.0)),
            other => Err(EvalError::Value(format!("length su {}", other.type_name()))),
        },
        "contains" => eval_contains(&args[0], &args[1]),
        "contains_all" | "containsAll" => eval_contains_all(&args[0], &args[1..]),
        "contains_any" | "containsAny" => eval_contains_any(&args[0], &args[1..]),
        "starts_with" | "startsWith" => Ok(BaseValue::Bool(
            string_arg(&args[0], name)?.starts_with(&string_arg(&args[1], name)?),
        )),
        "ends_with" | "endsWith" => Ok(BaseValue::Bool(
            string_arg(&args[0], name)?.ends_with(&string_arg(&args[1], name)?),
        )),
        "replace" => {
            let haystack = string_arg(&args[0], name)?;
            let needle = string_arg(&args[1], name)?;
            let replacement = string_arg(&args[2], name)?;
            budgeted_replace(&haystack, &needle, &replacement)
        }
        "slice" => eval_slice(&args),
        "split" => budgeted_split(&string_arg(&args[0], name)?, &string_arg(&args[1], name)?),
        "join" => {
            let items = list_arg(&args[0], name)?;
            let sep = if args.len() > 1 {
                string_arg(&args[1], name)?
            } else {
                ", ".to_string()
            };
            budgeted_join(&items, &sep)
        }
        "reverse" => match &args[0] {
            BaseValue::Text(s) => Ok(BaseValue::Text(s.chars().rev().collect())),
            BaseValue::List(v) => Ok(BaseValue::List(v.iter().rev().cloned().collect())),
            other => Err(EvalError::Value(format!(
                "reverse su {}",
                other.type_name()
            ))),
        },
        "unique" | "uniq" => {
            let items = list_arg(&args[0], name)?;
            let mut seen = Vec::new();
            for item in items {
                if !seen.contains(&item) {
                    seen.push(item);
                }
            }
            Ok(BaseValue::List(seen))
        }
        "sort" => {
            let mut items = list_arg(&args[0], name)?;
            items.sort_by_cached_key(sort_key);
            Ok(BaseValue::List(items))
        }
        "flat" => {
            let items = list_arg(&args[0], name)?;
            let mut total: usize = 0;
            for item in &items {
                let add = match item {
                    BaseValue::List(inner) => inner.len(),
                    _ => 1,
                };
                total = total.saturating_add(add);
                if total > MAX_TEXT_LIST_ITEMS {
                    return Err(EvalError::Value("lista oltre il limite".to_string()));
                }
            }
            let mut out = Vec::with_capacity(total);
            for item in items {
                match item {
                    BaseValue::List(inner) => out.extend(inner),
                    other => out.push(other),
                }
            }
            Ok(BaseValue::List(out))
        }
        "first" => match list_arg(&args[0], name)?.into_iter().next() {
            Some(first) => Ok(first),
            None => Ok(BaseValue::Empty),
        },
        "last" => match list_arg(&args[0], name)?.into_iter().last() {
            Some(last) => Ok(last),
            None => Ok(BaseValue::Empty),
        },
        _ => Err(EvalError::Name(format!("funzione sconosciuta `{name}`"))),
    }
}
/// Maiuscola a inizio parola, minuscola nel resto.
fn title_case(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut start = true;
    for c in text.chars() {
        if c.is_alphanumeric() {
            if start {
                out.extend(c.to_uppercase());
            } else {
                out.extend(c.to_lowercase());
            }
            start = false;
        } else {
            out.push(c);
            start = !(c == '\'' || c == '’');
        }
    }
    out
}

#[cfg(test)]
mod tests;
