// Il vassoio comune d'ufficio `.of-bar` (documento Word/ODT e foglio XLSX/ODS, Piano 7 T9).
// Porting tipato di `ofBar` (`PLAN-ui/src/office.js:90-220`) con contratto
// `OfficeBarController` stabile per l'aggancio da `piano/cornice-barra-fluttuante` (T15-T16).
import { animate, createGlider, motionLevel, SPRINGS } from "../../moto";
import { iconEl } from "../../ui/icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { closeContextMenu, closeContextMenuFrom, showContextMenu, type ContextMenuOptions, type MenuItem } from "../../ui/menu";
import { notify } from "../../ui/notify";
import { ensureOfficeIcons } from "./icons";
import { officePopOff, officePopOffWithin } from "./popover";
import { officeText } from "./strings";

export const OF_TIGHT = 520;
export const OF_SLIM = 380;

export interface OfficeControlSpec<S = Record<string, unknown>> {
  readonly id: string;
  readonly name: string;
  readonly key?: string;
  readonly icon?: string;
  readonly glyph?: string;
  readonly gcls?: string;
  readonly text?: string;
  readonly pri?: number;
  readonly plain?: boolean;
  readonly cls?: string;
  readonly label?: boolean;
  readonly w?: number;
  readonly on?: (st: S) => boolean;
  /// `on` è una modalità che resta in mano e cambia il prossimo gesto (il
  /// pennello di formato): piegato il comando in «Altri comandi», lo dice quel
  /// pulsante. Gli stati ordinari (grassetto, allineamento) non la dichiarano:
  /// uno è quasi sempre acceso, e il segno non direbbe più niente.
  readonly inHand?: boolean;
  readonly off?: (st: S) => string | false | null | undefined;
  readonly val?: (st: S) => string;
  readonly color?: (st: S) => string | null | undefined;
  readonly fig?: (st: S) => string;
  readonly when?: (st: S) => boolean;
  readonly run?: (btn: HTMLElement, ev?: Event) => void;
  readonly open?: (btn: HTMLElement, ev?: Event) => void;
  readonly arrow?: (btn: HTMLElement) => void;
  readonly menu?: (st: S) => readonly MenuItem[];
}

export type OfficeItemSpec<S = Record<string, unknown>> = "|" | OfficeControlSpec<S>;

export interface OfficeSectionSpec<S = Record<string, unknown>> {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly key?: string;
  readonly ctx?: boolean;
  readonly when?: (st: S) => boolean;
  readonly items: readonly OfficeItemSpec<S>[];
}

export interface OfficeBarSpec<S = Record<string, unknown>> {
  readonly label: string;
  readonly left?: readonly OfficeItemSpec<S>[];
  readonly sections: readonly OfficeSectionSpec<S>[];
  readonly right?: readonly OfficeItemSpec<S>[];
  readonly state?: () => S;
  readonly onSection?: (sectionId: string) => void;
  readonly lifetime?: Lifetime;
}

export interface OfficeBarController<S = Record<string, unknown>> {
  readonly el: HTMLElement;
  sync(): void;
  fit(): void;
  setSection(id: string, animate?: boolean): void;
  place(animate?: boolean): void;
  say(textOrHtml: string): void;
  readonly section: string;
  btn(id: string): HTMLElement | null;
  readonly st: S;
  destroy(): void;
}


/// La freccina dei campi e dei menu, a 12 pixel come `ic('caret-down', 12)`
/// del simulatore.
function caretIcon(cls?: string): SVGElement | null {
  const el = iconEl("caret-down");
  if (!el) return null;
  el.setAttribute("width", "12");
  el.setAttribute("height", "12");
  if (cls) el.classList.add(cls);
  return el;
}

