// Le scene dell'area «immissione» (piano `piano/cornice-office`, T24): il
// cursore, la scelta, il testo scritto e la parola che l'IME sta componendo,
// sulla lettera del banco. Si arriva come una persona: un clic sulla carta dà
// il fuoco, i tasti fanno il resto (Ctrl+Inizio, Maiuscolo+Ctrl+freccia, le
// lettere). La mappa `conformita/documenti/immissione.mjs` confronta il
// cursore su `documenti-cursore` e la scelta su `documenti-scelta`. Un pezzo
// di `scene/shell-documenti.mjs`.
import { openWordDocument } from "../gesti-documenti.mjs";
import { LETTERA } from "./lettera.mjs";

export const dueFotogrammi = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/// Il fuoco nel documento e il cursore all'inizio: un clic sul margine della prima pagina, poi Ctrl+Inizio.
export async function cursoreAllInizio(page) {
  await openWordDocument(page);
  // La carta non prende il puntatore (`.dx-papers`, `pointer-events: none`): lo prende il palco sotto, come
  // per una persona. Si clicca dunque col mouse nel punto della prima pagina, non sul suo elemento.
  const paper = await page.locator(".pane.focus .dx-paper").first().boundingBox();
  if (!paper) throw new Error("la prima pagina della lettera non si vede");
  await page.mouse.click(paper.x + 40, paper.y + 40);
  await page.waitForFunction(() => document.activeElement?.classList.contains("dx-ime"));
  await page.keyboard.press("Control+Home");
  await page.waitForSelector(".pane.focus .dx-caret:not([hidden])");
  await dueFotogrammi(page);
}

/// Aspetta che la scelta si veda sulla carta.
const scelta = (page) => page.waitForSelector(".pane.focus .dx-sels > .dx-r");

export const SCENE = [
  {
    id: "documenti-cursore",
    title: "Documenti: il cursore all'inizio della lettera, col fuoco",
    query: LETTERA,
    prepare: (page) => cursoreAllInizio(page),
  },
  {
    id: "documenti-scelta",
    title: "Documenti: le prime tre parole scelte da tastiera",
    query: LETTERA,
    prepare: async (page) => {
      await cursoreAllInizio(page);
      for (let i = 0; i < 3; i++) await page.keyboard.press("Control+Shift+ArrowRight");
      await scelta(page);
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-scrivi",
    title: "Documenti: una riga scritta in cima alla lettera, col cursore dopo",
    query: LETTERA,
    prepare: async (page) => {
      await cursoreAllInizio(page);
      await page.keyboard.type("Scritto dal banco.");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelector(".pane.focus .dx-flow")?.textContent?.includes("Scritto dal banco."), undefined, { timeout: 10_000 });
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-ime",
    title: "Documenti: la parola che l'IME sta componendo, sottolineata sul cursore",
    query: LETTERA,
    prepare: async (page) => {
      await cursoreAllInizio(page);
      await page.evaluate(() => {
        const ime = document.querySelector(".pane.focus .dx-ime");
        ime.dispatchEvent(new CompositionEvent("compositionstart", { data: "" }));
        ime.dispatchEvent(new CompositionEvent("compositionupdate", { data: "にほんご" }));
      });
      await page.waitForSelector(".pane.focus .dx-pre:not([hidden])");
      await dueFotogrammi(page);
    },
  },
];
