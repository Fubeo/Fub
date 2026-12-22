/* ——— v24: Tasks ———
   Il formato è quello di obsidian-tasks 8.6 (licenza MIT, logica adattata: THIRD_PARTY_NOTICES): i segni si leggono
   dalla fine della riga, si riscrivono nel suo ordine; la spunta mette ✅ con la data, una ricorrenza crea il compito
   successivo sopra quello fatto; le interrogazioni ```tasks``` filtrano, ordinano per urgenza, raggruppano e si spiegano. */
const TK_LINE = /^([\s\t>]*)([-*+]|[0-9]+[.)]) +\[(.)\] *(.*)$/u;
const TK_PRI = { '🔺': 'highest', '⏫': 'high', '🔼': 'medium', '🔽': 'low', '⏬': 'lowest' };
const TK_SIGN = { highest: '🔺', high: '⏫', medium: '🔼', low: '🔽', lowest: '⏬' };
const TK_PRI_IT = { highest: 'massima', high: 'alta', medium: 'media', none: 'normale', low: 'bassa', lowest: 'minima' };
const TK_PRI_N = { highest: 0, high: 1, medium: 2, none: 3, low: 4, lowest: 5 };
const TK_ISO = '(\\d{4}-\\d{2}-\\d{2})';
const TK_FIELDS = [
  ['priority', /([🔺⏫🔼🔽⏬])️?$/u],
  ['start', new RegExp('🛫\\uFE0F? *' + TK_ISO + '$', 'u')],
  ['created', new RegExp('➕\\uFE0F? *' + TK_ISO + '$', 'u')],
  ['scheduled', new RegExp('[⏳⌛]\\uFE0F? *' + TK_ISO + '$', 'u')],
  ['due', new RegExp('[📅📆🗓]\\uFE0F? *' + TK_ISO + '$', 'u')],
  ['done', new RegExp('✅\\uFE0F? *' + TK_ISO + '$', 'u')],
  ['cancelled', new RegExp('❌\\uFE0F? *' + TK_ISO + '$', 'u')],
  ['rule', /🔁️? ?([a-zA-Z0-9, !]+)$/u],
  ['onCompletion', /🏁️? *([a-zA-Z]+)$/u],
  ['dependsOn', /⛔️? *([a-zA-Z0-9-_]+( *, *[a-zA-Z0-9-_]+ *)*)$/u],
  ['tid', /🆔️? *([a-zA-Z0-9-_]+)$/u],
];
const TK_DATES = [['created', '➕'], ['start', '🛫'], ['scheduled', '⏳'], ['due', '📅'], ['cancelled', '❌'], ['done', '✅']];
const tkType = (s) => (s === 'x' ? 'DONE' : s === '/' ? 'IN_PROGRESS' : s === '-' ? 'CANCELLED' : 'TODO');   /* un segno sconosciuto vale «da fare», come in Tasks */
const tkNextStatus = (s) => ({ ' ': 'x', x: ' ', '/': 'x', '-': ' ' })[s] ?? 'x';
const tkIsDone = (t) => tkType(t.status) === 'DONE' || tkType(t.status) === 'CANCELLED';
const tkDays = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 864e5);   /* da a fino a b */

function tkParse(line) {
  const m = TK_LINE.exec(line); if (!m) return null;
  let body = m[4].trim(), blockLink = '', trailing = '';
  const bl = / \^[a-zA-Z0-9-]+$/u.exec(body); if (bl) { blockLink = bl[0]; body = body.slice(0, bl.index).trim(); }
  const t = { indent: m[1], marker: m[2], status: m[3], priority: 'none', start: null, created: null, scheduled: null, due: null, done: null, cancelled: null, rule: '', onCompletion: '', dependsOn: [], tid: '', blockLink };
  for (let k = 0, hit = true; hit && k < 20; k++) {
    hit = false;
    for (const [f, re] of TK_FIELDS) {
      const x = re.exec(body); if (!x) continue;
      t[f] = f === 'priority' ? TK_PRI[x[1]] : f === 'dependsOn' ? x[1].split(',').map((s) => s.trim()).filter(Boolean) : f === 'onCompletion' ? x[1].toLowerCase() : x[1].trim();
      body = body.slice(0, x.index).trim(); hit = true;
    }
    const tg = /(^|\s)#[^ !@#$%^&*(),.?":{}|<>]+$/u.exec(body);
    if (tg) { trailing = tg[0].trim() + (trailing ? ' ' + trailing : ''); body = body.slice(0, tg.index).trim(); hit = true; }
  }
  t.desc = trailing ? `${body} ${trailing}`.trim() : body;
  return t;
}
function tkFormat(t) {
  let s = t.desc;
  if (t.tid) s += ` 🆔 ${t.tid}`;
  if (t.dependsOn.length) s += ` ⛔ ${t.dependsOn.join(',')}`;
  if (t.priority !== 'none') s += ` ${TK_SIGN[t.priority]}`;
  if (t.rule) s += ` 🔁 ${t.rule}`;
  if (t.onCompletion) s += ` 🏁 ${t.onCompletion}`;
  for (const [f, sg] of TK_DATES) if (t[f]) s += ` ${sg} ${t[f]}`;
  return `${t.indent}${t.marker} [${t.status}] ${s}${t.blockLink}`;
}

