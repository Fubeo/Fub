// @vitest-environment happy-dom

// Un clic fuori da ciò in cui si è scritto senza confermare. La tabella: che
// cosa è aperto × che cosa c'è scritto × dove va il gesto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { declareField, declareUnsent } from "../state/open-fields";
import { openFrame } from "../ui/dialogs";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { clearHistory, recentNotices } from "../ui/notify";
import { openDialog } from "./dialog";
import { officePop, officePopOff } from "./office-bar/popover";
import { openPopover } from "./popover";
import { press } from "./testing";

let life: Lifetime;
let anchor: HTMLButtonElement;
let under: HTMLButtonElement;
const reached = vi.fn();

beforeEach(() => {
  life = openLifetime();
  anchor = document.createElement("button");
  under = document.createElement("button");
  for (const type of ["pointerdown", "mousedown", "click", "contextmenu"]) under.addEventListener(type, () => reached(type));
  document.body.append(anchor, under);
  anchor.focus();
  reached.mockClear();
  clearHistory();
});
afterEach(() => {
  officePopOff();
  life.close();
  document.querySelectorAll<HTMLElement>(".shell-dialog").forEach((each) => press(each, "Escape"));
  document.body.replaceChildren();
});

const input = (): HTMLInputElement => {
  const el = document.createElement("input");
  el.setAttribute("aria-label", "Indirizzo");
  el.value = "prima";
  return el;
};
const type = (field: HTMLInputElement, text: string): void => {
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
const said = (): string[] => recentNotices().map((each) => each.text);

/// Un gesto intero del puntatore, con gli eventi che il browser manda.
const click = (on: Element, right = false): void => {
  const at = { bubbles: true, cancelable: true, button: right ? 2 : 0, detail: 1 };
  on.dispatchEvent(new PointerEvent("pointerdown", at));
  if (on.dispatchEvent(new MouseEvent("mousedown", at)) && on instanceof HTMLElement && on.tabIndex >= 0) on.focus();
  on.dispatchEvent(new PointerEvent("pointerup", at));
  on.dispatchEvent(new MouseEvent("mouseup", at));
  on.dispatchEvent(new MouseEvent(right ? "contextmenu" : "click", at));
};

interface Opened {
  readonly root: HTMLElement;
  readonly field: HTMLInputElement;
  /// Dove si preme per dire «fuori».
  readonly outside: Element;
}

const inPopover = (typed: boolean): Opened => {
  const field = input();
  const popover = openPopover({ anchor, content: field, label: "Immagine", lifetime: life, ...(typed ? { typed: true as const } : {}) });
  return { root: popover.element, field, outside: under };
};
const inTray = (typed: boolean): Opened => {
  const field = input();
  const root = officePop(anchor, (el) => el.append(field), { label: "Stile", lifetime: life, ...(typed ? { typed: true as const } : {}) })!;
  return { root, field, outside: under };
};
const declared = (opened: Opened): Opened => {
  life.add(declareUnsent({
    name: () => "Collegamento",
    field: () => opened.field,
    holds: () => opened.field.value !== "prima",
    gesture: "send",
  }));
  return opened;
};

const SURFACES: readonly (readonly [string, () => Opened, string, string])[] = [
  ["un riquadro del kit", () => inPopover(true), "Immagine", "confermato"],
  ["un riquadro del kit col campo dichiarato", () => declared(inPopover(false)), "Collegamento", "inviato"],
  ["un riquadro del vassoio", () => inTray(true), "Stile", "confermato"],
  ["un riquadro del vassoio col campo dichiarato", () => declared(inTray(false)), "Collegamento", "inviato"],
  ["una finestra col velo", () => {
    const field = input();
    const frame = openFrame("Nuova nota", () => {});
    frame.box.append(field);
    return { root: frame.overlay, field, outside: frame.overlay };
  }, "Nuova nota", "confermato"],
  ["un dialogo del kit", () => {
    const field = input();
    const dialog = openDialog({
      title: "Tavola nuova", body: field, actions: [{ id: "ok", label: "Crea", value: "ok" }], dismissValue: "no", lifetime: life,
    });
    return { root: dialog.element, field, outside: dialog.element.parentElement! };
  }, "Tavola nuova", "confermato"],
];

describe.each(SURFACES)("%s", (_, open, name, state) => {
  it("col testo battuto resta a ogni clic fuori, col fuoco, l'avviso e il gesto consumato", async () => {
    const { root, field, outside } = open();
    type(field, "a metà");
    for (const right of [false, true]) {
      clearHistory();
      click(outside, right);
      await settle();
      expect(root.isConnected).toBe(true);
      expect(field.value).toBe("a metà");
      expect(document.activeElement).toBe(field);
      expect(said()).toEqual([expect.stringMatching(new RegExp(`^${name}: il testo non è ancora ${state}\\..*Esc nel campo per lasciarlo\\.$`))]);
      expect(reached).not.toHaveBeenCalled();
    }
  });

  it("Esc lo lascia subito, e i gesti dopo arrivano", async () => {
    const { root, field, outside } = open();
    type(field, "a metà");
    click(outside);
    press(field, "Escape");
    expect(root.isConnected).toBe(false);
    clearHistory();
    click(under);
    expect(reached.mock.calls.flat()).toEqual(["pointerdown", "mousedown", "click"]);
    expect(said()).toEqual([]);
  });

  it("senza testo, o col testo di prima, il clic fuori chiude come sempre", () => {
    const { root, field, outside } = open();
    type(field, "altro");
    type(field, "prima");
    click(outside);
    expect(root.isConnected).toBe(false);
    expect(said()).toEqual([]);
    if (outside === under) expect(reached.mock.calls.flat()).toEqual(["pointerdown", "mousedown", "click"]);
  });
});

describe.each([["del kit", inPopover], ["del vassoio", inTray]] as const)("un riquadro %s", (_, open) => {
  it("Tab dal bordo e il fuoco portato altrove tornano nel campo", async () => {
    const { root, field } = open(true);
    type(field, "a metà");
    press(field, "Tab");
    expect(root.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(said()).toHaveLength(1);
    under.focus();
    await settle();
    expect(root.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
  });

  it("chi conferma può portare il fuoco altrove prima che il testo sia preso", async () => {
    const { root, field } = open(true);
    type(field, "a metà");
    under.focus();
    field.value = "prima";
    await settle();
    expect(root.isConnected).toBe(false);
    expect(document.activeElement).toBe(under);
    expect(said()).toEqual([]);
  });

  it("un avviso si preme e una finestra sopra tiene il fuoco, col riquadro ancora lì", async () => {
    const { root, field } = open(true);
    type(field, "a metà");
    const toasts = document.createElement("div");
    toasts.className = "toast-stack";
    const dismiss = document.createElement("button");
    const pressed = vi.fn();
    dismiss.addEventListener("click", pressed);
    toasts.append(dismiss);
    document.body.append(toasts);
    click(dismiss);
    await settle();
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(root.isConnected).toBe(true);
    field.focus();
    const frame = openFrame("Comandi", () => {}, false);
    const search = input();
    frame.box.append(search);
    search.focus();
    await settle();
    expect(root.isConnected).toBe(true);
    expect(document.activeElement).toBe(search);
    expect(said()).toEqual([]);
    // La finestra risponde al puntatore, e il suo velo la chiude: il riquadro sta
    // sotto, e resta.
    const inside = document.createElement("button");
    inside.addEventListener("click", pressed);
    frame.box.append(inside);
    pressed.mockClear();
    click(inside);
    expect(pressed).toHaveBeenCalledTimes(1);
    frame.close();
    const dialog = openDialog({ title: "Sicuro?", body: input(), actions: [], dismissValue: "no", lifetime: life });
    click(document.querySelector(".kit-dialog-scrim")!);
    expect(await dialog.result).toBe("no");
    expect(root.isConnected).toBe(true);
    expect(field.value).toBe("a metà");
    expect(said()).toEqual([]);
  });

  it("un campo che scrive da sé non lo tiene aperto", () => {
    const { root, field } = open(false);
    life.add(declareField({ name: () => "Titolo", holds: () => true, text: () => field.value, commit: () => {}, at: () => field }));
    type(field, "a metà");
    click(under);
    expect(root.isConnected).toBe(false);
  });
});

describe("gli altri motivi di chiusura", () => {
  it("l'ancora tolta: resta finché tiene del testo, poi se ne va", () => {
    const { root, field } = inPopover(true);
    type(field, "a metà");
    anchor.remove();
    window.dispatchEvent(new Event("resize"));
    expect(root.isConnected).toBe(true);
    field.value = "prima";
    window.dispatchEvent(new Event("resize"));
    expect(root.isConnected).toBe(false);
  });

  it("un riquadro nato da un altro: tiene aperto anche quello", () => {
    const inner = document.createElement("button");
    const outer = openPopover({ anchor, content: inner, label: "Fuori", lifetime: life });
    const field = input();
    const nested = openPopover({ anchor: inner, content: field, label: "Dentro", typed: true, lifetime: life });
    type(field, "a metà");
    click(under);
    expect([outer.closed, nested.closed]).toEqual([false, false]);
    expect(said()).toHaveLength(1);
    expect(said()[0]).toContain("Dentro: ");
  });

  it("un altro riquadro del vassoio non prende il posto di quello che tiene del testo", () => {
    const { root, field } = inTray(true);
    type(field, "a metà");
    expect(officePop(under, () => {}, { label: "Altro" })).toBeNull();
    expect(root.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(said()).toHaveLength(1);
  });

  it("la finestra che cambia misura non chiude quello del vassoio", () => {
    const { root, field } = inTray(true);
    type(field, "a metà");
    field.blur();
    window.dispatchEvent(new Event("resize"));
    expect(root.isConnected).toBe(true);
  });

  it("un modulo che è una ricerca si chiude come sempre", () => {
    const field = input();
    const frame = openFrame("Cerca", () => {}, false);
    frame.box.append(field);
    type(field, "parola");
    click(frame.overlay);
    expect(said()).toEqual([]);
    expect(frame.overlay.hasAttribute("data-leaving") || !frame.overlay.isConnected).toBe(true);
  });
});
