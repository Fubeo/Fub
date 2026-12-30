//! `styles.xml`: reading cell formats and differential formats into model styles, and writing
//! the workbook's style table.

use std::collections::HashMap;
use std::fmt::Write as _;

use std::sync::Arc;

use gridcraft_model::style::{DxfStated, Protection};
use gridcraft_model::{
    Alignment, BorderLine, BorderStyle, Borders, Color, Fill, Font, HAlign, NumFmt, PatternType, PreservedSource, Style, Theme, Underline, VAlign,
    VertAlign, Workbook,
};

use crate::tables::{INDEXED, builtin_format, builtin_id};
use crate::xml::{El, esc_attr, num};

// ---------------------------------------------------------------- reading

/// Styles read from a file.
#[derive(Debug, Default)]
pub struct StylesIn {
    /// Cell formats (`cellXfs`) in file order.
    pub xfs: Vec<Style>,
    /// Differential formats (`dxfs`) in file order.
    pub dxfs: Vec<Style>,
    pub palette: Vec<u32>,
    /// Named cell styles (`cellStyles` with their `cellStyleXfs`).
    pub named: Vec<(String, Style)>,
    /// Custom number formats (`numFmts`) by id.
    pub num_fmts: HashMap<u32, String>,
    /// Source forms of the cell formats and cell styles (see [`xf_sources`]).
    pub sources: Vec<PreservedSource>,
}

pub fn read_color(e: &El, palette: &[u32]) -> Color {
    if e.flag("auto", false) {
        return Color::Auto;
    }
    if let Some(rgb) = e.attr("rgb") {
        return Color::from_hex(rgb).unwrap_or(Color::Auto);
    }
    if let Some(t) = e.attr_u32("theme") {
        if t > 11 {
            return Color::Auto;
        }
        let tint = e.attr_f64("tint").map(|v| (v * 1000.0).round().clamp(-1000.0, 1000.0) as i16).unwrap_or(0);
        return Color::Theme(t as u8, tint);
    }
    if let Some(i) = e.attr_u32("indexed") {
        return palette.get(i as usize).map(|&c| Color::Rgb(c)).unwrap_or(Color::Auto);
    }
    Color::Auto
}

fn opt_color(e: Option<&El>, palette: &[u32]) -> Color {
    e.map(|e| read_color(e, palette)).unwrap_or(Color::Auto)
}

/// `<b/>`-style boolean property elements: present means true unless `val` says otherwise.
fn bool_prop(e: &El, name: &str) -> bool {
    e.child(name).is_some_and(|c| c.flag("val", true))
}

const MAX_FONT_FAMILY: u8 = 14;

pub fn read_font(e: &El, palette: &[u32]) -> Font {
    let mut f = Font::default();
    if let Some(n) = e.child("name").or_else(|| e.child("rFont")).and_then(|n| n.attr("val")) {
        f.name = n.to_string();
    }
    if let Some(sz) = e.child("sz").and_then(|s| s.attr_f64("val")) {
        f.size = sz.clamp(1.0, 409.0) as f32;
    }
    f.bold = bool_prop(e, "b");
    f.italic = bool_prop(e, "i");
    f.strike = bool_prop(e, "strike");
    if let Some(u) = e.child("u") {
        f.underline = match u.attr("val").unwrap_or("single") {
            "double" => Underline::Double,
            "singleAccounting" => Underline::SingleAccounting,
            "doubleAccounting" => Underline::DoubleAccounting,
            "none" => Underline::None,
            _ => Underline::Single,
        };
    }
    if let Some(v) = e.child_val("vertAlign") {
        f.vert = match v {
            "superscript" => VertAlign::Superscript,
            "subscript" => VertAlign::Subscript,
            _ => VertAlign::Baseline,
        };
    }
    f.charset = e.child("charset").and_then(|c| c.attr_u32("val")).and_then(|v| u8::try_from(v).ok());
    f.family = e.child("family").and_then(|c| c.attr_u32("val")).and_then(|v| u8::try_from(v).ok()).filter(|v| *v <= MAX_FONT_FAMILY);
    f.color = opt_color(e.child("color"), palette);
    // Text 1 (dk1) is what "automatic" font colour means in practice.
    if f.color == Color::Theme(1, 0) {
        f.color = Color::Auto;
    }
    f
}

fn pattern_from(s: &str) -> PatternType {
    match s {
        "solid" => PatternType::Solid,
        "mediumGray" => PatternType::Gray50,
        "darkGray" => PatternType::Gray75,
        "lightGray" => PatternType::Gray25,
        "gray125" => PatternType::Gray125,
        "gray0625" => PatternType::Gray0625,
        "darkHorizontal" => PatternType::DarkHorizontal,
        "darkVertical" => PatternType::DarkVertical,
        "darkDown" => PatternType::DarkDown,
        "darkUp" => PatternType::DarkUp,
        "darkGrid" => PatternType::DarkGrid,
        "darkTrellis" => PatternType::DarkTrellis,
        "lightHorizontal" => PatternType::LightHorizontal,
        "lightVertical" => PatternType::LightVertical,
        "lightDown" => PatternType::LightDown,
        "lightUp" => PatternType::LightUp,
        "lightGrid" => PatternType::LightGrid,
        "lightTrellis" => PatternType::LightTrellis,
        _ => PatternType::None,
    }
}

fn pattern_name(p: PatternType) -> &'static str {
    match p {
        PatternType::None => "none",
        PatternType::Solid => "solid",
        PatternType::Gray50 => "mediumGray",
        PatternType::Gray75 => "darkGray",
        PatternType::Gray25 => "lightGray",
        PatternType::Gray125 => "gray125",
        PatternType::Gray0625 => "gray0625",
        PatternType::DarkHorizontal => "darkHorizontal",
        PatternType::DarkVertical => "darkVertical",
        PatternType::DarkDown => "darkDown",
        PatternType::DarkUp => "darkUp",
        PatternType::DarkGrid => "darkGrid",
        PatternType::DarkTrellis => "darkTrellis",
        PatternType::LightHorizontal => "lightHorizontal",
        PatternType::LightVertical => "lightVertical",
        PatternType::LightDown => "lightDown",
        PatternType::LightUp => "lightUp",
        PatternType::LightGrid => "lightGrid",
        PatternType::LightTrellis => "lightTrellis",
    }
}

