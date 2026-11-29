/* ——— il foglio di calcolo: celle, formule, formati (qui non c'è niente di grafico) ———
   In Fub il calcolo è del motore vero (editors/grid/engine.ts). Qui c'è un piccolo interprete, quanto basta perché
   il prototipo si usi davvero: si scrive una formula e il foglio la calcola.
   · Una cella è { v: valore, f: formula senza «=», s: stile, cm: commento, k: valore salvato nel file }.
   · I nomi delle funzioni sono in italiano, gli argomenti si separano col punto e virgola, i decimali con la
     virgola: è un'ipotesi del simulatore, non una cosa letta nel motore.
   · Un errore è { e: '#DIV/0!' }. Una funzione che l'interprete non conosce lascia il valore salvato nel file,
     e la cella lo dice («non aggiornata»). */
const XL_COLS = 26, XL_ROWS = 200, XL_CW = 92, XL_RH = 24;
const xlK = (r, c) => r * 32 + c, xlKR = (k) => k >> 5, xlKC = (k) => k & 31;
const xlCol = (c) => String.fromCharCode(65 + c);
const xlColIx = (s) => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const xlA1 = (r, c) => `${xlCol(c)}${r + 1}`;
const xlErr = (e) => ({ e }), xlIsErr = (v) => v !== null && typeof v === 'object' && 'e' in v;
const xlNorm = (a) => ({ r1: Math.min(a.r, a.r2), c1: Math.min(a.c, a.c2), r2: Math.max(a.r, a.r2), c2: Math.max(a.c, a.c2) });
const xlRangeName = (a) => (a.r1 === a.r2 && a.c1 === a.c2 ? xlA1(a.r1, a.c1) : `${xlA1(a.r1, a.c1)}:${xlA1(a.r2, a.c2)}`);
/* le date sono numeri: i giorni dal 30 dicembre 1899, come in ogni foglio di calcolo */
const xlSerial = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / 864e5) + 25569;
const xlDate = (n) => new Date((Math.floor(n) - 25569) * 864e5);
const xlDateText = (n) => { const d = xlDate(n); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };
const xlToday = () => { const [y, m, d] = TODAY.split('-').map(Number); return xlSerial(y, m, d); };

/* ——— come si mostra un valore ——— */
const xlNum = (v, dec, grp) => v.toLocaleString('it-IT', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: grp ? 'always' : false });
const xlGen = (v) => { const a = Math.abs(v); return a !== 0 && (a >= 1e11 || a < 1e-7) ? v.toExponential(4).replace('.', ',').toUpperCase() : Number(v.toPrecision(10)).toLocaleString('it-IT', { maximumFractionDigits: 9, useGrouping: false }); };
const XL_FMT = [['gen', 'Generale', '1234,5'], ['num', 'Numero', '1.234,50'], ['cur', 'Valuta', '1.234,50 €'], ['pct', 'Percentuale', '12%'], ['date', 'Data in cifre', '21/03/2027'], ['txt', 'Testo', 'così com\'è']];
/* → [testo, allineamento naturale, tipo] */
function xlShow(v, s) {
  if (v === null || v === undefined || v === '') return ['', 'left', ''];
  if (xlIsErr(v)) return [v.e, 'center', 'err'];
  if (typeof v === 'boolean') return [v ? 'VERO' : 'FALSO', 'center', 'bool'];
  if (typeof v === 'string') return [v, 'left', 'str'];
  const f = (s && s.fmt) || 'gen', d = s ? s.dec : undefined;
  return [f === 'num' ? xlNum(v, d ?? 2, true) : f === 'cur' ? `${xlNum(v, d ?? 2, true)} €` : f === 'pct' ? `${xlNum(v * 100, d ?? 0, false)}%` : f === 'date' ? xlDateText(v) : d !== undefined ? xlNum(v, d, false) : xlGen(v), f === 'txt' ? 'left' : 'right', 'num'];
}
/* ciò che si scrive in una cella → { v } oppure { f }, col formato che la scrittura lascia capire */
function xlParseEntry(text) {
  const t = text.trim(); if (t === '') return { v: null };
  if (t[0] === '=' && t.length > 1) return { f: xlTidyF(t.slice(1)) };
  if (t[0] === '\'') return { v: t.slice(1), fmt: 'txt' };
  const NUM = '-?(?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(?:,\\d+)?', n = (s) => Number(s.replace(/\./g, '').replace(',', '.')); let m;
  if (new RegExp(`^${NUM}$`).test(t)) return { v: n(t) };
  if ((m = new RegExp(`^(${NUM})\\s*%$`).exec(t))) return { v: n(m[1]) / 100, fmt: 'pct', dec: (m[1].split(',')[1] || '').length };
  if ((m = new RegExp(`^(?:€\\s*(${NUM})|(${NUM})\\s*€)$`).exec(t))) return { v: n(m[1] || m[2]), fmt: 'cur' };
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t)) && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return { v: xlSerial(+m[3], +m[2], +m[1]), fmt: 'date' };
  if (/^(vero|falso)$/i.test(t)) return { v: t.toLowerCase() === 'vero' };
  return { v: text };
}
/* ciò che si rilegge quando la cella si riapre per scriverci */
function xlEditText(cell) {
  if (!cell) return ''; if (cell.f !== undefined) return `=${cell.f}`; const v = cell.v, s = cell.s || {};
  return v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'VERO' : 'FALSO') : typeof v === 'string' ? v : s.fmt === 'date' ? xlDateText(v) : s.fmt === 'pct' ? `${xlGen(v * 100)}%` : xlGen(v);
}

