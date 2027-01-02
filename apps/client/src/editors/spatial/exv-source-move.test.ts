import { describe, expect, it } from "vitest";
import { moveTyped } from "./exv-source-move";

/** Il testo con `|` dov'è il cursore. */
const move = (base: string, typed: string, next: string): string => {
  const pos = typed.indexOf("|");
  const m = moveTyped(base, typed.replace("|", ""), next);
  const at = m.at(pos);
  return `${m.text.slice(0, at)}|${m.text.slice(at)}`;
};

describe("ciò che si batte passa sul testo nuovo", () => {
  it("parti diverse valgono entrambe, e il cursore segue", () => {
    expect(move("uno\ndue\ntre", "uno\ndue\ntre!|", "zero\nuno\ndue\ntre")).toBe("zero\nuno\ndue\ntre!|");
    expect(move("uno due tre", "uno| due tre", "uno due quattro")).toBe("uno| due quattro");
    expect(move("a\nb\nc", "a\nb\nc|", "z\na\nb\nc")).toBe("z\na\nb\nc|");
  });

  it("due cambiamenti da fuori non coprono ciò che sta in mezzo", () => {
    expect(move("a1\nb\nc\nd1\n", "a1\nbx|\nc\nd1\n", "a2\nb\nc\nd2\n")).toBe("a2\nbx|\nc\nd2\n");
  });

  it("la stessa parola: resta quella da fuori, poi quella battuta, intere", () => {
    expect(move("il Ciao qui", "il Cielo| qui", "il Salve qui")).toBe("il SalveCielo| qui");
    expect(move("Ciao", "Cielo|", "Ciro")).toBe("CiroCielo|");
    expect(move("Ciao", "Ciao B|", "Ciao A")).toBe("Ciao A B|");
  });

  it("scrivere in un pezzo che da fuori è stato tolto non perde ciò che si è scritto", () => {
    expect(move("a\nlunga riga tolta\nb\n", "a\nlunga nuova| riga tolta\nb\n", "a\nb\n")).toContain("nuova|");
  });

  it("la stessa modifica da due parti vale una volta", () => {
    expect(move("Ciao", "Ciao!|", "Ciao!")).toBe("Ciao!|");
    expect(move("a\nb\nc\nCiao\n", "a\nb\nc\nCiao!|\n", "z\na\nb\nc\nCiao!\n")).toBe("z\na\nb\nc\nCiao!|\n");
  });

  it("togliere accanto a ciò che arriva da fuori toglie solo l'originale", () => {
    expect(move("due uno", "due un|", "due unFUORIo")).toBe("due un|FUORI");
    expect(move("a uno b", "a | b", "a uFUORIno b")).toBe("a |FUORI b");
    expect(move("a uno b", "a | b", "a tre b")).toBe("a |tre b");
    expect(move("a uno b", "a | b", "a  b")).toBe("a | b");
    expect(move("x😀y", "x|y", "x😁y")).toBe("x|😁y");
    expect(move("😀😁", "|😁", "😀FUORI😁")).toBe("|FUORI😁");
  });

  it("a caso: togliere non aggiunge niente e non tocca ciò che arriva da fuori", () => {
    let seed = 11;
    const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (let k = 0; k < 3000; k++) {
      const base = Array.from({ length: 1 + rnd(25) }, () => "abc \n"[rnd(5)]).join("");
      const from = rnd(base.length);
      const typed = base.slice(0, from) + base.slice(from + 1 + rnd(5));
      const cut = rnd(base.length + 1);
      const next = `${base.slice(0, cut)}FUORI${base.slice(cut + rnd(4))}`;
      const m = moveTyped(base, typed, next);
      expect(m.text).toContain("FUORI");
      expect(m.text.length, JSON.stringify([base, typed, next])).toBeLessThanOrEqual(next.length);
      for (let p = 0; p <= typed.length; p++) {
        expect(m.at(p)).toBeGreaterThanOrEqual(0);
        expect(m.at(p)).toBeLessThanOrEqual(m.text.length);
      }
    }
  });

  // ——— un disegno grande: tante righe, e tante uguali fra loro ———
  const drawing = (n: number, first: string, change: (i: number) => object): string =>
    `## Text Elements\n${first} ^aaaaaaaa\n\ndue ^bbbbbbbb\n\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify(
      { elements: Array.from({ length: n }, (_, i) => ({ id: `k${i}`, type: "rectangle", x: i, y: 20, width: 100, height: 50, angle: 0, opacity: 100, points: [[0, 0], [1, 1]], link: null, ...change(i) })) },
      null,
      "\t",
    )}\n\`\`\`\n%%\n`;
  it.each([
    ["l'ultimo spostato", (n: number) => (i: number) => (i === n - 1 ? { x: 9999 } : {})],
    ["tutti spostati", () => (i: number) => ({ x: i + 0.5 })],
    ["uno sì e uno no, con una chiave in più", () => (i: number) => (i % 2 ? { y: 21, z: 1 } : {})],
  ])("un disegno grande cambiato in due punti: %s", (_name, make) => {
    for (const n of [10, 200, 8000]) {
      const base = drawing(n, "uno", () => ({}));
      const next = drawing(n, "UNO", make(n));
      const typed = base.replace("due ^", "due MIO ^");
      const start = performance.now();
      const m = moveTyped(base, typed, next);
      expect(performance.now() - start).toBeLessThan(4000);
      expect(m.text === next.replace("due ^", "due MIO ^"), String(n)).toBe(true);
      const at = typed.indexOf("MIO");
      expect(m.text.slice(m.at(at), m.at(at) + 3)).toBe("MIO");
    }
  });

  it("a caso: niente di battuto o di arrivato da fuori sparisce", () => {
    let seed = 7;
    const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const alphabet = ["a", "b ", "\n", "è", " ", "```", "🙂"];
    const cut = (s: string): string => {
      const i = rnd(s.length + 1);
      return s.slice(0, i) + "§" + s.slice(Math.min(s.length, i + rnd(6)));
    };
    for (let k = 0; k < 3000; k++) {
      const base = Array.from({ length: rnd(25) }, () => alphabet[rnd(alphabet.length)]).join("");
      const next = cut(cut(base).replaceAll("§", "OUT")).replace("§", "FUORI");
      const typed = cut(base).replace("§", "MIO");
      const m = moveTyped(base, typed, next);
      expect(m.text).toContain("MIO");
      expect(m.text).toContain("FUORI");
      const end = m.at(typed.indexOf("MIO") + 3);
      expect(m.text.slice(end - 3, end)).toBe("MIO");
      for (let p = 0; p <= typed.length; p++) {
        expect(m.at(p)).toBeGreaterThanOrEqual(0);
        expect(m.at(p)).toBeLessThanOrEqual(m.text.length);
      }
      expect(moveTyped(base, base, next).text).toBe(next);
    }
  });
});