/// A `<fill>`. In differential formats a solid fill's colour is the *background* colour and the
/// pattern type may be omitted.
pub fn read_fill(e: &El, palette: &[u32], dxf: bool) -> Fill {
    if let Some(p) = e.child("patternFill") {
        let fg = opt_color(p.child("fgColor"), palette);
        let bg = opt_color(p.child("bgColor"), palette);
        let pt = p.attr("patternType");
        if dxf && (pt.is_none() || pt == Some("solid")) {
            let c = if bg != Color::Auto { bg } else { fg };
            if c == Color::Auto && pt.is_none() {
                return Fill::default();
            }
            return Fill::solid(c);
        }
        let pattern = pattern_from(pt.unwrap_or("none"));
        if pattern == PatternType::None {
            return Fill::default();
        }
        return Fill { pattern, fg, bg };
    }
    if let Some(g) = e.child("gradientFill") {
        // Approximated by the first stop's colour.
        if let Some(c) = g.kids("stop").next().and_then(|s| s.child("color")) {
            return Fill::solid(read_color(c, palette));
        }
    }
    Fill::default()
}

fn border_style(s: &str) -> BorderStyle {
    match s {
        "thin" => BorderStyle::Thin,
        "medium" => BorderStyle::Medium,
        "thick" => BorderStyle::Thick,
        "dashed" => BorderStyle::Dashed,
        "dotted" => BorderStyle::Dotted,
        "double" => BorderStyle::Double,
        "hair" => BorderStyle::Hair,
        "mediumDashed" => BorderStyle::MediumDashed,
        "dashDot" => BorderStyle::DashDot,
        "mediumDashDot" => BorderStyle::MediumDashDot,
        "dashDotDot" => BorderStyle::DashDotDot,
        "mediumDashDotDot" => BorderStyle::MediumDashDotDot,
        "slantDashDot" => BorderStyle::SlantDashDot,
        _ => BorderStyle::None,
    }
}

fn border_style_name(s: BorderStyle) -> &'static str {
    match s {
        BorderStyle::None => "none",
        BorderStyle::Thin => "thin",
        BorderStyle::Medium => "medium",
        BorderStyle::Thick => "thick",
        BorderStyle::Dashed => "dashed",
        BorderStyle::Dotted => "dotted",
        BorderStyle::Double => "double",
        BorderStyle::Hair => "hair",
        BorderStyle::MediumDashed => "mediumDashed",
        BorderStyle::DashDot => "dashDot",
        BorderStyle::MediumDashDot => "mediumDashDot",
        BorderStyle::DashDotDot => "dashDotDot",
        BorderStyle::MediumDashDotDot => "mediumDashDotDot",
        BorderStyle::SlantDashDot => "slantDashDot",
    }
}

fn read_line(e: Option<&El>, palette: &[u32]) -> BorderLine {
    let Some(e) = e else { return BorderLine::default() };
    let style = border_style(e.attr("style").unwrap_or("none"));
    if style == BorderStyle::None {
        return BorderLine::default();
    }
    BorderLine { style, color: opt_color(e.child("color"), palette) }
}

pub fn read_border(e: &El, palette: &[u32]) -> Borders {
    let diag = read_line(e.child("diagonal"), palette);
    Borders {
        left: read_line(e.child("left").or_else(|| e.child("start")), palette),
        right: read_line(e.child("right").or_else(|| e.child("end")), palette),
        top: read_line(e.child("top"), palette),
        bottom: read_line(e.child("bottom"), palette),
        diag_down: if e.flag("diagonalDown", false) { diag } else { BorderLine::default() },
        diag_up: if e.flag("diagonalUp", false) { diag } else { BorderLine::default() },
    }
}

fn read_alignment(a: &El) -> Alignment {
    let mut al = Alignment {
        h: match a.attr("horizontal").unwrap_or("general") {
            "left" => HAlign::Left,
            "center" => HAlign::Center,
            "right" => HAlign::Right,
            "fill" => HAlign::Fill,
            "justify" => HAlign::Justify,
            "centerContinuous" => HAlign::CenterAcross,
            "distributed" => HAlign::Distributed,
            _ => HAlign::General,
        },
        v: match a.attr("vertical").unwrap_or("bottom") {
            "top" => VAlign::Top,
            "center" => VAlign::Center,
            "justify" => VAlign::Justify,
            "distributed" => VAlign::Distributed,
            _ => VAlign::Bottom,
        },
        wrap: a.flag("wrapText", false),
        shrink: a.flag("shrinkToFit", false),
        indent: a.attr_u32("indent").unwrap_or(0).min(250) as u8,
        rotation: 0,
    };
    if let Some(r) = a.attr_i64("textRotation") {
        al.rotation = match r {
            0..=90 => r as i16,
            91..=180 => -((r - 90) as i16),
            255 => 255,
            _ => 0,
        };
    }
    al
}

fn read_protection(p: &El) -> Protection {
    Protection { locked: p.flag("locked", true), hidden: p.flag("hidden", false) }
}

fn num_fmt_code(id: u32, custom: &HashMap<u32, String>) -> NumFmt {
    if let Some(c) = custom.get(&id) {
        return NumFmt::new(c);
    }
    NumFmt::new(builtin_format(id).unwrap_or("General"))
}

