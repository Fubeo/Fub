//! Il ricalcolo delle formule con il motore di GridCraft
//! (`gridcraft_calc::recalc`), come in Excel: dopo un cambio, ogni formula che
//! legge una cella cambiata, direttamente o attraverso altre formule, ha il
//! valore nuovo; all'apertura, una formula che il file ha salvato senza valore
//! si calcola.
//!
//! Il ricalcolo non tocca la cartella del file: calcola su una copia (i fogli
//! sono condivisi, si copia soltanto quello che cambia) e dà i valori nuovi.
//! Chi lo chiama li mostra, e l'innesto ([`crate::graft`]) li scrive come
//! valori salvati delle formule.
//!
//! Una formula che il motore non sa calcolare tiene il valore che il file ha
//! salvato e resta **non aggiornata**, con ogni formula che la legge:
//!
//! - una funzione che il motore non conosce (il motore darebbe `#NAME?` dove
//!   il file ha un altro valore);
//! - un riferimento a un'altra cartella o a un foglio che non c'è (anche
//!   attraverso un nome), o una tabella che non c'è;
//! - una formula matrice, o una che versa i suoi valori in altre celle;
//! - un riferimento circolare;
//! - un risultato che una cella non salva (una matrice, un numero non finito).
//!
//! Con il calcolo manuale della cartella niente si ricalcola, come in Excel: le
//! formule toccate restano non aggiornate.

use std::collections::{HashMap, HashSet};

use gridcraft_calc::recalc::{Calc, Key};
use gridcraft_core::{CellError, CellRef, RangeRef, Value};
use gridcraft_engine::formula::ast::{Expr, SheetSel};
use gridcraft_model::{CalcMode, DefinedName, Workbook};

use crate::{guarded, XlsxError};

/// Ciò che il ricalcolo dà.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Ricalcolo {
    /// Il valore calcolato di ogni formula toccata che il motore sa
    /// calcolare, anche quando è quello del file.
    pub valori: HashMap<Key, Value>,
    /// Le formule toccate che tengono il valore del file: il motore non le
    /// sa calcolare, o ne leggono una.
    pub vecchie: HashSet<Key>,
    /// Perché ogni formula di `vecchie` tiene il valore del file.
    pub motivi: HashMap<Key, Motivo>,
}

/// Perché il motore non dà il valore di una formula.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(crate) enum Motivo {
    /// Una funzione o un nome che il motore non conosce (`#NAME?`).
    Funzione,
    /// Un riferimento a un'altra cartella o a un foglio che non c'è (anche
    /// attraverso un nome), o una tabella che non c'è.
    Esterna,
    /// Un riferimento circolare.
    Circolare,
    /// Una formula matrice, o una che versa i suoi valori in altre celle.
    Matrice,
    /// Un risultato che una cella non salva: una matrice, un numero non
    /// finito.
    Risultato,
    /// Una formula che il motore non sa leggere.
    Illeggibile,
    /// Una formula il cui valore salvato l'innesto non riscrive.
    Bloccata,
    /// Legge, direttamente o attraverso altre, una formula che non si
    /// calcola.
    Dipende,
    /// La cartella ha il calcolo manuale.
    Manuale,
    /// Le formule da calcolare sono oltre il tetto di [`MAX_STALE`].
    Troppe,
    /// Il motore non è riuscito a calcolare (un errore, un panico).
    Errore,
}

/// Le formule senza valore salvato che il ricalcolo prova a calcolare:
/// quelle che il file scrive con `<f>` e senza `<v>`, tranne le matrici, che
/// non si calcolano comunque (e una matrice grande costerebbe l'apertura).
pub(crate) fn senza_valore(workbook: &Workbook) -> Vec<Key> {
    workbook
        .sheets
        .iter()
        .enumerate()
        .flat_map(|(index, sheet)| {
            sheet
                .cells
                .iter()
                .filter(|(_, cell)| {
                    cell.value.is_empty()
                        && cell
                            .formula
                            .as_ref()
                            .is_some_and(|formula| formula.array.is_none() && !formula.dynamic)
                })
                .map(move |(at, _)| (index, at))
        })
        .collect()
}

