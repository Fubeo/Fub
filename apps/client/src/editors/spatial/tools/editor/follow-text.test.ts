// La selezione attraverso un testo che non viene da un passo dell'editor
// (`follow-text.ts`): chi si ritrova, chi no, e quanto lavoro costa. I testi li
// legge il motore di scena vero; della sua lettura si contano solo le chiamate.
import { describe, expect, it, vi } from "vitest";
import { SceneEngine } from "../../scene/engine";
import { doc } from "../../scene/test-support";
import { LAYER } from "../test-support";
import { followText } from "./follow-text";

const lavoro = vi.hoisted(() => ({ lette: 0, figli: 0 }));
vi.mock("../../scene/model", async (real) => {
  const vero = await real<typeof import("../../scene/model")>();
  return {
    ...vero,
    readHead: (...args: Parameters<typeof vero.readHead>) => {
      lavoro.lette += 1;
      return vero.readHead(...args);
    },
    elementChildren: (...args: Parameters<typeof vero.elementChildren>) => {
      lavoro.figli += 1;
      return vero.elementChildren(...args);
    },
  };
});

const rect = (fill: string, x: number, extra = ""): string => `<rect ${extra}x="${x}" y="60" width="20" height="20" fill="${fill}"/>`;
const A = rect("#aa0000", 0);
const B = rect("#00bb00", 30);
const K = rect("#0000cc", 60);
const D = rect("#dddd00", 90);
const apri = (inside: string): SceneEngine => SceneEngine.open(doc(`<title>P</title>${inside}`));
const segue = (keys: string[], prima: string, poi: string): string[] => followText(keys, apri(prima), apri(poi));
const nelLivello = (keys: string[], prima: string, poi: string): string[] => segue(keys, `${LAYER}${prima}</g>`, `${LAYER}${poi}</g>`);

describe("chi non è certo esce", () => {
  const xhtml = (text: string): string => `<foreignObject width="9" height="9"><p xmlns="http://www.w3.org/1999/xhtml">${text}</p></foreignObject>`;
  it.each([
    ["due gruppi con in comune solo il titolo", `<g><title>G</title>${A}</g>`, `<g><title>G</title>${K}${D}</g>`],
    ["un foreignObject col contenuto cambiato", xhtml("uno"), xhtml("tutt'altro")],
    ["uno switch col contenuto cambiato", `<switch>${A}</switch>`, `<switch>${K}${D}</switch>`],
    ["un gruppo estraneo col contenuto cambiato", `<g onclick="x"><path d="M0 0L9 9"/></g>`, `<g onclick="x"><path d="M50 50L99 0"/></g>`],
    ["lo stesso rettangolo in un altro punto", A, rect("#aa0000", 90)],
  ])("%s", (_nome, prima, poi) => {
    expect(nelLivello(["@1.0"], prima + B, poi + B)).toEqual([]);
  });

  it("un oggetto tolto, uno uguale messo altrove e un vicino ritoccato", () => {
    expect(nelLivello(["@1.0"], A + K + B, rect("#0000cd", 60) + rect("#aa0000", 90) + B)).toEqual([]);
    const copia = A.replace("/>", ` transform="translate(90 0)"/>`);
    expect(nelLivello(["@1.0"], A + K + B, rect("#0000cd", 60) + copia + B)).toEqual([]);
  });

  const spostato = (one: string, x: number): string => one.replace("/>", ` transform="translate(${x} 0)"/>`);
  const gruppo = (inside: string, extra = ""): string => `<g${extra}>${inside}</g>`;
  it.each([
    ["lui è finito in un gruppo, e al suo posto c'è la sua copia spostata", "@1.1", A + B, gruppo(A + B, ' id="oa1a1a1a1"') + spostato(B, 90)],
    ["lui è finito in un gruppo e ha preso un id", "@1.1", A + B, gruppo(A + B.replace("<rect ", '<rect id="ob1b1b1b1" '), ' id="oa1a1a1a1"') + spostato(B, 90)],
    ["cancellato lui, un'altra copia è venuta al suo posto", "@1.0", A + K + spostato(A, 5), spostato(A, 7) + K],
    ["due copie cambiate tutt'e due, ognuna al suo posto", "@1.0", A + K + spostato(A, 5), spostato(A, 7) + K + spostato(A, 9)],
    ["l'altra copia è scritta fra apici", "@1.0", A + K + spostato(A, 5).replaceAll('"', "'"), spostato(A, 7) + K],
    ["due identici, e uno solo è cambiato", "@1.0", A + A + K, spostato(A, 7) + A + K],
    ["il gruppo è finito in un altro, e al suo posto c'è la sua copia", "@1.1", K + gruppo(A + B), gruppo(K + gruppo(A + B), ' id="oa1a1a1a1"') + gruppo(A + B, ' transform="translate(9 0)"')],
  ])("%s", (_nome, chiave, prima, poi) => {
    expect(nelLivello([chiave], prima, poi)).toEqual([]);
  });

  it("due oggetti con la stessa forma nello stesso punto, cambiati insieme", () => {
    expect(nelLivello(["@1.0"], A + rect("#aa0011", 0) + B, rect("#ee0000", 0) + rect("#ee0011", 0) + B)).toEqual([]);
  });
});

