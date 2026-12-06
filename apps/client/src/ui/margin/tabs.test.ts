// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLifetime } from "../lifetime";
import { currentTab, defaultLayout, type MarginLayout } from "./model";
import { mountMarginTabs } from "./tabs";

describe("ui/margin/tabs (T10)", () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement("div");
    container.id = "mtabs";
    container.className = "segm mtabs";
    container.setAttribute("role", "tablist");
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  it("renders ctx and vault tab groups, thumb glider, switches tabs on click, and edits inline on second click", () => {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      setLayout: (next) => {
        layout = next;
        tabs.sync("nota", currentTab(layout, "nota"), true);
      },
      getFileGroup: () => "nota",
    });

    tabs.sync("nota", currentTab(layout, "nota"), false);
    expect(container.querySelector(".thumb")).not.toBeNull();
    expect(container.querySelectorAll('.mgroup[data-g="ctx"] .mtab[data-mtab]')).toHaveLength(3);
    expect(container.querySelectorAll('.mgroup[data-g="vault"] .mtab[data-mtab]')).toHaveLength(2);

    // Clic su n2 la seleziona.
    container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n2"]')!.click();
    expect(layout.last.nota).toBe("n2");

    // Secondo clic sulla scheda attiva (non Vault) apre la modifica sul posto.
    container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n2"]')!.click();
    const input = container.querySelector<HTMLInputElement>(".mtab.editing .mtab-in")!;
    expect(input).not.toBeNull();
    input.value = "Riferimenti";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(layout.tabs.find((x) => x.id === "n2")?.name).toBe("Riferimenti");

    // Navigazione da tastiera con ArrowRight passa a n3.
    const n2Btn = container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n2"]')!;
    n2Btn.focus();
    n2Btn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(layout.last.nota).toBe("n3");

    // Riordino con Ctrl+Shift+ArrowLeft sposta n3 prima di n2.
    const n3Btn = container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n3"]')!;
    n3Btn.focus();
    n3Btn.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    expect(layout.tabs.filter((x) => x.group === "nota").map((x) => x.id)).toEqual(["n1", "n3", "n2"]);

    life.close();
  });
});