/// Ricalcola le formule `toccate` della cartella `workbook`, dopo che le celle
/// di `cambi` hanno preso il loro valore costante. `calc` è il grafo delle
/// dipendenze della cartella del file; `semi` sono le formule da calcolare
/// anche se niente di ciò che leggono cambia (quelle senza valore salvato).
/// `toccate` è la chiusura delle formule che leggono `cambi` e `semi`;
/// `dinamiche` le formule che leggono celle scelte mentre calcolano;
/// `bloccate` le formule il cui valore salvato l'innesto non riscrive (una
/// tabella di dati, un valore ricco): restano vecchie anche loro.
pub(crate) fn ricalcola(
    workbook: &Workbook,
    calc: &Calc,
    dinamiche: &[Key],
    cambi: &[(Key, Value)],
    semi: &[Key],
    toccate: &HashSet<Key>,
    bloccate: &HashSet<Key>,
) -> Result<Ricalcolo, XlsxError> {
    if toccate.is_empty() {
        return Ok(Ricalcolo::default());
    }
    if workbook.calc.mode == CalcMode::Manual {
        return Ok(Ricalcolo {
            valori: HashMap::new(),
            vecchie: toccate.clone(),
            motivi: toccate.iter().map(|&key| (key, Motivo::Manuale)).collect(),
        });
    }
    guarded(|| {
        let mut copia = workbook.clone();
        for ((sheet, at), value) in cambi {
            if let Some(model) = copia.sheet_mut(*sheet) {
                model.set_value(*at, value.clone());
            }
        }
        let mut motore = calc.clone();
        let mut cambiate: Vec<Key> = cambi.iter().map(|(key, _)| *key).collect();
        cambiate.extend(semi.iter().copied());
        motore.cells_changed(&mut copia, &cambiate);
        let circolari: HashSet<Key> = motore.circular.iter().copied().collect();

        let editate: HashSet<Key> = cambi.iter().map(|(key, _)| *key).collect();
        let mut motivi: HashMap<Key, Motivo> = HashMap::new();
        for &key in toccate {
            if editate.contains(&key) {
                continue;
            }
            let motivo = if bloccate.contains(&key) {
                Some(Motivo::Bloccata)
            } else {
                non_calcolabile(workbook, &copia, &circolari, key)
            };
            if let Some(motivo) = motivo {
                motivi.insert(key, motivo);
            }
        }
        let dirette: Vec<Key> = motivi.keys().copied().collect();
        // Un `#NAME?` che arriva da una formula letta non è una funzione
        // sconosciuta di questa: la formula legge una che non si calcola.
        let mut lette = Vec::new();
        for &(sheet, at) in &dirette {
            calc.graph.dependents(sheet, at, &mut lette);
        }
        for key in lette {
            if let Some(motivo @ Motivo::Funzione) = motivi.get_mut(&key) {
                *motivo = Motivo::Dipende;
            }
        }
        let vecchie = con_chi_le_legge(workbook, calc, dinamiche, dirette, toccate);
        for &key in &vecchie {
            motivi.entry(key).or_insert(Motivo::Dipende);
        }
        let valori = toccate
            .iter()
            .filter(|key| !editate.contains(key) && !vecchie.contains(key))
            .filter_map(|&(sheet, at)| {
                let cell = copia.sheet(sheet)?.cell(at)?;
                cell.formula.as_ref()?;
                Some(((sheet, at), cell.value.clone()))
            })
            .collect();
        Ok(Ricalcolo {
            valori,
            vecchie,
            motivi,
        })
    })
}