fn read_xf(xf: &El, fonts: &[Font], fills: &[Fill], borders: &[Borders], fmts: &HashMap<u32, String>, checkboxes: &[bool]) -> Style {
    let mut s = Style::default();
    if let Some(f) = xf.attr_u32("fontId").and_then(|i| fonts.get(i as usize)) {
        s.font = f.clone();
    } else if let Some(f) = fonts.first() {
        s.font = f.clone();
    }
    if let Some(f) = xf.attr_u32("fillId").and_then(|i| fills.get(i as usize)) {
        s.fill = *f;
    }
    if let Some(b) = xf.attr_u32("borderId").and_then(|i| borders.get(i as usize)) {
        s.borders = *b;
    }
    s.num_fmt = num_fmt_code(xf.attr_u32("numFmtId").unwrap_or(0), fmts);
    // A checkbox cell control (Insert › Checkbox) is a feature-property-bag complement on the xf.
    if crate::feature_bags::xf_is_checkbox(xf, checkboxes) {
        s.num_fmt = NumFmt::new("checkbox");
    }
    if let Some(a) = xf.child("alignment") {
        s.align = read_alignment(a);
    }
    if let Some(p) = xf.child("protection") {
        s.protection = read_protection(p);
    }
    s.quote_prefix = xf.flag("quotePrefix", false);
    s
}

/// A differential format (`<dxf>`), which states only what it changes.
fn read_dxf(x: &El, palette: &[u32], fmts: &HashMap<u32, String>) -> Style {
    let mut s = Style::default();
    if let Some(e) = x.child("font") {
        let f = read_font(e, palette);
        // Differential fonts rarely name a face; unless stated, keep the default face and size.
        let has_size = e.child("sz").and_then(|n| n.attr_f64("val")).is_some();
        let has_name = e.child("name").and_then(|n| n.attr("val")).is_some();
        let name = if has_name { f.name.clone() } else { s.font.name.clone() };
        let size = if has_size { f.size } else { s.font.size };
        let def = Font::default();
        let st = &mut s.dxf_stated;
        st.bold = e.child("b").is_some() && !f.bold;
        st.italic = e.child("i").is_some() && !f.italic;
        st.strike = e.child("strike").is_some() && !f.strike;
        st.underline = e.child("u").is_some() && f.underline == Underline::None;
        st.size = has_size && size == def.size;
        st.name = has_name && name == def.name;
        st.scheme = e.child_val("scheme").map(str::to_string);
        s.font = Font { name, size, ..f };
    }
    if let Some(n) = x.child("numFmt") {
        if let Some(code) = n.attr("formatCode") {
            s.num_fmt = NumFmt::new(code);
        } else if let Some(id) = n.attr_u32("numFmtId") {
            s.num_fmt = num_fmt_code(id, fmts);
        }
    }
    if let Some(f) = x.child("fill") {
        s.fill = read_fill(f, palette, true);
    }
    if let Some(b) = x.child("border") {
        s.borders = read_border(b, palette);
    }
    if let Some(a) = x.child("alignment") {
        s.align = read_alignment(a);
    }
    if let Some(p) = x.child("protection") {
        s.protection = read_protection(p);
        s.dxf_stated.protection = s.protection == Protection::default();
    }
    s
}

/// Elements and attributes of the font, fill, border and differential-format records of the
/// styles part, the ones [`style_sources`] writes back as the file had them.
const STYLE_ELEMENTS: &[&str] = &[
    "font",
    "b",
    "i",
    "strike",
    "condense",
    "extend",
    "outline",
    "shadow",
    "u",
    "vertAlign",
    "sz",
    "color",
    "name",
    "family",
    "charset",
    "scheme",
    "fill",
    "patternFill",
    "gradientFill",
    "fgColor",
    "bgColor",
    "stop",
    "border",
    "left",
    "right",
    "top",
    "bottom",
    "diagonal",
    "vertical",
    "horizontal",
    "start",
    "end",
    "dxf",
    "alignment",
    "protection",
];
const STYLE_ATTRS: &[&str] = &[
    "val",
    "rgb",
    "theme",
    "tint",
    "indexed",
    "auto",
    "patternType",
    "type",
    "degree",
    "left",
    "right",
    "top",
    "bottom",
    "position",
    "style",
    "diagonalUp",
    "diagonalDown",
    "outline",
    "horizontal",
    "vertical",
    "textRotation",
    "wrapText",
    "indent",
    "relativeIndent",
    "justifyLastLine",
    "shrinkToFit",
    "readingOrder",
    "locked",
    "hidden",
];

/// Whether a record of the styles part holds only values the schema allows where GridCraft
/// reads past a wrong one (a font family above 14, a tint outside -1..=1): such a record is
/// written in GridCraft's form.
fn valid_record(e: &El) -> bool {
    let family = e.name != "family" || e.attr_u32("val").is_some_and(|v| v <= u32::from(MAX_FONT_FAMILY));
    let tint = e.attr("tint").is_none_or(|_| e.attr_f64("tint").is_some_and(|t| (-1.0..=1.0).contains(&t)));
    family && tint && e.children.iter().all(valid_record)
}

/// What a font of the styles part is written from: the font, and the theme fonts a `<scheme>`
/// in it follows.
pub fn font_model(f: &Font, theme: &Theme) -> String {
    crate::passthrough::model_of(&(f, &theme.major_font, &theme.minor_font))
}

