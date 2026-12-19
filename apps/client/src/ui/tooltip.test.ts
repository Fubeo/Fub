// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachTooltip,
  closeTooltip,
  dismissTooltip,
  mountDeclaredTooltips,
  resetTooltips,
  setTooltip,
  TOOLTIP_DELAY_MS,
} from "./tooltip";
import { openLifetime } from "./lifetime";

describe("il suggerimento della shell", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    closeTooltip();
    resetTooltips();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("si apre sul fuoco dopo il ritardo, ma descrive il controllo subito", () => {
    const button = document.createElement("button");
    document.body.append(button);
    const dispose = attachTooltip(button, "Apri la palette");

    button.focus();
    // Il lettore di schermo annuncia al fuoco: la descrizione c'è già, anche
    // se il suggerimento non si vede ancora.
    const early = document.querySelector<HTMLElement>('[role="tooltip"]');
    expect(early?.hidden).toBe(true);
    expect(early?.textContent).toBe("Apri la palette");
    expect(button.getAttribute("aria-describedby")).toBe(early?.id);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS - 1);
    expect(early?.hidden).toBe(true);

    vi.advanceTimersByTime(1);
    const tooltip = document.querySelector<HTMLElement>('[role="tooltip"]');
    expect(tooltip?.textContent).toBe("Apri la palette");
    expect(tooltip?.hidden).toBe(false);
    expect(button.getAttribute("aria-describedby")).toBe(tooltip?.id);
    // Il riquadro visibile resta fuori dall'albero dell'accessibilità: la
    // descrizione passa da `aria-describedby`, non da un secondo contenuto.
    expect(tooltip?.getAttribute("aria-hidden")).toBe("true");
    dispose();
  });

  it("col fuoco dato dal codice dopo un clic descrive il controllo, ma non si vede", () => {
    const button = document.createElement("button");
    document.body.append(button);
    attachTooltip(button, "Dimentica gli avvisi");
    // Il fuoco che un pannello aperto col mouse porta sul suo primo bottone:
    // l'evento arriva, `:focus-visible` no.
    button.dispatchEvent(new FocusEvent("focus"));
    expect(button.getAttribute("aria-describedby")).toBe("fub-tooltip");
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS * 2);
    expect(document.querySelector<HTMLElement>('[role="tooltip"]')?.hidden).toBe(true);
  });

  it("chiude con il blur, Escape e quando cambia bersaglio", () => {
    const first = document.createElement("button");
    const second = document.createElement("button");
    document.body.append(first, second);
    attachTooltip(first, "Primo");
    attachTooltip(second, "Secondo");

    first.focus();
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe("Primo");

    first.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector('[role="tooltip"]')?.hasAttribute("hidden")).toBe(true);
    expect(first.hasAttribute("aria-describedby")).toBe(false);

    second.focus();
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe("Secondo");
    second.blur();
    expect(document.querySelector('[role="tooltip"]')?.hasAttribute("hidden")).toBe(true);
  });

  it("non apre il suggerimento di una riga rimossa durante il ritardo", () => {
    const row = document.createElement("div");
    document.body.append(row);
    attachTooltip(row, "Progetti/Archivio");

    row.dispatchEvent(new MouseEvent("mouseenter"));
    row.remove();
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);

    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(row.hasAttribute("aria-describedby")).toBe(false);
  });

  it("si chiude quando un ridisegno toglie la riga che lo mostra", async () => {
    const list = document.createElement("ul");
    const row = document.createElement("div");
    list.append(row);
    document.body.append(list);
    attachTooltip(row, "Documenti/Prova.docx");
    row.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tip.hidden).toBe(false);

    // Il ridisegno rifà la lista: niente `mouseleave` per la riga vecchia.
    list.replaceChildren(document.createElement("div"));
    await Promise.resolve();

    expect(tip.hidden, "il percorso vecchio non resta a vista").toBe(true);
  });

  it("un clic lo chiude, e la riga che il clic ridisegna sotto il puntatore fermo non lo riapre", () => {
    const tooltip = () => document.querySelector<HTMLElement>('[role="tooltip"]');
    const folder = document.createElement("div");
    document.body.append(folder);
    attachTooltip(folder, "docs");
    folder.dispatchEvent(new MouseEvent("mouseenter", { clientX: 40, clientY: 100 }));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(tooltip()?.hidden).toBe(false);

    // Il clic chiude subito.
    folder.dispatchEvent(new MouseEvent("pointerdown", { clientX: 40, clientY: 100, bubbles: true }));
    expect(tooltip()?.hidden).toBe(true);

    // Il clic rifà la riga: quella nuova riceve un `mouseenter` nel punto del
    // clic, col puntatore fermo. Non è un arrivo.
    const redrawn = document.createElement("div");
    folder.replaceWith(redrawn);
    attachTooltip(redrawn, "docs");
    redrawn.dispatchEvent(new MouseEvent("mouseenter", { clientX: 40, clientY: 100 }));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS * 2);
    expect(tooltip()?.hidden).toBe(true);

    // Il puntatore che arriva davvero, da un altro punto, lo riapre come sempre.
    redrawn.dispatchEvent(new MouseEvent("mouseleave"));
    redrawn.dispatchEvent(new MouseEvent("mouseenter", { clientX: 42, clientY: 104 }));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(tooltip()?.hidden).toBe(false);
    expect(tooltip()?.textContent).toBe("docs");
  });

  it("un clic durante il ritardo lo ferma", () => {
    const button = document.createElement("button");
    document.body.append(button);
    attachTooltip(button, "Nuova nota");
    button.dispatchEvent(new MouseEvent("mouseenter", { clientX: 5, clientY: 5 }));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS - 100);
    button.dispatchEvent(new MouseEvent("pointerdown", { clientX: 5, clientY: 5 }));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(document.querySelector<HTMLElement>('[role="tooltip"]')?.hidden ?? true).toBe(true);
  });

  it("smonta un bersaglio staccato anche durante il teardown dell'ambiente", () => {
    const row = document.createElement("div");
    document.body.append(row);
    attachTooltip(row, "Progetti/Archivio");
    row.dispatchEvent(new MouseEvent("mouseenter"));
    row.remove();

    vi.stubGlobal("window", undefined);
    try {
      expect(() => vi.advanceTimersByTime(TOOLTIP_DELAY_MS)).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("si chiude quando il controllo apre il suo riquadro, e non torna finché è aperto", () => {
    const button = document.createElement("button");
    document.body.append(button);
    const dispose = attachTooltip(button, "Trova");
    const tooltip = () => document.querySelector<HTMLElement>('[role="tooltip"]');

    button.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(tooltip()?.hidden).toBe(false);

    // Il clic apre il riquadro: il suggerimento se ne va subito.
    button.setAttribute("aria-expanded", "true");
    dismissTooltip(button);
    expect(tooltip()?.hidden).toBe(true);
    expect(button.hasAttribute("aria-describedby")).toBe(false);

    // Il puntatore esce e rientra, a riquadro aperto: niente.
    button.dispatchEvent(new MouseEvent("mouseleave"));
    button.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS * 2);
    expect(tooltip()?.hidden).toBe(true);

    // Un ritardo partito prima che il riquadro si aprisse non lo riapre.
    button.setAttribute("aria-expanded", "false");
    button.dispatchEvent(new MouseEvent("mouseenter"));
    button.setAttribute("aria-expanded", "true");
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(tooltip()?.hidden).toBe(true);

    // Chiuso il riquadro, torna come sempre.
    button.setAttribute("aria-expanded", "false");
    button.dispatchEvent(new MouseEvent("mouseleave"));
    button.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(tooltip()?.hidden).toBe(false);
    dispose();
  });

  it("un testo nuovo col suggerimento nascosto non misura il bottone; visibile, sì", () => {
    const button = document.createElement("button");
    document.body.append(button);
    const dispose = attachTooltip(button, "Modalità: Scrittura");
    const rect = vi.spyOn(button, "getBoundingClientRect");
    // Il fuoco prepara il suggerimento nascosto: il testo cambia (la modalità
    // passa a Lettura) senza leggere il layout, che il cambio ha appena sporcato.
    button.dispatchEvent(new FocusEvent("focus"));
    setTooltip(button, "Modalità: Lettura");
    expect(document.querySelector<HTMLElement>('[role="tooltip"]')?.textContent).toBe("Modalità: Lettura");
    expect(rect).not.toHaveBeenCalled();

    button.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    rect.mockClear();
    setTooltip(button, "Modalità: Scrittura");
    expect(rect).toHaveBeenCalled();
    dispose();
  });

  it("mette i tasti in piccolo dopo il nome, come il prototipo, e li toglie senza", () => {
    const button = document.createElement("button");
    document.body.append(button);
    const dispose = attachTooltip(button, "Modalità: Scrittura", { tasti: "Ctrl E" });

    button.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tip.querySelector(".shell-tooltip-tasti")?.textContent).toBe("Ctrl E");
    expect(tip.classList.contains("shell-tooltip--lungo")).toBe(false);

    setTooltip(button, "Modalità: Lettura");
    expect(tip.querySelector(".shell-tooltip-tasti")).toBeNull();
    expect(tip.textContent).toBe("Modalità: Lettura");
    dispose();
  });

  it("mostra la riga lunga quando richiesta e torna uguale a prima senza (Piano 8 T14)", () => {
    const button = document.createElement("button");
    const plain = document.createElement("button");
    document.body.append(button, plain);
    const dispose = attachTooltip(button, "Rettangolo (R)", {
      lunga: "Tieni premuto, tasto destro o ↑: gli altri 4",
    });
    const disposePlain = attachTooltip(plain, "Selezione (V)");

    button.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tip.classList.contains("shell-tooltip--lungo")).toBe(true);
    const sub = tip.querySelector<HTMLElement>(".shell-tooltip-lunga");
    expect(sub?.tagName).toBe("SPAN");
    expect(sub?.textContent).toBe("Tieni premuto, tasto destro o ↑: gli altri 4");

    // Passando a un fumetto senza riga lunga il DOM torna identico a prima (solo nodo testo).
    button.dispatchEvent(new MouseEvent("mouseleave"));
    plain.dispatchEvent(new MouseEvent("mouseenter", { clientX: 10, clientY: 10 }));
    vi.advanceTimersByTime(0);
    expect(tip.className).toBe("shell-tooltip");
    expect(tip.childNodes).toHaveLength(1);
    expect(tip.childNodes[0]!.nodeType).toBe(Node.TEXT_NODE);
    expect(tip.textContent).toBe("Selezione (V)");

    // `setTooltip` aggiunge e poi toglie la riga lunga.
    setTooltip(plain, "Rettangolo (R)", { lunga: "   " });
    expect(tip.classList.contains("shell-tooltip--lungo")).toBe(false);
    expect(tip.querySelector(".shell-tooltip-lunga")).toBeNull();

    setTooltip(plain, "Rettangolo (R)", { lunga: "Tieni premuto per gli altri" });
    expect(tip.classList.contains("shell-tooltip--lungo")).toBe(true);
    expect(tip.querySelector(".shell-tooltip-lunga")?.textContent).toBe("Tieni premuto per gli altri");

    setTooltip(plain, "Rettangolo (R)");
    expect(tip.className).toBe("shell-tooltip");
    expect(tip.querySelector(".shell-tooltip-lunga")).toBeNull();
    expect(tip.childNodes).toHaveLength(1);
    expect(tip.textContent).toBe("Rettangolo (R)");

    dispose();
    disposePlain();
  });

  it("un fumetto lungo vicino al bordo della finestra resta dentro i margini (Piano 8 T14)", () => {
    const corner = document.createElement("button");
    document.body.append(corner);
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    vi.spyOn(corner, "getBoundingClientRect").mockReturnValue({
      left: vw - 24,
      top: vh - 24,
      right: vw - 2,
      bottom: vh - 2,
      width: 22,
      height: 22,
      x: vw - 24,
      y: vh - 24,
      toJSON: () => ({}),
    } as DOMRect);

    const dispose = attachTooltip(corner, "Rettangolo (R)", {
      lunga: "Tieni premuto, tasto destro o ↑: gli altri 4 strumenti del gruppo",
    });
    // happy-dom non misura: il fumetto lungo è largo 250 px e alto 52, come
    // nell'app (`max-width: 250px` su due righe).
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(250);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(52);
    corner.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]')!;
    const left = Number.parseInt(tip.style.left, 10);
    const top = Number.parseInt(tip.style.top, 10);
    // Centrato sul bottone uscirebbe a destra: resta a 6 px dal bordo.
    expect(left).toBe(vw - 250 - 6);
    expect(top).toBe(vh - 24 - 52 - 6);
    expect(left + 250).toBeLessThanOrEqual(vw - 6);
    dispose();
  });
  it("sul binario sta di fianco, a 8 px, centrato in altezza; altrove sotto o sopra secondo la metà", () => {
    const rail = document.createElement("nav");
    rail.className = "rail";
    const button = document.createElement("button");
    rail.append(button);
    const low = document.createElement("button");
    document.body.append(rail, low);
    const box = (left: number, top: number, w: number, h: number) =>
      ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(box(6, 100, 28, 28));
    vi.spyOn(low, "getBoundingClientRect").mockReturnValue(box(300, window.innerHeight - 40, 24, 24));
    attachTooltip(button, "Note");
    attachTooltip(low, "Salvato");

    button.dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tip.style.left).toBe("42px");
    button.dispatchEvent(new MouseEvent("mouseleave"));

    // Da un suggerimento appena chiuso al vicino: subito, senza ritardo.
    low.dispatchEvent(new MouseEvent("mouseenter", { clientX: 1, clientY: 1 }));
    vi.advanceTimersByTime(0);
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe("Salvato");
    expect(Number.parseInt(tip.style.top, 10)).toBeLessThan(window.innerHeight - 40);
  });

  it("legge `data-tip` di un pulsante rifatto, al puntatore e col fuoco, e smette allo smontaggio", () => {
    const life = openLifetime();
    mountDeclaredTooltips(life);
    const tip = () => document.querySelector<HTMLElement>('[role="tooltip"]');
    const enter = (el: HTMLElement, inner: Element = el) => {
      inner.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, clientX: 3, clientY: 3 }));
      el.dispatchEvent(new MouseEvent("mouseenter", { clientX: 3, clientY: 3 }));
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    };
    document.body.innerHTML = `<button data-tip="Grassetto|Ctrl B"><i></i></button><button data-tip="Corsivo"></button><button data-tip="Nome"></button>`;
    const [bold, italic, given] = [0, 1, 2].map((i) => document.querySelectorAll("button")[i]!) as unknown as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];

    // Il puntatore entra dalla figura dentro il pulsante.
    enter(bold, bold.querySelector("i")!);
    expect(tip()?.hidden).toBe(false);
    expect(tip()?.firstChild?.textContent).toBe("Grassetto");
    expect(tip()?.querySelector(".shell-tooltip-tasti")?.textContent).toBe("Ctrl B");
    bold.dispatchEvent(new MouseEvent("mouseleave"));

    // La barra riscrive il testo: vale quello nuovo.
    bold.dataset.tip = "Grassetto: il foglio è in sola lettura";
    enter(bold);
    expect(tip()?.textContent).toBe("Grassetto: il foglio è in sola lettura");
    bold.dispatchEvent(new MouseEvent("mouseleave"));

    italic.focus();
    expect(tip()?.textContent).toBe("Corsivo");
    expect(italic.getAttribute("aria-describedby")).toBe(tip()?.id);
    italic.blur();

    setTooltip(given, "Detto dal codice");
    enter(given);
    expect(tip()?.textContent).toBe("Detto dal codice");
    given.dispatchEvent(new MouseEvent("mouseleave"));

    life.close();
    const late = document.createElement("button");
    late.dataset.tip = "Tardi";
    document.body.append(late);
    enter(late);
    expect(tip()?.hidden).toBe(true);
  });
});
