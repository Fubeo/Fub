/* ——— v22: il grafo locale nella barra destra, e la strada più corta fra due note ———
   La scheda «Grafo locale» (classi lgv-) mostra i vicini della nota a fuoco e la segue quando cambia.
   Profondità da 1 a 3 e verso dei collegamenti come nel grafo locale dell'app (graph.rs, local_graph:
   una visita in ampiezza nel verso scelto, e gli archi sono quelli percorsi). Qui le frecce dicono il
   verso vero del link: con «entrambi» l'app oggi disegna il verso della visita.
   La strada (gp-) è una proposta: l'app non ce l'ha. È la più corta senza badare al verso; a parità
   di salti vince l'ordine dei titoli, così la stessa coppia dà sempre la stessa strada.
   Niente qui tocca l'editor. */

const LGV_KEY = 'fub-sim-vicini';
const LGV = { depth: 1, dir: 'both', el: null, svg: null, stage: null, sd: null, sr: null, W: 0, H: 0, sig: '', nid: null, walk: null, st: new Map(), es: new Map(), raf: 0, focus: null, tmp: null, msig: '', font: '' };
try { const s = JSON.parse(localStorage.getItem(LGV_KEY) || 'null'); if (s && [1, 2, 3].includes(s.depth)) LGV.depth = s.depth; if (s && ['out', 'in', 'both'].includes(s.dir)) LGV.dir = s.dir; } catch (e) { /* senza memoria: 1 salto, entrambi i versi */ }
const lgvSave = () => { try { localStorage.setItem(LGV_KEY, JSON.stringify({ depth: LGV.depth, dir: LGV.dir })); } catch (e) { /* è una comodità */ } };
const lgvByT = (a, b) => N[a].t.localeCompare(N[b].t, 'it');
const linkHas = (a, b) => LINKS.some((l) => l[0] === a && l[1] === b);
const lgvF = (v) => v.toFixed(1);
const lgvSalti = (n) => `${n} ${n === 1 ? 'salto' : 'salti'}`;
const lgvPassi = (n) => `${n} ${n === 1 ? 'passo' : 'passi'}`;
const lgvTint = (id) => { const g = GROUPS().indexOf(N[id].dir || 'Vault'); return g >= 0 ? `var(--g${g % 8 + 1})` : 'var(--graph-node)'; };

/* chi esiste già nel vault di prova riceve la scheda una volta sola; se poi la togli, non torna */
(() => {
  let done = false; try { done = localStorage.getItem(LGV_KEY + '-scheda') === '1'; } catch (e) { /* niente */ }
  if (!done && !M.tabs.some((t) => t.boxes.some((b) => b.v === 'vicini'))) {
    const i = M.tabs.findIndex((t) => t.id === 'n2'), at = i >= 0 ? i + 1 : M.tabs.filter((t) => t.g === 'nota').length;
    M.tabs.splice(at, 0, { id: M.tabs.some((t) => t.id === 'n3') ? `m${++M.seq}` : 'n3', g: 'nota', name: 'Grafo', icon: 'graph', boxes: [{ v: 'vicini', h: 'fill' }] }); saveMargin();
  }
  try { localStorage.setItem(LGV_KEY + '-scheda', '1'); } catch (e) { /* niente */ }
})();

/* ——— la visita: come local_graph, ogni nota una volta sola, alla distanza minima ——— */
function lgvWalk(seed, depth, dir) {
  const step = dir === 'out' ? linksOut : dir === 'in' ? linksIn : (id) => [...new Set([...linksOut(id), ...linksIn(id)])];
  const d = new Map([[seed, 0]]), via = new Map(); let front = [seed];
  for (let k = 1; k <= depth && front.length; k++) {
    const next = [];
    for (const f of front) for (const t of [...new Set(step(f))].sort(lgvByT)) if (!d.has(t)) { d.set(t, k); via.set(t, f); next.push(t); }
    front = next;
  }
  /* l'arco va dal genitore al figlio; fw e bw dicono se il link c'è in quel verso, nell'altro o in tutti e due */
  return { d, via, edges: [...via].map(([t, f]) => ({ k: f + '>' + t, a: f, b: t, fw: linkHas(f, t), bw: linkHas(t, f) })) };
}
const lgvCount = (nid) => { if (G.path) return G.path.ids.length - 1; const w = LGV.nid === nid && LGV.walk ? LGV.walk : lgvWalk(nid, LGV.depth, LGV.dir); return w.d.size - 1; };