/// The source forms of the styles part: each font, fill, border and differential format as the
/// file wrote it (tints to the last digit, a family or scheme the model folds), for the model it
/// was read into. A differential format with a number format is left to GridCraft, which numbers
/// the formats.
pub fn style_sources(root: &El, palette: &[u32], theme: &Theme) -> Vec<PreservedSource> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut push = |slot: &str, model: String, e: &El| {
        if valid_record(e)
            && let Some(xml) = crate::xml::plain_xml(e, STYLE_ELEMENTS, STYLE_ATTRS)
            && seen.insert((slot.to_string(), model.clone()))
        {
            out.push(PreservedSource { slot: slot.into(), model, data: Arc::from(xml.into_bytes()) });
        }
    };
    for e in root.child("fonts").into_iter().flat_map(|f| f.kids("font")) {
        push("font", font_model(&read_font(e, palette), theme), e);
    }
    for e in root.child("fills").into_iter().flat_map(|f| f.kids("fill")) {
        push("fill", crate::passthrough::model_of(&read_fill(e, palette, false)), e);
    }
    for e in root.child("borders").into_iter().flat_map(|f| f.kids("border")) {
        push("border", crate::passthrough::model_of(&read_border(e, palette)), e);
    }
    for e in root.child("dxfs").into_iter().flat_map(|f| f.kids("dxf")).filter(|e| e.child("numFmt").is_none()) {
        push("dxf", crate::passthrough::model_of(&read_dxf(e, palette, &HashMap::new())), e);
    }
    out.extend(table_style_sources(root));
    // The palette that an `indexed` colour in the kept forms counts in, and the recent colours.
    for e in root.child("colors").into_iter().flat_map(|c| &c.children) {
        if let Some(xml) = crate::xml::plain_xml(e, &["indexedColors", "rgbColor", "mruColors", "color"], STYLE_ATTRS) {
            out.push(PreservedSource { slot: "colors".into(), model: String::new(), data: Arc::from(xml.into_bytes()) });
        }
    }
    out
}

/// The custom number formats (`numFmts`) by id.
fn custom_formats(root: &El) -> HashMap<u32, String> {
    let list = root.child("numFmts").into_iter().flat_map(|n| n.kids("numFmt"));
    list.filter_map(|f| Some((f.attr_u32("numFmtId")?, f.attr("formatCode")?.to_string()))).collect()
}

/// The workbook's own table and PivotTable styles and the default ones, which the model does not
/// have: `<tableStyles>` with its `dxfId`s counting the `tableStyle.dxf` sources that go with it,
/// since [`write_styles`] numbers the differential formats again, and the number formats in them
/// too: those are kept by their code alone.
fn table_style_sources(root: &El) -> Vec<PreservedSource> {
    use crate::passthrough::attrs_of;
    let Some(list) = root.child("tableStyles") else { return Vec::new() };
    let formats: Vec<&El> = root.child("dxfs").into_iter().flat_map(|f| f.kids("dxf")).collect();
    let fmts = custom_formats(root);
    let mut used: Vec<u32> = Vec::new();
    let mut numbers: HashMap<u32, usize> = HashMap::new();
    let mut styles = String::new();
    let mut count = 0;
    for style in list.kids("tableStyle").filter(|s| s.attr("name").is_some()) {
        let mut elements = String::new();
        let mut own = 0;
        for e in style.kids("tableStyleElement") {
            let Some(id) = e.attr_u32("dxfId").filter(|id| (*id as usize) < formats.len()) else { continue };
            let at = *numbers.entry(id).or_insert_with(|| {
                used.push(id);
                used.len() - 1
            });
            let _ = write!(elements, "<tableStyleElement{} dxfId=\"{at}\"/>", attrs_of(e, &["type", "size"]));
            own += 1;
        }
        let _ = write!(styles, "<tableStyle{} count=\"{own}\">{elements}</tableStyle>", attrs_of(style, &["name", "pivot", "table"]));
        count += 1;
    }
    let defaults = attrs_of(list, &["defaultTableStyle", "defaultPivotStyle"]);
    let xml = format!("<tableStyles count=\"{count}\"{defaults}>{styles}</tableStyles>");
    let mut out = vec![PreservedSource { slot: "tableStyles".into(), model: String::new(), data: Arc::from(xml.into_bytes()) }];
    for (at, id) in used.into_iter().enumerate() {
        // Every number stays taken: what cannot be written back is left out of its format.
        let kept: String = formats[id as usize]
            .children
            .iter()
            .filter(|e| valid_record(e))
            .filter_map(|e| {
                if e.name != "numFmt" {
                    return crate::xml::plain_xml(e, STYLE_ELEMENTS, STYLE_ATTRS);
                }
                let id = e.attr_u32("numFmtId");
                let code = e.attr("formatCode").or_else(|| id.and_then(|id| fmts.get(&id).map(String::as_str).or_else(|| builtin_format(id))))?;
                Some(format!("<numFmt formatCode=\"{}\"/>", esc_attr(code)))
            })
            .collect();
        let xml = format!("<dxf>{kept}</dxf>");
        out.push(PreservedSource { slot: "tableStyle.dxf".into(), model: at.to_string(), data: Arc::from(xml.into_bytes()) });
    }
    out
}

/// A `tableStyle.dxf` source as the file gets it: its number format takes the id of this writing.
fn table_format_xml(data: &[u8], nf: &mut NumFmts) -> Option<String> {
    let mut dxf = crate::xml::parse(data).ok()?;
    for e in dxf.children.iter_mut().filter(|e| e.name == "numFmt") {
        let id = nf.id(e.attr("formatCode")?);
        e.attrs.insert(0, ("numFmtId".into(), id.to_string()));
    }
    let names: Vec<&str> = STYLE_ELEMENTS.iter().copied().chain(["numFmt"]).collect();
    let attrs: Vec<&str> = STYLE_ATTRS.iter().copied().chain(["numFmtId", "formatCode"]).collect();
    crate::xml::plain_xml(&dxf, &names, &attrs)
}

