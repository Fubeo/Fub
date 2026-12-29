// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { calls, vaults, flushing, outcome, delivered, saved, asked, notices } = vi.hoisted(() => ({
  asked: { during: () => {} },
  notices: [] as string[],
  calls: [] as Array<{ id: string; args: Record<string, unknown>; mode: string }>,
  vaults: [] as unknown[],
  flushing: { during: () => {} },
  outcome: { value: null as unknown },
  delivered: [] as string[],
  saved: [] as Array<{ title: string; target: unknown }>,
}));
vi.mock("../host/ipc", () => ({
  api: {
    invokeCommand: async (id: string, args: Record<string, unknown>, mode: string, vault?: string) => {
      calls.push({ id, args, mode });
      vaults.push(vault);
      return outcome.value;
    },
  },
}));
vi.mock("../ui/palette", () => ({
  planLines: (plan: { docs: string[] }) => plan.docs.map((doc) => `${doc}: 1 modifica`),
  deliverOutcome: async (_outcome: unknown, _host: unknown, id: string) => void delivered.push(id),
}));
vi.mock("../state/palette-host", () => ({
  paletteHost: { onEffect: () => {}, notify: () => {}, flushPendingSave: async () => (flushing.during(), [] as string[]) },
}));
vi.mock("../state/bookmarks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/bookmarks")>()),
  addBookmark: async (title: string, target: unknown) => (saved.push({ title, target }), { id: "b1" }),
}));
vi.mock("../ui/dialogs", () => ({ promptText: async () => (asked.during(), "Le mie note") }));
vi.mock("../ui/notify", () => ({ notify: (text: string) => void notices.push(text) }));

import { t } from "../i18n/strings";
import { enterVaultVisit, leaveVaultVisit, state } from "../state/store";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { mountSearchTools, type Replacement, type SearchTools } from "./search-tools";

const PLAN = {
  notify: null,
  undo: null,
  effect: { kind: "plan", summary: "2 sostituzioni in 1 nota", docs: ["a.md"], edits: [] },
};

let life: Lifetime;
let tools: SearchTools;
let reruns = 0;
let target: Replacement;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find((b) => b.textContent === text);
  if (!found) throw new Error(`manca il pulsante «${text}»`);
  return found;
}

beforeEach(() => {
  document.body.innerHTML = `<aside><input id="search-input" value="foo" /></aside>`;
  calls.length = 0;
  delivered.length = 0;
  saved.length = 0;
  reruns = 0;
  outcome.value = PLAN;
  target = { find: "foo", docs: ["a.md"], wholeWord: false };
  life = openLifetime();
  tools = mountSearchTools(life, {
    input: document.querySelector<HTMLInputElement>("#search-input")!,
    rerun: () => void reruns++,
    replacement: async () => target,
  });
});

afterEach(() => life.close());

describe("le opzioni", () => {
  it("un interruttore preme, rilancia la ricerca e lo dice a chi legge", () => {
    const aa = button("Aa");
    expect(aa.getAttribute("aria-pressed")).toBe("false");
    aa.click();
    expect(aa.getAttribute("aria-pressed")).toBe("true");
    expect(tools.options().caseSensitive).toBe(true);
    expect(reruns).toBe(1);
    aa.click();
    expect(tools.options().caseSensitive).toBe(false);
  });

  it("ogni interruttore ha un nome completo, non solo il glifo", () => {
    for (const glyph of ["Aa", "ab|", ".*", "~"]) {
      expect(button(glyph).getAttribute("aria-label")?.length).toBeGreaterThan(3);
    }
  });

  it("stanno dietro «Opzioni», che dice quante ne sono accese", () => {
    const toggle = button("Opzioni");
    const group = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(group.hidden).toBe(true);
    expect(group.contains(button("Aa"))).toBe(true);
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(group.hidden).toBe(false);
    button("Aa").click();
    button(".*").click();
    expect(toggle.textContent).toBe("Opzioni · 2");
    toggle.click();
    expect(group.hidden).toBe(true);
  });

  it("reset le spegne tutte", () => {
    button(".*").click();
    tools.reset();
    expect(tools.options().regex).toBe(false);
    expect(button(".*").getAttribute("aria-pressed")).toBe("false");
  });
});

