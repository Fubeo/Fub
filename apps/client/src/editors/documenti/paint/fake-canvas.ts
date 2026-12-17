// Una tela finta per le prove del pittore (piano dell'editor Word, T19):
// registra in ordine ogni chiamata e ogni proprietà scritta, così una prova
// vede che ogni voce della lista va nella chiamata giusta.

/** Un numero corto e stabile, per leggere le chiamate. */
function short(value: unknown): string {
  if (typeof value === "number") return String(Math.round(value * 1000) / 1000);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(short).join(",")}]`;
  if (value !== null && typeof value === "object" && "d" in value) return "path";
  return String(value);
}

export interface FakeCanvas {
  readonly ctx: CanvasRenderingContext2D;
  /** Le chiamate e le scritture, come `fillRect(1,2,3,4)` o `fillStyle="#000000"`. */
  readonly calls: string[];
  /** Solo le chiamate il cui nome è fra `names`. */
  only(...names: string[]): string[];
  /** Dice da qui in poi che il contesto è perso. */
  lose(lost: boolean): void;
}

export function createFakeCanvas(): FakeCanvas {
  const calls: string[] = [];
  const props = new Map<PropertyKey, unknown>();
  let lost = false;
  const ctx = new Proxy(
    {},
    {
      get(_target, prop) {
        if (props.has(prop)) return props.get(prop);
        if (prop === "isContextLost") return () => lost;
        if (prop === "then") return undefined;
        return (...args: unknown[]) => {
          calls.push(`${String(prop)}(${args.map(short).join(",")})`);
        };
      },
      set(_target, prop, value: unknown) {
        props.set(prop, value);
        calls.push(`${String(prop)}=${short(value)}`);
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    calls,
    only: (...names) => calls.filter((call) => names.some((name) => call.startsWith(`${name}(`) || call.startsWith(`${name}=`))),
    lose: (value) => {
      lost = value;
    },
  };
}

/** Un `Path2D` finto: tiene il suo `d`. */
export const fakePath = (d: string): Path2D => ({ d }) as unknown as Path2D;
