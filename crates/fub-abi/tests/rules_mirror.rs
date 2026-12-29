//! Il mirror delle **regole** TS↔Rust, legato da una fixture generata.
//!
//! `ts_mirror.rs` presidia i **tipi** al confine: nessuno dei due lati può
//! aggiungere una variante da solo restando verde. Le **regole** non avevano
//! niente — e sono già scritte due volte, perché ogni cosa che la UI deve
//! sapere *prima* di un giro IPC (che nome mostrare per una nota, se una casella
//! è spuntata, se due nomi sono lo stesso nome, dove cade un byte dentro una
//! stringa JavaScript) nasce in due copie. L'unica che avesse un legame lo
//! aveva scritto a mano — «è la stessa regola, riga per riga» — cioè dichiarava
//! la duplicazione invece di presidiarla.
//!
//! Il giro è quello di `mirror-samples.json`, applicato a coppie
//! **input → output** invece che a campioni di tipo: qui si genera
//! `apps/client/src/__fixtures__/rules-samples.json` con la risposta **di Rust**
//! per ogni caso, e il gemello vitest (`apps/client/src/rules/rules-mirror.test.ts`)
//! passa gli stessi input all'implementazione TypeScript e pretende la stessa
//! risposta. Cambiare la regola da un lato solo è rosso: se cambia Rust la
//! fixture è stantia (questo test), e rigenerandola (`UPDATE_MIRROR=1`) il rosso
//! si sposta di là.
//!
//! **Le due metà si nominano a vicenda.** Il gemello TS pretende che ogni chiave
//! della fixture abbia un suo handler *e* che ogni handler abbia una chiave: una
//! regola nuova non può entrare qui e restare non rispecchiata, né restare di là
//! senza casi.
//!
//! # Cosa NON sta qui
//!
//! - **La grammatica delle decorazioni** (wikilink, tag, evidenziato, checkbox
//!   dentro una riga): i due parser sono una scelta dichiarata del §4.4 — la
//!   live preview deve decorare mentre si digita, senza un giro IPC per tasto.
//!   Il *significato* di ciò che il parser trova sta qui (`task_checked`); dove
//!   comincia e dove finisce il token no.
//! - **L'ordinamento.** Il kernel ordina per `DocId` (ordine di byte: totale,
//!   stabile, senza locale — è ciò che tiene onesta la paginazione), la sidebar
//!   con un collatore italiano. Non sono due copie della stessa regola ma due
//!   requisiti che devono divergere, e una fixture che li legasse nascerebbe
//!   rossa e resterebbe rossa. Vedi `fub_abi::rules`.

use fub_abi::event::{BatchId, DocChange, DocChanges, Event, EventKind, EventMask, Subject};
use fub_abi::locale::Locale;
use fub_abi::model::{DocId, TaskMarker};
use fub_abi::rules::composition::unaccented;
use fub_abi::rules::events::{folder_contains, topic_matches};
use fub_abi::rules::folders::{daily as daily_folder, for_note};
use fub_abi::rules::keys;
use fub_abi::rules::path::{relative_ref, resolution_key, resolve_against};
use fub_abi::rules::path_policy::{check, normalized, Naming};
use fub_abi::rules::tasks::{civil_day, due_urgency, task_due, task_reminder, DueUrgency};
use fub_abi::rules::theme_font::{
    theme_font_fault, MAX_THEME_FONTS, MAX_THEME_FONT_BYTES, MAX_THEME_FONT_FAMILY,
    MAX_THEME_FONT_FILE_NAME, MAX_THEME_FONT_TOTAL_BYTES, RESERVED_FONT_FAMILIES,
    SERIES_FONT_FAMILIES, THEME_FONT_WEIGHTS,
};
use fub_abi::rules::theme_icons::{
    theme_icon_fault, theme_icons_file_holds, MAX_THEME_ICONS, MAX_THEME_ICONS_BYTES,
    MAX_THEME_ICONS_FILE_NAME, MAX_THEME_ICON_BYTES, MAX_THEME_ICON_NAME, MAX_THEME_ICON_PATHS,
};
use fub_abi::text::{ArgValue, Message, StringCatalog, Strings, Text};
use fub_abi::Span;
use serde_json::{json, Value};

/// Il nome da mostrare per un documento: basename senza l'ultima estensione.
///
/// I casi sono quelli ostili, gli unici su cui due implementazioni possono
/// dissentire: `note.backup` (un'estensione che nessuno gestisce è comunque
/// un'estensione), i dotfile (il punto iniziale è parte del nome), il doppio
/// punto, la cartella col punto dentro.
fn page_name_cases() -> Vec<Value> {
    [
        "note.md",
        "note.backup",
        "a.b.md",
        ".foo",
        "dir/.hidden.md",
        "dir/.gitignore",
        "no-ext",
        "dir.with.dots/note.md",
        "ends-with-dot.",
        "Long Note.md",
        // La pagina della cartella (ADR 0229): il nome della cartella, anche
        // con altre estensioni, cartelle annidate, punti e accenti in NFD; nella
        // radice `_index` resta sé stesso, e `_index` col nome diverso no.
        "Viaggio/_index.md",
        "Viaggio/_index.canvas",
        "a/b.c/_index.md",
        "Citta\u{300}/_index.md",
        "_index.md",
        "Viaggio/_Index.md",
        "Viaggio/_index.bak.md",
        "Viaggio/Viaggio.md",
        "Viaggio/index.md",
        "Viaggio/._index",
    ]
    .into_iter()
    .map(|id| json!({"id": id, "out": DocId::new(id).page_name()}))
    .collect()
}

/// Il testo senza accenti: la regola dell'indice, che la shell applica ai nomi
/// trovati e alle ricerche che fa da sé.
fn unaccented_cases() -> Vec<Value> {
    [
        "",
        "Perché",
        "Perche\u{301}",
        "Città di Ångström",
        "İstanbul Ἰστορία",
        // Lettere diverse, non accenti: restano.
        "straße Łódź",
        "が 한국 हिन्दी",
        "\u{301}",
        "🗺 mappa",
    ]
    .into_iter()
    .map(|s| json!({"s": s, "out": unaccented(s)}))
    .collect()
}

/// La chiave con cui due nomi si scoprono lo stesso nome.
///
/// I casi che contano sono la composizione Unicode e il caso: `Café` scritto in
/// NFC (un code point) e in NFD (`e` + accento combinante, che è come macOS
/// scrive i nomi file) devono dare la stessa chiave, o su un vault sincronizzato
/// fra macOS e Linux la sidebar non trova la folder note e il grafo vede due
/// nodi. Il lato TS non faceva NFC affatto: questa è la riga che glielo impone.
fn resolution_key_cases() -> Vec<Value> {
    [
        "Café",              // NFC
        "Cafe\u{0301}",      // NFD — la stessa parola per un umano
        "  spaces around  ", // il trim
        "\u{feff}bom",       // non è uno spazio, per Unicode: resta
        "nel\u{85}",         // lo è: va via
        "UPPERCASE",
        "Projects/Alpha.md",
        "ÅNGSTRÖM",     // il caso su lettere non ASCII
        "\u{212B}ngen", // il segno angstrom (NFC → Å)
        "già",
        "GIÀ",
        "",
    ]
    .into_iter()
    .map(|s| json!({"s": s, "out": resolution_key(s)}))
    .collect()
}

