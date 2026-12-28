// @vitest-environment happy-dom

// Una scheda che se ne va mentre un campo tiene del testo. La tabella: che campo
// è × che cosa risponde l'host × dove sta il campo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openPopover } from "../kit/popover";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { clearHistory, recentNotices } from "../ui/notify";
import type { Pane } from "./document-controller-state";
import { panes } from "./document-controller-state";
import { HELD_WAIT_MS, LEAVE_WAIT_MS } from "./document-session-held";
import { on } from "./store";
import { activateTab, activeTab, closePane, closeTab, defaultLayout, focusPane, goBack, layout, moveTabToPane, openIn, rename, reopenClosedTab, setLayout, setPaneLink, split } from "./layout";
import { behindHeld, coversHeld, leaveArea, leavesFor, leavesShown, leaving, newCoversHeld, openInAsked, takingFocus } from "./leave-pane";
import { declareField, declareUnsent, fieldsHold } from "./open-fields";

let life: Lifetime;
let pane: HTMLElement;
let other: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  life = openLifetime();
  pane = document.createElement("section");
  other = document.createElement("section");
  document.body.append(pane, other);
  clearHistory();
});
afterEach(() => {
  life.close();
  panes.clear();
  vi.useRealTimers();
  document.body.replaceChildren();
});

const said = (): string[] => recentNotices().map((each) => each.text).filter((text) => !text.startsWith("Non ho potuto ricordare"));
const fieldIn = (where: HTMLElement): HTMLInputElement => {
  const input = document.createElement("input");
  where.append(input);
  return input;
};

type Host = "risponde" | "rifiuta" | "tace";
/// Un campo che scrive da sé: `placed` dice dove sta, come fanno tutti tranne le Impostazioni.
function writer(where: HTMLElement, host: Host, placed = true): { input: HTMLInputElement; writes: string[] } {
  const input = fieldIn(where);
  const writes: string[] = [];
  let saved = "";
  let flying: Promise<void> | null = null;
  life.add(declareField({
    name: () => "Conti",
    holds: () => flying !== null || input.value !== saved,
    text: () => (flying ? null : input.value),
    mark: () => flying,
    ...(placed ? { at: () => input } : {}),
    commit: () => {
      if (flying) return flying;
      const text = input.value;
      writes.push(text);
      if (host === "rifiuta") throw new Error("il file è di sola lettura");
      if (host === "tace") return (flying = new Promise<void>(() => {}));
      return Promise.resolve().then(() => { saved = text; });
    },
  }));
  return { input, writes };
}

describe("un campo che scrive da sé", () => {
  it("host che risponde: scrive una volta e la scheda va", async () => {
    const { input, writes } = writer(pane, "risponde");
    input.value = "12";
    input.focus();
    expect(await leaveArea(pane)).toBe(true);
    expect(writes).toEqual(["12"]);
    expect(said()).toEqual([]);
  });

  it("host che rifiuta: la scheda resta, col fuoco nel campo e la ragione", async () => {
    const { input } = writer(pane, "rifiuta");
    input.value = "12";
    for (let i = 1; i <= 2; i++) {
      expect(await leaveArea(pane)).toBe(false);
      expect(document.activeElement).toBe(input);
      expect(said()[0]).toBe("La scheda resta aperta: Conti: il file è di sola lettura. Per lasciare il testo di prima premi Esc nel campo.");
    }
  });

  it("host che tace: lo dice, la seconda volta aspetta poco e va; intanto una seconda pressione non fa niente", async () => {
    const { input, writes } = writer(pane, "tace");
    input.value = "12";
    const first = leaveArea(pane);
    expect(await leaveArea(pane)).toBe(false);
    expect(said()).toEqual([]);
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
    expect(await first).toBe(false);
    expect(said()[0]).toContain("Chiudendo di nuovo");
    const second = leaveArea(pane);
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS);
    expect(await second).toBe(true);
    expect(writes).toEqual(["12"]);
  });

  it("chi lascia il riquadro e chi lascia il campo insieme scrivono una volta sola", async () => {
    const { input, writes } = writer(pane, "risponde");
    input.value = "12";
    const closing = leaveArea(pane);
    const inside = leaveArea(input, true);
    expect(await closing).toBe(true);
    expect(await inside).toBe(true);
    expect(writes).toEqual(["12"]);

    input.value = "13";
    const field = leaveArea(input);
    const whole = leaveArea(pane, true);
    expect(await field).toBe(true);
    expect(await whole).toBe(true);
    expect(writes).toEqual(["12", "13"]);
  });

  it("un altro campo che riceve lo stesso testo a chiusura iniziata si scrive anche lui", async () => {
    const first = writer(pane, "risponde");
    const input = fieldIn(pane);
    const writes: string[] = [];
    let saved = "";
    life.add(declareField({
      name: () => "Spese",
      holds: () => input.value !== saved,
      text: () => input.value,
      at: () => input,
      commit: () => { writes.push(input.value); saved = input.value; },
    }));
    first.input.value = "sì";
    const closing = leaveArea(pane);
    input.value = "sì";
    expect(await closing).toBe(true);
    expect([first.writes, writes]).toEqual([["sì"], ["sì"]]);
    expect(said()).toEqual([]);
  });

  it("un'apertura chiesta mentre si scrive aspetta il suo turno", async () => {
    const { input } = writer(pane, "risponde");
    input.value = "12";
    const closing = leaveArea(pane);
    const opening = leaveArea(pane, true);
    expect(await closing).toBe(true);
    expect(await opening).toBe(true);
  });
});