/// The `<tableStyles>` of the file, with its formats numbered from `first`.
fn table_styles_xml(wb: &Workbook, first: usize) -> Option<String> {
    let source = wb.preserved.as_deref()?.sources.iter().find(|s| s.slot == "tableStyles")?;
    let mut list = crate::xml::parse(&source.data).ok()?;
    for e in list.children.iter_mut().flat_map(|s| &mut s.children) {
        for (_, id) in e.attrs.iter_mut().filter(|(k, _)| k == "dxfId") {
            *id = (id.parse::<usize>().ok()? + first).to_string();
        }
    }
    crate::xml::plain_xml(
        &list,
        &["tableStyles", "tableStyle", "tableStyleElement"],
        &["count", "defaultTableStyle", "defaultPivotStyle", "name", "pivot", "table", "type", "size", "dxfId"],
    )
}

/// `checkboxes`: for each `xfComplement` index, whether it is a checkbox (see
/// [`crate::feature_bags::checkbox_complements`]); empty when the file has no feature property bags.
pub fn read_styles(root: &El, checkboxes: &[bool]) -> StylesIn {
    let mut palette: Vec<u32> = INDEXED.to_vec();
    if let Some(ix) = root.path(&["colors", "indexedColors"]) {
        let custom: Vec<u32> = ix
            .kids("rgbColor")
            .map(|c| match read_color(c, &INDEXED) {
                Color::Rgb(v) => v,
                _ => 0,
            })
            .collect();
        if !custom.is_empty() {
            palette = custom;
        }
    }
    let fmts = custom_formats(root);
    let fonts: Vec<Font> = root.child("fonts").map(|f| f.kids("font").map(|e| read_font(e, &palette)).collect()).unwrap_or_default();
    let fills: Vec<Fill> = root.child("fills").map(|f| f.kids("fill").map(|e| read_fill(e, &palette, false)).collect()).unwrap_or_default();
    let borders: Vec<Borders> = root.child("borders").map(|f| f.kids("border").map(|e| read_border(e, &palette)).collect()).unwrap_or_default();
    let mut xfs: Vec<Style> =
        root.child("cellXfs").map(|x| x.kids("xf").map(|xf| read_xf(xf, &fonts, &fills, &borders, &fmts, checkboxes)).collect()).unwrap_or_default();
    let style_xfs: Vec<Style> =
        root.child("cellStyleXfs").map(|x| x.kids("xf").map(|xf| read_xf(xf, &fonts, &fills, &borders, &fmts, &[])).collect()).unwrap_or_default();
    let mut named = Vec::new();
    // Named style of each `cellStyleXfs` entry, for the cell formats based on it.
    let mut parents = HashMap::new();
    if let Some(cs) = root.child("cellStyles") {
        for c in cs.kids("cellStyle") {
            if let (Some(name), Some(i)) = (c.attr("name"), c.attr_u32("xfId"))
                && let Some(s) = style_xfs.get(i as usize)
                && name != "Normal"
            {
                named.push((name.to_string(), s.clone()));
                parents.entry(i).or_insert(name);
            }
        }
    }
    for (st, xf) in xfs.iter_mut().zip(root.child("cellXfs").into_iter().flat_map(|x| x.kids("xf"))).skip(1) {
        st.parent = xf.attr_u32("xfId").filter(|i| *i != 0).and_then(|i| parents.get(&i)).map(|n| n.to_string());
    }
    let dxfs = root.child("dxfs").map(|d| d.kids("dxf").map(|x| read_dxf(x, &palette, &fmts)).collect()).unwrap_or_default();
    let sources = xf_sources(root, &xfs, &named);
    StylesIn { xfs, dxfs, palette, named, num_fmts: fmts, sources }
}

/// Attributes of a cell format the model has no field for.
const XF_ATTRS: &[&str] = &["pivotButton"];
/// Attributes of a cell style besides its name and format.
const CELL_STYLE_ATTRS: &[&str] = &["builtinId", "iLevel", "hidden", "customBuiltin"];

/// What a named style is written from: its name and its format.
pub fn cell_style_model(name: &str, st: &Style) -> String {
    format!("{name}\n{}", crate::passthrough::model_of(st))
}

/// The source forms of the cell formats and cell styles: the attributes of a cell format
/// without a model field, for the style it was read into, and which built-in style each named
/// style is, while it keeps its name and format.
fn xf_sources(root: &El, xfs: &[Style], named: &[(String, Style)]) -> Vec<PreservedSource> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut push = |slot: &str, model: String, data: String| {
        if (slot == "cellStyle" || !data.is_empty()) && seen.insert((slot.to_string(), model.clone())) {
            out.push(PreservedSource { slot: slot.into(), model, data: Arc::from(data.into_bytes()) });
        }
    };
    for c in root.child("cellStyles").into_iter().flat_map(|c| c.kids("cellStyle")) {
        let Some(name) = c.attr("name") else { continue };
        if let Some((_, st)) = named.iter().find(|(n, _)| n == name) {
            push("cellStyle", cell_style_model(name, st), crate::passthrough::attrs_of(c, CELL_STYLE_ATTRS));
        }
    }
    for (xf, st) in root.child("cellXfs").into_iter().flat_map(|x| x.kids("xf")).zip(xfs).skip(1) {
        push("xf", crate::passthrough::model_of(st), crate::passthrough::attrs_of(xf, XF_ATTRS));
    }
    out
}

// ---------------------------------------------------------------- writing

pub fn color_attrs(c: &Color) -> String {
    match *c {
        Color::Auto => "auto=\"1\"".into(),
        Color::Rgb(v) => format!("rgb=\"FF{:06X}\"", v & 0xFFFFFF),
        Color::Theme(i, t) => {
            if t == 0 {
                format!("theme=\"{i}\"")
            } else {
                format!("theme=\"{i}\" tint=\"{}\"", num(t as f64 / 1000.0))
            }
        }
    }
}

