// v28: il selettore del colore e il menu radiale. `node t.mjs y1[,y2…] [light|dark]`
export default ({ p, w, S, scheme }) => {
  const open = async (id = 'svg-pianta', ms = 1200) => { await p.evaluate((id) => window.__fub.show(id), id); await w(ms); };
  const st = () => p.evaluate(() => { const f = window.__fub.focus(), v = f.svg; if (!v) return { kind: f.kind }; const s = window.__fub.SVG_HAND.style; return { ws: v.el.dataset.ws, mode: v.mode, tool: window.__fub.SVG_HAND.tool, c: s.c, f: s.f, fill: s.fill, sn: s.sn, fa: s.fa, sa: s.sa, w: s.s, svr: !!document.querySelector('.svr'), quiet: !!document.querySelector('.svr-quiet'), menu: !!document.querySelector('.context-menu:not(.svz-float)'), svc: !!document.querySelector('.svc') }; });
  const say = async (t) => console.log(t, JSON.stringify(await st()));
  const stage = () => p.evaluate(() => { const r = window.__fub.focus().svg.stage.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const pane = (n) => p.evaluate(() => { const r = document.querySelector('.pane[data-focus]').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; }).then((r) => p.screenshot({ path: `${S}/shots/${n}.png`, fullPage: true, clip: { x: r.x, y: r.y, width: r.w, height: r.h } }));
  const box = (sel, n, pad = 8) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; }, sel).then((r) => r ? p.screenshot({ path: `${S}/shots/${n}.png`, fullPage: true, clip: { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2 } }) : console.log('manca', sel));
  const el = (sel) => p.evaluate((sel) => { const e = document.querySelector(`.pane[data-focus] ${sel}`) || document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
  const click = async (sel, ms = 350) => { const c = await el(sel); if (!c) { console.log('manca', sel); return false; } await p.mouse.click(c[0], c[1]); await w(ms); return true; };
  const ws = async (x) => { await p.evaluate((x) => window.__fub.setPut('draw.workspace', x), x); await w(300); };
  const edit = async (mode) => { await open(); await ws(mode); const s = await stage(); await p.mouse.click(s.x + 20, s.y + 20); if ((await st()).mode !== 'modifica') await p.keyboard.press('Control+e'); await w(500); };
  const svrBox = (n) => p.evaluate(() => { const r = document.querySelector('.svr-ring').getBoundingClientRect(); return { x: r.x - 205 + scrollX, y: r.y - 235 + scrollY }; }).then((r) => p.screenshot({ path: `${S}/shots/${n}.png`, fullPage: true, clip: { x: r.x, y: r.y, width: 410, height: 430 } }));
  const last = () => p.evaluate(() => window.__fub.focus().svg.d.src.split('\n').filter((l) => /<rect[^>]*e07a12/i.test(l)).map((l) => l.trim().slice(0, 200)).join(' | '));
  return {
    async y1() {   /* Semplice: rettangolo, il selettore dalla fila delle opzioni */
      await edit('simple'); await click('[data-svz-t="shape"]'); await click('[data-svzo="pal"]', 500); await say('selettore S');
      await box('.svc', `y1-svc-s-${scheme}`, 10); await pane(`y1-pane-s-${scheme}`);
      await click('.svc [data-svc-c="#1f6fd0"]', 300); await say('blu');
      await click('.svc [data-svc="free"]', 400); await box('.svc', `y1-svc-s-libero-${scheme}`, 10);
    },
    async y2() {   /* Completo: il bottone riempimento/contorno, le schede, il colore a piacere */
      await edit('full'); await click('[data-svz-t="rectangle"]'); await p.keyboard.press('Escape'); await w(100);
      await click('[data-svz="fs"]', 500); await say('selettore F');
      await box('.svc', `y2-svc-f-${scheme}`, 10);
      await click('.svc [data-svc-c="#e07a12"]', 250); await click('.svc [data-svc-tab="stroke"]', 300); await click('.svc [data-svc-c="#1c1f1e"]', 250); await say('arancio dentro, nero fuori');
      const fr = await p.evaluate(() => !!document.querySelector('.svc .svc-area')); if (!fr) await click('.svc [data-svc="free"]', 400);
      await click('.svc [data-svc-kind="linear"]', 300);
      await box('.svc', `y2-svc-f-contorno-${scheme}`, 10); await pane(`y2-pane-f-${scheme}`);
      await click('.svc [data-svc-kind="solid"]', 200);
      await p.keyboard.press('Escape'); await w(200); await say('dopo Esc');
      const s = await stage(), x = s.x + 120, y = s.y + s.h - 260; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 90, y + 70, { steps: 6 }); await p.mouse.up(); await w(300);
      console.log('rettangolo:', await last());
      await box('[data-svz="fs"]', `y2-fs-${scheme}`, 14);
    },
    async y3() {   /* Semplice: penna, tasto destro tenuto e trascinato (gesto), poi la mano si ferma */
      await edit('simple'); await click('[data-svz-t="pen"]'); const s = await stage(), cx = s.x + s.w / 2, cy = s.y + s.h / 2 + 30;
      await p.mouse.move(cx, cy); await p.mouse.down({ button: 'right' }); await p.mouse.move(cx - 40, cy - 30, { steps: 4 }); await w(80); await say('gesto');
      await pane(`y3-gesto-${scheme}`); await w(450); await say('compare'); await svrBox(`y3-radiale-s-${scheme}`);
      await p.mouse.move(cx - 95, cy - 95, { steps: 4 }); await w(1300); await svrBox(`y3-sosta-${scheme}`); await pane(`y3-pane-${scheme}`);
      await p.mouse.up({ button: 'right' }); await w(250); await say('rilascio su NO');
      /* clic destro senza trascinare: il menu di sempre */
      await p.mouse.click(cx + 60, cy + 40, { button: 'right' }); await w(400); await say('clic destro');
      await p.keyboard.press('Escape'); await w(200);
    },
    async y4() {   /* Completo: rettangolo, Maiusc F10 apre il radiale al centro; X cambia riempimento/contorno */
      await edit('full'); await click('[data-svz-t="rectangle"]'); await p.keyboard.press('Escape'); await w(100);
      const s = await stage(); await p.mouse.move(s.x + s.w / 2 + 40, s.y + s.h / 2); await w(100);
      console.log('fuoco', await p.evaluate(() => { const a = document.activeElement; const v = window.__fub.focus().svg; return [a.tagName, a.className, v.el.contains(a), v.dock.hidden, v.d.good, !!v.type, window.__fub.SVG_HAND.tool]; })); await p.keyboard.press('Shift+F10'); await w(300); await say('Maiusc F10');
      await p.keyboard.press('ArrowLeft'); await w(150); await svrBox(`y4-radiale-f-${scheme}`);
      await p.keyboard.press('x'); await w(150); await say('X'); await svrBox(`y4-radiale-f-x-${scheme}`);
      await p.keyboard.press('Enter'); await w(300); await say('invio sul colore');
      await p.keyboard.press('Shift+F10'); await w(250); await p.keyboard.press('Numpad8'); await w(200); await say('Annulla dal radiale');
      await p.keyboard.press('Escape'); await w(200); await say('Esc');
    },
    async y5() {   /* pressione lunga col dito (simulata con la penna) */
      await edit('simple'); await click('[data-svz-t="pen"]'); const s = await stage(), x = s.x + s.w / 2, y = s.y + s.h / 2;
      await p.evaluate(([x, y]) => { const t = document.elementFromPoint(x, y); t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 7, pointerType: 'pen', isPrimary: true })); }, [x, y]);
      await w(250); await pane(`y5-anello-${scheme}`); await w(350); await say('pressione lunga');
      await p.evaluate(([x, y]) => { document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x + 70, clientY: y, button: 0, pointerId: 7, pointerType: 'pen' })); }, [x, y]); await w(300); await say('rilascio sullo strumento a destra');
    },
  };
};
