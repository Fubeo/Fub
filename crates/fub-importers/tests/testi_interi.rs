//! Il testo che entra è tutto quello che il file di partenza dice: un XML con
//! le entità, un OPML con le sue note, una nota di Tomboy, un TextBundle con
//! gli allegati rinominati, uno ZIP coi nomi di Windows.

use fub_abi::traits::{VaultRead, VaultWrite};
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource, NoteLevel};
use fub_importers::common::{yaml_key, yaml_scalar};
use fub_importers::textpack::TextpackImport;
use fub_importers::{ArchiveImport, CsvImport, GenericXmlImport, TomboyImport};
use fub_sdk::testing::MemoryHost;

fn run(
    importer: &mut dyn ImportProvider,
    host: &mut MemoryHost,
    name: &str,
    bytes: &[u8],
) -> ImportReport {
    let source = ImportSource::from_bytes(name, bytes);
    importer
        .import(&source, &ImportRequest::apply(), host)
        .unwrap()
}

/// L'unica nota scritta da un import, col suo rapporto.
fn note(importer: &mut dyn ImportProvider, name: &str, bytes: &[u8]) -> (String, ImportReport) {
    let mut host = MemoryHost::new();
    let report = run(importer, &mut host, name, bytes);
    let text = host.read_document(&report.documents[0].doc).unwrap();
    (text, report)
}

fn crc(bytes: &[u8]) -> u32 {
    let mut crc = flate2::Crc::new();
    crc.update(bytes);
    crc.sum()
}

/// Uno ZIP senza compressione: nome in byte, campo esteso e contenuto.
fn zip(entries: &[(&[u8], &[u8], &[u8])], comment: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut directory = Vec::new();
    for (name, extra, body) in entries {
        let offset = out.len() as u32;
        let mut fields = vec![0; 8]; // flag, metodo, ora, data
        for value in [crc(body), body.len() as u32, body.len() as u32] {
            fields.extend_from_slice(&value.to_le_bytes());
        }
        fields.extend_from_slice(&(name.len() as u16).to_le_bytes());
        out.extend_from_slice(b"PK\x03\x04\x14\0");
        out.extend_from_slice(&fields);
        out.extend_from_slice(&[0; 2]);
        out.extend_from_slice(name);
        out.extend_from_slice(body);
        directory.extend_from_slice(b"PK\x01\x02\x14\0\x14\0");
        directory.extend_from_slice(&fields);
        directory.extend_from_slice(&(extra.len() as u16).to_le_bytes());
        directory.extend_from_slice(&[0; 10]); // commento, disco, attributi
        directory.extend_from_slice(&offset.to_le_bytes());
        directory.extend_from_slice(name);
        directory.extend_from_slice(extra);
    }
    let start = out.len() as u32;
    out.extend_from_slice(&directory);
    out.extend_from_slice(b"PK\x05\x06\0\0\0\0");
    for _ in 0..2 {
        out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    }
    out.extend_from_slice(&(directory.len() as u32).to_le_bytes());
    out.extend_from_slice(&start.to_le_bytes());
    out.extend_from_slice(&(comment.len() as u16).to_le_bytes());
    out.extend_from_slice(comment);
    out
}

#[test]
fn un_testo_con_le_entita_resta_una_riga() {
    let xml = "<catalogo><ditta>Rossi &amp; Bianchi &lt;srl&gt; <![CDATA[& figli]]></ditta>\
               <v>prima<i>dentro</i>dopo</v></catalogo>";
    let (text, _) = note(&mut GenericXmlImport, "ditte.xml", xml.as_bytes());
    assert!(
        text.contains("- `catalogo/ditta`: Rossi & Bianchi <srl> & figli\n"),
        "{text}"
    );
    assert_eq!(text.matches("catalogo/ditta").count(), 1, "{text}");
    for line in [
        "`catalogo/v`: prima\n",
        "`catalogo/v/i`: dentro\n",
        "`catalogo/v`: dopo",
    ] {
        assert!(text.contains(line), "{line} in {text}");
    }
}

