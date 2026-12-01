/* ——— v24: Dataview ———
   Le interrogazioni DQL di dataview 0.5.68 (licenza MIT, logica adattata: THIRD_PARTY_NOTICES): TABLE, LIST, TASK,
   FROM, WHERE, SORT, GROUP BY, FLATTEN, LIMIT, eseguiti nell'ordine in cui sono scritti, e `= espressione` in riga.
   I risultati si disegnano con la superficie delle Basi di Fub (obs-base.js): TABLE è la Tabella, LIST l'Elenco,
   CALENDAR il Calendario, TASK la vista Compiti; ordinare e cercare dalla barra valgono solo per la vista, e una cella
   si cambia solo se è una proprietà semplice del frontmatter.
   DataviewJS è codice: dalla v25 gira nella scatola degli script (obs-script*.js), se il vault lo permette. */
const dvKey = (k) => String(k).trim().replace(/[^\p{L}\p{N}\s_-]+/gu, '').toLowerCase().replace(/\s+/g, '-');
const DV_CFG = () => OBS.cfg.dataview;
const dvLinkId = (id, sub) => ({ $l: id, raw: obName(id) + (sub ? '#' + sub : ''), label: sub || '' });
function dvLinkRaw(raw) { const [tg, al] = raw.split('|'); return { $l: obResolve(tg), raw: tg.trim(), label: al ? al.trim() : '' }; }
function dvVal(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return v.map(dvVal);
  if (typeof v !== 'string') return v;
  const s = v.trim(); let m;
  if (/^\d{4}-\d{2}-\d{2}([T ][\d:.]+Z?)?$/.test(s)) return { $d: s.slice(0, 10) };
  if ((m = /^\[\[([^\]]+)\]\]$/.exec(s))) return dvLinkRaw(m[1]);
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === 'true' || s === 'false') return s === 'true';
  if ((m = /^(\d+(?:\.\d+)?)\s*(d|days?|w|weeks?|mo|months?|y|years?)$/i.exec(s))) return dvDur(+m[1], m[2]);
  if (/^\[\[[^\]]+\]\](\s*,\s*\[\[[^\]]+\]\])+$/.test(s)) return s.split(',').map((x) => dvLinkRaw(x.trim().slice(2, -2)));
  return s.replace(/^"(.*)"$/, '$1');
}
const dvDur = (n, u) => ({ $dur: n * ({ d: 1, w: 7, m: 30, y: 365 }[u[0].toLowerCase() === 'm' ? 'm' : u[0].toLowerCase()] || 1) });
const dvType = (v) => (v == null ? 'null' : Array.isArray(v) ? 'list' : typeof v === 'object' ? (v.$d ? 'date' : v.$l !== undefined ? 'link' : v.$dur !== undefined ? 'dur' : 'object') : typeof v);

