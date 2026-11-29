/* ——— v24: i modelli (Templater e i Modelli di Obsidian) ———
   Templater (licenza AGPL) qui non è copiato: se ne prende il formato e il comportamento. I tag sono gli stessi:
   `<% espressione %>` scrive, `<%* codice %>` esegue, `-` e `_` vicino ai segni tolgono un a capo o tutti gli spazi.
   Fub non usa eval: un piccolo interprete capisce il sottoinsieme di JavaScript che si scrive nei modelli (costanti,
   if, ternari, stringhe, elenchi, frecce) e le funzioni tp.* più usate. Quello che non capisce resta scritto nella nota
   così com'era, e lo dice: niente si perde. I {{date}} dei Modelli di Obsidian e delle note del giorno valgono anche qui. */

/* ——— le date come le scrive moment, in italiano (la lingua di Obsidian dell'autrice) ——— */
const OB_TIME = '10:30';   /* l'ora del simulatore: fissa, così le foto del banco non cambiano */
const OB_GG = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const OB_MOM = /\[([^\]]*)\]|YYYY|YY|Q|MMMM|MMM|MM|Mo|M|DDDD|DDD|Do|DD|D|dddd|ddd|dd|do|d|E|e|WW|Wo|W|ww|wo|w|HH|H|hh|h|mm|m|ss|s|A|a|X|x/g;
function obIsoWeek(iso) { const d = dateOf(iso), t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7)), y1 = new Date(t.getFullYear(), 0, 4); return 1 + Math.round(((t - y1) / 864e5 - 3 + ((y1.getDay() + 6) % 7)) / 7); }
function obMoment(iso, fmt, time = OB_TIME) {
  const d = dateOf(iso), [hh, mi] = time.split(':').map(Number), wd = d.getDay(), p2 = (n) => String(n).padStart(2, '0');
  const doy = Math.round((d - new Date(d.getFullYear(), 0, 1)) / 864e5) + 1, w = obIsoWeek(iso);   /* in italiano la settimana comincia di lunedì: ww = WW */
  const T = { YYYY: d.getFullYear(), YY: p2(d.getFullYear() % 100), Q: Math.floor(d.getMonth() / 3) + 1, MMMM: MESI[d.getMonth()], MMM: MESI[d.getMonth()].slice(0, 3), MM: p2(d.getMonth() + 1), Mo: `${d.getMonth() + 1}º`, M: d.getMonth() + 1, DDDD: String(doy).padStart(3, '0'), DDD: doy, Do: `${d.getDate()}º`, DD: p2(d.getDate()), D: d.getDate(), dddd: OB_GG[wd], ddd: OB_GG[wd].slice(0, 3), dd: OB_GG[wd].slice(0, 2), do: `${wd}º`, d: wd, E: ((wd + 6) % 7) + 1, e: (wd + 6) % 7, WW: p2(w), Wo: `${w}º`, W: w, ww: p2(w), wo: `${w}º`, w, HH: p2(hh), H: hh, hh: p2(hh % 12 || 12), h: hh % 12 || 12, mm: p2(mi), m: mi, ss: '00', s: 0, A: hh < 12 ? 'AM' : 'PM', a: hh < 12 ? 'am' : 'pm', X: Math.floor(+d / 1000) + hh * 3600 + mi * 60, x: +d + (hh * 3600 + mi * 60) * 1000 };
  return String(fmt).replace(OB_MOM, (m, lit) => (lit !== undefined ? lit : String(T[m])));
}
/* leggere una data scritta con un formato di moment (quello che serve: anni, mesi, giorni in cifre) */
function obMomentParse(s, fmt = 'YYYY-MM-DD') {
  const re = fmt.replace(/[.*+?^${}()|\\]/g, '\\$&').replace(/YYYY|MM|DD|M|D/g, (t) => ({ YYYY: '(?<y>\\d{4})', MM: '(?<m>\\d{2})', DD: '(?<d>\\d{2})', M: '(?<m>\\d{1,2})', D: '(?<d>\\d{1,2})' }[t]));
  const m = new RegExp('^' + re).exec(String(s).trim()); if (!m || !m.groups.y) return null;
  return isoOf(new Date(+m.groups.y, (+m.groups.m || 1) - 1, +m.groups.d || 1));
}
/* lo spostamento di tp.date.now: un numero di giorni o una durata ISO 8601 (P1W, P-3D, P1M) */
function obShift(iso, off) {
  if (off == null || off === '') return iso;
  if (typeof off === 'number') return addDays(iso, off);
  const m = /^(-)?P(?:(-?\d+)Y)?(?:(-?\d+)M)?(?:(-?\d+)W)?(?:(-?\d+)D)?/.exec(String(off)); if (!m) throw new Error(`non capisco lo spostamento «${off}»`);
  const sg = m[1] ? -1 : 1, [y, mo, w, d] = [m[2], m[3], m[4], m[5]].map((v) => sg * (+v || 0));
  let out = iso; if (y || mo) out = tkAddMonths(out, y * 12 + mo); return addDays(out, w * 7 + d);
}
/* moment() dentro un modello: le operazioni più usate */
function obMomentObj(iso) {
  const o = { $m: iso };
  const unit = (u) => { const k = String(u || 'd').replace(/s$/, ''); return k === 'd' || k === 'day' ? 'd' : k === 'w' || k === 'week' ? 'w' : k === 'M' || k === 'month' ? 'M' : k === 'y' || k === 'year' ? 'y' : null; };
  const add = (n, u, sg) => { const k = unit(u); if (!k) throw new Error(`moment: unità «${u}» sconosciuta`); n = sg * (+n || 0); return obMomentObj(k === 'd' ? addDays(iso, n) : k === 'w' ? addDays(iso, 7 * n) : tkAddMonths(iso, k === 'M' ? n : 12 * n)); };
  o.format = (f = 'YYYY-MM-DDTHH:mm:ssZ') => obMoment(iso, f);
  o.add = (n, u) => add(n, u, 1); o.subtract = (n, u) => add(n, u, -1);
  o.weekday = (n) => (n === undefined ? dow(iso) : obMomentObj(addDays(iso, n - dow(iso))));
  o.day = (n) => (n === undefined ? dateOf(iso).getDay() : obMomentObj(addDays(iso, n - dateOf(iso).getDay())));
  o.startOf = (u) => { const k = unit(u), d = dateOf(iso); return obMomentObj(k === 'w' ? addDays(iso, -dow(iso)) : k === 'M' ? isoOf(new Date(d.getFullYear(), d.getMonth(), 1)) : k === 'y' ? `${d.getFullYear()}-01-01` : iso); };
  o.endOf = (u) => { const k = unit(u), d = dateOf(iso); return obMomentObj(k === 'w' ? addDays(iso, 6 - dow(iso)) : k === 'M' ? isoOf(new Date(d.getFullYear(), d.getMonth() + 1, 0)) : k === 'y' ? `${d.getFullYear()}-12-31` : iso); };
  o.isValid = () => !!iso; o.toString = () => iso;
  return o;
}

