# La forma di un parametro

> **Ambito:** il campo facoltativo `shape` di un parametro di testo di un
> comando: quali forme ci sono, che cosa la shell ne fa e come resta
> compatibile.
> **Fonti autorevoli:** `crates/fub-abi/src/command/shape.rs` (`ParamShape`);
> lo specchio in `apps/client/src/host/contract-commands.ts`; i campi della
> palette in `apps/client/src/ui/palette-shapes.ts`.

Il resto del canale fra la shell e l'host sta in
[Il contratto IPC](ipc-contract.md).

Un parametro di testo (`ParamSpec`) può dire che cosa contiene con il campo
facoltativo `shape`:

- `{"kind":"note_in_folder","component":…,"setting":…}`: il nome di una nota
  della cartella che l'impostazione `setting` del componente `component`
  nomina, come il «Modello» dei comandi dei modelli. La shell propone le note
  di quella cartella e lascia il campo libero.
- `{"kind":"properties"}`: un oggetto JSON di proprietà iniziali, come in
  «Nuova nota». La shell lo chiede a righe nome e valore, e scrive l'oggetto.

La forma descrive, non restringe: il valore viaggia come testo e il comando lo
valida come prima. Una forma assente non si serializza; una shell che non la
conosce disegna il campo di testo, e un componente WASM non la dichiara (la WIT
non cambia).

Chi la usa: i campi «Modello» dei comandi dei modelli
(`template_param` in `crates/fub-features/src/template/provider.rs`) e le
proprietà di «Nuova nota» (`crates/fub-features/src/commands/provider.rs`).
Che cosa vede chi usa Fub: «Note da un modello» in
[tree-and-tab-menus.md](../product/tree-and-tab-menus.md).
