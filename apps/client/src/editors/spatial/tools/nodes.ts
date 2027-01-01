// I nodi di un tracciato: sottotracciati di nodi e segmenti, e i segmenti che
// se ne scrivono. Senza DOM.
//
// - **Un nodo** è un punto per cui il tracciato passa: l'inizio di un
//   sottotracciato e la fine di ogni segmento. In un sottotracciato chiuso
//   l'ultimo segmento torna al primo nodo.
// - **Un segmento resta del suo tipo**: linea, quadratica, cubica, arco.

import type { Curve } from "../scene/curves";
import type { Segment } from "../scene/geometry";
import type { Point } from "../scene/matrix";

/// Un segmento senza il suo punto d'arrivo, che è il nodo dopo.
export type Link =
  | { readonly kind: "line" }
  | { readonly kind: "quad"; readonly control: Point }
  | { readonly kind: "cubic"; readonly c1: Point; readonly c2: Point }
  | { readonly kind: "arc"; readonly radii: Point; readonly rotation: number; readonly large: boolean; readonly sweep: boolean };

/// Un sottotracciato: i nodi, e i segmenti da un nodo al successivo. Aperto
/// ha un segmento meno dei nodi; chiuso ne ha tanti quanti, e l'ultimo
/// torna al primo nodo.
export interface Subpath {
  readonly nodes: readonly Point[];
  readonly links: readonly Link[];
  readonly closed: boolean;
}

function curveOf(link: Link, to: Point): Curve {
  switch (link.kind) {
    case "line": return { kind: "line", to };
    case "quad": return { kind: "quad", control: link.control, to };
    case "cubic": return { kind: "cubic", c1: link.c1, c2: link.c2, to };
    case "arc": return { kind: "arc", radii: link.radii, rotation: link.rotation, large: link.large, sweep: link.sweep, to };
  }
}

// ---------------------------------------------------------------------------
// Scrittura.
// ---------------------------------------------------------------------------

/// I segmenti di `subs`, come li scrive `pathData`. Un sottotracciato chiuso
/// da una linea si chiude con `Z` e basta.
export function writeNodes(subs: readonly Subpath[]): Segment[] {
  const out: Segment[] = [];
  for (const sub of subs) {
    const n = sub.nodes.length;
    if (n === 0) continue;
    out.push({ kind: "move", to: sub.nodes[0]! });
    sub.links.forEach((link, i) => {
      if (sub.closed && i === sub.links.length - 1 && link.kind === "line") return;
      out.push(curveOf(link, sub.nodes[(i + 1) % n]!));
    });
    if (sub.closed) out.push({ kind: "close" });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Nodi e segmenti.
// ---------------------------------------------------------------------------

const endOf = (sub: Subpath, link: number): number => (link + 1) % sub.nodes.length;

/// Il segmento `link` come curva, col punto da cui parte.
export function curveAt(sub: Subpath, link: number): { readonly from: Point; readonly curve: Curve } {
  return { from: sub.nodes[link]!, curve: curveOf(sub.links[link]!, sub.nodes[endOf(sub, link)]!) };
}
