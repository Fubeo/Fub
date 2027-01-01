// Gli appunti di un altro programma, portati a un HTML che il convertitore sa
// leggere. Google Docs scrive il grassetto in uno stile, Word fa degli elenchi
// dei paragrafi con un pallino davanti, una pagina con formule le mostra in
// mille `span`: qui ciascuno torna al tag che dice la stessa cosa.
//
// Si lavora su un documento inerte (`DOMParser` non carica e non esegue
// niente), prima del sanitizzatore, che resta l'unico a decidere cosa passa.

/// Il segno di una formula nel codice: lo scrive `formulas`, lo legge la
/// regola di `paste.ts`. Passa dal sanitizzatore come la lingua di un codice.
export const TEX_CLASS = "language-fub-tex";
export const TEX_DISPLAY_CLASS = "language-fub-tex-display";

const BLOCKS = new Set([
  "P", "DIV", "UL", "OL", "LI", "TABLE", "PRE", "BLOCKQUOTE", "HR", "SECTION", "ARTICLE",
  "H1", "H2", "H3", "H4", "H5", "H6", "DL", "DETAILS", "FIGURE",
]);

const isBlock = (node: Node | null): boolean => node !== null && BLOCKS.has(node.nodeName);
const isBlank = (node: Node): boolean =>
  node.nodeType === Node.COMMENT_NODE || (node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() === "");

