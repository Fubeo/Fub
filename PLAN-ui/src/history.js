/* ——— la cronologia ad albero ———
   Oggi `VersionRef` (crates/fub-features/src/versioning/store.rs) è una lista: istante, impronta,
   misura, nota. Qui ogni versione porta anche il **padre**: la versione da cui si è ripartiti.
   Se torni indietro (Ctrl Z, oppure «Ripristina») e riprendi a scrivere, la versione nuova è una
   figlia di quella a cui eri tornato, e ciò che c'era dopo resta nel suo ramo. Il ritorno si
   riconosce dall'impronta del testo, che lo store ha già per non salvare due volte la stessa cosa. */
const HIST = {}, SIMPLE = new Set(['p', 'h2', 'h3', 'li', 'task', 'quote']), REG = new Map();
const MIN = 60000, T0 = Date.now();
const wordsOf = (s) => (s.match(/\p{L}+/gu) || []).length;
const bcOf = (b) => $(':scope > .bc', b) || (b.dataset.t === 'task' ? $('.bc', b) : null);
function snapLive() {
  return { title: $('#ptitle').textContent.trim(), blocks: $$('#blocks > .blk').map((b) => { REG.set(b.dataset.id, b); const bc = SIMPLE.has(b.dataset.t) ? bcOf(b) : null; return { k: b.dataset.id, t: b.dataset.t, d: b.classList.contains('done'), x: (bc || b).textContent.trim(), h: bc ? bc.innerHTML : null }; }) };
}
const hashOf = (s) => s.title + '¦' + s.blocks.map((b) => `${b.k}|${b.t}|${b.d ? 1 : 0}|${b.x}`).join('¦');
const snapWords = (s) => s.blocks.reduce((n, b) => n + wordsOf(b.x), 0);
function delta(a, b) {
  const old = new Map(a.blocks.map((x) => [x.k, x])); let add = 0, del = 0;
  for (const x of b.blocks) { const o = old.get(x.k); if (!o) add += wordsOf(x.x); else { const d = wordsOf(x.x) - wordsOf(o.x); if (d > 0) add += d; else if (d < 0) del -= d; else if (o.x !== x.x) { add += 1; del += 1; } old.delete(x.k); } }
  for (const o of old.values()) del += wordsOf(o.x);
  return { add, del };
}
function addVersion(H, parent, snap, ago, note) {
  const p = parent ? H.v.get(parent) : null, v = { id: 'v' + ++H.seq, parent, t: T0 - ago * MIN, snap, hash: hashOf(snap), note: note || '', ...(p ? delta(p.snap, snap) : { add: snapWords(snap), del: 0 }) };
  H.v.set(v.id, v); return v.id;
}
/* la storia di partenza: fette vere del testo dell'editor, così ogni versione si può guardare */
function seedLive() {
  const H = HIST.mostra = { v: new Map(), seq: 0, head: null, alias: null, open: false }, s = snapLive(), B = s.blocks;
  const cut = [...B.keys()].filter((i) => B[i].t === 'h2'), upto = (n) => ({ title: s.title, blocks: B.slice(0, n) });
  const at = (i) => cut[i] ?? B.length;
  const v1 = addVersion(H, null, upto(Math.min(2, B.length)), 4290), v2 = addVersion(H, v1, upto(at(1)), 4262), v3 = addVersion(H, v2, upto(at(2)), 2880), v4 = addVersion(H, v3, upto(at(3)), 2490);
  const swap = upto(at(3)); if (cut.length > 2) swap.blocks = [...B.slice(0, at(0)), ...B.slice(at(1), at(2)), ...B.slice(at(0), at(1)), ...B.slice(at(2), at(3))];
  addVersion(H, v4, swap, 2458, 'Scaletta alternativa');
  const v5 = addVersion(H, v4, upto(at(4)), 1500), v6 = addVersion(H, v5, upto(at(5)), 1028);
  const less = upto(at(5)); less.blocks = less.blocks.filter((b, i) => !(b.t === 'task' && i > at(0) + 1));
  const b1 = addVersion(H, v6, less, 1000); const less2 = { title: s.title, blocks: [...less.blocks, ...B.slice(at(5), at(6))] }; addVersion(H, b1, less2, 975);
  const v7 = addVersion(H, v6, upto(at(6)), 300);
  H.head = addVersion(H, v7, s, 118);
  return H;
}
function seedStatic(id) {
  if (N[id].ob) return seedOb(id);
  const n = N[id], raw = n.hv ? n.hv.blocks.map((e, i) => ['s' + i, e.t, e.h]) : [['s0', 'h2', n.h], ['s1', 'p', (n.p || [])[0]], ['s2', 'p', (n.p || [])[1]], ['s3', 'h2', 'Da fare'], ['s4', 'task', 'Rileggere dall\'inizio'], ['s5', 'task', 'Aggiungere i riferimenti']], B = raw.map(([k, t, h = '']) => ({ k, t, d: false, x: String(h).replace(/<[^>]+>/g, ''), h: String(h) }));   /* le note delle persone non hanno paragrafi; le note con hv usano i loro blocchi */
  const H = HIST[id] = { v: new Map(), seq: 0, head: null, alias: null, open: false }, upto = (m) => ({ title: n.t, blocks: B.slice(0, m) });
  const v1 = addVersion(H, null, upto(2), 3000 + n.w), v2 = addVersion(H, v1, upto(3), 2900 + n.w), v3 = addVersion(H, v2, upto(5), 1500 + (n.w % 400));
  if (n.w % 2) addVersion(H, v2, { title: n.t, blocks: [B[0], B[2], B[1]] }, 2700 + n.w, 'Ordine diverso');
  H.head = addVersion(H, v3, upto(6), 1380 + (n.w % 300));
  return H;
}
const histOf = (id) => (HIST[id] && HIST[id].v ? HIST[id] : null) || (N[id].live ? seedLive() : isNote(id) ? seedStatic(id) : null);