/// Perché il valore che il motore ha dato alla formula `key` non è quello
/// che la formula ha davvero; `None` quando lo è.
fn non_calcolabile(
    prima: &Workbook,
    dopo: &Workbook,
    circolari: &HashSet<Key>,
    key: Key,
) -> Option<Motivo> {
    let (sheet, at) = key;
    let (Some(before), Some(after)) = (prima.sheet(sheet), dopo.sheet(sheet)) else {
        return Some(Motivo::Illeggibile);
    };
    let Some(cell) = after.cell(at) else {
        return Some(Motivo::Illeggibile);
    };
    let Some(formula) = cell.formula.as_ref() else {
        // La formula è uscita: non c'è un valore di formula da scrivere.
        return None;
    };
    if circolari.contains(&key) {
        return Some(Motivo::Circolare);
    }
    if formula.array.is_some()
        || formula.dynamic
        || before.spill_ranges.contains_key(&at)
        || after.spill_ranges.contains_key(&at)
    {
        return Some(Motivo::Matrice);
    }
    let Some(expr) = formula.expr() else {
        return Some(Motivo::Illeggibile);
    };
    if fuori_dalla_cartella(prima, sheet, &expr) {
        return Some(Motivo::Esterna);
    }
    let old = before.value_ref(at).unwrap_or(&Value::Empty);
    let come_nel_file = |error: &CellError| matches!(old, Value::Error(was) if was == error);
    match &cell.value {
        Value::Error(error @ CellError::Name) if !come_nel_file(error) => Some(Motivo::Funzione),
        Value::Error(error @ CellError::Spill) if !come_nel_file(error) => Some(Motivo::Matrice),
        Value::Number(number) if !number.is_finite() => Some(Motivo::Risultato),
        Value::Array(_) => Some(Motivo::Risultato),
        Value::Empty | Value::Text(_) | Value::Bool(_) | Value::Number(_) | Value::Error(_) => None,
    }
}

/// Le formule che il file ha salvato senza valore, calcolate per chi legge la
/// cartella senza cambiarla (la stampa): lo stesso calcolo dell'apertura della
/// griglia, sulle stesse dipendenze e con lo stesso tetto ([`MAX_STALE`]).
/// Nessuna formula è bloccata, perché niente si scrive. Un calcolo che non
/// riesce lascia ogni formula senza valore, col suo motivo.
pub(crate) fn senza_valore_calcolate(workbook: &Workbook) -> Ricalcolo {
    let semi = senza_valore(workbook);
    if semi.is_empty() {
        return Ricalcolo::default();
    }
    let tutte_vecchie = |motivo: Motivo| Ricalcolo {
        valori: HashMap::new(),
        vecchie: semi.iter().copied().collect(),
        motivi: semi.iter().map(|&key| (key, motivo)).collect(),
    };
    let dipendenze = match deps(workbook) {
        Ok(dipendenze) => dipendenze,
        Err(error) => {
            tracing::warn!(%error, "xlsx: formule senza valore non calcolate");
            return tutte_vecchie(Motivo::Errore);
        }
    };
    let toccate = match stale(workbook, &dipendenze, &HashSet::new(), &semi) {
        Stale::Cells { keys, .. } => keys,
        Stale::All => return tutte_vecchie(Motivo::Troppe),
        Stale::None => return Ricalcolo::default(),
    };
    ricalcola(
        workbook,
        &dipendenze.calc,
        &dipendenze.dynamic,
        &[],
        &semi,
        &toccate,
        &HashSet::new(),
    )
    .unwrap_or_else(|error| {
        tracing::warn!(%error, "xlsx: formule senza valore non calcolate");
        tutte_vecchie(Motivo::Errore)
    })
}

