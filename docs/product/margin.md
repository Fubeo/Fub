# Il margine a riquadri

> **Per chi:** chi usa la barra destra sul computer per tenere sott'occhio più
> viste insieme (struttura, cronologia, collegamenti, proprietà, calendario,
> compiti).
> **Risultato:** capire come il margine organizza le schede per tipo di file e
> per il Vault, e come ricorda la disposizione scelta.
> **Fonte autorevole:** `apps/client/src/ui/margin/model.ts`,
> `apps/client/src/ui/margin/render.ts` e `apps/client/src/ui/views.ts`.

## Schede del file e schede del Vault

Sul computer (`finePointer`), la barra destra (`#right-pane[data-margin="pila"]`)
mostra una pila di **riquadri** (`.box`), raggruppati in due famiglie di schede:

- **a sinistra**, le schede del file a fuoco (note `.md`, disegni `.svg`,
  documenti `.docx`, lavagne `.canvas`, ecc.): cambiano automaticamente quando
  cambia il tipo di file nel riquadro a fuoco;
- **a destra**, le schede del **Vault** (Calendario, Compiti, Tag, Query):
  restano sempre visibili nello stesso posto, indipendentemente dal file aperto.

Ogni scheda può ospitare più riquadri impilati, ciascuno con la propria altezza
(`fit` quanto il contenuto, `fill` a filo del fondo — al più uno per scheda —
oppure un'altezza fissa in pixel fra `76` e `1600`).

La disposizione si salva nello stato di vista del vault sotto la chiave
`margin.layout` (con migrazione una volta sola dal precedente `inspector.tab`).
Sul telefono resta la barra a scheda singola.