describe("chi si riconosce resta", () => {
  const gruppo = (inside: string): string => `<g>${inside}</g>`;
  it("due gruppi cambiati insieme, ognuno col suo oggetto rimasto", () => {
    expect(nelLivello(["@1.0", "@1.1"], gruppo(A + B) + gruppo(K + D), gruppo(A + rect("#00bb01", 30)) + gruppo(K + rect("#dddd01", 90)))).toEqual(["@1.0", "@1.1"]);
  });

  it("due livelli senza id cambiati insieme, col loro nome", () => {
    const livello = (nome: string, inside: string): string => `<g fub:layer="${nome}">${inside}</g>`;
    expect(segue(["@1.1", "@2.0"], livello("a", A + B) + livello("b", K), livello("a", B) + livello("b", rect("#0000cd", 60)))).toEqual(["@1.0", "@2.0"]);
  });

  it("un oggetto spostato mentre una sua copia, altrove, non cambia", () => {
    const copia = A.replace("/>", ` transform="translate(5 0)"/>`);
    expect(nelLivello(["@1.0", "@1.2"], A + K + copia, A.replace("#aa0000", "#aa0001") + K + copia)).toEqual(["@1.0", "@1.2"]);
  });

  it("un oggetto cambiato mentre uno con la stessa forma riceve un id, fra apici doppi o singoli", () => {
    const vicino = rect("#123456", 0);
    const poi = A.replace("#aa0000", "#aa0001");
    for (const apice of ['"', "'"]) {
      const conId = vicino.replace("<rect ", `<rect id=${apice}ovicino01${apice} `);
      expect(nelLivello(["@1.0"], A + B + vicino, poi + B + conId), apice).toEqual(["@1.0"]);
    }
  });

  it("un `id=` scritto nel valore di un altro attributo non è l'id", () => {
    const nota = rect("#123456", 0, `fub:note='nota id="x"' `);
    const conId = nota.replace(' x="0"', ' id="ovicino01" x="0"');
    expect(nelLivello(["@1.0"], A + B + nota, A.replace("#aa0000", "#aa0001") + B + conId)).toEqual(["@1.0"]);
  });

  it("un testo riscritto al suo posto", () => {
    const testo = (words: string): string => `<text x="1" y="2" fill="#000000" font-size="16"><tspan x="1" dy="0">${words}</tspan></text>`;
    expect(nelLivello(["@1.0"], testo("uno") + B, testo("due") + B)).toEqual(["@1.0"]);
  });
});

describe("il lavoro", () => {
  const molti = (n: number, extra = ""): string => Array.from({ length: n }, (_, i) => `<rect x="${i}" y="${i % 97}" width="20" height="20" fill="#aa0000"${extra}/>`).join("");
  const conta = (f: () => unknown): { lette: number; figli: number } => {
    lavoro.lette = 0;
    lavoro.figli = 0;
    f();
    return { ...lavoro };
  };

  // Tutti cambiati, 5 misure sul server: 1000 oggetti da 2,4 s a 1 ms, 4000 da
  // 48 s a 3 ms, 49.900 (il massimo è 50.000) 70 ms.
  it("non cresce con gli oggetti cambiati: oltre il tetto non si cerca", () => {
    const costo = (n: number) => {
      const prima = apri(`${LAYER}${molti(n)}</g>`);
      const poi = apri(`${LAYER}${molti(n, ' transform="translate(5 0)"')}</g>`);
      let keys: string[] = [];
      return { ...conta(() => { keys = followText(["@1.5"], prima, poi); }), keys };
    };
    expect(costo(20)).toEqual({ lette: 41, figli: expect.any(Number), keys: ["@1.5"] });
    const tanti = costo(2000);
    expect(tanti.lette).toBeLessThanOrEqual(1000);
    expect(tanti.keys).toEqual([]);
  });

  it("i figli di un contenitore si leggono una volta, quanti che siano gli scelti", () => {
    const n = 500;
    const prima = apri(`${LAYER}${molti(n)}</g>`);
    const poi = apri(`${LAYER}${B}${molti(n)}</g>`);
    const keys = Array.from({ length: n }, (_, i) => `@1.${i}`);
    let dopo: string[] = [];
    expect(conta(() => { dopo = followText(keys, prima, poi); }).figli).toBeLessThanOrEqual(8);
    expect(dopo).toEqual(keys.map((_, i) => `@1.${i + 1}`));
  });
});
