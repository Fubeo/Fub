// @vitest-environment happy-dom
// La ricerca Ctrl+/ del disegno (piano K6, T9a): con il Completo aperto cerca
// fra le voci dell'indice, in italiano e in inglese; una voce spenta non parte
// e ripete il perché; un indice che non arriva lo dice, con «Riprova». Senza il
// Completo, il catalogo di oggi.
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../../../ui/lifetime";
import type { EditorContext } from "../context";
import { installCommandSearch, rankCommands, type FoundCommand, type VociCompleto } from "./command-search";

/// Una voce della ricerca, con il suo nome nelle due lingue.
function riga(key: string, label: string, over: Partial<FoundCommand> = {}): FoundCommand {
  return { key, label, path: "Oggetto", disabled: false, run: vi.fn(), altreLingue: [label], ...over };
}

/// Il contesto minimo dell'editor che la ricerca usa.
function editor(completo: VociCompleto | null, catalogo: FoundCommand[] = [], selection: string[] = []): EditorContext {
  const stage = document.createElement("div");
  const surface = document.createElement("div");
  surface.tabIndex = 0;
  document.body.append(stage, surface);
  return {
    life: openLifetime(),
    commands: () => catalogo.map((one) => ({ context: "always", ...one, id: one.key, disabled: one.disabled })),
    asking: false,
    disposed: false,
    cancelGesture: () => undefined,
    completoVoci: () => completo,
    completo: () => null,
    selection,
    stage,
    surface,
    features: new Set(),
    setTool: () => undefined,
    changeFromPanel: () => null,
    announce: () => undefined,
  } as unknown as EditorContext;
}

/// Un'attesa perché le promesse della ricerca arrivino al DOM.
const attesa = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0));

const foglio = (): HTMLElement | null => document.querySelector<HTMLElement>(".draw-ricerca");
const campo = (): HTMLInputElement => foglio()!.querySelector<HTMLInputElement>(".svz-sr input")!;
const righe = (): HTMLElement[] => [...foglio()!.querySelectorAll<HTMLElement>(".svz-res button[role=option]")];
/// Le righe mostrate con il loro nome.
function righeMostrate(): string[] {
  return righe().map((riga) => riga.querySelector("span:not(.svz-where)")?.textContent ?? "");
}
const scrivi = (testo: string): void => {
  campo().value = testo;
  campo().dispatchEvent(new Event("input"));
};
const tasto = (key: string): void => {
  campo().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
};
const sezioni = (): string[] => [...foglio()!.querySelectorAll(".svz-res .sec")].map((sec) => sec.firstChild?.textContent ?? "");

afterEach(() => {
  document.body.innerHTML = "";
});

