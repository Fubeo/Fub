// @vitest-environment happy-dom
//
// **Che cosa resta dopo la chiusura della shell**: niente che ascolti la
// finestra o il documento, e nessun osservatore collegato.
//
// Un ascolto dimenticato qui non si vede in nessuna prova e costa a tutte:
// tiene vivo l'intero grafo dei moduli della shell chiusa, circa 30 MB per
// ogni montaggio di un file che la rimonta a ogni caso (60 con un disegno).
// Si contano gli ascolti e non i megabyte, che dipendono dalla macchina.
//
// Il vault ha solo disegni e cartelle: nessun editor di testo si monta, e il
// conto riguarda la cornice.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "./host/contract";
import type { FakeHost } from "./host/fake";
import { clearPage } from "./test-page";
import { FIRST_IMPORT_MS, waiter } from "./test-wait";

vi.setConfig({ testTimeout: 20_000 });

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

vi.mock("./host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => now().onClose(first, onFailure),
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("./host/dialog", () => ({
  confirm: () => Promise.resolve(true),
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

const { createFakeHost } = await import("./host/fake");
const rawHtml = (await import("../index.html?raw")).default;

const DRAWING =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300">\n  <g id="l1" fub:layer="Livello 1"/>\n</svg>\n';
const VAULT = { "casa.svg": DRAWING, "Progetti/albero.svg": DRAWING };

/// Una voce a card con le finestrine: «Colore e luce» ha l'anteprima e le figure.
const THEME: SettingEntry = {
  spec: {
    key: "appearance.theme", label: "Tema", description: "", group: "Aspetto", scope: "machine",
    kind: { kind: "choice", default: "", options: ["", "light", "dark"].map((value) => ({ value, label: value || "Come il sistema" })) },
    program_writable: false,
  },
  value: "",
  source: "default",
};

/// Il registro di ciò che è appeso adesso, con la pila di chi l'ha appeso.
const hanging = new Map<object, string>();

function whoAsked(): string {
  return (new Error().stack ?? "")
    .split("\n")
    .map((line) => /\/src\/([^ )?]+\.ts)[^:]*:(\d+)/.exec(line))
    .filter((found) => found !== null && !/shell-teardown|ui\/lifetime/.test(found[1]!))
    .slice(0, 3)
    .map((found) => `${found![1]}:${found![2]}`)
    .join(" < ");
}

/// Conta gli ascolti di `target`: stessa chiave del DOM (tipo, fase, funzione).
function countListeners(name: string, target: EventTarget): void {
  const known = new Map<string, Map<unknown, object>>();
  const phase = (options: unknown): boolean =>
    typeof options === "object" && options !== null ? (options as AddEventListenerOptions).capture === true : options === true;
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  target.addEventListener = (type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean) => {
    const key = `${type}|${phase(options)}`;
    const same = known.get(key) ?? new Map<unknown, object>();
    known.set(key, same);
    if (listener && !same.has(listener)) {
      const id = {};
      same.set(listener, id);
      hanging.set(id, `${name} ${type}: ${whoAsked()}`);
    }
    add(type, listener, options);
  };
  target.removeEventListener = (type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean) => {
    const same = known.get(`${type}|${phase(options)}`);
    const id = same?.get(listener);
    if (id) hanging.delete(id);
    same?.delete(listener);
    remove(type, listener, options);
  };
}

countListeners("window", window);
countListeners("document", document);
const observe = MutationObserver.prototype.observe;
const disconnect = MutationObserver.prototype.disconnect;
MutationObserver.prototype.observe = function (target, options) {
  if (!hanging.has(this)) hanging.set(this, `MutationObserver: ${whoAsked()}`);
  observe.call(this, target, options);
};
MutationObserver.prototype.disconnect = function () {
  hanging.delete(this);
  disconnect.call(this);
};

/// Quanti ascolti ha adesso ogni posto che ne ha appesi.
function byPlace(): Map<string, number> {
  const places = new Map<string, number>();
  for (const who of hanging.values()) places.set(who, (places.get(who) ?? 0) + 1);
  return places;
}

let stop: (() => void) | null = null;

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

const waitFor = waiter(2000);

async function start(settings: SettingEntry[] = []): Promise<void> {
  vi.resetModules();
  box.host = createFakeHost({ file: VAULT, draw: true, settings });
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  stop = await (await import("./main")).startup;
  await settle();
}

function close(): void {
  stop?.();
  stop = null;
}

afterEach(() => {
  close();
  clearPage();
  localStorage.clear();
  hanging.clear();
});

describe("la shell chiusa non lascia ascolti", () => {
  it("con un disegno aperto e le impostazioni viste", async () => {
    await start();
    const { openDocument } = await import("./panels/document");
    await openDocument("casa.svg");
    await waitFor(
      "il disegno si carica",
      () => document.querySelector(".vector-surface") !== null && document.querySelector(".vector-pending") === null,
      FIRST_IMPORT_MS,
    );
    document.querySelector<HTMLElement>("#open-settings")!.click();
    await settle();
    // Il registro vede davvero gli ascolti: a shell aperta ce ne sono decine.
    expect(hanging.size).toBeGreaterThan(20);
    close();
    await settle();
    expect([...hanging.values()]).toEqual([]);
  });

  it("aprire e chiudere le impostazioni più volte non somma ascolti", async () => {
    await start([THEME]);
    const { previewIn } = await import("./shells/scrittoio/preferences/anteprima/pannello");
    const panel = document.querySelector<HTMLElement>("#settings-panel")!;
    const body = document.querySelector<HTMLElement>("#settings-body")!;
    const figures = (): number => [...hanging.values()].filter((who) => who.includes("anteprima/figure.ts")).length;
    // Per posto e non in totale: mentre si apre e si chiude, la shell fa anche
    // altro. Il grafo si scalda da solo nei momenti liberi, una volta, e per tre
    // fotogrammi ascolta tema e luce: su una macchina lenta cade in un giro
    // qualunque. Un posto nuovo quindi è lecito; uno che c'era già e cresce è
    // un ascolto che a ogni giro si somma.
    const seen = new Map<string, number>();
    const grown: string[] = [];
    expect(figures()).toBe(0);
    for (let round = 0; round < 4; round += 1) {
      document.querySelector<HTMLElement>("#open-settings")!.click();
      await waitFor("le impostazioni si aprono", () => !panel.hidden && body.childElementCount > 0, FIRST_IMPORT_MS);
      document.querySelector<HTMLElement>('#settings-tabs [data-settings-page="colore"]')!.click();
      await waitFor("la pagina ha le sue figure", () => previewIn(body) !== undefined && body.querySelector(".fg-win .pw") !== null);
      await settle();
      // Luce e contrasto del sistema, solo a impostazioni aperte.
      expect(figures()).toBe(2);
      const dispose = vi.spyOn(previewIn(body)!, "dispose");
      document.querySelector<HTMLElement>("#settings-close")!.click();
      await waitFor("le impostazioni si chiudono", () => panel.hidden);
      await settle();
      expect(dispose).toHaveBeenCalled();
      expect(figures()).toBe(0);
      for (const [place, count] of byPlace()) {
        const before = seen.get(place);
        if (before === undefined) seen.set(place, count);
        else if (count > before) grown.push(`giro ${round + 1}, da ${before} a ${count}: ${place}`);
      }
    }
    expect(grown).toEqual([]);
  });

  it("con l'elenco dei file ancora in arrivo", async () => {
    await start();
    const { emit } = await import("./state/store");
    emit("documents");
    close();
    await settle();
    await settle();
    expect([...hanging.values()]).toEqual([]);
  });
});