/// Se l'espressione legge un'altra cartella (`[1]Foglio!A1`), un foglio che
/// non c'è o una tabella che la cartella non ha, anche attraverso un nome
/// definito (compreso un nome `LAMBDA` chiamato come una funzione).
///
/// Un parametro di `LET` o `LAMBDA` con lo stesso nome di un nome definito nel
/// motore vince sul nome definito; qui non li distinguiamo: al peggio la
/// formula tiene il valore salvato e viene segnalata come non aggiornata.
fn fuori_dalla_cartella(workbook: &Workbook, sheet: usize, expr: &Expr) -> bool {
    let mut da_vedere: Vec<(usize, Expr)> = vec![(sheet, expr.clone())];
    let mut visti: HashSet<(usize, String)> = HashSet::new();
    while let Some((foglio, corrente)) = da_vedere.pop() {
        let mut fuori = false;
        corrente.walk(&mut |node| {
            if fuori {
                return;
            }
            match node {
                Expr::Ref(reference) => {
                    let manca = |name: &str| workbook.sheet_index(name).is_none();
                    fuori = match &reference.sheet {
                        SheetSel::Current => false,
                        SheetSel::Named(name) => manca(name),
                        SheetSel::Span(first, last) => manca(first) || manca(last),
                    };
                }
                Expr::Struct(s) if !s.table.is_empty() && workbook.table(&s.table).is_none() => {
                    fuori = true;
                }
                Expr::Name(name) => {
                    let (foglio_nome, bare) = match name.split_once('!') {
                        Some((prima, dopo)) => {
                            let Some(indice) =
                                workbook.sheet_index(&gridcraft_core::unquote_sheet(prima))
                            else {
                                fuori = true;
                                return;
                            };
                            (indice, dopo)
                        }
                        None => (foglio, name.as_str()),
                    };
                    if let Some(def) = workbook.name(bare, foglio_nome) {
                        if accoda_nome(def, foglio, &mut visti, &mut da_vedere) {
                            fuori = true;
                        }
                    }
                }
                Expr::Call(name, _) => {
                    if let Some(def) = workbook.name(name, foglio) {
                        if accoda_nome(def, foglio, &mut visti, &mut da_vedere) {
                            fuori = true;
                        }
                    }
                }
                _ => {}
            }
        });
        if fuori {
            return true;
        }
    }
    false
}

/// Accoda l'espressione del nome definito `def`, se non è già stato seguito.
/// Restituisce `true` se la definizione non si riesce a leggere.
fn accoda_nome(
    def: &DefinedName,
    foglio: usize,
    visti: &mut HashSet<(usize, String)>,
    da_vedere: &mut Vec<(usize, Expr)>,
) -> bool {
    let foglio = def.scope.unwrap_or(foglio);
    if !visti.insert((foglio, def.name.to_lowercase())) {
        return false;
    }
    match gridcraft_engine::formula::parse_name(&def.formula) {
        Ok(espr) => {
            da_vedere.push((foglio, espr));
            false
        }
        Err(_) => true,
    }
}

/// Le formule `vecchie` e quelle fra le `toccate` che ne leggono una,
/// direttamente o attraverso altre. Una formula che legge celle scelte mentre
/// calcola (`INDIRECT`, un nome) può leggerne una: con una formula vecchia,
/// anche quella resta vecchia.
fn con_chi_le_legge(
    workbook: &Workbook,
    calc: &Calc,
    dinamiche: &[Key],
    vecchie: Vec<Key>,
    toccate: &HashSet<Key>,
) -> HashSet<Key> {
    let mut seen: HashSet<Key> = vecchie.iter().copied().collect();
    if seen.is_empty() {
        return seen;
    }
    for &key in dinamiche {
        if toccate.contains(&key) {
            seen.insert(key);
        }
    }
    let mut queue: Vec<Key> = seen.iter().copied().collect();
    let mut out = Vec::new();
    while let Some((sheet, at)) = queue.pop() {
        out.clear();
        calc.graph.dependents(sheet, at, &mut out);
        let spilled: Option<RangeRef> = workbook.sheet(sheet).and_then(|model| {
            model.spill_ranges.get(&at).copied().or_else(|| {
                model
                    .cell(at)
                    .and_then(|cell| cell.formula.as_ref())
                    .and_then(|formula| formula.array)
            })
        });
        if let Some(range) = spilled {
            calc.graph.dependents_of_range(sheet, range, &mut out);
        }
        for &key in &out {
            if toccate.contains(&key) && seen.insert(key) {
                queue.push(key);
            }
        }
    }
    seen
}