/* ——— le parole del codice ——— */
const TP_TOK = /\s*(?:(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(\d+(?:\.\d+)?)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(`(?:[^`\\]|\\.)*`)|(===|!==|==|!=|<=|>=|&&|\|\||\?\?|\?\.|\+=|-=|=>|\.\.\.|[()[\]{},;.?:+\-*/%!<>=])|([A-Za-z_$][\w$]*))/y;
function tpLex(src) {
  const out = []; TP_TOK.lastIndex = 0;
  while (TP_TOK.lastIndex < src.length) {
    const at = TP_TOK.lastIndex, m = TP_TOK.exec(src);
    if (!m) { if (/^\s*$/.test(src.slice(at))) break; throw new Error(`non capisco «${src.slice(at).trim().slice(0, 20)}»`); }
    if (m[1]) continue;
    if (m[2]) out.push({ t: 'num', v: Number(m[2]) });
    else if (m[3]) out.push({ t: 'str', v: tpUnq(m[3].slice(1, -1)) });
    else if (m[4]) out.push({ t: 'tpl', v: m[4].slice(1, -1) });
    else if (m[5]) out.push({ t: 'op', v: m[5] });
    else out.push({ t: 'id', v: m[6] });
  }
  return out;
}
const tpUnq = (s) => s.replace(/\\(u\{?[0-9a-fA-F]+\}?|.)/g, (m, c) => (c[0] === 'u' ? String.fromCodePoint(parseInt(c.replace(/[u{}]/g, ''), 16)) : ({ n: '\n', t: '\t', r: '' }[c] ?? c)));

/* ——— il parser: istruzioni ed espressioni, con le precedenze di JavaScript ——— */
function tpParse(src) {
  const T = tpLex(src); let i = 0;
  const op = (v) => T[i] && T[i].t === 'op' && T[i].v === v, kw = (v) => T[i] && T[i].t === 'id' && T[i].v === v;
  const eat = (v) => { if (!op(v)) throw new Error(`manca «${v}»`); i++; };
  const BIN = [['??'], ['||'], ['&&'], ['===', '!==', '==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];
  const arrowAhead = () => { if (T[i] && T[i].t === 'id' && T[i + 1] && T[i + 1].v === '=>') return true; if (!op('(')) return false; let j = i + 1, dep = 1; while (T[j] && dep) { if (T[j].v === '(') dep++; else if (T[j].v === ')') dep--; j++; } return T[j] && T[j].v === '=>'; };
  function expr() {
    if (kw('async')) i++;
    if (arrowAhead()) {
      const ps = []; if (op('(')) { i++; while (!op(')')) { ps.push(T[i++].v); if (op(',')) i++; } i++; } else ps.push(T[i++].v);
      eat('=>'); return ['fn', ps, op('{') ? block() : ['ret', expr()]];
    }
    const c = bin(0);
    if (op('?')) { i++; const a = expr(); eat(':'); return ['cond', c, a, expr()]; }
    return c;
  }
  function bin(lv) {
    if (lv === BIN.length) return unary();
    let a = bin(lv + 1);
    while (T[i] && T[i].t === 'op' && BIN[lv].includes(T[i].v)) { const o = T[i++].v; a = ['bin', o, a, bin(lv + 1)]; }
    return a;
  }
  function unary() {
    if (op('!') || op('-') || op('+')) { const o = T[i++].v; return ['un', o, unary()]; }
    if (kw('await')) { i++; return ['await', unary()]; }
    if (kw('typeof')) { i++; return ['typeof', unary()]; }
    return post(prim());
  }
  function post(a) {
    for (;;) {
      if (op('.') || op('?.')) { const opt = T[i++].v === '?.'; if (op('(')) { a = ['call', a, args(), opt]; continue; } const t = T[i++]; if (!t || t.t !== 'id') throw new Error('dopo il punto manca un nome'); a = ['mem', a, ['lit', t.v], opt]; }
      else if (op('[')) { i++; const e = expr(); eat(']'); a = ['mem', a, e, false]; }
      else if (op('(')) a = ['call', a, args(), false];
      else return a;
    }
  }
  function args() { eat('('); const l = []; while (!op(')')) { l.push(op('...') ? (i++, ['spread', expr()]) : expr()); if (op(',')) i++; else if (!op(')')) throw new Error('manca «)»'); } i++; return l; }
  function prim() {
    const t = T[i++]; if (!t) throw new Error('il codice finisce a metà');
    if (t.t === 'num' || t.t === 'str') return ['lit', t.v];
    if (t.t === 'tpl') return tplLit(t.v);
    if (t.t === 'op' && t.v === '(') { const e = expr(); eat(')'); return e; }
    if (t.t === 'op' && t.v === '[') { const l = []; while (!op(']')) { l.push(op('...') ? (i++, ['spread', expr()]) : expr()); if (op(',')) i++; } i++; return ['arr', l]; }
    if (t.t === 'op' && t.v === '{') { const l = []; while (!op('}')) { const k = T[i++]; const key = k.t === 'str' ? k.v : k.v; if (op(':')) { i++; l.push([key, expr()]); } else l.push([key, ['id', key]]); if (op(',')) i++; } i++; return ['obj', l]; }
    if (t.t === 'id') { if (t.v === 'true' || t.v === 'false') return ['lit', t.v === 'true']; if (t.v === 'null') return ['lit', null]; if (t.v === 'undefined') return ['lit', undefined]; if (t.v === 'new') throw new Error('Fub non crea oggetti con new'); return ['id', t.v]; }
    throw new Error(`non mi aspettavo «${t.v}»`);
  }
  function tplLit(s) { const parts = []; let k = 0, j; while ((j = s.indexOf('${', k)) >= 0) { parts.push(['lit', tpUnq(s.slice(k, j))]); let dep = 1, e = j + 2; while (e < s.length && dep) { if (s[e] === '{') dep++; else if (s[e] === '}') dep--; e++; } parts.push(tpParse(s.slice(j + 2, e - 1)).body[0][1]); k = e; } parts.push(['lit', tpUnq(s.slice(k))]); return ['tpl', parts]; }
  function block() { eat('{'); const l = []; while (!op('}')) { if (!T[i]) throw new Error('manca «}»'); l.push(stmt()); } i++; return ['blk', l]; }
  function stmt() {
    if (op(';')) { i++; return ['nop']; }
    if (op('{')) return block();
    if (kw('const') || kw('let') || kw('var')) { i++; const decl = []; do { if (op(',')) i++; const n = T[i++]; if (!n || n.t !== 'id') throw new Error('manca il nome della variabile'); let e = ['lit', undefined]; if (op('=')) { i++; e = expr(); } decl.push([n.v, e]); } while (op(',')); if (op(';')) i++; return ['let', decl]; }
    if (kw('if')) { i++; eat('('); const c = expr(); eat(')'); const a = stmt(); let b = null; if (kw('else')) { i++; b = stmt(); } return ['if', c, a, b]; }
    if (kw('for')) { i++; eat('('); if (kw('const') || kw('let') || kw('var')) i++; const n = T[i++].v; if (!kw('of')) throw new Error('Fub capisce solo for (… of …)'); i++; const e = expr(); eat(')'); return ['for', n, e, stmt()]; }
    if (kw('return')) { i++; const e = op(';') || op('}') || !T[i] ? ['lit', undefined] : expr(); if (op(';')) i++; return ['ret', e]; }
    if (kw('function') || kw('class') || kw('while') || kw('try') || kw('import')) throw new Error(`Fub non esegue «${T[i].v}» nei modelli`);
    const e = expr();
    if (op('=') || op('+=') || op('-=')) { const o = T[i++].v; if (e[0] !== 'id') throw new Error('Fub assegna solo a variabili'); const v = expr(); if (op(';')) i++; return ['set', e[1], o, v]; }
    if (op(';')) i++;
    return ['ex', e];
  }
  const body = []; while (i < T.length) body.push(stmt());
  return { body, src };
}

/* ——— l'esecuzione: asincrona, perché tp.system.prompt aspetta una risposta ——— */
const TP_DENY = new Set(['constructor', '__proto__', 'prototype', '__defineGetter__', '__defineSetter__', 'call', 'apply', 'bind']);
const TP_STR = ['toUpperCase', 'toLowerCase', 'trim', 'trimStart', 'trimEnd', 'split', 'slice', 'substring', 'startsWith', 'endsWith', 'includes', 'indexOf', 'padStart', 'padEnd', 'repeat', 'replace', 'replaceAll', 'charAt', 'at', 'localeCompare', 'normalize'];
const TP_ARR = ['join', 'includes', 'indexOf', 'slice', 'concat', 'reverse', 'at', 'flat'];
const tpCall = async (f, ...a) => { if (typeof f !== 'function') throw new Error('qui ci vuole una funzione'); return f.$fn ? await f(...a) : f(...a); };
/* map, filter e compagni con le frecce del modello: una alla volta, aspettando ciascuna */
const TP_ARR_FN = {
  map: (o) => async (f) => { const r = []; for (let j = 0; j < o.length; j++) r.push(await tpCall(f, o[j], j)); return r; },
  filter: (o) => async (f) => { const r = []; for (let j = 0; j < o.length; j++) if (await tpCall(f, o[j], j)) r.push(o[j]); return r; },
  find: (o) => async (f) => { for (let j = 0; j < o.length; j++) if (await tpCall(f, o[j], j)) return o[j]; return undefined; },
  some: (o) => async (f) => { for (let j = 0; j < o.length; j++) if (await tpCall(f, o[j], j)) return true; return false; },
  every: (o) => async (f) => { for (let j = 0; j < o.length; j++) if (!(await tpCall(f, o[j], j))) return false; return true; },
  reduce: (o) => async (f, ...init) => { let acc = init[0], j = 0; if (!init.length) { acc = o[0]; j = 1; } for (; j < o.length; j++) acc = await tpCall(f, acc, o[j], j); return acc; },
  sort: (o) => async (f) => { if (f) throw new Error('Fub ordina solo in ordine alfabetico: sort() senza funzione'); return [...o].sort(); },
};
class TpRet { constructor(v) { this.v = v; } }
function tpMember(o, k) {
  if (o == null) throw new Error(`non posso leggere «${k}» di ${o}`);
  k = String(k); if (TP_DENY.has(k)) throw new Error(`«${k}» non si può usare`);
  if (typeof o === 'string') { if (k === 'length') return o.length; if (/^\d+$/.test(k)) return o[k]; if (TP_STR.includes(k)) return (...a) => (k === 'replace' || k === 'replaceAll' ? String.prototype[k].call(o, String(a[0]), String(a[1])) : String.prototype[k].apply(o, a)); return undefined; }
  if (Array.isArray(o)) { if (k === 'length') return o.length; if (/^\d+$/.test(k)) return o[k]; if (TP_ARR_FN[k]) { const g = TP_ARR_FN[k](o); g.$fn = true; return g; } if (TP_ARR.includes(k)) return (...a) => Array.prototype[k].apply(o, a); return undefined; }
  if (typeof o === 'number' && (k === 'toFixed' || k === 'toString')) return (...a) => Number.prototype[k].apply(o, a);
  if (typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)) { const v = o[k]; return typeof v === 'function' && v.$get ? v() : v; }
  return undefined;
}
async function tpEval(n, env) {
  switch (n[0]) {
    case 'lit': return n[1];
    case 'tpl': { let s = ''; for (const p of n[1]) s += tpStr(await tpEval(p, env)); return s; }
    case 'arr': { const l = []; for (const e of n[1]) { if (e[0] === 'spread') l.push(...(await tpEval(e[1], env))); else l.push(await tpEval(e, env)); } return l; }
    case 'obj': { const o = {}; for (const [k, e] of n[1]) { if (TP_DENY.has(k)) throw new Error(`«${k}» non si può usare`); o[k] = await tpEval(e, env); } return o; }
    case 'id': { for (let s = env; s; s = s.up) if (Object.prototype.hasOwnProperty.call(s.v, n[1])) return s.v[n[1]]; throw new Error(`«${n[1]}» non è definito`); }
    case 'mem': { const o = await tpEval(n[1], env); if (o == null && n[3]) return undefined; return tpMember(o, await tpEval(n[2], env)); }
    case 'call': {
      let f;
      if (n[1][0] === 'mem') { const o = await tpEval(n[1][1], env); if (o == null && n[1][3]) return undefined; f = tpMember(o, await tpEval(n[1][2], env)); }
      else f = await tpEval(n[1], env);
      if (f == null && n[3]) return undefined;
      if (typeof f !== 'function') throw new Error(`«${tpName(n[1])}» non è una funzione che Fub conosce`);
      const a = []; for (const e of n[2]) { if (e[0] === 'spread') a.push(...(await tpEval(e[1], env))); else a.push(await tpEval(e, env)); }
      return f.$fn ? await f(...a) : f(...a);
    }
    case 'await': return await tpEval(n[1], env);
    case 'typeof': { try { const v = await tpEval(n[1], env); return v === null ? 'object' : Array.isArray(v) ? 'object' : typeof v; } catch { return 'undefined'; } }
    case 'un': { const v = await tpEval(n[2], env); return n[1] === '!' ? !v : n[1] === '-' ? -v : +v; }
    case 'cond': return (await tpEval(n[1], env)) ? tpEval(n[2], env) : tpEval(n[3], env);
    case 'bin': {
      const o = n[1];
      if (o === '&&') { const a = await tpEval(n[2], env); return a ? tpEval(n[3], env) : a; }
      if (o === '||') { const a = await tpEval(n[2], env); return a ? a : tpEval(n[3], env); }
      if (o === '??') { const a = await tpEval(n[2], env); return a ?? tpEval(n[3], env); }
      const a = await tpEval(n[2], env), b = await tpEval(n[3], env);
      switch (o) { case '+': return typeof a === 'string' || typeof b === 'string' ? tpStr(a) + tpStr(b) : a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case '%': return a % b; case '===': return a === b; case '!==': return a !== b; case '==': return a == b; case '!=': return a != b; case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b; }
      return undefined;
    }
    case 'fn': {   /* una freccia: sempre asincrona, così dentro può aspettare una domanda */
      const f = (...a) => tpRun(n[2], { v: Object.fromEntries(n[1].map((p, k) => [p, a[k]])), up: env }).then((r) => (r instanceof TpRet ? r.v : undefined));
      f.$fn = true; return f;
    }
  }
  throw new Error('istruzione sconosciuta');
}
async function tpRun(n, env) {
  switch (n[0]) {
    case 'nop': return;
    case 'blk': { const s = { v: {}, up: env }; for (const x of n[1]) { const r = await tpRun(x, s); if (r instanceof TpRet) return r; } return; }
    case 'let': for (const [k, e] of n[1]) env.v[k] = await tpEval(e, env); return;
    case 'set': { let s = env; while (s && !Object.prototype.hasOwnProperty.call(s.v, n[1])) s = s.up; if (!s) throw new Error(`«${n[1]}» non è definito`); const v = await tpEval(n[3], env); s.v[n[1]] = n[2] === '=' ? v : n[2] === '+=' ? (typeof s.v[n[1]] === 'string' || typeof v === 'string' ? tpStr(s.v[n[1]]) + tpStr(v) : s.v[n[1]] + v) : s.v[n[1]] - v; return; }
    case 'if': { if (await tpEval(n[1], env)) return tpRun(n[2], env); if (n[3]) return tpRun(n[3], env); return; }
    case 'for': { for (const x of await tpEval(n[2], env)) { const s = { v: { [n[1]]: x }, up: env }; const r = await tpRun(n[3], s); if (r instanceof TpRet) return r; } return; }
    case 'ret': return new TpRet(await tpEval(n[1], env));
    case 'ex': await tpEval(n[1], env); return;
  }
}
const tpStr = (v) => (v == null ? String(v) : Array.isArray(v) ? v.map(tpStr).join(',') : typeof v === 'object' && v.$m ? v.$m : typeof v === 'object' ? '[object Object]' : String(v));
const tpName = (n) => (n[0] === 'id' ? n[1] : n[0] === 'mem' ? `${tpName(n[1])}.${n[2][0] === 'lit' ? n[2][1] : '…'}` : n[0] === 'call' ? `${tpName(n[1])}()` : '…');

/* ——— tp: le funzioni di Templater che Fub sa fare ——— */
function tpModule(run) {
  const A = (f) => { f.$fn = true; return f; }, G = (f) => { f.$get = true; return f; };
  const fmtDef = 'YYYY-MM-DD', ref = (r, rf) => (r ? obMomentParse(r, rf || fmtDef) || run.date : run.date);
  const noWeb = (what) => () => { throw new Error(`${what}: Fub non va su internet dentro un modello`); };
  return {
    date: {
      now: (f = fmtDef, off, r, rf) => obMoment(obShift(ref(r, rf), off), f),
      tomorrow: (f = fmtDef) => obMoment(addDays(run.date, 1), f),
      yesterday: (f = fmtDef) => obMoment(addDays(run.date, -1), f),
      weekday: (f = fmtDef, wd = 0, r, rf) => { const b = ref(r, rf); return obMoment(addDays(b, wd - dow(b)), f); },
    },
    file: {
      title: G(() => run.title),
      cursor: (n) => { run.cursors.push(n == null ? 0 : +n); return `\uE010${n == null ? 0 : +n}\uE011`; },
      rename: A(async (s) => { if (s == null || s === '') return; run.title = String(s).replace(/[\\/:]/g, '-').trim(); }),
      move: A(async (p) => { const parts = String(p).replace(/^\//, '').split('/'); run.title = parts.pop() || run.title; run.path = parts.filter(Boolean); }),
      creation_date: (f = 'YYYY-MM-DD HH:mm') => obMoment(run.date, f),
      last_modified_date: (f = 'YYYY-MM-DD HH:mm') => obMoment(run.date, f),
      folder: (rel = false) => (rel ? run.path.join('/') : run.path[run.path.length - 1] || ''),
      path: (rel = false) => [...(rel ? run.path : run.path), run.title + '.md'].join('/'),
      tags: G(() => []),
      content: G(() => ''),
      selection: () => '',
      exists: A(async (p) => !!obResolve(String(p).replace(/\.md$/, ''))),
      include: A(async (link) => { const m = /^\[\[([^\]|#]+)/.exec(String(link)), to = m && obResolve(m[1]); if (!to || !N[to].md) throw new Error(`tp.file.include: non trovo ${link}`); if (run.depth > 4) throw new Error('tp.file.include: troppi modelli uno dentro l\'altro'); return (await tpRender(N[to].md, { ...run, depth: run.depth + 1, cursors: [] })).out; }),
    },
    frontmatter: {},
    system: {
      prompt: A((text, def = '', thr = false, multi = false) => tpAsk({ kind: 'prompt', text: String(text ?? ''), def: def == null ? '' : String(def), multi, run, thr })),
      suggester: A(async (labels, items, thr = false, ph = '', limit) => { const l = []; if (typeof labels === 'function') for (const x of items) l.push(await tpCall(labels, x)); else l.push(...labels); return tpAsk({ kind: 'pick', labels: l.map(tpStr), items, ph: String(ph || ''), limit, run, thr }); }),
      clipboard: A(async () => { run.notes.add('tp.system.clipboard: qui il simulatore non legge gli appunti, Fub sì'); return ''; }),
    },
    config: { template_file: { basename: run.tplName }, target_file: { basename: run.title }, run_mode: run.mode },
    web: { daily_quote: noWeb('tp.web.daily_quote'), random_picture: noWeb('tp.web.random_picture'), request: noWeb('tp.web.request') },
  };
}
/* le domande del modello: la finestrella di Fub, non quella di Obsidian */
function tpAsk(q) {
  return new Promise((resolve, reject) => {
    const r = q.run, step = ++r.asked, pick = q.kind === 'pick';
    const list = pick ? q.labels.map((l, k) => `<button type="button" class="ob-ask-o" role="option" data-ob-ask-o="${k}"${k === 0 ? ' aria-selected="true"' : ''}>${esc(l)}</button>`).join('') : '';
    const body = `<div class="ob-dlg-h">${ic('template', 16)}<span>${esc(r.tplName)}</span><small>domanda ${step}</small></div>
      <label class="ob-ask-q" for="ob-ask-in">${esc(pick ? (q.ph || 'Scegli') : q.text || 'Scrivi')}</label>
      ${pick ? `<input id="ob-ask-in" class="ob-in" autocomplete="off" placeholder="Filtra" aria-controls="ob-ask-l"><div id="ob-ask-l" class="ob-ask-l" role="listbox" aria-label="${esc(q.ph || 'Scelte')}">${list}</div>` : q.multi ? `<textarea id="ob-ask-in" class="ob-in" rows="4">${esc(q.def)}</textarea>` : `<input id="ob-ask-in" class="ob-in" autocomplete="off" value="${esc(q.def)}">`}
      <div class="ob-dlg-f"><span class="ob-dlg-note">${esc(q.escNote || 'Esc annulla la nota')}</span><button type="button" data-ob-dlg="no">Annulla</button><button type="button" class="ob-pri-btn" data-ob-dlg="ok">${pick ? 'Scegli' : 'Continua'}</button></div>`;
    let sel = 0;
    const vis = () => $$('.ob-ask-o', OB_DLG.el).filter((b) => !b.hidden);
    const mark = () => { const v = vis(); sel = Math.max(0, Math.min(sel, v.length - 1)); $$('.ob-ask-o', OB_DLG.el).forEach((b) => b.setAttribute('aria-selected', 'false')); if (v[sel]) { v[sel].setAttribute('aria-selected', 'true'); v[sel].scrollIntoView({ block: 'nearest' }); } };
    const done = (k) => { const v = $('#ob-ask-in', OB_DLG.el).value; obDlgClose(); resolve(pick ? q.items[k] : v); };
    obDlgOpen(body, {
      label: `${r.tplName}: ${pick ? q.ph || 'scegli' : q.text}`, cls: 'ob-ask',
      onCancel: () => { if (q.thr || setGet('ob.tpcancel') !== 'campo') reject(Object.assign(new Error('annullato'), { cancel: true })); else resolve(null); },
      onKey: (e) => {
        if (pick && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); sel += e.key === 'ArrowDown' ? 1 : -1; mark(); return; }
        if (e.key === 'Enter' && !(q.multi && !e.ctrlKey)) { e.preventDefault(); if (pick) { const b = vis()[sel]; if (b) done(+b.dataset.obAskO); } else done(); }
      },
    });
    const inp = $('#ob-ask-in', OB_DLG.el); inp.focus(); if (!pick) inp.select();
    if (pick) {
      inp.addEventListener('input', () => { const s = inp.value.toLowerCase(); $$('.ob-ask-o', OB_DLG.el).forEach((b) => { b.hidden = !b.textContent.toLowerCase().includes(s); }); sel = 0; mark(); });
      OB_DLG.el.addEventListener('click', (e) => { const b = e.target.closest('[data-ob-ask-o]'); if (b) done(+b.dataset.obAskO); });
    }
    OB_DLG.el.addEventListener('click', (e) => { if (e.target.closest('[data-ob-dlg="no"]')) { obDlgClose(true); return; } const b = e.target.closest('[data-ob-dlg="ok"]'); if (!b) return; if (pick) { const v = vis()[sel]; if (v) done(+v.dataset.obAskO); } else done(); });
  });
}

/* ——— i tag di un modello: dove sono, che tipo, quanto spazio tolgono ——— */
function tpTags(md) {
  const out = []; let k = 0;
  for (;;) {
    const a = md.indexOf('<%', k); if (a < 0) { out.push({ text: md.slice(k) }); break; }
    const b = md.indexOf('%>', a + 2); if (b < 0) { out.push({ text: md.slice(k) }); break; }
    let inner = md.slice(a + 2, b), trimL = '', trimR = '', kind = '=';
    if (inner[0] === '-' || inner[0] === '_') { trimL = inner[0]; inner = inner.slice(1); }
    if (inner[0] === '*' || inner[0] === '+') { kind = inner[0] === '*' ? '*' : '='; inner = inner.slice(1); }
    if (!trimL && (inner[0] === '-' || inner[0] === '_')) { trimL = inner[0]; inner = inner.slice(1); }
    if (inner.endsWith('-') || inner.endsWith('_')) { trimR = inner.slice(-1); inner = inner.slice(0, -1); }
    out.push({ text: md.slice(k, a) }, { kind, code: inner, trimL, trimR, raw: md.slice(a, b + 2) });
    k = b + 2;
  }
  return out;
}
/* i segnaposto dei Modelli di Obsidian e delle note del giorno: {{date}}, {{time}}, {{title}}, {{date+1d:FMT}}, {{yesterday}} */
function obCorePlaceholders(md, run) {
  const tc = OBS.cfg.templates;
  return md.replace(/{{\s*(date|time)\s*(?:([+-]\d+)([yqmwdhs]))?\s*(?::(.+?))?}}/gi, (m, what, n, u, f) => {
    let iso = run.date; if (n) iso = u === 'd' ? addDays(iso, +n) : u === 'w' ? addDays(iso, 7 * n) : u === 'm' ? tkAddMonths(iso, +n) : u === 'y' ? tkAddMonths(iso, 12 * n) : iso;
    return obMoment(iso, (f || (what.toLowerCase() === 'time' ? tc.timeFormat : run.daily ? OBS.cfg['daily-notes'].format : tc.dateFormat)).trim());
  }).replace(/{{\s*title\s*}}/gi, run.title).replace(/{{\s*yesterday\s*}}/gi, obMoment(addDays(run.date, -1), OBS.cfg['daily-notes'].format)).replace(/{{\s*tomorrow\s*}}/gi, obMoment(addDays(run.date, 1), OBS.cfg['daily-notes'].format));
}
/* eseguire un modello: il testo che esce, i pezzi lasciati com'erano, le domande annullate */
async function tpRender(md, run) {
  const parts = tpTags(obCorePlaceholders(md, run)), env = { v: { tp: tpModule(run), moment: (s, f) => obMomentObj(s ? obMomentParse(tpStr(s), f) || run.date : run.date), tR: '' }, up: null };
  let out = '', left = 0, leftWhy = [];
  const trimEndOut = (how) => { out = how === '_' ? out.replace(/\s+$/, '') : out.replace(/\r?\n$/, ''); };
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    if (p.text !== undefined) {
      let t = p.text; const prev = parts[k - 1];
      if (prev && prev.trimR === '_') t = t.replace(/^\s+/, ''); else if (prev && prev.trimR === '-') t = t.replace(/^\r?\n/, '');
      out += t; continue;
    }
    if (p.trimL) trimEndOut(p.trimL);
    try {
      const ast = tpParse(p.code);
      if (p.kind === '*') { env.v.tR = out; for (const s of ast.body) { const r = await tpRun(s, env); if (r instanceof TpRet) break; } out = tpStr(env.v.tR); }
      else { if (ast.body.length !== 1 || ast.body[0][0] !== 'ex') throw new Error('in <% %> va una sola espressione'); out += tpStr(await tpEval(ast.body[0][1], env)); }
    } catch (e) {
      if (e.cancel) throw e;
      out += p.raw; left++; leftWhy.push(e.message);
    }
  }
  return { out, left, why: leftWhy };
}

/* ——— creare una nota da un modello ——— */
const tpTemplates = () => obNoteIds().filter(obIsTpl).sort((a, b) => N[a].t.localeCompare(N[b].t, 'it'));
/* la cartella dei modelli: quella di Templater, poi quella dei Modelli di Obsidian, di serie «Modelli» */
const tpFolderName = () => OBS.cfg['templater-obsidian'].templates_folder || (OBS.cfg.templates || {}).folder || 'Modelli';
/* la cartella dove nasce la nota di un modello: quella che lo usa come modello di cartella, se c'è */
const tpFolderOf = (tpl) => { const f = (OBS.cfg['templater-obsidian'].folder_templates || []).find((x) => obResolve(x.template.replace(/\.md$/, '')) === tpl); return f ? f.folder : ''; };
function tpNewFrom(tpl) { const f = tpFolderOf(tpl); obNewFromTemplate(tpl, { path: f ? f.split('/') : [] }); }
function obFolderTpl(path) {   /* il modello della cartella, o di una cartella che la contiene (come Templater) */
  const c = OBS.cfg['templater-obsidian']; if (!c.enable_folder_templates || !c.trigger_on_file_creation) return null;
  for (let p = [...(path || [])]; p.length; p.pop()) { const m = c.folder_templates.find((f) => f.folder === p.join('/')); if (m) return obResolve(m.template.replace(/\.md$/, '')); }
  return null;
}
function obUnique(title, path) {
  const taken = (t) => notes().some((x) => N[x].t === t && (N[x].path || []).join('/') === path.join('/'));
  if (!taken(title)) return title; let k = 1; while (taken(`${title} ${k}`)) k++; return `${title} ${k}`;
}
let OB_SEQ = 0;
async function obNewFromTemplate(tpl, o = {}) {
  const id = o.id || `ob-n${++OB_SEQ}`, run = { date: o.date || TODAY, title: o.title || 'Senza titolo', path: [...(o.path || [])], tplName: N[tpl].t, mode: o.mode || 'create', cursors: [], asked: 0, depth: 0, notes: new Set(), daily: !!o.daily };
  let r;
  /* tp.config.active_file: la nota che avevi davanti quando hai scelto il modello */
  const act = FOCUS && FOCUS.kind === 'static' && N[FOCUS.active] && N[FOCUS.active].ob && !N[FOCUS.active].js && !N[FOCUS.active].base ? FOCUS.active : null;
  try { r = await scTplRender(tpl, run, { thisId: act }); }   /* il codice che il piccolo interprete non sa fare va nella scatola (obs-script-run.js) */
  catch (e) { if (e.cancel) { toast(`Nota non creata: hai annullato le domande di <b>${esc(N[tpl].t)}</b>.`); return null; } throw e; }
  if (!r) return null;
  /* il cursore: Templater ci porta il primo, poi gli altri con Alt Invio; Fub lo segna e ci scorre */
  let md = r.out, cur = null;
  const L = obLines(md); L.forEach((ln, i) => { if (cur == null && /\uE010\d+\uE011/.test(ln)) cur = i; });
  md = md.replace(/\uE010\d+\uE011/g, '');
  const title = o.daily ? run.title : obUnique(run.title, run.path);
  N[id] = { t: title, e: o.e || '📄', w: 0, ob: true, md, path: run.path, dir: run.path[0] || '', ctime: TODAY, ...(o.daily ? { date: run.date } : {}), fromTpl: tpl };
  OBS.orig[id] = md;
  if (cur != null) N[id].obCursor = cur;
  const d = run.path.length && findDir(run.path.join('/')); if (d) { d[2].push(id); if (o.daily) d[2].sort((a, b) => N[a].t.localeCompare(N[b].t)); } else ROOT.push(id);
  obChanged(id);
  const why = [...r.why, ...run.notes];
  if (r.left) obWarn(`${esc(N[tpl].t)}: ${r.left === 1 ? 'un pezzo di codice è rimasto' : `${r.left} pezzi di codice sono rimasti`} nella nota così com'erano (${esc(r.why[0])}).`, id);
  if (o.beside) openBeside(id, o.from); else show(id);
  renderSide(true);
  toast(`<b>${esc(title)}</b> nata dal modello <b>${esc(N[tpl].t)}</b>${run.asked ? `, con ${run.asked === 1 ? 'una risposta' : `${run.asked} risposte`}` : ''}${r.left ? `. ${r.left === 1 ? 'Un pezzo di codice è rimasto' : `${r.left} pezzi di codice sono rimasti`} com'era` : ''}.${why.length ? `<br><small>${why.map(esc).join('<br>')}</small>` : ''}`, { action: 'Mostra', run: () => reveal(id), valid: () => isNote(id), log: true });
  if (cur != null) setTimeout(() => obFlashLine(id, cur), reduced() ? 0 : 260);
  return id;
}
/* un modello nuovo: un file Markdown vuoto nella cartella dei modelli, aperto nel sorgente (lì si scrivono i {{…}} e il codice) */
function tpNewTemplate() {
  const path = tpFolderName().split('/'), id = `ob-n${++OB_SEQ}`, title = obUnique('Nuovo modello', path);
  N[id] = { t: title, e: '📄', w: 0, ob: true, md: '', path, dir: path[0], ctime: TODAY }; OBS.orig[id] = '';
  const d = findDir(path.join('/')); if (d) d[2].push(id); else ROOT.push(id);
  obChanged(id); show(id); renderSide(true);
  const p = PANES.find((x) => x.kind === 'static' && x.active === id); if (p) setMode(p, 'sorgente');
}
/* la nota del giorno, col modello indicato nelle impostazioni di Obsidian */
const obDailyTpl = () => { const t = OBS.cfg['daily-notes'].template; return t ? obResolve(t) : null; };
async function obNewDaily(iso) {
  const tpl = obDailyTpl(), dn = OBS.cfg['daily-notes'];
  const id = await obNewFromTemplate(tpl, { id: 'd' + iso.replace(/-/g, ''), date: iso, title: obMoment(iso, dn.format), path: dn.folder ? dn.folder.split('/') : [], daily: true, e: '📅' });
  if (id) CAL.sel = iso;
  return id;
}
/* scorre fino a una riga e la fa brillare un momento */
function obFlashLine(id, line) {
  const p = PANES.find((q) => q.active === id && q.kind === 'static'); if (!p) return;
  const els = $$('[data-ob-line]', p.scroll).filter((e) => +e.dataset.obLine <= line); const el = els[els.length - 1]; if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); el.classList.add('ob-here'); setTimeout(() => el.classList.remove('ob-here'), 1400);
}

