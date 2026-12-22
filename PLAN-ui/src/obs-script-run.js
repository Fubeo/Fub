/* ——— v25: gli script dalla parte di Fub: che cosa entra nella scatola, le domande, ciò che torna ———
   La scatola (scWorkerRT, in obs-script.js) riceve un sorgente fatto di pezzi e una fotografia del vault. Qui si
   montano i pezzi, si risponde alle domande col gradino di Impostazioni › Script e, alla fine, si applicano le
   scritture tutte insieme, con un solo «Annulla». Gli script che cambiano qualcosa, usano internet o avviano un
   programma (e quelli che si fermano con un errore) finiscono nel registro di Impostazioni › Script. */
const SC_LV = ['off', 'vault', 'net', 'all'];
const SC_LVNAME = { off: 'Spenti', vault: 'Solo il vault', net: 'Vault e internet', all: 'Tutto il computer' };
const SC = {
  asked: false, log: [], cache: new Map(), busy: new Map(), last: {}, seq: 0,
  /* il computer finto, fuori dal vault: lo vedono solo gli script col gradino «Tutto il computer» */
  fs: { '/home/utente/Documenti/citazioni.txt': 'Fatti non foste a viver come bruti, ma per seguir virtute e canoscenza.\nNel mezzo del cammin di nostra vita mi ritrovai per una selva oscura.\n', '/home/utente/Documenti/lista-della-spesa.txt': 'pane\nlatte\nmele\n' },
  dirs: ['/home/utente', '/home/utente/Documenti', '/home/utente/Esportazioni', '/tmp'],
};
const scLevel = () => setGet('script.level');
const scAtLeast = (l) => SC_LV.indexOf(scLevel()) >= SC_LV.indexOf(l);
const scLvErr = (l, what) => Object.assign(new Error(`Lo script vuole ${what}: serve il gradino «${SC_LVNAME[l]}» in Impostazioni › Script.`), { level: l });
const scRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function scOpenSettings() { show('impostazioni'); requestAnimationFrame(() => setJump('script.level')); }

/* gli aiutanti delle date (gli stessi del simulatore) diventano testo e aprono il sorgente della scatola */
let SC_HELP = null;
function scHelpers() {
  if (SC_HELP) return SC_HELP;
  const J = (k, v) => `const ${k} = ${JSON.stringify(v)};`, A = (k, f) => `const ${k} = ${f};`;
  const obj = (k, o) => `const ${k} = {${Object.entries(o).map(([x, f]) => `${JSON.stringify(x)}: ${typeof f === 'function' ? String(f) : JSON.stringify(f)}`).join(', ')}};`;
  SC_HELP = [J('OB_TIME', OB_TIME), J('OB_GG', OB_GG), J('MESI', MESI), J('GIORNI', GIORNI), J('TODAY', TODAY), `const OB_MOM = ${OB_MOM};`,
    A('isoOf', isoOf), A('dateOf', dateOf), A('addDays', addDays), A('dow', dow), A('tkMonthEnd', tkMonthEnd), obj('DV_LUX', DV_LUX),
    ...[obIsoWeek, obMoment, obMomentParse, obShift, obMomentObj, tkAddMonths, dvLuxon].map(String),
    `const __SC = (${scWorkerRT})();`].join('\n');
  return SC_HELP;
}

/* ——— i file .js del vault ——— */
const scJsIds = () => Object.keys(N).filter((id) => N[id].js && N[id].ob && !N[id].gone);
const scTcfg = () => OBS.cfg['templater-obsidian'] || {};
const scUserDir = () => String(scTcfg().user_scripts_folder || '').replace(/^\/+|\/+$/g, '');
const scJsBase = (id) => tkPath({ id }).split('/').pop().replace(/\.js$/i, '');
/* il nome con cui il codice lo chiama: il file senza .js (o la cartella, se il file è view.js) */
function scJsTok(id) { const s = tkPath({ id }).replace(/\.js$/i, '').split('/'), b = s.pop(); return (b.toLowerCase() === 'view' && s.length ? s.pop() : b).toLowerCase(); }
const scViewKey = (id) => tkPath({ id }).replace(/\.js$/i, '').replace(/\/view$/i, '').toLowerCase();
/* che cosa è: uno script personale di Templater, un modulo/comando (module.exports) o una vista di DataviewJS */
function scJsRole(id) {
  const p = tkPath({ id }), u = scUserDir();
  if (u && p.startsWith(u + '/')) return 'user';
  return /\bmodule\.exports\b|\bexports\.[\w$]+\s*=/.test(N[id].md || '') ? 'cmd' : 'view';
}

