// Il riquadro «Formattazione condizionale» del vassoio: le barre dei dati e
// le scale di colori come campioni, poi le due cancellazioni. È `xlCondPop`
// di `PLAN-ui/src/xlsx-ops.js` (con `XL_BARS` e `XL_SCALES` di `xlsx.js`).
// I colori stanno qui e non in `strings.ts`: non si traducono.
import { officePop, officePopOff } from "../../../kit/office-bar";
import { button, give, node, toGrid, usable } from "./pop-comune";
import type { TrayContext } from "./sezioni";
import { t, type TrayKey } from "./strings";

/** Le barre dei dati del simulatore: il colore di ognuna. */
export const BARS: readonly string[] = ["#2f8f46", "#2563c9", "#2e9bd6", "#e07a12", "#d93a2b", "#7b3fb5"];

/** Le scale di colori del simulatore: i colori dal minimo al massimo. */
export const SCALES: readonly (readonly string[])[] = [
  ["#ffffff", "#57b36a"],
  ["#ffffff", "#e8695c"],
  ["#57b36a", "#f4d35e", "#e8695c"],
  ["#e8695c", "#f4d35e", "#57b36a"],
  ["#57b36a", "#ffffff", "#e8695c"],
  ["#5b8fdc", "#ffffff", "#e8695c"],
];

const RULE = "home.conditionalFormat";
const CLEAR = "home.clearRules";

export function conditionalPop(ctx: TrayContext, anchor: HTMLElement): HTMLElement | null {
  const rules = usable(ctx, RULE);
  const clear = usable(ctx, CLEAR);
  if (!rules && !clear) return null;
  const back = toGrid(ctx);
  return officePop(
    anchor,
    (el) => {
      const doc = el.ownerDocument;
      el.classList.add("xl-gal");
      /** Un gruppo di campioni col suo titoletto. */
      const group = (head: TrayKey, items: readonly HTMLButtonElement[]): void => {
        const g = node(doc, "div", "xl-gg");
        g.setAttribute("role", "group");
        g.setAttribute("aria-label", t(head));
        g.append(...items);
        el.append(node(doc, "div", "xl-gh", t(head)), g);
      };
      /** Un campione: il nome per chi legge lo schermo e nel suggerimento. */
      const swatch = (cls: string, name: string, run: () => void): HTMLButtonElement => {
        const b = button(doc, `xl-gi ${cls}`, name);
        b.dataset.tip = name;
        b.addEventListener("click", () => {
          officePopOff();
          back();
          run();
        });
        return b;
      };
      if (rules) {
        group(
          "cond.bars",
          BARS.map((color, at) => {
            const b = swatch("xl-gb", t(`bar.${at}` as TrayKey), () => give(ctx, RULE, { rule: { type: "dataBar", color } }));
            b.style.setProperty("--c", color);
            b.append(doc.createElement("i"), doc.createElement("i"), doc.createElement("i"));
            return b;
          }),
        );
        group(
          "cond.scales",
          SCALES.map((colors, at) => {
            const b = swatch("xl-gs", t(`scale.${at}` as TrayKey), () => give(ctx, RULE, { rule: { type: "colorScale", colors } }));
            b.style.setProperty("--g", `linear-gradient(${colors.join(",")})`);
            return b;
          }),
        );
      }
      if (clear) {
        if (rules) el.append(doc.createElement("hr"));
        const option = (key: TrayKey, params: Readonly<Record<string, unknown>>): HTMLButtonElement => {
          const b = button(doc, "of-opt");
          b.append(node(doc, "span", "of-ot", t(key)));
          b.addEventListener("click", () => {
            officePopOff();
            back();
            give(ctx, CLEAR, params);
          });
          return b;
        };
        el.append(option("cond.clear.sel", {}), option("cond.clear.all", { sheet: true }));
      }
    },
    { label: t("cond"), back, lifetime: ctx.life },
  );
}
