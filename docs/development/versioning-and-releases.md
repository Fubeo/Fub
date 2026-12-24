# Versionamento e release

> **Domanda:** quali versioni esistono, chi proteggono e come si prepara un
> rilascio?
> **Fonti autorevoli:** manifest, `ABI_VERSION`, package WIT e `SchemaVersion`.

## Tre promesse

| Versione | Protegge | Fonte |
|---|---|---|
| applicazione e crate | chi compila o installa Fub | `Cargo.toml`, `apps/client/package.json` |
| ABI | plugin già compilati | Rust e `package fub:abi` |
| schema su disco | file che sopravvivono all'app | costanti `SchemaVersion` |

Questi numeri cambiano in momenti diversi.

## Versione dell'applicazione

Il workspace usa una versione comune finché i crate non vengono pubblicati con
cicli indipendenti. Il frontend porta la stessa versione del prodotto.

Prima di `1.0`, una minor può essere incompatibile secondo SemVer, ma una
rottura va comunque dichiarata e motivata.

L'MSRV fa parte della promessa di build. La CI pinna Rust 1.95, la
`rust-version` più alta fra i motori copiati in `vendor/`: l'MSRV di Fub
segue la loro
([ADR 0221](../decisions/0221-i-motori-si-seguono-da-vicino.md)). Alzarlo è
una decisione deliberata e richiede aggiornamento di manifest, CI e guide.

## Versione ABI

