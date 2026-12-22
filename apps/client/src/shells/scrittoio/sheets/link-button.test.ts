// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../../ui/views", () => ({ unmountViewFromPane: vi.fn() }));
/// Chi ascolta la lingua, per avvisarlo come fa `strings.ts` quando cambia.
const languageListeners = vi.hoisted(() => new Set<() => void>());
vi.mock("../../../i18n/strings", async (original) => ({
  ...(await original<typeof import("../../../i18n/strings")>()),
  onLanguage: (listener: () => void) => {
    languageListeners.add(listener);
    return () => languageListeners.delete(listener);
  },
}));
import type { SurfaceScrollLink } from "../../../editors/core/registry";
import {
  linkScrolls,
  resetScrollLinkStateForTests,
  scrollMates,
  setPanesLinkModeForTests,
} from "../../../state/document-controller-commands";
import { panes } from "../../../state/document-controller-state";
import { defaultLayout, layout, openIn, setLayout, split } from "../../../state/layout";
import { emit } from "../../../state/store";
import { openLifetime } from "../../../ui/lifetime";
import { chainMenuItems } from "../../../panels/pane-chain";
import { mountStrings, t } from "../../../i18n/strings";
import { mountLinkButton } from "./link-button";

function fakeSurface() {
  const scrollLink: SurfaceScrollLink = {
    point: () => ({ offset: 12, top: 0 }),
    follow: () => {},
    onScroll: () => () => {},
  };
  return { scrollLink } as never;
}