/// Il riferimento relativo con cui un documento ne punta un altro: quello che il
/// kernel scrive quando riscrive un link dopo un rename, e che la shell scrive
/// quando un disegno si collega a una nota. Due copie che dissentono scrivono
/// due testi per lo stesso link, e il primo rename li riallinea in un diff che
/// nessuno ha chiesto.
///
/// I casi ostili: la cartella in comune che si ferma prima del file (un file
/// che si chiama come la cartella del sorgente), i `../`, il non-ASCII che resta
/// leggibile, lo spazio, le parentesi, `%`, `?` e `#` che si codificano, la
/// punteggiatura del set «path» che resta nuda, e i due punti, che restano nudi:
/// se il primo segmento sembra uno schema gli sta davanti `./`.
fn relative_ref_cases() -> Vec<Value> {
    [
        ("note.md", "altra.md"),
        ("a/b/disegno.svg", "a/b/nota.md"),
        ("a/b/disegno.svg", "a/c/nota.md"),
        ("a/b/disegno.svg", "nota.md"),
        ("disegno.svg", "a/b/nota.md"),
        ("a/disegno.svg", "a"),
        ("a/b/disegno.svg", "a/b"),
        ("Città/disegno.svg", "Città/Perché è così.md"),
        ("x.svg", "note (2).md"),
        ("x.svg", "100% vero?.md"),
        ("x.svg", "c#.md"),
        ("x.svg", "nota:1.md"),
        ("x.svg", "nota:1/dentro.md"),
        ("a/x.svg", "nota:1.md"),
        ("x.svg", "c:1.md"),
        ("x.svg", "più:1.md"),
        ("x.svg", "it's!$&+,;=@*~.md"),
        ("x.svg", "tab\tquote\"<>.md"),
        ("x.svg", "colori 🎨.md"),
    ]
    .into_iter()
    .map(|(from, to)| json!({"from": from, "to": to, "out": relative_ref(&DocId::new(from), &DocId::new(to))}))
    .collect()
}

/// Il path del vault a cui porta un riferimento scritto in un documento: la
/// shell lo chiede per riscrivere l'immagine di un disegno incollata in un
/// altro. I casi ostili sono la decodifica (un `%` scritto a mano, byte che
/// non sono UTF-8, il BOM), gli spazi che le due lingue non contano allo
/// stesso modo (NEL sì, BOM no), e i `..` che escono dal vault.
fn resolve_against_cases() -> Vec<Value> {
    [
        ("a.md", "note/altra.md"),
        ("sub/a.md", "altra.md"),
        ("sub/deep/a.md", "../altra.md"),
        ("sub/a.md", "./b.md"),
        ("sub/deep/a.md", "/note/altra.md"),
        ("a.md", "../fuori.md"),
        ("sub/a.md", "../../fuori.md"),
        ("dir/x.svg", ".."),
        ("x.svg", "/"),
        ("a.md", "#frammento"),
        ("a.md", ""),
        ("a/disegno.svg", "foto.png#x"),
        ("a/disegno.svg", "  foto%20bella.png  "),
        ("a/disegno.svg", "Citt%C3%A0/foto.png"),
        ("x.svg", "100%25.png"),
        ("x.svg", "%zz.png"),
        ("x.svg", "50%.png"),
        ("x.svg", "%C3.png"),
        ("x.svg", "%EF%BB%BFfoto.png"),
        ("x.svg", "a//b/./c.png"),
        ("x.svg", "\u{a0}foto.png"),
        ("x.svg", "\u{feff}foto.png"),
        ("x.svg", "\u{85}foto.png\u{2003}"),
    ]
    .into_iter()
    .map(
        |(src, raw)| json!({"src": src, "raw": raw, "out": resolve_against(&DocId::new(src), raw)}),
    )
    .collect()
}

// ---------------------------------------------------------------------------
// La politica dei nomi (§15.5)
// ---------------------------------------------------------------------------
//
// È una regola con **due applicatori veri**, come la maschera: il kernel, che
// rifiuta un nome quando una nota nasce (`workspace::new_doc_id`), e la shell,
// che deve rifiutarlo *prima* del giro IPC — la rinomina in posto della sidebar
// scrive dentro un `<input>`, e dire «no» dopo aver perso il campo di testo
// significa far ridigitare il nome. Le due letture devono coincidere, o la shell
// manda al kernel nomi che il kernel rifiuta (rumore) oppure ne rifiuta di
// legittimi (un no che non ha nessuno che lo giustifichi).
//
// Ciò che attraversa la fixture è l'**etichetta** del guasto, non il messaggio:
// la frase che una persona legge è del catalogo della shell (decisione 0042), e
// legarla qui vorrebbe dire legare l'italiano di due file che devono restare
// liberi di divergere. Il giudizio è la regola; la sua formulazione no.

/// I nomi ostili, letti con le due tolleranze.
///
/// I casi che contano sono tre specie. **La coppia**: lo stesso nome che va bene
/// come nome che c'è e non come nome che nasce — è tutta la voce, e un lato che
/// non distinguesse le due domande passerebbe metà dei casi. **La lunghezza in
/// byte**: 64 emoji sono 64 caratteri, 128 code unit e 256 byte, e in JavaScript
/// `s.length` risponde 128 — il limite è sui byte, quindi chi non lo sa lascia
/// creare un file che il filesystem rifiuta. **I quasi-device**: `CONtratto` e
/// `COM10` cominciano come `CON` e `COM1` e non lo sono, che è l'errore di chi
/// implementa la regola con uno `startsWith`.
fn name_fault_cases() -> Vec<Value> {
    let names = [
        // Il recinto: vale per entrambe le tolleranze.
        "../outside.md",
        "a/../b.md",
        "./note.md",
        "a//b.md",
        "/absolute.md",
        "",
        "   ",
        // La lettera di drive: su Windows `join` butta via la base, quindi il
        // recinto la rifiuta in entrambe le tolleranze. E i due casi che *non*
        // lo sono, o la regola diventerebbe «niente due punti».
        "C:/Users/x/secret.md",
        "c:note.md",
        "C:",
        "note/C:/inside.md",
        "CC:/inside.md",
        // Legittimi in entrambe.
        "Projects/Alpha.md",
        "note (1).md",
        "City is though — \"like\".md",
        "漢字のノート.md",
        "note..md",
        // Portabili no, esistenti sì: la coppia che dà senso alla voce.
        "CON.md",
        "con",
        "NUL.txt.md",
        "Projects/COM1.md",
        "LPT9.md",
        "CON .md",
        "com¹.md",
        "conout$.md",
        "note?.md",
        "a:b.md",
        "a\\b.md",
        "\"quoted\".md",
        "a*b.md",
        "a|b.md",
        "a<b>.md",
        "note\u{0}.md",
        "note\n.md",
        "note.",
        "folder./note.md",
        ".gitignore",
        "Projects/.hidden.md",
        // Lo spazio macchina, che il recinto guarda in entrambe le domande: è
        // il caso in cui le due gemelle divergerebbero in silenzio scrivendo
        // dentro `.fub/` da una parte e rifiutando dall'altra.
        ".fub/stuff.md",
        ".fub",
        ".fub/settings.json",
        ".trash/Note.2026-07-24T15-30-00.md",
        "Projects/.fub/note.md",
        // Su un disco che non distingue le maiuscole sono le stesse cartelle.
        ".FUB/settings.json",
        "Projects/.Trash/note.md",
        ".tra\u{17f}h/note.md",
        // E i quasi-spazio-macchina: cominciano come lui e non lo sono.
        ".fubbo/note.md",
        "fub/note.md",
        "Projects/trash/note.md",
        // I quasi-device: cominciano come un device e non lo sono.
        "CONtract.md",
        "Console.md",
        "COM10.md",
        "NULL.md",
        "CON a.md",
        // La `ı` turca maiuscola è una `I`: per Windows non è `CONIN$`.
        "conın$.md",
        // La lunghezza, in byte e non in caratteri né in code unit.
        &"🌍".repeat(64),
        &"a".repeat(255),
        &"a".repeat(256),
        // Gli spazi ai bordi di un segmento (difetto 0068): per un nome **nuovo**
        // il giudizio è su ciò che si scriverebbe, cioè sulla forma
        // normalizzata. Ci sono per la ragione per cui la NFC ci è entrata alla
        // 0020 — è la coppia di regole che una gemella può implementare
        // separatamente senza che nulla lo dica, e qui il costo non sarebbe un
        // nome che non si risolve ma un file scritto sul disco con un nome che
        // chi lo ha chiesto non ha chiesto.
        " .note.md",
        " .gitignore",
        " CON.md",
        "Projects/ .hidden.md",
        "note.md ",
        " note.md ",
        "note. ",
        " / ",
        // Il separatore di Windows: su un nome che c'è già è la fuga che
        // `split('/')` non vede, su uno nuovo un carattere riservato.
        "..\\..\\hosts",
        "note\\a.md",
    ];
    let mut out = Vec::new();
    for path in names {
        for (label, naming) in [("existing", Naming::Existing), ("new", Naming::New)] {
            out.push(json!({
                "path": path,
                "naming": label,
                "out": check(path, naming).err().map(|f| f.tag()),
            }));
        }
    }
    out
}

