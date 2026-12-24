// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyOperation, lineFeeds, operationFromText, type EditorChange } from "../core/text-operation";
import { exvWords, mountExvSurface } from "./exv-surface";
import { openWebLink } from "../../ui/web-viewer";

vi.mock("../../ui/web-viewer", () => ({ openWebLink: vi.fn() }));

// Il tratto (`excalidraw-stroke.ts`) senza l'host: chi guarda e ciò che si salva.
const strokes = vi.hoisted(() => ({ now: "hand" as "hand" | "clean", watchers: new Set<(s: "hand" | "clean") => void>(), saved: [] as string[] }));
vi.mock("./excalidraw-stroke", () => ({
  currentExcalidrawStroke: () => strokes.now,
  watchExcalidrawStroke: (apply: (s: "hand" | "clean") => void) => {
    strokes.watchers.add(apply);
    return () => strokes.watchers.delete(apply);
  },
  saveExcalidrawStroke: (s: "hand" | "clean") => {
    strokes.saved.push(s);
    strokes.now = s;
    for (const w of [...strokes.watchers]) w(s);
  },
}));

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
const linked = (links: Record<string, string>) => {
  const s = scene();
  s.elements = s.elements.map((e) => (links[e.id] ? { ...e, link: links[e.id] } : e));
  return `${HEAD}# Excalidraw Data\n\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify(s)}\n\`\`\`\n%%\n`;
};
const COMPRESSED = `${HEAD}# Excalidraw Data\n\n%%\n## Drawing\n\`\`\`compressed-json\nN4Ig\n\`\`\`\n%%\n`;

function mount(options: Parameters<typeof mountExvSurface>[2] = {}) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = mountExvSurface({ paneId: "p1", documentId: "Disegni/Prova.excalidraw.md", formatId: "markdown", parent } as never, null, options);
  return { parent, surface, root: parent.querySelector<HTMLElement>(".exv")! };
}