/* ——— i riferimenti dentro una formula: si riscrivono quando la formula si copia o il foglio cambia forma ——— */
const XL_REFS = /("(?:[^"]|"")*")|(?<![\w.À-ÿ])((?:'[^']+'|[A-Za-zÀ-ÿ_][\wÀ-ÿ.]*)!)?(\$?)([A-Za-z]{1,2})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,2})(\$?)(\d+))?(?![\w.(À-ÿ])/g;
/* come la si è scritta → come si tiene: riferimenti e nomi di funzione in maiuscolo */
const xlTidyF = (f) => f.replace(XL_REFS, (m, s, sh) => (s ? m : (sh || '') + m.slice((sh || '').length).toUpperCase())).replace(/("(?:[^"]|"")*")|([A-Za-zÀ-ÿ_][\wÀ-ÿ.]*)(?=\s*\()|\b(vero|falso)\b/gi, (m, s) => (s ? m : m.toUpperCase()));
/* una formula copiata più in là: i riferimenti senza dollaro la seguono */
function xlShift(f, dr, dc) {
  const one = (ac, col, ar, row) => { const c = xlColIx(col) + (ac ? 0 : dc), r = Number(row) - 1 + (ar ? 0 : dr); return c < 0 || c >= XL_COLS || r < 0 || r >= XL_ROWS ? null : `${ac}${xlCol(c)}${ar}${r + 1}`; };
  return f.replace(XL_REFS, (m, s, sh, a1, c1, a2, r1, a3, c2, a4, r2) => { if (s) return m; const x = one(a1, c1, a2, r1), y = c2 ? one(a3, c2, a4, r2) : ''; return x === null || y === null ? '#RIF!' : `${sh || ''}${x}${c2 ? ':' + y : ''}`; });
}
/* righe o colonne aggiunte (n > 0) o tolte (n < 0) da `at`: chi le guardava le segue; chi guardava solo ciò che è sparito resta senza riferimento */
function xlMoved(f, mine, kind, at, n) {
  const pt = (i, end) => (n > 0 ? (i >= at ? i + n : i) : i >= at - n ? i + n : i >= at ? (end ? at - 1 : at) : i);
  return f.replace(XL_REFS, (m, s, sh, a1, c1, a2, r1, a3, c2, a4, r2) => {
    if (s || !mine(sh ? sh.slice(0, -1).replace(/^'|'$/g, '') : null)) return m;
    let ca = xlColIx(c1), ra = Number(r1) - 1, cb = c2 ? xlColIx(c2) : ca, rb = c2 ? Number(r2) - 1 : ra;
    if (kind === 'row') { if (n < 0 && ra >= at && rb < at - n) return '#RIF!'; ra = pt(ra, false); rb = pt(rb, true); } else { if (n < 0 && ca >= at && cb < at - n) return '#RIF!'; ca = pt(ca, false); cb = pt(cb, true); }
    if (rb >= XL_ROWS || cb >= XL_COLS || rb < ra || cb < ca) return '#RIF!';
    return `${sh || ''}${a1}${xlCol(ca)}${a2}${ra + 1}${c2 ? `:${a3}${xlCol(cb)}${a4}${rb + 1}` : ''}`;
  });
}
/* i riferimenti di una formula, per colorarli mentre la si scrive: [da, a, foglio, r1, c1, r2, c2] */
function xlRefsOf(f) {
  const out = []; XL_REFS.lastIndex = 0;
  for (let m = XL_REFS.exec(f); m; m = XL_REFS.exec(f)) { if (m[1]) continue; const r1 = Number(m[6]) - 1, c1 = xlColIx(m[4]), r2 = m[8] ? Number(m[10]) - 1 : r1, c2 = m[8] ? xlColIx(m[8]) : c1; out.push([m.index, m.index + m[0].length, m[2] ? m[2].slice(0, -1).replace(/^'|'$/g, '') : null, Math.min(r1, r2), Math.min(c1, c2), Math.max(r1, r2), Math.max(c1, c2)]); }
  return out;
}

