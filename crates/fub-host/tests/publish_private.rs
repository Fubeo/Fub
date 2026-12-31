//! Ciò che l'autore tiene per sé non finisce sul sito: i commenti `%%…%%` e le
//! note che `private` o `draft` trattengono.
//!
//! Il commento spariva solo quando stava tutto in un nodo di testo: un `#tag`,
//! un grassetto o un a capo lo spezzavano, e il suo testo si pubblicava. Qui si
//! guarda **ogni** file dell'export, non solo il corpo della pagina.

use fub_abi::PluginError;
use fub_format_canvas::CanvasProvider;
use fub_format_markdown::MarkdownProvider;
use fub_host::publish::site::{collect_export, ExportSnapshot};
use fub_testkit::{Bench, SampleText};

const PUBLISH: &str = "fub.publish";

/// L'export di un vault, con le regole di sintassi di `fub.blocks` o senza:
/// chi le spegne non deve trovare in rete i propri commenti.
pub(crate) fn export(files: &[(&str, &str)], rules: bool) -> Result<ExportSnapshot, PluginError> {
    vault(files, rules).with_host(PUBLISH, |host| collect_export(host, "blog", 1))
}

pub(crate) fn vault(files: &[(&str, &str)], rules: bool) -> fub_testkit::Mounted {
    let mut bench = Bench::new()
        .with_format(Box::new(MarkdownProvider::new()))
        .with_format(Box::new(CanvasProvider::new()))
        // Un'immagine si approva solo se il vault la conta fra i documenti.
        .with_format(Box::new(SampleText::by_extension("ico")));
    bench = if rules {
        bench.with_plugins([PUBLISH, BLOCKS])
    } else {
        bench.with_plugin(PUBLISH)
    };
    for (path, body) in files {
        bench = bench.with_file(path, body);
    }
    let mut vault = bench.mounts();
    if rules {
        #[cfg(feature = "blocks")]
        {
            use fub_features::{CommentRule, HighlightRule};
            // L'ordine in cui le regole si innestano non decide chi vince.
            let rules: [Box<dyn fub_abi::custom::SyntaxRule>; 2] =
                [Box::new(HighlightRule), Box::new(CommentRule)];
            for rule in rules {
                vault
                    .register_syntax_rule(BLOCKS, rule)
                    .expect("la regola si innesta");
            }
        }
    }
    vault
}

#[cfg(feature = "blocks")]
const BLOCKS: &str = fub_features::BLOCKS_ID;
#[cfg(not(feature = "blocks"))]
const BLOCKS: &str = "fub.blocks";

pub(crate) fn note(body: &str) -> String {
    format!("---\npublish: true\n---\n{body}\n")
}

pub(crate) fn html<'a>(export: &'a ExportSnapshot, path: &str) -> &'a str {
    &export
        .pages
        .iter()
        .find(|page| page.path == path)
        .unwrap_or_else(|| panic!("manca la pagina {path}"))
        .html
}

/// La pagina di una nota, dopo aver guardato che nessun file dell'export
/// porti il segreto.
fn clean(body: &str, rules: bool) -> String {
    let export = export(
        &[("note/pagina.md", &note(body)), ("altra.md", "x\n")],
        rules,
    )
    .unwrap_or_else(|error| panic!("{body:?} non si pubblica: {error:?}"));
    let all = serde_json::to_string(&export).unwrap().to_lowercase();
    assert!(!all.contains("segret"), "{body:?} (regole {rules}): {all}");
    assert!(!all.contains("%%"), "{body:?} (regole {rules}): {all}");
    html(&export, "note/pagina.html").to_string()
}