/* ——— la disposizione: anelli per distanza. Il primo in ordine di titolo da mezzogiorno, gli altri seguono l'angolo del genitore ——— */
function lgvLayout(wk, seed, W, H) {
  const rings = []; for (const [id, k] of wk.d) (rings[k] = rings[k] || []).push(id);
  /* la colonna è stretta: gli anelli sono ellissi un po' più alte che larghe, e lasciano ai lati il posto per i nomi */
  const D = rings.length - 1, cx = W / 2, cy = H / 2, Rx = Math.max(40, W / 2 - 34), Ry = Math.max(40, Math.min(H / 2 - 30, Rx * 1.45));
  const ang = new Map([[seed, -Math.PI / 2]]), pos = new Map([[seed, [cx, cy]]]), radii = [];
  const wrap = (a) => ((a % TAU) + TAU) % TAU;
  for (let k = 1; k <= D; k++) {
    const l = rings[k], n = l.length, f = D === 1 ? 0.74 : 0.3 + 0.7 * (k / D), rx = Rx * f, ry = Ry * f;
    let off = -Math.PI / 2;
    if (k > 1) {
      l.sort((a, b) => wrap(ang.get(wk.via.get(a)) + Math.PI / 2) - wrap(ang.get(wk.via.get(b)) + Math.PI / 2) || lgvByT(a, b));
      let s = 0, c = 0; l.forEach((id, j) => { const t = ang.get(wk.via.get(id)) - j / n * TAU; s += Math.sin(t); c += Math.cos(t); }); off = Math.atan2(s, c);
    } else l.sort(lgvByT);
    radii.push([rx, ry]);
    l.forEach((id, j) => { const a = off + j / n * TAU; ang.set(id, a); pos.set(id, [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); });
  }
  return { pos, D, radii, cx, cy };
}

/* ——— lo scheletro: si fa una volta, e lo stesso nodo torna nel riquadro ——— */
function lgvMake() {
  if (LGV.el) return;
  const el = LGV.el = document.createElement('div'); el.className = 'lgv';
  el.innerHTML = `<div class="lgv-ctl"><div class="lgv-r"><span id="lgv-dl">Profondità</span><div class="segm lgv-depth" role="radiogroup" aria-labelledby="lgv-dl">${[1, 2, 3].map((v) => `<button type="button" role="radio" data-v="${v}" aria-label="${lgvSalti(v)}">${v}</button>`).join('')}</div></div>`
    + `<div class="segm lgv-dir" role="radiogroup" aria-label="Collegamenti"><button type="button" role="radio" data-v="out">in uscita</button><button type="button" role="radio" data-v="in">in entrata</button><button type="button" role="radio" data-v="both">entrambi</button></div></div>`
    + `<div class="lgv-stage"><svg class="lgv-svg" role="group" xmlns="http://www.w3.org/2000/svg"><g class="lgv-rings" aria-hidden="true"></g><g class="lgv-es" aria-hidden="true"></g><g class="lgv-ns"></g><g class="lgv-ls" aria-hidden="true"></g></svg></div>`
    + `<div class="lgv-foot"><span class="lgv-say" aria-live="polite"></span><button type="button" class="lgv-go" data-lgv="path" data-tip="La strada più corta fra questa nota e un'altra · anche Maiusc clic su un nodo">${ic('route', 14)}<span>Strada verso…</span></button></div>`
    + `<div class="lgv-path" hidden></div>`;
  LGV.svg = $('.lgv-svg', el); LGV.stage = $('.lgv-stage', el);
  LGV.sd = segm($('.lgv-depth', el), String(LGV.depth), (v) => { LGV.depth = Number(v); lgvSave(); lgvRefresh(true); });
  LGV.sr = segm($('.lgv-dir', el), LGV.dir, (v) => { LGV.dir = v; lgvSave(); lgvRefresh(true); });
  new ResizeObserver(() => { const r = LGV.stage.getBoundingClientRect(); if (!r.width || !r.height || (Math.abs(r.width - LGV.W) < 1 && Math.abs(r.height - LGV.H) < 1)) return; const first = !LGV.W; LGV.W = r.width; LGV.H = r.height; LGV.svg.setAttribute('viewBox', `0 0 ${lgvF(LGV.W)} ${lgvF(LGV.H)}`); lgvPlace(false, first); }).observe(LGV.stage);
  /* il puntatore: un clic apre (Ctrl: a lato), Maiusc clic accende la strada fin lì */
  LGV.svg.addEventListener('click', (e) => {
    const g = e.target.closest('.lgv-n'); if (!g) return; const id = g.dataset.lgvId;
    if (e.shiftKey) { if (id !== LGV.nid) gpSet(LGV.nid, id); return; }
    if (e.ctrlKey || e.metaKey) openBeside(id, FOCUS); else openFromMargin(id);
  });
  LGV.svg.addEventListener('pointerover', (e) => { const g = e.target.closest('.lgv-n'); if (g) lgvTmp(g.dataset.lgvId); });
  LGV.svg.addEventListener('pointerleave', () => lgvTmp(document.activeElement && document.activeElement.closest && document.activeElement.closest('.lgv-n') ? document.activeElement.closest('.lgv-n').dataset.lgvId : null));
  LGV.svg.addEventListener('focusin', (e) => { const g = e.target.closest('.lgv-n'); if (g) { LGV.focus = g.dataset.lgvId; lgvRove(); lgvTmp(LGV.focus); } });
  LGV.svg.addEventListener('focusout', () => setTimeout(() => { if (!LGV.svg.contains(document.activeElement)) lgvTmp(null); }, 0));
  /* la tastiera: un nodo alla volta prende il fuoco, le frecce vanno al vicino in quella direzione */
  LGV.svg.addEventListener('keydown', (e) => {
    const s = LGV.st.get(LGV.focus); if (!s) return; const k = e.key;
    const DIRS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
    if (DIRS[k]) {
      const [ux, uy] = DIRS[k]; let best = null, bs = Infinity;
      for (const o of LGV.st.values()) { if (o === s || o.to < 1) continue; const dx = o.tx - s.tx, dy = o.ty - s.ty, along = dx * ux + dy * uy, off = Math.abs(dx * uy - dy * ux); if (along > 2) { const sc = along + off * 2.2; if (sc < bs) { bs = sc; best = o; } } }
      if (best) best.g.focus();
    } else if (k === 'Home') { const c = LGV.st.get(LGV.nid); if (c) c.g.focus(); }
    else if (k === 'Enter' && e.shiftKey) { if (LGV.focus !== LGV.nid) gpSet(LGV.nid, LGV.focus); }
    else if (k === 'Enter' || k === ' ') { if (e.ctrlKey || e.metaKey) openBeside(LGV.focus, FOCUS); else openFromMargin(LGV.focus); }
    else return;
    e.preventDefault(); e.stopPropagation();
  });
  /* i pulsanti: la strada, la linea di metro */
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lgv], [data-lgv-go]'); if (!b || !el.contains(b)) return;
    if (b.dataset.lgvGo) { if (e.ctrlKey || e.metaKey) openBeside(b.dataset.lgvGo, FOCUS); else openFromMargin(b.dataset.lgvGo); return; }
    const a = b.dataset.lgv;
    if (a === 'path') pathAsk(LGV.nid);
    else if (a === 'x') { gpClear(); requestAnimationFrame(() => { const g = $('.lgv-go', el); if (g && g.offsetParent) g.focus({ preventScroll: true }); }); }
    else if (a === 'show') gpShow();
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && G.path) { e.preventDefault(); e.stopPropagation(); $('[data-lgv="x"]', el).click(); } });
}

