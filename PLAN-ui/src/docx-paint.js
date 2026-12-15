/* ——— il documento di testo (versione 31): il disegno delle pagine ———
   Nel prodotto il worker restituisce per ogni pagina l'elenco di cosa disegnare (i `Draw` di WordCraft: lettere, riempimenti,
   linee, immagini, inchiostro) e Fub lo dipinge su un canvas per pagina, con i caratteri caricati dagli stessi byte del
   motore e un `fillText` per parola. Qui l'elenco viene dall'impaginazione in JS, il disegno è lo stesso.
   Gli strati, dal basso: riempimenti (ombreggiature, celle, caselle), bordi delle tabelle, ciò che sta dietro al testo
   (l'evidenziatore a mano, come su carta, e gli oggetti «dietro al testo»), sfondi del testo (evidenziato, commenti,
   revisioni), testo, oggetti, inchiostro della penna. I segni a mano sono oggetti del documento (`k: 'ink'`, docx-ink.js):
   la pagina li dipinge come gli altri, il canvas vivo sopra la vista mostra solo il tratto che stai facendo.
   Cursore, selezione e risultati della ricerca non stanno qui: sono nel DOM sopra la pagina, così muoverli non ridipinge. */

const dxDpr = () => Math.min(2, window.devicePixelRatio || 1);
const DX_MAXPX = 16e6;   /* oltre questi pixel per pagina (zoom altissimo) il canvas resta più morbido invece di pesare troppo */
/* i colori della carta e dell'inchiostro, letti dai gettoni del tema: cambiano con la luce e con «Carta adattata» */
function dxTheme(d) {
  const key = `${d.el.dataset.ink}|${d.el.dataset.paper}|${d.mode}|${root.dataset.theme || ''}|${isDark()}`;
  if (d.th && d.th.key === key) return d.th;
  const cs = getComputedStyle(d.stage || d.el), g = (k, f) => cs.getPropertyValue(k).trim() || f;
  return (d.th = { key, dark: d.el.dataset.ink === 'dark', ink: g('--ink', '#1d1d1b'), paper: g('--paper', '#ffffff'), accent: g('--accent', '#006e46'), ins: g('--ins', '#007249'), del: g('--del', '#c80c19'), amber: g('--amber', '#d18500'), muted: g('--muted', '#57625b'), wash: g('--accent-wash', '#cceeda') });
}
/* la carta bianca del giorno, per la miniatura: la stessa in ogni luce */
const DX_TH_DAY = { key: 'giorno', dark: false, ink: '#1d1d1b', paper: '#ffffff', accent: '#006e46', ins: '#007249', del: '#c80c19', amber: '#d18500', muted: '#57625b', wash: '#cceeda' };
/* un colore scritto nel file: di notte schiarito con la stessa regola dei colori della barra; il colore automatico è l'inchiostro */
const dxCol = (th, c) => (!c ? th.ink : th.dark ? ofNight(c) : c);
/* un riempimento scritto nel file: di notte resta un velo del suo colore sulla carta scura */
function dxFill(c, th, col, x, y, w, h, r = 0) {
  c.save(); if (th.dark) c.globalAlpha *= 0.14; c.fillStyle = col; c.beginPath(); if (r) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); c.fill(); c.restore();
}
function dxText(c, t, face, z, x, y) { c.save(); c.translate(x, y); c.scale(z / 100, z / 100); c.font = face; c.fillText(t, 0, 0); c.restore(); }