/* ——— le ricorrenze: le regole inglesi di Tasks, lette da Fub e dette in italiano ——— */
const TK_WD = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const TK_NTH = { '1st': 1, first: 1, '2nd': 2, second: 2, '3rd': 3, third: 3, '4th': 4, fourth: 4, '5th': 5, fifth: 5, last: -1 };
function tkRule(text) {
  let s = String(text).trim().toLowerCase().replace(/\s+/g, ' '), whenDone = false, m;
  if (/ when done$/.test(s)) { whenDone = true; s = s.slice(0, -10).trim(); }
  const r = (o) => ({ n: 1, ...o, whenDone });
  const days = (x) => { const l = x.split(/\s*(?:,|\band\b)\s*/).filter(Boolean).map((d) => TK_WD.indexOf(d.replace(/s$/, ''))); return l.length && l.every((d) => d >= 0) ? [...new Set(l)].sort() : null; };
  if ((m = /^every( (\d+))? days?$/.exec(s))) return r({ unit: 'day', n: +(m[2] || 1) });
  if (s === 'every weekday') return r({ unit: 'week', days: [0, 1, 2, 3, 4] });
  if ((m = /^every( (\d+))? weeks?(?: on (.+))?$/.exec(s))) { const d = m[3] ? days(m[3]) : null; return m[3] && !d ? null : r({ unit: 'week', n: +(m[2] || 1), days: d }); }
  if ((m = /^every (.+)$/.exec(s)) && days(m[1])) return r({ unit: 'week', days: days(m[1]) });
  if ((m = /^every( (\d+))? months?(?: on the (.+))?$/.exec(s))) {
    const n = +(m[2] || 1), on = m[3]; let k;
    if (!on) return r({ unit: 'month', n });
    if (on === 'last' || on === 'last day') return r({ unit: 'month', n, last: true });
    if ((k = /^(\d{1,2})(st|nd|rd|th)$/.exec(on))) return r({ unit: 'month', n, day: +k[1] });
    if ((k = /^(\S+) (\w+?)s?$/.exec(on)) && TK_NTH[k[1]] && TK_WD.includes(k[2])) return r({ unit: 'month', n, nth: TK_NTH[k[1]], wd: TK_WD.indexOf(k[2]) });
    return null;
  }
  if ((m = /^every( (\d+))? years?$/.exec(s))) return r({ unit: 'year', n: +(m[2] || 1) });
  return null;
}
function tkRuleIt(R) {
  const art = (d) => (d === 6 ? 'la' : 'il'), list = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : l[0]);
  let s;
  if (R.unit === 'day') s = R.n === 1 ? 'ogni giorno' : `ogni ${R.n} giorni`;
  else if (R.unit === 'week') s = R.n === 1 && R.days && R.days.join() === '0,1,2,3,4' ? 'ogni giorno feriale' : (R.n === 1 ? 'ogni settimana' : `ogni ${R.n} settimane`) + (R.days ? ', ' + list(R.days.map((d) => `${art(d)} ${GIORNI[d]}`)) : '');
  else if (R.unit === 'month') {
    s = R.n === 1 ? 'ogni mese' : `ogni ${R.n} mesi`;
    if (R.last) s += ", l'ultimo giorno";
    else if (R.day) s += `, il giorno ${R.day}`;
    else if (R.nth) { const f = R.wd === 6, o = R.nth === -1 ? (f ? "l'ultima" : "l'ultimo") : (f ? ['la prima', 'la seconda', 'la terza', 'la quarta', 'la quinta'] : ['il primo', 'il secondo', 'il terzo', 'il quarto', 'il quinto'])[R.nth - 1]; s += `, ${o} ${GIORNI[R.wd]}`; }
  } else s = R.n === 1 ? 'ogni anno' : `ogni ${R.n} anni`;
  return R.whenDone ? s + ', da quando è fatto' : s;
}
const tkMonthEnd = (y, m) => new Date(y, m + 1, 0).getDate();
function tkAddMonths(iso, n) {   /* come Tasks: il giorno si accorcia alla fine del mese (31 gennaio → 28 febbraio) */
  const d = dateOf(iso), y = d.getFullYear(), m = d.getMonth() + n, ty = y + Math.floor(m / 12), tm = ((m % 12) + 12) % 12;
  return isoOf(new Date(ty, tm, Math.min(d.getDate(), tkMonthEnd(ty, tm))));
}
/* la prossima data di riferimento dopo «base» (che è anche l'inizio della regola, come dtstart in rrule) */
function tkNextDate(R, base) {
  if (R.unit === 'day') return addDays(base, R.n);
  if (R.unit === 'year') return tkAddMonths(base, 12 * R.n);
  if (R.unit === 'week') {
    if (!R.days) return addDays(base, 7 * R.n);
    const mon = addDays(base, -dow(base));
    for (let k = 1; k <= 7 * R.n + 7; k++) { const d = addDays(base, k); if (R.days.includes(dow(d)) && Math.floor(tkDays(mon, d) / 7) % R.n === 0) return d; }
  }
  if (R.unit === 'month') {
    if (!R.last && !R.day && !R.nth) return tkAddMonths(base, R.n);
    const b = dateOf(base);
    for (let k = 0; k <= 24 * R.n; k += R.n) {
      const y = b.getFullYear() + Math.floor((b.getMonth() + k) / 12), m = (b.getMonth() + k) % 12, end = tkMonthEnd(y, m);
      let day = null;
      if (R.last) day = end;
      else if (R.day) day = R.day <= end ? R.day : null;   /* un mese senza quel giorno si salta, come in rrule */
      else if (R.nth > 0) { const first = (new Date(y, m, 1).getDay() + 6) % 7, d = 1 + ((R.wd - first + 7) % 7) + 7 * (R.nth - 1); day = d <= end ? d : null; }
      else { const lastWd = (new Date(y, m, end).getDay() + 6) % 7; day = end - ((lastWd - R.wd + 7) % 7); }
      if (day) { const iso = isoOf(new Date(y, m, day)); if (iso > base) return iso; }
    }
  }
  return null;
}
function tkNextOccurrence(t, R) {
  const cfg = OBS.cfg['obsidian-tasks-plugin'], ref = t.due || t.scheduled || t.start;
  const nref = tkNextDate(R, R.whenDone || !ref ? TODAY : ref);
  const shift = (d) => (d && ref && nref ? addDays(d, tkDays(ref, nref)) : null);
  return { ...t, status: ' ', due: shift(t.due), scheduled: shift(t.scheduled), start: shift(t.start), created: cfg.setCreatedDate ? TODAY : null, done: null, cancelled: null, blockLink: '', tid: '', dependsOn: [] };
}
/* il nuovo stato con le sue date; con una ricorrenza, il compito successivo */
function tkApply(t, ns) {
  const cfg = OBS.cfg['obsidian-tasks-plugin'], was = tkType(t.status), now = tkType(ns);
  const pref = setGet('ob.donedate'), setDone = pref === 'sempre' ? true : pref === 'mai' ? false : cfg.setDoneDate !== false;
  const nd = (type, old, on) => (now === type && was !== type ? (on ? TODAY : null) : now === type ? old : null);
  const u = { ...t, status: ns, done: nd('DONE', t.done, setDone), cancelled: nd('CANCELLED', t.cancelled, cfg.setCancelledDate !== false) };
  const out = [u];
  if (now === 'DONE' && was !== 'DONE' && t.rule) {
    const R = tkRule(t.rule);
    if (R) { const nx = tkNextOccurrence(t, R); if (cfg.recurrenceOnNextLine) out.push(nx); else out.unshift(nx); }
    else obWarn(`Tasks: la regola «${t.rule}» non è chiara a Fub, il compito non si è ripetuto`, t.id);
  }
  if (now === 'DONE' && was !== 'DONE' && t.onCompletion === 'delete') out.splice(out.indexOf(u), 1);
  return out;
}
/* spuntare tocca solo ciò che cambia: il segno tra le quadre e la data di fine (o di annullamento). Tasks invece riscrive
   tutta la riga nel suo ordine e coi suoi spazi; Fub lo fa solo se il ritocco non darebbe lo stesso compito: rilegge la
   riga ritoccata e la confronta con quella di Tasks. Un compito nuovo (la ripetizione) si scrive come lo scrive Tasks. */
