//! **L'allowlist dei comandi Tauri** di [`super`]: ogni comando con la sua
//! ragione, in un file a parte perché il test resti leggibile.

use super::Why;

/// **I comandi Tauri di Fub, tutti e soli, con la loro ragione.**
///
/// Fotografia, non ricordo: un nome che compare qui senza un comando vero è
/// rosso quanto un comando vero che non compare qui.
pub(super) const ALLOWLIST: &[(&str, Why)] = &[
    // --- prima, sopra e attorno al kernel -----------------------------------
    //
    // Aprire un vault è *montare* il kernel: finché non è montato non c'è un
    // registro a cui chiedere, e la domanda «quali vault ci sono» non appartiene
    // a nessuno dei vault che nomina.
    ("open_vault", Why::AppSurface),
    ("close_vault", Why::AppSurface),
    ("list_vaults", Why::AppSurface),
    ("set_current_vault", Why::AppSurface),
    ("initial_vault", Why::AppSurface),
    // L'avviso di sessione (§25.5): la porta della diagnosi «la cartella di
    // configurazione non si può scrivere». Risponde con un **dato**, e la riga
    // che divide (0013) direbbe `query_index` — la stessa obiezione di
    // `pending_keybindings` qui sotto, e la stessa risposta: la risposta non
    // si ricava dal vault, nasce dal bootstrap dell'installazione prima di
    // ogni vault, ed è il caso della finestra vuota quello che conta.
    ("session_notice", Why::AppSurface),
    // L'anagrafe della macchina (§11.1): esiste prima di ogni vault, e sopravvive
    // a tutti. Un vault dimenticato non ha un indice che se ne ricordi.
    ("known_vaults", Why::AppSurface),
    ("set_vault_favorite", Why::AppSurface),
    ("set_vault_look", Why::AppSurface),
    ("forget_vault", Why::AppSurface),
    // Chi questo host sa montare, e chi è acceso: «spento» e «non c'è» sono due
    // stati diversi, e il secondo è l'unico che il kernel sappia dire (0031).
    ("list_bundles", Why::AppSurface),
    ("list_themes", Why::AppSurface),
    ("read_theme", Why::AppSurface),
    // Installare un tema da una cartella scelta dalla persona nella finestra
    // nativa (la webview non passa path): prima la si legge senza scrivere (i
    // cancelli CSS sono della shell), poi si scrive nella configurazione della
    // macchina coi byte controllati (un permesso che vale una volta, e che
    // `discard_theme_folder` scarta dopo un «no»); solo dalla shell principale,
    // e le prime due con `developer.mode` acceso (la regola è dell'host).
    ("check_theme_folder", Why::AppSurface),
    ("install_theme_from_folder", Why::AppSurface),
    ("discard_theme_folder", Why::AppSurface),
    // Collegare la cartella di un tema in sviluppo, scelta nella finestra
    // nativa come sopra: l'host la legge al suo posto e la guarda, e a ogni
    // salvataggio la shell riceve `fub://theme-changed`. Scollegare, e lo stato
    // del collegamento per Aspetto; solo dalla shell principale, collegare
    // con `developer.mode` acceso.
    ("link_theme_folder", Why::AppSurface),
    ("unlink_theme_folder", Why::AppSurface),
    ("theme_link", Why::AppSurface),
    ("set_plugin_enabled", Why::AppSurface),
    // Il ciclo di vita dei motori, che sono del processo e non di un vault:
    // scaldare quello di un'estensione prima della prima apertura, e lasciare
    // andare le cache dei documenti quando la shell chiude l'ultimo. Nessun
    // registro di un vault li possiede, come per i job (K3, T8).
    ("warm_engine", Why::AppSurface),
    ("document_closed", Why::AppSurface),
    // La pagina «Componenti» (A7): lo stato dei componenti non è
    // `program_writable`, come `plugins.disabled` — un componente non deve
    // poter spegnere gli altri — quindi non passa dalle porte generiche, e la
    // scelta la applica solo la shell, come `set_plugin_enabled`.
    ("components_map", Why::AppSurface),
    ("components_apply", Why::AppSurface),
    // Inventario macchina e decisioni persistenti non appartengono al registro
    // di un vault. Queste porte restano sottili e delegano al manager installato.
    ("list_installed_plugins", Why::AppSurface),
    ("install_plugin", Why::AppSurface),
    ("set_installed_plugin_enabled", Why::AppSurface),
    ("set_installed_plugin_consent", Why::AppSurface),
    ("remove_installed_plugin", Why::AppSurface),
    // Fermare un lavoro lungo (§10.3): *elencarli* è una query (`IndexQuery::Jobs`,
    // sono dati), fermarne uno no — e il runner è dell'app, non del kernel (0032).
    ("cancel_job", Why::AppSurface),
    // I tasti che un vault propone e che nessuno ha guardato (§23.13). È la
    // stessa riga di `known_vaults`, e il primo dei tre è quello che vale la
    // pena difendere perché **risponde con dei dati**: la regola direbbe
    // `query_index`, e non regge qui, perché la risposta non si ricava dal
    // vault. Si ricava mettendo il file del vault accanto a ciò che **questa
    // macchina** ha già visto, che è nel registro dei vault — cioè fuori da ogni
    // vault, per la ragione della 0029: un elenco di vault non sta in nessun
    // vault. Un `IndexQuery` che rispondesse sarebbe il canale dati di un vault
    // che legge l'installazione. Gli altri due sono la risposta della persona
    // davanti allo schermo, e scrivono nello stesso registro.
    ("pending_keybindings", Why::AppSurface),
    ("adopt_keybindings", Why::AppSurface),
    ("discard_keybindings", Why::AppSurface),
    // --- demo, supporto e finestre: la macchina attorno ai vault --------------
    //
    // La demo vive nella cartella di configurazione, la diagnostica (e il log dei
    // guasti della pagina) nasce prima di ogni vault e il recovery tocca i file di macchina con
    // backup obbligatorio: niente di tutto questo appartiene a un vault, quindi
    // niente appartiene al registro di un vault. Le finestre documento sono
    // finestre native aperte dalla shell sopra la sessione autorevole.
    ("demo_root", Why::AppSurface),
    ("open_demo", Why::AppSurface),
    ("close_demo", Why::AppSurface),
    ("reset_demo", Why::AppSurface),
    ("startup_diagnostics", Why::AppSurface),
    ("log_client_fault", Why::AppSurface),
    ("support_preview", Why::AppSurface),
    ("support_export", Why::AppSurface),
    ("config_health", Why::AppSurface),
    ("recover_config", Why::AppSurface),
    ("open_document_window", Why::AppSurface),
    ("list_document_windows", Why::AppSurface),
    ("close_document_window", Why::AppSurface),
    ("finish_main_close", Why::AppSurface),
    // --- mobile (P14/F37): il confine OS sopra lo stesso `Host` ---------------
    //
    // Share sheet, storage privato-vs-condiviso, permessi, grant e report
    // JIT/WASM: la via d'ingresso del sistema operativo, che compone il kernel
    // invece di viverci dentro — capture validate e poi applicate dall'unico
    // `Host`, mai un secondo writer.
    ("mobile_validate_capture", Why::AppSurface),
    ("mobile_submit_capture", Why::AppSurface),
    ("mobile_storage_roots", Why::AppSurface),
    ("mobile_storage_preference", Why::AppSurface),
    ("mobile_set_storage_preference", Why::AppSurface),
    ("mobile_wasm_report", Why::AppSurface),
    ("mobile_classify_opened_url", Why::AppSurface),
    ("mobile_register_tree_grant", Why::AppSurface),
    ("mobile_shared_mount_mode", Why::AppSurface),
    ("mobile_pick_tree", Why::AppSurface),
    ("mobile_verify_tree", Why::AppSurface),
    ("mobile_open_shared", Why::AppSurface),
    ("mobile_close_shared", Why::AppSurface),
    ("mobile_copy_tree", Why::AppSurface),
    // --- byte e finestre fidate: la porta è la credenziale --------------------
    //
    // Risorse, viewer e artefatti toccano byte o finestre native: ogni handler
    // apre il gate `guard_trusted_local` su label+origin letti lato nativo,
    // mai su argomenti JS — la legittimità sta in *chi bussa*, non in cosa
    // chiede. Il deposito resta CAS esplicito via `ResourceWrite`, mai
    // overwrite silenziosa.
    ("resource_open", Why::AppSurface),
    ("resource_read_chunk", Why::AppSurface),
    ("resource_close", Why::AppSurface),
    ("resource_write", Why::AppSurface),
    ("viewer_open", Why::AppSurface),
    ("viewer_control", Why::AppSurface),
    ("viewer_save", Why::AppSurface),
    // Le tessere della vista Mappa: byte di un'immagine, non dati del vault
    // (`query_index` non porta byte) né un comando del registro, perché a
    // chi chiedere lo decide un'impostazione di macchina che nessun vault
    // può dare (`Host::map_tile`).
    ("map_tile", Why::AppSurface),
    ("save_artifact", Why::AppSurface),
    ("print_artifact", Why::AppSurface),
    ("reveal_in_system", Why::AppSurface),
    // «Apri con» un'app Craft: avviano o interrogano programmi della
    // macchina, quindi solo la shell principale (`guard_main_shell`).
    ("external_editors", Why::AppSurface),
    ("open_with", Why::AppSurface),
    // Non è un comando del bundle `fub.craft` (A13): `invoke_command` lo
    // raggiungerebbero anche un plugin e l'MCP, e avviare la CLI di un'app
    // vuole il gesto di chi guarda la shell. `craft.preview` resta il comando
    // del bundle, in sola lettura, e non avvia mai niente.
    ("craft_render", Why::AppSurface),
    // --- macchina e catalogo: sopra ogni vault --------------------------------
    //
    // Profili d'impostazione, capacità del frame, inventario installato e
    // catalogo firmato vivono nel livello macchina: esistono prima di ogni
    // vault e sopravvivono a tutti, quindi non appartengono al registro di
    // nessun vault.
    ("settings_profiles", Why::AppSurface),
    ("export_settings_profile", Why::AppSurface),
    ("import_settings_profile", Why::AppSurface),
    ("duplicate_settings_profile", Why::AppSurface),
    ("switch_settings_profile", Why::AppSurface),
    ("reset_settings_profile", Why::AppSurface),
    ("frame_capabilities", Why::AppSurface),
    ("setting_requires_reopen", Why::AppSurface),
    ("plugin_budget_snapshot", Why::AppSurface),
    ("plugin_limited_mode", Why::AppSurface),
    ("catalog_search", Why::AppSurface),
    ("catalog_install", Why::AppSurface),
    ("catalog_update", Why::AppSurface),
    ("catalog_rollback", Why::AppSurface),
    ("catalog_revoke", Why::AppSurface),
    ("catalog_install_theme", Why::AppSurface),
    ("catalog_update_theme", Why::AppSurface),
    ("catalog_rollback_theme", Why::AppSurface),
    ("catalog_revoke_theme", Why::AppSurface),
    // --- i tre ponti, in due metà ciascuno ----------------------------------
    ("list_views", Why::Bridge),
    ("render_view", Why::Bridge),
    ("view_action", Why::Bridge),
    ("list_commands", Why::Bridge),
    ("invoke_command", Why::Bridge),
    ("query_index", Why::Bridge),
    // --- Grid v2: discovery, sessioni sui byte e finestre tipate ------------
    ("list_grid_surfaces", Why::Grid),
    ("open_grid_bytes", Why::Grid),
    ("grid_bytes_window", Why::Grid),
    ("apply_grid_bytes", Why::Grid),
    ("grid_bytes_commands", Why::Grid),
    ("grid_bytes_command", Why::Grid),
    ("close_grid_bytes", Why::Grid),
    // --- il disegno sul motore (K5): istanze del motore e gesti tipati ------
    ("open_drawing", Why::Drawing),
    ("drawing_sync", Why::Drawing),
    ("drawing_gesture", Why::Drawing),
    ("drawing_commands", Why::Drawing),
    ("drawing_command", Why::Drawing),
    ("close_drawing", Why::Drawing),
    // --- la sessione live (0205): un servizio dell'app, con il suo canale ---
    //
    // Listener, TLS e scrittore vivono nel processo dell'app, sul runtime di
    // Tauri, e la sessione appartiene alla finestra che l'ha aperta: nessun
    // registro di vault la conosce, e un comando del registro non potrebbe
    // passarle il canale degli eventi, che è il settimo ponte. Le risposte ai
    // commit sono della shell, che è l'autorità sul disegno.
    ("live_start", Why::AppSurface),
    ("live_pairing", Why::AppSurface),
    ("live_send", Why::AppSurface),
    ("live_status", Why::AppSurface),
    ("live_stop", Why::AppSurface),
    // --- le capacità dell'elenco chiuso, affacciate sull'IPC ----------------
    (
        "read_document",
        Why::ContractCapability("VaultRead::read_document"),
    ),
    (
        "write_document",
        Why::ContractCapability("VaultWrite::write_document"),
    ),
    // Il pacchetto dei documenti (ADR 0255): gli stessi documenti delle due
    // porte qui sopra, ma come byte `.docx` per il worker del motore dei
    // documenti, che li modifica interi. Non sono una capacità dell'elenco
    // chiuso: il pacchetto è del motore della shell, e nessun provider lo
    // chiede. I byte viaggiano come corpo binario, come `resource_write`, e
    // l'host fa le stesse prove della proiezione prima di toccare il file.
    ("read_document_package", Why::AppSurface),
    ("write_document_package", Why::AppSurface),
    // I caratteri installati nel sistema per lo stesso motore (piano
    // dell'editor Word, T22): la finestra non legge le cartelle dei
    // caratteri, e l'host cerca per nome, mai per percorso.
    ("read_document_font", Why::AppSurface),
    ("read_document_rendition", Why::AppSurface),
    // La bozza del pacchetto: il buffer di crash dell'editor dei documenti,
    // con la stessa ragione di `save_draft` qui sotto (il testo non salvato
    // non va a nessun plugin), e i byte interi del `.docx` invece del testo.
    ("save_document_draft", Why::AppSurface),
    ("read_document_draft_package", Why::AppSurface),
    // Qui stavano `list_trash` e `propose_free_name`, ed erano due righe
    // legittime: due capacità del contratto affacciate alla shell. Se ne sono
    // andate col pannello cestino, che dal §1.2 è un `ViewProvider` e le chiede
    // dall'altro lato del confine. Non è una migrazione — non hanno cambiato
    // canale, hanno perso il chiamante — ed è il modo in cui questo elenco
    // accorcia più spesso: non spostando una porta, ma smettendo di averne bisogno.
    // --- ciò che vale perché lo dice questa porta ---------------------------
    ("set_active_context", Why::GateIsCredential),
    ("set_system_locale", Why::GateIsCredential),
    ("set_setting", Why::GateIsCredential),
    ("reset_setting", Why::GateIsCredential),
    ("view_state", Why::GateIsCredential),
    ("set_view_state", Why::GateIsCredential),
    // --- l'organizzazione del vault (§11.3): scritture senza richiedente ----
    ("set_icon", Why::AwaitingClient),
    ("set_pinned", Why::AwaitingClient),
    ("set_space", Why::AwaitingClient),
    ("set_order", Why::AwaitingClient),
    // --- il buffer di crash (§15.2): la stessa forma, e una ragione in più ---
    //
    // Passerebbero la riga che divide — fanno accadere qualcosa, rispondono con
    // niente — e il registro non le può servire perché una capacità non c'è. Qui
    // però l'assenza non è «nessuno l'ha ancora chiesta»: è **deliberata e
    // definitiva**. Il testo che l'utente non ha ancora salvato è il dato più
    // privato che un vault contenga, e una capacità `draft_write` lo
    // consegnerebbe a ogni plugin montato — compresi quelli che a M5 non
    // scriviamo noi. Chi ha bisogno di scriverci è la shell, che non è un
    // plugin: qui la porta **non** aspetta un cliente, aspetta di non averne mai.
    // La lettura invece è già sul canale di tutti (`IndexQuery::Drafts`), perché
    // leggere ciò che si stava scrivendo è ciò che un pannello di recupero fa.
    ("save_draft", Why::AwaitingClient),
    ("discard_draft", Why::AwaitingClient),
    // --- il debito, che il §16.6 nomina e che qui si conta ------------------
    //
    // Il versioning **non è più qui**, e le sue tre righe sono la lezione più
    // utile che questo elenco abbia dato finora. Erano classificate «due letture
    // → `IndexQuery`» e «un comando → il registro», e la classificazione era
    // giusta a metà: il comando è diventato davvero un comando del registro
    // (`version.restore`), ma le due letture non sono migrate da nessuna parte —
    // sono **sparite**, perché chi le faceva era il pannello cronologia di
    // questa shell, e dal §1.2 la cronologia è un `ViewProvider` della feature
    // versioning, che legge dal proprio spazio dati.
    //
    // Cioè: la domanda giusta davanti a un bespoke non è sempre *su che canale
    // lo sposto*, è prima *chi lo chiama, e da che parte del confine dovrebbe
    // stare*. Un `IndexQuery::Versions` scritto a suo tempo sarebbe oggi una
    // rotta del contratto che nessuno percorre.
    // `render_preview` e `render_embed` (0163) non sono più qui: sono passati
    // al canale dati (`IndexQuery::RenderPreview` / `IndexQuery::RenderEmbed`),
    // come l'outline e ogni altra lettura. Un fatto sul vault che solo la
    // shell sapeva chiedere è adesso una domanda del canale di tutti — e un
    // `ViewProvider` che volesse mostrare un documento reso ce l'ha. La
    // [decisione 0163](../../../docs/decisions/0191-ui-dichiarativa-e-renderer.md)
    // ha chiuso l'asimmetria.
];
