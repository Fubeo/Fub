/* ——— il calendario ———
   Nell'app è `calendar` di fub-features/template: un mese, le settimane numerate, un bottone per giorno;
   il giorno che ha la sua nota è un bottone «primario», pieno. Qui un giorno scritto è un foglietto:
   la carta della nota, con l'angolo piegato e le righe di ciò che c'è scritto; un giorno vuoto resta un
   numero sulla scrivania. Oggi ha l'anello con lo spiraglio delle figure di Fub, il giorno aperto il velo
   e la tacca di «sei qui», un compito la sua casella. */
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const GIORNI = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (iso, n) => { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const dow = (iso) => (dateOf(iso).getDay() + 6) % 7;   /* lunedì = 0 */
const dayDiff = (a, b) => Math.round((dateOf(a) - dateOf(b)) / 864e5);
const isoWeek = (iso) => { const d = dateOf(addDays(iso, 3 - dow(iso))), y0 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - y0) / 864e5 - 3 + (y0.getDay() + 6) % 7) / 7); };
const dayLong = (iso) => { const d = dateOf(iso); return `${GIORNI[dow(iso)]} ${d.getDate()} ${MESI[d.getMonth()]}`; };
const dueLabel = (iso) => { const n = dayDiff(iso, TODAY), d = dateOf(iso); return n === 0 ? 'oggi' : n === 1 ? 'domani' : n === -1 ? 'ieri' : n > 1 && n < 7 ? GIORNI[dow(iso)].slice(0, 3) + ' ' + d.getDate() : `${d.getDate()} ${MESI[d.getMonth()].slice(0, 3)}`; };
const CAL = { y: 2026, m: 10, sel: TODAY };
const todosOf = (iso) => TODO.map((x, i) => i).filter((i) => TODO[i].due === iso);
function calDay(iso) {
  const id = dailyOf(iso), t = todosOf(iso), open = t.filter((i) => !doneTodo.has(i)).length;
  return { id, w: id ? N[id].w : 0, tasks: t.length, open, late: open > 0 && iso < TODAY };
}
function calendarHTML(k) {
  const first = isoOf(new Date(CAL.y, CAL.m, 1)), start = addDays(first, -dow(first)), len = new Date(CAL.y, CAL.m + 1, 0).getDate(), weeks = Math.ceil((dow(first) + len) / 7);
  const openNote = FOCUS && isNote(FOCUS.active) ? N[FOCUS.active].date : null;
  let rows = `<div class="cal-row cal-dow" role="row"><span class="cal-wk" aria-hidden="true"></span>${GIORNI.map((g) => `<span role="columnheader" aria-label="${g}">${g[0].toUpperCase()}</span>`).join('')}</div>`;
  for (let w = 0; w < weeks; w++) {
    const mon = addDays(start, w * 7);
    rows += `<div class="cal-row" role="row"><span class="cal-wk" aria-label="settimana ${isoWeek(mon)}">${isoWeek(mon)}</span>`;
    for (let d = 0; d < 7; d++) {
      const iso = addDays(mon, d), x = calDay(iso), out = dateOf(iso).getMonth() !== CAL.m, n = dateOf(iso).getDate();
      const lines = x.id ? (x.w > 150 ? 3 : x.w > 80 ? 2 : 1) : 0, what = [x.id ? 'nota del giorno' : '', x.tasks ? (x.open ? `${x.open} ${x.open === 1 ? 'compito' : 'compiti'}${x.late ? ' in ritardo' : ''}` : 'compiti fatti') : ''].filter(Boolean).join(', ');
      rows += `<button type="button" class="cal-day" role="gridcell" data-day="${iso}" tabindex="${iso === CAL.sel ? 0 : -1}"${x.id ? ' data-note' : ''}${iso === TODAY ? ' data-today' : ''}${iso === CAL.sel ? ' data-sel aria-selected="true"' : ''}${iso === openNote ? ' data-open' : ''}${out ? ' data-out' : ''}${x.tasks ? ` data-task="${x.late ? 'late' : x.open ? 'open' : 'done'}"` : ''} aria-label="${dayLong(iso)}${what ? ', ' + what : ''}" data-tip="${cap(dayLong(iso))}${what ? ' · ' + what : ''}"><span class="n">${n}</span>${'<i class="ln"></i>'.repeat(lines)}${x.tasks ? '<i class="tk"></i>' : ''}</button>`;
    }
    rows += '</div>';
  }
  return `<div class="cal" data-k="${k}"><div class="cal-head"><b class="cal-title">${cap(MESI[CAL.m])} <span>${CAL.y}</span></b><span class="grow"></span><button type="button" class="titlebar-btn" data-cal-nav="-1" aria-label="Mese prima" data-tip="Mese prima|PgSu">${ic('caret-left')}</button><button type="button" class="cal-now" data-cal-nav="0" data-tip="Torna a oggi">Oggi</button><button type="button" class="titlebar-btn" data-cal-nav="1" aria-label="Mese dopo" data-tip="Mese dopo|PgGiù">${ic('caret-right')}</button></div><div class="cal-grid" role="grid" aria-label="${cap(MESI[CAL.m])} ${CAL.y}">${rows}</div></div>`;
}
/* sotto il mese: che cosa c'è nel giorno scelto, e che cosa arriva */
function agendaHTML() {
  const iso = CAL.sel, x = calDay(iso), rel = dueLabel(iso), t = todosOf(iso);
  let h = `<div class="sec" role="presentation" data-k="s-giorno">${cap(dayLong(iso))}${['oggi', 'domani', 'ieri'].includes(rel) ? ` <span class="n">${rel}</span>` : ''}</div>`;
  h += x.id ? noteRow(x.id, 0, 'cal-' + x.id) : `<div class="tree-row" role="treeitem" tabindex="-1" data-k="cal-new-${iso}" data-day-new="${iso}">${ic('day-new')}<span class="row-name">Crea la nota del giorno</span></div>`;
  h += t.map((i) => todoRow('cal', i)).join('');
  const next = TODO.map((y, i) => i).filter((i) => TODO[i].due > iso && !doneTodo.has(i)).sort((a, b) => TODO[a].due.localeCompare(TODO[b].due)).slice(0, 3);
  if (next.length) h += `<div class="sec" role="presentation" data-k="s-arrivo">In arrivo</div>` + next.map((i) => todoRow('cal-n', i)).join('');
  return h;
}
function calGo(step, where) {
  if (step === 0) { const d = dateOf(TODAY); CAL.y = d.getFullYear(); CAL.m = d.getMonth(); CAL.sel = TODAY; }
  else { const d = new Date(CAL.y, CAL.m + step, 1); CAL.y = d.getFullYear(); CAL.m = d.getMonth(); }
  calRedraw(step || -1, where);
}
function calRedraw(dir, where) {
  renderSide(false); renderStack(false); deskRefresh();
  if (dir) $$('.cal-grid', app).forEach((g) => spring(g, 'soft', (v) => ({ opacity: o01(v), transform: `translateX(${dir * 12 * (1 - v)}px)` })));
  if (where) { const b = $(`.cal-day[data-day="${CAL.sel}"]`, where) || $('.cal-day[tabindex="0"]', where); if (b) b.focus({ preventScroll: true }); }
}
function calPick(iso, box) {
  const d = dateOf(iso), jump = d.getMonth() !== CAL.m ? (d.getFullYear() * 12 + d.getMonth() > CAL.y * 12 + CAL.m ? 1 : -1) : 0;
  CAL.sel = iso; if (jump) { CAL.y = d.getFullYear(); CAL.m = d.getMonth(); }
  calRedraw(jump, box);
  const id = dailyOf(iso); if (id) show(id);
}
function newDaily(iso) {
  let id = dailyOf(iso);
  if (!id && obDailyTpl()) { obNewDaily(iso); return; }   /* v24: il modello e il nome scelti nelle impostazioni di Obsidian */
  if (!id) {
    id = 'd' + iso.replace(/-/g, '');
    N[id] = { t: iso, e: '📅', w: 0, date: iso, path: ['Diario'], dir: 'Diario', s: ['Bozza', 'gray'], h: cap(GIORNI[dow(iso)]), p: ['Una pagina nuova per questo giorno.', 'Premi «/» per inserire un blocco.'] };
    const kids = findDir('Diario')[2]; kids.push(id); kids.sort((a, b) => N[a].t.localeCompare(N[b].t));
  }
  CAL.sel = iso; show(id);
  const cell = $(`.cal-day[data-day="${iso}"]`, app); if (cell) spring(cell, 'soft', (v) => ({ transform: `scale(${0.8 + 0.2 * v})` }));
}
app.addEventListener('keydown', (e) => {
  const b = e.target.closest?.('.cal-day'); if (!b) return;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key], box = b.closest('.rows, .box-rows');
  if (step) { const iso = addDays(b.dataset.day, step), d = dateOf(iso); CAL.sel = iso; const jump = d.getMonth() !== CAL.m ? Math.sign(step) : 0; if (jump) { CAL.y = d.getFullYear(); CAL.m = d.getMonth(); } calRedraw(jump, box); }
  else if (e.key === 'PageUp' || e.key === 'PageDown') { const d = dateOf(b.dataset.day), s = e.key === 'PageUp' ? -1 : 1, t = new Date(d.getFullYear(), d.getMonth() + s, Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth() + s + 1, 0).getDate())); CAL.sel = isoOf(t); CAL.y = t.getFullYear(); CAL.m = t.getMonth(); calRedraw(s, box); }
  else if (e.key === 'Home' || e.key === 'End') { CAL.sel = addDays(b.dataset.day, e.key === 'Home' ? -dow(b.dataset.day) : 6 - dow(b.dataset.day)); calRedraw(0, box); }
  else return;
  e.preventDefault(); e.stopPropagation();
});
