// @vitest-environment happy-dom
//
// Chi firma commenti e revisioni dei documenti ricchi (UX-6401): il nome di
// Impostazioni › Profilo riempie il campo Autore; senza un nome «Commenta» e
// «Registra le modifiche» non partono e il pannello dice accanto al campo
// che cosa manca; il primo nome scritto resta nel profilo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/strings";
import { RichEngine } from "./engine";
import { parseProjection, type Block } from "./projection";
import { mountRichSide, type RichSide } from "./side";
import { forgetReviewAuthor } from "./signer";

const store = vi.hoisted(() => ({ name: "", saved: [] as [string, unknown][], fail: false }));
vi.mock("../../host/query", () => ({
  settings: async () => [{ spec: { key: "profile.name" }, value: store.name }],
}));
vi.mock("../../host/ipc", () => ({
  api: {
    setSetting: async (key: string, value: unknown) => {
      if (store.fail) throw new Error("disco pieno");
      store.saved.push([key, value]);
      if (key === "profile.name") store.name = String(value);
    },
  },
}));

let engines: RichEngine[] = [];
let sides: RichSide[] = [];
beforeEach(() => {
  store.name = "";
  store.saved = [];
  store.fail = false;
  forgetReviewAuthor();
});
afterEach(() => {
  for (const side of sides) side.destroy();
  for (const engine of engines) engine.destroy();
  sides = [];
  engines = [];
  document.body.replaceChildren();
});

const para = (c: unknown[]): Block => ({ t: "para", role: { kind: "body" }, c }) as Block;

function engine(): RichEngine {
  const parent = document.createElement("div");
  document.body.append(parent);
  const made = new RichEngine(parent, { label: () => "documento", onChange: () => {}, onSelectionChange: () => {} });
  made.setDoc(JSON.stringify({ format: "fub-rich", version: 1, blocks: [para([{ t: "text", x: "Testo da commentare qui." }])] }));
  engines.push(made);
  return made;
}

function side(e: RichEngine) {
  const host = document.createElement("div");
  document.body.append(host);
  const mounted = new Set<string>();
  const made = mountRichSide(e, { review: true }, (viewId) => {
    if (mounted.has(viewId)) return;
    mounted.add(viewId);
    made.panels.find((panel) => panel.id === viewId)!.mount(host);
  });
  sides.push(made);
  return { panel: made, host };
}

const field = (host: HTMLElement, label: string) =>
  document.getElementById([...host.querySelectorAll("label")].find((l) => l.textContent === label)!.htmlFor) as HTMLInputElement;
const listed = (e: RichEngine) => parseProjection(e.getDoc()).comments ?? [];
const alertOf = (host: HTMLElement) => host.querySelector<HTMLElement>('.rich-strip-panel-note[role="alert"]:not([hidden])');
/// Le promesse della lettura e della scrittura del profilo.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/// Il commento da scrivere sulla prima parola, col testo già scritto.
async function composing(e: RichEngine, host: HTMLElement, panel: RichSide): Promise<HTMLTextAreaElement> {
  await settle();
  e.select(1, 6);
  expect(panel.show("comments", "compose")).toBe(true);
  const text = field(host, t("rich.comment.text"));
  text.value = "Da rivedere.";
  return text as unknown as HTMLTextAreaElement;
}

