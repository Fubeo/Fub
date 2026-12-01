/* ——— il documento di testo (versione 31): il modello ———
   In Fub il documento lo tiene il motore di WordCraft, compilato in WASM e chiuso in un worker: storie (il corpo, le
   intestazioni, i piè di pagina, le note, le celle, le caselle di testo), paragrafi, pezzi di testo con le loro proprietà,
   oggetti ancorati. Il motore impagina e dice dove sta ogni riga; Fub disegna le pagine e tiene cursore, selezione e
   inchiostro. Il file resta all'host: il motore riceve i byte, li restituisce al salvataggio, e l'innesto
   (preservation.rs, graft.rs) rimette al loro posto le parti che Fub non sa modificare.
   Qui il motore è imitato in JS con le stesse idee: una posizione è {s: storia, p: paragrafo, o: carattere}; i comandi
   cambiano il modello, l'impaginazione (docx-layout.js) lo rilegge da capo e il disegno (docx-paint.js) dipinge le
   pagine. Tutte le misure sono in punti tipografici (1/72 di pollice). */

const DX = {}, DX_PX = 96 / 72, DX_GAP = 14, DX_ME = 'Tu', DX_OBJ = '￼';
const DX_PAPER = [['a4', 'A4', 595, 842, '21 × 29,7 cm'], ['a5', 'A5', 420, 595, '14,8 × 21 cm'], ['letter', 'Lettera', 612, 792, '21,59 × 27,94 cm']];
const DX_MARGINS = [['normal', 'Normali', 72, 72, 72, 72, '2,54 cm tutt\'intorno'], ['narrow', 'Stretti', 36, 36, 36, 36, '1,27 cm tutt\'intorno'], ['moderate', 'Moderati', 72, 72, 54, 54, '2,54 sopra e sotto · 1,91 ai lati'], ['wide', 'Larghi', 72, 72, 144, 144, '2,54 sopra e sotto · 5,08 ai lati']];
/* i caratteri: il nome che il file chiede e la pila che lo disegna. Calibri e Cambria non si possono distribuire: Fub porta
   con sé i gemelli metrici (Carlito, Caladea, Liberation), larghi lettera per lettera come gli originali, così le righe e
   le pagine restano quelle di chi ha scritto il file. Se l'originale c'è sul computer, vince lui */
const DX_FONTS = [
  ['Cambria', '"Cambria", "Caladea", Georgia, serif', 'Caladea'],
  ['Calibri', '"Calibri", "Carlito", "Hanken Grotesk", sans-serif', 'Carlito'],
  ['Times New Roman', '"Times New Roman", "Liberation Serif", serif', 'Liberation Serif'],
  ['Arial', 'Arial, "Liberation Sans", sans-serif', 'Liberation Sans'],
  ['Courier New', '"Courier New", "Liberation Mono", monospace', 'Liberation Mono'],
  ['Newsreader', 'Newsreader, Georgia, serif', ''],
  ['Hanken Grotesk', '"Hanken Grotesk", sans-serif', ''],
  ['IBM Plex Mono', '"IBM Plex Mono", monospace', ''],
];
const DX_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
const DX_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3];
const DX_Z = { min: 0.25, max: 3, ticks: [50, 100, 150, 200, 300] };   /* 25%: nel pannello stretto la pagina adattata lascia ancora posto all'astuccio in piedi e ai fumetti */
const DX_FMT = { docx: 'Word', odt: 'OpenDocument', rtf: 'RTF', doc: 'Word 97–2003' };
const DX_RO = 'Questo file si legge soltanto. Per cambiarlo, salvane una copia .docx: il file di partenza resta com\'è.';
const DX_LOOK = 'In Lettura il documento si guarda soltanto: passa a Pagina o a Scrittura, in alto a destra.';

/* il carattere c'è davvero su questo computer? Si misura una riga col carattere e senza: se la larghezza non cambia, no */
const dxHasMemo = {};
function dxHas(name) {
  if (name in dxHasMemo) return dxHasMemo[name];
  const c = dxCtx(), s = 'mmmmmmmmmmlliWW@#1', w = (f) => { c.font = f; return c.measureText(s).width; };
  return (dxHasMemo[name] = ['monospace', 'serif'].some((g) => w(`40px "${name}", ${g}`) !== w(`40px ${g}`)));
}
const dxFontRow = (name) => DX_FONTS.find((f) => f[0] === name) || [name, `"${name}", ${DX_FONTS[0][1]}`, ''];
/* il nome che si mostra e, se serve, chi lo sostituisce */
function dxFontSay(name) {
  const f = dxFontRow(name);
  if (!f[2] || dxHas(name)) return { name, twin: '' };
  return { name, twin: f[2] };
}

/* ——— gli stili ———
   Un paragrafo è il suo stile più ciò che il paragrafo e i pezzi cambiano. `base` è lo stile da cui eredita; `next` lo stile
   del paragrafo che segue un a capo; `lvl` il livello nella struttura; `hide` lo tiene fuori dalla galleria */
