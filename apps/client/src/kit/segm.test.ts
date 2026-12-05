// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createManualDriver, setMotionDriver } from "../moto/driver";
import { setMotionPreference } from "../moto/level";
import { openLifetime } from "../ui/lifetime";
import { createSegm } from "./segm";

function box(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

describe("createSegm", () => {
  afterEach(() => {
    setMotionDriver(null);
    setMotionPreference("system");
    document.body.innerHTML = "";
  });

  it("costruisce un radiogroup con thumb, frecce e cambio valore", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const life = openLifetime();
    const onChange = vi.fn();
    const segm = createSegm({
      label: "Luce",
      choices: [
        { value: "light", label: "Giorno" },
        { value: "dark", label: "Notte" },
        { value: "auto", label: "Sistema" },
      ],
      value: "light",
      onChange,
      lifetime: life,
    });
    document.body.append(segm.element);

    const thumb = segm.element.querySelector<HTMLElement>("i.thumb")!;
    const buttons = [...segm.element.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
    expect(segm.element.getAttribute("role")).toBe("radiogroup");
    expect(segm.element.getAttribute("aria-label")).toBe("Luce");
    expect(buttons).toHaveLength(3);
    expect(buttons[0]!.getAttribute("aria-checked")).toBe("true");
    expect(buttons[0]!.tabIndex).toBe(0);
    expect(buttons[1]!.tabIndex).toBe(-1);

    vi.spyOn(segm.element, "getBoundingClientRect").mockReturnValue(box(0, 0, 200, 28));
    vi.spyOn(buttons[0]!, "getBoundingClientRect").mockReturnValue(box(2, 2, 60, 24));
    vi.spyOn(buttons[1]!, "getBoundingClientRect").mockReturnValue(box(64, 2, 60, 24));
    vi.spyOn(buttons[2]!, "getBoundingClientRect").mockReturnValue(box(126, 2, 70, 24));

    segm.set("light", false);
    expect(thumb.style.opacity).toBe("1");
    expect(thumb.style.transform).toBe("translate(2px, 2px)");

    // Frecce: ArrowRight sposta la scelta e il fuoco.
    buttons[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(segm.value()).toBe("dark");
    expect(onChange).toHaveBeenCalledWith("dark");
    expect(buttons[1]!.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(buttons[1]);

    // End / Home
    buttons[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(segm.value()).toBe("auto");
    buttons[2]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(segm.value()).toBe("light");

    life.close();
  });

  it("regge una scelta sola e un valore che non è nell'elenco", () => {
    const life = openLifetime();
    const onChange = vi.fn();
    const single = createSegm({
      label: "Unica",
      choices: [{ value: "a", label: "Solo A" }],
      value: "a",
      onChange,
      lifetime: life,
    });
    document.body.append(single.element);
    const [only] = single.element.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
    only!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(single.value()).toBe("a");
    expect(onChange).not.toHaveBeenCalled();

    const unknown = createSegm({
      label: "Sconosciuta",
      choices: [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
      ],
      value: "inesistente",
      onChange,
      lifetime: life,
    });
    document.body.append(unknown.element);
    const btns = [...unknown.element.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
    expect(btns.every((b) => b.getAttribute("aria-checked") === "false")).toBe(true);
    expect(btns[0]!.tabIndex).toBe(0);
    expect(unknown.element.querySelector<HTMLElement>("i.thumb")!.style.opacity).toBe("0");

    life.close();
  });
});
