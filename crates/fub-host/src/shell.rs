//! **I comandi della shell, dichiarati di qua** (§16.3).
//!
//! La shell ha un registro di comandi suo — «passa a Lettura», «apri il
//! pannello dei file», «apri un vault» — e sono comandi veri: hanno un id, un
//! titolo, una descrizione e un accordo, e la palette e la tastiera li leggono
//! insieme a quelli del kernel ([0077](../../../docs/decisions/README.md)).
//! Ciò che li distingue è **chi li esegue**: `run()` nella webview, non
//! `invoke_command` di qua. Per questo non sono un [`CommandProvider`] e non
//! entrano nel registro del kernel — un comando che il kernel elenca e non sa
//! invocare sarebbe una bugia dentro il registro.
//!
//! [`CommandProvider`]: fub_abi::traits::CommandProvider
//!
//! # Cosa sta qui, e cosa resta di là
//!
//! Qui stanno **gli id e gli accordi dichiarati**, e nient'altro. Il titolo e la
//! descrizione restano nel catalogo della shell, perché la frase la localizza
//! chi l'ha scritta ([0040](../../../docs/decisions/0192-impostazioni-locale-e-temi.md)) e chi
//! ha scritto «Apri il pannello dei file» è la shell: portarne una copia qui
//! vorrebbe dire trentaquattro stringhe tradotte due volte, e la seconda
//! copia falsa al primo ritocco.
//!
//! Ne segue l'etichetta delle spec qui sotto, che è **l'id nudo**. È la stessa
//! forma delle chiavi di permesso (§23.17) e per una ragione parente: chi
//! disegna la riga sa dire il nome del comando meglio di chi la dichiara, e
//! l'etichetta serve a chi elenca le impostazioni **senza** la shell davanti —
//! lì un id dice qual è il comando, una frase inventata qui no.
//!
//! # Perché gli accordi stanno in Rust e la shell li riceve generati
//!
//! Perché un conflitto di scorciatoie non è una proprietà di un comando: è una
//! proprietà della **coppia**, e i due registri si incontravano solo dentro
//! l'app in esecuzione — `Mod-Shift-f` è stato dichiarato due volte, dal kernel
//! per `search.open` e dalla shell per il pannello della ricerca, e la shell ha
//! eseguito per mesi quello sbagliato senza che niente diventasse rosso
//! ([0081](../../../docs/decisions/0185-capability-un-solo-guard.md)). La
//! 0081 aveva messo la tabella degli accordi di shell in un modulo TypeScript e
//! li aveva fatti incontrare in un banco di là; da questa voce la tabella è
//! **una sola**, sta qui, e di là arriva emessa
//! (`apps/client/src/ui/shell-keys.generated.ts`). Così la domanda sui due registri
//! insieme si può porre anche di qua, dove il registro del kernel è in casa.
//!
//! Che la tabella resti **completa** non è una convenzione da ricordare: di là
//! `ShellCommandId` è una chiave del generato, quindi un comando di shell che
//! non compaia qui non compila.

use fub_abi::settings::{SettingKind, SettingSpec};