describe("chi firma i commenti", () => {
  it("senza autore «Commenta» non crea niente e dice accanto al pulsante che cosa manca; col nome crea e lo ricorda", async () => {
    const e = engine();
    const { panel, host } = side(e);
    const text = await composing(e, host, panel);
    const author = field(host, t("rich.comment.author"));
    expect(author.value).toBe("");
    text.form!.requestSubmit();
    expect(listed(e)).toEqual([]);
    const said = alertOf(host);
    expect(said?.textContent).toBe(t("rich.comment.need_author"));
    // Sta fra il campo e il pulsante, e il campo lo nomina.
    expect(said!.nextElementSibling?.querySelector("button")?.textContent).toBe(t("rich.comment.apply"));
    expect(author.getAttribute("aria-invalid")).toBe("true");
    expect(author.getAttribute("aria-describedby")).toBe(said!.id);
    expect(document.activeElement).toBe(author);
    author.value = "Bea";
    author.dispatchEvent(new Event("input"));
    expect(alertOf(host)).toBeNull();
    expect(author.hasAttribute("aria-invalid")).toBe(false);
    text.form!.requestSubmit();
    expect(listed(e).map((c) => [c.by, c.text])).toEqual([["Bea", "Da rivedere."]]);
    await settle();
    expect(store.saved).toEqual([["profile.name", "Bea"]]);
  });

  it("il nome del profilo riempie il campo e firma; un nome già nel profilo non si sovrascrive", async () => {
    store.name = "Anna Bianchi";
    const e = engine();
    const { panel, host } = side(e);
    const text = await composing(e, host, panel);
    expect(field(host, t("rich.comment.author")).value).toBe("Anna Bianchi");
    text.form!.requestSubmit();
    expect(listed(e).map((c) => c.by)).toEqual(["Anna Bianchi"]);
    await settle();
    expect(store.saved).toEqual([]);
  });

  it("senza testo «Commenta» dice che manca il testo, e il browser non ferma l'invio da sé", async () => {
    store.name = "Anna Bianchi";
    const e = engine();
    const { panel, host } = side(e);
    const text = await composing(e, host, panel);
    text.value = "";
    // Con un campo obbligatorio vuoto, il controllo del browser fermava
    // l'invio senza dire niente: il modulo lo lascia alla scheda.
    expect(text.form!.noValidate).toBe(true);
    text.form!.requestSubmit();
    expect(listed(e)).toEqual([]);
    expect(alertOf(host)?.textContent).toBe(t("rich.comment.need_text"));
    expect(document.activeElement).toBe(text);
    text.value = "Ecco.";
    text.dispatchEvent(new Event("input"));
    expect(alertOf(host)).toBeNull();
  });

  it("una scrittura del profilo che non riesce non disfa il commento", async () => {
    store.fail = true;
    const e = engine();
    const { panel, host } = side(e);
    const text = await composing(e, host, panel);
    const author = field(host, t("rich.comment.author"));
    author.value = "Bea";
    author.dispatchEvent(new Event("input"));
    text.form!.requestSubmit();
    await settle();
    expect(listed(e).map((c) => c.by)).toEqual(["Bea"]);
    expect(store.saved).toEqual([]);
  });
});

describe("chi firma le revisioni", () => {
  it("senza autore l'interruttore resta spento e dice che cosa manca; col nome si accende e il nome resta", async () => {
    const e = engine();
    const { panel, host } = side(e);
    await settle();
    panel.show("revisions");
    const toggle = host.querySelector<HTMLInputElement>('[role="switch"]')!;
    toggle.click();
    expect(e.tracking()).toBe(false);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    const name = field(host, t("rich.comment.author"));
    expect(document.activeElement).toBe(name);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    const said = document.getElementById(name.getAttribute("aria-describedby")!)!;
    expect(said.hidden).toBe(false);
    expect(said.textContent).toBe(t("rich.track.need_author"));
    // Un avviso, del colore degli avvisi: una nota grigia non si vedeva.
    expect(alertOf(host)).toBe(said);
    name.value = "Bea";
    name.dispatchEvent(new Event("input"));
    expect(said.hidden).toBe(true);
    toggle.click();
    expect(e.tracking()).toBe(true);
    await settle();
    expect(store.saved).toEqual([["profile.name", "Bea"]]);
  });

  it("«Registra modifiche» della barra senza un nome apre la scheda e dice perché non è partita", async () => {
    const e = engine();
    const { panel, host } = side(e);
    await settle();
    expect(panel.show("revisions", "author")).toBe(true);
    const name = field(host, t("rich.comment.author"));
    expect(document.activeElement).toBe(name);
    expect(document.getElementById(name.getAttribute("aria-describedby") ?? "")?.textContent).toBe(t("rich.track.need_author"));
  });

  it("col nome del profilo l'interruttore si accende subito", async () => {
    store.name = "Anna Bianchi";
    const e = engine();
    const { panel, host } = side(e);
    await settle();
    panel.show("revisions");
    expect(field(host, t("rich.comment.author")).value).toBe("Anna Bianchi");
    host.querySelector<HTMLInputElement>('[role="switch"]')!.click();
    expect(e.tracking()).toBe(true);
  });
});
