// @vitest-environment happy-dom
// La barra fluttuante dentro l'editor del disegno (`editor/chrome/barra-fluttuante.ts`):
// sostituisce colonna e fila di sinistra, toglie «Esporta» dalla testata (sta nel menu ≡),
// lascia alla testata un solo punto di Tab, e solo il disegno da scrivania la chiede.
import { describe, expect, it } from "vitest";
import { SOURCE, banco, key, mount, voceMenuDisegno, chiudiMenuDisegno } from "./editor-test-support";

const header = (): HTMLElement => banco.host.querySelector<HTMLElement>('.draw-header[role="toolbar"]')!;
const shown = (selector: string): boolean => {
  const el = banco.host.querySelector<HTMLElement>(selector);
  return el !== null && el.closest("[hidden]") === null;
};
const stops = (): HTMLElement[] => [...header().querySelectorAll<HTMLElement>("button, input, select")].filter((control) => control.tabIndex === 0);

describe("la barra fluttuante del disegno", () => {
  it("sostituisce colonna e fila di sinistra; «Esporta» esce dal Tab, non solo dalla vista", async () => {
    mount(SOURCE, { barra: "fluttuante", onExport: () => {} });
    expect(banco.host.querySelector<HTMLElement>(".draw-editor")!.dataset.fb).toBe("on");
    expect(shown(".draw-rail")).toBe(false);
    expect(shown(".pdk")).toBe(true);
    const esporta = header().querySelector<HTMLElement>('[aria-label="Esporta"]');
    expect(esporta === null || esporta.closest("[hidden]") !== null).toBe(true);
    // Un solo punto di Tab, la prima scheda; le frecce passano alle altre.
    expect(stops().map((control) => control.textContent)).toEqual(["Disegna"]);
    const first = stops()[0]!;
    first.focus();
    key("ArrowRight", {}, first);
    expect(document.activeElement).not.toBe(first);
    expect(header().contains(document.activeElement)).toBe(true);
    // La scheda aperta porta i suoi pulsanti nella testata: il giro si rinfresca appena dopo.
    await Promise.resolve();
    expect(stops()).toEqual([document.activeElement]);
    // Un giro di `syncControls` (lo stile, la storia) non rimette «Esporta» né un secondo punto.
    banco.editor.setReadOnly(true);
    banco.editor.setReadOnly(false);
    expect(esporta === null || esporta.closest("[hidden]") !== null).toBe(true);
    expect(stops()).toHaveLength(1);
  });

  it("chiuso l'editor, i preferiti a lato se ne vanno con lui", () => {
    mount(SOURCE, { barra: "fluttuante", onExport: () => {} });
    banco.owner.close();
    expect(banco.host.querySelector(".pdk")).toBeNull();
  });

  it("la maniglia del dock sta in testa e apre la scelta del lato, come nel simulatore", () => {
    mount(SOURCE, { barra: "fluttuante", onExport: () => {} });
    const grip = banco.host.querySelector<HTMLElement>(".pdk")!.firstElementChild as HTMLElement;
    expect(grip.className).toBe("pdk-grip");
    expect(grip.getAttribute("aria-label")).toBe("Sposta l'astuccio");
    grip.click();
    const pop = banco.host.querySelector<HTMLElement>(".pdk-pop")!;
    expect([...pop.querySelectorAll("[data-side-choice]")].map((b) => (b as HTMLElement).dataset.sideChoice)).toEqual([
      "sinistra",
      "basso",
      "destra",
    ]);
    // Come `fbGripExtraHtml`: l'aspetto dei preferiti e le azioni.
    expect(pop.querySelector(".pdk-pop-lbl")?.textContent).toBe("Aspetto");
    expect([...pop.querySelectorAll(".svb-grip-act")].map((b) => b.textContent)).toEqual([
      "Personalizza barra e preferiti…",
      "Nascondi barra",
    ]);
    const dock = banco.host.querySelector<HTMLElement>(".pdk")!;
    pop.querySelector<HTMLButtonElement>('[data-fav-labels="true"]')!.click();
    expect(dock.dataset.favLabels).toBe("on");
    pop.querySelectorAll<HTMLButtonElement>(".svb-grip-act")[1]!.click();
    expect(dock.hidden).toBe(true);
    expect(banco.host.querySelector(".pdk-pop")).toBeNull();
    // Lo stato della barra è condiviso: si rimette com'era per le prove dopo.
    banco.host.querySelector<HTMLButtonElement>('[data-fb="favbar"]')!.click();
    expect(dock.hidden).toBe(false);
    dock.querySelector<HTMLButtonElement>(".pdk-grip")!.click();
    banco.host.querySelector<HTMLButtonElement>('.pdk-pop [data-fav-labels="false"]')!.click();
    expect(dock.dataset.favLabels).toBe("off");
  });

  it("la scelta del lato si chiude come nel simulatore: di nuovo la maniglia, Esc, un clic fuori", () => {
    mount(SOURCE, { barra: "fluttuante", onExport: () => {} });
    const grip = banco.host.querySelector<HTMLButtonElement>(".pdk-grip")!;
    const pop = (): HTMLElement | null => banco.host.querySelector<HTMLElement>(".pdk-pop");
    grip.click();
    expect(pop()).not.toBeNull();
    expect(grip.getAttribute("aria-expanded")).toBe("true");
    // La stessa maniglia la chiude (`pdkPop`: `was === kind`).
    grip.click();
    expect(grip.hasAttribute("aria-expanded")).toBe(false);
    // Esc chiude e rimette il fuoco sulla maniglia.
    grip.click();
    const aperto = pop()!;
    aperto.querySelector<HTMLElement>("[data-side-choice]")!.focus();
    aperto.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(grip.hasAttribute("aria-expanded")).toBe(false);
    expect(document.activeElement).toBe(grip);
    // Un clic fuori chiude; uno dentro no.
    grip.click();
    pop()!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(grip.getAttribute("aria-expanded")).toBe("true");
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(grip.hasAttribute("aria-expanded")).toBe(false);
  });

  it("passando a Semplice la barra prende i ripiani di Semplice, e tornando quelli del Completo", () => {
    mount(SOURCE, { barra: "fluttuante", workspace: "full" });
    const schede = (): string[] => [...header().querySelectorAll<HTMLElement>('[role="tab"]')].map((one) => one.textContent ?? "");
    expect(schede()).toContain("Testo e vista");
    banco.editor.setSpace("simple");
    expect(schede()).toContain("Testo e aiuti");
    expect(schede()).not.toContain("Testo e vista");
    expect(banco.host.querySelectorAll(".pdk")).toHaveLength(1);
    banco.editor.setSpace("full");
    expect(schede()).toContain("Testo e vista");
  });

  it("senza la richiesta resta la colonna", () => {
    mount(SOURCE, { onExport: () => {} });
    expect(shown(".draw-rail")).toBe(true);
    expect(banco.host.querySelector(".pdk")).toBeNull();
  });

  it("in una scheda resta la sua fila, anche se la barra è chiesta", () => {
    mount(SOURCE, { barra: "fluttuante", compact: true, onExport: () => {} });
    expect(banco.host.querySelector(".pdk")).toBeNull();
    expect(banco.host.querySelector<HTMLElement>(".draw-editor")!.dataset.fb).toBeUndefined();
  });

  it("in una scheda non monta la banda né la fila delle opzioni", () => {
    // Il contesto prende `compact` dal montaggio: prima restava sempre vuoto
    // e la scheda di una nota si portava dietro i pezzi dell'editor intero.
    // Il foglio dei colori lo prova `editor-view-radial.test.ts`, da «Altri colori…».
    mount(SOURCE, { compact: true, onExport: () => {} });
    expect(banco.host.querySelector(".draw-banda")).toBeNull();
    expect(banco.host.querySelector(".draw-opzioni")).toBeNull();
    mount(SOURCE, { onExport: () => {} });
    expect(banco.host.querySelector(".draw-banda")).not.toBeNull();
    expect(banco.host.querySelector(".draw-opzioni")).not.toBeNull();
  });

  it("spenta a editor aperto torna la colonna, senza resti; riaccesa torna la barra", () => {
    mount(SOURCE, { barra: "fluttuante", onExport: () => {} });
    const editor = banco.host.querySelector<HTMLElement>(".draw-editor")!;
    const margini = (): number =>
      [...banco.host.querySelectorAll<HTMLElement>("[style]")].filter((el) => el.style.getPropertyValue("--fb-inset-top") !== "").length;
    expect(margini()).toBeGreaterThan(0);
    banco.editor.setBarra("colonna");
    expect(margini()).toBe(0);
    expect(shown(".draw-rail")).toBe(true);
    expect(banco.host.querySelector(".pdk")).toBeNull();
    expect(banco.host.querySelector(".svb-rib, .svb-cats")).toBeNull();
    expect(editor.dataset.fb).toBeUndefined();
    banco.editor.setBarra("fluttuante");
    expect(shown(".draw-rail")).toBe(false);
    expect(shown(".pdk")).toBe(true);
    expect(editor.dataset.fb).toBe("on");
  });

  it("la voce del menu ≡ scrive la scelta e cambia solo se la scrittura riesce", async () => {
    const scelte: string[] = [];
    let riesce = false;
    mount(SOURCE, { barra: "fluttuante", onExport: () => {}, onBarraChange: (barra) => {
      scelte.push(barra);
      return Promise.resolve(riesce);
    } });
    // Il menu ≡ a due piani (Piano 8 T12).
    const voce = (): HTMLButtonElement => voceMenuDisegno("Barra fluttuante");
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
    banco.host.querySelector<HTMLButtonElement>('[data-fb-u="menu"]')!.click();
    expect(voce().getAttribute("aria-checked")).toBe("true");
    voce().click();
    await settle();
    expect(scelte).toEqual(["colonna"]);
    expect(shown(".pdk")).toBe(true);
    riesce = true;
    banco.host.querySelector<HTMLButtonElement>('[data-fb-u="menu"]')!.click();
    voce().click();
    await settle();
    expect(shown(".pdk")).toBe(false);
    expect(shown(".draw-rail")).toBe(true);
    chiudiMenuDisegno();
    banco.host.querySelector<HTMLButtonElement>('.draw-top button[aria-label="Disegno"]')!.click();
    expect(voce().getAttribute("aria-checked")).toBe("false");
    chiudiMenuDisegno();
  });
});

