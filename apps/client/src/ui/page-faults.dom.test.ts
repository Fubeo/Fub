// @vitest-environment happy-dom
// I guasti della pagina che nessuno raccoglie arrivano al log della macchina:
// i rifiuti con un avviso come prima, le eccezioni senza; lo stesso guasto
// ripetuto e una raffica non diventano una chiamata ciascuno, e una consegna
// che fallisce non diventa un guasto nuovo.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClientFault } from "../host/ipc";
import { openLifetime } from "./lifetime";
import { listenForPageFaults, PAGE_FAULT_REPEAT_MS, PAGE_FAULTS_PER_MINUTE } from "./page-faults";

function rejection(reason: unknown): Event {
  const event = new Event("unhandledrejection");
  Object.assign(event, { reason });
  return event;
}

function exception(message: string, error: unknown = new Error(message)): ErrorEvent {
  return new ErrorEvent("error", { message, error, filename: "tauri://localhost/assets/index.js", lineno: 10, colno: 4 });
}

function mount(now = () => 0) {
  const life = openLifetime();
  const sent: ClientFault[] = [];
  const told: string[] = [];
  const send = vi.fn((fault: ClientFault) => {
    sent.push(fault);
    return Promise.resolve("written");
  });
  listenForPageFaults(life, { send, tell: (reason) => told.push(reason), now });
  return { life, sent, told, send };
}

describe("i guasti della pagina", () => {
  const lives: { close(): void }[] = [];
  afterEach(() => lives.splice(0).forEach((life) => life.close()));

  it("un rifiuto non raccolto si dice e va al log con la sua pila", () => {
    const page = mount();
    lives.push(page.life);
    const error = new Error("il pannello non si apre");
    window.dispatchEvent(rejection(error));
    expect(page.told).toEqual(["il pannello non si apre"]);
    expect(page.sent).toEqual([{ kind: "rejection", message: "il pannello non si apre", source: null, stack: error.stack ?? null }]);
  });

  it("un rifiuto del backend porta la sua frase, senza pila", () => {
    const page = mount();
    lives.push(page.life);
    window.dispatchEvent(rejection({ kind: "not_found", message: "La nota non c'è" }));
    expect(page.sent).toEqual([{ kind: "rejection", message: "La nota non c'è", source: null, stack: null }]);
  });

  it("un'eccezione va al log con dove è nata, senza avviso", () => {
    const page = mount();
    lives.push(page.life);
    window.dispatchEvent(exception("x is undefined"));
    expect(page.told).toEqual([]);
    expect(page.sent).toHaveLength(1);
    expect(page.sent[0]).toMatchObject({ kind: "error", message: "x is undefined", source: "tauri://localhost/assets/index.js:10:4" });
    expect(page.sent[0]!.stack).toContain("x is undefined");
  });

  it("il ResizeObserver che non consegna tutto in un fotogramma non è un guasto", () => {
    const page = mount();
    lives.push(page.life);
    window.dispatchEvent(exception("ResizeObserver loop completed with undelivered notifications."));
    expect(page.sent).toEqual([]);
  });

  it("lo stesso guasto subito dopo non si rimanda, dopo un po' sì", () => {
    let at = 0;
    const page = mount(() => at);
    lives.push(page.life);
    window.dispatchEvent(exception("ancora"));
    at = PAGE_FAULT_REPEAT_MS - 1;
    window.dispatchEvent(exception("ancora"));
    expect(page.sent).toHaveLength(1);
    at = PAGE_FAULT_REPEAT_MS;
    window.dispatchEvent(exception("ancora"));
    expect(page.sent).toHaveLength(2);
  });

  it("una raffica si ferma al tetto del minuto e riparte nel minuto dopo", () => {
    let at = 0;
    const page = mount(() => at);
    lives.push(page.life);
    for (let n = 0; n < PAGE_FAULTS_PER_MINUTE + 10; n++) window.dispatchEvent(exception(`guasto ${n}`));
    expect(page.sent).toHaveLength(PAGE_FAULTS_PER_MINUTE);
    at = 60_000;
    window.dispatchEvent(exception("dopo un minuto"));
    expect(page.sent[page.sent.length - 1]?.message).toBe("dopo un minuto");
  });

  it("una consegna che fallisce non diventa un altro guasto", async () => {
    const life = openLifetime();
    lives.push(life);
    const send = vi.fn(() => Promise.reject(new Error("ipc giù")));
    const told: string[] = [];
    listenForPageFaults(life, { send, tell: (reason) => told.push(reason), now: () => 0 });
    const unhandled = vi.fn();
    window.addEventListener("unhandledrejection", unhandled);
    window.dispatchEvent(exception("uno"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    window.removeEventListener("unhandledrejection", unhandled);
    expect(send).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("chiusa la vita, non ascolta più", () => {
    const page = mount();
    page.life.close();
    window.dispatchEvent(rejection(new Error("dopo")));
    window.dispatchEvent(exception("dopo"));
    expect(page.sent).toEqual([]);
    expect(page.told).toEqual([]);
  });
});
