// L'oggetto scelto, letto dalla selezione: serve alla parte degli oggetti e a chi scrive, che al suo turno
// non deve scambiarlo per testo.
import type { DxPartContext } from "./context";
import type { DocObject, DocPos, DocSelection, DocStory } from "./engine/protocol";

/** Quanto è lungo un oggetto nel testo del motore, al più: un carattere di tre byte. */
export const OBJECT_LEN = 3;

/** Il nome di una posizione, per confrontarla. */
export const posKey = (pos: DocPos): string => JSON.stringify([pos.story, pos.path, pos.off]);

/**
 * Dove comincerebbe l'oggetto scelto da `selection`, o `null` se è certo testo. Non dice che lì ce n'è uno:
 * anche tre lettere sono lunghe così, e lo sa solo il motore (`chosenObjects`).
 */
export function objectStart(selection: DocSelection | null): DocPos | null {
  if (!selection) return null;
  const { anchor, focus } = selection;
  if (JSON.stringify([anchor.story, anchor.path]) !== JSON.stringify([focus.story, focus.path])) return null;
  const length = Math.abs(anchor.off - focus.off);
  if (length === 0 || length > OBJECT_LEN) return null;
  return anchor.off < focus.off ? anchor : focus;
}

type Chosen = Pick<DxPartContext, "doc" | "pane">;

/**
 * Gli oggetti che la selezione del riquadro sceglie adesso, il principale per primo e ognuno una volta sola;
 * nessuno se è testo. Il motore si interroga solo nel dubbio.
 */
export async function chosenObjects(ctx: Chosen): Promise<readonly DocObject[]> {
  const start = objectStart(ctx.pane.selection());
  if (!start) return [];
  const places = new Map([start, ...ctx.pane.also()].map((pos) => [posKey(pos), pos] as const));
  const { objects } = await ctx.doc.objects({ pos: [...places.values()] });
  return objects[0] ? objects.filter((object): object is DocObject => object !== null) : [];
}

/** Il principale di `chosenObjects`, `null` se è scelto del testo. */
export const chosenObject = async (ctx: Chosen): Promise<DocObject | null> => (await chosenObjects(ctx))[0] ?? null;

/** L'oggetto che mostra `story` in quella pagina: la casella, o il gruppo che la contiene; `null` per una nota. */
export async function boxShowing(ctx: Pick<DxPartContext, "doc">, page: number, story: DocStory): Promise<DocObject | null> {
  if (story === "body") return null;
  const { objects } = await ctx.doc.objects({ page });
  return objects.find((object) => object?.parts.includes(story.part)) ?? null;
}

/** Il cursore subito dopo ciò che è scelto. */
export function after(selection: DocSelection): DocSelection {
  const { anchor, focus } = selection;
  const end = anchor.off > focus.off ? anchor : focus;
  return { anchor: end, focus: end };
}