const dxStyles0 = () => ({
  p: { name: 'Testo normale', f: 'Cambria', z: 11, ls: 1.15, sa: 7 },
  h1: { name: 'Titolo 1', base: 'p', z: 20, w: 600, sb: 6, sa: 10, keep: true, lvl: 1, next: 'p' },
  h2: { name: 'Titolo 2', base: 'p', z: 14.5, w: 600, sb: 12, sa: 5, keep: true, lvl: 2, next: 'p' },
  h3: { name: 'Titolo 3', base: 'p', f: 'Calibri', z: 11.5, w: 600, sb: 8, sa: 2, keep: true, lvl: 3, next: 'p' },
  quote: { name: 'Citazione', base: 'p', i: true, ind: 18, bar: true, c: '#5c5a55', sb: 4, sa: 10 },
  tab: { name: 'Testo tabella', base: 'p', f: 'Calibri', z: 10, ls: 1.05, sa: 0, hide: true },
  box: { name: 'Testo casella', base: 'p', f: 'Calibri', z: 9.5, ls: 1.1, sa: 3, hide: true },
  fn: { name: 'Testo nota', base: 'p', z: 9, ls: 1.05, sa: 2, hide: true },
  hdr: { name: 'Intestazione', base: 'p', f: 'Calibri', z: 8.5, ls: 1, sa: 0, al: 'center', c: '#7a776f', caps: true, hide: true },
  ftr: { name: 'Piè di pagina', base: 'p', f: 'Calibri', z: 8.5, ls: 1, sa: 0, c: '#7a776f', hide: true },
});
const DX_SKEYS = ['f', 'z', 'b', 'i', 'w', 'c', 'u', 'caps'];
/* lo stile risolto: la catena dei `base`, dal più lontano al più vicino */
function dxStyle(d, st) {
  const chain = []; for (let s = d.styles[st] || d.styles.p, n = 0; s && n < 8; s = s.base && d.styles[s.base], n++) chain.unshift(s);
  return Object.assign({}, ...chain);
}
/* ciò che si vede in un pezzo: lo stile del paragrafo, poi il pezzo */
function dxEff(d, par, r) {
  const s = dxStyle(d, par.st), e = { f: s.f || 'Cambria', z: s.z || 11, b: !!s.b, i: !!s.i, w: s.w || 400, c: s.c || '', u: !!s.u, caps: !!s.caps };
  if (r) { for (const k of ['f', 'z', 'c']) if (r[k]) e[k] = r[k]; for (const k of ['b', 'i', 'u']) if (r[k] != null) e[k] = !!r[k]; e.s = !!r.s; e.sub = !!r.sub; e.sup = !!r.sup; e.hl = r.hl || ''; e.link = r.link || ''; }
  if (e.b && e.w < 600) e.w = 700;
  if (r && r.b === false) e.w = 400;
  e.b = e.w >= 600;   /* grassetto è ciò che si vede: un titolo a peso 600 è già grassetto */
  return e;
}
/* lo stile del paragrafo accende già grassetto, corsivo o sottolineato? Allora «spento» va scritto nel pezzo (b: false) */
const DX_TOG = ['b', 'i', 'u'];
const dxStyleOn = (d, st, k) => { const s = dxStyle(d, st); return k === 'b' ? !!s.b || (s.w || 400) >= 600 : !!s[k]; };

/* ——— i pezzi di testo ———
   Un pezzo: {t, b, i, u, s, sub, sup, c, hl, f, z, link, rev, cm}. `rev` è una revisione ({k: 'ins'|'del', id, a: autore,
   w: quando}); `cm` gli id dei commenti che lo coprono. Un atomo (una nota, un oggetto, un campo) è un pezzo di un solo
   carattere DX_OBJ con `a` (il tipo) e `id` */
const DX_RKEYS = ['b', 'i', 'u', 's', 'sub', 'sup', 'c', 'hl', 'f', 'z', 'link'];
const dxRevSame = (a, b) => (!a && !b) || (!!a && !!b && a.k === b.k && a.id === b.id);
const dxCmSame = (a, b) => (a || []).join() === (b || []).join();
const dxRSame = (a, b) => !a.a && !b.a && DX_RKEYS.every((k) => (a[k] ?? null) === (b[k] ?? null)) && dxRevSame(a.rev, b.rev) && dxCmSame(a.cm, b.cm);
const dxLook = (r) => { const o = {}; for (const k of DX_RKEYS) if (r[k] != null && r[k] !== '') o[k] = r[k]; return o; };
const dxRProps = (r) => { const o = dxLook(r); if (r.rev) o.rev = { ...r.rev }; if (r.cm && r.cm.length) o.cm = [...r.cm]; return o; };
const dxPLen = (p) => (p && p.k === 'p' ? p.runs.reduce((n, r) => n + r.t.length, 0) : 0);
const dxPText = (p) => (p && p.k === 'p' ? p.runs.map((r) => r.t).join('') : '');
const DX_PKEYS = ['st', 'al', 'ls', 'ind', 'list', 'sb', 'sa', 'bd', 'shd'];
const dxPProps = (p) => { const o = {}; for (const k of DX_PKEYS) if (p[k] != null) o[k] = structuredClone(p[k]); return o; };
/* pezzi vicini uguali diventano uno; un paragrafo vuoto tiene un pezzo vuoto, che porta il vestito con cui si riprende a scrivere */
function dxNorm(p) {
  const out = [];
  for (const r of p.runs) { if (!r.t.length) continue; const l = out[out.length - 1]; if (l && dxRSame(l, r)) l.t += r.t; else out.push(r); }
  if (!out.length) out.push({ ...dxLook(p.runs.find((r) => !r.a) || {}), t: '' });
  p.runs = out;
}
/* taglia i pezzi in modo che uno cominci al carattere o; restituisce il suo indice */
function dxCut(p, o) {
  let n = 0;
  for (let i = 0; i < p.runs.length; i++) {
    const r = p.runs[i], l = r.t.length;
    if (o <= n) return i;
    if (o < n + l) { p.runs.splice(i + 1, 0, { ...dxRProps(r), t: r.t.slice(o - n) }); r.t = r.t.slice(0, o - n); return i + 1; }
    n += l;
  }
  return p.runs.length;
}
/* il pezzo che contiene il carattere prima di o (left) o dopo */
function dxRunAt(p, o, left = true) {
  if (!p || p.k !== 'p') return null; let n = 0;
  for (const r of p.runs) { const l = r.t.length; if (left ? o > n && o <= n + l : o >= n && o < n + l) return r; n += l; }
  return left ? (o === 0 ? p.runs[0] : p.runs[p.runs.length - 1]) : p.runs[p.runs.length - 1];
}
const dxR = (t, o) => ({ t, ...o });
const dxP = (st, runs, o) => ({ k: 'p', st, runs: (runs.length ? runs : ['']).map((r) => (typeof r === 'string' ? { t: r } : r)), ...o });
const dxAtom = (a, id, o) => ({ t: DX_OBJ, a, id, ...o });