/* ——— un modello diventa codice: il testo si aggiunge a tR, <%* %> resta codice, <% %> si aggiunge; riga per riga ——— */
function scTplCompile(md, run) {
  const parts = tpTags(obCorePlaceholders(md, run)), out = [], map = [];
  const push = (s, at) => { s.split('\n').forEach((x, i) => { out.push(x); map.push(at + i); }); };
  let ln = 1, prevR = '';
  for (const p of parts) {
    if (p.text !== undefined) {
      let t = p.text;
      if (prevR === '_') t = t.replace(/^\s+/, ''); else if (prevR === '-') t = t.replace(/^\r?\n/, '');
      if (t) push(`tR += ${JSON.stringify(t)};`, ln);
      ln += (p.text.match(/\n/g) || []).length; prevR = ''; continue;
    }
    if (p.trimL) push(p.trimL === '_' ? "tR = tR.replace(/\\s+$/, '');" : "tR = tR.replace(/\\r?\\n$/, '');", ln);
    const L = p.code.split('\n');
    if (p.kind === '*') { push(p.code, ln); push(';', ln + L.length - 1); }
    else { push('tR += __s(await (' + p.code, ln); push('));', ln + L.length - 1); }
    ln += (p.raw.match(/\n/g) || []).length; prevR = p.trimR;
  }
  return { out: out.join('\n'), map };
}
const SC_INC = /tp\.file\.include\(\s*["'`]\[\[([^\]|#]+)/g;
/* serve la scatola? Solo per ciò che il piccolo interprete non sa fare: il resto dei modelli resta com'era */
const SC_BOX = /\btp\.(user|web|obsidian|app|hooks)\b|\btp\.file\.(create_new|find_tfile)\b|\brequire\s*\(|\bapp\.|\bnew\s+Notice\b|\bfetch\s*\(|\brequestUrl\b/;
function tpBoxWhy(md, depth = 0) {
  const why = [];
  for (const p of tpTags(md || '')) {
    if (p.text !== undefined) continue;
    const m = SC_BOX.exec(p.code); if (m) { why.push(m[0].replace(/\s*\($/, '')); continue; }
    try { const a = tpParse(p.code); if (p.kind === '=' && (a.body.length !== 1 || a.body[0][0] !== 'ex')) why.push('più di un\'espressione'); } catch (e) { why.push(e.message); }
  }
  if (depth < 3) for (const m of String(md || '').matchAll(SC_INC)) { const t = obResolve(m[1].trim()); if (t && N[t] && typeof N[t].md === 'string') why.push(...tpBoxWhy(N[t].md, depth + 1)); }
  return [...new Set(why)];
}

/* ——— il sorgente della scatola: gli aiutanti, gli script usati, i modelli inclusi, il codice; e dove sta ogni riga ——— */
function scSource(kind, o) {
  const B = [], segs = [];
  const add = (text, seg) => { const from = B.length + 1; for (const l of String(text).split('\n')) B.push(l); if (seg) segs.push({ ...seg, from, to: B.length }); };
  add(scHelpers());
  let text = o.code; const incs = [];
  if (kind === 'tpl') {
    const seen = new Set([o.id]); let q = [o.code];
    for (let d = 0; d < 3 && q.length; d++) {
      const nq = [];
      for (const c of q) for (const m of c.matchAll(SC_INC)) { const t = obResolve(m[1].trim()); if (t && !seen.has(t) && N[t] && typeof N[t].md === 'string') { seen.add(t); incs.push(t); nq.push(N[t].md); text += '\n' + N[t].md; } }
      q = nq;
    }
  }
  /* entrano solo i file .js che il codice nomina (e quelli che nominano loro) */
  const used = [], all = scJsIds().filter((j) => j !== o.id); let grew = true;
  while (grew) {
    grew = false;
    for (const j of all) if (!used.includes(j) && new RegExp(`(^|[^\\w$])${scRe(scJsTok(j))}(?![\\w$])`, 'i').test(text)) { used.push(j); text += '\n' + N[j].md; grew = true; }
  }
  for (const j of used) {
    const seg = { who: obName(j), file: tkPath({ id: j }), id: j, base: 1 };
    if (scJsRole(j) === 'view') { add(`__SC.view(${JSON.stringify(scViewKey(j))}, async function (dv, input, app, moment, Notice, require, console, fetch, requestUrl) {`); add(N[j].md, seg); add('});'); }
    else { add(`__SC.mod(${JSON.stringify(scJsTok(j))}, function (module, exports, require, app, moment, Notice, console, fetch, requestUrl) {`); add(N[j].md, seg); add('});'); }
  }
  for (const t of incs) {
    const c = scTplCompile(N[t].md, o.run), k1 = obName(t).toLowerCase(), k2 = tkPath({ id: t }).replace(/\.md$/i, '').toLowerCase();
    add("{ const __f = async function (tp, app, moment, Notice, require, console, fetch, requestUrl) { let tR = '';");
    add(c.out, { who: N[t].t, file: tkPath({ id: t }), id: t, map: c.map });
    add(`return tR; }; __SC.inc(${JSON.stringify(k1)}, __f); __SC.inc(${JSON.stringify(k2)}, __f); }`);
  }
  const head = 'async function __main(dv, app, tp, moment, Notice, require, module, exports, console, input, fetch, requestUrl, __s) {';
  const seg = { who: o.who, file: o.file, id: o.id, base: o.line || 1 };
  if (kind === 'tpl') { const c = scTplCompile(o.code, o.run); add(head + " let tR = '';"); add(c.out, { ...seg, map: c.map }); add('return tR;\n}'); }
  else if (kind === 'inline') { add(head + ' return ('); add(o.code, seg); add(');\n}'); }
  else { add(head); add(o.code, seg); add(kind === 'cmd' ? "\nif (typeof module.exports === 'function') return await module.exports({ app, obsidian: require('obsidian'), dv, moment, Notice, require });\n}" : '\n}'); }
  add('__SC.ready(__main);');
  const userNames = used.filter((j) => scJsRole(j) === 'user').map(scJsBase);
  return { text: B.join('\n'), segs, used, incs, userNames };
}
/* una riga del sorgente della scatola → il file e la riga dove l'utente l'ha scritta */
function scLineOf(segs, line) {
  const s = segs.find((x) => line >= x.from && line <= x.to); if (!s) return null;
  return { who: s.who, file: s.file, id: s.id, line: s.map ? s.map[line - s.from] : s.base + (line - s.from) };
}
const scWhere = (at) => `riga ${at.line} di ${at.file}`;

/* ——— la fotografia del vault che la scatola riceve ——— */
function scSnap(kind, o, src) {
  const notes = [];
  for (const id of Object.keys(N)) {
    const n = N[id]; if (!n.ob || n.gone || n.view || typeof n.md !== 'string') continue;
    const path = tkPath({ id }), s = path.split('/'), file = s.pop(), m = /\.([^.]+)$/.exec(file);
    const e = { id, path, name: file.replace(/\.[^.]+$/, ''), folder: s.join('/'), ext: m ? m[1].toLowerCase() : 'md', md: n.md, fm: {}, tags: [], links: [], heads: [], ctime: n.ctime || TODAY, mtime: n.mtime || n.ctime || TODAY, tpl: false, dv: null };
    if (!n.js && !n.base) {
      const x = obIndex(id);
      Object.assign(e, { fm: x.data || {}, tags: [...x.tags], links: [...x.links], heads: x.heads.map((h) => ({ t: h.t, level: ((/^#+/.exec(x.L[h.line] || '') || [''])[0].length) || 1 })), tpl: obIsTpl(id) });
      if (!e.tpl) { const pg = JSON.parse(JSON.stringify(dvPage(id), (k, v) => (k === '$task' && v ? { id: v.id, line: v.line } : v))); if (pg.file) pg.file.inlinks = linksIn(id).filter((i) => N[i].ob).map((i) => dvLinkId(i)); e.dv = pg; }
    }
    notes.push(e);
  }
  const tc = scTcfg(), list = setGet('script.programs') || [];
  return {
    kind, level: scLevel(), thisId: o.thisId !== undefined ? o.thisId : o.id && N[o.id] && N[o.id].ob ? o.id : null, notes,
    fs: { ...SC.fs }, dirs: [...SC.dirs], home: '/home/utente', vroot: '/home/utente/Vault', vname: 'Vault', today: TODAY, time: OB_TIME,
    allowed: [...list], ask: setGet('script.ask-program') !== false, userNames: src.userNames,
    pairs: tc.enable_system_commands ? (tc.templates_pairs || []).filter((p) => p && p[0] && p[1]) : [], dvcfg: { ...DV_CFG() }, input: o.input == null ? null : o.input, tp: o.tp || null,
  };
}

/* ——— un'esecuzione: un Worker nuovo, il tempo che scorre solo quando nessuno sta rispondendo a una domanda ——— */
function scRun(kind, o) {
  return new Promise((resolve) => {
    let src, G;
    try { src = scSource(kind, o); G = scSnap(kind, o, src); } catch (e) { resolve({ ok: false, msg: e.message, ms: 0, net: [], progs: [], fsl: [] }); return; }
    SC.seq++;   /* quante volte uno script è partito (lo guarda il banco di prova) */
    const url = URL.createObjectURL(new Blob([src.text], { type: 'text/javascript' }));
    const lim = kind === 'dv' || kind === 'inline' ? 2000 : 30000, st = { net: [], progs: [], fsl: [], once: new Set(), asking: 0 };
    let w = null, spent = 0, last = performance.now(), over = false, stop = null, tick = 0;
    const end = (r) => {
      if (over) return; over = true; clearInterval(tick); if (w) w.terminate(); URL.revokeObjectURL(url); if (stop) stop();
      if (OB_DLG && OB_DLG.sc === st) obDlgClose();
      resolve({ ...r, net: st.net, progs: st.progs, fsl: st.fsl, ms: Math.max(1, Math.round(spent)), used: src.used });
    };
    const where = (lines) => { for (const l of lines || []) { const x = scLineOf(src.segs, l); if (x) return x; } return null; };
    try { w = new Worker(url); } catch (e) { end({ ok: false, msg: `La scatola degli script non parte: ${e.message}` }); return; }
    w.onerror = (e) => { e.preventDefault(); end({ ok: false, msg: String(e.message || 'errore').replace(/^Uncaught\s+/, ''), at: where([e.lineno]) }); };
    w.onmessage = async (ev) => {
      const m = ev.data;
      if (m.t === 'ask') {
        st.asking++; let a;
        try { a = { ok: true, v: await scAnswer(m, o, st) }; } catch (e) { a = { ok: false, err: e.message, cancel: !!e.cancel, level: e.level || null }; }
        st.asking--; last = performance.now();
        if (!over) w.postMessage({ t: 'ans', k: m.k, ...a });
      } else if (m.t === 'log') (m.e.what === 'prog' ? st.progs : st.fsl).push({ text: m.e.text, ok: m.e.ok });
      else if (m.t === 'notice') toast(`<b>${esc(o.who)}</b>: ${esc(m.msg)}`);
      else if (m.t === 'fail') end({ ok: false, msg: m.msg, at: where(m.lines), cancel: m.cancel, level: m.level, logs: m.logs });
      else if (m.t === 'done') end({ ok: true, r: m });
    };
    tick = setInterval(() => {
      const now = performance.now(); if (!st.asking) spent += now - last; last = now;
      if (spent > lim) end({ ok: false, msg: `Lo script ci ha messo troppo (più di ${lim / 1000} secondi): l'ho fermato.` });
      else if (!stop && lim > 2000 && spent > 1000 && !st.asking) stop = toast(`<b>${esc(o.who)}</b> sta lavorando…`, { action: 'Ferma', run: () => end({ ok: false, msg: 'L\'hai fermato tu.', stopped: true }), log: false, ms: 600000 });
    }, 100);
    w.postMessage({ t: 'go', g: G });
  });
}

/* ——— le domande della scatola: le risposte le dà Fub (il gradino) o la persona (le finestrelle) ——— */
async function scAnswer(m, o, st) {
  const d = m.data, run = o.run || (o.run = { asked: 0, tplName: o.who });
  if (m.op === 'prompt') return tpAsk({ kind: 'prompt', run, text: d.text, def: d.def, multi: d.multi, thr: d.thr, escNote: o.escNote });
  if (m.op === 'pick') { const n = d.limit > 0 ? Math.min(d.limit, d.labels.length) : d.labels.length; return tpAsk({ kind: 'pick', run, labels: d.labels.slice(0, n), items: d.labels.slice(0, n).map((x, k) => k), ph: d.ph, thr: d.thr, escNote: o.escNote }); }
  if (m.op === 'net') {
    if (!scAtLeast('net')) throw scLvErr('net', `usare internet (${d.what || d.url})`);
    st.net.push(d.url); return scNetBody(d);
  }
  if (m.op === 'run') {
    if (!scAtLeast('all')) throw scLvErr('all', `avviare un programma (${d.prog})`);
    const list = setGet('script.programs') || [];
    if (list.includes(d.prog) || setGet('script.ask-program') === false || st.once.has(d.prog)) return true;
    const v = await scAskProgram(o.who, d.prog, d.line, st);
    if (v === 'no') throw new Error(`Hai detto di no: «${d.prog}» non è partito.`);
    if (v === 'once') { st.once.add(d.prog); return { once: true }; }
    setPut('script.programs', [...list, d.prog]);
    return true;
  }
  throw new Error(`domanda sconosciuta: ${m.op}`);
}
/* internet nel simulatore è finto: risposte d'esempio */
function scNetBody(d) {
  if (/daily_quote|quote/i.test(d.url)) return { status: 200, type: 'application/json', body: JSON.stringify({ quote: 'Fatti non foste a viver come bruti, ma per seguir virtute e canoscenza.', author: 'Dante Alighieri' }) };
  if (/random_picture|unsplash/.test(d.url)) return { status: 200, type: 'image/jpeg', body: '' };
  return { status: 200, type: 'application/json', body: JSON.stringify({ simulatore: true, url: d.url, nota: 'Internet nel simulatore è finto: questa è una risposta d\'esempio.' }) };
}
/* «Lo script vuole avviare pandoc»: Sempre · Solo ora · No (Esc vuol dire No) */
function scAskProgram(who, prog, line, st) {
  return new Promise((resolve) => {
    let done = false; const fin = (v) => { if (!done) { done = true; resolve(v); } };
    obDlgOpen(`<div class="ob-dlg-h">${ic('code', 16)}<span>${esc(who)}</span><small>vuole avviare un programma</small></div>
      <p class="sc-ask-p">Lo script «${esc(who)}» vuole avviare <code class="sc-prog">${esc(prog)}</code>.</p><pre class="sc-ask-cmd">${esc(line)}</pre>
      <p class="sc-ask-note">Un programma avviato non sta nella scatola: può fare ciò che puoi fare tu.</p>
      <div class="ob-dlg-f"><span class="ob-dlg-note">Esc vuol dire No</span><button type="button" data-sc-prog="no">No</button><button type="button" data-sc-prog="always">Sempre</button><button type="button" class="ob-pri-btn" data-sc-prog="once" data-ob-focus>Solo ora</button></div>`,
    { cls: 'sc-ask', label: `${who} vuole avviare ${prog}`, onCancel: () => fin('no') });
    OB_DLG.sc = st;
    OB_DLG.el.addEventListener('click', (e) => { const b = e.target.closest('[data-sc-prog]'); if (!b) return; const v = b.dataset.scProg; obDlgClose(); fin(v); });
  });
}
/* la prima volta, per un modello o un comando: la stessa domanda della scheda nella nota, in una finestrella */
function scAllow() {
  return new Promise((resolve) => {
    let done = false; const fin = (v) => { if (!done) { done = true; scSetAllowed(v); resolve(v); } };
    obDlgOpen(`<div class="ob-dlg-h">${ic('code', 16)}<span>Script in questo vault</span></div><p class="sc-ask-p">${scAskText()}</p><p class="sc-ask-note">Puoi cambiare idea quando vuoi in Impostazioni › Script.</p>
      <div class="ob-dlg-f"><span class="ob-dlg-note">Esc vuol dire Non ora</span><button type="button" data-sc-modal="no">Non ora</button><button type="button" class="ob-pri-btn" data-sc-modal="yes" data-ob-focus>Sì</button></div>`,
    { cls: 'sc-ask', label: 'Script in questo vault', onCancel: () => fin(false) });
    OB_DLG.el.addEventListener('click', (e) => { const b = e.target.closest('[data-sc-modal]'); if (!b) return; obDlgClose(); fin(b.dataset.scModal === 'yes'); });
  });
}
function scSetAllowed(yes) {
  SC.asked = true;
  if (yes) setPut('script.level', 'vault'); else { SC.cache.clear(); obRefresh(); }
}
/* quanti script ha il vault, per la prima domanda */
function scCount() {
  let dv = 0, tp = 0, cmd = 0;
  for (const id of Object.keys(N)) {
    const n = N[id]; if (!n.ob || n.gone || typeof n.md !== 'string') continue;
    if (n.js) { const r = scJsRole(id); if (r === 'view') dv++; else if (r === 'user') tp++; else cmd++; continue; }
    if (n.base) continue;
    if (obIsTpl(id)) { if (tpBoxWhy(n.md).length) tp++; continue; }
    dv += (n.md.match(/^\s*```dataviewjs\s*$/gm) || []).length + (n.md.match(/`\$= [^`]+`/g) || []).length;
  }
  return { n: dv + tp + cmd, dv, tp, cmd };
}
function scAskText() {
  const c = scCount(), parts = [['DataviewJS', c.dv], ['Templater', c.tp], ['comandi', c.cmd]].filter((x) => x[1]).map(([n, k]) => `${n} ${k}`).join(', ');
  return `Questo vault ha ${c.n === 1 ? 'uno script' : `${c.n} script`}${parts ? ` (${parts})` : ''}. Possono leggere e cambiare le note di questo vault, nient'altro. Li lascio girare?`;
}

/* ——— applicare ciò che lo script vuole cambiare: tutto insieme, un solo «Annulla» ——— */
function scUnlist(id) {
  const rm = (list) => { const k = list.indexOf(id); if (k >= 0) { list.splice(k, 1); return true; } return list.some((x) => isDir(x) && rm(x[2])); };
  if (!rm(TREE)) { const k = ROOT.indexOf(id); if (k >= 0) ROOT.splice(k, 1); }
}
function scList(id, path) {
  if (path.length) { exFolderMake(path); const d = findDir(dirKey(path)); if (d) { d[2].push(id); return; } }
  ROOT.push(id);
}
function scSplit(p) { const s = String(p).split('/').filter(Boolean), file = s.pop() || 'Senza titolo.md'; return { path: s, file, t: file.replace(/\.(md|js|base)$/i, ''), ext: ((/\.([^.]+)$/.exec(file) || [])[1] || 'md').toLowerCase() }; }
function scCreate(p, md) {
  const s = scSplit(p), id = `ob-n${++OB_SEQ}`;
  N[id] = { t: s.t, e: s.ext === 'js' ? '📜' : '📄', w: 0, ob: true, md, path: s.path, dir: s.path[0] || '', ctime: TODAY, ...(s.ext !== 'md' ? { file: s.file } : {}), ...(s.ext === 'js' ? { js: true } : {}) };
  OBS.orig[id] = md;
  scList(id, s.path);
  return id;
}
function scMove(id, to) {
  const n = N[id], s = scSplit(to), had = !!n.file;
  scUnlist(id); n.path = s.path; n.dir = s.path[0] || ''; n.t = s.t;
  if (had || s.ext !== 'md') n.file = s.file; else delete n.file;
  scList(id, s.path);
}
function scApply(r, who, o = {}) {
  const ws = r.writes || [], before = new Map(), made = [], touched = new Set(), gone = [], open = [];
  const keep = (id) => { if (!before.has(id)) { const n = N[id]; before.set(id, { md: n.md, t: n.t, file: n.file, path: [...(n.path || [])], dir: n.dir, gone: !!n.gone, trash: false }); } };
  for (const w of ws) {
    if (w.op === 'create') { const id = scCreate(w.path, w.md); made.push(id); touched.add(id); if (w.open) open.push(id); continue; }
    if (!N[w.id] || N[w.id].gone) continue;
    keep(w.id);
    if (w.op === 'modify') { N[w.id].md = w.md; touched.add(w.id); }
    else if (w.op === 'rename') { scMove(w.id, w.to); touched.add(w.id); }
    else if (w.op === 'delete') { const n = N[w.id]; n.gone = true; S.trash.unshift({ t: n.t, id: w.id, when: 'adesso' }); before.get(w.id).trash = true; dropFromPanes(w.id); gone.push(w.id); touched.delete(w.id); }
  }
  const outside = Object.keys(r.fsw || {});
  Object.assign(SC.fs, r.fsw || {}); for (const d of r.dirs || []) if (!SC.dirs.includes(d)) SC.dirs.push(d);
  OB_NAMES = null;
  for (const id of touched) obChanged(id, { note: `Script: ${who}` });
  if (gone.length) renderStack(true);
  renderSide(true);
  const n = touched.size + gone.length;
  const names = [...touched, ...gone].map((id) => N[id].t), ap = { n, names, made, outside, log: null };
  if (n || outside.length) {
    const what = [n ? `${n === 1 ? 'una nota' : `${n} note`}` : '', outside.length ? `${outside.length === 1 ? 'un file' : `${outside.length} file`} fuori dal vault` : ''].filter(Boolean).join(' e ');
    toast(`Lo script <b>${esc(who)}</b> ha cambiato ${what}${outside.length ? ' (quelli fuori dal vault non si annullano)' : ''}`, n ? { action: 'Annulla', run: () => scUndo(before, made, who, ap.log), ms: 9000 } : {});
  }
  if (!o.noOpen) { for (const id of open) show(id); for (const id of r.opens || []) if (N[id] && !N[id].gone) show(id); }
  return ap;
}
function scUndo(before, made, who, entry) {
  for (const id of made) { const n = N[id]; if (!n) continue; n.gone = true; scUnlist(id); dropFromPanes(id); }
  for (const [id, b] of before) {
    const n = N[id]; if (!n) continue;
    if (b.trash) { const k = S.trash.findIndex((x) => x.id === id); if (k >= 0) S.trash.splice(k, 1); }
    if (n.path.join('/') !== b.path.join('/') || n.t !== b.t) { scUnlist(id); scList(id, b.path); }
    Object.assign(n, { md: b.md, t: b.t, path: b.path, dir: b.dir, gone: b.gone }); if (b.file === undefined) delete n.file; else n.file = b.file;
  }
  OB_NAMES = null; SC.cache.clear();
  for (const id of before.keys()) if (!N[id].gone) obChanged(id, { note: `Annullato: ${who}` });
  for (const id of made) obIndex(id);
  if (entry) { entry.undone = true; scLogPaint(); }
  renderSide(true); renderStack(true); obRefresh();
  toast(`Annullato: le note sono tornate com'erano prima di <b>${esc(who)}</b>.`);
}

/* ——— il registro: quando, quale script, che cosa ha cambiato, dove è andato, che cosa ha avviato ——— */
function scLogAdd(e) {
  const d = new Date(), at = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const x = { at, ...e, undone: false }; SC.log.unshift(x); if (SC.log.length > 100) SC.log.length = 100;
  scLogPaint(); return x;
}
function scLogPaint() { const el = document.getElementById('sc-log'); if (el) el.outerHTML = scLogHTML(); }
/* che cosa va nel registro: ciò che è uscito dalla fotografia (scritture, internet, programmi, file) o un errore */
function scLogMaybe(kind, o, res, ap) {
  const did = (ap && (ap.n || ap.outside.length)) || res.net.length || res.progs.length || res.fsl.length;
  if (res.ok && !did) return null;
  const x = scLogAdd({ kind, who: o.who, file: o.file, notes: ap ? ap.names : [], outside: ap ? ap.outside : [], sites: [...new Set(res.net)], progs: res.progs.map((p) => p.text), fs: res.fsl.map((p) => p.text), ok: res.ok, msg: res.ok ? '' : res.msg, ms: res.ms });
  if (ap) ap.log = x;
  return x;
}

/* ——— la cache dei blocchi: si ricalcola solo se cambia una nota che lo script ha letto ——— */
function scStamp(id) { const n = N[id]; if (!n || n.gone) return 'x'; return `${n.ob && typeof n.md === 'string' ? obIndex(id).rev : 0}:${n.t}:${(n.path || []).join('/')}:${n.file || ''}`; }
function scAllSig() { let s = ''; for (const id of Object.keys(N)) if (N[id].ob && !N[id].gone && !N[id].view) s += `${id}=${scStamp(id)};`; return s; }
function scFresh(c) { if (c.stale) return false; return c.all != null ? c.all === scAllSig() : [...c.ids].every(([i, s]) => scStamp(i) === s); }
function scQueue(key, sig, fn) {
  const b = SC.busy.get(key);
  if (b) { if (b.sig !== sig) { b.sig = sig; b.next = fn; } return; }   /* sta già girando: riparte dopo solo se il codice è cambiato */
  const st = { sig, next: null }; SC.busy.set(key, st);
  setTimeout(async () => {
    let f = fn;
    while (f) { st.next = null; try { await f(); } catch (e) { console.error(e); } f = st.next; }
    SC.busy.delete(key);
  }, 0);
}
/* il risultato prende il posto del segnaposto (in tutti i riquadri che mostrano la nota), il fuoco resta dov'era */
function scPatch(key, h) {
  for (const el of $$(`[data-sc-key="${CSS.escape(key)}"]`)) {
    const a = document.activeElement, f = a && el.contains(a) ? [...a.attributes].find((x) => x.name.startsWith('data-sc-')) : null;
    const tmp = document.createElement('template'); tmp.innerHTML = h; const nu = tmp.content.firstElementChild; if (!nu) continue;
    el.replaceWith(nu);
    if (f) { const g = nu.querySelector(`[${f.name}="${CSS.escape(f.value)}"]`); if (g) g.focus({ preventScroll: true }); }
  }
}
async function scCached(key, kind, o, draw) {
  const pre = new Map(); for (const id of Object.keys(N)) if (N[id].ob && !N[id].gone && !N[id].view) pre.set(id, scStamp(id));
  const allPre = scAllSig();
  const res = await scRun(kind, o);
  let ap = null, frozen = false;
  if (res.ok && (res.r.writes.length || Object.keys(res.r.fsw).length)) { frozen = true; ap = scApply(res.r, o.who, { noOpen: true }); }
  scLogMaybe(kind, o, res, ap);
  const ids = new Map(), keep = (i) => { if (pre.has(i)) ids.set(i, pre.get(i)); };
  keep(o.id); for (const i of res.used || []) keep(i); if (res.ok) for (const i of res.r.reads) keep(i);
  const c = { code: o.code, h: draw(res), ids, all: res.ok && res.r.scanned ? allPre : null, frozen };
  SC.cache.set(key, c); scPatch(key, c.h);
  const b = SC.busy.get(key); if (!frozen && !scFresh(c) && b && !b.next) b.next = () => scCached(key, kind, o, draw);   /* una nota letta è cambiata mentre girava */
}

/* ——— DataviewJS: un blocco ```dataviewjs ——— */
function scDvBlock(id, at, code) {
  const key = `dv|${id}|${at}`;
  if (!DV_CFG().enableDataviewJs && !setGet('script.dv-force')) return scCard(key, at, code, 'Gli script di Dataview sono spenti nelle impostazioni di Dataview (Enable JavaScript Queries).', `<button type="button" class="sc-btn" data-sc-force>Accendili in Fub</button>`);
  if (scLevel() === 'off') {
    if (SC.asked) return scCard(key, at, code, 'Gli script sono spenti per questo vault: il codice resta nel file, così com\'è.', `<button type="button" class="sc-btn" data-sc-on>Accendili: solo il vault</button>`);
    /* la domanda una volta sola, nel primo blocco della nota: gli altri aspettano la stessa risposta */
    const first = obLines(N[id].md || '').findIndex((l) => /^\s*```dataviewjs\s*$/.test(l));
    if (first !== -1 && first !== at) return scCard(key, at, code, 'Aspetta la risposta alla domanda qui sopra.', '');
    return scCard(key, at, code, scAskText(), `<button type="button" class="ob-pri-btn" data-sc-allow="yes">Sì</button><button type="button" class="sc-btn" data-sc-allow="no">Non ora</button>`, true);
  }
  const c = SC.cache.get(key);
  if (c && c.code === code && !c.stale && (c.frozen || scFresh(c))) return c.h;
  const o = { code, id, at, who: `DataviewJS in «${N[id].t}»`, file: tkPath({ id }), line: at + 2 };
  scQueue(key, code, () => scCached(key, 'dv', o, (res) => (res.ok ? scDvHtml(key, id, at, code, res) : scErrHtml(key, at, code, res, 'DataviewJS', at + 2, id))));
  if (c && c.code === code) return c.h;   /* il risultato di prima resta finché arriva il nuovo: niente lampi */
  return `<div class="blk sc-dv sc-wait" data-t="query" data-ob-line="${at}" data-sc-key="${esc(key)}">${scBarHtml(key, 'DataviewJS', 'sta girando…')}<div class="sc-out"><span class="sc-dots" aria-label="Lo script sta girando"></span></div></div>`;
}
/* la scheda quando lo script non gira: perché, che cosa si può fare, e il codice */
function scCard(key, at, code, text, acts, ask) {
  return `<div class="blk sc-card${ask ? ' sc-first' : ''}" data-t="query" data-ob-line="${at}" data-sc-key="${esc(key)}"><div class="ob-q-h">${ic('code', 14)}<span>DataviewJS</span><span class="ob-q-n">${code.split('\n').length} righe</span></div><p>${text}</p><div class="sc-acts">${acts}<button type="button" class="sc-btn" data-sc-show aria-expanded="false">Mostra il codice</button></div><pre class="sc-src" hidden>${scJsHi(code)}</pre></div>`;
}
function scBarHtml(key, label, meta) {
  return `<div class="sc-bar"><span class="sc-lbl">${ic('code', 14)}${label}</span><span class="sc-meta">${meta}</span><span class="sc-sp"></span><button type="button" class="sc-ib" data-sc-again="${esc(key)}" aria-label="Esegui di nuovo" data-tip="Esegui di nuovo">${ic('restore', 14)}</button><button type="button" class="sc-ib" data-sc-show aria-expanded="false" aria-label="Mostra il codice" data-tip="Mostra il codice">${ic('eye', 14)}</button></div>`;
}
const SC_TAGS = new Set(['p', 'div', 'span', 'b', 'strong', 'i', 'em', 'small', 'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'mark', 'u', 's', 'del', 'sub', 'sup']);
function scPiece(p, id, at, k) {
  const v = (x) => dvShow(x, id);
  if (p.k === 'table') {
    if (!p.rows.length) return `<p class="sc-none">La tabella è vuota.</p>`;
    const cols = p.head.map((h, i) => ({ name: h, icon: dvIco(h, p.rows[0][i]) }));
    return `<div class="base sc-tab"><div class="bbody">${obBTable({ key: k, cols, rows: p.rows.map((r) => ({ cells: p.head.map((h, i) => v(r[i])) })), sortable: false })}</div></div>`;
  }
  if (p.k === 'list') return p.items.length ? obBList([{ rows: p.items.map((x) => ({ name: v(x) })) }]) : `<p class="sc-none">L'elenco è vuoto.</p>`;
  if (p.k === 'tasks') {
    const ts = p.items.map((t) => (N[t.id] && N[t.id].ob ? (obIndex(t.id).tasks || []).find((x) => x.line === t.line) : null)).filter(Boolean);
    if (!ts.length) return `<p class="sc-none">Nessun compito.</p>`;
    if (!p.group) return tkListHtml([{ path: [], items: ts }]);
    const g = new Map(); for (const t of ts) { if (!g.has(t.id)) g.set(t.id, []); g.get(t.id).push(t); }
    return tkListHtml([...g].map(([fid, items]) => ({ path: [N[fid].t], items })), { back: false });
  }
  if (p.k === 'p') return `<p class="sc-p">${v(p.v)}</p>`;
  if (p.k === 'span') return `<span class="sc-span">${v(p.v)}</span>`;
  if (p.k === 'h' || (p.k === 'el' && /^h[1-6]$/.test(p.tag))) { const l = p.k === 'h' ? p.l : +p.tag[1]; return `<div class="sc-h sc-h${Math.min(l, 4)}" role="heading" aria-level="${Math.min(6, l + 1)}">${p.k === 'h' ? obInline(p.v, id, { noDv: true }) : v(p.v)}</div>`; }
  if (p.k === 'el') { if (p.tag === 'hr') return '<hr class="sc-hr">'; const t = SC_TAGS.has(p.tag) ? p.tag : 'div'; return `<${t} class="sc-el">${v(p.v)}</${t}>`; }
  if (p.k === 'dql') return dvBlock(id, at, p.src.split('\n'));
  return '';
}
function scConsoleHtml(logs) {
  return logs && logs.length ? `<details class="sc-con"><summary>Console <small>${logs.length === 1 ? '1 riga' : `${logs.length} righe`}</small></summary><pre>${esc(logs.join('\n'))}</pre></details>` : '';
}
function scDvHtml(key, id, at, code, res) {
  const r = res.r, body = r.pieces.map((p, k) => scPiece(p, id, at, `${key}|${k}`)).join('') || `<p class="sc-none">Lo script non ha mostrato niente.</p>`;
  return `<div class="blk sc-dv" data-t="query" data-ob-line="${at}" data-sc-key="${esc(key)}">${scBarHtml(key, 'DataviewJS', `${res.ms} ms`)}<div class="sc-out">${body}</div>${scConsoleHtml(r.logs)}<pre class="sc-src" hidden>${scJsHi(code)}</pre></div>`;
}
/* l'errore: il messaggio, la riga dove l'utente l'ha scritto, il codice con la riga segnata */
function scErrHtml(key, at, code, res, what, base, id) {
  const L = code.split('\n'), bad = res.at && res.at.id === id ? res.at.line - base : -1;
  const where = res.at ? (res.at.id === id ? `riga ${res.at.line} della nota` : scWhere(res.at)) : '';
  const pre = L.map((l, i) => (i === bad ? `<mark class="sc-bad">${esc(l) || ' '}</mark>` : esc(l))).join('\n');
  return `<div class="blk ob-err sc-err" data-t="query" data-ob-line="${at}" data-sc-key="${esc(key)}"><div class="ob-err-h">${ic('warn', 15)}<b>${what}: lo script si è fermato</b></div><div class="sc-msg">${esc(res.msg)}${where ? ` <small>(${esc(where)})</small>` : ''}</div><pre>${pre}</pre>${scConsoleHtml(res.logs)}<div class="sc-acts">${res.level ? '<button type="button" class="sc-btn" data-sc-goset>Impostazioni › Script</button>' : ''}<button type="button" class="sc-btn" data-sc-again="${esc(key)}">Esegui di nuovo</button></div></div>`;
}

/* ——— `$= …` in riga ——— */
function scDvInline(expr, id) {
  const key = `in|${id}|${expr}`, off = !id || !N[id] || (!DV_CFG().enableInlineDataviewJs && !setGet('script.dv-force')) || scLevel() === 'off';
  if (off) return `<code class="ob-code sc-in-off" data-tip="${scLevel() === 'off' ? 'Script spenti: Impostazioni › Script' : 'DataviewJS in riga è spento nelle impostazioni di Dataview'}">$= ${esc(expr)}</code>`;
  const c = SC.cache.get(key);
  if (c && !c.stale && (c.frozen || scFresh(c))) return c.h;
  const line = obLines(N[id].md || '').findIndex((l) => l.includes('`$= ' + expr)) + 1 || 1;
  const o = { code: expr, id, who: `DataviewJS in «${N[id].t}»`, file: tkPath({ id }), line };
  scQueue(key, expr, () => scCached(key, 'inline', o, (res) => (res.ok
    ? `<span class="ob-dv-in sc-in" data-sc-key="${esc(key)}" data-tip="DataviewJS: ${esc(expr)}">${res.r.ret == null || res.r.ret === '' ? '<span class="ob-nil">–</span>' : dvShow(res.r.ret, id)}</span>`
    : `<code class="ob-code ob-dv-bad sc-in" data-sc-key="${esc(key)}" data-tip="DataviewJS: ${esc(res.msg)}">$= ${esc(expr)}</code>`)));
  return c ? c.h : `<span class="sc-in sc-wait" data-sc-key="${esc(key)}"><span class="sc-dots" aria-label="Lo script sta girando"></span></span>`;
}

/* ——— Templater: un modello col codice che il piccolo interprete non sa eseguire ——— */
async function scTplRender(tpl, run, o = {}) {
  const md = N[tpl].md;
  if (!tpBoxWhy(md).length) return tpRender(md, run);
  if (scLevel() === 'off' && !SC.asked) await scAllow();
  if (scLevel() === 'off') { const r = await tpRender(md, run); run.notes.add('gli script sono spenti, Impostazioni › Script'); return r; }
  const so = { code: md, id: tpl, who: N[tpl].t, file: tkPath({ id: tpl }), run, thisId: o.thisId || null, escNote: o.escNote || 'Esc annulla la nota',
    tp: { tplId: tpl, mode: run.mode, content: o.content || '', selection: o.selection || '', title: run.title, path: [...run.path], date: run.date, fm: {} } };
  const res = await scRun('tpl', so);
  if (!res.ok) {
    scLogMaybe('tpl', so, res, null);
    if (res.cancel) throw Object.assign(new Error('annullato'), { cancel: true });
    toast(`${o.what || 'Nota non creata'}: il modello <b>${esc(N[tpl].t)}</b> si è fermato: ${esc(res.msg)}${res.at ? ` (${esc(scWhere(res.at))})` : ''}`, res.level ? { action: 'Impostazioni', run: scOpenSettings } : {});
    return null;
  }
  const r = res.r;
  if (r.title) run.title = r.title;
  if (r.path) run.path = [...r.path];
  const ap = r.writes.length || Object.keys(r.fsw).length ? scApply(r, N[tpl].t) : null;
  scLogMaybe('tpl', so, res, ap);
  return { out: r.out, left: 0, why: [] };
}

/* ——— un comando: un file .js con module.exports, avviato da «Esegui» ——— */
async function scRunCmd(id) {
  if (scLevel() === 'off') {
    if (SC.asked) { toast('Gli script sono spenti per questo vault.', { action: 'Impostazioni', run: scOpenSettings }); return; }
    if (!(await scAllow())) return;
  }
  const who = obName(id), o = { code: N[id].md, id, who, file: tkPath({ id }), line: 1, escNote: 'Esc ferma lo script', run: { asked: 0, tplName: who } };
  SC.last[id] = { busy: true }; obRefresh();
  const res = await scRun('cmd', o);
  let ap = null;
  if (res.ok) ap = scApply(res.r, who);
  const log = scLogMaybe('cmd', o, res, ap);
  SC.last[id] = { ok: res.ok, msg: res.msg, at: res.at, level: res.level, ms: res.ms, logs: (res.ok ? res.r.logs : res.logs) || [], pieces: res.ok ? res.r.pieces : [], n: ap ? ap.n : 0, cancel: res.cancel, stopped: res.stopped, log };
  if (res.ok && !(ap && (ap.n || ap.outside.length))) toast(`<b>${esc(who)}</b> ha finito: non ha cambiato niente.`);
  else if (!res.ok) toast(res.cancel ? `<b>${esc(who)}</b> si è fermato: hai annullato la domanda.` : `<b>${esc(who)}</b> si è fermato: ${esc(res.msg)}`, res.level ? { action: 'Impostazioni', run: scOpenSettings } : {});
  obRefresh();
}

/* ——— la pagina di un file .js: che cosa è, chi lo usa, il codice, «Esegui» per i comandi ——— */
const SC_HI = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(const|let|var|function|return|async|await|if|else|for|of|in|new|while|try|catch|throw|class|this|true|false|null|undefined|typeof)\b/g;
function scJsHi(code, K = ['sc-k', 'sc-s', 'sc-c']) {
  let o = '', k = 0;
  for (const m of String(code).matchAll(SC_HI)) { o += esc(code.slice(k, m.index)); o += `<span class="${m[1] ? K[2] : m[2] ? K[1] : K[0]}">${esc(m[0])}</span>`; k = m.index + m[0].length; }
  return o + esc(String(code).slice(k));
}
function scJsUsers(id) {
  const re = new RegExp(`(^|[^\\w$])${scRe(scJsTok(id))}(?![\\w$])`, 'i');
  return Object.keys(N).filter((x) => x !== id && N[x].ob && !N[x].gone && typeof N[x].md === 'string' && re.test(N[x].md)).sort((a, b) => N[a].t.localeCompare(N[b].t, 'it'));
}
function scJsPage(id) {
  const n = N[id], role = scJsRole(id), base = scJsBase(id), users = scJsUsers(id), L = (n.md || '').split('\n').length;
  const what = role === 'user' ? `Uno script personale di Templater: nei modelli si chiama <code class="ob-code">tp.user.${esc(base)}(…)</code>.` : role === 'view' ? `Una vista di DataviewJS: una nota la mostra con <code class="ob-code">dv.view("${esc(tkPath({ id }).replace(/\.js$/i, '').replace(/\/view$/i, ''))}")</code>.` : 'Un comando: parte con «Esegui» e lavora sulle note del vault, come una macro.';
  const lv = scLevel(), last = SC.last[id];
  const runBtn = role === 'cmd' ? `<button type="button" class="ob-pri-btn sc-run" data-sc-run="${id}"${last && last.busy ? ' disabled' : ''}>${ic('play', 14)}Esegui</button>` : '';
  const lvl = `<button type="button" class="sc-lv" data-sc-goset data-tip="Che cosa possono fare gli script: Impostazioni › Script">${ic('lock', 13)}${SC_LVNAME[lv]}</button>`;
  let out = '';
  if (last && last.busy) out = `<div class="sc-last"><span class="sc-dots" aria-label="Lo script sta girando"></span></div>`;
  else if (last) {
    const head = last.ok ? `${ic('check', 14)}<b>Ultima esecuzione</b><span class="sc-meta">${last.ms} ms · ${last.n ? `${last.n === 1 ? 'una nota cambiata' : `${last.n} note cambiate`}` : 'niente cambiato'}</span>` : `${ic('warn', 14)}<b>Si è fermato</b><span class="sc-meta">${esc(last.msg || '')}${last.at ? ` (${esc(scWhere(last.at))})` : ''}</span>`;
    out = `<div class="sc-last${last.ok ? '' : ' is-bad'}"><div class="sc-last-h">${head}</div>${last.pieces.map((p, k) => scPiece(p, id, 0, `cmd|${id}|${k}`)).join('')}${scConsoleHtml(last.logs)}</div>`;
  }
  const lead = `<div class="sc-lead"><p>${what}</p><div class="sc-lead-r">${runBtn}${lvl}</div></div>`;
  const used = users.length ? `<div class="sc-users">${ic('link', 13)}<span>Lo usano</span>${users.map((u) => `<a class="lnk" data-go="${u}">${esc(N[u].t)}</a>`).join('<span class="ob-sep">, </span>')}</div>` : role === 'cmd' ? '' : '<div class="sc-users sc-none">Nessuna nota lo usa ancora.</div>';
  return obPageShell(id, '', `${out}${used}<div class="blk sc-file" data-t="code"><div class="sc-file-h"><span>${esc(tkPath({ id }))}</span><span class="sc-meta">${L === 1 ? '1 riga' : `${L} righe`} · JavaScript</span></div><pre class="sc-js"><code>${scJsHi(n.md || '')}</code></pre></div>`, { what: 'Script JavaScript', cls: 'sc-page', lead });
}
