// @vitest-environment happy-dom
// La scelta di più note nell'albero: Ctrl, Maiusc, tastiera, ciò che sparisce
// dal DOM esce dalla scelta, e i gesti della barra.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { mountTreeSelection, type TreeSelection } from "./explorer-selection";

let list: HTMLElement;
let life: Lifetime;
let sel: TreeSelection;
let trash: ReturnType<typeof vi.fn<(paths: string[]) => Promise<boolean | void>>>;
let move: ReturnType<typeof vi.fn<(paths: string[]) => Promise<boolean | void>>>;
let group: ReturnType<typeof vi.fn<(paths: string[]) => Promise<boolean | void>>>;
let copy: ReturnType<typeof vi.fn<(paths: string[]) => void>>;
let copyLinks: ReturnType<typeof vi.fn<(paths: string[]) => Promise<unknown>>>;
let current: string | null;

function build(paths: string[]): void {
  list.innerHTML = "";
  for (const path of paths) {
    const li = document.createElement("li");
    li.setAttribute("role", "treeitem");
    li.dataset.path = path;
    const row = document.createElement("div");
    row.className = path.endsWith("/") ? "tree-row folder" : "tree-row note";
    li.append(row);
    list.append(li);
  }
}
const row = (path: string): HTMLElement => list.querySelector<HTMLElement>(`li[data-path="${path}"] > .tree-row`)!;
const click = (path: string, init: MouseEventInit = {}): MouseEvent => {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
  row(path).dispatchEvent(event);
  return event;
};

beforeEach(() => {
  document.body.innerHTML = '<div id="host"><ul id="list"></ul></div>';
  list = document.getElementById("list")!;
  life = openLifetime();
  trash = vi.fn(async (_paths: string[]): Promise<boolean | void> => true);
  move = vi.fn(async (_paths: string[]): Promise<boolean | void> => {});
  group = vi.fn(async (_paths: string[]): Promise<boolean | void> => {});
  copy = vi.fn((_paths: string[]) => {});
  copyLinks = vi.fn(async (_paths: string[]) => {});
  current = null;
  build(["a.md", "b.md", "c.md", "d.md", "dir/"]);
  sel = mountTreeSelection({ list, currentDoc: () => current, trash, move, group, copy, copyLinks, lifetime: life });
});
afterEach(() => life.close());