/* ——— le posizioni ——— */
const dxCmp = (a, b) => a.p - b.p || a.o - b.o;
const dxSameP = (a, b) => a.s === b.s && a.p === b.p && a.o === b.o;
const dxColl = (d) => dxSameP(d.sel.a, d.sel.f);
const dxPar = (d, pos) => (d.S[pos.s] || [])[pos.p];
const dxNewId = (d, k) => `${k}${++d.seq}`;
const dxIsCell = (s) => s.startsWith('c:');
/* la tabella che contiene una cella, e il blocco del corpo che la tiene */
function dxCellAt(d, s) {
  if (!dxIsCell(s)) return null; const [, tid, r, c] = s.split(':');
  for (const sk in d.S) { const i = d.S[sk].findIndex((b) => b.k === 'tbl' && b.id === tid); if (i >= 0) return { s: sk, p: i, t: d.S[sk][i], r: +r, c: +c }; }
  return null;
}
/* la selezione sta in una storia sola: se il fuoco esce in una cella, la tabella intera entra nella selezione */
function dxRange(d) {
  let { a, f } = d.sel;
  if (a.s !== f.s) {
    const up = (x) => { const c = dxCellAt(d, x.s); return c && c.s === a.s ? c : null; };
    const c = up(f);
    if (c) f = dxCmp({ p: c.p, o: 0 }, a) >= 0 ? { s: a.s, p: c.p + 1, o: 0 } : { s: a.s, p: c.p, o: 0 };
    else f = a;
  }
  return dxCmp(a, f) <= 0 ? [a, f] : [f, a];
}
const dxClampPos = (d, pos) => { const st = d.S[pos.s] || d.S.body, s = d.S[pos.s] ? pos.s : 'body', p = clamp(pos.p, 0, st.length - 1); return { s, p, o: clamp(pos.o, 0, dxPLen(st[p])) }; };

/* i paragrafi di un intervallo, con i loro estremi. Una tabella dentro l'intervallo entra con tutte le sue celle */
function dxEachRange(d, a, b, fn) {
  const st = d.S[a.s];
  for (let p = a.p; p <= b.p && p < st.length; p++) {
    const blk = st[p];
    if (blk.k === 'p') fn(blk, p === a.p ? a.o : 0, p === b.p ? b.o : dxPLen(blk), a.s, p);
    else if (blk.k === 'tbl' && (p > a.p || a.o === 0) && (p < b.p)) for (const row of blk.rows) for (const c of row) d.S[c].forEach((cp, i) => cp.k === 'p' && fn(cp, 0, dxPLen(cp), c, i));
  }
}
const dxParsIn = (d, a, b) => { const out = []; dxEachRange(d, a, b, (par) => { if (!out.includes(par)) out.push(par); }); if (!out.length && dxPar(d, a)) out.push(dxPar(d, a)); return out; };

/* le storie in ordine di lettura: il corpo, e dentro le tabelle, le caselle e le note dove compaiono */
function dxWalk(d, fn, s = 'body', seen = new Set()) {
  if (seen.has(s) || !d.S[s]) return; seen.add(s);
  d.S[s].forEach((b, p) => {
    if (b.k === 'p') {
      fn(b, s, p);
      for (const r of b.runs) if (r.a === 'obj' && d.objs[r.id] && d.objs[r.id].k === 'tb') dxWalk(d, fn, `tb:${r.id}`, seen); else if (r.a === 'fn' || r.a === 'en') dxWalk(d, fn, `${r.a}:${r.id}`, seen);
    } else if (b.k === 'tbl') for (const row of b.rows) for (const c of row) dxWalk(d, fn, c, seen);
  });
}
/* le note: il numero viene dall'ordine in cui compaiono nel corpo */
function dxNotes(d) {
  const fn = new Map(), en = new Map();
  dxWalk(d, (par) => { for (const r of par.runs) if (r.a === 'fn' && !fn.has(r.id)) fn.set(r.id, fn.size + 1); else if (r.a === 'en' && !en.has(r.id)) en.set(r.id, en.size + 1); });
  return { fn, en };
}
const DX_ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const dxRoman = (n) => DX_ROMAN[n] || String(n);

