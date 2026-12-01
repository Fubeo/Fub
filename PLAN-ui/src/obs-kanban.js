/* ——— v24: le bacheche di Kanban ———
   Kanban (licenza GPL) qui non è copiato: se ne prende il formato del file e il comportamento. Una bacheca è una nota
   con `kanban-plugin: board` nelle proprietà; ogni titolo è una corsia, ogni voce `- [ ]` una carta, le righe che
   seguono rientrate di quattro spazi sono la stessa carta. Una corsia con **Completato** segna fatte le carte che ci
   arrivano (e, con Tasks, mette la data come Tasks); `***` e il titolo «Archivio» chiudono la bacheca; le impostazioni
   stanno in fondo, in JSON, dentro un commento. Fub legge le parole di tutte le lingue di Kanban e riscrive il file
   byte per byte come lo scriverebbe il plugin: se non si cambia niente, il file resta identico. Meglio del plugin: le righe
   vuote dopo ogni corsia e prima delle impostazioni restano quelle che c'erano (il plugin le rifà sempre uguali): Fub
   ricorda di quante si scostano da quelle del plugin, così un file del plugin esce come lo scrive il plugin. */

/* le parole che Kanban scrive nella lingua di Obsidian: si riconoscono tutte, si riscrive quella trovata */
const KB_DONE = ['Complete', 'Completato', 'Fertiggestellt', 'Terminé', 'Completado', 'Concluído', 'Выполнено', '완료됨', '完成', '完了', 'Voltooid', 'Ukończone', 'Tamamlandı', 'Завершено', 'Selesai'];
const KB_ARCH = ['Archive', 'Archivio', 'Archiv', 'Archives', 'Archivo', 'Arquivado', 'Архивировать', '보관됨', '归档', 'アーカイブ', 'Archief', 'Archiwum', 'Arşiv', 'Архів', 'Arsip'];
const KB_IT = { done: 'Completato', arch: 'Archivio' };
const KB_CFG = () => OBS.cfg['obsidian-kanban'];

/* ——— leggere ——— */
/* le righe vuote che il plugin mette dopo una corsia (prima della seguente) e prima delle impostazioni */
const kbHas = (l) => l.items.length > 0 || l.done;
const kbAfter0 = (l) => (kbHas(l) ? 2 : 3);
const kbTail0 = (b) => (b.archive && b.archive.length ? 1 : !b.lanes.length ? 3 : kbHas(b.lanes[b.lanes.length - 1]) ? 4 : 5);
function kbBoardParse(md) {
  const f = obFm(md), L = f.L, b = { fmLines: f.fm ? L.slice(f.fm[0] + 1, f.fm[1]).filter((l) => l.trim() !== '') : ['kanban-plugin: board'], lanes: [], archive: null, settings: { 'kanban-plugin': 'board' }, doneWord: null, archWord: null, eol: md.endsWith('\n') };
  let lane = null, item = null, i = f.from, prevBreak = false, inArch = false, blanks = 0;
  const endItem = () => { if (item) { item.raw = item.lines.join('\n').trim(); item = null; } };
  for (; i < L.length; i++) {
    const ln = L[i], pb = blanks; blanks = ln.trim() === '' ? blanks + 1 : 0;   /* pb: le righe vuote subito prima di questa */
    if (/^%% kanban:settings/.test(ln)) {   /* le impostazioni: il JSON tra i due recinti */
      endItem(); b.tailExtra = pb - kbTail0(b); const a = L.findIndex((x, k) => k > i && /^```/.test(x)), z = L.findIndex((x, k) => k > a && /^```/.test(x));
      try { b.settings = JSON.parse(L.slice(a + 1, z).join('\n')); } catch { obWarn('Kanban: le impostazioni in fondo alla bacheca non si leggono, Fub usa quelle di serie'); }
      break;
    }
    const h = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(ln);
    if (h) {
      endItem(); if (lane && lane.extra == null) lane.extra = pb - kbAfter0(lane);
      const title = h[1].replace(/<br>/g, '\n').trim();
      if (prevBreak && KB_ARCH.includes(title)) { inArch = true; b.archWord = title; b.archive = []; lane = null; prevBreak = false; continue; }
      const mx = /^(.*?)\s*\((\d+)\)$/.exec(title);
      lane = { title: mx ? mx[1] : title, max: mx ? +mx[2] : 0, done: false, items: [] }; b.lanes.push(lane); inArch = false; prevBreak = false; continue;
    }
    if (/^ {0,3}(\*{3,}|-{3,}|_{3,})\s*$/.test(ln)) { endItem(); if (lane && lane.extra == null) lane.extra = pb - kbAfter0(lane); prevBreak = true; continue; }
    if (ln.trim() !== '') prevBreak = false;
    const bold = /^\*\*(.+)\*\*\s*$/.exec(ln);
    if (bold && lane && !lane.items.length && KB_DONE.includes(bold[1])) { endItem(); lane.done = true; b.doneWord = bold[1]; continue; }
    const t = /^[-*+] (?:\[(.)\](?: |$))?(.*)$/.exec(ln);
    if (t && (lane || inArch)) {
      endItem(); item = { check: t[1] ?? ' ', lines: [t[2]] };
      (inArch ? b.archive : lane.items).push(item); continue;
    }
    if (item && /^( {4}|\t)/.test(ln)) { item.lines.push(ln.replace(/^( {4}|\t)/, '')); continue; }
    if (item && ln.trim() === '') { endItem(); continue; }
    endItem();
  }
  endItem();
  for (const it of [...b.lanes.flatMap((l) => l.items), ...(b.archive || [])]) delete it.lines;
  return b;
}

