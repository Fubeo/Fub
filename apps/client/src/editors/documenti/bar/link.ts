// Il modulo del link: `dxLinkPop` di `PLAN-ui/src/docx-cmd.js` (righe 434-450), con le classi `of-form`,
// `of-in`, `of-row` e `of-btn` del tema.
//
// Differenze dal simulatore, ognuna perché l'app la vuole: si fa con `createElement` (l'indirizzo viene dal
// documento, che non è fidato); un indirizzo che Fub non segue non entra, e lo si dice sotto al campo.
import { composingKey } from "../../../kit/ime";
import { officePop, officePopOff } from "../../../kit/office-bar";
import { declareUnsent } from "../../../state/open-fields";
import type { Lifetime } from "../../../ui/lifetime";
import { linkAddress } from "../links";
import { barText as t } from "./strings";

export interface LinkFormOptions {
  /** L'indirizzo del link sotto il cursore; `null` se ne nasce uno. */
  readonly url: string | null;
  /** Dove nasce il riquadro, quando non è sotto il suo pulsante. */
  readonly at?: DOMRect;
  readonly lifetime: Lifetime;
  /** Mette l'indirizzo: `url` è quello da scrivere, `typed` ciò che si è battuto. */
  set(url: string, typed: string): void;
  remove(): void;
  back(): void;
}

export function openLinkForm(anchor: HTMLElement, o: LinkFormOptions): void {
  officePop(
    anchor,
    (root, own) => {
      root.classList.add("of-form");
      const label = document.createElement("label");
      label.append(t("link.address"));
      const input = document.createElement("input");
      input.className = "of-in";
      input.type = "text";
      input.value = o.url ?? "";
      input.placeholder = t("link.placeholder");
      input.spellcheck = false;
      label.append(input);
      const wrong = document.createElement("p");
      wrong.className = "of-note";
      wrong.setAttribute("role", "alert");
      const row = document.createElement("div");
      row.className = "of-row";
      const button = (x: string, cls: string, text: string): HTMLButtonElement => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = cls;
        b.dataset["x"] = x;
        b.textContent = text;
        return b;
      };
      const grow = document.createElement("span");
      grow.className = "grow";
      if (o.url !== null) row.append(button("rm", "of-btn", t("link.remove")));
      row.append(grow, button("ok", "of-btn of-btn-pri", t(o.url === null ? "link.set" : "link.change")));
      root.append(label, row);

      // Un clic fuori lascia il link di prima: chi chiude Fub si ferma sull'indirizzo.
      own.add(declareUnsent({
        name: () => t("link"),
        field: () => input,
        holds: () => input.value.trim() !== (o.url ?? "").trim(),
        gesture: "confirm",
      }));

      const confirm = (): void => {
        const typed = input.value.trim();
        if (!typed) return;
        const url = linkAddress(typed);
        if (url === null) {
          wrong.textContent = t("link.wrong");
          input.setAttribute("aria-invalid", "true");
          if (!wrong.isConnected) row.before(wrong);
          input.focus();
          return;
        }
        officePopOff();
        if (url !== o.url) o.set(url, typed);
        o.back();
      };
      input.addEventListener("input", () => {
        input.removeAttribute("aria-invalid");
        wrong.remove();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || composingKey(e)) return;
        e.preventDefault();
        confirm();
      });
      row.addEventListener("click", (e) => {
        const x = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-x]")?.dataset["x"] : undefined;
        if (x === "ok") confirm();
        else if (x === "rm") {
          officePopOff();
          o.remove();
          o.back();
        }
      });
    },
    { label: t("link"), focus: "input", back: o.back, lifetime: o.lifetime, ...(o.at ? { at: o.at } : {}) },
  );
}