/* ——— le pagine: quello che Dataview sa di un file, rifatto solo a ogni revisione ——— */
function dvPage(id) {
  const x = obIndex(id);
  if (!x.dv) {
    const n = N[id], p = {};
    for (const [k, v] of Object.entries(x.data)) { const d = dvVal(v); p[k] = d; if (!(dvKey(k) in p)) p[dvKey(k)] = d; }
    for (const [k, v] of Object.entries(x.fields)) p[k] = Array.isArray(v) ? v.map(dvVal) : dvVal(v);
    const et = x.tags.map((t) => '#' + t), all = new Set();
    for (const t of et) { const parts = t.slice(1).split('/'); parts.forEach((_, i) => all.add('#' + parts.slice(0, i + 1).join('/'))); }
    const day = /^(\d{4}-\d{2}-\d{2})/.exec(obName(id));
    p.file = { name: obName(id), path: tkPath({ id }), folder: (n.path || []).join('/'), ext: 'md', link: dvLinkId(id), tags: [...all], etags: et, outlinks: x.links.map((l) => dvLinkId(l)), size: (n.md || '').length, day: day ? { $d: day[1] } : p.date && p.date.$d ? p.date : null, ctime: { $d: n.ctime || TODAY }, mtime: { $d: n.mtime || TODAY }, aliases: [].concat(x.data.aliases || []) };
    p.file.tasks = x.tasks.map((t) => dvTask(t, p, x));
    Object.defineProperty(p, '$id', { value: id });
    x.dv = p;
  }
  return x.dv;
}
function dvTask(t, page, x) {
  const ln = x.L[t.line], text = TK_LINE.exec(ln)[4], r = Object.create(page);
  const own = { $task: t, text, status: t.status, checked: t.status !== ' ', completed: t.status === 'x' || t.status === 'X', fullyCompleted: t.status === 'x' || t.status === 'X', line: t.line, path: page.file.path, link: page.file.link, section: dvLinkId(t.id, t.head), tags: [...text.matchAll(/(?:^|\s)(#[\p{L}\p{N}_/-]+)/gu)].map((m) => m[1]), due: t.due ? { $d: t.due } : null, completion: t.done ? { $d: t.done } : null, created: t.created ? { $d: t.created } : null, start: t.start ? { $d: t.start } : null, scheduled: t.scheduled ? { $d: t.scheduled } : null };
  for (const m of text.matchAll(/[\[(]([^\[\]()]+?)::\s*([^\])]*)[\])]/g)) { own[m[1].trim()] = dvVal(m[2]); own[dvKey(m[1])] = dvVal(m[2]); }
  return Object.assign(r, own);
}
/* le pagine del vault per Dataview (i modelli no, come per Tasks: decisione da guardare) */
const dvPages = () => obNoteIds().filter((id) => !obIsTpl(id)).sort((a, b) => tkPath({ id: a }).localeCompare(tkPath({ id: b }), 'it'));

/* ——— le parole di una interrogazione ——— */
const DV_TOK = /\s*(?:(date\(\s*(?:today|now|tomorrow|yesterday|sow|eow|som|eom|soy|eoy|\d{4}-\d{2}(?:-\d{2})?)\s*\))|(dur\(\s*[^)"]+\))|("(?:[^"\\]|\\.)*")|(\[\[[^\]]*\]\])|(\d+(?:\.\d+)?)(?![\p{L}_])|(#[\p{L}\p{N}_/-]+)|(<=|>=|!=|=>|=|<|>|\+|-|\*|\/|%|!|&|\||\(|\)|\[|\]|,|\.)|([\p{L}\p{Extended_Pictographic}_][\p{L}\p{N}\p{Extended_Pictographic}_-]*))/uy;
function dvLex(src) {
  const out = []; DV_TOK.lastIndex = 0; let m;
  while (DV_TOK.lastIndex < src.length) {
    const at = DV_TOK.lastIndex; m = DV_TOK.exec(src);
    if (!m) { if (/^\s*$/.test(src.slice(at))) break; throw new Error(`non capisco «${src.slice(at).trim().slice(0, 24)}»`); }
    if (m[1]) out.push({ t: 'lit', v: dvDateLit(m[1].slice(5, -1).trim()) });
    else if (m[2]) { const d = /^(\d+(?:\.\d+)?)\s*(\w+)$/.exec(m[2].slice(4, -1).trim()); out.push({ t: 'lit', v: d ? dvDur(+d[1], d[2]) : null }); }
    else if (m[3]) out.push({ t: 'lit', v: JSON.parse(m[3].replace(/\\(?!["\\/bfnrtu])/g, '\\\\')) });
    else if (m[4]) out.push({ t: 'link', v: m[4].slice(2, -2) });
    else if (m[5]) out.push({ t: 'lit', v: Number(m[5]) });
    else if (m[6]) out.push({ t: 'tag', v: m[6] });
    else if (m[7]) out.push({ t: 'op', v: m[7] });
    else if (m[8]) out.push({ t: 'id', v: m[8], k: m[8].toUpperCase() });
  }
  return out;
}
function dvDateLit(s) {
  const d = dateOf(TODAY), y = d.getFullYear(), mo = d.getMonth();
  const map = { today: TODAY, now: TODAY, tomorrow: addDays(TODAY, 1), yesterday: addDays(TODAY, -1), sow: addDays(TODAY, -dow(TODAY)), eow: addDays(TODAY, 6 - dow(TODAY)), som: isoOf(new Date(y, mo, 1)), eom: isoOf(new Date(y, mo + 1, 0)), soy: `${y}-01-01`, eoy: `${y}-12-31` };
  return { $d: map[s] || (s.length === 7 ? s + '-01' : s) };
}

/* ——— le espressioni: o < e < confronti < + - < * / % < ! - < .campo [i] chiamata ——— */
function dvExpr(T, k) {
  const peek = () => T[k.i], op = (v) => T[k.i] && T[k.i].t === 'op' && T[k.i].v === v, kw = (w) => T[k.i] && T[k.i].t === 'id' && T[k.i].k === w;
  const need = (v) => { if (!op(v)) throw new Error(`manca «${v}»`); k.i++; };
  const bin = (sub, ops) => () => { let a = sub(); for (;;) { const t = peek(); const o = t && (t.t === 'op' && ops.includes(t.v) ? t.v : t.t === 'id' && ops.includes(t.v.toLowerCase()) ? t.v.toLowerCase() : null); if (!o) return a; k.i++; a = ['bin', o, a, sub()]; } };
  const atom = () => {
    const t = T[k.i++]; if (!t) throw new Error("l'espressione finisce a metà");
    if (t.t === 'lit') return ['lit', t.v];
    if (t.t === 'link') return ['lit', dvLinkRaw(t.v)];
    if (t.t === 'tag') return ['lit', t.v];
    if (t.t === 'op' && t.v === '(') { const e = or(); need(')'); return e; }
    if (t.t === 'op' && t.v === '[') { const l = []; while (!op(']')) { l.push(or()); if (op(',')) k.i++; } k.i++; return ['list', l]; }
    if (t.t === 'op' && (t.v === '!' || t.v === '-')) return ['un', t.v, post(atom())];
    if (t.t === 'id') {
      if (t.k === 'TRUE' || t.k === 'FALSE') return ['lit', t.k === 'TRUE'];
      if (t.k === 'NULL') return ['lit', null];
      if (op('(')) { k.i++; const args = []; while (!op(')')) { args.push(or()); if (op(',')) k.i++; else if (!op(')')) throw new Error('manca «)»'); } k.i++; return ['call', t.v.toLowerCase(), args]; }
      return ['id', t.v];
    }
    throw new Error(`non mi aspettavo «${t.v}»`);
  };
  const post = (a) => { for (;;) { if (op('.')) { k.i++; const t = T[k.i++]; if (!t || t.t !== 'id') throw new Error('dopo il punto manca un campo'); a = ['mem', a, t.v]; } else if (op('[')) { k.i++; const e = or(); need(']'); a = ['idx', a, e]; } else return a; } };
  const unary = () => post(atom());
  const mul = bin(unary, ['*', '/', '%']), add = bin(mul, ['+', '-']), cmp = bin(add, ['<=', '>=', '!=', '=', '<', '>']), and = bin(cmp, ['and', '&']), or = bin(and, ['or', '|']);
  return or();
}

/* ——— i valori ——— */
const dvTruthy = (v) => (v == null ? false : Array.isArray(v) ? v.length > 0 : typeof v === 'object' ? (v.$dur !== undefined ? v.$dur !== 0 : true) : !!v);
const dvStr = (v) => (v == null ? '' : Array.isArray(v) ? v.map(dvStr).join(', ') : v.$d ? v.$d : v.$l !== undefined ? (v.label || v.raw) : v.$dur !== undefined ? `${v.$dur} giorni` : typeof v === 'object' ? JSON.stringify(v) : String(v));
function dvCmp(a, b) {
  const ta = dvType(a), tb = dvType(b);
  if (ta !== tb) { if (ta === 'null') return -1; if (tb === 'null') return 1; const sa = dvStr(a), sb = dvStr(b); return sa < sb ? -1 : sa > sb ? 1 : 0; }
  if (ta === 'number' || ta === 'boolean') return a - b;
  if (ta === 'date') return a.$d < b.$d ? -1 : a.$d > b.$d ? 1 : 0;
  if (ta === 'dur') return a.$dur - b.$dur;
  if (ta === 'link') { const x = (a.$l || a.raw).toLowerCase(), y = (b.$l || b.raw).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  if (ta === 'list') { for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = dvCmp(a[i], b[i]); if (c) return c; } return a.length - b.length; }
  const sa = String(a), sb = String(b); return sa.localeCompare(sb);
}
function dvArith(o, a, b) {
  if (a == null || b == null) return null;
  const ta = dvType(a), tb = dvType(b);
  if (o === '+') { if (ta === 'number' && tb === 'number') return a + b; if (ta === 'date' && tb === 'dur') return { $d: addDays(a.$d, Math.round(b.$dur)) }; if (ta === 'list') return [...a, ...[].concat(b)]; return dvStr(a) + dvStr(b); }
  if (o === '-') { if (ta === 'number' && tb === 'number') return a - b; if (ta === 'date' && tb === 'dur') return { $d: addDays(a.$d, -Math.round(b.$dur)) }; if (ta === 'date' && tb === 'date') return { $dur: tkDays(b.$d, a.$d) }; return null; }
  if (ta !== 'number' || tb !== 'number') return o === '*' && ta === 'string' && tb === 'number' ? a.repeat(b) : null;
  return o === '*' ? a * b : o === '/' ? a / b : a % b;
}
function dvGet(o, name) {
  if (o == null) return null;
  if (Array.isArray(o)) return o.flatMap((x) => { const v = dvGet(x, name); return Array.isArray(v) ? v : [v]; });   /* rows.pagine: un elenco */
  const t = dvType(o);
  if (t === 'link') return o.$l && N[o.$l] && N[o.$l].ob ? dvGet(dvPage(o.$l), name) : null;
  if (t === 'date') { const d = dateOf(o.$d); return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: dow(o.$d) + 1 }[name] ?? null; }
  if (t === 'object') { if (name in o) return o[name]; const k = dvKey(name); return k in o ? o[k] : null; }
  if (t === 'string' && name === 'length') return o.length;
  return null;
}
const dvList = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
const dvNum = (l) => dvList(l).filter((v) => typeof v === 'number');
function dvContains(a, b, how) {
  if (a == null) return false;
  if (Array.isArray(a)) return a.some((x) => (how === 'e' ? dvCmp(x, b) === 0 : dvContains(x, b, how)));
  if (dvType(a) === 'object') return b in a;
  const s = dvStr(a), q = dvStr(b);
  return how === 'i' ? s.toLowerCase().includes(q.toLowerCase()) : s.includes(q);
}
const DV_FN = {
  length: (x) => (x == null ? 0 : Array.isArray(x) || typeof x === 'string' ? x.length : dvType(x) === 'object' ? Object.keys(x).length : 0),
  sum: (l) => dvNum(l).reduce((a, b) => a + b, 0),
  min: (...a) => { const l = a.length === 1 ? dvList(a[0]) : a; return l.length ? l.reduce((x, y) => (dvCmp(x, y) <= 0 ? x : y)) : null; },
  max: (...a) => { const l = a.length === 1 ? dvList(a[0]) : a; return l.length ? l.reduce((x, y) => (dvCmp(x, y) >= 0 ? x : y)) : null; },
  average: (l) => { const n = dvNum(l); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null; },
  contains: (a, b) => dvContains(a, b, ''), icontains: (a, b) => dvContains(a, b, 'i'), econtains: (a, b) => dvContains(a, b, 'e'),
  lower: (s) => (s == null ? null : dvStr(s).toLowerCase()), upper: (s) => (s == null ? null : dvStr(s).toUpperCase()),
  string: (v) => dvStr(v), number: (v) => { const m = /-?\d+(\.\d+)?/.exec(dvStr(v)); return m ? Number(m[0]) : null; },
  round: (x, d = 0) => (typeof x === 'number' ? Math.round(x * 10 ** d) / 10 ** d : null),
  default: (x, d) => (Array.isArray(x) ? x.map((v) => (v == null ? d : v)) : x == null ? d : x),
  choice: (c, a, b) => (dvTruthy(c) ? a : b),
  join: (l, sep = ', ') => dvList(l).map(dvStr).join(sep),
  link: (p, label) => { const l = dvLinkRaw(dvStr(p)); if (label) l.label = dvStr(label); return l; },
  list: (...a) => a, array: (...a) => a,
  regexmatch: (p, s) => { try { return new RegExp(`^(?:${p})$`).test(dvStr(s)); } catch { return false; } },
  regextest: (p, s) => { try { return new RegExp(p).test(dvStr(s)); } catch { return false; } },
  replace: (s, a, b) => dvStr(s).split(dvStr(a)).join(dvStr(b)),
  startswith: (s, p) => dvStr(s).startsWith(dvStr(p)), endswith: (s, p) => dvStr(s).endsWith(dvStr(p)),
  split: (s, sep) => dvStr(s).split(dvStr(sep)),
  date: (v) => (dvType(v) === 'date' ? v : dvType(v) === 'link' ? (v.$l && /^\d{4}-\d{2}-\d{2}/.test(obName(v.$l)) ? { $d: obName(v.$l).slice(0, 10) } : null) : /^\d{4}-\d{2}-\d{2}/.test(dvStr(v)) ? { $d: dvStr(v).slice(0, 10) } : null),
  dur: (v) => { const m = /^(\d+(?:\.\d+)?)\s*(\w+)$/.exec(dvStr(v).trim()); return m ? dvDur(+m[1], m[2]) : null; },
  dateformat: (d, f) => (dvType(d) === 'date' ? dvLuxon(d.$d, dvStr(f)) : null),
  striptime: (d) => d,
  nonnull: (l) => dvList(l).filter((v) => v != null),
  flat: (l) => dvList(l).flat(),
  sort: (l) => [...dvList(l)].sort(dvCmp), reverse: (l) => [...dvList(l)].reverse(),
  all: (l) => dvList(l).every(dvTruthy), any: (l) => dvList(l).some(dvTruthy), none: (l) => !dvList(l).some(dvTruthy),
  typeof: (v) => ({ null: 'null', list: 'array', date: 'date', link: 'link', dur: 'duration', object: 'object' }[dvType(v)] || dvType(v)),
};
function dvEval(n, row, ctx) {
  switch (n[0]) {
    case 'lit': return n[1];
    case 'list': return n[1].map((x) => dvEval(x, row, ctx));
    case 'id': {
      if (n[1] === 'this') return ctx.this;
      if (row && n[1] in row) return row[n[1]];
      const k = dvKey(n[1]); if (row && k in row) return row[k];
      return null;
    }
    case 'mem': return dvGet(dvEval(n[1], row, ctx), n[2]);
    case 'idx': { const o = dvEval(n[1], row, ctx), i = dvEval(n[2], row, ctx); return Array.isArray(o) && typeof i === 'number' ? o[i] ?? null : typeof i === 'string' ? dvGet(o, i) : null; }
    case 'un': { const v = dvEval(n[2], row, ctx); return n[1] === '!' ? !dvTruthy(v) : typeof v === 'number' ? -v : null; }
    case 'call': { const f = DV_FN[n[1]]; if (!f) throw new Error(`Fub non conosce la funzione ${n[1]}()`); return f(...n[2].map((a) => dvEval(a, row, ctx))); }
    case 'bin': {
      const o = n[1];
      if (o === 'and' || o === '&') return dvTruthy(dvEval(n[2], row, ctx)) && dvTruthy(dvEval(n[3], row, ctx));
      if (o === 'or' || o === '|') return dvTruthy(dvEval(n[2], row, ctx)) || dvTruthy(dvEval(n[3], row, ctx));
      const a = dvEval(n[2], row, ctx), b = dvEval(n[3], row, ctx);
      if (['=', '!=', '<', '>', '<=', '>='].includes(o)) { const c = dvCmp(a, b); return o === '=' ? c === 0 : o === '!=' ? c !== 0 : o === '<' ? c < 0 : o === '>' ? c > 0 : o === '<=' ? c <= 0 : c >= 0; }
      return dvArith(o, a, b);
    }
  }
  return null;
}

/* ——— FROM: #tag, "cartella", [[nota]], outgoing([[nota]]), and, or, - ——— */
function dvSource(T, k) {
  const op = (v) => T[k.i] && T[k.i].t === 'op' && T[k.i].v === v;
  const all = () => new Set(dvPages());
  const atom = () => {
    const t = T[k.i++]; if (!t) throw new Error('FROM finisce a metà');
    if (t.t === 'op' && (t.v === '-' || t.v === '!')) { const s = atom(), a = all(); for (const x of s) a.delete(x); return a; }
    if (t.t === 'op' && t.v === '(') { const s = or(); if (!op(')')) throw new Error('manca «)» nel FROM'); k.i++; return s; }
    if (t.t === 'tag') { const g = t.v.toLowerCase(); return new Set(dvPages().filter((id) => dvPage(id).file.tags.some((x) => x.toLowerCase() === g))); }
    if (t.t === 'lit' && typeof t.v === 'string') { const f = t.v.replace(/\/$/, ''); return new Set(dvPages().filter((id) => { const p = dvPage(id).file; return !f || p.folder === f || p.folder.startsWith(f + '/') || p.path === f || p.path === f + '.md'; })); }
    if (t.t === 'link') { const to = obResolve(t.v); return new Set(dvPages().filter((id) => obIndex(id).links.includes(to))); }
    if (t.t === 'id' && t.k === 'OUTGOING' && op('(')) { k.i++; const l = T[k.i++]; if (!op(')')) throw new Error('manca «)» dopo outgoing'); k.i++; const from = l && obResolve(l.v); return new Set(from ? obIndex(from).links.filter((x) => N[x].ob) : []); }
    throw new Error(`il FROM non capisce «${t.v}»`);
  };
  const and = () => { let a = atom(); while (T[k.i] && T[k.i].t === 'id' && T[k.i].k === 'AND') { k.i++; const b = atom(); a = new Set([...a].filter((x) => b.has(x))); } return a; };
  const or = () => { let a = and(); while (T[k.i] && T[k.i].t === 'id' && T[k.i].k === 'OR') { k.i++; const b = and(); a = new Set([...a, ...b]); } return a; };
  return or();
}

/* ——— l'interrogazione intera ——— */
const DV_KW = ['FROM', 'WHERE', 'SORT', 'GROUP', 'FLATTEN', 'LIMIT'];
function dvParse(src) {
  const T = dvLex(src.replace(/\/\/[^\n]*/g, '')), k = { i: 0 }, q = { cols: [], steps: [], from: null };
  const kwAt = () => T[k.i] && T[k.i].t === 'id' && DV_KW.includes(T[k.i].k);
  const head = T[k.i++]; if (!head || head.t !== 'id' || !['TABLE', 'LIST', 'TASK', 'CALENDAR'].includes(head.k)) throw new Error('una interrogazione comincia con TABLE, LIST, TASK o CALENDAR');
  q.kind = head.k;
  if (T[k.i] && T[k.i].k === 'WITHOUT' && T[k.i + 1] && T[k.i + 1].k === 'ID') { q.noId = true; k.i += 2; }
  if (q.kind !== 'TASK') while (T[k.i] && !kwAt()) {
    const s0 = k.i, e = dvExpr(T, k), raw = dvRaw(T, s0, k.i); let name = raw;
    if (T[k.i] && T[k.i].k === 'AS') { k.i++; const t = T[k.i++]; name = t.t === 'lit' ? String(t.v) : t.v; }
    q.cols.push({ e, name });
    if (T[k.i] && T[k.i].t === 'op' && T[k.i].v === ',') k.i++; else if (q.kind === 'LIST' || q.kind === 'CALENDAR') break;
  }
  if (q.kind === 'CALENDAR' && !q.cols.length) throw new Error('CALENDAR vuole il campo con la data, per esempio «CALENDAR file.ctime»');
  while (k.i < T.length) {
    const t = T[k.i++]; if (t.t !== 'id' || !DV_KW.includes(t.k)) throw new Error(`non mi aspettavo «${t.v}»`);
    if (t.k === 'FROM') { if (q.from) throw new Error('due FROM'); q.from = dvSource(T, k); continue; }
    if (t.k === 'WHERE') { q.steps.push(['where', dvExpr(T, k)]); continue; }
    if (t.k === 'LIMIT') { const n = T[k.i++]; if (!n || typeof n.v !== 'number') throw new Error('LIMIT vuole un numero'); q.steps.push(['limit', n.v]); continue; }
    if (t.k === 'SORT') { const keys = []; do { if (T[k.i] && T[k.i].v === ',') k.i++; const e = dvExpr(T, k); let dir = 1; if (T[k.i] && /^(ASC|ASCENDING|DESC|DESCENDING)$/.test(T[k.i].k || '')) dir = T[k.i++].k.startsWith('DESC') ? -1 : 1; keys.push([e, dir]); } while (T[k.i] && T[k.i].v === ','); q.steps.push(['sort', keys]); continue; }
    if (t.k === 'GROUP' || t.k === 'FLATTEN') {
      if (t.k === 'GROUP') { if (!T[k.i] || T[k.i].k !== 'BY') throw new Error('manca BY dopo GROUP'); k.i++; }
      const s0 = k.i, e = dvExpr(T, k); let name = e[0] === 'id' ? e[1] : e[0] === 'mem' ? dvRaw(T, s0, k.i).split('.').pop() : dvRaw(T, s0, k.i);
      if (T[k.i] && T[k.i].k === 'AS') { k.i++; name = T[k.i++].v; }
      q.steps.push([t.k === 'GROUP' ? 'group' : 'flatten', e, name]); continue;
    }
  }
  return q;
}
const dvRaw = (T, a, b) => T.slice(a, b).map((t) => (t.t === 'lit' ? (typeof t.v === 'string' ? JSON.stringify(t.v) : dvStr(t.v)) : t.t === 'link' ? `[[${t.v}]]` : t.v)).join(' ').replace(/ ([.,)\]]) ?/g, '$1').replace(/([(\[.]) /g, '$1').replace(/ \(/g, '(');
function dvQuery(src, thisId) {
  const q = dvParse(src), ctx = { this: thisId && N[thisId] && N[thisId].ob ? dvPage(thisId) : {} };
  const ids = [...(q.from || new Set(dvPages()))].sort((a, b) => tkPath({ id: a }).localeCompare(tkPath({ id: b }), 'it'));
  for (const id of ids) dvPage(id).file.inlinks = obNoteIds().filter((o) => o !== id && obIndex(o).links.includes(id)).map((o) => dvLinkId(o));
  let rows = q.kind === 'TASK' ? ids.flatMap((id) => dvPage(id).file.tasks) : ids.map((id) => dvPage(id)), grouped = false;
  for (const [s, a, b] of q.steps) {
    if (s === 'where') rows = rows.filter((r) => dvTruthy(dvEval(a, r, ctx)));
    else if (s === 'limit') rows = rows.slice(0, a);
    else if (s === 'sort') rows = rows.map((r, i) => [r, i]).sort(([x, i], [y, j]) => { for (const [e, d] of a) { const c = dvCmp(dvEval(e, x, ctx), dvEval(e, y, ctx)); if (c) return c * d; } return i - j; }).map(([r]) => r);
    else if (s === 'flatten') rows = rows.flatMap((r) => { const v = dvEval(a, r, ctx); return (Array.isArray(v) && v.length ? v : [v]).map((x) => Object.assign(Object.create(r), { [b]: x })); });
    else if (s === 'group') {
      const m = []; for (const r of rows) { const key = dvEval(a, r, ctx), g = m.find((x) => dvCmp(x.key, key) === 0); if (g) g.rows.push(r); else m.push({ key, rows: [r] }); }
      m.sort((x, y) => dvCmp(x.key, y.key));
      rows = m.map((g) => ({ key: g.key, rows: g.rows, [b]: g.key, $group: true })); grouped = true;
    }
  }
  return { q, rows, grouped, ctx };
}

/* ——— come si vedono: date in italiano di Fub (o come le scrive Dataview), tabelle delle Basi ——— */
const DV_LUX = { yyyy: (d) => d.getFullYear(), yy: (d) => String(d.getFullYear()).slice(2), MMMM: (d) => MESI[d.getMonth()], MMM: (d) => MESI[d.getMonth()].slice(0, 3), MM: (d) => String(d.getMonth() + 1).padStart(2, '0'), M: (d) => d.getMonth() + 1, dd: (d) => String(d.getDate()).padStart(2, '0'), d: (d) => d.getDate(), EEEE: (d) => GIORNI[(d.getDay() + 6) % 7], EEE: (d) => GIORNI[(d.getDay() + 6) % 7].slice(0, 3), cccc: (d) => GIORNI[(d.getDay() + 6) % 7], ccc: (d) => GIORNI[(d.getDay() + 6) % 7].slice(0, 3), HH: () => '00', H: () => '0', mm: () => '00', ss: () => '00' };
function dvLuxon(iso, fmt) { const d = dateOf(iso); return fmt.replace(/'([^']*)'|yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|cccc|ccc|HH|H|mm|ss/g, (m, lit) => (lit !== undefined ? lit : DV_LUX[m](d))); }
const dvDate = (iso) => (setGet('ob.dvdate') === 'obsidian' ? dvLuxon(iso, DV_CFG().defaultDateFormat) : (() => { const d = dateOf(iso); return `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`; })());
function dvShow(v, id) {
  const it = setGet('ob.dvdate') !== 'obsidian';
  if (v == null) return `<span class="ob-nil">${esc(DV_CFG().renderNullAs.replace(/^\\/, '') || '–')}</span>`;
  if (Array.isArray(v)) return !v.length ? '' : v.length === 1 ? dvShow(v[0], id) : `<ul class="ob-dv-ul">${v.map((x) => `<li>${dvShow(x, id)}</li>`).join('')}</ul>`;
  const t = dvType(v);
  if (t === 'date') return `<span class="ob-dv-d">${esc(dvDate(v.$d))}</span>`;
  if (t === 'link') return obLink(v.raw + (v.label ? '|' + v.label : ''));
  if (t === 'dur') return `${String(v.$dur).replace('.', it ? ',' : '.')} ${v.$dur === 1 ? 'giorno' : 'giorni'}`;
  if (t === 'number') return `<span class="ob-num">${it ? v.toLocaleString('it-IT') : v}</span>`;
  if (t === 'boolean') return it ? (v ? 'sì' : 'no') : String(v);
  if (t === 'object') return v.$task ? obInline(v.text, id) : esc(JSON.stringify(v));
  return obInline(v, id, { noDv: true });
}
/* la figura di una colonna, dal tipo dei suoi valori (come le proprietà delle Basi) */
function dvIco(name, v) {
  if (/^(stato|status)$/i.test(name)) return 'status';
  const t = dvType(Array.isArray(v) ? v[0] : v);
  return t === 'date' ? 'cal' : t === 'number' ? 'hash' : t === 'link' ? 'link' : t === 'boolean' ? 'check' : t === 'dur' ? 'clock' : Array.isArray(v) ? 'list' : 'text';
}
const DV_VIEW = { TABLE: ['tabella', 'Tabella', 'table'], LIST: ['elenco', 'Elenco', 'list'], CALENDAR: ['calendario', 'Calendario', 'cal'], TASK: ['compiti', 'Compiti', 'task'] };
function dvBlock(id, at, body) {
  let r; try { r = dvQuery(body.join('\n'), id); } catch (e) { return obErrBlock(at, 'Dataview', [`Dataview: ${e.message}`], body); }
  const { q, rows, grouped, ctx } = r, cfg = DV_CFG(), n = rows.length, key = `dv:${id}:${at}`, view = DV_VIEW[q.kind], st = obBv(key, view[0]);
  const raw = (c, row) => { try { return dvEval(c.e, row, ctx); } catch { return null; } };
  const val = (c, row) => { try { return dvShow(dvEval(c.e, row, ctx), id); } catch (e) { return `<span class="ob-chip-warn">${esc(e.message)}</span>`; } };
  const pid = (row) => (row && row.$id) || null;
  const idOf = (row) => (row.$group ? dvShow(row.key, id) : row.file ? dvShow(row.file.link, id) : '');
  const nameOf = (row) => (row.$group ? row.key : pid(row) ? N[pid(row)].t : '');
  const flat = q.steps.some((s) => s[0] === 'flatten');
  /* una cella si cambia solo se è una proprietà semplice del frontmatter, non un campo in riga né un'espressione */
  const editKey = (c, row) => {
    if (c.id || row.$group || flat || c.e[0] !== 'id' || !pid(row)) return null;
    const x = obIndex(pid(row)); if (!x.fm) return null;
    const k = Object.keys(x.data).find((kk) => kk === c.e[1] || dvKey(kk) === c.e[1]); if (!k || k in x.fields || c.e[1] in x.fields) return null;
    const v = x.data[k]; if (v != null && typeof v !== 'string' && typeof v !== 'number') return null;
    return typeof v === 'string' && /^\[\[/.test(v) ? null : `${pid(row)}|${k}`;
  };
  let out, foot = n === 1 ? '1 risultato' : `${n} risultati`, chips = [];
  if (q.kind === 'TABLE') {
    const cols = [...(q.noId ? [] : [{ name: grouped ? cfg.tableGroupColumnName : cfg.tableIdColumnName, icon: 'file', id: true }]), ...q.cols.map((c) => ({ ...c }))];
    for (const c of cols) if (!c.id) { const row = rows.find((x) => raw(c, x) != null); c.icon = dvIco(c.name, row ? raw(c, row) : null); }
    const mk = (row) => ({ cells: cols.map((c) => (c.id ? idOf(row) : val(c, row))), sort: cols.map((c) => (c.id ? nameOf(row) : raw(c, row))), edit: cols.map((c) => editKey(c, row)) });
    const sorted = (l) => (st.sort ? l.map((x, i) => [x, i]).sort(([a, i], [b, j]) => dvCmp(a.sort[st.sort[0]], b.sort[st.sort[0]]) * st.sort[1] || i - j).map(([x]) => x) : l);
    /* GROUP BY: se una colonna dà un valore per ogni nota del gruppo (rows.file.link, rows.voto…), il gruppo diventa un
       titoletto con le sue righe, come i gruppi delle Basi; se no resta una riga per gruppo, come in Dataview */
    const dist = (c, g) => { if (c.id) return null; const v = raw(c, g); return Array.isArray(v) && v.length === g.rows.length ? v : null; };
    let groups = null;
    if (grouped && rows.some((g) => q.cols.some((c) => dist(c, g)))) {
      groups = rows.map((g) => {
        const dv = cols.map((c) => dist(c, g));
        const extra = cols.filter((c, i) => !c.id && !dv[i]).map((c) => `<span class="ob-bgx">${esc(c.name)} ${val(c, g)}</span>`).join('');
        const members = g.rows.map((m, j) => ({ cells: cols.map((c, i) => (c.id ? dvShow(m.file ? m.file.link : m, id) : dv[i] ? dvShow(dv[i][j], id) : '')), sort: cols.map((c, i) => (c.id ? nameOf(m) : dv[i] ? dv[i][j] : null)), edit: [] }));
        return { head: `<span class="ob-bgk">${dvShow(g.key, id)}</span>${extra}`, rows: sorted(members) };
      });
    }
    if (st.sort && cols[st.sort[0]]) chips.push(obSortChip(cols[st.sort[0]].name, st.sort[1])); else st.sort = null;
    out = n ? obBTable(groups ? { key, cols, groups } : { key, cols, rows: sorted(rows.map(mk)) }) : '<div class="ob-q-none">Nessun risultato</div>';
  } else if (q.kind === 'LIST') {
    const sub = (row) => (q.cols[0] ? val(q.cols[0], row) : '');
    const gl = grouped && !q.cols[0]
      ? rows.map((g) => ({ head: dvShow(g.key, id), rows: g.rows.map((x) => ({ name: dvShow(x.file ? x.file.link : x, id) })) }))
      : [{ rows: rows.map((row) => (q.noId ? { name: sub(row) } : { name: idOf(row), sub: sub(row) })) }];
    out = n ? obBList(gl) : '<div class="ob-q-none">Nessun risultato</div>';
  } else if (q.kind === 'CALENDAR') {
    /* il campo dice il giorno; le note senza data restano fuori e il piede lo dice */
    const items = rows.map((row) => { const v = raw(q.cols[0], row), d = dvType(v) === 'date' ? v.$d : null; return { d, html: pid(row) ? `<a class="lnk" data-go="${pid(row)}">${esc(N[pid(row)].t)}</a>` : esc(nameOf(row)), cls: 'k-blue' }; });
    out = obBCal(key, items, ['1 nota senza data', '% note senza data']);
    const inM = items.filter((x) => x.d && x.d.startsWith(st.month)).length;
    foot = `${n === 1 ? '1 nota' : `${n} note`} · ${inM === 1 ? '1 in questo mese' : `${inM} in questo mese`}`;
  } else {   /* TASK: raggruppati per file come Dataview, con le righe della vista Compiti */
    const byFile = [...new Set(rows.map((x) => x.$task.id))];
    const groups = grouped ? rows.map((g, i) => ({ path: ['g' + i], html: dvShow(g.key, id), items: g.rows.map((x) => x.$task) })) : byFile.map((f) => ({ path: [f], html: obLink(obName(f)), items: rows.filter((x) => x.$task.id === f).map((x) => x.$task) }));
    out = n ? tkListHtml(groups, { back: grouped }) : '<div class="ob-q-none">Nessun compito</div>';
    foot = n === 1 ? '1 compito' : `${n} compiti`;
  }
  /* «Trasforma in Base»: un file .base nuovo accanto alla nota (obs-basefile.js); il blocco resta com'è. La voce si
     calcola quando il menu si apre: Fub prova prima la Base e la confronta con Dataview */
  OB_BASE_MORE[key] = () => [
    bfMenuItem(id, at, body),
    { t: 'Vedi il testo', d: "l'interrogazione nel sorgente della nota", i: 'code', run: () => { const p = PANES.find((x) => x.kind === 'static' && x.active === id); if (p) setMode(p, 'sorgente'); } },
  ];
  return obBase({ key, at, cls: 'ob-dvq', label: 'Dataview', labelTip: "Un'interrogazione di Dataview: il testo resta nel file, qui si vede con le Basi", views: [view], body: out, chips, foot: cfg.showResultCount ? foot : null, more: true });
}
function dvJsBlock(id, at, body) { return scDvBlock(id, at, body.join('\n')); }
/* la scheda di prima (v24), quando il codice non girava: resta per chi la vuole confrontare */
function dvJsCard(id, at, body) {
  return `<div class="blk ob-dvjs" data-t="query" data-ob-line="${at}"><div class="ob-q-h">${ic('code', 14)}<span>DataviewJS</span><span class="ob-q-n">resta nel file</span></div><p>Questo blocco è codice JavaScript per Obsidian. Fub non esegue il codice dei plugin: lo conserva così com'è, e in Obsidian continua a funzionare.</p><details class="ob-dvjs-d"><summary>Mostra il codice <small>${body.length} righe</small></summary><pre>${esc(body.join('\n'))}</pre></details></div>`;
}
/* `= this.obiettivo` in riga */
function obDvInline(expr, id) {
  try { const T = dvLex(expr), k = { i: 0 }, e = dvExpr(T, k); if (k.i < T.length) throw new Error('troppe parole'); const pg = id && N[id] && N[id].ob ? dvPage(id) : {}; return `<span class="ob-dv-in" data-tip="Dataview: ${esc(expr)}">${dvShow(dvEval(e, pg, { this: pg }), id)}</span>`; }
  catch (err) { return `<code class="ob-code ob-dv-bad" data-tip="Dataview: ${esc(err.message)}">= ${esc(expr)}</code>`; }
}