function all(root: ParentNode, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

function moveChildren(from: Node, to: Node): void {
  while (from.firstChild) to.appendChild(from.firstChild);
}

function unwrap(el: Element): void {
  while (el.firstChild) el.parentNode!.insertBefore(el.firstChild, el);
  el.remove();
}

/// Il vicino che conta, saltando spazi e commenti.
function neighbour(node: Node, side: "previousSibling" | "nextSibling"): Node | null {
  let at = node[side];
  while (at && isBlank(at)) at = at[side];
  return at;
}

const declared = (el: Element, name: string): string =>
  new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(el.getAttribute("style") ?? "")?.[1]!.trim().toLowerCase() ?? "";

// ── I caratteri ─────────────────────────────────────────────────────────────

/// Il formato che uno `span` porta nello stile. Un titolo è già in evidenza, e
/// un link è già sottolineato: lì lo stile non aggiunge niente.
function styledSpans(body: HTMLElement): void {
  for (const span of all(body, "span[style]")) {
    if (!(span.textContent ?? "").trim() || Array.from(span.children).some(isBlock)) continue;
    const tags: string[] = [];
    const align = declared(span, "vertical-align");
    if (align === "super") tags.push("sup");
    if (align === "sub") tags.push("sub");
    const lines = `${declared(span, "text-decoration")} ${declared(span, "text-decoration-line")}`;
    if (lines.includes("line-through") && !span.closest("del, s")) tags.push("del");
    if (lines.includes("underline") && !span.closest("a, u") && !span.querySelector("a")) tags.push("u");
    if (/^(italic|oblique)/.test(declared(span, "font-style")) && !span.closest("em")) tags.push("em");
    if (/^(bold|bolder|[6-9]00)$/.test(declared(span, "font-weight")) && !span.closest("strong, h1, h2, h3, h4, h5, h6, th")) {
      tags.push("strong");
    }
    for (const tag of tags) {
      const wrapper = body.ownerDocument.createElement(tag);
      moveChildren(span, wrapper);
      span.append(wrapper);
    }
    if (tags.length) unwrap(span);
  }
  // Un tratto spezzato in più `span` resta un tratto solo: `**a****b**` non si
  // leggerebbe.
  for (const el of all(body, "strong, em, del, u, sub, sup")) {
    let next = el.nextSibling;
    while (next && next.nodeName === el.nodeName) {
      moveChildren(next, el);
      next.remove();
      next = el.nextSibling;
    }
  }
}

// ── Gli elenchi ─────────────────────────────────────────────────────────────

const WORD_ITEM = /mso-list:\s*(l\d+)\s+level(\d+)/i;
const WORD_ORDERED = /^\s*\(?(?:(\d+)|[a-z]{1,2}|[ivxlc]+)[.)]/i;

/// Gli elenchi di Word: paragrafi con il livello nello stile e il segno in uno
/// `span` da ignorare.
function wordLists(body: HTMLElement): void {
  let open: { level: number; id: string; list: HTMLElement }[] = [];
  let last: Element | null = null;
  for (const item of all(body, "p[style*='mso-list'], div[style*='mso-list']")) {
    const found = WORD_ITEM.exec(item.getAttribute("style") ?? "");
    if (!found) continue;
    if (last === null || neighbour(item, "previousSibling") !== last) open = [];
    const level = Number(found[2]);
    const mark = all(item, "span[style*='mso-list']").find((span) => /mso-list:\s*ignore/i.test(span.getAttribute("style") ?? ""));
    const ordered = mark ? WORD_ORDERED.exec(mark.textContent ?? "") : null;
    mark?.remove();
    const tag = ordered ? "OL" : "UL";
    while (open.length && open[open.length - 1]!.level > level) open.pop();
    const same = open[open.length - 1];
    if (same && same.level === level && (same.id !== found[1] || same.list.nodeName !== tag)) open.pop();
    let top = open[open.length - 1];
    if (!top || top.level < level) {
      const list = body.ownerDocument.createElement(tag);
      if (ordered?.[1] && ordered[1] !== "1") list.setAttribute("start", ordered[1]);
      if (top) top.list.lastElementChild!.append(list);
      else {
        item.before(list);
        last = list;
      }
      top = { level, id: found[1]!, list };
      open.push(top);
    }
    const entry = body.ownerDocument.createElement("li");
    moveChildren(item, entry);
    top.list.append(entry);
    item.remove();
  }
}

/// Un sottoelenco scritto accanto alle voci e non dentro una voce (Google
/// Docs, vecchie pagine) torna figlio della voce che lo precede; una voce fatta
/// di un paragrafo solo è il suo testo; le caselle di Docs sono caselle.
function plainLists(body: HTMLElement): void {
  for (const nested of all(body, "ul > ul, ul > ol, ol > ul, ol > ol")) {
    const before = nested.previousElementSibling;
    if (before?.nodeName === "LI") before.append(nested);
    else unwrap(nested);
  }
  for (const item of all(body, "li")) {
    const paragraphs = Array.from(item.children).filter((child) => child.nodeName === "P");
    if (paragraphs.length === 1 && Array.from(item.childNodes).every((child) =>
      child === paragraphs[0] || isBlank(child) || ["UL", "OL", "IMG", "INPUT"].includes(child.nodeName))) unwrap(paragraphs[0]!);
    if (item.getAttribute("role") !== "checkbox" || item.querySelector(":scope > input")) continue;
    for (const drawn of Array.from(item.children)) {
      if (drawn.nodeName === "IMG" && drawn.getAttribute("aria-roledescription") === "checkbox") drawn.remove();
    }
    const box = body.ownerDocument.createElement("input");
    box.setAttribute("type", "checkbox");
    if (item.getAttribute("aria-checked") === "true") box.setAttribute("checked", "");
    item.prepend(box);
  }
}

// ── Il codice e le formule ──────────────────────────────────────────────────

/// Il testo di un codice con le sue righe: un `<br>` e la fine di un blocco
/// vanno a capo.
function codeText(root: Node): string {
  let out = "";
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) out += node.textContent ?? "";
    else if (node.nodeName === "BR") out += "\n";
    else {
      const block = node !== root && isBlock(node);
      if (block && out && !out.endsWith("\n")) out += "\n";
      const before = out.length;
      for (const child of Array.from(node.childNodes)) visit(child);
      if (block && (out.length === before || !out.endsWith("\n"))) out += "\n";
    }
  };
  visit(root);
  return out;
}

