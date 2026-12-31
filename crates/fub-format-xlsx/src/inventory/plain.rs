//! Le forme con cui altri programmi (Fogli Google, LibreOffice, openpyxl) scrivono
//! ciò che Excel scrive altrimenti: l'albero di un foglio le riceve una volta
//! sola, prima del conteggio, così lo stesso contenuto conta lo stesso.
//!
//! Qui cade soltanto ciò che non dice niente (un attributo che il tipo della
//! regola non usa) o che si dice in due modi; ogni regola ha la sua riga in
//! [`super::NORMALIZATIONS`].

use super::*;

/// Porta il foglio alla forma di Excel.
pub(super) fn plain(root: &mut Node) {
    let bars = modern_bars(root);
    for kid in &mut root.kids {
        match kid.name.as_str() {
            "autoFilter" => filter(kid),
            "conditionalFormatting" => {
                let first = kid
                    .attr("sqref")
                    .and_then(|sqref| sqref.split_whitespace().next())
                    .and_then(|range| range.split(':').next())
                    .unwrap_or("A1")
                    .to_string();
                for rule in kid.kids.iter_mut().filter(|rule| rule.name == "cfRule") {
                    conditional(rule, &first, &bars);
                }
            }
            "rowBreaks" | "colBreaks" => {
                kid.attrs.retain(|(name, _)| name != "manualBreakCount");
                kid.kids
                    .retain(|brk| brk.attr("id").is_some_and(|id| id.trim() != "0"));
            }
            _ => {}
        }
    }
    validations(root);
}

/// Una formula vuota senza attributi (`<f></f>`): la cella non ne ha.
pub(super) fn empty_formula(formula: &Node) -> bool {
    formula.attrs.is_empty() && formula.kids.is_empty() && formula.text.is_empty()
}

fn filter(node: &mut Node) {
    for (name, value) in &mut node.attrs {
        if name == "ref" {
            value.retain(|c| c != '$');
        }
    }
    for column in &mut node.kids {
        for custom in &mut column.kids {
            // Con una condizione sola non c'è niente da unire.
            if custom.name == "customFilters" && custom.kids.len() == 1 {
                custom.attrs.retain(|(name, _)| name != "and");
            }
        }
    }
}

/// Gli id delle barre dei dati che il foglio descrive anche nella forma di
/// Excel 2010.
fn modern_bars(root: &Node) -> HashSet<String> {
    let mut ids = HashSet::new();
    for ext in root
        .children("extLst")
        .flat_map(|list| list.children("ext"))
    {
        for rules in ext.children("x14:conditionalFormattings") {
            for rule in rules.kids.iter().flat_map(|one| one.children("x14:cfRule")) {
                if rule.child("x14:dataBar").is_some() {
                    ids.extend(rule.attr("id").map(str::to_string));
                }
            }
        }
    }
    ids
}

fn conditional(rule: &mut Node, first: &str, bars: &HashSet<String>) {
    let kind = rule.attr("type").unwrap_or("").to_string();
    let text = matches!(
        kind.as_str(),
        "containsText" | "notContainsText" | "beginsWith" | "endsWith"
    );
    rule.attrs.retain(|(name, _)| match name.as_str() {
        "rank" | "percent" | "bottom" => kind == "top10",
        "text" => text,
        "aboveAverage" | "equalAverage" | "stdDev" => kind == "aboveAverage",
        _ => true,
    });
    if text {
        for formula in rule.kids.iter_mut().filter(|kid| kid.name == "formula") {
            formula.text = without_parens(&formula.text);
        }
    }
    if kind == "timePeriod" {
        let own = period_formula(rule.attr("timePeriod").unwrap_or(""), first);
        rule.kids
            .retain(|kid| kid.name != "formula" || Some(&kid.text) != own.as_ref());
    }
    let modern = rule
        .children("extLst")
        .flat_map(|list| list.children("ext"))
        .flat_map(|ext| ext.children("x14:id"))
        .any(|id| bars.contains(id.text.trim()));
    for look in &mut rule.kids {
        if look.name == "dataBar" && modern {
            // Con la regola di Excel 2010 accanto, le misure sono le sue.
            look.attrs
                .retain(|(name, _)| !matches!(name.as_str(), "minLength" | "maxLength"));
        }
        if matches!(look.name.as_str(), "dataBar" | "colorScale" | "iconSet") {
            for bound in &mut look.kids {
                if bound.name == "cfvo" && matches!(bound.attr("type"), Some("min" | "max")) {
                    bound.attrs.retain(|(name, _)| name != "val");
                }
            }
        }
    }
}