/* ——— dal vivo: una versione a ogni pausa; se il testo torna uguale a una versione che c'è già, sei tornato lì ——— */
let commitT = null, branchTold = false;
function commit() {
  const H = HIST[LIVE_ID]; if (!H || PANES.some((p) => p.view && p.active === LIVE_ID)) return;
  const s = snapLive(), h = hashOf(s), head = H.v.get(H.head);
  HARV.stale = true; refreshMirrors();
  if (h === head.hash || h === H.alias) return;
  const same = [...H.v.values()].find((v) => v.hash === h);
  if (same) { H.head = same.id; H.alias = null; }
  else {
    const forked = [...H.v.values()].some((v) => v.parent === H.head);
    const v = { id: 'v' + ++H.seq, parent: H.head, t: Date.now(), snap: s, hash: h, note: '', ...delta(head.snap, s) }; H.v.set(v.id, v); H.head = v.id; H.alias = null;
    if (forked && !branchTold) { branchTold = true; toast('Hai ripreso da una versione di prima: quello che c\'era dopo resta in un suo ramo, nella Cronologia.', { action: 'Mostra', run: () => openSection('cronologia') }); }
  }
  if (marginNote() === LIVE_ID && boxShown('cronologia')) renderStack(true);
}
const touch = () => { clearTimeout(commitT); if (!HIST.paused) commitT = setTimeout(commit, 900); };

