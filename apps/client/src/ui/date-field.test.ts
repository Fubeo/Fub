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
import { shownDate, shownDateTime, stampOf, typedDate, typedDateTime } from "./date-field";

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

// La data e ora del pannello: il nodo `fub.date_time` col ripiego del campo
// di testo nella forma del file. La shell lo mostra come una data nella
// lingua di Fub e al kernel rimanda la forma del file, secondi e fuso
// compresi.
const STAMP = "2027-01-30T14:30:15+02:00";
const stamp = (value: string, ns = "fub.date_time"): UiNode =>
  ({
    node: "custom",
    ns,
    payload: {},
    fallback: [{ node: "text_input", field: "scadenza", label: "Scadenza", value, placeholder: null, action: { action: "set", payload: null } }],
  }) as UiNode;
/// Lo spazio stretto che Intl mette prima di «PM» si legge come uno spazio.
const spaced = (text: string): string => text.replace(/\s/gu, " ");
const write = (input: HTMLInputElement, text: string): void => {
  input.value = text;
  input.dispatchEvent(new Event("change", { bubbles: true }));
};

describe("la data e ora si legge nella lingua di Fub", () => {
  it("il giorno in cifre e l'ora come la testata", () => {
    expect(shownDateTime(STAMP, "it")).toBe("30/01/2027 14:30");
    expect(spaced(shownDateTime(STAMP, "en"))).toBe("01/30/2027 02:30 PM");
    expect(shownDateTime("2027-01-30 09:05", "it")).toBe("30/01/2027 09:05");
  });

  it("un valore che non è un istante resta com'è", () => {
    expect(shownDateTime("presto", "it")).toBe("presto");
    expect(shownDateTime("2027-02-30T10:00", "it")).toBe("2027-02-30T10:00");
    expect(shownDateTime("2027-01-30T25:00", "it")).toBe("2027-01-30T25:00");
  });

  it("la forma del file resta: separatore, secondi finché l'ora non cambia, fuso sempre", () => {
    expect(stampOf("2027-01-30", "14:30", STAMP)).toBe(STAMP);
    expect(stampOf("2027-01-31", null, STAMP)).toBe("2027-01-31T14:30:15+02:00");
    expect(stampOf("2027-01-31", "09:05", STAMP)).toBe("2027-01-31T09:05+02:00");
    expect(stampOf("2027-01-31", "09:05", "2027-01-30 14:30:00Z")).toBe("2027-01-31 09:05Z");
    expect(stampOf("2027-01-31", "09:05", "2027-01-30T14:30:15")).toBe("2027-01-31T09:05");
    expect(stampOf("2027-01-31", "09:05", "")).toBe("2027-01-31T09:05");
    expect(stampOf("2027-01-31", null, "")).toBe("2027-01-31");
  });

  it("il testo scritto si capisce nell'ordine della lingua, anche a dodici ore", () => {
    expect(typedDateTime("30/01/2027 14:30", STAMP, "it")).toBe(STAMP);
    expect(typedDateTime("3/2/2027 9:05", STAMP, "it")).toBe("2027-02-03T09:05+02:00");
    expect(typedDateTime("3/2/2027 9:05", STAMP, "en")).toBe("2027-03-02T09:05+02:00");
    expect(typedDateTime("01/30/2027 02:30 PM", STAMP, "en")).toBe(STAMP);
    expect(typedDateTime("01/30/2027, 12:15 am", STAMP, "en")).toBe("2027-01-30T00:15+02:00");
    expect(typedDateTime("3/2/2027", STAMP, "it")).toBe("2027-02-03T14:30:15+02:00");
    expect(typedDateTime("16:00", STAMP, "it")).toBe("2027-01-30T16:00+02:00");
    // Lunedì 25 gennaio 2027: «venerdì alle 9» è il 29, come nella testata.
    expect(typedDateTime("venerdì alle 9", STAMP, "it", new Date(2027, 0, 25))).toBe("2027-01-29T09:00+02:00");
    expect(typedDateTime("  ", STAMP, "it")).toBe("");
    expect(typedDateTime("boh", STAMP, "it")).toBeNull();
    expect(typedDateTime("30/01/2027 25:00", STAMP, "it")).toBeNull();
  });
});

