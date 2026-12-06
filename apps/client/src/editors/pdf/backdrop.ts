// Sfondo sicuro per gli elementi di un `.fubann` che lo store vivo non riconosce
// (testi, immagini, filtri, colori `url(#…)` / `var(--x)`, elementi di terzi, T17).
//
// Regole copiate da `media/pdf-annotations.ts` (senza importarlo, perché lo toglie T13):
// ogni pagina diventa un documento SVG autonomo mostrato in un `<img>` da `blob:`,
// dove `<script>` e risorse esterne (`<image href="https://…">`) non partono mai.
import { A4, pdfOf, verdict, type PdfFacts, type RootFacts } from "../spatial/pdf/pages";
import { digest as digestOf, pageSize, positive } from "../spatial/scene/annotations";
import { openSource, ReadError } from "../spatial/scene/read";
import { href } from "../spatial/scene/values";
import { isSvg, NS_FUB, NS_NONE, valueOf, type ElementNode } from "../spatial/scene/xml";

const ROOT_VIEW: ReadonlySet<string> = new Set([
  "x",
  "y",
  "width",
  "height",
  "viewBox",
  "preserveAspectRatio",
  "transform",
  "style",
]);

const RESOURCES: ReadonlySet<string> = new Set([
  "defs",
  "style",
  "symbol",
  "linearGradient",
  "radialGradient",
  "pattern",
  "marker",
  "clipPath",
  "mask",
  "filter",
]);

export type BackdropNotice =
  | "media.pdf.annotations_foreign"
  | "media.pdf.annotations_unreadable"
  | "pdf.changed"
  | "pdf.changed.pages";

export interface PageBackdrop {
  readonly root: RootFacts;
  /// SVG autonomo della pagina (1-based) con soli gli elementi non riconosciuti come segni vivi,
  /// oppure `null` se la pagina non ha elementi residui.
  svg(page: number, size?: readonly [number, number]): string | null;
}

export type BackdropRead =
  | { readonly kind: "ok"; readonly backdrop: PageBackdrop; readonly notice: BackdropNotice | null }
  | { readonly kind: "foreign"; readonly notice: "media.pdf.annotations_foreign" }
  | { readonly kind: "unreadable"; readonly notice: "media.pdf.annotations_unreadable" }
  | { readonly kind: "elsewhere"; readonly notice: null };

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}

