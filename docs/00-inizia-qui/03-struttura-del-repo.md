# Struttura del repository

Per chi è: studenti che aprono il progetto per la prima volta e vogliono orientarsi tra le cartelle.

---

## Albero delle cartelle

```
Fub/
├── crates/             # Moduli backend in Rust
│   ├── fub-abi/        # Il contratto comune (tipi, trait e definizioni WIT)
│   ├── fub-kernel/     # Il motore centrale (file, eventi, indici)
│   ├── fub-host/       # L'assemblatore (sessione, lock, watcher, thread)
│   ├── fub-features/   # Le funzionalità ufficiali (ricerca, tag, grafo)
│   ├── fub-format-markdown/ # Il parser per i file Markdown (.md)
│   ├── fub-wasm-host/  # Il runtime WebAssembly per plugin WASM
│   ├── fub-app/        # L'app desktop Tauri v2 (IPC, finestre)
│   ├── fub-sdk/        # Strumenti di sviluppo per scrivere plugin
│   └── fub-testkit/    # Strumenti di test per simulare l'host
├── frontend/           # Interfaccia grafica (TypeScript, Vite, CodeMirror 6)
│   ├── src/editor/     # Editor di testo, evidenziazione sintassi, anteprima
│   ├── src/panels/     # Pannelli (esplora risorse, ricerca, grafo, ecc.)
│   ├── src/ui/         # Interprete dei componenti dichiarativi UiNode
│   └── src/host/       # Chiamate IPC verso il backend Rust
├── esempi/             # Plugin di esempio (es. ping-wasm, ciclo-wasm)
├── tools/              # Strumenti di verifica del contratto (es. varco-wasm)
├── docs/               # Tutta la documentazione del progetto
└── .github/            # Script di automazione e workflow per la CI
```

---

## Dove cercare cosa

- **Vuoi cambiare l'aspetto visivo o l'editor?** → [`frontend/`](file:///home/utente/Files/Progetti/Fub/frontend)
- **Vuoi capire come vengono salvati i file?** → [`crates/fub-kernel/`](file:///home/utente/Files/Progetti/Fub/crates/fub-kernel)
- **Vuoi creare una nuova interfaccia o un nuovo tipo di documento?** → [`crates/fub-abi/`](file:///home/utente/Files/Progetti/Fub/crates/fub-abi)
- **Vuoi vedere come funziona un plugin WASM?** → [`esempi/ping-wasm/`](file:///home/utente/Files/Progetti/Fub/esempi/ping-wasm)

---

## Se vuoi il dettaglio

- Guarda le schede dettagliate dei singoli moduli in [`docs/02-componenti/`](file:///home/utente/Files/Progetti/Fub/docs/02-componenti/).
