//! Textbundle/Textpack import: `info.json` + `text.*` + `assets/`.
//! Assets are written byte-for-byte into the vault beside the imported note;
//! they are included in the preview and staged commit journal. The notes
//! themselves are read by [`crate::bundle`], shared with ZIP archives.

use crate::bundle;
use crate::common::{bad_args, link_target, MAX_DOCS_PER_IMPORT};
use crate::notes;
use crate::zip;
use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource};
use fub_abi::PluginError;
use std::collections::{HashMap, HashSet};

fn media_base(media: Option<&str>) -> Option<&str> {
    media.map(|m| m.split(';').next().unwrap_or(m).trim())
}

/// Dove finisce una destinazione senza `<>`: a uno spazio, o alla parentesi che
/// chiude il collegamento. Quelle aperte e chiuse dentro il nome ne fanno parte.
pub(crate) fn bare_end(rest: &str) -> Option<usize> {
    let mut open = 0usize;
    rest.char_indices()
        .find(|&(_, c)| match c {
            '(' => {
                open += 1;
                false
            }
            ')' if open > 0 => {
                open -= 1;
                false
            }
            c => c == ')' || c.is_whitespace(),
        })
        .map(|(at, _)| at)
}

/// Riscrive in una passata le destinazioni `](…)` e `src="…"` che `to` conosce:
/// una alla volta, un allegato rinominato col nome vecchio di un altro
/// porterebbe con sé anche i collegamenti dell'altro.
pub(crate) fn relink(text: &str, to: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    // Dove comincia, nel testo intero, la prossima destinazione di ogni forma:
    // si ricerca solo quella superata, o una forma che non c'è farebbe rileggere
    // la nota intera a ogni collegamento dell'altra.
    let next = |mark: &str, from: usize| {
        text[from..]
            .find(mark)
            .map_or(usize::MAX, |at| from + at + mark.len())
    };
    let (mut link, mut src) = (next("](", 0), next("src=\"", 0));
    loop {
        let here = text.len() - rest.len();
        if link < here + 2 {
            link = next("](", here);
        }
        if src < here + 5 {
            src = next("src=\"", here);
        }
        let (at, quoted) = (link.min(src), src < link);
        if at == usize::MAX {
            out.push_str(rest);
            return out;
        }
        out.push_str(&text[here..at]);
        rest = &text[at..];
        let angled = !quoted && rest.starts_with('<');
        if angled {
            rest = &rest[1..];
        }
        let end = match (quoted, angled) {
            (true, _) => rest.find('"'),
            (_, true) => rest.find('>'),
            _ => bare_end(rest),
        }
        .unwrap_or(rest.len());
        let (target, after) = rest.split_at(end);
        // Con uno spazio la destinazione regge solo fra `<>`, o in un attributo.
        let found = to(target).or_else(|| to(&crate::notion::percent_decode(target)));
        // Una che non si conosce resta com'è, un carattere alla volta.
        let target = found.as_deref().unwrap_or(target);
        if angled {
            out.push('<');
            out.push_str(target);
        } else if quoted || found.is_none() {
            out.push_str(target);
        } else {
            out.push_str(&link_target(target));
        }
        rest = after;
    }
}

fn looks_like_textpack(data: &[u8]) -> bool {
    zip::parse(data).is_ok_and(|archive| bundle::has_bundle(&archive.entries))
}

#[derive(Default)]
pub struct TextpackImport;

impl TextpackImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(TextpackImport)
    }
}

impl ImportProvider for TextpackImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("textpack" | "textbundle") => return true,
            Some(_) => return false,
            None => {}
        }
        if media_base(source.media_type.as_deref())
            .is_some_and(|m| matches!(m, "application/x-textpack" | "application/x-textbundle"))
        {
            return true;
        }
        // Bare-ZIP fallback: only when the bytes are already in hand (cheap
        // scan, no host).
        if source.extension().is_none() {
            if let Some(bytes) = source.bytes() {
                if zip::looks_like_zip(bytes) && looks_like_textpack(bytes) {
                    return true;
                }
            } else if zip::looks_like_zip(source.prologue()) {
                // Streamed: cannot scan names without a host — decline and
                // let the generic archive provider take it.
                return false;
            }
        }
        false
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let bytes = source.read_all(host)?;
        let archive = zip::parse(&bytes)?;
        if !bundle::has_bundle(&archive.entries) {
            return Err(bad_args(format!(
                "`{}`: no folder with info.json and text.* found",
                source.name
            )));
        }
        let mut report = ImportReport::new(request.mode);
        let mut pack = bundle::Source {
            archive: &archive,
            name: &source.name,
            prefix: None,
            total: &mut 0,
            early: &mut HashMap::new(),
            pack: true,
        };
        bundle::import(&mut pack, request, host, &mut report, &mut HashSet::new())?;
        if report.documents.len() >= MAX_DOCS_PER_IMPORT {
            report.log.push(
                notes::warning(
                    notes::LIMIT_ENTRIES,
                    vec![notes::count("limit", MAX_DOCS_PER_IMPORT)],
                )
                .about(source.name.clone()),
            );
        }
        Ok(report)
    }
}

#[cfg(test)]
mod relink_tests {
    use super::relink;

    #[test]
    fn la_nota_si_rilegge_una_volta_sola() {
        let to = |target: &str| (target == "b").then(|| "c d".to_string());
        assert_eq!(
            relink("](b) src=\"b\" ](<b>) ](x) src=\"x\" ](b", to),
            "](<c d>) src=\"c d\" ](<c d>) ](x) src=\"x\" ](<c d>"
        );
        for mark in ["[a](x) ", "<img src=\"x\"> "] {
            let grows = crate::prose::growth(2_000, |n| {
                assert_eq!(relink(&mark.repeat(n), to).len(), mark.len() * n);
            });
            assert!(grows < 8.0, "{mark}: quattro volte il testo costa {grows}");
        }
    }
}
