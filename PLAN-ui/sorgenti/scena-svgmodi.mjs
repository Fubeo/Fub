// L'editor del disegno in Semplice e Completo (v26): `node t.mjs svm1[,svm2…] [light|dark] [larghezza]`
export default ({ p, app, shot, clip, w, S, scheme, A }) => {
  const open = async (id = 'svg-pianta', ms = 1200) => { await p.evaluate((id) => window.__fub.show(id), id); await w(ms); };
  const st = () => p.evaluate(() => {
    const f = window.__fub.focus(), v = f.svg; if (!v) return { kind: f.kind };
    return { ws: v.el.dataset.ws, mode: v.mode, tool: window.__fub.SVG_HAND.tool, sel: v.sel.map((q) => q.join('.')), nod: !!v.nod, bar: !!document.querySelector('.pane[data-focus] .svx-bar:not([hidden])'), meas: (document.querySelector('.pane[data-focus] .svx-meas:not([hidden])') || {}).textContent || '', undo: v.d.undo.length, what: v.el.querySelector('.svv-what').textContent };
  });
  const say = async (t) => console.log(t, JSON.stringify(await st()));
  const at = (id) => p.evaluate((id) => { const v = window.__fub.focus().svg, e = v.svg.querySelector(`[id$="-${id}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, l: r.x, t: r.y }; }, id);
  const stage = () => p.evaluate(() => { const r = window.__fub.focus().svg.stage.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const pane = (n) => p.evaluate(() => { const r = document.querySelector('.pane[data-focus]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }).then((r) => p.screenshot({ path: `${S}/shots/${n}.png`, clip: { x: r.x, y: r.y, width: r.w, height: r.h } }));
  const bar = (n) => p.evaluate(() => { const r = document.querySelector('#stack-box').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }).then((r) => p.screenshot({ path: `${S}/shots/${n}.png`, clip: { x: r.x, y: r.y, width: r.w, height: r.h } }));
  const pt = (x, y) => p.evaluate(([x, y]) => { const m = window.__fub.focus().svg.svg.getScreenCTM(); return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; }, [x, y]);
  const el = (sel) => p.evaluate((sel) => { const e = document.querySelector(`.pane[data-focus] ${sel}`) || document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
  const ws = async (x) => { await p.evaluate((x) => window.__fub.setPut('draw.workspace', x), x); await w(300); };
  const edit = async (mode = 'full') => { await open(); await ws(mode); const s = await stage(); await p.mouse.click(s.x + 20, s.y + 20); if ((await st()).mode !== 'modifica') await p.keyboard.press('Control+e'); await w(450); };
  const src = () => p.evaluate(() => window.__fub.focus().svg.d.src);
  return {
    async svm0() { await p.evaluate(() => window.__fub.setPut('draw.workspace', 'simple')); await w(200); },   /* per rilanciare le prove vecchie in Semplice */
    async svm7() {   /* i tasti: lettere del Completo, ] e }, Ctrl Y, la gomma, il blocco dalla barretta del Semplice */
      await edit('full');
      for (const k of ['a', 'z', 'h', 'm', 'l', 'p', 'n', 't', 'v']) { await p.keyboard.press(k); await w(60); console.log('tasto', k, (await st()).tool); }
      await p.keyboard.press('Shift+E'); await w(60); console.log('tasto Maiusc E', (await st()).tool); await p.keyboard.press('v'); await w(60);
      const c = await at('teca-acquerelli'); await p.mouse.click(c.l + 6, c.t + 6); await w(200);
      await p.keyboard.press(']'); await w(200); await p.keyboard.press('}'); await w(200);
      console.log((await src()).split('\n').filter((l) => l.includes('teca-acquerelli'))[0].trim());
      await p.keyboard.press('Control+y'); await w(300); console.log('contorni', await p.evaluate(() => 'outline' in window.__fub.focus().svg.el.dataset)); await pane(`svm-contorni-${scheme}`);
      await p.keyboard.press('Control+y'); await w(200);
      await p.keyboard.press('Shift+E'); await w(80); const g = await at('teca-lettere'); await p.mouse.move(g.l + 4, g.t + 4); await p.mouse.down(); await p.mouse.move(g.l + 40, g.t + 30, { steps: 6 }); await p.mouse.up(); await w(300);
      console.log('gomma: teca-lettere c\'è ancora?', (await src()).includes('teca-lettere'), JSON.stringify(await st()));
      await p.keyboard.press('Control+z'); await w(200); console.log('annullata la gomma', (await src()).includes('teca-lettere'));
      await ws('simple'); await p.keyboard.press('v'); await w(80);
      const b = await at('teca-barche'); await p.mouse.click(b.l + 6, b.t + 30); await w(400); console.log('barretta', JSON.stringify(await st()));
      const bt = await p.evaluate(() => [...document.querySelectorAll('.pane[data-focus] .svx-bb')].map((e) => e.dataset.svxb + ':' + (e.getAttribute('aria-label') || '')).join(' | ')); console.log(bt);
      const lk = await el('.svx-bb[data-svxb="lock"]'); if (lk) { await p.mouse.click(lk[0], lk[1]); await w(300); }
      console.log((await src()).split('\n').filter((l) => l.includes('teca-barche'))[0].trim(), JSON.stringify(await st()));
      await p.mouse.click(b.l + 6, b.t + 30); await w(300); console.log('clic su bloccata', JSON.stringify(await st()));
      const dp = await el('.svx-bb[data-svxb="dup"]'); console.log('dup', dp);
    },
    async svm1() {   /* Completo: la cornice con la manopola, poi si ruota tenendo la manopola */
      await edit('full'); await say('completo');
      const c = await at('teca-centrale'); await p.mouse.click(c.l + 6, c.t + 6); await w(300); await say('scelta');
      await pane(`svm-cornice-${scheme}`);
      const k = await el('.svx-rot'); console.log('manopola', k);
      if (k) {
        await p.mouse.move(k[0], k[1]); await p.mouse.down(); const cx = c.x, cy = c.y;
        for (let i = 1; i <= 8; i++) { const a = -Math.PI / 2 + i * (Math.PI / 32); await p.mouse.move(cx + Math.cos(a) * 140, cy + Math.sin(a) * 140, { steps: 2 }); }
        await w(120); await say('ruota'); await pane(`svm-ruota-${scheme}`);
        await p.mouse.up(); await w(300); await say('ruotata');
        console.log((await src()).split('\n').filter((l) => l.includes('teca-centrale'))[0].trim());
      }
      await bar(`svm-destra-${scheme}`);
    },
    async svm2() {   /* Completo: doppio clic sul percorso, i punti; uno scelto mostra le maniglie; il riquadro Punto */
      await edit('full');
      const q = await pt(250, 230); await p.mouse.dblclick(q[0], q[1]); await w(400); await say('punti aperti');
      const n = await pt(660, 230); await p.mouse.click(n[0], n[1]); await w(300); await say('punto scelto');
      await pane(`svm-punti-${scheme}`); await p.evaluate(() => { const e = document.querySelector('#stack .svx-kinds') || document.querySelector('#stack [data-svx-do]'), sc = document.querySelector('#stack-box'); if (e && sc) sc.scrollTop += e.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom + 90; }); await w(200); await bar(`svm-punto-${scheme}`);
      const h = await p.evaluate(() => { const e = [...document.querySelectorAll('.pane[data-focus] .svx-hd')].pop(); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
      if (h) { await p.mouse.move(h[0], h[1]); await p.mouse.down(); await p.mouse.move(h[0] + 40, h[1] - 50, { steps: 8 }); await w(100); await pane(`svm-maniglia-${scheme}`); await p.mouse.up(); await w(200); await say('maniglia tirata'); }
    },
    async svm3() {   /* Completo: la Penna a curve, tre punti (due tirati) e l'elastico verso il puntatore */
      await edit('full'); await p.keyboard.press('p'); await w(120); await say('penna');
      const P = [[300, 300, 0, 0], [480, 260, 70, 0], [620, 330, 60, 40]];
      for (const [x, y, dx, dy] of P) { const a = await pt(x, y); await p.mouse.move(a[0], a[1]); await p.mouse.down(); if (dx || dy) { const b = await pt(x + dx, y + dy); await p.mouse.move(b[0], b[1], { steps: 6 }); } await p.mouse.up(); await w(120); }
      const e = await pt(560, 470); await p.mouse.move(e[0], e[1], { steps: 6 }); await w(200); await say('elastico');
      await pane(`svm-penna-${scheme}`);
      await p.keyboard.press('Enter'); await w(300); await say('finito');
    },
    async svm4() {   /* Semplice: l'astuccio ridotto, la barretta sopra la scelta */
      await edit('simple'); await say('semplice');
      const c = await at('teca-modelli'); await p.mouse.click(c.l + 6, c.t + 6); await w(450); await say('scelta');
      await pane(`svm-semplice-${scheme}`);
      await bar(`svm-semplice-destra-${scheme}`);
    },
    async svm5() {   /* il «+» dell'astuccio aperto, in Completo e in Semplice */
      await edit('full'); const b = await el('[data-svx="more"]'); console.log('più', b);
      await p.mouse.click(b[0], b[1]); await w(400); await say('aperto'); await pane(`svm-piu-${scheme}`);
      await p.keyboard.press('Escape'); await w(200); await ws('simple'); await w(200);
      const b2 = await el('[data-svx="more"]'); await p.mouse.click(b2[0], b2[1]); await w(400); await pane(`svm-piu-semplice-${scheme}`);
      await p.keyboard.press('Escape'); await w(200);
    },
    async svm6() {   /* griglia accesa, un rettangolo disegnato con guide e misura, poi uno spostato vicino a una vetrina */
      await edit('full');
      await p.evaluate(() => { const v = window.__fub.focus().svg; }); const b = await el('[data-svx="more"]'); await p.mouse.click(b[0], b[1]); await w(300);
      const g = await el('[data-svxp-t="grid"]'); console.log('griglia', g); if (g) { await p.mouse.click(g[0], g[1]); await w(200); }
      await p.keyboard.press('Escape'); await w(200);
      await p.keyboard.press('m'); await w(100);
      const a = await pt(830, 560), z = await pt(952, 650); await p.mouse.move(a[0], a[1]); await p.mouse.down(); await p.mouse.move(z[0], z[1], { steps: 10 }); await w(150); await say('rettangolo in corso'); await pane(`svm-misura-${scheme}`);
      await p.mouse.up(); await w(300);
      await p.keyboard.press('v'); await w(100);
      const c = await at('teca-modelli'); const from = [c.l + 8, c.t + 8], s0 = await pt(560, 610);
      await p.mouse.move(from[0], from[1]); await p.mouse.down(); await p.mouse.move(s0[0], s0[1], { steps: 12 }); await w(150); await say('spostamento'); await pane(`svm-guide-${scheme}`);
      await p.mouse.up(); await w(300); await say('lasciata');
    },
  };
};
