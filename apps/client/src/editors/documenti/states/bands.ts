// Le fasce sopra il documento: perché si legge soltanto, e quali parti del
// file Fub conserva senza mostrarle. Una sola alla volta: la sola lettura
// vince, perché lì non si salva niente.
import { ensureOfficeIcons } from "../../../kit/office-bar/icons";
import { officePop, officePopOffWithin } from "../../../kit/office-bar/popover";
import { onLanguage } from "../../../i18n/strings";
import { animate } from "../../../moto";
import type { PackageMeta } from "../../../host/contract-documents";
import { iconEl } from "../../../ui/icons";
import { openLifetime } from "../../../ui/lifetime";
import { setTooltip } from "../../../ui/tooltip";
import type { DxBandKind } from "../attrs";
import type { Disposer, DxPartContext } from "../context";
import { writeNamed } from "../named";
import { missingCount, missingRows } from "./missing";
import { readonlyText } from "./readonly";
import { docStateText } from "./strings";

export interface BandsDeps {
  /** Salva la copia `.docx`; non rifiuta. */
  readonly saveCopy: () => Promise<void>;
  /** Le fasce già lette e chiuse, finché l'app resta aperta: parti nuove la fanno tornare. */
  readonly dismissed: Set<string>;
}

/** `protected`: ciò che lo terrebbe in sola lettura anche senza la protezione. */
type Pop = "kept" | "lossy" | "protected";

export function mountBands(ctx: DxPartContext, deps: BandsDeps): Disposer {
  ensureOfficeIcons();
  const host = ctx.layers.bands;
  const doc = host.ownerDocument;
  const life = openLifetime();
  let drawn = "";

  const button = (label: string): HTMLButtonElement => {
    const el = doc.createElement("button");
    el.type = "button";
    el.className = "bb";
    el.textContent = label;
    return el;
  };
  const withIcon = (name: string): SVGElement[] => {
    const el = iconEl(name);
    return el ? [el] : [];
  };

  const fillPop = (el: HTMLElement, missing: readonly string[], kind: Pop): void => {
    const box = doc.createElement("div");
    box.className = "dx-kept";
    const title = doc.createElement("h2");
    title.textContent = docStateText(kind === "kept" ? "keptTitle" : "lossyTitle");
    const list = doc.createElement("ul");
    for (const row of missingRows(missing)) {
      const item = doc.createElement("li");
      const what = doc.createElement("b");
      what.textContent = row.what;
      item.append(what);
      if (row.place !== null) {
        const place = doc.createElement("small");
        place.textContent = row.place;
        item.append(place);
      }
      list.append(item);
    }
    const foot = doc.createElement("p");
    foot.textContent = docStateText(kind === "kept" ? "keptFoot" : kind === "protected" ? "protectedFoot" : "lossyFoot");
    box.append(title, list, foot);
    el.append(box);
  };
  const whichButton = (missing: readonly string[], kind: Pop): HTMLButtonElement => {
    const el = button(docStateText("which"));
    el.setAttribute("aria-haspopup", "dialog");
    el.addEventListener("click", () => {
      officePop(el, (pop) => fillPop(pop, missing, kind), {
        label: docStateText(kind === "kept" ? "keptLabel" : "lossyLabel"),
        cls: "dx-kept-pop",
        lifetime: life,
      });
    });
    return el;
  };

  const band = (kind: DxBandKind, icon: string): { el: HTMLElement; text: HTMLElement } => {
    const el = doc.createElement("div");
    el.className = "dx-band";
    el.dataset["k"] = kind;
    const text = doc.createElement("span");
    el.append(...withIcon(icon), text);
    return { el, text };
  };

  const readonlyBand = (meta: PackageMeta): HTMLElement => {
    const { el, text } = band("readonly", "lock");
    const name = ctx.file.name();
    writeNamed(text, (n) => docStateText(readonlyText(meta), { name: n!, format: `.${meta.format}` }), name);
    if (meta.readonly === "import") {
      const copy = button("");
      const label = doc.createElement("span");
      label.textContent = docStateText("saveCopy");
      copy.append(...withIcon("format-word"), label);
      copy.addEventListener("click", () => {
        // Una copia alla volta: due clic non fanno due file.
        if (copy.getAttribute("aria-disabled") === "true") return;
        copy.setAttribute("aria-disabled", "true");
        void deps.saveCopy().finally(() => copy.removeAttribute("aria-disabled"));
      });
      el.append(copy);
    } else if (meta.missing.length > 0) {
      el.append(whichButton(meta.missing, meta.readonly === "protected" ? "protected" : "lossy"));
    }
    return el;
  };

  const keptKey = (meta: PackageMeta): string => [ctx.file.id(), ...meta.missing].join("\n");
  const keptBand = (meta: PackageMeta): HTMLElement => {
    const { el, text } = band("kept", "warning");
    const { count, more } = missingCount(meta.missing);
    text.textContent = more ? docStateText("keptMore", { n: count }) : count === 1 ? docStateText("keptOne") : docStateText("keptMany", { n: count });
    const close = button("");
    close.classList.add("icon");
    close.setAttribute("aria-label", docStateText("gotIt"));
    setTooltip(close, docStateText("gotIt"));
    close.append(...withIcon("close"));
    close.addEventListener("click", () => {
      deps.dismissed.add(keptKey(meta));
      officePopOffWithin(el);
      // Il fuoco non resta su un bottone che se ne va.
      if (el.contains(doc.activeElement)) ctx.layers.ime.focus({ preventScroll: true });
      void animate(el, { to: { opacity: 0 }, duration: 140, easing: "ease", whenReduced: "none" }).finished.then(() => {
        if (!life.closed) sync();
      });
    });
    el.append(whichButton(meta.missing, "kept"), close);
    return el;
  };

  const sync = (force = false): void => {
    const meta = ctx.file.status() === "open" ? ctx.file.meta() : null;
    const kept = meta !== null && meta.readonly === null && meta.missing.length > 0 && !deps.dismissed.has(keptKey(meta));
    const kind: DxBandKind | null = meta === null ? null : meta.readonly !== null ? "readonly" : kept ? "kept" : null;
    const next = meta === null || kind === null ? "" : JSON.stringify([kind, ctx.file.id(), meta.format, meta.readonly, meta.missing]);
    if (next === drawn && !force) return;
    drawn = next;
    officePopOffWithin(host);
    host.replaceChildren(...(meta === null || kind === null ? [] : [kind === "readonly" ? readonlyBand(meta) : keptBand(meta)]));
    host.hidden = kind === null;
  };
  life.add(ctx.file.subscribe(() => sync()));
  life.add(onLanguage(() => sync(true)));
  sync(true);
  return () => {
    officePopOffWithin(host);
    life.close();
    host.replaceChildren();
    host.hidden = true;
  };
}
