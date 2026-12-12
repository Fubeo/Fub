// @vitest-environment happy-dom
// Il menu ⋯ del riquadro di una nota (P1–P13, UX-210): le voci del prototipo
// nel suo ordine, le caselle che lasciano il menu aperto, le scelte che
// finiscono nelle impostazioni, la pagina che si scrive con le azioni della
// superficie, e un PDF solo.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  writes: [] as [string, unknown][],
  fail: false,
  notes: [] as [unknown, string][],
}));

vi.mock("../host/ipc", () => ({
  api: {
    setSetting: async (key: string, value: unknown) => {
      if (world.fail) throw new Error("disco pieno");
      world.writes.push([key, value]);
    },
  },
}));
vi.mock("../host/query", () => ({ settings: async () => [] }));
vi.mock("../ui/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../ui/notify")>()),
  notify: (message: unknown, tone: string) => world.notes.push([message, tone]),
}));

import type { EditorActionState, SurfaceEditorActions } from "../editors/core/editor-actions";
import { t } from "../i18n/strings";
import { HINTS_SETTING } from "../shells/scrittoio/frame/hints-row";
import { EDITOR_TYPEWRITER_KEY } from "../editors/text/engine";
import { HINTS_KEY, rememberBlocks, TYPEWRITER_KEY } from "../state/editor-blocks";
import { displayBinding } from "../ui/commands";
import { closeContextMenu, showContextMenu, type MenuItem } from "../ui/menu";
import { notePaneItems, pageZoomFitItems, type NotePaneMenu } from "./pane-menu";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/// Le azioni di una nota con `classes` in `cssclasses`; `writable` falso è
/// un frontmatter che Fub non riscrive.
function pageActions(classes: string[], writable = true): SurfaceEditorActions & { runs: string[] } {
  const runs: string[] = [];
  const font = (id: string) => id.slice("markdown.page.font.".length);
  return {
    runs,
    has: (id: string) => id.startsWith("markdown.page."),
    editable: () => true,
    state(id: string): EditorActionState {
      if (id === "markdown.page.wide") return { enabled: writable, active: classes.includes("wide") };
      const name = font(id);
      return { enabled: writable, active: name === "default" ? !["serif", "sans", "mono"].some((each) => classes.includes(each)) : classes.includes(name) };
    },
    run(id: string) {
      runs.push(id);
      return writable;
    },
    chord: () => null,
    subscribe: () => () => {},
  } as unknown as SurfaceEditorActions & { runs: string[] };
}

function menu(over: Partial<NotePaneMenu> = {}): NotePaneMenu {
  return {
    actions: pageActions([]),
    focus: { label: t("pane.menu.focus"), run: () => {} },
    rename: () => {},
    move: () => {},
    copyLink: () => {},
    exportPdf: () => {},
    exportOther: { formats: ["HTML"], run: () => {} },
    more: [{ label: t("pane.slides"), run: () => {} }],
    pane: [{ label: t("pane.menu.split_right"), run: () => {} }, { label: t("pane.menu.close_pane"), run: () => {} }],
    ...over,
  };
}

const open = (items: MenuItem[]) => showContextMenu({ x: 10, y: 10 }, items);
const menuEl = () => document.getElementById("context-menu");
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("#context-menu [role^=menuitem]")].find((each) => each.querySelector(".menu-label")?.textContent === label)!;
const labels = (items: readonly MenuItem[]) => items.map((item) => item.label);

beforeEach(() => {
  world.writes = [];
  world.fail = false;
  world.notes = [];
  rememberBlocks([]);
  document.documentElement.dataset["theme"] = "light";
  const app = document.createElement("div");
  app.id = "app";
  app.dataset["toolbar"] = "compatta";
  document.body.append(app);
});

afterEach(() => {
  closeContextMenu();
  document.body.replaceChildren();
});