describe("sostituisci", () => {
  function open(): HTMLInputElement {
    button("Sostituisci").click();
    const field = document.querySelector<HTMLInputElement>("#search-replace-input")!;
    field.value = "bar";
    return field;
  }

  it("si apre con aria-expanded e il campo ha la sua etichetta", () => {
    const toggle = button("Sostituisci");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    open();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector("label[for='search-replace-input']")).not.toBeNull();
  });

  it("l'anteprima chiede il piano in dry_run, e non scrive niente", async () => {
    open();
    button("Anteprima…").click();
    await settle();
    expect(calls).toEqual([
      { id: "vault.replace", args: { find: "foo", replace: "bar", docs: ["a.md"] }, mode: "dry_run" },
    ]);
    expect(document.querySelector(".search-replace-plan")?.textContent).toContain("2 sostituzioni in 1 nota");
    expect(document.querySelector(".search-replace-docs")?.textContent).toContain("a.md");
  });

  it("«Applica» riusa gli argomenti del piano letto, anche se la casella è cambiata", async () => {
    const field = open();
    button("Anteprima…").click();
    await settle();
    // Il campo è cambiato dopo l'anteprima: il piano non vale più, «Applica» sparisce.
    field.value = "baz";
    field.dispatchEvent(new Event("input"));
    expect([...document.querySelectorAll("button")].some((b) => b.textContent === "Applica")).toBe(false);
    button("Anteprima…").click();
    await settle();
    button("Applica").click();
    await settle();
    const last = calls[calls.length - 1]!;
    expect(last.mode).toBe("apply");
    expect(last.args).toMatchObject({ find: "foo", replace: "baz" });
    expect(delivered).toEqual(["vault.replace"]);
    expect(reruns).toBe(1);
  });

  it("«Applica» nomina il vault dell'anteprima, e non scrive in quello aperto intanto", async () => {
    enterVaultVisit("/A");
    try {
      open();
      button("Anteprima…").click();
      await settle();
      button("Applica").click();
      await settle();
      expect(calls[calls.length - 1]!.mode).toBe("apply");
      expect(vaults[vaults.length - 1]).toBe("/A");

      button("Anteprima…").click();
      await settle();
      calls.length = 0;
      flushing.during = () => { leaveVaultVisit(); enterVaultVisit("/B"); };
      button("Applica").click();
      await settle();
      expect(calls).toEqual([]);
    } finally {
      flushing.during = () => {};
      state.vaultRoot = "";
    }
  });

  it("whole_word parte solo se la parola intera è accesa", async () => {
    target = { find: "foo", docs: ["a.md"], wholeWord: true };
    open();
    button("Anteprima…").click();
    await settle();
    expect(calls[0]!.args).toMatchObject({ whole_word: true });
  });

  it("dice quante note trovate restano com'erano, e perché", async () => {
    target = { find: "foo", docs: ["a.md", "Foo.md", "FOO.md"], wholeWord: false };
    open();
    button("Anteprima…").click();
    await settle();
    expect(document.querySelector(".search-replace-plan")?.textContent).toContain("Altre 2 note trovate restano come sono");
    target = { find: "foo", docs: ["a.md"], wholeWord: false };
    button("Anteprima…").click();
    await settle();
    expect(document.querySelector(".search-replace-plan")?.textContent).not.toContain("com");
  });

  it("una query che non è testo semplice lo dice e non chiede niente", async () => {
    target = { reason: "not_text" };
    open();
    button("Anteprima…").click();
    await settle();
    expect(calls).toEqual([]);
    expect(document.querySelector(".search-replace-note")?.textContent).toContain("testo semplice");
  });

  it("nessuna nota da modificare: niente «Applica»", async () => {
    outcome.value = { ...PLAN, effect: { kind: "plan", summary: "0", docs: [], edits: [] } };
    open();
    button("Anteprima…").click();
    await settle();
    expect([...document.querySelectorAll("button")].some((b) => b.textContent === "Applica")).toBe(false);
    expect(document.querySelector(".search-replace-note")?.textContent).toContain("Niente da sostituire");
  });

  it("«Annulla» scarta il piano", async () => {
    open();
    button("Anteprima…").click();
    await settle();
    button("Annulla").click();
    expect(document.querySelector(".search-replace-plan")?.children.length).toBe(0);
  });
});

describe("salva ricerca", () => {
  it("la salva come segnalibro di ricerca col nome scelto", async () => {
    button("Salva ricerca").click();
    await settle();
    expect(saved).toEqual([{ title: "Le mie note", target: { k: "search", query: "foo" } }]);
  });

  it("con l'espressione regolare accesa la salva fra barre, come la barra la rilegge", async () => {
    button(".*").click();
    button("Salva ricerca").click();
    await settle();
    expect(saved).toEqual([{ title: "Le mie note", target: { k: "search", query: "/foo/" } }]);
  });

  it("se nel frattempo il vault è cambiato non la salva nell'altro, e lo dice", async () => {
    state.vaultRoot = "/A";
    asked.during = () => { state.vaultRoot = "/B"; };
    notices.length = 0;
    try {
      button("Salva ricerca").click();
      await settle();
      expect(saved).toEqual([]);
      expect(notices).toEqual([t("bookmarks.vault_changed")]);
    } finally {
      asked.during = () => {};
      state.vaultRoot = "";
    }
  });
});
