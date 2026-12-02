// @vitest-environment happy-dom
// Le frasi dichiarate coi loro due segni: codice e evidenza, mai HTML.
import { describe, expect, it } from "vitest";
import { proseNodes, proseParts, proseText } from "./prose";

describe("i pezzi di una frase dichiarata", () => {
  it("gli apici inversi fanno codice, i due asterischi doppi evidenza", () => {
    expect(proseParts("Le scelte **decise** stanno in `DECISIONS.md`.")).toEqual([
      { kind: "text", text: "Le scelte " },
      { kind: "strong", text: "decise" },
      { kind: "text", text: " stanno in " },
      { kind: "code", text: "DECISIONS.md" },
      { kind: "text", text: "." },
    ]);
  });

  it("dentro il codice gli asterischi restano codice", () => {
    expect(proseParts("Esclude `**/*.md`")).toEqual([
      { kind: "text", text: "Esclude " },
      { kind: "code", text: "**/*.md" },
    ]);
  });

  it("un segno spaiato resta testo", () => {
    expect(proseText("un ` solo e **mezzo")).toBe("un ` solo e **mezzo");
    expect(proseText("2 ** 3 e <b>no</b>")).toBe("2 ** 3 e <b>no</b>");
  });

  it("la frase da leggere non ha più i segni", () => {
    expect(proseText("Il tag (`it`, `en-US`) e **sempre**")).toBe("Il tag (it, en-US) e sempre");
  });
});

describe("la frase come nodi", () => {
  it("un tag scritto nella frase resta testo, mai un elemento", () => {
    const box = document.createElement("div");
    box.replaceChildren(...proseNodes("`<img src=x onerror=alert(1)>` e **<b>x</b>**"));
    expect(box.querySelector("img")).toBeNull();
    expect(box.querySelector("b")).toBeNull();
    expect(box.querySelector("code")?.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(box.querySelector("strong")?.textContent).toBe("<b>x</b>");
  });
});
