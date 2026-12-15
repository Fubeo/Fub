// La banda in fondo alla tavola del disegno (`svzBandPaint` di `svg-v27.js` del
// simulatore, 805–837, Piano 8 T8): spazio di lavoro, zoom, angolo vista,
// posizione/misure, il nome della scelta, Aggancia, Navigatore (Completo) e il
// menu Viste (Griglia, Aggancia, Guide, Solo contorni, Passo…).
//
// Differenze volute dal simulatore, ognuna col suo motivo:
// - le frecce scorrono fra i bottoni (`rovingToolbar`): la banda è una
//   `toolbar` e un lettore di schermo se le aspetta; il simulatore non le ha;
// - l'angolo è un bottone, non uno `span`: il clic lo rimette a 0°, e uno
//   `span` con la tastiera non si raggiunge;
// - nel Completo «Zoom» apre il menu ricco dello zoom dell'app (anche il
//   campo della percentuale), non le quattro voci del simulatore: è lo stesso
//   menu che prima apriva la riga della finestra, e non si perde niente;
// - un disegno senza `<title>` lascia vuoto il nome: l'editor non conosce
//   il nome del file, che il simulatore usa al suo posto;
// - «Spazio» apre il menu intero dello spazio di lavoro della superficie
//   (`workspaceMenuItems`: anche gli spazi salvati, Ripristina, Salva), non
//   solo Semplice e Completo, perché la riga della finestra non lo ripete;
// - l'angolo c'è anche nel Semplice quando la vista è girata (un gesto con due
//   dita la gira): la riga della finestra, che prima lo diceva, con la banda
//   tace, e senza l'angolo non si saprebbe come raddrizzarla. Il fumetto dice
//   «5 la raddrizza», non «Maiusc H»: in Fub Maiusc H rovescia la scelta;
// - lo zoom del Semplice ha anche «Mostra la selezione» (Maiusc 2, la riga
//   «Inquadra la scelta» del piano col nome che ha nel resto del disegno);
// - la posizione e le misure sono nell'unità del disegno (cm, mm, pt…), come i
//   campi X e Y, e la misura della scelta è quella del suo riquadro girato,
//   letta dalla banda di stato una volta per fotogramma.

import { workspaceMenuItems } from "../../../../core/workspace-menu";
import { rovingToolbar } from "../../../../../kit/toolbar-keys";
import { displayBinding } from "../../../../../ui/commands";
import { iconEl } from "../../../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { closeContextMenu, showContextMenu, type MenuItem } from "../../../../../ui/menu";
import { setTooltip } from "../../../../../ui/tooltip";
import { kindOf, type OutlineNode } from "../../../describe";
import { ensureDrawIcons } from "../../../icons";
import { t } from "../../../strings";
import { turnTo } from "../../../view";
import type { EditorContext } from "../context";
import { openPiuSheet } from "./piu";

/// La misura della scelta, nelle unità della scena: larghezza e altezza del suo
/// riquadro, anche girato.
export interface BandaMisura {
  readonly larghezza: number;
  readonly altezza: number;
}

export interface DrawBandaHandle {
  readonly element: HTMLElement;
  sync(): void;
  /// Solo lo zoom e l'angolo: lo chiama ogni movimento della camera.
  syncZoom(): void;
  /// Dove sta il puntatore (nella scena) e la misura della scelta, letti una
  /// volta per fotogramma (`status.ts`): `null` se non c'è.
  setMisure(pointer: readonly [number, number] | null, scelta: BandaMisura | null): void;
  destroy(): void;
}

