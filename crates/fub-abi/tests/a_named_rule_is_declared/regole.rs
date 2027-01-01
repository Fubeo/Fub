//! L'allowlist di `a_named_rule_is_declared.rs`: le regole di identità di un
//! nome che esistono, con la famiglia e la ragione. È una tabella sola, in due
//! file per il tetto delle righe: questo ha la prima metà, `regole_seguito.rs`
//! il resto, nello stesso ordine.

use super::*;

/// Le regole di identità di un nome che esistono, con la famiglia e la ragione.
///
/// La chiave è `percorso/del/file.rs::funzione`. Si controlla in **tutte e due
/// le direzioni**: una funzione che compare nei sorgenti e non è qui è rossa, e
/// una riga che non corrisponde più a niente è rossa anche lei — un'allowlist
/// che resta lunga mentre il codice si accorcia smette di essere una fotografia
/// e diventa un ricordo (è la lezione di `un_lucchetto_solo.rs`).
///
/// **La ragione dice perché quella regola diverge dalle altre della sua
/// famiglia.** Dove è già scritta nel sorgente, è citata invece che riscritta:
/// una seconda stesura è una seconda regola, e questo banco esiste per contarle.
pub(super) fn rules() -> BTreeMap<&'static str, (Family, &'static str)> {
    let mut rules = BTreeMap::from([
        // -- CasoContestuale: la piegatura di riferimento ------------------
        (
            "crates/fub-abi/src/rules/path.rs::resolution_key",
            (
                Family::ContextualCase,
                "non diverge: è l'origine. «Unico punto di normalizzazione. Chi confronta due \
                 nomi di documento … deve passare da qui» (path.rs). Ogni altra riga di questa \
                 tabella si giudica rispetto a lei.",
            ),
        ),
        (
            "crates/fub-abi/src/model.rs::canonical_tag",
            (
                Family::ContextualCase,
                "non diverge da `resolution_key` sul terreno — compone con `composed` come lei — \
                 ma sul dominio: un tag non è un path e non passa dalla risoluzione, quindi la \
                 regola resta sua e la sua gerarchia la decide `rules/tag.rs`.",
            ),
        ),
        (
            "crates/fub-abi/src/model.rs::canonical_anchor",
            (
                Family::ContextualCase,
                "come `canonical_tag`, e compone come lei. Diverge da lei per il solo fatto che \
                 un'ancora non ha gerarchia, e per la regola di validità che le sta accanto \
                 (`valid_anchor`), che a un nome di tag non si applica.",
            ),
        ),
        (
            "crates/fub-features/src/template/marks.rs::normalized",
            (
                Family::ContextualCase,
                "confronta il valore di una proprietà con i segni di modello che l'utente ha \
                 scritto in `template.marks` (di serie «modello, template»): non è un nome di \
                 documento né un tag canonico — il valore può essere testo, tag con `#` o voce \
                 di un elenco — quindi non passa da `resolution_key` né da `canonical_tag`, ma \
                 piega come loro perché «Modello» e «modello» sono lo stesso segno.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/properties.rs::contains",
            (
                Family::ContextualCase,
                "confronta due valori di proprietà, non due nomi di file: piega entrambi i capi \
                 perché «chi filtra a mano non ricorda come aveva scritto il tag» \
                 (properties.rs), e la NFC non le serve perché nessuno dei due capi è un path.",
            ),
        ),
        (
            "crates/fub-features/src/base/filter_values.rs::contains",
            (
                Family::ContextualCase,
                "è `rules/properties.rs::contains` detta sul valore valutato di una Base \
                 (`BaseValue`), che non è un `PropertyValue` e non passa da quella funzione: \
                 piega i due capi allo stesso modo perché `[stato:arrivata]` nella ricerca e \
                 «stato contiene arrivata» nel filtro di una Base trovino le stesse note.",
            ),
        ),
        (
            "crates/fub-features/src/tags.rs::matches_case_insensitive",
            (
                Family::ContextualCase,
                "ha due corsie e la lenta è questa: la ragione è scritta per intero sopra la \
                 funzione, ed è la sola riga del repo che spiega perché la corsia ASCII non è \
                 sempre lecita — «la corsia veloce vale solo dove è dimostrabilmente la stessa \
                 risposta». È il criterio di questa tabella.",
            ),
        ),
        (
            "crates/fub-features/src/tags.rs::build_tags_view",
            (
                Family::ContextualCase,
                "non è una regola di confronto: prepara l'ago **una volta** perché \
                 `matches_case_insensitive` lo riceve già minuscolo. Diverge perché piega un \
                 solo capo, e il contratto di quel capo sta nella riga di doc della funzione che \
                 lo consuma.",
            ),
        ),
        (
            "crates/fub-features/src/outline.rs::kept_by",
            (
                Family::ContextualCase,
                "filtra i titoli del pannello Struttura col testo che l'utente scrive nel campo: \
                 cerca una sottostringa in un titolo, non stabilisce l'identità di un nome. \
                 Piega filtro e titolo perché la grafia del filtro non cambi i titoli che \
                 restano, come la ricerca nelle celle di un foglio.",
            ),
        ),
        (
            "crates/fub-abi/src/custom.rs::claims",
            (
                Family::ContextualCase,
                "l'identità qui non è un nome di file ma la **chiave di contesa** fra due regole \
                 di sintassi sullo stesso formato: l'info string di un fence è scritta \
                 dall'autore della nota, e `RUST` e `rust` sono la stessa rivendicazione.",
            ),
        ),
        (
            "crates/fub-kernel/src/syntax.rs::apply",
            (
                Family::ContextualCase,
                "è il lato lettura di `custom.rs::claims` e deve piegare **come lei**, o una \
                 regola registrata come `Rust` non aggancerebbe mai il fence che ha rivendicato. \
                 La divergenza qui sarebbe il difetto, non la coincidenza.",
            ),
        ),
        (
            "crates/fub-kernel/src/syntax.rs::fence_rule",
            (
                Family::ContextualCase,
                "l'altro capo di `apply`: piega ciò che sta nel documento, mentre `apply` piega \
                 ciò che sta nella regola. Sono due stringhe diverse e una sola risposta, ed è \
                 per questo che non si possono scrivere in due modi.",
            ),
        ),
        (
            "crates/fub-kernel/src/registry.rs::checked_extensions",
            (
                Family::ContextualCase,
                "l'identità di un'estensione nel registro è full-Unicode e non ASCII, e diverge \
                 apposta da `rules/media.rs`: qui l'estensione arriva dal **descrittore di un \
                 provider**, che è testo di terzi, non dal nome di un file del vault. È la piega \
                 di `register`.",
            ),
        ),
        (
            "crates/fub-kernel/src/registry.rs::replace",
            (
                Family::ContextualCase,
                "è la sostituzione intenzionale nella stessa mappa di `register`: riceve lo \
                 stesso descrittore e deve piegare le estensioni nello stesso modo, o registrare \
                 e sostituire darebbero identità diverse alla stessa estensione.",
            ),
        ),
        (
            "crates/fub-kernel/src/registry.rs::provider_arc_for_ext",
            (
                Family::ContextualCase,
                "è lo stesso lookup di `provider_for_ext`, ma rende un `Arc` perché la callback \
                 possa essere invocata dopo aver rilasciato il workspace. La forma di ownership \
                 non può cambiare l'identità dell'estensione che sceglie il provider.",
            ),
        ),
        (
            "crates/fub-kernel/src/registry.rs::descriptor_for_ext",
            (
                Family::ContextualCase,
                "legge il descrittore congelato della stessa registrazione: deve risolvere le \
                 stesse chiavi di `provider_for_ext` e `provider_arc_for_ext`, o metadati e \
                 callback potrebbero attribuire la stessa estensione a provider diversi.",
            ),
        ),
        (
            "crates/fub-kernel/src/registry.rs::capabilities_for_ext",
            (
                Family::ContextualCase,
                "legge le capacità congelate accanto al descrittore: deve risolvere la stessa \
                 estensione di `descriptor_for_ext`, o il provider selezionato e le forme \
                 sintattiche dichiarate per quel documento potrebbero divergere.",
            ),
        ),
        (
            "crates/fub-motori/src/registro.rs::normale",
            (
                Family::ContextualCase,
                "è la chiave delle estensioni nel registro dei motori: piega in minuscolo \
                 full-Unicode come `checked_extensions`, perché `scalda_per` deve accendere il \
                 motore del provider che il registro dei formati sceglie per la stessa \
                 estensione. Toglie in più il punto davanti, perché chi chiama passa anche \
                 l'estensione scritta come nel nome di un file.",
            ),
        ),
        (
            "crates/fub-kernel/src/registry.rs::provider_for_ext",
            (
                Family::ContextualCase,
                "la lettura della stessa mappa. Le tre righe di `registry.rs` sono una regola \
                 sola scritta nei tre punti in cui la chiave si costruisce, ed è il caso in cui \
                 il conto pretende che restino uguali.",
            ),
        ),
        (
            "crates/fub-kernel/src/registry.rs::default_extension",
            (
                Family::ContextualCase,
                "non interroga la mappa — «non si guarda `by_ext`, che è una mappa e non ha un \
                 primo» (registry.rs) — ma deve rendere l'estensione nella stessa forma, perché \
                 è quella con cui una nota nuova nascerà e verrà poi ricercata.",
            ),
        ),
        (
            "crates/fub-kernel/src/graph.rs::new",
            (
                Family::ContextualCase,
                "`ProseFormats::new` riceve le chiavi di `registry.rs` (`prose_formats`) e le \
                 piega come lei: l'insieme dei formati di prosa è una vista della stessa mappa, \
                 e una piegatura diversa farebbe vincere lo spareggio a un formato che il \
                 registro non riconosce per quell'estensione.",
            ),
        ),
        (
            "crates/fub-kernel/src/graph.rs::names",
            (
                Family::ContextualCase,
                "l'altro capo di `ProseFormats::new`: piega l'estensione del path del vault per \
                 confrontarla con l'insieme. Deve piegare come `documents.rs::extension_of`, \
                 perché lo spareggio fra omonimi deve scegliere il documento che il registro \
                 saprebbe parsare come prosa.",
            ),
        ),
        (
            "crates/fub-kernel/src/documents.rs::extension_in",
            (
                Family::ContextualCase,
                "è la chiave con cui il kernel interroga `registry.rs` (`extension_of`), e piega \
                 come lui per costruzione. Diverge da `media.rs::kind_of`, che sulla stessa \
                 estensione è ASCII, perché quella risponde a «che specie di file è» e questa a \
                 «chi lo sa parsare». È anche il «tipo» con cui lo stesso contenuto (T101) confronta due nomi del vault fra \
                 loro: l'estensione grezza, piegata in minuscolo e confrontata uguale, senza \
                 interrogare il registro. `.md` e `.markdown` sono quindi due tipi, anche se il \
                 registro li servisse con lo stesso formato: è prudente di proposito, perché \
                 riusare un file non deve cambiare l'estensione del collegamento che lo nomina. \
                 Prende l'estensione del solo nome, come `media.rs`, perché un file senza \
                 estensione in una cartella col punto non diventi un tipo.",
            ),
        ),
        (
            "crates/fub-abi/src/transfer.rs::extension",
            (
                Family::ContextualCase,
                "l'estensione di un file **in arrivo da fuori**, che sceglie il provider \
                 d'import: sta dal lato di `registry.rs` e non da quello di `media.rs`, per la \
                 stessa ragione.",
            ),
        ),
        (
            "crates/fub-sdk/src/testing/mod.rs::format_of",
            (
                Family::ContextualCase,
                "`MemoryHost` deve rispondere **come il kernel**, o un plugin provato contro di \
                 lui passerebbe nel banco e fallirebbe nell'app: la sua divergenza sarebbe una \
                 conformità falsa.",
            ),
        ),
        (
            "crates/fub-format-markdown/src/parse.rs::convert_block",
            (
                Family::ContextualCase,
                "non piega un nome scritto da qualcuno: piega il `Debug` di un enum di `comrak` \
                 (`Note`, `Tip`, …) per farne il campo `type` di un callout. La sorgente è \
                 generata dal compilatore, quindi la piegatura non ha un'altra regola con cui \
                 divergere.",
            ),
        ),
        (
            "crates/fub-format-markdown/src/rewrite.rs::normalized_label",
            (
                Family::ContextualCase,
                "l'etichetta di una definizione di link (`[Foto]: img/foto.png`), per dire quale \
                 definizione usa un riferimento quando la rinomina ne riscrive la destinazione. La \
                 regola è di CommonMark, non di Fub: gli spazi si stringono a uno e il caso si \
                 piega, senza NFC. Dove `comrak` piega di più (`ẞ` in `ss`) le due etichette \
                 non si trovano: la definizione si cerca allora dal bersaglio, e nel dubbio il \
                 link resta com'è. Non è il nome di una nota, di un tag o di un path.",
            ),
        ),
        (
            "crates/fub-kernel/src/index/plan.rs::name_of_predicate",
            (
                Family::ContextualCase,
                "come sopra: il `Debug` di `PredicateKind` che diventa il nome di un passo di \
                 piano. È diagnostica, non identità — nessuno confronta questa stringa con una \
                 scritta da un utente.",
            ),
        ),
        (
            "crates/fub-kernel/src/log.rs::compose",
            (
                Family::ContextualCase,
                "il livello di log in maiuscolo dentro una riga di file. È l'unica riga della \
                 tabella che va **verso l'alto**, e nessuno la riconverte: si legge «con `grep` \
                 e con l'occhio» (log.rs).",
            ),
        ),
        (
            "crates/fub-sdk/src/testing/conformance.rs::spans_slice_the_source",
            (
                Family::ContextualCase,
                "non installa una regola: **asserisce** che il `marker` di un'ancora nomini la \
                 sua ancora, e piega i due capi perché l'id normalizzato e il testo scritto \
                 possono differire di una maiuscola. Sta nei `src/` perché è la suite che i \
                 plugin di terzi eseguono.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/keys.rs::chords",
            (
                Family::ContextualCase,
                "l'identità qui non è un nome ma un **gesto**: `Mod-Shift-G` e `mod-shift-g` \
                 sono lo stesso tasto premuto, e la NFC non c'entra perché il nome di un tasto \
                 arriva da `KeyboardEvent.key` e non dalla tastiera di chi scrive una nota. \
                 Diverge da `resolution_key` perché deve piegare **come la shell**, che è \
                 `toLowerCase()` di JavaScript, e a tenerle uguali è il mirror delle regole.",
            ),
        ),
        // -- CasoPerCarattere: il caso in cui l'offset è il prodotto --------
        (
            "crates/fub-kernel/src/occurrences.rs::prefix_len_there",
            (
                Family::PerCharacterCase,
                "la ragione è scritta sopra la funzione ed è l'asse di questa famiglia: «gli \
                 offset sono il prodotto di questa funzione: `to_lowercase` può cambiare la \
                 lunghezza in byte di ciò che tocca … e uno span misurato su un testo diverso da \
                 quello che l'editor ha aperto porterebbe il cursore altrove». La NFC la fa senza \
                 rinunciarci, componendo un grappolo canonico per volta (`cluster_end`).",
            ),
        ),
        (
            "crates/fub-abi/src/model.rs::heading_slug",
            (
                Family::PerCharacterCase,
                "piega carattere per carattere perché sta già iterando i caratteri per tenere \
                 solo gli alfanumerici: non ha un offset da difendere come `prefix_len_there`, ha \
                 un filtro. Proprio per quel filtro compone **prima** di iterare: una `Mn` non è \
                 alfanumerica, e senza `composed` l'accento non divergeva, spariva.",
            ),
        ),
        (
            "crates/fub-docx-wasm/src/running.rs::number",
            (
                Family::AsciiCase,
                "riconosce i campi `PAGE` e `NUMPAGES` nelle istruzioni di campo di \
                 un'intestazione, per dire quale numero di pagina c'è già: i nomi dei campi \
                 di Word sono parole chiave ASCII che non badano al maiuscolo (ECMA-376 \
                 §17.16.1), come le legge il motore. Non è un nome di nota né un path del vault.",
            ),
        ),
        (
            "crates/fub-format-rich/src/fidelity.rs::is_font_table",
            (
                Family::AsciiCase,
                "riconosce la parte `word/fontTable.xml` fra quelle che il codec DOCX conserva, \
                 come la riconosce il lettore del codec: i nomi delle parti di un pacchetto OPC \
                 non distinguono maiuscole e minuscole, e sono ASCII. Non è un nome di nota né un \
                 path del vault: è una chiave del pacchetto.",
            ),
        ),
        (
            "crates/fub-format-rich/src/fidelity.rs::mail_merge_sources",
            (
                Family::AsciiCase,
                "riconosce il valore `External` dell'attributo `TargetMode` di una relazione \
                 OPC, come lo riconosce il lettore delle relazioni del codec \
                 (`craft-opc`, `rels.rs`): un valore di enumerazione ASCII del pacchetto, \
                 non un nome di nota né un path del vault.",
            ),
        ),
        (
            "crates/fub-format-rich/src/unproject/commenti.rs::initials",
            (
                Family::PerCharacterCase,
                "non confronta niente: costruisce le iniziali di un autore di commento, la \
                 prima lettera di ogni parola in maiuscolo, come le scrive Word. Lavora per \
                 carattere perché prende un carattere per parola, e non c'è un nome da \
                 riconoscere né un path da risolvere.",
            ),
        ),
        // -- CasoAscii: dove è dimostrabilmente la stessa risposta ----------
        (
            "crates/fub-kernel/src/locale.rs::language_base",
            (
                Family::AsciiCase,
                "prende la lingua di un tag BCP 47 (`it-IT` → `it`) per sapere se la lingua \
                 scelta è quella del sistema, e se il primo giorno della settimana del sistema \
                 vale anche per lei (IMP-4801). I sottotag BCP 47 sono ASCII e non badano al \
                 maiuscolo per definizione (RFC 5646 §2.1.1): non è il nome di una nota, di un \
                 tag Fub o di un path.",
            ),
        ),
        (
            "crates/fub-format-markdown/src/render.rs::html_tag",
            (
                Family::AsciiCase,
                "riconosce un tag HTML in riga del vocabolario chiuso (`<u>`, `<kbd>`, `<br>`) \
                 senza badare al maiuscolo, come `INLINE_HTML` con la `i` in `render-inline.ts`: \
                 i nomi dei tag HTML sono ASCII e il browser li piega allo stesso modo. Non è il \
                 nome di una nota, di un tag Fub o di un path.",
            ),
        ),
        (
            "crates/fub-format-markdown/src/render.rs::colored_tag",
            (
                Family::AsciiCase,
                "riconosce `<span>` e `<mark>` con una classe di colore del contenuto (K1) senza badare al \
                 maiuscolo del nome del tag, come `html_tag` qui sopra: i nomi dei tag HTML sono \
                 ASCII e il browser li piega allo stesso modo. Non è il nome di una nota.",
            ),
        ),
        (
            "crates/fub-motori/src/modulo.rs::virgolettato",
            (
                Family::AsciiCase,
                "riconosce il segnaposto `\"#rrggbb\"` nelle descrizioni dei parametri dei \
                 comandi di VectorCraft, scritto a volte in maiuscolo, per dare al campo il \
                 tipo colore: un segnaposto ASCII del vocabolario chiuso di quelle \
                 descrizioni, non il nome di una nota, di un tag o di un path.",
            ),
        ),
        (
            "crates/fub-format-markdown/src/render.rs::render_top_blocks",
            (
                Family::AsciiCase,
                "riconosce l'info string `toc` di un recinto (K4) senza badare al maiuscolo, come la \
                 lingua di un recinto: un identificatore ASCII del vocabolario chiuso, non un nome \
                 di nota, di tag o di path.",
            ),
        ),
        (
            "crates/fub-format-markdown/src/render.rs::strip_ci",
            (
                Family::AsciiCase,
                "toglie un prefisso HTML fisso (`<details`, `<summary>`, i loro `</…>`) senza badare al \
                 maiuscolo, per il ripiegabile (K2): i nomi dei tag sono ASCII e il browser li piega \
                 allo stesso modo. Non confronta nomi di Fub.",
            ),
        ),
        (
            "crates/fub-host/src/craft/editors.rs::opens",
            (
                Family::AsciiCase,
                "dice se un'app Craft apre un'estensione (N7, «Apri con»): un `IMG.JPG` è un \
                 `jpg` per PhotoCraft. Le estensioni della tabella sono ASCII e il sistema le \
                 tratta così; non è il nome di una nota, di un tag o di un percorso, che si \
                 confrontano con le loro regole.",
            ),
        ),
        (
            "crates/fub-host/src/craft/launch.rs::is_fub_variable",
            (
                Family::AsciiCase,
                "riconosce le variabili d'ambiente di Fub (`FUB_*`) da togliere all'ambiente di \
                 un'app Craft avviata (N7, l'avvio): su Windows i nomi delle variabili non \
                 distinguono il maiuscolo e il sistema li piega in ASCII, su unix il confronto \
                 è esatto. Non è il nome di una nota, di un tag o di un percorso.",
            ),
        ),
        (
            "crates/fub-format-craft/src/contract.rs::of_extension",
            (
                Family::AsciiCase,
                "dice il soggetto dell'anteprima di un file che non ha un provider Craft (N7, \
                 il contratto 2): un `IMG_0001.CR3` è una foto RAW come un `.cr3`. Le estensioni \
                 della tabella sono ASCII e il sistema le tratta così, come `editors.rs::opens`; \
                 non è il nome di una nota, di un tag o di un percorso, che si confrontano con le \
                 loro regole.",
            ),
        ),
        (
            "crates/fub-format-craft/src/office.rs::is_package_extension",
            (
                Family::AsciiCase,
                "dice se un documento è un pacchetto ZIP da cui leggere la miniatura (N7, le \
                 anteprime dei documenti): un `RELAZIONE.DOCX` è un `.docx`, come per \
                 `contract.rs::of_extension`, che lo ha già detto un documento. Le estensioni \
                 della tabella sono ASCII; non è il nome di una nota, di un tag o di un \
                 percorso.",
            ),
        ),
        (
            "crates/fub-host/src/link_card.rs::card",
            (
                Family::AsciiCase,
                "legge il `Content-Type` di una risposta HTTP per sapere se è HTML: i tipi MIME sono \
                 ASCII e senza distinzione di maiuscole per RFC 9110. Non è un nome di Fub.",
            ),
        ),
        (
            "crates/fub-host/src/link_card.rs::icon_data",
            (
                Family::AsciiCase,
                "legge il tipo MIME di un'icona scaricata per il segnalibro web (K8): ASCII e senza \
                 distinzione di maiuscole per RFC 9110. Non è un nome di Fub.",
            ),
        ),
        (
            "crates/fub-host/src/link_card.rs::read",
            (
                Family::AsciiCase,
                "cerca `<head>`, `<title>`, `<meta>` e `<link>` nella pagina di un sito per la scheda \
                 del segnalibro web (K8): i nomi dei tag HTML sono ASCII e il browser li piega allo \
                 stesso modo. La copia minuscola ha gli stessi byte, quindi gli offset valgono anche \
                 sull'originale. Non è un nome di Fub.",
            ),
        ),
        (
            "crates/fub-host/src/link_card.rs::tag_attrs",
            (
                Family::AsciiCase,
                "legge i nomi degli attributi di un tag HTML (`property`, `content`, `rel`, `href`) \
                 senza badare al maiuscolo, come il browser: sono ASCII. Non è un nome di Fub.",
            ),
        ),
        (
            "crates/fub-features/src/backlinks/mentions.rs::address_start",
            (
                Family::AsciiCase,
                "riconosce `www.` e `mailto:` in testa a un indirizzo nudo, che il testo può \
                 scrivere `WWW.` o `Mailto:`: l'host DNS e lo schema sono ASCII. Diverge dalla \
                 piegatura dei nomi di nota cercati fra le menzioni perché qui non si confronta \
                 un nome: si decide solo dove comincia un tratto da non collegare.",
            ),
        ),
        (
            "crates/fub-host/src/map_tiles.rs::tile_host",
            (
                Family::AsciiCase,
                "riconosce lo schema `https://` e abbassa l'host DNS di una tessera della vista \
                 Mappa: è la domanda di `web_clip.rs::viewer_host`, ma qui l'indirizzo vuole anche \
                 un percorso e rifiuta query e frammento, perché una tessera non ne ha bisogno.",
            ),
        ),
        (
            "crates/fub-host/src/map_tiles.rs::allowed_hosts",
            (
                Family::AsciiCase,
                "abbassa i siti di `map.tile-hosts` per confrontarli con l'host della tessera, come \
                 `web_clip.rs::approved` fa con `viewer.hosts`: i nomi DNS sono ASCII e senza \
                 maiuscole. È un'altra lista perché scaricare tessere non è aprire pagine.",
            ),
        ),
        (
            "crates/fub-host/src/map_tiles.rs::sniffed",
            (
                Family::AsciiCase,
                "cerca `<svg`, `<!doctype` e `<!entity` in una tessera vettoriale senza badare al \
                 maiuscolo, come il parser XML del browser per i nomi dei tag: sono ASCII. Non è \
                 un nome di Fub.",
            ),
        ),
        (
            "crates/fub-host/src/map_tiles.rs::declared",
            (
                Family::AsciiCase,
                "legge il `Content-Type` di una tessera scaricata: i tipi MIME sono ASCII e senza \
                 distinzione di maiuscole per RFC 9110. Non è un nome di Fub.",
            ),
        ),
        (
            "crates/fub-host/src/engines.rs::extension",
            (
                Family::AsciiCase,
                "piega l'estensione che la shell manda per scaldare un motore (K3) solo dopo averla \
                 ridotta a lettere e cifre ASCII: su quell'alfabeto la piega ASCII e quella \
                 full-Unicode del registro (`checked_extensions`) danno gli stessi byte, e la \
                 sonda passa comunque da `format_of`, che piega di nuovo. Non decide un'identità \
                 sua: sceglie solo se e quale motore scaldare.",
            ),
        ),
        (
            "crates/fub-format-rich/src/odt/styles.rs::hex",
            (
                Family::AsciiCase,
                "scrive in minuscolo un colore ODF `#rrggbb` già controllato come sei cifre \
                 esadecimali: l'alfabeto è ASCII per costruzione, e la piegatura serve solo a \
                 dare al colore la forma che la proiezione confronta. Non è un nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/projection.rs::color_name",
            (
                Family::AsciiCase,
                "scrive un colore RGB del documento come `#rrggbb` minuscolo, la forma della \
                 proiezione: la stringa viene da `hex()` di WordCraft, solo cifre esadecimali \
                 ASCII. Normalizza un numero, non confronta nomi.",
            ),
        ),
        (
            "crates/fub-ink/src/inkml.rs::brush_properties",
            (
                Family::AsciiCase,
                "scrive il colore del pennello InkML `#RRGGBB` in maiuscolo, la forma di Word: \
                 il colore è già `#rrggbb` di sei cifre esadecimali ASCII. Normalizza un \
                 numero, non confronta nomi.",
            ),
        ),
        (
            "crates/fub-ink/src/inkml.rs::hex_color",
            (
                Family::AsciiCase,
                "porta il colore del pennello InkML in minuscolo, la forma di `fub-ink`, in lettura \
                 e prima di scriverlo, dopo aver controllato sei cifre esadecimali ASCII. \
                 Normalizza un numero, non confronta nomi.",
            ),
        ),
        (
            "crates/fub-ink/src/inkml.rs::brush_of",
            (
                Family::AsciiCase,
                "legge i valori `rectangle` di `tip` e `true` di `ignorePressure` del pennello \
                 InkML senza badare al caso, come li scrivono Word e OneNote: sono parole \
                 chiuse di un vocabolario ASCII, non nomi di file o di chiavi.",
            ),
        ),
        (
            "crates/fub-format-rich/src/projection.rs::look",
            (
                Family::AsciiCase,
                "come `color_name`, per il colore di evidenziazione: lo scrive in minuscolo per \
                 confrontarlo col valore di default della proiezione, e le cifre esadecimali \
                 sono ASCII per costruzione.",
            ),
        ),
        (
            "crates/fub-format-rich/src/inventory/links.rs::open_range",
            (
                Family::AsciiCase,
                "riconosce i campi di Word `TOC` e `ADDIN`, il cui risultato resta nel \
                 testo: sono parole chiave ASCII del formato, che Word accetta senza \
                 distinguere le maiuscole. Non tocca nomi scritti dall'utente.",
            ),
        ),
        (
            "crates/fub-format-rich/src/running.rs::page_field",
            (
                Family::AsciiCase,
                "riconosce i codici di campo di Word `PAGE`, `NUMPAGES` e l'interruttore \
                 `MERGEFORMAT`: sono parole chiave ASCII del formato, che Word accetta senza \
                 distinguere le maiuscole. Non tocca nomi scritti dall'utente.",
            ),
        ),
        (
            "crates/fub-format-rich/src/canonical.rs::value",
            (
                Family::AsciiCase,
                "scrive in maiuscolo un valore di attributo già controllato come sei cifre \
                 esadecimali, un colore OOXML, per confrontare due documenti a meno della \
                 forma: l'alfabeto è ASCII per costruzione. Non è un nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/inventory.rs::class_of",
            (
                Family::AsciiCase,
                "classifica il tipo di contenuto di una parte del pacchetto: un tipo MIME, che \
                 è ASCII e insensibile al caso per definizione (RFC 2045). Non tocca nomi \
                 scritti dall'utente.",
            ),
        ),
        (
            "crates/fub-format-rich/src/inventory.rs::read",
            (
                Family::AsciiCase,
                "trova due voci dello ZIP con lo stesso nome di parte: i nomi di parte OPC si \
                 confrontano senza distinguere le maiuscole ASCII (ECMA-376 parte 2), e un \
                 pacchetto che ne ha due è ambiguo. È la regola del formato, non un nome di \
                 file del vault.",
            ),
        ),
        (
            "crates/fub-format-rich/src/inventory.rs::resolve",
            (
                Family::AsciiCase,
                "come `read`: risolve la destinazione di una relazione nel nome di parte con \
                 cui la si cerca, nella stessa forma minuscola ASCII dei nomi di parte OPC.",
            ),
        ),
        (
            "crates/fub-format-rich/src/inventory.rs::read_rels",
            (
                Family::AsciiCase,
                "riconosce il valore `External` dell'attributo `TargetMode` di una relazione: \
                 una parola chiave ASCII del formato, letta senza distinguere le maiuscole come \
                 fa Word. Non tocca nomi scritti dall'utente.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/remap.rs::internal",
            (
                Family::AsciiCase,
                "nell'innesto, ritrova fra le parti già aggiunte quella a cui punta una \
                 relazione del codec, confrontando nomi di parte OPC nella loro forma minuscola \
                 ASCII, come `inventory.rs::read`: è la regola del formato (ECMA-376 parte 2), \
                 non un nome di file del vault.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/package.rs::relative",
            (
                Family::AsciiCase,
                "scrive il riferimento relativo fra due nomi di parte OPC, che si confrontano \
                 segmento per segmento senza distinguere le maiuscole ASCII come vuole il \
                 formato: la parte comune dei due percorsi non dipende dal caso.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/package.rs::types_xml",
            (
                Family::AsciiCase,
                "toglie da `[Content_Types].xml` gli `Override` delle parti tolte, che \
                 l'innesto tiene per nome di parte OPC in minuscolo ASCII come \
                 `inventory.rs::read`; il `/` iniziale del `PartName` non fa parte del nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/mod.rs::graft",
            (
                Family::AsciiCase,
                "riscrive lo ZIP voce per voce e ritrova ciascuna fra le parti sostituite o \
                 tolte per nome di parte OPC in minuscolo ASCII, la stessa chiave di \
                 `inventory.rs::read`, così che una voce scritta con un'altra forma non \
                 sfugga alla sostituzione.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/remap.rs::para_id",
            (
                Family::AsciiCase,
                "tiene unici i `w14:paraId` del documento innestato: sono otto cifre \
                 esadecimali (ST_LongHexNumber), e `0a1B…` e `0A1b…` sono lo stesso numero; \
                 l'alfabeto è ASCII per costruzione. Non è un nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/ids.rs::para_ids_of",
            (
                Family::AsciiCase,
                "raccoglie i `w14:paraId` di un frammento nella forma maiuscola con cui \
                 `para_id` li confronta: numeri esadecimali, ASCII per costruzione. Non è \
                 un nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/remap.rs::attribute",
            (
                Family::AsciiCase,
                "nel commento, che tiene i suoi `w14:paraId` perché `commentsExtended.xml` \
                 li nomina, li registra nella forma maiuscola di `para_id`: otto cifre \
                 esadecimali, ASCII per costruzione. Non è un nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/remap.rs::content_type",
            (
                Family::AsciiCase,
                "cerca fra i `Default` di `[Content_Types].xml` l'estensione di una parte \
                 nuova: le estensioni si confrontano senza distinguere le maiuscole ASCII \
                 (ECMA-376 parte 2), e il nome è quello di parte OPC, non un file del vault.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/remap.rs::new_name",
            (
                Family::AsciiCase,
                "ritrova nello ZIP del codec il nome scritto di una parte, confrontando nomi \
                 di parte OPC in minuscolo ASCII come `inventory.rs::read`; il `/` iniziale \
                 di una voce non fa parte del nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/stories.rs::copy_part",
            (
                Family::AsciiCase,
                "ritrova fra le parti già aggiunte quella che una storia nomina, per nome di \
                 parte OPC in minuscolo ASCII come `remap.rs::internal`: la regola del \
                 formato, non un nome di file del vault.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/stories.rs::file_name",
            (
                Family::AsciiCase,
                "riporta un nome di parte OPC alla forma con cui il file lo scrive nello ZIP, \
                 confrontandoli in minuscolo ASCII come `inventory.rs::read`, così la parte \
                 sostituita tiene il suo nome; il `/` iniziale di una voce non fa parte del \
                 nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/stories.rs::para_ids_in",
            (
                Family::AsciiCase,
                "raccoglie i `w14:paraId` di una storia del file nella forma maiuscola con \
                 cui `remap.rs::para_id` li confronta: numeri esadecimali, ASCII per \
                 costruzione. Non è un nome.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/stories.rs::replace",
            (
                Family::AsciiCase,
                "cerca le relazioni della parte sostituita per nome di parte OPC in \
                 minuscolo ASCII, la chiave di `inventory.rs::read`, per sostituirle, \
                 aggiungerle o toglierle insieme alla storia.",
            ),
        ),
        (
            "crates/fub-format-rich/src/graft/stories.rs::story_rels",
            (
                Family::AsciiCase,
                "dice se la destinazione di una relazione della storia è una parte del file, \
                 per nome di parte OPC in minuscolo ASCII come `inventory.rs::read`: quella \
                 parte resta, anche se nessun'altra la nomina più.",
            ),
        ),
        (
            "crates/fub-app/src/live.rs::pc_name",
            (
                Family::AsciiCase,
                "toglie dal nome di rete del PC il suffisso `.local` che macOS aggiunge, prima di \
                 metterlo nel QR della sessione live: i nomi DNS sono insensibili al caso solo \
                 nell'ASCII (RFC 4343), e `.local` è un'etichetta ASCII. Non confronta nomi fra \
                 loro: decide solo se togliere un suffisso.",
            ),
        ),
        (
            "crates/fub-app/src/reveal.rs::runs",
            (
                Family::AsciiCase,
                "decide se aprire un file con l'app di sistema vorrebbe dire eseguirlo, \
                 confrontando la sua estensione con un elenco di lanciatori (`exe`, `bat`, \
                 `desktop`, …). Le estensioni dell'elenco sono tutte ASCII, e Windows le \
                 riconosce senza distinguere le maiuscole: `.EXE` si esegue come `.exe`.",
            ),
        ),
        (
            "crates/fub-features/src/formats.rs::new_note_extension",
            (
                Family::AsciiCase,
                "porta nella forma delle chiavi del registro l'estensione che l'utente ha scritto \
                 nell'impostazione `files.new-note-extension`: le chiavi di `by_ext` sono già \
                 minuscole, e una nota nuova deve nascere con l'estensione nella forma in cui \
                 verrà poi ricercata. È la stessa regola di `new_notes_id` nel kernel.",
            ),
        ),
        (
            "crates/fub-features/src/base.rs::is_not_a_row",
            (
                Family::AsciiCase,
                "riconosce i file che nessuna Base elenca come riga: la definizione di una Base \
                 (`.base`, anche `.BASE`, IMP-1804) e le annotazioni di un PDF (`.fubann`, \
                 UX-411), che appartengono al PDF. L'estensione è un letterale ASCII fisso \
                 scritto qui, non testo di un provider né un nome di nota: non chiede «chi lo sa \
                 parsare» come `documents.rs::extension_of`, chiede solo se il file è una Base, e \
                 piega come `media.rs::kind_of` per la specie di un file.",
            ),
        ),
        (
            "crates/fub-kernel/src/workspace/notes.rs::new_notes_id",
            (
                Family::AsciiCase,
                "legge la stessa impostazione di `formats.rs::new_note_extension` e la porta \
                 nella stessa forma: kernel e feature devono dare alla nota nuova la stessa \
                 estensione, scritta come la scrive `default_extension`.",
            ),
        ),
        (
            "crates/fub-app/src/print.rs::file_name",
            (
                Family::AsciiCase,
                "non è identità di un nome del vault: riconosce l'estensione `.pdf` anche scritta \
                 `.PDF`, per non aggiungerne una seconda al file temporaneo che «Stampa…» passa al \
                 lettore dei PDF. I sistemi scelgono quel lettore dall'estensione senza badare alle \
                 maiuscole, e l'alfabeto di un'estensione è ASCII.",
            ),
        ),
        (
            "crates/fub-cli/src/native.rs::parse",
            (
                Family::AsciiCase,
                "non è identità di un nome del vault: riconosce il nome di un browser scritto da \
                 chi lancia `fub-cli native-install --browser`, fra sei parole ASCII chiuse \
                 (`chrome`, `firefox`, …). `Chrome` e `chrome` sono lo stesso browser, e una \
                 piegatura Unicode attribuirebbe equivalenze a un vocabolario che non ne ha.",
            ),
        ),
        (
            "crates/fub-abi/src/edit.rs::matches_bytes",
            (
                Family::AsciiCase,
                "non è identità di un nome ma compatibilità di migrazione: soltanto la vecchia \
                 revisione FNV-1a a sedici cifre accetta maiuscole e minuscole equivalenti, perché \
                 l'alfabeto esadecimale è ASCII. Le revisioni SHA-256 correnti restano canoniche \
                 e si confrontano esattamente; una piegatura Unicode inventerebbe equivalenze.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/input.rs::parse",
            (
                Family::AsciiCase,
                "riconosce l'input `TRUE` e `FALSE` di una cella, le due costanti logiche di \
                 Excel: il vocabolario è chiuso e ASCII, come quello di `formula.rs`, e una \
                 piegatura Unicode attribuirebbe equivalenze che il formato non conosce.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/rifiuti.rs::sheet_name",
            (
                Family::AsciiCase,
                "dice perché il motore ha rifiutato il nome di un foglio: `History` è riservato, \
                 e il confronto è quello di `Workbook::check_sheet_name`, che lo decide. È una \
                 parola ASCII sola dentro un file, non un nome del vault, e la risposta sceglie \
                 soltanto la frase da mostrare.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/parts.rs::name_key",
            (
                Family::ContextualCase,
                "trova la parte che una nota incorpora (`fub.part`) fra i fogli, i nomi definiti e \
                 le tabelle di una cartella: Excel tiene uguali due nomi che differiscono soltanto \
                 per le maiuscole, anche fuori dall'ASCII («Città» e «CITTÀ»), e la piegatura \
                 contestuale è quella che lo segue. Sono nomi dentro un file, non del vault, e la \
                 risposta sceglie soltanto che cosa mostrare: non scrive niente.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/ricalcolo.rs::accoda_nome",
            (
                Family::ContextualCase,
                "ricorda quali nomi definiti di una cartella sono già stati seguiti cercando un \
                 riferimento a un'altra cartella: Excel tiene uguali due nomi che differiscono \
                 soltanto per le maiuscole, anche fuori dall'ASCII, come in `name_key`. Sono nomi \
                 dentro un file, non del vault: un nome seguito due volte farebbe soltanto rifare \
                 lo stesso giro, e la risposta non scrive niente da sola.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/package.rs::normalize",
            (
                Family::AsciiCase,
                "confronta i nomi delle parti di un pacchetto OPC, che la specifica (ECMA-376 \
                 parte 2, §9.1.1.4) dichiara uguali a meno delle maiuscole ASCII: non sono nomi \
                 del vault ma nomi dentro uno zip, e il lettore di GridCraft li confronta così.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/package.rs::rels",
            (
                Family::AsciiCase,
                "legge `TargetMode=\"External\"` di una relazione OPC: un valore di un \
                 vocabolario chiuso dello schema, che i produttori scrivono con maiuscole \
                 diverse e che nessuna piegatura Unicode renderebbe più vero.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/package.rs::split_dir",
            (
                Family::FolderBoundary,
                "divide il nome di una parte del pacchetto nella sua cartella e nel suo file, \
                 per trovarne le relazioni (`_rels/<file>.rels`): il `/` iniziale di un nome \
                 OPC è la radice del pacchetto, non un path del vault.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/inventory.rs::cell_ref",
            (
                Family::AsciiCase,
                "legge le lettere della colonna di un riferimento A1 dentro l'inventario di una cartella: \
                 un vocabolario ASCII che Excel accetta in maiuscolo e in minuscolo, come \
                 `formula.rs`.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/inventory.rs::digits",
            (
                Family::AsciiCase,
                "sposta le colonne di una formula condivisa per contarla espansa: le lettere di un \
                 riferimento A1 sono ASCII e Excel le confronta senza maiuscole, come `cell_ref`.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/inventory.rs::new",
            (
                Family::AsciiCase,
                "riconosce il nero `000000` di un colore del tema: cifre esadecimali, che lo schema \
                 di DrawingML scrive in maiuscolo o in minuscolo con lo stesso valore.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/inventory.rs::rgb",
            (
                Family::AsciiCase,
                "porta un colore `rgb` di SpreadsheetML in forma canonica: cifre esadecimali, uguali \
                 a meno delle maiuscole ASCII, come il nero del tema in `new`.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/inventory.rs::sheet",
            (
                Family::AsciiCase,
                "conta le unioni e le convalide di un foglio per i loro riferimenti A1, che Excel \
                 legge senza maiuscole: le lettere di colonna sono ASCII, come in `cell_ref`.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/nomi_italiani.rs::canonico",
            (
                Family::ContextualCase,
                "trova il nome canonico di una funzione scritta in italiano (`media` → `AVERAGE`): \
                 la tabella ha nomi accentati come `SOMMA.PIÙ.SE`, quindi serve il maiuscolo \
                 Unicode intero; non è il nome di un documento e non passa da `resolution_key`.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/nomi_italiani.rs::formula_canonica",
            (
                Family::ContextualCase,
                "decide se una parola della formula è un nome proprio (`LET`, `LAMBDA`) prima di \
                 tradurla: confronta i nomi come `canonico`, col maiuscolo Unicode, perché un nome \
                 di `LET` può avere lettere accentate e Excel lo legge senza maiuscole.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/nomi_italiani.rs::formula_del_file",
            (
                Family::ContextualCase,
                "riconosce un nome definito della cartella per non tradurlo come funzione: Excel \
                 confronta i nomi definiti senza maiuscole e li ammette accentati, come i nomi \
                 propri di `formula_canonica`.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/nomi_italiani.rs::nomi_legati",
            (
                Family::AsciiCase,
                "riconosce le funzioni `LET` e `LAMBDA` (anche col prefisso `_xlfn.`) fra i token \
                 della formula: sono nomi ASCII di Excel che il lexer passa come scritti, quindi \
                 il confronto ASCII dà la stessa risposta del contestuale.",
            ),
        ),
        (
            "crates/fub-format-xlsx/src/objects.rs::media",
            (
                Family::AsciiCase,
                "porta il tipo di un'immagine della cartella in forma canonica prima di \
                 confrontarlo con l'elenco chiuso dei tipi che la shell disegna: i tipi MIME sono \
                 token ASCII e la specifica (RFC 2045, §5.1) li dichiara uguali a meno delle \
                 maiuscole.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/media.rs::kind_of",
            (
                Family::AsciiCase,
                "confronta un'estensione contro le estensioni dei provider dichiarati: sono \
                 token di formato, e un formato con un'estensione non ASCII non esiste. Diverge \
                 da `registry.rs` apposta, e la differenza è il §25.2.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/media.rs::mime_for_ext",
            (
                Family::AsciiCase,
                "la tabella dei MIME è ASCII per costruzione: «`FOTO.PNG` arriva dalle \
                 fotocamere e dai vault che vengono da Windows» (media.rs). Piega l'ingresso e \
                 non la tabella perché la tabella è già minuscola nel sorgente.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/health.rs::is_attachment",
            (
                Family::AsciiCase,
                "è la stessa domanda di `kind_of` vista al rovescio (non-documento invece che \
                 documento) e deve piegare **come lei**, o un `.MD` sarebbe un allegato per una \
                 delle due e un documento per l'altra.",
            ),
        ),
        (
            "crates/fub-abi/src/net.rs::header",
            (
                Family::AsciiCase,
                "non è una regola di Fub: è HTTP. I nomi di header sono `token` per la RFC 9110, \
                 cioè ASCII, e piegarli in full-Unicode aggiungerebbe corrispondenze che il \
                 protocollo non ha.",
            ),
        ),
        (
            "crates/fub-abi/src/text.rs::template",
            (
                Family::AsciiCase,
                "confronta un tag di lingua BCP 47, che è ASCII per la sua stessa grammatica: \
                 `IT` e `it` sono la stessa lingua, e non c'è nessun altro modo di scriverla.",
            ),
        ),
        (
            "crates/fub-features/src/draw/templates.rs::of",
            (
                Family::AsciiCase,
                "sceglie la lingua dei file di un modello di disegno dalla parte di lingua di un \
                 tag BCP 47, come `text.rs::template`: è ASCII per la grammatica del tag, ed `EN` \
                 ed `en` sono la stessa lingua.",
            ),
        ),
        (
            "crates/fub-features/src/draw/fonts.rs::same_family",
            (
                Family::AsciiCase,
                "confronta i nomi di famiglia di un carattere come i browser, che seguono la \
                 risoluzione del CSSWG del 2019: maiuscole e minuscole contano soltanto fuori \
                 dall'ASCII. L'export deve trovare la famiglia che la superficie dell'editor \
                 trova, e piegare in full-Unicode ne troverebbe di più.",
            ),
        ),
        (
            "crates/fub-format-rich/src/assets.rs::find",
            (
                Family::AsciiCase,
                "cerca fra i caratteri installati la famiglia che un documento chiede, con la \
                 regola dei browser di `fonts.rs::same_family`: maiuscole e minuscole contano \
                 soltanto fuori dall'ASCII. Il client registra la faccia sotto il nome che il \
                 documento usa, e piegare in full-Unicode ne darebbe una che la pagina non \
                 troverebbe.",
            ),
        ),
        (
            "crates/fub-format-rich/src/assets.rs::font",
            (
                Family::AsciiCase,
                "non confronta: è la chiave della memoria delle risposte per famiglia e stile, \
                 piegata come il confronto di `assets.rs::find`, così due richieste che `find` \
                 tratta come la stessa famiglia hanno una risposta sola.",
            ),
        ),
        (
            "crates/fub-disegno/src/gesti/strumento.rs::tasto",
            (
                Family::AsciiCase,
                "traduce il tasto di un evento della tastiera nella lettera che gli strumenti del \
                 motore di disegno aspettano (`ToolKey::Letter`, sempre minuscola): sono le \
                 scorciatoie latine del motore, ASCII per contratto, e `A` con le maiuscole è lo \
                 stesso tasto di `a`. Non è il nome di una nota, di un tag o di un path.",
            ),
        ),
        (
            "crates/fub-disegno/src/gesti/strumento.rs::cursore",
            (
                Family::AsciiCase,
                "non confronta niente: scrive in `snake_case` il nome del cursore che il motore \
                 di disegno chiede (`PenClose` → `pen_close`), un identificatore Rust \
                 ASCII del vocabolario chiuso del motore. Non c'è un nome di nota, di tag o di \
                 path da riconoscere.",
            ),
        ),
        (
            "crates/fub-disegno/src/differenza_testo.rs::peso_e_corsivo",
            (
                Family::AsciiCase,
                "non confronta nomi fra loro: legge il peso e il corsivo dal nome dello stile di \
                 una faccia che il motore di disegno manda («Bold Italic», «SemiBold»), parole \
                 inglesi del vocabolario OpenType, ASCII per contratto, dove `Bold` e `bold` sono \
                 lo stesso peso. Non è il nome di una nota, di un tag, di un path o di una \
                 famiglia (quella resta a `fonts.rs::same_family`).",
            ),
        ),
        (
            "crates/fub-disegno/src/famiglie/colore.rs::libreria_di_base",
            (
                Family::AsciiCase,
                "ritrova una libreria di campioni di base del motore di disegno per id, o per \
                 nome senza badare alle maiuscole, come fa il motore stesso \
                 (`vendor/vectorcraft/crates/engine/src/cmd/swatchlib.rs`): i nomi sono quelli \
                 inglesi e ASCII del catalogo chiuso delle librerie del motore («Earth Tones»), \
                 per controllare gli argomenti di `swatch.library.add` prima del motore. Non è il \
                 nome di una nota, di un tag, di un path o di un campione dell'utente.",
            ),
        ),
        (
            "crates/fub-disegno/src/trasparenza.rs::nome_css",
            (
                Family::AsciiCase,
                "non confronta niente: scrive in CSS il nome di una fusione dall'etichetta del \
                 motore di disegno (`Color Dodge` → `color-dodge`), parole inglesi e ASCII di un \
                 vocabolario chiuso. Non c'è un nome di nota, di tag o di path da riconoscere.",
            ),
        ),
        (
            "crates/fub-disegno/src/campioni.rs::riferimento",
            (
                Family::AsciiCase,
                "riconosce la parola `url(` in testa a un `fill` o a uno `stroke`, che in CSS si \
                 scrive maiuscola o minuscola ed è ASCII. L'id che segue resta com'è scritto: non \
                 si piega e non si confronta qui.",
            ),
        ),
        (
            "crates/fub-disegno/src/campioni.rs::ha_il_colore",
            (
                Family::AsciiCase,
                "confronta due colori `#rrggbb`, quello di un oggetto e quello del campione a cui \
                 si lega: cifre esadecimali, ASCII per costruzione, dove `#FF0000` e `#ff0000` \
                 sono lo stesso colore. Il nome del campione non passa di qui.",
            ),
        ),
        (
            "crates/fub-disegno/src/famiglie/livelli.rs::testo_in_carattere",
            (
                Family::AsciiCase,
                "predice quali testi sceglierà `select.font` del motore di disegno, per dire il \
                 perché in italiano prima di chiamarlo: deve confrontare famiglia e stile come \
                 fa il motore (`vendor/vectorcraft/crates/engine/src/cmd/fonts.rs`, \
                 `eq_ignore_ascii_case`), altrimenti Fub rifiuterebbe una scelta che il motore \
                 farebbe o viceversa. Non è il nome di una nota, di un tag o di un path, e non \
                 decide se due famiglie installate sono la stessa (quella resta a \
                 `fonts.rs::same_family`).",
            ),
        ),
        (
            "crates/fub-disegno/src/famiglie/livelli.rs::opzioni_della_modifica_globale",
            (
                Family::AsciiCase,
                "riconosce la parola chiave `all` del campo `artboards` delle opzioni della \
                 modifica globale, come fa il motore di disegno \
                 (`vendor/vectorcraft/crates/engine/src/cmd/globaledit.rs`), per controllare \
                 l'argomento prima del motore: una parola inglese e ASCII di un vocabolario \
                 chiuso, non il nome di una nota, di un tag o di un path.",
            ),
        ),
        (
            "crates/fub-disegno/src/famiglie/colore.rs::argomenti_delle_librerie",
            (
                Family::AsciiCase,
                "riconosce il formato di una libreria senza badare alle maiuscole e togliendo il punto \
                 iniziale (`.GPL` → `gpl`), come `PaletteFormat::parse` del motore \
                 (`vendor/vectorcraft/crates/color/src/palette_io.rs`), prima di mandare la richiesta al \
                 motore: i nomi dei formati sono ASCII e chiusi. Non è il nome di una nota, di un tag, di \
                 un path o di un campione dell'utente.",
            ),
        ),
        (
            "crates/fub-disegno/src/catalogo.rs::sostituisci",
            (
                Family::PerCharacterCase,
                "mette le parole di Fub al posto di quelle del motore di disegno nelle etichette \
                 dell'indice dei comandi (`glossario.tsv`, «traccia» → «tratto»), a parola intera \
                 e senza badare alle maiuscole. Il prodotto è un testo riscritto alle posizioni \
                 del testo originale, carattere per carattere, quindi la piegatura senza \
                 contesto; un testo che piegato cambia lunghezza resta com'è. Non è il nome di \
                 una nota, di un tag o di un path.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/path_policy.rs::is_dos_device",
            (
                Family::AsciiCase,
                "i device DOS sono nomi fissati da Windows, con le lettere ASCII: «`con`, `CON.md` e \
                 `Con.txt.md` sono tutti la console» (path_policy.rs). Piegare in full-Unicode \
                 rifiuterebbe nomi che Windows accetta.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/path_policy.rs::is_machine_dir",
            (
                Family::ContextualCase,
                "confronta in **maiuscolo**, e non con la minuscola di `resolution_key`, perché \
                 deve unire ciò che unisce un disco che non distingue le maiuscole: macOS apre \
                 `.tra\u{17f}h` come `.trash`, e solo la maiuscola porta `\u{17f}` su `s`.",
            ),
        ),
        (
            "crates/fub-kernel/src/snapshot.rs::validate_windows_component",
            (
                Family::AsciiCase,
                "canonizza soltanto il prefisso ASCII del componente per confrontarlo \
                 con i device Windows riservati; i suffissi Unicode, come i \
                 superscritti di COM/LPT, restano espliciti nella tabella dei nomi.",
            ),
        ),
        (
            "crates/fub-kernel/src/host/guard/policy.rs::normalized_host",
            (
                Family::AsciiCase,
                "un host DNS è ASCII o è punycode, e il limite è già dichiarato sopra la \
                 funzione: «non fa punycode … è un limite vero e sta scritto invece che \
                 scoperto». Una piegatura full-Unicode farebbe **credere** di averlo risolto.",
            ),
        ),
        (
            "crates/fub-kernel/src/host/guard/network.rs::split_url",
            (
                Family::AsciiCase,
                "lo schema di un URL è ASCII per la RFC 3986. Sta accanto a `normalized_host` e \
                 non dentro: sono due capi dell'URL con due grammatiche diverse, e fonderli \
                 vorrebbe dire una regola che non è né dell'uno né dell'altro.",
            ),
        ),
        (
            "crates/fub-host/src/theme.rs::referenced_assets",
            (
                Family::AsciiCase,
                "riconosce `url` nella grammatica CSS, dove il nome della funzione è ASCII e \
                 può arrivare con qualunque combinazione di maiuscole e minuscole. Non piega \
                 l'URL dell'asset: mantiene il namespace e il path byte-per-byte, e usa la \
                 corsia ASCII solo per il token che la RFC CSS rende case-insensitive.",
            ),
        ),
        (
            "crates/fub-host/src/theme.rs::check_fonts",
            (
                Family::AsciiCase,
                "confronta la famiglia di un carattere con le altre facce dello stesso \
                 manifest, dopo che `theme_font_fault` ne ha fissato l'alfabeto ASCII. Il \
                 motore confronta i nomi di `font-family` senza badare a maiuscole e \
                 minuscole ASCII: `Carta` e `carta` sono la stessa faccia.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/theme_font.rs::theme_font_fault",
            (
                Family::AsciiCase,
                "confronta la famiglia di un carattere del tema con quelle di serie e con le \
                 parole chiave del CSS. Il motore confronta i nomi di `font-family` senza \
                 badare a maiuscole e minuscole ASCII, e la famiglia ammette solo lettere e \
                 cifre ASCII, `-` e spazi: piegare di più o di meno lascerebbe passare un \
                 nome che si mescola a un altro. La gemella TS la rispecchia per fixture.",
            ),
        ),
        (
            "crates/fub-host/src/theme.rs::css_collect_image_set",
            (
                Family::AsciiCase,
                "riconosce `url` nei candidati annidati di `image-set`, dove il nome della \
                 funzione è ASCII e il CSS ne ammette qualunque combinazione di maiuscole e \
                 minuscole. È il parser interno della stessa grammatica di `referenced_assets`, \
                 ma deve restare nominato perché attraversa il confine di una funzione annidata.",
            ),
        ),
        (
            "crates/fub-features/src/commands.rs::parse_value",
            (
                Family::AsciiCase,
                "piega le parole di un toggle (`true`, `on`, `sì`) prima di confrontarle con un \
                 elenco letterale. Non è identità di un nome ma di un **valore di \
                 impostazione**, e l'elenco a cui si confronta è scritto qui accanto: piegare di \
                 più non aggiungerebbe nessuna risposta.",
            ),
        ),
        (
            "crates/fub-kernel/src/registry.rs::has_doc_ext",
            (
                Family::AsciiCase,
                "è la domanda di `kind_of` fatta al registro invece che alla tabella dei \
                 formati, e la sua ragione è già scritta sopra la funzione: «il confronto resta \
                 disarmato sul caso, com'è in `kind_of` — le chiavi di `by_ext` sono già \
                 minuscole, ma la risposta dev'essere quella di sempre». Non diverge da \
                 `media.rs::kind_of`: **deve** coincidere con lei, o un `.MD` sarebbe un \
                 documento per una delle due e non per l'altra. È il `registry.rs` che la voce \
                 di `kind_of` nomina.",
            ),
        ),
        (
            "crates/fub-features/src/queries.rs::free_id",
            (
                Family::AsciiCase,
                "non confronta due nomi: ne **fabbrica** uno. Piega in ASCII perché l'alfabeto \
                 di ciò che produce è ASCII per costruzione — tiene i soli \
                 `is_ascii_alphanumeric` e manda tutto il resto a `-` — quindi una piegatura \
                 full-Unicode agirebbe su caratteri che la riga dopo butta via. È l'unica di \
                 questa famiglia che genera invece di decidere, e per questo non ha un gemello \
                 con cui dover coincidere: l'id di una query nasce qui e non arriva da nessun \
                 altro posto.",
            ),
        ),
        // -- NfcOnly: stessi caratteri, byte diversi ------------------------
        (
            "crates/fub-abi/src/rules/composition.rs::composed",
            (
                Family::NfcOnly,
                "non è una regola di identità: è il **terreno** su cui le altre la decidono, e \
                 l'unica riga della tabella che le altre chiamano invece di riscrivere. Diverge \
                 da `exact_key` perché non rifila: chi taglia gli spazi decide cosa sia un nome, \
                 questa decide soltanto come sono scritti i suoi caratteri.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/composition.rs::unaccented",
            (
                Family::NfcOnly,
                "non è una regola di identità: è come **cerca** chi non scrive gli accenti. \
                 Diverge da `composed` perché toglie i segni U+0300-U+036F prima di ricomporre, \
                 e due note che differiscono per un accento restano due note: nessuna \
                 risoluzione di un nome passa da qui.",
            ),
        ),
        (
            "crates/fub-features/src/search/prose.rs::folded",
            (
                Family::PerCharacterCase,
                "la forma di una parola nell'indice e nella domanda: `unaccented` più il \
                 minuscolo. Diverge da `resolution_key` perché trova invece di identificare \
                 (`perche` trova «perché»), e non rifila: gli spazi li toglie il tokenizer. \
                 Piega carattere per carattere perché i due capi passano tutti e due di qui; \
                 la corsia ASCII dà la stessa risposta senza ricomporre.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/path.rs::exact_key",
            (
                Family::NfcOnly,
                "la ragione è scritta sopra la funzione: «`resolution_key` dice **chi è \
                 candidato**, `exact_key` dice **chi ha ragione fra i candidati**». Divergere \
                 sul caso è il suo mestiere, non un difetto.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/path_policy.rs::normalized",
            (
                Family::NfcOnly,
                "normalizza per **segmento** e non sull'intera stringa, perché è la forma su cui \
                 `check` giudica un nome nuovo: «composte qui, non c'è più un ordine da \
                 ricordare» (path_policy.rs). Non piega il caso perché un nome nuovo si scrive \
                 come l'utente lo ha scritto (decisione 0058).",
            ),
        ),
        // -- ConfineDiCartella ---------------------------------------------
        (
            "crates/fub-abi/src/rules/folders.rs::normalized",
            (
                Family::FolderBoundary,
                "è **la** regola: gli slash ai due capi sono cortesia e non componenti, e il \
                 confine è per segmento. Erano tre — i predicati d'indice, la maschera degli \
                 eventi, la selezione di un'esportazione — con tre trim diversi, al punto che il \
                 banco di `transfer.rs` asseriva vero (`/x/` contiene `x/a.md`) ciò che \
                 `within_folder` dava falso. Difetto 0141: adesso `within_folder`, \
                 `folder_contains` e la selezione d'export sono nomi locali di questa riga, e \
                 `single_folder.rs` is what turns red if a fourth surface rewrites it.",
            ),
        ),
        (
            "crates/fub-features/src/commands.rs::vault_archive",
            (
                Family::FolderBoundary,
                "normalizza la cartella d'archivio **scritta dall'utente** in un comando prima \
                 di comporne i `DocId`: taglia i soli `/` finali perché uno iniziale sarebbe un \
                 path assoluto, e quello lo rifiuta `valid_doc_id`, non questa riga.",
            ),
        ),
        (
            "crates/fub-importers/src/transfer_commands.rs::known_jobs",
            (
                Family::FolderBoundary,
                "toglie la `/` finale a un prefisso **costante** dello spazio dati privato del \
                 plugin (`imports/staging/`, `imports/commit/`) perché `data_list` vuole il \
                 nome della cartella. Non tocca nomi del vault né scritti dall'utente: un nome \
                 trovato che non è un id di job valido resta fuori, e la regola dell'id è \
                 `StagingManifest::validate_job`, non questa riga.",
            ),
        ),
        (
            "crates/fub-abi/src/rules/path_policy.rs::from_outside",
            (
                Family::FolderBoundary,
                "taglia il `/` **iniziale**, ed è l'unica della famiglia: è la tolleranza del \
                 **varco**, non della regola — «i separatori Windows diventano `/`, e spazi e \
                 barre in testa se ne vanno» (path_policy.rs). Non risponde alla domanda del \
                 contenimento, ma tocca lo stesso confine e la sua divergenza dev'essere \
                 visibile accanto alle altre. Stava in `workspace::valid_doc_id`, che adesso la \
                 chiama: i varchi sono più d'uno (il sidecar dell'organizzazione, il doppio \
                 dell'SDK) e nessuno di loro ha `fub-kernel` fra le mani.",
            ),
        ),
        (
            "crates/fub-kernel/src/ignore.rs::parse_gitignore",
            (
                Family::FolderBoundary,
                "gli slash ai due capi sono **sintassi** della regola gitignore: quello in testa \
                 ancora il pattern alla radice e quello in coda lo limita alle cartelle. Dopo aver \
                 registrato quei due bit, li toglie prima di separare e normalizzare i segmenti; \
                 usare la regola di contenimento di `folders` perderebbe entrambe le informazioni.",
            ),
        ),
    ]);
    // Il seguito della tabella (ricerche full-Unicode, schemi, CLI, HTML,
    // importatori, SVG, PDF e i confini di cartella) sta in `regole_seguito.rs`.
    rules.extend(super::regole_seguito::rules());
    rules
}