/* ——— scrivere: come boardToMd del plugin, riga per riga ——— */
/* un pezzo di testo che finisce con n righe vuote (almeno l'a capo: le righe non si incollano mai) */
const kbPad = (s, n) => s.replace(/\n+$/, '') + '\n'.repeat(Math.max(0, n) + 1);
function kbItemMd(it) { return `- [${it.check}] ${it.raw.trim().replace(/\r?\n/g, OBS.cfg.app.useTab ? '\n\t' : '\n    ')}`; }
function kbToMd(b) {
  const fm = ['---', '', b.fmLines.join('\n') + '\n', '---', '', ''].join('\n');
  const lanes = b.lanes.map((l) => [`## ${(l.max ? `${l.title} (${l.max})` : l.title).trim().replace(/\r?\n/g, '<br>')}`, '', ...(l.done ? [`**${b.doneWord || kbWord('done')}**`] : []), ...l.items.map(kbItemMd), '', '', ''].join('\n')).map((s, i) => (b.lanes[i].extra ? kbPad(s, kbAfter0(b.lanes[i]) + b.lanes[i].extra) : s)).join('');
  const arch = b.archive && b.archive.length ? ['***', '', `## ${b.archWord || kbWord('arch')}`, '', ...b.archive.map(kbItemMd)].join('\n') : '';
  /* prima delle impostazioni: le righe vuote del plugin, più o meno lo scarto che c'era nel file */
  return kbPad(fm + lanes + arch, kbTail0(b) + (b.tailExtra || 0)) + ['%% kanban:settings', '```', JSON.stringify(b.settings), '```', '%%'].join('\n') + (b.eol ? '\n' : '');
}
/* una parola nuova (la prima corsia «fatte», il primo archivio): nella lingua scelta, di serie quella già usata nel vault */
function kbWord(k) {
  if (setGet('ob.kblang') === 'en') return k === 'done' ? 'Complete' : 'Archive';
  for (const id of obNoteIds()) { const x = obIndex(id); if (!x.data['kanban-plugin']) continue; const b = kbBoardParse(N[id].md); const w = k === 'done' ? b.doneWord : b.archWord; if (w) return w; }
  return KB_IT[k];
}

/* ——— come si vede: la Bacheca delle Basi di Fub ———
   Kanban non ha un aspetto suo: la bacheca si disegna con la superficie delle Basi (obs-base.js), la barra con le viste
   Bacheca, Tabella ed Elenco, la ricerca che vale solo per la vista, il piede. Le corsie sono quelle della Bacheca delle
   Basi (il fondo del vassoio, la pastiglia col nome); le carte sono piatte: un filo e un'ombra appena accennata, il
   testo in alto, le date, le ore e i tag sotto come etichette. Una carta che è solo un collegamento mostra il nome della
   nota e la apre. Nessun ordine automatico: le carte stanno nell'ordine del file. */
const KB_VIEWS = [['bacheca', 'Bacheca', 'board'], ['tabella', 'Tabella', 'table'], ['elenco', 'Elenco', 'list']];
/* la vista sta nel file, come la scrive Kanban: `kanban-plugin: board`, `table` o `list` nelle proprietà. La bacheca si apre
   così, e cambiare vista riscrive quella riga sola (Kanban rifà tutte le proprietà; Fub tocca solo la sua) */