/// `minor`: the font follows the theme's body font (`<scheme val="minor"/>`). `dxf`: a
/// differential format's font, which writes only what it states.
fn font_xml(f: &Font, dxf: Option<&DxfStated>, minor: bool) -> String {
    let stated = dxf.cloned().unwrap_or_default();
    let mut s = String::from("<font>");
    for (on, said, tag) in [(f.bold, stated.bold, "b"), (f.italic, stated.italic, "i"), (f.strike, stated.strike, "strike")] {
        if on {
            let _ = write!(s, "<{tag}/>");
        } else if said {
            let _ = write!(s, "<{tag} val=\"0\"/>");
        }
    }
    match f.underline {
        Underline::None if stated.underline => s.push_str("<u val=\"none\"/>"),
        Underline::None => {}
        Underline::Single => s.push_str("<u/>"),
        Underline::Double => s.push_str("<u val=\"double\"/>"),
        Underline::SingleAccounting => s.push_str("<u val=\"singleAccounting\"/>"),
        Underline::DoubleAccounting => s.push_str("<u val=\"doubleAccounting\"/>"),
    }
    match f.vert {
        VertAlign::Baseline => {}
        VertAlign::Superscript => s.push_str("<vertAlign val=\"superscript\"/>"),
        VertAlign::Subscript => s.push_str("<vertAlign val=\"subscript\"/>"),
    }
    let def = Font::default();
    if dxf.is_none() || stated.size || f.size != def.size {
        let _ = write!(s, "<sz val=\"{}\"/>", num(f.size as f64));
    }
    if f.color != Color::Auto {
        let _ = write!(s, "<color {}/>", color_attrs(&f.color));
    } else if dxf.is_none() {
        s.push_str("<color theme=\"1\"/>");
    }
    if dxf.is_none() {
        let _ = write!(s, "<name val=\"{}\"/>", esc_attr(&f.name));
        // A family only where one was stated: Excel reads a font without one as it was.
        if let Some(family) = f.family.filter(|v| *v <= MAX_FONT_FAMILY) {
            let _ = write!(s, "<family val=\"{family}\"/>");
        }
        if let Some(charset) = f.charset {
            let _ = write!(s, "<charset val=\"{charset}\"/>");
        }
        if minor {
            s.push_str("<scheme val=\"minor\"/>");
        }
    } else {
        if stated.name || f.name != def.name {
            let _ = write!(s, "<name val=\"{}\"/>", esc_attr(&f.name));
        }
        if let Some(sc) = &stated.scheme {
            let _ = write!(s, "<scheme val=\"{}\"/>", esc_attr(sc));
        }
    }
    s.push_str("</font>");
    s
}

fn fill_xml(f: &Fill, dxf: bool) -> String {
    if f.pattern == PatternType::None {
        return "<fill><patternFill patternType=\"none\"/></fill>".into();
    }
    if dxf && f.pattern == PatternType::Solid {
        let c = color_attrs(&f.fg);
        return format!("<fill><patternFill patternType=\"solid\"><fgColor {c}/><bgColor {c}/></patternFill></fill>");
    }
    let mut s = format!("<fill><patternFill patternType=\"{}\">", pattern_name(f.pattern));
    if f.fg != Color::Auto {
        let _ = write!(s, "<fgColor {}/>", color_attrs(&f.fg));
    } else if f.pattern != PatternType::Gray125 {
        s.push_str("<fgColor indexed=\"64\"/>");
    }
    if f.bg != Color::Auto {
        let _ = write!(s, "<bgColor {}/>", color_attrs(&f.bg));
    } else {
        s.push_str("<bgColor indexed=\"64\"/>");
    }
    s.push_str("</patternFill></fill>");
    s
}

fn line_xml(tag: &str, l: &BorderLine) -> String {
    if l.is_none() {
        return format!("<{tag}/>");
    }
    let color = if l.color == Color::Auto { "<color indexed=\"64\"/>".to_string() } else { format!("<color {}/>", color_attrs(&l.color)) };
    format!("<{tag} style=\"{}\">{color}</{tag}>", border_style_name(l.style))
}

fn border_xml(b: &Borders) -> String {
    let mut s = String::from("<border");
    if !b.diag_up.is_none() {
        s.push_str(" diagonalUp=\"1\"");
    }
    if !b.diag_down.is_none() {
        s.push_str(" diagonalDown=\"1\"");
    }
    s.push('>');
    s.push_str(&line_xml("left", &b.left));
    s.push_str(&line_xml("right", &b.right));
    s.push_str(&line_xml("top", &b.top));
    s.push_str(&line_xml("bottom", &b.bottom));
    let diag = if !b.diag_down.is_none() { b.diag_down } else { b.diag_up };
    s.push_str(&line_xml("diagonal", &diag));
    s.push_str("</border>");
    s
}

fn alignment_xml(a: &Alignment) -> Option<String> {
    if *a == Alignment::default() {
        return None;
    }
    let mut s = String::from("<alignment");
    let h = match a.h {
        HAlign::General => None,
        HAlign::Left => Some("left"),
        HAlign::Center => Some("center"),
        HAlign::Right => Some("right"),
        HAlign::Fill => Some("fill"),
        HAlign::Justify => Some("justify"),
        HAlign::CenterAcross => Some("centerContinuous"),
        HAlign::Distributed => Some("distributed"),
    };
    if let Some(h) = h {
        let _ = write!(s, " horizontal=\"{h}\"");
    }
    let v = match a.v {
        VAlign::Bottom => None,
        VAlign::Top => Some("top"),
        VAlign::Center => Some("center"),
        VAlign::Justify => Some("justify"),
        VAlign::Distributed => Some("distributed"),
    };
    if let Some(v) = v {
        let _ = write!(s, " vertical=\"{v}\"");
    }
    let rot = match a.rotation {
        255 => 255,
        r if (0..=90).contains(&r) => r,
        r if (-90..0).contains(&r) => 90 - r,
        _ => 0,
    };
    if rot != 0 {
        let _ = write!(s, " textRotation=\"{rot}\"");
    }
    if a.wrap {
        s.push_str(" wrapText=\"1\"");
    }
    if a.indent > 0 {
        let _ = write!(s, " indent=\"{}\"", a.indent);
    }
    if a.shrink {
        s.push_str(" shrinkToFit=\"1\"");
    }
    s.push_str("/>");
    Some(s)
}

