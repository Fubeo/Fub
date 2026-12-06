// @vitest-environment happy-dom
// Le Statistiche della barra di stato, sul banco, contano la nota davanti.
//
// Il difetto visto in una sonda: dopo una nota lunga, una nota nuova diceva
// «412 parole». Non era un conteggio rimasto indietro nella shell: era
// l'albero fisso del finto, uguale per ogni nota. Qui la view è montata dalla
// shell vera (`ui/views.ts` e `ui/panel-host.ts`) dentro `#views-status` di
// `index.html`, e il finto risponde come il provider (`fub-features/src/stats.rs`):
// la nota nuova dice le sue parole, il cambio di scheda porta il conteggio
// dell'altra, e un disegno partito prima che arriva dopo non copre quello nuovo.
import { beforeAll, describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import type { ViewContext } from "../src/host/contract";

// La porta della shell è quella del banco (`vite.bench.config.ts` fa lo
// stesso con un alias). Pigra: il finto si carica prima della shell, e un
// `import` dentro la fabbrica girerebbe in tondo con chi lo importa.
const port = vi.hoisted(() => ({ ipc: null as unknown as typeof import("./fake-ipc") }));
vi.mock("../src/host/ipc", () => ({
  get api() {
    return port.ipc.api;
  },
  get window() {
    return port.ipc.window;
  },
  onKernelEvent: (...args: Parameters<typeof port.ipc.onKernelEvent>) => port.ipc.onKernelEvent(...args),
  onClose: (...args: Parameters<typeof port.ipc.onClose>) => port.ipc.onClose(...args),
  nativeMobileBridge: () => port.ipc.nativeMobileBridge(),
}));

type FakeIpc = typeof import("./fake-ipc");
let ipc: FakeIpc;
let emit: typeof import("../src/state/store").emit;
let refreshPanel: typeof import("../src/ui/panel-host").refreshPanel;

const LONG = "Lunga.md";
const FRESH = "Prova formula.md";
const longText = `# Lunga\n\n${Array.from({ length: 410 }, (_, i) => `parola${i}`).join(" ")}\n`;

const BODY = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)![1]!;

/// Lascia arrivare le risposte del finto e i ridisegni che ne seguono.
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

const front = (doc: string | null, mode: ViewContext["mode"] = "live_preview"): ViewContext => ({ pane: "main", doc, selections: null, mode });

/// La shell pubblica il contesto e ridisegna ciò che il kernel dice vecchio
/// (`publishContext` di `state/document-controller-modes.ts`).
async function publish(context: ViewContext): Promise<void> {
  emit("stale-views", await ipc.api.setActiveContext(context));
  await settle();
}

const band = () => document.getElementById("views-status")!.textContent ?? "";

beforeAll(async () => {
  document.body.innerHTML = BODY.replace(/<script[\s\S]*?<\/script>/gi, "");
  document.querySelector(".avvio")?.remove();
  for (const el of document.querySelectorAll("[inert]")) el.removeAttribute("inert");
  if (!document.getElementById("views-status")) {
    const footer = document.createElement("footer");
    footer.className = "pane-status";
    const host = document.createElement("span");
    host.id = "views-status";
    host.className = "status-words";
    footer.append(host);
    document.getElementById("panes")?.append(footer);
  }
  ipc = await import("./fake-ipc");
  port.ipc = ipc;
  ({ emit } = await import("../src/state/store"));
  const host = await import("../src/ui/panel-host");
  refreshPanel = host.refreshPanel;
  host.mountPanelHost();
  await (await import("../src/ui/views")).mountDeclaredViews();
  window.bench.writeFromOutside(LONG, longText);
  window.bench.writeFromOutside(FRESH, "");
  await settle();
}, 120_000);

describe("le Statistiche del finto, nella barra di stato", () => {
  it("dopo una nota da 412 parole, la nota nuova dice le sue", async () => {
    await publish(front(LONG));
    expect(band()).toContain("Parole: 412");
    await publish(front(FRESH));
    expect(band()).toContain("Parole: 0 · Caratteri: 0");
    expect(band()).not.toContain("412");
  });

  it("cambiando scheda il conteggio segue la nota davanti, e il testo scritto", async () => {
    await publish(front(LONG));
    expect(band()).toContain("Parole: 412");
    window.bench.writeFromOutside(FRESH, "# Prova formula\n\n$x^2$\n");
    await publish(front(FRESH));
    expect(band()).toContain("Parole: 4 ·");
    // Lo stesso contesto, pubblicato di nuovo dopo un salvataggio: il testo è
    // cambiato, e il conteggio con lui.
    window.bench.writeFromOutside(FRESH, "# Prova formula\n\n$x^2$ e $y$\n");
    await publish(front(FRESH));
    expect(band()).toContain("Parole: 6 ·");
    await publish(front(LONG, "reading"));
    expect(band()).toContain("Parole: 412");
    expect(band()).toContain("~3 min di lettura");
  });

  it("un disegno vecchio che arriva in ritardo non copre quello nuovo", async () => {
    await publish(front(LONG));
    const original = ipc.api.renderView;
    let release!: () => void;
    const late = new Promise<void>((resolve) => (release = resolve));
    // Il primo giro conta la nota lunga e si ferma prima di rispondere.
    ipc.api.renderView = async (view, ...rest) => {
      const tree = await original(view, ...rest);
      if (view === "stats") await late;
      return tree;
    };
    const old = refreshPanel("stats");
    await settle();
    ipc.api.renderView = original;
    await publish(front(FRESH));
    expect(band()).toContain("Parole: 6 ·");
    release();
    await old;
    await settle();
    expect(band()).toContain("Parole: 6 ·");
    expect(band()).not.toContain("412");
  });

  it("davanti a un PDF dice che non è testo, senza nota tace", async () => {
    await publish(front("Casa/contratto-affitto.pdf"));
    expect(band()).toContain("Questo file non è testo");
    await publish(front(null));
    expect(band()).not.toContain("Parole");
    expect(band()).not.toContain("non è testo");
  });
});