afterEach(() => {
  strokes.now = "hand";
  strokes.saved.length = 0;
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

  it("l'astuccio c'è solo in Modifica, come nel simulatore", () => {
    const { surface, root } = mount({ edit: true });
    surface.buffer!.setDoc(file());
    const dock = root.querySelector<HTMLElement>(".exv-dock")!;
    expect(dock.hidden).toBe(true);
    surface.setMode!("draw");
    expect(dock.hidden).toBe(false);
    surface.setMode!("source");
    expect(dock.hidden).toBe(true);
    surface.setMode!("read");
    expect(dock.hidden).toBe(true);
    surface.destroy();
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
    // Dalla Sorgente il file si legge com'è.
    expect(surface.status!.unreadable!()).toBe(true);
    surface.setMode!("source");
    expect(surface.status!.unreadable!()).toBe(false);
    surface.setMode!("read");
    msg.querySelector<HTMLButtonElement>("button")!.click();
    expect(requestMode).toHaveBeenCalledWith("source");
    surface.buffer!.syncDoc(file());
    expect(root.hasAttribute("data-dead")).toBe(false);
    expect(surface.status!.unreadable!()).toBe(false);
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

  it("la Sorgente in attesa si dice, e la sola lettura la scrive prima di fermarsi", () => {
    const onChange = vi.fn();
    const { surface, root } = mount({ onChange });
    surface.buffer!.setDoc(file());
    surface.setMode!("source");
    const held: boolean[] = [];
    surface.buffer!.watchPending!((on) => held.push(on));
    const pre = root.querySelector<HTMLElement>("pre")!;
    pre.textContent = `${file()}coda`;
    pre.dispatchEvent(new Event("input"));
    expect(held).toEqual([true]);
    surface.setReadOnly!(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((onChange.mock.calls[0]![0] as EditorChange).text).toBe(`${file()}coda`);
    expect(held).toEqual([true, false]);
  });

  describe("un cambiamento da fuori con la Sorgente aperta", () => {
    const outside = (): string => file().replace('"x": 10', '"x": 99');
    const open = (start = file(), options: Parameters<typeof mount>[0] = {}) => {
      vi.useFakeTimers();
      const changes: EditorChange[] = [];
      const held: boolean[] = [];
      const m = mount({ ...options, onChange: (c) => changes.push(c) });
      m.surface.buffer!.setDoc(start);
      m.surface.setMode("source");
      m.surface.buffer!.watchPending!((on) => held.push(on));
      const pre = m.root.querySelector<HTMLElement>(".exv-pre")!;
      pre.focus();
      expect(document.activeElement).toBe(pre);
      const type = (text: string): void => {
        pre.textContent = text;
        pre.dispatchEvent(new Event("input"));
      };
      const caret = (from: number, to = from): void => document.getSelection()!.setBaseAndExtent(pre.firstChild!, from, pre.firstChild!, to);
      return { ...m, buffer: m.surface.buffer!, changes, held, pre, type, caret };
    };
    const mine = (text: string): string => text.replace("Ciao ^abc", "Ciao bello ^abc");

    for (const via of ["syncDoc", "setDoc"] as const)
      it(`ciò che si batte passa sul testo nuovo (${via})`, () => {
        const { buffer, changes, held, pre, type } = open();
        type(mine(file()));
        buffer[via](outside());
        expect(pre.textContent).toBe(mine(outside()));
        expect(buffer.getDoc()).toBe(outside());
        expect(buffer.pendingText!()).toBe(mine(outside()));
        expect(held).toEqual([true]);
        expect(changes).toHaveLength(0);
        vi.advanceTimersByTime(500);
        expect(changes).toHaveLength(1);
        expect(changes[0]).toMatchObject({ text: mine(outside()), origin: "input" });
        expect(applyOperation(outside(), changes[0]!.operation)).toBe(mine(outside()));
        expect(held).toEqual([true, false]);
        expect(buffer.pendingText!()).toBeNull();
      });

    it("col fuoco nella Sorgente il testo nuovo arriva subito, e il cursore con lui", () => {
      const { buffer, changes, pre, caret, type } = open();
      const at = file().indexOf('"files"');
      caret(at + 7, at);
      const next = file().replace("Ciao ^abc", "Ciao a tutti ^abc");
      buffer.syncDoc(next);
      expect(pre.textContent).toBe(next);
      const s = document.getSelection()!;
      expect([s.anchorOffset, s.focusOffset]).toEqual([next.indexOf('"files"') + 7, next.indexOf('"files"')]);
      type(`${next}x`);
      vi.advanceTimersByTime(500);
      expect(changes[0]!.text).toBe(`${next}x`);
    });

    it("la stessa parola: restano tutte e due", () => {
      const { buffer, type } = open();
      type(file().replace("Ciao ^abc", "Cielo ^abc"));
      buffer.syncDoc(file().replace("Ciao ^abc", "Salve ^abc"));
      expect(buffer.pendingText!()).toBe(file().replace("Ciao ^abc", "SalveCielo ^abc"));
    });

    it("lo stesso testo non sposta niente e non scrive", () => {
      const { buffer, changes, pre, caret } = open();
      caret(5);
      const node = pre.firstChild;
      buffer.syncDoc(file());
      buffer.setDoc(file());
      expect(pre.firstChild).toBe(node);
      buffer.commitPending!();
      expect(changes).toHaveLength(0);
    });

    const leave: Record<string, (s: ReturnType<typeof open>) => void> = {
      "uscendo dalla Sorgente": (s) => s.surface.setMode("read"),
      "chiudendo": (s) => s.surface.destroy(),
      "in sola lettura": (s) => s.surface.setReadOnly!(true),
      "togliendo il fuoco": (s) => s.pre.blur(),
      "scrivendo subito": (s) => s.buffer.commitPending!(),
    };
    for (const [how, go] of Object.entries(leave))
      for (const composing of [false, true])
        it(`${how}${composing ? " a composizione aperta" : ""} si scrivono tutti e due`, () => {
          const s = open();
          if (composing) s.pre.dispatchEvent(new Event("compositionstart"));
          s.type(mine(file()));
          s.buffer.syncDoc(outside());
          go(s);
          expect(s.changes.map((c) => c.text)).toEqual([mine(outside())]);
          expect(s.held[s.held.length - 1]).toBe(false);
        });

    it("in sola lettura il testo da fuori si vede e non si riscrive", () => {
      const { surface, buffer, changes, pre } = open();
      surface.setReadOnly!(true);
      buffer.syncDoc(outside());
      surface.buffer!.commitPending!();
      expect(pre.textContent).toBe(outside());
      expect(changes).toHaveLength(0);
    });

    it("sotto una composizione il testo non si tocca: passa quando finisce", () => {
      const { buffer, changes, pre, type } = open();
      pre.dispatchEvent(new Event("compositionstart"));
      type(mine(file()));
      const node = pre.firstChild;
      buffer.syncDoc(outside());
      const twice = outside().replace('"y": 20', '"y": 77');
      buffer.syncDoc(twice);
      vi.advanceTimersByTime(2000);
      expect(pre.firstChild).toBe(node);
      expect(changes).toHaveLength(0);
      expect(buffer.pendingText!()).toBe(mine(twice));
      pre.dispatchEvent(new Event("compositionend"));
      expect(pre.textContent).toBe(mine(twice));
      vi.advanceTimersByTime(500);
      expect(changes.map((c) => c.text)).toEqual([mine(twice)]);
    });

    const three = (change: Record<string, object> = {}): string => {
      const texts = ["uno", "due", "tre"].map((text, i) => ({ id: `t${i}`, type: "text", x: i, y: 0, width: 9, height: 9, text, rawText: text, originalText: text, ...change[text] }) as Record<string, unknown>);
      return `${HEAD}# Excalidraw Data\n\n## Text Elements\n${texts.map((e) => `${String(e.rawText)} ^${String(e.id)}\n\n`).join("")}%%\n## Drawing\n\`\`\`json\n${JSON.stringify({ elements: texts }, null, "\t")}\n\`\`\`\n%%\n`;
    };
    it("un cambiamento con la sua operazione, sopra e sotto ciò che si batte, non lo porta nel JSON", () => {
      const { buffer, changes, type } = open(three());
      const next = three({ uno: { text: "UNO", rawText: "UNO", originalText: "UNO" }, tre: { x: 9999 } });
      type(three().replace("due ^", "due MIO ^"));
      buffer.syncDoc({ text: next, operation: operationFromText(three(), next) });
      vi.advanceTimersByTime(500);
      expect(changes.map((c) => c.text)).toEqual([next.replace("due ^", "due MIO ^")]);
    });

    it("un disegno compresso: il testo battuto passa, e uno battuto dentro il blocco non lo rompe", () => {
      const codec = { decompress: (d: string) => atob(d), compress: (j: string) => btoa(j) };
      const packed = (md: string): string =>
        md.replace(/```json\n([\s\S]*?)\n```/, (_m, json: string) => `\`\`\`compressed-json\n${btoa(json).match(/.{1,256}/g)!.join("\n\n")}\n\`\`\``);
      const base = packed(three());
      const next = packed(three({ uno: { x: 77, text: "UNO", rawText: "UNO", originalText: "UNO" }, tre: { x: 9999 } }));
      const s = open(base, { codec });
      s.type(base.replace("due ^", "due MIO ^"));
      s.buffer.syncDoc(next);
      vi.advanceTimersByTime(500);
      expect(s.changes.map((c) => c.text)).toEqual([next.replace("due ^", "due MIO ^")]);

      // Un numero cambiato a mano nel blocco, e lo stesso blocco riscritto da fuori.
      const typed = packed(three({ uno: { x: 5 } }));
      const other = open(base, { codec });
      other.type(typed);
      other.buffer.syncDoc(next);
      vi.advanceTimersByTime(500);
      expect(other.changes).toHaveLength(0);
      expect(other.buffer.getDoc()).toBe(next);
      expect(other.buffer.openText!()).toBe(typed);
    });

    // Due valori diversi per lo stesso numero: insieme darebbero un JSON che non si legge.
    const clash = () => {
      const s = open();
      const typed = file().replace('"x": 10', '"x": 10.5');
      const next = file().replace('"x": 10,', '"x": "a",');
      s.type(typed);
      s.buffer.syncDoc(next);
      return { ...s, typed, next };
    };
    const said = (s: { root: HTMLElement }): string => s.root.querySelector(".svv-what")!.textContent!;

    it("se insieme non si leggono più, il file resta quello da fuori e ciò che si è battuto resta lì", () => {
      const s = clash();
      expect(s.buffer.pendingText!()).toBeNull();
      vi.advanceTimersByTime(500);
      expect(s.changes).toHaveLength(0);
      expect(s.buffer.getDoc()).toBe(s.next);
      expect(s.pre.textContent).toBe(s.typed);
      expect(said(s)).toContain("Esc");
      expect(s.held[s.held.length - 1]).toBe(true);
      expect(s.buffer.openText!()).toBe(s.typed);
      expect(() => s.buffer.commitPending!()).toThrow();
      s.surface.setMode("read");
      s.surface.setReadOnly!(true);
      s.buffer.syncDoc(file().replace("Ciao ^abc", "Salve ^abc"));
      s.buffer.syncDoc(s.next);
      s.surface.setReadOnly!(false);
      s.surface.setMode("source");
      expect(s.pre.textContent).toBe(s.typed);
      expect(s.changes).toHaveLength(0);
    });

    it("ciò che è rimasto lì si lascia con Esc, si corregge, o passa quando il file cambia ancora", () => {
      const esc = clash();
      vi.advanceTimersByTime(500);
      esc.pre.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(esc.pre.textContent).toBe(esc.next);
      expect(esc.held[esc.held.length - 1]).toBe(false);
      expect(esc.buffer.openText!()).toBeNull();
      esc.buffer.commitPending!();
      expect(esc.changes).toHaveLength(0);

      const fixed = clash();
      vi.advanceTimersByTime(500);
      fixed.type(file().replace("Ciao ^abc", "Ciao bello ^abc"));
      vi.advanceTimersByTime(500);
      expect(fixed.changes.map((c) => c.text)).toEqual([fixed.next.replace("Ciao ^abc", "Ciao bello ^abc")]);
      expect(fixed.held[fixed.held.length - 1]).toBe(false);

      const back = clash();
      vi.advanceTimersByTime(500);
      const later = file().replace("Ciao ^abc", "Salve ^abc");
      back.buffer.syncDoc(later);
      vi.advanceTimersByTime(500);
      expect(back.changes.map((c) => c.text)).toEqual([later.replace('"x": 10', '"x": 10.5')]);
      expect(back.buffer.openText!()).toBeNull();
    });

    it("un file che va a capo CRLF dà un'operazione che la sessione accetta", () => {
      const crlf = file().replaceAll("\n", "\r\n");
      const { changes, type } = open(crlf);
      type(mine(crlf));
      vi.advanceTimersByTime(500);
      expect(applyOperation(lineFeeds(crlf), changes[0]!.operation)).toBe(lineFeeds(mine(crlf)));
    });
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

  it("il riquadro dello zoom sceglie il tratto: il disegno cambia, il file no", () => {
    const onChange = vi.fn();
    const { surface, root } = mount({ onChange });
    surface.buffer!.setDoc(file());
    expect(root.querySelector(".exv-cam text")!.getAttribute("class")).toBe("exv-f-hand");
    root.querySelector<HTMLElement>(".pdv-zoom")!.click();
    const pop = root.querySelector<HTMLElement>(".exv-zp")!;
    expect(pop.getAttribute("aria-label")).toBe("Zoom e tratto");
    const [hand, clean] = [...pop.querySelectorAll<HTMLButtonElement>("[data-exv-st]")];
    expect(hand!.getAttribute("aria-checked")).toBe("true");
    clean!.click();
    expect(strokes.saved).toEqual(["clean"]);
    expect(clean!.getAttribute("aria-checked")).toBe("true");
    expect(hand!.getAttribute("aria-checked")).toBe("false");
    // Il riquadro resta aperto: si confronta un tratto con l'altro.
    expect(root.querySelector(".exv-zp")).toBe(pop);
    expect(root.querySelector(".exv-cam text")!.getAttribute("class")).toBe("exv-f-sans");
    // Dalle Impostazioni (un'altra finestra): il disegno torna a mano.
    for (const w of [...strokes.watchers]) w("hand");
    expect(root.querySelector(".exv-cam text")!.getAttribute("class")).toBe("exv-f-hand");
    expect(hand!.getAttribute("aria-checked")).toBe("true");
    const watching = strokes.watchers.size;
    surface.buffer!.commitPending!();
    surface.destroy();
    expect(onChange).not.toHaveBeenCalled();
    expect(strokes.watchers.size).toBe(watching - 1);
  });

  it("nel riquadro dello zoom le frecce cambiano il tratto, e i tasti non arrivano al disegno", () => {
    const { surface, root } = mount();
    surface.buffer!.setDoc(file());
    root.querySelector<HTMLElement>(".pdv-zoom")!.click();
    const pop = root.querySelector<HTMLElement>(".exv-zp")!;
    const [hand, clean] = [...pop.querySelectorAll<HTMLButtonElement>("[data-exv-st]")];
    // Un solo arresto del Tab: la scelta fatta.
    expect([hand!.tabIndex, clean!.tabIndex]).toEqual([0, -1]);
    const below = vi.fn();
    root.addEventListener("keydown", below);
    hand!.focus();
    hand!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(strokes.saved).toEqual(["clean"]);
    expect(clean!.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(clean);
    expect([hand!.tabIndex, clean!.tabIndex]).toEqual([-1, 0]);
    clean!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(below).not.toHaveBeenCalled();
    surface.destroy();
  });

  it("le parole della riga contano forme, linee, tratti e testi, o dicono che è vuoto", () => {
    expect(exvWords([])).toBe("Disegno vuoto");
    expect(exvWords([
      { id: "a", type: "rectangle" }, { id: "b", type: "ellipse" }, { id: "c", type: "arrow" },
      { id: "d", type: "freedraw" }, { id: "e", type: "text" }, { id: "f", type: "text", isDeleted: true },
    ])).toBe("2 forme · 1 linea · 1 tratto · 1 testo");
    const { surface } = mount();
    const heard = vi.fn();
    const stop = surface.status!.subscribe(heard);
    surface.buffer!.setDoc(file());
    expect(surface.status!.counts).toBe(true);
    expect(surface.status!.items().map((item) => item.text)).toEqual(["1 forma · 1 testo"]);
    expect(heard).toHaveBeenCalled();
    stop();
  });

  it("i collegamenti hanno un tondo: la nota si apre, quella che manca si crea, il web esce", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    const openWikilink = vi.fn();
    const wikilinkExists = vi.fn(async (page: string) => page === "Idee");
    const { surface, root } = mount({ openWikilink, wikilinkExists });
    surface.buffer!.setDoc(linked({ r1: "[[Idee|le idee]]", abc12345: "https://example.org/x" }));
    surface.setMode!("source");
    surface.setMode!("read");
    await vi.waitFor(() => expect(root.querySelectorAll(".exv-ov .exv-lk").length).toBe(2));
    const note = root.querySelector<SVGElement>('[data-exv-go="Idee"]')!;
    expect(note.getAttribute("aria-label")).toBe("Apri Idee");
    note.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(openWikilink).toHaveBeenCalledWith("Idee", false);
    note.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    expect(openWikilink).toHaveBeenLastCalledWith("Idee", true);
    root.querySelector<SVGElement>("[data-exv-web]")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(openWebLink).toHaveBeenCalledWith("https://example.org/x", false);

    surface.buffer!.setDoc(linked({ r1: "[[Manca]]", abc12345: "javascript:alert(1)" }));
    await vi.waitFor(() => expect(root.querySelector(".exv-lk.ob-miss")).not.toBeNull());
    expect(root.querySelectorAll(".exv-lk").length).toBe(1);
    expect(root.querySelector(".ob-miss")!.getAttribute("aria-label")).toBe("Crea Manca");
    surface.destroy();
    vi.restoreAllMocks();
  });
});