describe("il campo data e ora (fub.date_time)", () => {
  it("in italiano mostra 30/01/2027 14:30, non la forma del file", () => {
    const input = mount(stamp(STAMP));
    expect(input.type).toBe("text");
    expect(input.value).toBe("30/01/2027 14:30");
    expect(input.closest<HTMLElement>(".ui-date-picker")!.dataset.kind).toBe("date_time");
    expect(host.querySelector(".ui-date-button")).not.toBeNull();
  });

  it("in inglese mostra 01/30/2027 02:30 PM", () => {
    language.current = "en";
    expect(spaced(mount(stamp(STAMP)).value)).toBe("01/30/2027 02:30 PM");
  });

  it("confermato com'è, al kernel torna la forma esatta del file", () => {
    write(mount(stamp(STAMP)), "30/01/2027 14:30");
    expect(sentDays()).toEqual([{ type: "text", value: STAMP }]);
  });

  it("ciò che si scrive a mano arriva nella forma del file", () => {
    const input = mount(stamp(STAMP));
    write(input, "31/1/2027 9:05");
    write(input, "31/1/2027");
    language.current = "en";
    input.value = "1/31/2027 4:15 PM";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(sentDays()).toEqual([
      { type: "text", value: "2027-01-31T09:05+02:00" },
      { type: "text", value: "2027-01-31T14:30:15+02:00" },
      { type: "text", value: "2027-01-31T16:15+02:00" },
    ]);
  });

  it("il separatore spazio del file resta", () => {
    write(mount(stamp("2027-01-30 14:30")), "31/01/2027 14:30");
    expect(sentDays()).toEqual([{ type: "text", value: "2027-01-31 14:30" }]);
  });

  it("il campo vuotato toglie il valore", () => {
    write(mount(stamp(STAMP)), "");
    expect(sentDays()).toEqual([{ type: "text", value: "" }]);
  });

  it("un testo che non è una data rimanda la forma di prima e resta segnato", () => {
    const input = mount(stamp(STAMP));
    write(input, "boh");
    expect(sentDays()).toEqual([{ type: "text", value: STAMP }]);
    expect(input.hasAttribute("aria-invalid")).toBe(true);
    expect(input.value).toBe("boh");
  });

  it("un giorno scelto sul calendario cambia il giorno e tiene ora, secondi e fuso", () => {
    const input = mount(stamp(STAMP));
    host.querySelector<HTMLButtonElement>(".ui-date-button")!.click();
    expect(document.querySelector('.ui-date-calendar [data-day="2027-01-30"][data-selected]')).not.toBeNull();
    const day = document.querySelector<HTMLButtonElement>('.ui-date-calendar [data-day="2027-01-12"]:not([data-outside])');
    expect(day).not.toBeNull();
    day!.click();
    expect(input.value).toBe("12/01/2027 14:30");
    expect(sentDays()).toEqual([{ type: "text", value: "2027-01-12T14:30:15+02:00" }]);
  });

  it("«Togli la data» sul calendario vuota il valore", () => {
    mount(stamp(STAMP));
    host.querySelector<HTMLButtonElement>(".ui-date-button")!.click();
    document.querySelector<HTMLButtonElement>(".ui-date-calendar .cm-fub-prop-date-action")!.click();
    expect(sentDays()).toEqual([{ type: "text", value: "" }]);
  });

  it("il valore nuovo del kernel si vede quando il campo non ha il fuoco", () => {
    const input = mount(stamp(STAMP));
    mountTree(host, stamp("2027-02-01T08:00Z"), async () => {});
    expect(input.isConnected).toBe(true);
    expect(input.value).toBe("01/02/2027 08:00");
  });

  it("un altro ns disegna il campo di testo com'è, come una shell che non conosce la data e ora", () => {
    mount(stamp(STAMP, "fub.altro"));
    expect(host.querySelector<HTMLInputElement>(".ui-text-input input")!.value).toBe(STAMP);
    expect(host.querySelector(".ui-date-picker")).toBeNull();
  });
});
