//! La resa per la stampa della nota che il banco esporta in PDF (la scena
//! `esporta-pdf-pagine` di `apps/client/bench/scene/shell-cornice.mjs`).
//!
//! Il banco gira senza kernel: la sua resa finta (`plainHtml` di
//! `apps/client/bench/fake-ipc-scenografia.ts`) non scrive ripiegabili,
//! formule né figure, che scrive il provider. Per i blocchi delle pagine
//! stampate il banco usa allora la resa vera, quella che il kernel dà a
//! `render_print` (`RenderTarget::Print`, le opzioni di partenza): questo
//! file la scrive nella fixture `export-pages-print.json` con
//! `UPDATE_MIRROR=1`, e senza controlla che sia ancora quella del provider.
//!
//! Le trasclusioni restano segnaposto (`.embed`), come nel kernel: le
//! riempie la shell, nel banco con le note del caso Live.

use std::path::PathBuf;

use fub_abi::format::{FormatProvider, ParseContext, RenderOptions, RenderTarget};
use fub_format_markdown::MarkdownProvider;
use serde_json::{json, Value};

/// La nota del caso Live `esporta-pagine`: un blocco per ogni tipo che le
/// pagine del prototipo stampano e la nota «Sintassi di Fub» non ha. Il
/// titolo lo stampa la pagina; l'immagine è una del vault del banco
/// (`Risorse/schema.png` di `bench/corpus.ts`).
const SOURCE: &str = "\
Le note di lavoro per la sala grande, da portare alla riunione.

<details open>
<summary>Dove stanno i preventivi</summary>

Le lettere dei fornitori sono in Risorse/Preventivi, una per ditta.

</details>

![Pianta della sala grande, primo piano](../Risorse/schema.png)

$$d_{\\min} = \\sqrt{\\frac{I}{E_{\\max}}}$$

![[Riunioni/2026-11-04#Decisioni]]

> Una mostra si allestisce due volte: sulla carta, poi nella sala.

[[Allestimento]]
";

/// Il path della nota nel banco (`LIVE_DOC` di `bench/live-fixture.ts`).
const DOC: &str = "Guida/Live.md";

fn fixture() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/__fixtures__/export-pages-print.json")
}

fn rendered() -> Value {
    let provider = MarkdownProvider::new();
    let model = provider
        .parse(&SOURCE.into(), &ParseContext::obsidian(DOC))
        .expect("la nota si legge");
    let print = provider
        .render_html(
            &model,
            &RenderOptions {
                target: RenderTarget::Print,
                ..Default::default()
            },
        )
        .expect("la nota si rende");
    json!({ "doc": DOC, "source": SOURCE, "print": print })
}

#[test]
fn la_resa_ha_i_blocchi_che_il_banco_confronta() {
    let print = rendered()["print"].as_str().unwrap().to_owned();
    for wanted in [
        "<details class=\"fub-details\"",
        "<figcaption>Pianta della sala grande, primo piano</figcaption>",
        "class=\"math-block\"",
        "class=\"embed\"",
        "<blockquote",
    ] {
        assert!(print.contains(wanted), "manca {wanted} in:\n{print}");
    }
}

#[test]
fn la_fixture_del_banco_e_la_resa_per_la_stampa() {
    let fresh = rendered();
    let path = fixture();
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        let mut out = serde_json::to_string_pretty(&fresh).unwrap();
        out.push('\n');
        std::fs::write(&path, out).expect("scrive la fixture");
        return;
    }
    let raw = std::fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    let stored: Value = serde_json::from_str(&raw).expect("fixture JSON");
    assert_eq!(
        stored, fresh,
        "la fixture del banco è stantia: rigenerala con \
         `UPDATE_MIRROR=1 cargo test -p fub-format-markdown --test ts_bench_print`"
    );
}
