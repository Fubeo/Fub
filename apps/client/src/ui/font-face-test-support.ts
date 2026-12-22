// Il `FontFace` di WebKit per le prove di chi fa facce dai byte: pronto appena
// costruito, ma chi ne chiede la promessa lo tiene vivo per sempre (#920). I
// byte che cominciano con `BROKEN` non sono un carattere.
import { vi } from "vitest";

export const BROKEN = 0xff;

/** Mette il `FontFace` finto; `kept` sono le facce che non se ne vanno più. */
export function webkitFaces() {
  const kept = new Set<object>();
  let made = 0;
  class WebKitFace {
    readonly status: FontFaceLoadStatus;
    constructor(
      readonly family: string,
      data: ArrayBuffer | Uint8Array,
    ) {
      made += 1;
      this.status = new Uint8Array(data)[0] === BROKEN ? "error" : "loaded";
    }
    get loaded(): Promise<this> {
      kept.add(this);
      return this.status === "error" ? Promise.reject(new Error("not a font")) : Promise.resolve(this);
    }
    load(): Promise<this> {
      return this.loaded;
    }
  }
  vi.stubGlobal("FontFace", WebKitFace);
  return { kept, made: () => made };
}