Il contratto corrente è `fub:abi@0.2.0`. La linea `0.2` aggiunge soltanto
forme additive per le capacità consegnate (fra queste Grid a byte, la versione
2; la versione 1 non è in nessuno snapshot congelato ed è uscita con
l'[ADR 0218](../decisions/0218-via-il-fubsheet-e-la-versione-1-di-grid.md)); le versioni dei
protocolli di superficie restano indipendenti da ABI e formati.

La regola di caricamento:

| Plugin | Host | Esito |
|---|---|---|
| major diversa | qualunque | rifiuto |
| stessa major, minor plugin minore o uguale | più nuovo o uguale | accetto |
| stessa major, minor plugin maggiore | più vecchio | rifiuto |
| versione non valida | qualunque | rifiuto |

La patch non cambia la superficie.

Dopo il freeze, una minor cresce soltanto per aggiunta. Il test confronta il WIT
vivo con gli snapshot in `crates/fub-abi/wit/frozen/`.

Una rottura del contratto non si nasconde aggiornando lo snapshot: richiede la
strategia di compatibilità e, quando necessario, una nuova major.

## Versioni degli schemi

Ogni formato persistente ha una versione propria.


La tabella seguente è l'inventario canonico dei formati persistenti. Il test
[`schemas_on_disk.rs`](../../crates/fub-app/tests/schemas_on_disk.rs) la
confronta in entrambi i versi con le costanti `SchemaVersion`: una riga mancante,
un percorso obsoleto o un numero divergente fanno fallire la CI.

| Schema | Dove | Versione | Contenuto |
|---|---|---:|---|
| registro dei vault | [`crates/fub-host/src/vaults.rs:51`](../../crates/fub-host/src/vaults.rs) | 1 | vault conosciuti dalla macchina |
| organizzazione | [`crates/fub-kernel/src/organization.rs:80`](../../crates/fub-kernel/src/organization.rs) | 1 | albero, icone, spazi e voci appuntate |
| stato di vista | [`crates/fub-kernel/src/viewstate.rs:57`](../../crates/fub-kernel/src/viewstate.rs) | 1 | posizione e stato per esemplare di vista |
| anagrafe | [`crates/fub-kernel/src/entries.rs:152`](../../crates/fub-kernel/src/entries.rs) | 5 | metadati indicizzati delle voci |
| impostazioni | [`crates/fub-kernel/src/settings.rs:115`](../../crates/fub-kernel/src/settings.rs) | 2 | valori per vault e macchina |
| versioning | [`crates/fub-features/src/versioning/store.rs:6`](../../crates/fub-features/src/versioning/store.rs) | 2 | snapshot dei file |
| snapshot globale | [`crates/fub-kernel/src/snapshot.rs:26`](../../crates/fub-kernel/src/snapshot.rs) | 1 | manifest autorevole, contenitore e record di recovery |
| indice di ricerca | [`crates/fub-features/src/search.rs:159`](../../crates/fub-features/src/search.rs) | 11 | campi, opzioni e tokenizer dell'indice |
| registro delle mutazioni | [`crates/fub-kernel/src/journal.rs:178`](../../crates/fub-kernel/src/journal.rs) | 1 | mutazioni applicate al vault |
| bozze | [`crates/fub-kernel/src/drafts.rs:111`](../../crates/fub-kernel/src/drafts.rs) | 1 | contenuto non ancora salvato |
| bundle diagnostico | [`crates/fub-kernel/src/maintenance.rs:242`](../../crates/fub-kernel/src/maintenance.rs) | 1 | copia dei fatti raccolti per la diagnostica |
| sidecar del cestino | [`crates/fub-kernel/src/vault.rs:174`](../../crates/fub-kernel/src/vault.rs) | 1 | provenienza di una voce cestinata |

### Derivato

Se il file è ricostruibile:

1. riconosci versione incompatibile;
2. non leggere parzialmente;
3. elimina o isola il derivato;
4. ricostruisci dalla fonte autorevole.

### Autorevole

Se il file contiene dati non ricostruibili:

1. rifiuta una versione futura;
2. migra in una scrittura atomica;
3. conserva il valore precedente in caso di errore;
4. prova upgrade, dati corrotti e interruzione.

Un fallback silenzioso è ammesso soltanto quando la perdita del sidecar non può
perdere il contenuto dell'utente e il comportamento degradato è definito.

## Preparare una release

```mermaid
flowchart LR
    FREEZE["freeze del contenuto"] --> VERIFY["test e guard"]
    VERIFY --> VERSION["aggiorna versioni"]
    VERSION --> CHANGELOG["completa changelog"]
    CHANGELOG --> BUILD["build riproducibile"]
    BUILD --> SBOM["SBOM e audit"]
    SBOM --> TAG["tag firmato"]
    TAG --> ARTIFACT["artefatti e note"]
```

### Procedura

1. chiudi o sposta fuori dalla release il lavoro incompleto;
2. esegui CI su tutte le piattaforme;
3. verifica WIT e schemi;
4. aggiorna versione del prodotto e lockfile;
5. sposta le voci da `Non rilasciato` alla versione;
6. genera la SBOM: `node .github/scripts/sbom.mjs --out fub-sbom.spdx.json`;
7. spingi il tag `vX.Y.Z`: il workflow costruisce gli artefatti;
8. completa le note della release bozza;
9. verifica installazione e avvio dagli artefatti, poi pubblica la bozza;
10. riapri `Non rilasciato`.

### Coerenza della versione

La versione del prodotto sta in sei posti: `[workspace.package]` di
`Cargo.toml`, le tre configurazioni Tauri (`crates/fub-app/tauri.conf.json`,
`tauri.android.conf.json` e `tauri.ios.conf.json`), `apps/client/package.json`
e il suo lockfile. `node .github/scripts/check-release-version.mjs [vX.Y.Z]` li
confronta fra loro e, se lo riceve, con il tag. La CI lo esegue senza tag; il
workflow di rilascio con il tag che lo ha avviato.

### Artefatti

[`release.yml`](../../.github/workflows/release.yml) parte da un tag `v*`:

1. passa dal cancello
   ([`check-release-gate.mjs`](../../.github/scripts/check-release-gate.mjs)):
   il commit del tag deve avere una corsa di `ci.yml` completa e verde in ogni
   job, banchi, WebView vera, LibreOffice e librerie a runtime compresi (la
   corsa di un push non ha le foto: si lancia `ci.yml` a mano sul tag; la
   settimanale non conta, e un job saltato non è verde), e un tag del
   canale stabile deve avere i segreti di firma;
2. controlla le versioni e crea la release **bozza**, se non esiste; si ferma
   se la release è già pubblicata;
3. su Linux (Ubuntu 22.04) e Windows esegue `npm ci` e
   `cargo tauri build --config crates/fub-app/tauri.conf.json` (su Windows
   anche con `bundle-windows.json`, che aggiunge il file delle licenze);
4. raccoglie `.deb`, `.rpm`, `.AppImage`, `.msi` e `-setup.exe`,
   e a parte costruisce il Flatpak (sezione [Flatpak](#flatpak)), ciascuno
   con un file `.sha256` accanto, e ne attesta la provenienza (Sigstore,
   legata a commit e workflow);
5. li carica come artefatti della corsa e nella release bozza, senza mai
   sostituire un asset che c'è già;
6. riscarica la bozza e, per ogni installer, controlla digest e attestazione
   con `gh attestation verify`, firmata da `release.yml` sul commit del tag;
   un file della bozza senza il suo `.sha256`, o un `.sha256` che nomina un
   altro file, ferma la verifica.

Il tag va spinto dopo che la CI del suo commit è finita: se la corsa manca o è
ancora in corso il cancello ferma il rilascio, e basta rilanciare il workflow.
Su `main` gira una corsa alla volta, quindi un commit superato da uno più nuovo
mentre aspettava non ha la sua (resta `cancelled`, senza job). Si sceglie un
commit che ce l'ha, oppure la si fa girare: se la corsa annullata c'è,
`gh run rerun <corsa>` quando su `main` non ne gira un'altra; se no, a mano sul
tag (`gh workflow run ci.yml --ref v<versione>`), che sta su quel commit.
Per rifare un installer lo si toglie a mano dalla bozza.

Avviato a mano (`workflow_dispatch`) costruisce gli stessi artefatti senza
toccare le release.

Il mobile ha un workflow suo, [`mobile.yml`](../../.github/workflows/mobile.yml),
in pausa e lanciato soltanto a mano ([scelte temporanee](../project/scelte-temporanee.md)),
che non pubblica niente: su Android genera il progetto
(`cargo tauri android init --ci`), fonde i template nativi con
`crates/fub-app/mobile/install-mobile.sh` e ne verifica la fusione con
`--check`, poi costruisce un APK di debug per aarch64, caricato come artefatto
della corsa. Durante la pausa il job non salva cache: i plugin e le librerie
di Gradle si chiedono a Maven Central e al portale dei plugin di Gradle a ogni
corsa. Quando rispondono 429
al runner, `.github/scripts/apk-android.sh` riprova la build (fino a tre
volte, dopo 60 e 120 s). Un APK per x86_64 si apre
anche in un emulatore del runner, che dice se Fub parte e ne fotografa lo
schermo. Non è un controllo richiesto.

macOS e iOS sono in pausa
([ADR 0245](../decisions/0245-macos-e-ios-in-pausa.md)): nessun `.dmg`, nessuna
firma Apple e nessun build iOS nelle release. Il codice per macOS e iOS resta
nei crate, e [`macos-in-pausa.yml`](../../.github/workflows/macos-in-pausa.yml)
lo prova una volta alla settimana: i test del workspace su macOS e
`cargo check -p fub-app --target aarch64-apple-ios` (il progetto Xcode chiede i
target Share e Widget creati a mano e una firma, quindi nessun `.ipa`).

Ogni pacchetto porta le licenze di Fub e di ciò che contiene in un file solo,
che [`licenze.mjs`](../../packaging/licenze/licenze.mjs) scrive in
`apps/client/dist/licenze.txt` dopo la build del client (`npm run licenze`):
le licenze di Fub, `THIRD_PARTY_NOTICES.md`, i testi di `vendor/` e dei
caratteri, e quelli delle dipendenze Rust e npm per il sistema che si
costruisce. Chi non porta un testo è elencato per nome. Il file nasce dai
lockfile a ogni build, quindi non sta nel repository. Entra nell'app, dove lo
apre la scheda «Informazioni» senza rete, e sta anche accanto:

| Pacchetto | Dove |
|---|---|
| `.deb` | `/usr/share/doc/fub/copyright` |
| `.rpm`, AppImage | `/usr/share/licenses/fub/licenze.txt` |
| Flatpak | `/app/share/licenses/io.github.Fubeo.Fub/licenze.txt` |
| Windows | `licenze.txt` nella cartella dell'app |
| macOS | `Contents/Resources/licenze.txt` |

Le librerie di sistema che AppImage e Flatpak portano con sé (WebKitGTK, GTK)
non sono in quel file.

La firma dipende dal canale:

- un tag stabile (`vX.Y.Z`) richiede i segreti `WINDOWS_CERTIFICATE` (PFX in
  base64) e `WINDOWS_CERTIFICATE_PASSWORD` (Authenticode di `.msi` e
  `-setup.exe`); senza, il cancello ferma la corsa;
- una prerelease (`vX.Y.Z-rc.1`) firma con i segreti che trova e può uscire
  senza.

Gli installer Linux non hanno una firma del formato: li autentica
l'attestazione di provenienza, come ogni altro installer.
Per verificarne uno: `gh attestation verify <file> --repo Fubeo/Fub`.

### Flatpak

Su Linux la release allega anche `Fub-<versione>-linux-x86_64.flatpak`: Fub
sul runtime GNOME 51, con una WebKitGTK costruita nel manifest, quindi la
stessa su ogni distribuzione. Non sostituisce `.deb`, `.rpm` e AppImage, e non
è su Flathub.

- **L'id** è `io.github.Fubeo.Fub`, e resta questo: cambiarlo vorrebbe dire
  perdere gli aggiornamenti di chi l'ha installato. Flathub accetta un id
  `io.github.<organizzazione>` verificato su GitHub, mentre `dev.fub.app`
  (l'identificatore di Tauri) chiederebbe di provare il dominio.
- **I file** stanno in [`packaging/flatpak/`](../../packaging/flatpak/README.md):
  il manifest, la voce `.desktop` (con i link `fub://`), il metainfo AppStream
  e `genera-sorgenti.sh`. Le icone sono quelle del bundle Tauri.
- **La build** avviene dai sorgenti e senza rete. `genera-sorgenti.sh` ricava
  da `Cargo.lock` e da `apps/client/package-lock.json`, con i generatori di
  flatpak-builder-tools a un commit fissato, le sorgenti offline di Cargo e di
  npm. I moduli Python dei generatori vengono da `requisiti-generatori.txt`,
  con versione e impronta di ognuno, anche quelli indiretti
  (`pip install --require-hashes`). Le sorgenti offline non stanno nel repository e si rifanno a ogni build, così non restano
  indietro rispetto ai lockfile. Rust è l'1.95 della CI, scaricato con la
  libreria per `wasm32-unknown-unknown` che serve al nucleo della lavagna;
  Node viene dall'estensione `node22` del SDK. Il job di `release.yml` genera
  le sorgenti, costruisce in un contenitore col builder di Flatpak e allega
  il file con il suo `.sha256` e l'attestazione, come ogni altro installer. I
  comandi per una build a mano sono nel README di `packaging/flatpak/`.
- **WebKitGTK** non è quella del runtime (la 2.54.1, con i fotogrammi vecchi
  che ricompaiono dopo un'animazione, corretti dalla 2.54.2: vedi
  [`desktop-webview.md`](../architecture/desktop-webview.md#i-fotogrammi-vecchi-dopo-unanimazione)) ma il primo
  modulo del manifest, `webkit2gtk-4.1`: il tarball ufficiale di
  webkitgtk.org con la sua impronta, costruito col SDK GNOME 51 e installato
  in `/app`, che nella sandbox viene prima di `/usr`. Le opzioni sono quelle
  del runtime (gnome-build-meta, ramo `gnome-51`), senza MiniBrowser,
  documentazione e introspezione. **Gli aggiornamenti di sicurezza di
  WebKitGTK sono a carico nostro**: a ogni release stabile si cambiano `url` e
  `sha256` del modulo (l'impronta è nel file `.sums` accanto al tarball) e si
  fa una release di Fub; i passi sono nel README di `packaging/flatpak/`.
  GitHub separa le cache per ref: un tag non vede la cache di un altro tag,
  solo la sua e quella di `main`. Senza una cache di `main` il job del
  Flatpak ricompila WebKitGTK (ore; il tetto del job è 360 minuti). Per
  evitarlo, dopo ogni cambio del manifest o delle dipendenze si avvia a mano
  il workflow su `main`: costruisce senza pubblicare e lascia la cache di
  flatpak-builder ai tag che vengono dopo.

I permessi, e perché:

| Permesso | Perché |
|---|---|
| `--socket=wayland`, `--socket=fallback-x11`, `--share=ipc` | la finestra: Wayland, X11 soltanto dove Wayland manca |
| `--device=dri` | la GPU per WebKitGTK |
| `--share=network` | il controllo degli aggiornamenti (solo `api.github.com`, lo chiude il `Guard`), la sessione live col tablet, il web viewer, e il canale di controllo fra `fub-cli` e l'app, che passa dal loopback |
| `--filesystem=home`, `/run/media`, `/media` | i vault, compresi quelli su un disco esterno, con le modifiche fatte da altri programmi |
| `--own-name=dev.fub.app.SingleInstance` | una sola istanza: il nome che prende il plugin single-instance di Tauri |

Il vault si sceglie col portale dei file, ma l'accesso ai file non può
fermarsi al portale. Un percorso che l'app non vede passa dal portale dei
documenti, un filesystem FUSE in `/run/user/<uid>/doc`, e lì inotify riceve
soltanto le modifiche fatte attraverso quel mount, non quelle di un altro
programma sul file vero
([flatpak/xdg-desktop-portal#567](https://github.com/flatpak/xdg-desktop-portal/issues/567),
[libfuse/libfuse#328](https://github.com/libfuse/libfuse/issues/328)). Il
watcher dell'host (`notify` su inotify, ricorsivo sulla radice del vault) non
le vedrebbe, e l'indice resterebbe indietro senza dirlo. Per un percorso che
l'app può già leggere il portale restituisce invece il percorso vero, e il
watcher funziona: per questo il manifest dà la home e i due punti dove si
montano i dischi esterni. Un vault fuori da lì (per esempio sotto `/mnt`) si
apre ancora dal portale, ma le modifiche esterne si vedono solo riaprendolo.

Dentro la sandbox:

- **la configurazione** sta in `~/.var/app/io.github.Fubeo.Fub/config/fub`
  (`XDG_CONFIG_HOME` della sandbox), non in `~/.config/fub`: il primo avvio
  la crea vuota, i vault non cambiano, e un Fub installato da `.deb` tiene la
  sua;
- **`fub-cli`** si avvia con `flatpak run --command=fub-cli io.github.Fubeo.Fub …`
  (anche il server MCP: `… mcp`); legge la stessa configurazione dell'app e
  la raggiunge sul loopback quando l'app tiene aperto il vault;
- **i caratteri** sono quelli del runtime più quelli del sistema e dell'utente,
  che Flatpak monta in sola lettura;
- **i programmi esterni** non si vedono: aprire un file o un indirizzo passa da
  `xdg-open`, che nel runtime chiede al portale, mentre le app Craft
  installate sul sistema non si avviano dalla sandbox.

Per installarlo: `flatpak install --user ./Fub-<versione>-linux-x86_64.flatpak`
(scarica da Flathub il runtime GNOME 51, se manca), poi
`flatpak run io.github.Fubeo.Fub` o la voce nel menu delle applicazioni. Per
toglierlo: `flatpak uninstall --user io.github.Fubeo.Fub`; `--delete-data`
toglie anche la configurazione, mai i vault.

### Versione visibile e aggiornamenti

La scheda «Informazioni» delle preferenze mostra la versione del binario, la
licenza e il link al codice sorgente.

Il controllo degli aggiornamenti è il comando `updates.check` del bundle
`fub.updates` ([`updates.rs`](../../crates/fub-host/src/updates.rs)), presente
con la feature `http-client` dell'host:

- parte soltanto dal pulsante «Controlla aggiornamenti», mai in sottofondo;
- accoda un job, che chiede a GitHub l'ultima release pubblicata del
  repository e la confronta con `CARGO_PKG_VERSION`;
- chi ha una release vera chiede `/releases/latest`, che GitHub dà solo per le
  release vere, e non vede le pre-release; chi ha una pre-release (per esempio
  `0.2.0-prealpha.1`) chiede la lista delle ultime 30 release e prende la
  versione più alta fra i tag che si leggono, pre-release o no: decide il tag,
  non il flag `prerelease`; le bozze e le voci senza tag non contano, un tag che
  non è una versione si salta;
- le versioni si confrontano come dice semver: una pre-release viene prima
  della release che anticipa, e le parti della pre-release si confrontano una
  per una, i numeri come numeri (`prealpha.10` dopo `prealpha.2`) e prima dei
  testi;
- il manifest concede la rete al solo `api.github.com`, e il `Guard` chiude ogni
  altro host;
- l'esito è `{current, latest, newer, url}`: `latest` nullo vuol dire nessuna
  release pubblicata (un 404, o una lista senza release), e `url` c'è soltanto se porta alle release del
  repository;
- una risposta che non si usa (altro stato, corpo illeggibile, tag che non è
  una versione) è l'esito `{current, failed, status}`, che la shell dice nella
  lingua di chi guarda; è un errore soltanto la rete che non risponde;
- non scarica e non installa niente.

Come ogni job, il controllo vive in un vault aperto: senza vault la scheda lo
dice. Non c'è un aggiornatore integrato: aggiungerne uno vorrebbe dire una
dipendenza nuova e un canale di firma degli aggiornamenti, due decisioni sulla
supply chain ancora da prendere.

## Changelog

Il changelog parla a utenti e autori di estensioni. Include:

- capacità nuove;
- cambiamenti osservabili;
- deprecazioni;
- migrazioni;
- vulnerabilità corrette;
- cambi ABI e requisiti di sistema.

Non include la cronaca dei refactor o il conteggio dei test.

## Compatibilità del plugin

Un rilascio che aggiunge una capacità host deve:

- aggiungere la forma in coda quando richiesto dal WIT;
- aggiornare la minor ABI;
- lasciare funzionanti i plugin della stessa major più vecchi;
- dichiarare il fallback quando la nuova capacità non è disponibile;
- aggiornare frozen WIT e test secondo la procedura prevista.