export function createOfficeBar<S = Record<string, unknown>>(
  spec: OfficeBarSpec<S>,
): OfficeBarController<S> {
  ensureOfficeIcons();
  const life = openLifetime();
  spec.lifetime?.add(() => life.close());

  const doc = document;
  const el = doc.createElement("div");
  // Il menu aperto da un comando della barra, e chi l'ha aperto. Un clic col
  // mouse non porta il fuoco nella barra (il `mousedown` più sotto lo lascia
  // al documento), quindi il menu non sa dire da sé di essere suo
  // (`closeContextMenuFrom` guarda dove tornerà il fuoco): lo ricorda lei.
  let menuOpener: HTMLElement | null = null;
  const openMenu = (opener: HTMLElement, items: readonly MenuItem[], options: ContextMenuOptions = {}): void => {
    // Il secondo clic sullo stesso comando chiude il suo menu.
    if (menuOpener === opener) {
      closeContextMenu();
      return;
    }
    closeContextMenu();
    menuOpener = opener;
    const popup = opener.hasAttribute("aria-haspopup");
    opener.setAttribute("aria-expanded", "true");
    showContextMenu(opener, items, {
      ...options,
      onClose: () => {
        options.onClose?.();
        if (popup) opener.setAttribute("aria-expanded", "false");
        else opener.removeAttribute("aria-expanded");
        if (menuOpener === opener) menuOpener = null;
      },
    });
  };
  const closeMenuWithin = (container: HTMLElement): void => {
    if (menuOpener !== null && container.contains(menuOpener)) closeContextMenu();
    else closeContextMenuFrom(container);
  };
  // Smontata la barra, un riquadro aperto da un suo comando se ne va con lei.
  life.add(() => officePopOffWithin(el));
  // E anche un menu aperto da lei («Altri comandi», un comando a menu).
  life.add(() => closeMenuWithin(el));
  el.className = "gbar of-bar";
  el.setAttribute("role", "toolbar");
  el.setAttribute("aria-label", spec.label);

  const byId = new Map<string, OfficeControlSpec<S>>();
  let curSec: OfficeSectionSpec<S> = spec.sections[0]!;
  // Vero mentre `sync` lascia una sezione contestuale che sparisce.
  let leaving = false;
  let secEl: HTMLElement | null = null;
  let tight = false;
  let lastW = 0;
  let st: S = (spec.state ? spec.state() : ({} as S));

  const buildControl = (item: OfficeItemSpec<S>): HTMLElement => {
    if (item === "|") {
      const sep = doc.createElement("i");
      sep.className = "gsep";
      return sep;
    }
    byId.set(item.id, item);
    const pri = String(item.pri ?? 5);

    const makeFigure = (): Element | null => {
      if (item.icon) {
        const ic = iconEl(item.icon);
        if (ic) return ic;
      }
      if (item.glyph) {
        const gl = doc.createElement("span");
        gl.className = item.gcls ? `of-gl of-gl-${item.gcls}` : "of-gl";
        gl.textContent = item.glyph;
        return gl;
      }
      return null;
    };

    if (item.arrow) {
      const wrap = doc.createElement("span");
      wrap.className = "of-split";
      wrap.dataset.pri = pri;

      const main = doc.createElement("button");
      main.type = "button";
      main.className = "gb of-b";
      main.dataset.c = item.id;
      main.setAttribute("aria-label", item.name);
      main.dataset.tip = item.key ? `${item.name}|${item.key}` : item.name;
      const fig = makeFigure();
      if (fig) main.append(fig);
      if (item.color) {
        const bar = doc.createElement("i");
        bar.className = "of-cbar";
        main.append(bar);
      }

      const arr = doc.createElement("button");
      arr.type = "button";
      arr.className = "gb of-arr";
      arr.dataset.c = item.id;
      arr.dataset.arrow = "1";
      arr.setAttribute("aria-haspopup", "dialog");
      arr.setAttribute("aria-expanded", "false");
      arr.setAttribute("aria-label", `${item.name}: ${officeText("chooseColor")}`);
      const arrCaret = caretIcon();
      if (arrCaret) arr.append(arrCaret);
      else arr.textContent = "▾";

      wrap.append(main, arr);
      return wrap;
    }

    const btn = doc.createElement("button");
    btn.type = "button";
    btn.dataset.c = item.id;
    btn.dataset.pri = pri;
    btn.setAttribute("aria-label", item.name);
    btn.dataset.tip = item.key ? `${item.name}|${item.key}` : item.name;

    if (item.label) {
      btn.className = item.cls ? `gb ${item.cls}` : "gb";
      btn.setAttribute("aria-haspopup", "dialog");
      btn.setAttribute("aria-expanded", "false");
      const val = doc.createElement("span");
      val.className = "of-fv";
      btn.append(val);
      return btn;
    }

    if (item.val) {
      // Un campo, come `ctl()` del simulatore: dice che cosa c'è ora, largo
      // `--w`, e un clic apre l'elenco.
      btn.className = "gb of-f";
      btn.style.setProperty("--w", `${item.w ?? 96}px`);
      btn.setAttribute("aria-haspopup", "listbox");
      btn.setAttribute("aria-expanded", "false");
      const val = doc.createElement("span");
      val.className = "of-fv";
      btn.append(val);
      const caret = caretIcon();
      if (caret) btn.append(caret);
      return btn;
    }

    btn.className = item.text ? "gb of-b of-t" : "gb of-b";
    if (item.on) btn.setAttribute("aria-pressed", "false");
    if (item.menu || item.open) {
      btn.setAttribute("aria-haspopup", "true");
      btn.setAttribute("aria-expanded", "false");
    }
    const fig = makeFigure();
    if (fig) btn.append(fig);
    if (item.text) {
      const span = doc.createElement("span");
      span.textContent = item.text;
      btn.append(span);
    }
    if (item.menu && !item.plain) {
      const caret = caretIcon("of-car");
      if (caret) btn.append(caret);
    }
    return btn;
  };

  // Costruzione struttura principale
  const leftEl = doc.createElement("div");
  leftEl.className = "of-left";
  for (const item of spec.left ?? []) leftEl.append(buildControl(item));

  const tabsEl = doc.createElement("div");
  tabsEl.className = "of-tabs";
  tabsEl.setAttribute("role", "tablist");
  tabsEl.setAttribute("aria-label", officeText("sections"));

  const thumbEl = doc.createElement("i");
  thumbEl.className = "of-thumb";
  thumbEl.setAttribute("aria-hidden", "true");
  tabsEl.append(thumbEl);

  for (const s of spec.sections) {
    const tb = doc.createElement("button");
    tb.type = "button";
    tb.className = "of-tab";
    tb.setAttribute("role", "tab");
    tb.setAttribute("aria-selected", "false");
    tb.dataset.sec = s.id;
    if (s.ctx) tb.dataset.ctx = "";
    tb.dataset.tip = s.key ? `${s.name}|${s.key}` : s.name;
    // L'etichetta si vede solo sulla sezione scelta: il nome resta per chi
    // legge con lo screen reader anche sulle altre.
    tb.setAttribute("aria-label", s.name);
    tb.tabIndex = -1;
    const ic = iconEl(s.icon);
    if (ic) tb.append(ic);
    const lb = doc.createElement("span");
    lb.textContent = s.name;
    tb.append(lb);
    tabsEl.append(tb);
  }

  const tsSep = doc.createElement("i");
  tsSep.className = "gsep of-ts";

  const zoneEl = doc.createElement("div");
  zoneEl.className = "of-zone";

  const moreBtn = doc.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "gb of-more";
  moreBtn.dataset.more = "";
  moreBtn.hidden = true;
  moreBtn.setAttribute("aria-haspopup", "menu");
  moreBtn.setAttribute("aria-expanded", "false");
  moreBtn.setAttribute("aria-label", officeText("more"));
  moreBtn.dataset.tip = officeText("moreTip");
  const moreIcon = iconEl("more");
  if (moreIcon) moreBtn.append(moreIcon);
  else moreBtn.textContent = "…";

  const sayEl = doc.createElement("span");
  sayEl.className = "of-say";

  const rightEl = doc.createElement("div");
  rightEl.className = "of-right";
  for (const item of spec.right ?? []) rightEl.append(buildControl(item));

  el.append(leftEl, tabsEl, tsSep, zoneEl, moreBtn, sayEl, rightEl);

  const tabOf = (id: string): HTMLButtonElement | null =>
    tabsEl.querySelector<HTMLButtonElement>(`.of-tab[data-sec="${CSS.escape(id)}"]`);

  // Il segno scivola da una sezione all'altra con la molla `snap`, come
  // `glider()` del simulatore (`place`): posizione e larghezza insieme. La
  // pelle lo tiene trasparente finché non ha un posto. Senza osservare il
  // binario: cambiando sezione le etichette cambiano la sua larghezza, e
  // l'osservatore farebbe saltare il segno a metà corsa; la barra lo rimette
  // al suo posto da sé quando cambia misura (`fit`).
  const thumb = createGlider(tabsEl, thumbEl, { spring: SPRINGS.snap, lifetime: life, observe: false });
  const place = (anim = false): void => {
    const b = tabOf(curSec.id);
    if (!b) return;
    thumb.to(b, { instant: !anim });
  };

  const isVisibleNode = (n: Element): boolean =>
    !(n as HTMLElement).hidden && !n.hasAttribute("data-gone");

  const cleanSeps = (box: HTMLElement): void => {
    let last: "sep" | "c" | null = null;
    let seen = false;
    const kids = [...box.children] as HTMLElement[];
    for (const n of kids) {
      if (n.classList.contains("gsep")) {
        n.hidden = !seen || last === "sep";
        if (!n.hidden) last = "sep";
      } else if (isVisibleNode(n)) {
        seen = true;
        last = "c";
      }
    }
    for (let i = kids.length - 1; i >= 0; i--) {
      const n = kids[i]!;
      if (!isVisibleNode(n)) continue;
      if (n.classList.contains("gsep")) n.hidden = true;
      else break;
    }
  };

  /// Il segno di «Altri comandi»: una modalità in mano (`inHand`) il cui
  /// pulsante è piegato lì dentro. Lo stesso `data-has-active` delle barre
  /// fluttuanti, e il nome del comando per chi non vede il segno.
  const markMore = (): void => {
    const held: string[] = [];
    for (const n of secEl?.querySelectorAll<HTMLElement>(":scope > [data-pri]:not([data-gone])") ?? []) {
      const c = n.hidden ? byId.get(n.dataset.c ?? "") : undefined;
      if (c?.inHand && c.on?.(st)) held.push(c.name);
    }
    const on = held.length > 0;
    if (on) moreBtn.dataset.hasActive = "true";
    else delete moreBtn.dataset.hasActive;
    const name = held.join(", ");
    moreBtn.setAttribute("aria-label", on ? officeText("moreHeld", { name }) : officeText("more"));
    moreBtn.dataset.tip = on ? officeText("moreTipHeld", { name }) : officeText("moreTip");
  };

  const fit = (): void => {
    fold();
    markMore();
  };

  const fold = (): void => {
    if (!secEl) return;
    const list = [...secEl.querySelectorAll<HTMLElement>(":scope > [data-pri]:not([data-gone])")];
    for (const n of list) n.hidden = false;
    cleanSeps(secEl);
    moreBtn.hidden = true;
    let avail = zoneEl.clientWidth;
    if (avail <= 0 || secEl.offsetWidth <= avail + 0.5) return;

    moreBtn.hidden = false;
    // «Altri comandi» prende il suo posto alla zona: si misura di nuovo, o
    // l'ultimo comando rimasto esce tagliato a metà.
    avail = zoneEl.clientWidth;
    const ordered = list
      .map((n, i) => ({ n, pri: Number(n.dataset.pri || "5"), i }))
      .sort((a, b) => a.pri - b.pri || b.i - a.i);

    for (const entry of ordered) {
      entry.n.hidden = true;
      cleanSeps(secEl);
      if (secEl.offsetWidth <= avail + 0.5) break;
    }
    for (const entry of ordered.filter((o) => o.n.hidden).reverse()) {
      entry.n.hidden = false;
      cleanSeps(secEl);
      if (secEl.offsetWidth > avail + 0.5) {
        entry.n.hidden = true;
        cleanSeps(secEl);
      }
    }
  };

  const sync = (): void => {
    st = spec.state ? spec.state() : ({} as S);
    let moved = false;

    for (const b of el.querySelectorAll<HTMLElement>("[data-c]")) {
      // Il gruppo che sta uscendo (`.is-out`) è già inerte: non si aggiorna.
      if (b.closest(".is-out")) continue;
      const c = byId.get(b.dataset.c ?? "");
      if (!c) continue;
      if (c.when) {
        const top = b.parentElement?.classList.contains("of-split") ? b.parentElement : b;
        const gone = !c.when(st);
        if (top.hasAttribute("data-gone") !== gone) {
          top.toggleAttribute("data-gone", gone);
          moved = true;
        }
      }
      const why = c.off ? c.off(st) : "";
      if (b.dataset.arrow !== undefined) {
        b.toggleAttribute("data-off", Boolean(why));
        continue;
      }
      if (c.on) b.setAttribute("aria-pressed", String(Boolean(c.on(st))));
      b.toggleAttribute("data-off", Boolean(why));
      b.setAttribute("aria-disabled", String(Boolean(why)));
      b.dataset.tip = `${c.name}${why ? `: ${why}` : c.key ? `|${c.key}` : ""}`;

      if (c.val) {
        const v = c.val(st);
        const fv = b.querySelector<HTMLElement>(".of-fv");
        if (fv && fv.textContent !== v) fv.textContent = v;
      }
      if (c.color) {
        const v = c.color(st);
        const cbar = b.querySelector<HTMLElement>(".of-cbar");
        if (cbar) {
          if (v) cbar.style.setProperty("background", v);
          else cbar.style.removeProperty("background");
        }
        b.toggleAttribute("data-nocol", !v);
      }
    }

    if (moved && secEl) fit();
    else markMore();

    let tabsChanged = false;
    for (const s of spec.sections) {
      const tb = tabOf(s.id);
      if (!tb) continue;
      const show = !s.when || s.when(st);
      if (tb.hidden === show) {
        // La sezione scelta che sparisce lascia il posto alla prima prima di
        // nascondere la sua linguetta: il segno parte da lei e scivola, invece
        // di saltare perché la sua àncora è già nascosta. Il `sync` dentro
        // `setSection` non tocca le linguette (le nasconderebbe e metterebbe
        // il segno al suo posto prima della corsa).
        if (!show && curSec === s && spec.sections[0] && !leaving) {
          leaving = true;
          try {
            setSection(spec.sections[0].id, true);
          } finally {
            leaving = false;
          }
          tb.hidden = true;
          // `setSection` ha misurato i comandi con la linguetta ancora al suo
          // posto: ora che lo spazio è libero, si rimisurano.
          fit();
          continue;
        }
        if (leaving) continue;
        tb.hidden = !show;
        place(false);
        tabsChanged = true;
      }
    }
    // Una linguetta apparsa o sparita cambia lo spazio rimasto ai comandi.
    if (tabsChanged && !leaving && secEl) fit();
  };

  const setSection = (id: string, anim = true): void => {
    const next = spec.sections.find((s) => s.id === id) ?? spec.sections[0];
    if (!next) return;
    if (curSec === next && secEl) return;

    const prevIndex = spec.sections.indexOf(curSec);
    const nextIndex = spec.sections.indexOf(next);
    const dir = prevIndex >= 0 ? Math.sign(nextIndex - prevIndex) || 1 : 1;
    const old = secEl;
    // Il segno parte da dove sta davvero la sezione di prima: la sua misura
    // può essere cambiata da quando l'ha raggiunto (i caratteri caricati).
    if (anim) place(false);
    curSec = next;

    for (const b of tabsEl.querySelectorAll<HTMLButtonElement>(".of-tab")) {
      const on = b.dataset.sec === next.id;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    }

    const fresh = doc.createElement("div");
    fresh.className = "of-sec";
    fresh.dataset.sec = next.id;
    fresh.setAttribute("role", "group");
    fresh.setAttribute("aria-label", next.name);
    for (const item of next.items) fresh.append(buildControl(item));

    zoneEl.append(fresh);
    secEl = fresh;
    el.dataset.sec = next.id;

    const moving = anim && motionLevel() !== "reduced";
    if (old) {
      // Un riquadro aperto da un comando del gruppo vecchio resterebbe senza
      // àncora: si chiude con lui.
      officePopOffWithin(old);
      // Anche quello aperto da «Altri comandi», che sta accanto al gruppo, e
      // il menu che uno dei due ha aperto.
      officePopOffWithin(moreBtn);
      closeMenuWithin(old);
      closeMenuWithin(moreBtn);
      // Come il simulatore: il gruppo vecchio esce sfumando verso il lato da
      // cui si viene, inerte, e se ne va a corsa finita.
      old.classList.add("is-out");
      old.inert = true;
      if (moving) {
        // La posa finale sta già sull'elemento: la corsa non tiene la sua
        // (mai `fill: forwards`), e tra la fine e la rimozione non torna a 1.
        old.style.setProperty("opacity", "0");
        old.style.setProperty("transform", `translateX(${-10 * dir}px)`);
        animate(old, {
          from: { x: 0, opacity: 1 },
          to: { x: -10 * dir, opacity: 0 },
          duration: 110,
          easing: "cubic-bezier(0.4, 0, 1, 1)",
          lifetime: life,
        }).finished.then(() => old.remove(), () => old.remove());
      } else {
        old.remove();
      }
    }

    sync();
    fit();
    place(anim);

    if (moving) {
      const label = tabOf(next.id)?.querySelector("span");
      if (label) animate(label, { from: { opacity: 0 }, duration: 140, lifetime: life });
      // I comandi entrano di lato uno dopo l'altro, a scatti più lunghi tra un
      // gruppo e l'altro (un separatore), fino a 120 ms; l'opacità arriva a 1
      // al 70% della molla (`v * 1.4` del simulatore).
      let groups = 0;
      let n = 0;
      for (const c of fresh.children as HTMLCollectionOf<HTMLElement>) {
        // Come `setSection` del simulatore: anche un separatore nascosto conta
        // per lo scatto fra i gruppi.
        if (c.classList.contains("gsep")) {
          groups++;
          continue;
        }
        if (c.hidden || c.hasAttribute("data-gone")) continue;
        animate(c, {
          from: { x: 14 * dir, opacity: 0 },
          spring: "snap",
          fadeRate: 1.4,
          delay: Math.min(groups * 22 + n++ * 5, 120),
          lifetime: life,
        });
      }
    }
    spec.onSection?.(next.id);
  };

  const trigger = (c: OfficeControlSpec<S> | undefined, b: HTMLElement, ev?: Event, fromMore = false): void => {
    if (!c) return;
    const why = c.off ? c.off(st) : "";
    if (why) {
      notify(`${c.name}: ${why}.`, "info");
      return;
    }
    if (b.dataset.arrow !== undefined || (fromMore && c.arrow)) {
      c.arrow?.(b);
      return;
    }
    if (c.menu) {
      openMenu(b, c.menu(st));
      return;
    }
    if (c.open) {
      c.open(b, ev);
      return;
    }
    c.run?.(b, ev);
    sync();
  };

  // Un comando spento non si attiva da tastiera: Invio e Spazio dicono solo
  // perché, come il clic, senza il clic che il bottone genererebbe.
  life.listen(
    el,
    "keydown",
    (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const b = (e.target as Element | null)?.closest<HTMLElement>('[aria-disabled="true"]');
      if (!b || !el.contains(b)) return;
      e.preventDefault();
      e.stopPropagation();
      const c = b.dataset.c ? byId.get(b.dataset.c) : undefined;
      const why = c?.off ? c.off(st) : "";
      if (c && why) notify(`${c.name}: ${why}.`, "info");
    },
    { capture: true },
  );
  life.listen(el, "click", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const tb = target.closest<HTMLElement>(".of-tab");
    if (tb && tb.dataset.sec) {
      if (tight && tb.getAttribute("aria-selected") === "true") {
        const items: MenuItem[] = spec.sections
          .filter((s) => !s.when || s.when(st))
          .map((s) => ({
            label: s.name,
            checked: s === curSec,
            run: () => setSection(s.id, true),
          }));
        openMenu(tb, items);
      } else {
        setSection(tb.dataset.sec, true);
      }
      return;
    }
    if (target.closest("[data-more]") && secEl) {
      const hiddenControls = [...secEl.querySelectorAll<HTMLElement>(":scope > [data-pri]:not([data-gone])")]
        .filter((n) => n.hidden)
        .map((n) => {
          const cid = n.dataset.c ?? n.querySelector<HTMLElement>("[data-c]")?.dataset.c;
          return cid ? byId.get(cid) : undefined;
        })
        .filter((c): c is OfficeControlSpec<S> => c !== undefined);

      // Come il menu «Altri comandi» del simulatore (`office.js` 165): la
      // figura del comando, o la sua lettera dove non ne ha; la scorciatoia;
      // sotto il nome perché non si può, o il valore di adesso.
      // Il menu e un riquadro aperto da una sua voce non stanno insieme.
      officePopOff();
      openMenu(
        moreBtn,
        hiddenControls.map((c) => {
          const why = c.off ? c.off(st) : "";
          const note = why || (c.val ? c.val(st) : "");
          return {
            label: c.name,
            ...(c.icon ? { icon: c.icon } : c.glyph ? { sample: { text: c.glyph, css: glyphLook(c.gcls) } } : {}),
            ...(c.key ? { hint: c.key } : {}),
            ...(note ? { description: note } : {}),
            // La spunta del simulatore (`check`): il menu la disegna, con
            // `menuitemcheckbox`, solo per le voci che dicono di averla.
            ...(c.on ? { choice: "checkbox" as const, checked: Boolean(c.on(st)) } : {}),
            disabled: Boolean(why),
            run: () => trigger(c, moreBtn, undefined, true),
          };
        }),
        { label: officeText("moreTitle") },
      );
      return;
    }
    const ctrlBtn = target.closest<HTMLElement>("[data-c]");
    if (ctrlBtn && ctrlBtn.dataset.c) {
      trigger(byId.get(ctrlBtn.dataset.c), ctrlBtn, e);
    }
  });

  // I clic col mouse sui pulsanti del vassoio non rubano il fuoco/selezione al documento.
  life.listen(el, "mousedown", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("button") && !target.closest("input")) e.preventDefault();
  });

  life.listen(tabsEl, "keydown", (e) => {
    const ke = e as KeyboardEvent;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(ke.key)) return;
    const list = [...tabsEl.querySelectorAll<HTMLButtonElement>(".of-tab:not([hidden])")];
    if (list.length <= 1) return;
    const cur = list.findIndex((b) => b.getAttribute("aria-selected") === "true");
    const nextIdx =
      ke.key === "Home"
        ? 0
        : ke.key === "End"
          ? list.length - 1
          : (cur + (ke.key === "ArrowRight" ? 1 : list.length - 1)) % list.length;
    ke.preventDefault();
    ke.stopPropagation();
    const targetBtn = list[nextIdx]!;
    if (targetBtn.dataset.sec) setSection(targetBtn.dataset.sec, true);
    targetBtn.focus();
  });

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (!w || w === lastW) return;
      lastW = w;
      tight = w < OF_TIGHT;
      el.toggleAttribute("data-tight", tight);
      el.toggleAttribute("data-slim", w < OF_SLIM);
      fit();
      place(false);
      // Le misure nuove nascondono comandi e spostano gli altri: un riquadro
      // o un menu aperto resterebbe staccato dal suo comando.
      officePopOffWithin(el);
      closeMenuWithin(el);
    });
    ro.observe(el);
    life.add(() => ro.disconnect());
  }

  const say = (textOrHtml: string): void => {
    const quiet = textOrHtml.length > 0;
    if (quiet) sayEl.innerHTML = textOrHtml;
    else sayEl.replaceChildren();
    if (el.hasAttribute("data-quiet") === quiet) return;
    // A riposo i comandi spariscono: i loro riquadri si chiudono con loro.
    if (quiet) {
      officePopOffWithin(zoneEl);
      officePopOffWithin(moreBtn);
      officePopOffWithin(leftEl);
      closeMenuWithin(el);
    }
    el.toggleAttribute("data-quiet", quiet);
    if (!quiet) {
      fit();
      place(false);
    }
  };

  if (spec.sections[0]) setSection(spec.sections[0].id, false);
  // Le etichette cambiano misura quando arrivano i caratteri: «Altri comandi»
  // si rifà i conti (con le misure del ripiego terrebbe fuori o dentro i
  // comandi sbagliati) e il segno si rimette sulla sezione scelta, senza corsa.
  void doc.fonts?.ready.then(() => {
    if (life.closed) return;
    fit();
    place(false);
  });

  return {
    el,
    sync,
    fit,
    setSection,
    place,
    say,
    get section() {
      return curSec.id;
    },
    btn: (id) =>
      [...el.querySelectorAll<HTMLElement>(`[data-c="${CSS.escape(id)}"]:not([data-arrow])`)].find((b) => !b.closest(".is-out")) ?? null,
    get st() {
      return st;
    },
    destroy() {
      life.close();
      el.remove();
    },
  };
}

/// La lettera di un comando senza figura nel menu «Altri comandi»: il menu
/// disegna le anteprime con proprietà CSS proprie, perciò l'aspetto delle
/// classi `.of-gl-<gcls>` della pelle si ripete qui (corsivo, sottolineato,
/// barrato, apici e pedici), come fa il simulatore con le stesse classi.
function glyphLook(gcls: string | undefined): Record<string, string> {
  switch (gcls) {
    case "i":
      return { "font-style": "italic" };
    case "u":
      return { "text-decoration": "underline" };
    case "s":
      return { "text-decoration": "line-through" };
    case "x":
      return { "font-size": "11px" };
    default:
      return { "font-weight": "600" };
  }
}