/* ——— il disegno: la linea viva a sinistra, i rami lasciati accanto ——— */
const hh = (t) => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const dayOf = (t) => { const a = new Date(t), b = new Date(T0), d = Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5); return d === 0 ? 'oggi' : d === 1 ? 'ieri' : a.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }).replace('.', ''); };
const whenOf = (v) => `${dayOf(v.t)}, ${hh(v.t)}`;
function histLayout(H) {
  const vs = [...H.v.values()].sort((a, b) => b.t - a.t), row = new Map(vs.map((v, i) => [v.id, i])), kids = new Map();
  for (const v of vs) if (v.parent) (kids.get(v.parent) || kids.set(v.parent, []).get(v.parent)).push(v);
  const lane = new Map(), live = new Set(); let top = H.head;
  for (let v = H.v.get(H.head); v; v = H.v.get(v.parent)) { lane.set(v.id, 0); live.add(v.id); }
  for (let c = (kids.get(top) || [])[0]; c; c = (kids.get(c.id) || [])[0]) { lane.set(c.id, 0); top = c.id; }   /* ciò che sta «dopo» sulla stessa linea */
  const branches = [{ lane: 0, a: row.get(top), b: vs.length - 1, fork: null }];
  for (const v of vs) {
    if (lane.has(v.id)) continue;
    const chain = []; let x = v; while (x && !lane.has(x.id)) { chain.push(x); x = H.v.get(x.parent); }
    const a = row.get(v.id), b = x ? row.get(x.id) : vs.length - 1; let l = 1;
    while (branches.some((br) => br.lane === l && !(br.b <= a || br.a >= b))) l++;
    chain.forEach((c) => lane.set(c.id, l)); branches.push({ lane: l, a, b, fork: x ? x.id : null });
  }
  return { vs, row, lane, live, branches, lanes: Math.max(...branches.map((b) => b.lane)) + 1, headRow: row.get(H.head), kids };
}
function rails(L, i, v) {
  const X = (l) => 7 + l * 13, W = L.lanes * 13 + 2, cy = 14; let p = '';
  for (const br of L.branches) {
    const x = X(br.lane), liveSeg = (below) => br.lane === 0 && below ? ' class="live"' : '';
    if (br.lane === 0) {
      if (i < br.a || i > br.b || !v) continue;
      if (i > br.a) p += `<path${liveSeg(i > L.headRow)} d="M${x} 0V${cy}"/>`;
      if (i < br.b) p += `<path${liveSeg(i >= L.headRow)} d="M${x} ${cy}V28"/>`;
    } else if (i >= br.a && i < br.b) { if (i > br.a) p += `<path d="M${x} 0V${cy}"/>`; p += `<path d="M${x} ${cy}V28"/>`; }
    else if (i === br.b && br.fork) { const xp = X(L.lane.get(br.fork)); p += `<path d="M${x} 0V${cy - 7}Q${x} ${cy} ${x - 7} ${cy}H${xp + 5}"/>`; }
  }
  if (!v) return `<svg class="rails" width="${W}" viewBox="0 0 ${W} 28" aria-hidden="true">${p}<circle cx="${X(0)}" cy="${cy - 5}" r="1"/><circle cx="${X(0)}" cy="${cy}" r="1"/><circle cx="${X(0)}" cy="${cy + 5}" r="1"/></svg>`;
  const x = X(L.lane.get(v.id)), head = i === L.headRow;
  return `<svg class="rails" width="${W}" viewBox="0 0 ${W} 28" aria-hidden="true">${p}${head ? `<circle class="halo" cx="${x}" cy="${cy}" r="7"/>` : ''}<circle class="${head ? 'head' : v.note ? 'kept' : L.live.has(v.id) ? 'live' : ''}" cx="${x}" cy="${cy}" r="${head ? 4 : 3.5}"/></svg>`;
}
function histRows(nid, view) {
  const p = { view }, H = isNote(nid) ? histOf(nid) : null; if (!H) return [0, ''];
  const L = histLayout(H), out = []; let day = '';
  /* una fila lunga di versioni sulla linea viva, senza rami né nomi, si piega in una riga sola */
  const quiet = (v, i) => L.lane.get(v.id) === 0 && i > L.headRow + 1 && !v.note && !(L.kids.get(v.id) || []).some((c) => L.lane.get(c.id) !== 0) && v.parent && v.id !== p.view;
  for (let i = 0; i < L.vs.length; i++) {
    const v = L.vs[i];
    if (!H.open && quiet(v, i)) { let j = i; while (j < L.vs.length && quiet(L.vs[j], j)) j++; if (j - i >= 3) { out.push(`<div class="hrow more" data-k="cronologia-run-${v.id}" data-hmore role="button" tabindex="0">${rails(L, i, null)}<span class="lbl">${j - i} versioni · ${dayOf(L.vs[j - 1].t) === dayOf(v.t) ? `${hh(L.vs[j - 1].t)} – ${hh(v.t)}` : `${dayOf(L.vs[j - 1].t)} – ${dayOf(v.t)}`}</span></div>`); day = dayOf(L.vs[j - 1].t); i = j - 1; continue; } }
    const d = dayOf(v.t), head = i === L.headRow;
    out.push(`<div class="hrow" data-k="cronologia-${v.id}" data-hv="${v.id}" role="button" tabindex="0"${head ? ' data-head aria-current="true"' : ''}${p.view === v.id ? ' data-view' : ''} aria-label="Versione di ${whenOf(v)}${head ? ', quella di adesso' : ''}${v.note ? ', ' + esc(v.note) : ''}">${rails(L, i, v)}<time>${hh(v.t)}</time>${d !== day ? `<span class="day">${d}</span>` : ''}<span class="lbl">${v.note ? `<b>${esc(v.note)}</b>` : head ? 'sei qui' : ''}</span>${v.add || v.del ? `<span class="delta">${v.add ? `<span class="p">+${v.add}</span>` : ''}${v.del ? `<span class="m">−${v.del}</span>` : ''}</span>` : ''}${head ? '' : `<span class="hact"><button type="button" class="titlebar-btn" data-hrestore="${v.id}" aria-label="Ripristina la versione di ${whenOf(v)}" data-tip="Ripristina">${ic('restore')}</button></span>`}</div>`);
    day = d;
  }
  return [H.v.size, out.join('')];
}

