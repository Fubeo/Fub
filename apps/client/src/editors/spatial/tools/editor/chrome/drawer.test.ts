// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../../../ui/lifetime";
import { apriCassetto, colonnePer, distribuisci, type FamigliaCassetto, type StrumentoCassetto } from "./drawer";

const FAMIGLIE: FamigliaCassetto[] = [
  { id: "scegli", nome: "Scegli" },
  { id: "disegna", nome: "Disegna" },
  { id: "forme", nome: "Forme" },
];

const STRUMENTI: StrumentoCassetto[] = [
  { id: "motore:selection", nome: "Selezione", icon: "draw-select", keys: "V", famiglia: "scegli", altri: ["Selection Tool"] },
  { id: "motore:pen", nome: "Penna", icon: "draw-pen", keys: "P", famiglia: "disegna", altri: ["Pen Tool"] },
  { id: "motore:pencil", nome: "Matita", icon: "draw-pen", keys: "N", famiglia: "disegna" },
  { id: "motore:rectangle", nome: "Rettangolo", icon: "draw-rect", keys: "M", famiglia: "forme" },
];

function apri(opzioni: { corrente?: string | null; famiglie?: FamigliaCassetto[]; conPulsanti?: boolean } = {}) {
  const anchor = document.createElement("button");
  document.body.append(anchor);
  const life = openLifetime();
  const scegli = vi.fn();
  const modifica = vi.fn();
  const griglia = vi.fn();
  const semplice = vi.fn();
  const pulsanti = opzioni.conPulsanti === false ? {} : { modifica, griglia, semplice };
  const foglio = apriCassetto({ anchor, famiglie: opzioni.famiglie ?? FAMIGLIE, strumenti: STRUMENTI, corrente: opzioni.corrente ?? "motore:pen", scegli, ...pulsanti, lifetime: life });
  return { foglio, scegli, modifica, griglia, semplice, life, anchor };
}

const righe = (root: ParentNode): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>(".svz-cols [role=menuitem]")];
const nomi = (root: ParentNode): string[] => righe(root).map((riga) => riga.querySelector("span")!.textContent!);
const riga = (root: ParentNode, id: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`.svz-cols [data-tool="${id}"]`)!;

