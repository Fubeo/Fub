//! I commenti `%%…%%` sugli stessi casi della shell
//! (`comments/hidden.dom.test.ts`), e su note a caso: con la regola dei
//! commenti accesa la riscrittura dà la stessa nota, e nessuna parola di un
//! commento arriva sul sito.

use crate::publish_private::{export, html, note, vault};
use fub_abi::format::FormatProvider;
use fub_abi::model::{DocId, DocumentModel};
use fub_format_markdown::{hidden, MarkdownProvider};

/// Le parole di una pagina, senza i suoi tag.
fn words(html: &str) -> String {
    let mut text = String::new();
    let mut tag = false;
    for c in html.chars() {
        match c {
            '<' => {
                tag = true;
                // Fra due blocchi non c'è uno spazio.
                text.push('\u{1}');
            }
            '>' if tag => tag = false,
            _ if !tag => text.push(c),
            _ => {}
        }
    }
    let text = text
        .replace("\u{1}\u{1}", " ")
        .replace('\u{1}', "")
        .replace("&lt;", "<")
        .replace("&amp;", "&");
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[test]
fn the_cases_shared_with_the_shell_read_the_same() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/__fixtures__/hidden-comments.json");
    let cases: Vec<(String, String, bool)> =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    for rules in [false, true] {
        for (source, shown, published) in &cases {
            let page = [("n.md", note(source)), ("altra.md", note("x"))];
            let page = page.each_ref().map(|(path, body)| (*path, body.as_str()));
            match export(&page, rules) {
                Ok(export) => {
                    assert!(published, "{source:?} si pubblica");
                    assert_eq!(&words(html(&export, "n.html")), shown, "{source:?}");
                }
                Err(error) => assert!(!published, "{source:?}: {error:?}"),
            }
        }
    }
}

/// Un generatore piccolo e ripetibile.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, below: usize) -> usize {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((z ^ (z >> 31)) % below as u64) as usize
    }
}

/// Una nota a caso. Ogni «segreto» nasce fra due `%%`; il resto è ciò che può
/// spostare i segni: escape, entità, apici inversi, blocchi. Con `wild` ci sono
/// anche i pezzi che fanno di un commento del testo da leggere: un `%`, una
/// barra o un apice inverso spaiati.
fn soup(dice: &mut Dice, wild: bool) -> String {
    #[rustfmt::skip]
    const NOISE: [&str; 45] = [
        "a", "b ", " ", " ", " ", "\n", "\n\n", "\n- ", "\n> ", "\n# ", "\n1. ", "\t", "\\`",
        "\\\\", " % ", "\\%", "&#37;", "&percnt;", " *b* ", " **b** ", " ~~b~~ ", "==", "](altra.md)",
        "[[altra]]", "[[altra|b]]", "[[altra|a %%c%% b]]", "]]", "^[b]", "^[%%c%% b]", " [b] ", "#x", "$",
        "\n> [!note] ", "\n> [!note] a %%c%%\n> ", "\n| a | b |\n| --- | --- |\n| ", " | ", "è",
        "&amp;", "{==", "==}{>>m<<}", "`%%c%%`", "\n\nun ` solo\n\n",
        // Con `wild`.
        "`", "%", "\\",
    ];
    const SECRETS: [&str; 16] = [
        "%%segreto%%",
        "%%segreto **segreto** #segreto%%",
        "%%segreto\nsegreto%%",
        "%%segreto [[altra|segreto]]%%",
        "%%segreto `codice` altro%%",
        "%%segreto \\% segreto%%",
        "%%segreto 100%%%",
        "\\\\%%segreto%%",
        // Con `wild`.
        "[[altra|\\%%segreto%%]]",
        "![[altra|a %%segreto%% b]]",
        "![a %%segreto%% b](i.png)",
        "H~a %%segreto%% b~",
        "\n~%%segreto%%~",
        "~~%%segreto~%%",
        "^a%%segreto%%^",
        "*b %%segreto%%*",
    ];
    let (noise, secrets) = if wild {
        (NOISE.len(), SECRETS.len())
    } else {
        (NOISE.len() - 3, SECRETS.len() - 8)
    };
    let mut out = String::from("inizio ");
    for _ in 0..3 + dice.roll(14) {
        out.push_str(if dice.roll(5) == 0 {
            SECRETS[dice.roll(secrets)]
        } else {
            NOISE[dice.roll(noise)]
        });
    }
    out
}

/// Il codice resta testo, anche con un `%%` dentro.
fn without_code(html: &str) -> String {
    let mut out = String::new();
    let mut rest = html;
    while let Some(at) = rest.find("<code") {
        out.push_str(&rest[..at]);
        let end = rest[at..].find("</code>").expect("un codice si chiude");
        rest = &rest[at + end..];
    }
    out + rest
}

