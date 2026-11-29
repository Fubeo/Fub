// v31: la scrittura a mano del documento di testo nell'astuccio in basso, lo stesso del PDF. La pagina è dipinta: i tratti
// si fanno col mouse vero sulle coordinate della pagina (punti × d.u), i segni si leggono dal modello (`d.objs`).
export default ({ p, shot, clip, w, scheme }) => {
  const F = (fn, ...a) => p.evaluate(fn, ...a);
  const D = 'docx-lettera';
  const open = async (id) => { await F((id) => window.__fub.show(id), id); await w(900); };
  const sec = async (id) => { await p.locator(`.pane[data-focus] .of-tab[data-sec="${id}"]`).click(); await w(450); };
  const st = () => F(() => {
    const d = window.__fub.DX['docx-lettera'], k = d.k, r = k.dock.getBoundingClientRect(), s = d.body.getBoundingClientRect(), A = window.__fub.dxApi;
    return { visibile: !k.dock.hidden, lato: k.dock.dataset.side, x: Math.round(r.x - s.x), y: Math.round(r.y - s.y), w: Math.round(r.width), h: Math.round(r.height),
      inMano: d.tool, premuto: [...k.dock.querySelectorAll('[aria-pressed="true"]')].map((b) => b.dataset.dxk), tratti: A.dxInkIds(d).map((id) => { const o = d.objs[id]; return `${o.pen}:${o.c}:${o.s}`; }),
      annulla: !k.dock.querySelector('[data-dxk="undo"]').disabled, fuoco: document.activeElement.className, pop: k.pop ? k.pop.dataset.kind : null, nastro: document.querySelector('.pane[data-focus] .of-sec, .pane[data-focus] .of-items') ? 'ok' : '-' };
  });
  /* un punto della prima pagina, in punti, sullo schermo */
  const at = async () => { const b = await p.locator('.pane[data-focus] .dx-stage').boundingBox(), u = await F(() => window.__fub.DX['docx-lettera'].u); return (x, y) => [b.x + x * u, b.y + y * u]; };
  const trace = async (x, y, n = 24) => {
    const P = await at(); await p.mouse.move(...P(x, y)); await p.mouse.down();
    for (let i = 1; i <= n; i++) await p.mouse.move(...P(x + i * 9, y + Math.sin(i / 2.2) * 7)); await p.mouse.up(); await w(250);
  };
  const line = async (x0, y0, x1, y1, steps = 10) => { const P = await at(); await p.mouse.move(...P(x0, y0)); await p.mouse.down(); await p.mouse.move(...P(x1, y1), { steps }); await p.mouse.up(); await w(300); };
  return {
    /* entrare in «Disegna», scrivere, evidenziare, la penna e il colore, le penne salvate, la gomma, annulla */
    async dxk1() {
      await open(D); await sec('home'); console.log('Home →', JSON.stringify(await st()));
      await sec('draw'); console.log('Disegna →', JSON.stringify(await st())); await shot(`dxk-entra-${scheme}`);
      await trace(110, 330);
      await p.locator('.pane[data-focus] [data-dxk="hi"]').click(); await w(200); await line(96, 262, 330, 263);
      console.log('Penna ed evidenziatore →', JSON.stringify(await st()));
      await p.locator('.pane[data-focus] [data-dxk="pen"]').click(); await w(200); await p.locator('.pane[data-focus] [data-dxk="pen"]').click(); await w(350);
      console.log('Secondo clic sulla penna →', JSON.stringify(await st())); await shot(`dxk-colore-${scheme}`);
      await p.locator('.pdk-pop .pdk-c').nth(2).click(); await w(250);
      console.log('Colore scelto →', JSON.stringify(await F(() => window.__fub.PDF_HAND.style.pen)));
      await p.locator('.pdk-pop [data-pen="pennello"]').click(); await w(250);
      console.log('Pennello →', JSON.stringify(await F(() => [window.__fub.PDF_HAND.style.pen, document.querySelector('.pane[data-focus] [data-dxk="pen"]').getAttribute('aria-label')])));
      await p.locator('.pdk-pop [data-save]').click(); await w(300); await shot(`dxk-salvate-${scheme}`);
      console.log('Salvata →', JSON.stringify(await F(() => [...document.querySelectorAll('.pdk-pop [data-saved]')].map((b) => b.getAttribute('aria-label')))));
      await p.keyboard.press('Escape'); await w(200); await trace(130, 400, 18);
      console.log('Dopo il colore →', JSON.stringify(await st())); await shot(`dxk-scritto-${scheme}`);
      await p.keyboard.press('e'); await w(150); const n0 = (await st()).tratti.length;
      await line(110 + 6 * 9, 312, 110 + 6 * 9, 352, 12);
      console.log('Gomma (E) →', n0, '→', JSON.stringify(await st()));
      await p.locator('.pane[data-focus] [data-dxk="undo"]').click(); await w(400); console.log('Annulla →', JSON.stringify(await st()));
      await p.keyboard.press('v'); await w(200); console.log('V → si scrive', JSON.stringify(await st()));
      const t0 = await F(() => window.__fub.dxApi.dxPlain(window.__fub.DX['docx-lettera']).length);
      await p.keyboard.press('p'); await w(250);
      console.log('P (col cursore nel testo: è una lettera)', JSON.stringify(await st()), await F(() => window.__fub.dxApi.dxPlain(window.__fub.DX['docx-lettera']).length) - t0);
      await p.keyboard.press('Control+z'); await w(300);
    },
    /* i lati: la maniglia del documento sposta anche quello del PDF, e viceversa */
    async dxk2() {
      await open(D); await sec('draw');
      await p.locator('.pane[data-focus] .dxk .pdk-grip').click(); await w(300);
      console.log('Maniglia →', JSON.stringify(await F(() => [...document.querySelectorAll('.pdk-pop button')].map((b) => b.getAttribute('aria-label')))));
      await clip(`dxk-maniglia-${scheme}`, 0, 0, 1280, 800);
      await p.locator('.pdk-pop [data-side="destra"]').click(); await w(700);
      console.log('Destra →', JSON.stringify(await st())); await shot(`dxk-destra-${scheme}`);
      await p.locator('.pane[data-focus] .dxk .pdk-grip').click(); await w(250);
      await p.locator('.pdk-pop [data-side="sinistra"]').click(); await w(700);
      console.log('Sinistra →', JSON.stringify(await st())); await shot(`dxk-sinistra-${scheme}`);
      await open('pdf-lungo'); await w(600); console.log('PDF →', await F(() => window.__fub.PDF_HAND.side), await F(() => { const v = window.__fub.focus().pdf; return v && v.dock.dataset.side; }));
      await open(D); console.log('Di nuovo il documento →', JSON.stringify(await st()));
      await p.locator('.pane[data-focus] .dxk .pdk-grip').click(); await w(250);
      await p.locator('.pdk-pop [data-side="basso"]').click(); await w(700); console.log('Basso →', JSON.stringify(await st()));
    },
    /* la Lettura e le altre sezioni lo nascondono; il tema scuro schiarisce l'inchiostro scuro */
    async dxk3() {
      await open(D); await sec('draw'); await p.locator('.pane[data-focus] [data-dxk="pen"]').click(); await w(150); await trace(110, 330);
      await F(() => window.__fub.setMode(window.__fub.focus(), 'lettura')); await w(700); console.log('Lettura →', JSON.stringify(await st()));
      await F(() => window.__fub.setMode(window.__fub.focus(), 'pagina')); await w(700); console.log('Di nuovo Pagina →', JSON.stringify(await st()));
      await sec('draw'); console.log('Disegna →', JSON.stringify(await st()));
      await sec('layout'); console.log('Layout →', JSON.stringify(await st()));
      await sec('draw'); await shot(`dxk-tema-${scheme}`);
      console.log('Inchiostro sulla carta →', JSON.stringify(await F(() => { const d = window.__fub.DX['docx-lettera']; return { notte: d.el.dataset.ink || 'chiara', segni: window.__fub.dxApi.dxInkIds(d).map((id) => `${d.objs[id].c}→${d.k.tint(d.objs[id].c)}`) }; })));
      await p.locator('.pane[data-focus] [data-dxk="undo"]').click(); await w(300);
    },
    /* stretto: tre pannelli, il documento in quello di destra */
    async dxk4() {
      await open('allestimento'); await F(() => window.__fub.splitFrom(window.__fub.focus(), 'right')); await w(700); await F(() => window.__fub.splitFrom(window.__fub.focus(), 'right')); await w(700);
      await open(D); await shot(`dxk-stretto-nastro-${scheme}`); await F(() => window.__fub.DX['docx-lettera'].bar.setSection('draw')); await w(450); console.log('Stretto →', JSON.stringify(await st()), await F(() => window.__fub.DX['docx-lettera'].body.clientWidth));
      await shot(`dxk-stretto-${scheme}`);
      await p.locator('.pane[data-focus] .dxk .pdk-grip').click(); await w(250); await p.locator('.pdk-pop [data-side="destra"]').click(); await w(700);
      console.log('Stretto a destra →', JSON.stringify(await st())); await shot(`dxk-stretto-destra-${scheme}`);
      await p.locator('.pane[data-focus] .dxk .pdk-grip').click(); await w(250); await p.locator('.pdk-pop [data-side="basso"]').click(); await w(500);
    },
  };
};