/* ——— la formula: dal testo all'albero ——— */
const XL_AST = new Map();
function xlParse(src) {
  if (XL_AST.has(src)) return XL_AST.get(src);
  const toks = [], RE_REF = /^(?:(?:'([^']+)'|([A-Za-zÀ-ÿ_][\wÀ-ÿ.]*))!)?\$?([A-Za-z]{1,2})\$?(\d+)(?::\$?([A-Za-z]{1,2})\$?(\d+))?(?![\w.(À-ÿ])/;
  for (let i = 0; i < src.length;) {
    const rest = src.slice(i); let m;
    if (rest[0] === ' ') { i++; continue; }
    if ((m = /^"((?:[^"]|"")*)"/.exec(rest))) toks.push(['str', m[1].replace(/""/g, '"')]);
    else if ((m = /^#[A-Z\/0-9]+[!?]/.exec(rest))) toks.push(['err', m[0]]);
    else if ((m = RE_REF.exec(rest))) toks.push(['ref', m[1] || m[2] || null, Number(m[4]) - 1, xlColIx(m[3]), m[5] ? Number(m[6]) - 1 : -1, m[5] ? xlColIx(m[5]) : -1]);
    else if ((m = /^\d+(?:,\d+)?(?:[eE][+-]?\d+)?/.exec(rest))) toks.push(['num', Number(m[0].replace(',', '.'))]);
    else if ((m = /^[A-Za-zÀ-ÿ_][\wÀ-ÿ.]*/.exec(rest))) toks.push(['id', m[0].toUpperCase()]);
    else if ((m = /^(?:<=|>=|<>|[-+*\/^&=<>();%])/.exec(rest))) toks.push(['op', m[0]]);
    else { toks.length = 0; toks.push(['bad']); break; }
    i += m[0].length;
  }
  let p = 0; const isOp = (...o) => toks[p] && toks[p][0] === 'op' && o.includes(toks[p][1]), bad = () => { throw new Error('formula'); };
  const bin = (next, ...ops) => () => { let a = next(); while (isOp(...ops)) { const o = toks[p++][1]; a = ['op', o, a, next()]; } return a; };
  const atom = () => {
    const t = toks[p++]; if (!t) bad();
    if (t[0] === 'num' || t[0] === 'str' || t[0] === 'ref' || t[0] === 'err') return t;
    if (t[0] === 'id') { if (!isOp('(')) return t[1] === 'VERO' || t[1] === 'FALSO' ? ['bool', t[1] === 'VERO'] : ['name', t[1]]; p++; const args = []; if (isOp(')')) { p++; return ['fn', t[1], args]; } for (;;) { args.push(cmp()); if (isOp(';')) { p++; continue; } if (isOp(')')) { p++; return ['fn', t[1], args]; } bad(); } }
    if (t[0] === 'op' && t[1] === '(') { const a = cmp(); if (!isOp(')')) bad(); p++; return a; }
    return bad();
  };
  const post = () => { let a = atom(); while (isOp('%')) { p++; a = ['pct', a]; } return a; };
  const una = () => { if (isOp('-')) { p++; return ['neg', una()]; } if (isOp('+')) { p++; return una(); } return post(); };
  const cmp = bin(bin(bin(bin(bin(una, '^'), '*', '/'), '+', '-'), '&'), '=', '<', '>', '<=', '>=', '<>');
  let ast; try { ast = cmp(); if (p < toks.length) bad(); } catch (e) { ast = ['bad']; }
  XL_AST.set(src, ast); return ast;
}

/* ——— le funzioni: [argomenti, che cosa fa, gruppo, come si calcola] ———
   f(nodi, ev, flat, num): ev valuta un nodo a un valore solo, flat a tutti i valori di un intervallo */
const xlNums = (nodes, ev, flat, num) => { const out = []; for (const n of nodes) { if (n[0] === 'ref' && n[4] >= 0) { for (const v of flat(n)) { if (xlIsErr(v)) return v; if (typeof v === 'number') out.push(v); } } else { const v = num(ev(n)); if (xlIsErr(v)) return v; out.push(v); } } return out; };
const xlAgg = (fn, empty) => (a, ev, flat, num) => { const l = xlNums(a, ev, flat, num); return xlIsErr(l) ? l : l.length ? fn(l) : empty; };
const xlN1 = (fn) => (a, ev, flat, num) => { if (!a.length) return xlErr('#VALORE!'); const l = a.map((n) => num(ev(n))), bad = l.find(xlIsErr); if (bad) return bad; const r = fn(...l); return typeof r === 'number' && !Number.isFinite(r) ? xlErr('#NUM!') : r; };
const xlS1 = (fn) => (a, ev) => { const l = a.map((n) => ev(n)), bad = l.find(xlIsErr); return bad || fn(...l.map((v, i) => (i === 0 ? (v === null ? '' : typeof v === 'number' ? xlGen(v) : String(v)) : v))); };
const xlTruth = (v) => (xlIsErr(v) ? v : typeof v === 'string' ? (/^vero$/i.test(v) ? true : /^falso$/i.test(v) ? false : xlErr('#VALORE!')) : !!v);
function xlCrit(c) {
  if (typeof c !== 'string') return (v) => v === c;
  const m = /^(<=|>=|<>|=|<|>)(.*)$/.exec(c), o = m ? m[1] : '=', raw = (m ? m[2] : c).trim(), n = /^-?\d+(,\d+)?$/.test(raw) ? Number(raw.replace(',', '.')) : null, t = raw.toLowerCase();
  return (v) => { if (n !== null) return typeof v !== 'number' ? o === '<>' : o === '=' ? v === n : o === '<>' ? v !== n : o === '<' ? v < n : o === '>' ? v > n : o === '<=' ? v <= n : v >= n; const s = v === null ? '' : String(v).toLowerCase(); return o === '<>' ? s !== t : o === '=' && s === t; };
}
const xlIf = (count) => (a, ev, flat) => { if (a.length < 2 || a[0][0] !== 'ref') return xlErr('#VALORE!'); const test = flat(a[0]), c = ev(a[1]); if (xlIsErr(c)) return c; const hit = xlCrit(c), sum = a[2] ? flat(a[2]) : test; let n = 0; test.forEach((v, i) => { if (hit(v)) n += count ? 1 : typeof sum[i] === 'number' ? sum[i] : 0; }); return n; };
const XL_FN = {
  SOMMA: ['num1; [num2]; …', 'Somma i numeri', 'Matematiche', xlAgg((l) => l.reduce((a, b) => a + b, 0), 0)],
  'SOMMA.SE': ['intervallo; criterio; [int_somma]', 'Somma le celle che rispettano un criterio', 'Matematiche', xlIf(false)],
  ARROTONDA: ['num; cifre', 'Arrotonda a tante cifre decimali', 'Matematiche', xlN1((v, d = 0) => { const k = 10 ** d; return Math.sign(v) * Math.round(Math.abs(v) * k + 1e-9) / k; })],
  ASS: ['num', 'Il numero senza il segno', 'Matematiche', xlN1((v) => Math.abs(v))],
  INT: ['num', 'Arrotonda per difetto all\'intero', 'Matematiche', xlN1((v) => Math.floor(v))],
  RADQ: ['num', 'La radice quadrata', 'Matematiche', xlN1((v) => Math.sqrt(v))],
  MEDIA: ['num1; [num2]; …', 'La media dei numeri', 'Statistiche', xlAgg((l) => l.reduce((a, b) => a + b, 0) / l.length, xlErr('#DIV/0!'))],
  MIN: ['num1; [num2]; …', 'Il più piccolo', 'Statistiche', xlAgg((l) => Math.min(...l), 0)],
  MAX: ['num1; [num2]; …', 'Il più grande', 'Statistiche', xlAgg((l) => Math.max(...l), 0)],
  'CONTA.NUMERI': ['val1; [val2]; …', 'Quante celle contengono un numero', 'Statistiche', (a, ev, flat) => a.reduce((n, x) => n + (x[0] === 'ref' ? flat(x) : [ev(x)]).filter((v) => typeof v === 'number').length, 0)],
  'CONTA.VALORI': ['val1; [val2]; …', 'Quante celle non sono vuote', 'Statistiche', (a, ev, flat) => a.reduce((n, x) => n + (x[0] === 'ref' ? flat(x) : [ev(x)]).filter((v) => v !== null && v !== '').length, 0)],
  'CONTA.SE': ['intervallo; criterio', 'Quante celle rispettano un criterio', 'Statistiche', xlIf(true)],
  SE: ['test; se_vero; [se_falso]', 'Un valore se il test è vero, un altro se è falso', 'Logiche', (a, ev) => { if (a.length < 2) return xlErr('#VALORE!'); const t = xlTruth(ev(a[0])); return xlIsErr(t) ? t : t ? ev(a[1]) : a[2] ? ev(a[2]) : false; }],
  'SE.ERRORE': ['valore; se_errore', 'Il valore, o un altro se è un errore', 'Logiche', (a, ev) => { if (a.length < 2) return xlErr('#VALORE!'); const v = ev(a[0]); return xlIsErr(v) ? ev(a[1]) : v; }],
  E: ['logico1; [logico2]; …', 'Vero se tutti sono veri', 'Logiche', (a, ev) => { for (const n of a) { const t = xlTruth(ev(n)); if (xlIsErr(t)) return t; if (!t) return false; } return true; }],
  O: ['logico1; [logico2]; …', 'Vero se almeno uno è vero', 'Logiche', (a, ev) => { for (const n of a) { const t = xlTruth(ev(n)); if (xlIsErr(t)) return t; if (t) return true; } return false; }],
  NON: ['logico', 'Il contrario', 'Logiche', (a, ev) => { const t = xlTruth(ev(a[0] || ['bool', false])); return xlIsErr(t) ? t : !t; }],
  CONCATENA: ['testo1; [testo2]; …', 'Unisce più testi in uno', 'Testo', (a, ev) => { let s = ''; for (const n of a) { const v = ev(n); if (xlIsErr(v)) return v; s += v === null ? '' : typeof v === 'number' ? xlGen(v) : typeof v === 'boolean' ? (v ? 'VERO' : 'FALSO') : v; } return s; }],
  SINISTRA: ['testo; [caratteri]', 'I primi caratteri', 'Testo', xlS1((s, n = 1) => s.slice(0, Math.max(0, n)))],
  DESTRA: ['testo; [caratteri]', 'Gli ultimi caratteri', 'Testo', xlS1((s, n = 1) => (n > 0 ? s.slice(-n) : ''))],
  LUNGHEZZA: ['testo', 'Quanti caratteri', 'Testo', xlS1((s) => s.length)],
  MAIUSC: ['testo', 'Tutto in maiuscolo', 'Testo', xlS1((s) => s.toUpperCase())],
  MINUSC: ['testo', 'Tutto in minuscolo', 'Testo', xlS1((s) => s.toLowerCase())],
  OGGI: ['', 'La data di oggi', 'Data e ora', () => xlToday()],
  DATA: ['anno; mese; giorno', 'Una data dai suoi tre numeri', 'Data e ora', xlN1((y, m, d) => xlSerial(y, m, d))],
  ANNO: ['data', 'L\'anno di una data', 'Data e ora', xlN1((v) => xlDate(v).getUTCFullYear())],
  MESE: ['data', 'Il mese di una data', 'Data e ora', xlN1((v) => xlDate(v).getUTCMonth() + 1)],
  GIORNO: ['data', 'Il giorno di una data', 'Data e ora', xlN1((v) => xlDate(v).getUTCDate())],
};
const XL_CATS = ['Matematiche', 'Statistiche', 'Logiche', 'Testo', 'Data e ora'];

/* ——— il calcolo ——— */
let xlMiss = false;
function xlEval(wb, si, node, get) {
  const sheetOf = (name) => (name === null ? si : wb.sheets.findIndex((s) => s.name.toLowerCase() === name.toLowerCase()));
  const inb = (r, c) => r >= 0 && r < XL_ROWS && c >= 0 && c < XL_COLS;
  const flat = (t) => {
    const s = sheetOf(t[1]); if (s < 0 || !inb(t[2], t[3]) || (t[4] >= 0 && !inb(t[4], t[5]))) return [xlErr('#RIF!')];
    if (t[4] < 0) return [get(s, t[2], t[3])];
    const out = [], r1 = Math.min(t[2], t[4]), r2 = Math.max(t[2], t[4]), c1 = Math.min(t[3], t[5]), c2 = Math.max(t[3], t[5]);
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(get(s, r, c)); return out;
  };
  const num = (v) => (xlIsErr(v) ? v : v === null || v === '' ? 0 : typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : /^-?\d+(,\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : xlErr('#VALORE!'));
  const str = (v) => (v === null ? '' : typeof v === 'boolean' ? (v ? 'VERO' : 'FALSO') : typeof v === 'number' ? xlGen(v) : v);
  const op = (o, a, b) => {
    if (xlIsErr(a)) return a; if (xlIsErr(b)) return b;
    if (o === '&') return str(a) + str(b);
    if ('+-*/^'.includes(o)) { const x = num(a), y = num(b); if (xlIsErr(x)) return x; if (xlIsErr(y)) return y; if (o === '/' && y === 0) return xlErr('#DIV/0!'); const r = o === '+' ? x + y : o === '-' ? x - y : o === '*' ? x * y : o === '/' ? x / y : x ** y; return Number.isFinite(r) ? r : xlErr('#NUM!'); }
    const blank = (v, w) => (v !== null ? v : typeof w === 'string' ? '' : typeof w === 'boolean' ? false : 0); let x = blank(a, b), y = blank(b, a);
    if (typeof x === 'string' && typeof y === 'string') { x = x.toLowerCase(); y = y.toLowerCase(); } else if (typeof x !== typeof y) { const rank = (v) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2); x = rank(x); y = rank(y); }
    return o === '=' ? x === y : o === '<>' ? x !== y : o === '<' ? x < y : o === '>' ? x > y : o === '<=' ? x <= y : x >= y;
  };
  const ev = (n) => {
    switch (n[0]) {
      case 'num': case 'str': case 'bool': return n[1];
      case 'err': return xlErr(n[1]);
      case 'ref': { const v = flat(n); return v.length === 1 ? v[0] : xlErr('#VALORE!'); }
      case 'neg': { const a = num(ev(n[1])); return xlIsErr(a) ? a : -a; }
      case 'pct': { const a = num(ev(n[1])); return xlIsErr(a) ? a : a / 100; }
      case 'op': return op(n[1], ev(n[2]), ev(n[3]));
      case 'fn': { const f = XL_FN[n[1]]; if (!f) { xlMiss = true; return xlErr('#NOME?'); } return f[3](n[2], ev, flat, num); }
      case 'name': return xlErr('#NOME?');
      default: return xlErr('#VALORE!');
    }
  };
  return ev(node);
}
const xlSame = (a, b) => a === b || (xlIsErr(a) && xlIsErr(b) && a.e === b.e);
/* tutto il file, da capo: è piccolo. Ritorna le celle il cui valore è cambiato, [foglio, chiave] */
function xlCalc(wb) {
  const old = wb.vals, vals = wb.sheets.map(() => new Map()), busy = new Set(), stale = new Set(), changed = [];
  const get = (si, r, c) => {
    const k = xlK(r, c), cell = wb.sheets[si].cells[k]; if (!cell) return null; if (cell.f === undefined) return cell.v === undefined ? null : cell.v;
    const m = vals[si]; if (m.has(k)) return m.get(k); const id = si * 8192 + k; if (busy.has(id)) return xlErr('#CIRC!');
    busy.add(id); const was = xlMiss; xlMiss = false; let v; try { v = xlEval(wb, si, xlParse(cell.f), get); } catch (e) { v = xlErr('#VALORE!'); }
    if (xlMiss && cell.k !== undefined) { v = cell.k; stale.add(id); } xlMiss = was; busy.delete(id);
    if (v === null) v = 0;   /* una formula che guarda una cella vuota vale zero */
    m.set(k, v); return v;
  };
  wb.sheets.forEach((sh, si) => { for (const k in sh.cells) if (sh.cells[k].f !== undefined) { const v = get(si, xlKR(k), xlKC(k)); if (old && old[si] && old[si].has(Number(k)) && !xlSame(old[si].get(Number(k)), v)) changed.push([si, Number(k)]); } });
  wb.vals = vals; wb.stale = stale; return changed;
}
const xlVal = (wb, si, r, c) => { const k = xlK(r, c), cell = wb.sheets[si].cells[k]; return !cell ? null : cell.f !== undefined ? (wb.vals[si].has(k) ? wb.vals[si].get(k) : null) : cell.v === undefined ? null : cell.v; };
const xlStale = (wb, si, r, c) => wb.stale.has(si * 8192 + xlK(r, c));

/* ——— riempire trascinando: una serie continua, una formula si sposta, il resto si ripete ——— */
const XL_LISTS = [['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'], ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'], ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'], ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']];
/* src: le celle di partenza lungo la direzione; i: quanti passi oltre l'ultima (1, 2, …; negativo all'indietro) → la cella nuova */
function xlSeries(src, i, dr, dc) {
  const n = src.length, at = ((i - 1) % n + n) % n, base = src[i > 0 ? at : n - 1 - ((-i - 1) % n)], step = i > 0 ? n + i - 1 : -i, out = base ? JSON.parse(JSON.stringify(base)) : null;
  if (!out) return null; delete out.cm;
  if (out.f !== undefined) { const lap = i > 0 ? Math.floor((i - 1) / n) + 1 : -(Math.floor((-i - 1) / n) + 1); out.f = xlShift(out.f, dr * lap * n, dc * lap * n); delete out.k; return out; }
  const nums = src.every((c) => c && c.f === undefined && typeof c.v === 'number');
  if (nums && n >= 2) { const d = src[1].v - src[0].v; if (src.every((c, j) => j === 0 || Math.abs(c.v - src[j - 1].v - d) < 1e-9)) { out.v = i > 0 ? src[n - 1].v + d * i : src[0].v + d * i; return out; } }
  if (n === 1 && typeof out.v === 'number' && out.s && out.s.fmt === 'date') { out.v += i; return out; }
  if (typeof out.v === 'string') {
    const low = out.v.toLowerCase(), list = XL_LISTS.find((l) => l.includes(low));
    if (list && n === 1) { const w = list[((list.indexOf(low) + i) % list.length + list.length) % list.length]; out.v = out.v[0] === out.v[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w; return out; }
    const m = /^(.*?)(\d+)$/.exec(out.v); if (m && n === 1) { out.v = `${m[1]}${Math.max(0, Number(m[2]) + i)}`; return out; }
  }
  void step; return out;
}
