// Le voci del menu per l'oggetto scelto (T26): il testo intorno, la rotazione, l'ordine, il testo
// alternativo. Il menu lo disegna la shell; le voci del testo sotto vengono dopo queste.
import { t } from "../../../i18n/strings";
import { MENU_RULE, menuBelow, type SurfaceMenu, type SurfaceMenuItem } from "../../core/editor-menu";
import type { SurfacePoint } from "../../core/registry";
import type { Disposer, DxPartContext } from "../context";
import type { DocObject, DocWrap } from "../engine/protocol";
import { wrapsHere } from "./choice";
import { objectsText } from "./strings";

/** Come `POINTER_PRIORITY.objects`: sopra il correttore (20) e il testo (10). */
export const OBJECTS_MENU_PRIORITY = 30;

export interface ObjectsMenuDeps {
  /** Gli oggetti scelti se il punto è su uno di loro (o se il menu si apre da tastiera). */
  readonly under: (at: SurfacePoint | null) => readonly DocObject[];
  readonly frame: () => HTMLElement | null;
  readonly run: (command: string, params?: unknown) => void;
  readonly remove: () => void;
  readonly openDrawing: (object: DocObject) => void;
  readonly altText: (object: DocObject) => void;
  readonly lasso: () => void;
  readonly refuse: (message: string) => void;
}

const WRAPS = ["inline", "square", "topAndBottom", "inFrontOfText", "behindText"] as const satisfies readonly DocWrap[];
const TURNS = ["right", "left", "flipVertical", "flipHorizontal"] as const;

const KIND_LABEL = {
  image: "rich.atom.image",
  shape: "rich.atom.shape",
  text: "rich.atom.text_box",
  group: "rich.atom.group",
  graphic: "rich.atom.graphic",
  equation: "rich.atom.equation",
} as const;

export function mountObjectsMenu(ctx: DxPartContext, deps: ObjectsMenuDeps): Disposer {
  const menu = (at: SurfacePoint | null): SurfaceMenu | null => {
    const objects = deps.under(at);
    const first = objects[0];
    if (!first) return null;
    const enabled = !ctx.state.get().readonly;
    const several = objects.length > 1;
    const item = (id: string, label: string, run: () => void, more: Partial<SurfaceMenuItem> = {}): SurfaceMenuItem => ({ id: `object.${id}`, label, enabled, run, ...more });
    const remove = item("remove", objectsText("remove"), deps.remove, { icon: "trash", danger: true });
    const box = deps.frame()?.getBoundingClientRect();
    const base = {
      target: {
        kind: first.kind === "image" && first.svg === null && !several ? ("image" as const) : ("object" as const),
        label: several ? objectsText("several", { n: objects.length }) : t(first.svg !== null ? "rich.atom.drawing" : KIND_LABEL[first.kind]),
        ...(!several && first.alt ? { name: first.alt } : {}),
      },
      ...(at || !box ? {} : { at: menuBelow(box) }),
    };
    if (first.kind === "equation") return { ...base, context: [remove] };
    // Un grafico resta dove il file l'ha messo: il motore non lo sposta né lo gira.
    const fixed = objects.some((object) => object.kind === "graphic");
    const wrap = (to: DocWrap): void => {
      if (!wrapsHere(to, objects.map((object) => object.pos))) deps.refuse(objectsText("wrapBodyOnly"));
      else deps.run("arrange.wrap", { wrap: to });
    };
    const groups: SurfaceMenuItem[][] = [
      !several && first.svg !== null ? [item("edit", t("rich.drawing.edit"), () => deps.openDrawing(first), { icon: "pencil" })] : [],
      [
        item("wrap", objectsText("wrap"), () => {}, {
          enabled: enabled && !fixed,
          items: WRAPS.map((to) => item(`wrap.${to}`, objectsText(to), () => wrap(to), { radio: true, checked: objects.every((object) => object.wrap === to) })),
        }),
        item("rotate", objectsText("rotate"), () => {}, {
          enabled: enabled && !fixed,
          items: TURNS.map((direction) => item(`rotate.${direction}`, objectsText(direction), () => deps.run("arrange.rotate", { direction }))),
        }),
        ...(several ? [] : [item("alt", objectsText("alt"), () => deps.altText(first))]),
      ],
      [
        item("forward", objectsText("forward"), () => deps.run("arrange.bringForward"), { enabled: enabled && !fixed && first.wrap !== "inline" }),
        item("backward", objectsText("backward"), () => deps.run("arrange.sendBackward"), { enabled: enabled && !fixed && first.wrap !== "inline" }),
        remove,
      ],
      [item("several", objectsText("choose"), deps.lasso, { enabled: true })],
    ].filter((group) => group.length > 0);
    return { ...base, context: groups.flatMap((group, i) => (i === 0 ? group : [MENU_RULE, ...group])) };
  };
  return ctx.offer.menu({ priority: OBJECTS_MENU_PRIORITY, menu });
}