describe("link-button (T14)", () => {
  afterEach(() => {
    resetScrollLinkStateForTests();
    panes.clear();
    setLayout(defaultLayout());
    document.body.innerHTML = "";
  });

  it("mounts .lk-btn inside .ph-r and toggles scroll-link on click", () => {
    const panesEl = document.createElement("div");
    panesEl.id = "panes";
    panesEl.innerHTML = `
      <section class="pane" data-pane="p0"><div class="ph-r"></div></section>
      <section class="pane" data-pane="p1"><div class="ph-r"></div></section>
    `;
    document.body.append(panesEl);

    setLayout(defaultLayout());
    const p0 = layout.focus;
    openIn(p0, "doc.md");
    const p1 = split(p0, "row")!;
    openIn(p1, "doc.md");
    panesEl.querySelectorAll<HTMLElement>(".pane")[0]!.dataset.pane = p0;
    panesEl.querySelectorAll<HTMLElement>(".pane")[1]!.dataset.pane = p1;

    panes.set(p0, { id: p0, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);

    const life = openLifetime();
    mountLinkButton(life);

    setPanesLinkModeForTests("chain");
    linkScrolls();

    const btn = panesEl.querySelector<HTMLButtonElement>(`.pane[data-pane="${p0}"] .lk-btn`);
    expect(btn).not.toBeNull();
    expect(btn!.hidden).toBe(false);
    // La catena è una figura, non il suo codice scritto come testo.
    expect(btn!.querySelector("svg")?.getAttribute("data-icon")).toBe("link");
    expect(btn!.textContent).toBe("");
    expect(btn!.getAttribute("aria-pressed")).toBe("false");

    btn!.click();
    expect(scrollMates(p0)).toEqual([p1]);
    expect(btn!.getAttribute("aria-pressed")).toBe("true");

    life.close();
    expect(panesEl.querySelector(".lk-btn")).toBeNull();
  });

  it("sta prima della figura della modalità e sparisce su una versione di prima", () => {
    const panesEl = document.createElement("div");
    panesEl.id = "panes";
    panesEl.innerHTML = `
      <section class="pane"><div class="ph-r"><button class="mode-btn"></button></div></section>
      <section class="pane"><div class="ph-r"></div></section>
    `;
    document.body.append(panesEl);
    setLayout(defaultLayout());
    const p0 = layout.focus;
    openIn(p0, "doc.md");
    const p1 = split(p0, "row")!;
    openIn(p1, "doc.md");
    const [el0, el1] = [...panesEl.querySelectorAll<HTMLElement>(".pane")];
    el0!.dataset.pane = p0;
    el1!.dataset.pane = p1;
    panes.set(p0, { id: p0, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);

    const life = openLifetime();
    mountLinkButton(life);
    setPanesLinkModeForTests("chain");
    linkScrolls();

    const btn = el0!.querySelector<HTMLButtonElement>(".lk-btn")!;
    expect(btn.nextElementSibling?.classList.contains("mode-btn")).toBe(true);
    expect(btn.hidden).toBe(false);

    el0!.classList.add("is-version-preview");
    emit("version-preview");
    expect(btn.hidden).toBe(true);
    el0!.classList.remove("is-version-preview");
    emit("version-preview");
    expect(btn.hidden).toBe(false);

    life.close();
  });

  /// La stessa nota in due riquadri, il secondo annidato in una divisione
  /// (non è figlio diretto di `#panes`) e ancora senza testata, com'è quando la
  /// vista ha fatto la struttura e non ha ancora disegnato.
  function twoPanes() {
    const panesEl = document.createElement("div");
    panesEl.id = "panes";
    panesEl.innerHTML = `
      <section class="pane"><header class="pane-head"><div class="ph-r"><button data-pane-menu></button></div></header></section>
      <div class="split"><section class="pane"></section></div>
    `;
    document.body.append(panesEl);
    setLayout(defaultLayout());
    const p0 = layout.focus;
    openIn(p0, "doc.md");
    const p1 = split(p0, "row")!;
    openIn(p1, "doc.md");
    const [el0, el1] = [...panesEl.querySelectorAll<HTMLElement>(".pane")] as [HTMLElement, HTMLElement];
    el0.dataset.pane = p0;
    el1.dataset.pane = p1;
    panes.set(p0, { id: p0, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);
    const chain = (el: HTMLElement) => el.querySelector<HTMLButtonElement>(".lk-btn");
    return { p0, p1, el0, el1, chain };
  }

  it("c'è in ogni riquadro della nota, anche in quello la cui testata nasce dopo, e se ne va quando la nota non è più condivisa", () => {
    const { p1, el0, el1, chain } = twoPanes();
    const life = openLifetime();
    mountLinkButton(life);
    setPanesLinkModeForTests("chain");
    el1.innerHTML = '<header class="pane-head"><div class="ph-r"><button data-pane-menu></button></div></header>';
    linkScrolls();
    expect(chain(el0)?.hidden).toBe(false);
    expect(chain(el1)?.hidden).toBe(false);

    // La testata rifatta da capo porta via il pulsante: se ne mette uno nuovo.
    el1.innerHTML = '<header class="pane-head"><div class="ph-r"><button data-pane-menu></button></div></header>';
    linkScrolls();
    expect(el1.querySelectorAll(".lk-btn")).toHaveLength(1);

    panes.set(p1, { id: p1, shown: { k: "doc", doc: "altra.md" }, surface: fakeSurface() } as never);
    linkScrolls();
    expect(chain(el0)?.hidden).toBe(true);
    expect(chain(el1)?.hidden).toBe(true);
    life.close();
  });

  it("nel riquadro stretto passa nel menu «…», che dice se i riquadri scorrono insieme", async () => {
    const { p0, p1, el0, chain } = twoPanes();
    const life = openLifetime();
    mountLinkButton(life);
    setPanesLinkModeForTests("chain");
    linkScrolls();
    const menu = el0.querySelector<HTMLElement>("[data-pane-menu]")!;
    expect(chainMenuItems(p0, el0)).toEqual([]);

    el0.dataset.sotto = "240px 350px";
    await Promise.resolve();
    expect(chain(el0)?.hidden).toBe(true);
    expect(menu.dataset.hasActive).toBeUndefined();
    const [item] = chainMenuItems(p0, el0);
    expect([item?.label, item?.choice, item?.checked]).toEqual([t("legato.chain.unlinked"), "checkbox", false]);

    void item!.run!();
    expect(scrollMates(p0)).toEqual([p1]);
    expect(chainMenuItems(p0, el0)[0]?.checked).toBe(true);
    expect(menu.dataset.hasActive).toBe("true");
    expect(menu.getAttribute("aria-description")).toBe(t("legato.chain.linked_state"));

    // Riallargato, la catena torna al suo posto e il segno se ne va.
    el0.dataset.sotto = "350px";
    await Promise.resolve();
    expect(chain(el0)?.hidden).toBe(false);
    expect(menu.dataset.hasActive).toBeUndefined();
    expect(menu.hasAttribute("aria-description")).toBe(false);
    expect(chainMenuItems(p0, el0)).toEqual([]);
    life.close();
  });

  it("ha nome e stato dalla nascita, anche nascosta o piegata nel menu", async () => {
    const { p0, p1, el0, chain } = twoPanes();
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "altra.md" }, surface: fakeSurface() } as never);
    const life = openLifetime();
    mountLinkButton(life);
    const named = () => [chain(el0)?.hidden, chain(el0)?.getAttribute("aria-label"), chain(el0)?.getAttribute("aria-pressed")];
    // La nota è in un riquadro solo: nascosta, ma non senza nome.
    expect(named()).toEqual([true, t("legato.chain.unlinked"), "false"]);

    // Piegata nel menu, segue lo stato come quando si vede.
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);
    setPanesLinkModeForTests("chain");
    el0.dataset.sotto = "240px 350px";
    linkScrolls();
    expect(named()).toEqual([true, t("legato.chain.unlinked"), "false"]);
    void chainMenuItems(p0, el0)[0]!.run!();
    expect(named()).toEqual([true, t("legato.chain.linked"), "true"]);

    // Cambia la lingua: il nome la segue anche da nascosta.
    const before = t("legato.chain.linked");
    localStorage.setItem("fub.locale.language", "en");
    const stopStrings = mountStrings(() => {});
    for (const listener of [...languageListeners]) listener();
    expect(t("legato.chain.linked")).not.toBe(before);
    expect(named()).toEqual([true, t("legato.chain.linked"), "true"]);
    stopStrings();
    localStorage.removeItem("fub.locale.language");
    mountStrings(() => {})();
    life.close();
  });
});