/// Gli accordi suggeriti per i comandi della shell, id → accordo.
///
/// `None` per un comando che non ne vuole: sta comunque in tabella, perché
/// l'elenco è quello dei **comandi** di shell e non quello delle scorciatoie —
/// e un comando che domani ne acquista una deve cambiare questa riga, dove il
/// presidio guarda, non una riga in mezzo a un pannello.
///
/// L'ordine è quello in cui la shell li mostra, non alfabetico: è l'ordine in
/// cui li leggerà chi apre la scheda delle scorciatoie.
pub const SHELL_COMMANDS: &[(&str, Option<&str>)] = &[
    ("shell.vault.open", Some("Mod-Shift-o")),
    ("shell.palette", Some("Mod-Shift-p")),
    ("shell.panel.files", Some("Mod-Shift-e")),
    // Mostra nell'albero il documento attivo. **Senza accordo**: è un gesto di
    // orientamento raro, e `Mod-Shift-e` porta già l'albero sotto gli occhi.
    ("shell.explorer.reveal", None),
    ("shell.explorer.reveal_attachments", None),
    ("shell.explorer.filter", None),
    // Rinomina e cestina la voce dell'albero col fuoco, o la nota attiva.
    // **Senza accordo**: dentro l'albero li prendono F2 e Canc, tasti nudi
    // della sua keymap locale che un accordo globale non può essere; fuori,
    // cestinare è un gesto distruttivo che un tasto premuto per sbaglio non
    // deve poter fare.
    ("shell.explorer.rename", None),
    ("shell.explorer.trash", None),
    // Comprimi o espandi ogni cartella dell'albero. **Senza accordo**: sono
    // gesti d'ordine, non di scrittura, e la palette li trova per nome.
    ("shell.explorer.collapse_all", None),
    ("shell.explorer.expand_all", None),
    // Ordine dell'albero: a mano, per nome (A–Z, Z–A), per data di modifica.
    ("shell.explorer.sort.manual", None),
    ("shell.explorer.sort.name_asc", None),
    ("shell.explorer.sort.name_desc", None),
    ("shell.explorer.sort.modified_new", None),
    ("shell.explorer.sort.modified_old", None),
    // L'accordo che era conteso. Lo tiene la shell: qui il gesto è completo —
    // si preme e la ricerca è sotto gli occhi — mentre di là serviva compilare
    // un parametro obbligatorio prima di vedere qualcosa (0081).
    ("shell.panel.search", Some("Mod-Shift-f")),
    // Alterna Lettura e l'ultima modalità di scrittura del riquadro.
    ("shell.mode.reading", Some("Mod-e")),
    // **Senza accordo**: `Mod-Shift-l` dentro l'editor è di CodeMirror
    // (`selectSelectionMatches`) e vinceva sempre; `Mod-e` alterna già.
    ("shell.mode.live", None),
    ("shell.mode.source", None),
    // I Blocchi di una nota (N13), che oggi sono dentro Scrittura: il comando
    // porta a Scrittura («Passa a Scrittura (era Blocchi)») e c'è soltanto dove
    // una superficie dichiara `blocks` fra i suoi id (anche di prima,
    // `formerIds`). L'id e l'accordo restano, perché restino le scorciatoie
    // della persona. `Mod-Shift-b` era libero; `Mod-Alt-b` è la barra laterale.
    ("shell.mode.blocks", Some("Mod-Shift-b")),
    // Apre la linguetta attiva nella vista sorgente che la sua superficie
    // dichiara (un disegno come testo SVG, ADR 0203), lì o in un riquadro
    // nuovo accanto, e ne torna. **Senza accordo**: il gesto serve a capire
    // cosa c'è scritto sotto una resa, o a scriverlo mentre la resa resta
    // accanto, non si ripete mentre si lavora, e i comandi esistono soltanto
    // dove una superficie offre la vista; nella palette e nel menu del
    // riquadro li trova chi li cerca.
    ("shell.doc.source.open", None),
    ("shell.doc.source.side", None),
    ("shell.doc.source.close", None),
    // Esporta la linguetta attiva in uno dei formati che la sua superficie
    // offre: un disegno in PNG o in PDF, le annotazioni di un PDF nel PDF
    // annotato o in quello redatto. **Senza accordo**: si fa alla fine di un
    // lavoro e non mentre si lavora, e il comando c'è soltanto dove la
    // superficie dichiara un export.
    ("shell.doc.export", None),
    // Apre lo spazio «Esporta in PDF» della nota (E28): le pagine come
    // usciranno, con le regolazioni accanto. **Senza accordo**, come
    // «Esporta…»; nel menu «…» del riquadro sta accanto a «Stampa».
    ("shell.doc.export_pdf", None),
    // Il link al titolo o al paragrafo sotto il cursore. **Senza accordo**:
    // si usa ogni tanto, e lo si cerca dalla palette.
    ("shell.doc.copy_anchor_link", None),
    // La sessione live di un disegno (ADR 0205): avviarla col QR, riaprirne
    // il pannello, terminarla. **Senza accordo**: si avvia una volta per
    // lezione o riunione, e terminarla con un tasto premuto per sbaglio
    // staccherebbe il tablet a metà di un tratto.
    ("shell.live.start", None),
    ("shell.live.show", None),
    ("shell.live.stop", None),
    ("shell.pane.split.right", Some("Mod-\\")),
    // **Senza accordo**: `Mod-Shift-\` dentro l'editor è
    // `cursorMatchingBracket`, e lo split non partiva mai mentre si scriveva.
    ("shell.pane.split.down", None),
    ("shell.pane.close", Some("Mod-Shift-w")),
    ("shell.tab.close", Some("Mod-w")),
    ("shell.doc.search", Some("Mod-f")),
    // Il quick switcher (§21.5). `Mod-o` è quello di Obsidian, ed è la ragione
    // per cui non è `Mod-p` come in un editor di codice: chi arriva da lì ha
    // `Mod-Shift-o` già occupato da «apri vault» e le due `o` restano vicine.
    ("shell.switcher", Some("Mod-o")),
    // Cancellare le ricerche e le note recenti (§21.7). **Senza accordo**, e non
    // per mancanza di tasti liberi: è un gesto distruttivo che non si annulla —
    // la memoria cancellata non torna — e un tasto premuto per sbaglio è
    // esattamente il modo in cui succederebbe. Si cerca nella palette, dove per
    // arrivarci bisogna averlo scritto.
    ("shell.history.clear", None),
    // Le due vie d'uscita da un conflitto di salvataggio (§18.1). **Senza
    // accordo**, e per la ragione di `shell.history.clear` più una sua: sono i
    // due gesti in cui l'utente sceglie quale testo perdere, e un tasto premuto
    // per sbaglio sceglierebbe al posto suo.
    ("shell.doc.conflict.mine", None),
    ("shell.doc.conflict.theirs", None),
    ("shell.tab.pin", None),
    ("shell.tab.unpin", None),
    // Spostano la scheda col fuoco della tastiera, o l'attiva: lungo la
    // striscia, e nel riquadro prima o dopo. La famiglia di `Mod-PageUp/Down`
    // (`shell.tab.previous/next`), come nei browser: non le frecce, che dentro
    // l'editor sono di CodeMirror (`Alt-Shift-↑/↓` copiano la riga) e in un
    // campo di testo muovono il cursore.
    ("shell.tab.move.left", Some("Mod-Shift-PageUp")),
    ("shell.tab.move.right", Some("Mod-Shift-PageDown")),
    ("shell.tab.move.pane.previous", Some("Mod-Alt-PageUp")),
    ("shell.tab.move.pane.next", Some("Mod-Alt-PageDown")),
    ("shell.tab.close.others", None),
    ("shell.tab.close.unpinned", None),
    // `Alt-←/→`, come nei browser e nei file manager. Fuori dall'editor
    // (esplora, lettura, toolbar) cambiano nota; dentro l'editor vince
    // CodeMirror col salto di sintassi (salto di parola su macOS), e lì
    // restano i tasti laterali del mouse e i bottoni della toolbar. Non
    // `Mod-Alt-←/→`, che nelle tabelle muovono le colonne, né `Mod-Alt-[`,
    // che sulle tastiere italiane è AltGr con la parentesi.
    ("shell.pane.back", Some("Alt-ArrowLeft")),
    ("shell.pane.forward", Some("Alt-ArrowRight")),
    ("shell.pane.link", None),
    ("shell.pane.unlink", None),
    ("shell.pane.reading.beside", None),
    ("shell.bookmarks.toggle", None),
    ("shell.bookmarks.save", None),
    ("shell.bookmarks.open", None),
    ("shell.bookmarks.group", None),
    // Mostra o nasconde il pannello dei workspace, come i segnalibri.
    ("shell.workspace.toggle", None),
    ("shell.workspace.save", None),
    ("shell.workspace.load", None),
    ("shell.workspace.update", None),
    ("shell.workspace.rename", None),
    ("shell.workspace.delete", None),
    ("shell.preview.show", None),
    ("shell.preview.hide", None),
    // Il salvataggio è automatico; `Mod-s` svuota subito la coda e riprova
    // dopo un guasto, il gesto che le dita fanno comunque.
    ("shell.doc.save", Some("Mod-s")),
    ("shell.note.new", Some("Mod-n")),
    // Fa un disegno nuovo da un file di Excalidraw o di draw.io scelto dal
    // disco. **Senza accordo**: si fa una volta per file, non mentre si
    // lavora, e il comando c'è soltanto dove il kernel sa fare disegni.
    ("shell.draw.import", None),
    ("shell.settings", Some("Mod-,")),
    // Il correttore dalla palette: il suo interruttore nella pagina
    // «Componenti» e la lingua del testo nelle impostazioni. **Senza
    // accordo**: si cercano per nome, e si usano di rado.
    ("shell.proof.component", None),
    ("shell.proof.language", None),
    // I pannelli laterali si mostrano e si nascondono; a finestra stretta
    // aprono il cassetto invece di restare irraggiungibili.
    ("shell.sidebar.toggle", Some("Mod-Alt-b")),
    ("shell.inspector.toggle", Some("Mod-Alt-i")),
    ("shell.tab.reopen", Some("Mod-Shift-t")),
    ("shell.tab.next", Some("Mod-PageDown")),
    ("shell.tab.previous", Some("Mod-PageUp")),
    // In ordine d'uso, come Obsidian: tenendo giù il modificatore si scende.
    ("shell.tab.recent", Some("Ctrl-Tab")),
    ("shell.tab.recent.back", Some("Ctrl-Shift-Tab")),
    // La scheda per posizione, come nei browser: `Mod-1…8` la n-esima,
    // `Mod-9` l'ultima. Un editor che usa lo stesso accordo (la maschera del
    // disegno, `Mod-7`) lo tiene, perché la shell cede all'evento già preso.
    ("shell.tab.go.1", Some("Mod-1")),
    ("shell.tab.go.2", Some("Mod-2")),
    ("shell.tab.go.3", Some("Mod-3")),
    ("shell.tab.go.4", Some("Mod-4")),
    ("shell.tab.go.5", Some("Mod-5")),
    ("shell.tab.go.6", Some("Mod-6")),
    ("shell.tab.go.7", Some("Mod-7")),
    ("shell.tab.go.8", Some("Mod-8")),
    ("shell.tab.go.last", Some("Mod-9")),
    // Piega e apre tutti i titoli e le liste della nota col fuoco, o un
    // livello alla volta.
    ("shell.fold.all", None),
    ("shell.unfold.all", None),
    ("shell.fold.more", None),
    ("shell.fold.less", None),
    ("shell.fold.properties", None),
    ("shell.zoom.in", Some("Mod-=")),
    ("shell.zoom.out", Some("Mod--")),
    ("shell.zoom.reset", Some("Mod-0")),
    // La scrittura senza cornice: via pannelli, rail e toolbar.
    ("shell.focus.toggle", None),
    // La barra di formato (`editor.toolbar`): nascosta, o l'ultima forma
    // visibile.
    ("shell.toolbar.toggle", None),
    // Maniglie e selezione dei blocchi (`editor.blocks`), come la voce del
    // menu «…» della pagina. **Senza accordo**: si cambia una volta, come una
    // preferenza, non cento volte al giorno.
    ("shell.blocks.toggle", None),
    // «Commenta la selezione», dal lanciatore come nel prototipo. **Senza
    // accordo**: Ctrl Alt M è già della keymap dell'editor, che lo prende
    // prima della shell.
    ("shell.comment.selection", None),
    // «Modifica la formula» del cursore nel campo visuale. **Senza accordo**
    // per la stessa ragione: Ctrl Alt X è della keymap dell'editor.
    ("shell.formula.edit", None),
    // Lo spazio dell'interfaccia (`chrome.compactness`), un passo alla volta
    // come lo zoom: più compatta lascia più posto al foglio. **Senza accordo**:
    // `Mod-=` e `Mod--` sono dello zoom, e un gesto che si fa quando si cambia
    // schermo non ne merita uno suo.
    ("shell.chrome.compact.more", None),
    ("shell.chrome.compact.less", None),
    ("shell.chrome.compact.reset", None),
    // Passa all'altra luce. **Senza accordo**: il bottone sta sempre in vista.
    ("shell.light.toggle", None),
    // I modi del lanciatore che non avevano già un gesto: «apri» resta
    // `shell.switcher` e «comanda» resta `shell.palette`, coi loro accordi.
    // **Senza accordo**: dentro il lanciatore ognuno ha il suo prefisso (`?`,
    // `@`, `#`, `:`), e da fuori ci si arriva dai due che l'accordo ce l'hanno.
    ("shell.launcher.search", None),
    ("shell.launcher.headings", None),
    ("shell.launcher.tags", None),
    ("shell.launcher.line", None),
    ("shell.launcher.templates", None),
    // L'aiuto dei tasti («Che cosa posso fare qui?»), il bottone «?» del
    // binario. **Senza accordo**: dal lanciatore ci si arriva col prefisso `?`.
    ("shell.launcher.help", None),
    // Il fuoco da un foglio a quello che gli sta accanto, per direzione.
    // **Senza accordo**: `Mod-Alt-frecce` è preso da più di un sistema, e chi
    // divide spesso se ne sceglie uno dalle scorciatoie.
    ("shell.pane.focus.left", None),
    ("shell.pane.focus.right", None),
    ("shell.pane.focus.up", None),
    ("shell.pane.focus.down", None),
    // Il fuoco da una zona della finestra alla seguente, come in Office: la
    // barra del documento, il foglio, il pannello, la banda. F6 non scrive e
    // nessun editor lo usa, quindi vale anche dentro il testo.
    ("shell.zone.next", Some("F6")),
    ("shell.zone.prev", Some("Shift-F6")),
    // Alterna Esplora e Modifica sul grafo montato. **Senza accordo**: nella
    // cornice c'è già il selettore, e dalla palette si chiama per nome.
    ("shell.graph.mode", None),
    // Sceglie la nota di arrivo e accende la strada più corta nel grafo.
    // **Senza accordo**: si lancia dalla palette o dal grafo locale.
    ("shell.graph.path", None),
    // Salta a ciò che vedi (`piano/cornice-impostazioni`, T5).
    ("shell.jump", Some("Alt-j")),
];