#[test]
fn no_word_of_a_comment_is_ever_published() {
    let mut dice = Dice(20_261_224);
    let mut published = 0;
    for round in 0..4_000 {
        let body = soup(&mut dice, false);
        let page = note(&body);
        let Ok(export) = export(&[("n.md", &page), ("altra.md", &note("x"))], round % 4 != 0)
        else {
            continue;
        };
        published += 1;
        let shown = without_code(html(&export, "n.html"));
        assert!(!shown.contains("segret"), "{body:?}\n{shown}");
    }
    // Un controllo che si ferma sempre non prova niente.
    assert!(published > 800, "solo {published} note pubblicate");
}

/// Una riga scritta tenendo un solo stato, dentro o fuori da un commento, che
/// ogni `%%` rovescia: «segreto» nasce solo dentro, «visibile» solo fuori. È un
/// oracolo che non passa dal nostro codice. I contenitori si aprono e si
/// chiudono a caso, anche a cavallo dei segni.
struct Told<'a> {
    dice: &'a mut Dice,
    out: String,
    inside: bool,
    /// Le chiusure dei contenitori aperti.
    open: Vec<&'static str>,
}

impl Told<'_> {
    fn mark(&mut self) {
        self.out.push_str("%%");
        self.inside = !self.inside;
    }

    fn word(&mut self) {
        self.out
            .push_str(if self.inside { "segreto" } else { "visibile" });
    }

    fn close(&mut self) {
        match self.open.pop() {
            // Un segno può stare anche nel titolo di un link.
            Some("](altra.md)") if self.dice.roll(6) == 0 => {
                self.out.push_str("](altra.md \"t ");
                self.mark();
                self.out.push_str("\")");
            }
            Some(end) => self.out.push_str(end),
            None => {}
        }
    }

    /// `cell`: in una tabella il `|` di un wikilink vuole la sua barra.
    fn line(&mut self, cell: bool) {
        const PAIRS: [(&str, &str); 9] = [
            ("**", "**"),
            ("*", "*"),
            ("~~", "~~"),
            ("==", "=="),
            ("^", "^"),
            ("~", "~"),
            ("^[", "]"),
            ("[", "](altra.md)"),
            ("[[altra|", "]]"),
        ];
        // Metà delle righe apre e chiude i commenti nello stesso contenitore:
        // quelle il sito deve saperle pubblicare.
        let tidy = self.dice.roll(2) == 0;
        self.word();
        for _ in 0..2 + self.dice.roll(9) {
            self.out.push(' ');
            match self.dice.roll(8) {
                0 | 1 if tidy => {
                    self.mark();
                    self.word();
                    self.mark();
                }
                0 | 1 => self.mark(),
                2 | 3 => {
                    let (start, end) = PAIRS[self.dice.roll(PAIRS.len())];
                    // Un contenitore non sta dentro un altro uguale.
                    if self.open.contains(&end) {
                        self.close();
                    } else {
                        let start = if cell {
                            start.replace('|', "\\|")
                        } else {
                            start.into()
                        };
                        self.out.push_str(&start);
                        self.open.push(end);
                        if !tidy && self.dice.roll(3) == 0 {
                            self.mark();
                        }
                    }
                }
                4 | 5 => {
                    if !tidy && self.dice.roll(3) == 0 {
                        self.mark();
                    }
                    self.close();
                }
                6 if self.dice.roll(6) == 0 => {
                    self.out.push_str("{>>nota ");
                    self.mark();
                    self.out.push_str("<<}");
                }
                _ => {}
            }
            // Attaccata al segno o staccata: cambia chi apre un'enfasi.
            if self.dice.roll(2) == 0 && !self.out.ends_with(['*', '~', '=', '^', '[', '|']) {
                self.out.push(' ');
            }
            self.word();
        }
        if self.dice.roll(8) != 0 {
            if self.inside && self.dice.roll(2) == 0 {
                self.mark();
            }
            while !self.open.is_empty() {
                self.close();
            }
            if self.inside {
                self.out.push(' ');
                self.mark();
            }
        }
        self.open.clear();
    }
}

/// Una nota intera, blocco dopo blocco, e lo stesso stato da cima a fondo.
fn told(dice: &mut Dice) -> String {
    let blocks = 1 + dice.roll(3);
    let mut told = Told {
        dice,
        out: String::new(),
        inside: false,
        open: Vec::new(),
    };
    for _ in 0..blocks {
        let start = match told.dice.roll(7) {
            0 => "# ",
            1 => "- ",
            2 => "> ",
            3 => "> [!note] ",
            4 => {
                told.out.push_str("| a | b |\n| --- | --- |\n| ");
                told.line(true);
                " | "
            }
            _ => "",
        };
        told.out.push_str(start);
        told.line(start == " | ");
        told.out.push_str(match start {
            " | " => " |\n\n",
            "> [!note] " => "\n> corpo\n\n",
            _ => "\n\n",
        });
    }
    told.out
}

