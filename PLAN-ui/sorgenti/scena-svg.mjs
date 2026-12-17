// Le scene del disegno: `node t.mjs svg1[,svg2…] [light|dark] [larghezza]`
export default ({ p, app, shot, clip, w, S, scheme, A }) => {
  const open = async (id = 'svg-pianta', ms = 1200) => { await p.evaluate((id) => window.__fub.show(id), id); await w(ms); };
  const st = () => p.evaluate(() => {
    const f = window.__fub.focus(), v = f.svg; if (!v) return { kind: f.kind };
    return { kind: f.kind, mode: v.mode, tool: window.__fub.SVG_HAND.tool, sel: v.sel.map((q) => q.join('.')), scope: v.scope && v.scope.join('.'), layer: v.layer && v.layer.join('.'), z: Math.round(v.z / v.u * 100), zm: v.zm, split: v.split, dock: !v.dock.hidden, err: v.d.err && v.d.err.line, undo: v.d.undo.length, what: v.el.querySelector('.svv-what').textContent, words: document.querySelector('.status-words').textContent };
  });
  const say = async (t) => console.log(t, JSON.stringify(await st()));
  /* il centro sullo schermo di un elemento del disegno, per id */
  const at = (id) => p.evaluate((id) => { const v = window.__fub.focus().svg, e = v.svg.querySelector(`[id$="-${id}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, l: r.x, t: r.y }; }, id);
  const stage = () => p.evaluate(() => { const r = window.__fub.focus().svg.stage.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const drag = async (pts, o = {}) => { await p.mouse.move(pts[0][0], pts[0][1]); await p.mouse.down(); for (const [x, y] of pts.slice(1)) await p.mouse.move(x, y, { steps: o.steps || 6 }); await p.mouse.up(); await w(o.ms || 160); };
  const pane = (n) => p.evaluate(() => { const r = document.querySelector('.pane[data-focus]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }).then((r) => p.screenshot({ path: `${S}/shots/${n}.png`, clip: { x: r.x, y: r.y, width: r.w, height: r.h } }));
  /* un punto del disegno (coordinate del file) sullo schermo */
  const pt = (x, y) => p.evaluate(([x, y]) => { const m = window.__fub.focus().svg.svg.getScreenCTM(); return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; }, [x, y]);
  const hand = (h) => p.evaluate((h) => { const e = document.querySelector(`.pane[data-focus] .svv-h[data-h="${h}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, h);
  const src = () => p.evaluate(() => window.__fub.focus().svg.d.src);
  /* le righe del sorgente cambiate dall'ultima volta che si è chiesto */
  let was = null;
  const tail = async () => { const s = (await src()).split('\n'), o = new Set(was || []), r = was ? s.filter((l) => !o.has(l)).map((l) => '+ ' + l.trim().slice(0, 160)) : []; if (was) { const n = new Set(s); r.push(...was.filter((l) => !n.has(l)).map((l) => '- ' + l.trim().slice(0, 160))); } was = s; return r.join('\n'); };
  const edit = async () => { await open(); const s = await stage(); await p.mouse.click(s.x + 20, s.y + 20); if ((await st()).mode !== 'modifica') await p.keyboard.press('Control+e'); await w(450); };
  /* la barra destra: il centro di un suo elemento, e un ritaglio */
  const side = (sel) => p.evaluate((sel) => { const e = document.querySelector(`#stack ${sel}`) || document.querySelector(sel); if (!e) return null; const sc = e.closest('#stack-box'); if (sc) { const r = e.getBoundingClientRect(), q = sc.getBoundingClientRect(); if (r.bottom > q.bottom) sc.scrollTop += r.bottom - q.bottom + 24; else if (r.top < q.top) sc.scrollTop -= q.top - r.top + 24; } const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
  const tap = async (sel, o = {}) => { const c = await side(sel); if (!c) { console.log('MANCA', sel); return false; } if (o.dbl) await p.mouse.dblclick(c[0], c[1]); else await p.mouse.click(c[0], c[1]); await w(o.ms || 260); return true; };
  const bar = (n) => p.evaluate(() => { const r = document.querySelector('#stack-box').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }).then((r) => p.screenshot({ path: `${S}/shots/${n}.png`, clip: { x: r.x, y: r.y, width: r.w, height: r.h } }));
  /* il cursore del sorgente subito dopo un pezzo di testo (con i tasti, perché il sorgente lo segua come una persona) */
  const caretAfter = async (txt) => { await p.evaluate((txt) => { const ta = document.querySelector('.pane[data-focus] .svs-ta'); ta.focus(); const i = ta.value.indexOf(txt) + txt.length + 1; ta.setSelectionRange(i, i); }, txt); await p.keyboard.press('ArrowLeft'); await w(250); };
  return {
    async svg6() {   /* un disegno nuovo dal menu della cartella, due forme e un testo, poi dentro la lettera */
      const row = p.locator('.tree-row.is-dir', { hasText: 'Documenti' }).first(); await row.click({ button: 'right' }); await w(300);
      await p.locator('.context-menu [role^="menuitem"]', { hasText: 'Nuovo disegno qui' }).first().click(); await w(1300); await say('nuovo'); await tail();
      const a = await pt(120, 110), b = await pt(360, 280); await drag([a, b]); await say('rettangolo'); console.log(await tail());
      await p.keyboard.press('o'); await w(100); const c = await pt(450, 160), d = await pt(680, 300); await drag([c, d]); await say('ellisse'); console.log(await tail());
      await p.keyboard.press('t'); await w(100); const e = await pt(400, 420); await p.mouse.click(e[0], e[1]); await w(200); await p.keyboard.type('Il banco nuovo'); await p.keyboard.press('Escape'); await w(300); await say('testo'); console.log(await tail());
      await shot(`svg-nuovo-${scheme}`);
      console.log((await src()).split('\n').slice(4, 12).join('\n'));
      await open('docx-lettera'); await p.evaluate(() => window.__fub.setModeOf('modifica')); await w(500);
      const para = p.locator('.pane[data-focus] p', { hasText: 'Restiamo a disposizione' }).first(); await para.click(); await p.keyboard.press('End'); await w(200);
      await p.click('.pane[data-focus] .of-tab[data-sec="insert"]'); await w(300); await p.click('.pane[data-focus] [data-c="draw"]'); await w(300);
      console.log('menu:', (await p.locator('.context-menu').last().innerText()).replace(/\n+/g, ' | '));
      await p.locator('.context-menu [role^="menuitem"]', { hasText: 'Disegno senza titolo.svg' }).first().click(); await w(600);
      const f = await p.evaluate(() => { const f = document.querySelector('.pane[data-focus] figure.dx-obj'); if (!f) return null; f.scrollIntoView({ block: 'center' }); return f.dataset.svg + ' ' + f.querySelector('figcaption').textContent; }); console.log('figura', f); await w(300);
      await shot(`svg-nel-docx-${scheme}`);
    },
    async svg5() {   /* l'accessibilità aggiunta come riquadro, e lo stesso disegno in due pannelli */
      await edit(); await tail();
      await p.click('[data-act="box-add"]'); await w(300);
      const it = p.locator('.context-menu [role^="menuitem"]', { hasText: 'Accessibilità' }); console.log('voce', await it.count()); await it.first().click(); await w(400); await p.keyboard.press('Escape'); await w(200);
      await tap('#svga-t'); await p.keyboard.press('Control+a'); await p.keyboard.type('Pianta della sala grande'); await p.keyboard.press('Enter'); await w(300); await say('titolo'); console.log(await tail());
      await tap('#svga-d'); await p.keyboard.press('Control+a'); await p.keyboard.type('Cinque vetrine, il percorso di visita tratteggiato e l\'ingresso in basso.'); await p.keyboard.press('Control+Enter'); await w(300); await say('descrizione'); console.log(await tail());
      await bar(`svg-a11y-${scheme}`);
      await p.evaluate(() => { const f = window.__fub; f.splitPane(f.focus(), 'svg-pianta', 'right'); }); await w(1400); await say('due pannelli');
      const c = await at('teca-modelli'); await p.mouse.click(c.l + 5, c.t + 5); await w(200); const c2 = await pt(240, 690); await drag([[c.l + 5, c.t + 5], c2]); await w(400); await say('spostata nel secondo');
      await shot(`svg-due-${scheme}`);
    },
    async svg4() {   /* il sorgente accanto: il cursore sceglie, un errore si segnala e poi si ripara */
      await edit(); await p.keyboard.press('Control+u'); await w(600);
      await caretAfter('<rect id="teca-centrale"'); await say('cursore nella teca');
      await p.keyboard.type(' fill="#c3'); await w(900); await say('errore'); await pane(`svg-err-${scheme}`);
      await bar(`svg-err-side-${scheme}`);
      await p.keyboard.type('3"'); await w(900); await say('riparato'); console.log(await tail());
      await p.keyboard.press('Control+z'); await w(400); await say('Ctrl Z nel sorgente'); console.log(await tail());
    },
    async svg3() {   /* la barra destra: colori e campi di Design, i livelli, la cronologia */
      await edit(); await tail();
      const c = await at('teca-centrale'); await p.mouse.click(c.l + 6, c.t + 6); await w(300); await say('teca');
      await bar(`svg-side1-${scheme}`);
      await tap('[data-k="svg-design-sw-fill-2"] [data-svd-c="fill"]:nth-child(2)'); await say('riempimento'); console.log(await tail());
      await tap('.svd-step[data-svd="w"] .st-b[data-svd-b="1"]'); await say('L +1'); console.log(await tail());
      const xi = await side('.svd-step[data-svd="x"] .st-v'); await p.mouse.click(xi[0], xi[1], { clickCount: 3 }); await p.keyboard.type('700'); await p.keyboard.press('Tab'); await w(300); await say('X = 700'); console.log(await tail());
      await tap('.svd-step[data-svd="op"] .st-b[data-svd-b="-1"]'); await say('opacità -10'); console.log(await tail());
      await bar(`svg-side2-${scheme}`);
      /* i livelli */
      const L = (name) => p.evaluate((name) => { const r = [...document.querySelectorAll('#stack [data-svl][data-layer]')].find((e) => e.querySelector('.row-name').textContent.trim() === name); return r && r.dataset.svl; }, name);
      const per = await L('Percorso'); await tap(`[data-svl="${per}"] .row-name`, { dbl: true }); await p.keyboard.press('Control+a'); await p.keyboard.type('Itinerario'); await w(100); await bar(`svg-ren-${scheme}`); await p.keyboard.press('Enter'); await w(300); await say('rinominato'); console.log(await tail());
      const vet = await L('Vetrine'); await p.hover(`#stack [data-svl="${vet}"]`); await w(100); await tap(`[data-svl="${vet}"] [data-svl-eye]`); await say('vetrine nascoste'); console.log(await tail());
      const mur = await L('Muri'); await p.hover(`#stack [data-svl="${mur}"]`); await w(100); await tap(`[data-svl="${mur}"] [data-svl-lock]`); await say('muri chiusi'); console.log(await tail());
      await tap('[data-svl-new]'); await w(200); await say('nuovo livello'); console.log(await tail()); await bar(`svg-side3-${scheme}`);
      await p.keyboard.press('Escape'); await w(200);
      await pane(`svg-side3p-${scheme}`);
      /* la cronologia: si torna al terzo passo */
      const h = await p.evaluate(() => [...document.querySelectorAll('#stack [data-svh]')].map((e) => e.dataset.svh + ' ' + e.textContent.trim().slice(0, 60))); console.log(h.join('\n'));
      await tap('[data-svh]:nth-of-type(4)'); await say('salto nella cronologia'); console.log(await tail()); await bar(`svg-side4-${scheme}`);
    },
    async svg2() {   /* si disegna: un rettangolo, lo si sposta, lo si stira, un testo, un tratto a matita, annulla e rifai */
      await edit(); await tail();
      await p.keyboard.press('r'); await w(80);
      let a = await pt(820, 560), b = await pt(960, 660); await drag([a, b]); await say('rettangolo'); console.log(await tail());
      await p.keyboard.press('v'); await w(80);
      const c = await pt(890, 610), c2 = await pt(950, 600); await drag([c, c2]); await say('spostato'); console.log(await tail());
      const h = await hand('se'); console.log('maniglia', h); if (h) { await drag([h, [h[0] + 30, h[1] + 24]]); await say('stirato'); console.log(await tail()); }
      await pane(`svg-draw1-${scheme}`);
      await p.keyboard.press('t'); await w(80); a = await pt(300, 700); await p.mouse.click(a[0], a[1]); await w(250); await p.keyboard.type('Uscita di sicurezza'); await w(150); await pane(`svg-type-${scheme}`); await p.keyboard.press('Enter'); await w(300); await say('testo'); console.log(await tail());
      await p.keyboard.press('p'); await w(80); const P = []; for (let i = 0; i <= 24; i++) P.push(await pt(420 + i * 9, 470 + Math.sin(i / 3) * 26)); await drag(P, { steps: 2 }); await say('matita'); console.log(await tail());
      await shot(`svg-draw2-${scheme}`);
      await p.keyboard.press('Control+z'); await w(250); await say('annullato'); await p.keyboard.press('Control+Shift+z'); await w(250); await say('rifatto');
      await p.keyboard.press('v'); await w(80); await p.keyboard.press('Escape'); await w(120);
      a = await pt(780, 500); b = await pt(1080, 700); await drag([a, b]); await say('riquadro'); await p.keyboard.press('Delete'); await w(300); await say('tolti');
    },
    async svg1() {   /* il giro largo: si guarda, si passa a Modifica, si sceglie, il sorgente accanto, il modo Sorgente */
      await open(); await say('aperto'); await shot(`svg-vis-${scheme}`);
      const s = await stage(); await p.mouse.click(s.x + 30, s.y + 30); await p.keyboard.press('Control+e'); await w(500); await say('modifica'); await shot(`svg-mod-${scheme}`);
      const c = await at('teca-centrale'); await p.mouse.move(c.x, c.y); await w(200); await pane(`svg-hov-${scheme}`);
      await p.mouse.click(c.x, c.y); await w(300); await say('scelta'); await shot(`svg-sel-${scheme}`);
      await p.keyboard.press('Control+u'); await w(600); await say('accanto'); await shot(`svg-split-${scheme}`);
      await p.evaluate(() => window.__fub.setModeOf('sorgente')); await w(600); await say('sorgente'); await shot(`svg-src-${scheme}`);
      await p.evaluate(() => window.__fub.setModeOf('visualizzazione')); await w(600); await say('di nuovo a guardare');
    },
  };
};