#[test]
fn un_xml_che_contiene_un_outline_non_e_un_opml() {
    let xml =
        "<libro><titolo>Atlante</titolo><outline text=\"Indice\"/><nota>Da tenere</nota></libro>";
    let (text, _) = note(&mut GenericXmlImport, "libro.xml", xml.as_bytes());
    assert!(text.contains("- `libro/titolo`: Atlante"), "{text}");
    assert!(text.contains("- `libro/nota`: Da tenere"), "{text}");
    assert!(text.contains("- `libro/outline@text`: Indice"), "{text}");
}

#[test]
fn un_opml_porta_note_attributi_e_intestazione() {
    let opml = r#"<?xml version="1.0"?><opml version="2.0"><head>
<title>Lista &amp; progetti</title><dateCreated>Mon, 01 Jan 2024 10:00:00 GMT</dateCreated>
<ownerName>Ada</ownerName></head><body>
<outline text="Casa" _note="Chiamare l'idraulico&#10;entro lunedì" _status="checked">
<outline text="Notizie [oggi]" title="Il giornale" type="rss" xmlUrl="https://esempio.it/a(b)" description="Quotidiano"/>
</outline>
<outline xmlUrl="https://senza.nome/feed"/>
<outline _note="Solo una nota"/>
</body></opml>"#;
    for name in ["lista.opml", "lista.xml"] {
        let (text, report) = note(&mut GenericXmlImport, name, opml.as_bytes());
        for part in [
            "title: Lista & progetti\n",
            "created: ",
            "01 Jan 2024 10:00:00 GMT",
            "# Casa\n\nChiamare l'idraulico\nentro lunedì\n",
            "- `_status`: checked",
            "## [Notizie \\[oggi\\]](<https://esempio.it/a(b)>)\n",
            "- `title`: Il giornale",
            "- `description`: Quotidiano",
            "# [https://senza.nome/feed](https://senza.nome/feed)",
            "Solo una nota",
        ] {
            assert!(text.contains(part), "{name}: {part:?} in {text}");
        }
        assert!(!text.contains("`type`"), "{text}");
        assert!(
            format!("{:?}", report.log).contains("ownerName"),
            "{:?}",
            report.log
        );
    }
}

#[test]
fn una_nota_di_tomboy_tiene_elenchi_collegamenti_e_date() {
    let xml = r#"<?xml version="1.0"?>
<note version="0.3" xmlns:link="http://beatniksoftware.com/tomboy/link" xmlns:size="http://beatniksoftware.com/tomboy/size">
<title>Viaggio</title><text xml:space="preserve"><note-content version="0.1">Viaggio
Da portare &amp; fare:
<list><list-item dir="ltr">documenti
<list><list-item dir="ltr">passaporto</list-item><list-item dir="ltr">visto</list-item></list></list-item><list-item dir="ltr">zaino</list-item></list>
Vedi <link:url>https://esempio.it/a_b</link:url> e <link:internal>Mappa</link:internal>, <size:large>presto</size:large>.</note-content></text>
<last-change-date>2024-02-03T04:05:06Z</last-change-date><create-date>2023-01-02T03:04:05Z</create-date>
<tags><tag>system:notebook:Estate</tag><tag>mare</tag></tags></note>"#;
    let (text, report) = note(&mut TomboyImport, "viaggio.note", xml.as_bytes());
    for part in [
        "2024-02-03T04:05:06Z",
        "2023-01-02T03:04:05Z",
        "Da portare & fare:\n\n- documenti\n  - passaporto\n  - visto\n- zaino\n\nVedi <https://esempio.it/a_b> e [[Mappa]], presto.",
    ] {
        assert!(text.contains(part), "{part:?} in {text}");
    }
    assert!(
        format!("{:?}", report.log).contains("size:large"),
        "{:?}",
        report.log
    );
}