/// La forma con cui un nome nuovo si scrive sul disco: NFC, e senza spazi ai
/// bordi di ogni segmento.
///
/// È la stessa NFC di `resolution_key` con un secondo cliente, ed è nella fixture
/// per la ragione per cui la prima ci è entrata: il lato TypeScript **non faceva
/// NFC affatto** prima della 0020, e il caso che lo scopre richiede un Mac, un
/// accento e un occhio. Qui il difetto sarebbe peggiore che allora — non un nome
/// che non si risolve, ma un file scritto sul disco in una forma che il grafo
/// considera identica a un altro.
fn normalized_name_cases() -> Vec<Value> {
    [
        "Café.md",              // NFC
        "Cafe\u{0301}.md",      // NFD, come lo scrive macOS
        "  note.md  ",          // il trim
        "\u{85}a/\u{feff}b.md", // gli spazi di Unicode, non quelli di JavaScript
        "folder / note.md",     // per segmento, non solo ai due estremi
        "note. ",               // lo spazio va, il punto resta
        "ÅNGSTRÖM.md",
        "\u{212B}ngen.md", // il segno angstrom, che in NFC diventa Å
        "Projects/City.md",
        "già.md",
        "",
    ]
    .into_iter()
    .map(|path| json!({"path": path, "out": normalized(path)}))
    .collect()
}

/// La lettura binaria di una casella: `[x]`/`[X]` è fatta, ogni altro simbolo
/// no. Gli stati personalizzati (`[/]`, `[-]`, `[>]`) esistono e **non** sono
/// completati: è la regola di Obsidian, ed è l'unica che non inventa semantica
/// sui simboli che il prodotto non ha ancora definito.
fn task_checked_cases() -> Vec<Value> {
    [Some('x'), Some('X'), Some(' '), Some('/'), Some('-'), None]
        .into_iter()
        .map(|symbol| {
            let marker = TaskMarker {
                symbol,
                span: Span::EMPTY,
            };
            json!({
                "symbol": symbol.map(String::from),
                "out": marker.checked(),
            })
        })
        .collect()
}

/// La scadenza di un compito: l'ultima `📅`, la data che segue, e il tratto
/// che occupa. I casi ostili sono quelli su cui due letture dissentono: la
/// data che non esiste, la `📅` senza niente dopo, una parola al posto della
/// data, la data attaccata al segno o seguita da una virgola, una cifra di
/// troppo, una `📅` prima dell'ultima, il testo con caratteri fuori dal BMP
/// prima del segno (dove byte e unità UTF-16 contano diverso).
fn task_due_cases() -> Vec<Value> {
    [
        "Pagare 📅 2026-10-19",
        "Ricorda 📅 2026-10-01 poi 📅 2026-10-19 ✅",
        "Senza scadenza",
        "Refuso 📅 2026-02-30",
        "Bisestile 📅 2028-02-29",
        "Vuoto 📅",
        "Spazi 📅   ",
        "Parola 📅 domani e poi",
        "Attaccata 📅2026-10-19, con la virgola",
        "Tabulazione 📅\t2026-10-19",
        "Troppe cifre 📅 2026-10-199",
        "Mese tredici 📅 2026-13-01",
        "Emoji 🎉🎉 prima 📅 2026-10-19 dopo",
        "📅 2026-10-19",
    ]
    .into_iter()
    .map(|text| {
        let out = task_due(text).map(|due| {
            json!({
                "span": &text[due.from..due.to],
                "date": due.iso(),
            })
        });
        json!({"text": text, "out": out})
    })
    .collect()
}

/// Il promemoria di un compito: l'ultimo `⏰`, la data, l'ora facoltativa e il
/// tratto che occupa. I casi ostili: senza ora (le nove), l'ora che non esiste
/// (`25:00`, `09:60`), l'ora a una cifra, una cifra di troppo dopo l'ora o
/// dopo la data, la data che non esiste, il segno da solo, un `⏰` prima
/// dell'ultimo, la tabulazione, l'ora attaccata a ciò che segue, i caratteri
/// fuori dal BMP prima del segno.
fn task_reminder_cases() -> Vec<Value> {
    [
        "Chiamare ⏰ 2026-11-13 09:30 📅 2026-11-14",
        "Affitto ⏰ 2026-12-01",
        "Affitto ⏰ 2026-12-01 e poi",
        "Senza promemoria",
        "Ora sbagliata ⏰ 2026-11-13 25:00",
        "Minuti sbagliati ⏰ 2026-11-13 09:60",
        "Una cifra ⏰ 2026-11-13 9:30",
        "Cifra di troppo ⏰ 2026-11-13 09:300",
        "Data lunga ⏰ 2026-11-133",
        "Refuso ⏰ 2026-02-30 09:00",
        "Vuoto ⏰",
        "Parola ⏰ domani",
        "Due ⏰ 2026-11-01 08:00 poi ⏰ 2026-11-02 18:15",
        "Tabulazione ⏰\t2026-11-13\t07:05",
        "Attaccata ⏰2026-11-13 09:30,",
        "Emoji 🎉🎉 prima ⏰ 2026-11-13 23:59 dopo",
    ]
    .into_iter()
    .map(|text| {
        let out = task_reminder(text).map(|reminder| {
            json!({
                "span": &text[reminder.from..reminder.to],
                "when": reminder.text(),
                "timed": reminder.timed,
            })
        });
        json!({"text": text, "out": out})
    })
    .collect()
}

