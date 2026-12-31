//! I riquadri e le colonne, con lo stesso HTML della Lettura (`render.ts`).

use super::{render_blocks, render_inlines};
use crate::callouts::{self, Callout, Fold};
use fub_abi::format::RenderOptions;
use fub_abi::html::{attr, escape};
use fub_abi::model::Block;
use std::fmt::Write;

/// La citazione `blocks` come riquadro o come colonne; `false` se non è né
/// l'uno né le altre.
pub(super) fn render_quoted(
    blocks: &[Block],
    html_attrs: &str,
    opts: &RenderOptions,
    out: &mut String,
) -> bool {
    if let Some(columns) = callouts::columns(blocks) {
        write!(
            out,
            "<div{html_attrs} class=\"fub-columns\" data-columns=\"{}\">",
            columns.len()
        )
        .unwrap();
        for column in &columns {
            out.push_str("<div class=\"fub-column\">");
            render_blocks(column, opts, out);
            out.push_str("</div>");
        }
        out.push_str("</div>");
        return true;
    }
    let Some(Callout {
        kind,
        fold,
        title,
        body,
    }) = callouts::quoted(blocks)
    else {
        return false;
    };
    let mut shown = String::new();
    render_inlines(&title, opts, &mut shown);
    frame(&kind, fold, &shown, &body, html_attrs, opts, out);
    true
}

/// Un riquadro che il parser ha riconosciuto.
pub(super) fn render_known(
    attrs: &serde_json::Value,
    blocks: &[Block],
    html_attrs: &str,
    opts: &RenderOptions,
    out: &mut String,
) {
    let kind = attrs.get("type").and_then(|v| v.as_str()).unwrap_or("note");
    let (fold, title) = callouts::known(attrs);
    frame(kind, fold, &escape(title), blocks, html_attrs, opts, out);
}

fn frame(
    kind: &str,
    fold: Option<Fold>,
    title: &str,
    blocks: &[Block],
    html_attrs: &str,
    opts: &RenderOptions,
    out: &mut String,
) {
    let default;
    let title = if title.trim().is_empty() {
        default = escape(&callouts::default_title(kind));
        &default
    } else {
        title
    };
    let (tag, head, open) = match fold {
        Some(Fold::Open) => ("details", "summary", " open"),
        Some(Fold::Closed) => ("details", "summary", ""),
        None => ("div", "div", ""),
    };
    write!(
        out,
        "<{tag}{html_attrs} class=\"callout\"{}{open}><{head} class=\"callout-title\">{title}</{head}>",
        attr("data-callout", kind)
    )
    .unwrap();
    render_blocks(blocks, opts, out);
    write!(out, "</{tag}>").unwrap();
}
