// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { KEPT_HISTORY, pressFieldHistory } from "../../ui/field-history-test-support";
import { OF_INK, officeColors, officeList, officePop, officePopNow, officePopOff } from "./index";
import { officeZoom } from "./zoom-box";

function anchor(): HTMLButtonElement {
  const b = document.createElement("button");
  b.textContent = "apri";
  document.body.append(b);
  return b;
}

const key = (el: Element, k: string): void => {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
};

describe("kit/office-bar: riquadri del vassoio", () => {
  afterEach(() => {
    officePopOff();
    document.body.innerHTML = "";
  });

  it("uno alla volta: lo stesso comando lo richiude, un altro lo sostituisce", () => {
    const a = anchor();
    const b = anchor();
    const done = vi.fn();
    const p = officePop(a, (el) => el.append("uno"), { done });
    expect(p?.classList.contains("of-pop")).toBe(true);
    expect(a.getAttribute("aria-expanded")).toBe("true");
    expect(officePop(a, () => {})).toBeNull();
    expect(officePopNow()).toBeNull();
    expect(done).toHaveBeenCalledTimes(1);
    expect(a.getAttribute("aria-expanded")).toBe("false");
    const q = officePop(b, (el) => el.append("due"));
    expect(officePopNow()).toBe(q);
    // Un riquadro aperto lascia il posto a quello di un altro comando.
    const doneB = vi.fn();
    officePopOff();
    const r = officePop(b, (el) => el.append("tre"), { done: doneB })!;
    const s = officePop(a, (el) => el.append("quattro"))!;
    expect(officePopNow()).toBe(s);
    expect(r.isConnected).toBe(false);
    expect(doneB).toHaveBeenCalledTimes(1);
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelectorAll(".of-pop")).toHaveLength(1);
  });

  it("done dice se il fuoco era ancora nel riquadro o è andato altrove", () => {
    const a = anchor();
    const done = vi.fn();
    officePop(a, (el) => el.append(document.createElement("input")), { done });
    expect((document.activeElement as HTMLElement).tagName).toBe("INPUT");
    officePopOff();
    expect(done).toHaveBeenLastCalledWith(true);
    // Il fuoco portato fuori (qui sul comando) prima della chiusura: il
    // riquadro non lo aveva più.
    officePop(a, (el) => el.append(document.createElement("input")), { done });
    a.focus();
    officePopOff();
    expect(done).toHaveBeenLastCalledWith(false);
  });

  it("Esc chiude anche col fuoco sul comando, e col fuoco lasciato fuori", () => {
    const a = anchor();
    officePop(a, (el) => el.append(document.createElement("input")));
    a.focus();
    key(a, "Escape");
    expect(officePopNow()).toBeNull();
    const b = anchor();
    officePop(b, (el) => el.append("senza fuoco"), { focus: false });
    key(document.body, "Escape");
    expect(officePopNow()).toBeNull();
  });

  it("Esc in una finestra aperta sopra un riquadro senza fuoco chiude solo la finestra", () => {
    const b = anchor();
    officePop(b, (el) => el.append("senza fuoco"), { focus: false });
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const campo = document.createElement("input");
    dialog.append(campo);
    document.body.append(dialog);
    key(campo, "Escape");
    expect(officePopNow()).not.toBeNull();
  });

  it("la finestra che cambia misura non chiude il riquadro mentre si scrive nel suo testo lungo", () => {
    const a = anchor();
    officePop(a, (el) => el.append(document.createElement("textarea")));
    officePopNow()!.querySelector("textarea")!.focus();
    window.dispatchEvent(new Event("resize"));
    expect(officePopNow()).not.toBeNull();
  });

  it("Maiusc+Tab col fuoco sul fondo del riquadro lo chiude e torna al comando", () => {
    const a = anchor();
    officePop(a, (el) => el.append(document.createElement("input")));
    const pop = officePopNow()!;
    pop.focus();
    pop.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    expect(officePopNow()).toBeNull();
  });

  it("Esc chiude, riporta il fuoco al comando e chiama back; il clic fuori chiude", () => {
    const a = anchor();
    const back = vi.fn();
    const p = officePop(a, (el) => el.append(document.createElement("input")), { back })!;
    expect(document.activeElement?.tagName).toBe("INPUT");
    key(p.querySelector("input")!, "Escape");
    expect(officePopNow()).toBeNull();
    expect(document.activeElement).toBe(a);
    expect(back).toHaveBeenCalled();
    officePop(a, () => {});
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(officePopNow()).toBeNull();
  });

  it("un campo dentro il riquadro annulla e ripete la sua scrittura", () => {
    const p = officePop(anchor(), (el) => el.append(document.createElement("input")))!;
    expect(pressFieldHistory(p.querySelector("input")!)).toEqual(KEPT_HISTORY);
  });

  it("Esc che chiude una composizione non chiude il riquadro", () => {
    const a = anchor();
    const p = officePop(a, (el) => el.append(document.createElement("input")))!;
    p.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }));
    expect(officePopNow()).toBe(p);
  });

  it("officeList: voci, scelta segnata, frecce che girano, la voce scelta esegue e rende il fuoco (Invio è il clic nativo del pulsante)", () => {
    const a = anchor();
    const run = vi.fn();
    const p = officeList(a, [{ h: "Titoli" }, { t: "Normale", check: true }, "-", { t: "Titolo 1", d: "16 pt", hint: "Ctrl 1", run }])!;
    // Il riquadro resta una finestra: la `listbox` sola, in fondo all'app,
    // starebbe fuori da ogni regione della pagina.
    expect(p.getAttribute("role")).toBe("dialog");
    expect(p.querySelectorAll('[role="listbox"] [role="option"]')).toHaveLength(2);
    expect(p.querySelector(".of-lh")?.textContent).toBe("Titoli");
    expect(p.querySelector("hr")).not.toBeNull();
    const opts = [...p.querySelectorAll<HTMLElement>(".of-opt")];
    expect(opts.map((o) => o.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(document.activeElement).toBe(opts[0]);
    key(opts[0], "ArrowDown");
    expect(document.activeElement).toBe(opts[1]);
    key(opts[1], "ArrowDown");
    expect(document.activeElement).toBe(opts[0]);
    expect(opts[1].querySelector("small")?.textContent).toBe("16 pt");
    expect(opts[1].querySelector("kbd")?.textContent).toBe("Ctrl 1");
    opts[1].click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(officePopNow()).toBeNull();
    expect(document.activeElement).toBe(a);
  });

  it("officeZoom: il riquadro chiuso lascia la sua vita, e chiudere il pannello chiude il riquadro", () => {
    const a = anchor();
    const panel = openLifetime();
    const onZoom = vi.fn();
    const opts = { min: 10, max: 400, ticks: [100], get: () => ({ z: 100, mode: "" }), onZoom, onMode: () => {}, lifetime: panel };
    const first = officeZoom(a, opts)!;
    const range = first.element.querySelector<HTMLInputElement>('input[type="range"]')!;
    officePopOff();
    range.value = "150";
    range.dispatchEvent(new Event("input"));
    expect(onZoom).not.toHaveBeenCalled();
    officeZoom(a, opts);
    expect(officePopNow()).not.toBeNull();
    panel.close();
    expect(officePopNow()).toBeNull();
  });

  it("officeZoom: aprire e chiudere non lascia niente al pannello, e con un pannello chiuso non apre", () => {
    const a = anchor();
    const panel = openLifetime();
    const add = vi.spyOn(panel, "add");
    const opts = { min: 10, max: 400, ticks: [100], get: () => ({ z: 100, mode: "" }), onZoom: () => {}, onMode: () => {}, lifetime: panel };
    for (let i = 0; i < 5; i++) {
      officeZoom(a, opts);
      officePopOff();
    }
    // Un solo legame col pannello, per tutte le aperture.
    expect(add.mock.calls.length).toBeLessThanOrEqual(1);
    panel.close();
    expect(officeZoom(a, opts)).toBeNull();
    expect(document.querySelector(".of-pop")).toBeNull();
  });

  it("il fuoco che esce verso la pagina chiude; senza destinazione resta aperto", () => {
    const a = anchor();
    const outside = anchor();
    const p = officePop(a, (el) => el.append(document.createElement("button")))!;
    const inner = p.querySelector("button")!;
    inner.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    expect(officePopNow()).toBe(p);
    inner.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: outside }));
    expect(officePopNow()).toBeNull();
  });

  it("officeList: Freccia su dal contenitore va all'ultima opzione", () => {
    const a = anchor();
    const p = officeList(a, [{ t: "uno" }, { t: "due" }, { t: "tre" }], { })!;
    const opts = [...p.querySelectorAll<HTMLElement>(".of-opt")];
    p.focus();
    key(p, "ArrowUp");
    expect(document.activeElement).toBe(opts[2]);
  });

  it("officeList: una sola opzione nel giro del Tab, la scelta, e segue il fuoco", () => {
    const a = anchor();
    const p = officeList(a, [{ t: "uno" }, { t: "due", check: true }, { t: "tre" }], {})!;
    const opts = [...p.querySelectorAll<HTMLElement>(".of-opt")];
    expect(opts.map((o) => o.tabIndex)).toEqual([-1, 0, -1]);
    opts[1].focus();
    key(opts[1], "ArrowDown");
    expect(document.activeElement).toBe(opts[2]);
    expect(opts.map((o) => o.tabIndex)).toEqual([-1, -1, 0]);
  });

  it("l'uscita toglie subito il riquadro vero: niente tasti durante la dissolvenza", () => {
    const a = anchor();
    const p = officePop(a, (el) => el.append(document.createElement("button")))!;
    officePopOff();
    expect(p.isConnected).toBe(false);
  });

  it("officeColors: senza colore in testa, campioni con nome, frecce per riga", () => {
    const a = anchor();
    const pick = vi.fn();
    const p = officeColors(a, { label: "Colore del testo", colors: OF_INK, none: "Automatico", cur: OF_INK[2][1], pick })!;
    const sw = [...p.querySelectorAll<HTMLElement>(".of-sw[data-col]")];
    expect(p.querySelector(".of-cnone")?.getAttribute("aria-pressed")).toBe("false");
    expect(sw).toHaveLength(OF_INK.length);
    expect(sw[0].getAttribute("aria-label")).toBe(OF_INK[0][0]);
    expect(document.activeElement).toBe(sw[2]);
    key(sw[2], "ArrowLeft");
    expect(document.activeElement).toBe(sw[1]);
    if (OF_INK.length > 9) {
      key(sw[1], "ArrowDown");
      expect(document.activeElement).toBe(sw[9]);
    }
    p.querySelector<HTMLElement>(".of-cnone")!.click();
    expect(pick).toHaveBeenCalledWith("");
  });

  it("i pulsanti della finestra non sono fuori; il fuoco che da lì va altrove chiude", () => {
    const bar = document.createElement("span");
    bar.className = "window-controls";
    const close = document.createElement("button");
    bar.append(close);
    document.body.append(bar);
    const elsewhere = anchor();
    const p = officePop(anchor(), (el) => el.append(document.createElement("input")))!;
    close.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    close.focus();
    expect(officePopNow()).toBe(p);
    elsewhere.focus();
    expect(officePopNow()).toBeNull();
  });
});
