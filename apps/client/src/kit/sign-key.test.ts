import { describe, expect, it } from "vitest";
import { apostropheKey, isTab, writesSign } from "./sign-key";

describe("i segni che le tastiere spostano", () => {
  it("il posto conta solo per un tasto che non dice che cosa scrive", () => {
    expect(writesSign({ key: "-", code: "Slash" }, "-", "Minus")).toBe(true);
    expect(writesSign({ key: "", code: "Minus" }, "-", "Minus")).toBe(true);
    expect(writesSign({ key: "'", code: "Minus" }, "-", "Minus")).toBe(false);
  });

  it("Maiusc+Tab senza nome, come lo passa WebKitGTK, è Tab", () => {
    expect(isTab({ key: "Tab", code: "Tab" })).toBe(true);
    expect(isTab({ key: "Unidentified", code: "Tab" })).toBe(true);
    expect(isTab({ key: "Unidentified", code: "KeyT" })).toBe(false);
    expect(isTab({ key: "Enter", code: "Tab" })).toBe(false);
  });

  it("l'apostrofo si trova sull'americana e sull'italiana, con Maiusc o senza", () => {
    expect(apostropheKey({ key: "'", code: "Quote" })).toBe(true);
    expect(apostropheKey({ key: "\"", code: "Quote" })).toBe(true);
    expect(apostropheKey({ key: "'", code: "Minus" })).toBe(true);
    expect(apostropheKey({ key: "?", code: "Minus" })).toBe(true);
    expect(apostropheKey({ key: "?", code: "Slash" })).toBe(false);
    expect(apostropheKey({ key: "-", code: "Minus" })).toBe(false);
  });
});
