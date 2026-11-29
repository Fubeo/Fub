// v30c nel simulatore: node t.mjs z1 dark 1440 2
export default ({ p, w, S, scheme }) => {
  const open = async (id = 'svg-pianta', ms = 1200) => { await p.evaluate((id) => window.__fub.show(id), id); await w(ms); };
  const stage = () => p.evaluate(() => { const r = window.__fub.focus().svg.stage.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const ws = async (x) => { await p.evaluate((x) => window.__fub.setPut('draw.workspace', x), x); await w(300); };
  const st = () => p.evaluate(() => ({ svr: !!document.querySelector('.svr'), menu: !!document.querySelector('.context-menu:not(.svz-float)'), read: document.querySelector('.svr-read')?.textContent || '', tool: window.__fub.SVG_HAND.tool, w: window.__fub.SVG_HAND.style.s, c: window.__fub.SVG_HAND.style.c }));
  const at = () => p.evaluate(() => { const r = document.querySelector('.svr-ring').getBoundingClientRect(); return [r.x, r.y]; });
  const pol = (C, a, r) => [C[0] + r * Math.sin(a * Math.PI / 180), C[1] - r * Math.cos(a * Math.PI / 180)];
  const box = (n, C) => p.screenshot({ path: `${S}/shots/${n}-${scheme}.png`, clip: { x: C[0] - 150, y: C[1] - 190, width: 300, height: 330 } });
  const pick = async (sel) => { const c = await p.evaluate((s) => { const e = document.querySelector(s); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel); await p.mouse.click(c[0], c[1]); await w(300); await p.keyboard.press('Escape'); await w(100); };
  const edit = async (space, tool) => {
    await open(); await ws(space); const s = await stage(); await p.mouse.click(s.x + 20, s.y + 20);
    const m = await p.evaluate(() => window.__fub.focus().svg.mode); if (m !== 'modifica') await p.keyboard.press('Control+e'); await w(500);
    await pick(`[data-svz-t="${tool}"]`); return s;
  };
  return {
    async z1() {
      const s = await edit('full', 'rectangle'), M = [s.x + s.w / 2 + 40, s.y + s.h / 2];
      // la rotella trascinata sposta il foglio e non apre
      const o0 = await p.evaluate(() => { const v = window.__fub.focus().svg; return [v.ox, v.oy]; });
      await p.mouse.move(...M); await p.mouse.down({ button: 'middle' }); await p.mouse.move(M[0] + 60, M[1] + 20, { steps: 6 }); await p.mouse.up({ button: 'middle' }); await w(400);
      const o1 = await p.evaluate(() => { const v = window.__fub.focus().svg; return [v.ox, v.oy]; });
      console.log('rotella trascinata: foglio', o0.map(Math.round), '→', o1.map(Math.round), 'radiale', (await st()).svr);
      // la rotella cliccata apre
      await p.mouse.click(...M, { button: 'middle' }); await w(30); await box('z1-apre', M); await w(500);
      const o2 = await p.evaluate(() => { const v = window.__fub.focus().svg; return [v.ox, v.oy]; });
      const C = await at(); console.log('rotella cliccata:', JSON.stringify(await st()), 'foglio fermo', JSON.stringify(o1) === JSON.stringify(o2));
      await p.mouse.move(C[0] + 200, C[1] + 200); await w(300); await box('z1-aperto', C);
      for (const [n, a, r, ms] of [['strumento', 45, 56, 400], ['spessore', 100, 103, 400], ['colore', 262, 103, 400], ['fs', -1, 103, 400], ['annulla', 0, 56, 400], ['centro', 0, 0, 400], ['colore3', 270, 56, 1500]]) {
        const to = a < 0 ? await p.evaluate(() => { const r = document.querySelector('[data-svr="fs"] .svr-mv').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }) : pol(C, a, r); await p.mouse.move(...to, { steps: 3 }); await w(ms); await box(`z1-${n}`, C); console.log(n, '·', (await st()).read);
      }
      // tasto destro sul radiale aperto: fissa, niente menu
      await p.mouse.click(...pol(C, 270, 56), { button: 'right' }); await w(500); await box('z1-fissato', C); const f = await st(); console.log('destro sul radiale: radiale', f.svr, 'menu', f.menu, '·', f.read);
      await p.mouse.click(...pol(C, 270, 56), { button: 'right' }); await w(200);
      // la scelta al rallentatore ×5, fotogrammi veri
      await p.evaluate(() => document.querySelector('#passo [data-v="5"]').click()); const pen = pol(C, 45, 56);
      await p.mouse.move(...pen, { steps: 3 }); await w(400); await p.mouse.down(); await w(600); await box('z1-premuto', C);
      await p.mouse.up(); { let prev = 0; for (const t of [125, 425, 650, 850, 1075, 1225, 2200]) { await w(t - prev); prev = t; await box(`z1-slow-${t}`, C); } }
      await p.evaluate(() => document.querySelector('#passo [data-v="1"]').click()); await w(2500); const a = await st(); console.log('dopo la scelta: strumento', a.tool, 'radiale', a.svr, 'resti', await p.evaluate(() => document.querySelectorAll('.svr-ghost, .svr-flash').length));
      // tasto destro fuori dal radiale: il menu contestuale con «Menu radiale»
      await p.mouse.click(...M, { button: 'middle' }); await w(500);
      await p.mouse.click(M[0] + 260, M[1] - 120, { button: 'right' }); await w(450); const b = await st(); console.log('destro fuori: radiale', b.svr, 'menu', b.menu);
      await p.keyboard.press('Escape'); await w(200);
      await p.keyboard.press('Escape'); await w(100); await p.mouse.click(s.x + s.w - 40, s.y + 40, { button: 'right' }); await w(450); const c = await st(); console.log('destro sul foglio: radiale', c.svr, 'menu', c.menu);
      const it = await p.evaluate(() => { const e = [...document.querySelectorAll('.context-menu:not(.svz-float) [role="menuitem"], .context-menu:not(.svz-float) button')].find((x) => /Menu radiale/.test(x.textContent)); if (!e) return null; const r = e.getBoundingClientRect(), m = e.closest('.context-menu').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, m: [m.x, m.y, m.width, m.height], t: e.textContent }; });
      console.log('voce:', it && it.t, await p.evaluate(() => [...document.querySelectorAll('.context-menu')].map((m) => m.className + ': ' + m.textContent.slice(0, 200))));
      if (it) {
        await p.mouse.move(it.x, it.y); await w(300); await p.screenshot({ path: `${S}/shots/z1-ctx-${scheme}.png`, clip: { x: it.m[0] - 10, y: it.m[1] - 10, width: it.m[2] + 20, height: it.m[3] + 20 } });
        await p.mouse.click(it.x, it.y); await w(600); const d = await st(); console.log('da «Menu radiale»: radiale', d.svr, 'menu', d.menu); if (d.svr) await box('z1-da-menu', await at());
      }
      await p.keyboard.press('Escape'); await w(200);
      // Semplice, penna
      const s2 = await edit('simple', 'pen'); const M2 = [s2.x + s2.w / 2 - 60, s2.y + s2.h / 2 + 30];
      await p.mouse.click(...M2, { button: 'middle' }); await w(500); const C2 = await at(); await p.mouse.move(...pol(C2, 135, 56), { steps: 3 }); await w(400); await box('z1-semplice', C2); console.log('semplice ·', (await st()).read);
      await p.mouse.move(...pol(C2, 0, 56), { steps: 2 }); await w(200); await p.mouse.down(); await p.mouse.up(); await w(120); await box('z1-annulla-onda', C2); await w(500); console.log('annulla ·', JSON.stringify(await st()));
      await p.keyboard.press('Escape'); await w(300); console.log('Esc: radiale', (await st()).svr);
    },
  };
};