fn protection_xml(p: &Protection) -> Option<String> {
    if *p == Protection::default() {
        return None;
    }
    Some(format!("<protection locked=\"{}\" hidden=\"{}\"/>", p.locked as u8, p.hidden as u8))
}

/// Interns `items` into a deduplicated list, returning the index.
fn intern<T: Clone + Eq + std::hash::Hash>(list: &mut Vec<T>, map: &mut HashMap<T, u32>, item: &T) -> u32 {
    if let Some(&i) = map.get(item) {
        return i;
    }
    let i = list.len() as u32;
    list.push(item.clone());
    map.insert(item.clone(), i);
    i
}

/// Number format ids assigned while writing.
struct NumFmts {
    custom: Vec<(u32, String)>,
    map: HashMap<String, u32>,
}

impl NumFmts {
    fn id(&mut self, code: &str) -> u32 {
        if let Some(id) = builtin_id(code) {
            return id;
        }
        if let Some(&id) = self.map.get(code) {
            return id;
        }
        let id = 164 + self.custom.len() as u32;
        self.custom.push((id, code.to_string()));
        self.map.insert(code.to_string(), id);
        id
    }
}

/// `styles.xml` for the workbook: one cell format per model style, in `StyleId` order (so a
/// cell's `s` attribute is its style id), plus the given differential formats.
/// `extra_fmts` are number formats used outside cell styles (PivotTable value fields); the
/// returned map gives the id of every custom format written.
pub fn write_styles(wb: &Workbook, dxfs: &[Style], extra_fmts: &[String]) -> (String, HashMap<String, u32>) {
    use crate::passthrough::model_of;
    // The records as the file wrote them, while the model holds what was read from them.
    let forms: HashMap<(&str, String), &str> = wb
        .preserved
        .iter()
        .flat_map(|p| &p.sources)
        .filter(|f| matches!(f.slot.as_str(), "font" | "fill" | "border" | "dxf" | "xf" | "cellStyle"))
        .filter_map(|f| Some(((f.slot.as_str(), f.model.clone()), std::str::from_utf8(&f.data).ok()?)))
        .collect();
    let mut nf = NumFmts { custom: vec![], map: HashMap::new() };
    let mut fonts: Vec<Font> = vec![];
    let mut font_map = HashMap::new();
    let mut fills: Vec<Fill> = vec![Fill::default(), Fill { pattern: PatternType::Gray125, fg: Color::Auto, bg: Color::Auto }];
    let mut fill_map: HashMap<Fill, u32> = fills.iter().enumerate().map(|(i, f)| (*f, i as u32)).collect();
    let mut borders: Vec<Borders> = vec![Borders::default()];
    let mut border_map: HashMap<Borders, u32> = HashMap::from([(Borders::default(), 0)]);
    // The default style's font is font 0.
    intern(&mut fonts, &mut font_map, &wb.styles.get(gridcraft_model::StyleId::DEFAULT).font);

    // The named styles, numbered as `cellStyleXfs` below writes them.
    let named_ids: HashMap<&str, usize> =
        wb.cell_styles.iter().map(|(n, _)| n.as_str()).filter(|n| !n.is_empty() && *n != "Normal").enumerate().map(|(i, n)| (n, i + 1)).collect();
    let mut xfs = String::new();
    let mut count = 0;
    for (_, st) in wb.styles.iter() {
        let font = intern(&mut fonts, &mut font_map, &st.font);
        let fill = intern(&mut fills, &mut fill_map, &st.fill);
        let border = intern(&mut borders, &mut border_map, &st.borders);
        // A checkbox is General plus the feature-property-bag complement (see `feature_bags`).
        let checkbox = st.num_fmt.as_str() == "checkbox";
        let fmt = if checkbox { 0 } else { nf.id(st.num_fmt.as_str()) };
        let model = model_of(st);
        let parent = st.parent.as_deref().and_then(|n| named_ids.get(n)).copied().unwrap_or(0);
        let _ = write!(xfs, "<xf numFmtId=\"{fmt}\" fontId=\"{font}\" fillId=\"{fill}\" borderId=\"{border}\" xfId=\"{parent}\"");
        if st.quote_prefix {
            xfs.push_str(" quotePrefix=\"1\"");
        }
        if let Some(attrs) = forms.get(&("xf", model)) {
            xfs.push_str(attrs);
        }
        if fmt != 0 {
            xfs.push_str(" applyNumberFormat=\"1\"");
        }
        if font != 0 {
            xfs.push_str(" applyFont=\"1\"");
        }
        if fill != 0 {
            xfs.push_str(" applyFill=\"1\"");
        }
        if border != 0 {
            xfs.push_str(" applyBorder=\"1\"");
        }
        let al = alignment_xml(&st.align);
        let pr = protection_xml(&st.protection);
        if al.is_some() {
            xfs.push_str(" applyAlignment=\"1\"");
        }
        if pr.is_some() {
            xfs.push_str(" applyProtection=\"1\"");
        }
        if al.is_none() && pr.is_none() && !checkbox {
            xfs.push_str("/>");
        } else {
            xfs.push('>');
            xfs.push_str(&al.unwrap_or_default());
            xfs.push_str(&pr.unwrap_or_default());
            if checkbox {
                xfs.push_str(&crate::feature_bags::checkbox_xf_ext());
            }
            xfs.push_str("</xf>");
        }
        count += 1;
    }

    // Named cell styles.
    let mut style_xfs = String::from("<xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/>");
    let mut cell_styles = String::from("<cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/>");
    let mut named = 1;
    for (name, st) in &wb.cell_styles {
        if name.is_empty() || name == "Normal" {
            continue;
        }
        let font = intern(&mut fonts, &mut font_map, &st.font);
        let fill = intern(&mut fills, &mut fill_map, &st.fill);
        let border = intern(&mut borders, &mut border_map, &st.borders);
        let fmt = nf.id(st.num_fmt.as_str());
        let _ = write!(style_xfs, "<xf numFmtId=\"{fmt}\" fontId=\"{font}\" fillId=\"{fill}\" borderId=\"{border}\"");
        let al = alignment_xml(&st.align);
        let pr = protection_xml(&st.protection);
        if al.is_none() && pr.is_none() {
            style_xfs.push_str("/>");
        } else {
            let _ = write!(style_xfs, ">{}{}</xf>", al.unwrap_or_default(), pr.unwrap_or_default());
        }
        let kept = forms.get(&("cellStyle", cell_style_model(name, st))).copied().unwrap_or(" customBuiltin=\"1\"");
        let _ = write!(cell_styles, "<cellStyle name=\"{}\" xfId=\"{named}\"{kept}/>", esc_attr(name));
        named += 1;
    }

    let mut dx = String::new();
    for d in dxfs {
        if let Some(x) = forms.get(&("dxf", model_of(d))) {
            dx.push_str(x);
            continue;
        }
        dx.push_str("<dxf>");
        let def = Style::default();
        let st = &d.dxf_stated;
        if d.font.bold
            || d.font.italic
            || d.font.strike
            || d.font.underline != Underline::None
            || d.font.color != Color::Auto
            || d.font.vert != VertAlign::Baseline
            || d.font.size != def.font.size
            || d.font.name != def.font.name
            || st.bold
            || st.italic
            || st.strike
            || st.underline
            || st.size
            || st.name
            || st.scheme.is_some()
        {
            dx.push_str(&font_xml(&d.font, Some(st), false));
        }
        if d.num_fmt != def.num_fmt {
            let id = nf.id(d.num_fmt.as_str());
            let _ = write!(dx, "<numFmt numFmtId=\"{id}\" formatCode=\"{}\"/>", esc_attr(d.num_fmt.as_str()));
        }
        if d.fill != def.fill {
            dx.push_str(&fill_xml(&d.fill, true));
        }
        if let Some(a) = alignment_xml(&d.align) {
            dx.push_str(&a);
        }
        if d.borders != def.borders {
            dx.push_str(&border_xml(&d.borders));
        }
        if st.protection || d.protection != def.protection {
            let _ = write!(dx, "<protection locked=\"{}\" hidden=\"{}\"/>", d.protection.locked as u8, d.protection.hidden as u8);
        }
        dx.push_str("</dxf>");
    }
    for f in extra_fmts {
        nf.id(f);
    }
    // The formats of the workbook's table styles come after the others. Every number stays taken.
    let mut formats = dxfs.len();
    for f in wb.preserved.iter().flat_map(|p| &p.sources).filter(|f| f.slot == "tableStyle.dxf") {
        dx.push_str(&table_format_xml(&f.data, &mut nf).unwrap_or_else(|| "<dxf/>".into()));
        formats += 1;
    }

    let mut s = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">",
    );
    if !nf.custom.is_empty() {
        let _ = write!(s, "<numFmts count=\"{}\">", nf.custom.len());
        for (id, code) in &nf.custom {
            let _ = write!(s, "<numFmt numFmtId=\"{id}\" formatCode=\"{}\"/>", esc_attr(code));
        }
        s.push_str("</numFmts>");
    }
    let _ = write!(s, "<fonts count=\"{}\">", fonts.len());
    for (i, f) in fonts.iter().enumerate() {
        match forms.get(&("font", font_model(f, &wb.theme))) {
            Some(x) => s.push_str(x),
            // A Normal font in the theme's body face follows the theme, as Excel writes it (#805).
            None => s.push_str(&font_xml(f, None, i == 0 && f.name == wb.theme.minor_font)),
        }
    }
    let _ = write!(s, "</fonts><fills count=\"{}\">", fills.len());
    for f in &fills {
        match forms.get(&("fill", model_of(f))) {
            Some(x) => s.push_str(x),
            None => s.push_str(&fill_xml(f, false)),
        }
    }
    let _ = write!(s, "</fills><borders count=\"{}\">", borders.len());
    for b in &borders {
        match forms.get(&("border", model_of(b))) {
            Some(x) => s.push_str(x),
            None => s.push_str(&border_xml(b)),
        }
    }
    let _ = write!(s, "</borders><cellStyleXfs count=\"{named}\">{style_xfs}</cellStyleXfs>");
    let _ = write!(s, "<cellXfs count=\"{count}\">{xfs}</cellXfs>");
    let _ = write!(s, "<cellStyles count=\"{named}\">{cell_styles}</cellStyles>");
    let _ = write!(s, "<dxfs count=\"{formats}\">{dx}</dxfs>");
    match table_styles_xml(wb, dxfs.len()) {
        Some(x) => s.push_str(&x),
        None => s.push_str("<tableStyles count=\"0\" defaultTableStyle=\"TableStyleMedium2\" defaultPivotStyle=\"PivotStyleLight16\"/>"),
    }
    let colors: String =
        wb.preserved.iter().flat_map(|p| &p.sources).filter(|f| f.slot == "colors").map(|f| String::from_utf8_lossy(&f.data)).collect();
    if !colors.is_empty() {
        let _ = write!(s, "<colors>{colors}</colors>");
    }
    s.push_str("</styleSheet>");
    (s, nf.map)
}

/// Index of a differential format, adding it when new.
pub fn dxf_id(dxfs: &mut Vec<Style>, s: &Style) -> u32 {
    if let Some(i) = dxfs.iter().position(|d| d == s) {
        return i as u32;
    }
    dxfs.push(s.clone());
    (dxfs.len() - 1) as u32
}