/* ——— la pagina di un modello: i tag diventano etichette che dicono che cosa faranno ——— */
function tpDescribe(code, kind) {
  let ast; try { ast = tpParse(code); } catch { return { it: 'codice', ico: 'code' }; }
  const str = (n) => (n && n[0] === 'lit' ? n[1] : null);
  const call = (n) => (n && n[0] === 'await' ? call(n[1]) : n && n[0] === 'call' ? [tpName(n[1]), n[2]] : null);
  const one = (n) => {
    const c = call(n);
    if (c) {
      const [f, a] = c;
      if (f === 'tp.date.now') { const off = str(a[1]); return { it: off ? `${off > 0 ? 'fra' : ''} ${Math.abs(off)} ${Math.abs(off) === 1 ? 'giorno' : 'giorni'}${off < 0 ? ' fa' : ''}`.trim() : 'oggi', ex: obMoment(obShift(TODAY, off), str(a[0]) || 'YYYY-MM-DD'), ico: 'calendar' }; }
      if (f === 'tp.date.tomorrow') return { it: 'domani', ex: obMoment(addDays(TODAY, 1), str(a[0]) || 'YYYY-MM-DD'), ico: 'calendar' };
      if (f === 'tp.date.yesterday') return { it: 'ieri', ex: obMoment(addDays(TODAY, -1), str(a[0]) || 'YYYY-MM-DD'), ico: 'calendar' };
      if (f === 'tp.date.weekday') return { it: `${OB_GG[((+str(a[1]) || 0) + 1) % 7]} di questa settimana`, ico: 'calendar' };
      if (f === 'tp.file.cursor') return { it: 'qui il cursore', ico: 'cursor', cur: true };
      if (f === 'tp.system.prompt') return { it: `chiede «${str(a[0]) || '…'}»`, ico: 'help' };
      if (f === 'tp.system.suggester') { const l = a[0] && a[0][0] === 'arr' ? a[0][1].map(str).filter((x) => x != null) : []; return { it: l.length ? `fa scegliere: ${l.join(', ')}` : 'fa scegliere', ico: 'list-b' }; }
      if (f === 'tp.file.rename') return { it: 'dà il nome alla nota', ico: 'pencil' };
      if (f === 'tp.file.move') return { it: 'sposta la nota', ico: 'folder' };
      if (f === 'tp.file.include') return { it: `include ${str(a[0]) || 'un modello'}`, ico: 'link' };
      if (f.startsWith('tp.web.')) return { it: 'chiede a internet (gradino «Vault e internet»)', ico: 'code' };
      if (f.startsWith('tp.user.')) return { it: `script personale ${f.slice(8)}`, ico: 'code' };
      return { it: f.replace(/^tp\./, ''), ico: 'code' };
    }
    if (n && n[0] === 'mem' && tpName(n) === 'tp.file.title') return { it: 'titolo della nota', ico: 'type' };
    if (n && n[0] === 'id') return { it: n[1], ico: 'text', v: true };
    if (n && n[0] === 'cond') return { it: 'secondo la risposta', ico: 'branch' };
    return { it: 'codice', ico: 'code' };
  };
  if (kind === '=') return ast.body.length === 1 && ast.body[0][0] === 'ex' ? one(ast.body[0][1]) : { it: 'codice', ico: 'code' };
  /* un blocco che esegue: i passi, uno per riga */
  return { steps: ast.body.filter((s) => s[0] !== 'nop').map((s) => { if (s[0] === 'let') { const d = one(s[1][0][1]); return { ...d, it: `${d.it} → ${s[1][0][0]}` }; } if (s[0] === 'ex') return one(s[1]); if (s[0] === 'set' && s[1] === 'tR') return { it: 'scrive nella nota', ico: 'pencil' }; if (s[0] === 'if') return { it: 'se…, allora…', ico: 'branch' }; return { it: 'codice', ico: 'code' }; }) };
}
function tpChip(d, raw) { return `<span class="ob-tp${d.bad ? ' ob-tp-bad' : ''}${d.v ? ' ob-tp-v' : ''}" data-tip="${esc(raw)}">${ic(d.ico, 13)}<span>${esc(d.it)}</span>${d.ex ? `<small>${esc(d.ex)}</small>` : ''}</span>`; }
function tpPage(id) {
  const n = N[id], md = n.md || '', core = !/<%/.test(md), parts = tpTags(md), chips = [];
  let text = '', lead = '';
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    if (p.text !== undefined) { let t = p.text; const prev = parts[k - 1]; if (prev && prev.trimR === '_') t = t.replace(/^\s+/, ''); else if (prev && prev.trimR === '-') t = t.replace(/^\r?\n/, ''); text += t; continue; }
    if (p.trimL === '_') text = text.replace(/\s+$/, ''); else if (p.trimL === '-') text = text.replace(/\r?\n$/, '');
    const d = tpDescribe(p.code, p.kind);
    if (p.kind === '*') {
      const html = `<div class="ob-tp-run" data-tip="${esc(p.raw)}"><div class="ob-tp-run-h">${ic('play', 13)}Prima di scrivere, il modello:</div><ol>${(d.steps || []).map((s) => `<li>${tpChip(s, p.raw)}</li>`).join('')}</ol></div>`;
      if (!text.trim()) { lead += html; continue; }   /* il blocco iniziale va sopra le proprietà */
      chips.push(html); text += `\uE002${chips.length - 1}\uE003`;
    } else { chips.push(tpChip(d, p.raw)); text += `\uE002${chips.length - 1}\uE003`; }
  }
  /* i segnaposto dei Modelli di Obsidian */
  text = text.replace(/{{\s*(date|time|title|yesterday|tomorrow)\s*(?:([+-]\d+)([yqmwdhs]))?\s*(?::(.+?))?}}/gi, (m, w, nn, u, f) => { const ex = w === 'title' ? '' : obCorePlaceholders(m, { date: TODAY, title: '', daily: obDailyTpl() === id }); chips.push(tpChip({ it: { date: 'la data', time: "l'ora", title: 'il titolo', yesterday: 'ieri', tomorrow: 'domani' }[w.toLowerCase()], ex, ico: w === 'title' ? 'type' : 'calendar' }, m)); return `\uE002${chips.length - 1}\uE003`; });
  const f = obFm(text), back = (h) => h.replace(/\uE002(\d+)\uE003/g, (m, k) => chips[+k]);
  const blocks = back(obRender(f.L.slice(f.from), f.from, id, { h1: false, tpl: true })).replace(/ data-ob-tk="[^"]*"/g, ' disabled');
  const used = Object.entries(OBS.cfg['templater-obsidian'].folder_templates).filter(([, x]) => obResolve(x.template.replace(/\.md$/, '')) === id).map(([, x]) => x.folder);
  const isDaily = obDailyTpl() === id;
  const banner = `<div class="ob-tp-lead"><div class="ob-tp-lead-t">${ic('template', 16)}<b>${core ? 'Modello di Obsidian' : 'Modello di Templater'}</b><span>${core ? 'I segnaposto diventano la data, l\'ora e il titolo quando lo usi.' : 'Le etichette sono codice di Templater: parte quando usi il modello, e qui dicono che cosa farà. Il codice com\'è scritto sta nella vista Sorgente.'}</span></div><div class="ob-tp-lead-a"><button type="button" class="ob-pri-btn" data-ob-tpl="${id}">${ic('plus', 14)}Nuova nota da questo modello</button><button type="button" class="ob-tp-src" data-ob-src="${id}">${ic('code', 14)}Vedi il codice</button>${used.length ? `<span class="ob-tp-use">${ic('folder', 13)}Parte da solo nelle note nuove di <b>${used.map(esc).join(', ')}</b></span>` : ''}${isDaily ? `<span class="ob-tp-use">${ic('calendar', 13)}È il modello delle note del giorno</span>` : ''}</div></div>`;
  return obPageShell(id, back(obProps(f.data)), blocks, { what: core ? 'Modello di Obsidian' : 'Modello di Templater', lead: banner + lead, cls: 'ob-tpl' });
}
