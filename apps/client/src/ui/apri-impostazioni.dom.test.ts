// @vitest-environment happy-dom
//
// «Apri le Impostazioni» di un pannello (la Cronologia col versioning spento)
// manda l'intento `fub.settings.open` con la chiave di una riga. Le
// Impostazioni sono della shell comune, montata uguale sul desktop e sul
// telefono: su tutte e due il bottone deve aprirle sulla sezione di quella
// riga, mai restare senza risposta.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";
import type { SettingEntry } from "../host/contract";
import type { Teardown } from "./lifetime";
import { waiter } from "../test-wait";

vi.setConfig({ testTimeout: 30_000 });

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

vi.mock("../host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => now().onClose(first, onFailure),
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("../host/dialog", () => ({
  confirm: () => Promise.resolve(true),
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

const { createFakeHost } = await import("../host/fake");
const desktopHtml = (await import("../../index.html?raw")).default;
const mobileHtml = (await import("../../mobile.html?raw")).default;

/// La riga del versioning come la scrive `fub-host`, spenta.
const VERSIONING: SettingEntry = {
  spec: {
    key: "versioning.enabled",
    label: "Versioning",
    description: "Tiene uno storico delle modifiche di ogni nota, con ripristino.",
    group: "Vault",
    scope: "vault",
    kind: { kind: "toggle", default: true },
    program_writable: true,
  },
  value: false,
  source: "vault",
};

const waitFor = waiter(5000);
let stop: Teardown | null = null;

async function quiet(): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  }
}

function mountBody(html: string): void {
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html);
  if (!body) throw new Error("la pagina non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
}

/// La shell desktop, come la avvia `main.ts`.
async function startDesktop(): Promise<void> {
  vi.resetModules();
  box.host = createFakeHost({ file: { "Benvenuto.md": "# Benvenuto\n" }, settings: [VERSIONING] });
  mountBody(desktopHtml);
  stop = await (await import("../main")).startup;
  await quiet();
}

/// La shell del telefono, come la avvia `entrypoints/mobile.ts`: la shell
/// dichiarata prima di importare quella comune, poi la cornice mobile.
async function startPhone(): Promise<void> {
  vi.resetModules();
  box.host = createFakeHost({ file: { "Benvenuto.md": "# Benvenuto\n" }, settings: [VERSIONING] });
  mountBody(mobileHtml);
  const { declareShell } = await import("../platform/capabilities");
  const { MOBILE_SHELL } = await import("../shells/mobile/index");
  declareShell(MOBILE_SHELL);
  const { composeScrittoioMobile } = await import("../shells/scrittoio/mobile/compose");
  stop = await composeScrittoioMobile();
  await quiet();
}

const panel = () => document.getElementById("settings-panel")!;

async function openFromIntent(key: string): Promise<void> {
  const { applyIntent, SETTINGS_OPEN_NS } = await import("./intents");
  await applyIntent({ kind: "custom", ns: SETTINGS_OPEN_NS, payload: { key } });
  await waitFor("le Impostazioni si aprono", () => !panel().hidden);
  await quiet();
}

/// La sezione che contiene la riga `key`.
const sectionOf = (key: string) =>
  document.querySelector<HTMLElement>(`[data-setting-key="${CSS.escape(key)}"]`)?.closest<HTMLElement>(".settings-section") ?? null;

beforeEach(() => {
  stop?.();
  stop = null;
  document.body.innerHTML = "";
  delete document.documentElement.dataset.clientShell;
  localStorage.clear();
});

afterEach(() => {
  stop?.();
  stop = null;
  vi.restoreAllMocks();
});

describe.each([
  ["sul desktop", startDesktop, "desktop"],
  ["sul telefono", startPhone, "mobile"],
] as const)("«Apri le Impostazioni» %s", (_where, start, shell) => {
  it("apre le Impostazioni sulla sezione della riga, col fuoco sul suo titolo", async () => {
    await start();
    expect(document.documentElement.dataset.clientShell).toBe(shell);
    expect(panel().hidden).toBe(true);
    await openFromIntent("versioning.enabled");
    const section = sectionOf("versioning.enabled");
    expect(section, "la riga del versioning è nelle Impostazioni").not.toBeNull();
    expect(document.activeElement).toBe(section!.querySelector(".settings-section-title"));
    // La colonna segna la pagina della riga (l'indice «In questa pagina» non c'è più).
    const current = panel().querySelector<HTMLElement>('.settings-tab[aria-selected="true"]');
    expect(current?.dataset.settingsPage).toBe("copie");
  });

  it("una riga che non c'è apre comunque le Impostazioni", async () => {
    await start();
    await openFromIntent("componente.spento");
    expect(panel().hidden).toBe(false);
    expect(panel().contains(document.activeElement)).toBe(true);
  });
});
