// Il pulsante «Comandi» in fondo alla parte destra del vassoio: apre il menu
// di tutti i comandi della cartella (`menu-comandi.ts`), scheda per scheda e
// gruppo per gruppo, anche quelli che il vassoio non mostra.
//
// Il simulatore non lo ha: è la scelta D5 del piano (un pulsante «Comandi»
// più la tavolozza, per chi conosce Excel e cerca un comando che il vassoio
// non mette in vista), che prima stava nel nastro. Le voci si danno come le
// dà la tavolozza dei fogli (`GridPalette.give`), che mostra il risultato di
// un comando che legge. Finché il menu resta aperto, il vassoio gli passa la
// vista nuova a ogni aggiornamento e le voci si rileggono senza chiuderlo.
import type { MenuSession } from "../../../kit/ribbon/types";
import type { OfficeControlSpec } from "../../../kit/office-bar";
import type { Lifetime } from "../../../ui/lifetime";
import { closeContextMenu } from "../../../ui/menu";
import { openCommandMenu } from "../menu-comandi";
import type { GridPaletteCommand } from "../palette/commands";
import { t as fogliT } from "../palette/strings";
import type { TrayEngine } from "../comandi/engine";
import { CELL_STYLE_GROUPS } from "../comandi/palette";
import { t, type RibbonKey } from "../comandi/strings";
import type { RibbonView } from "../comandi/tabs/base";

const CELL_STYLE_KEYS: Readonly<Record<string, true>> = Object.fromEntries(
  CELL_STYLE_GROUPS.flatMap(({ names }) => names).map((name) => [styleKey(name), true]),
);

function styleKey(name: string): string {
  return `ribbon.cell_style.${name.toLowerCase().replace(" [0]", "_0").replace(/ /g, "_")}`;
}

/// Il nome di uno stile di cella come lo dice Excel nella lingua della shell:
/// il provider lo conosce col nome inglese del file.
export function cellStyleName(name: string): string {
  const accent = /^(?:(\d+)% - )?Accent([1-6])$/.exec(name);
  if (accent) {
    return accent[1]
      ? t("ribbon.cell_style.accent_percent", { percent: accent[1], n: accent[2]! })
      : t("ribbon.cell_style.accent", { n: accent[2]! });
  }
  const key = styleKey(name);
  return key in CELL_STYLE_KEYS ? t(key as RibbonKey) : name;
}

/// Se una scheda contestuale di «Comandi» ha il suo contesto: la tabella
/// quando la selezione è di celle, il grafico o l'oggetto quando è scelto.
export function contextShown(context: string, view: RibbonView): boolean {
  switch (context) {
    case "table":
      return view.table !== null && view.object === null;
    case "chart":
      return view.object?.kind === "chart";
    case "object":
      return view.object !== null && (view.object.kind === "chart" || view.object.kind === "image" || view.object.kind === "shape");
    default:
      // La tabella pivot non ha ancora una vista: il suo contesto non c'è.
      return false;
  }
}

export interface TrayCommands {
  /// La voce della parte destra del vassoio.
  readonly item: OfficeControlSpec<RibbonView>;
  /// Passa la vista nuova al menu, se è aperto.
  refresh(view: RibbonView): void;
}

export interface TrayCommandsDeps {
  readonly engine: TrayEngine;
  readonly life: Lifetime;
  readonly view: () => RibbonView;
  readonly give: (id: string, params: string) => boolean;
  readonly palette: () => readonly GridPaletteCommand[];
}

export function trayCommands({ engine, life, view, give, palette }: TrayCommandsDeps): TrayCommands {
  let session: MenuSession<RibbonView> | null = null;
  life.add(() => {
    if (session) closeContextMenu();
    session = null;
  });
  return {
    item: {
      id: "commands",
      name: fogliT("fogli.menu.button"),
      icon: "menu",
      open: (anchor, event) => {
        if (life.closed) return;
        // Il clic di un dito o del mouse ha `detail` > 0; Invio e Spazio no.
        const pointer = event instanceof MouseEvent && event.detail > 0;
        const opened: MenuSession<RibbonView> = openCommandMenu(anchor, view(), {
          pointer,
          closed: () => {
            if (session === opened) session = null;
          },
        }, { engine, give, palette, contextShown, cellStyleName });
        session = opened;
      },
    },
    refresh: (next) => session?.update(next),
  };
}
