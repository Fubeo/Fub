// Le scene degli stati dei documenti (piano `piano/cornice-office`, T25): il
// caricamento che dura, il file che non si apre, il formato che non si
// riscrive, le parti del file che Fub conserva senza mostrarle, con
// l'elenco aperto da «Quali?». La mappa `conformita/documenti/stati.mjs`
// confronta `documenti-conservate` e `documenti-rotto`. Un pezzo di
// `scene/shell-documenti.mjs`.
import { openWordDocument } from "../gesti-documenti.mjs";
import { openFromTree } from "../gesti-scrittura.mjs";

const BAND = ".pane.focus .dx-band";

export const SCENE = [
  {
    id: "documenti-carica",
    title: "Documenti: l'apertura che dura più di due secondi lo dice, col nome del file",
    query: "documento=lettera&documenti=wordcraft&pacchetto=attesa",
    prepare: async (page) => {
      await openFromTree(page, "Documenti/Lettera di prestito.docx", ".pane.focus .dx");
      await page.waitForFunction(() => document.querySelector(".pane.focus .dx-load")?.textContent?.includes("più del solito"));
    },
  },
  {
    id: "documenti-rotto",
    title: "Documenti: il file che non si apre, con che cosa è successo e che cosa si può fare",
    query: "documento=rotto&documenti=wordcraft",
    prepare: (page) => openFromTree(page, "Documenti/Preventivo allestimento.docx", ".pane.focus .dx-err"),
  },
  {
    id: "documenti-vecchio",
    title: "Documenti: un .rtf si legge soltanto, la fascia offre la copia .docx",
    query: "documento=vecchio&documenti=wordcraft",
    prepare: async (page) => {
      await openWordDocument(page, "Documenti/Elenco delle opere 2019.rtf");
      await page.waitForSelector(`${BAND}[data-k="readonly"] .bb`);
    },
  },
  {
    id: "documenti-conservate",
    title: "Documenti: la fascia delle parti del file che restano com'erano",
    query: "documento=lettera&documenti=wordcraft&pacchetto=conservate",
    prepare: async (page) => {
      await openWordDocument(page);
      await page.waitForSelector(`${BAND}[data-k="kept"]`);
    },
  },
  {
    id: "documenti-quali",
    title: "Documenti: «Quali?» elenca le parti conservate e dove stanno",
    query: "documento=lettera&documenti=wordcraft&pacchetto=conservate",
    prepare: async (page) => {
      await openWordDocument(page);
      await page.click(`${BAND}[data-k="kept"] .bb:not(.icon)`);
      await page.waitForSelector(".dx-kept-pop .dx-kept li");
    },
  },
  {
    id: "documenti-testa",
    title: "Documenti: un doppio clic in cima alla pagina porta nell'intestazione, e il testo si sbiadisce",
    query: "documento=lettera&documenti=wordcraft",
    prepare: async (page) => {
      await openWordDocument(page);
      const paper = await page.locator(".pane.focus .dx-paper").first().boundingBox();
      const x = paper.x + paper.width / 2;
      const y = paper.y + (paper.width * 43) / 595;
      await page.mouse.dblclick(x, y);
      await page.waitForSelector('.pane.focus .dx-hf[data-k="hdr"][data-on]');
      // La mini-barra sulla parola scelta: col doppio clic che entra
      // nell'intestazione nasce solo a volte (la scelta passa per un cursore
      // chiuso, che la spegne: è in docs/TODO.md), con un secondo doppio clic
      // nell'intestazione già aperta nasce sempre, come nel testo.
      await page.waitForTimeout(600);
      await page.mouse.dblclick(x, y);
      await page.waitForSelector(".pane.focus .of-mini");
      await page.waitForTimeout(400);
    },
  },
];
