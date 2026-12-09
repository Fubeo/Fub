// La banda in fondo alla tavola del disegno (`svzBandPaint` di `PLAN-ui/sorgenti/svg-v27.js`
// 799–833, Piano 8 T8): spazio di lavoro, zoom, angolo vista, posizione/misure, Aggancia,
// Navigatore (Completo) e menu Viste (Griglia, Aggancia, Guide, Solo contorni, Passo…).

import { floatingBarIcon } from "../../../../../kit/floating-bar/icons";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { showContextMenu, type MenuItem } from "../../../../../ui/menu";
import { t } from "../../../strings";
import { turnTo } from "../../../view";
import type { EditorContext } from "../context";
import { openPiuSheet } from "./piu";

export interface DrawBandaHandle {
  readonly element: HTMLElement;
  sync(): void;
  setPointerCoords(x: number | null, y: number | null): void;
  destroy(): void;
}

export function createDrawBanda(ctx: EditorContext, lifetime: Lifetime): DrawBandaHandle {
  const life = openLifetime();
  lifetime.add(() => life.close());
  const doc = ctx.root.ownerDocument;

  // Le figure della banda come in `svzBandPaint` del simulatore: `ic(nome, misura)`.
  const figura = (nome: string, misura: number): Element => {
    const box = doc.createElement("span");
    box.innerHTML = floatingBarIcon(nome);
    const svg = box.firstElementChild ?? box;
    svg.setAttribute("width", String(misura));
    svg.setAttribute("height", String(misura));
    return svg;
  };

  const band = doc.createElement("div");
  band.className = "draw-banda";
  band.setAttribute("role", "region");
  band.setAttribute("aria-label", t("draw.cornice.band.label"));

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
  zoomBtn.setAttribute("aria-haspopup", "dialog");
  zoomBtn.dataset.banda = "zoom";

  // 3. Angolo vista
  const angleBtn = doc.createElement("button");
  angleBtn.type = "button";
  angleBtn.className = "draw-banda-b";
  angleBtn.dataset.banda = "angle";
  angleBtn.title = t("draw.cornice.band.rotate_reset");

  // 4. Coordinate / misure
  const xySpan = doc.createElement("span");
  xySpan.className = "draw-banda-b";
  xySpan.dataset.banda = "xy";
  xySpan.setAttribute("aria-live", "off");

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
  navBtn.replaceChildren(figura("thumbs", 14), doc.createTextNode(t("draw.cornice.band.navigator")));

  // 7. Viste
  const viewsBtn = doc.createElement("button");
  viewsBtn.type = "button";
  viewsBtn.className = "draw-banda-b";
  viewsBtn.setAttribute("aria-haspopup", "menu");
  viewsBtn.dataset.banda = "views";
  viewsBtn.replaceChildren(doc.createTextNode(t("draw.cornice.band.views")), figura("caret-down", 12));

  band.append(spaceBtn, zoomBtn, angleBtn, xySpan, grow, snapBtn, navBtn, viewsBtn);

  let pointerCoords: { readonly x: number; readonly y: number } | null = null;

  const paintButton = (btn: HTMLElement, prefix: string, boldText: string) => {
    btn.replaceChildren();
    if (prefix) btn.append(doc.createTextNode(`${prefix} `));
    const b = doc.createElement("b");
    b.textContent = boldText;
    btn.append(b, figura("caret-down", 12));
  };

  const paintXy = () => {
    xySpan.replaceChildren();
    if (pointerCoords !== null) {
      const bx = doc.createElement("b");
      bx.textContent = String(Math.round(pointerCoords.x));
      const by = doc.createElement("b");
      by.textContent = String(Math.round(pointerCoords.y));
      xySpan.append(doc.createTextNode("x "), bx, doc.createTextNode("  y "), by);
      return;
    }
    const units = ctx.selectedUnits();
    if (units.length > 0) {
      const bounds = ctx.boundsOf(units);
      if (bounds !== null) {
        const w = Math.round(bounds.max[0] - bounds.min[0]);
        const h = Math.round(bounds.max[1] - bounds.min[1]);
        xySpan.textContent = `${w} × ${h}`;
        return;
      }
    }
    const page = ctx.currentPage();
    if (page !== null) {
      xySpan.textContent = `${Math.round(page.width)} × ${Math.round(page.height)}`;
    }
  };

  const sync = () => {
    const editable = ctx.editable();
    band.hidden = !editable || !!ctx.compact;
    if (band.hidden) return;

    const full = ctx.workspace === "full";
    paintButton(
      spaceBtn,
      t("draw.cornice.band.space"),
      t(full ? "draw.cornice.band.space.full" : "draw.cornice.band.space.simple"),
    );

    paintButton(zoomBtn, "", `${Math.round(ctx.camera.scale * 100)} %`);

    const deg = Math.round(((ctx.camera.angle % 360) + 360) % 360);
    angleBtn.hidden = !full && deg === 0;
    angleBtn.textContent = `${deg}°`;

    snapBtn.replaceChildren(figura("magnet", 14), doc.createTextNode(t("draw.cornice.band.snap")));
    snapBtn.setAttribute("aria-pressed", String(ctx.grid.snap));
    snapBtn.classList.toggle("draw-banda-on", ctx.grid.snap);

    navBtn.hidden = !full;
    navBtn.setAttribute("aria-pressed", String(Boolean(ctx.navigator)));
    navBtn.classList.toggle("draw-banda-on", Boolean(ctx.navigator));

    paintXy();
  };

  life.listen(spaceBtn, "click", () => {
    const r = spaceBtn.getBoundingClientRect();
    const items: MenuItem[] = [
      {
        label: t("draw.cornice.band.space.simple"),
        choice: "radio",
        checked: ctx.workspace === "simple",
        run: () => ctx.setSpace("simple"),
      },
      {
        label: t("draw.cornice.band.space.full"),
        choice: "radio",
        checked: ctx.workspace === "full",
        run: () => ctx.setSpace("full"),
      },
    ];
    showContextMenu({ x: r.left, y: r.top }, items);
  });

  life.listen(zoomBtn, "click", () => {
    const r = zoomBtn.getBoundingClientRect();
    const items: MenuItem[] = [
      { label: "50 %", run: () => ctx.zoomBy(0.5 / ctx.camera.scale) },
      { label: "100 %", hint: "Ctrl 1", run: () => ctx.zoomBy(1 / ctx.camera.scale) },
      { label: "200 %", run: () => ctx.zoomBy(2 / ctx.camera.scale) },
      { label: t("draw.zoom.fit_all"), hint: "Shift+1", run: () => ctx.fit() },
    ];
    showContextMenu({ x: r.left, y: r.top }, items);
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
    ctx.showNavigator?.(!ctx.navigator);
    sync();
  });

  life.listen(viewsBtn, "click", () => {
    const r = viewsBtn.getBoundingClientRect();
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
              hint: "Ctrl Y",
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
    showContextMenu({ x: r.left, y: r.top }, items);
  });

  life.add(() => band.remove());

  return {
    element: band,
    sync,
    setPointerCoords(x, y) {
      pointerCoords = x !== null && y !== null ? { x, y } : null;
      paintXy();
    },
    destroy() {
      life.close();
    },
  };
}