#[test]
fn a_comment_never_reaches_the_site_whatever_it_holds() {
    for body in [
        "prima %%segreto%% dopo",
        "prima %%segreto #segreto/tag e altro segreto%% dopo",
        "prima %%segreto **segreto** segreto%% dopo",
        "prima %%**segreto**%% dopo",
        "prima %%segreto *segreto* e ~~segreto~~ segreto%% dopo",
        "prima %%segreto `segreto` segreto%% dopo",
        "prima %%segreto [segreto](https://segreto.test) segreto%% dopo",
        "prima %%segreto https://segreto.test segreto%% dopo",
        "prima %%segreto [segreto](altra.md) segreto%% dopo",
        "prima %%segreto [[Segreto]] e [[altra|segreto]] segreto%% dopo",
        "prima %%segreto ![[segreto.png]] segreto%% dopo",
        "prima %%segreto ![segreto](segreto.png) segreto%% dopo",
        "prima %%segreto ^[segreto **segreto**] segreto%% dopo",
        "prima %%segreto[^n] segreto%% dopo\n\n[^n]: una nota",
        "prima %%segreto $segreto$ segreto%% dopo",
        "prima %%segreto <b>segreto</b> segreto%% dopo",
        "prima %%segreto ==segreto== segreto%% dopo",
        "prima %%segreto {==segreto==}{>>segreto<<} segreto%% dopo",
        "prima %%segreto\nsegreto **segreto**\nsegreto%% dopo",
        "prima %%segreto  \nsegreto%% dopo",
        "prima %%segreto &amp; segreto%% dopo",
        "prima %%segreto \\# segreto%% dopo",
        "prima %%segreto #a%% in mezzo %%segreto **b**%% dopo",
        "# prima %%segreto **segreto** #tag%% dopo",
        "prima %%segreto\nsegreto #b%% dopo\n===",
        "> [!note] prima %%segreto **segreto** #tag%% dopo\n> corpo",
        "> [!note]- prima\n> corpo %%segreto #segreto\n> segreto%% dopo",
        "prima ^[nota %%segreto #segreto%% visibile] dopo",
        "prima ^[nota **ricca** %%segreto **segreto**%% visibile] dopo",
        "prima ^[%%segreto%%] dopo",
        "- prima %%segreto #segreto\n  segreto%% dopo\n- due",
        "1. prima\n   - %%segreto *segreto*%% dopo",
        "| prima | due |\n| --- | --- |\n| %%segreto \\| **segreto**%% dopo | x |",
        "> prima %%segreto *segreto*\n> segreto%% dopo",
        "prima [etichetta %%segreto **segreto**%% fine](https://esempio.test) dopo",
        "prima **forte %%segreto *segreto*%% forte** dopo",
        "prima ==evidenziato %%segreto%% ancora== dopo",
        "prima\tcon tabulazione %%segreto #segreto%% dopo",
        "prima [^n] dopo\n\n[^n]: la nota %%segreto **segreto**%% fine",
        // Un codice si chiude nel suo testo, e un apice sotto escape non lo apre.
        "> [!note] prima \\` %%segreto%% \\` b\n> corpo",
        "prima ^[a \\` %%segreto%% \\` b]",
        // Un `%` sotto escape non chiude: il commento arriva al segno vero.
        "prima %%segreto \\%% segreto%% dopo",
        "prima\t%%segreto \\%% segreto%% dopo",
        "-\tprima %%segreto %\\%% segreto%% dopo",
        // Una definizione citata solo da un commento non la cita nessuno.
        "prima %%[^segreto]%% dopo\n\n[^segreto]: segreto",
        "prima %%[^n]%% dopo\n\n[^n]: segreto[^m]\n\n[^m]: segreto",
        "prima dopo\n\n%%fub:risolto 2026-12-01: segreto%%\n%%> @Anna 2026-12-01: segreto %\\% e **segreto** #segreto%%\n%%> @Ugo 2026-12-02: segreto 100%\\%%",
        "prima dopo\n%%fub:risolto 2026-12-01: segreto%%\n%%> @Anna 2026-12-01: segreto %\\%segreto%\\%%",
    ] {
        for rules in [false, true] {
            let page = clean(body, rules);
            assert!(page.contains("prima"), "{body:?}: {page}");
        }
    }
}

