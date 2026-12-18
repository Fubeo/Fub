// @vitest-environment happy-dom
// Il testo scritto in «Sorgente» è un passo della cronologia del disegno:
// si annulla coi suoi byte, i passi sotto restano esatti, e un testo rotto
// ferma il disegno finché non torna a leggersi.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeHost, type FakeHost } from "../../host/fake";
import type { EditorSurface } from "../core/registry";
import type { EditorChange } from "../core/text-operation";
import { MAX_EDIT_BYTES } from "./scene/read";
import { doc } from "./scene/test-support";
import { mountVectorSurface, type VectorSurface } from "./surface";
import { LAYER } from "./tools/test-support";

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

vi.mock("../../host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
  };
});


const SOURCE = doc(
  `<title>Casa</title>${LAYER}<rect id="o1a2b3c4d" x="60" y="60" width="20" height="20" fill="none" stroke="#000000" stroke-width="2"/></g>`,
);
const MOUSE = { pointerId: 1, pointerType: "mouse" } as const;
const NO_FONTS = { now: () => "", load: async () => "" };

let parent: HTMLElement;
let mounted: EditorSurface[];
let clock = 100;

function mount(): { surface: VectorSurface; changes: EditorChange[] } {
  const changes: EditorChange[] = [];
  const surface = mountVectorSurface(
    { paneId: "p1", documentId: "disegni/casa.svg", parent },
    { onChange: (change) => changes.push(change), onSelectionChange: () => {}, fonts: NO_FONTS },
  );
  surface.buffer!.setDoc(SOURCE);
  mounted.push(surface);
  return { surface, changes };
}

/// Un rettangolo disegnato col mouse sul foglio.
function drawRect(): void {
  parent.querySelector<HTMLButtonElement>('.draw-tool[data-tool="rect"]')!.click();
  const sheet = parent.querySelector<HTMLElement>(".draw-surface")!;
  const event = (type: string, x: number, y: number, buttons: number): PointerEvent => {
    const e = new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, isPrimary: true, ...MOUSE, button: type === "pointermove" ? -1 : 0, buttons, pressure: buttons ? 0.5 : 0, clientX: x, clientY: y });
    Object.defineProperty(e, "timeStamp", { value: (clock += 8) });
    return e;
  };
  sheet.dispatchEvent(event("pointerdown", 10, 10, 1));
  sheet.dispatchEvent(event("pointermove", 30, 25, 1));
  sheet.dispatchEvent(event("pointerup", 30, 25, 0));
}

const undo = (): void => {
  parent.querySelector<HTMLElement>(".draw-surface")!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "z", ctrlKey: true }));
};

beforeEach(() => {
  box.host = createFakeHost();
  parent = document.createElement("div");
  document.body.append(parent);
  mounted = [];
});

afterEach(() => {
  for (const surface of mounted) surface.destroy();
  parent.remove();
  vi.restoreAllMocks();
});

describe("il testo scritto nel sorgente", () => {
  it("è un passo del disegno, che si annulla e si ripete coi suoi byte", () => {
    const { surface, changes } = mount();
    const written = SOURCE.replace('x="60"', 'x="61"');
    expect(surface.drawing.write(written)).toBe(true);
    expect(changes).toEqual([]);
    expect(surface.buffer!.getDoc()).toBe(written);
    undo();
    expect(changes[0]).toMatchObject({ origin: "undo", text: SOURCE });
    expect(surface.drawing.history("redo")).toBe(true);
    expect(changes[1]).toMatchObject({ origin: "redo", text: written });
  });

  it("un gesto prima resta esatto sotto il passo di testo", () => {
    const { surface, changes } = mount();
    drawRect();
    const drawn = surface.buffer!.getDoc();
    surface.drawing.write(drawn.replace("Casa", "Casetta"));
    undo();
    expect(changes[changes.length - 1]!.text).toBe(drawn);
    undo();
    expect(changes[changes.length - 1]!.text).toBe(SOURCE);
  });

  it("un testo da fuori in mezzo toglie il passo", () => {
    const { surface, changes } = mount();
    surface.drawing.write(SOURCE.replace('x="60"', 'x="61"'));
    surface.buffer!.syncDoc(SOURCE.replace("Casa", "Albero"));
    undo();
    expect(changes).toEqual([]);
  });

  it("con un testo rotto il disegno non si modifica e non si annulla", () => {
    const { surface, changes } = mount();
    drawRect();
    expect(changes).toHaveLength(1);
    surface.buffer!.syncDoc(surface.buffer!.getDoc().replace("</g>", "<rect </g>"));
    undo();
    drawRect();
    expect(changes).toHaveLength(1);
    expect(surface.drawing.history("undo")).toBe(false);
  });
});

describe("l'ultima versione buona sotto un testo rotto", () => {
  it("in Lettura ha le sue misure, non quelle del testo rotto", () => {
    const { surface } = mount();
    surface.buffer!.syncDoc(SOURCE.replace('viewBox="0 0 100 100"', 'viewBox="0 0 300 50"').replace("</g>", "<rect </g>"));
    surface.setMode!("read");
    const info = parent.querySelector(".vector-read .zoom-info")!.textContent ?? "";
    expect(info).toContain("100");
    expect(info).not.toContain("300");
  });

  it("un testo oltre il limite, buono in testa e rotto più in là, non prende il posto del disegno", () => {
    const { surface } = mount();
    const huge = SOURCE.replace("</svg>", `<desc>${"x".repeat(MAX_EDIT_BYTES)}</desc><rect </svg>`);
    surface.buffer!.syncDoc(huge);
    expect(parent.querySelector(".draw-surface")).not.toBeNull();
    expect(parent.querySelector(".vector-notice")?.textContent).toContain("ultima versione buona");
    surface.buffer!.syncDoc(SOURCE);
    expect(parent.querySelector(".vector-notice")?.textContent ?? "").not.toContain("ultima versione buona");
  });
});
