// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { distinctStarts, distinguishSiblings } from "./tree-names";

describe("i fratelli lunghi con lo stesso inizio (UX-410)", () => {
  it("la parte che distingue comincia dopo l'inizio in comune, a un confine di parola", () => {
    const names = [
      "Riunione del consiglio di classe — 3 marzo",
      "Riunione del consiglio di classe — 17 aprile",
      "Riunione del collegio",
      "Diario",
    ];
    const starts = distinctStarts(names);
    // «Riunione del consiglio di classe — » è l'inizio dei primi due.
    expect(names[0]!.slice(starts[0])).toBe("3 marzo");
    expect(names[1]!.slice(starts[1])).toBe("17 aprile");
    // Con loro ha in comune «Riunione del co»: il taglio torna a «Riunione del ».
    expect(names[2]!.slice(starts[2])).toBe("collegio");
    expect(starts[3]).toBe(0);
  });

  it("un inizio in comune corto, o un nome che è tutto l'inizio dell'altro, non si divide", () => {
    expect(distinctStarts(["Note di Kant", "Note di Hegel"])).toEqual([0, 0]);
    expect(distinctStarts(["Lezioni di filosofia", "Lezioni di filosofia antica"])).toEqual([0, 21]);
    expect(distinctStarts(["Solo"])).toEqual([0]);
  });

  it("nell'albero il nome si divide in due, e il testo resta il nome intero", () => {
    const ul = document.createElement("ul");
    for (const name of ["Verbale assemblea condominiale 2024", "Verbale assemblea condominiale 2025", "Kant"]) {
      const li = document.createElement("li");
      const row = document.createElement("div");
      row.className = "tree-row";
      const span = document.createElement("span");
      span.className = "row-name";
      span.textContent = name;
      row.append(span);
      li.append(row);
      ul.append(li);
    }
    distinguishSiblings(ul);
    const spans = [...ul.querySelectorAll<HTMLElement>(".row-name")];
    expect(spans[0]!.classList.contains("divisa")).toBe(true);
    expect(spans[0]!.querySelector(".row-name-head")!.textContent).toBe("Verbale assemblea condominiale ");
    expect(spans[0]!.querySelector(".row-name-tail")!.textContent).toBe("2024");
    expect(spans[1]!.querySelector(".row-name-tail")!.textContent).toBe("2025");
    expect(spans.map((span) => span.textContent)).toEqual(["Verbale assemblea condominiale 2024", "Verbale assemblea condominiale 2025", "Kant"]);
    expect(spans[2]!.children).toHaveLength(0);
  });

  it("preserva l'estensione (.row-ext) quando un nome diviso la porta accanto a sé", () => {
    const ul = document.createElement("ul");
    const add = (name: string, ext?: string) => {
      const li = document.createElement("li");
      const row = document.createElement("div");
      row.className = "tree-row";
      const span = document.createElement("span");
      span.className = "row-name";
      span.textContent = name;
      if (ext) {
        const suffix = document.createElement("span");
        suffix.className = "row-ext";
        suffix.textContent = ext;
        span.append(suffix);
      }
      row.append(span);
      li.append(row);
      ul.append(li);
    };
    add("Verbale assemblea condominiale 2024");
    add("Verbale assemblea condominiale 2025", ".base");
    add("Verbale assemblea condominiale 2026");
    distinguishSiblings(ul);
    const spans = [...ul.querySelectorAll<HTMLElement>(".row-name")];
    expect(spans[1]!.querySelector(".row-name-head")!.textContent).toBe("Verbale assemblea condominiale ");
    expect(spans[1]!.querySelector(".row-name-tail")!.textContent).toBe("2025");
    expect(spans[1]!.querySelector(".row-ext")!.textContent).toBe(".base");
  });
});
