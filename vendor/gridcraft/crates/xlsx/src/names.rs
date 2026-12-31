//! Defined names, print areas and print titles as the file spelled them: GridCraft writes its own
//! form only for those the model changed.

use std::fmt::Write as _;

use gridcraft_core::RangeRef;
use gridcraft_formula::quote_sheet;
use gridcraft_model::{PreservedSource, Workbook};

use crate::passthrough::{attrs_of, model_of};
use crate::write::abs_range;
use crate::xml::El;

/// Attributes of `<definedName>` GridCraft does not model.
const NAME_ATTRS: &[&str] = &[
    "customMenu",
    "description",
    "help",
    "statusBar",
    "function",
    "vbProcedure",
    "xlm",
    "functionGroupId",
    "shortcutKey",
    "publishToServer",
    "workbookParameter",
];
const TEXT: &str = "definedName";
const ATTRS: &str = "definedNameAttrs";

/// What a `<definedName>` was read into: a name, or the print setup of a sheet.
#[derive(Clone, Copy)]
pub enum Held {
    Name(usize),
    Area(usize),
    Titles(usize),
}

/// The `<definedName>`s of a file, by what they were read into.
#[derive(Default)]
pub struct FileNames(Vec<(Held, String, String)>);

impl FileNames {
    pub fn push(&mut self, held: Held, e: &El) {
        let mut attrs = attrs_of(e, NAME_ATTRS);
        if !matches!(held, Held::Name(_)) {
            attrs.push_str(&attrs_of(e, &["hidden", "comment"]));
        }
        self.0.push((held, e.text.trim().to_string(), attrs));
    }

    /// The forms to keep, once `wb` is as the file has it.
    pub fn sources(&self, wb: &Workbook) -> Vec<PreservedSource> {
        let mut out = vec![];
        let mut keep = |slot: &str, model: String, data: &str| {
            out.push(PreservedSource { slot: slot.into(), model, data: data.as_bytes().into() });
        };
        let sheets = sheet_names(wb);
        for (held, text, attrs) in &self.0 {
            if !attrs.is_empty() {
                keep(ATTRS, whose(wb, *held), attrs);
            }
            if let Some((model, own)) = held_text(wb, *held)
                && own != *text
                && whole(wb, *held, text)
            {
                keep(TEXT, model + &sheets, text);
            }
        }
        out
    }
}

/// Whether the model holds all of `text`: titles read by halves are not the file's.
fn whole(wb: &Workbook, held: Held, text: &str) -> bool {
    let Held::Titles(i) = held else { return true };
    let Some(sheet) = wb.sheets.get(i) else { return false };
    let read = usize::from(sheet.print.title_rows.is_some()) + usize::from(sheet.print.title_cols.is_some());
    crate::read::union_parts(text).count() == read
}

/// A text naming sheets is the file's only while the sheets are called as they were.
fn sheet_names(wb: &Workbook) -> String {
    wb.sheets.iter().fold(String::new(), |mut s, sheet| {
        let _ = write!(s, "\n{}", sheet.name);
        s
    })
}

/// The name an attribute belongs to, whatever it now refers to.
fn whose(wb: &Workbook, held: Held) -> String {
    let sheet = |i: usize| wb.sheets.get(i).map(|s| &s.name);
    match held {
        Held::Name(i) => model_of(&wb.names.get(i).map(|n| (&n.name, n.scope.and_then(sheet)))),
        Held::Area(i) => model_of(&("area", sheet(i))),
        Held::Titles(i) => model_of(&("titles", sheet(i))),
    }
}

/// The model of a name's text and the text GridCraft writes for it; `None` with nothing to write.
fn held_text(wb: &Workbook, held: Held) -> Option<(String, String)> {
    match held {
        Held::Name(i) => {
            let formula = &wb.names.get(i)?.formula;
            Some((model_of(formula), crate::fmla::text_to_file(formula)))
        }
        Held::Area(i) => {
            let sheet = wb.sheets.get(i)?;
            let q = quote_sheet(&sheet.name);
            let areas: Vec<RangeRef> = sheet.print.print_areas().collect();
            let text: Vec<String> = areas.iter().map(|a| format!("{q}!{}", abs_range(a))).collect();
            (!areas.is_empty()).then(|| (model_of(&("area", &sheet.name, &areas)), text.join(",")))
        }
        Held::Titles(i) => {
            let sheet = wb.sheets.get(i)?;
            let q = quote_sheet(&sheet.name);
            let (rows, cols) = (sheet.print.title_rows, sheet.print.title_cols);
            let cols_text = cols.map(|(a, b)| RangeRef::cols(a.min(b), a.max(b)));
            let rows_text = rows.map(|(a, b)| RangeRef::rows(a.min(b), a.max(b)));
            let text: Vec<String> = cols_text.iter().chain(&rows_text).map(|r| format!("{q}!{}", abs_range(r))).collect();
            (!text.is_empty()).then(|| (model_of(&("titles", &sheet.name, rows, cols)), text.join(",")))
        }
    }
}

/// Writes the names of `wb`, in the file's own form where it still holds.
pub struct NameWriter<'a> {
    wb: &'a Workbook,
    sheets: String,
    kept: bool,
}

impl<'a> NameWriter<'a> {
    pub fn new(wb: &'a Workbook) -> Self {
        let kept = wb.preserved.as_ref().is_some_and(|p| p.sources.iter().any(|s| s.slot == TEXT || s.slot == ATTRS));
        NameWriter { wb, sheets: sheet_names(wb), kept }
    }

    /// The text of a name; `None` with nothing to write.
    pub fn text(&self, held: Held) -> Option<String> {
        let (model, own) = held_text(self.wb, held)?;
        Some(self.source(TEXT, model + &self.sheets).unwrap_or(own))
    }

    /// The attributes GridCraft does not model.
    pub fn attrs(&self, held: Held) -> String {
        self.source(ATTRS, whose(self.wb, held)).unwrap_or_default()
    }

    fn source(&self, slot: &str, model: String) -> Option<String> {
        let kept = self.kept.then_some(self.wb.preserved.as_deref()).flatten();
        let data = crate::passthrough::source(kept, slot, &model)?;
        std::str::from_utf8(data).ok().map(str::to_string)
    }
}
