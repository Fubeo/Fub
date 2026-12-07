// Il binario oltre le sue icone: il piede (aiuto, preferenze, luce) e la tacca
// che segna il pannello aperto.
//
// Le icone le monta `panels/rail.ts`, e l'acceso è il loro `aria-pressed`: la
// tacca lo segue leggendo quello, senza un secondo stato da tenere allineato.
import { onLanguage, t } from "../../../i18n/strings";
import { createGlider, springValue } from "../../../moto";
import { icon } from "../../../ui/icons";
import type { Lifetime } from "../../../ui/lifetime";
import type { MenuItem } from "../../../ui/menu";
import { setTooltip } from "../../../ui/tooltip";
import { chordOf, run } from "./commands";
import { beside, byId, follow, menuTrigger } from "./dom";
import { mountLightSwitch } from "./light";

/** Le voci dell'aiuto: comandi che ci sono già, con i loro tasti. */
const HELP: readonly { readonly label: "commands.palette" | "frame.help.switcher" | "app.settings"; readonly command: string }[] = [
  { label: "commands.palette", command: "shell.palette" },
  { label: "frame.help.switcher", command: "shell.switcher" },
  { label: "app.settings", command: "shell.settings" },
];

export function mountRailFoot(lifetime: Lifetime): void {
  const help = byId<HTMLButtonElement>("open-help");
  const settings = byId<HTMLButtonElement>("open-settings");
  if (settings) settings.innerHTML = icon("settings");
  if (help) {
    help.innerHTML = icon("help");
    const label = (): void => setTooltip(help, t("frame.help"));
    label();
    lifetime.add(onLanguage(label));
    const menu = menuTrigger(help);
    lifetime.listen(help, "click", (event) => {
      event.stopPropagation();
      // Premuto a menu aperto lo chiude: è un bottone, non una porta a senso unico.
      if (menu.open) {
        menu.close();
        return;
      }
      const items: MenuItem[] = HELP.map((entry) => ({
        label: t(entry.label),
        hint: chordOf(entry.command),
        run: () => run(entry.command),
      }));
      menu.show(beside(help), items);
    });
  }
  mountLightSwitch(lifetime);
}

