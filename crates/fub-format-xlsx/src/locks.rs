//! Le celle che la modifica dei valori non tocca, e perché.
//!
//! Una cella è bloccata quando cambiarne il valore romperebbe una struttura
//! che l'innesto non riscrive: una matrice, una formula condivisa, una tabella
//! di dati, l'intestazione o il totale di una tabella, una cella unita che non
//! è la prima, l'uscita di una pivot, un'immagine nella cella, un foglio
//! protetto. Il blocco si vede già nella finestra, e l'innesto lo ricontrolla.

use std::collections::{HashMap, HashSet};

use gridcraft_core::{CellRef, RangeRef};
use gridcraft_model::{Sheet, StyleTable};

use crate::sheet_xml::SheetFacts;

/// Perché una cella è bloccata. I codici sono chiusi: la shell li traduce.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Lock {
    /// Una cella di una formula a matrice.
    Array,
    /// Una cella di un'area versata da una formula dinamica.
    Spill,
    /// La cella d'origine di una formula condivisa.
    SharedFormula,
    /// Una cella di una tabella di dati (analisi di simulazione).
    DataTable,
    /// L'intestazione di una tabella.
    TableHeader,
    /// La riga dei totali di una tabella.
    TableTotals,
    /// Una cella unita che non è la prima.
    Merged,
    /// L'uscita di una tabella pivot.
    Pivot,
    /// Un'immagine o un valore ricco nella cella.
    RichValue,
    /// Una cella bloccata di un foglio protetto.
    Protected,
}

impl Lock {
    /// Ogni blocco, una volta.
    pub const ALL: [Lock; 10] = [
        Lock::Array,
        Lock::Spill,
        Lock::SharedFormula,
        Lock::DataTable,
        Lock::TableHeader,
        Lock::TableTotals,
        Lock::Merged,
        Lock::Pivot,
        Lock::RichValue,
        Lock::Protected,
    ];

    /// Il blocco tiene anche il valore salvato di una formula: la cella ha un
    /// valore che non è soltanto il suo (una matrice, un'area versata, una
    /// tabella di dati, una pivot, un valore ricco), e il ricalcolo non lo
    /// riscrive. Gli altri blocchi fermano soltanto chi scrive un input.
    pub fn holds_value(self) -> bool {
        matches!(
            self,
            Lock::Array | Lock::Spill | Lock::DataTable | Lock::Pivot | Lock::RichValue
        )
    }

    /// Il codice stabile del blocco.
    pub fn code(self) -> &'static str {
        match self {
            Lock::Array => "array",
            Lock::Spill => "spill",
            Lock::SharedFormula => "shared-formula",
            Lock::DataTable => "data-table",
            Lock::TableHeader => "table-header",
            Lock::TableTotals => "table-totals",
            Lock::Merged => "merged",
            Lock::Pivot => "pivot",
            Lock::RichValue => "rich-value",
            Lock::Protected => "protected",
        }
    }
}

/// Un'area alta fino a questo numero di righe sta nell'indice per riga; una
/// più alta si scorre a parte.
const BUCKET_ROWS: u32 = 1024;

/// I blocchi di un foglio, con un indice per riga: una finestra li chiede cella
/// per cella.
#[derive(Clone, Debug, Default)]
pub(crate) struct SheetLocks {
    areas: Vec<(RangeRef, Lock)>,
    by_row: HashMap<u32, Vec<usize>>,
    tall: Vec<usize>,
    cells: HashMap<CellRef, Lock>,
    /// Le celle con un'immagine o un valore ricco: tenute a parte perché
    /// `cells` può già portare `SharedFormula` per la stessa cella.
    rich: HashSet<CellRef>,
    /// Le celle bloccate per stile, quando il foglio è protetto.
    protected: bool,
    unlocked_styles: HashSet<u32>,
}

