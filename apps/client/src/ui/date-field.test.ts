// @vitest-environment happy-dom
// Il campo della data delle viste del kernel nella lingua di Fub (UX-313): si
// legge 30/01/2027 in italiano e 01/30/2027 in inglese, e il kernel riceve
// sempre il giorno ISO, la forma del file.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const language = vi.hoisted(() => ({ current: "it" }));
vi.mock("../i18n/strings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../i18n/strings")>()),
  resolvedLanguage: () => language.current,
}));
vi.mock("./notify", () => ({ notify: vi.fn() }));
vi.mock("../state/page-icons", () => ({ pageIcon: () => null, pageIconsRevision: () => 0 }));

import type { ActionRef, FieldValue, UiNode } from "../host/contract";
import { mountTree, unmountTree } from "./node";
import { shownDate, typedDate } from "./date-field";

const picker = (value: string | null): UiNode =>
  ({ node: "date_picker", field: "scadenza", label: "Scadenza", value, action: { action: "set", payload: null } }) as UiNode;

let host: HTMLElement;
let sent: FieldValue[][];

function mount(node: UiNode): HTMLInputElement {
  mountTree(host, node, async (_action: ActionRef, fields: FieldValue[]) => {
    sent.push(fields);
  });
  return host.querySelector<HTMLInputElement>(".ui-date-picker input")!;
}

const sentDays = (): unknown[] => sent.map((fields) => fields.find((each) => each.field === "scadenza")?.value);

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  sent = [];
  language.current = "it";
});

afterEach(() => {
  unmountTree(host);
  host.remove();
  document.body.replaceChildren();
});

describe("la data si legge nella lingua di Fub", () => {
  it("in cifre, nell'ordine della lingua", () => {
    expect(shownDate("2027-01-30", "it")).toBe("30/01/2027");
    expect(shownDate("2027-01-30", "en")).toBe("01/30/2027");
  });

  it("un valore che non è un giorno resta com'è", () => {
    expect(shownDate("presto", "it")).toBe("presto");
    expect(shownDate("2027-02-30", "it")).toBe("2027-02-30");
  });

  it("il testo scritto si capisce nell'ordine della lingua", () => {
    expect(typedDate("3/2/2027", "it")).toBe("2027-02-03");
    expect(typedDate("3/2/2027", "en")).toBe("2027-03-02");
    expect(typedDate("2027-01-30", "en")).toBe("2027-01-30");
    expect(typedDate("  ", "it")).toBe("");
    expect(typedDate("boh", "it")).toBeNull();
  });
});

describe("il campo date_picker", () => {
  it("in italiano mostra 30/01/2027, non il campo nativo che segue il sistema", () => {
    const input = mount(picker("2027-01-30"));
    expect(input.type).toBe("text");
    expect(input.value).toBe("30/01/2027");
  });

  it("in inglese mostra 01/30/2027", () => {
    language.current = "en";
    expect(mount(picker("2027-01-30")).value).toBe("01/30/2027");
  });

  it("ciò che si scrive arriva al kernel come giorno ISO", () => {
    const input = mount(picker("2027-01-30"));
    input.value = "31/1/2027";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    language.current = "en";
    input.value = "2/3/2027";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(sentDays()).toEqual([{ type: "text", value: "2027-01-31" }, { type: "text", value: "2027-02-03" }]);
  });

  it("il campo vuotato toglie la data", () => {
    const input = mount(picker("2027-01-30"));
    input.value = "";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(sentDays()).toEqual([{ type: "text", value: "" }]);
  });

  it("un testo che non è una data rimanda il giorno di prima e resta segnato", () => {
    const input = mount(picker("2027-01-30"));
    input.value = "boh";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(sentDays()).toEqual([{ type: "text", value: "2027-01-30" }]);
    expect(input.hasAttribute("aria-invalid")).toBe(true);
  });

  it("un giorno scelto sul calendario va nel campo e arriva ISO", () => {
    const input = mount(picker("2027-01-30"));
    host.querySelector<HTMLButtonElement>(".ui-date-button")!.click();
    const day = document.querySelector<HTMLButtonElement>('.ui-date-calendar [data-day="2027-01-12"]:not([data-outside])');
    expect(day).not.toBeNull();
    day!.click();
    expect(input.value).toBe("12/01/2027");
    expect(sentDays()).toEqual([{ type: "text", value: "2027-01-12" }]);
    expect(document.querySelector(".ui-date-calendar")).toBeNull();
  });

  it("Esc chiude il calendario senza mandare niente", () => {
    mount(picker("2027-01-30"));
    host.querySelector<HTMLButtonElement>(".ui-date-button")!.click();
    expect(document.querySelector(".ui-date-calendar")).not.toBeNull();
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".ui-date-calendar")).toBeNull();
    expect(sent).toEqual([]);
  });

  it("il valore nuovo del kernel non scavalca chi sta scrivendo", () => {
    const input = mount(picker("2027-01-30"));
    input.focus();
    input.value = "31/1";
    mountTree(host, picker("2027-02-01"), async () => {});
    expect(input.value).toBe("31/1");
    input.blur();
    expect(input.value).toMatch(/^31\/01\/\d{4}$/);
  });

  it("senza azione è solo da leggere, e il calendario non c'è", () => {
    mountTree(host, { ...picker("2027-01-30"), action: null } as UiNode, async () => {});
    expect(host.querySelector<HTMLInputElement>(".ui-date-picker input")!.disabled).toBe(true);
  });
});