describe("il menu ⋯ di una nota", () => {
  it("ha le voci del prototipo nel suo ordine, poi le voci dell'app e il riquadro", () => {
    const items = notePaneItems(menu());
    expect(labels(items)).toEqual([
      t("pane.menu.blocks"),
      t("pane.menu.toolbar"),
      t("pane.menu.hints"),
      t("pane.menu.link_click"),
      t("pane.menu.wide"),
      t("pane.menu.font"),
      t("pane.menu.focus"),
      t("pane.menu.typewriter"),
      t("pane.menu.rename"),
      t("pane.menu.move"),
      t("pane.menu.copy_link"),
      t("pane.export_pdf"),
      t("pane.menu.export_more"),
      t("pane.slides"),
      t("pane.menu.head"),
    ]);
    // Le chiusure e i gesti del riquadro stanno nel sottomenu.
    expect(labels(items[items.length - 1]!.items as MenuItem[])).toEqual([t("pane.menu.split_right"), t("pane.menu.close_pane")]);
    // Quattro gruppi: Scrittura e Questa pagina col nome, poi due righe.
    expect(items.filter((item) => item.heading).map((item) => item.group)).toEqual([t("pane.menu.writing"), t("pane.menu.this_page")]);
    expect(items.filter((item) => item.separator).map((item) => item.label)).toEqual([t("pane.menu.rename"), t("pane.menu.head")]);
  });

  it("offre «Rinomina» e «Sposta in…», con la forma delle altre voci, e le manda alle strade che ci sono (UX-2802)", () => {
    const rename = vi.fn();
    const move = vi.fn();
    open(notePaneItems(menu({ rename, move })));
    const renameRow = button(t("pane.menu.rename"));
    const moveRow = button(t("pane.menu.move"));
    expect(renameRow).toBeDefined();
    expect(moveRow).toBeDefined();
    // La forma delle voci accanto: un'icona (le stesse del lanciatore) e
    // l'etichetta; «Rinomina» dice dove si scrive il nome.
    const copyRow = button(t("pane.menu.copy_link"));
    expect(renameRow.querySelector("svg")?.dataset.icon).toBe("pen");
    expect(moveRow.querySelector("svg")?.dataset.icon).toBe("folder");
    expect(copyRow.querySelector("svg")).not.toBeNull();
    expect(renameRow.textContent).toContain(t("pane.menu.rename.desc"));
    renameRow.click();
    expect(rename).toHaveBeenCalledOnce();
    open(notePaneItems(menu({ rename, move })));
    button(t("pane.menu.move")).click();
    expect(move).toHaveBeenCalledOnce();
    // Una cornice senza titolo da rinominare non ha la voce.
    expect(labels(notePaneItems(menu({ rename: null, move: null })))).not.toContain(t("pane.menu.rename"));
  });

  it("dà un PDF solo: «Esporta in PDF…» apre lo spazio, «Esporta…» dice gli altri formati (UX-210)", () => {
    const pdf = vi.fn();
    const other = vi.fn();
    const items = notePaneItems(menu({ exportPdf: pdf, exportOther: { formats: ["HTML", "Markdown"], run: other } }));
    const all = items.flatMap((item) => [item, ...(Array.isArray(item.items) ? item.items : [])]);
    expect(all.filter((item) => /PDF/.test(item.label))).toHaveLength(1);
    const more = items.find((item) => item.label === t("pane.menu.export_more"))!;
    expect(more.description).toBe("HTML, Markdown");
    items.find((item) => item.label === t("pane.export_pdf"))!.run!();
    more.run!();
    expect(pdf).toHaveBeenCalledOnce();
    expect(other).toHaveBeenCalledOnce();
    // Una nota che non si stampa né si esporta non ha le due voci.
    expect(labels(notePaneItems(menu({ exportPdf: null, exportOther: null })))).not.toContain(t("pane.export_pdf"));
  });

  it("le caselle commutano e lasciano il menu aperto; le scelte finiscono nelle impostazioni", async () => {
    open(notePaneItems(menu()));
    const hints = button(t("pane.menu.hints"));
    expect(hints.getAttribute("aria-checked"), "spenta di serie, come nel simulatore").toBe("false");
    hints.click();
    await settle();
    expect(menuEl(), "il menu resta aperto").not.toBeNull();
    expect(hints.getAttribute("aria-checked")).toBe("true");
    hints.click();
    await settle();
    button(t("pane.menu.typewriter")).click();
    await settle();
    expect(world.writes).toEqual([["editor.hints", true], ["editor.hints", false], ["editor.typewriter", true]]);
    // Una voce senza casella chiude il menu, come sempre.
    button(t("pane.menu.copy_link")).click();
    expect(menuEl()).toBeNull();
  });

  it("«Blocchi» va per la strada del comando: parte dalla preferenza vera, anche se è cambiata col menu aperto", async () => {
    open(notePaneItems(menu()));
    const blocks = button(t("pane.menu.blocks"));
    expect(blocks.getAttribute("aria-checked")).toBe("true");
    // Il comando (o la scorciatoia) spegne i blocchi mentre il menu è aperto.
    rememberBlocks([{ spec: { key: "editor.blocks" }, value: false } as never]);
    blocks.click();
    await settle();
    // Il clic li riaccende, come farebbe il comando: non li spegne una
    // seconda volta partendo da ciò che il menu aveva letto all'apertura.
    expect(world.writes).toEqual([["editor.blocks", true]]);
    expect(world.notes).toEqual([[t("pane.menu.blocks.turned_on", { chord: displayBinding("Mod-a") }), "info"]]);
  });

  it("il sottomenu della barra e quello del clic scrivono le loro chiavi, e dicono la scelta in vigore", async () => {
    rememberBlocks([{ spec: { key: "editor.link-click" }, value: "sbircia" } as never]);
    const items = notePaneItems(menu());
    const toolbar = items.find((item) => item.label === t("pane.menu.toolbar"))!;
    const link = items.find((item) => item.label === t("pane.menu.link_click"))!;
    expect(toolbar.description).toBe(t("pane.menu.toolbar.compatta"));
    expect(link.description).toBe(t("pane.menu.link_click.sbircia"));
    const forms = toolbar.items as MenuItem[];
    expect(forms.map((item) => item.checked)).toEqual([true, false, false]);
    forms[2]!.run!();
    (link.items as MenuItem[])[0]!.run!();
    await settle();
    expect(world.writes).toEqual([["editor.toolbar", "nascosta"], ["editor.link-click", "apri"]]);
  });

  it("una scrittura che non riesce lo dice col nome della voce", async () => {
    world.fail = true;
    const items = notePaneItems(menu());
    items.find((item) => item.label === t("pane.menu.hints"))!.run!();
    await settle();
    expect(world.notes).toEqual([[t("pane.menu.setting_failed", { what: t("pane.menu.hints"), reason: "disco pieno" }), "guasto"]]);
  });

  it("una casella la cui scrittura non riesce torna com'era, e il clic dopo riprova da lì", async () => {
    world.fail = true;
    open(notePaneItems(menu()));
    for (const label of [t("pane.menu.hints"), t("pane.menu.blocks"), t("pane.menu.typewriter")]) {
      const box = button(label);
      const before = box.getAttribute("aria-checked");
      box.click();
      expect(box.getAttribute("aria-checked"), `${label}: la spunta cambia subito`).not.toBe(before);
      await settle();
      expect(box.getAttribute("aria-checked"), `${label}: e torna indietro`).toBe(before);
    }
    world.fail = false;
    const hints = button(t("pane.menu.hints"));
    hints.click();
    await settle();
    expect(hints.getAttribute("aria-checked")).toBe("true");
    expect(world.writes).toEqual([["editor.hints", true]]);
  });

  it("Larghezza piena che la nota non accetta più rimette la spunta e lo dice", () => {
    const actions = pageActions([]);
    actions.run = (id: string) => {
      actions.runs.push(id);
      return false;
    };
    open(notePaneItems(menu({ actions })));
    const wide = button(t("pane.menu.wide"));
    wide.click();
    expect(wide.getAttribute("aria-checked")).toBe("false");
    expect(menuEl(), "il menu resta aperto").not.toBeNull();
    expect(world.notes).toEqual([[t("pane.menu.page_unwritable"), "info"]]);
  });

  it("Larghezza piena e Carattere si scrivono con le azioni della superficie, e dicono quello che c'è", () => {
    const actions = pageActions(["wide", "mono"]);
    const items = notePaneItems(menu({ actions }));
    const wide = items.find((item) => item.label === t("pane.menu.wide"))!;
    const font = items.find((item) => item.label === t("pane.menu.font"))!;
    expect(wide.checked).toBe(true);
    expect(font.description).toBe(t("pane.menu.font.mono"));
    const fonts = font.items as MenuItem[];
    expect(fonts.map((item) => [item.label, item.checked])).toEqual([
      [t("pane.menu.font.default"), false],
      [t("pane.menu.font.serif"), false],
      [t("pane.menu.font.sans"), false],
      [t("pane.menu.font.mono"), true],
    ]);
    wide.run!();
    fonts[1]!.run!();
    expect(actions.runs).toEqual(["markdown.page.wide", "markdown.page.font.serif"]);
    expect(world.notes).toEqual([[["Scritto: ", { code: "cssclasses: [serif]" }, ". Vale solo per questa nota."], "info"]]);
  });

  it("dove la nota non si riscrive, le due voci della pagina non ci sono", () => {
    const items = notePaneItems(menu({ actions: pageActions([], false) }));
    expect(labels(items)).not.toContain(t("pane.menu.wide"));
    expect(labels(items)).not.toContain(t("pane.menu.font"));
    // Concentrazione e Macchina da scrivere restano: non scrivono nella nota.
    expect(labels(items)).toContain(t("pane.menu.typewriter"));
    expect(items.find((item) => item.label === t("pane.menu.focus"))!.heading).toBe(true);
  });

  it("le chiavi ripetute nello stato sono quelle dei loro padroni", () => {
    expect(HINTS_KEY).toBe(HINTS_SETTING);
    expect(TYPEWRITER_KEY).toBe(EDITOR_TYPEWRITER_KEY);
  });

  it("porta zoom e adatta (larghezza, pagina) sotto «Pagina» (T11)", () => {
    const ran: string[] = [];
    let fit: "width" | "page" | null = "width";
    const paperFit = {
      offers: () => ["width", "page"] as const,
      current: () => fit,
      set: (next: "width" | "page" | null) => {
        fit = next;
      },
      subscribe: () => () => {},
    };
    const offered = (id: string, label: string): MenuItem[] => [{ label, run: () => { ran.push(id); } }];
    const page = pageZoomFitItems(paperFit, offered);
    const items = notePaneItems(menu({ page }));
    const sub = items.find((item) => item.label === t("finestra.status.page_menu"))!;
    expect(sub).toBeDefined();
    const children = sub.items as MenuItem[];
    expect(labels(children)).toEqual([
      t("menu.view.zoom_in"),
      t("menu.view.zoom_out"),
      t("menu.view.zoom_reset"),
      t("frame.status.fit.width"),
      t("frame.status.fit.page"),
    ]);
    expect(children[3]!.checked).toBe(true);
    expect(children[4]!.checked).toBe(false);
    children[0]!.run!();
    children[3]!.run!();
    expect(ran).toEqual(["shell.zoom.in"]);
    expect(fit).toBeNull();
  });
});