/// Per ogni nota il sito si ferma, o non mostra una parola scritta fra due `%%`.
#[test]
fn whatever_a_mark_crosses_the_site_stops_or_hides_it() {
    for seed in [1, 24, 1_224] {
        let mut dice = Dice(seed);
        let (mut published, mut hiding) = (0, 0);
        for round in 0..2_500 {
            let body = told(&mut dice);
            let page = note(&body);
            let files = [("n.md", page.as_str()), ("altra.md", &note("x"))];
            let Ok(export) = export(&files, round % 4 != 0) else {
                continue;
            };
            published += 1;
            hiding += usize::from(body.contains("segreto"));
            let shown = html(&export, "n.html");
            assert!(!shown.contains("segret"), "{body:?}\n{shown}");
        }
        assert!(
            published > 600 && hiding > 300,
            "seme {seed}: {published} pubblicate, {hiding} con un commento"
        );
    }
}

/// Lo stesso per le schede di una lavagna, che escono come testo grezzo.
#[test]
fn whatever_a_mark_crosses_a_card_stops_or_hides_it() {
    for seed in [2, 48] {
        let mut dice = Dice(seed);
        let (mut published, mut hiding) = (0, 0);
        for _ in 0..2_500 {
            let mut body = told(&mut dice);
            if dice.roll(6) == 0 {
                body.push_str("[r]: https://e.it/ \"%%segreto\"\n");
            }
            let Some(shown) = hidden::published_text(&body) else {
                continue;
            };
            published += 1;
            hiding += usize::from(body.contains("segreto"));
            assert!(!shown.contains("segret"), "{body:?}\n{shown}");
            assert!(!shown.contains("%%"), "{body:?}\n{shown}");
        }
        assert!(
            published > 600 && hiding > 300,
            "seme {seed}: {published} pubblicate, {hiding} con un commento"
        );
    }
}

#[test]
fn a_mark_that_leaves_with_its_container_stops_the_site() {
    for (open, close) in [
        ("**", "**"),
        ("*", "*"),
        ("~~", "~~"),
        ("==", "=="),
        ("[", "](altra.md)"),
        ("[[altra|", "]]"),
        ("^[", "]"),
    ] {
        let line = format!("%%a {open}b%%{close} %%segreto%% {open}%%c{close} d%%");
        for body in [
            line.clone(),
            format!("# {line}"),
            format!("- {line}"),
            format!("| a |\n| --- |\n| {} |", line.replace('|', "\\|")),
        ] {
            for rules in [false, true] {
                let shown = export(&[("n.md", &note(&body)), ("altra.md", &note("x"))], rules);
                // I commenti si leggono prima delle evidenziazioni, che per loro
                // sono testo: i segni si accoppiano nell'ordine scritto.
                let hidden = open == "==";
                assert!(
                    match &shown {
                        Ok(shown) => hidden && !html(shown, "n.html").contains("segreto"),
                        Err(_) => true,
                    },
                    "{body:?}: {}",
                    html(&shown.unwrap(), "n.html")
                );
            }
        }
    }
    for body in [
        // Un segno in un titolo di link o in un messaggio non arriva alla pagina.
        "%%a [b](altra.md \"c%%\") %%segreto%% [d](altra.md \"%%e\") f%%",
        "a [b](altra.md \"c%%\") segreto [d](altra.md \"%%e\")",
        "%%a {>>b%%<<} %%segreto%% {>>%%c<<} d%%",
        "%%a [b](altra%%.md) %%segreto%% [c](altra%%.md) d%%",
        "%%a $b%%$ %%segreto%% $%%c$ d%%",
        "%%a <b title=\"%%\"> %%segreto%% <i title=\"%%\"> d%%",
    ] {
        for rules in [false, true] {
            let shown = export(&[("n.md", &note(body)), ("altra.md", &note("x"))], rules);
            assert!(
                shown.is_err(),
                "{body:?}: {}",
                html(&shown.unwrap(), "n.html")
            );
        }
    }
}