describe("i comandi della scelta nella barra fluttuante", () => {
  const tile = (id: string): HTMLButtonElement | null => banco.host.querySelector<HTMLButtonElement>(`[data-fb-id="${id}"]`);
  // La scheda aperta si ricorda fra un montaggio e l'altro: si torna a «Disegna».
  const disegna = (): void => {
    [...header().querySelectorAll<HTMLElement>('[role="tab"]')].find((one) => one.textContent === "Disegna")?.click();
  };

  it("ci sono le voci del simulatore: «Seleziona tutto» sceglie, le altre senza scelta sono spente", () => {
    mount(SOURCE, { barra: "fluttuante" });
    disegna();
    const tutto = tile("cmd:select.all");
    expect(tutto).not.toBeNull();
    expect(tutto!.getAttribute("aria-label")).toBe("Seleziona tutto");
    expect(tile("cmd:edit.duplicate")?.getAttribute("aria-disabled")).toBe("true");
    tutto!.click();
    expect(banco.editor.selection.length).toBeGreaterThan(0);
  });

  it("griglia, aggancio e contorni hanno i nomi e i tasti del simulatore", () => {
    mount(SOURCE, { barra: "fluttuante", workspace: "full" });
    [...header().querySelectorAll<HTMLElement>('[role="tab"]')].find((one) => one.textContent === "Testo e vista")?.click();
    const voce = (id: string): [string | null, string | undefined] => [tile(id)?.getAttribute("aria-label") ?? null, tile(id)?.dataset.tip];
    expect(voce("tog:grid")).toEqual(["Griglia", "Griglia|#"]);
    expect(voce("tog:snap")).toEqual(["Aggancia alla griglia", "Aggancia alla griglia|%"]);
    expect(voce("tog:outline")[0]).toBe("Solo i contorni");
    expect(voce("tog:outline")[1]).toMatch(/^Solo i contorni\|(Ctrl|⌘).*Y$/);
    // Le guide sensibili del simulatore l'app non le spegne: la voce non c'è.
    expect(tile("tog:guides")).toBeNull();
    disegna();
  });

  it("Invio e Spazio su una voce spenta non fanno clic", () => {
    mount(SOURCE, { barra: "fluttuante" });
    disegna();
    const duplica = tile("cmd:edit.duplicate")!;
    expect(duplica.getAttribute("aria-disabled")).toBe("true");
    for (const tasto of ["Enter", " "]) {
      for (const tipo of ["keydown", "keyup"]) {
        const evento = new KeyboardEvent(tipo, { key: tasto, bubbles: true, cancelable: true });
        duplica.dispatchEvent(evento);
        expect(evento.defaultPrevented).toBe(true);
      }
    }
  });
});