describe("scelta multipla dell'albero", () => {
  it("la barra compare sotto l'albero: nessuna riga scappa da sotto il puntatore (IMP-010)", () => {
    const bar = document.querySelector<HTMLElement>(".tree-selection")!;
    // Prima di ogni riga non c'è niente che compaia: il primo Ctrl-clic non
    // sposta la riga dopo, e il secondo Ctrl-clic la prende.
    expect(list.previousElementSibling).toBeNull();
    expect(list.nextElementSibling).toBe(bar);
    click("b.md", { ctrlKey: true });
    expect(bar.hidden).toBe(false);
    click("c.md", { ctrlKey: true });
    expect(sel.paths()).toEqual(["b.md", "c.md"]);
    expect(bar.querySelector(".tree-selection-count")!.textContent).toBe("2 scelte");
  });

  it("il tasto destro su una nota scelta con altre dà i gesti del gruppo, per tutte", async () => {
    expect(sel.menuFor("a.md"), "una nota sola ha il suo menu").toBeNull();
    click("a.md", { ctrlKey: true });
    expect(sel.menuFor("a.md"), "scelta da sola, è ancora una nota").toBeNull();
    click("b.md", { ctrlKey: true });
    expect(sel.menuFor("c.md"), "fuori dalla scelta vale il menu della nota").toBeNull();
    const { items: menu, searchable } = sel.menuFor("b.md")!;
    expect(menu.map((item) => item.label)).toEqual(["Sposta in…", "In una cartella nuova…", "Copia i link", "Sposta nel cestino"]);
    expect(searchable.map((item) => item.label), "il resto si trova scrivendo").toEqual(["Copia i file", "Deseleziona"]);
    expect(menu[menu.length - 1]!.danger, "il pericoloso per ultimo").toBe(true);
    expect(menu.some((item) => item.hint), "Canc nell'albero cestina la nota del fuoco, non la scelta: nessun accordo promesso").toBe(false);
    expect(menu.some((item) => item.label === "Rinomina"), "rinominare è di una nota sola").toBe(false);
    menu[2]!.run!();
    expect(copyLinks).toHaveBeenCalledWith(["a.md", "b.md"]);
    searchable[0]!.run!();
    expect(copy).toHaveBeenCalledWith(["a.md", "b.md"]);
    menu[menu.length - 1]!.run!();
    await vi.waitFor(() => expect(trash).toHaveBeenCalledWith(["a.md", "b.md"]));
  });

  it("con l'esportazione, la scelta va in un PDF solo nell'ordine in cui si è scelta (T78)", () => {
    life.close();
    life = openLifetime();
    const exportPdf = vi.fn(async (_paths: string[]) => {});
    sel = mountTreeSelection({ list, currentDoc: () => current, trash, move, group, copy, copyLinks, exportPdf, lifetime: life });
    click("c.md", { ctrlKey: true });
    click("a.md", { ctrlKey: true });
    const { items: menu } = sel.menuFor("a.md")!;
    expect(menu.map((item) => item.label)).toEqual(["Sposta in…", "In una cartella nuova…", "Copia i link", "Esporta in PDF…", "Sposta nel cestino"]);
    menu[3]!.run!();
    expect(exportPdf).toHaveBeenCalledWith(["c.md", "a.md"]);
  });

  it("Ctrl-clic aggiunge e toglie, e non apre la nota", () => {
    const opened = vi.fn();
    list.addEventListener("click", opened);
    expect(click("a.md", { ctrlKey: true }).defaultPrevented).toBe(true);
    click("c.md", { metaKey: true });
    expect(sel.paths().sort()).toEqual(["a.md", "c.md"]);
    expect(list.querySelector('[data-path="a.md"]')!.getAttribute("aria-selected")).toBe("true");
    click("a.md", { ctrlKey: true });
    expect(sel.paths()).toEqual(["c.md"]);
    expect(list.querySelector('[data-path="a.md"]')!.hasAttribute("aria-selected")).toBe(false);
    expect(opened).not.toHaveBeenCalled();
  });

  it("Maiusc-clic sceglie l'intervallo fra le note, saltando le cartelle", () => {
    click("a.md", { ctrlKey: true });
    click("c.md", { shiftKey: true });
    expect(sel.paths().sort()).toEqual(["a.md", "b.md", "c.md"]);
    click("a.md", { shiftKey: true });
    expect(sel.paths()).toEqual(["a.md"]);
  });

  it("le cartelle non si scelgono", () => {
    click("dir/", { ctrlKey: true });
    expect(sel.paths()).toEqual([]);
  });

  it("un clic semplice azzera la scelta e lascia passare il clic", () => {
    click("a.md", { ctrlKey: true });
    const reached = vi.fn();
    list.addEventListener("click", reached);
    expect(click("b.md").defaultPrevented).toBe(false);
    expect(sel.paths()).toEqual([]);
    expect(reached).toHaveBeenCalled();
  });

  it("Ctrl-Spazio sceglie da tastiera, Esc azzera", () => {
    row("b.md").dispatchEvent(new KeyboardEvent("keydown", { key: " ", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(sel.paths()).toEqual(["b.md"]);
    row("b.md").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(sel.paths()).toEqual([]);
  });

  it("la barra dice quante sono e si nasconde a scelta vuota", () => {
    const bar = document.querySelector<HTMLElement>(".tree-selection")!;
    expect(bar.hidden).toBe(true);
    click("a.md", { ctrlKey: true });
    click("b.md", { ctrlKey: true });
    expect(bar.hidden).toBe(false);
    expect(bar.querySelector(".tree-selection-count")!.textContent).toContain("2");
  });

  it("ciò che esce dal DOM esce dalla scelta", () => {
    click("a.md", { ctrlKey: true });
    click("b.md", { ctrlKey: true });
    build(["b.md", "c.md"]);
    sel.repaint();
    expect(sel.paths()).toEqual(["b.md"]);
  });

  it("«Cestina» e «Sposta» passano le note scelte e poi svuotano la scelta", async () => {
    click("a.md", { ctrlKey: true });
    click("c.md", { ctrlKey: true });
    document.querySelector<HTMLButtonElement>(".tree-selection-trash")!.click();
    await vi.waitFor(() => expect(trash).toHaveBeenCalledWith(["a.md", "c.md"]));
    await vi.waitFor(() => expect(sel.paths()).toEqual([]));
    click("b.md", { ctrlKey: true });
    document.querySelector<HTMLButtonElement>(".tree-selection-move")!.click();
    await vi.waitFor(() => expect(move).toHaveBeenCalledWith(["b.md"]));
    click("a.md", { ctrlKey: true });
    click("d.md", { ctrlKey: true });
    document.querySelector<HTMLButtonElement>(".tree-selection-group")!.click();
    await vi.waitFor(() => expect(group).toHaveBeenCalledWith(["a.md", "d.md"]));
    await vi.waitFor(() => expect(sel.paths()).toEqual([]));
  });

  it("un gesto prende la scelta quando parte: mentre va, la barra non la offre più (IMP-1803)", async () => {
    let finish!: () => void;
    move.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    click("a.md", { ctrlKey: true });
    click("b.md", { ctrlKey: true });
    document.querySelector<HTMLButtonElement>(".tree-selection-move")!.click();
    expect(move).toHaveBeenCalledWith(["a.md", "b.md"]);
    expect(sel.paths(), "le note in viaggio non sono più scelte").toEqual([]);
    expect(document.querySelector<HTMLElement>(".tree-selection")!.hidden).toBe(true);

    // Mentre lo spostamento va, si sceglie un'altra nota: la fine del primo
    // gesto non la cancella, e il secondo gesto porta solo lei.
    click("c.md", { ctrlKey: true });
    finish();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(sel.paths()).toEqual(["c.md"]);
    document.querySelector<HTMLButtonElement>(".tree-selection-group")!.click();
    expect(group).toHaveBeenCalledWith(["c.md"]);
  });

  it("un gesto annullato rende la scelta, senza le voci sparite nel frattempo", async () => {
    let cancel!: (value: boolean) => void;
    move.mockImplementationOnce(() => new Promise<boolean>((resolve) => (cancel = resolve)));
    click("a.md", { ctrlKey: true });
    click("b.md", { ctrlKey: true });
    click("c.md", { ctrlKey: true });
    document.querySelector<HTMLButtonElement>(".tree-selection-move")!.click();
    expect(sel.paths()).toEqual([]);
    build(["a.md", "c.md", "d.md", "dir/"]);
    sel.repaint();
    cancel(false);
    await vi.waitFor(() => expect(sel.paths()).toEqual(["a.md", "c.md"]));

    // Annullato dopo che si è scelto altro: vale la scelta nuova.
    move.mockImplementationOnce(() => new Promise<boolean>((resolve) => (cancel = resolve)));
    document.querySelector<HTMLButtonElement>(".tree-selection-move")!.click();
    click("d.md", { ctrlKey: true });
    cancel(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(sel.paths()).toEqual(["d.md"]);
  });

  it("una voce che il kernel dice sparita esce subito, con ciò che le stava sotto", () => {
    build(["a.md", "b.md", "dir/x.md", "dir/y.md"]);
    sel.repaint();
    for (const path of ["a.md", "b.md", "dir/x.md", "dir/y.md"]) click(path, { ctrlKey: true });
    sel.forget("a.md");
    expect(sel.paths()).toEqual(["b.md", "dir/x.md", "dir/y.md"]);
    sel.forget("dir");
    expect(sel.paths()).toEqual(["b.md"]);
    sel.forget("di");
    expect(sel.paths(), "un prefisso che non è una cartella non toglie niente").toEqual(["b.md"]);
    expect(document.querySelector(".tree-selection-count")!.textContent).toBe("1 scelte");
  });

  it("un gesto della barra premuto da tastiera riporta il fuoco nell'albero, non su body (IMP-154)", async () => {
    list.querySelectorAll<HTMLElement>("li").forEach((li) => (li.tabIndex = -1));
    list.querySelector<HTMLElement>('li[data-path="c.md"]')!.tabIndex = 0;
    click("a.md", { ctrlKey: true });
    click("b.md", { ctrlKey: true });
    const button = document.querySelector<HTMLButtonElement>(".tree-selection-trash")!;
    button.focus();
    expect(document.activeElement).toBe(button);
    button.click();
    await vi.waitFor(() => expect(sel.paths()).toEqual([]));
    expect(document.activeElement).toBe(list.querySelector('li[data-path="c.md"]'));

    // Un fuoco che il gesto ha portato altrove (il selettore della cartella)
    // resta dov'è.
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    move.mockImplementationOnce(async () => elsewhere.focus());
    click("d.md", { ctrlKey: true });
    document.querySelector<HTMLButtonElement>(".tree-selection-move")!.focus();
    document.querySelector<HTMLButtonElement>(".tree-selection-move")!.click();
    await vi.waitFor(() => expect(sel.paths()).toEqual([]));
    expect(document.activeElement).toBe(elsewhere);
  });

  it("la riga della nota aperta resta selezionata quando esce dalla scelta", () => {
    current = "a.md";
    list.querySelector('[data-path="a.md"]')!.setAttribute("aria-selected", "true");
    click("a.md", { ctrlKey: true });
    click("a.md", { ctrlKey: true });
    expect(list.querySelector('[data-path="a.md"]')!.getAttribute("aria-selected")).toBe("true");
  });

  describe("la nota aperta è la scelta di uno (UX-1807)", () => {
    // L'esploratore apre la nota al clic semplice: qui lo fa un ascoltatore,
    // come `openDoc` aggiorna `state.currentDoc`.
    const opens = (): void => {
      list.addEventListener("click", (event) => {
        const li = (event.target as Element).closest<HTMLElement>("li");
        if (li?.dataset.path && !li.dataset.path.endsWith("/")) current = li.dataset.path;
      });
    };
    const bar = (): HTMLElement => document.querySelector<HTMLElement>(".tree-selection")!;
    const count = (): string => bar().querySelector(".tree-selection-count")!.textContent!;

    it("un clic semplice sceglie la nota che apre, senza la barra", () => {
      opens();
      click("b.md");
      expect(sel.paths()).toEqual(["b.md"]);
      expect(bar().hidden, "aprire una nota non mostra la barra").toBe(true);
      expect(sel.menuFor("b.md"), "una nota sola ha il suo menu, con «Sposta in…»").toBeNull();
    });

    it("dopo un clic, Ctrl-clic su un'altra ne sceglie due e il conto è giusto", () => {
      opens();
      click("a.md");
      click("c.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["a.md", "c.md"]);
      expect(bar().hidden).toBe(false);
      expect(count()).toBe("2 scelte");
      expect(list.querySelector('[data-path="a.md"]')!.hasAttribute("data-picked"), "la nota aperta ha il segno").toBe(true);
      click("d.md", { ctrlKey: true });
      expect(count()).toBe("3 scelte");
      document.querySelector<HTMLButtonElement>(".tree-selection-move")!.click();
      expect(move).toHaveBeenCalledWith(["a.md", "c.md", "d.md"]);
    });

    it("Ctrl-clic sulla nota aperta la sceglie da sola, con la barra; il secondo la toglie", () => {
      opens();
      click("b.md");
      click("b.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["b.md"]);
      expect(bar().hidden).toBe(false);
      expect(count()).toBe("1 scelte");
      document.querySelector<HTMLButtonElement>(".tree-selection-move")!.click();
      expect(move).toHaveBeenCalledWith(["b.md"]);
    });

    it("Maiusc-clic parte dalla nota aperta col clic semplice", () => {
      opens();
      click("b.md");
      click("d.md", { shiftKey: true });
      expect(sel.paths().sort()).toEqual(["b.md", "c.md", "d.md"]);
      expect(count()).toBe("3 scelte");
    });

    it("una nota aperta da fuori dall'albero non entra da sola nella scelta", () => {
      current = "d.md";
      sel.repaint();
      expect(sel.paths()).toEqual([]);
      click("a.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["a.md"]);
      expect(count()).toBe("1 scelte");
    });

    it("la nota cliccata vale finché è la nota aperta", () => {
      opens();
      click("a.md");
      current = "d.md";
      expect(sel.paths(), "aperta un'altra nota dalla ricerca").toEqual([]);
      click("c.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["c.md"]);
    });

    it("una nota cliccata che l'albero non mostra più non entra nella scelta", () => {
      opens();
      click("a.md");
      build(["b.md", "c.md"]);
      sel.repaint();
      expect(sel.paths()).toEqual([]);
      click("c.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["c.md"]);
    });

    it("Invio sulla riga vale come il clic", () => {
      const li = list.querySelector<HTMLElement>('[data-path="b.md"]')!;
      li.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      current = "b.md";
      row("c.md").dispatchEvent(new KeyboardEvent("keydown", { key: " ", ctrlKey: true, bubbles: true, cancelable: true }));
      expect(sel.paths()).toEqual(["b.md", "c.md"]);
    });

    it("cliccare una cartella non toglie la nota aperta dalla scelta di uno", () => {
      opens();
      click("a.md");
      click("dir/");
      click("b.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["a.md", "b.md"]);
    });

    it("Esc azzera la scelta e resta la nota aperta, senza barra", () => {
      opens();
      click("a.md");
      click("b.md", { ctrlKey: true });
      row("b.md").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(bar().hidden).toBe(true);
      expect(sel.paths()).toEqual(["a.md"]);
    });

    it("un clic e tre Ctrl-clic fanno «4 scelte»; tolta, la nota aperta non rientra (UX-416)", () => {
      opens();
      click("a.md");
      for (const path of ["b.md", "c.md", "d.md"]) click(path, { ctrlKey: true });
      expect(sel.paths()).toEqual(["a.md", "b.md", "c.md", "d.md"]);
      expect(count()).toBe("4 scelte");
      click("a.md", { ctrlKey: true });
      click("b.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["c.md", "d.md"]);
      expect(count()).toBe("2 scelte");
    });

    it("tolta col Ctrl-clic, la nota aperta non rientra neanche a scelta vuota", () => {
      opens();
      click("a.md");
      click("a.md", { ctrlKey: true });
      click("a.md", { ctrlKey: true });
      expect(bar().hidden, "tolta l'unica scelta, la barra se ne va").toBe(true);
      click("c.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["c.md"]);
      expect(count()).toBe("1 scelte");

      click("b.md");
      click("c.md", { ctrlKey: true });
      click("b.md", { ctrlKey: true });
      click("c.md", { ctrlKey: true });
      click("d.md", { ctrlKey: true });
      expect(sel.paths(), "tolte tutte e due, si riparte senza la nota aperta").toEqual(["d.md"]);
    });

    it("dopo Esc, o un clic semplice, la scelta riparte dalla nota aperta", () => {
      opens();
      click("a.md");
      click("a.md", { ctrlKey: true });
      click("a.md", { ctrlKey: true });
      click("b.md", { ctrlKey: true });
      row("b.md").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      click("c.md", { ctrlKey: true });
      expect(sel.paths(), "Esc riporta la scelta di uno").toEqual(["a.md", "c.md"]);

      click("d.md");
      click("d.md", { ctrlKey: true });
      click("d.md", { ctrlKey: true });
      click("d.md");
      click("b.md", { ctrlKey: true });
      expect(sel.paths(), "un clic semplice riporta la scelta di uno").toEqual(["d.md", "b.md"]);
    });

    it("una nota aperta che l'albero non mostra non entra nella scelta (UX-416)", () => {
      current = "altrove/x.md";
      click("b.md", { ctrlKey: true });
      expect(sel.paths()).toEqual(["b.md"]);
    });
  });

  it("i link copiati vanno nell'ordine dell'albero, non dei clic", () => {
    click("c.md", { ctrlKey: true });
    click("a.md", { ctrlKey: true });
    const { items, searchable } = sel.menuFor("a.md")!;
    items.find((item) => item.label === "Copia i link")!.run!();
    searchable.find((item) => item.label === "Copia i file")!.run!();
    expect(copyLinks).toHaveBeenCalledWith(["a.md", "c.md"]);
    expect(copy).toHaveBeenCalledWith(["a.md", "c.md"]);
  });

  it("Esc a scelta svuotata col Ctrl-clic riporta la scelta di uno", () => {
    current = "a.md";
    click("a.md");
    click("a.md", { ctrlKey: true });
    click("a.md", { ctrlKey: true });
    row("b.md").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    click("c.md", { ctrlKey: true });
    expect(sel.paths()).toEqual(["a.md", "c.md"]);
  });

  it("allo smontaggio toglie la barra e il segno sulla lista", () => {
    life.close();
    expect(document.querySelector(".tree-selection")).toBeNull();
    expect(list.hasAttribute("aria-multiselectable")).toBe(false);
  });
});