/// Quanto preme una scadenza: i bordi sono il giorno prima, oggi, il quarto,
/// il sesto, il settimo e il decimo giorno dopo, e un cambio di mese e d'anno
/// in mezzo (dove una somma fatta sulle stringhe sbaglierebbe).
fn due_urgency_cases() -> Vec<Value> {
    [
        ("2026-11-18", "2026-11-14"),
        ("2026-11-24", "2026-11-14"),
        ("2027-01-01", "2027-01-02"),
        ("2026-11-13", "2026-11-14"),
        ("2026-11-14", "2026-11-14"),
        ("2026-11-20", "2026-11-14"),
        ("2026-11-21", "2026-11-14"),
        ("2027-01-02", "2026-12-28"),
        ("2027-01-04", "2026-12-28"),
        ("2024-03-01", "2024-02-24"),
        ("2024-03-02", "2024-02-24"),
    ]
    .into_iter()
    .map(|(date, today)| {
        let day = civil_day(date).expect("giorno del caso");
        let now = civil_day(today).expect("oggi del caso");
        let out = match due_urgency(day, now) {
            DueUrgency::Overdue => "overdue",
            DueUrgency::Near => "near",
            DueUrgency::Later => "later",
        };
        json!({"date": date, "today": today, "out": out})
    })
    .collect()
}

// ---------------------------------------------------------------------------
// La maschera di un abbonamento (§10.1)
// ---------------------------------------------------------------------------
//
// È la regola con **due applicatori veri**: il kernel, che consegna a un
// `EventHandler`, e la shell, che decide quando ridisegnare una view dichiarata
// (`ui/panel-host.ts`). Le altre regole di questo file sono duplicate per
// comodità — la UI le vuole prima di un giro IPC — questa lo è per necessità, e
// due letture diverse della stessa maschera vorrebbero dire un pannello che si
// ridisegna meno di quanto il contratto promette, in silenzio.

/// I due prefissi, e i casi in cui `starts_with` sbaglierebbe.
fn topic_matches_cases() -> Vec<Value> {
    [
        ("com.acme", "com.acme:done"),
        ("com.acme", "com.acme.tasks:done"),
        ("com.acme", "com.acmecorp:done"),
        ("com.acme.tasks:board", "com.acme.tasks:board.moved"),
        ("com.acme.tasks:board", "com.acme.tasks:boards"),
        ("com.acme.tasks:done", "com.acme.tasks:done"),
        ("", "anyone:anything"),
        ("fub", "fub:index.rebuilt"),
        ("fub:index", "fub:index.rebuilt"),
        ("fub:index", "fub:indexer.done"),
    ]
    .into_iter()
    .map(|(prefix, topic)| {
        json!({"prefix": prefix, "topic": topic, "out": topic_matches(prefix, topic)})
    })
    .collect()
}

fn folder_contains_cases() -> Vec<Value> {
    [
        ("Projects", "Projects/Alpha.md"),
        ("Projects", "Projects/2026/Alpha.md"),
        ("Projects/", "Projects/Alpha.md"),
        // Gli slash di cortesia ai due capi: la stessa cartella scritta come la
        // scrive chi la incolla da un file manager e chi la pensa come un path
        // assoluto (difetto 0141).
        ("/Projects", "Projects/Alpha.md"),
        ("/Projects/", "Projects/Alpha.md"),
        ("/Projects/2026/", "Projects/2027/Alpha.md"),
        ("Projects", "Projects-old/Alpha.md"),
        ("Projects", "Projects"),
        ("Projects", "Alpha.md"),
        ("", "Alpha.md"),
        ("/", "Projects/Alpha.md"),
        ("Projects/2026", "Projects/2026/Alpha.md"),
        ("Projects/2026", "Projects/2027/Alpha.md"),
    ]
    .into_iter()
    .map(|(folder, id)| json!({"folder": folder, "id": id, "out": folder_contains(folder, id)}))
    .collect()
}

/// Una cartella dichiarata letta per una nota: la shell ci deposita gli
/// allegati e ci crea le note nuove, il kernel ci cerca un `![[foto.png]]`
/// nudo. `./` segue la cartella della nota.
fn folder_for_note_cases() -> Vec<Value> {
    [
        ("attachments", "Progetti/Alpha.md"),
        ("/attachments/", "Alpha.md"),
        (" attachments ", "Alpha.md"),
        ("./", "Progetti/Alpha.md"),
        (".", "Progetti/Alpha.md"),
        ("./img", "Progetti/2026/Alpha.md"),
        ("./img/", "Alpha.md"),
        ("./", "Alpha.md"),
        ("", "Progetti/Alpha.md"),
        (".hidden", "Progetti/Alpha.md"),
    ]
    .into_iter()
    .map(|(declared, source)| json!({"declared": declared, "source": source, "out": for_note(declared, source)}))
    .collect()
}

/// La cartella delle giornaliere: lo scritto vince, poi il diario che c'è
/// (la cartella di sempre per prima), poi il nome nella lingua. `existing` sono
/// le cartelle che contengono già delle note.
fn daily_folder_cases() -> Vec<Value> {
    [
        ("", "it", &[][..]),
        ("", "en", &[]),
        ("", "de", &[]),
        ("", "it", &["Daily"]),
        ("", "en", &["Giornaliere"]),
        ("", "it", &["Giornaliere", "Daily"]),
        (" /Diario/ ", "it", &["Daily"]),
        ("Daily", "it", &[]),
    ]
    .into_iter()
    .map(|(written, language, existing)| {
        let out = daily_folder(written, language, |f| existing.contains(&f));
        json!({"written": written, "language": language, "existing": existing, "out": out})
    })
    .collect()
}