const KB_FILE_VIEW = { bacheca: 'board', tabella: 'table', elenco: 'list' };
const kbViewOf = (id) => ({ table: 'tabella', list: 'elenco' })[String(obIndex(id).data['kanban-plugin']).trim()] || 'bacheca';
const kbSetView = (id, v) => !!KB_FILE_VIEW[v] && obFmSet(id, 'kanban-plugin', KB_FILE_VIEW[v]);
const kbRx = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const kbIsDone = (it) => it.check !== ' ' && it.check !== '';
/* che cosa c'è in una carta: il testo senza le date, le ore e i tag, che vanno sotto */
function kbCard(it) {
  const c = KB_CFG(), dt = new RegExp(`${kbRx(c['date-trigger'] || '@')}\\{([^}]+)\\}`, 'g'), tm = new RegExp(`${kbRx(c['time-trigger'] || '@@')}\\{([^}]+)\\}`, 'g');
  const dates = [], times = [], tags = [];
  const text = it.raw.replace(tm, (m, v) => { times.push(v); return ''; })
    .replace(dt, (m, v) => { dates.push(obMomentParse(v, c['date-format']) || v); return ''; })
    .replace(/@\[\[(\d{4}-\d{2}-\d{2})\]\]/g, (m, v) => { dates.push(v); return ''; })
    .replace(OB_TAG, (m, pre, t) => { tags.push(t); return pre; });
  const L = text.split('\n').map((x) => x.replace(/[ \t]{2,}/g, ' ').trim()), first = L[0] || '';
  const only = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(first), go = only ? obResolve(only[1]) : null;
  return { dates, times, tags, first, rest: L.slice(1).filter(Boolean), go, name: go ? (only[2] || obAlias(only[1]).split('/').pop()) : null };
}
/* un collegamento col percorso si legge col nome della nota, come nella Bacheca delle Basi */
const kbShort = (x) => x.replace(/(!?)\[\[([^\]|#]+)(#[^\]|]*)?\]\]/g, (m, bang, p, h) => (p.includes('/') ? `${bang}[[${p}${h || ''}|${p.split('/').pop()}${h ? ' › ' + h.slice(1).replace(/^\^/, '') : ''}]]` : m));
function kbLabels(k, done) {
  return [...k.dates.map((d) => { const iso = /^\d{4}-\d{2}-\d{2}$/.test(d), late = iso && !done && d < TODAY, soon = iso && !done && d >= TODAY && dayDiff(d, TODAY) <= 2; return `<span class="ob-chip${late ? ' ob-kb-late' : soon ? ' ob-kb-soon' : ''}" data-tip="${iso ? esc(d) : 'La data come è scritta'}">${use('cal')}${iso ? dueLabel(d) : esc(d)}</span>`; }),
    ...k.times.map((t) => `<span class="ob-chip">${use('clock')}${esc(t)}</span>`),
    ...k.tags.map((t) => `<a class="ob-chip ob-kb-tag" data-search="#${esc(t)}" data-tip="Cerca #${esc(t)} nel vault">#${esc(t)}</a>`)].join('');
}
const kbHeadLn = (id, k) => (k.first ? obInline(kbShort(k.first), id) : '');
const kbHead = (id, k) => (k.go ? `<span class="ob-kb-name">${use('file')}<b>${esc(k.name)}</b></span>` : k.first ? obInline(kbShort(k.first), id) : '');
function kbCardHtml(id, it, key) {
  const k = kbCard(it), done = kbIsDone(it), head = kbHead(id, k), rest = k.rest.map((x) => obInline(kbShort(x), id)).join('<br>'), labs = kbLabels(k, done);
  return `<li class="ob-kb-card${done ? ' is-done' : ''}${k.go ? ' is-link' : ''}" draggable="true" tabindex="0" data-kb-card="${key}" data-alt-arrows data-ob-row${k.go ? ` data-kb-go="${k.go}"` : ''} aria-label="${esc(k.go ? `Nota ${k.name}` : tkPlain(k.first) || 'carta vuota')}${done ? ', fatta' : ''}"${k.go ? ' data-tip="Clic per aprire la nota, doppio clic per cambiare la carta"' : ''}>${done ? `<span class="ob-kb-ok" aria-hidden="true">${use('check', 'i')}</span>` : ''}<div class="ob-kb-t">${head || '<span class="ob-nil">carta vuota</span>'}${rest ? `<div class="ob-kb-more">${rest}</div>` : ''}</div>${labs ? `<div class="ob-kb-chips">${labs}</div>` : ''}<button type="button" class="ob-kb-menu" data-kb-menu="${key}" aria-label="Azioni della carta" data-tip="Sposta, modifica, archivia">${use('dots')}</button></li>`;
}
/* la pastiglia della corsia: grigia, verde con la spunta per la corsia che segna fatte le carte */
const kbPill = (l, arch) => (arch ? `<span class="opt k-gray">${ic('box-add', 12)}${esc(l)}</span>` : l.done ? `<span class="opt k-green" data-tip="Le carte che arrivano qui si segnano fatte">${use('check')}${esc(l.title)}</span>` : `<span class="opt st k-gray">${esc(l.title)}</span>`);
const KB_OPEN = {};   /* l'archivio aperto o chiuso, per bacheca: non va nel file */
function kbBoard(id, b) {
  const col = b.settings['list-collapse'] || [];
  const lanes = b.lanes.map((l, i) => {
    const n = l.items.length, over = l.max && n > l.max, shut = !!col[i];
    return `<section class="lane ob-kb-lane${shut ? ' is-shut' : ''}${l.done ? ' is-donelane' : ''}" data-kb-lane="${i}" aria-label="Corsia ${esc(l.title)}">
      <header class="lane-h ob-kb-h"><button type="button" class="ob-kb-fold" data-kb-fold="${i}" aria-expanded="${!shut}" aria-label="${shut ? 'Apri' : 'Chiudi'} la corsia ${esc(l.title)}">${use('chev-d')}</button><h3 class="ob-kb-title">${kbPill(l)}</h3><small class="ob-kb-n${over ? ' is-over' : ''}" data-tip="${l.max ? `Al massimo ${l.max} carte` : 'Carte nella corsia'}">${n}${l.max ? `/${l.max}` : ''}</small><span class="sp"></span>${l.done && n ? `<button type="button" class="ob-kb-arch" data-kb-archive="${i}" data-tip="Sposta le carte fatte nell'archivio, in fondo al file">Archivia</button>` : ''}<button type="button" class="ob-kb-lm" data-kb-lmenu="${i}" aria-label="Azioni della corsia ${esc(l.title)}" data-tip="Rinomina, ordina, sposta">${use('dots')}</button></header>
      ${shut ? '' : `<ul class="ob-kb-list" data-kb-drop="${i}">${l.items.map((it, j) => kbCardHtml(id, it, `${i}:${j}`)).join('')}</ul><button type="button" class="ob-kb-add" data-kb-add="${i}">${use('plus')}Aggiungi una carta</button>`}
    </section>`;
  }).join('');
  const ghost = `<button type="button" class="ob-kb-newlane" data-kb-newlane>${use('plus')}Aggiungi una corsia</button>`;
  const ar = b.archive || [];
  const arch = ar.length ? `<details class="ob-kb-archive" data-kb-archbox${KB_OPEN[id] ? ' open' : ''}><summary>${ic('box-add', 14)}${esc(b.archWord || kbWord('arch'))} <small>${ar.length}</small></summary><ul>${ar.map((it, j) => kbCardHtml(id, it, `a:${j}`).replace('draggable="true" ', '')).join('')}</ul></details>` : '';
  return `<div class="ob-kb-lanes">${lanes}${ghost}</div>${arch}${setGet('editor.hints') ? '<p class="ob-kb-hint">Trascina le carte, o spostale da tastiera con Alt e le frecce.</p>' : ''}`;
}
/* tutte le carte in fila, con la loro corsia: per la Tabella e l'Elenco */
function kbRows(b) {
  const out = [];
  b.lanes.forEach((l, i) => l.items.forEach((it, j) => out.push({ it, key: `${i}:${j}`, lane: l, k: kbCard(it) })));
  (b.archive || []).forEach((it, j) => out.push({ it, key: `a:${j}`, lane: null, k: kbCard(it) }));
  return out;
}
function kbBoardTable(id, b, key) {
  const st = OB_BV[key], aw = b.archWord || kbWord('arch');
  const rows = kbRows(b).map((r) => ({ ...r, sv: [tkPlain(r.k.go ? r.k.name : r.k.first).toLowerCase(), r.lane ? r.lane.title.toLowerCase() : '￿', r.k.dates[0] || '', r.k.tags.join(' ')] }));
  if (st.sort) { const [c, d] = st.sort; rows.sort((x, y) => { const a = x.sv[c], z = y.sv[c]; if (!a !== !z) return a ? -1 : 1; return a.localeCompare(z, 'it') * d; }); }
  const cols = [{ name: 'Carta', icon: 'text' }, { name: 'Corsia', icon: 'board' }, { name: 'Data', icon: 'cal' }, { name: 'Tag', icon: 'hash' }];
  if (!rows.length) return '<div class="ob-q-none">La bacheca è vuota.</div>';
  return obBTable({ key, cols, rows: rows.map((r) => { const done = kbIsDone(r.it); return { attrs: ` data-kb-row="${r.key}"${done ? ' class="is-done"' : ''}`, cells: [`${done ? `<span class="ob-kb-ok" aria-label="fatta">${use('check', 'i')}</span>` : ''}${kbHeadLn(id, r.k) || '<span class="ob-nil">carta vuota</span>'}`, r.lane ? kbPill(r.lane) : kbPill(aw, true), kbLabels({ dates: r.k.dates, times: r.k.times, tags: [] }, done), kbLabels({ dates: [], times: [], tags: r.k.tags }, done)] }; }) });
}
function kbList(id, b) {
  const row = (it, key) => { const k = kbCard(it), done = kbIsDone(it), labs = kbLabels(k, done); return { attrs: ` data-kb-row="${key}"${done ? ' class="is-done"' : ''}`, name: `${done ? `<span class="ob-kb-ok" aria-label="fatta">${use('check', 'i')}</span>` : ''}${kbHeadLn(id, k) || '<span class="ob-nil">carta vuota</span>'}`, sub: labs }; };
  const groups = b.lanes.map((l, i) => ({ head: kbPill(l), rows: l.items.map((it, j) => row(it, `${i}:${j}`)) }));
  if ((b.archive || []).length) groups.push({ head: kbPill(b.archWord || kbWord('arch'), true), rows: b.archive.map((it, j) => row(it, `a:${j}`)) });
  const g = groups.filter((x) => x.rows.length);
  return g.length ? obBList(g) : '<div class="ob-q-none">La bacheca è vuota.</div>';
}
function kbPage(id) {
  const b = kbBoardParse(N[id].md), c = KB_CFG(), key = `kb:${id}`, st = obBv(key, kbViewOf(id));
  st.view = kbViewOf(id);   /* il file è la verità: anche se la riga cambia nel sorgente */
  const n = b.lanes.reduce((x, l) => x + l.items.length, 0), ar = (b.archive || []).length;
  const body = st.view === 'tabella' ? kbBoardTable(id, b, key) : st.view === 'elenco' ? kbList(id, b) : kbBoard(id, b);
  const chips = st.view === 'tabella' && st.sort ? [obSortChip(['Carta', 'Corsia', 'Data', 'Tag'][st.sort[0]], st.sort[1])] : [];
  OB_BASE_MORE[key] = () => {
    const bb = kbBoardParse(N[id].md), nd = bb.lanes.reduce((x, l) => x + l.items.filter((it) => l.done || it.check === 'x' || it.check === 'X').length, 0);
    return [{ t: 'Aggiungi una corsia', d: 'in fondo, a destra', i: 'plus', run: () => kbLaneNew(id, bb.lanes.length) },
      { t: 'Archivia le carte fatte', d: nd ? `${nd === 1 ? 'una carta' : `${nd} carte`}, in fondo al file` : 'nessuna carta fatta', i: 'box-add', off: !nd, run: () => kbArchiveDone(id) }, '-',
      { t: 'Vedi il testo', d: 'la bacheca nel sorgente della nota', i: 'code', run: () => { const p = PANES.find((x) => x.kind === 'static' && x.active === id); if (p) setMode(p, 'sorgente'); } }];
  };
  const base = obBase({ key, cls: 'ob-kb', attrs: ` data-kb="${id}" style="--kb-w:${Math.min(300, Math.max(200, c['lane-width'] || 272))}px"`, views: KB_VIEWS, label: 'Kanban', labelTip: 'Una bacheca di Kanban: il file resta scritto come lo scrive Kanban, qui si vede con le Basi', body, chips, foot: `${n === 1 ? '1 carta' : `${n} carte`} · ${b.lanes.length === 1 ? '1 corsia' : `${b.lanes.length} corsie`}${ar ? ` · ${ar} nell'archivio` : ''}`, more: true, newBtn: `<span class="bnew"><button type="button" data-kb-add="0" data-kb-new>${use('plus')}Nuova carta</button></span>` });
  return obPageShell(id, obProps(obIndex(id).data), base, { what: 'Bacheca di Kanban', cls: 'ob-kb-page' });
}

/* ——— cambiare la bacheca: si rilegge il file, si cambia, si riscrive, si rifà la pagina ——— */
function kbEdit(id, fn, focusKey) {
  const b = kbBoardParse(N[id].md); if (fn(b) === false) return;
  N[id].md = kbToMd(b); obChanged(id);
  if (focusKey) requestAnimationFrame(() => { const el = $(`.page[data-ob="${id}"] [data-kb-card="${focusKey}"]`); if (el) el.focus({ preventScroll: false }); });
}
const kbAt = (b, key) => { const [i, j] = key.split(':'); return i === 'a' ? [b.archive, +j] : [b.lanes[+i].items, +j]; };
/* la spunta quando la carta cambia corsia: come Kanban, che con Tasks installato fa fare la spunta a Tasks */
function kbMark(it, done) {
  const isDone = it.check === 'x' || it.check === 'X'; if (done === isDone) return [it];
  const withTasks = OBS.plugins.includes('obsidian-tasks-plugin');
  if (!withTasks) return [{ ...it, check: done ? 'x' : ' ' }];
  const L = it.raw.split('\n'), t = tkParse(`- [${done ? ' ' : it.check}] ${L[0]}`); if (!t) return [{ ...it, check: done ? 'x' : ' ' }];
  /* come toggleTask di Kanban: ogni riga che Tasks restituisce si porta dietro le righe successive della carta */
  const ns = done ? 'x' : ' ', orig = `- [${t.status}] ${L[0]}`;   /* anche qui si ritocca solo ciò che cambia (tkPatchLine) */
  return tkApply(t, ns).map((u) => ({ check: u.status, raw: [(u.status === ns ? tkPatchLine(orig, t, u) : tkFormat(u)).replace(/^\s*[-*+] \[.\] ?/, ''), ...L.slice(1)].join('\n') }));
}
function kbMove(id, from, toLane, toIdx) {
  let key = null;
  kbEdit(id, (b) => {
    const [src, j] = kbAt(b, from), it = src[j]; if (!it) return false;
    const fromLane = from.startsWith('a') ? null : b.lanes[+from.split(':')[0]], dest = b.lanes[toLane]; if (!dest) return false;
    src.splice(j, 1);
    let idx = toIdx == null ? dest.items.length : toIdx; if (src === dest.items && j < idx) idx--;
    const out = (fromLane && fromLane.done) || dest.done ? kbMark(it, !!dest.done) : [it];
    /* con una ricorrenza la carta fatta va nella corsia, la prossima resta dove stava (come Kanban) */
    const next = out.length > 1 ? out.find((x) => x.check !== ' ') : out[0], rep = out.length > 1 ? out.find((x) => x !== next) : null;
    if (rep && src !== dest.items) { src.splice(j, 0, rep); if (src === dest.items) idx++; } else if (rep) { dest.items.splice(idx, 0, rep); idx++; }
    dest.items.splice(idx, 0, next);
    key = `${toLane}:${idx}`;
    if (rep) setTimeout(() => toast(`Si ripete: la prossima è rimasta in «${esc(fromLane ? fromLane.title : dest.title)}»`), 0);
  }, null);
  if (key) requestAnimationFrame(() => { const el = $(`.page[data-ob="${id}"] [data-kb-card="${key}"]`); if (el) el.focus(); });
  return key;
}
function kbArchive(id, laneIdx, all) {
  let n = 0;
  kbEdit(id, (b) => {
    const l = b.lanes[laneIdx], keep = [], go = [];
    for (const it of l.items) ((all || l.done || it.check === 'x' || it.check === 'X') ? go : keep).push(it);
    if (!go.length) return false;
    n = go.length; l.items = keep; b.archive = [...(b.archive || []), ...go];
    if (!b.archWord) b.archWord = kbWord('arch');
  });
  if (n) toast(`${n === 1 ? 'Una carta archiviata' : `${n} carte archiviate`}: sono in fondo al file, sotto «${esc(kbBoardParse(N[id].md).archWord)}».`, { action: 'Annulla', run: () => kbUnarchive(id, laneIdx, n) });
}
function kbUnarchive(id, laneIdx, n) { kbEdit(id, (b) => { const back = b.archive.splice(b.archive.length - n, n); b.lanes[laneIdx].items.push(...back); if (!b.archive.length) b.archive = null; }); }
/* scrivere o riscrivere una carta, nel posto dove sta */
function kbInput(id, lane, key) {
  const root = $(`.page[data-ob="${id}"] [data-kb-lane="${lane}"]`); if (!root) return;
  const b = kbBoardParse(N[id].md), it = key ? kbAt(b, key)[0][kbAt(b, key)[1]] : null;
  const box = document.createElement('div'); box.className = 'ob-kb-edit';
  box.innerHTML = `<textarea class="ob-in" rows="2" aria-label="${it ? 'Testo della carta' : 'Nuova carta'}" placeholder="Scrivi la carta: @{data}, #tag, [[nota]]">${it ? esc(it.raw) : ''}</textarea>${setGet('editor.hints') ? '<div class="ob-kb-edit-f"><span>Invio salva · Maiusc Invio va a capo · Esc annulla</span></div>' : ''}`;
  const anchor = key ? $(`[data-kb-card="${key}"]`, root) : $('.ob-kb-add', root);
  if (!anchor) return;   /* la corsia è chiusa o la carta non c'è più */
  anchor.replaceWith(box);
  const ta = $('textarea', box); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  let gone = false;
  const close = (save) => {
    if (gone) return; gone = true;
    const v = ta.value.trim();
    if (save && v && (!it || v !== it.raw)) {
      if (key) kbEdit(id, (bb) => { const [arr, j] = kbAt(bb, key); arr[j] = { ...arr[j], raw: v }; }, key);
      else { const ins = KB_CFG()['new-card-insertion-method'] === 'prepend' ? 0 : null; kbEdit(id, (bb) => { const l = bb.lanes[lane]; const at = ins ?? l.items.length; l.items.splice(at, 0, { check: l.done ? 'x' : ' ', raw: v }); }); requestAnimationFrame(() => { const add = $(`.page[data-ob="${id}"] [data-kb-add="${lane}"]:not([data-kb-new])`); if (add) { add.click(); } }); }
    } else obRefresh();
  };
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); close(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); } });
  ta.addEventListener('blur', () => setTimeout(() => close(true), 0));
}
/* ——— le corsie: rinominare, spostare, aggiungere, ordinare, eliminare ———
   Come il menu della corsia di Kanban. L'ordine scelto si scrive nel file, come fa il plugin; un secondo clic sulla
   stessa voce rovescia l'ordine. Le corsie chiuse (`list-collapse` nelle impostazioni) restano allineate. */
const KB_SORTED = {};
/* cambiare e poter tornare indietro: Annulla rimette il file com'era, solo se nel frattempo non è cambiato */
function kbDo(id, fn, msg, focusKey) {
  const before = N[id].md; kbEdit(id, fn, focusKey); const after = N[id].md; if (after === before) return false;
  if (msg) toast(msg, { action: 'Annulla', valid: () => N[id].md === after, run: () => { if (N[id].md !== after) return; N[id].md = before; obChanged(id, { note: 'Annulla' }); } });
  return true;
}
const kbCol = (b, fn) => { const c = b.settings['list-collapse']; if (Array.isArray(c)) { while (c.length < b.lanes.length) c.push(false); fn(c); } };
function kbLaneNew(id, at) {
  kbEdit(id, (b) => { kbCol(b, (c) => c.splice(at, 0, false)); b.lanes.splice(at, 0, { title: 'Nuova corsia', max: 0, done: false, items: [] }); });
  const st = OB_BV[`kb:${id}`]; if (st && st.view !== 'bacheca') { st.view = 'bacheca'; obRefresh(); }
  requestAnimationFrame(() => kbLaneRename(id, at, true));
}
function kbLaneMove(id, i, to) {
  kbEdit(id, (b) => { if (!b.lanes[to]) return false; kbCol(b, (c) => c.splice(to, 0, ...c.splice(i, 1))); b.lanes.splice(to, 0, ...b.lanes.splice(i, 1)); });
  requestAnimationFrame(() => { const el = $(`.page[data-ob="${id}"] [data-kb-lmenu="${to}"]`); if (el) el.focus(); });
}
function kbLaneDelete(id, i) {
  const l = kbBoardParse(N[id].md).lanes[i], n = l.items.length;
  kbDo(id, (b) => { kbCol(b, (c) => c.splice(i, 1)); b.lanes.splice(i, 1); }, `Corsia <b>${esc(l.title)}</b> eliminata${n ? `, con ${n === 1 ? 'la sua carta' : `le sue ${n} carte`}` : ''}.`);
}
function kbArchiveDone(id) {
  let n = 0;
  kbDo(id, (b) => {
    for (const l of b.lanes) { const go = l.items.filter((it) => l.done || it.check === 'x' || it.check === 'X'); if (!go.length) continue; n += go.length; l.items = l.items.filter((it) => !go.includes(it)); b.archive = [...(b.archive || []), ...go]; }
    if (!n) return false; if (!b.archWord) b.archWord = kbWord('arch');
  }, null);
  if (n) toast(`${n === 1 ? 'Una carta archiviata' : `${n} carte archiviate`}: sono in fondo al file, sotto «${esc(kbBoardParse(N[id].md).archWord)}».`);
}
/* ordinare una corsia: per testo, per data (le carte senza data in fondo), per tag (nell'ordine di «tag-sort» se c'è) */
function kbSortLane(id, i, by) {
  const k0 = `${id}|${i}`, desc = KB_SORTED[k0] === by, order = KB_CFG()['tag-sort'] || [];
  const val = (it) => { const k = kbCard(it); return by === 'testo' ? tkPlain(k.go ? k.name : k.first).toLowerCase() : by === 'data' ? (k.dates[0] ? `${k.dates[0]} ${k.times[0] || ''}` : '') : (() => { const o = order.findIndex((x) => k.tags.includes(x.tag)); return k.tags.length ? (o >= 0 ? String(o).padStart(4, '0') : `~${k.tags.slice().sort()[0]}`) : ''; })(); };
  const l = kbBoardParse(N[id].md).lanes[i];
  kbDo(id, (b) => {
    const d = desc ? -1 : 1, items = b.lanes[i].items.map((it, j) => [val(it), j, it]);
    items.sort((x, y) => { if (!x[0] !== !y[0]) return x[0] ? -1 : 1; return (x[0].localeCompare(y[0], 'it') || x[1] - y[1]) * d; });
    b.lanes[i].items = items.map((x) => x[2]);
  }, `Corsia <b>${esc(l.title)}</b> ordinata per ${by}${desc ? ', al contrario' : ''}: l'ordine è scritto nel file.`);
  KB_SORTED[k0] = desc ? null : by;
}
/* il nome della corsia si cambia nella sua testata */
function kbLaneRename(id, i, isNew) {
  const h = $(`.page[data-ob="${id}"] [data-kb-lane="${i}"] .ob-kb-title`); if (!h) return;
  const l = kbBoardParse(N[id].md).lanes[i], inp = document.createElement('input');
  inp.className = 'ob-kb-lane-in'; inp.value = l.title; inp.dataset.kbLaneName = i; inp.setAttribute('aria-label', 'Nome della corsia'); inp.spellcheck = false;
  h.replaceChildren(inp); inp.focus(); inp.select();
  let gone = false;
  const close = (save) => {
    if (gone) return; gone = true;
    const v = inp.value.replace(/\s+/g, ' ').trim();
    if (save && v && v !== l.title) { kbEdit(id, (b) => { const mx = /^(.*?)\s*\((\d+)\)$/.exec(v); b.lanes[i].title = mx ? mx[1] : v; if (mx) b.lanes[i].max = +mx[2]; }); requestAnimationFrame(() => { const el = $(`.page[data-ob="${id}"] [data-kb-lmenu="${i}"]`); if (el) el.focus(); }); }
    else obRefresh();
    if (isNew && save) requestAnimationFrame(() => { const a = $(`.page[data-ob="${id}"] [data-kb-add="${i}"]:not([data-kb-new])`); if (a) a.focus(); });
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); close(true); } else if (e.key === 'Escape') { e.preventDefault(); close(false); } });
  inp.addEventListener('blur', () => close(true));
}
function kbLaneMenu(id, i, el) {
  const b = kbBoardParse(N[id].md), l = b.lanes[i], ks = l.items.map(kbCard), n = l.items.length, s = KB_SORTED[`${id}|${i}`];
  const hasDate = ks.some((k) => k.dates.length), hasTag = ks.some((k) => k.tags.length);
  const items = [
    { t: 'Rinomina', i: 'pencil', run: () => kbLaneRename(id, i) },
    { t: 'Segna fatte le carte che arrivano qui', i: 'task', check: !!l.done, keep: false, run: () => kbEdit(id, (bb) => { bb.lanes[i].done = !bb.lanes[i].done; if (bb.lanes[i].done && !bb.doneWord) bb.doneWord = kbWord('done'); }) },
    '-', { h: 'Ordina la corsia, nel file' },
    { t: 'Per testo', d: n < 2 ? 'servono almeno due carte' : s === 'testo' ? 'dalla Z alla A' : 'dalla A alla Z', i: 'sort-az', off: n < 2, run: () => kbSortLane(id, i, 'testo') },
    { t: 'Per data', d: !hasDate ? 'nessuna carta ha una data' : s === 'data' ? 'dalla più lontana' : 'dalla più vicina; senza data in fondo', i: 'calendar', off: !hasDate || n < 2, run: () => kbSortLane(id, i, 'data') },
    { t: 'Per tag', d: !hasTag ? 'nessuna carta ha un tag' : 'senza tag in fondo', i: 'tag', off: !hasTag || n < 2, run: () => kbSortLane(id, i, 'tag') },
    '-',
    { t: 'Sposta a sinistra', i: 'arrow-left', off: i === 0, run: () => kbLaneMove(id, i, i - 1) },
    { t: 'Sposta a destra', i: 'arrow-right', off: i === b.lanes.length - 1, run: () => kbLaneMove(id, i, i + 1) },
    { t: 'Inserisci una corsia prima', i: 'plus', run: () => kbLaneNew(id, i) },
    { t: 'Inserisci una corsia dopo', i: 'plus', run: () => kbLaneNew(id, i + 1) },
    '-',
    { t: 'Archivia le carte', d: n ? `${n === 1 ? 'la carta' : `tutte le ${n} carte`}, in fondo al file` : 'la corsia è vuota', i: 'box-add', off: !n, run: () => kbArchive(id, i, true) },
    { t: 'Elimina la corsia', d: n ? `con ${n === 1 ? 'la sua carta' : `le sue ${n} carte`}` : 'è vuota', i: 'trash', danger: true, run: () => kbLaneDelete(id, i) }];
  openMenu(el, () => items, { label: `Corsia ${l.title}`, keyboard: true });
}

