// v27: l'astuccio rifatto. `node t.mjs z1[,z2…] [light|dark] [larghezza]`
export default ({ p, app, shot, clip, w, S, scheme, A }) => {
  const open = async (id = 'svg-pianta', ms = 1200) => { await p.evaluate((id) => window.__fub.show(id), id); await w(ms); };
  const st = () => p.evaluate(() => { const f = window.__fub.focus(), v = f.svg; if (!v) return { kind: f.kind }; return { ws: v.el.dataset.ws, mode: v.mode, tool: window.__fub.SVG_HAND.tool, sel: v.sel.length, undo: v.d.undo.length, float: v.svzFBy || '' }; });
  const say = async (t) => console.log(t, JSON.stringify(await st()));
  const stage = () => p.evaluate(() => { const r = window.__fub.focus().svg.stage.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const pane = (n) => p.evaluate(() => { const r = document.querySelector('.pane[data-focus]').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; }).then((r) => p.screenshot({ path: `${S}/shots/${n}.png`, fullPage: true, clip: { x: r.x, y: r.y, width: r.w, height: r.h } }));
  const box = (sel, n, pad = 8) => p.evaluate((sel) => { const e = document.querySelector(`.pane[data-focus] ${sel}`) || document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; }, sel).then((r) => r && p.screenshot({ path: `${S}/shots/${n}.png`, fullPage: true, clip: { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2 } }));
  const el = (sel) => p.evaluate((sel) => { const e = document.querySelector(`.pane[data-focus] ${sel}`) || document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
  const click = async (sel, ms = 350) => { const c = await el(sel); if (!c) { console.log('manca', sel); return false; } await p.mouse.click(c[0], c[1]); await w(ms); return true; };
  const ws = async (x) => { await p.evaluate((x) => window.__fub.setPut('draw.workspace', x), x); await w(300); };
  const edit = async (mode) => { await open(); await ws(mode); const s = await stage(); await p.mouse.click(s.x + 20, s.y + 20); if ((await st()).mode !== 'modifica') await p.keyboard.press('Control+e'); await w(500); };
  const dock = () => p.evaluate(() => { const d = document.querySelector('.pane[data-focus] .pdk:not(.svz-opts)'); return d ? { cls: d.className, side: d.dataset.side, narrow: 'narrow' in d.dataset, btn: [...d.querySelectorAll('.svz-scroll > *')].map((b) => b.dataset.svzT || b.dataset.svz || b.dataset.svzTool || b.className).join(' ') } : null; });
  const pick = async (slot, id) => { const d = await el(`[data-svz-t="${slot}"]`); await p.mouse.click(d[0], d[1], { button: 'right' }); await w(350); const ok = await click(`.svz-float [data-svz-pick="${id}"]`, 250); if (!ok) console.log('tendina di', slot, await p.evaluate(() => [...document.querySelectorAll('.svz-float [data-svz-pick]')].map((b) => b.dataset.svzPick).join(' '))); };
  return {
    async z13() {   /* sfondi per lo schizzo dei colori: finestra intera, senza riquadri aperti, più dove stanno i bottoni */
      const R = (sel) => p.evaluate((sel) => { const e = document.querySelector(`.pane[data-focus] ${sel}`) || document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.x + scrollX), Math.round(r.y + scrollY), Math.round(r.width), Math.round(r.height)]; }, sel);
      const full = (n) => p.screenshot({ path: `${S}/shots/${n}.jpg`, type: 'jpeg', quality: 90, clip: { x: 76, y: 178, width: 1448, height: 822 } });
      const out = {};
      await edit('simple'); await click('[data-svz-t="shape"]'); await p.mouse.move(5, 500); await w(300);
      out.s = { pal: await R('[data-svzo="pal"]'), opts: await R('.svz-opts') }; await full(`sk-s-${scheme}`);
      await ws('full'); await w(300); await click('[data-svz-t="rectangle"]'); await p.keyboard.press('Escape'); await p.mouse.move(5, 500); await w(300);
      out.f = { pal: await R('[data-svzo="pal"]'), fs: await R('[data-svz="fs"]'), opts: await R('.svz-opts') }; await full(`sk-f-${scheme}`);
      await edit('simple'); await p.keyboard.press('v'); await w(100);
      const c = await p.evaluate(() => { const e = window.__fub.focus().svg.svg.querySelector('[id$="-teca-centrale"]'); const r = e.getBoundingClientRect(); return [r.x + 6, r.y + 6]; });
      await p.mouse.click(c[0], c[1]); await w(500); await p.evaluate(() => { const b = document.querySelector('#stack-box'); if (b) b.scrollTop = 0; }); await p.mouse.move(5, 500); await w(300);
      out.d = { fill: await p.evaluate(() => { const h = [...document.querySelectorAll('#stack-box *')].find((e) => e.children.length < 3 && /^Riempimento/.test(e.textContent.trim())); if (!h) return null; const r = h.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }), box: await R('#stack-box') };
      await say('d'); await full(`sk-d-${scheme}`);
      console.log('ANCORE', JSON.stringify(out));
    },
    async z12() {   /* il selettore dei colori com'è oggi */
      await edit('simple'); await click('[data-svz-t="shape"]'); await click('[data-svzo="pal"]', 500); await box('.svz-cpop', `z-col-s-${scheme}`, 40);
      await p.keyboard.press('Escape'); await w(200); await ws('full'); await click('[data-svzo="fs"], [data-svz="fs"]', 500); await pane(`z-col-f-${scheme}`);
    },
    async z11() {   /* i tasti segnaposto nella ricerca del Completo */
      await edit('full'); await p.keyboard.press('Control+/'); await w(400); await p.keyboard.type('blocca'); await w(300);
      console.log(await p.evaluate(() => [...document.querySelectorAll('.pane[data-focus] .svz-search kbd')].map((k) => k.closest('[class]').textContent.trim().slice(0, 60)).slice(0, 6).join(' || ')));
      await box('.svz-search', `z-tasti-${scheme}`, 10);
    },
    async z10() {   /* l'astuccio a sinistra, Completo e Semplice */
      await edit('full'); await p.evaluate(() => { window.__fub.PDF_HAND.side = 'sinistra'; }); await ws('simple'); await ws('full'); await w(400);
      console.log(JSON.stringify(await dock())); await pane(`z-lato-f-${scheme}`);
      await ws('simple'); await w(300); await pane(`z-lato-s-${scheme}`);
      await p.evaluate(() => { window.__fub.PDF_HAND.side = 'basso'; }); await ws('full'); await ws('simple');
    },

    async z8() {   /* un disegno vuoto: il suggerimento al centro */
      await edit('simple');
      await p.evaluate(() => { const v = window.__fub.focus().svg, ta = v.src.ta; ta.value = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">\n  <g id="livello-1" data-name="Livello 1"></g>\n</svg>\n'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
      await w(700); await say('vuoto'); await pane(`z-vuoto-${scheme}`);
      await ws('full'); await w(300); await pane(`z-vuoto-f-${scheme}`);
    },
    async z9() {   /* la sonda dei gesti: Alt+trascina, Ctrl D, le forme nuove, l'evidenziatore, il contagocce */
      await edit('simple'); await p.keyboard.press('v'); await w(100);
      const src = () => p.evaluate(() => window.__fub.focus().svg.d.src);
      const n0 = (await src()).match(/<(rect|polygon|path|ellipse|line|polyline|circle|text)\b/g).length;
      const at = (id) => p.evaluate((id) => { const e = window.__fub.focus().svg.svg.querySelector(`[id$="-${id}"]`); const r = e.getBoundingClientRect(); return [r.x + 6, r.y + 6]; }, id);
      const c = await at('teca-centrale'); await p.mouse.click(c[0], c[1]); await w(250);
      await p.keyboard.down('Alt'); await p.mouse.move(c[0], c[1]); await p.mouse.down(); await p.mouse.move(c[0] + 60, c[1] + 50, { steps: 8 }); await w(150);
      await pane(`z-altcopia-${scheme}`); await p.mouse.up(); await p.keyboard.up('Alt'); await w(300);
      const n1 = (await src()).match(/<(rect|polygon|path|ellipse|line|polyline|circle|text)\b/g).length; await say(`Alt: elementi ${n0} → ${n1}`);
      await p.keyboard.press('Control+d'); await w(300);
      const n2 = (await src()).match(/<(rect|polygon|path|ellipse|line|polyline|circle|text)\b/g).length; await say(`Ctrl D: → ${n2}`);
      await p.keyboard.press('Escape'); await w(100);
      const s = await stage();
      for (const [t, dx] of [['rrect', 0], ['poly', 120], ['star', 240]]) {
        await pick('shape', t);
        const x = s.x + 120 + dx, y = s.y + s.h - 260; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 80, y + 70, { steps: 6 }); await p.mouse.up(); await w(250);
        const L = (await src()).trim().split('\n'); console.log(t, L.slice(-3, -1).join(' ').slice(0, 220));
      }
      await pick('pen', 'mark'); await say('evidenziatore'); const x = s.x + 520, y = s.y + s.h - 220;
      await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i <= 10; i++) await p.mouse.move(x + i * 14, y + Math.sin(i / 2) * 18); await p.mouse.up(); await w(250);
      { const L = (await src()).trim().split('\n'); console.log('mark', L.slice(-2, -1).join(' ').slice(0, 220)); }
      console.log((await src()).split('\n').filter((l) => /<polygon|rx=|stroke-opacity/.test(l)).map((l) => l.trim().slice(0, 200)).join('\n'));
      await pane(`z-forme-${scheme}`);
    },

    async z2() {   /* Semplice: penna presa, la fila delle opzioni e la scheda dello spessore */
      await edit('simple'); await click('[data-svz-t="pen"]'); await say('penna');
      await box('.svz-opts', `z-opts-s-${scheme}`, 10);
      await click('[data-svzo="w"]', 500); await say('scheda'); await box('.svz-wpop', `z-wpop-${scheme}`, 10);
      await p.keyboard.type('7'); await w(200); await p.keyboard.press('Enter'); await w(300);
      await p.keyboard.press('Escape'); await w(150);
      console.log('valore', await p.evaluate(() => document.querySelector('.pane[data-focus] .svz-wbv') && document.querySelector('.pane[data-focus] .svz-wbv').textContent));
      const s = await stage(); await p.mouse.move(s.x + s.w / 2, s.y + s.h / 2); await p.keyboard.press(']'); await w(120); await p.keyboard.press(']'); await w(150);
      await pane(`z-ring-${scheme}`);
      console.log('dopo ] ]', await p.evaluate(() => document.querySelector('.pane[data-focus] .svz-wbv').textContent));
    },
    async z3() {   /* la ricerca: vuota, poi «dupl» */
      await edit('simple'); await p.keyboard.press('Control+/'); await w(500); await say('ricerca'); await pane(`z-cerca-vuota-${scheme}`);
      await p.keyboard.type('dupl'); await w(300); await box('.svz-search', `z-cerca-dupl-${scheme}`, 10);
      await p.keyboard.press('Escape'); await w(200); await ws('full'); await p.keyboard.press('Control+/'); await w(400); await p.keyboard.type('stella'); await w(300); await box('.svz-search', `z-cerca-stella-${scheme}`, 10);
    },
    async z4() {   /* Completo: il ≡, un gruppo aperto, poi il cassetto «+» */
      await edit('full'); await click('[data-svz="menu"]', 450); await pane(`z-menu-${scheme}`);
      await click('[data-svzg]', 400); await pane(`z-menu-sub-${scheme}`); await p.keyboard.press('Escape'); await w(200); await p.keyboard.press('Escape'); await w(200);
      await click('[data-svz="all"]', 500); await say('cassetto'); await pane(`z-cassetto-${scheme}`);
    },
    async z5() {   /* la tendina di una casella, col tasto destro */
      await edit('full'); const c = await el('[data-svz-t="rectangle"]'); await p.mouse.click(c[0], c[1], { button: 'right' }); await w(450); await say('tendina'); await pane(`z-tendina-f-${scheme}`);
      await p.keyboard.press('Escape'); await w(200); await ws('simple'); const d = await el('[data-svz-t="shape"]'); await p.mouse.click(d[0], d[1], { button: 'right' }); await w(450); await pane(`z-tendina-s-${scheme}`);
    },
    async z6() {   /* scelta: le azioni rapide nel Design */
      await edit('simple'); await p.keyboard.press('v'); await w(100);
      const c = await p.evaluate(() => { const v = window.__fub.focus().svg, e = v.svg.querySelector('[id$="-teca-centrale"]'); const r = e.getBoundingClientRect(); return [r.x + 6, r.y + 6]; });
      await p.mouse.click(c[0], c[1]); await w(500); await say('scelta');
      await p.evaluate(() => { const b = document.querySelector('#stack-box'); if (b) b.scrollTop = 0; }); await w(150);
      await box('#stack-box', `z-design-${scheme}`, 0); await pane(`z-scelta-${scheme}`);
    },
    async z7() {   /* il foglio vuoto e il foglio senza scelta nel Design */
      await edit('simple'); await p.keyboard.press('Escape'); await w(150); await box('#stack-box', `z-foglio-${scheme}`, 0);
      await p.keyboard.press('Control+a'); await w(200); await p.keyboard.press('Delete'); await w(500); await say('cancellato'); await pane(`z-vuoto-${scheme}`);
    },
    async zb() { await edit('simple'); console.log(await p.evaluate(() => { const v = window.__fub.focus().svg, b = v.svzBand; return { band: !!b, parent: b && b.parentElement.className, svv: [...v.el.attributes].map((a) => a.name + '=' + a.value).join(' '), disp: b && getComputedStyle(b).display, pane: JSON.stringify(document.querySelector('.pane[data-focus]').getBoundingClientRect()), el: JSON.stringify(v.el.getBoundingClientRect()), body: JSON.stringify(v.body.getBoundingClientRect()), app: JSON.stringify(document.querySelector('#app').getBoundingClientRect()), sh: document.documentElement.scrollHeight, ih: innerHeight, par: v.el.parentElement.className + ' ' + getComputedStyle(v.el.parentElement).overflow, r: b && JSON.stringify(b.getBoundingClientRect()) }; })); },
    async z1() { await edit('simple'); await say('semplice'); console.log(JSON.stringify(await dock())); await pane(`z-semplice-${scheme}`); await box('.pdk:not(.svz-opts)', `z-dock-s-${scheme}`, 60);
      await ws('full'); await w(300); await say('completo'); console.log(JSON.stringify(await dock())); await pane(`z-completo-${scheme}`); await box('.pdk:not(.svz-opts)', `z-dock-f-${scheme}`, 60); },
  };
};
