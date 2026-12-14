# craft-i18n vendorizzato: i dati delle lingue

Dalla versione 0.19 WordCraft non porta più in sé i dati delle lingue: il
correttore di craft-libs (`craft-proof`, in `vendor/craft-libs/crates/proof`)
li incorpora quando si compila da una copia di
[craft-i18n](https://github.com/storytold/craft-i18n), la cartella che
`CRAFT_I18N_DIR` nomina. Fub la imposta in `.cargo/config.toml` su questa
cartella, così ogni build (locale, CI, WebAssembly) ha gli stessi dati senza
rete.

Il fork [`Fubeo/craft-i18n`](https://github.com/Fubeo/craft-i18n) è il mirror:
il campo `mirror` di `upstream.lock` lo nomina, e `verify-upstream` prova la
revisione anche lì.

## Riferimento

- repository: `https://github.com/storytold/craft-i18n`
- commit: `02f5956811881daad9ea25c87501671b1e140a97` (2026-12-08), quello che
  `craft-i18n.rev` di WordCraft v0.21.0 fissa
- niente codice: soltanto file di dati, più `LICENSE-MIT`, `LICENSE-APACHE` e
  `ATTRIBUTION.md` (la tabella con autore, provenienza e licenza di ogni file)

## Cosa è copiato

I file che Fub portava già con WordCraft 0.10 (`vendor/wordcraft/assets/`),
con le stesse licenze, più i dizionari SCOWL, la cui licenza il manutentore ha
approvato il 2026-12-14:

| File | Che cosa | Licenza |
|---|---|---|
| `en-us/en-us.dic` | la lista di parole Moby, per la sillabazione e il correttore inglese | pubblico dominio |
| `en-us/hyphenation.pat` | i modelli di sillabazione inglese | CC0-1.0 |
| `en-us/en-extra.txt`, `en-us/en-variants.txt`, `ru/ru-extra.txt` | le parole aggiunte e le coppie americano/britannico di WordCraft | MIT OR Apache-2.0 |
| `it/`, `de/`, `pl/hyphenation.pat` | i modelli di sillabazione di hyph-utf8 | MIT |
| `pt/hyphenation.pat` | i modelli di sillabazione portoghesi di hyph-utf8 | BSD-3-Clause |
| `manifest.toml`, `README.md` | l'elenco delle lingue e dei loro file, che il correttore legge quando si compila | MIT OR Apache-2.0 |
| `en-us/`, `en-gb/`, `en-ca/`, `en-au/`: `spelling.aff`, `spelling.dic`, `LICENCE-SCOWL.txt` | i dizionari SCOWL del correttore inglese per regione (americano, britannico, canadese, australiano), circa 2 MB | SCOWL (permissiva: si conserva l'avviso) più la BSD di Ispell per i file degli affissi |

Rispetto alla 0.10 cambiano soltanto due file, di contenuto: `en-us.dic` senza
sei refusi comuni che la lista Moby dava per buoni (teh, abd, nad, ur, u, r) e
`en-variants.txt` con più coppie. Gli altri sono uguali byte per byte.

## Cosa resta fuori

- **I pacchetti delle altre lingue** (le loro cartelle, `checks/`) e il resto
  del repository (crate di prova, traduzioni, strumenti).

## Aggiornare

```bash
node tools/vendor-craft/vendor.mjs craft-i18n update --rev <sha> --source <clone>
node tools/vendor-craft/vendor.mjs craft-i18n check
cargo test -p fub-features --no-fail-fast
```

La revisione da prendere è quella di `craft-i18n.rev` nella versione di
WordCraft copiata in `vendor/wordcraft/`.
