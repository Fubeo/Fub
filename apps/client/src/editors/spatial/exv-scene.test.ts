import { describe, expect, it } from "vitest";
import { exvParse, exvWrite, looksLikeExcalidraw, type ExvCodec, type ExvElement, type ExvScene } from "./exv-scene";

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

  // ——— testi con dentro ciò che separa le sezioni ———
  const textEl = (id: string, text: string): ExvElement => ({ id, type: "text", x: 0, y: 0, width: 10, height: 10, text, rawText: text, originalText: text });
  const open = (md: string, codec?: ExvCodec) => {
    const f = exvParse(md, codec);
    if (!f.ok) throw new Error(`non letto: ${f.why}`);
    return f;
  };
  const saved = (md: string, change: (s: ExvScene) => void, codec?: ExvCodec): string => {
    const f = open(md, codec);
    change(f.scene);
    return exvWrite(f, f.scene, codec);
  };
  const compressed = (md: string, codec: ExvCodec) =>
    md.replace(/```json\n([\s\S]*?)\n```/, (_m, j: string) => `\`\`\`compressed-json\n${codec.compress(j)}\n\`\`\``);

  it.each(["Uno\n## Due\ntre", "# Titolo", "a\n# b", "%%", "a\n%%\nb", "a\n## Drawing\n```json\n{}\n```", "x ^abc12345\n\ny", "a\n## Element Links\nb", "\n\na\n\n"])(
    "il testo %j resta intero, e i salvataggi dopo non fanno crescere il file",
    (text) => {
      const once = saved(plain(), (s) => void (s.elements[1] = textEl("abc12345", text)));
      expect(open(once).scene.elements[1]).toMatchObject({ rawText: text, originalText: text, text });
      const twice = saved(once, (s) => void (s.elements[0]!.x = 11));
      expect(saved(twice, (s) => void (s.elements[0]!.x = 10))).toBe(once);
      expect(once).toContain("## Sezione mia\nNon toccarmi.\n");
    },
  );

  it("un file già gonfiato dai salvataggi vecchi non perde niente e smette di crescere", () => {
    const text = "Uno\n## Due";
    const json = JSON.stringify({ ...scene, elements: [scene.elements[0], textEl("abc12345", text)] }, null, "\t");
    const swollen = plain(json).replace("Ciao ^abc12345\n", "Uno\n## Due ^abc12345\n\n## Due ^abc12345\n\n## Due ^abc12345\n");
    expect(open(swollen).scene.elements[1]!.rawText).toBe(text);
    const out = saved(swollen, (s) => void (s.elements[1] = textEl("abc12345", "Tre")));
    expect(out).toContain("## Text Elements\nTre ^abc12345\n\n## Due ^abc12345\n\n## Due ^abc12345\n\n## Sezione mia");
    expect(open(out).scene.elements[1]!.rawText).toBe("Tre");
  });

  it("un testo cambiato a mano nel Markdown si legge anche se porta un titolo", () => {
    const json = JSON.stringify({ ...scene, elements: [textEl("abc12345", "Uno\n## Due"), textEl("def12345", "Altro")] }, null, "\t");
    const md = plain(json).replace("Ciao ^abc12345\n", "Uno\n## Tre ^abc12345\n\nAltro ^def12345\n");
    expect(open(md).scene.elements.map((e) => e.rawText)).toEqual(["Uno\n## Tre", "Altro"]);
  });

  it("i tre apici inversi in un testo non chiudono il blocco, nemmeno per il plugin", () => {
    const text = "prima\n```js\nlet a;\n```\ndopo";
    const out = saved(plain(), (s) => void (s.elements[1] = textEl("abc12345", text)));
    expect(open(out).scene.elements[1]!.rawText).toBe(text);
    // Come lo cerca il plugin: fino ai primi tre apici inversi.
    const body = /\n##? Drawing\n[^`]*```json\n([\s\S]*?)```\n/.exec(out)![1]!;
    expect((JSON.parse(body) as ExvScene).elements[1]!.rawText).toBe(text);
    // Un file che li ha già scritti così com'erano si legge fino alla fine vera.
    const raw = plain(JSON.stringify({ ...scene, elements: [textEl("abc12345", text)] }, null, "\t")).replace("Ciao ^abc12345", `${text} ^abc12345`);
    expect(open(raw).scene.elements[0]!.rawText).toBe(text);
    expect(saved(raw, () => {})).toBe(raw);
  });

  it("un apice inverso fra il titolo e il blocco non nasconde la scena", () => {
    const md = plain().replace("## Drawing\n", "## Drawing\nVedi `qui`.\n");
    expect(saved(md, () => {})).toBe(md);
  });

  it("le sezioni scritte prima di «Excalidraw Data» sono della nota, non del disegno", () => {
    const note = "## Text Elements\nMia nota ^abc12345\n\n## Element Links\nr1: mio\n\n";
    const md = plain().replace("# Excalidraw Data\n", `${note}# Excalidraw Data\n`);
    expect(open(md).scene.elements[1]!.rawText).toBe("Ciao");
    const out = saved(md, (s) => {
      s.elements[1] = textEl("abc12345", "Salve");
      s.elements[0]!.link = "[[Altra]]";
    });
    expect(out).toContain(`${note}# Excalidraw Data\n\n## Text Elements\nSalve ^abc12345\n\n## Element Links\nr1: [[Altra]]\n`);
  });

  it("una sezione vuota attaccata al `%%` prende i testi senza toccare il resto", () => {
    const md = `# Excalidraw Data\n\n## Text Elements\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify({ elements: [] })}\n\`\`\`\n%%`;
    const out = saved(md, (s) => void s.elements.push(textEl("abc12345", "Ciao")));
    expect(out).toContain("## Text Elements\nCiao ^abc12345\n%%\n## Drawing\n");
    expect(open(out).scene.elements).toHaveLength(1);
  });

  it("ciò che riletto non sarebbe la stessa scena non si scrive", () => {
    const f = open(plain());
    f.scene.elements[0]!.x = Number.NaN;
    expect(() => exvWrite(f, f.scene)).toThrow();
    const g = open(compressed(plain(), fake), fake);
    g.scene.elements[0]!.x = 1;
    expect(() => exvWrite(g, g.scene, { ...fake, compress: () => btoa("{}") })).toThrow();
  });

  it("un file tutto CRLF si apre, resta CRLF, e intatto se non cambia", () => {
    const md = plain().replaceAll("\n", "\r\n");
    expect(saved(md, () => {})).toBe(md);
    const out = saved(md, (s) => void (s.elements[1] = textEl("abc12345", "Uno\ndue")));
    expect(out).toContain("Uno\r\ndue ^abc12345\r\n");
    expect(/[^\r]\n/.test(out)).toBe(false);
    expect(open(out).scene.elements[1]!.rawText).toBe("Uno\ndue");
  });

  // ——— sezioni vuote, righe del plugin, id doppi ———
  const EMBEDDED = "## Embedded Files\nabc123: [[img.png]]\n\n";
  const page = (sections: string, els: ExvElement[]) =>
    `${HEAD}# Excalidraw Data\n\n${sections}%%\n## Drawing\n\`\`\`json\n${JSON.stringify({ elements: els }, null, "\t")}\n\`\`\`\n%%\n`;
  const box = (over: Partial<ExvElement> = {}): ExvElement => ({ id: "r1", type: "rectangle", x: 0, ...over });
  const words = (md: string) => open(md).scene.elements.filter((e) => e.type === "text").map((e) => e.rawText);
  const move = (s: ExvScene) => void (s.elements[0]!.x = 5);

  it("una sezione vuota finisce al titolo che la segue: le immagini del plugin restano", () => {
    const md = page(`## Text Elements\n${EMBEDDED}`, [box()]);
    expect(saved(md, move)).toContain(`## Text Elements\n${EMBEDDED}%%\n## Drawing\n`);
    const added = saved(md, (s) => void s.elements.push(textEl("abc12345", "Ciao")));
    expect(added).toContain(`## Text Elements\nCiao ^abc12345\n\n${EMBEDDED}%%\n`);
    expect(saved(added, (s) => void s.elements.pop())).toContain(`\n${EMBEDDED}%%\n`);
    expect(saved(md, (s) => void (s.elements[0]!.link = "[[Nota]]"))).toContain(`## Element Links\nr1: [[Nota]]\n\n${EMBEDDED}%%\n`);
    const links = page(`## Text Elements\n## Element Links\n${EMBEDDED}`, [box()]);
    expect(saved(links, move)).toContain(`## Text Elements\n## Element Links\n${EMBEDDED}%%\n`);
    expect(saved(links, (s) => void (s.elements[0]!.link = "[[Nota]]"))).toContain(`## Element Links\nr1: [[Nota]]\n\n${EMBEDDED}%%\n`);
  });

  it("una sezione che sparirebbe col salvataggio lo ferma", () => {
    const f = open(page(`## Text Elements\nCiao ^abc12345\n\n${EMBEDDED}`, [textEl("abc12345", "Ciao")]));
    if (!f.ok) return;
    const wide = { ...f, parts: { ...f.parts, texts: { ...f.parts.texts!, to: f.parts.before } } };
    wide.scene.elements[0] = textEl("abc12345", "Salve");
    expect(() => exvWrite(wide, wide.scene)).toThrow();
  });

  it("la riga finta del plugin non è di un testo, e resta dov'è", () => {
    const md = page("## Text Elements\n\n^_dummy!_\n\nciao ^aaaaaaaa\n\n", [textEl("aaaaaaaa", "ciao")]);
    expect(words(md)).toEqual(["ciao"]);
    expect(saved(md, (s) => void (s.elements[0] = textEl("aaaaaaaa", "salve")))).toContain("## Text Elements\n\n^_dummy!_\n\nsalve ^aaaaaaaa\n");
    const empty = page(`## Text Elements\n\n^_dummy!_\n\n${EMBEDDED}`, [box()]);
    expect(saved(empty, move)).toContain(`## Text Elements\n\n^_dummy!_\n\n${EMBEDDED}%%\n`);
    const own = saved(page("## Text Elements\n", []), (s) => void s.elements.push(textEl("aaaaaaaa", "^_dummy!_\nmio")));
    expect(words(own)).toEqual(["^_dummy!_\nmio"]);
  });

  it("due testi vivi con lo stesso id: si leggono e si riscrivono tutti e due", () => {
    const els = [textEl("aaaaaaaa", "uno"), textEl("aaaaaaaa", "due"), textEl("bbbbbbbb", "tre")];
    const md = page("## Text Elements\nuno ^aaaaaaaa\n\ndue ^aaaaaaaa\n\nTRE ^bbbbbbbb\n\n", els);
    expect(words(md)).toEqual(["uno", "due", "TRE"]);
    expect(saved(md, move)).toContain("## Text Elements\nuno ^aaaaaaaa\n\ndue ^aaaaaaaa\n\nTRE ^bbbbbbbb\n");
    expect(words(md.replace("due ^", "DUE ^"))).toEqual(["uno", "DUE", "TRE"]);
    const linked = page("## Element Links\nr1: [[A]]\n\nr1: [[B]]\n\n", [box({ link: "[[A]]" }), box({ link: "[[B]]" })]);
    expect(saved(linked, move)).toContain("## Element Links\nr1: [[A]]\n\nr1: [[B]]\n");
  });

  it("un testo che manca dalla sua sezione non prende un paragrafo di un'altra", () => {
    const mine = "## Mia\nparagrafo ^bbbbbbbb\n\n";
    const md = page(`## Text Elements\nuno ^aaaaaaaa\n\n${mine}`, [textEl("aaaaaaaa", "uno"), textEl("bbbbbbbb", "due")]);
    expect(words(md)).toEqual(["uno", "due"]);
    const out = saved(md, move);
    expect(out).toContain(`## Text Elements\nuno ^aaaaaaaa\n\ndue ^bbbbbbbb\n\n${mine}`);
    expect(words(out)).toEqual(["uno", "due"]);
    // Un paragrafo segnato che non è di nessuno, in una sezione sua, resta lì.
    const other = "## Mia\nparagrafo ^nota\n\n";
    expect(saved(page(`## Text Elements\nuno ^aaaaaaaa\n\n${other}due ^bbbbbbbb\n\n`, [textEl("aaaaaaaa", "uno"), textEl("bbbbbbbb", "due")]), move)).toContain(other);
    // Un testo che comincia con un titolo, suo o messo a mano, resta suo.
    expect(words(page("## Text Elements\n## T\nnuovo ^aaaaaaaa\n\n", [textEl("aaaaaaaa", "## T\nvecchio")]))).toEqual(["## T\nnuovo"]);
    expect(words(page(`## Text Elements\n## H ^aaaaaaaa\n\naltro ^bbbbbbbb\n\n${EMBEDDED}`, [textEl("aaaaaaaa", "h"), textEl("bbbbbbbb", "altro")]))).toEqual(["## H", "altro"]);
  });

  it("un titolo messo o cambiato a mano in un testo si legge, dal primo all'ultimo", () => {
    const two = (a: string, b = "due") => [textEl("aaaaaaaa", a), textEl("bbbbbbbb", b)];
    const md = (a: string, b: string, els: ExvElement[]) => page(`## Text Elements\n${a} ^aaaaaaaa\n\n${b} ^bbbbbbbb\n\n${EMBEDDED}`, els);
    const cases: Array<[string, string, ExvElement[]]> = [
      ["# Titolo\nciao", "due", two("ciao")],
      ["# Titolo\nciao nuovo", "due", two("ciao")],
      ["# Titolo NUOVO\nciao", "due", two("# Titolo\nciao")],
      ["ciao\n\n## Titolo\naltro", "due", two("ciao")],
      ["ciao", "# Titolo\ndue", two("ciao")],
      ["ciao", "%%nota%%\ndue", two("ciao")],
      ["ciao", "# Titolo NUOVO", two("ciao", "# Titolo")],
      ["ciao", "due\n\n## Titolo\naltro", two("ciao")],
    ];
    for (const [a, b, els] of cases) {
      const f = md(a, b, els);
      expect(words(f)).toEqual([a, b]);
      const out = saved(f, move);
      expect(words(out)).toEqual([a, b]);
      expect(out).toContain(`## Text Elements\n${a} ^aaaaaaaa\n\n${b} ^bbbbbbbb\n\n${EMBEDDED}%%\n`);
    }
  });

  it("un file vecchio senza `rawText`: il titolo col collegamento resta del suo testo", () => {
    const els = [{ ...textEl("aaaaaaaa", "## vedi a\nz"), rawText: undefined }, textEl("bbbbbbbb", "due")];
    const md = page("## Text Elements\n## vedi [[N|a]]\nz ^aaaaaaaa\n\ndue ^bbbbbbbb\n\n", els);
    expect(words(md)).toEqual(["## vedi [[N|a]]\nz", "due"]);
  });

  it("un testo con dentro un disegno intero si scrive, e il blocco letto è quello vero", () => {
    const text = 'esempio\n## Drawing\n```json\n{"elements":[]}\n```\nfine';
    const out = saved(plain(), (s) => void (s.elements[1] = textEl("abc12345", text)));
    expect(open(out).scene.elements).toHaveLength(3);
    expect(words(out)).toEqual([text, ...words(out).slice(1)]);
    expect(saved(out, (s) => void (s.elements[0]!.x = 11))).toContain(`${text} ^abc12345\n`);
    // Un disegno copiato in coda alla nota non prende il posto del primo.
    const tail = `${plain()}\n## Drawing\n\`\`\`json\n{"elements":[]}\n\`\`\`\n`;
    expect(open(tail).scene.elements).toHaveLength(3);
  });

  it("un file CRLF con qualche LF solo si apre, e tiene gli a capo che aveva", () => {
    const crlf = plain().replaceAll("\n", "\r\n");
    for (const at of ["parsed\r\n", "# Excalidraw Data\r\n", "Ciao ^abc12345\r\n", "Non toccarmi.\r\n", "Coda dopo il blocco.\r\n"]) {
      expect(crlf).toContain(at);
      const lone = at.replace("\r\n", "\n");
      const md = crlf.replace(at, lone);
      expect(saved(md, () => {}), at).toBe(md);
      const out = saved(md, (s) => void (s.elements[1] = textEl("abc12345", "Uno\ndue")));
      expect(out, at).toContain("Uno\r\ndue ^abc12345\r\n");
      if (!at.startsWith("Ciao")) expect(out, at).toContain(lone);
      expect((out.match(/[^\r]\n/g) ?? []).length, at).toBe(at.startsWith("Ciao") ? 0 : 1);
    }
  });

  it("scene a caso con testi cattivi: scritte, rilette e riscritte sono le stesse", () => {
    let seed = 20261224;
    const rnd = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor(seed / 256) % n;
    };
    const bits = ["## ", "# ", "%%", "```", "```json\n", "\n", "\n\n", "\r\n", " ^t0", " ^t1\n", " ^zzzzzzzz\n\n", "ciao", " ", "`", "## Drawing\n", "## Text Elements\n", "## Element Links\n", "t0: x\n", "\\", "\u2028", "è"];
    const nasty = (): string => Array.from({ length: rnd(7) }, () => bits[rnd(bits.length)]).join("");
    const utf: ExvCodec = { decompress: (d) => decodeURIComponent(atob(d)), compress: (j) => btoa(encodeURIComponent(j)) };
    for (let round = 0; round < 1500; round++) {
      const codec = round % 3 === 0 ? utf : undefined;
      let md = codec ? compressed(plain(), codec) : plain();
      if (round % 5 === 0) md = md.replaceAll("\n", "\r\n");
      const elements = Array.from({ length: 1 + rnd(4) }, (_, i) => ({ ...textEl(`t${i}`, nasty()), ...(rnd(3) ? {} : { link: `[[${nasty()}]]` }) }));
      const why = JSON.stringify(elements);
      const once = saved(md, (s) => void (s.elements = structuredClone(elements)), codec);
      const f = open(once, codec);
      expect(f.scene.elements, why).toEqual(elements);
      expect(exvWrite(f, f.scene, codec), why).toBe(once);
      f.scene["giro"] = round;
      const twice = exvWrite(f, f.scene, codec);
      expect(saved(twice, (s) => void delete s["giro"], codec), why).toBe(once);
    }
  });
});