/// Le chiavi di configurazione che hanno un gesto loro, e che nel form generico
/// delle impostazioni sarebbero un campo da non toccare a mano.
///
/// Stanno qui e non in un pannello della shell per la ragione degli accordi:
/// alcune sono di chi le dichiara (i tipi delle proprietà sono del kernel, e li
/// disegna il pannello Proprietà), e la shell le riceve generate
/// (`apps/client/src/ui/shell-ids.generated.ts`) invece di scriverne l'id per
/// letterale. Un rename del proprietario non compila finché questa riga non lo
/// segue.
pub const SETTINGS_WITH_THEIR_OWN_GESTURE: &[&str] = &[
    // La versione del formato dell'interfaccia.
    crate::settings::CHROME_SCHEMA,
    // La scheda Componenti.
    crate::settings::PLUGINS_DISABLED,
    crate::settings::COMPONENTS_OFF,
    crate::settings::COMPONENTS_KEPT,
    crate::settings::COMPONENTS_WAITING,
    crate::settings::COMPONENTS_PROFILE,
    // Ordine e icone nascoste si gestiscono dalla barra laterale.
    crate::settings::CHROME_RAIL_ORDER,
    crate::settings::CHROME_RAIL_HIDDEN,
    // Il pannello Proprietà.
    fub_kernel::properties::TYPES,
    // Il catalogo dei temi.
    crate::settings::APPEARANCE_THEME_ID,
    // La barra di formato accesa o spenta di un Fub di prima: si legge come
    // `editor.toolbar` = `nascosta` finché quella non c'è, e la sceglie
    // `editor.toolbar` nel modulo, una fonte sola.
    crate::settings::CHROME_FORMATBAR_VISIBLE,
    // «Collega una cartella…» e «Scollega», in Aspetto: il percorso lo dà
    // solo la finestra nativa.
    crate::settings::DEVELOPER_THEME_FOLDER,
    // Lo spazio di lavoro del disegno e gli spazi salvati: si scelgono e si
    // gestiscono dalla banda del disegno (T7). Sono le chiavi di
    // `fub_features::DRAW_WORKSPACE_KEY` e `DRAW_WORKSPACES_KEY`; il test
    // `shell_ids_mirror` controlla che restino uguali.
    "draw.workspace",
    "draw.workspaces",
    // I tasti del Disegno completo: si cambiano nella sezione «Disegno
    // completo» di Impostazioni › Scorciatoie, non come un testo JSON nel
    // form (`fub_features::DRAW_KEYS_KEY`, stesso test).
    "draw.keys",
    // Le preferenze del motore del disegno: si cambiano nella sezione
    // «Motore del disegno» di Impostazioni › Disegni, costruita dal motore
    // (`fub_features::DRAW_ENGINE_PREFS_KEY`, stesso test).
    "draw.motore",
];

