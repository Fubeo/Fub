// @vitest-environment happy-dom

// Una risposta a un commento scritta e non inviata, dalla parte di chi porta via
// la pagina: la finestra non si chiude e lo dice, la ricarica chiede, e inviata
// o lasciata si esce.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ close: null as null | (() => Promise<boolean>), freeze: [] as boolean[], shown: [] as string[] }));

vi.mock("../host/ipc", () => ({
  api: {},
  onClose: (handler: () => Promise<boolean>) => {
    world.close = handler;
    return Promise.resolve(() => {});
  },
}));
vi.mock("./document-controller", () => ({
  freezeDocumentSurfaces: (frozen: boolean) => void world.freeze.push(frozen),
  showHeldDocuments: (docs: readonly string[]) => Promise.resolve(void world.shown.push(...docs)),
}));
vi.mock("./document-windows", () => ({ drainDocumentWindows: () => Promise.resolve(true) }));
vi.mock("./resume", () => ({ captureOpenSpots: () => {}, flushSpots: () => Promise.resolve() }));
vi.mock("../ui/read-progress", () => ({ flushReadProgress: () => Promise.resolve() }));

import { discussionView } from "../editors/text/profiles/markdown/comments/thread";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { mountCloseGuard } from "./close-guard";

const notices: string[] = [];
let life: Lifetime;
let unmount: () => void;
let input: HTMLTextAreaElement;

beforeEach(() => {
  notices.length = 0;
  world.freeze.length = 0;
  world.shown.length = 0;
  life = openLifetime();
  unmount = mountCloseGuard({ notify: (message) => void notices.push(message) });
  const view = discussionView(
    { quote: "passo", messages: [] } as unknown as Parameters<typeof discussionView>[0],
    "Anna",
    { readOnly: false, reply: () => true, resolve() {}, remove() {} },
    life,
  );
  document.body.append(view.element);
  input = view.element.querySelector("textarea")!;
  input.focus();
});
afterEach(() => {
  life.close();
  unmount();
  document.body.replaceChildren();
});

const type = (text: string): void => {
  input.value = text;
  input.dispatchEvent(new Event("input"));
};
const reloadAsks = (): boolean => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it("la chiusura si ferma ogni volta e dice come uscirne; il testo e il fuoco restano", async () => {
  type("Sono d'accordo");
  for (let i = 1; i <= 2; i++) {
    expect(await world.close!()).toBe(false);
    expect(notices).toHaveLength(i);
    expect(notices[i - 1]).toBe(
      "Chiusura annullata: Risposta: il testo non è ancora inviato. Invialo, oppure premi Esc nel campo per lasciarlo. I documenti restano aperti.",
    );
    expect(input.value).toBe("Sono d'accordo");
    expect(document.activeElement).toBe(input);
  }
  // Si cerca da portare davanti solo un documento con quel nome: non ce n'è, e il fuoco non si sposta.
  expect(world.shown).toEqual(["Risposta", "Risposta"]);
  // Nessuna superficie è stata fermata.
  expect(world.freeze).not.toContain(true);
});

it("la ricarica chiede; un campo vuoto o un riquadro chiuso non fermano niente", async () => {
  expect(reloadAsks()).toBe(false);
  type("A metà");
  expect(reloadAsks()).toBe(true);
  life.close();
  expect(reloadAsks()).toBe(false);
  expect(await world.close!()).toBe(true);
  expect(notices).toEqual([]);
});
