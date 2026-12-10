import { describe, expect, it } from "vitest";
import { exvParse, exvWrite, looksLikeExcalidraw, type ExvCodec } from "./exv-scene";

const HEAD = "---\n\nexcalidraw-plugin: parsed\ntags: [excalidraw]\nmia-chiave: resta\n\n---\n==⚠  Switch to EXCALIDRAW VIEW ⚠==\n\n\n";
const scene = {
  type: "excalidraw",
  version: 2,
  source: "https://github.com/zsviczian/obsidian-excalidraw-plugin",
  elements: [
    { id: "r1", type: "rectangle", x: 10, y: 20, width: 100, height: 50, futuro: { a: 1 } },
    { id: "abc12345", type: "text", x: 30, y: 30, text: "Ciao", rawText: "Ciao", originalText: "Ciao" },
    { id: "gone", type: "text", isDeleted: true, text: "via" },
  ],
  appState: { viewBackgroundColor: "#ffffff" },
  files: {},
  chiaveIgnota: [1, 2, 3],
};
const plain = (json = JSON.stringify(scene, null, "\t")) =>
  `${HEAD}# Excalidraw Data\n\n## Text Elements\nCiao ^abc12345\n\n## Sezione mia\nNon toccarmi.\n\n%%\n## Drawing\n\`\`\`json\n${json}\n\`\`\`\n%%\nCoda dopo il blocco.\n`;

// Un codec finto per le prove: quello vero (`lz-string.ts`) ha le sue in `lz-string.test.ts`.
const fake: ExvCodec = { decompress: (d) => atob(d), compress: (j) => btoa(j) };

describe("exv-scene", () => {
  it("riconosce un disegno dal nome o dall'intestazione", () => {
    expect(looksLikeExcalidraw("a/B.Excalidraw.md")).toBe(true);
    expect(looksLikeExcalidraw("a/B.md")).toBe(false);
    expect(looksLikeExcalidraw("a/B.md", plain())).toBe(true);
    expect(looksLikeExcalidraw("a/B.md", "# Nota\nexcalidraw-plugin: no\n")).toBe(false);
  });

  it("un file non toccato si riscrive identico al byte, anche con JSON scritto in altro modo", () => {
    const md = plain();
    const f = exvParse(md);
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    expect(f.scene.elements).toHaveLength(3);
    expect(exvWrite(f, f.scene)).toBe(md);
    const compact = plain(JSON.stringify(scene));
    const g = exvParse(compact);
    if (!g.ok) throw new Error("non letto");
    expect(exvWrite(g, g.scene)).toBe(compact);
  });

  it("una modifica tiene chiavi ignote, sezioni ignote, intestazione e coda", () => {
    const f = exvParse(plain());
    if (!f.ok) throw new Error("non letto");
    f.scene.elements[0]!.x = 99;
    f.scene.elements[1]!.rawText = "Salve";
    f.scene.elements[0]!.link = "[[Altra nota]]";
    const out = exvWrite(f, f.scene);
    expect(out.startsWith(HEAD)).toBe(true);
    expect(out).toContain("## Sezione mia\nNon toccarmi.\n");
    expect(out.endsWith("%%\nCoda dopo il blocco.\n")).toBe(true);
    expect(out).toContain("## Text Elements\nSalve ^abc12345\n");
    expect(out).toContain("## Element Links\nr1: [[Altra nota]]\n");
    // Le sezioni nuove stanno prima del `%%` che nasconde la scena.
    expect(out.indexOf("## Element Links")).toBeLessThan(out.indexOf("%%\n## Drawing"));
    const back = exvParse(out);
    if (!back.ok) throw new Error("non riletto");
    expect(back.scene["chiaveIgnota"]).toEqual([1, 2, 3]);
    expect(back.scene.elements[0]).toMatchObject({ x: 99, futuro: { a: 1 } });
    expect(back.scene.elements[2]).toMatchObject({ id: "gone", isDeleted: true });
  });

  it("il testo scritto nel Markdown vince sulla scena", () => {
    const f = exvParse(plain().replace("Ciao ^abc12345", "Buongiorno ^abc12345"));
    if (!f.ok) throw new Error("non letto");
    expect(f.scene.elements[1]).toMatchObject({ text: "Buongiorno", rawText: "Buongiorno", originalText: "Buongiorno" });
  });

  it("un file compresso si apre solo col compressore, e si riscrive compresso", () => {
    const md = plain().replace(/```json\n([\s\S]*?)\n```/, (_m, j: string) => `\`\`\`compressed-json\n${btoa(j)}\n\`\`\``);
    expect(exvParse(md)).toEqual({ ok: false, why: "compressed" });
    const f = exvParse(md, fake);
    if (!f.ok) throw new Error("non letto");
    expect(exvWrite(f, f.scene, fake)).toBe(md);
    f.scene.elements[0]!.x = 1;
    expect(() => exvWrite(f, f.scene)).toThrow();
    const out = exvWrite(f, f.scene, fake);
    const back = exvParse(out, fake);
    expect(back.ok && back.scene.elements[0]!.x).toBe(1);
  });

  it("un blocco rotto non dà scena, e allora non si riscrive", () => {
    const f = exvParse(plain("{ non è json"));
    expect(f).toEqual({ ok: false, why: "unreadable" });
    expect(() => exvWrite(f, { elements: [] })).toThrow();
    expect(exvParse("# Solo una nota\n")).toEqual({ ok: false, why: "no-data" });
    expect(exvParse("# Excalidraw Data\n\n## Text Elements\n")).toEqual({ ok: false, why: "no-drawing" });
  });
  it("il formato vecchio (`# Text Elements` e `# Drawing`) si legge ma non si riscrive", () => {
    const old = `${HEAD}# Text Elements\nCiao ^abc12345\n\n%%\n# Drawing\n\`\`\`json\n${JSON.stringify(scene, null, "\t")}\n\`\`\`\n%%\n`;
    const f = exvParse(old);
    expect(f.ok && f.legacy).toBe(true);
    expect(f.ok ? f.scene.elements.map((e) => e.id) : []).toEqual(["r1", "abc12345", "gone"]);
    expect(() => exvWrite(f, f.ok ? f.scene : { elements: [] })).toThrow();
    // Il formato nuovo non è «vecchio».
    const now = exvParse(plain());
    expect(now.ok && now.legacy).toBeFalsy();
  });
});
