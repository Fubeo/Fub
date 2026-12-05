// @vitest-environment happy-dom
// Quattro segnalazioni dei collaudi sulla lavagna: il testo di una scheda una
// volta sola (UX-715), il nome di un gruppo dove si legge (UX-716), il file
// aggiunto in un posto libero (UX-717), «Apri» per una scheda di file (UX-718).
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SurfaceMenuEntry, SurfaceMenuItem } from "../core/editor-menu";
import { t } from "../../i18n/strings";
import { canvasCoreReady } from "./wasm/core";
import { mounted, press, readCanvas, type } from "./engine-test-support";

beforeAll(async () => {
  await canvasCoreReady();
});

afterEach(() => {
  document.body.replaceChildren();
});

const card = (host: HTMLElement, id: string) => host.querySelector<HTMLElement>(`.canvas-node[data-node="${id}"]`)!;
const title = (host: HTMLElement, id: string) => card(host, id).querySelector(".canvas-node-title")!.textContent;
const board = (nodes: readonly object[]) => JSON.stringify({ nodes, edges: [] });

function item(entries: readonly SurfaceMenuEntry[] | undefined, id: string): SurfaceMenuItem | undefined {
  return entries?.find((entry): entry is SurfaceMenuItem => typeof entry !== "string" && "id" in entry && entry.id === id);
}

describe("il testo di una scheda si legge una volta (UX-715)", () => {
  it("la testata di una scheda di testo non ripete la prima riga; da lontano e per il lettore il nome resta", () => {
    const { engine, host } = mounted(board([
      { id: "t", type: "text", x: 0, y: 0, width: 240, height: 140, text: "Il pulsante Paga non dice quanto pago" },
      { id: "lunga", type: "text", x: 300, y: 0, width: 240, height: 140, text: "# Idee\n\nuna riga sotto" },
      { id: "vuota", type: "text", x: 600, y: 0, width: 240, height: 140, text: "" },
      { id: "f", type: "file", x: 0, y: 200, width: 240, height: 140, file: "Notes/a.md" },
    ]));
    expect(title(host, "t")).toBe("");
    expect(title(host, "lunga")).toBe("");
    // Un testo vuoto dice ancora che cos'è; una scheda di file il suo file.
    expect(title(host, "vuota")).toBe(t("canvas_menu.header", { kind: t("canvas_menu.kind.text") }));
    expect(title(host, "f")).toBe("Notes/a.md");
    expect(card(host, "t").querySelector(".canvas-node-far")!.textContent).toContain("Il pulsante Paga");
    expect(card(host, "t").querySelector(".canvas-connect")!.getAttribute("aria-label")).toContain("Il pulsante Paga");
    engine.destroy();
  });

  it("«Estrai in una nota…» resta nel menu della scheda di testo", () => {
    const notes = { freeName: async (_folder: string, name: string) => name, create: async () => "Notes/x.md", read: async () => "" };
    const { engine, host } = mounted(board([
      { id: "t", type: "text", x: 0, y: 0, width: 240, height: 140, text: "Una riga" },
    ]), { notes });
    card(host, "t").focus();
    const menu = engine.contextMenu(null)!.context;
    expect(item(menu, "canvas.extract_note")?.enabled).toBe(true);
    engine.destroy();
  });
});

describe("il nome di un gruppo (UX-716)", () => {
  const group = () => board([
    { id: "g", type: "group", x: 0, y: 0, width: 600, height: 400 },
    { id: "a", type: "text", x: 40, y: 40, width: 240, height: 140, text: "dentro" },
  ]);

  it("il doppio clic sull'etichetta apre il nome, che dice che cosa ci va, e Invio lo registra", () => {
    const { engine, host } = mounted(group());
    const label = card(host, "g").querySelector<HTMLElement>(".canvas-group-label")!;
    expect(label.textContent).toBe(t("canvas.ungrouped"));
    label.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = card(host, "g").querySelector<HTMLInputElement>(".canvas-field-editor")!;
    expect(input).not.toBeNull();
    expect(input.placeholder).toBe(t("canvas.group_name"));
    expect(document.activeElement).toBe(input);
    type(input, "Indirizzo");
    press(input, "Enter");
    expect(readCanvas(engine.getDoc()).nodes.find((node) => node.id === "g")!.label).toBe("Indirizzo");
    expect(card(host, "g").querySelector(".canvas-group-label")!.textContent).toBe("Indirizzo");
    engine.destroy();
  });

  it("F2 sul gruppo scelto apre il nome, come Invio; il menu del gruppo dice «Rinomina il gruppo»", () => {
    const { engine, host } = mounted(group());
    const article = card(host, "g");
    article.focus();
    const menu = engine.contextMenu(null)!.context;
    const rename = item(menu, "canvas.edit");
    expect(rename?.label).toBe(t("canvas_menu.rename_group"));
    expect(rename?.chord).toBeTruthy();
    press(article, "F2");
    const input = article.querySelector<HTMLInputElement>(".canvas-field-editor");
    expect(input).not.toBeNull();
    press(input!, "Escape");
    expect(article.querySelector(".canvas-field-editor")).toBeNull();
    article.focus();
    press(article, "Enter");
    expect(article.querySelector(".canvas-field-editor")).not.toBeNull();
    engine.destroy();
  });

  it("dopo «Raggruppa» F2 rinomina il gruppo appena nato", () => {
    const { engine, host } = mounted(board([
      { id: "a", type: "text", x: 0, y: 0, width: 240, height: 140, text: "uno" },
      { id: "b", type: "text", x: 300, y: 0, width: 240, height: 140, text: "due" },
    ]));
    const viewport = host.querySelector<HTMLElement>(".canvas-viewport")!;
    press(viewport, "a", { ctrlKey: true });
    press(viewport, "g", { ctrlKey: true });
    const made = readCanvas(engine.getDoc()).nodes.find((node) => node.type === "group")!;
    expect(made).toBeDefined();
    press(viewport, "F2");
    const input = card(host, made.id).querySelector<HTMLInputElement>(".canvas-field-editor")!;
    expect(input).not.toBeNull();
    type(input, "Indirizzo");
    press(input, "Enter");
    expect(readCanvas(engine.getDoc()).nodes.find((node) => node.id === made.id)!.label).toBe("Indirizzo");
    engine.destroy();
  });

  it("F2 su una scheda di file non apre niente e dice perché", () => {
    const { engine, host } = mounted(board([
      { id: "f", type: "file", x: 0, y: 0, width: 240, height: 140, file: "Notes/a.md" },
    ]));
    card(host, "f").focus();
    press(card(host, "f"), "F2");
    expect(host.querySelector(".canvas-field-editor, .canvas-text-editor")).toBeNull();
    engine.destroy();
  });
});

