# I motori Craft

Pagina sorella di [lo strato dei motori](motori.md) per le regole comuni ai
motori della famiglia Craft integrati sotto `vendor/` (fogli, documenti,
disegni e PDF), come stabilito in
[ADR 0252](../decisions/0252-una-base-per-i-motori-craft.md).

## Le librerie comuni dei motori

Le librerie condivise fra i motori Craft vivono in `vendor/craft-libs` a una
sola revisione per l'intero workspace Cargo:

- **Chi aggiorna:** ogni aggiornamento della copia pubblica viene portato in
  `vendor/craft-libs` in un passo esplicito e controllato dai presidi CI.
- **Come si aggiunge un crate:** un crate nuovo entra nell'elenco `gestiti`
  solo quando è referenziato dal workspace senza duplicare una versione già
  presente.
- **Revisione unica:** due motori Craft non possono puntare a revisioni diverse
  di `craft-libs` né a due versioni di `hayro`.
- **Intestazione delle patch:** ogni modifica locale in `vendor/` porta un
  commento in testa con il motivo e il riferimento al piano, così il diff
  rimane verificabile al prossimo aggiornamento.

## Buffer condivisi dei documenti nel budget di memoria

Un motore come PdfCraft tiene il documento aperto in un buffer condiviso
(`Arc<Vec<u8>>`) passato fra host e motore. `Budget::registra_buffer` in
`crates/fub-motori/src/memoria.rs` registra una `Weak<Vec<u8>>`:

- due registrazioni dello stesso `Arc` contano una volta sola (`Weak::ptr_eq`);
- alla caduta dell'ultimo `Arc` il buffer esce dal conto automaticamente;
- `Budget::usati()` e `Budget::rispetta()` sommano i byte dei buffer vivi con
  aritmetica a saturazione (`u64::saturating_add`), ma `rispetta()` scarica
  **solo** dalle `Cache` iscritte, mai dai buffer dei documenti aperti.
