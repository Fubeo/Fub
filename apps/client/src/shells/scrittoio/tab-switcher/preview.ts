// L'anteprima per specie nel commutatore dei file aperti (`piano/cornice-finestra`,
// T16, `switcher.js` 71–88 `swPreview`).
//
// Esporta `registerSwitcherPreview(kind, render)` perché gli altri piani
// (Office `.xl-th`, PDF, Disegno, Lavagna) possano registrare la loro anteprima
// senza modificare il commutatore. Ogni resa riceve un `AbortSignal`: se la
// riga cambia o la tavola si chiude, la lettura in corso si annulla subito e
// nessun dato vecchio entra in `.sw-prev`.
import { detectFrontmatter } from "../../../editors/text/profiles/markdown/frontmatter-range";
import { t } from "../../../i18n/strings";
import type { Tab } from "../../../state/layout";
import { iconEl } from "../../../ui/icons";

export interface SwitcherPreviewContext {
  readonly tab: Tab;
  readonly label: string;
  readonly folder: string;
  readonly where: string;
  readonly text?: string;
  /// Le pagine di un PDF e quanto se n'è letto (`ui/read-progress.ts`).
  readonly reading?: { readonly pages: number; readonly pct: number } | null;
  readonly host: HTMLElement;
  readonly signal: AbortSignal;
}

export type SwitcherPreviewRenderer = (ctx: SwitcherPreviewContext) => void | Promise<void>;

const renderers = new Map<string, SwitcherPreviewRenderer>();

/// Registra un renderer di anteprima per una specie (`"pdf"`, `"xlsx"`, `"docx"`,
/// `"svg"`, `"canvas"`, `"view"`, ecc.) e restituisce il disposer.
export function registerSwitcherPreview(kind: string, render: SwitcherPreviewRenderer): () => void {
  const key = kind.toLowerCase();
  renderers.set(key, render);
  return () => {
    if (renderers.get(key) === render) renderers.delete(key);
  };
}

/// Riconosce la specie di una linguetta dall'estensione o dal tipo.
export function previewKindOf(tab: Tab): string {
  if (tab.k === "view") return `view:${tab.view}`;
  if (tab.k === "shell") return `shell:${tab.shell}`;
  const dot = tab.doc.lastIndexOf(".");
  if (dot < 0) return "md";
  return tab.doc.slice(dot + 1).toLowerCase() || "md";
}

interface MetaRow {
  readonly icon: string;
  readonly text: string;
  /// Quanto si è letto, in evidenza dopo il testo.
  readonly read?: string;
}

/// Le righe con l'icona sotto l'anteprima: cartella, misura, dove si vede.
export function appendMeta(host: HTMLElement, rows: readonly MetaRow[]): void {
  const meta = document.createElement("div");
  meta.className = "sw-meta";
  for (const row of rows) {
    if (!row.text) continue;
    const line = document.createElement("div");
    const ico = iconEl(row.icon);
    if (ico) line.append(ico);
    const span = document.createElement("span");
    span.textContent = row.text;
    if (row.read) {
      const read = document.createElement("span");
      read.className = "sw-read";
      read.textContent = row.read;
      span.append(" · ", read);
    }
    line.append(span);
    meta.append(line);
  }
  host.append(meta);
}

/// «240 pagine · letto il 16%»: la percentuale solo per un PDF lungo già letto.
function readingRow({ pages, pct }: NonNullable<SwitcherPreviewContext["reading"]>): MetaRow {
  return {
    icon: "f-pdf",
    text: pages === 1 ? t("legato.read.page_one") : t("legato.read.pages", { count: String(pages) }),
    read: pct > 0 ? t("legato.read.switcher", { pct }) : undefined,
  };
}

/// Resa predefinita per una nota Markdown (`.sw-page`).
function renderMarkdownPreview(ctx: SwitcherPreviewContext): void {
  const page = document.createElement("div");
  page.className = "sw-page";
  const emo = document.createElement("div");
  emo.className = "sw-emo";
  const h4 = document.createElement("h4");
  h4.textContent = ctx.label;
  page.append(emo, h4);

  const text = ctx.text ?? "";
  const raw = text.slice(detectFrontmatter(text)?.to ?? 0).trimStart();
  const paragraphs = raw
    .split(/\n{2,}/)
    .map((block) => block.replace(/^#+\s+/, "").trim())
    .filter(Boolean)
    .slice(0, 2);
  for (const paragraph of paragraphs) {
    const p = document.createElement("p");
    p.textContent = paragraph;
    page.append(p);
  }
  ctx.host.append(page);

  const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
  appendMeta(ctx.host, [
    { icon: "folder", text: ctx.folder || t("finestra.switcher.vault") },
    ...(ctx.reading ? [readingRow(ctx.reading)] : []),
    ...(words > 0 ? [{ icon: "file", text: t("finestra.switcher.words", { count: String(words) }) }] : []),
    { icon: "eye", text: ctx.where },
  ]);
}

/// Resa predefinita per una vista o linguetta della shell (`.sw-view`).
function renderViewPreview(ctx: SwitcherPreviewContext): void {
  const view = document.createElement("div");
  view.className = "sw-view";
  const badge = document.createElement("span");
  const ico = iconEl("layout-dashboard");
  if (ico) badge.append(ico);
  const h4 = document.createElement("h4");
  h4.textContent = ctx.label;
  const p = document.createElement("p");
  p.textContent = t("finestra.switcher.view_note");
  view.append(badge, h4, p);
  ctx.host.append(view);
  appendMeta(ctx.host, [{ icon: "eye", text: ctx.where }]);
}

/// Disegna l'anteprima in `ctx.host` rispettando `ctx.signal`: se il segnale
/// viene annullato prima o durante una resa asincrona, non scrive nulla in `host`.
export async function renderSwitcherPreview(ctx: SwitcherPreviewContext): Promise<void> {
  if (ctx.signal.aborted) return;
  const kind = previewKindOf(ctx.tab);
  const custom = renderers.get(kind) ?? (ctx.tab.k !== "doc" ? renderers.get(ctx.tab.k) : undefined);

  const staging = document.createElement("div");
  const stagedCtx: SwitcherPreviewContext = { ...ctx, host: staging };
  if (custom) {
    await custom(stagedCtx);
  } else if (ctx.tab.k === "doc") {
    renderMarkdownPreview(stagedCtx);
  } else {
    renderViewPreview(stagedCtx);
  }
  if (ctx.signal.aborted) return;
  ctx.host.replaceChildren(...staging.childNodes);
}

/// Svuota il registro (per i test).
export function resetSwitcherPreviews(): void {
  renderers.clear();
}
