// «Annulla» sulla disposizione del margine: disfa una sola azione sulla
// disposizione **di adesso**. Ciò che si è cambiato dopo resta; se il posto di
// prima non c'è più, si va nel più vicino.
import {
  defaultLayout,
  FILL_FALLBACK,
  groupTab,
  movedBox,
  movedTab,
  withBox,
  type BoxHeight,
  type MarginBox,
  type MarginGroup,
  type MarginLayout,
  type MarginTab,
  type MarginView,
} from "./model";

/// Rimette un riquadro tolto dalla scheda `from`, al suo posto. Se quella
/// scheda non c'è più va nella scheda ricordata del suo gruppo.
export function withBoxBack(
  now: MarginLayout,
  from: Pick<MarginTab, "id" | "group">,
  view: MarginView,
  h: BoxHeight,
  index: number,
): MarginLayout {
  const home = now.tabs.find((tab) => tab.id === from.id);
  const target = home ?? groupTab(now, from.group);
  if (!target) return now;
  const back = withBox(now, target.id, view, h);
  return back === now || !home ? back : movedBox(back, target.id, view.id, index);
}

/// Rimette una scheda eliminata al suo posto nel gruppo. `heir` è la scheda
/// che ne aveva preso il posto di ricordata del gruppo, se lo era: torna a
/// esserlo, salvo che nel frattempo se ne sia scelta un'altra.
export function withTabBack(
  now: MarginLayout,
  tab: MarginTab,
  index: number,
  heir: string | undefined,
): MarginLayout {
  if (now.tabs.some((x) => x.id === tab.id)) return now;
  const back = movedTab({ ...now, tabs: [...now.tabs, tab] }, tab.id, index);
  if (heir === undefined || groupTab(now, tab.group)?.id !== heir) return back;
  return tab.group === "vault"
    ? { ...back, vtab: tab.id }
    : { ...back, last: { ...back.last, [tab.group]: tab.id } };
}

/// Le schede di serie al posto di quelle di adesso. Il conto degli id non
/// riparte: una scheda fatta dopo non prende l'id di una che «Annulla» rimette.
export function resetLayout(now: MarginLayout): MarginLayout {
  return { ...defaultLayout(), seq: now.seq };
}

const sameBoxes = (a: readonly MarginBox[], b: readonly MarginBox[]): boolean =>
  a.length === b.length && a.every((box, i) => box.view === b[i]!.view && box.h === b[i]!.h);

/// I riquadri di una scheda di serie quando si disfa `resetLayout`, uno per
/// uno: torna ciò che c'era in `old`, resta ciò che dopo si è cambiato in `cur`
/// rispetto a quelli di serie `seed` (aggiunti, tolti, altezza, ordine).
function mergedBoxes(old: readonly MarginBox[], seed: readonly MarginBox[], cur: readonly MarginBox[]): MarginBox[] {
  const at = (boxes: readonly MarginBox[], view: string) => boxes.find((b) => b.view === view);
  // Messo o ridimensionato dopo: vale quello di adesso.
  const touched = (b: MarginBox): boolean => at(seed, b.view)?.h !== b.h;
  const own = old
    .filter((b) => at(cur, b.view) || !at(seed, b.view))
    .map((b) => {
      const now = at(cur, b.view);
      return now && touched(now) ? now : b;
    });
  const added = cur.filter((b) => !at(old, b.view) && touched(b));

  const kept = seed.filter((b) => at(cur, b.view));
  const moved = cur.filter((b) => at(seed, b.view)).some((b, i) => b.view !== kept[i]!.view);
  const all = [...own, ...added];
  // L'ordine di adesso se si è cambiato dopo, altrimenti quello di prima; chi
  // manca da quell'ordine sta davanti a chi seguiva nell'altro, o in fondo.
  const [lead, other] = moved ? [cur, old] : [old, cur];
  const out = lead.flatMap((b) => at(all, b.view) ?? []);
  other.forEach((b, i) => {
    const box = at(all, b.view);
    if (!box || at(out, b.view)) return;
    const next = other.slice(i + 1).find((x) => at(out, x.view));
    out.splice(next ? out.findIndex((x) => x.view === next.view) : out.length, 0, box);
  });

  // Un riquadro a filo in più di prima e di adesso nasce dall'unione: resta
  // quello scelto dopo, se c'è.
  const filled = (boxes: readonly MarginBox[]) => boxes.filter((b) => b.h === "fill");
  const fills = filled(out);
  if (fills.length <= Math.max(1, filled(old).length, filled(cur).length)) return out;
  const keep = fills.find((b) => cur.includes(b)) ?? fills[0];
  return out.map((b) => (b.h === "fill" && b !== keep ? { ...b, h: FILL_FALLBACK } : b));
}

/// Disfa `resetLayout`: torna `before`, più ciò che è cambiato dopo rispetto
/// alle schede di serie (nome, figura, riquadri, schede nuove o eliminate,
/// ordine, scheda scelta).
export function withoutReset(now: MarginLayout, before: MarginLayout): MarginLayout {
  const seeds = defaultLayout();
  const seedOf = (id: string) => seeds.tabs.find((tab) => tab.id === id);
  const nowOf = (id: string) => now.tabs.find((tab) => tab.id === id);

  const tabs: MarginTab[] = [];
  for (const old of before.tabs) {
    const seed = seedOf(old.id);
    const cur = nowOf(old.id);
    if (!seed) tabs.push(old);
    else if (cur) {
      tabs.push({
        ...old,
        name: cur.name === seed.name ? old.name : cur.name,
        icon: cur.icon === seed.icon ? old.icon : cur.icon,
        boxes: mergedBoxes(old.boxes, seed.boxes, cur.boxes),
      });
    }
  }
  const has = (id: string) => tabs.some((tab) => tab.id === id);
  for (const cur of now.tabs) {
    if (has(cur.id)) continue;
    const seed = seedOf(cur.id);
    const untouched = seed && cur.name === seed.name && cur.icon === seed.icon && sameBoxes(cur.boxes, seed.boxes);
    if (!untouched) tabs.push(cur);
  }
  // A ogni gruppo resta almeno una scheda.
  for (const cur of now.tabs) {
    if (!tabs.some((tab) => tab.group === cur.group)) tabs.push(cur);
  }

  // Se le schede di serie sono state riordinate dopo, vale l'ordine di adesso.
  const seededNow = now.tabs.filter((tab) => seedOf(tab.id)).map((tab) => tab.id);
  const seededThen = seeds.tabs.filter((tab) => nowOf(tab.id)).map((tab) => tab.id);
  if (seededNow.some((id, i) => id !== seededThen[i])) {
    const at = (id: string) => {
      const i = now.tabs.findIndex((tab) => tab.id === id);
      return i < 0 ? now.tabs.length : i;
    };
    tabs.sort((a, b) => at(a.id) - at(b.id));
  }

  const last: Partial<Record<MarginGroup, string>> = {};
  let chosen = now.side !== seeds.side || now.vtab !== seeds.vtab;
  for (const group of new Set([...Object.keys(before.last), ...Object.keys(now.last)] as MarginGroup[])) {
    const touched = now.last[group] !== seeds.last[group];
    chosen ||= touched;
    const id = touched ? now.last[group] : before.last[group];
    if (id !== undefined) last[group] = id;
  }
  return {
    ...now,
    side: chosen ? now.side : before.side,
    vtab: now.vtab === seeds.vtab ? before.vtab : now.vtab,
    last,
    seq: Math.max(now.seq, before.seq),
    tabs,
  };
}
