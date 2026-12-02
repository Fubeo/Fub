// **I titoli dentro un gruppo lungo** delle Impostazioni (UX-029).
//
// Un gruppo di quaranta righe senza un titolo in mezzo non si legge: l'host
// dice, riga per riga, sotto quale titolo sta (`SettingSpec.subgroup`, nel
// gruppo già nell'ordine giusto), e il form mette il titolo prima della prima
// riga di ognuno. Il titolo è un `<h4>` vero, sotto l'`<h3>` della sezione:
// chi naviga per intestazioni salta da «Scrittura» a «Cursore e righe».
//
// Il titolo sta **fra le righe**, fratello loro dentro la scheda, e non in un
// contenitore che le avvolge: le regole della scheda (il filo fra due righe, la
// riga con un problema) guardano i figli diretti, e restano vere così.

const TITLE_CLASS = "settings-subgroup-title";

/// Le righe di un gruppo nell'ordine in cui si disegnano: prima quelle senza
/// sottogruppo, poi ogni sottogruppo intero, nell'ordine in cui compare la
/// prima volta. L'host le manda già così; un componente che aggiunge una riga
/// al gruppo senza titolo non finisce sotto il titolo di un altro, e un
/// sottogruppo spezzato non disegna due volte lo stesso titolo.
export function subgroupOrder<T extends { spec: { subgroup?: string } }>(rows: readonly T[]): T[] {
  const order = new Map<string, number>([["", 0]]);
  for (const row of rows) {
    const title = row.spec.subgroup ?? "";
    if (!order.has(title)) order.set(title, order.size);
  }
  // `sort` è stabile: dentro un sottogruppo resta l'ordine dichiarato.
  return [...rows].sort((a, b) => order.get(a.spec.subgroup ?? "")! - order.get(b.spec.subgroup ?? "")!);
}

/// L'ultimo titolo messo in ogni scheda.
const lastTitle = new WeakMap<HTMLElement, string>();

/// Mette il titolo di `subgroup` in fondo a `body` quando è diverso da quello
/// dell'ultimo titolo messo. Una riga senza sottogruppo non ne apre uno.
export function openSubgroup(body: HTMLElement, sectionId: string, subgroup: string | undefined): void {
  const title = subgroup ?? "";
  if (title === "" || lastTitle.get(body) === title) return;
  lastTitle.set(body, title);
  const count = body.querySelectorAll(`:scope > .${TITLE_CLASS}`).length;
  const heading = document.createElement("h4");
  heading.className = TITLE_CLASS;
  heading.id = `${sectionId}-sub-${count}`;
  heading.textContent = title;
  body.append(heading);
}

/// Il nodo prima del quale finisce il sottogruppo di `item`: il titolo
/// seguente, o nessuno se è l'ultimo. Un blocco che appartiene a un
/// sottogruppo (il catalogo dei temi sotto «Tema e colori») va lì, non in coda
/// alla sezione.
export function subgroupEnd(item: Element): Element | null {
  let next = item.nextElementSibling;
  while (next !== null && !next.classList.contains(TITLE_CLASS)) next = next.nextElementSibling;
  return next;
}

/// Nasconde i titoli rimasti senza righe da mostrare. Come per le sezioni,
/// contano le righe che la ricerca sa leggere (`[data-search]`): un titolo
/// senza nessuna, sopra soli blocchi, resta.
export function hideEmptySubgroups(root: ParentNode): void {
  for (const heading of root.querySelectorAll<HTMLElement>(`.${TITLE_CLASS}`)) {
    let rows = 0;
    let shown = 0;
    for (let next = heading.nextElementSibling; next !== null; next = next.nextElementSibling) {
      if (next.classList.contains(TITLE_CLASS)) break;
      if (!(next instanceof HTMLElement) || next.dataset.search === undefined) continue;
      rows++;
      if (!next.hidden) shown++;
    }
    heading.hidden = rows > 0 && shown === 0;
  }
}
