// @vitest-environment happy-dom
// Il moto del margine, dal gesto alla fine: la barra vera (`buildMargin`) su
// un layout finto che sente le animazioni, col tempo in mano alla prova.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../host/ipc";
import { createManualDriver, setMotionDriver, type ManualDriver } from "../../moto/driver";
import { setMotionPreference } from "../../moto/level";
import * as layoutState from "../../state/layout";
import { closeContextMenu } from "../menu";
import { notify } from "../notify";
import { defaultLayout, MARGIN_KEY, type MarginLayout } from "./model";
import { buildMargin, type MarginHandle } from "./render";

vi.mock("../notify", async (original) => ({ ...(await original<typeof import("../notify")>()), notify: vi.fn() }));

/// Quanto è alto ogni riquadro quando mostra tutto il contenuto.
const CONTENT: Record<string, number> = { outline: 160, history: 500, backlinks: 200, properties: 420, calendar: 240, tasks: 180 };
const STACK = 900;
const VIEWS = Object.keys(CONTENT);

interface Played {
  readonly el: Element;
  readonly frames: Keyframe[];
  readonly duration: number;
  time: number;
  live: boolean;
}
let played: Played[] = [];
const alive = (el?: Element) => played.filter((p) => p.live && (!el || p.el === el));

/// Il valore di `name` che si vede: quello della corsa viva, se c'è.
function shown(el: Element, name: "height" | "width"): number | null {
  const run = alive(el).find((p) => p.frames[0]![name] !== undefined);
  if (!run) return null;
  const at = Math.min(run.frames.length - 1, (run.time / run.duration) * (run.frames.length - 1));
  const [a, b] = [run.frames[Math.floor(at)]!, run.frames[Math.ceil(at)]!].map((f) => parseFloat(String(f[name])));
  return a! + (b! - a!) * (at % 1);
}
function heightOf(el: HTMLElement): number {
  if (!el.classList.contains("box") || el.hidden) return 0;
  const inline = parseFloat(el.style.height);
  const now = shown(el, "height");
  if (now !== null) return now;
  if (Number.isFinite(inline)) return inline;
  if (el.dataset.h === "px") return parseFloat(el.style.getPropertyValue("--h"));
  if (el.dataset.h === "fit") return CONTENT[el.dataset.box ?? ""] ?? 0;
  // A filo: lo spazio che resta, diviso se per un attimo ce n'è più d'uno.
  const all = [...el.parentElement!.querySelectorAll<HTMLElement>(":scope > .box:not([hidden])")];
  const free = (x: HTMLElement) => x.dataset.h !== "px" && x.dataset.h !== "fit" && !x.style.height && shown(x, "height") === null;
  const taken = all.reduce((sum, x) => sum + (free(x) ? 0 : heightOf(x)), 8 * all.length);
  return Math.max(76, (STACK - taken) / all.filter(free).length);
}
function widthOf(el: HTMLElement): number {
  if (!el.classList.contains("mtab")) return 0;
  if (el.classList.contains("editing")) return 60;
  return shown(el, "width") ?? (el.getAttribute("aria-selected") === "true" && el.closest('[data-g="ctx"]') ? 90 : 28);
}

const last = <T>(items: readonly T[]): T => items[items.length - 1]!;