/* chiamata da renderStack: il riquadro c'è e la nota è questa */
function lgvRender(rows, nid, animate) {
  lgvMake();
  if (LGV.el.parentNode !== rows) { rows.replaceChildren(LGV.el); LGV.font = getComputedStyle(LGV.el).fontFamily; requestAnimationFrame(() => { LGV.sd.place(false); LGV.sr.place(false); }); animate = false; }
  const path = !!G.path;
  for (const sel of ['.lgv-ctl', '.lgv-stage', '.lgv-foot']) $(sel, LGV.el).hidden = path;
  $('.lgv-path', LGV.el).hidden = !path;
  if (path) lgvMetro(nid);
  const sig = `${nid}|${LGV.depth}|${LGV.dir}|${LINKS.length}`;
  if (sig === LGV.sig) return;
  if (nid !== LGV.nid) LGV.focus = nid;
  LGV.sig = sig; LGV.nid = nid; LGV.walk = lgvWalk(nid, LGV.depth, LGV.dir);
  LGV.svg.setAttribute('aria-label', `Grafo locale di «${N[nid].t}»`);
  lgvPlace(animate && !path);
}
/* il riquadro resta senza nota (o cambia scheda): lo scheletro si stacca e aspetta, intero */
function lgvPark() { if (LGV.el && LGV.el.parentNode) LGV.el.remove(); LGV.sig = ''; }
function lgvRefresh(animate) { if (!LGV.nid || !LGV.el || !LGV.el.isConnected) return; LGV.sig = ''; const nid = LGV.nid; lgvRender(LGV.el.parentNode, nid, animate); const n = boxOf('vicini'); if (n) $('.box-n', n).textContent = lgvCount(nid); }

function lgvNode(id) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('class', 'lgv-n'); g.setAttribute('role', 'button'); g.setAttribute('tabindex', '-1'); g.dataset.lgvId = id;
  g.innerHTML = '<circle class="lgv-h" r="9"/><circle class="lgv-d" r="5"/>';
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text'); t.setAttribute('class', 'lgv-l');
  return { g, t, c: g.lastChild, h: g.firstChild };
}
const lgvSays = (id) => {
  const wk = LGV.walk, d = wk.d.get(id); if (!d) return `${N[id].t}, la nota a fuoco`;
  const p = wk.via.get(id), f = linkHas(p, id), r = linkHas(id, p), how = f && r ? 'in uscita e in entrata' : f ? 'in uscita' : 'in entrata';
  return d === 1 ? `${N[id].t} · ${lgvSalti(1)} · ${how}` : `${N[id].t} · ${lgvSalti(d)}, da ${N[p].t}`;
};