/// La formula con cui Excel scrive una regola sulle date, per la prima cella:
/// ripete il periodo che la regola già nomina.
fn period_formula(period: &str, cell: &str) -> Option<String> {
    let day = format!("FLOOR({cell},1)");
    let month = |of: &str| format!("AND(MONTH({cell})=MONTH({of}),YEAR({cell})=YEAR({of}))");
    let whole = format!("ROUNDDOWN({cell},0)");
    Some(match period {
        "today" => format!("{day}=TODAY()"),
        "yesterday" => format!("{day}=TODAY()-1"),
        "tomorrow" => format!("{day}=TODAY()+1"),
        "last7Days" => format!("AND(TODAY()-{day}<=6,{day}<=TODAY())"),
        "thisMonth" => month("TODAY()"),
        "lastMonth" => month("EDATE(TODAY(),0-1)"),
        "nextMonth" => month("EDATE(TODAY(),0+1)"),
        "thisWeek" => {
            format!("AND(TODAY()-{whole}<=WEEKDAY(TODAY())-1,{whole}-TODAY()<=7-WEEKDAY(TODAY()))")
        }
        "lastWeek" => {
            format!("AND(TODAY()-{whole}>=(WEEKDAY(TODAY())),TODAY()-{whole}<(WEEKDAY(TODAY())+7))")
        }
        "nextWeek" => format!(
            "AND({whole}-TODAY()>(7-WEEKDAY(TODAY())),{whole}-TODAY()<(15-WEEKDAY(TODAY())))"
        ),
        _ => return None,
    })
}

/// La formula senza le parentesi attorno a una sola stringa o a una sola cella:
/// Fogli Google scrive `SEARCH(("a"),(A1))`.
fn without_parens(formula: &str) -> String {
    let mut out = String::with_capacity(formula.len());
    let mut rest = formula;
    while let Some(next) = rest.chars().next() {
        if next == '"' {
            let end = literal(rest).unwrap_or(rest.len());
            out.push_str(&rest[..end]);
            rest = &rest[end..];
            continue;
        }
        if next == '(' {
            let call = out
                .chars()
                .next_back()
                .is_some_and(|c| c.is_alphanumeric() || matches!(c, '_' | '.' | '\'' | ')'));
            let inner = &rest[1..];
            let end = literal(inner).or_else(|| cell(inner));
            if let Some(end) = end.filter(|&end| !call && inner[end..].starts_with(')')) {
                out.push_str(&inner[..end]);
                rest = &inner[end + 1..];
                continue;
            }
        }
        out.push(next);
        rest = &rest[next.len_utf8()..];
    }
    out
}

/// Dove finisce la stringa fra virgolette con cui `text` comincia.
fn literal(text: &str) -> Option<usize> {
    let body = text.strip_prefix('"')?;
    let mut at = 0;
    loop {
        at += body[at..].find('"')? + 1;
        // Due virgolette di fila sono una virgoletta del testo.
        if !body[at..].starts_with('"') {
            return Some(at + 1);
        }
        at += 1;
    }
}

/// Dove finisce il riferimento a una cella con cui `text` comincia.
fn cell(text: &str) -> Option<usize> {
    let run = |from: usize, of: fn(&u8) -> bool| {
        from + text.as_bytes()[from..].iter().take_while(|b| of(b)).count()
    };
    let dollar = |at: usize| at + usize::from(text[at..].starts_with('$'));
    let letters = dollar(0);
    let end = run(letters, u8::is_ascii_alphabetic);
    let digits = dollar(end);
    let last = run(digits, u8::is_ascii_digit);
    ((1..=3).contains(&(end - letters)) && last > digits).then_some(last)
}

/// Le convalide scritte nella forma di Excel 2010, che Excel usa quando
/// l'elenco sta in un altro foglio: contano come quelle solite, con cui si
/// riscrivono.
fn validations(root: &mut Node) {
    let mut found = Vec::new();
    for list in root.kids.iter_mut().filter(|kid| kid.name == "extLst") {
        for ext in list.kids.iter_mut().filter(|kid| kid.name == "ext") {
            for group in &mut ext.kids {
                if group.name != "x14:dataValidations" {
                    continue;
                }
                let (classic, other) = std::mem::take(&mut group.kids)
                    .into_iter()
                    .partition::<Vec<_>, _>(|kid| {
                        kid.name == "x14:dataValidation" && classic(kid).is_some()
                    });
                group.kids = other;
                found.extend(classic.iter().filter_map(self::classic));
            }
            ext.kids
                .retain(|kid| kid.name != "x14:dataValidations" || !kid.kids.is_empty());
        }
        list.kids
            .retain(|ext| ext.name != "ext" || !ext.kids.is_empty() || !ext.text.is_empty());
    }
    root.kids
        .retain(|kid| kid.name != "extLst" || !kid.kids.is_empty());
    if !found.is_empty() {
        root.kids.push(Node {
            name: "dataValidations".into(),
            kids: found,
            ..Node::default()
        });
    }
}

/// La convalida nella forma solita, se ha soltanto ciò che quella sa dire.
fn classic(node: &Node) -> Option<Node> {
    let mut out = Node {
        name: "dataValidation".into(),
        attrs: node.attrs.clone(),
        ..Node::default()
    };
    for kid in &node.kids {
        match kid.name.as_str() {
            "xm:sqref" => out.attrs.push(("sqref".into(), kid.text.clone())),
            "x14:formula1" | "x14:formula2" => {
                let [formula] = kid.kids.as_slice() else {
                    return None;
                };
                if formula.name != "xm:f" {
                    return None;
                }
                out.kids.push(Node {
                    name: kid.name.trim_start_matches("x14:").into(),
                    text: formula.text.clone(),
                    ..Node::default()
                });
            }
            _ => return None,
        }
    }
    out.attr("sqref").is_some().then_some(out)
}