/// La lingua che la pagina dichiara, sul codice o su chi lo contiene.
function languageOf(el: Element): string {
  for (let at: Element | null = el, up = 0; at && up < 3; at = at.parentElement, up++) {
    const found = /(?:^|\s)(?:language-|lang-|highlight-source-)([\w+#-]+)/.exec(at.getAttribute("class") ?? "");
    if (found) return found[1]!;
  }
  return "";
}

function asCode(el: Element, text: string, language: string): void {
  const doc = el.ownerDocument;
  const pre = doc.createElement("pre");
  const code = doc.createElement("code");
  if (language) code.className = `language-${language}`;
  code.textContent = text;
  pre.append(code);
  el.replaceWith(pre);
}

/// Un `<pre>` tiene le sue righe anche senza `<code>`, e così il codice che un
/// editor copia come righe in un riquadro `white-space: pre`.
function codeBlocks(body: HTMLElement, language: string): void {
  for (const pre of all(body, "pre")) {
    if (!body.contains(pre) || !(pre.textContent ?? "").trim()) continue;
    const inner = all(pre, "code");
    // I numeri di riga o altro testo accanto al codice non si buttano.
    const source = inner.length === 1 && inner[0]!.textContent?.trim() === pre.textContent?.trim() ? inner[0]! : pre;
    asCode(pre, codeText(source), languageOf(source));
  }
  const only = body.children.length === 1 ? body.firstElementChild! : null;
  if (only?.nodeName !== "DIV" || declared(only, "white-space") !== "pre") return;
  const text = codeText(only);
  if (text.trim().includes("\n")) asCode(only, text, language);
}

/// Una formula resa (KaTeX, MathML, Wikipedia) porta con sé il suo TeX: resta
/// quello, al posto dei segni disegnati.
function formulas(body: HTMLElement): void {
  for (const note of all(body, "annotation[encoding='application/x-tex']")) {
    if (!body.contains(note)) continue;
    const root = note.closest(".katex-display") ?? note.closest(".katex, .mwe-math-element") ?? note.closest("math");
    const tex = (note.textContent ?? "").replace(/\s+/g, " ").trim().replace(/^\{\\(?:display|text)style ([^]*)\}$/, "$1").trim();
    if (!root || !tex || /(?:^|[^\\])\$/.test(tex)) continue;
    const display = root.matches(".katex-display") || root.matches("math[display='block']")
      || root.querySelector("math[display='block']") !== null;
    const code = body.ownerDocument.createElement("code");
    code.className = display ? TEX_DISPLAY_CLASS : TEX_CLASS;
    code.textContent = tex;
    root.replaceWith(code);
  }
}

/// Un `<br>` fra due blocchi è una riga vuota che i paragrafi hanno già.
function breaksBetweenBlocks(body: HTMLElement): void {
  for (const br of all(body, "br")) {
    const before = neighbour(br, "previousSibling");
    const after = neighbour(br, "nextSibling");
    if ((isBlock(before) || isBlock(after)) && (!before || isBlock(before)) && (!after || isBlock(after) || after.nodeName === "BR")) br.remove();
  }
}

/// Il puntino di un pixel che conta le letture non è un'immagine.
function trackingPixels(body: HTMLElement): void {
  for (const img of all(body, "img")) {
    if (/^[01](?:px)?$/.test(img.getAttribute("width") ?? "") && /^[01](?:px)?$/.test(img.getAttribute("height") ?? "")) img.remove();
  }
}

/// Riscrive il corpo degli appunti coi tag che dicono ciò che lo stile
/// mostrava. `language` è la lingua del codice, se l'editor di partenza la dice.
export function readForeignHtml(body: HTMLElement, language = ""): void {
  trackingPixels(body);
  formulas(body);
  codeBlocks(body, language);
  wordLists(body);
  plainLists(body);
  styledSpans(body);
  breaksBetweenBlocks(body);
  for (const summary of all(body, "summary")) {
    const line = body.ownerDocument.createElement("p");
    moveChildren(summary, line);
    summary.replaceWith(line);
  }
}

/// La lingua che VS Code scrive accanto al codice copiato, `null` se gli
/// appunti non vengono da lì.
export function editorLanguage(data: string): string | null {
  if (!data) return null;
  try {
    const mode = (JSON.parse(data) as { mode?: unknown } | null)?.mode;
    return typeof mode === "string" && /^[\w+#-]+$/.test(mode) ? mode : "";
  } catch {
    return "";
  }
}
