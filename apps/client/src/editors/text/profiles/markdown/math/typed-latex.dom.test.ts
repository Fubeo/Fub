// @vitest-environment happy-dom
// Il LaTeX scritto a mano nella formula che si tocca, tasto per tasto come
// la tastiera (IMP-420, IMP-719): i comandi per nome dentro uno spazio vuoto,
// le graffe del LaTeX, gli esponenti di un segno e la chiusura `$`/`$$`.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { MathEditor, type LeaveReason } from "./editor";
import { drawn, MATH_READY_MS, mathReady } from "./test-drawn";

// KaTeX e i pezzi che arrivano con un `import()` qui ci sono già: il disegno
// dopo ogni tasto è un fotogramma.
beforeAll(mathReady, MATH_READY_MS);

const settle = () => new Promise((done) => setTimeout(done, 20));
const lives: Lifetime[] = [];
afterEach(() => {
  for (const life of lives.splice(0)) life.close();
  document.body.replaceChildren();
});

async function open(display: boolean, inTable = false) {
  Object.defineProperty(document, "compatMode", { configurable: true, value: "CSS1Compat" });
  const life = openLifetime();
  lives.push(life);
  const written: string[] = [];
  const left: LeaveReason[] = [];
  const editor = new MathEditor({
    tex: "",
    display,
    inTable,
    start: "end",
    onChange: (tex) => written.push(tex),
    onLeave: (reason) => left.push(reason),
    lifetime: life,
  });
  document.body.append(editor.element);
  editor.focus();
  await drawn(".cm-fub-mx-surface", editor.element);
  const field = editor.element.querySelector("textarea")!;
  /// Un tasto alla volta: keydown, e il testo nel campo se il tasto non è
  /// stato preso, come fa il navigatore.
  const type = async (text: string) => {
    for (const ch of text) {
      const event = new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true });
      field.dispatchEvent(event);
      if (!event.defaultPrevented) {
        field.value += ch;
        field.dispatchEvent(new InputEvent("input", { data: ch, inputType: "insertText", bubbles: true }));
      }
      await settle();
    }
  };
  /// Un tasto che le regole prendono (Tab, Maiusc Tab).
  const press = async (key: string, init: KeyboardEventInit = {}) => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
    await settle();
  };
  /// Un testo che arriva senza tasto: AltGr, un tasto morto, la tastiera a
  /// schermo. Il navigatore lo annuncia con `beforeinput` e, se nessuno lo
  /// ferma, lo scrive nel campo.
  const insert = async (text: string) => {
    const event = new InputEvent("beforeinput", { data: text, inputType: "insertText", bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    await settle();
    return event.defaultPrevented;
  };
  return { type, press, insert, tex: () => written[written.length - 1] ?? "", left };
}

describe("i segni che arrivano come testo e Maiusc Tab", () => {
  it("«α» arrivato senza tasto entra come \\alpha, e la formula continua dopo (F14)", async () => {
    const formula = await open(false);
    await formula.type("x+");
    expect(await formula.insert("α")).toBe(true);
    await formula.type("2");
    expect(formula.tex()).toBe("x+\\alpha 2");
  });

  it("un segno di AltGr, che il tasto non scrive, entra lo stesso", async () => {
    const formula = await open(false);
    await formula.press("@", { altKey: true });
    await formula.insert("@");
    expect(formula.tex()).toBe("@");
  });

  it("Maiusc Tab dal denominatore torna al numeratore scritto, e ciò che segue va lì (F23)", async () => {
    const formula = await open(false);
    await formula.type("+\\fr");
    await formula.press("Tab");
    await formula.type("1");
    await formula.press("Tab");
    await formula.press("Tab", { shiftKey: true });
    await formula.type("3");
    expect(formula.tex()).toBe("+\\frac{13}{}");
  });
});

describe("il LaTeX scritto a mano nella formula che si tocca", () => {
  it("un comando per nome dentro uno spazio vuoto resta lì, e le graffe scritte chiudono i pezzi", async () => {
    const formula = await open(true);
    await formula.type("r = \\frac{\\ln L_t}{t}");
    expect(formula.tex()).toBe("r=\\frac{\\ln L_{t}}{t}");
  });

  it("un esponente aperto col suo tasto si chiude col segno o lo spazio che segue", async () => {
    const formula = await open(true);
    await formula.type("x^2 + y_1=r^10");
    expect(formula.tex()).toBe("x^{2}+y_{1}=r^{10}");
  });

  it("con la graffa l'esponente prende tutto fino alla sua chiusura", async () => {
    const formula = await open(true);
    await formula.type("e^{-x+1}+1");
    expect(formula.tex()).toBe("e^{-x+1}+1");
  });

  it("in un blocco `$$` lascia la formula, e il TeX resta senza dollari", async () => {
    const formula = await open(true);
    await formula.type("a+b$$");
    expect(formula.tex()).toBe("a+b");
    expect(formula.left).toEqual(["close"]);
  });

  it("in un blocco una `$` sola resta un segno", async () => {
    const formula = await open(true);
    await formula.type("5$a");
    expect(formula.tex()).toBe("5\\$a");
    expect(formula.left).toEqual([]);
  });

  it("in riga una `$` chiude la formula", async () => {
    const formula = await open(false);
    await formula.type("\\pi r^2$");
    expect(formula.tex()).toBe("\\pi r^{2}");
    expect(formula.left).toEqual(["close"]);
  });
});

describe("un comando che vuole altro per dire quale è", () => {
  it.each([
    ["\\mathbb{Z}", "\\mathbb{Z}"],
    ["x\\in\\mathbb{Z}+1", "x\\in\\mathbb{Z}+1"],
    ["\\left[a\\right]", "\\left[a\\right]"],
    ["\\left|x\\right|+1", "\\left|x\\right|+1"],
    ["\\left(a\\right]", "\\left(a\\right]"],
    ["\\left\\{a\\right\\}", "\\left\\{a\\right\\}"],
    ["\\left\\langle a\\right\\rangle b", "\\left\\langle a\\right\\rangle b"],
    ["\\sqrt[3]{x}+1", "\\sqrt[3]{x}+1"],
    ["\\sqrt{x}", "\\sqrt{x}"],
    ["\\begin{cases}a & b \\\\ c & d\\end{cases}+1", "\\begin{cases}a&b\\\\c&d\\end{cases}+1"],
    ["\\begin{array}{c|c}a&b\\end{array}", "\\begin{array}{c|c}a&b\\end{array}"],
    ["\\sin(x)", "\\sin(x)"],
    ["\\frac{a}{b}", "\\frac{a}{b}"],
    ["a\\{b\\}", "a\\{b\\}"],
  ])("%s resta la formula scritta", async (typed, wanted) => {
    const formula = await open(true);
    await formula.type(typed);
    expect(formula.tex()).toBe(wanted);
  });

  it("la formula si disegna anche a metà del comando", async () => {
    const formula = await open(true);
    await formula.type("a+b\\begin{ca");
    expect(document.querySelector("[data-fubcmd]")?.textContent).toContain("begin{ca");
    expect(formula.tex()).toBe("a+b");
  });

  it("dopo un comando Ctrl+Z torna indietro ogni volta", async () => {
    const formula = await open(true);
    await formula.type("a+\\alpha ");
    expect(formula.tex()).toBe("a+\\alpha");
    await formula.press("z", { ctrlKey: true });
    expect(formula.tex()).toBe("a+");
    await formula.press("z", { ctrlKey: true });
    expect(formula.tex()).toBe("a");
  });

  it("incollare con un comando che non conosco lo dice, e non perde niente", async () => {
    const formula = await open(true);
    await formula.type("a+\\foo");
    const data = new DataTransfer();
    data.setData("text/plain", "b");
    const field = document.querySelector("textarea")!;
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    await settle();
    expect(formula.tex()).toBe("a+");
    expect(document.querySelector("[role=status]")!.textContent).toContain("foo");
    await formula.press("Escape");
    await formula.press("Escape");
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    await settle();
    expect(formula.tex()).toBe("a+b");
  });

  it("una `$` sola si scrive dov'era, anche se poi il cursore va altrove", async () => {
    const formula = await open(true);
    await formula.type("ab$");
    const surface = document.querySelector<HTMLElement>(".cm-fub-mx-surface")!;
    surface.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 0, clientY: 0, bubbles: true, cancelable: true }));
    await settle();
    expect(formula.tex()).toBe("ab\\$");
    await formula.type("c");
    expect(formula.tex().match(/\\\$/g)).toHaveLength(1);
  });
});