describe("lo zoom nella barra in alto", () => {
  it("c'è come nel simulatore: Ingrandisci cambia la percentuale, che segue la camera", () => {
    mount(SOURCE, { barra: "fluttuante" });
    const cam = header().querySelector<HTMLElement>(".svv-cam");
    expect(cam).not.toBeNull();
    const nomi = [...cam!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(nomi).toEqual(["Rimpicciolisci", "Zoom", "Ingrandisci", "Adatta"]);
    const misura = cam!.querySelector<HTMLButtonElement>('[data-svv="zoom"]')!;
    const prima = misura.textContent;
    cam!.querySelector<HTMLButtonElement>('[data-svv="in"]')!.click();
    return Promise.resolve().then(() => {
      expect(misura.textContent).not.toBe(prima);
      expect(misura.textContent).toMatch(/%/);
    });
  });

  it("la percentuale apre il riquadro del prototipo: Adatta, Inquadra la scelta, le misure fisse", () => {
    mount(SOURCE, { barra: "fluttuante" });
    const misura = header().querySelector<HTMLButtonElement>('.svv-cam [data-svv="zoom"]')!;
    expect(misura.getAttribute("aria-haspopup")).toBe("dialog");
    misura.click();
    const pop = banco.host.querySelector<HTMLElement>(".pdv-zp.draw-zoom-pop");
    expect(pop).not.toBeNull();
    expect(pop!.getAttribute("role")).toBe("dialog");
    expect(misura.getAttribute("aria-expanded")).toBe("true");
    const righe = [...pop!.querySelectorAll<HTMLElement>(".svz-r > span")].map((s) => s.textContent);
    expect(righe).toEqual(["Adatta", "Inquadra la scelta"]);
    // Senza scelta «Inquadra la scelta» è spenta, col perché.
    const inquadra = pop!.querySelector<HTMLButtonElement>('[data-zm="sel"]')!;
    expect(inquadra.disabled).toBe(true);
    expect(inquadra.getAttribute("aria-description")).toBeTruthy();
    const misure = [...pop!.querySelectorAll<HTMLElement>(".svz-p")].map((b) => b.textContent);
    expect(misure).toEqual(["25%", "50%", "100%", "200%", "400%"]);
    // Una misura cambia lo zoom e chiude il riquadro.
    pop!.querySelector<HTMLButtonElement>('[data-zto="200"]')!.click();
    expect(banco.host.querySelector(".draw-zoom-pop")).toBeNull();
    expect(misura.getAttribute("aria-expanded")).toBe("false");
    return Promise.resolve().then(() => expect(misura.textContent?.replace(/\s/g, "")).toBe("200%"));
  });

  it("il riquadro dello zoom: di nuovo la percentuale lo chiude, Esc lo chiude e rende il fuoco", () => {
    mount(SOURCE, { barra: "fluttuante" });
    const misura = header().querySelector<HTMLButtonElement>('.svv-cam [data-svv="zoom"]')!;
    misura.click();
    misura.click();
    expect(banco.host.querySelector(".draw-zoom-pop")).toBeNull();
    // Da tastiera (un clic senza puntatore) il fuoco entra nel riquadro.
    misura.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    const pop = banco.host.querySelector<HTMLElement>(".draw-zoom-pop")!;
    expect(pop.contains(document.activeElement)).toBe(true);
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    (document.activeElement as HTMLElement).dispatchEvent(esc);
    expect(banco.host.querySelector(".draw-zoom-pop")).toBeNull();
    expect(document.activeElement).toBe(misura);
  });

  it("«Sorgente accanto» c'è solo se chi monta lo offre, e lo chiede alla shell", () => {
    let chiesto = 0;
    mount(SOURCE, { barra: "fluttuante", onSourceBeside: () => { chiesto++; } });
    const split = header().querySelector<HTMLButtonElement>(':scope > button.svv-split[data-svv="split"]')!;
    expect(split.getAttribute("aria-label")).toBe("Sorgente accanto");
    expect(split.nextElementSibling?.classList.contains("svv-cam")).toBe(true);
    split.click();
    expect(chiesto).toBe(1);
    banco.host.replaceChildren();
    mount(SOURCE, { barra: "fluttuante" });
    expect(header().querySelector(".svv-split")).toBeNull();
  });

  it("«Adatta» resta premuto finché la camera non cambia d'altro", () => {
    mount(SOURCE, { barra: "fluttuante" });
    const cam = header().querySelector<HTMLElement>(".svv-cam")!;
    const misura = cam.querySelector<HTMLButtonElement>('[data-svv="zoom"]')!;
    const premuti = (): string[] => {
      misura.click();
      const pop = banco.host.querySelector<HTMLElement>(".draw-zoom-pop")!;
      const su = [...pop.querySelectorAll<HTMLElement>('[aria-pressed="true"]')].map((b) => b.dataset.zm ?? b.dataset.zto ?? "");
      misura.click();
      return su;
    };
    cam.querySelector<HTMLButtonElement>('[data-svv="fit"]')!.click();
    expect(premuti()).toEqual(["fit"]);
    cam.querySelector<HTMLButtonElement>('[data-svv="in"]')!.click();
    expect(premuti()).not.toContain("fit");
  });

  it("spenta la barra, lo zoom se ne va con lei", () => {
    mount(SOURCE, { barra: "colonna" });
    expect(header().querySelector(".svv-cam")).toBeNull();
  });
});