/// Le formule non aggiornate che una sessione conta una per una: oltre, lo
/// sono tutte.
pub(crate) const MAX_STALE: usize = 1_000_000;

/// Le dipendenze delle formule della cartella: la griglia le legge alla
/// prima modifica, la stampa prima di calcolare.
pub(crate) struct Deps {
    pub calc: Calc,
    /// Le formule che leggono celle scelte mentre calcolano (`INDIRECT`,
    /// `OFFSET`): possono dipendere da qualunque cella.
    pub dynamic: Vec<Key>,
}

/// Le formule non aggiornate.
#[derive(Clone, Default, PartialEq)]
pub(crate) enum Stale {
    #[default]
    None,
    Cells {
        keys: HashSet<Key>,
        /// Le aree versate dalle formule non aggiornate.
        areas: Vec<(usize, RangeRef)>,
    },
    All,
}

impl Stale {
    pub(crate) fn has(&self, sheet: usize, cell: CellRef) -> bool {
        match self {
            Stale::None => false,
            Stale::All => true,
            Stale::Cells { keys, areas } => {
                keys.contains(&(sheet, cell))
                    || areas
                        .iter()
                        .any(|(at, range)| *at == sheet && range.contains(cell))
            }
        }
    }
}

/// Le dipendenze delle formule della cartella.
pub(crate) fn deps(workbook: &Workbook) -> Result<Deps, XlsxError> {
    guarded(|| {
        let mut calc = Calc::new();
        calc.rebuild(workbook);
        let mut dynamic = Vec::new();
        for (index, sheet) in workbook.sheets.iter().enumerate() {
            for (at, cell) in sheet.cells.iter() {
                if let Some(expr) = cell.formula.as_ref().and_then(|formula| formula.expr()) {
                    if gridcraft_calc::eval::precedents(workbook, index, &expr).1 {
                        dynamic.push((index, at));
                    }
                }
            }
        }
        Ok(Deps { calc, dynamic })
    })
}

/// Le formule che leggono, direttamente o attraverso altre formule, una cella
/// `edited`; e le formule `uncached`, con quelle che le leggono.
pub(crate) fn stale(
    workbook: &Workbook,
    deps: &Deps,
    edited: &HashSet<Key>,
    uncached: &[Key],
) -> Stale {
    let mut keys: HashSet<Key> = HashSet::new();
    let mut queue: Vec<Key> = edited.iter().copied().collect();
    for &key in uncached {
        if !edited.contains(&key) && keys.insert(key) {
            queue.push(key);
        }
    }
    // Una formula che legge celle scelte mentre calcola può leggere una cella
    // cambiata. All'apertura niente è cambiato: un valore di oggi o casuale
    // resta quello del file.
    if !edited.is_empty() {
        for &key in &deps.dynamic {
            if !edited.contains(&key) && keys.insert(key) {
                queue.push(key);
            }
        }
    }
    // Il tetto vale anche per le formule da cui si parte.
    if keys.len() > MAX_STALE {
        return Stale::All;
    }
    let mut areas = Vec::new();
    let mut out = Vec::new();
    while let Some((sheet, cell)) = queue.pop() {
        out.clear();
        deps.calc.graph.dependents(sheet, cell, &mut out);
        let model = &workbook.sheets[sheet];
        let spilled = model.spill_ranges.get(&cell).copied().or_else(|| {
            model
                .cell(cell)
                .and_then(|stored| stored.formula.as_ref())
                .and_then(|formula| formula.array)
        });
        if let Some(range) = spilled.filter(|_| !edited.contains(&(sheet, cell))) {
            areas.push((sheet, range));
            deps.calc.graph.dependents_of_range(sheet, range, &mut out);
        }
        for &key in &out {
            if !edited.contains(&key) && keys.insert(key) {
                if keys.len() > MAX_STALE {
                    return Stale::All;
                }
                queue.push(key);
            }
        }
    }
    if keys.is_empty() && areas.is_empty() {
        Stale::None
    } else {
        Stale::Cells { keys, areas }
    }
}