impl SheetLocks {
    pub fn new(sheet: &Sheet, facts: &SheetFacts, styles: &StyleTable) -> SheetLocks {
        let mut locks = SheetLocks::default();
        let area = |range: RangeRef, lock: Lock, locks: &mut SheetLocks| {
            let index = locks.areas.len();
            locks.areas.push((range, lock));
            if range.end.row - range.start.row < BUCKET_ROWS {
                for row in range.start.row..=range.end.row {
                    locks.by_row.entry(row).or_default().push(index);
                }
            } else {
                locks.tall.push(index);
            }
        };
        for (pos, cell) in sheet.cells.iter() {
            if let Some(range) = cell.formula.as_ref().and_then(|formula| formula.array) {
                area(range, Lock::Array, &mut locks);
            } else if cell.formula.is_none()
                && matches!(cell.value, gridcraft_core::Value::Array(_))
            {
                locks.cells.insert(pos, Lock::Array);
            }
        }
        for range in sheet.spill_ranges.values() {
            area(*range, Lock::Spill, &mut locks);
        }
        for range in &facts.data_tables {
            area(*range, Lock::DataTable, &mut locks);
        }
        for table in &sheet.tables {
            let range = table.range;
            if table.header_row {
                let row = RangeRef::new(range.start, CellRef::new(range.start.row, range.end.col));
                area(row, Lock::TableHeader, &mut locks);
            }
            if table.totals_row {
                let row = RangeRef::new(CellRef::new(range.end.row, range.start.col), range.end);
                area(row, Lock::TableTotals, &mut locks);
            }
        }
        for pivot in &sheet.pivots {
            if let Some(range) = pivot.last_range {
                area(range, Lock::Pivot, &mut locks);
            }
        }
        for range in &sheet.merges {
            if !range.is_single() {
                area(*range, Lock::Merged, &mut locks);
            }
        }
        for &pos in &facts.shared_masters {
            locks.cells.entry(pos).or_insert(Lock::SharedFormula);
        }
        for &pos in sheet.cell_pictures.keys().chain(&facts.rich) {
            locks.rich.insert(pos);
            locks.cells.entry(pos).or_insert(Lock::RichValue);
        }
        if sheet.is_protected() {
            locks.protected = true;
            locks.unlocked_styles = styles
                .iter()
                .filter(|(_, style)| !style.protection.locked)
                .map(|(id, _)| id.0)
                .collect();
        }
        locks
    }

    /// Le celle di `range` bloccate da un'area (una matrice, un'area
    /// versata, una tabella, una pivot, delle celle unite), anche vuote: la
    /// finestra le mostra col loro blocco, così la shell non ci scrive. Le
    /// celle bloccate una per una hanno già un contenuto, e quelle di un
    /// foglio protetto si dicono all'`apply`.
    pub fn area_cells(&self, range: RangeRef) -> impl Iterator<Item = CellRef> + '_ {
        self.areas.iter().flat_map(move |&(area, lock)| {
            let rows = area.start.row.max(range.start.row)..=area.end.row.min(range.end.row);
            let columns = area.start.col.max(range.start.col)..=area.end.col.min(range.end.col);
            rows.flat_map(move |row| columns.clone().map(move |col| CellRef::new(row, col)))
                .filter(move |&cell| !(lock == Lock::Merged && cell == area.start))
        })
    }

    /// Il blocco di una cella, se ne ha uno.
    pub fn at(&self, sheet: &Sheet, cell: CellRef) -> Option<Lock> {
        if let Some(lock) = self.cells.get(&cell) {
            return Some(*lock);
        }
        let hit = |&index: &usize| {
            let (range, lock) = self.areas[index];
            (range.contains(cell) && !(lock == Lock::Merged && range.start == cell)).then_some(lock)
        };
        if let Some(lock) = self
            .by_row
            .get(&cell.row)
            .and_then(|indices| indices.iter().find_map(hit))
            .or_else(|| self.tall.iter().find_map(hit))
        {
            return Some(lock);
        }
        if self.protected && !self.unlocked_styles.contains(&sheet.style_id(cell).0) {
            return Some(Lock::Protected);
        }
        None
    }

    /// Il primo blocco che tiene il valore salvato della cella, anche quando
    /// la cella ne ha un altro che si dice prima ([`SheetLocks::at`]).
    pub fn holding(&self, cell: CellRef) -> Option<Lock> {
        if let Some(lock) = self
            .cells
            .get(&cell)
            .copied()
            .filter(|lock| lock.holds_value())
        {
            return Some(lock);
        }
        if self.rich.contains(&cell) {
            return Some(Lock::RichValue);
        }
        // `Merged` e `Protected` non tengono mai il valore salvato: qui basta
        // controllare `holds_value()` sugli stessi indici usati da `at`.
        let hit = |&index: &usize| {
            let (range, lock) = self.areas[index];
            (lock.holds_value() && range.contains(cell)).then_some(lock)
        };
        self.by_row
            .get(&cell.row)
            .and_then(|indices| indices.iter().find_map(hit))
            .or_else(|| self.tall.iter().find_map(hit))
    }
}

#[cfg(test)]
mod tests {
    use gridcraft_model::{PivotTable, SheetProtection, Table};

    use super::*;

    fn cell(a1: &str) -> CellRef {
        CellRef::parse(a1).unwrap()
    }

    fn range(a1: &str) -> RangeRef {
        RangeRef::parse(a1).unwrap()
    }

    fn table_with_header(range: RangeRef) -> Table {
        Table {
            id: 1,
            name: "Tabella1".into(),
            range,
            header_row: true,
            totals_row: false,
            columns: Vec::new(),
            style: String::new(),
            banded_rows: false,
            banded_cols: false,
            first_col: false,
            last_col: false,
            filter_button: false,
            filter: Vec::new(),
            table_type: None,
            connection_id: None,
            formats: Default::default(),
            description: Default::default(),
        }
    }

