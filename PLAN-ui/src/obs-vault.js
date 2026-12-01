/* ——— v24: il vault arriva da Obsidian ———
   Una parte del vault di prova è stata scritta con Obsidian e coi suoi plugin più scaricati. Qui ci sono i file così come
   stanno sul disco: la cartella `.obsidian` (le impostazioni dei plugin) e le note, nel formato esatto che quei plugin
   scrivono. Fub non esegue il codice dei plugin: legge i loro file, li mostra coi suoi componenti e, quando si modifica
   qualcosa, li riscrive nello stesso formato (obs-*.js). Il testo del file (`md`) è la verità: la pagina si rifà da lì.
   I libri e gli autori sono inventati. */
const BT = '`', F3 = BT.repeat(3);

/* la cartella .obsidian: solo ciò che Fub legge. I nomi dei campi sono quelli dei plugin (data.json di ciascuno) */
const OBS = {
  plugins: ['dataview', 'obsidian-tasks-plugin', 'templater-obsidian', 'obsidian-kanban', 'obsidian-excalidraw-plugin', 'calendar', 'obsidian-admonition', 'omnisearch', 'nldates-obsidian', 'table-editor-obsidian', 'obsidian-icon-folder'],
  cfg: {
    app: { newLinkFormat: 'shortest', useMarkdownLinks: false, useTab: false, attachmentFolderPath: 'Allegati' },
    'daily-notes': { folder: 'Diario', format: 'YYYY-MM-DD', template: 'Modelli/Nota del giorno' },
    templates: { folder: 'Modelli', dateFormat: 'YYYY-MM-DD', timeFormat: 'HH:mm' },
    'templater-obsidian': { templates_folder: 'Modelli', trigger_on_file_creation: true, enable_folder_templates: true, folder_templates: [{ folder: 'Libri', template: 'Modelli/Scheda libro.md' }], syntax_highlighting: true, user_scripts_folder: 'Script/Templater', enable_system_commands: true, templates_pairs: [['ultimi_commit', 'git log --oneline -5']] },
    'obsidian-tasks-plugin': { globalFilter: '', setDoneDate: true, setCancelledDate: true, setCreatedDate: false, recurrenceOnNextLine: false, removeScheduledDateOnRecurrence: false },
    dataview: { renderNullAs: '\\-', taskCompletionTracking: false, defaultDateFormat: 'MMMM dd, yyyy', tableIdColumnName: 'File', tableGroupColumnName: 'Group', showResultCount: true, enableDataviewJs: true, enableInlineDataviewJs: true },
    'obsidian-kanban': { 'date-trigger': '@', 'date-format': 'YYYY-MM-DD', 'time-trigger': '@@', 'time-format': 'HH:mm', 'lane-width': 272 },
    'obsidian-excalidraw-plugin': { folder: 'Excalidraw', compress: true, autosave: true },
  },
  /* i file riscritti da Fub in questa sessione: la pagina dell'arrivo dice «nessuno» finché è vero */
  wrote: new Set(),
  /* gli avvisi raccolti leggendo (codice non capito, interrogazioni con errori) */
  warn: [],
};