export function createDrawBanda(ctx: EditorContext, lifetime: Lifetime): DrawBandaHandle {
  const life = openLifetime();
  lifetime.add(() => life.close());
  const doc = ctx.root.ownerDocument;
  ensureDrawIcons();

  /// Un'icona della banda alla misura del simulatore (12 la freccia, 14 le
  /// altre).
  const sized = (name: string, size: number): Node => {
    const svg = iconEl(name);
    if (svg === null) return doc.createTextNode("");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true");
    return svg;
  };

  const band = doc.createElement("div");
  band.className = "draw-banda";
  band.setAttribute("role", "toolbar");

  // 1. Spazio di lavoro
  const spaceBtn = doc.createElement("button");
  spaceBtn.type = "button";
  spaceBtn.className = "draw-banda-b";
  spaceBtn.setAttribute("aria-haspopup", "menu");
  spaceBtn.dataset.banda = "space";

  // 2. Zoom
  const zoomBtn = doc.createElement("button");
  zoomBtn.type = "button";
  zoomBtn.className = "draw-banda-b";
  zoomBtn.setAttribute("aria-haspopup", "menu");
  zoomBtn.dataset.banda = "zoom";

  // 3. Angolo vista
  const angleBtn = doc.createElement("button");
  angleBtn.type = "button";
  angleBtn.className = "draw-banda-b";
  angleBtn.dataset.banda = "angle";

  // 4. Coordinate / misure
  const xySpan = doc.createElement("span");
  xySpan.className = "draw-banda-b";
  xySpan.dataset.banda = "xy";
  xySpan.setAttribute("aria-live", "off");

  // 5. Il nome della scelta, o del disegno
  const what = doc.createElement("span");
  what.className = "draw-banda-what";

  // Spaziatore
  const grow = doc.createElement("span");
  grow.className = "draw-banda-grow";

  // 5. Aggancia
  const snapBtn = doc.createElement("button");
  snapBtn.type = "button";
  snapBtn.className = "draw-banda-b";
  snapBtn.dataset.banda = "snap";

  // 6. Navigatore (solo Completo)
  const navBtn = doc.createElement("button");
  navBtn.type = "button";
  navBtn.className = "draw-banda-b";
  navBtn.dataset.banda = "nav";

  // 7. Viste
  const viewsBtn = doc.createElement("button");
  viewsBtn.type = "button";
  viewsBtn.className = "draw-banda-b";
  viewsBtn.setAttribute("aria-haspopup", "menu");
  viewsBtn.dataset.banda = "views";

  /// I testi che non cambiano col disegno, ma con la lingua.
  const nomina = () => {
    band.setAttribute("aria-label", t("draw.cornice.band.label"));
    setTooltip(angleBtn, t("draw.cornice.band.rotate_reset"));
    navBtn.replaceChildren(sized("draw-navigator", 14), doc.createTextNode(t("draw.cornice.band.navigator")));
    setTooltip(navBtn, t("draw.cornice.band.navigator_tip"));
    viewsBtn.replaceChildren(doc.createTextNode(t("draw.cornice.band.views")), sized("draw-caret", 12));
    snapBtn.replaceChildren(sized("draw-snap", 14), doc.createTextNode(t("draw.cornice.band.snap")));
    setTooltip(snapBtn, `${t("draw.cornice.band.snap_grid")} · %`);
  };
  nomina();

  band.append(spaceBtn, zoomBtn, angleBtn, xySpan, what, grow, snapBtn, navBtn, viewsBtn);
  // Le frecce saltano i bottoni che il CSS nasconde (il Navigatore sotto i
  // 640 px): `rovingToolbar` guarda solo `[hidden]`.
  const keys = rovingToolbar(
    band,
    { controls: () => [...band.querySelectorAll<HTMLElement>("button")].filter((b) => getComputedStyle(b).display !== "none") },
    life,
  );

  /// Il testo dello zoom: ridisegnato a ogni movimento della camera, quindi
  /// solo quando cambia.
  const paintZoom = () => {
    const text = `${Math.round(ctx.camera.scale * 100)} %`;
    if (zoomBtn.firstElementChild?.textContent === text) return;
    const b = doc.createElement("b");
    b.textContent = text;
    zoomBtn.replaceChildren(b, sized("draw-caret", 12));
  };

  /// L'angolo della vista: segue la camera come lo zoom (4, 6, 5 la girano).
  /// Nel Semplice si vede solo con la vista girata.
  const paintAngle = () => {
    const degrees = Math.round(((ctx.camera.angle % 360) + 360) % 360);
    const hidden = ctx.workspace !== "full" && degrees % 360 === 0;
    if (angleBtn.hidden !== hidden) {
      angleBtn.hidden = hidden;
      keys.refresh();
    }
    const text = `${degrees % 360}°`;
    if (angleBtn.textContent !== text) angleBtn.textContent = text;
  };

  /// Quello che si ridisegna a ogni movimento della camera.
  const paintCamera = () => {
    paintZoom();
    paintAngle();
  };

  /// Il nome breve di un oggetto, come `svgName` del simulatore: il suo
  /// nome, o il tipo; un livello senza nome è «Livello».
  const shortName = (node: OutlineNode): string =>
    node.item.role === "layer" ? (node.name ?? t("draw.kind.layer")) : (node.name ?? node.kind ?? kindOf(node.item));

  /// Il percorso dal livello fino all'oggetto `key`, o `null`.
  const chainTo = (list: readonly OutlineNode[], key: string): OutlineNode[] | null => {
    for (const node of list) {
      if (node.key === key) return [node];
      const below = chainTo(node.children, key);
      if (below !== null) return [node, ...below];
    }
    return null;
  };

  /// Il testo di `svvWhat`: la catena dell'oggetto scelto, quanti sono, il
  /// gruppo in cui si è entrati, se no il titolo del disegno.
  const whatText = (): string => {
    const keys = ctx.selection;
    if (keys.length > 1) return t("draw.cornice.band.what.many", { count: keys.length });
    if (keys.length === 1 || ctx.isolation !== null) {
      const outline = ctx.outlineNow();
      if (keys.length === 1) {
        const found = outline.byKey.get(keys[0]!);
        const chain = chainTo(outline.nodes, keys[0]!) ?? (found !== undefined ? [found] : []);
        if (chain.length > 0) return chain.map(shortName).join(" › ");
      } else if (ctx.isolation !== null) {
        const inside = outline.byKey.get(ctx.isolation.key);
        return t("draw.cornice.band.what.inside", { name: inside !== undefined ? shortName(inside) : ctx.isolation.tag });
      }
    }
    return ctx.currentTitle();
  };

  let pointer: readonly [number, number] | null = null;
  let scelta: BandaMisura | null = null;

  const paintButton = (btn: HTMLElement, prefix: string, boldText: string) => {
    // `sync` gira a ogni controllo: si riscrive solo quando il testo cambia,
    // perché WebKit ridipinge anche un nodo uguale.
    if (btn.querySelector(":scope > b")?.textContent === boldText) return;
    const b = doc.createElement("b");
    b.textContent = boldText;
    btn.replaceChildren(doc.createTextNode(`${prefix} `), b, sized("draw-caret", 12));
  };

  /// «x 12  y 4» col puntatore sulla tavola, se no la misura della scelta, se
  /// no quella del foglio: nell'unità del disegno, come i campi X e Y. Non
  /// misura niente da sé: la scelta la legge la banda di stato.
  let shownXy = "";
  const paintXy = () => {
    const page = pointer === null && scelta === null ? ctx.currentPage() : null;
    const key = pointer !== null
      ? `p${ctx.coordText(pointer[0])}|${ctx.coordText(pointer[1])}`
      : scelta !== null
        ? `s${ctx.coordText(scelta.larghezza)} × ${ctx.lengthText(scelta.altezza)}`
        : page !== null
          ? `s${ctx.coordText(page.width)} × ${ctx.lengthText(page.height)}`
          : "";
    if (key === shownXy) return;
    shownXy = key;
    if (pointer === null) {
      xySpan.textContent = key.slice(1);
      return;
    }
    const bx = doc.createElement("b");
    bx.textContent = ctx.coordText(pointer[0]);
    const by = doc.createElement("b");
    by.textContent = ctx.coordText(pointer[1]);
    xySpan.replaceChildren(doc.createTextNode("x "), bx, doc.createTextNode("  y "), by);
  };

  const richZoom = (): boolean => ctx.space === "full" && ctx.completoVoci?.() != null;

  let lastShown = "";
  const sync = () => {
    const hidden = !ctx.editable() || !!ctx.compact;
    if (band.hidden !== hidden) {
      band.hidden = hidden;
      // La riga della finestra mostra le voci del disegno solo senza banda.
      ctx.statusChanged?.();
    }
    if (hidden) return;

    const full = ctx.workspace === "full";
    // Lo zoom apre il menu ricco (un dialog col campo) o quello corto: il
    // bottone dice quale, con la stessa condizione del clic.
    const popup = richZoom() ? "dialog" : "menu";
    if (zoomBtn.getAttribute("aria-haspopup") !== popup) zoomBtn.setAttribute("aria-haspopup", popup);
    // Il nome dello spazio della superficie (anche uno salvato, «Automazione»),
    // come il vecchio bottone della riga; senza, Semplice o Completo.
    paintButton(
      spaceBtn,
      t("draw.cornice.band.space"),
      ctx.options.spaceMenu?.current()?.name ??
        t(full ? "draw.cornice.band.space.full" : "draw.cornice.band.space.simple"),
    );

    paintCamera();

    const said = whatText();
    if (what.textContent !== said) what.textContent = said;
    // Quanti oggetti sono scelti, per chi legge la pagina (il banco): il testo
    // cambia con la lingua e col nome, il numero no.
    const chosen = String(ctx.selection.length);
    if (what.dataset.chosen !== chosen) what.dataset.chosen = chosen;

    snapBtn.setAttribute("aria-pressed", String(ctx.grid.snap));
    snapBtn.classList.toggle("draw-banda-on", ctx.grid.snap);

    navBtn.hidden = !full;
    navBtn.setAttribute("aria-pressed", String(Boolean(ctx.navigator)));
    navBtn.classList.toggle("draw-banda-on", Boolean(ctx.navigator));

    paintXy();
    // Il punto di tabulazione cambia solo se un bottone appare o sparisce: a
    // ogni cambio di strumento il conto leggerebbe lo stile calcolato dei
    // bottoni, e in un disegno di 50.000 oggetti ogni lettura così costa più
    // di 10 ms. Le frecce rileggono comunque quali si vedono quando si premono.
    const shown = `${navBtn.hidden}`;
    if (shown !== lastShown) {
      lastShown = shown;
      keys.refresh();
    }
  };

  /// Il menu di un bottone della banda: sotto il bottone, col fuoco sulla
  /// prima voce se lo si è aperto da tastiera (`detail === 0`).
  // Il titoletto `{ h: … }` del simulatore è una riga quieta (`.sec`), cioè
  // `title`, non la testata grande (`header`).
  const openMenu = (btn: HTMLElement, event: MouseEvent, items: readonly MenuItem[], label: string, heading: boolean) => {
    btn.setAttribute("aria-expanded", "true");
    showContextMenu(btn, items, {
      label,
      pointer: event.detail > 0,
      ...(heading ? { title: label } : {}),
      onClose: () => btn.setAttribute("aria-expanded", "false"),
    });
  };
  for (const btn of [spaceBtn, zoomBtn, viewsBtn]) btn.setAttribute("aria-expanded", "false");
  // Un menu aperto da questa banda non le sopravvive.
  life.add(() => {
    if ([spaceBtn, zoomBtn, viewsBtn].some((btn) => btn.getAttribute("aria-expanded") === "true")) closeContextMenu();
  });

  life.listen(spaceBtn, "click", (event) => {
    const workspace = ctx.options.spaceMenu;
    const items: MenuItem[] =
      workspace !== undefined
        ? workspaceMenuItems(workspace)
        : (["simple", "full"] as const).map((space) => ({
            label: t(space === "simple" ? "draw.cornice.band.space.simple" : "draw.cornice.band.space.full"),
            choice: "radio" as const,
            checked: ctx.workspace === space,
            run: () => ctx.setSpace(space),
          }));
    openMenu(spaceBtn, event, items, t("draw.workspace"), true);
  });

  life.listen(zoomBtn, "click", (event) => {
    // Nel Completo lo zoom ha il suo menu ricco (le percentuali, il campo,
    // la scelta: `zoom-menu.ts`), lo stesso che apriva la riga della finestra.
    if (richZoom()) {
      ctx.apriZoom();
      return;
    }
    const items: MenuItem[] = [
      { label: "50 %", run: () => ctx.zoomBy(0.5 / ctx.camera.scale) },
      { label: "100 %", hint: displayBinding("Mod-0"), run: () => ctx.zoomBy(1 / ctx.camera.scale) },
      { label: "200 %", run: () => ctx.zoomBy(2 / ctx.camera.scale) },
      { label: t("draw.cornice.band.fit"), hint: displayBinding("Shift-1"), separator: true, run: () => ctx.fit() },
      { label: t("draw.fit.selection"), hint: displayBinding("Shift-2"), disabled: ctx.selection.length === 0, run: () => ctx.fitSelection() },
    ];
    openMenu(zoomBtn, event, items, t("draw.cornice.band.zoom"), false);
  });

  life.listen(angleBtn, "click", () => {
    ctx.setCamera(turnTo(ctx.camera, 0, ctx.viewCenter()));
    sync();
  });

  life.listen(snapBtn, "click", () => {
    ctx.changeGrid({ ...ctx.grid, snap: !ctx.grid.snap });
    sync();
  });

  life.listen(navBtn, "click", () => {
    ctx.setNavigator(!ctx.navigator);
    sync();
  });

  life.listen(viewsBtn, "click", (event) => {
    const items: MenuItem[] = [
      {
        label: t("draw.cornice.band.grid"),
        hint: "#",
        choice: "checkbox",
        checked: ctx.grid.shown,
        keep: true,
        run: () => {
          ctx.changeGrid({ ...ctx.grid, shown: !ctx.grid.shown });
          sync();
        },
      },
      {
        label: t("draw.cornice.band.snap_grid"),
        hint: "%",
        choice: "checkbox",
        checked: ctx.grid.snap,
        keep: true,
        run: () => {
          ctx.changeGrid({ ...ctx.grid, snap: !ctx.grid.snap });
          sync();
        },
      },
      {
        label: t("draw.cornice.band.guides"),
        choice: "checkbox",
        checked: ctx.grid.shapes,
        keep: true,
        run: () => {
          ctx.changeGrid({ ...ctx.grid, shapes: !ctx.grid.shapes });
          sync();
        },
      },
      ...(ctx.workspace === "full"
        ? [
            {
              label: t("draw.cornice.band.outline"),
              hint: displayBinding("Mod-y"),
              choice: "checkbox" as const,
              checked: ctx.outline,
              keep: true,
              run: () => {
                ctx.setOutline(!ctx.outline);
                sync();
              },
            },
          ]
        : []),
      {
        label: t("draw.cornice.band.grid_more"),
        separator: true,
        run: () => {
          openPiuSheet({
            anchor: viewsBtn,
            side: "basso",
            state: () => ({
              workspace: ctx.workspace,
              gridShown: ctx.grid.shown,
              snap: ctx.grid.snap,
              guides: ctx.grid.shapes,
              outline: ctx.outline,
              step: ctx.grid.step,
              lockedCount: 0,
              hiddenCount: 0,
            }),
            onWorkspace: (ws) => ctx.setSpace(ws),
            onToggleGrid: (on) => ctx.changeGrid({ ...ctx.grid, shown: on }),
            onToggleSnap: (on) => ctx.changeGrid({ ...ctx.grid, snap: on }),
            onToggleGuides: (on) => ctx.changeGrid({ ...ctx.grid, shapes: on }),
            onToggleOutline: (on) => ctx.setOutline(on),
            onStep: (step) => ctx.changeGrid({ ...ctx.grid, step }),
            lifetime: life,
          });
        },
      },
    ];
    openMenu(viewsBtn, event, items, t("draw.cornice.band.views"), true);
  });

  life.add(() => band.remove());
  // La lingua che cambia rinomina le voci; quelle che dipendono dal disegno le
  // riscrive `sync`, che con la cache vuota non salta niente.
  const relabel = () => {
    nomina();
    shownXy = "";
    spaceBtn.replaceChildren();
    sync();
  };
  ctx.relabels.push(relabel);
  life.add(() => {
    const at = ctx.relabels.indexOf(relabel);
    if (at >= 0) ctx.relabels.splice(at, 1);
  });
  // Il nome dello spazio cambia anche senza la banda: il Completo che arriva o
  // non si carica, uno spazio salvato scelto da un'altra parte.
  const stopSpace = ctx.options.spaceMenu?.subscribe(() => sync());
  if (stopSpace) life.add(stopSpace);

  return {
    element: band,
    sync,
    syncZoom: paintCamera,
    setMisure(at, misura) {
      pointer = at;
      scelta = misura;
      if (!band.hidden) paintXy();
    },
    destroy() {
      life.close();
    },
  };
}
