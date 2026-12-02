# Effetti dei comandi

> **Ambito:** gli effetti `CommandEffect::Custom` che i comandi del core
> mandano alla shell, col loro payload.
> **Fonti autorevoli:** `crates/fub-abi/src/command.rs`,
> `crates/fub-abi/src/traits/vault.rs` (`RenameReport`),
> `crates/fub-features/src/commands/notes.rs`,
> `apps/client/src/state/vault.ts`.

Un comando dice alla shell più di quanto `CommandOutcome` prevede con
`CommandEffect::Custom`: un `ns` col namespace di chi lo emette e un payload
JSON. La regola generale sta nel [contratto IPC](ipc-contract.md):

- la shell che non conosce `ns` non fa niente;
- un campo che il payload non ha vale «non si sa», mai zero;
- un `u64` di identità, revisione o hash viaggia come stringa.

## `fub.note.renamed`

Lo torna `note.rename` riuscita, anche annidata (per esempio da
`note.folder_page`), e anche quando qualche link in una proprietà è rimasto
indietro (l'esito ha allora `partial`).

```json
{ "from": "Progetto.md", "to": "Archivio/Piano.md", "links": 7 }
```

- `from`, `to`: il documento prima e dopo.
- `links`: quanti riferimenti che **nominavano** il documento sono stati
  riscritti. Nel corpo delle note li conta il kernel (`RenameReport`, solo a
  rinomina riuscita): wikilink, incorporamenti, link Markdown per percorso,
  il link a sé. Si aggiungono i link nelle proprietà che il comando ha
  riscritto. Non conta i link per alias, che restano com'erano, né i link che
  il documento spostato ha verso altri file, che una mossa ri-basa ma che non
  lo nominano.
- `links` è un numero intero `u32`, sotto il limite esatto dei numeri JSON.
  Manca quando l'host non sa contare: un host che implementa solo
  `rename_document` e non `rename_document_reporting` (un plugin WASM, un
  host di prova).

Una rinomina che fallisce non ha esito né conto: arriva l'errore tipizzato
(`already_exists`, `link_rewrite`, …).

La shell legge il conto con `renamedLinks` e lo dice nell'avviso della
rinomina dal titolo: vedi [la testata dell'editor](../product/editor-header.md).

## `rename_document_reporting`

`VaultStructure::rename_document_reporting` è un metodo solo Rust, con un
default: chiama `rename_document` e torna `RenameReport::uncounted()`.
`rename_document` resta com'è in WIT. Il kernel, il `Guard` e l'host dei job
lo implementano davvero, e la `rename_document` di ognuno passa di lì, così
le due porte non divergono: gli stessi controlli di percorso, la stessa
rinomina.
