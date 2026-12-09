// Gli aiuti comuni ai test della superficie del disegno (`surface.test.ts`,
// `surface-export.test.ts`): il disegno di prova, i gesti e ciò che si vede.
// I finti dell'host restano in ogni file di test, perché `vi.mock` vale lì.

import type { SettingEntry } from "../../host/contract";
import { doc } from "./scene/test-support";
import { LAYER } from "./tools/test-support";

export const SOURCE = doc(
  `<title>Casa</title>${LAYER}<rect id="o1a2b3c4d" x="60" y="60" width="20" height="20" fill="none" stroke="#000000" stroke-width="2"/></g>`,
);
export const FOREIGN = SOURCE.replace(' fub:version="1"', "");
export const DOCTYPE = `<!DOCTYPE svg>${SOURCE}`;

export const MOUSE = { pointerId: 1, pointerType: "mouse" } as const;

/// I caratteri dell'app, già letti e vuoti: happy-dom non ha il server
/// dell'app da cui leggerli.
export const NO_FONTS = { now: () => "", load: async () => "" };

export function pointer(type: string, init: PointerEventInit): PointerEvent {
  return new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, isPrimary: true, ...init });
}

let clock = 100;

/// Un rettangolo disegnato col mouse sul foglio di `at`.
export function drawRect(at: HTMLElement): void {
  at.querySelector<HTMLButtonElement>('.draw-tool[data-tool="rect"]')!.click();
  const sheet = at.querySelector<HTMLElement>(".draw-surface")!;
  const event = (type: string, x: number, y: number, buttons: number): PointerEvent => {
    const e = pointer(type, { ...MOUSE, button: type === "pointermove" ? -1 : 0, buttons, pressure: buttons ? 0.5 : 0, clientX: x, clientY: y });
    Object.defineProperty(e, "timeStamp", { value: (clock += 8) });
    return e;
  };
  sheet.dispatchEvent(event("pointerdown", 10, 10, 1));
  sheet.dispatchEvent(event("pointermove", 30, 25, 1));
  sheet.dispatchEvent(event("pointerup", 30, 25, 0));
}

export function key(at: HTMLElement, init: KeyboardEventInit): void {
  at.querySelector<HTMLElement>(".draw-surface")!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
}

export const undo = (at: HTMLElement): void => key(at, { key: "z", ctrlKey: true });

export const shown = (at: HTMLElement): { notice: string | null; adopt: boolean; draw: boolean; read: boolean } => {
  const notice = at.querySelector<HTMLElement>(".vector-notice")!;
  return {
    notice: notice.hidden ? null : notice.querySelector(".vector-notice-text")!.textContent,
    adopt: !at.querySelector<HTMLElement>(".vector-notice-action")!.hidden,
    draw: !at.querySelector<HTMLElement>(".vector-draw")!.hidden,
    read: !at.querySelector<HTMLElement>(".vector-read")!.hidden,
  };
};

/// Le righe di `text` coi loro terminatori.
export const lines = (text: string): string[] => text.split(/(?<=\n)/);

/// Una chiave di `fub.draw`, di serie finché non si sceglie.
export const drawSetting = (key: "draw.workspace" | "draw.toolbar", value: string | string[] = key === "draw.workspace" ? "full" : []): SettingEntry =>
  ({
    spec: {
      key,
      label: key,
      description: "",
      group: "Disegni",
      scope: "vault",
      kind: key === "draw.workspace" ? { kind: "choice", default: "full", options: [{ value: "full", label: "Completo" }, { value: "simple", label: "Semplice" }] } : { kind: "list", default: [] },
      program_writable: false,
    },
    value,
    source: "default",
  }) as SettingEntry;