describe("«Aggiungi file» in un posto libero (UX-717)", () => {
  // La lavagna del collaudo: 13 schede in tre colonne fitte, il centro della
  // vista coperto. La scheda nuova non deve coprirne nessuna.
  it("su una lavagna piena al centro la scheda nuova nasce al posto libero più vicino", async () => {
    const nodes: object[] = [];
    for (let i = 0; i < 13; i++) {
      const column = i % 3;
      const row = Math.floor(i / 3);
      nodes.push({ id: `n${i}`, type: "text", x: column * 400 - 120, y: row * 190 - 200, width: 320, height: 160, text: `scheda ${i}` });
    }
    const pick = vi.fn(async () => "Pagina iniziale/Checkout.md");
    const { engine, host } = mounted(board(nodes), { onPickFile: pick });
    host.querySelector<HTMLButtonElement>('[data-canvas-action="add-file"]')!.click();
    await vi.waitFor(() => expect(readCanvas(engine.getDoc()).nodes.some((node) => node.type === "file")).toBe(true));
    const all = readCanvas(engine.getDoc()).nodes;
    const added = all.find((node) => node.type === "file")!;
    for (const other of all) {
      if (other.id === added.id) continue;
      const covers = added.x < other.x + other.width && other.x < added.x + added.width
        && added.y < other.y + other.height && other.y < added.y + added.height;
      expect(covers, `la scheda nuova copre ${other.id}`).toBe(false);
    }
    engine.destroy();
  });
});

describe("«Apri» per una scheda di file (UX-718)", () => {
  const files = () => board([
    { id: "nota", type: "file", x: 0, y: 0, width: 240, height: 140, file: "Pagina iniziale/Checkout.md" },
    { id: "foto", type: "file", x: 300, y: 0, width: 240, height: 140, file: "allegati/foto.png" },
    { id: "estratto", type: "file", x: 600, y: 0, width: 240, height: 140, file: "Notes/a.md", subpath: "#Sezione", "fub:parts": { kind: "sections", sections: ["Sezione"] } },
    { id: "testo", type: "text", x: 0, y: 200, width: 240, height: 140, text: "testo" },
  ]);

  it("la testata di una nota ha «Apri», prima di →; il clic apre il file nel riquadro, Ctrl+clic a lato", () => {
    const beside: string[] = [];
    const { engine, host, opened } = mounted(files(), { onOpenPathBeside: (path) => { beside.push(path); } });
    const open = card(host, "nota").querySelector<HTMLButtonElement>(".canvas-node-handle > .canvas-node-open")!;
    expect(open).not.toBeNull();
    expect(open.textContent).toBe(t("canvas.card.open"));
    expect(open.getAttribute("aria-label")).toContain("Checkout");
    expect(open.nextElementSibling?.classList.contains("canvas-connect")).toBe(true);
    open.click();
    expect(opened).toEqual([{ path: "/Pagina iniziale/Checkout.md" }]);
    open.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    expect(beside).toEqual(["/Pagina iniziale/Checkout.md"]);
    expect(opened).toHaveLength(1);
    // Il doppio clic su «Apri» non fa scrivere nella scheda.
    open.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(card(host, "nota").hasAttribute("data-card-active")).toBe(false);
    engine.destroy();
  });

  it("niente «Apri» su un'immagine, un estratto (ha ↗) o un testo", () => {
    const { engine, host } = mounted(files());
    for (const id of ["foto", "estratto", "testo"]) {
      expect(card(host, id).querySelector(".canvas-node-open"), id).toBeNull();
    }
    engine.destroy();
  });

  it("Ctrl+Invio sulla scheda scelta apre il file, come «Apri il file» del menu", () => {
    const { engine, host, opened } = mounted(files());
    const article = card(host, "nota");
    article.focus();
    press(article, "Enter", { ctrlKey: true });
    expect(opened).toEqual([{ path: "/Pagina iniziale/Checkout.md" }]);
    expect(item(engine.contextMenu(null)!.context, "canvas.open")?.chord).toBeTruthy();
    engine.destroy();
  });
});
