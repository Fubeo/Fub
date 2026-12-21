// Il vassoio del foglio di calcolo: la barra comune della cornice
// (`kit/office-bar/bar.ts`) con le voci di `sezioni.ts`, montata sopra la
// barra della formula da `core/grid-mount.ts`.
//
// Ha la forma `GridTray` (`comandi/engine.ts`), che usano chi monta il
// foglio e il menu della griglia (`GridMenuHost.tray()`): le voci del tasto
// destro stanno in `menu.ts`, la mini-barra sopra di loro in `mini.ts`.
import { createOfficeBar, type OfficeBarController } from "../../../kit/office-bar";
import { openLifetime } from "../../../ui/lifetime";
import { icon } from "../../../ui/icons";
import { t } from "../../../i18n/strings";
import { mountGridPalette } from "../palette/commands";
import type { GridTray, TrayEngine } from "../comandi/engine";
import type { RibbonView } from "../comandi/tabs/base";
import { readView } from "../vista";
import { trayCommands } from "./comandi";
import { trayContextMenu } from "./menu";
import { mountTrayMini } from "./mini";
import { openTrayPop } from "./pop-comune";
import { functionsPop } from "./pop-funzioni";
import { traySpec, type TrayContext } from "./sezioni";
import { createGridFind, type FindEngine } from "./trova";

export type { GridTray } from "../comandi/engine";

/// Se il motore ha ciò che serve alla riga Trova: la griglia sì, quelli finti
/// delle prove non sempre.
function searchable(engine: TrayEngine): engine is TrayEngine & FindEngine {
  return Boolean(engine.run && engine.selectionRefs && engine.selectCell && engine.activeSheetId && engine.getDoc && engine.writable);
}

export function mountTray(engine: TrayEngine): GridTray {
  const life = openLifetime();
  const host = engine.trayHost();

  // I comandi si danno dalla tavolozza dei fogli, che
  // mostra il risultato di un comando che legge. Vive quanto il vassoio.
  const palette = mountGridPalette({
    commands: () => engine.commands(),
    writable: () => engine.writable?.() ?? true,
    command: (id, params) => engine.command(id, params),
    run: (id, params) => engine.run?.(id, params) ?? Promise.reject(new Error(`run: ${id}`)),
    openDialog: (id, params) => engine.openDialog(id, params),
    selectionRefs: () => engine.selectionRefs?.() ?? { sheet: "", range: "", active: "" },
    sheetNames: () => engine.sheetNames?.() ?? [],
    book: () => engine.book(),
    focus: () => engine.focus(),
    setCommandEffects: (effectOf, dialogs) => engine.setCommandEffects?.(effectOf, dialogs),
  });
  life.add(() => palette.destroy());

  // Il vassoio non dà comandi in Visualizzazione (`data-quiet` sull'ospite,
  // messo da `grid-mount.ts`) né in una cartella che non li serve. In
  // Visualizzazione tace come il simulatore (`xlsx-edit.js` 453, `x.bar.say`):
  // resta la barra, con il gufo e che cosa si può fare al posto delle sezioni
  // (`.of-bar[data-quiet] > .of-say`); in una cartella che non serve i
  // comandi è nascosto. In tutti e due i casi nessun riquadro resta aperto.
  const viewing = (): boolean => host.hasAttribute("data-quiet");
  const commandable = (): boolean => engine.servesCommands?.() ?? engine.commandable();
  const quiet = (): boolean => viewing() || !commandable();
  const banner = (): string => {
    const text = document.createElement("span");
    text.textContent = t("grid.view.banner");
    return `${icon("owl")}${text.outerHTML}`;
  };
  let said = false;

  const find = searchable(engine) ? createGridFind(engine, life) : null;

  // «Comandi», in fondo alla parte destra: tutti i comandi della cartella.
  const commands = trayCommands({
    engine,
    life,
    view: () => readView(engine),
    give: (id, params) => palette.give(id, params),
    palette: () => palette.commands(),
  });

  let bar: OfficeBarController<RibbonView> | null = null;
  const refresh = (): void => {
    if (life.closed || !bar) return;
    // Anche col vassoio che tace: in Visualizzazione si cerca lo stesso.
    find?.refresh();
    const speak = viewing();
    const hide = !speak && !commandable();
    if (bar.el.hidden !== hide) bar.el.hidden = hide;
    if (speak !== said) {
      said = speak;
      bar.say(speak ? banner() : "");
    }
    if (!hide && !speak) {
      bar.sync();
      commands.refresh(bar.st);
    }
  };

  const ctx: TrayContext = {
    engine,
    life,
    view: () => readView(engine),
    refresh,
    give: (id, params) => palette.give(id, params),
    ...(find ? { find: (replace: boolean) => find.open(replace) } : {}),
  };
  const spec = traySpec(ctx);
  bar = createOfficeBar({ ...spec, right: [...(spec.right ?? []), commands.item], lifetime: life });
  bar.el.classList.add("grid-tray");
  host.append(bar.el);
  life.add(() => bar?.el.remove());
  refresh();

  // Un aggiornamento al prossimo fotogramma, come il nastro: molti eventi
  // del motore nello stesso giro ne fanno uno solo.
  let frame = 0;
  const schedule = (): void => {
    if (life.closed || frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      refresh();
    });
  };
  life.add(() => {
    if (frame !== 0) cancelAnimationFrame(frame);
  });

  // Annulla e ripeti valgono anche col fuoco nel vassoio, come nel nastro
  // (IMP-035): un campo tiene il suo annulla del testo.
  life.listen(bar.el, "keydown", (event) => {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || (key !== "z" && key !== "y")) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
    event.preventDefault();
    event.stopPropagation();
    engine.command(key === "y" || event.shiftKey ? "edit.redo" : "edit.undo");
  });

  return {
    element: bar.el,
    refresh,
    schedule,
    contextMenu: (target) => (quiet() ? [] : trayContextMenu(ctx, target)),
    mountMini: (host) => (quiet() ? () => {} : mountTrayMini(ctx, host)),
    ...(find ? { find: (replace: boolean) => find.open(replace) } : {}),
    functions: (anchor) => {
      if (quiet()) return false;
      openTrayPop(ctx, functionsPop(), anchor);
      return true;
    },
    destroy: () => life.close(),
  };
}