/* chi resta plana al suo posto nuovo, chi entra spunta dal genitore, chi esce sfuma */
function lgvPlace(animate, first) {
  const W = LGV.W, H = LGV.H, wk = LGV.walk, nid = LGV.nid; if (!W || !H || !wk) return;
  const L = lgvLayout(wk, nid, W, H), nsG = $('.lgv-ns', LGV.svg), lsG = $('.lgv-ls', LGV.svg), esG = $('.lgv-es', LGV.svg);
  for (const s of LGV.st.values()) s.to = 0;
  for (const [id, [x, y]] of L.pos) {
    const d = wk.d.get(id); let s = LGV.st.get(id);
    if (!s) {
      const par = LGV.st.get(wk.via.get(id)) || LGV.st.get(nid), sx = animate && par ? par.x : x, sy = animate && par ? par.y : y;
      s = { id, x: sx, y: sy, r: 2, o: 0, lab: { on: false }, ...lgvNode(id) }; LGV.st.set(id, s); nsG.append(s.g); lsG.append(s.t);
    }
    s.tx = x; s.ty = y; s.to = 1; s.d = d; s.tr = d === 0 ? 7.5 : d === 1 ? 5.5 : d === 2 ? 4.25 : 3.5;
    s.g.classList.toggle('lgv-c', d === 0); s.t.classList.toggle('lgv-lc', d === 0);
    s.g.style.setProperty('--lgv-f', d === 0 ? 'var(--accent)' : lgvTint(id));
    s.g.setAttribute('aria-label', lgvSays(id));
  }
  for (const e of LGV.es.values()) e.to = 0;
  for (const e of wk.edges) {
    let o = LGV.es.get(e.k);
    if (!o) { o = { ...e, o: 0, el: document.createElementNS('http://www.w3.org/2000/svg', 'path') }; o.el.setAttribute('class', 'lgv-e'); LGV.es.set(e.k, o); esG.append(o.el); }
    o.fw = e.fw; o.bw = e.bw; o.to = 1;
  }
  /* gli anelli: una traccia appena visibile, per leggere le distanze */
  $('.lgv-rings', LGV.svg).innerHTML = L.radii.map(([a, b]) => `<ellipse cx="${lgvF(L.cx)}" cy="${lgvF(L.cy)}" rx="${lgvF(a)}" ry="${lgvF(b)}"/>`).join('');
  lgvLabels(L);
  if (!LGV.st.has(LGV.focus) || LGV.st.get(LGV.focus).to < 1) LGV.focus = nid;
  lgvRove(); lgvSay();
  lgvAnim(animate && !first && !reduced() ? 260 : 0);
}

/* le etichette si decidono una volta per disposizione: il centro e il primo anello, se c'è posto. Le altre al passaggio */
function lgvMeasure(txt, c) { const x = lgvMeasure.cx || (lgvMeasure.cx = document.createElement('canvas').getContext('2d')); x.font = `${c ? 600 : 500} ${c ? 12 : 11}px ${LGV.font || 'sans-serif'}`; return x.measureText(txt).width; }
const lgvCut = (t, avail, c) => { while (lgvMeasure(t, c) > avail && t.length > 4) t = t.slice(0, -2).trimEnd() + '…'; return t; };
/* un nome lungo va su due righe, spezzato fra le parole; la seconda, se non basta, finisce coi puntini */
function lgvWrap(t, avail, c) {
  const words = t.split(/\s+/); let l1 = '', i = 0;
  while (i < words.length && lgvMeasure((l1 ? l1 + ' ' : '') + words[i], c) <= avail) l1 = (l1 ? l1 + ' ' : '') + words[i++];
  if (!l1) return null;   /* una parola che non ci sta non si spezza: si prova un altro posto */
  const l2 = lgvCut(words.slice(i).join(' '), avail, c);
  return [l1, l2];
}
/* i posti da provare, nell'ordine: verso l'esterno di lato, poi sopra o sotto dalla parte esterna, poi l'altra */
function lgvSides(s, x0, y0) {
  if (s.d === 0) return ['b', 't'];
  const a = Math.atan2(y0 - LGV.H / 2, x0 - LGV.W / 2), cos = Math.cos(a), up = Math.sin(a) < 0, v = up ? ['t', 'b'] : ['b', 't'];
  return Math.abs(cos) > 0.2 ? [cos > 0 ? 'r' : 'l', ...v] : v;
}
function lgvLabelFor(s, x0, y0, tight, side) {
  const W = LGV.W, H = LGV.H, c = s.d === 0, r = s.tr, LH = c ? 14 : 13;
  let x = x0, avail = Math.min(W - 12, c ? 180 : 104);
  if (side === 'r') { x = x0 + r + 5; avail = W - 6 - x; } else if (side === 'l') { x = x0 - r - 5; avail = x - 6; }
  if (avail < (tight ? 1 : 34)) return null;
  const full = N[s.id].t; let lines = [full];
  if (lgvMeasure(full, c) > avail) { if (tight) return null; lines = lgvWrap(full, avail, c); if (!lines) return null; }
  const w = Math.max(...lines.map((t) => lgvMeasure(t, c))), n = lines.length;
  const anchor = side === 'r' ? 'start' : side === 'l' ? 'end' : 'middle';
  /* la linea di base della prima riga */
  let y = anchor !== 'middle' ? y0 + 4 - (n - 1) * LH / 2 : side === 't' ? y0 - r - 5 - (n - 1) * LH : y0 + r + (c ? 15 : 13);
  if (anchor === 'middle') x = clamp(x, 6 + w / 2, W - 6 - w / 2);
  y = clamp(y, 12, H - 5 - (n - 1) * LH);
  const bx = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
  return { side, anchor, lines, dx: x - x0, dy: y - y0, box: [bx - 2, y - 10, bx + w + 2, y + (n - 1) * LH + 3] };
}
/* al passaggio: il nome intero su una riga, nel primo posto dove ci sta; se non ci sta da nessuna parte, sopra, coi puntini */
function lgvLabelTight(s) {
  for (const sd of lgvSides(s, s.tx, s.ty)) { const l = lgvLabelFor(s, s.tx, s.ty, true, sd); if (l) return l; }
  const c = s.d === 0, sd = s.ty < LGV.H / 2 || c ? 't' : 'b', t = lgvCut(N[s.id].t, LGV.W - 12, c), w = lgvMeasure(t, c);
  const x = clamp(s.tx, 6 + w / 2, LGV.W - 6 - w / 2), y = clamp(sd === 't' ? s.ty - s.tr - 5 : s.ty + s.tr + 13, 12, LGV.H - 5);
  return { side: sd, anchor: 'middle', lines: [t], dx: x - s.tx, dy: y - s.ty, box: [] };
}
function lgvLabels() {
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const live = [...LGV.st.values()].filter((s) => s.to === 1).sort((a, b) => a.d - b.d || lgvByT(a.id, b.id)), boxes = [];
  const discs = live.map((s) => [s.tx - s.tr - 1, s.ty - s.tr - 1, s.tx + s.tr + 1, s.ty + s.tr + 1, s]);
  for (const s of live) {
    s.next = { on: false };
    if (s.d > 1) continue;
    for (const sd of lgvSides(s, s.tx, s.ty)) {
      const l = lgvLabelFor(s, s.tx, s.ty, false, sd); if (!l) continue;
      if (s.d === 0 || (!boxes.some((b) => hit(b, l.box)) && !discs.some((b) => b[4] !== s && hit(b, l.box)))) { boxes.push(l.box); s.next = { on: true, ...l }; break; }
    }
  }
}
function lgvText(s, l) { s.t.innerHTML = l.lines.map((t, i) => `<tspan x="0" dy="${i ? (s.d === 0 ? 14 : 13) : 0}">${esc(t)}</tspan>`).join(''); s.t.setAttribute('text-anchor', l.anchor); }
function lgvLabApply(s, l) { s.lab = l; if (l.on) lgvText(s, l); s.t.classList.toggle('on', !!l.on); }

