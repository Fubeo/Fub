//! Gli export JSON di Roam e Logseq: ogni pagina una nota, coi suoi blocchi,
//! i suoi compiti, le sue date e i riferimenti che portano ancora al posto
//! giusto. Le forme sono quelle scritte dai due programmi.

use fub_abi::traits::VaultRead;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource};
use fub_importers::json_import::JsonImport;
use fub_sdk::testing::MemoryHost;
use serde_json::{json, Value};

/// Le note scritte (nome, testo senza proprietà) e il rapporto.
struct Imported {
    notes: Vec<(String, String, String)>,
    report: ImportReport,
}

impl Imported {
    fn body(&self, name: &str) -> &str {
        &self.find(name).2
    }

    fn front(&self, name: &str) -> &str {
        &self.find(name).1
    }

    fn find(&self, name: &str) -> &(String, String, String) {
        self.notes
            .iter()
            .find(|(doc, ..)| doc.ends_with(&format!("{name}.md")))
            .unwrap_or_else(|| {
                let names: Vec<_> = self.notes.iter().map(|(doc, ..)| doc).collect();
                panic!("{name}: {names:?}")
            })
    }

    fn keys(&self) -> Vec<&str> {
        self.report
            .log
            .iter()
            .filter_map(|note| note.text.as_ref())
            .map(|text| text.key.as_str())
            .filter(|key| key.starts_with("transfer.outline."))
            .collect()
    }
}

fn import(value: &Value) -> Imported {
    let mut host = MemoryHost::new();
    let source = ImportSource::text_source("export.json", value.to_string());
    let report = JsonImport
        .import(&source, &ImportRequest::apply(), &mut host)
        .unwrap();
    let notes = report
        .documents
        .iter()
        .map(|document| {
            let text = host.read_document(&document.doc).unwrap();
            let (front, body) = text[4..].split_once("\n---\n").unwrap();
            (
                document.doc.to_string(),
                front.to_string(),
                body.trim_start_matches('\n').to_string(),
            )
        })
        .collect();
    Imported { notes, report }
}

fn roam_page(blocks: Value) -> String {
    let out = import(&json!([{"title": "Pagina", "children": blocks}]));
    out.body("Pagina").to_string()
}

/// Una pagina di Logseq, coi blocchi (testo, proprietà).
fn logseq(title: &str, blocks: Value) -> Value {
    json!({"version": 1, "blocks": [{
        "id": "11111111-0000-4000-8000-000000000000",
        "page-name": title, "properties": {}, "children": blocks,
    }]})
}

fn logseq_block(content: &str) -> String {
    let value = logseq(
        "Pagina",
        json!([{"id": "a", "format": "markdown", "properties": {}, "content": content, "children": []}]),
    );
    import(&value).body("Pagina").trim_end().to_string()
}

#[test]
fn un_riferimento_di_roam_porta_al_suo_blocco() {
    let out = import(&json!([
        {"title": "Progetti", "uid": "pg1", "create-time": 1_704_196_800_000_i64,
         "edit-time": 1_704_283_200_123_i64, "children": [
            {"string": "Chiamare **Luca** per il preventivo", "uid": "aB3_x-9Qz", "children": [
                {"string": "figlio", "uid": "nessuno11"}]},
            {"string": "Qui: ((aB3_x-9Qz))", "uid": "zzzzzzzzz"}]},
        {"title": "Diario", "uid": "pg2", "children": [
            {"string": "Vedi ((aB3_x-9Qz)), [questo](((aB3_x-9Qz))) e ((mancante1))", "uid": "d1"},
            {"string": "{{[[embed]]: ((aB3_x-9Qz))}}", "uid": "d2"}]},
    ]));
    assert_eq!(
        out.body("Progetti").trim_end(),
        "- Chiamare **Luca** per il preventivo ^aB3_x-9Qz\n  - figlio\n\
         - Qui: [[#^aB3_x-9Qz|Chiamare Luca per il preventivo]]"
    );
    assert_eq!(
        out.body("Diario").trim_end(),
        "- Vedi [[Progetti#^aB3_x-9Qz|Chiamare Luca per il preventivo]], \
         [[Progetti#^aB3_x-9Qz|questo]] e ((mancante1))\n\
         - ![[Progetti#^aB3_x-9Qz]]"
    );
    assert_eq!(out.keys(), ["transfer.outline.refs"]);
    let front = out.front("Progetti");
    assert!(front.contains("created: 2024-01-02T12:00:00Z"), "{front}");
    assert!(front.contains("updated: 2024-01-03T12:00:00Z"), "{front}");
}