/// Il testo intorno al commento resta, con le sue note e i suoi stili.
#[test]
fn what_surrounds_a_comment_is_published_whole() {
    for (body, expected) in [
        (
            "a %%segreto #x%% ^[**ricca**] b",
            "<p>a  <sup class=\"footnote-inline\">**ricca**</sup> b</p>",
        ),
        (
            "a ^[**ricca**] %%segreto #x%% b",
            "<p>a <sup class=\"footnote-inline\">**ricca**</sup>  b</p>",
        ),
        (
            "a %%segreto *x*%% **b** `c`",
            "<p>a  <strong>b</strong> <code>c</code></p>",
        ),
        ("a ^[nota %%segreto%% b]", "footnote-inline\">nota  b</sup>"),
        (
            "> [!note] Titolo %%segreto%%\n> corpo",
            "<strong>Titolo</strong>",
        ),
    ] {
        for rules in [false, true] {
            let page = clean(body, rules);
            assert!(page.contains(expected), "{body:?}: {page}");
        }
    }
}

/// Un titolo di riquadro fatto di solo commento non lascia un titolo vuoto: si
/// legge il tipo, come in un riquadro senza titolo.
#[test]
fn a_title_made_of_a_comment_leaves_no_empty_title() {
    let page = clean("> [!note] %%segreto%%\n> prima", true);
    assert!(page.contains("<strong>Note</strong>"), "{page}");
    let page = clean("## %%segreto **segreto**%%\n\nprima", true);
    assert!(!page.contains("id="), "{page}");
}

#[test]
fn an_image_label_loses_its_comment() {
    // Un `.ico` ha la firma fatta di soli byte ASCII: sta in un file di testo.
    let page = "---\npublish: true\npublish_assets: [foto.ico]\n---\n\
                ![una %%segreto **segreto**%% *foto*](foto.ico)\n";
    let export = export(
        &[("pagina.md", page), ("foto.ico", "\0\0\u{1}\0resto")],
        false,
    )
    .unwrap();
    assert!(
        html(&export, "pagina.html").contains("alt=\"una  foto\""),
        "{}",
        html(&export, "pagina.html")
    );
}

/// Dentro il codice `%%` è testo, e si pubblica.
#[test]
fn marks_inside_code_are_published() {
    let export = export(
        &[(
            "note/pagina.md",
            &note("codice `%%a%%`\n\n```tex\n%%c%%\n%% d\n```\n\n    %%e%%"),
        )],
        true,
    )
    .unwrap();
    let page = html(&export, "note/pagina.html");
    for shown in ["<code>%%a%%</code>", "%%c%%\n%% d", "%%e%%"] {
        assert!(page.contains(shown), "{shown}: {page}");
    }
}

/// L'ancora dentro Fub nasce dal titolo intero, e i link già scritti ci
/// portano; quella pubblicata non dice il commento, e i link la seguono, da
/// questa pagina e dalle altre.
#[test]
fn a_published_anchor_leaves_the_comment_out_and_links_follow() {
    let target = note(
        "# Uno %%segreto #x%%\n\n## Uno\n\n## Due\n\n\
         [qui](meta.md#uno-segreto-x) e [[#uno-segreto-x]] e [due](meta.md#due)",
    );
    let from = note("[[meta#uno-segreto-x|a]] [b](meta.md#uno-segreto-x) [[meta#due|c]]");
    let export = export(&[("meta.md", &target), ("da.md", &from)], true).unwrap();
    let meta = html(&export, "meta.html");
    // `uno` è già del secondo titolo, che non cambia indirizzo.
    assert!(meta.contains("<h1 id=\"uno-1\">"), "{meta}");
    assert!(meta.contains("<h2 id=\"uno\">"), "{meta}");
    assert!(meta.contains("<h2 id=\"due\">"), "{meta}");
    assert_eq!(
        meta.matches("href=\"/s/blog/meta.html#uno-1\"").count(),
        2,
        "{meta}"
    );
    assert!(meta.contains("href=\"/s/blog/meta.html#due\""), "{meta}");
    let from = html(&export, "da.html");
    assert_eq!(
        from.matches("href=\"/s/blog/meta.html#uno-1\"").count(),
        2,
        "{from}"
    );
    assert!(from.contains("href=\"/s/blog/meta.html#due\""), "{from}");
    let all = serde_json::to_string(&export).unwrap();
    assert!(!all.contains("segreto"), "{all}");
}