/* il moto: una sola planata per volta, in rAF; col moto ridotto si salta all'arrivo */
function lgvAnim(dur) {
  cancelAnimationFrame(LGV.raf); const t0 = performance.now();
  for (const s of LGV.st.values()) {
    s.fx = s.x; s.fy = s.y; s.fo = s.o; s.fr = s.r;
    /* un'etichetta che resta dov'è viaggia col suo nodo; quella che cambia lato, o arriva, aspetta la fine */
    const n = s.next || { on: false }, keep = s.lab.on && n.on && s.lab.side === n.side;
    if (keep) lgvLabApply(s, n); else if (s.lab.on) lgvLabApply(s, { ...s.lab, on: false });
  }
  for (const e of LGV.es.values()) e.fo = e.o;
  const end = () => {
    for (const [id, s] of LGV.st) if (s.to === 0) { s.g.remove(); s.t.remove(); LGV.st.delete(id); } else if (s.next && !(s.lab.on && s.next.on && s.lab.side === s.next.side)) lgvLabApply(s, s.next);
    for (const [k, e] of LGV.es) if (e.to === 0) { e.el.remove(); LGV.es.delete(k); }
    if (LGV.tmp) lgvTmp(LGV.tmp, true);
    lgvPaint();
  };
  if (!dur) { for (const s of LGV.st.values()) { s.x = s.tx; s.y = s.ty; s.o = s.to; s.r = s.tr; } for (const e of LGV.es.values()) e.o = e.to; end(); return; }
  const step = (now) => {
    /* il tempo del fotogramma può venire prima di t0: senza il limite in basso il moto parte all'indietro */
    const k = clamp((now - t0) / dur, 0, 1), q = 1 - (1 - k) ** 3, out = clamp((now - t0) / 160, 0, 1);
    for (const s of LGV.st.values()) { s.x = s.fx + (s.tx - s.fx) * q; s.y = s.fy + (s.ty - s.fy) * q; s.r = s.fr + (s.tr - s.fr) * q; s.o = s.to < s.fo ? s.fo * (1 - out) : s.fo + (s.to - s.fo) * q; }
    for (const e of LGV.es.values()) e.o = e.to < e.fo ? e.fo * (1 - out) : e.fo + (e.to - e.fo) * q;
    if (k < 1) { lgvPaint(); LGV.raf = requestAnimationFrame(step); } else { LGV.raf = 0; end(); }
  };
  LGV.raf = requestAnimationFrame(step);
}
function lgvEdgeD(A, B, fw, bw) {
  const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy); if (L < A.r + B.r + 6) return '';
  const ux = dx / L, uy = dy / L, x0 = A.x + ux * (A.r + 2), y0 = A.y + uy * (A.r + 2), x1 = B.x - ux * (B.r + 2), y1 = B.y - uy * (B.r + 2);
  const head = (x, y, vx, vy) => `M${lgvF(x - vx * 4.5 - vy * 2.7)} ${lgvF(y - vy * 4.5 + vx * 2.7)}L${lgvF(x)} ${lgvF(y)}L${lgvF(x - vx * 4.5 + vy * 2.7)} ${lgvF(y - vy * 4.5 - vx * 2.7)}`;
  let d = `M${lgvF(x0)} ${lgvF(y0)}L${lgvF(x1)} ${lgvF(y1)}`;
  if (L > A.r + B.r + 16) { if (fw) d += head(x1, y1, ux, uy); if (bw) d += head(x0, y0, -ux, -uy); }
  return d;
}
function lgvPaint() {
  for (const s of LGV.st.values()) {
    s.g.setAttribute('transform', `translate(${lgvF(s.x)} ${lgvF(s.y)})`); s.g.style.opacity = s.o.toFixed(3);
    s.c.setAttribute('r', lgvF(s.r)); s.h.setAttribute('r', lgvF(s.r + 4));
    const l = s.tmpLab || s.lab; if (l.on) s.t.setAttribute('transform', `translate(${lgvF(s.x + l.dx)} ${lgvF(s.y + l.dy)})`);
  }
  for (const e of LGV.es.values()) { const A = LGV.st.get(e.a), B = LGV.st.get(e.b); e.el.setAttribute('d', A && B ? lgvEdgeD(A, B, e.fw, e.bw) : ''); e.el.style.opacity = A && B ? (e.o * Math.min(A.o, B.o)).toFixed(3) : 0; }
}
/* il nodo sotto il puntatore, o col fuoco: il suo nome intero, sopra gli altri, e due parole in fondo */
function lgvTmp(id, again) {
  if (LGV.tmp === id && !again) return;
  const was = LGV.st.get(LGV.tmp); if (was && was.tmpLab) { was.tmpLab = null; was.t.classList.remove('lgv-lt'); lgvLabApply(was, was.lab); }
  LGV.tmp = id; const s = LGV.st.get(id);
  if (s && s.to === 1) { const l = lgvLabelTight(s); s.tmpLab = { on: true, ...l }; lgvText(s, l); s.t.classList.add('on', 'lgv-lt'); s.t.parentNode.append(s.t); }
  lgvPaint(); lgvSay();
}
function lgvSay() {
  const el = LGV.el && $('.lgv-say', LGV.el); if (!el || !LGV.walk) return; const s = LGV.st.get(LGV.tmp);
  const n = LGV.walk.d.size - 1;
  const t = s && s.to === 1 && LGV.tmp !== LGV.nid ? lgvSays(LGV.tmp) : n ? (LGV.depth > 1 ? `${n} ${n === 1 ? 'nota' : 'note'} entro ${lgvSalti(LGV.depth)}` : `${n} ${n === 1 ? 'nota vicina' : 'note vicine'}`) : LGV.dir === 'out' ? 'Nessun link in uscita' : LGV.dir === 'in' ? 'Nessun link in entrata' : 'Nessun collegamento';
  /* si va a capo solo fra un pezzo e l'altro: il nome, i salti, il verso restano interi (il nome lungo può spezzarsi da sé) */
  el.innerHTML = t.split(' · ').map((x, i) => `<span${i ? ' class="lgv-nw"' : ''}>${i ? '· ' : ''}${esc(x)}</span>`).join(' ');
}
function lgvRove() { for (const s of LGV.st.values()) s.g.setAttribute('tabindex', s.id === LGV.focus ? '0' : '-1'); }

