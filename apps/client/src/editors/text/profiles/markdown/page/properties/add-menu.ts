// «Aggiungi una proprietà» della testata (testata #27–33, prototipo 2777,
// 2816–2820): un menu con la ricerca. Senza nome propone le proprietà che il
// vault usa già (il registro dei tipi) e che la nota non ha; con un nome
// propone ««nome» come…» e i tipi. La scelta scrive la voce vuota e ne apre
// l'editor: il cursore non entra mai nel frontmatter.
import type { PropertyType } from "../../../../../../host/enums.generated";
import { createList, openPopover, type PopoverHandle } from "../../../../../../kit";
import { iconEl } from "../../../../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../../../../ui/lifetime";
import type { PropertyEntry } from "../../properties";
import { liveStrings } from "../../strings";
import { MENU_TYPES, typeIcon, type PropertyTypes } from "./kind";
import { typeName } from "./values";

/// Ciò che il menu chiede a chi ospita la testata.
export interface AddPropertyHost {
  /// Il registro dei tipi del vault: le proprietà «Usate nel vault».
  readonly types: PropertyTypes;
  /// La voce di `key` nella nota adesso.
  current(key: string): PropertyEntry | undefined;
  /// Si può dichiarare un tipo nel registro: senza, i tipi offerti sono
  /// quelli che una voce vuota dice da sé (`SELF_TYPED`).
  readonly declares: boolean;
  /// La scelta: `key` col tipo `type` (`null`: quello del registro, o la
  /// voce che c'è già).
  choose(key: string, type: PropertyType | null): void;
  /// Il menu si è aperto o chiuso: la testata non si rifà sotto le mani.
  editing(open: boolean): void;
}

/// Quante proprietà del vault il menu propone al massimo.
const SUGGESTIONS = 6;

/// I tipi che una voce vuota dice da sé, senza registro: `key:` è un testo,
/// `key: false` un sì/no, `key: []` un elenco.
const SELF_TYPED: readonly PropertyType[] = ["text", "checkbox", "list"];

type AddRow =
  | { readonly kind: "head"; readonly id: string; readonly label: string }
  | { readonly kind: "used"; readonly id: string; readonly key: string; readonly type: PropertyType }
  | { readonly kind: "existing"; readonly id: string; readonly key: string }
  | { readonly kind: "type"; readonly id: string; readonly key: string; readonly type: PropertyType };

/// Le righe del menu per la ricerca `query`.
export function addRows(query: string, host: Pick<AddPropertyHost, "types" | "current" | "declares">): AddRow[] {
  const name = query.trim();
  const wanted = name.toLocaleLowerCase();
  const used = [...host.types.keys()]
    .filter((key) => !host.current(key) && (wanted === "" || key.toLocaleLowerCase().includes(wanted)))
    // Il nome scritto per intero sta in cima: Invio sceglie la prima voce, e
    // non dev'essere «data-inizio» per chi ha scritto «data», né può restare
    // fuori dalle poche che si mostrano.
    .sort((a, b) => Number(b === name) - Number(a === name))
    .slice(0, SUGGESTIONS)
    .map((key): AddRow => ({ kind: "used", id: `u:${key}`, key, type: host.types.get(key)! }));
  const rows: AddRow[] = used.length > 0 ? [{ kind: "head", id: "h:used", label: liveStrings.t("page.properties.add.used") }, ...used] : [];
  if (name === "") return [...rows, { kind: "head", id: "h:or", label: liveStrings.t("page.properties.add.or") }];
  // Un nome che la nota ha già: si modifica quella voce, non se ne fa una
  // seconda (YAML ne terrebbe una sola).
  if (host.current(name)) return [{ kind: "existing", id: `e:${name}`, key: name }, ...rows];
  // Un nome che il registro conosce ha già il suo tipo per tutto il vault:
  // cambiarlo è «Tipo» nel menu della proprietà, non un'aggiunta.
  if (host.types.has(name)) return rows;
  const types = host.declares ? MENU_TYPES : SELF_TYPED;
  return [
    ...rows,
    { kind: "head", id: "h:as", label: liveStrings.t("page.properties.add.as", { name }) },
    ...types.map((type): AddRow => ({ kind: "type", id: `t:${type}`, key: name, type })),
  ];
}