describe("la ricerca Ctrl+/ con il Completo (K6 T9a, Piano 8 T10)", () => {
  it("una voce spenta si vede col perché, le frecce la saltano e non parte", async () => {
    const accesa = riga("a", "Voce a");
    const spenta = riga("b", "Voce b", { disabled: true, description: "Servono due oggetti." });
    const ultima = riga("c", "Voce c");
    const ctx = editor({ menu: () => Promise.resolve([]), ricerca: () => Promise.resolve([accesa, spenta, ultima]) });
    installCommandSearch(ctx);
    ctx.searchCommands();
    await attesa();
    scrivi("voce");
    expect(righe()[1]?.getAttribute("aria-disabled")).toBe("true");
    expect(righe()[1]?.querySelector(".svz-why")?.textContent).toBe("Servono due oggetti.");
    expect(righe()[0]?.classList.contains("svz-on")).toBe(true);
    tasto("ArrowDown");
    expect(righe()[2]?.classList.contains("svz-on")).toBe(true);
    expect(campo().getAttribute("aria-activedescendant")).toBe(righe()[2]!.id);
    righe()[1]!.click();
    expect(spenta.run).not.toHaveBeenCalled();
    tasto("Enter");
    expect(ultima.run).toHaveBeenCalledTimes(1);
    expect(foglio()).toBeNull();
  });

  it("l'indice che non arriva lo dice, con «Riprova» che lo chiede di nuovo", async () => {
    const ricerca = vi.fn(() => Promise.resolve(null));
    const ctx = editor({ menu: () => Promise.resolve([]), ricerca });
    installCommandSearch(ctx);
    ctx.searchCommands();
    await attesa();
    expect(foglio()!.querySelector(".svz-res .menu-note")?.textContent).toBe("Il catalogo dei comandi non si è caricato.");
    const retry = foglio()!.querySelector<HTMLButtonElement>(".draw-ricerca-riprova");
    expect(retry?.textContent).toBe("Riprova");
    retry?.click();
    await attesa();
    expect(ricerca).toHaveBeenCalledTimes(2);
  });

  it("con una ricerca le pastiglie contano e filtrano per tipo, e il Design c'è", async () => {
    const voci = [
      riga("tool.pen", "Penna", { tipo: "strumento" }),
      riga("object.path.offset", "Sposta tracciato", { tipo: "comando" }),
      riga("design.stroke", "Penna del contorno", { tipo: "design" }),
    ];
    const ctx = editor({ menu: () => Promise.resolve([]), ricerca: () => Promise.resolve(voci) });
    installCommandSearch(ctx);
    ctx.searchCommands();
    await attesa();
    expect(foglio()!.querySelector(".svz-chips")!.children).toHaveLength(0);
    scrivi("pen");
    const pastiglie = [...foglio()!.querySelectorAll<HTMLButtonElement>(".svz-chips button")];
    expect(pastiglie.map((p) => p.textContent)).toEqual(["Tutto2", "Strumenti1", "Comandi0", "Design1"]);
    expect(sezioni()).toEqual(["Strumenti", "Design"]);
    expect(foglio()!.querySelector("mark")?.textContent).toBe("Pen");
    pastiglie[3]!.click();
    expect(righeMostrate()).toEqual(["Penna del contorno"]);
    expect(foglio()!.querySelector(".svz-chips .svz-go")?.textContent).toBe("Design1");
  });

  it("a ricerca vuota: «Per cominciare» senza scelta, «Per questa scelta» con una, poi «Di recente»", async () => {
    const voci = [riga("select.all", "Seleziona tutto"), riga("edit.duplicate", "Duplica"), riga("view.grid", "Griglia")];
    const vuota = editor({ menu: () => Promise.resolve([]), ricerca: () => Promise.resolve(voci) });
    installCommandSearch(vuota);
    vuota.searchCommands();
    await attesa();
    expect(sezioni()).toEqual(["Per cominciare"]);
    expect(righeMostrate()).toEqual(["Seleziona tutto", "Griglia"]);
    tasto("Enter");
    vuota.searchCommands();
    await attesa();
    expect(sezioni()).toEqual(["Per cominciare", "Di recente"]);
    document.body.innerHTML = "";
    const scelta = editor({ menu: () => Promise.resolve([]), ricerca: () => Promise.resolve(voci) }, [], ["a"]);
    installCommandSearch(scelta);
    scelta.searchCommands();
    await attesa();
    expect(sezioni()).toEqual(["Per questa scelta"]);
    expect(righeMostrate()).toEqual(["Duplica"]);
  });

  it("nessun risultato lo dice, col suggerimento dei nomi inglesi", async () => {
    const ctx = editor({ menu: () => Promise.resolve([]), ricerca: () => Promise.resolve([riga("a", "Voce a")]) });
    installCommandSearch(ctx);
    ctx.searchCommands();
    await attesa();
    scrivi("zzzz");
    expect(foglio()!.querySelector(".svz-res .menu-note")?.textContent).toContain("Niente con «zzzz»");
  });

  it("Esc chiude e il fuoco torna alla tavola", async () => {
    const ctx = editor({ menu: () => Promise.resolve([]), ricerca: () => Promise.resolve([riga("a", "Voce a")]) });
    installCommandSearch(ctx);
    ctx.searchCommands();
    await attesa();
    expect(document.activeElement).toBe(campo());
    tasto("Escape");
    expect(foglio()).toBeNull();
    expect(ctx.asking).toBe(false);
  });

  it("chiusa da un gesto fuori non riprende il fuoco per la tavola", async () => {
    const ctx = editor({ menu: () => Promise.resolve([]), ricerca: () => Promise.resolve([riga("a", "Voce a")]) });
    installCommandSearch(ctx);
    ctx.searchCommands();
    await attesa();
    expect(document.activeElement).toBe(campo());
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(foglio()).toBeNull();
    expect(ctx.asking).toBe(false);
    expect(document.activeElement).not.toBe(ctx.surface);
  });

  it("la ricerca trova le voci in italiano e in inglese", () => {
    const voci = [riga("a", "Sposta tracciato", { altreLingue: ["Move path"] }), riga("b", "Inverti", { altreLingue: ["Reverse"] })];
    expect(rankCommands(voci, "move path", []).map((one) => one.key)).toEqual(["a"]);
    expect(rankCommands(voci, "sposta", []).map((one) => one.key)).toEqual(["a"]);
  });

  it("senza il Completo cerca nel catalogo di oggi, con gli strumenti a parte e senza Design", async () => {
    const ctx = editor(null, [riga("draw.undo", "Annulla"), riga("draw.tool.pen", "Penna", { icon: "draw-pen" })]);
    installCommandSearch(ctx);
    ctx.searchCommands();
    await attesa();
    expect(campo().placeholder).toBe("Uno strumento o un comando…");
    expect(righeMostrate()).toEqual(["Penna"]);
    scrivi("a");
    expect([...foglio()!.querySelectorAll(".svz-chips button")].map((p) => p.textContent)).toEqual(["Tutto2", "Strumenti1", "Comandi1"]);
    expect(sezioni()).toEqual(["Strumenti", "Comandi"]);
  });
});