/* ——— «Nuova nota dalla carta»: come Kanban, la nota prende il nome dal testo della carta e la carta diventa il suo
   collegamento. Cartella e modello vengono dalle impostazioni di Kanban («new-note-folder», «new-note-template»); senza,
   la posizione delle note nuove di Obsidian. Fub fa una cosa in più: le date, le ore e i tag restano sulla carta. ——— */
function kbNoteFolder(id) {
  const c = KB_CFG(), a = OBS.cfg.app;
  return c['new-note-folder'] || (a.newFileLocation === 'current' ? (N[id].path || []).join('/') : a.newFileLocation === 'folder' ? a.newFileFolderPath || '' : '');
}
function kbRelink(line, target) {
  const c = KB_CFG(), keep = [];
  const rx = new RegExp(`${kbRx(c['time-trigger'] || '@@')}\\{[^}]+\\}|${kbRx(c['date-trigger'] || '@')}\\{[^}]+\\}|@\\[\\[\\d{4}-\\d{2}-\\d{2}\\]\\]|(?:^|\\s)#[\\p{L}\\p{N}_/-]*[\\p{L}_/-][\\p{L}\\p{N}_/-]*|\\s\\^[A-Za-z0-9-]+$`, 'gu');
  for (const m of line.matchAll(rx)) keep.push(m[0].trim());
  return [`[[${target}]]`, ...keep].join(' ');
}
async function kbNewNote(id, key) {
  const b = kbBoardParse(N[id].md), [arr, j] = kbAt(b, key), it = arr[j]; if (!it) return;
  const c = KB_CFG(), k = kbCard(it);
  const name = k.first.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, p, a) => a || p.split('/').pop()).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*"\\/<>:|?#^[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) { toast('La carta non ha testo: scrivilo prima, diventerà il nome della nota.'); return; }
  let folder = kbNoteFolder(id);
  if (folder && !findDir(folder)) { obWarn(`Kanban: la cartella «${folder}» delle note nuove non c'è; Fub ha messo la nota nella radice del vault.`, id); folder = ''; }
  const path = folder ? folder.split('/') : [], tpl = c['new-note-template'] ? obResolve(c['new-note-template'].replace(/\.md$/i, '')) : null;
  let nid;
  if (tpl) nid = await obNewFromTemplate(tpl, { title: name, path, beside: true });
  else {
    nid = `ob-n${++OB_SEQ}`;
    N[nid] = { t: obUnique(name, path), e: '📄', w: 0, ob: true, md: '', path, dir: path[0] || '', ctime: TODAY }; OBS.orig[nid] = '';
    const d = path.length && findDir(path.join('/')); if (d) d[2].push(nid); else ROOT.push(nid);
    obChanged(nid); openBeside(nid); renderSide(true);
  }
  if (!nid) return;
  /* il collegamento più corto, come «shortest» di Obsidian */
  const t = N[nid].t, target = obResolve(t) === nid ? t : [...path, t].join('/');
  kbEdit(id, (bb) => { const [a2, j2] = kbAt(bb, key); if (!a2[j2]) return false; const L = a2[j2].raw.split('\n'); L[0] = kbRelink(L[0], target); a2[j2] = { ...a2[j2], raw: L.join('\n') }; });
  if (!tpl) toast(`<b>${esc(t)}</b> nata dalla carta${folder ? `, in <b>${esc(folder)}</b>` : ''}: la carta ora è il suo collegamento.`, { action: 'Mostra', run: () => reveal(nid), valid: () => isNote(nid) });
}

