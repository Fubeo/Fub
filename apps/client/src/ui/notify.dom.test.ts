// @vitest-environment happy-dom
// Il gesto di un toast che il backend rifiuta dice **perché**, con la frase
// dell'errore: il confine Tauri consegna `{kind, message}`, e `String(error)`
// ne faceva `[object Object]` (I65).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createManualDriver, setMotionDriver } from "../moto";
import { clearHistory, mountNotifications, notify, openHistory, recentNotices, setWatcherOff, showBesideField, TOAST_STACK_LIMIT } from "./notify";
import { openLifetime } from "./lifetime";

describe("un avviso che parla del campo in cui si scrive", () => {
  afterEach(() => {
    clearHistory();
    document.body.innerHTML = "";
  });

  const rect = (left: number, top: number, right: number, bottom: number): DOMRect =>
    ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => null });
  /// Una finestra e il suo campo, con la pila in alto (34-86) o in fondo (700-752).
  const beside = (box: DOMRect, field: DOMRect): HTMLElement => {
    document.body.innerHTML = '<div class="palette-box"><input></div>';
    document.querySelector<HTMLElement>(".palette-box")!.getBoundingClientRect = () => box;
    const input = document.querySelector("input")!;
    input.getBoundingClientRect = () => field;
    input.focus();
    notify("il testo non è ancora confermato");
    const stack = document.getElementById("toasts")!;
    stack.getBoundingClientRect = () => stack.dataset["low"] === undefined ? rect(642, 34, 1050, 86) : rect(642, 700, 1050, 752);
    showBesideField();
    return stack;
  };

  it("sta sopra il velo e scende in fondo se coprirebbe la finestra", () => {
    const stack = beside(rect(320, 42, 960, 222), rect(340, 118, 940, 150));
    expect(stack.dataset["over"]).toBe("");
    expect(stack.dataset["low"]).toBe("");
  });

  it("resta in alto se non copre niente", () => {
    expect(beside(rect(320, 300, 960, 500), rect(340, 340, 940, 370)).dataset["low"]).toBeUndefined();
  });

  it("con la finestra a tutta altezza lascia libero il campo", () => {
    expect(beside(rect(320, 0, 960, 800), rect(340, 710, 940, 740)).dataset["low"]).toBeUndefined();
    expect(beside(rect(320, 0, 960, 800), rect(340, 40, 940, 70)).dataset["low"]).toBe("");
  });

  it("senza un campo col fuoco non cambia posto", () => {
    notify("Salvato");
    showBesideField();
    expect(document.getElementById("toasts")!.dataset["over"]).toBeUndefined();
  });
});

describe("il fuoco quando un avviso si chiude", () => {
  afterEach(() => {
    openHistory(false);
    clearHistory();
    document.body.innerHTML = "";
  });

  const field = (): HTMLInputElement => {
    document.body.innerHTML = "<input>";
    const input = document.querySelector("input")!;
    input.focus();
    return input;
  };

  it("torna dov'era, con la crocetta e col gesto", () => {
    const input = field();
    for (const button of [".toast-close", ".toast-action"]) {
      const run = vi.fn(() => expect(document.activeElement).toBe(input));
      notify("Nota cestinata", "fatto", { label: "Annulla", run });
      const target = document.querySelector<HTMLElement>(button)!;
      target.focus();
      expect(document.activeElement).toBe(target);
      target.click();
      expect(document.activeElement).toBe(input);
      expect(run).toHaveBeenCalledTimes(button === ".toast-action" ? 1 : 0);
    }
  });

  it("torna dov'era anche se il clic lo toglie prima al campo", () => {
    const input = field();
    notify("Salvato");
    const close = document.querySelector<HTMLElement>(".toast-close")!;
    close.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    input.blur();
    close.focus();
    close.click();
    expect(document.activeElement).toBe(input);
  });

  it("non si muove se l'avviso non lo teneva", () => {
    const input = field();
    notify("Salvato");
    const other = document.body.appendChild(document.createElement("button"));
    document.querySelector<HTMLElement>(".toast-close")!.focus();
    other.focus();
    document.querySelector<HTMLElement>(".toast-close")!.click();
    expect(document.activeElement).toBe(other);
    expect(input.isConnected).toBe(true);
  });
});