/* il testo, per contare le parole e cercare: senza ciò che è cancellato in revisione */
function dxPlain(d, s = 'body') {
  const out = [];
  const walk = (k) => (d.S[k] || []).forEach((b) => { if (b.k === 'p') out.push(b.runs.filter((r) => !r.a && !(r.rev && r.rev.k === 'del')).map((r) => r.t).join('')); else if (b.k === 'tbl') b.rows.forEach((row) => row.forEach(walk)); });
  walk(s); return out.join('\n');
}
const dxCountWords = (t) => (t.trim().match(/[^\s]+/g) || []).length;
/* le parole: lettere, cifre e l'apostrofo dentro la parola */
const DX_WORD = /[\p{L}\p{N}_'’]/u;
function dxWordAt(par, o) {
  const t = dxPText(par); let a = o, b = o;
  if (!DX_WORD.test(t[o] || '') && DX_WORD.test(t[o - 1] || '')) a = b = o - 1;
  if (!DX_WORD.test(t[a] || '')) return [o, Math.min(t.length, o + 1)];
  while (a > 0 && DX_WORD.test(t[a - 1])) a--;
  while (b < t.length && DX_WORD.test(t[b])) b++;
  return [a, b];
}

/* ——— scrivere e togliere ——— */
/* il vestito con cui si scrive al cursore: quello del carattere prima (o dopo, a inizio paragrafo), più ciò che si è
   acceso col cursore fermo (Grassetto senza selezione: vale per ciò che si scrive dopo) */
function dxTypeProps(d, pos) {
  const par = dxPar(d, pos); if (!par || par.k !== 'p') return {};
  const l = pos.o > 0 ? dxRunAt(par, pos.o, true) : null, r = dxRunAt(par, pos.o, false), base = l && !l.a ? l : r && !r.a ? r : l || r || {};
  const o = dxLook(base);
  if (o.link && !(l && r && l.link && l.link === r.link)) delete o.link;   /* il link si allunga solo da dentro */
  const cm = l && r && l.cm && r.cm ? l.cm.filter((x) => r.cm.includes(x)) : [];
  if (cm.length) o.cm = cm;
  return { ...o, ...(d.pend || {}) };
}
/* la revisione di ciò che scrivo: si allunga quella mia accanto, altrimenti ne nasce una */
function dxInsRev(d, par, i) {
  const mine = (r) => r && r.rev && r.rev.k === 'ins' && r.rev.a === DX_ME;
  if (mine(par.runs[i - 1])) return { ...par.runs[i - 1].rev };
  if (mine(par.runs[i])) return { ...par.runs[i].rev };
  return { k: 'ins', id: dxNewId(d, 'r'), a: DX_ME, w: 'adesso' };
}
function dxInsText(d, pos, text, props) {
  const par = dxPar(d, pos); if (!par || par.k !== 'p' || !text) return pos;
  const i = dxCut(par, pos.o), run = { ...(props || dxTypeProps(d, pos)), t: text };
  for (const k in run) if ((run[k] === false && !(DX_TOG.includes(k) && dxStyleOn(d, par.st, k))) || run[k] == null) delete run[k];
  delete run.rev; if (d.track) run.rev = dxInsRev(d, par, i);
  par.runs.splice(i, 0, run); dxNorm(par);
  return { s: pos.s, p: pos.p, o: pos.o + text.length };
}
function dxInsAtom(d, pos, atom) {
  const par = dxPar(d, pos); if (!par || par.k !== 'p') return pos;
  const i = dxCut(par, pos.o), run = { ...atom, t: DX_OBJ }; if (d.track) run.rev = dxInsRev(d, par, i);
  par.runs.splice(i, 0, run); dxNorm(par);
  return { s: pos.s, p: pos.p, o: pos.o + 1 };
}
/* togliere un intervallo (stessa storia, a ≤ b). Con Registra modifiche il testo resta, segnato come tolto; ciò che ho
   aggiunto io in revisione invece sparisce davvero */
function dxDelRange(d, a, b) {
  if (dxSameP(a, b)) return a;
  if (d.track) return dxDelTrack(d, a, b);
  const st = d.S[a.s];
  if (a.p === b.p) { const par = st[a.p]; if (par.k !== 'p') return a; const i = dxCut(par, a.o), j = dxCut(par, b.o); par.runs.splice(i, j - i); dxNorm(par); return a; }
  const pa = st[a.p], pb = st[b.p], head = pa.k === 'p' ? pa.runs.slice(0, dxCut(pa, a.o)) : [], tail = pb && pb.k === 'p' ? pb.runs.slice(dxCut(pb, b.o)) : [];
  const keep = pa.k === 'p' ? pa : pb && pb.k === 'p' ? pb : null;
  const np = { k: 'p', ...(keep ? dxPProps(keep) : { st: 'p' }), runs: [...head, ...tail] };
  if (pb && pb.sect) np.sect = pb.sect;   /* l'interruzione di sezione va con l'ultimo paragrafo: la sezione unita prende le sue impostazioni */
  if (pa.pb) np.pb = true;
  dxNorm(np);
  st.splice(a.p, b.p - a.p + 1, np);
  return { s: a.s, p: a.p, o: pa.k === 'p' ? a.o : 0 };
}
function dxDelTrack(d, a, b) {
  const st = d.S[a.s], left = dxRunAt(st[a.p], a.o, true), right = dxRunAt(st[b.p], b.o, false), mineDel = (r) => r && r.rev && r.rev.k === 'del' && r.rev.a === DX_ME;
  const rev = mineDel(right) ? { ...right.rev } : mineDel(left) ? { ...left.rev } : { k: 'del', id: dxNewId(d, 'r'), a: DX_ME, w: 'adesso' };
  const pars = [];
  dxEachRange(d, a, b, (par, o0, o1) => pars.push([par, o0, o1]));
  for (const [par, o0, o1] of pars) {
    const i = dxCut(par, o0), j = dxCut(par, o1);
    for (let k = i; k < j; k++) { const r = par.runs[k]; if (r.rev && r.rev.k === 'ins' && r.rev.a === DX_ME) r.t = ''; else if (!r.rev || r.rev.k !== 'del') r.rev = { ...rev }; }
    dxNorm(par);
  }
  return a;
}
/* a capo: il paragrafo si divide. Dopo un titolo viene il testo normale; l'interruzione di sezione resta all'ultimo pezzo */
function dxSplit(d, pos) {
  const st = d.S[pos.s], par = st[pos.p]; if (!par || par.k !== 'p') return pos;
  const props = dxTypeProps(d, pos), atEnd = pos.o >= dxPLen(par), i = dxCut(par, pos.o), tail = par.runs.splice(i);
  const np = { k: 'p', ...dxPProps(par), runs: tail.length ? tail : [{ ...props, t: '' }] };
  delete np.runs[0].rev;
  if (atEnd) { const nx = (d.styles[par.st] || {}).next; if (nx) { np.st = nx; delete np.list; } }
  if (par.sect) { np.sect = par.sect; delete par.sect; }
  dxNorm(par); dxNorm(np);
  st.splice(pos.p + 1, 0, np);
  return { s: pos.s, p: pos.p + 1, o: 0 };
}
/* il formato di un intervallo; con valore nullo si toglie */
function dxFmtRange(d, a, b, k, v) {
  const pars = []; dxEachRange(d, a, b, (par, o0, o1) => pars.push([par, o0, o1]));
  for (const [par, o0, o1] of pars) {
    if (o0 >= o1) continue;
    const i = dxCut(par, o0), j = dxCut(par, o1);
    const off = v === false && DX_TOG.includes(k) && dxStyleOn(d, par.st, k);
    for (let x = i; x < j; x++) { const r = par.runs[x]; if (off) r[k] = false; else if (v == null || v === false || v === '') delete r[k]; else r[k] = v; if (k === 'sub' && v) delete r.sup; if (k === 'sup' && v) delete r.sub; }
    dxNorm(par);
  }
}
/* vale per tutto l'intervallo? (per i bottoni accesi della barra) */
function dxAll(d, a, b, test) {
  let any = false, all = true;
  dxEachRange(d, a, b, (par, o0, o1) => { let n = 0; for (const r of par.runs) { const l = r.t.length; if (n + l > o0 && n < o1) { any = true; if (!test(r, par)) all = false; } n += l; } });
  return any && all;
}
/* il testo di un intervallo, con il suo vestito: per copiare, tagliare e incollare dentro Fub */
function dxSlice(d, a, b) {
  const out = [];
  dxEachRange(d, a, b, (par, o0, o1, s) => {
    if (s !== a.s) return;
    const q = structuredClone(par); const j = dxCut(q, o1); q.runs.splice(j); const i = dxCut(q, o0); q.runs.splice(0, i); q.runs = q.runs.filter((r) => !(r.rev && r.rev.k === 'del')).map((r) => { const x = { ...r }; delete x.rev; delete x.cm; return x; }); delete q.sect; delete q.pb; dxNorm(q); out.push(q);
  });
  return out;
}

/* ——— le revisioni ———
   In ordine di lettura, raggruppate per id; una cancellatura seguita subito dall'aggiunta dello stesso autore è una
   sostituzione sola («Cambiato: duecento → centocinquanta») */
function dxRevs(d) {
  const by = new Map();
  dxWalk(d, (par, s, p) => {
    let o = 0;
    for (const r of par.runs) {
      const l = r.t.length;
      if (r.rev) {
        let x = by.get(r.rev.id); if (!x) by.set(r.rev.id, (x = { k: r.rev.k, id: r.rev.id, ids: [r.rev.id], who: r.rev.a, when: r.rev.w, parts: [], text: '' }));
        x.parts.push({ s, p, o0: o, o1: o + l, k: r.rev.k }); x.text += r.a ? (r.a === 'fn' || r.a === 'en' ? '[nota]' : '[oggetto]') : r.t;
      }
      o += l;
    }
  });
  const list = [...by.values()], out = [];
  for (let i = 0; i < list.length; i++) {
    const x = list[i], y = list[i + 1], xe = x.parts[x.parts.length - 1], ys = y && y.parts[0];
    if (x.k === 'del' && y && y.k === 'ins' && y.who === x.who && xe.s === ys.s && xe.p === ys.p && xe.o1 === ys.o0) { out.push({ k: 'rep', id: x.id, ids: [x.id, y.id], who: x.who, when: y.when, parts: [...x.parts, ...y.parts], text: x.text, text2: y.text }); i++; }
    else out.push(x);
  }
  return out;
}
/* accettare: ciò che è aggiunto resta e perde il colore, ciò che è tolto se ne va. Rifiutare: il contrario */
function dxResolveIds(d, ids, accept) {
  const set = new Set(ids);
  dxWalk(d, (par) => { let hit = false; for (const r of par.runs) if (r.rev && set.has(r.rev.id)) { hit = true; if ((r.rev.k === 'ins') === accept) delete r.rev; else r.t = ''; } if (hit) dxNorm(par); });
}
/* la revisione che tocca il cursore */
function dxRevAt(d, pos) {
  const par = dxPar(d, pos); if (!par || par.k !== 'p') return null;
  const r = dxRunAt(par, pos.o, true), r2 = dxRunAt(par, pos.o, false), id = (r && r.rev && r.rev.id) || (r2 && r2.rev && r2.rev.id);
  return id ? dxRevs(d).find((x) => x.ids.includes(id)) || null : null;
}

/* ——— i commenti ——— */
const dxCm = (d, id) => d.comments.find((c) => c.id === id);
function dxCmAdd(d, a, b, id) {
  const pars = []; dxEachRange(d, a, b, (par, o0, o1) => pars.push([par, o0, o1]));
  for (const [par, o0, o1] of pars) { if (o0 >= o1) continue; const i = dxCut(par, o0), j = dxCut(par, o1); for (let x = i; x < j; x++) par.runs[x].cm = [...(par.runs[x].cm || []), id]; dxNorm(par); }
}
function dxCmDrop(d, id) { dxWalk(d, (par) => { let hit = false; for (const r of par.runs) if (r.cm && r.cm.includes(id)) { hit = true; r.cm = r.cm.filter((x) => x !== id); if (!r.cm.length) delete r.cm; } if (hit) dxNorm(par); }); }
/* dove comincia e finisce il testo di un commento, e che cosa dice */
function dxCmSpan(d, id) {
  let a = null, b = null, q = '';
  dxWalk(d, (par, s, p) => { let o = 0; for (const r of par.runs) { const l = r.t.length; if (r.cm && r.cm.includes(id)) { if (!a) a = { s, p, o }; b = { s, p, o: o + l }; if (!r.a) q += r.t; } o += l; } });
  return a ? { a, b, q } : null;
}

/* ——— la storia: istantanee del modello ———
   Ogni comando ne prende una; le battute vicine (meno di un secondo) si fondono in un passo solo, come in Word.
   `dxValid` dice se l'azione di un avviso («Annulla») vale ancora */
const dxSetOf = (d) => ({ paper: d.paper, land: d.land, marg: d.marg, head: d.head, foot: d.foot, pnum: d.pnum, last: d.last });
const dxSnap = (d) => structuredClone({ S: d.S, objs: d.objs, styles: d.styles, comments: d.comments, set: dxSetOf(d), sel: d.sel });
const dxKey0 = (x) => JSON.stringify([x.S, x.objs, x.styles, x.comments, x.set]);
function dxCommit(d, join) {
  const s = dxSnap(d), top = d.hist[d.hi];
  if (top && dxKey0(top) === dxKey0(s)) { top.sel = s.sel; return false; }
  if (join && top && d.hi > 0) { d.hist[d.hi] = s; return true; }
  d.hist.length = d.hi + 1; d.hist.push(s); if (d.hist.length > 160) d.hist.shift(); d.hi = d.hist.length - 1;
  return true;
}
const dxValid = (d) => { const top = d.hist[d.hi]; return () => d.hist[d.hi] === top && d.mode !== 'lettura'; };
function dxRestore(d, s) {
  const x = structuredClone(s); d.S = x.S; d.objs = x.objs; d.styles = x.styles; d.comments = x.comments; Object.assign(d, x.set);
  d.sel = { a: dxClampPos(d, x.sel.a), f: dxClampPos(d, x.sel.f) }; d.obj = null; d.inkSel = null;
}
function dxUndo(d, dir) {
  if (d.mode === 'lettura' || d.ro) return;
  const i = d.hi + dir; if (i < 0 || i >= d.hist.length) return;
  d.hi = i; d.join = null; dxRestore(d, d.hist[i]); dxChanged(d, { animate: true, reveal: true });
}
/* fare: il comando cambia il modello; `join` fonde le battute vicine in un passo solo */
function dxDo(d, fn, o = {}) {
  if (d.ro) { toast(DX_RO); return false; }
  if (d.mode === 'lettura') { toast(DX_LOOK); return false; }
  if (d.hist[d.hi]) d.hist[d.hi].sel = structuredClone(d.sel);
  if (fn() === false) return false;
  const now = performance.now(), join = !!o.join && d.join === o.join && now - d.joinT < 1000 && dxColl(d);
  d.join = o.join || null; d.joinT = now; if (!o.keepPend) d.pend = null;
  dxCommit(d, join); dxChanged(d, { reveal: true, ...o });
  return true;
}

/* ——— i documenti di prova ———
   La lettera di prestito (un .docx con revisioni, un commento, note, un'immagine e una casella ancorate, un'equazione, una
   tabella e una seconda sezione a due colonne con la numerazione che ricomincia), un verbale in .odt, un elenco vecchio in
   .doc che si apre in sola lettura e un preventivo danneggiato */
function dxSampleLettera() {
  const P = dxP, R = dxR, A = dxAtom, rv = (k, id, a, w) => ({ rev: { k, id, a, w } });
  const S = {
    body: [
      P('p', ['Verona, 20 novembre 2026'], { al: 'right', sa: 16 }),
      P('p', ['Al Museo Rossi\nalla c.a. della dott.ssa Elena Ferri'], { sa: 16 }),
      P('p', [R('Oggetto:', { b: true }), ' richiesta di prestito per la «Mostra di primavera»'], { sa: 14 }),
      P('p', ['Gentile dottoressa,']),
      P('p', [A('obj', 'barche'), 'per la mostra che apriremo il 21 marzo 2027 chiediamo in prestito l\'olio su tela «Le barche» (1921)', A('fn', 'n1'), ', che chiuderebbe il percorso sulla parete lunga della sala grande.']),
      P('p', ['L\'opera viaggerebbe nella sua cassa, ', R('con assicurazione chiodo a chiodo a nostro carico', rv('ins', 'r1', DX_ME, 'ieri, 17:52')), '; in sala la luce non supera i ', R('duecento', rv('del', 'r2', 'Elena', 'oggi, 09:10')), R('centocinquanta', rv('ins', 'r3', 'Elena', 'oggi, 09:10')), ' lux', A('fn', 'n2'), ' e la temperatura resta fra 18 e 22 gradi.']),
      P('p', ['Il ritiro potrebbe avvenire nella ', R('seconda settimana di marzo', { cm: ['c1'] }), '; la restituzione ', R('entro il 30 giugno', { hl: '#ffe66b' }), '.']),
      P('p', ['Restiamo a disposizione per il verbale di consegna', A('en', 'e1'), ' e per ogni condizione che vorrà indicarci.']),
      P('p', ['Con i migliori saluti,\n', R('la direzione', { i: true })], { sb: 10 }),
      P('h1', ['Allegato A'], { pb: true }),
      P('p', [A('obj', 'inbreve'), 'Le opere che chiediamo in prestito, con il valore da assicurare e le condizioni della sala.']),
      P('h2', ['Le opere']),
      { k: 'tbl', id: 't1', head: 1, cols: [0.08, 0.5, 0.14, 0.28], bord: 'grid', shd: { '0': '#efe9dc' }, rows: [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => `c:t1:${r}:${c}`)) },
      P('p', ['Il valore da assicurare è la somma dei valori delle tre opere:'], { sb: 8 }),
      P('p', [A('obj', 'eq1')], { al: 'center', sb: 2, sa: 10 }),
      P('h2', ['Le condizioni della sala']),
      P('p', ['Luce: non oltre 150 lux, senza ultravioletti.'], { list: { t: 'ul', lv: 0 }, sa: 2 }),
      P('p', ['Temperatura fra 18 e 22 gradi; umidità relativa fra il 45 e il 55 per cento.'], { list: { t: 'ul', lv: 0 }, sa: 2 }),
      P('p', ['Sorveglianza negli orari di apertura; di notte, allarme collegato.'], { list: { t: 'ul', lv: 0 } }),
      P('quote', ['Il prestatore può ritirare l\'opera in ogni momento, con un preavviso di dieci giorni.']),
      P('h2', ['I tempi']),
      P('p', ['Ritiro: seconda settimana di marzo.'], { list: { t: 'ol', lv: 0 }, sa: 2 }),
      P('p', ['Allestimento: dal 15 al 19 marzo.'], { list: { t: 'ol', lv: 0 }, sa: 2 }),
      P('p', ['Restituzione: entro il 30 giugno.'], { list: { t: 'ol', lv: 0 }, sect: { cols: 1, restart: false, hdr: 'hdr:1', ftr: 'ftr:1', start: 'page' } }),
      P('h1', ['Allegato B']),
      P('p', ['A chi chiediamo le opere, e chi risponde per ciascuna. L\'elenco segue l\'ordine del percorso in sala.'], { sa: 10 }),
      ...[
        ['Museo Rossi', 'Via dei Mille 12, Verona. Risponde la dott.ssa Elena Ferri, conservatrice. Presta «Le barche».'],
        ['Collezione Bassi', 'Corso Porta Nuova 4, Verona. Risponde il signor Andrea Bassi. Presta il «Ritratto di S.».'],
        ['Archivio del porto', 'Lungolago 1, Bardolino. Risponde l\'archivista, Marta Gelmini. Presta la «Veduta del porto».'],
        ['Assicurazione', 'Polizza chiodo a chiodo con Assicura Arte, n. 2026/118: copre trasporto, allestimento e sosta in sala.'],
        ['Trasporto', 'Ditta Trasporti d\'arte Leoni, con furgone climatizzato e due accompagnatori per ogni viaggio.'],
        ['Allestimento', 'Lo studio Fontana prepara le pareti, la luce e le didascalie; il cantiere dura cinque giorni.'],
      ].flatMap(([h, t]) => [P('h3', [h]), P('p', [t], { sa: 8 })]),
    ],
    'hdr:1': [P('hdr', ['Biblioteca civica · Sala delle mostre'])],
    'hdr:2': [P('hdr', ['Allegato B · I prestatori'])],
    'ftr:1': [P('ftr', ['Lettera di prestito'])],
    'fn:n1': [P('fn', ['Inventario 1921/14. Il quadro è già stato prestato nel 2019 al Museo di Trento, alle stesse condizioni.'])],
    'fn:n2': [P('fn', ['La luce si misura col luxmetro all\'altezza dell\'opera, a sala aperta.'])],
    'en:e1': [P('fn', ['Il modello del verbale è quello della Soprintendenza, edizione 2024.'])],
    'tb:inbreve': [P('box', [R('In breve', { b: true })], { sa: 4 }), P('box', ['3 opere, 88.700 € da assicurare.']), P('box', ['In sala dal 21 marzo al 30 giugno 2027.'])],
  };
  const cells = [[['N.'], ['Opera'], ['Anno'], ['Valore assicurato']], [['1'], ['Le barche, olio su tela'], ['1921'], ['48.000 €']], [['2'], ['Ritratto di S., olio su tavola'], ['1908'], ['31.500 €']], [['3'], ['Veduta del porto, acquerello'], ['1913'], ['9.200 €']]];
  cells.forEach((row, r) => row.forEach((t, c) => { S[`c:t1:${r}:${c}`] = [P('tab', [r === 0 ? R(t[0], { b: true }) : t[0]], c === 3 ? { al: 'right' } : {})]; }));
  const objs = {
    barche: { k: 'img', art: 'barche', wrap: 'square', x: 303, y: 2, w: 148, h: 111, alt: '«Le barche», olio su tela, 1921', cap: '' },
    inbreve: { k: 'tb', wrap: 'square', x: 300, y: 0, w: 151, h: 0, fill: '#f6f1e6', line: '#cfc4ab' },
    eq1: { k: 'eq', wrap: 'inline', src: 'V = \\sum_i v_i = 48 000 + 31 500 + 9 200 = 88 700 €' },
  };
  const comments = [{ id: 'c1', who: 'Elena', when: 'oggi, 09:14', text: 'Il trasportatore è libero solo l\'11 e il 12: lo scriviamo?', replies: [{ who: DX_ME, when: 'oggi, 09:40', text: 'Sì, propongo giovedì 11.' }], done: false }];
  /* le parti che Fub tiene ma non sa ancora modificare: l'innesto le rimette dov'erano al salvataggio */
  const kept = [['Un grafico SmartArt', 'nell\'Allegato A, dopo la tabella'], ['I campi di un modulo', 'firma e data, in fondo alla lettera']];
  return { S, objs, comments, kept, last: { cols: 2, restart: true, hdr: 'hdr:2', ftr: 'ftr:1', start: 'page' }, set: { paper: 'a4', land: false, marg: 'normal', head: true, foot: true, pnum: 'center' } };
}
function dxSampleVerbale() {
  const P = dxP, R = dxR;
  const S = {
    body: [
      P('h1', ['Verbale di consegna']),
      P('p', ['Oggi, ', R('…… marzo 2027', { hl: '#ffe66b' }), ', nella sala grande della Biblioteca civica, il Museo Rossi consegna l\'opera descritta qui sotto.']),
      { k: 'tbl', id: 'v1', head: 0, cols: [0.32, 0.68], bord: 'horiz', shd: {}, rows: [0, 1, 2, 3].map((r) => [0, 1].map((c) => `c:v1:${r}:${c}`)) },
      P('h2', ['Lo stato dell\'opera']),
      P('p', ['Cornice integra, nessun distacco di colore.'], { list: { t: 'ul', lv: 0 }, sa: 2 }),
      P('p', ['Retro: etichetta della mostra del 2019 al Museo di Trento.'], { list: { t: 'ul', lv: 0 }, sa: 2 }),
      P('p', ['Cassa aperta alla presenza di entrambe le parti.'], { list: { t: 'ul', lv: 0 } }),
      P('p', ['Per il Museo Rossi\t\t\tPer la Biblioteca civica'], { sb: 28 }),
      P('p', ['…………………………\t\t\t…………………………']),
    ],
    'hdr:1': [P('hdr', ['Biblioteca civica · Verbale'])], 'ftr:1': [P('ftr', [''])],
  };
  [['Opera', '«Le barche», olio su tela'], ['Anno', '1921'], ['Misure', '74 × 98 cm, con cornice 92 × 116'], ['Inventario', '1921/14']].forEach(([a, b], r) => { S[`c:v1:${r}:0`] = [P('tab', [R(a, { b: true })])]; S[`c:v1:${r}:1`] = [P('tab', [b])]; });
  return { S, objs: {}, comments: [], kept: [], last: { cols: 1, restart: false, hdr: 'hdr:1', ftr: 'ftr:1', start: 'page' }, set: { paper: 'a4', land: false, marg: 'normal', head: true, foot: false, pnum: 'right' } };
}
function dxSampleVecchio() {
  const P = dxP;
  const S = {
    body: [
      P('h1', ['Elenco delle opere, 2019']),
      P('p', ['Le opere della mostra «Il lago dipinto», Museo di Trento, dal 4 maggio al 1° settembre 2019.']),
      ...['«Le barche», olio su tela, 1921 — Museo Rossi', '«Mattino a Lazise», olio su tavola, 1915 — collezione privata', '«Veduta del porto», acquerello, 1913 — Archivio del porto', '«Pescatori», carboncino, 1910 — Collezione Bassi'].map((t) => P('p', [t], { list: { t: 'ol', lv: 0 }, sa: 2 })),
      P('p', ['Il catalogo è esaurito; una copia sta nella biblioteca del museo.'], { sb: 10 }),
    ],
    'hdr:1': [P('hdr', [''])], 'ftr:1': [P('ftr', [''])],
  };
  return { S, objs: {}, comments: [], kept: [], last: { cols: 1, restart: false, hdr: 'hdr:1', ftr: 'ftr:1', start: 'page' }, set: { paper: 'a4', land: false, marg: 'normal', head: false, foot: false, pnum: 'none' } };
}
const DX_SAMPLES = { 'docx-lettera': dxSampleLettera, 'docx-verbale': dxSampleVerbale, 'docx-vecchio': dxSampleVecchio };
const dxFmtOf = (id) => ((N[id] && N[id].t.match(/\.(\w+)$/)) || [0, 'docx'])[1].toLowerCase();