function kbMenu(id, key, el) {
  const b = kbBoardParse(N[id].md), [arr, j] = kbAt(b, key), it = arr[j], li = key.startsWith('a') ? -1 : +key.split(':')[0], k = kbCard(it), folder = kbNoteFolder(id);
  const items = [...(k.go ? [{ t: 'Apri la nota', i: 'note', run: () => show(k.go) }, { t: 'Apri di fianco', i: 'arrow-right', run: () => openBeside(k.go) }, '-'] : []),
    { h: 'Sposta nella corsia' }, ...b.lanes.map((l, i) => ({ t: l.title, i: i === li ? 'check' : 'arrow-right', off: i === li, d: i === li ? 'è qui' : l.done ? 'si segna fatta' : '', run: () => { if (i !== li) kbMove(id, key, i); } })), '-',
    ...(key.startsWith('a') ? [] : [{ t: 'Modifica il testo', i: 'pencil', run: () => kbInput(id, li, key) },
      { t: 'Nuova nota dalla carta', d: k.go ? 'la carta è già una nota' : `il testo diventa il nome, ${folder ? `in «${folder}»` : 'nella radice del vault'}`, i: 'compose', off: !!k.go || !k.first, run: () => kbNewNote(id, key) }]),
    { t: it.check === ' ' ? 'Segna fatta' : 'Segna da fare', i: 'check', run: () => kbEdit(id, (bb) => { const [a2, j2] = kbAt(bb, key); a2.splice(j2, 1, ...kbMark(a2[j2], a2[j2].check === ' ')); }, key) },
    ...(key.startsWith('a') ? [{ t: 'Rimetti nella prima corsia', i: 'undo', run: () => kbMove(id, key, 0) }] : [{ t: 'Archivia', i: 'box-add', run: () => kbEdit(id, (bb) => { const [a2, j2] = kbAt(bb, key); bb.archive = [...(bb.archive || []), ...a2.splice(j2, 1)]; if (!bb.archWord) bb.archWord = kbWord('arch'); }) }]),
    { t: 'Elimina', i: 'trash', danger: true, run: () => kbDo(id, (bb) => { const [a2, j2] = kbAt(bb, key); a2.splice(j2, 1); }, 'Carta eliminata.') }];
  openMenu(el, () => items, { label: 'Azioni della carta', keyboard: true });
}

