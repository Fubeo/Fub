/* il grafo, le etichette: quante volte un nome si spegne e si riaccende mentre si sposta un nodo */
export default ({ p, app, shot, clip, w, S, scheme }) => {
  const F = (f, a) => p.evaluate(f, a);
  const open = async () => { await F(() => window.__fub.show('grafo')); await w(3500); };
  /* un contatore dentro la pagina: a ogni fotogramma guarda chi è acceso (per metà almeno) e conta i cambi */
  const rec = () => F(() => { const G = window.__fub.G, R = window.__labRec = { was: new Map(), flips: new Map(), frames: 0, stop: false, max: 0 };
    const tick = () => { if (R.stop) return; R.frames++; const now = new Set(); for (const [i, v] of G.lab) if (v.a > 0.5) now.add(i); R.max = Math.max(R.max, now.size); R.sd ||= new Map(); for (const [i, v] of G.lab) { const o = R.sd.get(i); if (o !== undefined && o !== v.side && v.a > 0.5) R.slides = (R.slides || 0) + 1; R.sd.set(i, v.side); }
      for (const i of new Set([...now, ...R.was.keys()])) { const on = now.has(i), b = R.was.get(i); if (b !== undefined && b !== on) { R.flips.set(i, (R.flips.get(i) || 0) + 1); (R.log ||= []).push(`${R.frames}:${on ? '+' : '-'}${G.meta[i].t.slice(0, 12)}/d${G.meta[i].deg} hot${+G.hot} mov${+G.labMov} hov${G.hover} bad${Math.round((G.lab.get(i) || {}).bad || 0)}`); } R.was.set(i, on); }
      requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  const end = () => F(() => { const R = window.__labRec, G = window.__fub.G; R.stop = true; const f = [...R.flips.values()]; return { fotogrammi: R.frames, cambi: f.reduce((a, b) => a + b, 0), nomiCheCambiano: f.length, lampeggianti: f.filter((x) => x >= 2).length, peggiore: Math.max(0, ...f), cambiDiLato: R.slides || 0, accesiAlMassimo: R.max, accesiAllaFine: [...G.lab.values()].filter((v) => v.on).length, log: (R.log || []).slice(0, 60).join(' | ') }; });
  const hub = () => F(() => { const G = window.__fub.G, b = document.querySelector('.gstage').getBoundingClientRect(); let k = 0; for (let i = 1; i < G.w.n; i++) if (G.meta[i].deg > G.meta[k].deg) k = i; return { x: b.left + G.sx[k], y: b.top + G.sy[k], t: G.meta[k].t, l: b.left, tp: b.top, W: b.width, H: b.height }; });
  /* trascina lo snodo più grosso in giro per il foglio: un otto largo, in tre secondi e mezzo */
  const drag = async (name) => {
    const h = await hub(); await p.mouse.move(h.x, h.y); await p.mouse.down(); await rec();
    const cx = h.l + h.W / 2, cy = h.tp + h.H / 2, N = 70;
    for (let s = 1; s <= N; s++) { const a = s / N * Math.PI * 2; await p.mouse.move(cx + Math.sin(a) * h.W * 0.3, cy + Math.sin(a * 2) * h.H * 0.26); await w(50); if (s === 35 && name) await shot(`${name}-meta-${scheme}`); }
    await p.mouse.up(); await w(2500); const r = await end(); if (name) await shot(`${name}-fine-${scheme}`); return r;
  };
  /* un gesto di tutti i giorni: prendo un nodo, lo sposto di un palmo in un secondo, lo lascio */
  const nudge = async () => { const h = await hub(); await p.mouse.move(h.x, h.y); await w(300); await rec(); await p.mouse.down(); for (let s = 1; s <= 20; s++) { await p.mouse.move(h.x + s * 9, h.y - s * 5); await w(50); } await p.mouse.up(); await w(2500); return end(); };
  return {
    /* con le note di prova (la prima taglia della prova di carico): si apre, si trascina, nessun errore */
    async g6() {
      await open(); await F(() => window.__fub.setModeOf('modifica')); await w(900); await p.locator('[data-gact="adv"]').click(); await w(400); await p.locator('[data-gsec="motore"] .gsec-h').click(); await w(400);
      const v = await F(() => { const b = document.querySelectorAll('[data-loads] button[data-v]'); const t = [...b].find((x) => Number(x.dataset.v) > 0); if (t) t.click(); return t ? t.dataset.v : null; }); await w(5000);
      const r = await nudge(); delete r.log; console.log(`note di prova: ${v}; nodi: ${await F(() => window.__fub.G.w.n)};`, JSON.stringify(r)); await shot(`g6-carico-${scheme}`);
      await F(() => { const b = document.querySelector('[data-loads] button[data-v="0"]'); if (b) b.click(); window.__fub.setModeOf('lettura'); }); await w(800);
    },
    /* a grafo fermo le cose volute restano pronte: con pochi nomi, passare su uno snodo accende subito quelli dei vicini, e uscire li spegne */
    async g5() {
      await open(); const on = () => F(() => [...window.__fub.G.lab.values()].filter((v) => v.on).length);
      await F(() => { const G = window.__fub.G; G.conf.graphics.labelDensity = 0.15; G.labDirty = true; }); const h0 = await hub(); await p.mouse.move(h0.l + 40, h0.tp + h0.H - 40); await p.mouse.move(h0.l + 44, h0.tp + h0.H - 44); await w(900);
      const a = await on(); const h = await hub(); await p.mouse.move(h.x, h.y); await w(450); const b = await on(); await shot(`g5-vicini-${scheme}`); await p.mouse.move(h.l + 40, h.tp + h.H - 40); await w(700); const c = await on();
      console.log(`pochi nomi: ${a}; passando sullo snodo: ${b}; uscendo: ${c}`);
    },
    async g3() { await open(); const r = await nudge(); delete r.log; console.log('spostando un nodo di un palmo:', JSON.stringify(r)); await shot(`g3-fine-${scheme}`); },
    /* il grafo che non sta mai fermo («un respiro»): i nomi devono restare, e rimettersi in ordine piano */
    async g4() { await open(); await F(() => { const G = window.__fub.G; G.conf.physics.temperature = 40; }); const h = await hub(); await p.mouse.move(h.x, h.y); await p.mouse.down(); await p.mouse.move(h.x + 6, h.y + 4); await p.mouse.move(h.x + 12, h.y + 8); await p.mouse.up(); await p.mouse.move(h.l + 40, h.tp + h.H - 40); await w(2500); await rec(); await w(6000); const r = await end(); r.inMoto = await F(() => window.__fub.G.hot); console.log('grafo che respira, 6 s:', JSON.stringify(r)); },
    async g1() { await open(); await shot(`g1-prima-${scheme}`); console.log('trascinando lo snodo:', JSON.stringify(await drag('g1'))); },
    /* lo stesso con più nomi in vista, e ingrandendo e rimpicciolendo con la rotella */
    async g2() {
      await open(); await F(() => { const G = window.__fub.G; G.conf.graphics.labelDensity = 0.9; G.labDirty = true; }); await w(600);
      console.log('molti nomi, trascinando:', JSON.stringify(await drag('g2')));
      const h = await hub(); await p.mouse.move(h.l + h.W / 2, h.tp + h.H / 2); await rec(); for (let s = 0; s < 24; s++) { await p.mouse.wheel(0, s < 12 ? -60 : 60); await w(70); } await w(1500); console.log('molti nomi, rotella:', JSON.stringify(await end()));
    },
  };
};