/// La nota come la vede chi legge, senza le posizioni nel file e coi testi
/// vicini uniti: una riscrittura può spostare le une e unire gli altri.
fn shape(model: &DocumentModel) -> serde_json::Value {
    fn strip(value: &mut serde_json::Value) {
        match value {
            serde_json::Value::Object(fields) => {
                fields.remove("span");
                // L'indirizzo di un titolo si calcola anche dai suoi commenti.
                fields.remove("anchor");
                fields.values_mut().for_each(strip);
            }
            serde_json::Value::Array(items) => {
                items.iter_mut().for_each(strip);
                let mut out: Vec<serde_json::Value> = Vec::new();
                for item in items.drain(..) {
                    let text = |item: &serde_json::Value| {
                        (item["kind"] == "text").then(|| item["value"].as_str().unwrap().to_owned())
                    };
                    match (out.last().and_then(text), text(&item)) {
                        (_, Some(after)) if after.is_empty() => {}
                        (Some(before), Some(after)) => {
                            *out.last_mut().unwrap() =
                                serde_json::json!({ "kind": "text", "value": before + &after });
                        }
                        _ => out.push(item),
                    }
                }
                *items = out;
            }
            _ => {}
        }
    }
    let mut body = serde_json::to_value(hidden::without_comments(&model.body)).unwrap();
    strip(&mut body);
    body
}

fn read(notes: &[String]) -> Vec<DocumentModel> {
    let files: Vec<_> = notes
        .iter()
        .enumerate()
        .map(|(at, body)| (format!("n{at}.md"), body))
        .collect();
    let files: Vec<_> = files
        .iter()
        .map(|(path, body)| (path.as_str(), body.as_str()))
        .collect();
    let mut vault = vault(&files, true);
    vault.with_host("fub.publish", |host| {
        files
            .iter()
            .map(|(path, _)| host.read_model(&DocId::new(*path)).unwrap())
            .collect()
    })
}

/// Per ogni nota: la riscrittura, se si riscrive, e se rileggerla dà la stessa.
fn rewritten(notes: &[String]) -> Vec<(String, bool)> {
    let provider = MarkdownProvider::new();
    let models = read(notes);
    let texts: Vec<_> = models
        .iter()
        .map(|model| provider.serialize(model).unwrap_or_default())
        .collect();
    let after = read(&texts);
    texts
        .into_iter()
        .zip(models.iter().zip(&after))
        .map(|(text, (before, after))| {
            let same = shape(before) == shape(after);
            (text, same)
        })
        .collect()
}

/// Ciò che una riscrittura cambia per cause che non sono i commenti: la barra
/// davanti a un'entità o nel titolo di un riquadro, un tag dopo una tabulazione.
/// Le enfasi e le parentesi del generatore sono chiuse per la stessa ragione.
fn changes_anyway(note: &str) -> bool {
    note.contains("\\&")
        || note.contains('\t')
        || note
            .lines()
            .any(|line| line.contains("[!note]") && line.contains("\\\\"))
}

/// Leggere, riscrivere e rileggere dà la stessa nota, commenti compresi.
#[test]
fn a_rewritten_note_keeps_its_comments() {
    let mut dice = Dice(7);
    let notes: Vec<_> = (0..3_000).map(|_| soup(&mut dice, true)).collect();
    // Ciò che si perde anche senza un solo `%` non riguarda i commenti.
    let plain: Vec<_> = notes
        .iter()
        .map(|note| {
            ["\\%", "&#37;", "&percnt;", "%"]
                .iter()
                .fold(note.clone(), |note, sign| note.replace(sign, "z"))
        })
        .collect();
    let mut checked = 0;
    let mut wrong = Vec::new();
    let words = |text: &str| text.matches("segreto").count();
    for ((note, (text, same)), (plain, plain_same)) in
        notes.iter().zip(rewritten(&notes)).zip(rewritten(&plain))
    {
        if !plain_same || words(&plain) != words(note) || changes_anyway(note) {
            continue;
        }
        checked += 1;
        // I commenti spariscono dalla vista, non dal file.
        if !same || words(note) != words(&text) {
            let [before, after] =
                [note, &text].map(|text| shape(&read(std::slice::from_ref(text))[0]).to_string());
            let at = before
                .bytes()
                .zip(after.bytes())
                .take_while(|(a, b)| a == b)
                .count();
            let near = |text: &str| {
                let from = at.saturating_sub(60);
                String::from_utf8_lossy(&text.as_bytes()[from..text.len().min(at + 200)])
                    .into_owned()
            };
            let (before, after) = (near(&before), near(&after));
            wrong.push(format!("{note:?}\n  {text:?}\n  {before}\n  {after}"));
        }
    }
    assert!(checked > 1_000, "solo {checked} note confrontate");
    wrong.sort_by_key(String::len);
    assert!(
        wrong.is_empty(),
        "{} su {checked}:\n{}",
        wrong.len(),
        wrong[..wrong.len().min(12)].join("\n")
    );
}