/* ——— i gesti: clic, trascinamento, tastiera ——— */
const kbOf = (el) => { const k = el.closest('[data-kb]'); return k ? k.dataset.kb : null; };
let KB_DRAG = null, KB_CLICK = 0;   /* la carta-collegamento aspetta un attimo: un doppio clic la cambia invece di aprirla */
document.addEventListener('click', (e) => {
  const t = e.target, id = kbOf(t); if (!id) return;
  let el;
  if ((el = t.closest('[data-kb-fold]'))) { const i = +el.dataset.kbFold; kbEdit(id, (b) => { const c = b.settings['list-collapse'] || b.lanes.map(() => false); while (c.length < b.lanes.length) c.push(false); c[i] = !c[i]; b.settings['list-collapse'] = c; }); return; }
  if ((el = t.closest('[data-kb-add]'))) {
    const st = OB_BV[`kb:${id}`], b = kbBoardParse(N[id].md);
    if (!b.lanes.length) { toast('Prima aggiungi una corsia.'); return; }
    let lane = +el.dataset.kbAdd;
    if (el.hasAttribute('data-kb-new')) { const col = b.settings['list-collapse'] || []; lane = b.lanes.findIndex((l, i) => !col[i]); if (lane < 0) { toast('Le corsie sono tutte chiuse: aprine una.'); return; } }
    if (st && st.view !== 'bacheca') { st.view = 'bacheca'; obRefresh(); requestAnimationFrame(() => kbInput(id, lane, null)); } else kbInput(id, lane, null);
    return;
  }
  if ((el = t.closest('[data-kb-lmenu]'))) { e.stopPropagation(); kbLaneMenu(id, +el.dataset.kbLmenu, el); return; }
  if (t.closest('[data-kb-newlane]')) { kbLaneNew(id, kbBoardParse(N[id].md).lanes.length); return; }
  if ((el = t.closest('[data-kb-go]')) && !t.closest('a, button, input, textarea')) { const go = el.dataset.kbGo; clearTimeout(KB_CLICK); KB_CLICK = setTimeout(() => show(go), 240); return; }
  if ((el = t.closest('[data-kb-archive]'))) { kbArchive(id, +el.dataset.kbArchive); return; }
  if ((el = t.closest('[data-kb-menu]'))) { e.stopPropagation(); kbMenu(id, el.dataset.kbMenu, el); return; }
  if ((el = t.closest('summary')) && el.parentElement.matches('[data-kb-archbox]')) { KB_OPEN[id] = !el.parentElement.open; }
});
document.addEventListener('dblclick', (e) => { const c = e.target.closest('[data-kb-card]'), id = c && kbOf(c); clearTimeout(KB_CLICK); if (!id || c.dataset.kbCard.startsWith('a') || e.target.closest('a, button')) return; kbInput(id, +c.dataset.kbCard.split(':')[0], c.dataset.kbCard); });
document.addEventListener('dragstart', (e) => { const c = e.target.closest && e.target.closest('[data-kb-card]'); if (!c || !kbOf(c)) return; KB_DRAG = { id: kbOf(c), key: c.dataset.kbCard }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.textContent.trim()); c.classList.add('is-lifted'); });
document.addEventListener('dragend', () => { $$('.is-lifted, .ob-kb-gap').forEach((x) => (x.classList.contains('ob-kb-gap') ? x.remove() : x.classList.remove('is-lifted'))); KB_DRAG = null; });
function kbDropAt(list, y) { const cards = $$(':scope > [data-kb-card]:not(.is-lifted)', list); let k = cards.findIndex((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; }); if (k < 0) k = cards.length; return [k, cards[k] || null]; }
document.addEventListener('dragover', (e) => {
  if (!KB_DRAG) return; const lane = e.target.closest && e.target.closest('[data-kb-lane]'); if (!lane || kbOf(lane) !== KB_DRAG.id) return;
  const list = $('[data-kb-drop]', lane); if (!list) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const [, before] = kbDropAt(list, e.clientY); let gap = $('.ob-kb-gap'); if (!gap) { gap = document.createElement('li'); gap.className = 'ob-kb-gap'; gap.setAttribute('aria-hidden', 'true'); }
  if (before) { if (gap.nextSibling !== before) list.insertBefore(gap, before); } else if (gap.parentElement !== list || gap.nextSibling) list.appendChild(gap);
});
document.addEventListener('drop', (e) => {
  if (!KB_DRAG) return; const lane = e.target.closest && e.target.closest('[data-kb-lane]'); if (!lane || kbOf(lane) !== KB_DRAG.id) return;
  e.preventDefault(); const list = $('[data-kb-drop]', lane); const gap = $('.ob-kb-gap'); if (gap) gap.remove();
  const real = $$(':scope > [data-kb-card]', list), lifted = real.findIndex((c) => c.classList.contains('is-lifted'));
  const [k] = kbDropAt(list, e.clientY);
  const d = KB_DRAG; KB_DRAG = null;
  /* l'indice tra le carte vere della corsia: kbMove toglie prima la carta, poi la rimette */
  const toIdx = lifted >= 0 && lifted <= k ? k + 1 : k;
  kbMove(d.id, d.key, +lane.dataset.kbLane, toIdx);
});
document.addEventListener('keydown', (e) => {
  const c = e.target.closest && e.target.closest('[data-kb-card]'), id = c && kbOf(c); if (!id || e.target !== c) return;
  const key = c.dataset.kbCard; if (key.startsWith('a')) return;
  const [i, j] = key.split(':').map(Number), b = kbBoardParse(N[id].md);
  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); const to = i + (e.key === 'ArrowRight' ? 1 : -1); if (b.lanes[to]) kbMove(id, key, to, Math.min(j, b.lanes[to].items.length)); return; }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); const to = j + (e.key === 'ArrowDown' ? 2 : -1); if (to >= 0 && to <= b.lanes[i].items.length) kbMove(id, key, i, to); return; }
  if (!e.altKey && !e.ctrlKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault(); let ni = i, nj = j;
    if (e.key === 'ArrowDown') nj++; else if (e.key === 'ArrowUp') nj--; else { ni += e.key === 'ArrowRight' ? 1 : -1; nj = Math.min(j, ((b.lanes[ni] || {}).items || []).length - 1); }
    const el = $(`.page[data-ob="${id}"] [data-kb-card="${ni}:${nj}"]`); if (el) el.focus(); return;
  }
  if (e.key === 'Enter') { e.preventDefault(); kbInput(id, i, key); return; }
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); kbMenu(id, key, $('[data-kb-menu]', c)); }
}, true);
