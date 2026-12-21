// Il contesto delle parti per i test di `views/`: quello vero
// (`createPartContext`), con un riquadro, un pittore e gli strati finti, e la
// carta di due pagine A4 (595 × 842 punti).
import { vi } from "vitest";
import { createPartContext, type DxStateValue, type PartContextDeps, type PartContextHandle } from "../context";

export const INITIAL: DxStateValue = {
  mode: "pagina",
  look: null,
  readonly: false,
  broken: false,
  tab: null,
  hf: false,
  tool: null,
  dock: null,
  zoom: 1,
  zoomShown: 1,
  ink: "light",
  selectedObject: null,
  chosen: null,
};

export interface ViewsFixture extends PartContextHandle {
  readonly chrome: HTMLElement;
  readonly stage: HTMLElement;
  readonly scroller: HTMLElement;
  readonly setTone: ReturnType<typeof vi.fn>;
  readonly requestLook: ReturnType<typeof vi.fn>;
  /** Il fuoco del riquadro, come lo dice `pane.focused()`. */
  focus(on: boolean): void;
  /** Il riquadro misura `width` × `height` px. */
  resize(width: number, height: number): void;
}

export function viewsFixture(initial: Partial<DxStateValue> = {}): ViewsFixture {
  const chrome = document.createElement("div");
  chrome.className = "dx";
  const scroller = document.createElement("div");
  const stage = document.createElement("div");
  const papers = document.createElement("div");
  papers.className = "dx-papers";
  stage.append(papers);
  scroller.append(stage);
  chrome.append(scroller);
  document.body.append(chrome);
  let focused = false;
  let size = { width: 1000, height: 800 };
  Object.defineProperty(scroller, "clientWidth", { get: () => size.width });
  Object.defineProperty(scroller, "clientHeight", { get: () => size.height });
  const paneListeners = new Set<() => void>();
  const setTone = vi.fn();
  const requestLook = vi.fn();
  const pane = {
    selection: () => null,
    setSelection: () => {},
    caret: () => null,
    scroller,
    focused: () => focused,
    view: () => ({ u: 96 / 72, tops: [0, 856], widths: [595, 595], heights: [842, 842] }),
    subscribe(listener: () => void) {
      paneListeners.add(listener);
      return () => paneListeners.delete(listener);
    },
  };
  const deps: PartContextDeps = {
    doc: {} as PartContextDeps["doc"],
    file: {} as PartContextDeps["file"],
    pane: pane as unknown as PartContextDeps["pane"],
    painter: { setTone } as unknown as PartContextDeps["painter"],
    layers: { chrome, stage, content: stage } as unknown as PartContextDeps["layers"],
    shell: { requestMode: vi.fn(), requestLook, showPanel: vi.fn() },
    initial: { ...INITIAL, ...initial },
    dev: true,
  };
  const handle = createPartContext(deps);
  return {
    ...handle,
    chrome,
    stage,
    scroller,
    setTone,
    requestLook,
    focus(on) {
      focused = on;
    },
    resize(width, height) {
      size = { width, height };
      for (const listener of [...paneListeners]) listener();
    },
    close() {
      handle.close();
      chrome.remove();
    },
  };
}