/* ——— le note ——— */
const OB_NOTES = {
  /* i modelli: Templater (con codice) e uno dei Modelli di Obsidian (solo {{date}}) */
  'ob-m-verbale': { t: 'Verbale di riunione', e: '📄', path: ['Modelli'], md: `---
data: <% tp.date.now("YYYY-MM-DD") %>
luogo: <% await tp.system.suggester(["Sala grande", "Sala piccola", "In rete"], ["Sala grande", "Sala piccola", "In rete"]) %>
tags: [riunione]
---
## Ordine del giorno

- <% tp.file.cursor(1) %>

## Decisioni

## Da fare

- [ ] Mandare il verbale a tutti 📅 <% tp.date.now("YYYY-MM-DD", 2) %>

Creato <% tp.date.now("dddd D MMMM YYYY [alle] HH:mm") %>.
` },
  'ob-m-libro': { t: 'Scheda libro', e: '📄', path: ['Modelli'], md: `<%*
const titolo = await tp.system.prompt("Titolo del libro");
const autore = await tp.system.prompt("Autore");
const stato = await tp.system.suggester(["Da leggere", "In lettura", "Letto"], ["da leggere", "in lettura", "letto"]);
await tp.file.rename(titolo);
-%>
---
autore: <% autore %>
stato: <% stato %>
voto:
pagine:
iniziato: <% stato === "da leggere" ? "" : tp.date.now("YYYY-MM-DD") %>
finito:
tags: [libro]
---
> [!info] Da dove arriva
> Aggiunto il <% tp.date.now("D MMMM YYYY") %>.

## Che cosa mi resta

<% tp.file.cursor() %>
` },
  'ob-m-giorno': { t: 'Nota del giorno', e: '📄', path: ['Modelli'], md: `# {{date:dddd D MMMM YYYY}}

## Oggi

- [ ]

## Scade oggi

${F3}tasks
not done
due on {{date:YYYY-MM-DD}}
${F3}

## Appunti

` },

  /* v25: i modelli che hanno bisogno della scatola degli script (internet, un programma, uno script personale) */
  'ob-m-citazione': { t: 'Citazione del giorno', e: '📄', path: ['Modelli'], md: `<%* await tp.file.rename("Citazione del " + tp.date.now("D MMMM")) -%>
---
creata: <% tp.date.now("YYYY-MM-DD") %>
tags: [citazioni]
---
<% await tp.web.daily_quote() %>

<% tp.file.cursor() %>
` },
  'ob-m-salvataggi': { t: 'Ultimi salvataggi', e: '📄', path: ['Modelli'], md: `<%*
const righe = (await tp.user.ultimi_commit()).split("\\n");
await tp.file.rename("Salvataggi del " + tp.date.now("D MMMM"));
-%>
# Gli ultimi salvataggi del vault

<%* tR += righe.map((r) => ${BT}- \\${BT}\${r.slice(0, 7)}\\${BT} \${r.slice(8)}${BT}).join("\\n"); %>

Intanto, nel vault: <% tp.user.conta_note("Libri") %>.
` },
  'ob-m-esporta': { t: 'Esporta in PDF', e: '📄', path: ['Modelli'], md: `<%*
const exec = require("util").promisify(require("child_process").exec);
const nota = tp.config.active_file;
if (!nota) throw new Error("Apri prima la nota da esportare");
const pdf = ${BT}\${require("os").homedir()}/Esportazioni/\${nota.basename}.pdf${BT};
await exec(${BT}pandoc "\${nota.path}" -o "\${pdf}"${BT}, { cwd: app.vault.adapter.getBasePath() });
await tp.file.rename("Esportata " + nota.basename);
-%>
[[<% nota.basename %>]] è in ${BT}<% pdf %>${BT}, esportata il <% tp.date.now("D MMMM YYYY [alle] HH:mm") %>.
` },
  /* v25: i file .js del vault: uno script personale di Templater, una vista di DataviewJS, un comando */
  'ob-js-conta': { t: 'conta_note', file: 'conta_note.js', js: true, e: '📜', ico: 'code', path: ['Script', 'Templater'], md: `/* Quante note ci sono in una cartella. Nei modelli: <% tp.user.conta_note("Libri") %> */
module.exports = function (cartella) {
  const note = app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(cartella + "/"));
  return note.length === 1 ? ${BT}una nota in \${cartella}${BT} : ${BT}\${note.length} note in \${cartella}${BT};
};
` },
  'ob-js-scaffale': { t: 'scaffale', file: 'scaffale.js', js: true, e: '📜', ico: 'code', path: ['Script'], md: `/* Uno scaffale: i libri di uno stato, dal più lungo al più corto.
   In una nota: await dv.view("Script/scaffale", { stato: "letto" }) */
const libri = dv.pages("#libro").where((p) => p.stato == input.stato).sort((p) => p.pagine, "desc");
const pagine = libri.pagine.array().reduce((a, b) => a + (b || 0), 0);
dv.header(4, ${BT}\${libri.length} libri, \${pagine} pagine${BT});
dv.list(libri.map((p) => ${BT}\${p.file.link} · \${p.autore}, \${p.pagine} pagine${BT}));
` },
  'ob-js-avanz': { t: 'avanzamento', file: 'avanzamento.js', js: true, e: '📜', ico: 'code', path: ['Script'], md: `/* Scrive in ogni libro «in lettura» a che punto sei,
   dalla pagina (pagina:: …) e dalle pagine del libro.
   In Obsidian lo avvia un plugin di comandi;
   in Fub, il pulsante «Esegui» della sua pagina. */
module.exports = async function () {
  const dv = app.plugins.plugins.dataview.api;
  const inLettura = dv.pages("#libro").where((p) => p.stato == "in lettura");
  let n = 0;
  for (const p of inLettura.where((p) => p.pagina && p.pagine)) {
    const f = app.vault.getAbstractFileByPath(p.file.path);
    await app.fileManager.processFrontMatter(f, (fm) => {
      fm.avanzamento = Math.round((p.pagina / p.pagine) * 100) + "%";
    });
    n++;
  }
  new Notice(n === 1 ? "Un libro aggiornato" : ${BT}\${n} libri aggiornati${BT});
};
` },

  /* i libri: proprietà, campi in riga, richiami, un blocco di Admonition, compiti coi segni di Tasks */
  'ob-l-giardino': { t: 'Il giardino delle ore', e: '📕', path: ['Libri'], md: `---
autore: Marta Galli
stato: letto
voto: 5
pagine: 312
iniziato: 2026-09-02
finito: 2026-09-28
tags: [libro, romanzo]
---
# Il giardino delle ore

Un romanzo lento, tutto in una villa sul lago. Me l'ha consigliato [[Sara Conti]].

Luogo:: Lago d'Orta
Consigliato da:: [[Sara Conti]]

> [!quote] La frase che mi è rimasta
> «Le ore non passano: si posano.»

## Da fare

- [x] Restituirlo alla biblioteca ✅ 2026-10-02
- [ ] Prestarlo ad [[Anna Bianchi]] 🔽
` },
  'ob-l-mappe': { t: 'Mappe di sale', e: '📗', path: ['Libri'], md: `---
autore: Giulio Neri
stato: in lettura
voto:
pagine: 248
iniziato: 2026-11-10
finito:
tags: [libro, viaggi]
---
# Mappe di sale

Un viaggio lungo le saline del Mediterraneo, da Trapani a Pirano. Sono a [pagina:: 131].

${F3}ad-note
title: Dove sono arrivato
Al capitolo delle saline di Trapani. Rileggere la mappa a pagina 88.
${F3}

## Da fare

- [ ] Finire il capitolo sette 📅 2026-11-24
- [ ] Cercare le foto delle saline di Pirano #idee
` },
  'ob-l-telai': { t: 'La stanza dei telai', e: '📘', path: ['Libri'], md: `---
autore: Ada Corsi
stato: letto
voto: 4
pagine: 196
iniziato: 2026-10-12
finito: 2026-10-30
tags: [libro, saggio]
---
# La stanza dei telai

Storia di una tessitura di Como e delle donne che la mandavano avanti. Utile per la sezione sui mestieri della [[Mostra di primavera]].

> [!tip] Da riprendere
> Il capitolo sulle etichette dei campioni: potrebbe servire per le didascalie.
` },
  'ob-l-trieste': { t: 'Venti lettere da Trieste', e: '📙', path: ['Libri'], md: `---
autore: Paolo Ressi
stato: da leggere
voto:
pagine: 160
iniziato:
finito:
tags: [libro, lettere]
---
# Venti lettere da Trieste

- [ ] Prenderlo in biblioteca ⏳ 2026-11-22
` },
  /* Dataview: una riga in linea, quattro interrogazioni e un blocco di JavaScript (conservato, non eseguito) */
  'ob-letture': { t: 'Le mie letture', e: '📚', path: ['Libri'], md: `---
obiettivo: 12
tags: [libri]
---
# Le mie letture

Quest'anno ne voglio leggere ${BT}= this.obiettivo${BT}. Ne ho finiti ${BT}$= dv.pages('#libro').where(p => p.stato == "letto").length${BT}, e ne ho in lettura ${BT}$= dv.pages('#libro').where(p => p.stato == "in lettura").length${BT}.

## In lettura

${F3}dataview
LIST autore
FROM "Libri"
WHERE stato = "in lettura"
${F3}

## Letti

${F3}dataview
TABLE autore AS "Autore", voto AS "Voto", finito AS "Finito"
FROM #libro
WHERE stato = "letto"
SORT finito DESC
${F3}

## Quando li ho cominciati

${F3}dataview
CALENDAR iniziato
FROM #libro
${F3}

## Per stato

${F3}dataview
TABLE WITHOUT ID stato AS "Stato", length(rows) AS "Libri", sum(rows.pagine) AS "Pagine"
FROM "Libri"
WHERE stato
GROUP BY stato
${F3}

## Ancora da fare

${F3}dataview
TASK
FROM "Libri"
WHERE !completed
${F3}

## Un conto fatto a mano

${F3}dataviewjs
const letti = dv.pages('"Libri"').where(p => p.stato == "letto");
dv.paragraph(${BT}Letti finora: \${letti.length}${BT});
${F3}

## Lo scaffale dei letti

${F3}dataviewjs
await dv.view("Script/scaffale", { stato: "letto" });
${F3}
` },

  /* Tasks: i compiti della mostra, con priorità, date, ricorrenze, stati */
  'ob-compiti': { t: 'Compiti della mostra', e: '✅', path: ['Progetti', 'Mostra'], md: `---
tags: [mostra]
---
# Compiti della mostra

Tutto quello che resta da fare prima dell'apertura. Il percorso delle sale è in [[Percorso della mostra.excalidraw]], le cose da montare in [[Bacheca dell'allestimento]].

## Sala

- [ ] Provare i faretti della teca ⏫ 📅 2026-11-21
- [ ] Pulire le vetrine 🔁 every week on Monday ⏳ 2026-11-23
- [/] Montare i pannelli delle didascalie 🔼 📅 2026-11-25
- [ ] Controllare l'umidità della sala piccola 🔁 every 2 weeks when done 📅 2026-11-19

## Prestiti

- [ ] Rinnovare l'assicurazione delle opere 🔁 every month on the last 📅 2026-11-30
- [ ] Ritirare [[Le barche]] dal Museo Rossi ⏫ 🛫 2026-11-24 📅 2026-11-27
- [-] Chiedere il secondo acquerello ❌ 2026-11-15

## Comunicazione

- [ ] Mandare il comunicato stampa 🔽 📅 2026-12-01
- [x] Ordinare le locandine ✅ 2026-11-18

![[Percorso della mostra.excalidraw|420]]
` },
  /* Tasks: le interrogazioni */
  'ob-settimana': { t: 'La mia settimana', e: '🗓️', path: [], md: `# La mia settimana

## Nei prossimi sette giorni

${F3}tasks
not done
due before in 7 days
group by due
sort by priority
${F3}

## Oggi

${F3}tasks
not done
(due today) OR (scheduled today)
explain
${F3}

## Fatti da poco

${F3}tasks
done after 2026-11-10
hide backlink
${F3}
` },
  /* Kanban: esattamente come lo scrive il plugin con Obsidian in italiano («Completato», «Archivio») */
  'ob-bacheca': { t: 'Bacheca dell\'allestimento', e: '🗂️', path: ['Progetti', 'Mostra'], md: `---

kanban-plugin: board

---

## Da fare

- [ ] Ordinare i pannelli @{2026-11-26}
- [ ] Scegliere il colore delle pareti
- [ ] Preparare le etichette delle teche #mostra


## In corso

- [ ] Montare le luci della sala grande @{2026-11-22}
- [ ] Bozza del catalogo
    con le schede di [[Prestiti]]


## Fatto

**Completato**
- [x] Misurare la sala piccola
- [x] Chiedere il furgone


***

## Archivio

- [x] Sopralluogo con [[Luca Ferri]]

%% kanban:settings
${F3}
{"kanban-plugin":"board","list-collapse":[false,false,false]}
${F3}
%%` },
  /* Excalidraw: il testo lo scrive obs-excalidraw.js da OB_EX_SCENE, con la stessa compressione del plugin */
  'ob-percorso': { t: 'Percorso della mostra', file: 'Percorso della mostra.excalidraw.md', e: '✏️', path: ['Progetti', 'Mostra'], md: '' },
  /* v45: una presentazione scritta come in Obsidian (Advanced Slides, la sintassi di reveal.js): le slide separate da una
     riga ---, le note del relatore dopo «note:». Il primo titolo non è il nome del file, quindi resta nella prima slide */
  'ob-presenta': { t: 'Presentazione ai volontari', e: '🎞️', path: ['Progetti', 'Mostra'], md: `---
tags: [mostra, presentazione]
data: 2026-12-02
---
# Il porto e la luce

Mostra nella sala grande della Biblioteca civica

Incontro con i volontari · 2 dicembre 2026

note:
Benvenuti. Venti minuti di presentazione, poi le domande.
Chiedere a ognuno di dire il proprio nome e da quanto fa il volontario.

---

## Il percorso in tre opere

1. **Le barche**, olio, 1921: arriva dal Museo Rossi
2. **Ritratto di S.**, carboncino, 1934: è nella teca
3. **Veduta del porto**, acquerello, 1910

note:
Il percorso gira in senso orario: le barche sono la prima cosa che si vede entrando.
Il filo della visita: ogni opera guarda il porto da un punto diverso.

---

## La luce in sala

> [!warning] Cinquanta lux al massimo
> La carta del ritratto è fragile: i faretti della teca restano bassi.

Gli occhi si abituano in pochi secondi. Se qualcuno chiede più luce, spiegate il perché.

note:
Mai accendere la luce di servizio con il pubblico in sala.
La sala piccola ha l'umidometro: un'occhiata a ogni turno.

---

## I turni

| Giorno | Mattina | Pomeriggio |
| --- | --- | --- |
| Martedì | Luca | Anna |
| Giovedì | Marta | Paolo |
| Sabato | Anna | Luca e Marta |
| Domenica | Paolo | Sara |

note:
Chi non può venire scrive a Sara entro il giorno prima.

---

## Che cosa dire ai visitatori

- Da dove arriva l'opera, e quando è stata fatta
- Che cosa guardare: la luce sull'acqua
- Perché la sala è più buia

> «Ogni opera guarda il porto da un punto diverso.»

note:
Una frase per opera basta. Le domande lunghe vanno alla curatrice.

---

## Domande

Sara Ferri, curatrice, risponde dopo l'incontro.

La mostra è aperta fino al **15 marzo 2027**.

note:
All'uscita, ricordare le locandine da portare in negozio.

---

# Grazie
` },
  /* v25: una Lavagna (.canvas, JSON Canvas 1.0) come la scrive Obsidian: tabulazioni, i gruppi prima delle schede. Dentro c'è il disegno
     di Excalidraw come scheda di file: sulla Lavagna si vede e, con un doppio clic, si disegna lì */
  'ob-lavagna': { t: 'Mappa della mostra', file: 'Mappa della mostra.canvas', e: '🧭', ico: 'grid', view: 'canvas', canvas: true, path: ['Progetti', 'Mostra'], md: JSON.stringify({
    nodes: [
      { id: '5c1e0a77d24f93b8', type: 'group', x: -40, y: -120, width: 1160, height: 660, label: 'Allestimento' },
      { id: '9b3f6e21c0a84d17', type: 'text', text: '## L\'idea\n\nUna mostra sulle [[Le barche|barche del lago]], in tre sale.\nSi entra dal bookshop e si esce dalla sala piccola.', x: -460, y: -60, width: 340, height: 200 },
      { id: 'e47a2d90b61c35f8', type: 'file', file: 'Progetti/Mostra/Percorso della mostra.excalidraw.md', x: 0, y: -60, width: 520, height: 340 },
      { id: '0d8c4b5a3e7f1269', type: 'file', file: 'Progetti/Mostra/Compiti della mostra.md', x: 700, y: -60, width: 380, height: 260 },
      { id: '7a6f19e3c85b2d04', type: 'file', file: 'Progetti/Mostra/Bacheca dell\'allestimento.md', x: 700, y: 320, width: 380, height: 180, color: '5' },
      { id: 'c3b0e8d1f4a27965', type: 'text', text: '**Da decidere**: la luce della sala 3, calda o fredda?', x: 0, y: 330, width: 520, height: 110, color: '3' },
      { id: '2f95d7c64a0b8e13', type: 'link', url: 'https://it.wikipedia.org/wiki/Museografia', x: -460, y: 220, width: 340, height: 140 },
    ],
    edges: [
      { id: 'a81d4c6e2b9f0357', fromNode: '9b3f6e21c0a84d17', fromSide: 'right', toNode: 'e47a2d90b61c35f8', toSide: 'left', label: 'il percorso' },
      { id: '64e0b3f9d2c7a185', fromNode: 'e47a2d90b61c35f8', fromSide: 'right', toNode: '0d8c4b5a3e7f1269', toSide: 'left', label: 'cosa manca' },
      { id: 'f20c9a7b5e3d6148', fromNode: '0d8c4b5a3e7f1269', fromSide: 'bottom', toNode: '7a6f19e3c85b2d04', toSide: 'top', label: 'in bacheca' },
      { id: '3d7e5a1c08f6b942', fromNode: '2f95d7c64a0b8e13', fromSide: 'top', toNode: '9b3f6e21c0a84d17', toSide: 'bottom', label: 'per ispirarsi', color: '6' },
    ],
  }, null, '\t') },
};