/// Apre il menu sotto `anchor`, il pulsante «Aggiungi una proprietà».
export function openAddPropertyMenu(anchor: HTMLElement, host: AddPropertyHost, life: Lifetime): PopoverHandle {
  const own = openLifetime();
  const label = liveStrings.t("page.properties.add.label");
  const body = document.createElement("div");
  body.className = "cm-fub-prop-choices cm-fub-prop-add";
  const search = document.createElement("div");
  search.className = "cm-fub-prop-search";
  const icon = iconEl("search");
  icon?.setAttribute("aria-hidden", "true");
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = liveStrings.t("page.properties.add.search");
  input.setAttribute("aria-label", liveStrings.t("page.properties.add.search"));
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-autocomplete", "list");
  search.append(...(icon ? [icon] : []), input);
  const list = document.createElement("div");
  list.className = "cm-fub-block-menu cm-fub-prop-options";
  list.setAttribute("aria-label", label);
  const foot = document.createElement("p");
  foot.className = "cm-fub-prop-foot";
  const footIcon = iconEl("prop-sliders");
  footIcon?.setAttribute("aria-hidden", "true");
  const footText = document.createElement("span");
  footText.textContent = liveStrings.t("page.properties.add.foot");
  foot.append(...(footIcon ? [footIcon] : []), footText);
  body.append(search, list, foot);

  const handle = createList<AddRow>({
    container: list,
    role: "listbox",
    items: [],
    key: (row) => row.id,
    render: (row, element) => {
      if (row.kind === "head") {
        // Un'intestazione: si vede, non si sceglie, le frecce la saltano.
        element.classList.add("cm-fub-prop-group");
        element.textContent = row.label;
        return;
      }
      const type = row.kind === "existing" ? null : row.type;
      const figure = iconEl(type ? typeIcon(type) : "pen");
      figure?.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.className = "cm-fub-prop-menu-label";
      text.textContent = row.kind === "used" ? row.key
        : row.kind === "existing" ? liveStrings.t("page.properties.add.existing", { name: row.key })
        : typeName(row.type);
      const parts: Node[] = [...(figure ? [figure] : []), text];
      if (row.kind === "used") {
        const hint = document.createElement("span");
        hint.className = "cm-fub-prop-menu-hint";
        hint.textContent = typeName(row.type);
        parts.push(hint);
      }
      element.replaceChildren(...parts);
    },
    disabled: (row) => row.kind === "head",
    onActivate: (row) => {
      if (row.kind === "head") return;
      popover.close();
      host.choose(row.key, row.kind === "type" ? row.type : null);
    },
    owner: input,
    focus: "activedescendant",
    lifetime: own,
  });

  const refresh = () => {
    const rows = addRows(input.value, host);
    handle.setItems(rows);
    handle.setActive(rows.find((row) => row.kind !== "head")?.id ?? null);
  };
  own.listen(input, "input", refresh);
  refresh();
  host.editing(true);
  anchor.setAttribute("aria-haspopup", "dialog");
  anchor.setAttribute("aria-expanded", "true");
  const popover = openPopover({
    anchor,
    content: body,
    label,
    role: "dialog",
    placement: "bottom",
    align: "start",
    className: "cm-fub-page-popover cm-fub-prop-popover",
    // Il nome che si scrive è della proprietà nuova, non solo una ricerca.
    typed: () => input.value.trim() !== "",
    lifetime: life,
    onClose: () => {
      own.close();
      anchor.setAttribute("aria-expanded", "false");
      host.editing(false);
    },
  });
  input.focus();
  return popover;
}