describe("un campo che aspetta un gesto", () => {
  const unsent = (input: HTMLInputElement): void => {
    life.add(declareUnsent({ name: () => "Risposta", field: () => input, holds: () => input.value !== "", gesture: "send" }));
  };

  it("ferma la scheda ogni volta, col fuoco e l'avviso; svuotato la lascia andare subito", async () => {
    const input = fieldIn(pane);
    unsent(input);
    input.value = "a metà";
    for (let i = 1; i <= 2; i++) {
      expect(await leaveArea(pane)).toBe(false);
      expect(document.activeElement).toBe(input);
    }
    expect(said()[0]).toBe("La scheda resta aperta: Risposta: il testo non è ancora inviato. Invialo, oppure premi Esc nel campo per lasciarlo.");
    input.value = "";
    expect(leaveArea(pane)).toBe(true);
  });

  it("in un riquadro nato dalla scheda conta, anche se l'ancora è stata ridisegnata", async () => {
    const anchor = document.createElement("button");
    pane.append(anchor);
    const input = document.createElement("input");
    openPopover({ anchor, content: input, label: "Scadenza", lifetime: life });
    unsent(input);
    input.value = "domani";
    anchor.remove();
    expect(leaveArea(other)).toBe(true);
    expect(await leaveArea(pane)).toBe(false);
  });

  it("uno che non dice dove sta (le Impostazioni) non è della scheda, nemmeno col fuoco lì", () => {
    const { input, writes } = writer(pane, "rifiuta", false);
    input.value = "12";
    input.focus();
    expect(leaveArea(pane)).toBe(true);
    expect(writes).toEqual([]);
    expect(fieldsHold()).toBe(true);
  });

  it("nell'altro riquadro non conta, nemmeno se scrive da sé", () => {
    unsent(Object.assign(fieldIn(other), { value: "a metà" }));
    const { input, writes } = writer(other, "tace");
    input.value = "12";
    expect(leaveArea(pane)).toBe(true);
    expect(writes).toEqual([]);
  });
});

it("un campo che scrive perdendo il fuoco e non si dichiara lo perde prima", () => {
  const input = fieldIn(pane);
  const blurred = vi.fn();
  input.addEventListener("blur", blurred);
  input.focus();
  expect(leaveArea(other)).toBe(true);
  expect(blurred).not.toHaveBeenCalled();
  expect(leaveArea(pane)).toBe(true);
  expect(blurred).toHaveBeenCalledTimes(1);
});