/* ——— una pagina ——— */
/* `rec`, `u` e `th` cambiano solo per la miniatura dello scambiatore (docxThumb): carta bianca, scala piccola */
function dxPaint(d, i, rec = d.pv && d.pv[i], u = d.u, th = dxTheme(d)) {
  const L = d.L, pg = L && L.pages[i]; if (!pg || !rec) return;
  const dpr0 = dxDpr(), W = pg.w * u, H = pg.h * u, dpr = Math.min(dpr0, Math.sqrt(DX_MAXPX / Math.max(1, W * H))), cv = rec.cv;
  const w = Math.round(W * dpr), h = Math.round(H * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  if (!rec.el) { cv.style.width = `${W}px`; cv.style.height = `${H}px`; }   /* la carta della vista dà al canvas la sua misura (docx.css): uno zoom lo stira finché non si ridipinge */
  const c = rec.ctx || (rec.ctx = cv.getContext('2d'));
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.setTransform(u * dpr * (w / (W * dpr)), 0, 0, u * dpr * (h / (H * dpr)), 0, 0);
  c.textBaseline = 'alphabetic';
  const hfA = d.hf ? 1 : 0.55, bodyA = d.hf ? 0.42 : 1, back = (it) => it.free && it.ob.wrap === 'behind';
  /* 1. riempimenti: ombreggiature, la casella del sommario, le caselle di testo */
  c.globalAlpha = bodyA;
  for (const it of pg.items) {
    if (it.k === 'shd') dxFill(c, th, it.c, it.x, it.y, it.w, it.h);
    else if (it.k === 'tocbox') { c.save(); c.globalAlpha = bodyA * (th.dark ? 0.07 : 0.045); c.fillStyle = th.ink; c.beginPath(); c.roundRect(it.x, it.y, it.w, it.h, 5); c.fill(); c.restore(); }
    else if (it.k === 'tb') { dxFill(c, th, it.ob.fill || '#ffffff', it.x, it.y, it.w, it.h, 2); }
  }
  /* 2. le tabelle: l'ombreggiatura delle righe e i bordi */
  for (const tid in L.tables) {
    const t = d.S.body.find((b) => b.k === 'tbl' && b.id === tid); if (!t) continue;
    for (const fr of L.tables[tid]) {
      if (fr.pg !== i || !fr.rows.length) continue;
      const x0 = fr.xs[0], x1 = fr.xs[fr.xs.length - 1], y0 = fr.rows[0].y, last = fr.rows[fr.rows.length - 1], y1 = last.y + last.h;
      for (const row of fr.rows) if (t.shd && t.shd[row.r]) dxFill(c, th, t.shd[row.r], x0, row.y, x1 - x0, row.h);
      c.save(); c.strokeStyle = th.ink; c.globalAlpha = bodyA * (th.dark ? 0.3 : 0.34); c.lineWidth = 0.6; c.beginPath();
      const hl = (y) => { c.moveTo(x0, y); c.lineTo(x1, y); };
      hl(y0); for (const row of fr.rows) hl(row.y + row.h);
      if (t.bord === 'grid') for (const x of fr.xs) { c.moveTo(x, y0); c.lineTo(x, y1); }
      c.stroke(); c.restore();
    }
  }
  /* 3. dietro al testo: l'evidenziatore a mano e gli oggetti «dietro al testo» */
  for (const it of pg.items) if (back(it) && dxShown(d, it)) dxItemPaint(c, d, th, it, bodyA);
  /* 4–5. le righe: sfondi, poi il testo */
  for (const ln of pg.lines) { c.globalAlpha = dxIsHF(ln.s) ? hfA : bodyA; dxLineBack(c, d, th, ln); }
  for (const ln of pg.lines) { c.globalAlpha = dxIsHF(ln.s) ? hfA : bodyA; dxLineText(c, d, th, L, pg, ln); }
  /* 6. gli oggetti e i segni della pagina */
  c.globalAlpha = bodyA;
  for (const it of pg.items) {
    if (it.k === 'img' || it.k === 'sh' || it.k === 'svg') { if (!back(it) && dxShown(d, it)) dxItemPaint(c, d, th, it, bodyA); }
    else if (it.k === 'tb') { c.save(); c.strokeStyle = th.dark ? ofNight(it.ob.line || '#999999') : it.ob.line || '#999999'; c.globalAlpha = bodyA * (th.dark ? 0.5 : 1); c.lineWidth = 0.75; c.beginPath(); c.roundRect(it.x + 0.4, it.y + 0.4, it.w - 0.8, it.h - 0.8, 2); c.stroke(); c.restore(); }
    else if (it.k === 'sep') {
      c.save(); c.strokeStyle = th.ink; c.globalAlpha = bodyA * 0.4; c.lineWidth = 0.5; c.beginPath(); c.moveTo(it.x, it.y); c.lineTo(it.x + it.w, it.y); c.stroke(); c.restore();
      if (it.label) { c.save(); c.fillStyle = th.muted; c.globalAlpha = bodyA; dxText(c, it.label.toLocaleUpperCase('it'), `600 100px ${dxStack('Calibri')}`, 7.5, it.x, it.y + 14); c.restore(); }
    } else if (it.k === 'pbl') {
      const t = 'INTERRUZIONE DI PAGINA', face = `500 100px ${dxStack('Calibri')}`, tw = dxW(face, t, 7), mx = it.x + it.w / 2;
      c.save(); c.strokeStyle = th.ink; c.globalAlpha = bodyA * 0.3; c.setLineDash([3, 3]); c.lineWidth = 0.6; c.beginPath(); c.moveTo(it.x, it.y + 5); c.lineTo(mx - tw / 2 - 6, it.y + 5); c.moveTo(mx + tw / 2 + 6, it.y + 5); c.lineTo(it.x + it.w, it.y + 5); c.stroke(); c.restore();
      c.save(); c.fillStyle = th.muted; dxText(c, t, face, 7, mx - tw / 2, it.y + 7.5); c.restore();
    } else if (it.k === 'pnum') {
      const t = it.of ? `Pagina ${pg.num} di ${pg.of}` : String(pg.num), face = `400 100px ${dxStack('Calibri')}`, tw = dxW(face, t, 9), x = it.al === 'right' ? L.ml + L.tw - tw : pg.w / 2 - tw / 2;
      c.save(); c.globalAlpha = hfA; c.fillStyle = dxCol(th, '#7a776f'); dxText(c, t, face, 9, x, it.y + 9); c.restore();
    }
  }
  /* 7. l'inchiostro della penna, sopra tutto */
  for (const it of pg.items) if (it.k === 'ink' && !back(it) && dxShown(d, it)) dxItemPaint(c, d, th, it, bodyA);
  c.globalAlpha = 1;
  rec.painted = d.lv; rec.pu = u; rec.th = th.key;
}

/* gli sfondi di una riga: evidenziato, commenti e revisioni, anche sotto gli spazi fra due parole dello stesso pezzo */
function dxLineBack(c, d, th, ln) {
  const fr = ln.frags, lastSolid = fr.reduce((n, f, k) => (f.k !== 'sp' && f.k !== 'br' ? k : n), -1), y0 = ln.base - ln.tA, h = ln.tA + ln.tD, look = d.L.look;
  fr.forEach((f, k) => {
    if (!f.r || f.float || f.k === 'br' || f.k === 'tab' && !f.r.hl || k > lastSolid) return;
    const r = f.r, e = f.e, a = c.globalAlpha;
    if (e.hl) { c.save(); c.globalAlpha = a * (th.dark ? 0.34 : 1); c.fillStyle = e.hl; c.fillRect(f.x, y0, f.w + 0.2, h); c.restore(); }
    if (look) return;
    if (r.cm && r.cm.length) {
      const done = r.cm.every((id) => (dxCm(d, id) || {}).done), on = r.cm.includes(d.cmOn);
      c.save(); c.fillStyle = th.amber;
      if (!done || on) { c.globalAlpha = a * (on ? 0.46 : 0.24); c.fillRect(f.x, y0, f.w + 0.2, h); }
      c.globalAlpha = a * (done && !on ? 0.5 : 1); c.fillRect(f.x, y0 + h - h * 0.07, f.w + 0.2, h * 0.07); c.restore();
    }
    if (r.rev) { c.save(); c.globalAlpha = a * (r.rev.k === 'ins' ? 0.1 : 0.08); c.fillStyle = r.rev.k === 'ins' ? th.ins : th.del; c.fillRect(f.x, y0, f.w + 0.2, h); c.restore(); }
  });
}
/* il testo di una riga, con il segno dell'elenco, il numero della nota, la sbarra della citazione e le righe del sommario */
function dxLineText(c, d, th, L, pg, ln) {
  const look = L.look, fr = ln.frags, lastSolid = fr.reduce((n, f, k) => (f.k !== 'sp' && f.k !== 'br' ? k : n), -1);
  if (ln.bar != null) { c.save(); c.globalAlpha *= th.dark ? 0.5 : 1; c.fillStyle = th.wash; c.fillRect(ln.bar - 11, ln.y, 1.6, ln.h); c.restore(); }
  if (ln.mark) { c.save(); c.globalAlpha *= 0.62; c.fillStyle = dxCol(th, ln.mark.e.c); dxText(c, ln.mark.t, ln.mark.face, ln.mark.z, ln.mark.x, ln.base); c.restore(); }
  if (ln.lead) { c.fillStyle = th.ink; dxText(c, ln.lead.t, ln.lead.face, ln.lead.z, ln.lead.x, ln.base + ln.lead.rise); }
  fr.forEach((f, k) => {
    const e = f.e; if (!e || f.float) return;
    const r = f.r || {}, rev = look ? null : r.rev, col = rev ? (rev.k === 'ins' ? th.ins : th.del) : e.link ? th.accent : f.k === 'atom' && (f.a === 'fn' || f.a === 'en') ? th.accent : dxCol(th, e.c);
    c.fillStyle = col;
    if (f.k === 'w') dxText(c, f.t, f.face, f.z, f.x, ln.base + f.rise);
    else if (f.k === 'atom' && f.t) dxText(c, f.a === 'pg' ? String(pg.num) : f.t, f.face, f.z, f.x + (f.a === 'fn' || f.a === 'en' ? 0.4 : 0), ln.base + (f.rise || 0));
    else if (f.k === 'atom' && f.eq) for (const q of f.eq.items) { if (q.bar) c.fillRect(f.x + q.x, ln.base + q.y - q.h / 2, q.w, q.h); else dxText(c, q.t, q.face, q.z, f.x + q.x, ln.base + q.y); }
    else if (f.k === 'atom' && f.a === 'obj') { const ob = d.objs[f.id]; if (ob && ob.k !== 'eq' && ob.k !== 'tb' && ob.k !== 'ink') { c.save(); dxObjPaint(c, th, ob, f.x, ln.base - ob.h, f.w, ob.h); c.restore(); } }
    /* sottolineato e barrato passano anche sugli spazi in mezzo, come in Word */
    if (f.k === 'br' || f.k === 'tab' || k > lastSolid) return;
    const under = e.u || !!e.link || (rev && rev.k === 'ins'), strike = e.s || (rev && rev.k === 'del'), z = e.z, tk = Math.max(0.5, z * 0.055);
    if (under) { c.fillStyle = col; c.fillRect(f.x, ln.base + z * 0.11, f.w + 0.1, tk); }
    if (strike) { c.fillStyle = col; c.fillRect(f.x, ln.base - z * 0.29, f.w + 0.1, tk); }
  });
  /* il sommario: puntini fino al numero di pagina */
  if (ln.toc != null) {
    const n = String(L.headPg[ln.toc] ?? ''), e = fr[0].e, face = dxFace({ ...e, w: 400 }), nw = dxW(face, n, e.z), x0 = fr[0].x + fr[0].w + 5, x1 = ln.rx - nw - 5;
    c.save(); c.fillStyle = th.ink; dxText(c, n, face, e.z, ln.rx - nw, ln.base); c.globalAlpha *= 0.4; for (let x = x0; x < x1; x += 3.2) c.fillRect(x, ln.base - 0.6, 0.7, 0.7); c.restore();
  }
}

/* ——— gli oggetti sulla pagina: segni a mano, immagini, forme, disegni del vault ——— */
/* un segno si nasconde con «Nascondi»; un segno o una forma, mentre lo si sposta col lazo o lo si riproduce (lo mostra il
   canvas vivo) */
const dxShown = (d, it) => !(d.inkOff && d.inkOff.has(it.id)) && !(it.k === 'ink' && d.inkHide);
function dxItemPaint(c, d, th, it, a = 1) {
  const ob = it.ob; c.save(); c.globalAlpha = a;
  if (ob.k === 'ink') {
    /* l'evidenziatore resta del suo colore e si mescola alla carta (di notte un velo); la penna di notte si schiarisce
       con la regola dei colori della barra. La gomma, finché non alzi, lascia i segni presi attenuati */
    const hi = inkPen(ob) === 'hi', dim = d.inkDim && d.inkDim.has(it.id) ? 0.25 : 1;
    c.translate(it.x, it.y);
    inkPaint(c, ob, hi ? ob.c : dxCol(th, ob.c), { alpha: (hi ? (th.dark ? 0.3 : 0.42) : 1) * dim, blend: hi && !th.dark ? 'multiply' : undefined });
  } else dxObjPaint(c, th, ob, it.x, it.y, it.w, it.h);
  c.restore();
}
/* le forme hanno lo stesso tracciato delle forme riconosciute dalla penna (inkShapePath); linea e freccia vanno da un
   angolo all'altro del riquadro, e `fx`, `fy` dicono se sono rovesciate (come flipH e flipV nel file) */
function dxShapePath(ob, x, y, w, h) {
  const sx = ob.fx ? x + w : x, sy = ob.fy ? y + h : y, ex = ob.fx ? x : x + w, ey = ob.fy ? y : y + h;
  if (ob.shape === 'line' || ob.shape === 'arrow') return new Path2D(inkShapePath({ k: ob.shape, x: sx, y: sy, x2: ex, y2: ey }));
  if (ob.shape === 'ellipse') return new Path2D(inkShapePath({ k: 'ellipse', x, y, w, h }));
  const p = new Path2D();
  if (ob.shape === 'round') p.roundRect(x, y, w, h, Math.min(w, h) * 0.18);
  else if (ob.shape === 'star') { for (let k = 0; k < 10; k++) { const r = k % 2 ? 0.4 : 1, a = -Math.PI / 2 + k * Math.PI / 5, px = x + w / 2 + (w / 2) * r * Math.cos(a), py = y + h / 2 + (h / 2) * r * Math.sin(a); if (k) p.lineTo(px, py); else p.moveTo(px, py); } p.closePath(); }
  else p.rect(x, y, w, h);
  return p;
}
function dxObjPaint(c, th, ob, x, y, w, h) {
  if (ob.k === 'img') { c.beginPath(); c.roundRect(x, y, w, h, 1.5); c.clip(); dxArt(c, ob.art, x, y, w, h, th); return; }
  if (ob.k === 'svg') {
    /* il disegno sta sulla sua carta bianca anche di notte: come una fotografia, non si inverte */
    const img = dxSvgImg(ob.src);
    c.save(); c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(x, y, w, h, 2); c.fill(); c.restore();
    if (img) c.drawImage(img, x + 3, y + 3, Math.max(1, w - 6), Math.max(1, h - 6));
    c.save(); c.strokeStyle = th.ink; c.globalAlpha *= th.dark ? 0.24 : 0.14; c.lineWidth = 0.6; c.beginPath(); c.roundRect(x + 0.3, y + 0.3, w - 0.6, h - 0.6, 2); c.stroke(); c.restore();
    return;
  }
  if (ob.k !== 'sh') return;
  const path = dxShapePath(ob, x, y, w, h), open = ob.shape === 'line' || ob.shape === 'arrow';
  if (ob.fill && !open) { c.save(); if (th.dark) c.globalAlpha *= 0.3; c.fillStyle = ob.fill; c.fill(path); c.restore(); }
  if (ob.lw !== 0) { c.strokeStyle = dxCol(th, ob.c); c.lineWidth = ob.lw || 1.5; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(path); }
}
/* i disegni del vault: il loro SVG fermo diventa un'immagine, una volta per disegno e versione. Finché non è pronta la
   pagina mostra la carta del disegno, poi i documenti aperti si ridipingono (e le miniature si rifanno) */
const dxSvgMemo = new Map();
function dxSvgImg(src) {
  const html = svgStatic(src, 'dx-svg'); if (!html) return null;
  let m = dxSvgMemo.get(src); if (m && m.html === html) return m.ok ? m.img : null;
  if (m) URL.revokeObjectURL(m.img.src);
  const img = new Image(), txt = /\sxmlns=/.test(html.slice(0, 400)) ? html : html.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  m = { html, img, ok: false }; dxSvgMemo.set(src, m);
  img.onload = () => { m.ok = true; for (const id in DX) { const x = DX[id]; x.thumb = null; if (x.on && x.L) dxRepaint(x); } };
  img.src = URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' }));
  return null;
}

/* ——— l'immagine della lettera: «Le barche», olio su tela del 1921, dipinta a mano dal simulatore ———
   Nel prodotto è l'immagine vera del file (Draw::Image); qui una pittura procedurale, sempre uguale, che di notte resta
   com'è (una fotografia non si inverte) */
function dxArt(c, art, x, y, w, h) {
  c.save(); c.translate(x, y); c.scale(w / 148, h / 111);
  const g = c.createLinearGradient(0, 0, 0, 62); g.addColorStop(0, '#9fb7c9'); g.addColorStop(0.6, '#e8d8b8'); g.addColorStop(1, '#f1d9a6');
  c.fillStyle = g; c.fillRect(0, 0, 148, 64);
  c.fillStyle = 'rgb(255 238 196 / 0.85)'; c.beginPath(); c.arc(104, 40, 8, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#7d8f86'; c.beginPath(); c.moveTo(0, 52); c.bezierCurveTo(22, 40, 40, 44, 58, 50); c.bezierCurveTo(78, 42, 98, 46, 148, 54); c.lineTo(148, 64); c.lineTo(0, 64); c.fill();
  c.fillStyle = '#5f7469'; c.beginPath(); c.moveTo(0, 58); c.bezierCurveTo(30, 52, 60, 56, 92, 60); c.bezierCurveTo(116, 57, 132, 58, 148, 61); c.lineTo(148, 64); c.lineTo(0, 64); c.fill();
  const s = c.createLinearGradient(0, 63, 0, 111); s.addColorStop(0, '#6f97a8'); s.addColorStop(1, '#2f5566');
  c.fillStyle = s; c.fillRect(0, 63, 148, 48);
  c.strokeStyle = 'rgb(255 236 190 / 0.5)'; c.lineWidth = 0.8;
  for (let k = 0; k < 14; k++) { const yy = 68 + k * 3.1, xx = 82 + Math.sin(k * 1.7) * 14, l = 10 + (k % 4) * 4; c.beginPath(); c.moveTo(xx, yy); c.lineTo(xx + l, yy); c.stroke(); }
  const boat = (bx, by, k, sail, hull) => {
    c.fillStyle = hull; c.beginPath(); c.moveTo(bx - 15 * k, by); c.lineTo(bx + 15 * k, by); c.lineTo(bx + 11 * k, by + 5 * k); c.lineTo(bx - 12 * k, by + 5 * k); c.closePath(); c.fill();
    c.strokeStyle = '#3b2f25'; c.lineWidth = 0.9 * k; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx, by - 30 * k); c.stroke();
    c.fillStyle = sail; c.beginPath(); c.moveTo(bx + 1 * k, by - 29 * k); c.quadraticCurveTo(bx + 14 * k, by - 16 * k, bx + 12 * k, by - 2 * k); c.lineTo(bx + 1 * k, by - 2 * k); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(bx - 1 * k, by - 24 * k); c.lineTo(bx - 1 * k, by - 3 * k); c.lineTo(bx - 10 * k, by - 3 * k); c.closePath(); c.globalAlpha *= 0.85; c.fill(); c.globalAlpha /= 0.85;
    c.fillStyle = 'rgb(20 40 50 / 0.28)'; c.beginPath(); c.ellipse(bx, by + 8 * k, 14 * k, 2.2 * k, 0, 0, Math.PI * 2); c.fill();
  };
  boat(44, 86, 1.25, '#c8553d', '#2d2a26'); boat(96, 76, 0.8, '#efe3c8', '#5a3c2c'); boat(126, 71, 0.5, '#d9a441', '#3a332c');
  c.restore();
}