/// La regola per intero: la specie, il topic, il soggetto, **cosa è cambiato** —
/// e i casi che distinguono una lettura giusta da una plausibile (il rename che
/// esce dalla cartella, il lotto che la interseca, ciò che non nomina nessun
/// documento e deve passare comunque, e il diff che non si sa contro quello che
/// si sa vuoto).
fn mask_wants_cases() -> Vec<Value> {
    let narrow = EventMask::of([
        EventKind::DocumentChanged,
        EventKind::DocumentRenamed,
        EventKind::BatchEnded,
        EventKind::Custom,
        EventKind::Overflow,
        EventKind::VaultClosed,
    ])
    .on_topics(["com.acme.tasks"])
    .about([
        Subject::document("Diary/today.md"),
        Subject::folder("Projects"),
    ]);
    let wide = EventMask::of([EventKind::DocumentChanged, EventKind::Custom]);
    // Il quarto asse (§22.2, decisione 0069). Senza una maschera che lo
    // dichiari, `changes` sarebbe una lista vuota in ogni campione e il gemello
    // TS resterebbe verde senza aver mai filtrato su un aspetto.
    let on_tags = EventMask::of([EventKind::DocumentChanged, EventKind::Overflow])
        .on_changes([DocChange::Tags]);
    let events = [
        Event::DocumentChanged {
            id: DocId::new("Projects/Alpha.md"),
            changes: None,
        },
        Event::DocumentChanged {
            id: DocId::new("Other/Beta.md"),
            changes: None,
        },
        Event::DocumentChanged {
            id: DocId::new("Diary/today.md"),
            changes: None,
        },
        // Il rename è del soggetto di partenza E di quello d'arrivo.
        Event::DocumentRenamed {
            from: DocId::new("Projects/Alpha.md"),
            to: DocId::new("Other/Alpha.md"),
        },
        Event::DocumentRenamed {
            from: DocId::new("Other/Alpha.md"),
            to: DocId::new("Other/Gamma.md"),
        },
        Event::BatchEnded {
            batch: BatchId(1),
            changed: vec![DocId::new("Other/a.md"), DocId::new("Projects/b.md")],
        },
        Event::BatchEnded {
            batch: BatchId(2),
            changed: vec![DocId::new("Other/a.md")],
        },
        // Un lotto che ha toccato il solo indice non nomina niente: passa.
        Event::BatchEnded {
            batch: BatchId(3),
            changed: vec![],
        },
        Event::Custom {
            topic: "com.acme.tasks:done".into(),
            payload: json!({}),
        },
        Event::Custom {
            topic: "com.other.notes:done".into(),
            payload: json!({}),
        },
        // Ciò che non si riscopre riguardando il vault passa qualunque
        // soggetto: perderlo sarebbe perdere l'unica copia di un fatto.
        Event::Overflow { dropped: 7 },
        Event::VaultClosed {
            root: "/vault".into(),
        },
        // La specie non dichiarata non arriva, e viene prima di tutto il resto.
        Event::IndexUpdated,
        // I tre stati del quarto asse, che è tutto ciò che lo distingue da un
        // filtro qualunque: un diff che tocca l'aspetto dichiarato, uno che non
        // lo tocca, e uno **vuoto** — che è un fatto («niente è cambiato») e non
        // passa, mentre `None` più sopra è *non lo so* e passa.
        Event::DocumentChanged {
            id: DocId::new("Projects/Alpha.md"),
            changes: Some(DocChanges {
                aspects: vec![DocChange::Tags, DocChange::Body],
                tags_added: vec!["urgent".into()],
                ..DocChanges::default()
            }),
        },
        Event::DocumentChanged {
            id: DocId::new("Projects/Alpha.md"),
            changes: Some(DocChanges {
                aspects: vec![DocChange::Frontmatter],
                properties: vec!["deadline".into()],
                ..DocChanges::default()
            }),
        },
        Event::DocumentChanged {
            id: DocId::new("Projects/Alpha.md"),
            changes: Some(DocChanges::default()),
        },
    ];
    let mut out = Vec::new();
    for (name, mask) in [("narrow", &narrow), ("wide", &wide), ("on_tags", &on_tags)] {
        for event in &events {
            out.push(json!({
                "mask_name": name,
                "mask": mask,
                "event": event,
                "out": mask.wants(event),
            }));
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Gli offset: byte UTF-8 ↔ code unit UTF-16
// ---------------------------------------------------------------------------
//
// Questa è l'unica regola della fixture che in Rust non ha una funzione: uno
// `Span` è in byte perché è così che Rust indicizza le stringhe, e un `usize`
// non ha bisogno di essere convertito in sé stesso. Ce l'ha però un **oracolo**,
// ed è `str` — la definizione di «byte» e «code unit» sta lì, non in una
// libreria che potremmo scrivere male. Il lato TS ha invece l'implementazione
// vera, perché CodeMirror (come ogni stringa JavaScript) indicizza in UTF-16, e
// senza questa conversione uno `Span` che arriva dal core cade righe più in là.

/// L'oracolo dell'andata. Un offset che cadesse *dentro* un carattere
/// multibyte si arrotonda al confine successivo, e oltre la fine si ottiene la
/// lunghezza del documento: uno scroll non deve mai lanciare.
fn byte_to_utf16(text: &str, byte: usize) -> usize {
    let mut bytes = 0;
    let mut units = 0;
    for ch in text.chars() {
        if bytes >= byte {
            return units;
        }
        bytes += ch.len_utf8();
        units += ch.len_utf16();
    }
    units
}

/// L'oracolo del ritorno, con le stesse regole lette al contrario.
fn utf16_to_byte(text: &str, unit: usize) -> usize {
    let mut bytes = 0;
    let mut units = 0;
    for ch in text.chars() {
        if units >= unit {
            return bytes;
        }
        bytes += ch.len_utf8();
        units += ch.len_utf16();
    }
    bytes
}

/// I testi su cui la conversione non è l'identità: un accento (2 byte, 1 code
/// unit), un'emoji (4 byte, 2 code unit — una coppia surrogata), un ideogramma
/// (3 byte, 1 code unit).
const OFFSET_TEXTS: &[&str] = &[
    "pure ascii",
    "city is though",
    "hello 🌍 world",
    "漢字とかな",
    "🌍🌎🌏",
    "",
];

fn offset_cases(forward: bool) -> Vec<Value> {
    let mut out = Vec::new();
    for text in OFFSET_TEXTS {
        // Ogni indice, confini di carattere compresi e non: i casi interessanti
        // sono proprio quelli che cadono in mezzo a un carattere.
        let limit = if forward {
            text.len()
        } else {
            text.chars().count() * 2
        };
        for the in 0..=limit + 2 {
            out.push(if forward {
                json!({"text": text, "byte": the, "out": byte_to_utf16(text, the)})
            } else {
                json!({"text": text, "unit": the, "out": utf16_to_byte(text, the)})
            });
        }
    }
    out
}

/// I testi su cui la grammatica di un `#tag` si decide, e su cui la live
/// preview della shell rispondeva **un'altra cosa** prima della §4.4.
///
/// Non è un campione di tag: è un campione dei tre confini che
/// [`fub_abi::rules::tag::scan_tags`] dichiara, più le forme che una seconda
/// implementazione scrive per prime e sbagliate — il `#` dopo un segno di
/// punteggiatura, l'accento decomposto, le cifre non ASCII.
const TAG_TEXTS: &[&str] = &[
    "hello #project and #area/work",
    "issue #123 and color #fff ok",
    "a#b is not a tag",
    "see.#tag and (#other) and \"#third\"",
    "_#after-an-underscore",
    "##double",
    "#Caf\u{e9} vs #Cafe\u{301}",
    "#\u{661}\u{662}\u{663} is not #123",
    "trailing #",
    "emoji 🌍 then #after-emoji",
    "",
];

/// I tag di un testo, con gli span in **code unit UTF-16**.
///
/// La regola risponde in byte, che è la valuta del modello; la gemella
/// TypeScript vive dove la valuta è la code unit, e non esiste un `String` JS
/// indicizzabile a byte. La conversione è quella già rispecchiata qui sopra
/// (`byte_to_utf16`), quindi la fixture non introduce una terza regola: compone
/// due che ci sono già.
fn scan_tags_cases() -> Vec<Value> {
    TAG_TEXTS
        .iter()
        .map(|text| {
            let tags: Vec<Value> = fub_abi::rules::tag::scan_tags(text)
                .into_iter()
                .map(|t| {
                    json!({
                        "name": t.name,
                        "from": byte_to_utf16(text, t.span.start),
                        "to": byte_to_utf16(text, t.span.end),
                    })
                })
                .collect();
            json!({"text": text, "out": tags})
        })
        .collect()
}

/// La fixture attesa, costruita dalle regole Rust.
///
/// Una chiave qui è una regola che **esiste in due lingue**: aggiungerne una
/// vuol dire scriverne la gemella TypeScript, o il gemello vitest resta rosso.
/// La forma canonica di una scorciatoia (§1.36).
///
/// I casi che contano sono le tre specie su cui due implementazioni possono
/// dissentire senza accorgersene. **L'ordine dei modificatori**, che è il motivo
/// per cui una forma canonica esiste: `Shift-Mod-g` e `Mod-Shift-g` sono un
/// gesto solo. **La sequenza**: `Mod-k d` è due accordi separati da uno spazio,
/// e la copia che spezzasse solo sul `-` la leggerebbe come un accordo con un
/// tasto che si chiama `k d` — è precisamente ciò che le due copie Rust facevano
/// (difetto 0148). E **ciò che non si sa premere**, che non è una forma diversa
/// ma un rifiuto: un modificatore che non esiste, un primo tasto nudo, un
/// accordo senza tasto. Su queste la risposta è `null` dai due lati, o la shell
/// rifiuta una riga che il resto dell'app ha già accettato.
fn canonical_chord_cases() -> Vec<Value> {
    [
        "Mod-Shift-g",
        "Shift-Mod-g",
        "Mod-k d",
        "Mod-k  d",
        "Mod-K",
        "  Mod-g  ",
        "Mod-ArrowUp",
        "Alt-Mod-Shift-p",
        // Il tasto meno e il tasto più, che è lo stesso `=` dello zoom.
        "Mod--",
        "Mod-Shift--",
        "Mod-+",
        "Mod-=",
        // Control, che sul Mac non è Cmd.
        "Ctrl-Tab",
        "Shift-Ctrl-Tab",
        // I tasti funzione, che non scrivono e possono stare nudi.
        "F6",
        "Shift-F6",
        "f12",
        // Ciò che questa app non sa premere.
        "Meta-k",     // il modificatore che non esiste
        "Mod-Ctrl-k", // fuori dal Mac, Ctrl tenuto due volte
        "d",          // il primo tasto nudo, che ruberebbe una lettera a chi scrive
        "Mod-",       // l'accordo senza tasto
        "Mod-Mod-k",  // il modificatore ripetuto
        "-",          // il meno nudo
        "F25",        // non è un tasto funzione
        "F06",        // nemmeno
        "Fx",         // né questo
        "",
        "   ",
    ]
    .into_iter()
    .map(|binding| json!({"binding": binding, "out": keys::canonical(binding)}))
    .collect()
}

/// La forma piegata, con cui le due metà cercano i conflitti: `Ctrl-Tab` e
/// `Mod-Tab` sono lo stesso gesto fuori dal Mac, e un conflitto su una
/// piattaforma lo è anche per chi dichiara il tasto.
fn folded_chord_cases() -> Vec<Value> {
    [
        "Ctrl-Tab",
        "Mod-Tab",
        "Shift-Ctrl-Tab",
        "Alt-Ctrl-k d",
        "Mod-Shift-g",
        "Mod-Ctrl-k",
        "Meta-k",
    ]
    .into_iter()
    .map(|binding| json!({"binding": binding, "out": keys::folded(binding)}))
    .collect()
}

/// La sostituzione dei `{nome}` di un template (§7.4).
///
/// I due motori — `fub_abi::text::expand` e `espandi` in `i18n/strings.ts` —
/// sono la sola coppia che il repo **dichiarava** gemella senza che niente la
/// tenesse tale (difetto 0224), e i casi qui sotto sono i punti in cui due
/// motori scritti a mano si separano senza che nessuno lo veda: **cosa può
/// chiamarsi un nome** (una copia leggeva fino alla prima `}`, l'altra soltanto
/// `\w+`, quindi `{foo-bar}` era un argomento per l'una e testo per l'altra),
/// **le graffe letterali e quelle spaiate**, e **il nome che non c'è**, che
/// deve restare a vista invece di sparire.
///
/// Gli argomenti sono testo e basta: come si scrive un numero o un istante è
/// un'altra regola, che di là non esiste affatto — `ArgValue::render` col suo
/// locale — e infilarla qui vorrebbe dire pretendere dalla shell una risposta
/// che non le è mai stata chiesta.
fn expansion_cases() -> Vec<Value> {
    let locale = Locale::default();
    let cases: Vec<(&str, Vec<(&str, &str)>)> = vec![
        ("hello {name}", vec![("name", "world")]),
        ("{n} and again {n}", vec![("n", "one")]),
        // Le graffe letterali, e la letterale attaccata a un nome.
        ("{{a}}", vec![]),
        ("{{{a}}}", vec![("a", "A")]),
        // Il nome che non c'è: resta scritto com'è, graffe comprese.
        ("<{unknown}>", vec![]),
        // Le spaiate.
        ("open { and that's it", vec![]),
        ("close } and that's it", vec![]),
        ("{}", vec![]),
        // Cosa può chiamarsi un nome.
        ("{foo-bar}", vec![("foo-bar", "x")]),
        ("{città}", vec![("città", "Roma")]),
        ("{a.b}", vec![("a.b", "1")]),
        ("{ spaced }", vec![("spaced", "no")]),
        // Un'aperta dentro un nome: il nome è ciò che precede la prima chiusa.
        ("{a{b}", vec![("b", "B")]),
        // Un nome che in JavaScript è un membro di ogni oggetto.
        ("{constructor}", vec![]),
        ("nothing", vec![]),
    ];
    cases
        .into_iter()
        .map(|(template, args)| {
            let catalog = StringCatalog::new("en").with("t", template);
            let catalogs = [catalog];
            let strings = Strings::new(&catalogs, "en", &locale);
            let mut message = Message::new("t");
            let mut map = serde_json::Map::new();
            for (name, value) in &args {
                message = message.with(*name, ArgValue::Text((*value).to_string()));
                map.insert((*name).to_string(), json!(value));
            }
            json!({
                "template": template,
                "args": Value::Object(map),
                "out": strings.render(&Text::Message(message)),
            })
        })
        .collect()
}

/// La sintassi della barra di ricerca (P04): la stessa riga deve diventare la
/// stessa `QueryExpr` nella shell e nel contratto, e sbagliare nello stesso
/// punto. I casi coprono ogni ramo del linguaggio, l'Unicode (le posizioni
/// d'errore sono byte di qua e UTF-16 di là) e i valori tipizzati.
fn search_syntax_cases() -> Vec<Value> {
    [
        ("", false),
        ("rosa rossa", false),
        ("rosa ros", true),
        ("rosa ", true),
        ("\"frase esatta\" altro", false),
        ("-spine tag:#fiori", false),
        ("(città OR paese) -mare", false),
        ("a OR b OR c", false),
        (
            "tag:progetto/attivo path:Diario folder:Progetti/ ext:.md",
            false,
        ),
        (
            "path:*.canvas file:\"Città del\" content:note heading:Obiettivi",
            false,
        ),
        ("task:todo task:done match-case:API ignore-case:Api", false),
        ("comment:Anna -comment:\"da rivedere\" passo", false),
        ("/fo+\\/bar/ -/x/", false),
        (
            "[stato] [stato:attivo] [priorità:>2] [scadenza:<2026-10-01] [fatto:false]",
            false,
        ),
        ("[aliases:\"Home page\"] [n:+.5] [v:1.2.3]", false),
        // Gli spazi di Rust: U+0085 ai bordi si toglie, U+FEFF resta.
        ("[k:\u{85}true\u{85}] [\u{85}n\u{85}:>\u{85}2]", false),
        ("[\u{feff}k] line:(\u{85}rosa\u{85})", false),
        ("ore 10:30 https://esempio.it/x", false),
        (
            "line:(rosa spina) -block:\"due parole\" section:lago",
            false,
        ),
        ("città line:(rosa", false),
        ("due:2026-10-19 -due:<2026-01-01 due:>=2026-10-01", false),
        ("due:<=2026-12-31 due:>2026-01-01", false),
        ("due:domani", false),
        ("due:<", false),
        ("line:( , )", false),
        ("((a OR b) (c OR d))", false),
        ("città \"aperta", false),
        ("città /aperta", false),
        ("[città", false),
        ("(città", false),
        ("città)", false),
        ("OR città", false),
        ("città OR", false),
        ("-(città)", false),
        ("tag:", false),
        ("task:forse", false),
        ("ext:tar.gz", false),
        ("[:x]", false),
        ("[k:]", false),
        ("[k:>]", false),
        (
            "(a OR b) (c OR d) (e OR f) (g OR h) (i OR j) (k OR l)",
            false,
        ),
        // Caratteri di più byte (IMP-113): emoji, ZWJ, bandiere, accento
        // combinante e CJK restano testo, e la colonna di un guasto che li
        // segue è la stessa nelle due lingue (byte qui, UTF-16 nella shell).
        ("è 🗺", true),
        ("è🗺 (👨\u{200d}👩\u{200d}👧 OR 🇮🇹) -東京", true),
        ("caffe\u{301} \"è qui 🗺\"", false),
        ("tag:🗺 [città:🇮🇹] line:(東京 タワー)", false),
        ("🗺 è \"aperta", true),
        ("👨\u{200d}👩 (東京", false),
        ("🇮🇹 )", false),
        ("\\ * ? (", true),
    ]
    .into_iter()
    .map(|(input, typing)| (input.to_string(), typing))
    // Il tetto dei gruppi annidati: all'ultimo livello ammesso e uno oltre.
    .chain([32, 33].map(|depth| {
        let nested = format!("{}a{}", "(".repeat(depth), ")".repeat(depth));
        (nested, false)
    }))
    .map(|(input, typing)| {
        let input = input.as_str();
        let out = match fub_abi::rules::search_syntax::parse(input, typing) {
            Ok(expr) => json!({ "ok": expr }),
            Err(fault) => json!({ "fault": {
                "kind": fault.kind.label(),
                "at": byte_to_utf16(input, fault.at),
            }}),
        };
        json!({ "input": input, "typing": typing, "out": out })
    })
    .collect()
}

// ---------------------------------------------------------------------------
// I caratteri di un tema (PA T39)
// ---------------------------------------------------------------------------
//
// L'host rifiuta un manifest con una voce di `fonts` che non regge; la shell
// rifà la stessa domanda al fascio prima di scrivere una regola `@font-face`.
// Attraversa la fixture l'etichetta del guasto, come per la politica dei nomi.

/// Le voci ostili: una per ogni modo in cui due letture plausibili possono
/// dissentire. La famiglia con lo spazio doppio, le virgolette o il `;` (che
/// romperebbero la regola scritta), i 64 e 65 caratteri, una di serie con un
/// altro maiuscolo, le parole chiave; i file che non sono un asset; i pesi ai
/// bordi e quello non intero; gli stili.
fn theme_font_fault_cases() -> Vec<Value> {
    let longest = "B".repeat(64);
    let too_long = "B".repeat(65);
    let long_file = format!("fonts/{}.woff2", "f".repeat(64));
    let too_long_file = format!("fonts/{}.woff2", "f".repeat(65));
    let ok = ("Carta Serif", "fonts/carta.woff2", 400.0, "normal");
    let mut entries: Vec<(String, String, f64, String)> = Vec::new();
    let mut push = |family: &str, file: &str, weight: f64, style: &str| {
        entries.push((family.into(), file.into(), weight, style.into()));
    };
    // Le famiglie.
    for family in [
        "Carta Serif",
        "Carta-Serif 2",
        "Carta  Serif",
        " Carta",
        "Carta ",
        "Carta\"Serif",
        "Carta; src: url(x)",
        "Carta_Serif",
        "Cartà",
        "",
        longest.as_str(),
        too_long.as_str(),
        "Inter Variable",
        "inter variable",
        "IBM PLEX MONO",
        "serif",
        "Serif",
        "inherit",
        "Revert-Layer",
    ] {
        push(family, ok.1, ok.2, ok.3);
    }
    // I file.
    for file in [
        "fonts/carta-italic_2.woff2",
        long_file.as_str(),
        too_long_file.as_str(),
        "https://example.com/carta.woff2",
        "theme://acme.carta/fonts/carta.woff2",
        "../x.woff2",
        "fonts/../x.woff2",
        "fonts/sotto/x.woff2",
        "fonts/a.ttf",
        "fonts/a.WOFF2",
        "fonts/.woff2",
        "carta.woff2",
    ] {
        push(ok.0, file, ok.2, ok.3);
    }
    // I pesi e gli stili.
    for weight in [99.0, 100.0, 400.0, 900.0, 901.0, 400.5, -400.0] {
        push(ok.0, ok.1, weight, ok.3);
    }
    for style in ["normal", "italic", "oblique", "Italic", ""] {
        push(ok.0, ok.1, ok.2, style);
    }
    entries
        .into_iter()
        .map(|(family, file, weight, style)| {
            json!({
                "family": family,
                "file": file,
                "weight": weight,
                "style": style,
                "out": theme_font_fault(&family, &file, weight, &style),
            })
        })
        .collect()
}

/// I limiti e gli elenchi di nomi della regola, come valori: la shell non li
/// ricopia a mano, li confronta con questi.
fn theme_font_limit_cases() -> Vec<Value> {
    let (lightest, heaviest) = THEME_FONT_WEIGHTS;
    [
        ("fonts", json!(MAX_THEME_FONTS)),
        ("font_bytes", json!(MAX_THEME_FONT_BYTES)),
        ("font_total_bytes", json!(MAX_THEME_FONT_TOTAL_BYTES)),
        ("family_chars", json!(MAX_THEME_FONT_FAMILY)),
        ("file_name_chars", json!(MAX_THEME_FONT_FILE_NAME)),
        ("weights", json!([lightest, heaviest])),
        ("series_families", json!(SERIES_FONT_FAMILIES)),
        ("reserved_families", json!(RESERVED_FONT_FAMILIES)),
    ]
    .into_iter()
    .map(|(name, out)| json!({"name": name, "out": out}))
    .collect()
}

/// Le voci del set di icone di un tema (PA T40): i nomi ai bordi, i
/// tracciati che non sono tracciati (markup, virgolette, spazi non ASCII, un
/// `url(`), il numero di tracciati e il peso ai bordi.
fn theme_icon_fault_cases() -> Vec<Value> {
    let ok = "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14z";
    let longest = "a".repeat(64);
    let too_long = "a".repeat(65);
    let full = "M".repeat(4096);
    let over = "M".repeat(4097);
    let half = "M".repeat(2048);
    let mut entries: Vec<(String, Vec<String>)> = Vec::new();
    let mut push = |name: &str, paths: &[&str]| {
        entries.push((name.into(), paths.iter().map(|d| d.to_string()).collect()));
    };
    for name in [
        "search",
        "format-word",
        "0-day",
        "a",
        longest.as_str(),
        too_long.as_str(),
        "",
        "-search",
        "Search",
        "search_2",
        "cerca\u{300}",
        "search icon",
        "__proto__",
        "constructor",
    ] {
        push(name, &[ok]);
    }
    let path_cases: &[&[&str]] = &[
        &[],
        &[ok, ok, ok, ok, ok, ok, ok, ok],
        &[ok, ok, ok, ok, ok, ok, ok, ok, ok],
        &[""],
        &["M0 0\"/><script>alert(1)</script><path d=\""],
        &["M0 0<"],
        &["M0 0 url(#x)"],
        &["M0,0 L1e-3 2E+2z"],
        &["M0\t0\n1\r2\x0c3"],
        &["M0\x0b0"],
        &["M0\u{a0}0"],
        &["M0\u{2028}0"],
        &["M0 0&#x3c;"],
        &[full.as_str()],
        &[over.as_str()],
        &[half.as_str(), half.as_str()],
        &[half.as_str(), half.as_str(), "M"],
    ];
    for paths in path_cases {
        push("search", paths);
    }
    entries
        .into_iter()
        .map(|(name, paths)| {
            json!({
                "name": name,
                "paths": paths,
                "out": theme_icon_fault(&name, &paths),
            })
        })
        .collect()
}

/// Il file del set nel manifest: il nome giusto, il manifest, le maiuscole,
/// una cartella, un path che esce, un'altra estensione.
fn theme_icons_file_cases() -> Vec<Value> {
    let longest = format!("{}.json", "i".repeat(64));
    let too_long = format!("{}.json", "i".repeat(65));
    [
        "icons.json",
        "icone_2-fini.json",
        longest.as_str(),
        too_long.as_str(),
        "manifest.json",
        "Manifest.json",
        "Icons.json",
        "icons/set.json",
        "../icons.json",
        "theme://acme/icons.json",
        "icons.JSON",
        "icons.json5",
        ".json",
        "icons",
        "",
    ]
    .into_iter()
    .map(|file| json!({"file": file, "out": theme_icons_file_holds(file)}))
    .collect()
}

/// I limiti della regola delle icone, come valori.
fn theme_icon_limit_cases() -> Vec<Value> {
    [
        ("icons", json!(MAX_THEME_ICONS)),
        ("paths", json!(MAX_THEME_ICON_PATHS)),
        ("icon_bytes", json!(MAX_THEME_ICON_BYTES)),
        ("set_bytes", json!(MAX_THEME_ICONS_BYTES)),
        ("name_chars", json!(MAX_THEME_ICON_NAME)),
        ("file_name_chars", json!(MAX_THEME_ICONS_FILE_NAME)),
    ]
    .into_iter()
    .map(|(name, out)| json!({"name": name, "out": out}))
    .collect()
}

fn expected() -> Value {
    json!({
        "theme_font_fault": theme_font_fault_cases(),
        "theme_font_limit": theme_font_limit_cases(),
        "theme_icon_fault": theme_icon_fault_cases(),
        "theme_icons_file": theme_icons_file_cases(),
        "theme_icon_limit": theme_icon_limit_cases(),
        "search_syntax": search_syntax_cases(),
        "page_name": page_name_cases(),
        "name_fault": name_fault_cases(),
        "normalized_name": normalized_name_cases(),
        "resolution_key": resolution_key_cases(),
        "unaccented": unaccented_cases(),
        "relative_ref": relative_ref_cases(),
        "resolve_against": resolve_against_cases(),
        "task_checked": task_checked_cases(),
        "task_due": task_due_cases(),
        "due_urgency": due_urgency_cases(),
        "task_reminder": task_reminder_cases(),
        "topic_matches": topic_matches_cases(),
        "folder_contains": folder_contains_cases(),
        "folder_for_note": folder_for_note_cases(),
        "daily_folder": daily_folder_cases(),
        "mask_wants": mask_wants_cases(),
        "scan_tags": scan_tags_cases(),
        "canonical_chord": canonical_chord_cases(),
        "folded_chord": folded_chord_cases(),
        "byte_to_utf16": offset_cases(true),
        "expansion": expansion_cases(),
        "utf16_to_byte": offset_cases(false),
    })
}

fn fixture_path() -> std::path::PathBuf {
    std::path::PathBuf::from(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../apps/client/src/__fixtures__/rules-samples.json"
    ))
}

#[test]
fn rules_fixture_is_in_sync_with_the_rust_rules() {
    let expected = expected();
    let path = fixture_path();

    // Rigenerazione esplicita: `UPDATE_MIRROR=1 cargo test -p fub-abi --test
    // rules_mirror`. Fuori da quel caso il test non scrive mai nulla.
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).expect("creates the fixture folder");
        }
        let mut json = serde_json::to_string_pretty(&expected).expect("pretty");
        json.push('\n');
        std::fs::write(&path, json).expect("writes the fixture");
        return;
    }

    let committed = std::fs::read_to_string(&path).unwrap_or_else(|and| {
        panic!(
            "rules fixture missing ({}): {and}. Regenerate with \
             `UPDATE_MIRROR=1 cargo test -p fub-abi --test rules_mirror`.",
            path.display()
        )
    });
    let committed: Value = serde_json::from_str(&committed).expect("valid JSON fixture");

    assert_eq!(
        committed, expected,
        "the rules fixture is stale: a Rust rule changed without regenerating it. \
         Regenerate with `UPDATE_MIRROR=1 cargo test -p fub-abi --test \
         rules_mirror`, then update the TypeScript twin until \
         `rules-mirror.test.ts` turns green."
    );
}

/// Il test del test: una fixture di casi che non distinguono niente non
/// presidierebbe niente.
///
/// Per ogni regola con esito booleano servono entrambi gli esiti, e per le
/// altre almeno due risposte diverse: se domani qualcuno potasse i casi ostili
/// lasciando solo quelli facili, la fixture resterebbe verde mentre le due
/// implementazioni divergono sul resto.
#[test]
fn every_rule_has_cases_that_disagree_with_each_other() {
    let fixture = expected();
    for (rule, cases) in fixture.as_object().expect("object") {
        let cases = cases.as_array().expect("array of cases");
        assert!(cases.len() >= 2, "`{rule}` has fewer than two cases");
        let distinct: std::collections::BTreeSet<String> =
            cases.iter().map(|c| c["out"].to_string()).collect();
        assert!(
            distinct.len() >= 2,
            "`{rule}`: all cases yield the same response ({distinct:?}), \
             so the fixture does not distinguish two different implementations"
        );
    }
}
