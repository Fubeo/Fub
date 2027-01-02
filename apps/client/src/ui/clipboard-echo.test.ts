// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dropClipboardEchoes } from "./clipboard-echo";
import { openLifetime, type Lifetime } from "./lifetime";

/// Appunti finti di un evento: ciò che chi ascolta ci ha scritto.
function clipboard(): { data: DataTransfer; held: Map<string, string> } {
  const held = new Map<string, string>();
  const data = { setData: (type: string, value: string) => void held.set(type, value) } as unknown as DataTransfer;
  return { data, held };
}

describe("l'eco di copia e taglia di WebKitGTK", () => {
  let life: Lifetime;
  let sheet: HTMLElement;
  let now: number;

  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    life = openLifetime();
    dropClipboardEchoes(life);
    sheet = document.createElement("div");
    document.body.append(sheet);
  });
  afterEach(() => {
    life.close();
    sheet.remove();
    vi.restoreAllMocks();
  });

  const send = (type: "copy" | "cut"): { event: Event; held: Map<string, string> } => {
    const { data, held } = clipboard();
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    sheet.dispatchEvent(event);
    return { event, held };
  };

  it("un taglio solo per tasto, e gli appunti tengono ciò che ha tagliato", () => {
    const lines = ["uno", "due", "tre"];
    sheet.addEventListener("cut", (event) => {
      event.preventDefault();
      // Chi ferma l'evento non toglie all'eco ciò che ha scritto.
      event.stopPropagation();
      event.clipboardData?.setData("text/plain", lines.shift() ?? "");
    });
    send("cut");
    now += 70;
    const echo = send("cut");
    expect(lines).toEqual(["due", "tre"]);
    expect(echo.event.defaultPrevented).toBe(true);
    expect([...echo.held]).toEqual([["text/plain", "uno"]]);
  });

  it("una copia che scrive da sé più tardi non si vede gli appunti svuotati", () => {
    const copy = vi.fn((event: Event) => event.preventDefault());
    sheet.addEventListener("copy", copy);
    send("copy");
    now += 2;
    const echo = send("copy");
    expect(copy).toHaveBeenCalledTimes(1);
    // Preso senza dati, il browser svuoterebbe gli appunti.
    expect(echo.event.defaultPrevented).toBe(false);
  });

  it("due gesti veri restano due, anche ravvicinati", () => {
    const cut = vi.fn((event: Event) => event.preventDefault());
    sheet.addEventListener("cut", cut);
    send("cut");
    now += 30;
    sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "x", ctrlKey: true, bubbles: true }));
    send("cut");
    sheet.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    send("cut");
    now += 600;
    send("cut");
    expect(cut).toHaveBeenCalledTimes(4);
  });

  it("copia e taglia diversi, e una copia non presa, passano", () => {
    const copy = vi.fn();
    const cut = vi.fn((event: Event) => event.preventDefault());
    sheet.addEventListener("copy", copy);
    sheet.addEventListener("cut", cut);
    send("copy");
    send("copy");
    send("cut");
    expect(copy).toHaveBeenCalledTimes(2);
    expect(cut).toHaveBeenCalledTimes(1);
  });

  it("a vita chiusa non ferma più niente", () => {
    life.close();
    const cut = vi.fn((event: Event) => event.preventDefault());
    sheet.addEventListener("cut", cut);
    send("cut");
    send("cut");
    expect(cut).toHaveBeenCalledTimes(2);
  });
});