export function mountRailNotch(lifetime: Lifetime): void {
  const rail = byId("rail");
  const notch = byId("rail-notch");
  if (!rail || !notch) return;
  let placed = false;
  const spring = springValue({
    spring: "snap",
    initial: 0,
    onUpdate: (y) => {
      notch.style.translate = `0 ${Math.round(y * 100) / 100}px`;
    },
    lifetime,
  });
  // L'acceso di un'icona dice quale pannello è scelto, non che il cassetto sia
  // aperto: a finestra stretta, o a cassetto nascosto, il pannello resta scelto
  // e non si vede. La tacca segna ciò che si vede, e il binario lo dice alla
  // pelle (`data-drawer="closed"`) perché l'icona non resti accesa da sola.
  const drawer = byId("sidebar");
  const ribbon = byId("views-ribbon");
  let glideEl: HTMLElement | null = null;
  let glider: ReturnType<typeof createGlider> | null = null;
  if (ribbon) {
    glideEl = document.createElement("i");
    glideEl.className = "sel-glide rail-glide";
    glideEl.setAttribute("aria-hidden", "true");
    ribbon.prepend(glideEl);
    glider = createGlider(ribbon, glideEl, { lifetime, observe: false });
    lifetime.add(() => glideEl?.remove());
  }

  // `fitRail` (T12, tree.js 20): quando la finestra è bassa le viste in più
  // vanno nel menu «Altre» senza toccare `chrome.rail.hidden`.
  let overflowBtn: HTMLButtonElement | null = null;
  let overflowMenu: ReturnType<typeof menuTrigger> | null = null;
  const overflowItems: HTMLButtonElement[] = [];
  if (ribbon) {
    overflowBtn = document.createElement("button");
    overflowBtn.type = "button";
    overflowBtn.className = "rail-btn rail-overflow";
    overflowBtn.hidden = true;
    overflowBtn.setAttribute("aria-haspopup", "menu");
    overflowBtn.setAttribute("aria-expanded", "false");
    overflowBtn.innerHTML = icon("more");
    const labelOverflow = (): void => {
      const label = t("finestra.rail.more");
      overflowBtn!.setAttribute("aria-label", label);
      setTooltip(overflowBtn!, label);
    };
    labelOverflow();
    lifetime.add(onLanguage(labelOverflow));
    overflowMenu = menuTrigger(overflowBtn);
    lifetime.listen(overflowBtn, "click", (event) => {
      event.stopPropagation();
      if (overflowMenu!.open) {
        overflowMenu!.close();
        return;
      }
      const items: MenuItem[] = overflowItems.map((btn) => ({
        label: btn.getAttribute("aria-label") || btn.dataset.panel || "",
        checked: btn.getAttribute("aria-pressed") === "true",
        run: () => btn.click(),
      }));
      if (items.length > 0) overflowMenu!.show(beside(overflowBtn!), items);
    });
    ribbon.append(overflowBtn);
    lifetime.add(() => overflowBtn?.remove());
  }

  let fitting = false;
  const fitRail = (): void => {
    if (!ribbon || !overflowBtn || fitting) return;
    fitting = true;
    try {
      overflowItems.length = 0;
      const nodes = [...ribbon.querySelectorAll<HTMLElement>(":scope > .rail-btn:not(.rail-overflow), :scope > .rail-sep")];
      for (const node of nodes) delete node.dataset.railOverflow;
      // Nasconde temporaneamente via style (non `hidden`) per non innescare il MutationObserver.
      overflowBtn.style.display = "none";

      const nextOverflow = new Set<HTMLElement>();
      if (ribbon.clientHeight > 0 && ribbon.scrollHeight > ribbon.clientHeight + 1) {
        overflowBtn.style.display = "";
        if (overflowBtn.hidden) overflowBtn.hidden = false;
        if (overflowBtn.nextElementSibling !== null) ribbon.append(overflowBtn);
        for (let i = nodes.length - 1; i >= 0 && ribbon.scrollHeight > ribbon.clientHeight + 1; i--) {
          const node = nodes[i]!;
          if (node.hidden) continue;
          node.dataset.railOverflow = "";
          nextOverflow.add(node);
          if (node instanceof HTMLButtonElement) overflowItems.unshift(node);
        }
        const visible = nodes.filter((node) => !node.hidden && !nextOverflow.has(node));
        const last = visible[visible.length - 1];
        if (last?.classList.contains("rail-sep")) {
          last.dataset.railOverflow = "";
          nextOverflow.add(last);
        }
      }
      overflowBtn.style.display = "";
      const wantHidden = overflowItems.length === 0;
      if (overflowBtn.hidden !== wantHidden) overflowBtn.hidden = wantHidden;
    } finally {
      fitting = false;
    }
  };

  // La tacca sta dentro il binario, e il binario è seguito nei suoi `hidden`:
  // riscrivere quello della tacca al valore che ha già sveglierebbe di nuovo
  // chi la posa, senza fine. La si tocca solo quando cambia.
  const show = (visible: boolean): void => {
    if (notch.hidden === visible) notch.hidden = !visible;
  };
  let placing = false;
  let lastLit: HTMLElement | null = null;
  const place = (): void => {
    if (placing) return;
    placing = true;
    try {
      fitRail();
      const closed = drawer?.hidden ?? false;
      if (closed) {
        if (rail.dataset.drawer !== "closed") rail.dataset.drawer = "closed";
      } else if (rail.dataset.drawer !== undefined) delete rail.dataset.drawer;
      const lit = rail.querySelector<HTMLElement>('.rail-btn[aria-pressed="true"]:not([hidden]):not([data-rail-overflow])');
      if (!lit || rail.hidden || closed) {
        show(false);
        glider?.to(null);
        lastLit = null;
        placed = false;
        return;
      }
      show(true);
      const y = lit.getBoundingClientRect().top - rail.getBoundingClientRect().top
        + (lit.offsetHeight - notch.offsetHeight) / 2;
      // La prima volta la tacca compare al suo posto: scivola solo da un'icona
      // all'altra, non dall'angolo del binario.
      if (placed) spring.set(y);
      else spring.jump(y);
      if (!placed || lit !== lastLit) glider?.to(lit, { instant: !placed });
      lastLit = lit;
      placed = true;
    } finally {
      placing = false;
    }
  };
  place();
  follow(lifetime, rail, place, { attributes: ["aria-pressed", "hidden"], subtree: true });
  if (drawer) follow(lifetime, drawer, place, { attributes: ["hidden"] });
  lifetime.add(() => delete rail.dataset.drawer);
  if (typeof MutationObserver !== "undefined") {
    const added = new MutationObserver(place);
    added.observe(rail, { childList: true, subtree: true });
    lifetime.add(() => added.disconnect());
  }
  if (typeof ResizeObserver !== "undefined") {
    const resized = new ResizeObserver(() => {
      placed = false;
      place();
    });
    resized.observe(rail);
    lifetime.add(() => resized.disconnect());
  }
}
