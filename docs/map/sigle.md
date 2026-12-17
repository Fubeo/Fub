# Sigle di fase e di piano

> **Per chi:** chi legge i rami `piano/*`, le misure, gli ADR o le PR e
> incontra sigle come K3, N6, P17, M5, S1, T17, D07, A1.
> **Risultato:** sapere che cosa è ogni sigla e dove vive il suo stato.
> **Fonte autorevole:** le PR citate e [Da fare](../TODO.md) per le fasi,
> `piano_feature.md` in radice per i pacchetti del piano feature.

## Fasi K — l'ordine di lavoro principale

Le fasi dell'ordine di lavoro deciso a fine ottobre 2026. Ognuna è chiusa da
una PR o ha la sua riga in [Da fare](../TODO.md); quel che è consegnato sta
nello [stato del progetto](../project/status.md#capacità-consegnate-in-main).

| Sigla | Fase | Dove sta |
|---|---|---|
| K0 | misure e prove dei sei motori | consegnata con #269, [misura](../misure/2026-10-31-motori-linux-ryzen.md) |
| K1, K2 | modello a componenti e pagina Componenti | consegnate con #285 ([ADR 0234](../decisions/0234-il-modello-dei-componenti.md)) e #290 |
| K3 | strato dei motori (`fub-motori`) | consegnata con #295; il cancello sulla memoria (R1) non passa per intero, [misura](../misure/2026-11-02-k3-motori-macchina-di-sviluppo.md) |
| K4 | la consegna (edizioni e dati scaricabili) | riga in «Più avanti» di Da fare ([ADR 0233](../decisions/0233-i-motori-arrivano-in-edizioni.md)) |
| K5 | il disegno (VectorCraft come motore) | consegnata con #313 ([ADR 0250](../decisions/0250-il-disegno-completo-sul-motore.md)) |
| K6 | disegno completo | consegnata con #566 e seguito ([disegno completo](../architecture/disegno-completo.md)) |
| K7, K8 | foto e libreria foto | riga in «Più avanti» di Da fare |
| K9 | documenti e fogli completi | in corso: #565 ([ADR 0255](../decisions/0255-documenti-con-wordcraft-nel-worker.md)), poi la sezione «Documenti e fogli di calcolo» di Da fare |
| K10 | seguire i motori nel tempo (report settimanale) | continua: `.github/workflows/motori-upstream.yml`, le sue segnalazioni in Da fare |

## Fasi N — lavori paralleli (misura, chiusura, logica in Rust…)

| Sigla | Fase | Dove sta |
|---|---|---|
| N0 | sonda e banco nella WebView vera | consegnata con #258 |
| N1 | chiudere FubDraw | consegnata dentro #269 ([ADR 0231](../decisions/0231-la-chiusura-di-fubdraw.md)) |
| N2 | server MCP | consegnata dentro #269 ([ADR 0232](../decisions/0232-il-server-mcp-di-fub.md)) |
| N3, N4, N7 | logica della lavagna in Rust, inchiostro su tutto, file Craft | consegnate con #297, #298 e #299 |
| N5, N9 | strati nativi della penna, egui o la WebView | riga in «Più avanti» di Da fare |
| N6 | la lavagna v1 | consegnata: piani #302 e #311, poi il codice ([lavagna](../product/lavagna.md)) |
| N12, N13 | menu «/» e blocco vivo | consegnate con #259 e dentro #269 |

## Fasi P — due serie con la stessa lettera

- **P0–P5**: fasi del PDF. P0 (il corpus di PdfCraft) è passata dentro K0;
  P1 (il motore dei PDF), P2 (visore), P3 (annotare) e P5 (completo) sono
  la sezione «PDF» di [Da fare](../TODO.md), dopo la cornice PDF di #564;
  P4 (le parti dei PDF nella lavagna) è una riga in «Più avanti».
- **P00–P18**: pacchetti del piano feature del 23 settembre (P00 baseline =
  issue #77, P01 file, P02 editor, …, P16 sincronizzazione = #9, P17
  pubblicazione, P18 rilascio) — in `piano_feature.md` in radice. Le issue
  #76–#93 sono chiuse dal 27 novembre 2026, tranne #90 (P14 mobile), #9 e
  #93.

## Altre sigle

| Sigla | Che cos'è | Dove vive |
|---|---|---|
| M5 | milestone #5: il runtime WASM dei plugin, consegnato in `main` | `architecture/plugin-runtime.md` |
| G3 | certificazione G3/ARCH del runtime WASM, chiusa prima dello slice 1 di #8 (il suo handoff non è più nel repo) | citata in `architecture/wasm-providers.md` |
| S1–S3 | scenari del banco WebView (S1 battuta, S2 cambio nota, S3 pan/zoom lavagna) | `development/webview-measurements.md:35-37`, misure in `misure/` |
| T1, T17, T96… | task numerati in cui un piano spezza il lavoro (`PLAN.md` sul ramo `piano/<slug>`) | i rami `piano/*`, le righe aperte in `TODO.md`; rami `wip/n6-t42`, `wip/n6-t57`, `wip/n6-t93` |
| D14, D-7 | decisioni: quelle del proprietario (D14 in `DECISIONS.md`) e quelle locali a un piano (D-7 nel piano K3) | `DECISIONS.md` in radice e i rami `piano/*`; le D01–D23 della vecchia lista di lavoro, tolta dalla radice, diventano issue GitHub |
| A1 | piano «base per AI», ramo `piano/a1-base-per-ai` | ramo `piano/a1-base-per-ai` |

Attenzione alle collisioni: «A1» è anche una cella Excel;
«S2» e «T1» sono anche nomi di schermate/scenari del banco; «P» vale per
entrambe le serie sopra.