describe("il cassetto Tutti gli strumenti", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("le colonne seguono la larghezza: 4 sopra 760 px, 3 sopra 560, 2 sotto", () => {
    expect(colonnePer(900)).toBe(4);
    expect(colonnePer(761)).toBe(4);
    expect(colonnePer(760)).toBe(3);
    expect(colonnePer(561)).toBe(3);
    expect(colonnePer(560)).toBe(2);
    expect(colonnePer(390)).toBe(2);
  });

  it("ogni famiglia va nella colonna più corta, contando il suo titoletto", () => {
    const gruppi = [{ id: "a", righe: 10 }, { id: "b", righe: 3 }, { id: "c", righe: 2 }, { id: "d", righe: 4 }];
    expect(distribuisci(gruppi, 2).map((colonna) => colonna.map((gruppo) => gruppo.id))).toEqual([["a"], ["b", "c", "d"]]);
    expect(distribuisci(gruppi, 4).map((colonna) => colonna.map((gruppo) => gruppo.id))).toEqual([["a"], ["b"], ["c"], ["d"]]);
  });

  it("la testata dice quanti sono; ogni famiglia ha la sua sezione col conto, ogni riga il suo tasto, e quella in uso è segnata", () => {
    const { foglio, life } = apri();
    expect(foglio.element.classList.contains("draw-cassetto")).toBe(true);
    expect(foglio.element.querySelector(".svz-dh > span")!.textContent).toBe("4");
    // happy-dom non ha larghezza: due colonne. Scegli va nella prima, Disegna
    // nella seconda (vuota), Forme di nuovo nella prima (la più corta).
    const colonne = [...foglio.element.querySelectorAll(".svz-col")].map((col) => [...col.querySelectorAll(".sec")].map((sec) => sec.textContent));
    expect(colonne).toEqual([["Scegli1", "Forme1"], ["Disegna2"]]);
    expect(nomi(foglio.element)).toEqual(["Selezione", "Rettangolo", "Penna", "Matita"]);
    const penna = riga(foglio.element, "motore:pen");
    expect(penna.classList.contains("svz-cur")).toBe(true);
    expect(penna.getAttribute("aria-current")).toBe("true");
    expect(penna.querySelector("kbd")!.textContent).toBe("P");
    expect(document.activeElement).toBe(foglio.element.querySelector(".svz-sr input"));
    life.close();
  });

  it("scegliere uno strumento lo passa a chi l'ha aperto e chiude il cassetto", () => {
    const { foglio, scegli, life } = apri();
    riga(foglio.element, "motore:rectangle").click();
    expect(scegli).toHaveBeenCalledWith("motore:rectangle");
    expect(foglio.element.classList.contains("draw-foglio-esce")).toBe(true);
    life.close();
  });

  it("il filtro trova anche il nome originale, senza maiuscole né accenti, e dice quando non trova niente", () => {
    const { foglio, life } = apri();
    const input = foglio.element.querySelector<HTMLInputElement>(".svz-sr input")!;
    input.value = "PEN TOOL";
    input.dispatchEvent(new Event("input"));
    expect(nomi(foglio.element)).toEqual(["Penna"]);
    expect([...foglio.element.querySelectorAll(".svz-fam .sec")].map((sec) => sec.textContent)).toEqual(["Disegna1"]);
    input.value = "rettàngolo";
    input.dispatchEvent(new Event("input"));
    expect(nomi(foglio.element)).toEqual(["Rettangolo"]);
    input.value = "zzz";
    input.dispatchEvent(new Event("input"));
    expect(righe(foglio.element)).toHaveLength(0);
    expect(foglio.element.querySelector(".svz-cols .menu-note")!.textContent).toBe("Nessuno strumento con «zzz».");
    // Senza voci le colonne non sono un menu vuoto (axe: aria-required-children); la nota si annuncia.
    const cols = foglio.element.querySelector(".svz-cols")!;
    expect(cols.getAttribute("role")).toBeNull();
    expect(cols.getAttribute("aria-label")).toBeNull();
    expect(foglio.element.querySelector(".svz-cols .menu-note")!.getAttribute("role")).toBe("status");
    input.value = "pen";
    input.dispatchEvent(new Event("input"));
    expect(cols.getAttribute("role")).toBe("menu");
    expect(cols.getAttribute("aria-label")).toBe("Tutti gli strumenti");
    life.close();
  });

  it("le famiglie scorrono alla loro sezione e segnano quella scelta; con una sola famiglia non ci sono", () => {
    const { foglio, life } = apri();
    const scorre = vi.fn();
    const forme = foglio.element.querySelector<HTMLElement>('.svz-fam[data-famiglia="forme"]')!;
    forme.scrollIntoView = scorre;
    const bottoni = [...foglio.element.querySelectorAll<HTMLButtonElement>(".svz-famnav button")];
    expect(bottoni.map((bottone) => bottone.getAttribute("aria-current"))).toEqual(["true", "false", "false"]);
    bottoni[2]!.click();
    expect(scorre).toHaveBeenCalledTimes(1);
    expect(bottoni.map((bottone) => bottone.getAttribute("aria-current"))).toEqual(["false", "false", "true"]);
    life.close();
    const solo = apri({ famiglie: [{ id: "disegna", nome: "Disegna" }] });
    expect(solo.foglio.element.querySelector(".svz-famnav")).toBeNull();
    expect(nomi(solo.foglio.element)).toEqual(["Penna", "Matita"]);
    solo.life.close();
  });

  it("da tastiera la freccia giù dal filtro entra nelle righe e Fine va all'ultima; Esc chiude e il fuoco torna alla casella", () => {
    const { foglio, anchor, life } = apri();
    const input = foglio.element.querySelector<HTMLInputElement>(".svz-sr input")!;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(righe(foglio.element)[0]);
    righe(foglio.element)[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(document.activeElement).toBe(righe(foglio.element)[3]);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(foglio.element.isConnected).toBe(false);
    expect(document.activeElement).toBe(anchor);
    life.close();
  });

  it("«Griglia e guide», «Passa al Semplice» e «Modifica la colonna…» chiudono il cassetto e fanno la loro parte; senza chi li fa non ci sono", () => {
    const una = apri();
    const pulsante = (quale: string): HTMLButtonElement => una.foglio.element.querySelector<HTMLButtonElement>(`[data-cassetto="${quale}"]`)!;
    pulsante("griglia").click();
    expect(una.griglia).toHaveBeenCalledWith(una.anchor);
    una.life.close();
    const due = apri();
    due.foglio.element.querySelector<HTMLButtonElement>('[data-cassetto="spazio"]')!.click();
    expect(due.semplice).toHaveBeenCalledTimes(1);
    due.life.close();
    const tre = apri();
    tre.foglio.element.querySelector<HTMLButtonElement>('[data-cassetto="modifica"]')!.click();
    expect(tre.modifica).toHaveBeenCalledTimes(1);
    expect(tre.foglio.element.classList.contains("draw-foglio-esce")).toBe(true);
    tre.life.close();
    const nessuno = apri({ conPulsanti: false });
    expect(nessuno.foglio.element.querySelectorAll("[data-cassetto]")).toHaveLength(0);
    nessuno.life.close();
  });
});