describe("ui/margin: il moto", () => {
  let pane: HTMLElement;
  let stack: HTMLElement;
  let driver: ManualDriver;
  let handle: MarginHandle;
  let doc: ReturnType<typeof vi.spyOn>;
  let views: HTMLElement[];
  const animate = Element.prototype.animate;

  beforeEach(() => {
    played = [];
    Element.prototype.animate = function (this: Element, frames: unknown, timing: unknown) {
      const run: Played = { el: this, frames: frames as Keyframe[], duration: (timing as { duration: number }).duration, time: 0, live: true };
      played.push(run);
      return {
        pause: () => {},
        cancel: () => (run.live = false),
        get currentTime() {
          return run.time;
        },
        set currentTime(time: number) {
          run.time = time;
        },
        finished: new Promise(() => {}),
      } as unknown as Animation;
    };
    driver = createManualDriver();
    setMotionDriver(driver);
    vi.mocked(notify).mockClear();
    vi.spyOn(api, "viewState").mockResolvedValue(null);
    vi.spyOn(api, "setViewState").mockResolvedValue(undefined);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return heightOf(this);
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return widthOf(this);
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
    doc = vi.spyOn(layoutState, "activeDoc").mockReturnValue("Nota.md") as never;
    pane = document.createElement("aside");
    pane.id = "right-pane";
    stack = document.createElement("div");
    stack.id = "views-right";
    pane.append(stack);
    document.body.append(pane);
    views = VIEWS.map((id) => {
      const panel = document.createElement("section");
      panel.className = "declared-view-panel";
      panel.dataset.viewId = id;
      panel.dataset.follows = id === "calendar" || id === "tasks" ? "" : "document";
      panel.innerHTML = `<h2 class="panel-title" data-icon="outline">${id}</h2><div class="declared-view"><button id="b-${id}">x</button></div>`;
      stack.append(panel);
      return panel;
    });
    handle = build();
  });

  afterEach(() => {
    closeContextMenu();
    handle.teardown();
    driver.advance(3000);
    setMotionDriver(null);
    setMotionPreference("system");
    pane.remove();
    vi.restoreAllMocks();
    Element.prototype.animate = animate;
  });

  const build = () => buildMargin({ pane, stack, panels: views, surfacePanels: [], onShown: () => {} });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
  const box = (id: string) => stack.querySelector<HTMLElement>(`[data-box="${id}"]`)!;
  const ghosts = () => [...stack.querySelectorAll<HTMLElement>(":scope > .box[inert]")];
  const visible = () => [...stack.querySelectorAll<HTMLElement>(":scope > .box[data-box]:not([hidden])")].map((el) => el.dataset.box);
  const tab = (id: string) => pane.querySelector<HTMLElement>(`.mtab[data-mtab="${id}"]`)!;
  const item = (text: string) => [...document.querySelectorAll<HTMLElement>(".context-menu [role^=menuitem]")].find((x) => x.textContent?.includes(text))!;
  const more = (id: string, text: string) => {
    box(id).querySelector<HTMLElement>(".box-more")!.click();
    item(text).click();
  };
  const plus = (text: string) => {
    pane.querySelector<HTMLElement>('[data-act="box-add"]')!.click();
    item(text).click();
    closeContextMenu();
  };
  const key = (id: string, k: string) =>
    box(id).querySelector(".box-size")!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  const value = (id: string) => box(id).querySelector(".box-size")!.getAttribute("aria-valuenow");
  const undo = () => (vi.mocked(notify).mock.lastCall![2] as { run: () => void }).run();
  /** La disposizione salvata, dopo l'attesa della scrittura. */
  const saved = async (): Promise<MarginLayout> => {
    await new Promise((r) => setTimeout(r, 300));
    return last(vi.mocked(api.setViewState).mock.calls.filter(([k]) => k === MARGIN_KEY))[1] as MarginLayout;
  };
  const heights = (layout: MarginLayout) => Object.fromEntries(layout.tabs.find((x) => x.id === "n1")!.boxes.map((b) => [b.view, b.h]));
  const clean = () => {
    // Il titolo che si accende (`flashBox`) non è una corsa del margine.
    expect(alive().filter((p) => p.el.closest("#right-pane") && !p.el.matches(".box-t"))).toEqual([]);
    expect(ghosts()).toEqual([]);
    for (const el of views) expect([el.style.height, el.style.flex]).toEqual(["", ""]);
  };

  it("un'altezza che cambia corre con la molla, e chi è a filo le va dietro; alla fine non resta niente", async () => {
    await settle();
    expect(heightOf(box("history"))).toBe(STACK - 160 - 16);
    key("outline", "Home");
    const [run] = alive(box("outline"));
    expect(run!.frames[0]).toMatchObject({ height: "160px", flex: "0 0 auto" });
    expect(last(run!.frames)).toMatchObject({ height: "76px" });
    expect(run!.duration).toBeGreaterThan(300);
    expect(alive(box("history"))[0]!.frames[0]!.height).toBe("724px");
    expect(box("outline").style.getPropertyValue("--h")).toBe("76px");
    driver.advance(100);
    expect(heightOf(box("outline"))).toBeLessThan(159);
    expect(heightOf(box("outline"))).toBeGreaterThan(80);
    driver.advance(2000);
    clean();
    expect(heightOf(box("outline"))).toBe(76);
  });

  it("due frecce a metà corsa sommano due passi interi, e la seconda riparte da dove si vede", async () => {
    await settle();
    key("outline", "ArrowDown");
    driver.advance(50);
    const seen = heightOf(box("outline"));
    expect(seen).toBeLessThan(176);
    key("outline", "ArrowDown");
    expect(alive(box("outline"))).toHaveLength(1);
    expect(parseFloat(String(alive(box("outline"))[0]!.frames[0]!.height))).toBeCloseTo(seen, 3);
    expect(value("outline")).toBe("192");
    expect(heights(await saved())).toEqual({ outline: 192, history: "fill" });
  });

  it("chi era a filo prende l'altezza a riposo, non quella a metà di una corsa", async () => {
    await settle();
    key("outline", "Home");
    driver.advance(50);
    more("outline", "A filo del fondo");
    expect(heights(await saved())).toEqual({ outline: "fill", history: STACK - 76 - 16 });
  });

  it("un riquadro nuovo entra crescendo e va in vista; uno lungo nasce già a 240", async () => {
    await settle();
    const seen = vi.fn();
    box("properties").scrollIntoView = seen;
    plus("properties");
    const el = box("properties");
    const runs = alive(el);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.frames[0]).toMatchObject({ height: "0px", opacity: 0, overflow: "hidden" });
    expect(last(runs[0]!.frames)).toMatchObject({ height: "240px", opacity: 1 });
    await frame();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenLastCalledWith({ block: "nearest", behavior: "smooth" });
    driver.advance(2000);
    expect(seen).toHaveBeenCalledTimes(2);
    clean();
    // La maniglia di chi è a filo dice l'altezza vera, non quella a metà.
    expect(value("history")).toBe(String(STACK - 160 - 240 - 24));
  });

  it("un riquadro tolto lascia la disposizione subito; esce una sua immagine, che non prende fuoco né clic", async () => {
    await settle();
    more("outline", "Togli dalla scheda");
    expect(visible()).toEqual(["history"]);
    const [ghost] = ghosts();
    expect(ghost!.getAttribute("aria-hidden")).toBe("true");
    expect(ghost!.dataset.box).toBeUndefined();
    expect(ghost!.querySelector("[id]")).toBeNull();
    expect(ghost!.previousElementSibling).toBe(box("outline"));
    expect(alive(ghost)[0]!.frames[0]).toMatchObject({ height: "160px", opacity: 1, marginBottom: "0px" });
    expect(last(alive(ghost)[0]!.frames)).toMatchObject({ height: "0px", opacity: 0, marginBottom: "-8px" });
    expect(value("history")).toBe(String(STACK - 8));
    driver.advance(100);
    // Un clic sull'immagine non toglie una seconda volta.
    ghost!.querySelector<HTMLElement>(".box-more")!.click();
    expect(vi.mocked(notify)).toHaveBeenCalledTimes(1);
    driver.advance(2000);
    clean();
    expect(visible()).toEqual(["history"]);
  });

  it("«Annulla» a metà dell'uscita rimette il riquadro al suo posto, senza la sua immagine", async () => {
    await settle();
    more("outline", "Togli dalla scheda");
    driver.advance(100);
    undo();
    expect(visible()).toEqual(["outline", "history"]);
    clean();
    expect(heights(await saved())).toEqual({ outline: "fit", history: "fill" });
  });

  it("rimesso mentre esce riparte da dov'era; tolto mentre entra, anche", async () => {
    await settle();
    plus("outline");
    driver.advance(100);
    const [ghost] = ghosts();
    const left = heightOf(ghost!);
    expect(left).toBeLessThan(160);
    plus("outline");
    expect(ghosts()).toEqual([]);
    expect(parseFloat(String(alive(box("outline"))[0]!.frames[0]!.height))).toBeCloseTo(left, 3);
    driver.advance(50);
    const grown = heightOf(box("outline"));
    plus("outline");
    expect(ghosts()).toHaveLength(1);
    expect(parseFloat(String(alive(ghosts()[0])[0]!.frames[0]!.height))).toBeCloseTo(grown, 3);
    expect(alive(box("outline"))).toEqual([]);
    driver.advance(2000);
    clean();
  });

  it("cambiare nota, cambiare scheda o smontare la barra a metà corsa non lascia niente", async () => {
    await settle();
    const start = () => {
      plus("backlinks");
      plus("outline");
      driver.advance(50);
      expect(alive(box("backlinks")).length + ghosts().length).toBeGreaterThan(0);
    };
    start();
    doc.mockReturnValue("Altra.md" as never);
    handle.open("history");
    clean();
    start();
    tab("n3").click();
    expect(ghosts()).toEqual([]);
    expect(alive(box("backlinks"))).toEqual([]);
    tab("n1").click();
    start();
    handle.teardown();
    clean();
    handle = build();
    clean();
  });

  it("un ridisegno non fa partire niente", async () => {
    await settle();
    await frame();
    played = [];
    handle.open("history");
    handle.open("outline");
    await frame();
    expect(alive().filter((p) => p.frames.some((f) => f.height !== undefined || f.width !== undefined))).toEqual([]);
  });

  it("spostare un riquadro accende per 900 ms la scheda d'arrivo", async () => {
    await settle();
    more("outline", "Legami");
    expect(visible()).toEqual(["history"]);
    expect(ghosts()).toHaveLength(1);
    const [flash] = alive(tab("n2"));
    expect(flash!.duration).toBe(900);
    expect(flash!.frames[0]).toEqual({ color: "var(--accent)" });
    driver.advance(2000);
    clean();
  });

  it("mentre si trascina le altezze stanno ferme, la scheda sotto dice dove va, ed Esc rimette tutto", async () => {
    await settle();
    tab("n2").getBoundingClientRect = () => new DOMRect(500, 0, 40, 24);
    const head = box("outline").querySelector(".box-h")!;
    head.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 10, clientY: 100 }));
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 510, clientY: 10 }));
    expect(box("history").style.height).toBe("724px");
    expect(box("history").style.flex).toBe("0 0 auto");
    expect(document.querySelector(".fub-lift-tags .to")?.textContent).toBe("Sposta in «Legami»");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(views.every((el) => el.style.height === "" && el.style.flex === "")).toBe(true);
    expect(visible()).toEqual(["outline", "history"]);
  });

  it("smontata la barra mentre si trascina, le altezze non restano ferme", async () => {
    await settle();
    const head = box("outline").querySelector(".box-h")!;
    head.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 10, clientY: 100 }));
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 10, clientY: 140 }));
    expect(box("history").style.height).toBe("724px");
    handle.teardown();
    expect(box("history").style.height).toBe("");
    window.dispatchEvent(new PointerEvent("pointerup"));
  });

  it("scegliendo una scheda le larghezze si danno il cambio sui bottoni nuovi, dopo una misura sola", async () => {
    await settle();
    await frame();
    played = [];
    tab("n2").click();
    expect(alive(tab("n2"))).toEqual([]);
    await frame();
    const width = (id: string) => alive(tab(id)).filter((p) => p.frames[0]!.width).map((p) => [p.frames[0]!.width, last(p.frames).width]);
    // L'inchiostro cambia in 90 ms, dalla scelta di prima a quella di adesso.
    const ink = (id: string) => alive(tab(id)).filter((p) => p.frames[0]!.color).map((p) => [p.frames[0]!.color, p.duration]);
    expect(ink("n1")).toEqual([["var(--text)", 90]]);
    expect(ink("n2")).toEqual([["var(--muted)", 90]]);
    expect(ink("n3")).toEqual([]);
    expect(width("n1")).toEqual([["90px", "28px"]]);
    expect(width("n2")).toEqual([["28px", "90px"]]);
    expect(width("v1")).toEqual([]);
    driver.advance(80);
    const seen = widthOf(tab("n2"));
    tab("n3").click();
    await frame();
    expect(parseFloat(width("n2")[0]![0] as string)).toBeCloseTo(seen, 3);
    driver.advance(2000);
    expect(tab("n2").style.width).toBe("");
    clean();
  });

  it("una scheda nuova del Vault nasce con la figura del Vault, una del file col foglio", async () => {
    await settle();
    plus("Nuova scheda del Vault");
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    plus("Nuova scheda del Vault");
    const layout = await saved();
    expect(layout.tabs.filter((x) => x.name === "Nuova scheda").every((x) => x.icon === "vault" && x.group === "vault")).toBe(true);
    expect(defaultLayout().tabs.some((x) => x.icon === "vault")).toBe(false);
  });

  it("aprendo il nome di una scheda la luce scorre dalla scheda al campo", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return new DOMRect(0, 0, widthOf(this as HTMLElement), 24);
    });
    await settle();
    tab("n2").click();
    await frame();
    driver.advance(2000);
    const thumb = pane.querySelector<HTMLElement>(".thumb")!;
    expect(thumb.style.width).toBe("90px");
    tab("n2").click();
    expect(pane.querySelector(".mtab.editing")).not.toBeNull();
    // Parte larga come la scheda e arriva stretta come il campo.
    expect(thumb.style.width).toBe("60px");
    expect(thumb.style.transform).toContain("scale(1.5,");
    driver.advance(2000);
    expect(thumb.style.transform).not.toContain("scale");
  });

  it("le figure si aprono con una dissolvenza di 90 ms", async () => {
    await settle();
    tab("n1").click();
    pane.querySelector<HTMLElement>(".mtab-ico")!.click();
    const pick = document.querySelector<HTMLElement>(".icon-pick")!;
    const [run] = alive(pick);
    expect(run!.duration).toBe(90);
    expect(run!.frames[0]).toMatchObject({ opacity: 0 });
    pane.querySelector<HTMLElement>(".mtab-ico")!.click();
    expect(alive(pick)).toEqual([]);
  });

  it("col moto ridotto non parte niente, e la disposizione finale è la stessa", async () => {
    await settle();
    setMotionPreference("reduced");
    played = [];
    const seen = vi.fn();
    box("properties").scrollIntoView = seen;
    plus("properties");
    await frame();
    key("outline", "Home");
    more("outline", "Legami");
    tab("n2").click();
    tab("n1").click();
    plus("backlinks");
    plus("backlinks");
    await frame();
    expect(played).toEqual([]);
    expect(ghosts()).toEqual([]);
    expect(visible()).toEqual(["history", "properties"]);
    expect(seen).toHaveBeenCalledWith({ block: "nearest", behavior: "auto" });
    expect(heights(await saved())).toEqual({ history: "fill", properties: 240 });
  });
});
