//! Il seguito dell'allowlist di `regole.rs`: dalle ricerche full-Unicode in
//! poi. Sta in un file suo solo per il tetto delle righe dei sorgenti; si
//! legge come la continuazione della stessa tabella, e `regole::rules` la
//! unisce alla prima metà.

use super::*;

/// La seconda metà delle righe di `regole::rules`, con la stessa forma.
pub(super) fn rules() -> Vec<(&'static str, (Family, &'static str))> {
    vec![
        // -- CasoContestuale: ricerche full-Unicode --------------------------
        (
            "crates/fub-features/src/base.rs::derive",
            (
                Family::ContextualCase,
                "piega il filtro di ricerca della vista con `str::to_lowercase`: la query è testo \
                 libero dell'utente, non un vocabolario chiuso. Diverge da \
                 `matches_case_insensitive` perché qui l'ago si piega una sola volta per tutte le \
                 righe, mentre là si piega a ogni confronto.",
            ),
        ),
        (
            "crates/fub-features/src/base.rs::summary_label",
            (
                Family::ContextualCase,
                "piega con `str::to_lowercase` l'etichetta diagnostica di un riepilogo senza nome \
                 (`chiave:aggregato`), che il piano e `derive` danno allo stesso modo perché il \
                 piede della Base trovi il valore. Non confronta due nomi: produce una chiave \
                 sola, letta per uguaglianza esatta dal client, quindi non è la regola di \
                 `derive` né quella di `matches_case_insensitive`.",
            ),
        ),
        (
            "crates/fub-importers/src/normalize.rs::convert_legacy_source",
            (
                Family::ContextualCase,
                "chiede se una nota importata definisce già `[bear-link]` o `[craft-link]`, nel qual \
                 caso il segno diventerebbe un link. L'etichetta è testo dell'autore e il parser la \
                 piega in Unicode (il segno di kelvin è una `k`): l'ASCII ne mancherebbe una. \
                 Diverge da `build_footnotes_view` perché di qua i nomi cercati sono due e fissi.",
            ),
        ),
        (
            "crates/fub-features/src/properties.rs::global_tree",
            (
                Family::ContextualCase,
                "piega il filtro di stato della vista e lo cerca come sottostringa nelle chiavi e \
                 nei valori delle proprietà: è la stessa ricerca full-Unicode di `derive`, ma sul \
                 canale indicizzato invece che sulle righe. Diverge da lei perché l'ago arriva da \
                 `view_state`, non dal piano, e il contratto di quel capo sta nel chiamante.",
            ),
        ),
        (
            "crates/fub-features/src/tags.rs::build_tags_tree",
            (
                Family::ContextualCase,
                "gemello di `build_tags_view`: prepara l'ago **una volta** perché \
                 `matches_case_insensitive` lo riceve già minuscolo. Diverge da lei perché l'albero \
                 qui ordina per conteggio e mostra il campo di filtro anche a elenco vuoto, ma \
                 l'identità del confronto resta quella della corsia lenta.",
            ),
        ),
        (
            "crates/fub-features/src/tasks/query.rs::words",
            (
                Family::ContextualCase,
                "piega le parole di una riga del recinto ```tasks per riconoscere il vocabolario \
                 del plugin Tasks (`not done`, `due before`, `sort by`), che il plugin legge senza \
                 badare al caso. Non decide quando due nomi sono lo stesso nome: confronta con un \
                 vocabolario chiuso, e la piegatura è quella di chi lo ha scritto.",
            ),
        ),
        (
            "crates/fub-features/src/tasks/query.rs::day_of",
            (
                Family::ContextualCase,
                "riconosce `today`, `tomorrow`, `yesterday` in una riga del recinto ```tasks, \
                 senza badare al caso come il plugin. Gemella di `words`: un vocabolario chiuso, \
                 non un'identità di nomi.",
            ),
        ),
        (
            "crates/fub-features/src/tasks/query.rs::understood",
            (
                Family::ContextualCase,
                "prepara l'ago di `path includes` **una volta**, minuscolo, perché `keeps` lo \
                 cerca nel percorso piegato allo stesso modo. Diverge da `resolution_key` perché \
                 non risolve un percorso: è una ricerca di testo dentro il percorso, come la fa \
                 il plugin Tasks, letterale e senza caso.",
            ),
        ),
        (
            "crates/fub-features/src/tasks/query.rs::reads",
            (
                Family::ContextualCase,
                "l'altro capo di `understood`: piega il percorso della nota per cercarci l'ago \
                 di `path includes`, prima di leggerla e per ogni compito. Un contenimento di testo, non un'identità: «lavoro» trova \
                 `Lavoro/Note.md` e `Archivio lavoro.md`, come nel plugin.",
            ),
        ),
        (
            "crates/fub-format-base/src/formula.rs::call_known",
            (
                Family::ContextualCase,
                "implementa `lower` e `upper` del linguaggio formule con la piegatura full-Unicode: \
                 sono funzioni di testo esposte all'utente e devono comportarsi come la shell, non \
                 come un vocabolario chiuso. Diverge dalle altre perché non decide un'identità ma \
                 produce una stringa, e la sua regola è la semantica del linguaggio.",
            ),
        ),
        (
            "crates/fub-format-base/src/formula.rs::title_case",
            (
                Family::ContextualCase,
                "implementa `title` del linguaggio formule: maiuscola a inizio parola e minuscola \
                 nel resto, con la piegatura full-Unicode di `lower` e `upper`. Come `call_known` \
                 non decide un'identità ma produce una stringa per l'utente, e l'apostrofo non apre \
                 una parola nuova perché `L'anno` non diventi `L'Anno`.",
            ),
        ),
        (
            "crates/fub-format-base/src/model.rs::validate",
            (
                Family::ContextualCase,
                "costruisce l'etichetta diagnostica dei riepiloghi duplicati piegando chiave e \
                 aggregato: due riepiloghi che differiscono di una maiuscola sarebbero lo stesso \
                 riepilogo con due nomi. Diverge da `derive` perché qui la piegatura serve a \
                 rifiutare, non a cercare.",
            ),
        ),
        (
            "crates/fub-importers/src/enex.rs::end",
            (
                Family::ContextualCase,
                "canonizza l'hash della risorsa Evernote piegando in full-Unicode: l'alfabeto degli \
                 hash è esadecimale e la piegatura larga non inventa collisioni, si limita a \
                 tollerare la grafia del file. Diverge da `edit.rs::matches_bytes` perché là la \
                 tolleranza è la compatibilità dichiarata, qui è igiene d'importazione.",
            ),
        ),
        (
            "crates/fub-wasm-host/src/catalog.rs::search",
            (
                Family::ContextualCase,
                "cerca per sottostringa su id e nome delle voci del catalogo piegando entrambi i \
                 capi in full-Unicode: gli id del catalogo sono testo di terzi e la query è testo \
                 libero. Diverge dalla ricerca del foglio perché restituisce voci paginate dal \
                 chiamante, non coordinate stabili.",
            ),
        ),
        // -- NfcOnly: chiavi composte senza piegare il caso ------------------
        (
            "crates/fub-app/src/mobile.rs::parse_tree_grant_query",
            (
                Family::NfcOnly,
                "compone in NFC le chiavi e i valori percent-decifrati della query `mobile-tree`: \
                 due grafie dello stesso parametro devono incontrarsi, ma `URI` e `uri` restano \
                 due chiavi diverse. Diverge da `decode_param` perché qui la canonicalizzazione è \
                 per coppia chiave-valore del trasporto mobile, non per singolo parametro.",
            ),
        ),
        (
            "crates/fub-host/src/automation.rs::decode_param",
            (
                Family::NfcOnly,
                "la ragione è scritta sopra la funzione: «canonicalizzazione encoding: \
                 percent-decode più NFC, la stessa per ogni trasporto». Non piega il caso perché \
                 un parametro `fub://` è un nome di protocollo, non una parola. Diverge da \
                 `exact_key` perché non decide fra candidati: prepara il terreno su cui gli altri \
                 decideranno.",
            ),
        ),
        // -- CasoAscii: schemi e URL (la grammatica è ASCII per RFC) ----------
        (
            "crates/fub-host/src/automation.rs::validate_source_url",
            (
                Family::AsciiCase,
                "riconosce il prefisso `http(s)://` della `source_url` piegando in ASCII: lo \
                 schema è ASCII per la RFC 3986 e una piegatura larga inventerebbe schemi che il \
                 protocollo non ha. È una sola per ogni trasporto, e la shell mobile la usa anche \
                 per riconoscere un link condiviso. Diverge da `validate_callback` perché la \
                 domanda è «da dove viene la cattura», non «dove è lecito richiamare».",
            ),
        ),
        (
            "crates/fub-cli/src/capture.rs::validate_scheme",
            (
                Family::AsciiCase,
                "abbassa lo schema del payload di cattura prima di confrontarlo col vocabolario \
                 dei canali: gli schemi URI sono ASCII per grammatica. Diverge da `parse_fub_uri` \
                 perché qui lo schema arriva da un file non autenticato e il confronto è un cancello \
                 d'ingresso, non un'analisi.",
            ),
        ),
        (
            "crates/fub-host/src/automation.rs::validate_callback",
            (
                Family::AsciiCase,
                "abbassa lo schema della callback per rifiutare `javascript:`/`data:`/`vbscript:` e \
                 confronta host e schemi consentiti in ASCII: è un cancello di sicurezza e la \
                 piegatura larga allargerebbe il cancello. Diverge da `validate_scheme` perché qui \
                 la lista dei nemici è scritta nella funzione, non nel formato.",
            ),
        ),
        (
            "crates/fub-host/src/automation/callback.rs::plain",
            (
                Family::PerCharacterCase,
                "riduce il nome di un parametro della callback — senza spazi, maiuscole, trattini, \
                 `_` e quadre — per riconoscere un segreto comunque sia scritto. Diverge da \
                 `validate_callback` perché là si confrontano token di grammatica ASCII, qui nomi \
                 scelti da chi scrive l'indirizzo: piegare di più rifiuta di più, che è il verso \
                 sicuro.",
            ),
        ),
        (
            "crates/fub-host/src/automation.rs::parse_fub_uri",
            (
                Family::AsciiCase,
                "abbassa l'azione del path `fub://` prima di smistarla: le azioni sono token del \
                 protocollo, ASCII per definizione. Diverge da `parse` perché là il vocabolario è \
                 quello dei comandi CLI e qui quello delle azioni URI — due grammatiche, due righe.",
            ),
        ),
        (
            "crates/fub-host/src/remote/mod.rs::validate_base_url",
            (
                Family::AsciiCase,
                "taglia lo slash finale della base e ne abbassa lo schema in ASCII: la tolleranza \
                 sul confine non cambia la grammatica dello schema, che resta RFC 3986. Diverge da \
                 `resolve_base` perché qui la base si giudica (e si rifiuta), là si usa.",
            ),
        ),
        (
            "crates/fub-importers/src/common.rs::looks_typed",
            (
                Family::AsciiCase,
                "riconosce le parole che YAML 1.1 legge come booleani o nullo (`yes`, `Off`, \
                 `NULL`…) per metterle fra virgolette: sono ASCII per definizione, e la domanda è \
                 sul valore di una proprietà, non sull'identità di un nome.",
            ),
        ),
        (
            "crates/fub-importers/src/html.rs::is_http_img",
            (
                Family::AsciiCase,
                "riconosce il prefisso `http(s)://` di un `src` abbassando in ASCII: è la stessa \
                 domanda di `validate_source_url`, ma su un attributo HTML durante l'importazione. \
                 Diverge da lei perché qui non si rifiuta niente — si decide solo se scaricare — \
                 e la risposta sbagliata costa banda, non sicurezza.",
            ),
        ),
        (
            "crates/fub-importers/src/html.rs::safe_destination",
            (
                Family::AsciiCase,
                "confronta lo schema di un `href` importato con gli schemi attivi (`javascript`, \
                 `vbscript`, `data`) in ASCII: gli schemi sono ASCII e si travestono di maiuscole. \
                 Diverge da `is_safe_href` perché qui la lista è di ciò che si toglie, non di ciò \
                 che passa: un importatore porta i suoi schemi (`evernote://`) e la resa li \
                 filtra di nuovo; il link tolto resta testo.",
            ),
        ),
        (
            "crates/fub-services/src/publish/guard.rs::is_safe_href",
            (
                Family::AsciiCase,
                "abbassa lo schema del link pubblicato per confrontarlo con la lista dei permessi: \
                 gli schemi pericolosi si travestono di maiuscole (`JaVaScRiPt:`) e la corsia ASCII \
                 basta a smascherarli perché gli schemi sono ASCII. Diverge da `validate_callback` \
                 perché qui il cancello è in uscita, verso il lettore del sito.",
            ),
        ),
        // -- CasoAscii: host DNS e nomi di header (ASCII per protocollo) ------
        (
            "crates/fub-app/src/web_viewer.rs::host_allowed",
            (
                Family::AsciiCase,
                "confronta l'host della URL col allowlist con `eq_ignore_ascii_case`: un host DNS \
                 è ASCII o punycode, come dichiara `normalized_host`. Diverge da lei perché qui non \
                 si normalizza niente — si decide se il viewer può aprire — e la porta 443 fa parte \
                 della regola.",
            ),
        ),
        (
            "crates/fub-host/src/web_clip.rs::viewer_host",
            (
                Family::AsciiCase,
                "riconosce lo schema `https://` e abbassa l'host DNS della pagina da salvare: è la \
                 domanda di `web_viewer.rs::host_allowed`, ma qui l'URL arriva come testo da un \
                 comando del registro, senza il parser di Tauri, e la risposta è l'host da \
                 confrontare, non un sì.",
            ),
        ),
        (
            "crates/fub-host/src/web_clip.rs::approved",
            (
                Family::AsciiCase,
                "confronta l'host della pagina con i siti approvati di `viewer.hosts` con \
                 `eq_ignore_ascii_case`, come `web_viewer.rs::host_allowed`: chi salva la pagina \
                 deve dire sì agli stessi siti di chi la apre. Diverge da lei solo perché la lista \
                 qui si rilegge dalla macchina invece di arrivare dalla shell.",
            ),
        ),
        (
            "crates/fub-host/src/web_clip.rs::is_page",
            (
                Family::AsciiCase,
                "abbassa il `Content-Type` della risposta per riconoscere una pagina HTML o di \
                 testo: il tipo di media non distingue il caso (RFC 9110). Diverge da \
                 `net.rs::header`, che trova l'header, perché qui si giudica il suo valore.",
            ),
        ),
        (
            "crates/fub-host/src/web_clip.rs::page_title",
            (
                Family::AsciiCase,
                "abbassa l'HTML in ASCII per trovare il tag `<title>`: i nomi dei tag HTML sono \
                 ASCII e non distinguono il caso. Diverge da `html.rs::is_http_img` perché qui si \
                 cerca un tag, non uno schema, e l'esito è solo il titolo proposto per la nota.",
            ),
        ),
        (
            "crates/fub-features/src/draw/interop.rs::words",
            (
                Family::AsciiCase,
                "abbassa il nome di una famiglia di caratteri per riconoscere un monospazio \
                 (`mono`, `code`, `courier`) quando il disegno va in Excalidraw: indovina uno stile \
                 di destinazione, non decide l'identità di un nome, e sbagliare costa solo l'aspetto \
                 del testo esportato.",
            ),
        ),
        (
            "crates/fub-features/src/commands/recurrence.rs::rule_of",
            (
                Family::AsciiCase,
                "abbassa la regola scritta dopo `🔁` per riconoscere parole chiave tutte ASCII \
                 (`every`, `ogni`, `week`, `mesi`, `when done`): non confronta due nomi, legge una \
                 piccola grammatica, e una parola che non è ASCII non è comunque una delle sue.",
            ),
        ),
        (
            "crates/fub-services/src/main.rs::read_request",
            (
                Family::AsciiCase,
                "abbassa i nomi degli header HTTP prima di smistarli: sono `token` per la RFC 9110, \
                 come dichiara `net.rs::header`. Diverge da lei perché qui gli header si leggono da \
                 un socket grezzo e il valore di `100-continue` si riconosce abbassato, non per \
                 tabella.",
            ),
        ),
        (
            "crates/fub-services/src/main.rs::is_loopback_bind",
            (
                Family::AsciiCase,
                "riconosce `localhost` in `--bind` senza distinguere le maiuscole: un nome DNS è \
                 ASCII e non distingue le maiuscole. Diverge da `handle_static` perché qui la \
                 domanda è «l'indirizzo d'ascolto è loopback», decisa all'avvio, non quale sito \
                 serve una richiesta.",
            ),
        ),
        (
            "crates/fub-services/src/main.rs::handle_static",
            (
                Family::AsciiCase,
                "confronta l'host richiesto col dominio TLS in ASCII e pulisce gli slash iniziali \
                 del resto del path: due gesti perché sono due domande — «è il dominio giusto» e \
                 «dov'è il file». Diverge dalla gemella di `publish/mod.rs` perché qui il cancello \
                 TLS precede la risoluzione.",
            ),
        ),
        (
            "crates/fub-services/src/site_isolation.rs::serve_headers",
            (
                Family::AsciiCase,
                "abbassa il nome dell'header prima di decidere se servirlo al sito isolato: la \
                 grammatica degli header è ASCII e la piegatura larga fingerebbe di coprire nomi \
                 che il protocollo non ammette. Diverge da `read_request` perché qui gli header si \
                 filtrano in uscita, non si smistano in ingresso.",
            ),
        ),
        (
            "crates/fub-services/src/site_isolation.rs::save_mode",
            (
                Family::AsciiCase,
                "abbassa l'origine prima di confrontarla coi modi di salvataggio: l'origine è una \
                 stringa di protocollo e il vocabolario dei modi è chiuso qui accanto. Diverge da \
                 `parse` perché là il vocabolario è dei comandi e qui delle modalità — due elenchi, \
                 due righe.",
            ),
        ),
        // -- CasoAscii: vocabolari chiusi della CLI ---------------------------
        (
            "crates/fub-cli/src/capture.rs::build_payload",
            (
                Family::AsciiCase,
                "abbassa il `--mode` della cattura prima di confrontarlo col vocabolario dei modi: \
                 la grammatica dei flag è ASCII e una piegatura larga attribuirebbe modi che la CLI \
                 non dichiara. Diverge da `output.rs::parse` perché qui il vocabolario è del canale \
                 di cattura, là del formato d'uscita.",
            ),
        ),
        (
            "crates/fub-cli/src/completer.rs::completion_script",
            (
                Family::AsciiCase,
                "abbassa il nome della shell prima di scegliere lo script di completamento: i nomi \
                 di shell sono token ASCII (`bash`, `zsh`, `fish`). Diverge dagli altri vocabolari \
                 perché qui la risposta non è un valore ma un intero script generato.",
            ),
        ),
        (
            "crates/fub-cli/src/local.rs::diagnostics",
            (
                Family::AsciiCase,
                "abbassa il nome del controllo diagnostico prima di smistarlo: i controlli sono un \
                 elenco chiuso scritto qui accanto. Diverge da `completion_script` perché qui il \
                 nome sceglie cosa eseguire, là cosa stampare.",
            ),
        ),
        (
            "crates/fub-cli/src/local.rs::files",
            (
                Family::AsciiCase,
                "abbassa il `--kind` (`doc|asset|unknown`) e taglia gli slash della cartella dello \
                 scope: il vocabolario è la regola d'identità, lo scope è tolleranza di confine. \
                 Diverge da `search` perché qui i tipi sono `EntryKind`, là i campi di testo — due \
                 elenchi chiusi diversi.",
            ),
        ),
        (
            "crates/fub-cli/src/local.rs::search_expr",
            (
                Family::AsciiCase,
                "abbassa i nomi dei campi (`name|body|tags|heading`) e taglia gli slash della \
                 cartella del filtro: la stessa per `search` e per `fub_search` del server MCP; come in `files`, il vocabolario decide e il confine tollera. \
                 Diverge da `build_matching` perché qui i nomi si validano contro `TextField`, là \
                 si compongono in `FolderScope`.",
            ),
        ),
        (
            "crates/fub-cli/src/mcp.rs::mime_of",
            (
                Family::AsciiCase,
                "non è identità di un nome del vault: sceglie il `mimeType` che una risorsa MCP \
                 dichiara dall'estensione, `.MD` come `.md`. È un'etichetta per il client, non \
                 decide quale nota si legge; l'alfabeto delle estensioni è ASCII e una \
                 piegatura Unicode inventerebbe equivalenze.",
            ),
        ),
        (
            "crates/fub-cli/src/local.rs::theme",
            (
                Family::AsciiCase,
                "abbassa il flag `--light` prima di confrontarlo col vocabolario dei temi: i nomi \
                 di tema sono token ASCII del formato. Diverge dagli altri vocabolari perché qui la \
                 risposta sceglie una tavolozza, non un comportamento.",
            ),
        ),
        (
            "crates/fub-cli/src/output.rs::parse",
            (
                Family::AsciiCase,
                "abbassa il formato d'uscita (`text|json|…`) prima di smistarlo: il vocabolario è \
                 chiuso e ASCII per costruzione. Diverge da `build_payload` perché qui la risposta \
                 è il canale di stampa di ogni comando, non un modo di cattura.",
            ),
        ),
        (
            "crates/fub-cli/src/local.rs::parse_property_flag",
            (
                Family::AsciiCase,
                "riconosce il marcatore `exists` dei flag di proprietà con `eq_ignore_ascii_case`: \
                 è una parola del linguaggio dei flag, non un nome del vault. Diverge da \
                 `parse_setting_value` perché qui il vocabolario è di un solo marcatore più la \
                 stringa vuota, là dei booleani.",
            ),
        ),
        (
            "crates/fub-cli/src/login.rs::parse_setting_value",
            (
                Family::AsciiCase,
                "riconosce `true|on|1` e `false|off|0` con `eq_ignore_ascii_case`: i booleani delle \
                 impostazioni sono parole ASCII del formato. Diverge da `truthy`/`excluded` perché \
                 qui il vocabolario è dell'ingresso login, là dell'esportazione del sito.",
            ),
        ),
        (
            "crates/fub-host/src/automation.rs::parse",
            (
                Family::AsciiCase,
                "abbassa il comando grezzo prima di smistarlo fra le azioni dell'automazione: il \
                 vocabolario dei comandi è ASCII e chiuso qui accanto. Diverge da `parse_fub_uri` \
                 perché qui l'input è testo libero dell'utente, là una URI già strutturata.",
            ),
        ),
        (
            "crates/fub-services/src/site_isolation.rs::parse",
            (
                Family::AsciiCase,
                "abbassa il comando grezzo del canale d'isolamento prima di smistarlo: stesso gesto \
                 di `automation.rs::parse`, ma il vocabolario è quello dei comandi sito, non \
                 dell'automazione. Diverge da lui perché due canali con due elenchi non possono \
                 condividere la riga senza condividere la grammatica.",
            ),
        ),
        (
            "crates/fub-wasm-host/src/limits.rs::configured",
            (
                Family::AsciiCase,
                "abbassa il valore di `FUB_WASM_BACKEND` prima di scegliere il motore: i nomi dei \
                 backend sono token ASCII di configurazione. Diverge dagli altri vocabolari perché \
                 qui l'input arriva dall'ambiente del processo, non da un flag o da un file.",
            ),
        ),
        // -- CasoAscii: consensi `y|yes` (stessa parola, due canali) -----------
        (
            "crates/fub-cli/src/capture.rs::confirm_capture",
            (
                Family::AsciiCase,
                "riconosce `y|yes` con `eq_ignore_ascii_case` prima di applicare una cattura non \
                 autenticata: il consenso è una parola del rituale CLI, non un nome. Diverge da \
                 `confirm_write` perché qui il rischio è importare da fuori, là sovrascrivere \
                 dentro — due paure, due righe.",
            ),
        ),
        (
            "crates/fub-cli/src/local.rs::confirm_write",
            (
                Family::AsciiCase,
                "gemella della precedente sul canale delle scritture locali: stessa parola `y|yes`, \
                 stessa corsia, ma il consenso qui copre una scrittura nel vault e non \
                 un'importazione. Diverge da lei perché il testo del riassunto mostrato è diverso e \
                 la soglia di pericolo sta da un'altra parte.",
            ),
        ),
        // -- CasoAscii: HTML (tag e attributi sono ASCII per spec) -------------
        (
            "crates/fub-importers/src/html.rs::html_to_markdown",
            (
                Family::AsciiCase,
                "abbassa i nomi dei tag durante la conversione a Markdown: i tag HTML sono ASCII \
                 per specifica e una piegatura larga inventerebbe elementi che il formato non ha. \
                 Diverge da `tag_name` perché qui il nome si usa per smistare la conversione, là \
                 per estrarlo dal sorgente.",
            ),
        ),
        (
            "crates/fub-importers/src/html/tokens.rs::parse_attrs",
            (
                Family::AsciiCase,
                "abbassa i nomi degli attributi durante l'analisi del tag: come i tag, sono ASCII \
                 per specifica. Diverge da `html_to_markdown` perché qui il nome sceglie il valore \
                 da tenere, là l'elemento da emettere.",
            ),
        ),
        (
            "crates/fub-importers/src/html/tokens.rs::tag_name",
            (
                Family::AsciiCase,
                "toglie `<` e `/` iniziali e abbassa il nome del tag in ASCII: il confine tollera \
                 la punteggiatura del sorgente, la regola è il vocabolario degli elementi. Diverge \
                 da `parse_attrs` perché qui si estrae il nome, là lo si confronta.",
            ),
        ),
        (
            "crates/fub-importers/src/html/tokens.rs::raw_text_tag",
            (
                Family::AsciiCase,
                "riconosce un tag di apertura `script` o `style` con `eq_ignore_ascii_case`: i \
                 nomi degli elementi HTML sono ASCII per specifica e una piegatura larga \
                 accetterebbe nomi che il formato non ha. Diverge da `tag_name` perché risponde \
                 solo per `script` e `style`, sul tag così com'è scritto, senza copiarlo.",
            ),
        ),
        (
            "crates/fub-importers/src/html/tokens.rs::find_raw_text_end",
            (
                Family::AsciiCase,
                "cerca nel testo grezzo il tag di chiusura dell'elemento aperto da `raw_text_tag` \
                 (`</script` o `</style`) con `eq_ignore_ascii_case`: i nomi degli elementi HTML \
                 sono ASCII per specifica. Diverge da `tag_name` perché cerca la chiusura di \
                 quell'elemento nel testo grezzo, dove gli altri tag non contano.",
            ),
        ),
        (
            "crates/fub-importers/src/prose.rs::html_block",
            (
                Family::AsciiCase,
                "abbassa il nome del tag che apre una riga, già ristretto a lettere ASCII, cifre e \
                 `-`, e lo cerca tra gli elementi che per CommonMark aprono un blocco HTML. Diverge \
                 da `tag_name` perché quello legge un export in HTML, qui la riga è Markdown e la \
                 risposta è dove finisce il blocco da lasciare com'è.",
            ),
        ),
        (
            "crates/fub-importers/src/prose.rs::read",
            (
                Family::AsciiCase,
                "cerca nella riga la chiusura che `html_block` ha scelto (`</pre>`, `</script>`, \
                 `-->`…): sono token ASCII, e una piegatura larga chiuderebbe il blocco dove il \
                 parser lo tiene aperto. Diverge da `html_block` perché là si legge un nome isolato, \
                 qui si cerca un token in mezzo a testo qualunque.",
            ),
        ),
        (
            "crates/fub-services/src/site_isolation.rs::html_has_script",
            (
                Family::AsciiCase,
                "abbassa i tag del documento pubblicato per riconoscere `<script>`: i tag sono \
                 ASCII e l'attaccante li traveste di maiuscole. Diverge da `html_to_markdown` \
                 perché qui la regola è un cancello di sicurezza in uscita, non una conversione.",
            ),
        ),
        (
            "crates/fub-services/src/site_isolation.rs::html5_doctype",
            (
                Family::AsciiCase,
                "riconosce `<!doctype html>` in qualunque grafia: parola chiave e nome sono ASCII \
                 e HTML non distingue le maiuscole. Diverge da `html_has_script` perché qui si \
                 lascia passare l'unica dichiarazione `<!` innocua, là si giudicano i tag.",
            ),
        ),
        (
            "crates/fub-services/src/site_isolation.rs::commit_has_custom_js",
            (
                Family::AsciiCase,
                "abbassa il path per riconoscere i suffissi `.js`, `.mjs` e `.cjs`: le estensioni dei file serviti \
                 sono ASCII e la domanda è «porta codice eseguibile». Diverge da `html_has_script` \
                 perché qui il segnale è nel nome del file, là nel suo contenuto.",
            ),
        ),
        (
            "crates/fub-host/src/publish/site.rs::verified_asset",
            (
                Family::AsciiCase,
                "abbassa il CSS per rifiutare `@import`, `url(`, `expression(` e `behavior:`: i \
                 vettori d'iniezione sono token ASCII e la piegatura larga allargherebbe il \
                 cancello. Diverge da `validate_public_asset` perché qui si ispeziona il contenuto, \
                 là il nome.",
            ),
        ),
        (
            "crates/fub-services/src/publish/site.rs::validate_public_asset",
            (
                Family::AsciiCase,
                "gemella della precedente sul canale dei servizi: stesso abbassamento, stesso \
                 elenco di vettori, ma il rifiuto qui è un errore di pubblicazione e non un veto di \
                 verifica. Diverge da lei perché due canali con due errori non condividono la riga.",
            ),
        ),
        // -- CasoAscii: nomi booleani dell'esportazione sito -------------------
        (
            "crates/fub-host/src/publish/site.rs::truthy",
            (
                Family::AsciiCase,
                "riconosce `true|yes|1` nei valori di configurazione del sito abbassando in ASCII: \
                 il vocabolario dei booleani è chiuso e ASCII. Diverge da `excluded` perché qui la \
                 risposta accende una funzione, là ne spegne una — due default opposti.",
            ),
        ),
        (
            "crates/fub-host/src/publish/site.rs::excluded",
            (
                Family::AsciiCase,
                "gemella rovesciata della precedente: riconosce `false|no|0` e tratta tutto il resto \
                 come escluso. Diverge da lei perché il default è negato — un valore illeggibile \
                 qui esclude, là non accende — e i default opposti non stanno nella stessa riga.",
            ),
        ),
        // -- CasoAscii: segmenti di path e categorie (liste chiuse) ------------
        (
            "crates/fub-host/src/publish/site.rs::is_private_path",
            (
                Family::AsciiCase,
                "abbassa ogni segmento per riconoscere `private|privato|secrets|.fub`: la lista dei \
                 nomi riservati è chiusa e ASCII. Diverge da `check_publish_path` perché qui la \
                 domanda è «si può mostrare», là «si può pubblicare» — due cancelli sullo stesso \
                 segmento.",
            ),
        ),
        (
            "crates/fub-services/src/publish/manifest.rs::check_publish_path",
            (
                Family::AsciiCase,
                "abbassa ogni segmento contro la lista dei nomi vietati in pubblicazione: stessa \
                 lista chiusa di `is_private_path`, ma il rifiuto qui è un errore di manifesto. \
                 Diverge da lei perché il canale è la pubblicazione, non la lettura.",
            ),
        ),
        (
            "crates/fub-host/src/remote/bundle.rs::check_external_overlap",
            (
                Family::AsciiCase,
                "abbassa ogni segmento contro la lista delle cartelle esterne (`.stfolder`, \
                 `.dropbox`, …): sono nomi di prodotto, ASCII per nascita. Diverge dalle altre \
                 liste perché qui la risposta non è un rifiuto ma un rilevamento di sovrapposizione.",
            ),
        ),
        (
            "crates/fub-host/src/remote/sync.rs::is_syncable_path",
            (
                Family::AsciiCase,
                "abbassa il path per riconoscere le categorie escluse dalla sincronizzazione \
                 (`cache|drafts|device|secrets|…`): la tassonomia delle cartelle di sistema è ASCII \
                 e chiusa. Diverge da `is_syncable_doc` perché qui la domanda è sul path grezzo, là \
                 sul documento con le sue esclusioni utente.",
            ),
        ),
        (
            "crates/fub-services/src/sync/mod.rs::is_syncable_doc",
            (
                Family::AsciiCase,
                "abbassa l'id del documento per le stesse categorie di `is_syncable_path`, ma sul \
                 canale dei servizi e con le esclusioni utente accanto. Diverge da lei perché due \
                 canali con due insiemi di eccezioni non condividono la riga.",
            ),
        ),
        (
            "crates/fub-services/src/sync/mod.rs::category_of",
            (
                Family::AsciiCase,
                "abbassa l'id per classificarlo (`attachments|config-shared|notes`): le categorie \
                 sono ASCII e chiuse. Diverge da `doc_kind_for` perché qui la categoria serve alla \
                 selezione di sincronizzazione, là al tipo di documento — due letture dello stesso \
                 id.",
            ),
        ),
        (
            "crates/fub-services/src/sync/causality.rs::doc_kind_for",
            (
                Family::AsciiCase,
                "abbassa l'id per distinguere note e allegati nella causalità: la tassonomia è la \
                 stessa di `category_of`, ma la domanda è l'ordinamento degli eventi, non la \
                 selezione. Diverge da lei perché un errore qui riordina la storia, là salta un \
                 file.",
            ),
        ),
        (
            "crates/fub-services/src/sync/mod.rs::ext_of",
            (
                Family::AsciiCase,
                "abbassa l'estensione dell'id per confrontarla con le liste di selezione: le \
                 estensioni confrontate sono token ASCII. Diverge da `is_selected` perché qui si \
                 estrae il suffisso, là lo si confronta — due metà della stessa domanda.",
            ),
        ),
        (
            "crates/fub-services/src/sync/mod.rs::is_selected",
            (
                Family::AsciiCase,
                "abbassa id, prefissi ed estensioni per decidere se il documento è selezionato: la \
                 selezione è case-insensitive per contratto del filtro utente. Diverge da `ext_of` \
                 perché qui la regola è la decisione finale, là un passaggio intermedio.",
            ),
        ),
        (
            "crates/fub-services/src/sync/mod.rs::parse_user_exclude",
            (
                Family::AsciiCase,
                "abbassa le voci d'esclusione dell'utente (`ext:` o prefissi): il linguaggio delle \
                 esclusioni è ASCII e la piegatura larga inventerebbe prefissi che l'utente non ha \
                 scritto. Diverge da `is_user_excluded` perché qui la regola si analizza, là si \
                 applica.",
            ),
        ),
        (
            "crates/fub-host/src/remote/mod.rs::is_user_excluded",
            (
                Family::AsciiCase,
                "abbassa id e regole per le stesse esclusioni utente di `parse_user_exclude`, ma sul \
                 canale remoto e con le categorie device-only gestite altrove. Diverge da lei perché \
                 qui la regola si applica a ogni documento remoto, là si analizza una volta sola.",
            ),
        ),
        (
            "crates/fub-kernel/src/index/core.rs::predicate",
            (
                Family::AsciiCase,
                "confronta il suffisso dell'id con l'estensione del filtro con \
                 `eq_ignore_ascii_case`: le estensioni dei file sono token ASCII. Diverge da \
                 `kind_of` perché qui l'estensione arriva da un predicato d'indice arbitrario, là \
                 dalla tabella dei formati.",
            ),
        ),
        (
            "crates/fub-format-canvas/src/parse.rs::is_media_path",
            (
                Family::AsciiCase,
                "abbassa il path per riconoscere le estensioni multimediali (`.png`, `.mp4`, …): \
                 sono token di formato, ASCII per definizione. Diverge da \
                 `documents.rs::extension_of` perché qui la lista è dei media e la piegatura è \
                 stretta — là la chiave è del registro dei formati e la piegatura è larga.",
            ),
        ),
        (
            "crates/fub-canvas-core/src/parts.rs::of",
            (
                Family::AsciiCase,
                "abbassa l'estensione del file di una scheda per dire se un estratto \
                 `fub:parts` le va bene (`.pdf`, `.md`, `.png`, …): sono token di formato, ASCII \
                 per definizione. Diverge da `parse.rs::is_media_path` perché il nucleo della \
                 lavagna non vede `fub-format-canvas`, e la lista è quella di `cardKindOf` \
                 nella shell, che i vettori di `canvas-parts/` tengono uguale.",
            ),
        ),
        // -- CasoAscii: importatori (estensioni e nomi di formato) -------------
        (
            "crates/fub-format-markdown/src/callouts.rs::quoted",
            (
                Family::ContextualCase,
                "abbassa il tipo di un riquadro (`[!Info]`) come fa la Lettura del client con \
                 `toLowerCase`: sceglie icona e colore, non confronta nomi di note. Diverge da \
                 `resolution_key` perché il tipo si mostra e si scrive in un attributo, non si \
                 cerca nel vault.",
            ),
        ),
        (
            "crates/fub-format-markdown/src/callouts.rs::default_title",
            (
                Family::PerCharacterCase,
                "alza la prima lettera del tipo per farne il titolo di un riquadro senza titolo: è \
                 una parola da leggere. Diverge da `quoted`, qui sopra, perché non piega niente per \
                 un confronto.",
            ),
        ),
        (
            "crates/fub-importers/src/archive.rs::route_entry",
            (
                Family::AsciiCase,
                "abbassa il nome dell'entry per smistarla fra i formati d'importazione: le \
                 estensioni riconosciute sono ASCII. Diverge da `import_entry` perché qui la regola \
                 sceglie la strada, là la percorre.",
            ),
        ),
        (
            "crates/fub-importers/src/archive.rs::import_entry",
            (
                Family::AsciiCase,
                "abbassa l'estensione per scegliere l'importatore dell'entry: stesso vocabolario di \
                 `route_entry`, ma il confronto qui avviene dentro l'archivio già aperto. Diverge \
                 da lei perché il contesto — archivio contro file singolo — cambia cosa significa \
                 sbagliare.",
            ),
        ),
        (
            "crates/fub-importers/src/archive.rs::beside",
            (
                Family::AsciiCase,
                "abbassa l'estensione dell'allegato di una nota di Keep per scrivere nel link il \
                 nome con cui il file entra. Non confronta nomi: ripete la scrittura di \
                 `import_entry`, e se una cambia il link si rompe.",
            ),
        ),
        (
            "crates/fub-importers/src/enex.rs::extension",
            (
                Family::AsciiCase,
                "abbassa l'estensione che dà il nome a un allegato di Evernote; quelle tenute sono \
                 solo lettere e cifre ASCII. Diverge da `archive.rs::import_entry` perché non \
                 sceglie un importatore: scrive un nome nuovo.",
            ),
        ),
        (
            "crates/fub-importers/src/enex.rs::convert_note",
            (
                Family::AsciiCase,
                "abbassa l'MD5 con cui il testo di Evernote cita un allegato: è esadecimale, quindi \
                 ASCII. Diverge da `enex.rs::end`, che piega largo l'hash dichiarato dalla risorsa, \
                 perché qui si confronta con cifre calcolate da Fub, sempre minuscole.",
            ),
        ),
        (
            "crates/fub-importers/src/archive.rs::import",
            (
                Family::AsciiCase,
                "abbassa il nome per riconoscere il formato dell'archivio da importare: il \
                 vocabolario dei formati è chiuso e ASCII. Diverge dalle due precedenti perché qui \
                 la domanda è sul contenitore, là sul contenuto.",
            ),
        ),
        (
            "crates/fub-importers/src/text.rs::named",
            (
                Family::AsciiCase,
                "abbassa la testa di una pagina, di un XML o di un `Content-Type` per trovarvi `charset` ed `encoding`: \
                 parole chiave di HTML e XML, ASCII per definizione. Diverge da `route_entry` \
                 perché legge i byte prima che siano testo, dove una maiuscola non ASCII non ha \
                 ancora un significato.",
            ),
        ),
        (
            "crates/fub-importers/src/outline.rs::function",
            (
                Family::AsciiCase,
                "abbassa il nome di una funzione di Roam o di Logseq (`TODO`, `embed`): un vocabolario \
                 chiuso e ASCII di quelle app. Il suo argomento, che può essere il titolo di una \
                 pagina, resta com'è scritto.",
            ),
        ),
        (
            "crates/fub-importers/src/outline.rs::org_mark",
            (
                Family::AsciiCase,
                "riconosce `#+BEGIN_` e `#+END_` di Logseq e abbassa il nome del riquadro (`NOTE`, \
                 `QUOTE`): parole chiave di Org, ASCII per definizione. Diverge da `function` \
                 perché qui la parola apre e chiude un riquadro su più righe.",
            ),
        ),
        (
            "crates/fub-importers/src/notion_export.rs::has_extension",
            (
                Family::AsciiCase,
                "confronta l'estensione di una voce di un export di Notion (`md`, `markdown`, \
                 `csv`) per riconoscere pagine e database: token di formato, ASCII per \
                 definizione. Diverge da `route_entry` perché qui la risposta decide come si \
                 legge l'export intero (quali voci si uniscono), là la strada di una voce sola; \
                 gli id e i titoli dell'export si confrontano come sono scritti.",
            ),
        ),
        (
            "crates/fub-features/src/frontmatter.rs::written_key",
            (
                Family::AsciiCase,
                "abbassa la chiave per riconoscere `null|true|false` prima di citarla in YAML: \
                 sono parole riservate del formato, ASCII per specifica. Diverge da \
                 `is_dos_device` perché qui la regola decide la citazione, non la pulizia.",
            ),
        ),
        (
            "crates/fub-features/src/source_lines.rs::html_end",
            (
                Family::AsciiCase,
                "abbassa l'HTML per riconoscere `<pre|script|style|textarea` e la loro chiusura: \
                 sono quattro tag ASCII, che CommonMark legge in qualunque grafia. Non confronta \
                 due nomi: cerca dove finisce il blocco.",
            ),
        ),
        (
            "crates/fub-features/src/note_types.rs::property_kind",
            (
                Family::AsciiCase,
                "abbassa la parola con cui un tipo di nota dice il tipo di una proprietà \
                 (`Numero`, `casella`, `date_time`) per confrontarla con un elenco fisso di \
                 parole ASCII. Non confronta due nomi: riconosce una parola chiave, e una parola \
                 con altri caratteri non è nessuna di quelle.",
            ),
        ),
        // -- CasoAscii: il nome più vicino di un'operazione o di un campo -------
        (
            "crates/fub-canvas-core/src/spec.rs::distance",
            (
                Family::AsciiCase,
                "abbassa il nome che il modello ha scritto per dire quale nome gli somiglia \
                 (`Add-Card` è vicino a `add_card`, `dX` a `dx`): i nomi delle operazioni e dei \
                 campi sono ASCII. Non decide se un nome esiste: `validate` riconosce un nome solo \
                 se è esatto, come serde, e la distanza serve al suggerimento e alla correzione. \
                 Diverge da `kind_of_path` perché qui la piegatura non dice la specie di niente.",
            ),
        ),
        // -- CasoAscii: la specie di una scheda della lavagna -------------------
        (
            "crates/fub-canvas-core/src/layout.rs::kind_of_path",
            (
                Family::AsciiCase,
                "abbassa l'estensione di un file per dire la specie della sua scheda sulla lavagna \
                 (`Foto.PNG` è un'immagine come `foto.png`), in minuscolo come `cardKindOf` della \
                 GUI: la specie deve coincidere con la sua. Non riusa `mime_for_ext` di \
                 `rules/media.rs`: `fub-canvas-core` dipende solo da serde, serde_json e thiserror \
                 (`dependency_invariant`), e non può chiamare fub-abi. Diverge da `route_entry` e \
                 `import_entry` perché l'estensione qui non sceglie un importatore: decide la misura \
                 e la specie di una scheda, e non identifica né un nome né un path.",
            ),
        ),
        (
            "crates/fub-canvas-core/src/ink.rs::scales",
            (
                Family::AsciiCase,
                "abbassa l'estensione del file di una scheda per dire se il suo inchiostro scala \
                 (`SCAN.PNG` scala come `scan.png`), in minuscolo come `extOf` di \
                 `media-types.ts`, che la resa usa in `inkFitMode`: il modo deve coincidere col \
                 suo, provato coi vettori di `canvas-ink-fit/`. Diverge da `kind_of_path` perché \
                 la resa non taglia il nome al primo `#` (`foto#1.png` scala) e la specie della \
                 scheda sì; non identifica né un nome né un path, decide solo dove si leggono i \
                 punti.",
            ),
        ),
        (
            "crates/fub-canvas-core/src/ops/color.rs::parse_hex",
            (
                Family::AsciiCase,
                "abbassa le cifre di un `#rrggbb` per scriverlo in minuscolo come nel file \
                 (`#FF8800` diventa `#ff8800`). Le cifre sono già controllate con \
                 `is_ascii_hexdigit`, quindi sono ASCII per costruzione: la corsia ASCII dà la \
                 stessa risposta della contestuale. Non decide se il colore esiste: lo decide \
                 `parse`, con la tavola dei nomi e questo controllo; un nome non è un esadecimale \
                 e non passa di qui.",
            ),
        ),
        // -- CasoAscii: miscellanea (canali con la loro ragione) ---------------
        (
            "crates/fub-app/src/mobile.rs::classify",
            (
                Family::AsciiCase,
                "abbassa l'URL grezza per riconoscere i prefissi `fub://` e `http(s)://`: gli schemi \
                 sono ASCII per RFC 3986. Diverge da `validate_source_url` perché qui la piegatura \
                 smista fra canali (tree, ricerca, http), là valida un solo canale.",
            ),
        ),
        (
            "crates/fub-app/src/mobile.rs::validate_tree_grant",
            (
                Family::AsciiCase,
                "abbassa l'URI del grant per riconoscere `content://` con `/tree/` (Android) o \
                 `file://` (iOS): gli schemi delle piattaforme sono ASCII. Diverge da `classify` \
                 perché qui la regola è un'autorizzazione di accesso all'albero, non uno smistamento.",
            ),
        ),
        (
            "crates/fub-host/src/remote/mod.rs::request_path_is_clean",
            (
                Family::AsciiCase,
                "abbassa il path per rifiutare quelli che contengono `password=`, per i due client \
                 dei servizi (host e bundle sync): il nome del parametro è ASCII e il \
                 travestimento di maiuscole non deve passare. Diverge da \
                 `is_safe_href` perché qui la perdita è una credenziale nel log di sincronizzazione, \
                 là un link pericoloso pubblicato.",
            ),
        ),
        (
            "crates/fub-cli/src/output.rs::redact_key",
            (
                Family::AsciiCase,
                "confronta i byte della chiave coi nomi segreti con `eq_ignore_ascii_case`: i nomi \
                 dei segreti (`token`, `password`, …) sono ASCII e il confronto è a byte perché \
                 avviene sul flusso d'uscita. Diverge da `redact_json_value` perché qui la regola \
                 lavora sul testo grezzo, là sul valore già analizzato.",
            ),
        ),
        (
            "crates/fub-cli/src/output.rs::redact_json_value",
            (
                Family::AsciiCase,
                "abbassa il nome della chiave JSON per decidere se oscurarne il valore: stesso \
                 elenco di segreti di `redact_key`, ma sul documento analizzato. Diverge da lei \
                 perché due rappresentazioni diverse dello stesso segreto non condividono la riga.",
            ),
        ),
        (
            "crates/fub-host/src/publish/site.rs::doc_path",
            (
                Family::AsciiCase,
                "taglia gli slash e abbassa il gambo in ASCII per farne uno slug URL: gli slug \
                 pubblicati sono ASCII per costruzione. Diverge da `folders::normalized` perché qui \
                 la regola fabbrica un nome pubblico, non normalizza un nome del vault.",
            ),
        ),
        // -- CasoAscii: la scena SVG (grammatiche XML, URL e CSS) -------------
        (
            "crates/fub-scene/src/lib.rs::read_then",
            (
                Family::AsciiCase,
                "confronta la codifica della dichiarazione XML con `utf-8`: per XML 1.0 \
                 (§4.3.3) il nome di una codifica è ASCII e si legge senza badare al caso. Non è \
                 il nome di un file del vault ma una parola del prologo, e decide se un altro \
                 lettore vedrebbe altri caratteri: il documento si apre in sola lettura.",
            ),
        ),
        (
            "crates/fub-scene/src/xml.rs::pi",
            (
                Family::AsciiCase,
                "rifiuta un'istruzione di elaborazione col bersaglio `xml` in qualunque caso: XML \
                 1.0 (§2.6) riserva lettera per lettera `(('X'|'x') ('M'|'m') ('L'|'l'))`, ed è la \
                 grammatica a dire che la piegatura è ASCII. Diverge da `read` perché qui decide \
                 se il documento è ben formato, non come si apre.",
            ),
        ),
        (
            "crates/fub-scene/src/values.rs::scheme",
            (
                Family::AsciiCase,
                "abbassa lo schema di un `href` dopo aver verificato che sia ASCII: per la RFC \
                 3986 gli schemi sono ASCII e senza caso, e il parser di URL del browser li \
                 abbassa così. Diverge da `validate_source_url` perché qui lo schema non valida \
                 un canale: classifica un riferimento di un SVG (vault, `data:`, rete, \
                 `javascript:`) come lo leggerà la webview.",
            ),
        ),
        (
            "crates/fub-scene/src/values.rs::data_uri",
            (
                Family::AsciiCase,
                "abbassa il tipo MIME di un `data:` e riconosce `;base64` in qualunque caso: tipi \
                 e parametri sono token ASCII senza caso (RFC 2045 e RFC 2397). Diverge da \
                 `scheme` perché legge l'interno dell'URL con un'altra grammatica, e da lì decide \
                 se un'immagine incorporata è un raster e quanto pesa decodificata.",
            ),
        ),
        (
            "crates/fub-scene/src/classify.rs::has_url",
            (
                Family::AsciiCase,
                "cerca `url(` in ogni caso dentro un valore di attributo: i nomi di funzione CSS \
                 sono ASCII e senza caso, e `URL(#a)` riferisce come `url(#a)`. Non stabilisce \
                 un'identità ma una paura: un riferimento rende estraneo l'elemento, e la rete \
                 sbaglia apposta dal lato largo, su ogni finestra di quattro byte.",
            ),
        ),
        (
            "crates/fub-scene/src/values.rs::scan_url",
            (
                Family::AsciiCase,
                "legge `url(#id)` con `url` in qualunque caso: i nomi di funzione CSS sono ASCII \
                 e senza caso. Diverge da `has_url` perché qui il riferimento non è una paura \
                 ma un'identità: ne esce l'id della risorsa, che decide se l'elemento resta \
                 modificabile, e per S014 se il documento ha quell'id.",
            ),
        ),
        (
            "crates/fub-scene/src/geometry.rs::parse_path",
            (
                Family::AsciiCase,
                "porta in maiuscolo la lettera di un comando di `d` dopo averne letto il caso: \
                 nella grammatica dei path SVG la minuscola è il comando relativo e la maiuscola \
                 l'assoluto, e le lettere sono ASCII. Diverge da ogni altra riga perché qui il \
                 caso porta un significato, che si legge prima di piegarlo.",
            ),
        ),
        (
            "crates/fub-scene/src/analysis.rs::is_active_attr",
            (
                Family::AsciiCase,
                "riconosce i gestori di evento `on*` senza badare al caso, per l'avviso S005: \
                 in XML `ONCLICK` non è `onclick`, ma lo stesso SVG incollato in una pagina HTML \
                 passa dal tokenizer, che abbassa in ASCII i nomi di attributo. L'avviso sbaglia \
                 dal lato largo apposta, perché il file non resta sempre dove è nato.",
            ),
        ),
        (
            "crates/fub-scene/src/export/clean.rs::hidden",
            (
                Family::AsciiCase,
                "riconosce la proprietà `display` dentro un attributo `style` senza badare al \
                 caso: i nomi di proprietà CSS sono ASCII e senza caso, e un browser non disegna \
                 un elemento con `DISPLAY: none`. È un'identità, non una paura: decide che \
                 l'elemento nascosto lascia l'SVG pulito. Il valore `none` invece si confronta \
                 com'è scritto, e un valore in un altro caso lascia l'elemento dov'è.",
            ),
        ),
        (
            "crates/fub-scene/src/export/clean.rs::may_show",
            (
                Family::AsciiCase,
                "cerca `display`, `all` e `@import` in qualunque caso nel testo di un foglio di \
                 stile. Come `classify.rs::has_url` non stabilisce un'identità ma una paura: un \
                 foglio che li nomina potrebbe mostrare ciò che un attributo nasconde, e allora \
                 nessun elemento nascosto lascia l'SVG pulito. Diverge da `hidden` perché sbaglia \
                 dal lato largo apposta, anche su un selettore o su un commento.",
            ),
        ),
        (
            "crates/fub-scene/src/export/clean.rs::path_data",
            (
                Family::AsciiCase,
                "porta in maiuscolo la lettera di un comando di `d` per sapere quanti numeri \
                 vuole e quali sono coordinate, dopo averne letto il caso, che dice se il comando \
                 è relativo. Diverge da `geometry.rs::parse_path` perché non legge il tracciato \
                 per disegnarlo: lo riscrive con le stesse lettere e gli stessi separatori, e il \
                 caso decide da dove si arrotonda una coordinata.",
            ),
        ),
        (
            "crates/fub-scene/src/annotation.rs::digest",
            (
                Family::AsciiCase,
                "porta in minuscolo le cifre esadecimali di `fub:digest` dopo aver verificato che \
                 siano 64 e ASCII, con il prefisso `sha256:` lasciato esatto: una cifra \
                 esadecimale non ha caso, e due impronte uguali devono essere la stessa stringa \
                 per chi le confronta con il PDF. Diverge da `data_uri` perché qui non classifica \
                 un riferimento: dà l'identità di un valore che il lettore non verifica.",
            ),
        ),
        // -- CasoAscii: le annotazioni dei PDF ---------------------------------
        (
            "crates/fub-format-svg/src/serialize.rs::annotated_of",
            (
                Family::AsciiCase,
                "riconosce `.fubann` e `.pdf` in fondo al nome di un documento senza badare al \
                 caso ASCII, come il vault confronta le estensioni (`rules::media`): \
                 `Bando.PDF.FubAnn` annota `Bando.PDF`. Diverge da `kind_of` perché qui non dà la \
                 specie di un file ma ne deduce un altro, il PDF che un documento nuovo nomina in \
                 `fub:annotates` e che l'export cerca quando `fub:annotates` manca, e il resto del \
                 nome resta com'è.",
            ),
        ),
        // -- Il PDF delle note (ADR 0247) --------------------------------------
        (
            "crates/fub-features/src/pdf_export/lavoro.rs::destinazione",
            (
                Family::AsciiCase,
                "riconosce `.pdf` in fondo alla destinazione del PDF di una nota senza badare al \
                 caso ASCII, come `print.rs::file_name`: `Bando.PDF` è già un PDF e non ne \
                 riceve un secondo. Non decide l'identità del nome, che resta a \
                 `path_policy::check` subito dopo.",
            ),
        ),
        (
            "crates/fub-features/src/pdf_export/command.rs::markdown",
            (
                Family::AsciiCase,
                "riconosce `.md` in fondo alla nota del PDF delle note senza badare al caso \
                 ASCII, come `destinazione` con `.pdf`: `Nota.MD` è Markdown, la sola che la vista \
                 impagina. Filtra i candidati di un nome scritto nel campo «Nota»; l'identità del \
                 nome resta di `resolution_key`, dentro `Args::named_document`.",
            ),
        ),
        (
            "crates/fub-features/src/pdf_export/lavoro.rs::carattere",
            (
                Family::FolderBoundary,
                "toglie lo `/` iniziale dall'indirizzo di un carattere (`/fonts/<nome>`, come \
                 l'app lo serve) per riconoscere i caratteri di Fub nel binario: è un indirizzo \
                 della webview, non un path del vault, e ogni altro nome passa intero a \
                 `path_policy::from_outside`.",
            ),
        ),
        (
            "crates/fub-features/src/pdf_export/writer.rs::indirizzo_ammesso",
            (
                Family::AsciiCase,
                "abbassa lo schema di un link prima di scriverlo nel PDF e lo confronta con \
                 `http`, `https` e `mailto`: gli schemi URI sono ASCII per la RFC 3986, e il \
                 confronto è un cancello che tiene fuori `javascript:` e `file:`. Diverge da \
                 `validate_callback` perché la lista è di ciò che si lascia passare in un file \
                 che altri apriranno, non di dove richiamare.",
            ),
        ),
        // -- ConfineDiCartella: scope di cartella nei filtri ------------------
        (
            "crates/fub-importers/src/bundle.rs::folders",
            (
                Family::FolderBoundary,
                "toglie gli `/` che restano davanti al percorso di una voce ZIP dentro la cartella \
                 del suo TextBundle, per distinguere `assets/…` dal resto: è un percorso interno \
                 all'archivio, non un path del vault. Il nome con cui un allegato entra passa poi, \
                 un pezzo alla volta, da `sanitize_component`.",
            ),
        ),
        (
            "crates/fub-cli/src/local.rs::build_matching",
            (
                Family::FolderBoundary,
                "taglia gli slash della cartella prima di comporre `FolderScope`: la radice si \
                 scrive `` e non `/`, e il flag `recursive` decide i discendenti. Diverge da \
                 `matches_filter` perché qui lo scope si costruisce per interrogarne l'indice, là \
                 si confronta contro un path — preparare e decidere non stanno nella stessa riga.",
            ),
        ),
        (
            "crates/fub-features/src/base.rs::matches_filter",
            (
                Family::FolderBoundary,
                "taglia gli slash della cartella del filtro `InFolder` prima di confrontarla col \
                 genitore del path: il confronto è per uguaglianza di stringhe e gli slash di \
                 cortesia non devono cambiare la risposta. Diverge da `build_matching` perché qui \
                 la regola decide riga per riga, là una volta per query.",
            ),
        ),
        (
            "crates/fub-features/src/note_types.rs::folder_path",
            (
                Family::FolderBoundary,
                "è la regola di `template.rs::valid_folder` (stessi tagli, stessa sonda \
                 `{cartella}/_`) per la cartella dei tipi e per il campo `folder` di un tipo. \
                 Diverge da lei perché `note_types` è un modulo condiviso fra i modelli e le \
                 proprietà e non può chiamare una feature; e perché qui una cartella che non va \
                 non è un rifiuto: spegne i tipi o dice che il tipo non si legge.",
            ),
        ),
        (
            "crates/fub-app/src/resources.rs::viewer_save",
            (
                Family::FolderBoundary,
                "rifiuta i path assoluti e taglia gli slash finali della cartella degli allegati: \
                 come `vault_archive`, taglia da un solo capo perché dall'altro c'è un rifiuto. \
                 Diverge da lei perché qui la cartella è quella del salvataggio dal viewer e il \
                 nome si sanifica accanto (`sanitize_file_name`), mentre là si compongono `DocId`.",
            ),
        ),
        // -- ConfineDiCartella: slash finale delle basi remote ----------------
        (
            "crates/fub-host/src/remote/mod.rs::resolve_base",
            (
                Family::FolderBoundary,
                "taglia lo slash finale della base configurata prima di comporvi i path: la base è \
                 un prefisso e non una cartella del vault. Diverge da `validate_base_url` perché \
                 qui la base si usa per comporre, là si giudica per rifiutare — e da \
                 `check_endpoint_binding` perché qui il confronto è fra base e path, là fra due \
                 basi.",
            ),
        ),
        (
            "crates/fub-host/src/remote/mod.rs::check_endpoint_binding",
            (
                Family::FolderBoundary,
                "taglia lo slash finale di base corrente e base vincolata prima di confrontarle: \
                 due tolleranze simmetriche, o il vincolo scatterebbe per un `/` di cortesia. Diverge \
                 da `resolve_base` perché qui la domanda è «è la base promessa», là «dov'è il file» \
                 — vincolare e risolvere non stanno nella stessa riga.",
            ),
        ),
        // -- ConfineDiCartella: slash iniziale dei path richiesti -------------
        (
            "crates/fub-services/src/publish/mod.rs::handle_static",
            (
                Family::FolderBoundary,
                "toglie gli slash iniziali del resto del path prima di risolvere il file statico: \
                 il resto arriva da un URL e non da un `DocId`, e la radice si serve come \
                 `index.html`. Diverge da `read_static` perché qui la risoluzione è del canale \
                 servizi con la sua gestione d'errore, là del canale sito.",
            ),
        ),
        (
            "crates/fub-services/src/publish/site.rs::read_static",
            (
                Family::FolderBoundary,
                "toglie gli slash iniziali del path richiesto prima di cercare il file pubblicato: \
                 stessa tolleranza di `handle_static`, ma dentro il canale sito. Diverge da \
                 `resolve_redirect` perché qui il file si serve, là si insegue un redirect — \
                 servire e reindirizzare non stanno nella stessa riga.",
            ),
        ),
        (
            "crates/fub-services/src/publish/site.rs::resolve_redirect",
            (
                Family::FolderBoundary,
                "toglie gli slash iniziali del path richiesto prima di cercarlo nella tabella dei \
                 redirect: la tabella ha chiavi senza slash iniziale e la cortesia dell'URL non deve \
                 mancare la corrispondenza. Diverge da `read_static` perché qui la risposta è un \
                 «altrove», non un file.",
            ),
        ),
        (
            "crates/fub-host/src/link_card.rs::bare_host",
            (
                Family::AsciiCase,
                "confronta l'host dell'icona con quello della pagina e coi nomi delle reti di casa: \
                 l'host di un URL non distingue le maiuscole (RFC 3986). Diverge da \
                 `normalized_host` del kernel perché non decide un permesso: serve solo a non \
                 chiedere un'icona alla rete di casa. Non è un nome di Fub.",
            ),
        ),
        (
            "crates/fub-kernel/src/storage/service_name.rs::fitting_any_case",
            (
                Family::ContextualCase,
                "l'impronta di un nome accorciato, per il lock: su un disco che non distingue le \
                 maiuscole due grafie sono lo stesso file e devono prendere lo stesso lock. Diverge \
                 dalle altre perché sbagliare per eccesso non costa: due file distinti che dividono \
                 un lock si aspettano, e nessuno dei due viene scambiato per l'altro.",
            ),
        ),
        (
            "crates/fub-disegno/src/trasformazioni_css.rs::dichiarata",
            (
                Family::AsciiCase,
                "cerca una proprietà CSS (`transform`, `opacity`) in uno `style` o in un foglio \
                 di un disegno: il CSS scrive i nomi delle proprietà maiuscoli o minuscoli, e \
                 sono ASCII. Gli id e le classi dei selettori non passano di qui: si \
                 confrontano come sono scritti.",
            ),
        ),
        (
            "crates/fub-disegno/src/mappa.rs::dentro_un_testo",
            (
                Family::FolderBoundary,
                "toglie la barra di un tag di chiusura (`</tspan>`) per leggerne il nome: è \
                 sintassi XML, non un percorso, e decide soltanto se il contenuto di un testo si \
                 può copiare per intero. Diverge dalle altre perché nessuna cartella e nessun \
                 file passano di qui.",
            ),
        ),
        (
            "crates/fub-host/src/theme/author.rs::reject_unread_names",
            (
                Family::AsciiCase,
                "riconosce l'estensione `.css` di un file che nessuno leggerebbe, per dirlo a \
                 chi scrive il tema: `Skin.CSS` è un foglio scritto male quanto `stile.css`. \
                 Il nome giusto resta confrontato byte per byte, perché Fub apre solo quello.",
            ),
        ),
    ]
}
