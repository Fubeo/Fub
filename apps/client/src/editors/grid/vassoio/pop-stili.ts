// Il riquadro degli stili di tabella del vassoio (`xlTablePop` di
// `PLAN-ui/src/xlsx-ops.js`): la galleria a campioni, che con la cella in una
// tabella cambia il suo stile e fuori ne fa una. Il simulatore ha sei colori
// suoi (`XL_TSTYLES`); qui sono gli stili veri di Excel, nei colori del tema
// della cartella, Medi per primi come nel nastro (`eccezioni-xlsx.json`).
import { officePop, officePopOff } from "../../../kit/office-bar";
import { tableLook, TABLE_FAMILIES } from "../comandi/palette";
import { t as ribbonT, type RibbonKey } from "../comandi/strings";
import { button, give, node, toGrid, usable } from "./pop-comune";
import type { TrayContext } from "./sezioni";
import { t } from "./strings";

const MAKE = "home.formatAsTable";
const RESTYLE = "table.style";

/** Le famiglie nell'ordine della galleria: le Medie, poi le Chiare e le Scure. */
const ORDER = ["Medium", "Light", "Dark"] as const;
const FAMILY_NAME: Readonly<Record<(typeof ORDER)[number], RibbonKey>> = {
  Medium: "ribbon.gallery.medium",
  Light: "ribbon.gallery.light",
  Dark: "ribbon.gallery.dark",
};

export function tableStylesPop(ctx: TrayContext, anchor: HTMLElement): HTMLElement | null {
  const view = ctx.view();
  const table = view.table;
  // Dentro una tabella lo stile si cambia anche dalla voce di Home, come nel
  // simulatore: farne un'altra lì sarebbe rifiutato.
  const id = table ? RESTYLE : MAKE;
  if (!usable(ctx, id)) return null;
  const back = toGrid(ctx);
  return officePop(
    anchor,
    (el) => {
      const doc = el.ownerDocument;
      el.classList.add("xl-gal");
      for (const family of ORDER) {
        const count = TABLE_FAMILIES.find((each) => each.family === family)?.count ?? 0;
        const name = ribbonT(FAMILY_NAME[family]);
        const g = node(doc, "div", "xl-gg");
        g.setAttribute("role", "group");
        g.setAttribute("aria-label", t("tstyle.label"));
        for (let n = 1; n <= count; n++) {
          const style = `TableStyle${family}${n}`;
          const look = tableLook(style, view.theme);
          const label = ribbonT("ribbon.gallery.table_style", { family: name, n });
          const b = button(doc, "xl-gi xl-gt", label);
          b.dataset.tip = label;
          b.setAttribute("aria-pressed", String(table?.style === style));
          const color = look.headerFill ?? look.line;
          if (color) b.style.setProperty("--c", color);
          // La carta del foglio: gli stili hanno neri e blu scuri, che sul
          // riquadro nella luce scura non si vedrebbero.
          b.style.setProperty("--carta", view.theme[0] ?? "#ffffff");
          const rows = [0, 1, 2, 3].map(() => doc.createElement("i"));
          // Negli Scuri l'intestazione è nera per tutti: il colore è nel corpo.
          if (look.bodyFill) {
            for (const [at, fill] of [look.bodyFill, look.bandFill, look.bodyFill].entries()) rows[at + 1]!.style.background = fill ?? look.bodyFill;
          }
          b.append(...rows);
          b.addEventListener("click", () => {
            officePopOff();
            back();
            if (table) give(ctx, RESTYLE, { table: table.name, style });
            else give(ctx, MAKE, { style, header: true });
          });
          g.append(b);
        }
        // Il primo titoletto è quello della voce, come nel simulatore; poi le famiglie.
        el.append(node(doc, "div", "xl-gh", family === "Medium" ? t(table ? "t-style" : "tstyle") : name), g);
      }
    },
    { label: t("tstyle.label"), focus: '[aria-pressed="true"], button', back, lifetime: ctx.life },
  );
}