function coord(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

/// Rimuove dal frammento di un gruppo pagina gli intervalli `[start, end)` degli elementi
/// già portati nello store come segni vivi.
function stripLiveChildren(
  source: string,
  group: ElementNode,
  nodes: ReturnType<typeof openSource>["doc"]["nodes"],
  liveIds: ReadonlySet<string>,
): { raw: string; hasRemainder: boolean } {
  const skip: [number, number][] = [];
  let keptChildren = 0;
  for (const childIdx of group.children) {
    const node = nodes[childIdx];
    if (!node || node.kind !== "element") continue;
    const id = valueOf(node, NS_NONE, "id");
    if (id && liveIds.has(id)) {
      skip.push([node.start, node.end]);
    } else {
      keptChildren++;
    }
  }
  if (keptChildren === 0) return { raw: "", hasRemainder: false };
  if (skip.length === 0) {
    return { raw: source.slice(group.start, group.end), hasRemainder: true };
  }
  skip.sort((a, b) => a[0] - b[0]);
  let out = "";
  let cursor = group.start;
  for (const [s, e] of skip) {
    if (s > cursor) out += source.slice(cursor, s);
    if (e > cursor) cursor = e;
  }
  if (cursor < group.end) out += source.slice(cursor, group.end);
  return { raw: out, hasRemainder: true };
}

/// Costruisce i fogli di sfondo sicuro per gli elementi non gestiti come segni vivi.
export function readBackdrop(
  source: string,
  fubannId: string,
  pdfId: string,
  liveIds: ReadonlySet<string> = new Set(),
  pdfFacts?: PdfFacts,
): BackdropRead {
  let opened: ReturnType<typeof openSource>;
  try {
    opened = openSource(source);
  } catch (error) {
    if (error instanceof ReadError) {
      return { kind: "unreadable", notice: "media.pdf.annotations_unreadable" };
    }
    throw error;
  }
  const { doc } = opened;
  if (opened.status === "foreign") {
    return { kind: "foreign", notice: "media.pdf.annotations_foreign" };
  }
  if (
    opened.readOnly.includes("invalid-version") ||
    opened.readOnly.includes("future-version") ||
    !doc.complete
  ) {
    return { kind: "unreadable", notice: "media.pdf.annotations_unreadable" };
  }

  const text = doc.source.text;
  const root = doc.element(doc.root)!;
  const written = valueOf(root, NS_FUB, "annotates");
  const target = written === undefined ? null : href(written);
  const facts: RootFacts = {
    annotates:
      target === null
        ? { kind: "absent" }
        : target.kind === "vault"
          ? { kind: "vault", url: target.url }
          : { kind: "other" },
    digest: digestOf(valueOf(root, NS_FUB, "digest")),
    pages: positive(valueOf(root, NS_FUB, "pages")),
  };
  if (pdfOf(fubannId, facts.annotates) !== pdfId) {
    return { kind: "elsewhere", notice: null };
  }

  let head = `<${root.name}`;
  for (const attr of root.attrs) {
    if (attr.ns === NS_NONE && ROOT_VIEW.has(attr.local)) continue;
    head += ` ${attr.name}="${escapeAttribute(attr.value)}"`;
  }
  const doctype =
    doc.doctype === null
      ? ""
      : text.slice(doc.nodes[doc.doctype]!.start, doc.nodes[doc.doctype]!.end);

  let resources = "";
  const pages = new Map<number, { raw: string; size: readonly [number, number] | null }[]>();
  for (const child of root.children) {
    const element = doc.element(child);
    if (element === null || element.ns !== root.ns) continue;
    if (isSvg(element, "g")) {
      const number = positive(valueOf(element, NS_FUB, "page"));
      if (number !== null) {
        const stripped = stripLiveChildren(text, element, doc.nodes, liveIds);
        if (stripped.hasRemainder) {
          const list = pages.get(number) ?? [];
          list.push({ raw: stripped.raw, size: pageSize(valueOf(element, NS_FUB, "page-size")) });
          pages.set(number, list);
        }
        continue;
      }
    }
    if (RESOURCES.has(element.local)) {
      resources += text.slice(element.start, element.end);
    }
  }
  const firstSize =
    [...pages.values()].flat().find((group) => group.size !== null)?.size ?? null;

  let notice: BackdropNotice | null = null;
  if (pdfFacts && (facts.digest !== null || facts.pages !== null)) {
    const v = verdict(facts, pdfFacts);
    if (v.state === "changed") {
      notice = facts.digest === null ? "pdf.changed.pages" : "pdf.changed";
    }
  }

  const cache = new Map<string, string>();
  const backdrop: PageBackdrop = {
    root: facts,
    svg(page, size) {
      const groups = pages.get(page);
      if (!groups || groups.length === 0) return null;
      const [width, height] =
        size ?? groups.find((g) => g.size !== null)?.size ?? firstSize ?? A4;
      const key = `${page} ${width} ${height}`;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const w = coord(width);
      const h = coord(height);
      const out = `${doctype}${head} width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${resources}${groups.map((g) => g.raw).join("")}</${root.name}>`;
      cache.set(key, out);
      return out;
    },
  };
  return { kind: "ok", backdrop, notice };
}

/// Monta un SVG di sfondo in un `<img>` da `blob:` (confine di sicurezza: niente script né rete).
export function createBackdropImage(svg: string): { img: HTMLImageElement; revoke: () => void } {
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const img = document.createElement("img");
  img.alt = "";
  img.draggable = false;
  img.src = url;
  return {
    img,
    revoke() {
      URL.revokeObjectURL(url);
    },
  };
}