/// Un `%%` rimasto nel testo può essere un commento che non si chiude: la
/// pagina non esce, e l'errore dice quale nota e come uscirne.
#[test]
fn a_mark_left_in_the_text_stops_the_site() {
    for body in [
        "%%un segreto\n\nche passa il paragrafo%%",
        "sconto 100%% netto",
        "%%%%",
        "> [!note] a %%b\n> c",
        "a ^[nota %%b]",
        "| a |\n| --- |\n| x %%y |",
        "[x %%y](https://esempio.test)",
        "# a %%b",
        "a \\%%b%%",
        "**a %%b** c%%",
        // Un codice che non si apre non nasconde un segno.
        "a ^[a \\` %%segreto\\` b]",
        "> [!note] \\%% a %%segreto%% b \\%%\n> c",
        "&#37;%segreto%% a",
        "a %%segreto 100%\\%% b",
        // Un indirizzo o una formula con un segno: il sorgente uscirebbe.
        "[a](https://esempio.test/%%segreto%%)",
        "[a](altra.md#%%segreto%%)",
        "[[altra#Uno %%segreto%%]]",
        "[[altra#Uno %%segreto%%|a]]",
        "https://esempio.test/%%segreto%%",
        "<https://esempio.test/%%segreto%%>",
        "<mailto:%%segreto%%@esempio.test>",
        "a $x %%segreto%%$ b",
        "a $$x %%segreto%%$$ b",
        "```math\nx %%segreto%%\n```",
        "![una $%%segreto%%$](foto.ico)",
        // L'HTML non si legge: né i suoi commenti né i nostri.
        "<div>%%segreto%%</div>",
        "a <b title=\"%%segreto%%\">b</b>",
        "a[^%%segreto%%] b",
    ] {
        for rules in [false, true] {
            let error = export(&[("note/pagina.md", &note(body))], rules)
                .expect_err(&format!("{body:?} si pubblica"));
            let PluginError::BadArgs(message) = &error else {
                panic!("{body:?}: {error:?}");
            };
            let fub_abi::text::Text::Message(message) = message else {
                panic!("{body:?}: {message:?}");
            };
            assert_eq!(message.key, "host.publish.open_comment", "{body:?}");
            assert!(
                format!("{:?}", message.args).contains("note/pagina.md"),
                "{body:?}: {:?}",
                message.args
            );
        }
    }
}

/// Le schede di una lavagna si pubblicano come testo: il commento si toglie,
/// un segno rimasto ferma il sito.
#[test]
fn a_canvas_card_follows_the_same_rule() {
    let canvas = |text: &str| {
        format!(
            "{{\"nodes\":[{{\"id\":\"a\",\"type\":\"text\",\"text\":\"{text}\",\"x\":0,\"y\":0,\"width\":9,\"height\":9}}],\"edges\":[]}}"
        )
    };
    let page = "---\npublish: true\npublish_assets: [tela.canvas]\n---\nciao\n";
    let ok = export(
        &[
            ("pagina.md", page),
            ("tela.canvas", &canvas("prima %%segreto #x%% dopo")),
        ],
        true,
    )
    .unwrap();
    let shown = html(&ok, "tela.canvas.html");
    assert!(shown.contains("prima  dopo"), "{shown}");
    // Il codice finisce col suo blocco, e un apice spaiato non nasconde niente.
    for text in [
        "prima ` b %%segreto%%\\n\\nc ` d",
        "prima un ` solo\\n- due %%segreto%% ` e",
        "- prima ` a\\n- due %%segreto%% ` e",
        "prima \\\\` %%segreto%% \\\\` b",
        "# prima ` a\\ndue %%segreto%% ` e",
    ] {
        let ok = export(&[("pagina.md", page), ("tela.canvas", &canvas(text))], true)
            .unwrap_or_else(|error| panic!("{text}: {error:?}"));
        let shown = html(&ok, "tela.canvas.html");
        assert!(
            shown.contains("prima") && !shown.contains("segreto"),
            "{text}: {shown}"
        );
    }
    let code = "a `%%b%%`\\n\\n```\\n%%c%%\\n\\n%%d%%\\n```";
    let ok = export(&[("pagina.md", page), ("tela.canvas", &canvas(code))], true).unwrap();
    let shown = html(&ok, "tela.canvas.html");
    for kept in ["%%b%%", "%%c%%", "%%d%%"] {
        assert!(shown.contains(kept), "{shown}");
    }
    for text in [
        "a %%segreto\\n\\nb%% c",
        "a \\\\%% b %%segreto%% c \\\\%%",
        "a [b](https://x.test/%%segreto%%)",
        "a $%%segreto%%$",
        "[r]: https://e.it/ \\\"%%segreto\\\"",
    ] {
        let error =
            export(&[("pagina.md", page), ("tela.canvas", &canvas(text))], true).expect_err(text);
        assert!(
            format!("{error:?}").contains("host.publish.open_comment"),
            "{text}: {error:?}"
        );
    }
    let error = export(
        &[("pagina.md", page), ("tela.canvas", &canvas("prima %%x"))],
        true,
    )
    .unwrap_err();
    let error = format!("{error:?}");
    assert!(
        error.contains("host.publish.open_comment") && error.contains("tela.canvas"),
        "{error}"
    );
}