function tkPatchLine(orig, t, u) {
  const canon = tkFormat(u); if (tkFormat(t) === orig) return canon;
  let s = orig.replace(/^(\s*(?:[-*+]|\d+[.)]) \[)[^\]](\])/, `$1${u.status}$2`);
  for (const [f, sg] of TK_DATES) {
    if ((f !== 'done' && f !== 'cancelled') || t[f] === u[f]) continue;
    if (t[f]) s = s.replace(new RegExp(`\\s*${sg}\\s*${t[f]}`), u[f] ? ` ${sg} ${u[f]}` : '');
    else { const bl = u.blockLink && s.trimEnd().endsWith(u.blockLink.trim()) ? s.slice(s.lastIndexOf(u.blockLink.trim()) - 1) : ''; s = s.slice(0, s.length - bl.length).trimEnd() + ` ${sg} ${u[f]}` + bl; }
  }
  const back = tkParse(s); return back && tkFormat(back) === canon ? s : canon;
}
function tkToggle(id, line, to) {
  const L = obLines(N[id].md), t = tkParse(L[line] || ''); if (!t) return null;
  t.id = id;
  const ns = to ?? tkNextStatus(t.status), out = tkApply(t, ns);   /* la riga di prima è quella col nuovo segno: la ripetizione nasce «da fare» */
  obSetLines(id, line, 1, out.map((u) => (u.status === ns ? tkPatchLine(L[line], t, u) : tkFormat(u))));
  obChanged(id);
  const nx = out.length > 1 ? out.find((x) => x.status === ' ') : null;
  if (nx) toast(`Si ripete: il prossimo ${nx.due || nx.scheduled || nx.start ? `è ${dueLabel(nx.due || nx.scheduled || nx.start)}` : 'è già nella nota'}`);
  return out;
}

