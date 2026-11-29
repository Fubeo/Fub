//! **I nomi dei tipi di proprietà, emessi verso la shell.**
//!
//! Un tipo ha un nome solo in tutta l'interfaccia (UX-615): la tavola sta in
//! [`fub_features::property_kinds`], e la shell la riceve come due parti del
//! suo catalogo, generate da qui: `apps/client/src/i18n/catalog-it-tipi.ts` e
//! `catalog-en-tipi.ts`. Il giro è quello degli altri file generati: genera,
//! confronta il committato, `UPDATE_MIRROR=1` per rigenerare. Un nome
//! cambiato in Rust e non rigenerato fa rosso questo test; un nome scritto a
//! mano nel file generato, anche.

use std::path::PathBuf;

use fub_features::property_kinds::{kind_key, kind_name, KindLanguage, PROPERTY_KINDS};

const COMMAND: &str = "UPDATE_MIRROR=1 cargo test -p fub-features --test ts_property_kinds";

fn header(language: &str) -> String {
    format!(
        "\
// FILE GENERATO — non modificare a mano.
//
// I nomi dei tipi di proprietà in {language}, per il catalogo della shell,
// emessi da `fub_features::property_kinds`
// (crates/fub-features/tests/ts_property_kinds.rs). È la stessa tavola che
// dà i nomi al dialogo «Dichiara tipo proprietà»: un tipo ha un nome solo
// in tutta l'interfaccia. La prosa sulla scelta dei nomi sta in
// `crates/fub-features/src/property_kinds.rs`.
//
// Rigenera con: {COMMAND}
"
    )
}

fn render(language: KindLanguage) -> String {
    let (name, opening, closing) = match language {
        KindLanguage::It => ("italiano", "export const IT_TIPI = {", "} as const;"),
        KindLanguage::En => (
            "inglese",
            "import type { IT_TIPI } from \"./catalog-it-tipi\";\n\n\
             export const EN_TIPI: Record<keyof typeof IT_TIPI, string> = {",
            "};",
        ),
    };
    let mut out = header(name);
    out.push_str(&format!("\n{opening}\n"));
    for kind in PROPERTY_KINDS {
        out.push_str(&format!(
            "  {:?}: {:?},\n",
            kind_key(kind),
            kind_name(kind, language)
        ));
    }
    out.push_str(closing);
    out.push('\n');
    out
}

fn path(code: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join(format!("../../apps/client/src/i18n/catalog-{code}-tipi.ts"))
}

#[test]
fn the_shell_names_match_the_table() {
    for (language, code) in KindLanguage::ALL {
        let emitted = render(language);
        let path = path(code);
        if std::env::var_os("UPDATE_MIRROR").is_some() {
            std::fs::write(&path, &emitted).expect("writes the generated names");
            continue;
        }
        let committed = std::fs::read_to_string(&path).unwrap_or_else(|and| {
            panic!(
                "generated names missing ({}): {and}. Regenerate with `{COMMAND}`.",
                path.display()
            )
        });
        assert_eq!(
            emitted,
            committed,
            "`{}` is stale: a name in `fub_features::property_kinds` changed \
             without regenerating it.\nRegenerate with `{COMMAND}`.",
            path.display()
        );
    }
}