/// Un elenco dentro un collegamento toglie le righe vuote, ma non quelle di
/// prima: il collegamento comincia ancora dove cominciava.
#[test]
fn un_elenco_dentro_un_collegamento_di_tomboy_non_ferma_l_import() {
    for (inside, voice) in [
        ("<list/>", ""),
        ("<list><list-item>voce</list-item></list>", "voce"),
    ] {
        let xml = format!(
            r#"<note version="0.3" xmlns:link="http://beatniksoftware.com/tomboy/link"><title>T</title><text><note-content version="0.1">prima{}<link:url>{inside}</link:url> dopo</note-content></text></note>"#,
            "\n".repeat(9),
        );
        let (text, _) = note(&mut TomboyImport, "t.note", xml.as_bytes());
        for part in ["prima", voice, "dopo"] {
            assert!(text.contains(part), "{part:?} in {text}");
        }
    }
}

/// In Tomboy `*`, `[` o `# ` scritti a mano sono lettere: nella nota importata
/// restano lettere, mentre il formato vero resta formato.
#[test]
fn il_testo_di_tomboy_non_diventa_formato() {
    let xml = r##"<note version="0.3" xmlns:link="http://beatniksoftware.com/tomboy/link">
<title>Segni</title><text><note-content version="0.1"># non un titolo
2 * 3 * 4, a_b_c e [x] #tag
- non una voce
1. nemmeno
usa &amp;lt; e &lt;b&gt;
<bold>forte *</bold>
<list><list-item># voce</list-item><list-item>due_tre_</list-item></list>
<monospace>a*b*[c]</monospace> <link:internal>Nota_due_*</link:internal>
<link:url>https://esempio.it/a_b_c</link:url> <link:url>www.esempio.it/a_b_</link:url> <link:url>/tmp/con spazio_a_</link:url>
<link:url><bold>https://esempio.it/c</bold></link:url>
<link:url url="https://esempio.it/a b">https://esempio.it/a b</link:url></note-content></text></note>"##;
    let (text, _) = note(&mut TomboyImport, "segni.note", xml.as_bytes());
    let body = text.split_once("---\n\n").unwrap().1;
    assert_eq!(
        body,
        r"\# non un titolo
2 \* 3 \* 4, a\_b\_c e \[x\] \#tag
\- non una voce
1\. nemmeno
usa \&lt; e \<b>
**forte \***

- \# voce
- due\_tre\_

`a*b*[c]` [[Nota_due_*]]
<https://esempio.it/a_b_c> [www.esempio.it/a\_b\_](<www.esempio.it/a_b_>) /tmp/con spazio\_a\_
[**https://esempio.it/c**](<https://esempio.it/c>)
[https://esempio.it/a b](<https://esempio.it/a b>)
"
    );
}

/// Uno stile di Tomboy prende anche lo spazio dopo la parola, mezza parola o
/// più paragrafi: Markdown lo legge solo coi segni attaccati alle parole.
#[test]
fn gli_stili_di_tomboy_restano_stili() {
    let xml = r##"<note version="0.3" xmlns:link="l"><title>Prove C#</title><text><note-content version="0.1"><underline>Prove C#</underline>

<bold>forte </bold>poi <italic> piano</italic>, mezza<italic>parola</italic> e <bold> </bold>niente
<bold>uno

due <italic>e tre</italic></bold><bold> ancora</bold>
<bold>vedi <link:internal>Uno/Due</link:internal></bold> e <link:internal>C#</link:internal>
<monospace>let a = "*";
  a_b_c
</monospace>dopo <monospace>x`y </monospace>fine
<list><list-item><bold>voce
</bold>seguito</list-item><list-item><monospace>uno
due</monospace></list-item></list></note-content></text></note>"##;
    let (text, _) = note(&mut TomboyImport, "stili.note", xml.as_bytes());
    let body = text.split_once("---\n\n").unwrap().1;
    assert_eq!(
        body,
        r##"**forte** poi  _piano_, mezza*parola* e  niente
**uno**

**due _e tre_ ancora**
**vedi [[Uno-Due|Uno/Due]]** e [C#](<C%23.md>)
```
let a = "*";
  a_b_c
```
dopo ``x`y`` fine

- **voce**
  seguito
- `uno`
  `due`
"##
    );
}

/// Il file prende il nome dal titolo anche quando un nome di file non lo può
/// portare intero, e i collegamenti lo trovano.
#[test]
fn un_titolo_con_la_barra_resta_il_nome_della_nota() {
    let xml = br#"<note><title>Uno/Due</title><text><note-content>Uno/Due</note-content></text><tags><tag>system:notebook:Casa/Orto</tag></tags></note>"#;
    let mut host = MemoryHost::new();
    let report = run(&mut TomboyImport, &mut host, "8f.note", xml);
    assert_eq!(report.documents[0].doc.as_str(), "Casa-Orto/Uno-Due.md");
}

#[test]
fn gli_allegati_rinominati_di_un_textpack_restano_quelli_giusti() {
    // `a.png` e la nota ci sono già nel vault, e il pacchetto porta anche un
    // `a 1.png`, il nome che `a.png` prenderebbe.
    let info = br#"{"version":2,"type":"net.daringfireball.markdown"}"#;
    let text = "![uno](assets/a.png) ![due](<assets/a 1.png> \"titolo\") \
                ![tre](assets/con%20spazio.png) <img src=\"assets/a.png\"> \
                ![quattro](assets/foto(1).png) [altro](altro(2).md \"t\")\n";
    let pack = zip(
        &[
            (b"./Nota.textbundle/info.json", b"", info),
            (b"./Nota.textbundle/text.md", b"", text.as_bytes()),
            (b"./Nota.textbundle/assets/a.png", b"", b"primo"),
            (b"./Nota.textbundle/assets/a 1.png", b"", b"secondo"),
            (b"./Nota.textbundle/assets/con spazio.png", b"", b"terzo"),
            (b"./Nota.textbundle/assets/foto(1).png", b"", b"quarto"),
        ],
        b"",
    );
    let mut host = MemoryHost::new();
    run(&mut TextpackImport, &mut host, "Nota.textpack", &pack);
    let mut request = ImportRequest::apply();
    request.on_conflict = fub_abi::transfer::ConflictPolicy::Rename;
    let source = ImportSource::from_bytes("Nota.textpack", pack.as_slice());
    for file in ["assets/a.png", "Nota.textbundle/assets/a.png"] {
        let id = fub_abi::model::DocId::new(file);
        if let Ok(revision) = host.document_revision(&id) {
            host.write_document_bytes(&id, b"vecchio", Some(revision))
                .unwrap();
        }
    }
    let report = TextpackImport.import(&source, &request, &mut host).unwrap();
    let doc = &report.documents.last().unwrap().doc;
    assert_ne!(doc.as_str(), "Nota.md", "{:?}", report.documents);
    let out = host.read_document(doc).unwrap();
    let folder = doc.as_str().rsplit_once('/').map_or("", |(dir, _)| dir);
    let target = |label: &str| {
        let from = out.find(&format!("![{label}](")).unwrap() + label.len() + 4;
        let rest = &out[from..];
        let path = match rest.strip_prefix('<') {
            Some(rest) => rest.split('>').next().unwrap(),
            None => &rest[..rest.find(".png").unwrap() + 4],
        };
        let path = path.replace("%20", " ");
        let id = if folder.is_empty() {
            path
        } else {
            format!("{folder}/{path}")
        };
        host.read_document_bytes(&fub_abi::model::DocId::new(id))
            .unwrap_or_else(|_| panic!("{label} non trovato in {out}"))
    };
    assert_eq!(target("uno"), b"primo", "{out}");
    assert_eq!(target("due"), b"secondo", "{out}");
    assert_eq!(target("tre"), b"terzo", "{out}");
    assert_eq!(target("quattro"), b"quarto", "{out}");
    assert!(!out.contains("(assets/a.png)"), "{out}");
    assert!(!out.contains("src=\"assets/a.png\""), "{out}");
    assert!(out.contains("\"titolo\")"), "{out}");
    // Un collegamento che non è a un allegato non cambia di una virgola.
    assert!(out.contains("[altro](altro(2).md \"t\")"), "{out}");
}

#[test]
fn i_nomi_di_uno_zip_di_windows_si_leggono() {
    let raw: &[u8] = b"Attivit\x85.md"; // «Attività» in cp850
    let real = "Città.md".as_bytes();
    let mut extra = vec![0x75, 0x70];
    extra.extend_from_slice(&((5 + real.len()) as u16).to_le_bytes());
    extra.push(1);
    extra.extend_from_slice(&crc(b"Citt_.md").to_le_bytes());
    extra.extend_from_slice(real);
    // Il campo di un altro nome (la voce è stata rinominata) non vale.
    let bytes = zip(
        &[
            (raw, b"", b"uno"),
            (b"Citt_.md", &extra, b"due"),
            (b"Altro.md", &extra, b"tre"),
        ],
        b"",
    );
    let mut host = MemoryHost::new();
    let report = run(&mut ArchiveImport, &mut host, "note.zip", &bytes);
    let names: Vec<String> = report
        .documents
        .iter()
        .map(|document| document.doc.to_string())
        .collect();
    for name in ["Attività.md", "Città.md", "Altro.md"] {
        assert!(
            names.iter().any(|id| id.ends_with(name)),
            "{name} in {names:?}"
        );
    }
}

#[test]
fn la_firma_di_fine_archivio_dentro_il_commento_non_inganna() {
    let mut comment = b"PK\x05\x06".to_vec();
    comment.extend_from_slice(&[0; 30]);
    let bytes = zip(&[(b"Nota.md", b"", b"testo")], &comment);
    let mut host = MemoryHost::new();
    let report = run(&mut ArchiveImport, &mut host, "note.zip", &bytes);
    assert_eq!(report.documents.len(), 1);
}

/// Un titolo importato si rilegge com'era: YAML non lo taglia a un ` #`, non
/// lo prende per un elenco e non ne fa un booleano o un numero.
#[test]
fn an_imported_title_reads_back_as_it_was() {
    use fub_abi::format::{DocumentSource, FormatProvider, ParseContext};
    for title in [
        "Riunione #3",
        "- spesa",
        "? dubbi",
        "-",
        "--- bozza",
        "no",
        "True",
        "0x1F",
        "2026-05-01",
        "a\u{85}b",
        "a\u{2028}b",
        "a\u{7f}b",
        // Questi restano nudi.
        "C# per tutti",
        "-5 gradi",
        "Città, e note",
    ] {
        let front = format!("---\ntitle: {}\n---\n", yaml_scalar(title));
        let model = fub_format_markdown::MarkdownProvider
            .parse(
                &DocumentSource::Text(front.clone()),
                &ParseContext::obsidian("Nota.md"),
            )
            .unwrap();
        let read = serde_json::to_value(&model.frontmatter).unwrap();
        assert_eq!(read["title"], title, "{front}");
    }
    assert_eq!(yaml_scalar("C# per tutti"), "C# per tutti");
    assert_eq!(yaml_scalar("-5 gradi"), "-5 gradi");
}

/// Un carattere di controllo o un separatore di riga in una cella, o nel nome
/// di una colonna, non fa perdere le proprietà della nota e non cambia il testo.
#[test]
fn a_control_character_does_not_lose_the_imported_properties() {
    use fub_abi::format::{DocumentSource, FormatProvider, ParseContext};
    let read = |text: String| {
        let model = fub_format_markdown::MarkdownProvider
            .parse(
                &DocumentSource::Text(text),
                &ParseContext::obsidian("Nota.md"),
            )
            .unwrap();
        serde_json::to_value(&model.frontmatter).unwrap()
    };
    for odd in [
        "a\u{7f}b",
        "a\u{85}b",
        "a\u{90}b",
        "C#\u{2028}b",
        "C#\u{2029}b",
    ] {
        let front = read(format!("---\n{}: ok\n---\n", yaml_key(odd)));
        assert_eq!(front[odd], "ok", "{odd:?}");

        let csv = format!("Nome,Testo\nUno,{odd}\n");
        let mut host = MemoryHost::new();
        let report = run(&mut CsvImport, &mut host, "righe.csv", csv.as_bytes());
        let row = report
            .documents
            .iter()
            .map(|written| read(host.read_document(&written.doc).unwrap()))
            .find(|front| front.get("Testo").is_some())
            .unwrap_or_else(|| panic!("nessuna riga con le sue proprietà: {odd:?}"));
        assert_eq!(row["Testo"], odd, "{odd:?}");
    }
}

/// Dentro un archivio una nota di Tomboy e un OPML si leggono come da soli: il
/// titolo, le proprietà e il taccuino, non un elenco di etichette XML.
#[test]
fn in_un_archivio_tomboy_e_opml_si_leggono_come_da_soli() {
    let tomboy = br#"<?xml version="1.0"?><note version="0.3" xmlns:size="s"><title>Lista della spesa</title><text><note-content>Lista della spesa
Latte e <size:huge>pane</size:huge></note-content></text><create-date>2020-01-02T03:04:05</create-date><tags><tag>system:notebook:Casa</tag></tags></note>"#;
    let opml = br#"<opml version="2.0"><head><title>Letture</title><ownerName>Ada</ownerName></head><body><outline text="Romanzi"><outline text="Il nome della rosa"/></outline></body></opml>"#;
    let xml = br#"<ricetta><nome>Torta</nome></ricetta>"#;
    let archive = zip(
        &[
            (b"note/8f3c.note", b"", tomboy),
            (b"libri.opml", b"", opml),
            (b"torta.xml", b"", xml),
        ],
        b"",
    );
    let mut host = MemoryHost::new();
    let report = run(&mut ArchiveImport, &mut host, "a.zip", &archive);
    let read = |ends: &str| {
        let found = report
            .documents
            .iter()
            .find(|d| d.doc.as_str().ends_with(ends))
            .unwrap_or_else(|| panic!("{ends}: {:?}", report.documents));
        host.read_document(&found.doc).unwrap()
    };
    let note = read("Casa/Lista della spesa.md");
    assert!(note.contains("title: Lista della spesa\n"), "{note}");
    assert!(note.contains("8f3c.note"), "{note}");
    assert!(note.contains("notebook: Casa\n"), "{note}");
    assert!(note.contains("2020-01-02T03:04:05"), "{note}");
    assert!(note.contains("Latte e pane"), "{note}");
    let outline = read("libri.md");
    assert!(outline.contains("title: Letture\n"), "{outline}");
    assert!(outline.contains("Il nome della rosa"), "{outline}");
    assert!(!outline.contains("outline"), "{outline}");
    assert!(read("torta.md").contains("Torta"));
    // Ciò che non ha un posto in Markdown è un avviso, e dice di quale voce.
    for (entry, lost) in [("8f3c.note", "size:huge"), ("libri.opml", "ownerName")] {
        assert!(
            report.log.iter().any(|n| n.level == NoteLevel::Warning
                && n.message.contains(lost)
                && n.entry.as_deref().is_some_and(|e| e.contains(entry))),
            "{entry}: {:?}",
            report.log
        );
    }
}

/// Un XML con più testo di quanto se ne tiene entra fin dove si può, e il
/// rapporto dice che è tagliato.
#[test]
fn un_xml_con_troppo_testo_entra_tagliato_e_lo_dice() {
    let line = "parole ".repeat(1024);
    let count = 33 * 1024 * 1024 / line.len();
    let xml = format!("<r>{}</r>", format!("<p>{line}</p>").repeat(count));
    let (text, report) = note(&mut GenericXmlImport, "grande.xml", xml.as_bytes());
    assert!(text.contains("parole"));
    assert_eq!(report.log.len(), 1, "{:?}", report.log);
    assert_eq!(report.log[0].level, NoteLevel::Warning);
}
