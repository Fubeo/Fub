// Le scene del PDF: `node t.mjs pdf1 [light|dark] [larghezza]`
export default ({ p, app, shot, clip, w, S, scheme, A }) => {
  const open = async (id = 'pdf-lungo', ms = 1500) => { await p.evaluate((id) => window.__fub.show(id), id); await w(ms); };
  const st = () => p.evaluate(() => { const f = window.__fub.focus(), v = f.pdf, d = v && v.d; return v ? { kind: f.kind, state: d.state, err: d.error, n: d.n, z: +v.z.toFixed(3), cur: v.cur, pages: v.pages.size, parked: v.parked.size, cv: v.el.querySelectorAll('canvas').length, tiles: v.el.querySelectorAll('.pdv-tiles canvas').length, ok: [...v.pages.values()].filter((r) => r.el.dataset.ok !== undefined).length, stats: { n: d.stats.n, avg: +(d.stats.ms / Math.max(1, d.stats.n)).toFixed(1), max: +d.stats.max.toFixed(1) }, queue: d.queue.length, outline: d.outline.length, mode: v.mode, ann: [...d.ann.values()].reduce((n, l) => n + l.length, 0), hits: v.find.list.length, tool: window.__fub.PDF_HAND.tool } : { kind: f.kind }; });
  const box = () => p.evaluate(() => { const b = window.__fub.focus().pdf.scroll.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
  const say = async (t) => console.log(t, JSON.stringify(await st()));
  /* il passo dei fotogrammi e i compiti lunghi del filo principale, mentre succede qualcosa */
  const rec = () => p.evaluate(() => { const R = (window.__rec = { d: [], long: [], on: true }); let t0 = performance.now(); const f = (t) => { if (!R.on) return; R.d.push(t - t0); t0 = t; requestAnimationFrame(f); }; requestAnimationFrame((t) => { t0 = t; requestAnimationFrame(f); }); try { R.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) R.long.push(Math.round(e.duration)); }); R.po.observe({ entryTypes: ['longtask'] }); } catch (e) {} });
  const recEnd = () => p.evaluate(() => { const R = window.__rec; R.on = false; if (R.po) R.po.disconnect(); const d = R.d.slice().sort((a, b) => a - b), q = (x) => +(d[Math.min(d.length - 1, Math.floor(d.length * x))] || 0).toFixed(1); return { frames: d.length, med: q(0.5), p95: q(0.95), max: q(1), over33: d.filter((x) => x > 33).length, long: R.long }; });
  const drag = async (pts, o = {}) => { await p.mouse.move(pts[0][0], pts[0][1]); await p.mouse.down(); for (const [x, y] of pts.slice(1)) { await p.mouse.move(x, y, { steps: o.steps || 4 }); } await p.mouse.up(); await w(o.ms || 120); };
  /* entra in Modifica. Ctrl+E alterna: se la scena prima ha già lasciato il PDF in Modifica non lo preme, e non fa
     nemmeno il clic per il fuoco, che con l'attrezzo in mano lascerebbe un segno */
  const edit = async () => {
    const b = await box();
    if (await p.evaluate(() => window.__fub.focus().pdf.mode === 'modifica')) await p.evaluate(() => window.__fub.focus().pdf.scroll.focus({ preventScroll: true }));
    else { await p.mouse.click(b.x + b.w / 2, b.y + 40); await p.keyboard.press('Control+e'); }
    await w(450); return b;
  };
  /* un ritaglio intorno a un pezzo del foglio a fuoco (`sel`), con un margine: non sposta il puntatore come fa `shot` */
  const crop = async (n, sel, mx = 16, my = 16, dsf) => { const r = await p.evaluate((sel) => { const b = document.querySelector('.pane[data-focus] ' + sel).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, sel); await p.screenshot({ path: `${S}/shots/${n}-${scheme}.png`, fullPage: true, clip: { x: Math.max(0, r.x - mx), y: Math.max(0, r.y - my), width: r.w + 2 * mx, height: r.h + 2 * my } }); };   /* `fullPage`: la cornice può essere più alta della finestra di prova */
  return {
    async pdfzp() {   /* il riquadro dello zoom: aperto, una figura, il cursore, la tastiera, la chiusura */
      await open(); const z = () => p.evaluate(() => { const v = window.__fub.focus().pdf, e = v.zpop; return JSON.stringify({ z: Math.round(v.z / 72 * 100), zm: v.zm, open: !!e, w: e ? e.offsetWidth : 0, h: e ? e.offsetHeight : 0, on: e ? [...e.querySelectorAll('[aria-pressed="true"]')].map((b) => b.dataset.zm || 'carta') : [], val: e ? e.querySelector('input').value : '' }); });
      await p.click('.pane[data-focus] [data-pdv="zoom"]'); await w(450); console.log('aperto', await z()); await crop('zp-1', '.pdv-zp', 70, 60);
      await p.click('.pane[data-focus] .pdv-zp [data-zm="page"]'); await w(900); console.log('pagina intera', await z()); await crop('zp-2', '.pdv-zp', 70, 60);
      const k = await p.evaluate(() => { const b = document.querySelector('.pane[data-focus] .pdv-zp input').getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, w: b.width }; });
      await p.mouse.move(k.x + k.w * 0.3, k.y); await p.mouse.down(); await p.mouse.move(k.x + k.w * 0.64, k.y, { steps: 14 }); await w(120); await crop('zp-3', '.pdv-zp', 70, 60); await p.mouse.up(); await w(500); console.log('trascinato', await z());
      await p.keyboard.press('ArrowRight'); await w(500); console.log('freccia', await z());
      await p.click('.pane[data-focus] .pdv-zp [data-zto="100"]'); await w(800); console.log('cento', await z()); await crop('zp-4', '.pdv-zp', 70, 60);
      await p.keyboard.press('Escape'); await w(250); console.log('Esc', await z());
      await p.click('.pane[data-focus] [data-pdv="zoom"]'); await w(350); await p.mouse.click(700, 600); await w(250); console.log('clic fuori', await z());
      await p.click('.pane[data-focus] [data-pdv="zoom"]'); await w(400); await shot('pdfzp');
    },
    async pdfpostit() {   /* i foglietti: sei colori sulla pagina, il foglietto aperto in Modifica e in Visualizzazione, il colore che si annulla */
      await open(); const b = await edit(), cx = b.x + b.w / 2; const H = () => p.evaluate(() => { const v = window.__fub.focus().pdf, n = v.note; return JSON.stringify({ hand: window.__fub.PDF_HAND.style.note.c, open: n ? n.el.dataset.pn : null, ann: [...v.d.ann.values()].flat().filter((x) => x.k === 'note').map((x) => x.c + ':' + (x.text || '').length), undo: v.d.undo.length }); });
      await p.keyboard.press('n'); await w(120);
      const cols = ['giallo', 'menta', 'rosa', 'azzurro', 'lilla', 'pesca'];
      /* il clic sul colore, come lo dà il mouse (il banco, cliccando da sé un pezzo che si sta ancora aprendo, scorre la pagina) */
      const pick = (c) => p.evaluate((c) => document.querySelector(`.pane[data-focus] .pdk-note .pdk-nc[data-c="${c}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })), c);
      for (let i = 0; i < 6; i++) {
        await p.mouse.click(cx - 236 + i * 44, b.y + 128); await w(260);
        if (i) { await pick(cols[i]); await w(120); }
        await p.keyboard.type(['Da rivedere con Marta: il grafico non torna.', 'Va bene così.', 'Chiedere i dati del 2024.', 'Citare la fonte.', 'Da tagliare?', 'Titolo troppo lungo.'][i]); await w(80); await p.keyboard.press('Escape'); await w(160);
      }
      console.log('sei note', await H());
      await p.screenshot({ path: `${S}/shots/postit-segni-${scheme}.png`, clip: { x: cx - 270, y: b.y + 90, width: 330, height: 80 } });
      await p.mouse.click(cx + 150, b.y + 250); await w(350); await p.keyboard.type('Da rivedere con Marta: il grafico della pagina 3 non torna con la tabella.'); await w(200);
      await crop('postit-aperto', '.pdk-note', 60, 44);
      await pick('menta'); await w(250); console.log('fresca, menta', await H()); await crop('postit-menta', '.pdk-note', 60, 44);
      await p.keyboard.press('Escape'); await w(250);
      /* una nota già scritta: il colore è un passo che si annulla */
      await p.mouse.click(cx - 236, b.y + 128); await w(300); await pick('lilla'); await w(200); console.log('vecchia, lilla', await H()); await p.keyboard.press('Escape'); await w(200);
      await p.keyboard.press('Control+z'); await w(250); console.log('annulla', await H());
      await p.click('.pane[data-focus] .pdk [data-pdk="note"]'); await w(350); await crop('postit-astuccio', '.pdk', 30, 64); await p.keyboard.press('Escape'); await w(150);
      await p.keyboard.press('Control+e'); await w(500); await p.locator('.pane[data-focus] .pdk-n').nth(2).click(); await w(350); await crop('postit-lettura', '.pdk-note', 60, 44);
      await p.keyboard.press('Escape'); await w(200); await p.locator('.pane[data-focus] .pdk-n').last().click(); await w(350); await shot('pdfpostit');
    },
    async pdf1() { await open(); await say('aperto'); await shot('pdf1'); },
    async pdflente() { await open(); const b = await box(); await p.screenshot({ path: `${S}/shots/pdflente.png`, clip: { x: b.x + b.w / 2 - 240, y: b.y + 300, width: 480, height: 300 } }); },
    async pdfmodulo() { await open('pdf-modulo', 1800); await say('modulo'); await shot('pdfmodulo'); },
    async pdfscorri() {
      await open(); const b = await box(); await p.mouse.move(b.x + b.w / 2, b.y + b.h / 2);
      await rec(); for (let k = 0; k < 90; k++) { await p.mouse.wheel(0, 160); await w(16); } await w(200); console.log('rotella', JSON.stringify(await recEnd())); await say('dopo 90 scatti'); await shot('pdfscorri');
      await rec(); for (let k = 0; k < 40; k++) { await p.mouse.wheel(0, 1400); await w(16); } await w(300); console.log('di corsa', JSON.stringify(await recEnd())); await say('di corsa'); await shot('pdfcorsa');
      await w(700); await shot('pdfcorsa2');
      await p.click('.pane[data-focus] .pdv-pg input'); await p.keyboard.type('200'); await p.keyboard.press('Enter'); await w(900); await say('pagina 200'); await shot('pdfvai');
    },
    async pdfzoom() {
      await open(); const b = await box(); await p.mouse.move(b.x + b.w / 2 - 60, b.y + 250);
      await rec(); await p.keyboard.down('Control'); for (let k = 0; k < 14; k++) { await p.mouse.wheel(0, -100); await w(24); } await shot('pdfzoom-durante'); await p.keyboard.up('Control'); await w(900); console.log('zoom', JSON.stringify(await recEnd())); await say('ingrandito'); await shot('pdfzoom');
      await p.keyboard.down('Control'); for (let k = 0; k < 10; k++) { await p.mouse.wheel(0, -100); await w(24); } await p.keyboard.up('Control'); await w(1100); await say('molto ingrandito'); await shot('pdfzoom2');
      await p.click('.pane[data-focus] [data-pdv="zoom"]'); await w(350); await shot('pdfzoom-menu');
    },
    async pdfmod() {
      await open(); const b = await edit(); await say('modifica'); await shot('pdfmod0');
      const cx = b.x + b.w / 2;
      await p.keyboard.press('p'); await w(120);
      await drag(Array.from({ length: 30 }, (_, k) => [cx - 180 + k * 12, b.y + 150 + Math.sin(k / 3) * 22]), { steps: 2 });
      await p.keyboard.press('Shift+P'); await w(120);
      await drag([[cx - 215, b.y + 262], [cx + 150, b.y + 264]], { steps: 12 });
      await p.keyboard.press('r'); await w(120);
      await drag([[cx - 225, b.y + 380], [cx + 225, b.y + 570]], { steps: 8 });
      await p.keyboard.press('Shift+L'); await w(120);
      await drag([[cx + 240, b.y + 200], [cx + 130, b.y + 150]], { steps: 8 });
      await say('disegnato'); await shot('pdfmod1');
      await p.keyboard.press('n'); await w(120); await p.mouse.click(cx + 245, b.y + 300); await w(350); await p.keyboard.type('Da rivedere con Marta: il grafico non torna.'); await w(200); await shot('pdfmod-nota');
      await p.keyboard.press('Escape'); await w(300); await say('con la nota'); await shot('pdfmod2');
      await p.keyboard.press('e'); await w(100); await drag([[cx + 100, b.y + 120], [cx + 100, b.y + 190]], { steps: 10 }); await say('gomma'); 
      await p.keyboard.press('Control+z'); await w(200); await say('annulla'); await shot('pdfmod3');
      await p.keyboard.press('Control+e'); await w(450); await say('di nuovo lettura'); await shot('pdfmod4');
    },
    async pdfastuccio() {
      await open(); await edit();
      await p.click('.pane[data-focus] .pdk [data-pdk="pen"]'); await w(200); await p.click('.pane[data-focus] .pdk [data-pdk="pen"]'); await w(400); await shot('pdk-penna');
      await p.keyboard.press('Escape'); await w(200);
      await p.click('.pane[data-focus] .pdk [data-pdk="shape"]', { button: 'right' }).catch(() => {}); await w(400); await shot('pdk-forme');
      await p.keyboard.press('Escape'); await w(200);
      await p.keyboard.press('n'); await w(150); await p.click('.pane[data-focus] .pdk [data-pdk="note"]').catch(() => p.click('.pane[data-focus] .pdk [data-pdk="style"]')); await w(400); await crop('pdk-carte', '.pdk', 60, 70);
      await p.keyboard.press('Escape'); await w(150); await p.keyboard.press('Shift+P'); await w(200); await crop('pdk-vicino', '.pdk', 16, 16);
    },
    /* v31: il lazo nel PDF. Prende i segni, la barretta sopra: colore (annullabile), Trasforma in forma (un passo solo,
       annulla e ripeti), Riproduci, Elimina. Ogni passo controlla che nessuna annotazione resti senza posizione */
    async pdflazo() {
      const items = () => p.evaluate(() => { const v = window.__fub.focus().pdf, out = []; v.d.ann.forEach((l, pg) => l.forEach((it) => { if (it.k !== 'note') out.push(`${it.k}${it.poly ? '/poly' : ''}:${it.c}${typeof it.x === 'number' || it.pts ? '' : ':SENZA'}`); })); return `${out.join(' ')} · passi ${v.d.undo.length}`; });
      const page = () => p.evaluate(() => { scrollTo(0, 0); const S = window.__fub.focus().pdf.scroll.getBoundingClientRect(); let best = null, bv = 0; for (const e of document.querySelectorAll('.pane[data-focus] .pdv-page')) { const b = e.getBoundingClientRect(), v = Math.min(b.bottom, S.bottom) - Math.max(b.top, S.top); if (v > bv) { bv = v; best = { x: Math.max(b.x, S.x) + 20, y: Math.max(b.y, S.y) }; } } return best; });   /* la parte visibile della pagina: dalle scene prima può arrivare ingrandita */
      await open(); await edit(); await p.locator('.pane[data-focus] .pdk [data-pdk="pen"]').click(); await w(200);
      let r = await page(); const X = () => r.x + 120, Y = () => r.y + 110;
      await drag([[X(), Y()], [X() + 160, Y()], [X() + 160, Y() + 90], [X(), Y() + 90], [X(), Y() + 2]], { steps: 12, ms: 300 });
      await drag(Array.from({ length: 20 }, (_, i) => [X() + 230 + i * 9, Y() + 40 + Math.sin(i / 1.4) * 24]), { steps: 2, ms: 300 });
      console.log('due segni →', await items());
      await p.locator('.pane[data-focus] .pdk [data-pdk="lasso"]').click(); await w(200); r = await page();
      await drag([[X() - 30, Y() - 30], [X() + 440, Y() - 30], [X() + 440, Y() + 130], [X() - 30, Y() + 130], [X() - 30, Y() - 28]], { steps: 8, ms: 500 });
      console.log('presi →', JSON.stringify(await p.evaluate(() => { const v = window.__fub.focus().pdf; return { presi: v.sel && v.sel.ids.length, barretta: [...document.querySelectorAll('.pane[data-focus] [data-ink]')].map((b) => b.dataset.ink) }; })));
      await shot(`pdf-lazo-${scheme}`);
      await p.locator('.pane[data-focus] [data-ink="color"]').click(); await w(350); await shot(`pdf-lazo-colore-${scheme}`);
      await p.locator('.context-menu button').nth(2).click(); await w(350); console.log('colore →', await items());
      await p.keyboard.press('Control+z'); await w(400); console.log('colore annullato →', await items());
      await p.locator('.pane[data-focus] [data-ink="play"]').click(); await w(250);
      console.log('Riproduci →', await p.evaluate(() => !!window.__fub.focus().pdf.play)); await p.keyboard.press('Escape'); await w(300);
      console.log('Esc → riproduce, presi, fuoco:', JSON.stringify(await p.evaluate(() => { const v = window.__fub.focus().pdf, a = document.activeElement; return [!!v.play, v.sel && v.sel.ids.length, `${a.tagName}.${a.className}${a.dataset.ink ? ':' + a.dataset.ink : ''}`]; })));
      await p.locator('.pane[data-focus] [data-ink="shape"]').click(); await w(500); console.log('in forma →', await items()); await shot(`pdf-lazo-forma-${scheme}`);
      console.log('barretta dopo →', JSON.stringify(await p.evaluate(() => { const v = window.__fub.focus().pdf, a = document.activeElement; return { presi: v.sel && v.sel.ids.length, barretta: [...document.querySelectorAll('.pane[data-focus] [data-ink]')].map((b) => b.dataset.ink + (b.disabled ? '(spento)' : '')), fuoco: `${a.tagName}.${a.className}${a.dataset.ink ? ':' + a.dataset.ink : ''}` }; })));
      await p.keyboard.press('Control+z'); await w(400); console.log('annulla →', await items());
      await p.keyboard.press('Control+Shift+z'); await w(400); console.log('ripeti →', await items());
      r = await page(); await drag([[X() - 30, Y() - 30], [X() + 440, Y() - 30], [X() + 440, Y() + 130], [X() - 30, Y() + 130], [X() - 30, Y() - 28]], { steps: 8, ms: 500 });
      await p.locator('.pane[data-focus] [data-ink="del"]').click(); await w(400); console.log('eliminati →', await items());
      for (let k = 0; k < 4; k++) { await p.keyboard.press('Control+z'); await w(250); } console.log('tutto annullato →', await items());
    },
    async pdflato() {   /* l'astuccio sui lati: dalla maniglia (clic e trascinamento), con ciò che apre posato di fianco */
      const F = '.pane[data-focus] ', hit = (sel) => p.evaluate((sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })), F + sel);
      const side = () => p.evaluate(() => { const v = window.__fub.focus().pdf, d = v.dock.getBoundingClientRect(), s = v.stage.getBoundingClientRect(); return { side: window.__fub.PDF_HAND.side, x: Math.round(d.x - s.x), y: Math.round(d.y - s.y), w: Math.round(d.width), h: Math.round(d.height), sw: Math.round(s.width), sh: Math.round(s.height), vis: [...v.dock.querySelectorAll('[data-pdk]')].filter((b) => b.offsetWidth).length }; });
      if (process.env.APPH) await p.evaluate((h) => { const a = document.querySelector('#app'); a.style.minHeight = '0'; a.style.height = h + 'px'; }, process.env.APPH);   /* APPH=…: una cornice più bassa di quanto la finestra di prova conceda */
      await open(); await edit(); console.log('basso', JSON.stringify(await side()));
      await hit('.pdk-grip'); await w(350); await crop('pdk-lato-pop', '.pdk', 30, 70);
      await hit('.pdk-pop [data-side="sinistra"]'); await w(600); console.log('sinistra', JSON.stringify(await side()));
      await hit('.pdk [data-pdk="pen"]'); await w(150); await hit('.pdk [data-pdk="pen"]'); await w(400); await crop('pdk-sx-penna', '.pdk', 260, 20);
      await p.keyboard.press('Escape'); await w(150);
      await p.evaluate((sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })), F + '.pdk [data-pdk="shape"]'); await w(350); await crop('pdk-sx-forme', '.pdk', 260, 20);
      await p.keyboard.press('Escape'); await w(150); await p.hover(F + '.pdk [data-pdk="hi"]'); await w(900); await crop('pdk-sx-nome', '.pdk', 220, 20);
      /* la maniglia, trascinata a destra */
      const g = await p.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, F + '.pdk-grip'), b = await box();
      await p.mouse.move(g[0], g[1]); await p.mouse.down(); await p.mouse.move(b.x + b.w * 0.5, b.y + b.h * 0.6, { steps: 6 }); await w(80); console.log('a metà', JSON.stringify(await side()));
      await p.mouse.move(b.x + b.w - 60, b.y + 200, { steps: 6 }); await w(80); await p.mouse.up(); await w(700); console.log('destra', JSON.stringify(await side()));
      await p.keyboard.press('n'); await w(150); await hit('.pdk [data-pdk="note"]'); await w(400);
      console.log('errori', JSON.stringify(await p.evaluate(() => ({ pop: !!document.querySelector('.pdk-pop'), drag: document.querySelectorAll('.pdk[data-drag]').length })))); await shot('pdk-destra');
    },
    async pdfcarta() {   /* la carta: come il sistema; spento, chiara / scura / a orario (l'ora la finge il banco) */
      const F = '.pane[data-focus] ', hit = (sel) => p.evaluate((sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })), F + sel);
      const st = () => p.evaluate(() => { const v = window.__fub.focus().pdf, H = window.__fub.PDF_HAND; return { paper: H.paper, own: H.paperOwn, resa: v.el.dataset.paper, righe: !v.el.querySelector('.pdv-zpap').hidden }; });
      await open(); await hit('[data-pdv="zoom"]'); await w(400); console.log('aperto', JSON.stringify(await st())); await crop('carta-0', '.pdv-zp', 14, 14);
      await p.evaluate(() => { window.__fub.pdfHour = 22; }); await hit('.pdv-zp [data-zsys]'); await w(900); console.log('spento, ore 22', JSON.stringify(await st())); await crop('carta-1', '.pdv-zp', 14, 14);
      await p.evaluate(() => { window.__fub.pdfHour = 11; }); await hit('.pdv-zp [data-zpaper="orario"]'); await w(700); console.log('a orario, ore 11', JSON.stringify(await st()));
      await hit('.pdv-zp [data-zpaper="scura"]'); await w(900); console.log('scura', JSON.stringify(await st()));
      await hit('.pdv-zp [data-zpaper="chiara"]'); await w(700); console.log('chiara', JSON.stringify(await st()));
      await p.evaluate(() => { window.__fub.pdfHour = 22; }); await hit('.pdv-zp [data-zpaper="orario"]'); await w(1200); console.log('a orario, ore 22', JSON.stringify(await st())); await shot('pdfcarta');
    },
    async pdfcerca() {
      await open(); const b = await box(); await p.mouse.click(b.x + b.w / 2, b.y + 40); await p.keyboard.press('Control+f'); await p.keyboard.type('tessere'); await w(2600); await say('cercato'); await shot('pdfcerca');
      await p.keyboard.press('Enter'); await w(500); await p.keyboard.press('Enter'); await w(700); await say('secondo risultato'); await shot('pdfcerca2');
    },
    async pdfmini() {
      await open(); await p.click('.pane[data-focus] [data-pdv="thumbs"]'); await w(1200); await say('miniature'); await shot('pdfmini');
      const b = await box(); await p.mouse.move(b.x + b.w / 2, b.y + 300); for (let k = 0; k < 30; k++) { await p.mouse.wheel(0, 900); await w(16); } await w(900); await shot('pdfmini2');
    },
    async pdfdue() {
      await open(); await p.evaluate(() => window.__fub.openBeside('pdf-lungo')); await w(1600); await say('accanto');
      const b = await edit(); const cx = b.x + b.w / 2; await p.keyboard.press('p'); await drag(Array.from({ length: 20 }, (_, k) => [cx - 120 + k * 12, b.y + 190 + Math.cos(k / 2.5) * 18]), { steps: 2 }); await w(300);
      console.log(JSON.stringify(await p.evaluate(() => window.__fub.PANES.map((q) => ({ kind: q.kind, mode: q.pdf && q.pdf.mode, paths: q.pdf ? q.pdf.el.querySelectorAll('.pdv-ann path, .pdv-hi path').length : -1 })))));
      await shot('pdfdue');
    },
    async pdfsommario() {
      await open(); await w(600); const n = await p.evaluate(() => document.querySelectorAll('#stack [data-go-h]').length); console.log('voci', n);
      console.log(JSON.stringify(await p.evaluate(() => { const v = window.__fub.focus().pdf; return { ol: v.ol, first: v.d.outline.slice(0, 4), cur: document.querySelectorAll('#stack [aria-current]').length }; })));
      if (n > 5) { await p.click('#stack [data-go-h] >> nth=5'); await w(900); } await say('dal sommario'); await shot('pdfsommario');
    },
    async pdftesto() {   /* in Visualizzazione il testo si seleziona; la nota si legge */
      await open(); const b = await box(); const cx = b.x + b.w / 2; await w(600);
      await p.mouse.move(cx - 200, b.y + 215); await p.mouse.down(); await p.mouse.move(cx + 120, b.y + 250, { steps: 10 }); await p.mouse.up(); await w(300);
      console.log('scelta:', JSON.stringify(await p.evaluate(() => String(getSelection()).length + ' … ' + String(getSelection()).slice(-90)))); await shot('pdftesto');
    },
    async pdfol() {   /* il riquadro Struttura segue la pagina: voce corrente accesa e in vista */
      await open(); const ol = () => p.evaluate(() => { const v = window.__fub.focus().pdf, r = document.querySelector('[data-go-h][aria-current="true"]'), b = r && r.closest('.insp-stack'), q = r && r.getBoundingClientRect(), k = b && b.getBoundingClientRect(); return JSON.stringify({ cur: v.cur, ol: v.ol, row: r ? r.textContent.slice(0, 24) : null, top: b ? Math.round(b.scrollTop) : null, vista: r ? q.top >= k.top && q.bottom <= k.bottom : null, righe: document.querySelectorAll('[data-go-h]').length }); });
      console.log('inizio', await ol());
      await p.click('.pane[data-focus] .pdv-pg input'); await p.keyboard.type('200'); await p.keyboard.press('Enter'); await w(1200); console.log('pagina 200', await ol());
      await p.mouse.move(700, 400); for (let k = 0; k < 12; k++) { await p.mouse.wheel(0, 900); await w(60); } await w(900); console.log('più giù', await ol()); await shot('pdfol');
    },
    async pdfocchio() {   /* l'occhio di civetta nel selettore di modalità: chiuso, col menu, e nelle note in Lettura */
      const near = async (n, dx = 330, h = 250) => { const r = await p.evaluate(() => { const b = document.querySelector('.pane[data-focus] .mode-btn').getBoundingClientRect(); return { x: b.right, y: b.top }; }); await p.screenshot({ path: `${S}/shots/${n}-${scheme}.png`, clip: { x: Math.max(0, r.x - dx), y: Math.max(0, r.y - 14), width: dx + 24, height: h } }); };
      await open(); await say('pdf'); await near('occhio-pdf', 330, 70);
      await p.click('.pane[data-focus] .mode-btn'); await w(400); await near('occhio-pdf-menu');
      await p.keyboard.press('Escape'); await w(200); await p.evaluate(() => window.__fub.setMode(window.__fub.focus(), 'modifica')); await w(450); await near('occhio-pdf-modifica', 330, 70);
      await p.evaluate(() => window.__fub.setMode(window.__fub.focus(), 'visualizzazione')); await w(300);
      await p.evaluate(() => window.__fub.show('allestimento')); await w(1100);
      console.log('foglio', await p.evaluate(() => { const f = window.__fub.focus(); return f.kind + ' ' + window.__fub.modeOf(f); }));
      await p.evaluate(() => window.__fub.setMode(window.__fub.focus(), 'lettura')).catch((e) => console.log(String(e).slice(0, 90))); await w(500); await near('occhio-nota', 330, 70);
      await p.click('.pane[data-focus] .mode-btn'); await w(400); await near('occhio-nota-menu', 330, 290); await p.keyboard.press('Escape'); await w(200);
      await p.evaluate(() => window.__fub.show('grafo')); await w(1200); console.log('foglio', await p.evaluate(() => { const f = window.__fub.focus(); return f.kind + ' ' + window.__fub.modeOf(f); })); await near('occhio-grafo', 330, 70);
    },
    async pdfnota() {   /* una nota messa in Modifica si apre e si legge anche in Visualizzazione */
      await open(); const b = await edit(), cx = b.x + b.w / 2, note = () => p.evaluate(() => { const v = window.__fub.focus().pdf, n = v.note; return JSON.stringify({ mode: v.mode, open: !!n, del: n ? !!n.el.querySelector('[data-pdk-note="del"]') : null, ro: n ? (n.el.querySelector('textarea') || {}).readOnly : null, text: n ? (n.el.querySelector('textarea') || n.el).value || n.el.textContent.slice(0, 60) : '' }); });
      await p.keyboard.press('n'); await p.mouse.click(cx + 120, b.y + 220); await w(250); await p.keyboard.type('Da rivedere con Marta'); console.log('scritta', await note());
      await p.keyboard.press('Escape'); await w(200); await p.keyboard.press('Control+e'); await w(450); console.log('in lettura', await note());
      await p.locator('.pdk-n').first().click(); await w(250); console.log('aperta', await note()); await say('nota'); await shot('pdfnota');
    },
    async pdfsel() {   /* scegliere, spostare, Esc, Canc, annulla. (Dopo uno scatto il banco sposta il puntatore: qui gli scatti stanno in fondo.) */
      await open(); const b = await edit(); const cx = b.x + b.w / 2, sel = () => p.evaluate(() => JSON.stringify(window.__fub.focus().pdf.sel));
      await p.keyboard.press('p'); await drag(Array.from({ length: 24 }, (_, k) => [cx - 150 + k * 12, b.y + 190 + Math.sin(k / 3) * 20]), { steps: 2 });
      await p.mouse.move(cx, b.y + 300); await p.mouse.down(); await p.mouse.up(); await w(150);   /* un punto solo */
      await p.keyboard.press('v'); await w(100);
      const X = cx - 150 + 12 * 12, Y = b.y + 190 + Math.sin(4) * 20;
      await p.mouse.click(X, Y); await w(150); console.log('clic', await sel());
      await p.keyboard.press('Escape'); await w(150); console.log('Esc', await sel(), await p.evaluate(() => window.__fub.focus().pdf.mode));
      await drag([[X, Y], [X + 60, Y + 90]], { steps: 6 }); console.log('spostato', await sel()); await say('dopo lo spostamento');
      await p.keyboard.press('Delete'); await w(200); await say('Canc');
      await p.keyboard.press('Control+z'); await w(200); await say('annulla'); await p.keyboard.press('Control+z'); await w(200); await say('annulla 2');
      await p.mouse.click(cx, b.y + 300); await w(150); console.log('il punto', await sel()); await shot('pdk-scelto');
    },
    async pdfgiro() {   /* il giro delle linguette: nota → PDF → nota → PDF, e la chiusura */
      await open('pdf-lungo'); await p.evaluate(() => window.__fub.show('allestimento')); await w(500); await say('nota'); await p.evaluate(() => window.__fub.show('pdf-lungo')); await w(700); await say('ritorno');
      await p.evaluate(() => window.__fub.show('pdf-modulo')); await w(1200); await say('altro pdf'); await shot('pdfgiro');
      await p.evaluate(() => window.__fub.show('grafo')); await w(900); console.log(JSON.stringify(await p.evaluate(() => ({ kind: window.__fub.focus().kind, pdf: !!window.__fub.focus().pdf }))));
    },
  };
};