    #[test]
    fn una_formula_condivisa_non_nasconde_il_blocco_che_tiene_il_valore() {
        let sheet = Sheet::new("Foglio1");
        let styles = StyleTable::default();
        let pos = cell("A1");
        let facts = SheetFacts {
            shared_masters: vec![pos],
            data_tables: vec![range("A1:B2")],
            ..SheetFacts::default()
        };
        let locks = SheetLocks::new(&sheet, &facts, &styles);
        assert_eq!(locks.at(&sheet, pos), Some(Lock::SharedFormula));
        assert_eq!(locks.holding(pos), Some(Lock::DataTable));
    }

    #[test]
    fn un_valore_ricco_tiene_anche_sotto_una_formula_condivisa() {
        let sheet = Sheet::new("Foglio1");
        let styles = StyleTable::default();
        let pos = cell("B2");
        let facts = SheetFacts {
            shared_masters: vec![pos],
            rich: vec![pos],
            ..SheetFacts::default()
        };
        let locks = SheetLocks::new(&sheet, &facts, &styles);
        assert_eq!(locks.at(&sheet, pos), Some(Lock::SharedFormula));
        assert_eq!(locks.holding(pos), Some(Lock::RichValue));
    }

    #[test]
    fn l_intestazione_di_una_tabella_non_nasconde_una_pivot() {
        let mut sheet = Sheet::new("Foglio1");
        sheet.tables.push(table_with_header(range("A1:C4")));
        sheet.pivots.push(PivotTable {
            last_range: Some(range("A1:B3")),
            ..PivotTable::default()
        });
        let styles = StyleTable::default();
        let pos = cell("A1");
        let locks = SheetLocks::new(&sheet, &SheetFacts::default(), &styles);
        assert_eq!(locks.at(&sheet, pos), Some(Lock::TableHeader));
        assert_eq!(locks.holding(pos), Some(Lock::Pivot));
    }

    #[test]
    fn una_formula_condivisa_non_nasconde_un_area_alta_che_tiene_il_valore() {
        let sheet = Sheet::new("Foglio1");
        let styles = StyleTable::default();
        let pos = CellRef::new(0, 0);
        // Più di `BUCKET_ROWS` righe, così l'area passa dall'elenco `tall`.
        let tall = RangeRef::new(pos, CellRef::new(BUCKET_ROWS + 1, 1));
        let facts = SheetFacts {
            shared_masters: vec![pos],
            data_tables: vec![tall],
            ..SheetFacts::default()
        };
        let locks = SheetLocks::new(&sheet, &facts, &styles);
        assert_eq!(locks.tall.len(), 1);
        assert!(locks.by_row.is_empty());
        assert_eq!(locks.at(&sheet, pos), Some(Lock::SharedFormula));
        assert_eq!(locks.holding(pos), Some(Lock::DataTable));
    }

    #[test]
    fn chi_non_tiene_il_valore_non_lo_blocca() {
        let styles = StyleTable::default();
        let pos = cell("A1");

        // Soltanto l'origine di una formula condivisa.
        let plain = Sheet::new("Foglio1");
        let shared = SheetLocks::new(
            &plain,
            &SheetFacts {
                shared_masters: vec![pos],
                ..SheetFacts::default()
            },
            &styles,
        );
        assert_eq!(shared.at(&plain, pos), Some(Lock::SharedFormula));
        assert_eq!(shared.holding(pos), None);

        // Soltanto l'intestazione di una tabella.
        let mut with_table = Sheet::new("Foglio1");
        with_table.tables.push(table_with_header(range("A1:B3")));
        let header = SheetLocks::new(&with_table, &SheetFacts::default(), &styles);
        assert_eq!(header.at(&with_table, pos), Some(Lock::TableHeader));
        assert_eq!(header.holding(pos), None);

        // Soltanto una cella unita.
        let mut with_merge = Sheet::new("Foglio1");
        with_merge.merges.push(range("A1:B2"));
        let merged = SheetLocks::new(&with_merge, &SheetFacts::default(), &styles);
        assert_eq!(merged.at(&with_merge, cell("B1")), Some(Lock::Merged));
        assert_eq!(merged.holding(cell("B1")), None);
        assert_eq!(merged.holding(pos), None);

        // Soltanto un foglio protetto.
        let mut protected_sheet = Sheet::new("Foglio1");
        protected_sheet.protection = Some(SheetProtection::default());
        let protected = SheetLocks::new(&protected_sheet, &SheetFacts::default(), &styles);
        assert_eq!(protected.at(&protected_sheet, pos), Some(Lock::Protected));
        assert_eq!(protected.holding(pos), None);

        // Nessun blocco.
        let none = SheetLocks::new(&plain, &SheetFacts::default(), &styles);
        assert_eq!(none.at(&plain, pos), None);
        assert_eq!(none.holding(pos), None);
    }
}
