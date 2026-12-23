import { describe, expect, it } from "vitest";
import { offsetInSource } from "./cell-caret";

/// Il posto nella sorgente quando si preme sulla barra del tratto `run`, che
/// segue `lead` nel testo reso.
function at(source: string, lead: string, run: string, rest = ""): string {
  const offset = run.indexOf("|");
  const text = run.replace("|", "");
  const pos = offsetInSource(source, lead + text + rest, lead + text.slice(0, offset), text, offset);
  return pos === undefined ? "?" : `${source.slice(0, pos)}|${source.slice(pos)}`;
}

describe("la lettera premuta in una cella chiusa", () => {
  it("nel testo semplice è la stessa", () => {
    expect(at("Latte", "", "La|tte")).toBe("La|tte");
    expect(at("Latte", "", "|Latte")).toBe("|Latte");
    expect(at("Latte", "", "Latte|")).toBe("Latte|");
  });

  it("salta i segni che la resa non mostra", () => {
    expect(at("Il **pane** nero", "Il ", "pa|ne", " nero")).toBe("Il **pa|ne** nero");
    expect(at("Il **pane** nero", "Il pane", " ne|ro")).toBe("Il **pane** ne|ro");
    expect(at("[[Nota|Un alias]] dopo", "", "Un al|ias", " dopo")).toBe("[[Nota|Un al|ias]] dopo");
    expect(at("[a](http://a.it) casa", "a", " c|asa")).toBe("[a](http://a.it) c|asa");
  });

  it("fra due parole uguali sceglie quella premuta", () => {
    expect(at("pane **pane** pane", "pane ", "pa|ne", " pane")).toBe("pane **pa|ne** pane");
  });

  it("non finisce mai nella destinazione, che non si vede", () => {
    expect(at("[[Nota|Nota]]", "", "No|ta")).toBe("[[Nota|No|ta]]");
    expect(at("[[mare|mar]]", "", "m|ar")).toBe("[[mare|m|ar]]");
    expect(at("[[mare|mar]]", "", "mar|")).toBe("[[mare|mar|]]");
    expect(at("[[mare\\|mar]] mare", "mar", " ma|re")).toBe("[[mare\\|mar]] ma|re");
    expect(at("[a](b) b", "a", " |b")).toBe("[a](b) |b");
    expect(at("![mare](mare.png) mare", "", " m|are")).toBe("![mare](mare.png) m|are");
    expect(at("<u>u</u>", "", "|u")).toBe("<u>|u</u>");
    expect(at("`[[a|b]]` b", "", "[[a|b]]", " b").slice(0, 5)).toBe("`[[a|");
  });

  it("dove il testo reso non è scritto uguale conta le lettere", () => {
    expect(at("a\\*b\\*c", "", "a*b|*c")).toBe("a\\*b|\\*c");
  });

  it("senza corrispondenza non dà un posto a caso", () => {
    expect(at(":sole:", "", "☀|", "x")).toBe("?");
  });
});