/* ——— la strada più corta ——— */
function gpNb(id) { return [...new Set([...linksOut(id), ...linksIn(id)])].sort(lgvByT); }
function gpFind(a, b) {
  const prev = new Map([[a, null]]); let front = [a];
  while (front.length && !prev.has(b)) { const next = []; for (const f of front) for (const t of gpNb(f)) if (!prev.has(t)) { prev.set(t, f); next.push(t); } front = next; }
  if (!prev.has(b)) return null;
  const ids = []; for (let x = b; x; x = prev.get(x)) ids.unshift(x);
  return { ids, dirs: ids.slice(1).map((y, j) => { const x = ids[j], f = linkHas(x, y), r = linkHas(y, x); return f && r ? '↔' : f ? '→' : '←'; }) };
}
function gpDist(a) { const d = new Map([[a, 0]]); let front = [a]; for (let k = 1; front.length; k++) { const next = []; for (const f of front) for (const t of gpNb(f)) if (!d.has(t)) { d.set(t, k); next.push(t); } front = next; } return d; }
function gpSet(a, b, o = {}) {
  if (!a || !b || a === b || !N[a] || !N[b]) return false;
  const r = gpFind(a, b);
  if (!r) { toast(`Nessuna strada fra «${esc(N[a].t)}» e «${esc(N[b].t)}»: nessuna catena di collegamenti le unisce.`); return false; }
  G.path = { ids: r.ids, dirs: r.dirs, t0: performance.now(), frame: true, pending: true, w: null };
  if (graphShown()) gpApply(); else if (o.show) gpShow();
  if (boxShown('vicini')) renderStack(false);
  return true;
}
function gpClear() {
  if (!G.path) return; G.path = null; LGV.msig = '';
  if (graphShown()) { gpPill(); G.labDirty = true; graphKick(0); }
  if (boxShown('vicini')) renderStack(false);
}
function gpShow() {
  if (!G.path) return; G.path.frame = true;
  if (graphShown()) { gpApply(); return; }
  G.path.pending = true;
  if (PANES.length > 1) showIn(otherPane(FOCUS), 'grafo'); else openBeside('grafo');
}
/* gli indici della strada nel mondo del grafo: si rifanno quando il mondo cambia */
function gpIx() {
  const P = G.path; if (!P) return null;
  if (P.w !== G.w) {
    const w = P.w = G.w, ix = P.ids.map((id) => G.idx.get(id)); P.ok = ix.every((i) => i !== undefined); P.ix = ix;
    P.set = new Set(ix.filter((i) => i !== undefined)); P.end = new Set([ix[0], ix[ix.length - 1]]);
    P.edges = ix.slice(1).map((b, j) => { const a = ix[j], l = []; for (let e = 0; e < w.m; e++) if (!w.soft[e] && ((w.ea[e] === a && w.eb[e] === b) || (w.ea[e] === b && w.eb[e] === a))) l.push(e); return l; });
  }
  return P.ok ? P : null;
}
function gpScopeAll() {
  const sg = [...segms].find((x) => x.el.id === 'g-scope'); G.scope = 'all'; if (sg) sg.set('all', true);
  const d = $('#g-depth', graphRoot); if (d) d.hidden = true; G.follow = true; graphRebuild();
}
function gpApply() {
  const P = G.path; if (!P || !graphShown()) return; P.pending = false;
  if (!gpIx()) { if (G.scope === 'local') gpScopeAll(); return; }
  P.frame = true; P.t0 = performance.now(); G.follow = true;
  if (G.W) { const to = fitOf(graphBounds()); if (reduced()) { G.cam = to; G.to = null; } else G.to = to; }
  G.labDirty = true; gpPill(); graphKick(0);
}
function gpBounds(P) {
  const w = G.w; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of P.set) { const r = w.r[i] + 30; x0 = Math.min(x0, w.x[i] - r); x1 = Math.max(x1, w.x[i] + r); y0 = Math.min(y0, w.y[i] - r); y1 = Math.max(y1, w.y[i] + r + 18); }
  /* una strada corta non diventa un primo piano: al più poco sopra la misura vera */
  const mw = (G.W - 150) / 1.15, mh = (G.H - 150) / 1.15, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = Math.max(x1 - x0, mw) / 2, hh = Math.max(y1 - y0, mh) / 2;
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}
/* nel grafo grande: i legami della strada prendono l'accento crescendo da A verso B, con la punta nel verso del link */
function gpDraw(c, C, ew, hs, batch, sway, gfx, now, rm) {
  const P = gpIx(); if (!P) return false;
  const w = G.w, L = P.ix.length - 1, T = rm ? 1 : clamp((now - P.t0) / (180 * L + 260), 0, 1), pad = 3 + (HEAD_L - HEAD_N) * hs * 1.15;
  for (let j = 0; j < L; j++) {
    const u0 = clamp(T * L - j, 0, 1), u = 1 - (1 - u0) ** 2; if (u <= 0) continue; const a = P.ix[j];
    for (const e of P.edges[j]) {
      const len = edgeGeom(e, batch ? 0 : gfx.edgeCurvature, batch ? 0 : sway, pad); if (!len) continue;
      let x0 = EG[0], y0 = EG[1], cx = EG[2], cy = EG[3], x1 = EG[4], y1 = EG[5]; const ex = x1, ey = y1, tx = EG[6], ty = EG[7], fromA = w.ea[e] === a;
      if (u < 0.999) {
        if (fromA) { const qx = x0 + (cx - x0) * u, qy = y0 + (cy - y0) * u, rx = cx + (x1 - cx) * u, ry = cy + (y1 - cy) * u; x1 = qx + (rx - qx) * u; y1 = qy + (ry - qy) * u; cx = qx; cy = qy; }
        else { const v = 1 - u, qx = x0 + (cx - x0) * v, qy = y0 + (cy - y0) * v, rx = cx + (x1 - cx) * v, ry = cy + (y1 - cy) * v; x0 = qx + (rx - qx) * v; y0 = qy + (ry - qy) * v; cx = rx; cy = ry; }
      }
      const al = Math.min(G.a[w.ea[e]], G.a[w.eb[e]]);
      c.strokeStyle = C.accent; c.globalAlpha = 0.2 * al; c.lineWidth = ew * 2 + 6; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1); c.stroke();
      c.globalAlpha = al; c.lineWidth = ew * 2.1; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1); c.stroke();
      if (u >= 0.999 && len > 30) { c.fillStyle = C.accent; arrowHead(c, ex + tx * (HEAD_L - HEAD_N) * hs * 1.15, ey + ty * (HEAD_L - HEAD_N) * hs * 1.15, tx, ty, hs * 1.15); }
    }
  }
  c.globalAlpha = 1;
  return T < 1;
}
/* i due capi della strada: un anello in più */
function gpRings(c, st) {
  const P = gpIx(); if (!P) return; const C = G.C;
  for (const i of P.end) { if (G.a[i] < 0.05) continue; c.globalAlpha = G.a[i]; c.beginPath(); st.shape(c, G.meta[i], G.sx[i], G.sy[i], G.rr[i] + 6); c.lineWidth = 2; c.strokeStyle = C.accent; c.stroke(); }
  c.globalAlpha = 1;
}
/* «Strada: A → … → B · 3 passi ×», in alto nel grafo */
function gpPill() {
  if (!graphShown()) return; const stage = $('.gstage', graphRoot); if (!stage) return;
  let el = $('.gp-pill', stage); const P = G.path;
  if (!P) { if (el) el.remove(); return; }
  if (P.pending) { gpApply(); return; }
  if (!gpIx()) { if (G.scope === 'local') gpScopeAll(); return; }
  if (!el) {
    el = document.createElement('div'); el.className = 'gp-pill'; el.setAttribute('role', 'status'); stage.append(el);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-gp="x"]')) { gpClear(); const s = $('.gstage', graphRoot); if (s) s.focus({ preventScroll: true }); } });
    if (!reduced()) fadeIn(el);
  }
  const t = (id) => `<b>${esc(N[id].t)}</b>`, ids = P.ids, L = ids.length - 1;
  const mid = L === 1 ? ' → ' : L === 2 ? ` → ${esc(N[ids[1]].t)} → ` : ' → … → ';
  el.innerHTML = `${ic('route', 14)}<span class="gp-t" data-tip="${esc(ids.map((id) => N[id].t).join(' → '))}">${t(ids[0])}${mid}${t(ids[L])}</span><span class="gp-n">${lgvPassi(L)}</span><button type="button" data-gp="x" aria-label="Togli la strada" data-tip="Togli la strada · Esc">${ic('close', 14)}</button>`;
  el.setAttribute('aria-label', `Strada più corta: ${ids.map((id) => N[id].t).join(', poi ')}. ${lgvPassi(L)}.`);
}
/* dal grafo: Maiusc clic, o Maiusc Invio sul nodo col fuoco. Parte dalla nota da cui guardi il grafo */
function gpTo(i) {
  const m = G.meta[i]; if (!m) return;
  if (m.kind !== 'note' || m.fake) { toast('La strada va da una nota a un\'altra nota.'); return; }
  const a = seedNote(); if (a === m.id) { toast(`«${esc(m.t)}» è la nota da cui parte la strada: scegline un'altra.`); return; }
  gpSet(a, m.id);
}
/* «Strada verso…»: il lanciatore sceglie l'arrivo, con i passi accanto a ogni nota */
function pathAsk(from, show) {
  const a = from && isNote(from) ? from : marginNote() || (FOCUS && isNote(FOCUS.active) ? FOCUS.active : null);
  if (!a) { toast('Apri prima una nota: la strada parte da lì.'); return; }
  const dist = gpDist(a);
  /* aperto dal lanciatore stesso: Esc riporta il fuoco dov'era prima del primo, non nel lanciatore che se ne va */
  const back = document.activeElement && document.activeElement.closest && document.activeElement.closest('.win-k') ? palBack : null;
  const recent = () => [...new Set([...PANES].sort((x, y) => y.stamp - x.stamp).flatMap((p) => [...p.hist].reverse()))].filter((id) => isNote(id) && id !== a);
  openPalette('', { pick: {
    ph: `Da «${esc(N[a].t)}» fino a quale nota?`, al: 'Fino a quale nota', can: (id) => id !== a, recent, noNew: true,
    row: (id) => { const n = dist.get(id); return n ? { r: lgvPassi(n) } : { r: 'nessuna strada', dis: true }; },
    foot: '<kbd>↵</kbd> accende la strada · <kbd>Esc</kbd> chiude', footNone: 'Nessuna nota con questo nome · <kbd>Esc</kbd> chiude', footDis: 'Nessuna catena di collegamenti porta a questa nota · <kbd>Esc</kbd> chiude',
    run: (id) => { gpSet(a, id, { show: show || !boxShown('vicini') }); requestAnimationFrame(() => { const b = LGV.el && LGV.el.isConnected && $('.lgv-path:not([hidden]) [data-lgv-go]', LGV.el); if (b && !show) b.focus({ preventScroll: true }); }); },
  } });
  if (back) palBack = back;
}
/* nella scheda, mentre c'è una strada: la linea di metro, da A a B, con «sei qui» */
function lgvMetro(nid) {
  const P = G.path, el = $('.lgv-path', LGV.el), sig = P.ids.join('|') + '#' + nid; if (sig === LGV.msig) return; LGV.msig = sig;
  const had = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.lgvGo || document.activeElement.dataset.lgv : null;
  const L = P.ids.length - 1, hop = { '→': ['↓', 'link verso la seguente'], '←': ['↑', 'link dalla seguente'], '↔': ['↕', 'link nei due versi'] };
  el.innerHTML = `<div class="lgv-ph"><span><b>Strada più corta</b> <small>${lgvPassi(L)}</small></span><button type="button" class="lgv-x" data-lgv="x" aria-label="Togli la strada" data-tip="Togli la strada · Esc">${ic('close', 14)}</button></div>`
    + `<ol class="lgv-metro">${P.ids.map((id, j) => `<li class="lgv-st${id === nid ? ' here' : ''}${j === 0 || j === L ? ' end' : ''}"><button type="button" data-lgv-go="${esc(id)}"${id === nid ? ' aria-current="location"' : ''} style="--lgv-f:${lgvTint(id)}"><i class="lgv-dot" aria-hidden="true"></i><span class="lgv-t">${esc(N[id].t)}</span>${id === nid ? '<small>sei qui</small>' : ''}</button>${j < L ? `<span class="lgv-hop"><i aria-hidden="true">${hop[P.dirs[j]][0]}</i>${hop[P.dirs[j]][1]}</span>` : ''}</li>`).join('')}</ol>`
    + `<button type="button" class="lgv-show" data-lgv="show">${ic('graph', 14)}<span>Mostra nel grafo</span></button>`;
  if (had) { const b = $(`[data-lgv-go="${had}"], [data-lgv="${had}"]`, el); if (b) b.focus({ preventScroll: true }); }
}