#[test]
fn i_segni_di_roam_diventano_quelli_del_vault() {
    let text = roam_page(json!([
        {"string": "{{[[TODO]]}} comprare __pane__ e ^^latte^^"},
        {"string": "{{[[DONE]]}} fatto", "heading": 2},
        {"string": "Capitolo", "heading": 1},
        {"string": "#[[due parole]] e #uno e [detto così]([[Altra pagina]])"},
        {"string": "{{[[youtube]]: https://youtu.be/a__b__c}}"},
        {"string": "`__codice__ ((x))` $$a__b__c$$ https://e.it/__a__"},
        {"string": "# non è un titolo"},
        {"string": "- non è un elenco"},
        {"string": "---"},
        {"string": "snake__case"},
    ]));
    assert_eq!(
        text.trim_end(),
        "- [ ] comprare *pane* e ==latte==\n\
         - [x] fatto\n\
         - # Capitolo\n\
         - [[due parole]] e #uno e [[Altra pagina|detto così]]\n\
         - https://youtu.be/a__b__c\n\
         - `__codice__ ((x))` $$a__b__c$$ https://e.it/__a__\n\
         - \\# non è un titolo\n\
         - \\- non è un elenco\n\
         - ***\n\
         - snake__case"
    );
}

#[test]
fn un_blocco_di_piu_righe_resta_una_voce_sola() {
    let text = roam_page(json!([
        {"string": "prima\nseconda", "children": [
            {"string": "```python\nif x:\n    y = '__a__'\n\nfine```", "children": [{"string": "dopo"}]}]},
        {"string": "", "children": [{"string": "orfano", "children": [{"string": "nipote"}]}]},
        {"string": "numeri", "children-view-type": "numbered", "children": [
            {"string": "a"}, {"string": "b", "children": [{"string": "c"}]}]},
    ]));
    assert_eq!(
        text.trim_end(),
        "- prima  \n  seconda\n\
         \x20 - ```python\n\
         \x20   if x:\n\
         \x20       y = '__a__'\n\
         \n\
         \x20   fine\n\
         \x20   ```\n\
         \x20   - dopo\n\
         - orfano\n\
         \x20 - nipote\n\
         - numeri\n\
         \x20 1. a\n\
         \x20 2. b\n\
         \x20    - c"
    );
}

#[test]
fn un_titolo_con_segni_da_link_si_raggiunge() {
    let out = import(&json!([
        {"title": "C# tips", "children": [{"string": "x"}]},
        {"title": "area/lavoro", "children": [{"string": "x"}]},
        {"title": "Indice", "children": [{"string": "[[C# tips]], [[area/lavoro]] e [[a [[b]] c]]"}]},
    ]));
    assert_eq!(
        out.body("Indice").trim_end(),
        "- [[C tips|C# tips]], [[area-lavoro|area/lavoro]] e [[a b c]]"
    );
    let front = out.front("C# tips");
    assert!(front.contains("aliases:\n  - C tips"), "{front}");
    let front = out.front("area-lavoro");
    assert!(front.contains("aliases:\n  - area/lavoro"), "{front}");
}

#[test]
fn una_funzione_senza_equivalente_resta_scritta_e_il_rapporto_la_nomina() {
    let out = import(&json!([{"title": "Pagina", "children": [
        {"string": "{{[[query]]: {and: [[a]] [[b]]}}}"}]}]));
    assert_eq!(
        out.body("Pagina").trim_end(),
        "- `{{[[query]]: {and: [[a]] [[b]]}}}`"
    );
    assert_eq!(out.keys(), ["transfer.outline.macros"]);
}

#[test]
fn i_compiti_di_logseq_tengono_stato_e_date() {
    for (content, expected) in [
        ("TODO comprare", "- [ ] comprare"),
        ("DONE [#A] fatto", "- [x] [\\#A] fatto"),
        ("CANCELED basta", "- ~~basta~~"),
        ("TODOS non è un compito", "- TODOS non è un compito"),
        (
            "LATER pagare\nSCHEDULED: <2024-01-02 Tue>\nDEADLINE: <2024-01-05 Fri .+2w>",
            "- [ ] pagare 🔁 every 2 weeks when done ⏳ 2024-01-02 📅 2024-01-05",
        ),
        (
            "DOING scrivere\n:LOGBOOK:\nCLOCK: [2024-01-02 Tue 10:00:00]\n:END:",
            "- [ ] scrivere",
        ),
        ("collapsed:: true\ntesto", "- testo"),
        (
            "#+BEGIN_QUOTE\nparole\naltre\n#+END_QUOTE",
            "- > parole\n  > altre",
        ),
        // Il codice resta com'è, anche dove somiglia alla sintassi di Logseq.
        (
            "ecco\n#+BEGIN_SRC bash\n[[ -f x ]] && echo ^^a^^\n---\nSCHEDULED: <2024-01-02 Tue>\n#+END_SRC\ndopo",
            "- ecco\n  ```bash\n  [[ -f x ]] && echo ^^a^^\n  ---\n  SCHEDULED: <2024-01-02 Tue>\n  ```\n  dopo",
        ),
        (
            "#+BEGIN_EXAMPLE\n```\ndentro\n```\n#+END_EXAMPLE",
            "- ````\n  ```\n  dentro\n  ```\n  ````",
        ),
        ("#+BEGIN_SRC\nmai chiuso", "- #+BEGIN_SRC  \n  mai chiuso"),
        (
            "#+BEGIN_WARNING\nattento\n#+END_WARNING",
            "- > [!warning]\n  > attento",
        ),
        (
            "![foto](../assets/a_b_1.png){:height 200, :width 300}",
            "- ![foto|300](../assets/a_b_1.png)",
        ),
        (
            "__grassetto__ e ^^evidente^^",
            "- __grassetto__ e ==evidente==",
        ),
        ("## Titolo\nsotto", "- ## Titolo\n  sotto"),
    ] {
        assert_eq!(logseq_block(content), expected, "{content}");
    }
}

