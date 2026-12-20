// Il caricamento: la frase e la pagina che pulsa sono della superficie; qui
// solo ciò che cambia quando l'apertura dura a lungo.
import type { Disposer, DxPartContext } from "../context";
import { openLifetime } from "../../../ui/lifetime";
import { writeNamed } from "../named";
import { docStateText } from "./strings";

/** Dopo quanto l'apertura dice che ci vuole più del solito. */
export const SLOW_MS = 2000;

export function mountLoading(ctx: DxPartContext): Disposer {
  const life = openLifetime();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const sync = (): void => {
    if (ctx.file.status() !== "opening") {
      stop();
      return;
    }
    if (timer !== null) return;
    timer = setTimeout(() => {
      if (ctx.file.status() === "opening") writeNamed(ctx.layers.loading, (name) => docStateText("slow", { name: name! }), ctx.file.name());
    }, SLOW_MS);
  };
  life.add(ctx.file.subscribe(sync));
  life.add(stop);
  sync();
  return () => life.close();
}