/* la scena del disegno, come la salva Excalidraw (i campi di ogni elemento sono quelli del formato) */
const OB_EX_SCENE = (() => {
  let seed = 1000;
  const base = (id, type, x, y, w, h, o = {}) => ({ id, type, x, y, width: w, height: h, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: type === 'rectangle' ? { type: 3 } : type === 'arrow' ? { type: 2 } : null, seed: ++seed * 7919 % 2147483647, version: 12, versionNonce: ++seed * 104729 % 2147483647, isDeleted: false, boundElements: [], updated: 1763712000000, link: null, locked: false, index: null, ...o });
  const text = (id, x, y, w, h, s, o = {}) => base(id, 'text', x, y, w, h, { text: s, fontSize: 20, fontFamily: 5, textAlign: 'center', verticalAlign: 'middle', containerId: null, originalText: s, autoResize: true, lineHeight: 1.25, rawText: s, ...o });
  const room = (id, tid, x, y, w, h, s, bg) => [base(id, 'rectangle', x, y, w, h, { backgroundColor: bg, fillStyle: 'hachure', boundElements: [{ type: 'text', id: tid }] }), text(tid, x + 10, y + h / 2 - 12.5, w - 20, 25, s, { containerId: id })];
  const arrow = (id, a, b, pts, x, y) => base(id, 'arrow', x, y, Math.abs(pts[pts.length - 1][0]), Math.abs(pts[pts.length - 1][1]), { points: pts, lastCommittedPoint: null, startBinding: { elementId: a, focus: 0, gap: 6 }, endBinding: { elementId: b, focus: 0, gap: 6 }, startArrowhead: null, endArrowhead: 'arrow', elbowed: false });
  const els = [
    ...room('rIngress', 'tIngress', 40, 150, 160, 90, 'Ingresso', '#ffec99'),
    ...room('rGrande1', 'tGrande1', 290, 60, 260, 170, 'Sala grande', '#a5d8ff'),
    ...room('rPiccola', 'tPiccola', 290, 300, 200, 120, 'Sala piccola', '#b2f2bb'),
    ...room('rBarche1', 'tBarche1', 620, 110, 170, 110, 'Le barche', '#ffc9c9'),
    arrow('aIngGran', 'rIngress', 'rGrande1', [[0, 0], [78, -40]], 206, 180),
    arrow('aGranPic', 'rGrande1', 'rPiccola', [[0, 0], [0, 58]], 400, 236),
    arrow('aGranBar', 'rGrande1', 'rBarche1', [[0, 0], [58, 0]], 556, 160),
    text('tNotaUsc', 40, 300, 200, 50, 'Uscita dal\nbookshop', { textAlign: 'left', verticalAlign: 'top', fontSize: 16 }),
  ];
  /* l'ordine degli elementi, come lo scrive Excalidraw (indici frazionari: qui ne basta uno per carattere) */
  els.forEach((e, i) => { e.index = 'a' + '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[i]; });
  const by = Object.fromEntries(els.map((e) => [e.id, e]));
  for (const a of els.filter((e) => e.type === 'arrow')) for (const k of ['startBinding', 'endBinding']) by[a[k].elementId].boundElements.push({ id: a.id, type: 'arrow' });
  by.rBarche1.link = '[[Le barche]]';
  return { type: 'excalidraw', version: 2, source: 'https://github.com/zsviczian/obsidian-excalidraw-plugin/releases/tag/2.29.4', elements: els, appState: { gridSize: null, viewBackgroundColor: '#ffffff' }, files: {} };
})();

/* nel vault: le note, le loro cartelle e la loro posizione (vault.js ha già sistemato le altre) */
for (const [id, n] of Object.entries(OB_NOTES)) N[id] = { w: 0, ...n, ob: true, dir: n.path[0] || '' };
TREE.splice(TREE.findIndex((d) => d[0] === 'Guida') + 1, 0,
  ['Libri', 'book', ['ob-letture', 'ob-l-giardino', 'ob-l-mappe', 'ob-l-telai', 'ob-l-trieste']],
  ['Modelli', 'template', ['ob-m-giorno', 'ob-m-libro', 'ob-m-verbale', 'ob-m-citazione', 'ob-m-esporta', 'ob-m-salvataggi']],
  ['Script', 'code', [['Templater', 'code', ['ob-js-conta']], 'ob-js-avanz', 'ob-js-scaffale']]);
findDir('Progetti/Mostra')[2].push('ob-bacheca', 'ob-compiti', 'ob-percorso', 'ob-lavagna', 'ob-presenta');
ROOT.push('ob-settimana');
/* la pagina dell'arrivo: non è un file del vault, è un resoconto di Fub */
N['obs-arrivo'] = { t: 'Arrivo da Obsidian', e: '🦉', view: 'obarrivo', ico: 'owl', noModes: true, path: [], dir: '' };