describe("il gesto di un toast", () => {
  afterEach(() => {
    clearHistory();
    document.body.innerHTML = "";
  });

  it("rifiutato dal backend, notifica il messaggio dell'errore", async () => {
    const refused = { kind: "already_exists", message: "Il file esiste già" };
    notify("Nota eliminata", "info", { label: "Ricrea la nota", run: () => Promise.reject(refused) });
    document.querySelector<HTMLButtonElement>(".toast-action")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(recentNotices()[0]).toMatchObject({ text: "Il file esiste già", tone: "guasto" });
  });

  it("un errore della webview dà il suo messaggio, senza il prefisso `Error:`", async () => {
    notify("Nota eliminata", "info", { label: "Riprova", run: () => Promise.reject(new Error("rotto qui")) });
    document.querySelector<HTMLButtonElement>(".toast-action")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(recentNotices()[0]!.text).toBe("rotto qui");
  });
});

describe("la pila dei toast", () => {
  afterEach(() => {
    clearHistory();
    document.body.innerHTML = "";
  });
  const toasts = () => [...document.querySelectorAll<HTMLElement>("#toasts > .toast")];

  it("due avvisi restano tutti e due, il più recente in fondo", () => {
    notify("Prima", "info");
    notify("Seconda", "info");
    expect(toasts().map((toast) => toast.querySelector(".toast-text")?.textContent)).toEqual(["Prima", "Seconda"]);
  });

  it("più azioni accanto allo stesso messaggio, ognuna col suo gesto", () => {
    const ran: string[] = [];
    notify("Fatto", "info", [
      { label: "Annulla", hint: "Sposta la nota", run: () => void ran.push("annulla") },
      { label: "Apri", run: () => void ran.push("apri") },
    ]);
    const buttons = [...document.querySelectorAll<HTMLButtonElement>(".toast-action")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Annulla", "Apri"]);
    expect(buttons[0]!.getAttribute("aria-label")).toBe("Annulla: Sposta la nota");
    buttons[1]!.click();
    expect(ran).toEqual(["apri"]);
    expect(toasts()).toHaveLength(0);
  });

  it("chi ha detto uno stato ritira il suo avviso quando lo stato finisce; lo storico lo tiene", () => {
    const failed = notify("«Nota» non è stato salvato: il disco è pieno", "guasto");
    notify("Altro", "info");
    failed.withdraw();
    expect(toasts().map((toast) => toast.querySelector(".toast-text")?.textContent)).toEqual(["Altro"]);
    expect(recentNotices().map((notice) => notice.text)).toContain("«Nota» non è stato salvato: il disco è pieno");
    // Ritirarlo due volte non tocca gli altri.
    failed.withdraw();
    expect(toasts()).toHaveLength(1);
  });

  it("un avviso riscritto resta lo stesso toast, col testo nuovo, e lo storico non cresce", () => {
    const said = notify("«Prima» è in sola lettura", "guasto");
    const toast = toasts()[0];
    const told = recentNotices().length;
    said.rewrite("«Dopo» è in sola lettura");
    expect(toasts()).toEqual([toast]);
    expect(toast!.querySelector(".toast-text")?.textContent).toBe("«Dopo» è in sola lettura");
    expect(recentNotices()).toHaveLength(told);
    said.withdraw();
    said.rewrite("niente");
    expect(toasts()).toHaveLength(0);
  });

  it("due avvisi uguali fusi in un toast: ritirarne uno lascia il toast a chi lo tiene ancora", () => {
    const first = notify("La bozza non si scrive", "guasto");
    const second = notify("La bozza non si scrive", "guasto");
    expect(toasts()).toHaveLength(1);
    first.withdraw();
    expect(toasts()).toHaveLength(1);
    // Ritirare di nuovo lo stesso non conta due volte.
    first.withdraw();
    expect(toasts()).toHaveLength(1);
    second.withdraw();
    expect(toasts()).toHaveLength(0);
  });

  it("un avviso identico a quello in fondo ne rinnova il contatore invece di aprirne un altro", () => {
    notify("Salvataggio non riuscito", "guasto");
    notify("Salvataggio non riuscito", "guasto");
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]!.querySelector(".toast-text")?.textContent).toBe("Salvataggio non riuscito ×2");
  });

  it("sei avvisi con lo stesso posto sono un toast solo, riscritto sul posto, fuori dallo storico e dai non letti (UX-6202)", () => {
    const bell = document.createElement("button");
    bell.id = "notify-button";
    document.body.append(bell);
    notify("Prima", "info");
    const first = toasts()[0];
    let held: HTMLElement | undefined;
    for (const percent of [110, 125, 150, 175, 200, 175]) {
      notify(`Zoom: ${percent}%`, "info", undefined, { slot: "zoom" });
      held ??= toasts()[1];
    }
    expect(toasts()).toEqual([first, held]);
    expect(held!.querySelector(".toast-text")?.textContent).toBe("Zoom: 175%");
    expect(document.querySelector("#toasts > .toast-more")).toBeNull();
    expect(recentNotices().map((notice) => notice.text)).toEqual(["Prima"]);
    // Il numero sulla campanella conta «Prima» e basta.
    expect(bell.querySelector(".titlebar-badge")?.textContent).toBe("1");
  });

  it("un avviso già detto da chi lo chiama si vede e non si legge due volte", () => {
    notify("Prima", "info");
    const live = document.querySelector("#notify-live")!;
    const before = live.textContent;
    notify("Livello bloccato", "info", undefined, { slot: "draw-refusal", spoken: true });
    expect(toasts()[toasts().length - 1]!.querySelector(".toast-text")?.textContent).toBe("Livello bloccato");
    expect(live.textContent).toBe(before);
  });

  it("un posto non si fonde con un avviso uguale senza posto, e chiuso si riapre nuovo", () => {
    notify("Zoom: 110%", "info");
    notify("Zoom: 110%", "info", undefined, { slot: "zoom" });
    expect(toasts()).toHaveLength(2);
    toasts()[1]!.querySelector<HTMLButtonElement>(".toast-close")!.click();
    notify("Zoom: 125%", "info", undefined, { slot: "zoom" });
    expect(toasts().map((toast) => toast.querySelector(".toast-text")?.textContent)).toEqual(["Zoom: 110%", "Zoom: 125%"]);
  });

  it("oltre il limite esce il più vecchio e un «+N altri» lo conta", () => {
    for (let i = 0; i <= TOAST_STACK_LIMIT; i += 1) notify(`Avviso ${i}`, "guasto");
    expect(toasts()).toHaveLength(TOAST_STACK_LIMIT);
    expect(toasts()[0]!.textContent).toContain("Avviso 1");
    expect(document.querySelector("#toasts > .toast-more")?.textContent).toBe("+1 altri");
  });

  it("chiuso, esce come immagine in meno di un battito e gli altri scorrono al suo posto", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    // Il layout in happy-dom non c'è: ogni toast è alto 50 px nella sua pila.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const index = this.classList.contains("toast") && this.parentElement ? [...this.parentElement.children].indexOf(this) : 0;
      return { left: 0, top: index * 50, width: 300, height: 40, right: 300, bottom: index * 50 + 40, x: 0, y: index * 50, toJSON: () => ({}) } as DOMRect;
    });
    try {
      notify("Prima", "info");
      notify("Seconda", "info");
      toasts()[0]!.querySelector<HTMLButtonElement>(".toast-close")!.click();
      // Lo stato cambia subito: nella pila resta la seconda.
      expect(toasts().map((toast) => toast.querySelector(".toast-text")?.textContent)).toEqual(["Seconda"]);
      const ghost = document.querySelector<HTMLElement>("body > .toast[aria-hidden='true']");
      expect(ghost?.textContent).toContain("Prima");
      const exit = driver.plays.find((play) => play.el === ghost)!;
      expect(exit.timing.duration).toBeLessThanOrEqual(140);
      // La seconda parte da dove era, 50 px più in basso.
      // L'ultima sua corsa: la prima è la sua entrata.
      const slide = driver.plays.filter((play) => play.el === toasts()[0]).pop()!;
      expect(slide.keyframes[0]!.transform).toBe("translate(0px, 50px)");
    } finally {
      vi.restoreAllMocks();
      setMotionDriver(null);
    }
  });

  it("col fuoco o il puntatore nella pila nessun toast se ne va da sé; usciti, ripartono da capo", () => {
    vi.useFakeTimers();
    try {
      notify("Prima", "info");
      notify("Seconda", "info");
      // Il fuoco sul primo tiene ferma anche la seconda: chi percorre la pila
      // col Tab non se la vede cambiare sotto.
      toasts()[0]!.querySelector<HTMLButtonElement>(".toast-close")!.focus();
      vi.advanceTimersByTime(20_000);
      expect(toasts()).toHaveLength(2);
      (document.activeElement as HTMLElement).blur();
      vi.advanceTimersByTime(4_000);
      expect(toasts()).toHaveLength(2);
      // Il puntatore sopra la seconda tiene ferma anche la prima.
      toasts()[1]!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      vi.advanceTimersByTime(20_000);
      expect(toasts()).toHaveLength(2);
      toasts()[1]!.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
      // Usciti, ripartono tutti col loro tempo intero.
      vi.advanceTimersByTime(5_100);
      expect(toasts()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("chiuso l'ultimo toast la pila sparisce", () => {
    notify("Solo", "guasto");
    document.querySelector<HTMLButtonElement>(".toast-close")!.click();
    expect(document.getElementById("toasts")).toBeNull();
  });
});

describe("il rilevamento assente, nel centro", () => {
  afterEach(() => {
    setWatcherOff(false);
    openHistory(false);
    clearHistory();
    document.body.innerHTML = "";
  });

  it("dice che cosa non si vede e offre il gesto che lo rimette", async () => {
    document.body.innerHTML = `<button id="notify-button"></button><div id="notify-panel"><ul id="notify-list"></ul></div>`;
    let reopened = 0;
    setWatcherOff(true, async () => void reopened++);
    openHistory(true);
    const note = document.querySelector("#notify-list > li")!;
    expect(note.textContent).toContain("Riaprire il vault le rilegge");
    const button = note.querySelector<HTMLButtonElement>("button")!;
    expect(button.textContent).toBe("Riapri il vault");
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reopened).toBe(1);
    // Tornato il rilevamento, la riga e il suo gesto non ci sono più.
    setWatcherOff(false);
    expect(document.querySelector("#notify-list button")).toBeNull();
  });

  it("l'ora di un avviso è relativa, i secondi nel suggerimento", () => {
    document.body.innerHTML = `<button id="notify-button"></button><div id="notify-panel"><ul id="notify-list"></ul></div>`;
    notify("Fatto", "info");
    openHistory(true);
    expect(document.querySelector(".notify-ora")!.textContent).toBe("adesso");
  });
});

// UX-202: aperti gli avvisi col clic, Escape rimetteva il fuoco sul pulsante
// «Avvisi» invece che nel testo dove si scriveva; la palette aperta subito
// dopo lo ricordava come punto di ritorno e lo rendeva lì.
describe("il ritorno del fuoco dal centro avvisi", () => {
  afterEach(() => {
    openHistory(false);
    document.body.innerHTML = "";
  });

  const mount = (): { text: HTMLElement; button: HTMLButtonElement; panel: HTMLElement; done: () => void } => {
    document.body.innerHTML = `<div id="testo" tabindex="0" contenteditable="true"></div><button id="notify-button"></button><div id="notify-panel" tabindex="-1"><ul id="notify-list"></ul></div>`;
    const lifetime = openLifetime();
    mountNotifications(lifetime);
    return {
      text: document.getElementById("testo")!,
      button: document.getElementById("notify-button") as HTMLButtonElement,
      panel: document.getElementById("notify-panel")!,
      done: () => lifetime.close(),
    };
  };
  const escape = (panel: HTMLElement): void => {
    panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  };

  it("aperto col puntatore, Escape lo riporta dove si scriveva", () => {
    const { text, button, panel, done } = mount();
    text.focus();
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    // Il browser dà il fuoco al pulsante premuto prima del clic.
    button.focus();
    button.click();
    escape(panel);
    expect(document.activeElement).toBe(text);
    done();
  });

  it("aperto da tastiera, Escape torna al pulsante", () => {
    const { text, button, panel, done } = mount();
    text.focus();
    // Un clic rimasto a metà prima non conta: poi si è aperto con Invio.
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    button.focus();
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    button.click();
    escape(panel);
    expect(document.activeElement).toBe(button);
    done();
  });
});
