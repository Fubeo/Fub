// Gli indirizzi dei link di un documento (T27, `dxLinkPop` e `dxLinkGo` di `PLAN-ui/src/docx-cmd.js`): che
// cosa si può scrivere nel modulo e dove porta ciò che c'è scritto. Il documento non è fidato: si seguono
// solo pagine web, posta e note del vault; ogni altro schema (`file:`, `javascript:`…) resta fermo.
import type { NoteLink } from "./ports";

export type DocLinkTarget =
  | { readonly kind: "web"; readonly url: string }
  | { readonly kind: "note"; readonly link: NoteLink }
  /** Un segnalibro del documento: qui non porta da nessuna parte. */
  | { readonly kind: "anchor" };

/** L'indirizzo più lungo che il motore tiene, in byte. */
export const LINK_MAX = 4096;

const SCHEME = /^[a-z][\w+.-]*:/i;
const WIKI = /^\[\[([^\]]+)\]\]$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

const decoded = (path: string): string => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

/** Dove porta `raw`; `null` se è vuoto o se il suo schema non si segue. */
export function linkTarget(raw: string): DocLinkTarget | null {
  const text = raw.trim();
  if (!text || CONTROL.test(text)) return null;
  if (text.startsWith("#")) return { kind: "anchor" };
  const wiki = WIKI.exec(text);
  if (!wiki) {
    if (/^www\./i.test(text)) return linkTarget(`https://${text}`);
    if (SCHEME.test(text)) {
      try {
        const url = new URL(text);
        return ["http:", "https:", "mailto:"].includes(url.protocol) ? { kind: "web", url: url.href } : null;
      } catch {
        return null;
      }
    }
    if (/^[\\/]{2}/.test(text)) return null;
  }
  const path = wiki ? wiki[1]!.split("|")[0]!.trim() : decoded(text);
  const cut = path.indexOf("#");
  const page = (cut < 0 ? path : path.slice(0, cut)).trim();
  if (!page) return { kind: "anchor" };
  const point = cut < 0 ? "" : path.slice(cut + 1).trim();
  const block = point.startsWith("^") ? point.slice(1) : null;
  return { kind: "note", link: { page, heading: point && block === null ? point : null, block: block || null, path } };
}

/** L'indirizzo da scrivere nel documento per ciò che si è battuto; `null` se non è un indirizzo che Fub segue. */
export function linkAddress(raw: string): string | null {
  const text = raw.trim();
  if (linkTarget(text) === null) return null;
  const url = /^www\./i.test(text) ? `https://${text}` : text;
  return new TextEncoder().encode(url).length > LINK_MAX ? null : url;
}