/// Il job il cui esito, quando riesce, può portare gli artefatti di un export
/// da posare dove sceglie l'utente: import ed export passano dallo stesso job, e
/// l'esito dell'export si riconosce dagli `artifacts` di un
/// [`ExportReport`](fub_abi::transfer::ExportReport).
pub const ARTIFACT_JOB: &str = fub_importers::transfer_commands::TRANSFER_JOB;

/// Il comando che accoda un export registrato: la shell lo chiede per gli
/// export che una superficie offre, e l'esito torna come quello di
/// [`ARTIFACT_JOB`].
pub const EXPORT_COMMAND: &str = fub_importers::transfer_commands::EXPORT_RUN;

/// Il job che indicizza il vault quando si apre: nessuno l'ha chiesto con un
/// gesto, quindi la shell non ne annuncia la fine riuscita (un fallimento sì)
/// e la sua riga ha un nome suo invece dell'ultimo percorso letto.
pub const INDEX_JOB: &str = fub_kernel::INDEX_JOB;

/// Le impostazioni `keys.shell.*`, una per comando di shell (§16.3).
///
/// **Di macchina**, e non è un'eccezione appiccicata: è la regola che questa
/// voce ha trovato — *lo scope di una chiave segue la vita di ciò che la
/// dichiara*. Un comando del kernel esiste finché un vault è montato, quindi la
/// sua chiave sta nel vault e viaggia con lui (§23.13). Un comando della shell
/// esiste finché l'app è aperta, e `shell.vault.open` è il comando che esiste
/// **prima** di ogni vault: una sua chiave di vault nascerebbe solo dopo che un
/// vault è aperto — cioè quando serve meno — e vivrebbe dentro il vault che
/// serve ad aprire.
///
/// Il default è l'accordo dichiarato, come per le chiavi dei comandi del kernel
/// (`Workspace::keybinding_specs`), e ne segue la stessa proprietà: il valore
/// *efficace* della chiave **è** la scorciatoia, sempre, quindi a valle non
/// serve nessuna regola di fusione.
///
/// **Nessun gruppo**, e nessuna descrizione: la scheda delle scorciatoie le
/// raggruppa per conto suo e ci scrive sopra il titolo del comando, che è
/// l'unica cosa che di là si sa dire e di qua no.
pub fn shell_keybinding_specs() -> Vec<SettingSpec> {
    SHELL_COMMANDS
        .iter()
        .map(|(id, chord)| {
            SettingSpec::new(
                fub_abi::settings::keybinding_key(id),
                (*id).to_string(),
                SettingKind::Text {
                    default: chord.unwrap_or_default().to_string(),
                },
            )
            .for_machine()
        })
        .collect()
}