/* ——— l'urgenza e l'ordine di serie di Tasks ——— */
function tkUrgency(t) {
  let u = 0;
  if (t.due) { const late = tkDays(t.due, TODAY); u += 12 * (late >= 7 ? 1 : late >= -14 ? ((late + 14) * 0.8) / 21 + 0.2 : 0.2); }
  if (t.scheduled && t.scheduled <= TODAY) u += 5;
  if (t.start && t.start > TODAY) u -= 3;
  return u + { highest: 9, high: 6, medium: 3.9, none: 1.95, low: 0, lowest: -1.8 }[t.priority];
}
const tkPath = (t) => [...(N[t.id].path || []), N[t.id].file || N[t.id].t + '.md'].join('/');
const tkDateCmp = (a, b) => (a === b ? 0 : !a ? 1 : !b ? -1 : a < b ? -1 : 1);   /* senza data in fondo */
const tkPlain = (s) => String(s).replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/!?\[\[([^\]]+)\]\]/g, '$1').replace(/\*\*|__|==|~~|`/g, '').replace(/(^|\s)#[\p{L}\p{N}_/-]+/gu, '').trim();
const TK_SORT = {
  status: (a, b) => (tkIsDone(a) === tkIsDone(b) ? 0 : tkIsDone(a) ? 1 : -1),
  urgency: (a, b) => tkUrgency(b) - tkUrgency(a),
  due: (a, b) => tkDateCmp(a.due, b.due), scheduled: (a, b) => tkDateCmp(a.scheduled, b.scheduled), start: (a, b) => tkDateCmp(a.start, b.start),
  done: (a, b) => tkDateCmp(a.done, b.done), created: (a, b) => tkDateCmp(a.created, b.created), cancelled: (a, b) => tkDateCmp(a.cancelled, b.cancelled),
  happens: (a, b) => tkDateCmp(tkHappens(a), tkHappens(b)),
  priority: (a, b) => TK_PRI_N[a.priority] - TK_PRI_N[b.priority],
  description: (a, b) => tkPlain(a.desc).localeCompare(tkPlain(b.desc), 'it'),
  path: (a, b) => tkPath(a).localeCompare(tkPath(b), 'it') || a.line - b.line,
  filename: (a, b) => obName(a.id).localeCompare(obName(b.id), 'it'),
  heading: (a, b) => (a.head || '').localeCompare(b.head || '', 'it'),
};
TK_SORT.starts = TK_SORT.start;
const TK_DEFAULT_SORT = ['status', 'urgency', 'due', 'priority', 'path'];
const tkHappens = (t) => [t.start, t.scheduled, t.due].filter(Boolean).sort()[0] || null;

/* ——— le interrogazioni ——— */
function tkWhen(s) {   /* una data o un intervallo, come i filtri di Tasks li capiscono */
  s = s.trim().toLowerCase().replace(/^"|"$/g, ''); let m;
  const unit = (u, n, from) => (u.startsWith('day') ? addDays(from, n) : u.startsWith('week') ? addDays(from, 7 * n) : u.startsWith('month') ? tkAddMonths(from, n) : tkAddMonths(from, 12 * n));
  if ((m = /^(\d{4}-\d{2}-\d{2}) (\d{4}-\d{2}-\d{2})$/.exec(s))) return [m[1], m[2]];
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return [s, s];
  if (s === 'today') return [TODAY, TODAY];
  if (s === 'tomorrow') return [addDays(TODAY, 1), addDays(TODAY, 1)];
  if (s === 'yesterday') return [addDays(TODAY, -1), addDays(TODAY, -1)];
  if ((m = /^in (\d+|a|an|one) (day|week|month|year)s?$/.exec(s))) { const d = unit(m[2], /\d/.test(m[1]) ? +m[1] : 1, TODAY); return [d, d]; }
  if ((m = /^(\d+|a|an|one) (day|week|month|year)s? ago$/.exec(s))) { const d = unit(m[2], -(/\d/.test(m[1]) ? +m[1] : 1), TODAY); return [d, d]; }
  if ((m = /^(last|this|next) (week|month|quarter|year)$/.exec(s))) {
    const k = { last: -1, this: 0, next: 1 }[m[1]], d = dateOf(TODAY);
    if (m[2] === 'week') { const a = addDays(TODAY, -dow(TODAY) + 7 * k); return [a, addDays(a, 6)]; }
    const len = { month: 1, quarter: 3, year: 12 }[m[2]], m0 = m[2] === 'year' ? 0 : m[2] === 'quarter' ? Math.floor(d.getMonth() / 3) * 3 : d.getMonth();
    const a = isoOf(new Date(d.getFullYear(), m0 + k * len, 1)), b = isoOf(new Date(d.getFullYear(), m0 + (k + 1) * len, 0)); return [a, b];
  }
  if ((m = /^(last |next |this )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.exec(s))) {
    const w = TK_WD.indexOf(m[2]), t = dow(TODAY); let off = (w - t + 7) % 7;
    if (m[1] === 'next ') off = off || 7; if (m[1] === 'last ') off = off - 7 || -7;
    const d = addDays(TODAY, off); return [d, d];
  }
  return null;
}
const TK_FIELD_IT = { due: 'la scadenza', scheduled: 'la data programmata', start: "l'inizio", done: 'la data in cui è fatto', created: 'la data di creazione', cancelled: "la data dell'annullamento", happens: 'una delle sue date' };
const TK_FIELD_KEY = { due: 'due', scheduled: 'scheduled', starts: 'start', start: 'start', done: 'done', created: 'created', cancelled: 'cancelled', happens: 'happens' };
const tkDateIt = (iso) => { const d = dateOf(iso); return `${GIORNI[dow(iso)]} ${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`; };
function tkFilter(line) {
  const l = line.toLowerCase().replace(/\s+/g, ' ').trim(); let m;
  const F = (it, test) => ({ it, test, text: line.trim() });
  if (/^(not )?\(|^"/.test(l) || /\) (and|or|xor)( not)? [("]/.test(l)) return tkBool(line.trim());
  if (l === 'done') return F('è fatto o annullato', tkIsDone);
  if (l === 'not done') return F('non è ancora fatto', (t) => !tkIsDone(t));
  if (l === 'is recurring') return F('si ripete', (t) => !!t.rule);
  if (l === 'is not recurring') return F('non si ripete', (t) => !t.rule);
  if ((m = /^(has|no) (due|scheduled|starts?|done|created|cancelled|happens) dates?$/.exec(l))) {
    const k = TK_FIELD_KEY[m[2]], get = (t) => (k === 'happens' ? tkHappens(t) : t[k]);
    return F(`${m[1] === 'has' ? 'ha' : 'non ha'} ${TK_FIELD_IT[k]}`, (t) => (m[1] === 'has') === !!get(t));
  }
  if ((m = /^(due|scheduled|starts?|done|created|cancelled|happens)(?: (on or before|on or after|before|after|on|in))? (.+)$/.exec(l))) {
    const k = TK_FIELD_KEY[m[1]], op = m[2] || 'on', r = tkWhen(m[3]);
    if (!r) return { error: `Tasks: Fub non capisce la data «${m[3]}» in «${line.trim()}»` };
    const [a, b] = r, ok = (d) => (op === 'before' ? d < a : op === 'after' ? d > b : op === 'on or before' ? d <= b : op === 'on or after' ? d >= a : d >= a && d <= b);
    const when = a === b ? tkDateIt(a) : `${tkDateIt(a)} – ${tkDateIt(b)}`;
    const it = `${TK_FIELD_IT[k]} è ${{ before: 'prima di', after: 'dopo', 'on or before': 'entro', 'on or after': 'da', on: a === b ? 'il' : 'tra', in: a === b ? 'il' : 'tra' }[op]} ${when}`;
    if (k === 'happens') return F(it, (t) => [t.start, t.scheduled, t.due].some((d) => d && ok(d)));
    if (k === 'start') return F(it + ' (o non ha inizio)', (t) => !t.start || ok(t.start));   /* Tasks: senza inizio, un compito può cominciare quando vuoi */
    return F(it, (t) => !!t[k] && ok(t[k]));
  }
  if ((m = /^priority is (?:(above|below|not) )?(highest|high|medium|none|low|lowest)$/.exec(l))) {
    const p = TK_PRI_N[m[2]], op = m[1];
    return F(`la priorità è ${op === 'above' ? 'sopra' : op === 'below' ? 'sotto' : op === 'not' ? 'diversa da' : ''} ${TK_PRI_IT[m[2]]}`.replace('è  ', 'è '), (t) => { const q = TK_PRI_N[t.priority]; return op === 'above' ? q < p : op === 'below' ? q > p : op === 'not' ? q !== p : q === p; });
  }
  if ((m = /^(description|path|heading|tags?|filename|folder|root) (includes|does not include|regex matches|regex does not match) (.+)$/.exec(l))) {
    const raw = line.trim().slice(line.trim().toLowerCase().indexOf(m[2]) + m[2].length).trim(), neg = m[2].includes('not');
    let re = null; if (m[2].startsWith('regex')) { const r = /^\/(.*)\/([a-z]*)$/.exec(raw); try { re = new RegExp(r ? r[1] : raw, r ? r[2] : ''); } catch { return { error: `Tasks: l'espressione «${raw}» non è valida` }; } }
    const hay = (t) => { const f = m[1]; return f === 'description' ? [tkPlain(t.desc)] : f === 'path' ? [tkPath(t)] : f === 'heading' ? [t.head || ''] : f === 'filename' ? [obName(t.id) + '.md'] : f === 'folder' ? [(N[t.id].path || []).join('/') + '/'] : f === 'root' ? [((N[t.id].path || [])[0] || '') + '/'] : [...String(t.desc).matchAll(/(?:^|\s)(#[\p{L}\p{N}_/-]+)/gu)].map((x) => x[1]); };
    const hit = (t) => hay(t).some((h) => (re ? re.test(h) : h.toLowerCase().includes(raw.toLowerCase())));
    const name = { description: 'la descrizione', path: 'il percorso', heading: 'la sezione', tag: 'un tag', tags: 'un tag', filename: 'il nome del file', folder: 'la cartella', root: 'la cartella principale' }[m[1]];
    return F(`${name} ${neg ? 'non ' : ''}${re ? 'corrisponde a' : 'contiene'} «${raw}»`, (t) => hit(t) !== neg);
  }
  if ((m = /^status\.type is (not )?(todo|done|in_progress|cancelled|non_task)$/.exec(l))) {
    const ty = m[2].toUpperCase(), it = { TODO: 'da fare', DONE: 'fatto', IN_PROGRESS: 'in corso', CANCELLED: 'annullato', NON_TASK: 'non è un compito' }[ty];
    return F(`lo stato ${m[1] ? 'non ' : ''}è «${it}»`, (t) => (tkType(t.status) === ty) !== !!m[1]);
  }
  return { error: `Tasks: Fub non conosce ancora la riga «${line.trim()}»` };
}
/* (a) AND (b), (a) OR (b), NOT (a): AND lega più di OR */
function tkBool(src) {
  const toks = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ') { i++; continue; }
    if (c === '(' || c === '"') {
      const close = c === '(' ? ')' : '"'; let d = 0, j = i;
      for (; j < src.length; j++) { if (c === '(' && src[j] === '(') d++; else if (src[j] === close && (c === '"' ? j > i : --d === 0)) break; }
      toks.push({ f: src.slice(i + 1, j) }); i = j + 1; continue;
    }
    const w = /^(AND|OR|XOR|NOT)\b/i.exec(src.slice(i)); if (!w) return { error: `Tasks: Fub non capisce «${src}»` };
    toks.push({ op: w[1].toUpperCase() }); i += w[1].length;
  }
  let k = 0;
  const atom = () => { const t = toks[k++]; if (!t) return null; if (t.op === 'NOT') { const a = atom(); return a && a.error ? a : a && { it: 'nessuna di queste', kids: [a], test: (x) => !a.test(x) }; } if (t.f === undefined) return null; return tkFilter(t.f); };
  const chain = (sub, ops) => { let a = sub(); while (a && !a.error && toks[k] && ops.includes(toks[k].op)) { const op = toks[k++].op, b = sub(); if (!b || b.error) return b || { error: `Tasks: «${src}» finisce a metà` }; const x = a, y = b; a = op === 'AND' ? { it: 'tutte queste', kids: [x, y], test: (t) => x.test(t) && y.test(t) } : op === 'OR' ? { it: 'almeno una di queste', kids: [x, y], test: (t) => x.test(t) || y.test(t) } : { it: 'una sola di queste', kids: [x, y], test: (t) => x.test(t) !== y.test(t) }; } return a; };
  const res = chain(() => chain(atom, ['AND']), ['OR', 'XOR']);
  if (!res || res.error) return res || { error: `Tasks: Fub non capisce «${src}»` };
  return { ...res, text: src };
}
function tkQuery(lines) {
  const q = { filters: [], sort: [], group: [], limit: null, limitGroups: null, hide: new Set(), short: false, explain: false, errors: [] };
  for (const raw of lines) {
    const line = raw.trim().replace(/\s+/g, ' '), l = line.toLowerCase(); let m;
    if (!line || line.startsWith('#')) continue;
    if (l === 'explain') q.explain = true;
    else if (l === 'short mode' || l === 'short') q.short = true;
    else if (l === 'full mode' || l === 'full') q.short = false;
    else if ((m = /^(hide|show) (.+)$/.exec(l))) q.hide[m[1] === 'hide' ? 'add' : 'delete'](m[2]);
    else if ((m = /^limit groups (?:to )?(\d+)(?: tasks?)?$/.exec(l))) q.limitGroups = +m[1];
    else if ((m = /^limit (?:to )?(\d+)(?: tasks?)?$/.exec(l))) q.limit = +m[1];
    else if ((m = /^sort by (\w+)( reverse)?$/.exec(l))) { if (TK_SORT[m[1]]) q.sort.push([m[1], !!m[2]]); else q.errors.push(`Tasks: Fub non sa ordinare per «${m[1]}»`); }
    else if ((m = /^group by (\w+(?:\.\w+)?)( reverse)?$/.exec(l))) { if (TK_GROUP[m[1]]) q.group.push([m[1], !!m[2]]); else q.errors.push(`Tasks: Fub non sa raggruppare per «${m[1]}»`); }
    else { const f = tkFilter(line); if (f.error) q.errors.push(f.error); else q.filters.push(f); }
  }
  return q;
}
const tkGroupDate = (k, none) => (t) => { const d = k === 'happens' ? tkHappens(t) : t[k]; return [[d || '￿', d ? cap(tkDateIt(d)) : none]]; };
const TK_GROUP = {
  due: tkGroupDate('due', 'Senza scadenza'), scheduled: tkGroupDate('scheduled', 'Senza data programmata'), start: tkGroupDate('start', 'Senza inizio'),
  done: tkGroupDate('done', 'Senza data di completamento'), created: tkGroupDate('created', 'Senza data di creazione'), happens: tkGroupDate('happens', 'Senza date'), cancelled: tkGroupDate('cancelled', 'Senza data di annullamento'),
  priority: (t) => [[String(TK_PRI_N[t.priority]), `Priorità ${TK_PRI_IT[t.priority]}`]],
  status: (t) => [[tkIsDone(t) ? '1' : '0', tkIsDone(t) ? 'Fatti' : 'Da fare']],
  'status.type': (t) => { const ty = tkType(t.status); return [[String(['IN_PROGRESS', 'TODO', 'DONE', 'CANCELLED'].indexOf(ty)), { TODO: 'Da fare', DONE: 'Fatti', IN_PROGRESS: 'In corso', CANCELLED: 'Annullati' }[ty]]]; },
  path: (t) => [[tkPath(t), tkPath(t).replace(/\.md$/, '')]], filename: (t) => [[obName(t.id), obName(t.id)]],
  folder: (t) => { const f = (N[t.id].path || []).join('/') + '/'; return [[f, f]]; }, root: (t) => { const f = ((N[t.id].path || [])[0] || '') + '/'; return [[f, f]]; },
  heading: (t) => [[t.head || '￿', t.head || '(Senza sezione)']],
  recurring: (t) => [[t.rule ? '0' : '1', t.rule ? 'Si ripetono' : 'Non si ripetono']],
  tags: (t) => { const l = [...String(t.desc).matchAll(/(?:^|\s)(#[\p{L}\p{N}_/-]+)/gu)].map((x) => x[1]); return l.length ? l.map((g) => [g, g]) : [['￿', '(Senza tag)']]; },
};
TK_GROUP.starts = TK_GROUP.start;
/* tutti i compiti del vault (i modelli no: il loro codice non è ancora un compito) */
const obNoteIds = () => Object.keys(N).filter((id) => N[id].ob && !N[id].base && !N[id].js && !N[id].canvas && typeof N[id].md === 'string');   /* un .base, un .js o una Lavagna non è una nota */
function tkAll() { const l = []; for (const id of obNoteIds()) if (!obIsTpl(id)) for (const t of obIndex(id).tasks) l.push(t); return l; }
function tkRun(q) {
  let l = tkAll().filter((t) => q.filters.every((f) => f.test(t)));
  const order = [...q.sort, ...TK_DEFAULT_SORT.map((k) => [k, false])];
  l.sort((a, b) => { for (const [k, rev] of order) { const c = TK_SORT[k](a, b); if (c) return rev ? -c : c; } return 0; });
  if (q.limit != null) l = l.slice(0, q.limit);
  if (!q.group.length) return { total: l.length, groups: [{ path: [], items: l }] };
  const map = new Map();
  for (const t of l) {
    let keys = [[[], []]];
    for (const [g] of q.group) keys = keys.flatMap(([ks, ns]) => TK_GROUP[g](t).map(([k, n]) => [[...ks, k], [...ns, n]]));
    for (const [ks, ns] of keys) { const id = ks.join('\u0001'); if (!map.has(id)) map.set(id, { keys: ks, path: ns, items: [] }); map.get(id).items.push(t); }
  }
  const groups = [...map.values()].sort((a, b) => { for (let i = 0; i < a.keys.length; i++) { const c = a.keys[i].localeCompare(b.keys[i], 'it', { numeric: true }); if (c) return q.group[i][1] ? -c : c; } return 0; });
  if (q.limitGroups != null) for (const g of groups) g.items = g.items.slice(0, q.limitGroups);
  return { total: l.length, groups };
}

/* ——— come si vedono ——— */
function tkChips(t, hide, short) {
  const h = (k) => hide.has(k), out = [];
  const chip = (ico, text, cls = '', tip = '') => `<span class="ob-chip${cls}"${tip || short ? ` data-tip="${esc(tip || text)}"` : ''}>${ico}${short ? '' : `<span>${text}</span>`}</span>`;
  if (t.priority !== 'none' && !h('priority')) out.push(chip(ic('flag', 12), TK_PRI_IT[t.priority], ` ob-pri ob-p-${t.priority}`, `Priorità ${TK_PRI_IT[t.priority]}`));
  if (t.rule && !h('recurrence rule')) { const R = tkRule(t.rule); out.push(chip(use('sync'), R ? tkRuleIt(R) : esc(t.rule), R ? '' : ' ob-chip-warn', R ? `Si ripete (in Obsidian: «${t.rule}»)` : 'Fub non capisce questa regola: resta così com\'è nel file')); }
  if (t.start && !h('start date')) out.push(chip(use('arr-r'), 'da ' + dueLabel(t.start), '', `Inizia ${tkDateIt(t.start)}`));
  if (t.scheduled && !h('scheduled date')) out.push(chip(use('clock'), dueLabel(t.scheduled), t.scheduled <= TODAY && !tkIsDone(t) ? ' ob-chip-now' : '', `Programmato per ${tkDateIt(t.scheduled)}`));
  if (t.due && !h('due date')) { const n = tkDays(TODAY, t.due), late = n < 0 && !tkIsDone(t); out.push(`<span class="due${late ? ' ob-late' : n <= 2 && !tkIsDone(t) ? ' soon' : ''}" data-tip="Scade ${tkDateIt(t.due)}">${use('cal')}${short ? '' : dueLabel(t.due)}</span>`); }
  if (t.done && !h('done date')) out.push(chip(ic('check', 12), 'fatto ' + dueLabel(t.done), ' ob-chip-done', `Fatto ${tkDateIt(t.done)}`));
  if (t.cancelled && !h('cancelled date')) out.push(chip(use('x'), 'annullato ' + dueLabel(t.cancelled), ' ob-chip-done', `Annullato ${tkDateIt(t.cancelled)}`));
  return out.length ? `<span class="ob-chips">${out.join('')}</span>` : '';
}
const tkCls = (t) => { const ty = tkType(t.status); return `${ty === 'DONE' || ty === 'CANCELLED' ? ' done' : ''}${ty === 'CANCELLED' ? ' ob-canc' : ''}${ty === 'IN_PROGRESS' ? ' ob-prog' : ''}`; };
const tkChk = (t, key) => { const on = tkIsDone(t); return `<button type="button" class="chk" data-ob-tk="${key}" aria-pressed="${on}" aria-label="${on ? 'Segna da fare' : 'Segna come fatto'}: ${esc(tkPlain(t.desc))}"${t.status !== ' ' && t.status !== 'x' ? ` data-s="${esc(t.status)}"` : ''}>${use('check', 'i')}</button>`; };
/* un compito dentro la nota */
function tkBlock(id, at, ln) {
  const t = tkParse(ln), lvl = Math.floor(t.indent.replace(/>/g, '').replace(/\t/g, '    ').length / 2);
  return `<div class="blk ob-task${tkCls(t)}" data-t="task" data-ob-line="${at}"${lvl ? ` style="margin-left:${lvl * 22}px"` : ''}>${tkChk(t, `${id}:${at}`)}<div class="bc" style="flex:1;min-width:0">${obInline(t.desc, id)}${tkChips(t, new Set())}</div></div>`;
}
/* il risultato di un'interrogazione */
const TK_SORT_IT = { status: 'stato', urgency: 'urgenza', due: 'scadenza', scheduled: 'data programmata', start: 'inizio', starts: 'inizio', done: 'data di completamento', created: 'data di creazione', cancelled: "data dell'annullamento", happens: 'data', priority: 'priorità', description: 'descrizione', path: 'percorso', filename: 'nome del file', heading: 'sezione' };
function tkExplain(f) { return `<li>${f.text ? `<code>${esc(f.text)}</code> ` : ''}${f.kids ? esc(cap(f.it)) + ':' : '→ ' + esc(f.it)}${f.kids ? `<ul>${f.kids.map(tkExplain).join('')}</ul>` : ''}</li>`; }
/* il risultato di un'interrogazione ha l'aspetto della vista Compiti di Fub: titoletti piccoli e righe su due piani
   (la casella, il testo; sotto, scadenza · nota › sezione). La semantica resta quella di Tasks: i gruppi nascono solo
   da «group by», l'ordine da «sort by» e poi dall'urgenza. */
function tkMeta(t, hide, short) {
  const h = (k) => hide.has(k), out = [];
  const seg = (ico, text, cls, tip) => `<span class="ob-tm${cls}" data-tip="${esc(tip)}">${ico}${short ? '' : `<span>${text}</span>`}</span>`;
  if (t.due && !h('due date')) { const n = tkDays(TODAY, t.due), late = n < 0 && !tkIsDone(t); out.push(seg(use('cal'), dueLabel(t.due), late ? ' late' : n <= 2 && !tkIsDone(t) ? ' soon' : '', `Scade ${tkDateIt(t.due)}`)); }
  if (t.scheduled && !h('scheduled date')) out.push(seg(use('clock'), dueLabel(t.scheduled), t.scheduled <= TODAY && !tkIsDone(t) ? ' now' : '', `Programmato per ${tkDateIt(t.scheduled)}`));
  if (t.start && !h('start date')) out.push(seg(use('arr-r'), 'da ' + dueLabel(t.start), '', `Inizia ${tkDateIt(t.start)}`));
  if (t.rule && !h('recurrence rule')) { const R = tkRule(t.rule); out.push(seg(use('sync'), R ? tkRuleIt(R) : esc(t.rule), R ? '' : ' warn', R ? `Si ripete (in Obsidian: «${t.rule}»)` : "Fub non capisce questa regola: resta così com'è nel file")); }
  if (t.priority !== 'none' && !h('priority')) out.push(seg(ic('flag', 12), TK_PRI_IT[t.priority], ` pri ob-p-${t.priority}`, `Priorità ${TK_PRI_IT[t.priority]}`));
  if (t.done && !h('done date')) out.push(seg(ic('check', 12), 'fatto ' + dueLabel(t.done), '', `Fatto ${tkDateIt(t.done)}`));
  if (t.cancelled && !h('cancelled date')) out.push(seg(use('x'), 'annullato ' + dueLabel(t.cancelled), '', `Annullato ${tkDateIt(t.cancelled)}`));
  return out;
}
function tkRowHtml(t, o = {}) {
  const on = tkIsDone(t), ty = tkType(t.status), key = `${t.id}:${t.line}`, hide = o.hide || new Set(), meta = tkMeta(t, hide, o.short);
  if (o.back !== false && !hide.has('backlink')) meta.push(`<a class="lnk ob-back" data-go="${t.id}" data-ob-line-go="${t.line}">${esc(N[t.id].t)}${t.head && t.head !== N[t.id].t ? ` › ${esc(t.head)}` : ''}</a>`);
  const cls = `${ty === 'DONE' || ty === 'CANCELLED' ? ' is-done' : ''}${ty === 'CANCELLED' ? ' is-canc' : ''}`;
  return `<li class="ob-tl-row${cls}" data-ob-row><button type="button" class="ob-tl-chk" data-ob-tk="${key}" aria-pressed="${on}" aria-label="${on ? 'Segna da fare' : 'Segna come fatto'}: ${esc(tkPlain(t.desc))}"><i class="row-box"${on ? ' data-on' : ''}${ty === 'IN_PROGRESS' ? ' data-prog' : ''}>${ty === 'CANCELLED' ? ic('close', 12) : ic('check', 12)}</i></button><span class="row-two"><b>${obInline(t.desc, t.id)}</b>${meta.length ? `<small>${meta.join('<span class="ob-dot" aria-hidden="true">·</span>')}</small>` : ''}</span>${o.edit !== false && !hide.has('edit button') ? `<button type="button" class="ob-tq-ed" data-ob-tkedit="${key}" aria-label="Modifica il compito" data-tip="Modifica">${ic('pencil', 13)}</button>` : ''}</li>`;
}
/* i gruppi: [{ path: ['Scade oggi', …], html?, items }]; un titoletto nasce solo dove il percorso cambia */
function tkListHtml(groups, o = {}) {
  let prev = [];
  return `<div class="ob-tl">${groups.map((g) => {
    const path = g.path || []; let head = '';
    path.forEach((n, i) => { const last = i === path.length - 1; if (prev[i] !== n || head) head += `<div class="sub ob-tl-sub ob-tl-s${Math.min(i + 1, 3)}" role="heading" aria-level="${4 + i}">${last && g.html ? g.html : esc(n)}${last ? ` <span>${g.items.length}</span>` : ''}</div>`; });
    prev = path;
    return head + `<ul class="ob-tl-l">${g.items.map((t) => tkRowHtml(t, o)).join('')}</ul>`;
  }).join('')}</div>`;
}
function tkQueryBlock(id, at, body) {
  const q = tkQuery(body);
  if (q.errors.length) return obErrBlock(at, 'Tasks', q.errors, body);
  const r = tkRun(q), hide = q.hide;
  const ex = q.explain ? `<div class="ob-explain"><b>${ic('help', 13)}Che cosa cerca</b><ul>${q.filters.length ? q.filters.map((f) => tkExplain(f)).join('') : '<li>tutti i compiti</li>'}</ul>${q.sort.length ? `<div>In ordine di ${q.sort.map(([k, rv]) => `${TK_SORT_IT[k]}${rv ? ' (al contrario)' : ''}`).join(', ')}, poi l'ordine di Tasks (urgenza, scadenza, priorità, percorso).</div>` : '<div>In ordine di urgenza, come Tasks.</div>'}</div>` : '';
  return `<div class="blk ob-tq" data-t="query" data-ob-line="${at}"><div class="ob-tq-h"><span class="ob-blabel" data-tip="Un'interrogazione di Tasks: il testo resta nel file, qui si vede come i Compiti di Fub">Tasks</span>${hide.has('task count') ? '' : `<span class="ob-q-n">${r.total === 1 ? '1 compito' : `${r.total} compiti`}</span>`}</div>${ex}${r.total ? tkListHtml(r.groups, { hide, short: q.short }) : '<div class="ob-q-none">Nessun compito</div>'}</div>`;
}
function obErrBlock(at, who, errs, body) {
  return `<div class="blk ob-err" data-t="query" data-ob-line="${at}"><div class="ob-err-h">${ic('warn', 15)}<b>${who}: Fub non capisce questa interrogazione</b></div>${errs.map((e) => `<div>${esc(e)}</div>`).join('')}<pre>${esc(body.join('\n'))}</pre><div class="ob-err-f">Il testo resta nel file così com'è: Obsidian lo leggerà come prima.</div></div>`;
}

/* ——— una finestrella di Fub (per modificare un compito, per le domande dei modelli) ——— */
let OB_DLG = null;
function obDlgOpen(html, o = {}) {
  obDlgClose();
  const back = document.createElement('div'); back.className = 'ob-dlg-back';
  back.innerHTML = `<div class="ob-dlg${o.cls ? ' ' + o.cls : ''}" role="dialog" aria-modal="true" aria-label="${esc(o.label || '')}">${html}</div>`;
  $('#app').appendChild(back);
  OB_DLG = { ...o, el: back, box: back.firstElementChild, prev: document.activeElement };
  back.addEventListener('mousedown', (e) => { if (e.target === back) obDlgClose(true); });
  const f = back.querySelector('[data-ob-focus]') || back.querySelector('input, button'); if (f) f.focus();
  return OB_DLG;
}
function obDlgClose(cancel) {
  if (!OB_DLG) return; const d = OB_DLG; OB_DLG = null; d.el.remove();
  if (cancel && d.onCancel) d.onCancel();
  if (d.prev && d.prev.isConnected) d.prev.focus();
}
window.addEventListener('keydown', (e) => {
  if (!OB_DLG) return;
  e.stopPropagation();   /* le scorciatoie dell'app aspettano: si scrive nella finestrella */
  if (e.key === 'Escape') { e.preventDefault(); obDlgClose(true); return; }
  if (e.key === 'Tab') { const l = [...OB_DLG.box.querySelectorAll('input, textarea, button:not([disabled]):not([hidden]), [tabindex="0"]')]; const i = l.indexOf(document.activeElement); if (l.length) { e.preventDefault(); l[(i + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus(); } return; }
  if (OB_DLG.onKey) OB_DLG.onKey(e);
}, true);

/* ——— modificare un compito: come la finestra di Tasks, coi controlli di Fub ——— */
function tkEdit(id, line) {
  const t = tkParse(obLines(N[id].md)[line] || ''); if (!t) return;
  const seg = (name, cur, opts) => `<div class="ob-seg" role="radiogroup" data-ob-seg="${name}">${opts.map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === cur}" data-v="${esc(v)}">${l}</button>`).join('')}</div>`;
  const date = (k, l) => `<label class="ob-fl"><span>${l}</span><input type="date" data-ob-f="${k}" value="${t[k] || ''}"></label>`;
  const R = t.rule ? tkRule(t.rule) : null;
  const d = obDlgOpen(`<div class="ob-dlg-h">${ic('task', 16)}<b>Modifica il compito</b><span class="ob-dlg-sub">${esc(N[id].t)}</span></div>
    <label class="ob-fl ob-fl-w"><span>Descrizione</span><input type="text" data-ob-f="desc" value="${esc(t.desc)}" data-ob-focus></label>
    <div class="ob-fl ob-fl-w"><span>Priorità</span>${seg('priority', t.priority, ['highest', 'high', 'medium', 'none', 'low', 'lowest'].map((p) => [p, cap(TK_PRI_IT[p])]))}</div>
    <div class="ob-row">${date('due', 'Scadenza')}${date('scheduled', 'Programmato')}${date('start', 'Inizio')}</div>
    <label class="ob-fl ob-fl-w"><span>Si ripete <small>(la regola di Tasks, in inglese)</small></span><input type="text" data-ob-f="rule" value="${esc(t.rule)}" placeholder="every week on Monday" spellcheck="false"><small class="ob-rule-it" aria-live="polite">${R ? cap(tkRuleIt(R)) : t.rule ? 'Fub non capisce questa regola' : 'Non si ripete'}</small></label>
    <div class="ob-fl ob-fl-w"><span>Stato</span>${seg('status', t.status, [[' ', 'Da fare'], ['/', 'In corso'], ['x', 'Fatto'], ['-', 'Annullato']])}</div>
    <div class="ob-dlg-f"><span class="ob-dlg-note">${use('file')}Fub riscrive la riga come Tasks</span><button type="button" data-ob-dlg="no">Annulla</button><button type="button" class="ob-pri-btn" data-ob-dlg="ok">Salva</button></div>`, { label: 'Modifica il compito', cls: 'ob-tked' });
  const box = d.box;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ob-seg] [role="radio"]'); if (b) { for (const x of b.parentElement.children) x.setAttribute('aria-checked', x === b); return; }
    const a = e.target.closest('[data-ob-dlg]'); if (a) { if (a.dataset.obDlg === 'ok') save(); else obDlgClose(true); }
  });
  box.querySelector('[data-ob-f="rule"]').addEventListener('input', (e) => { const v = e.target.value.trim(), r = v && tkRule(v); box.querySelector('.ob-rule-it').textContent = !v ? 'Non si ripete' : r ? cap(tkRuleIt(r)) : 'Fub non capisce ancora questa regola'; });
  d.onKey = (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); save(); } };
  function save() {
    const v = (k) => box.querySelector(`[data-ob-f="${k}"]`).value.trim(), sv = (k) => box.querySelector(`[data-ob-seg="${k}"] [aria-checked="true"]`).dataset.v;
    const u = { ...t, id, desc: v('desc') || t.desc, priority: sv('priority'), due: v('due') || null, scheduled: v('scheduled') || null, start: v('start') || null, rule: v('rule') };
    const out = sv('status') !== t.status ? tkApply(u, sv('status')) : [u];
    obDlgClose(); obSetLines(id, line, 1, out.map(tkFormat)); obChanged(id);
  }
}

/* ——— l'agenda di Fub vede i compiti con scadenza ——— */
function obSyncTodo() {
  const keep = [], was = new Set();
  TODO.forEach((x, i) => { if (!x.ob) { keep.push(x); if (doneTodo.has(i)) was.add(x); } });
  const add = [];
  for (const id of obNoteIds()) { if (obIsTpl(id)) continue; for (const t of obIndex(id).tasks) { const ty = tkType(t.status); if (t.due && ty !== 'CANCELLED') add.push({ t: tkPlain(t.desc), due: t.due, from: id, ob: { id, line: t.line }, obDone: ty === 'DONE' }); } }
  TODO.length = 0; doneTodo.clear();
  for (const x of [...keep, ...add]) { const k = TODO.push(x) - 1; if (was.has(x) || x.obDone) doneTodo.add(k); }
  if (OBS.booted) { renderSide(true); renderStack(true); deskRefresh(); }
}
function obTodoClick(i) { const x = TODO[i]; if (x && x.ob) tkToggle(x.ob.id, x.ob.line); }
