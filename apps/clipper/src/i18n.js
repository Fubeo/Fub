/* Fub Clipper — i18n.js
 * Extension-local IT/EN dictionaries (classic script, no imports). The main
 * app catalogs live in apps/client/src/i18n/strings.ts (FrontendIntegration
 * owns them); this file is the clipper-side twin so the extension works
 * standalone. t(key, enFallback): ?lang=it|en override, else
 * navigator.language, else English. setLang(lang) switches at runtime.
 * applyStatic() fills [data-i18n] elements. UMD.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.FubI18n = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var STRINGS = {
    "popup.title": { it: "Ritaglia in Fub", en: "Clip to Fub" },
    "popup.capture": { it: "Acquisizione", en: "Capture" },
    "popup.capture.article": { it: "Articolo (lettore)", en: "Article (reader)" },
    "popup.capture.selection": { it: "Selezione", en: "Selection" },
    "popup.capture.highlights": { it: "Evidenziazioni", en: "Highlights" },
    "popup.template": { it: "Modello", en: "Template" },
    "popup.template.default": { it: "Ritaglio predefinito", en: "Default clip" },
    "popup.template.hint": { it: "Importa/esporta i modelli nelle Opzioni.", en: "Import/export templates in Options." },
    "popup.title.label": { it: "Titolo", en: "Title" },
    "popup.mode": { it: "Modalità destinazione", en: "Destination mode" },
    "popup.mode.create": { it: "Nuova nota", en: "New note" },
    "popup.mode.append": { it: "Accoda alla nota", en: "Append to note" },
    "popup.mode.prepend": { it: "Preponi alla nota", en: "Prepend to note" },
    "popup.mode.daily": { it: "Nota giornaliera", en: "Daily note" },
    "popup.vault": { it: "Vault (facoltativo, confermato nell'app)", en: "Vault (optional, confirmed in app)" },
    "popup.folder": { it: "Cartella (facoltativa, relativa)", en: "Folder (optional, relative)" },
    "popup.note": { it: "Nota (facoltativa, percorso relativo)", en: "Note (optional, relative path)" },
    "popup.preview": { it: "Anteprima (Markdown)", en: "Preview (Markdown)" },
    "popup.images": { it: "Immagini", en: "Images" },
    "popup.images.none": { it: "Nessuna immagine trovata.", en: "No images found." },
    "popup.images.attach": { it: "Allega le immagini selezionate al vault abbinato (solo canale nativo, dopo consenso esplicito all'origine; nessun download automatico)", en: "Attach checked images to the paired vault (native channel only, after explicit origin grant; never fetch automatically)" },
    "popup.images.attached": { it: "allegati", en: "attached" },
    "popup.images.attach.needs_native": { it: "Immagini non scaricate né allegate: serve prima un'acquisizione nativa abbinata riuscita.", en: "Images were not fetched or attached: a paired native capture must succeed first." },
    "popup.images.changed": { it: "Immagini non scaricate: l'acquisizione è cambiata durante l'invio.", en: "Images were not downloaded: the capture changed while it was being sent." },
    "popup.highlights.persist": { it: "Salva le evidenziazioni per questa pagina (disattivato in partenza; ripristino quando riapri il clipper)", en: "Save highlights for this page (off by default; restored when you reopen the clipper)" },
    "popup.highlights.clear": { it: "Cancella le evidenziazioni salvate di questa pagina", en: "Clear this page's saved highlights" },
    "popup.highlights.export": { it: "Esporta evidenziazioni salvate", en: "Export saved highlights" },
    "popup.highlights.saved": { it: "Evidenziazioni salvate in locale per questa pagina.", en: "Highlights saved locally for this page." },
    "popup.highlights.cleared": { it: "Evidenziazioni cancellate per questa pagina.", en: "Highlights cleared for this page." },
    "popup.highlights.removed": { it: "Evidenziazioni salvate rimosse per questa pagina.", en: "Saved highlights removed for this page." },
    "popup.highlights.failed": { it: "Impossibile salvare o cancellare le evidenziazioni nello storage dell'estensione.", en: "Could not save or clear highlights in extension storage." },
    "popup.highlights.limit": { it: "Per ogni pagina si salvano al più 100 evidenziazioni: le nuove restano segnate qui, ma non sono salvate.", en: "At most 100 highlights are saved per page: new ones stay marked here, but are not saved." },
    "popup.highlights.skipped.one": { it: "1 evidenziazione salvata non trovata in questa pagina (resta salvata).", en: "1 saved highlight was not found in this page (it stays saved)." },
    "popup.highlights.skipped.many": { it: "{n} evidenziazioni salvate non trovate in questa pagina (restano salvate).", en: "{n} saved highlights were not found in this page (they stay saved)." },
    "popup.highlight.persisted": { it: "Evidenziazione salvata in locale anche dopo il ricaricamento.", en: "Highlight saved locally when this page reloads." },
    "popup.send": { it: "Invia a Fub", en: "Send to Fub" },
    "popup.copy": { it: "Copia JSON file", en: "Copy file JSON" },
    "popup.menu.page": { it: "Ritaglia la pagina in Fub", en: "Clip page to Fub" },
    "popup.menu.selection": { it: "Ritaglia la selezione in Fub", en: "Clip selection to Fub" },
    "popup.menu.highlight": { it: "Evidenzia la selezione (Fub)", en: "Highlight selection (Fub)" },
    "popup.transport.uri": { it: "Importazione NON autenticata: l'app Fub si è aperta — conferma vault e destinazione lì. Stesso nonce, puoi riprovare.", en: "UNAUTHENTICATED import: Fub app opened — confirm vault + destination there. Same nonce, safe to retry." },
    "popup.transport.file": { it: "Salvato — esegui `fub-cli capture --file <it>`. Stesso nonce, puoi riprovare.", en: "Saved — run `fub-cli capture --file <it>`. Same nonce, safe to retry." },
    "popup.transport.not_delivered": { it: "Non arrivata a Fub: il browser non ha aperto l'app. Usa Copia JSON file, poi `fub-cli capture --file <it>`.", en: "Did not reach Fub: the browser did not open the app. Use Copy file JSON, then `fub-cli capture --file <it>`." },
    "popup.pairing.required": { it: "Abbinamento richiesto: esegui `fub-cli pair pair --extension-id {id}` e riprova con lo stesso nonce.", en: "Needs pairing: run `fub-cli pair pair --extension-id {id}` first, then retry with the same nonce." },
    "popup.native.setup": { it: "Per l'invio autenticato installa l'host nativo: `fub-cli native-install --extension-id {id} --yes`, poi `fub-cli pair pair --extension-id {id}`.", en: "For authenticated delivery install the native host: `fub-cli native-install --extension-id {id} --yes`, then `fub-cli pair pair --extension-id {id}`." },
    "popup.ai.title": { it: "Assistente (opt-in, disattivato in partenza)", en: "Assistant (opt-in, off by default)" },
    "popup.ai.disabled": { it: "Assistente disabilitato. Attivalo nelle Opzioni; nulla viene inviato finché non vedi l'anteprima e premi Chiedi.", en: "Assistant disabled. Enable it in Options; nothing is sent anywhere until you preview and press Ask." },
    "popup.trigger.nomatch": { it: "Il trigger del modello non corrisponde a questa pagina — mostro l'acquisizione grezza.", en: "Template trigger does not match this page — showing raw capture." },
    "popup.nodes": { it: "nodo/i", en: "node(s)" },
    "popup.selection.none": { it: "Nella pagina non c'è niente di selezionato: ritaglio l'articolo intero.", en: "Nothing is selected on the page: the whole article is captured." },
    "popup.highlights.none": { it: "Questa pagina non ha evidenziazioni: ritaglio l'articolo intero.", en: "This page has no highlights: the whole article is captured." },
    "popup.structured": { it: "strutturati", en: "structured" },
    "popup.notes": { it: "note di acquisizione", en: "capture notes" },
    "popup.template.cut": { it: "Il modello ha preso solo la prima parte dei dati: gli elenchi si fermano a 50 voci, un testo a 20.000 caratteri.", en: "The template took only the first part of the data: lists stop at 50 items, a text at 20,000 characters." },
    "popup.selection.cut": { it: "La selezione è molto lunga: è stata catturata solo la prima parte.", en: "The selection is very long: only its first part was captured." },
    "popup.highlights.cut": { it: "Le evidenziazioni sono troppe, o una è molto lunga: è stata catturata solo la prima parte.", en: "Too many highlights, or one is very long: only the first part was captured." },
    "popup.nodes.cut": { it: "catturata solo la prima parte", en: "only the first part was captured" },
    "popup.article.truncated": { it: "La pagina è molto lunga: è stata catturata solo la prima parte.", en: "The page is very long: only its first part was captured." },
    "popup.images.started": { it: "Download immagini avviato per", en: "Image download started for" },
    "popup.images.files": { it: "file", en: "file(s)" },
    "popup.images.save": { it: "Salva", en: "Save" },
    "popup.copied": { it: "file .fubcapture.json copiato", en: "Copied .fubcapture.json" },
    "popup.chars": { it: "caratteri", en: "chars" },
    "popup.reader": { it: "lettore", en: "reader" },
    "popup.highlight.marked": { it: "Evidenziazione marcata in questa pagina (persa al ricaricamento — acquisiscila ora con Invia o Copia).", en: "Highlight marked in this page (lost on reload — capture it with Send or Copy now)." },
    "popup.highlight.none": { it: "Nessuna selezione da evidenziare.", en: "No selection to highlight." },
    "popup.highlight.blocked": { it: "impossibile evidenziare in questa pagina", en: "cannot highlight on this page" },
    "popup.read.blocked": { it: "impossibile leggere questa pagina (lo script di contenuto è bloccato qui)", en: "could not read this page (the content script is blocked here)" },
    "popup.tab.none": { it: "nessuna scheda attiva", en: "no active tab" },
    "popup.capture.empty": { it: "nulla ancora acquisito", en: "nothing captured yet" },
    "popup.clipboard.refused": { it: "appunti rifiutati", en: "clipboard refused" },
    "popup.convert.invalid": { it: "conversione non valida", en: "invalid conversion" },
    "popup.template.invalid": { it: "modello non valido", en: "invalid template" },
    "popup.template.too_long": { it: "La nota è troppo lunga per questo modello (oltre 1 MiB) — mostro l'acquisizione grezza.", en: "The note is too long for this template (over 1 MiB) — showing raw capture." },
    "popup.ai.local": { it: "Locale", en: "Local" },
    "popup.ai.remote": { it: "Remoto", en: "Remote" },
    "popup.ai.leaves": { it: "Il contesto LASCIERÀ il dispositivo su Chiedi — l'anteprima mostra esattamente cosa.", en: "Context WILL leave the device on Ask — preview shows exactly what." },
    "popup.ai.stays": { it: "Resta su localhost. Prima l'anteprima, poi Chiedi.", en: "Stays on localhost. Preview first, then Ask." },
    "popup.ai.ask": { it: "Chiedi", en: "Ask" },
    "popup.ai.result": { it: "Risultato (non scrive mai da solo — copia ciò che vuoi)", en: "Result (never writes automatically — copy what you want)" },
    "options.title": { it: "Fub Clipper — Opzioni", en: "Fub Clipper — Options" },
    "options.templates": { it: "Modelli", en: "Templates" },
    "options.templates.hint": { it: "Importa/esporta i modelli come JSON. I modelli portano trigger, modalità, variabili, filtri e logica limitata — mai JavaScript arbitrario.", en: "Import/export templates as JSON. Templates carry triggers, target mode, variables, filters and bounded logic — never arbitrary JavaScript." },
    "options.selectors": { it: "Selettori", en: "Selectors" },
    "options.selectors.hint": { it: "Fino a 16 selettori CSS catturati con ogni ritaglio. I selettori non validi sono segnalati, mai eseguiti come codice.", en: "Up to 16 custom CSS selectors captured with every clip. Invalid selectors are reported, never executed as code." },
    "options.ai": { it: "Assistente (opt-in)", en: "Assistant (opt-in)" },
    "options.origins": { it: "Origini consentite", en: "Allowed origins" },
    "options.origins.hint": { it: "Provider e host immagini richiedono il tuo consenso esplicito (una per riga, https://host/ — il loopback non ne ha bisogno). Le richieste verso origini non elencate sono rifiutate prima di ogni chiamata, e optional_host_permissions rispecchia questa lista così il browser chiede prima.", en: "Provider and image hosts need your explicit origin grant (one per line, https://host/ — loopback needs none). Requests to unlisted origins are refused before any network call, and optional_host_permissions mirrors this list so the browser asks first." },
    "options.origins.hint.short": { it: "Opzioni > Origini", en: "Options > Origins" },
    "options.origins.provider": { it: "Origini provider (una per riga, https; il loopback non richiede consenso)", en: "Provider origins (one per line, https; loopback needs no grant)" },
    "options.origins.save": { it: "Salva origini", en: "Save origins" },
    "options.origins.dropped": { it: "Non salvate, perché non sono indirizzi https:// o sono più di 32: ", en: "Not saved, because they are not https:// addresses or there are more than 32: " },
    "options.origins.saved": { it: "Origini salvate. Richiedi il permesso browser per rispecchiarle.", en: "Origins saved. Request browser permission to mirror them." },
    "options.templates.json": { it: "modelli: JSON non valido", en: "templates: invalid JSON" },
    "options.templates.array": { it: "modelli: deve essere un array JSON", en: "templates: must be a JSON array" },
    "options.templates.saved": { it: "Modelli salvati.", en: "Templates saved." },
    "options.templates.imported": { it: "Importati — premi Convalida e salva.", en: "Imported — press Validate & save." },
    "options.selectors.json": { it: "selettori: JSON non valido", en: "selectors: invalid JSON" },
    "options.selectors.max": { it: "selettori: massimo 16 voci", en: "selectors: max 16 entries" },
    "options.selectors.required": { it: "selettore richiesto", en: "selector required" },
    "options.selectors.invalid": { it: "selettore CSS non valido", en: "invalid CSS selector" },
    "options.selectors.saved": { it: "Selettori salvati.", en: "Selectors saved." },
    "options.perms.disabled": { it: "assistente disabilitato: nessuna origine provider necessaria.", en: "assistant disabled: no provider origin needed." },
    "options.key.forgotten": { it: "Chiave dimenticata: tolta dalla memoria del browser e da questo dispositivo.", en: "Key forgotten: removed from the browser's memory and from this device." },
    "options.key.label": { it: "Chiave API remota (mai in pagine, indirizzi o catture)", en: "Remote API key (never in pages, addresses or captures)" },
    "options.key.show": { it: "Mostra la chiave", en: "Show key" },
    "options.key.hide": { it: "Nascondi la chiave", en: "Hide key" },
    "options.key.forget": { it: "Dimentica la chiave", en: "Forget the key" },
    "options.key.remember": { it: "Ricorda la chiave su questo dispositivo", en: "Remember the key on this device" },
    "options.key.remember.hint": { it: "Spenta: la chiave resta nella memoria del browser e sparisce quando chiudi il browser. Accesa: la chiave è scritta nel profilo del browser su questo disco, dove la possono leggere i programmi che girano col tuo utente o chi ha una copia del profilo.", en: "Off: the key stays in the browser's memory and is gone when you close the browser. On: the key is written to the browser profile on this disk, where programs running as you, or a copy of your profile, can read it." },
    "options.key.none": { it: "Nessuna chiave salvata.", en: "No key saved." },
    "options.key.session": { it: "Chiave tenuta finché il browser resta aperto.", en: "Key kept until the browser closes." },
    "options.key.local": { it: "Chiave ricordata su questo dispositivo.", en: "Key remembered on this device." },
    "options.key.nosession": { it: "Questo browser non sa tenere la chiave solo fino alla chiusura: per usare una chiave accendi «Ricorda».", en: "This browser cannot keep the key only until it closes: to use a key, tick Remember." },
    "options.key.invalid": { it: "La chiave non può contenere spazi e non può superare 512 caratteri.", en: "The key cannot contain spaces and must be at most 512 characters." },
    "options.key.missing": { it: "Manca la chiave dell'assistente remoto: scrivila nelle Opzioni (se non hai acceso «Ricorda», va riscritta dopo ogni riavvio del browser).", en: "The remote assistant key is missing: enter it in Options (unless Remember is on, enter it again after each browser restart)." },
    "options.storage.none": { it: "nessuno storage di estensione in questo contesto", en: "no extension storage in this context" },
    "errors.unavailable": { it: "Non disponibile", en: "Unavailable" },
    "errors.not_found": { it: "Non trovato", en: "Not found" },
    "errors.conflict": { it: "Conflitto", en: "Conflict" },
    "errors.bad_args": { it: "Richiesta non valida", en: "Bad request" },
    "errors.needs_pairing": { it: "Richiede abbinamento", en: "Needs pairing" },
    "errors.denied": { it: "Negato", en: "Denied" },
    "popup.highlight": { it: "Evidenzia selezione", en: "Highlight selection" },
    "popup.transport.native.ok": { it: "Inviato via host nativo abbinato. Stesso nonce, puoi riprovare.", en: "Sent via paired native host. Same nonce, safe to retry." },
    "options.ai.https": { it: "assistente: la base remota deve essere https://", en: "assistant: remote base URL must be https://" },
    "options.ai.saved": { it: "Impostazioni assistente salvate.", en: "Assistant settings saved." },
    "options.ai.invalid": { it: "controlla le base URL", en: "check base URLs" },
    "options.ai.preview": { it: "Mostra anteprima", en: "Preview request" },
    "options.origins.images": { it: "Origini immagini (download espliciti)", en: "Image origins (explicit downloads)" },
    "options.origins.request": { it: "Richiedi permesso browser", en: "Request browser permission" },
    "options.perms": { it: "Stato permessi", en: "Permission state" },
    "options.perms.granted": { it: "Permesso browser concesso.", en: "Browser permission granted." },
    "options.perms.declined": { it: "Permesso browser rifiutato — le richieste restano bloccate.", en: "Browser permission declined — requests stay refused." },
    "options.perms.unavailable": { it: "API permessi non disponibile qui", en: "permissions API unavailable here" },
    "popup.untitled": { it: "Senza titolo", en: "Untitled" },
    "popup.transport.manual": { it: "Non salvata: il browser non ha scritto il file. Usa Copia JSON file, salvalo in un file, poi `fub-cli capture --file <it>`.", en: "Not saved: the browser did not write the file. Use Copy file JSON, save it to a file, then `fub-cli capture --file <it>`." },
    "popup.images.completed": { it: "scaricati", en: "downloaded" },
    "popup.images.manual": { it: "pronti da salvare", en: "ready to save" },
    "popup.images.failed": { it: "non scaricati", en: "not downloaded" },
    "popup.images.over": { it: "{n} immagini lasciate fuori: al massimo {max} per volta.", en: "{n} images were left out: at most {max} at a time." },
    "popup.images.unusable": { it: "{n} immagini hanno un indirizzo che non si può scaricare.", en: "{n} images have an address that cannot be downloaded." },
    "popup.invalid.vault": { it: "Il vault non può superare 256 caratteri.", en: "The vault cannot be longer than 256 characters." },
    "popup.invalid.folder": { it: "La cartella va scritta a partire dal vault, come Ritagli/Web: senza «..», senza barra all'inizio e senza barre rovesciate.", en: "Write the folder starting from the vault, like Clips/Web: no “..”, no leading slash and no backslashes." },
    "popup.invalid.note": { it: "La nota va scritta a partire dal vault, come Ritagli/articolo.md: senza «..», senza barra all'inizio e senza barre rovesciate.", en: "Write the note starting from the vault, like Clips/article.md: no “..”, no leading slash and no backslashes." },
    "popup.invalid.title": { it: "Il titolo deve avere da 1 a 512 caratteri.", en: "The title must have 1 to 512 characters." },
    "popup.invalid.markdown": { it: "Il testo è troppo lungo per una cattura (oltre 1 MiB): seleziona una parte della pagina.", en: "The text is too long for one capture (over 1 MiB): select a part of the page." },
    "popup.invalid.empty": { it: "Non c'è testo da ritagliare.", en: "There is no text to clip." },
    "popup.invalid.properties": { it: "Il modello dà troppe proprietà alla nota, o una troppo lunga o con un nome non valido.", en: "The template gives the note too many properties, or one that is too long or has an invalid name." },
    "popup.note.asset_limit": { it: "Troppe immagini: quelle in più restano come indirizzo.", en: "Too many images: the extra ones stay as addresses." },
    "popup.note.dropped": { it: "Tolto il contenuto di <{name}>.", en: "Dropped <{name}> content." },
    "popup.note.dropped_event": { it: "Tolto un comando nascosto nella pagina.", en: "Dropped a command hidden in the page." },
    "popup.note.dropped_javascript": { it: "Tolto un link che eseguiva codice.", en: "Dropped a link that ran code." },
    "popup.note.kept_non_http": { it: "Un link che non si può aprire resta come testo.", en: "A link that cannot be opened stays as text." },
    "popup.note.non_http_image": { it: "Di un'immagine dentro la pagina resta solo la descrizione.", en: "Only the description is kept of an image embedded in the page." },
    "popup.note.list_nesting": { it: "Un elenco ha troppi livelli: gli ultimi sono messi sullo stesso.", en: "A list has too many levels: the last ones are put on the same one." },
    "popup.note.converted_from_selection": { it: "Ritagliata solo la selezione.", en: "Only the selection was clipped." },
    "popup.note.body_truncated": { it: "Il testo è stato tagliato a 1 MiB, il massimo di una cattura.", en: "The text was cut at 1 MiB, the most a capture can hold." },
    "popup.ai.prompt": { it: "Istruzione", en: "Instruction" },
    "popup.ai.request": { it: "Anteprima della richiesta (testo esatto)", en: "Request preview (exact payload)" },
    "popup.ai.preview": { it: "Mostra anteprima", en: "Preview request" },
    "popup.ai.context": { it: "contesto inviato", en: "context sent" },
    "popup.ai.error.local_url": { it: "L'indirizzo del modello locale dev'essere http://127.0.0.1:porta o http://localhost:porta (Opzioni).", en: "The local model address must be http://127.0.0.1:port or http://localhost:port (Options)." },
    "popup.ai.error.remote_url": { it: "L'indirizzo del servizio remoto deve cominciare con https:// (Opzioni).", en: "The remote service address must start with https:// (Options)." },
    "popup.ai.error.url_credentials": { it: "L'indirizzo dell'assistente non può contenere nome utente e password (Opzioni).", en: "The assistant address cannot contain a user name and password (Options)." },
    "popup.ai.error.disabled": { it: "L'assistente è spento: accendilo nelle Opzioni.", en: "The assistant is off: turn it on in Options." },
    "popup.ai.error.changed": { it: "Le impostazioni dell'assistente sono cambiate: mostra di nuovo l'anteprima.", en: "The assistant settings changed: preview the request again." },
    "popup.ai.error.origin": { it: "Questo servizio non è fra le origini consentite: aggiungilo in Opzioni > Origini.", en: "This service is not among the allowed origins: add it in Options > Origins." },
    "popup.ai.error.no_answer": { it: "L'assistente non ha risposto: controlla che sia acceso e raggiungibile.", en: "The assistant did not answer: check that it is running and reachable." },
    "popup.ai.error.refused": { it: "L'assistente ha rifiutato la richiesta (HTTP {status}).", en: "The assistant refused the request (HTTP {status})." },
    "options.templates.export": { it: "Esporta i modelli (JSON)", en: "Export templates JSON" },
    "options.templates.text": { it: "Modelli (elenco JSON)", en: "Templates (JSON array)" },
    "options.templates.save": { it: "Convalida e salva i modelli", en: "Validate & save templates" },
    "options.selectors.text": { it: "Selettori (JSON: [{name, selector}])", en: "Selectors (JSON: [{name, selector}])" },
    "options.selectors.save": { it: "Convalida e salva i selettori", en: "Validate & save selectors" },
    "options.ai.off": { it: "Spento in partenza.", en: "Off by default." },
    "options.ai.warning": { it: "Da acceso, il testo della pagina va al servizio scelto solo dopo che hai visto la richiesta esatta e premuto Chiedi, mai da solo. Le risposte non si scrivono nel vault da sé.", en: "When enabled, page context is sent to the configured provider only after you preview the exact request and press Ask — never automatically. Results never write to the vault by themselves." },
    "options.ai.enable": { it: "Accendi l'assistente", en: "Enable assistant (opt-in)" },
    "options.ai.provider": { it: "Servizio", en: "Provider" },
    "options.ai.provider.local": { it: "Modello locale (compatibile con Ollama, su questo computer)", en: "Local model (Ollama-compatible, localhost)" },
    "options.ai.provider.remote": { it: "Servizio remoto compatibile con OpenAI (serve una chiave API)", en: "Remote OpenAI-compatible endpoint (API key required)" },
    "options.ai.local.base": { it: "Indirizzo del modello locale", en: "Local base URL" },
    "options.ai.local.model": { it: "Modello locale", en: "Local model" },
    "options.ai.remote.base": { it: "Indirizzo del servizio remoto (solo https)", en: "Remote base URL (https only)" },
    "options.ai.remote.model": { it: "Modello remoto", en: "Remote model" },
    "options.ai.context": { it: "Testo inviato con Chiedi", en: "Default context sent on Ask" },
    "options.ai.context.article": { it: "Articolo", en: "Article" },
    "options.ai.context.custom": { it: "Personalizzato (scritto ogni volta)", en: "Custom (typed per request)" },
    "options.ai.save": { it: "Salva le impostazioni dell'assistente", en: "Save assistant settings" }
  };

  var lang = null;

  function detect() {
    try {
      var q = typeof location !== "undefined" && location.search ? location.search : "";
      var m = /[?&]lang=(it|en)\b/.exec(q);
      if (m) return m[1];
    } catch (e) { /* ignore */ }
    try {
      var n = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en";
      if (/^it\b/i.test(n)) return "it";
    } catch (e2) { /* ignore */ }
    return "en";
  }

  function current() {
    if (!lang) lang = detect();
    return lang;
  }

  function setLang(l) {
    lang = l === "it" ? "it" : "en";
    try {
      if (typeof document !== "undefined") document.documentElement.lang = lang;
    } catch (e) { /* ignore */ }
    return lang;
  }

  function t(key, fallback) {
    var e = STRINGS[key];
    if (!e) return fallback !== undefined ? fallback : key;
    var l = current();
    return e[l] !== undefined ? e[l] : (fallback !== undefined ? fallback : e.en);
  }

  function applyStatic() {
    // Elements with data-i18n="key" get their text from the dictionary.
    try {
      if (typeof document === "undefined") return;
      var els = document.querySelectorAll("[data-i18n]");
      for (var i = 0; i < els.length; i++) {
        var k = els[i].getAttribute("data-i18n");
        if (k && STRINGS[k]) els[i].textContent = t(k, els[i].textContent);
      }
      document.documentElement.lang = current();
    } catch (e) { /* ignore */ }
  }

  return {
    STRINGS: STRINGS,
    current: current,
    setLang: setLang,
    t: t,
    applyStatic: applyStatic
  };
});
