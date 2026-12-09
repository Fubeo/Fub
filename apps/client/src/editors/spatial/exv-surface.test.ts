// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorChange } from "../core/text-operation";
import { mountExvSurface } from "./exv-surface";

const paper = vi.hoisted(() => ({ night: false }));
vi.mock("../pdf/paper", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../pdf/paper")>()),
  pdfPaperNight: () => paper.night,
}));

const HEAD = "---\n\nexcalidraw-plugin: parsed\n\n---\n";
const scene = (bg = "#ffffff") => ({
  type: "excalidraw",
  version: 2,
  elements: [
    { id: "r1", type: "rectangle", x: 10, y: 20, width: 100, height: 50 },
    { id: "abc12345", type: "text", x: 30, y: 30, width: 40, height: 20, text: "Ciao", fontFamily: 1 },
  ],
  appState: { viewBackgroundColor: bg },
  files: {},
});
const file = (bg?: string) =>
  `${HEAD}# Excalidraw Data\n\n## Text Elements\nCiao ^abc12345\n\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify(scene(bg), null, "\t")}\n\`\`\`\n%%\n`;
const COMPRESSED = `${HEAD}# Excalidraw Data\n\n%%\n## Drawing\n\`\`\`compressed-json\nN4Ig\n\`\`\`\n%%\n`;

function mount(options: Parameters<typeof mountExvSurface>[2] = {}) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = mountExvSurface({ paneId: "p1", documentId: "Disegni/Prova.excalidraw.md", formatId: "markdown", parent } as never, null, options);
  return { parent, surface, root: parent.querySelector<HTMLElement>(".exv")! };
}

afterEach(() => {
  paper.night = false;
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("exv-surface", () => {
  it("disegna la scena e non scrive nulla aprendola", () => {
    const onChange = vi.fn();
    const { surface, root } = mount({ onChange });
    surface.buffer!.setDoc(file("#fdf6e3"));
    expect(root.querySelectorAll(".exv-cam > *").length).toBeGreaterThan(0);
    expect(root.querySelector(".exv-cam")?.textContent).toContain("Ciao");
    expect(root.style.getPropertyValue("--exv-paper")).toBe("#fdf6e3");
    expect(root.hasAttribute("data-dead")).toBe(false);
    expect(root.querySelector<HTMLElement>(".svv-msg")!.hidden).toBe(true);
    surface.buffer!.commitPending!();
    surface.destroy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("con la carta scura il fondo è quello della notte e il disegno si inverte", () => {
    paper.night = true;
    const { surface, root } = mount();
    surface.buffer!.setDoc(file("#fdf6e3"));
    expect(root.dataset.paper).toBe("notte");
    expect(root.style.getPropertyValue("--exv-paper")).toBe("rgb(27 36 30)");
  });

  it("un file che non si legge mostra l'avviso e porta alla Sorgente", () => {
    const requestMode = vi.fn();
    const { surface, root } = mount({ requestMode });
    surface.buffer!.setDoc(COMPRESSED);
    expect(root.hasAttribute("data-dead")).toBe(true);
    const msg = root.querySelector<HTMLElement>(".svv-msg")!;
    expect(msg.hidden).toBe(false);
    expect(msg.textContent).toContain("compress");
    msg.querySelector<HTMLButtonElement>("button")!.click();
    expect(requestMode).toHaveBeenCalledWith("source");
    surface.buffer!.syncDoc(file());
    expect(root.hasAttribute("data-dead")).toBe(false);
    expect(msg.hidden).toBe(true);
  });

  it("syncDoc accetta l'aggiornamento con l'operazione", () => {
    const { surface, root } = mount();
    surface.buffer!.setDoc(COMPRESSED);
    const text = file();
    surface.buffer!.syncDoc({ text, operation: { from: 0, to: COMPRESSED.length, insert: text } } as never);
    expect(surface.buffer!.getDoc()).toBe(text);
    expect(root.hasAttribute("data-dead")).toBe(false);
  });

  it("la Sorgente scrive il file dopo la pausa, con l'operazione giusta", () => {
    vi.useFakeTimers();
    const changes: EditorChange[] = [];
    const { surface, root } = mount({ onChange: (c) => changes.push(c) });
    const before = file();
    surface.buffer!.setDoc(before);
    surface.setMode("source");
    const pre = root.querySelector<HTMLElement>(".exv-pre")!;
    expect(pre.textContent).toBe(before);
    expect(pre.contentEditable).toBe("plaintext-only");
    const after = before.replace("Ciao ^abc", "Salve ^abc");
    pre.textContent = after;
    pre.dispatchEvent(new Event("input"));
    expect(changes).toHaveLength(0);
    vi.advanceTimersByTime(500);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.text).toBe(after);
    expect(changes[0]!.origin).toBe("input");
    expect(surface.buffer!.getDoc()).toBe(after);
  });

  it("in sola lettura la Sorgente non si scrive", () => {
    const onChange = vi.fn();
    const { surface, root } = mount({ onChange });
    surface.buffer!.setDoc(file());
    surface.setMode("source");
    surface.setReadOnly?.(true);
    const pre = root.querySelector<HTMLElement>(".exv-pre")!;
    expect(pre.contentEditable).toBe("false");
    pre.textContent = "altro";
    pre.dispatchEvent(new Event("input"));
    surface.buffer!.commitPending!();
    expect(onChange).not.toHaveBeenCalled();
    expect(surface.buffer!.getDoc()).toBe(file());
  });

  it("senza gli strumenti offre Visualizzazione e Sorgente; il file accanto si apre e si chiude", () => {
    const { surface, root } = mount();
    expect(surface.modes?.map((m) => m.id)).toEqual(["read", "source"]);
    expect(() => surface.setMode("draw")).toThrow(RangeError);
    const split = root.querySelector<HTMLButtonElement>('[data-exv-b="split"]')!;
    split.click();
    expect(root.hasAttribute("data-split")).toBe(true);
    expect(split.getAttribute("aria-pressed")).toBe("true");
    root.dispatchEvent(new KeyboardEvent("keydown", { key: "u", ctrlKey: true, bubbles: true }));
    expect(root.hasAttribute("data-split")).toBe(false);
  });

  it("i pulsanti dello zoom cambiano il valore mostrato", () => {
    const { surface, root } = mount();
    surface.buffer!.setDoc(file());
    const label = root.querySelector<HTMLElement>(".pdv-zoom")!;
    root.querySelector<HTMLButtonElement>('[data-exv-b="zoom"]')!.click();
    expect(label.textContent).toBe("100%");
    root.querySelector<HTMLButtonElement>('[data-exv-b="in"]')!.click();
    expect(label.textContent).toBe("125%");
    root.querySelector<HTMLButtonElement>('[data-exv-b="out"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-exv-b="out"]')!.click();
    expect(label.textContent).toBe("75%");
  });
});