/// `private` e `draft` trattengono la pagina comunque si scriva la chiave;
/// `publish` resta com'è, minuscola.
#[test]
fn what_holds_a_page_back_is_read_in_any_case() {
    let pages = |front: &str| -> Vec<String> {
        export(
            &[
                ("pagina.md", &format!("---\n{front}\n---\nsegreto\n")),
                ("libera.md", "---\npublish: true\n---\nciao\n"),
            ],
            true,
        )
        .unwrap()
        .pages
        .into_iter()
        .map(|page| page.path)
        .collect()
    };
    for front in [
        "publish: true\nPrivate: true",
        "publish: true\nPRIVATE: true",
        "publish: true\nDraft: true",
        "publish: true\ndRaFt: yes",
        "publish: true\nprivate: false\nPrivate: true",
        "Publish: true",
    ] {
        let pages = pages(front);
        assert!(!pages.contains(&"pagina.html".to_string()), "{front}");
        assert!(pages.contains(&"libera.html".to_string()), "{front}");
    }
    for front in ["publish: true\nPrivate: false", "publish: true\nDraft: no"] {
        assert!(pages(front).contains(&"pagina.html".to_string()), "{front}");
    }
}

/// Un titolo con un id scritto a mano si pubblica con quell'id, e chi lo cerca
/// col testo ci arriva; un indirizzo che non trova niente porta alla pagina.
#[test]
fn an_address_with_the_words_of_a_comment_never_leaves() {
    let target = note(
        "# Titolo %%segreto%% ^mio\n\n[qui](meta.md#titolo-segreto) [[#titolo-segreto|due]] \
         [[#Titolo segreto|tre]]",
    );
    let from = note(
        "[a](meta.md#titolo-segreto) [[meta#Titolo segreto|b]] [c](meta.md#segreto-altro) \
         [[meta#mio|d]]",
    );
    let export = export(&[("meta.md", &target), ("da.md", &from)], true).unwrap();
    let meta = html(&export, "meta.html");
    assert!(meta.contains("<h1 id=\"mio\">"), "{meta}");
    assert_eq!(meta.matches("meta.html#mio\"").count(), 3, "{meta}");
    let from = html(&export, "da.html");
    assert_eq!(from.matches("meta.html#mio\"").count(), 3, "{from}");
    assert!(from.contains("meta.html\">c</a>"), "{from}");
    let all = serde_json::to_string(&export).unwrap();
    assert!(!all.contains("segreto"), "{all}");
}

/// Il titolo nel frontmatter non è testo della pagina e non parte.
#[test]
fn a_comment_in_the_frontmatter_stays_home() {
    let export = export(
        &[(
            "pagina.md",
            "---\npublish: true\ntitle: \"a %%segreto%%\"\n---\n# Uno\n",
        )],
        true,
    )
    .unwrap();
    let all = serde_json::to_string(&export).unwrap();
    assert!(!all.contains("segreto"), "{all}");
}
