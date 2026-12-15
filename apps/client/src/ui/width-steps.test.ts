// @vitest-environment happy-dom

// Le soglie di larghezza del riquadro e del foglio (`width-steps.ts`): quali
// scrive l'osservatore, e che la pelle non ne usi una che lui non scrive.
import { afterEach, describe, expect, it, vi } from "vitest";
import { STEPS_ABOVE, STEPS_BELOW, followWidthSteps, unfollowWidthSteps, widthSteps } from "./width-steps";

const sheets = import.meta.glob("/src/**/*.css", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("le soglie di una larghezza", () => {
  it("«sotto» comprende la soglia stessa, come max-width", () => {
    const { below } = widthSteps(560, 16);
    expect(below.split(" ")).toContain("560px");
    expect(below.split(" ")).not.toContain("540px");
  });

  it("«sopra» comprende la soglia stessa, come min-width", () => {
    expect(widthSteps(941, 16).above).toBe("941px");
    expect(widthSteps(940.5, 16).above).toBe("");
    expect(widthSteps(1400, 16).above).toBe("941px 1181px");
  });

  it("le soglie in rem seguono il carattere della radice", () => {
    expect(widthSteps(700, 20).below.split(" ")).toContain("40rem");
    expect(widthSteps(700, 16).below.split(" ")).not.toContain("40rem");
  });
});

describe("l'osservatore", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("scrive le soglie e non riscrive un valore uguale", () => {
    let notify: ((entries: ResizeObserverEntry[]) => void) | null = null;
    const observed: Element[] = [];
    let disconnected = 0;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: (entries: ResizeObserverEntry[]) => void) {
        notify = callback;
      }
      observe(element: Element): void {
        observed.push(element);
      }
      unobserve(element: Element): void {
        observed.splice(observed.indexOf(element), 1);
      }
      disconnect(): void {
        disconnected += 1;
      }
    });
    const pane = document.createElement("div");
    document.body.append(pane);
    followWidthSteps(pane);
    followWidthSteps(pane);
    // Il riquadro, una volta sola, e il righello largo 1rem.
    expect(observed.filter((each) => each === pane)).toHaveLength(1);
    expect(observed).toHaveLength(2);

    const entry = (width: number) => [{ target: pane, contentRect: { width } }] as unknown as ResizeObserverEntry[];
    notify!(entry(500));
    expect(pane.dataset.sotto).toBe(widthSteps(500, 16).below);
    expect(pane.dataset.sopra).toBe("");

    const writes: string[] = [];
    new MutationObserver((records) => writes.push(...records.map((each) => each.attributeName ?? ""))).observe(pane, { attributes: true });
    notify!(entry(505));
    notify!(entry(1000));
    return Promise.resolve().then(() => {
      // 500 e 505 passano le stesse soglie: si scrive solo a 1000.
      expect(writes.sort()).toEqual(["data-sopra", "data-sotto"]);
      expect(pane.dataset.sopra).toBe("941px");
      // Nascosto misura zero: le soglie restano quelle di prima.
      notify!(entry(0));
      expect(pane.dataset.sopra).toBe("941px");
      // Il carattere della radice cambia (un tema): il righello lo nota, e le
      // soglie in rem si ricalcolano senza che il riquadro cambi larghezza.
      notify!(entry(600));
      expect(pane.dataset.sotto!.split(" ")).toContain("40rem");
      document.documentElement.style.fontSize = "13px";
      const ruler = observed.find((each) => each !== pane)!;
      notify!([{ target: ruler, contentRect: { width: 13 } }] as unknown as ResizeObserverEntry[]);
      expect(pane.dataset.sotto!.split(" ")).not.toContain("40rem");
      document.documentElement.style.fontSize = "";
      // Tolto da nascosto non riceve notifiche: chi lo toglie lo lascia.
      unfollowWidthSteps(pane);
      expect(observed).not.toContain(pane);
      // Era l'ultimo seguito: l'osservatore si stacca e il righello esce.
      expect(disconnected).toBe(1);
      expect(ruler.isConnected).toBe(false);
      pane.remove();
    });
  });
});

describe("la pelle e le soglie", () => {
  const css = Object.entries(sheets).map(([path, text]) => [path, text.replace(/\/\*[\s\S]*?\*\//g, "")] as const);

  it("non torna una domanda sul riquadro o sul foglio", () => {
    const left = css.filter(([, text]) => /@container\s+(pane|sheet)\s*\(/.test(text)).map(([path]) => path);
    expect(left).toEqual([]);
  });

  it("ogni soglia letta dalla pelle la scrive l'osservatore", () => {
    const used = new Set<string>();
    for (const [, text] of css) {
      for (const match of text.matchAll(/data-(sotto|sopra)~="([^"]+)"/g)) used.add(`${match[1]} ${match[2]}`);
    }
    const known = new Set([...STEPS_BELOW.map((step) => `sotto ${step}`), ...STEPS_ABOVE.map((step) => `sopra ${step}`)]);
    expect([...used].filter((step) => !known.has(step))).toEqual([]);
    expect(used.size).toBeGreaterThan(0);
  });
});
