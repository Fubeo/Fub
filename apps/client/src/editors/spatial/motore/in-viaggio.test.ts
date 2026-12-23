// Le scritture del disegno in viaggio: finché una non è nel documento chi
// chiude aspetta, e una che non è entrata si dice una volta sola.
import { describe, expect, it } from "vitest";
import { InViaggio, motivoDellaRisposta } from "./in-viaggio";

const giro = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("InViaggio", () => {
  it("una scrittura resta in viaggio finché chi riceve la risposta non l'ha messa nel documento", async () => {
    const viaggio = new InViaggio();
    const finisci = viaggio.parte();
    finisci();
    expect(viaggio.any()).toBe(true);
    await viaggio.landed();
    expect(viaggio.any()).toBe(false);
  });

  it("`landed` aspetta anche ciò che parte nel frattempo", async () => {
    const viaggio = new InViaggio();
    const prima = viaggio.parte();
    let entrate = false;
    const attesa = viaggio.landed().then(() => { entrate = true; });
    const seconda = viaggio.parte();
    prima();
    await giro();
    await giro();
    expect(entrate).toBe(false);
    seconda();
    await attesa;
    expect(entrate).toBe(true);
  });

  it("una rifiutata dice perché, una volta; dopo si passa", async () => {
    const viaggio = new InViaggio();
    viaggio.parte()("troppo grande");
    await expect(viaggio.landed()).rejects.toThrow("troppo grande");
    await expect(viaggio.landed()).resolves.toBeUndefined();
  });

  it("un lavoro che lancia non resta appeso, e chi l'ha chiesto riceve il suo errore", async () => {
    const viaggio = new InViaggio();
    const lavoro = viaggio.segue(Promise.reject(new Error("rotto")));
    await expect(viaggio.landed()).rejects.toThrow("rifiutata");
    await expect(lavoro).rejects.toThrow("rotto");
  });

  it("il segno cambia a ogni scrittura e a ogni testo nuovo, e senza niente resta com'è", () => {
    const viaggio = new InViaggio();
    const segni = [viaggio.mark(), viaggio.mark()];
    viaggio.scritto();
    segni.push(viaggio.mark());
    viaggio.parte();
    segni.push(viaggio.mark());
    expect(segni[0]).toBe(segni[1]);
    expect(new Set(segni).size).toBe(3);
  });

  it("il motore assente è una modifica rimasta fuori", () => {
    expect(motivoDellaRisposta(null)).toContain("rifiutata");
  });
});