/* ——— guardare una versione, confrontarla con adesso, ripartire da lì ——— */
function versionBlocks(snap, marks, live) {
  return snap.blocks.map((e) => {
    const cls = marks ? marks.get(e) || '' : '', src = REG.get(e.k);
    if (src && live) { const c = src.cloneNode(true); c.classList.remove('sel', 'cur', 'fub-flash', 'lifted', 'landing'); c.style.transform = ''; if (cls) c.classList.add(cls); c.classList.toggle('done', !!e.d); $$('[id]', c).forEach((n) => n.removeAttribute('id')); $$('[contenteditable]', c).forEach((n) => n.removeAttribute('contenteditable')); $$('button, [tabindex]', c).forEach((n) => { n.tabIndex = -1; }); if (e.h !== null) { const bc = bcOf(c); if (bc) bc.innerHTML = e.h; } return c.outerHTML; }
    return (e.t === 'task' ? todo(e.h) : blk(e.t, e.h)).replace('class="blk"', `class="blk${cls ? ' ' + cls : ''}"`);
  }).join('');
}
/* che cosa è cambiato da quella versione a adesso: ciò che c'è in più, ciò che è diverso, ciò che non c'è più */
function diffSnap(then, now) {
  const old = new Map(then.blocks.map((x) => [x.k, x])), marks = new Map(), out = []; let last = -1;
  for (const x of now.blocks) { const o = old.get(x.k); if (!o) marks.set(x, 'dif-add'); else { if (o.x !== x.x || o.d !== x.d) marks.set(x, 'dif-chg'); const at = then.blocks.indexOf(o); for (let i = last + 1; i < at; i++) if (!now.blocks.some((y) => y.k === then.blocks[i].k)) { marks.set(then.blocks[i], 'dif-del'); out.push(then.blocks[i]); } last = Math.max(last, at); } out.push(x); }
  for (let i = last + 1; i < then.blocks.length; i++) if (!now.blocks.some((y) => y.k === then.blocks[i].k)) { marks.set(then.blocks[i], 'dif-del'); out.push(then.blocks[i]); }
  return { snap: { title: now.title, blocks: out }, marks };
}
function drawPreview(p, animate) {
  const id = p.active, H = HIST[id], v = H.v.get(p.view), now = H.v.get(H.head), d = p.cmp ? diffSnap(v.snap, now.snap) : null, n = N[id];
  const page = `<article class="page" data-flip><div class="phead" style="padding-top:52px"><button type="button" class="picon" style="margin-top:0" tabindex="-1" aria-hidden="true">${n.e}</button><div class="ptools"></div><div class="ptitle">${esc((d ? d.snap : v.snap).title)}</div></div><div class="blocks">${versionBlocks(d ? d.snap : v.snap, d && d.marks, !!n.live)}</div></article>`;
  const top = p.scroll.scrollTop; $$('.page', p.scroll).forEach((x) => x.remove());
  p.scroll.insertAdjacentHTML('afterbegin', page); p.src.hidden = true; p.scroll.scrollTop = animate ? 0 : top; p.fade();
  const dd = delta(v.snap, now.snap);
  p.banner.innerHTML = `${ic('eye')}<b>Versione di ${whenOf(v)}</b><small>${v.note ? esc(v.note) + ' · ' : ''}${p.cmp ? `da allora ${dd.add ? '+' + dd.add : ''}${dd.add && dd.del ? ' ' : ''}${dd.del ? '−' + dd.del : ''}${dd.add || dd.del ? ' parole' : 'niente di diverso'}` : `${snapWords(v.snap)} parole · sola lettura`}</small><span class="grow"></span><button type="button" class="bb" data-hcmp aria-pressed="${!!p.cmp}">${ic('compare')}<span>Confronta con adesso</span></button><button type="button" class="bb primary" data-hrestore="${v.id}">${ic('restore')}<span>Ripristina</span></button><button type="button" class="bb icon" data-hclose aria-label="Chiudi l'anteprima" data-tip="Chiudi|Esc">${ic('close')}</button>`;
  if (animate) enter($('.page', p.scroll), 6);
}
function staticBack(p) { $$('.page', p.scroll).forEach((x) => x.remove()); p.scroll.insertAdjacentHTML('afterbegin', p.kind === 'mirror' ? mirrorPage() : staticPage(p.active)); $('.page', p.scroll).dataset.flip = ''; p.scroll.scrollTop = 0; setStaticMode(p, p.kind === 'mirror' ? 'lettura' : MODE[p.active] || 'scrittura'); }
function closePreview(p, back) {
  if (!p.view) return; p.view = null; p.cmp = false; p.banner.hidden = true; p.winB.classList.remove('is-preview');
  if (!back) return;
  /* si torna alla nota com'è adesso */
  if (p.kind === 'live') { p.vLive.hidden = false; p.vStatic.hidden = true; p.shown = p.vLive; fadeIn(p.vLive); } else { staticBack(p); fadeIn(p.scroll); }
  syncKeys(); drawMode(p); p.cur = null; if (p === FOCUS) { spy(); renderStack(true); }
}
function histPreview(vid) {
  const p = FOCUS, H = HIST[p.active], was = p.view; if (!H || !H.v.has(vid)) return;
  p.view = vid; p.winB.classList.add('is-preview'); p.winB.dataset.mode = 'scrittura'; p.banner.hidden = false;
  if (p.shown !== p.vStatic) { p.vStatic.hidden = false; p.vLive.hidden = true; p.shown = p.vStatic; }
  drawPreview(p, true); if (!was) enter(p.banner, -6);
  syncKeys(); drawMode(p); p.cur = null; spy(); renderStack(true);
}
function restoreVersion(vid) {
  const p = FOCUS, id = p.active, H = HIST[id], v = H.v.get(vid), prev = H.head; if (!v || vid === prev) return;
  const apply = (ver) => {
    if (N[id].live) {
      const box = $('#blocks'), frag = document.createDocumentFragment();
      for (const e of ver.snap.blocks) { const node = REG.get(e.k); if (!node) continue; if (e.h !== null) { const bc = bcOf(node); if (bc && bc.innerHTML !== e.h) bc.innerHTML = e.h; } node.classList.toggle('done', !!e.d); const chk = $(':scope > .chk', node); if (chk) chk.setAttribute('aria-pressed', String(!!e.d)); frag.append(node); }
      $$(':scope > .blk', box).forEach((b) => b.remove()); box.prepend(frag);
      if ($('#ptitle').textContent.trim() !== ver.snap.title) $('#ptitle').textContent = ver.snap.title;
      const bc = $('.bc', box); if (bc) bc.dispatchEvent(new Event('input', { bubbles: true }));   /* l'editor rifà i suoi conti */
      H.head = ver.id; const h = hashOf(snapLive()); H.alias = h !== ver.hash ? h : null; HARV.stale = true;
    } else if (N[id].ob && ver.snap.md != null) { H.head = ver.id; N[id].md = ver.snap.md; obChanged(id, { noHist: true }); } else { H.head = ver.id; N[id].hv = ver.snap; }
  };
  const redraw = () => { for (const q of PANES) if (q.active === id && !q.view && q.kind !== 'live') staticBack(q); p.cur = null; spy(); renderStack(true); PANES.forEach((q) => { if (q.active === id) setWords(q, true); }); };
  apply(v);
  if (p.view) { closePreview(p, true); redraw(); } else { redraw(); fadeIn(p.shown); }
  toast(`Sei tornato alla versione di ${whenOf(v)}. Quello che c'era dopo resta nel suo ramo.`, { action: 'Annulla', run: () => { if (!PANES.some((q) => q.active === id)) return; apply(H.v.get(prev)); redraw(); }, valid: () => H.head === v.id && PANES.some((q) => q.active === id) });
}