#[test]
fn le_pagine_di_logseq_sono_note_diverse_con_le_loro_proprieta() {
    let id = "6597c1f0-5b0c-4d3a-9b1e-0123456789ab";
    let properties =
        json!({"tags": ["lavoro", "due parole"], "alias": ["Capo"], "stato": "aperto"});
    let out = import(&json!({"version": 1, "blocks": [
        {"id": "p1", "page-name": "Uno", "properties": properties, "children": [
            {"id": "b0", "properties": properties, "format": "markdown", "content": "", "children": []},
            {"id": id, "properties": {"id": id, "autore": "Ada"}, "format": "markdown",
             "content": "Il blocco citato", "children": []}]},
        {"id": "p2", "page-name": "Due", "properties": {}, "children": [
            {"id": "b2", "properties": {}, "format": "markdown",
             "content": format!("(({id})) {{{{embed (({id}))}}}} {{{{embed [[Uno]]}}}}"), "children": []}]},
    ]}));
    assert_eq!(
        out.body("Uno").trim_end(),
        format!("- Il blocco citato  \n  autore:: Ada ^{id}")
    );
    assert_eq!(
        out.body("Due").trim_end(),
        format!("- [[Uno#^{id}|Il blocco citato]] ![[Uno#^{id}]] ![[Uno]]")
    );
    let front = out.front("Uno");
    for line in [
        "aliases:\n  - Capo",
        "stato: aperto",
        "lavoro",
        "due-parole",
    ] {
        assert!(front.contains(line), "{line}: {front}");
    }
}

#[test]
fn un_file_costruito_apposta_non_ferma_l_importazione() {
    let mut deep = json!({"string": "fondo"});
    for _ in 0..60 {
        deep = json!({"string": "x", "children": [deep]});
    }
    assert!(roam_page(json!([deep])).contains("fondo"));
    let start = std::time::Instant::now();
    for hostile in [
        "[[", "{{", "((", "^^a ", "__a ", "[a", "`", "{{[[", "```\n", "$$a", "[a](",
    ] {
        roam_page(json!([{ "string": hostile.repeat(100_000) }]));
        logseq_block(&hostile.repeat(100_000));
    }
    assert!(start.elapsed().as_secs() < 60, "{:?}", start.elapsed());
}

/// Ciò che il vault legge nella nota, non solo il testo scritto.
#[test]
fn il_vault_legge_ancore_compiti_e_codice() {
    use fub_abi::format::{DocumentSource, FormatProvider, ParseContext};
    let text = roam_page(json!([
        {"string": "```js\nuno()```", "uid": "codice001"},
        {"string": "{{[[TODO]]}} riga\naltra", "uid": "compito01"},
        {"string": "((codice001)) ((compito01))", "children": [{"string": "{{[[DONE]]}} b"}]},
    ]));
    let model = fub_format_markdown::MarkdownProvider
        .parse(
            &DocumentSource::Text(text.clone()),
            &ParseContext::obsidian("Pagina.md"),
        )
        .unwrap();
    let anchors: Vec<_> = model.anchors.iter().map(|a| a.id.as_str()).collect();
    assert_eq!(anchors, ["codice001", "compito01"], "{text}");
    let model = serde_json::to_value(&model).unwrap();
    let items = model["body"][0]["items"].as_array().unwrap();
    assert_eq!(items.len(), 3, "{text}");
    assert_eq!(items[0]["blocks"][0]["code"], "uno()\n");
    assert_eq!(items[0]["blocks"][0]["anchor"], "codice001");
    assert!(items[1]["task"].is_object(), "{text}");
    let child = &items[2]["blocks"][1]["items"][0];
    assert_eq!(child["task"]["symbol"], "x", "{text}");
}
