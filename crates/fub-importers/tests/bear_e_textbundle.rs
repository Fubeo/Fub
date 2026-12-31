//! Le note in un TextBundle e nella copia di sicurezza di Bear: ogni nota entra
//! col suo nome, le sue date e i suoi allegati, e ciò che Bear scrive a modo suo
//! si legge anche in Fub.

use fub_abi::traits::VaultRead;
use fub_abi::transfer::{
    ConflictPolicy, ImportOutcome, ImportProvider, ImportReport, ImportRequest, ImportSource,
};
use fub_abi::{DocId, PluginError};
use fub_sdk::testing::MemoryHost;

const V2: &str = r#"{"version":2}"#;

fn bear(id: &str, more: &str) -> String {
    format!(
        r#"{{"version":2,"net.shinyfrog.bear":{{"uniqueIdentifier":"{id}","creationDate":"2023-05-01T10:00:00Z","modificationDate":"2024-01-02T03:04:05Z"{more}}}}}"#
    )
}

fn run(
    host: &mut MemoryHost,
    name: &str,
    files: &[(&str, &str)],
    request: &ImportRequest,
) -> Result<ImportReport, PluginError> {
    let files: Vec<(String, Vec<u8>)> = files
        .iter()
        .map(|(name, text)| (name.to_string(), text.as_bytes().to_vec()))
        .collect();
    let source = ImportSource::from_bytes(name, crate::notion_export::stored_zip(&files));
    let mut importer: Box<dyn ImportProvider> = if name.ends_with(".textpack") {
        fub_importers::TextpackImport::boxed()
    } else {
        fub_importers::ArchiveImport::boxed()
    };
    importer.import(&source, request, host)
}

fn apply(name: &str, files: &[(&str, &str)]) -> (MemoryHost, ImportReport) {
    let mut host = MemoryHost::new();
    let report = run(&mut host, name, files, &ImportRequest::apply()).unwrap();
    (host, report)
}

fn docs(report: &ImportReport) -> Vec<&str> {
    let mut docs: Vec<&str> = report.documents.iter().map(|d| d.doc.as_str()).collect();
    docs.sort_unstable();
    docs
}

fn read(host: &MemoryHost, doc: &str) -> String {
    host.read_document(&DocId::new(doc))
        .unwrap_or_else(|e| panic!("{doc}: {e}"))
}

/// Il testo di una nota di Bear senza le proprietà.
fn body(text: &str) -> String {
    let info = bear("A", "");
    let (host, _) = apply(
        "N.textpack",
        &[
            ("N.textbundle/info.json", &info),
            ("N.textbundle/text.md", text),
        ],
    );
    let note = read(&host, "N.md");
    note.split_once("\n---\n\n").expect("frontmatter").1.into()
}

fn said(report: &ImportReport, words: &str) -> usize {
    let holds = |line: &&_| format!("{line:?}").contains(words);
    report.log.iter().filter(holds).count()
}

