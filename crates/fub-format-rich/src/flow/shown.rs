//! Le voci che la proiezione mostra e scrive: le altre sono opache, e un
//! salvataggio le deve tenere.

/// Le voci che la proiezione della shell mostra e scrive, per percorso. Una
/// voce lo è se è uguale a una di queste o se ne è un discendente (`/`), un
/// attributo (`@`, `=`) o un testo (`#`).
const SHOWN: &[&str] = &[
    "w:rStyle",
    "w:b",
    "w:i",
    "w:caps",
    "w:smallCaps",
    "w:strike",
    "w:dstrike",
    "w:vertAlign",
    "w:highlight",
    "w:sz",
    "w:color",
    "w:ins",
    "w:del",
    "w:rFonts@w:ascii",
    "w:rFonts@w:hAnsi",
    "w:rFonts@w:asciiTheme",
    "w:rFonts@w:hAnsiTheme",
    "w:u@w:val",
];
/// Le voci che la proiezione scrive soltanto in sé, senza i loro attributi:
/// un `w:rFonts` può nascere o sparire con il carattere, la sua
/// `w:eastAsia` no.
const SHOWN_EXACT: &[&str] = &["w:rFonts", "w:u"];
/// Le stesse, fuori dalle proprietà del carattere.
const SHOWN_ELSEWHERE: &[&str] = &[
    "ctx/w:hyperlink@r:id",
    "ctx/w:hyperlink@w:anchor",
    "ctx/w:ins",
    "ctx/w:del",
    "ctx/w:moveFrom",
    "ctx/w:moveTo",
    "w:pPr/w:pStyle",
    "w:pPr/w:jc",
    "w:pPr/w:ind",
    "w:pPr/w:spacing",
    "w:pPr/w:numPr",
    "w:pPr/w:sectPr/w:pgSz",
    "w:pPr/w:sectPr/w:pgMar",
    "w:pPr/w:sectPr/w:cols",
    "w:pPr/w:sectPr/w:headerReference",
    "w:pPr/w:sectPr/w:footerReference",
    "w:tcPr/w:gridSpan",
    "w:tcPr/w:tcW",
    "w:tcPr/w:hMerge",
    "w:tblGrid",
];

pub(super) fn under(item: &str, entry: &str) -> bool {
    item.strip_prefix(entry)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(['/', '@', '#', '=']))
}

/// Se la proiezione mostra e scrive questa voce.
pub(crate) fn expressible(item: &str) -> bool {
    if SHOWN_ELSEWHERE.iter().any(|entry| under(item, entry)) {
        return true;
    }
    // Le proprietà di un run e quelle del segno di fine di un paragrafo.
    let Some(rest) = item
        .strip_prefix("w:rPr/")
        .or_else(|| item.strip_prefix("w:pPr/w:rPr/"))
    else {
        return false;
    };
    SHOWN.iter().any(|entry| under(rest, entry)) || SHOWN_EXACT.contains(&rest)
}