describe("la barra della divisione (UX-719)", () => {
  it("«c = a / b» con gli spazi resta una barra, nella formula in riga e nel blocco", async () => {
    for (const display of [false, true]) {
      const formula = await open(display);
      await formula.type("c = a / b");
      expect(formula.tex(), display ? "blocco" : "in riga").toBe("c=a/b");
    }
  });

  it("«a/b» compatto resta la scrittura veloce della frazione", async () => {
    const formula = await open(false);
    await formula.type("a/b");
    expect(formula.tex()).toBe("\\frac{a}{b}");
  });
});

describe("i comandi scritti con ciò che li segue", () => {
  const written = async (text: string) => {
    const formula = await open(false);
    await formula.type(text);
    return formula.tex();
  };

  it("un insieme prende la lettera scritta, non quella del catalogo", async () => {
    expect(await written("\\mathbb{Z}+1")).toBe("\\mathbb{Z}+1");
    expect(await written("\\mathbb{R}")).toBe("\\mathbb{R}");
  });

  it("le parentesi che crescono sono quelle scritte, e `\\right` ne esce", async () => {
    expect(await written("\\left[a\\right]+1")).toBe("\\left[a\\right]+1");
    expect(await written("\\left(a\\right)b")).toBe("\\left(a\\right)b");
    expect(await written("\\left|a\\right|b")).toBe("\\left|a\\right|b");
    expect(await written("\\left\\{a\\right\\}b")).toBe("\\left\\{a\\right\\}b");
  });

  it("nell'indice di una radice anche gli spazi e i pedici si scrivono", async () => {
    const formula = await open(false);
    await formula.type("\\sqrt[n_1 + 1]{x}");
    expect(formula.tex()).toBe("\\sqrt[n_1 + 1]{x}");
  });

  it("dentro `\\begin{` nessuna proposta prende il posto di ciò che è scritto", async () => {
    const formula = await open(false);
    await formula.type("\\begin{c");
    expect(document.querySelector<HTMLElement>("[role=listbox]")?.hidden ?? true).toBe(true);
    await formula.type("ases}");
    expect(formula.tex()).toContain("\\begin{cases}");
  });

  it("in una cella `\\left|…\\right|` si chiude come altrove", async () => {
    const formula = await open(false, true);
    await formula.type("\\left|a\\right|+1");
    expect(formula.tex().replace(/\s+/g, " ")).toBe("\\left\\vert a\\right\\vert +1");
  });

  it("una radice con l'indice", async () => {
    expect(await written("\\sqrt[3]{x}+1")).toBe("\\sqrt[3]{x}+1");
    expect(await written("\\sqrt{x}+1")).toBe("\\sqrt{x}+1");
  });

  it("un ambiente è quello col suo nome; uno sconosciuto si ferma lì", async () => {
    expect(await written("\\begin{cases}x")).toBe("\\begin{cases}x\\end{cases}");
    expect(await written("\\begin{pmatrix}1")).toBe("\\begin{pmatrix}1\\end{pmatrix}");
    expect(await written("\\begin{bmatrix}1")).toBe("\\begin{bmatrix}1\\end{bmatrix}");
    expect(await written("\\begin{aligned}x")).toMatch(/^\\begin\{aligned\} *x *\\end\{aligned\}$/);
    expect(await written("a+\\begin{boh}")).toBe("a+");
  });

  it("Ctrl Z toglie il comando intero", async () => {
    const formula = await open(false);
    await formula.type("a+\\left[");
    expect(formula.tex()).toBe("a+\\left[\\right]");
    await formula.press("z", { ctrlKey: true });
    expect(formula.tex()).toBe("a+");
  });
});