#[test]
fn la_copia_di_bear_da_una_nota_per_nota() {
    let idee = bear("A-1", r#","pinned":1,"archived":0"#);
    let altra = bear("B-2", r#","trashed":1"#);
    let files = [
        ("Bear/Idee.textbundle/info.json", idee.as_str()),
        (
            "Bear/Idee.textbundle/text.markdown",
            "# Idee\n![](assets/foto%20uno.png)\n[altra](bear://x-callback-url/open-note?id=B-2&header=Due%20cose)\n",
        ),
        ("Bear/Idee.textbundle/assets/foto uno.png", "png"),
        ("Bear/Altra.textbundle/info.json", altra.as_str()),
        ("Bear/Altra.textbundle/text.markdown", "# Altra: la seconda\n"),
        ("Bear/tags.json", "{}"),
    ];
    for name in ["Copia.bear2bk", "Copia.zip"] {
        let (host, report) = apply(name, &files);
        assert_eq!(
            docs(&report),
            [
                "Bear/Altra.md",
                "Bear/Idee.md",
                "Bear/assets/Idee/foto uno.png"
            ]
        );
        let idee = read(&host, "Bear/Idee.md");
        assert!(idee.contains("(<assets/Idee/foto uno.png>)"), "{idee}");
        assert!(idee.contains("Altra.md#Due cose"), "{idee}");
        for line in [
            "title: Idee\n",
            "source_id: A-1\n",
            "created: \"2023-05-01T10:00:00Z\"\n",
            "updated: \"2024-01-02T03:04:05Z\"\n",
            "pinned: true\n",
        ] {
            assert!(idee.contains(line), "{line}: {idee}");
        }
        assert!(!idee.contains("archived: true"), "{idee}");
        let altra = read(&host, "Bear/Altra.md");
        assert!(altra.contains("trashed: true\n"), "{altra}");
        // Il titolo vero resta, anche come alias: i collegamenti lo trovano.
        assert!(altra.contains("title: \"Altra: la seconda\"\n"), "{altra}");
        assert!(
            altra.contains("aliases:\n  - \"Altra: la seconda\"\n"),
            "{altra}"
        );
        assert_eq!(said(&report, "left_out"), 1, "{:?}", report.log);
    }
}

#[test]
fn due_note_con_lo_stesso_nome_restano_due() {
    let files = [
        ("A.textbundle/info.json", V2),
        ("A.textbundle/text.md", "prima ![](assets/x.png)\n"),
        ("A.textbundle/assets/x.png", "1"),
        ("A .textbundle/info.json", V2),
        ("A .textbundle/text.md", "seconda\n"),
        ("Z/A.textbundle/info.json", V2),
        ("Z/A.textbundle/text.md", "terza\n"),
    ];
    let (host, report) = apply("Piu.textpack", &files);
    assert_eq!(report.documents.len(), 4, "{:?}", docs(&report));
    let all: String = docs(&report)
        .iter()
        .filter(|doc| doc.ends_with(".md"))
        .map(|doc| read(&host, doc))
        .collect();
    for word in ["prima", "seconda", "terza"] {
        assert!(all.contains(word), "{word}: {all}");
    }
}

#[test]
fn una_nota_che_c_e_gia_non_si_tocca() {
    let files = [
        ("A.textbundle/info.json", V2),
        ("A.textbundle/text.md", "nuova\n"),
        ("B.textbundle/info.json", V2),
        ("B.textbundle/text.md", "altra\n"),
    ];
    let mut host = MemoryHost::new().with_document("A.md", "mia\n");
    let mut request = ImportRequest::apply();
    request.on_conflict = ConflictPolicy::Rename;
    let report = run(&mut host, "Piu.textpack", &files, &request).unwrap();
    assert_eq!(read(&host, "A.md"), "mia\n");
    let renamed = docs(&report);
    assert_eq!(renamed.len(), 2);
    assert!(!renamed.contains(&"A.md"), "{renamed:?}");
}

#[test]
fn il_testo_puo_avere_altri_nomi() {
    for (file, text) in [
        ("text.markdown", "ciao\n"),
        ("text.txt", "ciao\n"),
        ("text.html", "<p>ciao</p>"),
    ] {
        let path = format!("N.textbundle/{file}");
        let (host, _) = apply(
            "N.textpack",
            &[("N.textbundle/info.json", V2), (path.as_str(), text)],
        );
        assert!(
            read(&host, "N.md").trim_end().ends_with("---\n\nciao"),
            "{file}"
        );
    }
}

#[test]
fn un_guasto_ferma_solo_la_sua_nota() {
    let files = [
        ("A.textbundle/info.json", "{"),
        ("A.textbundle/text.md", "a\n"),
        ("B.textbundle/info.json", V2),
        ("B.textbundle/text.md", "b\n"),
    ];
    let (host, report) = apply("Piu.textpack", &files);
    assert!(read(&host, "B.md").ends_with("b\n"));
    let failed =
        |d: &&fub_abi::transfer::ImportedDocument| matches!(d.outcome, ImportOutcome::Failed(_));
    assert_eq!(report.documents.iter().filter(failed).count(), 1);
    // Da solo, il file si rifiuta intero.
    let mut host = MemoryHost::new();
    assert!(run(
        &mut host,
        "A.textpack",
        &files[..2],
        &ImportRequest::apply()
    )
    .is_err());
}

#[test]
fn una_cartella_con_info_json_qualsiasi_entra_come_prima() {
    let (host, report) = apply(
        "Sito.zip",
        &[
            ("p/info.json", r#"{"name":"mio"}"#),
            ("p/text.md", "testo\n"),
            ("p/altro.md", "altro\n"),
        ],
    );
    assert!(docs(&report).contains(&"p/text.md"), "{:?}", docs(&report));
    assert!(read(&host, "p/altro.md").contains("altro"));
}

#[test]
fn le_note_accanto_a_un_textbundle_entrano_anche_loro() {
    let (host, report) = apply(
        "Misto.zip",
        &[
            ("A.textbundle/info.json", V2),
            ("A.textbundle/text.md", "a\n"),
            ("A.md", "sciolta\n"),
        ],
    );
    assert_eq!(report.documents.len(), 2, "{:?}", docs(&report));
    let all: String = docs(&report).iter().map(|doc| read(&host, doc)).collect();
    assert!(all.contains("sciolta") && all.contains("\na\n"), "{all}");
}

#[test]
fn le_proprieta_del_testo_restano_una_volta_sola() {
    let text = "---\ntitle: Mio\ntags:\n  - uno\n---\nciao\n";
    let (host, _) = apply(
        "N.textpack",
        &[
            ("N.textbundle/info.json", V2),
            ("N.textbundle/text.md", text),
        ],
    );
    let note = read(&host, "N.md");
    assert!(
        note.starts_with("---\ntitle: Mio\ntags:\n  - uno\nsource_file:"),
        "{note}"
    );
    assert_eq!(note.matches("title:").count(), 1, "{note}");
    assert!(note.ends_with("\n---\nciao\n"), "{note}");
    // Due righe di trattini non sono proprietà.
    assert_eq!(body("---\nciao\n---\nfine\n"), "---\nciao\n---\nfine\n");
}

#[test]
fn i_segni_di_bear_diventano_quelli_di_fub() {
    for (from, to) in [
        (
            "un ~sotto~, e ~due parole~\n",
            "un <u>sotto</u>, e <u>due parole</u>\n",
        ),
        ("~~via~~ circa ~5 e ~6\n", "~~via~~ circa ~5 e ~6\n"),
        ("~/casa e ~/altro\n", "~/casa e ~/altro\n"),
        ("#due parole# fine\n", "#due-parole fine\n"),
        ("#uno #due e C # o #tre\n", "#uno #due e C # o #tre\n"),
        ("## Titolo ##\n", "## Titolo ##\n"),
        ("![a](x.png)<!-- {\"width\":300} -->\n", "![a|300](x.png)\n"),
        ("[a](x.pdf)<!-- {\"embed\":\"true\"} -->\n", "![a](x.pdf)\n"),
        ("![a](x.png)<!-- mio -->\n", "![a](x.png)<!-- mio -->\n"),
        ("però ~è così~ perché\n", "però <u>è così</u> perché\n"),
    ] {
        assert_eq!(body(from), to, "{from}");
    }
}

#[test]
fn il_codice_e_gli_indirizzi_restano_come_sono() {
    for text in [
        "`~a~` e ``#due parole# ` ~b~``\n",
        "```\n~a~ #due parole#\n![](assets/x.png)\n```\n",
        "[a](https://x.it/~io~/#due) <https://x.it/ ~b~>\n",
        "\\~a~ [[~b~]]\n",
    ] {
        assert_eq!(body(text), text);
    }
}

#[test]
fn i_collegamenti_a_un_capitolo_trovano_la_nota() {
    let (a, b) = (bear("A", ""), bear("B", ""));
    let (host, _) = apply(
        "Copia.bear2bk",
        &[
            ("A.textbundle/info.json", a.as_str()),
            (
                "A.textbundle/text.md",
                "# A\n[[B/Capo]] [[B|qui]] [[B]] [[Fuori/Capo]] [x](bear://x-callback-url/open-note?id=ZZ)\n",
            ),
            ("B.textbundle/info.json", b.as_str()),
            ("B.textbundle/text.md", "# B\n## Capo\n"),
        ],
    );
    let note = read(&host, "A.md");
    assert!(
        note.contains("[[B#Capo|B/Capo]] [[B|qui]] [[B]] [[Fuori/Capo]] [x](bear://"),
        "{note}"
    );
}

#[test]
fn un_allegato_che_non_puo_entrare_si_dice_e_la_nota_resta() {
    let long = format!("assets/{}.png", "à".repeat(180));
    let text = format!("![](assets/buono.png) ![]({long})\n");
    let long = format!("N.textbundle/{long}");
    let (host, report) = apply(
        "N.textpack",
        &[
            ("N.textbundle/info.json", V2),
            ("N.textbundle/text.md", text.as_str()),
            ("N.textbundle/assets/buono.png", "1"),
            // Troppo lungo per un file: entra con un nome più corto.
            (long.as_str(), "2"),
            ("N.textbundle/assets/con\u{1}trollo", "3"),
            ("N.textbundle/../fuori.png", "4"),
            ("leggimi.md", "5"),
        ],
    );
    assert_eq!(report.documents.len(), 3, "{:?}", docs(&report));
    assert_eq!(said(&report, "left_out"), 3, "{:?}", report.log);
    let note = read(&host, "N.md");
    let short = docs(&report)[0]
        .to_string()
        .max(docs(&report)[2].to_string());
    assert!(
        short.len() < long.len() && note.contains(&short),
        "{short}: {note}"
    );
}

#[test]
fn l_anteprima_dice_le_stesse_note_e_non_scrive() {
    let a = bear("A", "");
    let files = [
        ("A.textbundle/info.json", a.as_str()),
        ("A.textbundle/text.md", "# A\n![](assets/x.png)\n"),
        ("A.textbundle/assets/x.png", "1"),
        ("B.textbundle/info.json", a.as_str()),
        ("B.textbundle/text.md", "# B\n"),
    ];
    let mut host = MemoryHost::new();
    let seen = run(&mut host, "C.bear2bk", &files, &ImportRequest::preview()).unwrap();
    assert!(host.list_documents(None).unwrap().items.is_empty());
    let (_, done) = apply("C.bear2bk", &files);
    assert_eq!(docs(&seen), docs(&done));
}

/// Un testo costruito male non deve costare più che in proporzione.
#[test]
fn un_testo_ostile_non_rallenta() {
    for piece in [
        "~a ",
        "#a ",
        "[[a",
        "](",
        "[",
        "<a",
        "`a``",
        "![](a)<!-- ",
        "[a](b)<!--{\"embed\":true}-->",
    ] {
        let text = piece.repeat(400_000 / piece.len());
        let start = std::time::Instant::now();
        body(&text);
        println!("{piece:?} {:?}", start.elapsed());
        assert!(
            start.elapsed().as_secs() < 20,
            "{piece}: {:?}",
            start.elapsed()
        );
    }
}
