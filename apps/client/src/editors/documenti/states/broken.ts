// Il file che non si apre: al posto del documento, che cosa è successo e
// «Riprova». Fub non scrive mai sul file: chi lo ripara lo ritrova intero.
import { errorText } from "../../../host/errors";
import { DocumentPackageFailure } from "../../../host/contract-documents";
import { onLanguage } from "../../../i18n/strings";
import { iconEl } from "../../../ui/icons";
import { openLifetime } from "../../../ui/lifetime";
import type { Disposer, DxPartContext } from "../context";
import { writeNamed } from "../named";
import { docStateText } from "./strings";

const MEGABYTE = 1024 * 1024;

/** Che cosa è successo, e quando serve il perché che dà l'host. */
function explain(p: HTMLElement, name: string, error: unknown): string {
  const detail = error instanceof DocumentPackageFailure ? error.detail : null;
  if (detail?.kind === "unreadable_package") {
    writeNamed(p, (n) => docStateText("brokenFile", { name: n! }), name);
    return docStateText("repairHint");
  }
  if (detail?.kind === "too_large") {
    writeNamed(p, (n) => docStateText("brokenLarge", { name: n!, limit: Math.floor(detail.limit / MEGABYTE) }), name);
    return "";
  }
  writeNamed(p, (n) => docStateText("brokenOther", { name: n! }), name);
  return errorText(error);
}

export function mountBroken(ctx: DxPartContext): Disposer {
  const { root, chrome } = ctx.layers;
  const life = openLifetime();
  let card: HTMLElement | null = null;
  /** «Riprova» aveva il fuoco: dopo la prova torna qui, o va al documento. */
  let refocus = false;

  const remove = (): void => {
    card?.remove();
    card = null;
    root.removeAttribute("data-broken");
  };

  const draw = (): void => {
    const doc = root.ownerDocument;
    const held = card?.contains(doc.activeElement) ?? false;
    card?.remove();
    const el = doc.createElement("div");
    el.className = "dx-err";
    el.setAttribute("role", "alert");
    const icon = iconEl("warning");
    icon?.setAttribute("width", "28");
    icon?.setAttribute("height", "28");
    const title = doc.createElement("h3");
    title.textContent = docStateText("brokenTitle");
    const text = doc.createElement("p");
    const why = explain(text, ctx.file.name(), ctx.file.error());
    const actions = doc.createElement("div");
    actions.className = "dx-err-do";
    const retry = doc.createElement("button");
    retry.type = "button";
    retry.className = "of-btn";
    retry.textContent = docStateText("retry");
    retry.addEventListener("click", () => {
      refocus = true;
      void ctx.file.retry();
    });
    actions.append(retry);
    el.append(...(icon ? [icon] : []), title, text, actions);
    if (why !== "") {
      const small = doc.createElement("small");
      small.textContent = why;
      el.append(small);
    }
    card = el;
    root.setAttribute("data-broken", "");
    chrome.after(el);
    if (held || refocus) retry.focus({ preventScroll: true });
    refocus = false;
  };

  const sync = (): void => {
    const status = ctx.file.status();
    if (status === "failed") {
      draw();
      return;
    }
    remove();
    if (status !== "open" || !refocus) return;
    refocus = false;
    // Chi intanto è andato altrove resta dov'è.
    const active = root.ownerDocument.activeElement;
    if (active === null || active === root.ownerDocument.body) ctx.layers.ime.focus({ preventScroll: true });
  };
  life.add(ctx.file.subscribe(sync));
  life.add(onLanguage(() => {
    if (card) draw();
  }));
  sync();
  return () => {
    life.close();
    remove();
  };
}
