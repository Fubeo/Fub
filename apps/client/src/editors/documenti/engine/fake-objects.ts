// Gli oggetti del documento finto (`fake-worker.ts`), per le prove e per il
// banco: ogni `\ufffc` del testo ne è uno, nell'ordine del testo. Quelli in
// linea stanno dove sta il loro segno; gli altri dove dice `x`/`y`.

import type { DocObject, DocObjectsAsk, DocPos, DocWorkerError, DocWrap } from "./protocol";

/** Il segno di un oggetto nel testo. */
export const FAKE_MARK = "\ufffc";
/** Un oggetto del documento finto: ciò che non si dice è di un'immagine in linea di 60 × 40 punti. */
export type FakeObject = Partial<Omit<DocObject, "pos">>;

/** I comandi sugli oggetti che il documento finto capisce. */
export const FAKE_OBJECT_COMMANDS: readonly string[] = [
  "arrange.bounds",
  "arrange.nudge",
  "arrange.wrap",
  "arrange.rotate",
  "arrange.rotation",
  "arrange.bringForward",
  "arrange.sendBackward",
  "picture.altText",
  "object.altText",
];

const PLAIN: Omit<DocObject, "pos"> = {
  page: 0,
  x: 72,
  y: 75,
  w: 60,
  h: 40,
  deg: 0,
  flipH: false,
  flipV: false,
  wrap: "inline",
  kind: "image",
  movable: true,
  resizable: true,
  min: 4,
  textBox: false,
  boxes: [],
  parts: [],
  hf: false,
  svg: null,
  alt: "",
  ink: null,
};

type Params = Readonly<Record<string, unknown>>;
type Failure = { readonly error: DocWorkerError };
const failure = (code: DocWorkerError["code"], message: string): Failure => ({ error: { code, message } });
const marksIn = (text: string): number => text.split(FAKE_MARK).length - 1;

export interface FakeObjects {
  /** Il testo fra `from` e `to` diventa `inserted`: escono gli oggetti tolti, entrano quelli dei segni nuovi. */
  splice(before: string, from: number, to: number, inserted: string, objects?: readonly FakeObject[]): void;
  /** Gli oggetti del testo, coi loro posti. */
  list(text: string): DocObject[];
  ask(text: string, ask: DocObjectsAsk): (DocObject | null)[];
  /** Un comando di `FAKE_OBJECT_COMMANDS` sugli oggetti a questi posti, il principale per primo. */
  run(text: string, offs: readonly number[], command: string, params: Params): Failure | { readonly object: DocObject };
  patch(text: string, off: number, change: FakeObject): void;
}

export function createFakeObjects(text: string, charWidth: number, first: readonly FakeObject[] = []): FakeObjects {
  const objects: Omit<DocObject, "pos">[] = Array.from({ length: marksIn(text) }, (_, i) => ({ ...PLAIN, ...first[i] }));
  const indexOf = (now: string, off: number): number => (now[off] === FAKE_MARK ? marksIn(now.slice(0, off)) : -1);

  const list = (now: string): DocObject[] => {
    const out: DocObject[] = [];
    for (let off = now.indexOf(FAKE_MARK); off >= 0; off = now.indexOf(FAKE_MARK, off + 1)) {
      const object = objects[out.length]!;
      const pos: DocPos = { story: "body", path: [0], off };
      out.push({ ...object, ...(object.wrap === "inline" ? { x: 72 + off * charWidth, y: 75 } : {}), pos });
    }
    return out;
  };

  return {
    splice(before, from, to, inserted, fresh = []) {
      const at = marksIn(before.slice(0, from));
      const added = Array.from({ length: marksIn(inserted) }, (_, i) => ({ ...PLAIN, ...fresh[i] }));
      objects.splice(at, marksIn(before.slice(from, to)), ...added);
    },
    list,
    ask(now, ask) {
      const all = list(now);
      if ("pos" in ask) return ask.pos.map((pos) => all.find((o) => o.pos.off === pos.off) ?? null);
      // Quello che nasce dopo sta sopra.
      if ("page" in ask) return all.filter((o) => o.page === ask.page).reverse();
      const { page, x, y } = ask.at;
      return [all.reverse().find((o) => o.page === page && x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h) ?? null];
    },
    run(now, offs, command, params) {
      const main = indexOf(now, offs[0] ?? -1);
      if (main < 0) return failure("failed", "no object is selected");
      const number = (key: string): number | undefined => (typeof params[key] === "number" ? (params[key] as number) : undefined);
      const places = list(now);
      const each = (change: (object: Omit<DocObject, "pos">, place: DocObject) => FakeObject): void => {
        for (const off of offs) {
          const i = indexOf(now, off);
          if (i >= 0) objects[i] = { ...objects[i]!, ...change(objects[i]!, places[i]!) };
        }
      };
      const self = objects[main]!;
      const shown = places[main]!;
      switch (command) {
        case "arrange.bounds": {
          const moved = params.x !== undefined || params.y !== undefined;
          objects[main] = {
            ...self,
            w: number("width") ?? self.w,
            h: number("height") ?? self.h,
            ...(moved ? { x: number("x") ?? shown.x, y: number("y") ?? shown.y, page: number("page") ?? self.page, wrap: self.wrap === "inline" ? "square" : self.wrap } : {}),
          };
          break;
        }
        case "arrange.nudge":
          if (offs.every((off) => objects[indexOf(now, off)]?.wrap === "inline")) return failure("disabled", "the object is in line with the text");
          each((o) => (o.wrap === "inline" ? {} : { x: o.x + (number("dx") ?? 0), y: o.y + (number("dy") ?? 0) }));
          break;
        case "arrange.wrap":
          if (typeof params.wrap !== "string") return failure("params", "a wrap is needed");
          each((_, place) => ({ x: place.x, y: place.y, wrap: params.wrap as DocWrap }));
          break;
        case "arrange.bringForward":
        case "arrange.sendBackward":
          each((_, place) => ({ x: place.x, y: place.y, wrap: command === "arrange.bringForward" ? "inFrontOfText" : "behindText" }));
          break;
        case "arrange.rotate":
          each((o) => ({ deg: (o.deg + (params.direction === "left" ? 270 : 90)) % 360 }));
          break;
        case "arrange.rotation":
          each(() => ({ deg: (((number("degrees") ?? 0) % 360) + 360) % 360 }));
          break;
        default:
          objects[main] = { ...self, alt: typeof params.text === "string" ? params.text : "" };
      }
      return { object: list(now)[main]! };
    },
    patch(now, off, change) {
      const i = indexOf(now, off);
      if (i >= 0) objects[i] = { ...objects[i]!, ...change };
    },
  };
}