describe("un cambio della disposizione", () => {
  /// Il riquadro `id` come lo si vede: la sua scheda attiva, già disegnata.
  const draw = (id: string, root: HTMLElement): void => {
    const none = document.createElement("div");
    panes.set(id, { root, shown: activeTab(id), editorEl: none, viewEl: none } as unknown as Pane);
  };
  const unsent = (where: HTMLElement): HTMLInputElement => {
    const input = Object.assign(fieldIn(where), { value: "a metà" });
    life.add(declareUnsent({ name: () => "Risposta", field: () => input, holds: () => input.value !== "", gesture: "send" }));
    return input;
  };
  let a: string;
  let b: string;
  /// A mostra «due» (e ha «uno»), B mostra «tre»; il fuoco è in A.
  beforeEach(() => {
    setLayout(defaultLayout());
    a = layout.focus;
    openIn(a, "uno.md");
    openIn(a, "due.md");
    b = split(a, "row")!;
    openIn(b, "tre.md");
    focusPane(a);
    draw(a, pane);
    draw(b, other);
  });
  const tabs = (id: string): string[] => layout.panes[id]!.tabs.map((tab) => (tab.k === "doc" ? tab.doc : tab.k));

  it("chiede al riquadro in cui cambia la scheda, non a quello col fuoco", async () => {
    setPaneLink(a, "x");
    setPaneLink(b, "x");
    const input = unsent(other);
    expect(await leaving((l) => openIn(a, "quattro.md", l))).toBeNull();
    expect(tabs(a)).toEqual(["uno.md", "due.md"]);
    expect(document.activeElement).toBe(input);
    setPaneLink(b, null);
    expect(leaving((l) => (openIn(a, "quattro.md", l), "fatto"))).toBe("fatto");
    expect(tabs(a)).toContain("quattro.md");
  });

  it("se niente cambia non chiede e non toglie il fuoco", () => {
    const input = unsent(pane);
    input.focus();
    expect(leaving((l) => goBack(b, l))).toBe(false);
    expect(leaving((l) => activateTab(a, 1, l))).toBeUndefined();
    expect(leaving((l) => (moveTabToPane(a, 0, b, l), true))).toBe(true);
    expect(tabs(b)).toEqual(["tre.md", "uno.md"]);
    expect(document.activeElement).toBe(input);
    expect(said()).toEqual([]);
  });

  it("provare non tocca niente: né la disposizione, né le chiuse da riaprire, né chi ascolta", async () => {
    closeTab(a, 0);
    const before = JSON.stringify(layout);
    const input = unsent(pane);
    const heard = vi.fn();
    life.add(on("layout", heard));
    expect(await leaving((l) => reopenClosedTab(l))).toBeNull();
    expect(JSON.stringify(layout)).toBe(before);
    expect(heard).not.toHaveBeenCalled();
    input.value = "";
    expect(leaving((l) => reopenClosedTab(l))).toBe(true);
    expect(tabs(a)).toEqual(["uno.md", "due.md"]);
  });

  it("dopo un'attesa ritrova la scheda, spostata o rinominata, e una che non c'è più non ne chiude un'altra", async () => {
    const { input } = writer(pane, "risponde");
    openIn(a, "quattro.md");
    draw(a, pane);
    input.value = "12";
    const gone = leaving((l, at) => {
      const index = at(a, 2);
      if (index >= 0) closeTab(a, index, l);
      return index;
    });
    closeTab(a, 0);
    rename("quattro.md", "cinque.md");
    expect(await gone).toBe(1);
    expect(tabs(a)).toEqual(["due.md"]);

    openIn(a, "sei.md");
    draw(a, pane);
    input.value = "13";
    const again = leaving((_, at) => at(a, 1));
    // Un cambio che non toglie la scheda che si vede non aspetta.
    expect(again).toBe(1);
    const lost = leaving((l, at) => {
      const index = at(a, 1);
      if (index >= 0) closeTab(a, index, l);
      return index;
    });
    closeTab(a, 1);
    expect(await lost).toBe(-1);
    expect(tabs(a)).toEqual(["due.md"]);
  });

  it("dopo un'attesa chiede anche a un riquadro entrato intanto nel conto", async () => {
    const { input } = writer(pane, "risponde");
    input.value = "12";
    const held = unsent(other);
    const opening = leaving((l) => openIn(a, "quattro.md", l));
    setPaneLink(a, "x");
    setPaneLink(b, "x");
    expect(await opening).toBeNull();
    expect(document.activeElement).toBe(held);
    expect(tabs(a)).not.toContain("quattro.md");
  });

  it("un host che tace non si richiede all'infinito: la seconda volta va", async () => {
    const { input, writes } = writer(pane, "tace");
    input.value = "12";
    const first = leaving((l) => (closeTab(a, 1, l), true));
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
    expect(await first).toBeNull();
    const second = leaving((l) => (closeTab(a, 1, l), true));
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS);
    expect(await second).toBe(true);
    expect(writes).toEqual(["12"]);
    expect(tabs(a)).toEqual(["uno.md"]);
  });

  it("un comando che porta il fuoco altrove chiede al campo in cui si scrive; un clic e un campo senza fuoco no", async () => {
    const input = unsent(pane);
    const go = vi.fn(() => "andato");
    expect(takingFocus(go)).toBe("andato");
    expect(leaving((l) => focusPane(b, l), undefined, { command: true })).toBeUndefined();
    focusPane(a);
    input.focus();
    expect(leaving((l) => focusPane(b, l))).toBeUndefined();
    focusPane(a);
    expect(await leaving((l) => focusPane(b, l), undefined, { command: true })).toBeNull();
    expect(await takingFocus(go)).toBeNull();
    expect(go).toHaveBeenCalledTimes(1);
    expect(layout.focus).toBe(a);
    expect(document.activeElement).toBe(input);
    input.value = "";
    expect(takingFocus(go)).toBe("andato");
  });

  it("ciò che la shell rimette da sé sta dietro la scheda che tiene del testo", () => {
    const input = unsent(pane);
    const back = (l: typeof layout): void => { openIn(a, "uno.md", l); };
    expect(coversHeld(back)).toBe(true);
    expect(coversHeld((l) => openIn(b, "uno.md", l))).toBe(false);
    behindHeld(back);
    expect(activeTab(a)).toMatchObject({ doc: "due.md" });
    behindHeld((l) => openIn(b, "uno.md", l));
    expect(activeTab(b)).toMatchObject({ doc: "uno.md" });
    input.value = "";
    behindHeld(back);
    expect(activeTab(a)).toMatchObject({ doc: "uno.md" });
    expect(said()).toEqual([]);
  });

  it("un documento, o una nota ancora da creare, chiede al riquadro del gesto", async () => {
    const held = unsent(other);
    expect(leavesFor("quattro.md")).toBe(true);
    expect(leavesFor(null)).toBe(true);
    expect(newCoversHeld()).toBe(false);
    expect(await leavesFor("quattro.md", b)).toBe(false);
    expect(await leavesFor(null, b)).toBe(false);
    focusPane(b);
    expect(newCoversHeld()).toBe(true);
    // Ciò che si vede già non si copre, ma il campo col fuoco lo tiene.
    held.blur();
    expect(leavesFor("tre.md")).toBe(true);
    held.focus();
    expect(await leavesFor("tre.md")).toBe(false);
    expect(tabs(b)).toEqual(["tre.md"]);
  });

  it("si apre nel riquadro del gesto, e il fuoco resta dove si è andati; se non c'è più, lì", () => {
    focusPane(b);
    expect(openInAsked(a, "quattro.md", layout)).toBe(a);
    expect(layout.focus).toBe(b);
    expect(tabs(a)).toContain("quattro.md");
    closePane(a);
    expect(openInAsked(a, "cinque.md", layout)).toBe(b);
    expect(tabs(b)).toContain("cinque.md");
  });

  it("un riquadro che si chiude chiede, e un'altra modalità pure", async () => {
    unsent(other);
    expect(leavesShown(a)).toBe(true);
    expect(await leavesShown(b)).toBe(false);
    expect(await leaving((l) => closePane(b, l))).toBeNull();
    expect(leaving((l) => closePane(a, l))).toBe(true);
  });
});
