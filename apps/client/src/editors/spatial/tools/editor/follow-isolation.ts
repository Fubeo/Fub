// L'editor del disegno: il gruppo isolato attraverso un passo o un testo
// nuovo. Dentro di lui si sceglie e si cancella tutto (Ctrl+A), quindi vale la
// regola della selezione (`follow-steps.ts`, `follow-text.ts`): resta lui, o si
// esce dall'isolamento, mai un altro al suo posto. Lo stesso per le istanze da
// cui si è entrati nei simboli.

import type { ElementPart } from "../../scene/model";
import type { Op } from "../../scene/ops";
import type { EditorContext } from "./context";
import { stepFollower } from "./follow-steps";

/// L'isolamento con le chiavi che dà `follow`. Si chiama prima di rinfrescare
/// la superficie.
export function followIsolation(ctx: EditorContext, follow: (key: string) => string | null): void {
  const isolation = ctx.isolation;
  if (isolation === null) return;
  const key = follow(isolation.key);
  const through = isolation.through.map(follow);
  ctx.isolation = key === null || through.includes(null) ? null : { key, tag: isolation.tag, through: through as string[] };
  ctx.isolatedFor = null;
}

/// L'isolamento attraverso un passo: si chiama prima che si scriva, e ciò che
/// rende dopo, come [`stepFollower`]. I suoi nodi si seguono anche quando
/// hanno un id: un salto all'indietro può toglierlo.
export function isolationFollower(ctx: EditorContext): (written: Op, inverse?: Op) => void {
  const node = ctx.isolation === null ? null : ctx.isolatedNode();
  if (node === null) return () => {};
  const nodes = new Map<string, ElementPart>([node, ...ctx.isolatedThrough()].map((each) => [ctx.keyOfNode(each), each]));
  const followed = stepFollower([...nodes.keys()], (key) => nodes.get(key) ?? null);
  return (written, inverse) => followIsolation(ctx, followed(written, inverse));
}
