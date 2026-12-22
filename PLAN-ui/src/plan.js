/* ——— i piani, interi ———
   Due pagine accanto a questa, che si caricano solo quando le si apre e vivono in una cornice loro, senza
   toccare niente qui:
   · `editor.html`: l'artifact «L'editor di Fub» così com'è (prototipo col giro guidato, disegno, stato,
     specifiche, strada, scelte);
   · `piani-craft.html`: i piani dei motori nuovi, il PDF con PdfCraft, le foto con PhotoCraft e la libreria
     delle foto con LightCraft, con la base che hanno in comune.
   Una cornice sola per tutte e due: aprirne una scarica l'altra. */
const PLANS = {
  editor: { hash: 'piano-editor', src: 'editor.html', title: 'L\'editor di Fub', sub: 'il piano intero, com\'era', wait: 'Carico il piano dell\'editor…', frame: 'L\'editor di Fub: il piano intero', original: 'https://claude.ai/artifact/EYe7e9baTxYujXXnPirXjw' },
  craft: { hash: 'piani-craft', src: 'piani-craft.html', title: 'PDF e foto', sub: 'la base comune e tre piani: PdfCraft, LightCraft, PhotoCraft', wait: 'Carico i piani di PDF e foto…', frame: 'I piani di PDF e foto', original: null },
};
const PLAN = { which: null, loaded: null, back: null };
const planEl = $('#piano'), planFrame = $('#piano-frame');
const planDoc = () => { try { return planFrame.contentDocument; } catch (e) { return null; } };
const planOf = (hash) => Object.keys(PLANS).find((k) => `#${PLANS[k].hash}` === hash);
function planLight() {
  const d = planDoc(); if (!d || !d.documentElement) return;
  const dark = isDark(); d.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const b = d.querySelector(`.sim-opts [data-set="light"][data-v="${dark ? 'notte' : 'giorno'}"]`); if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
}
function planGo(hash) { const d = planDoc(); if (!d || !hash) return; try { planFrame.contentWindow.location.hash = hash; } catch (e) { const t = d.getElementById(hash); if (t) t.scrollIntoView(); } }
function planBar(k) {
  const P = PLANS[k]; $('#piano-title').textContent = P.title; $('#piano-sub').textContent = P.sub; planEl.setAttribute('aria-label', P.frame); planFrame.title = P.frame;
  const o = $('#piano-original'); o.hidden = !P.original; if (P.original) o.href = P.original;
}
/* `openPlan(hash)` resta il piano dell'editor (lo chiama anche il prototipo dei documenti, con le sue ancore) */
function openPlan(hash) { planOpen('editor', hash); }
function openCraftPlans(hash) { planOpen('craft', hash); }
function planOpen(k, hash) {
  const P = PLANS[k];
  if (planEl.hidden) { PLAN.back = document.activeElement; planEl.hidden = false; root.classList.add('piano-open'); spring($('.piano-body', planEl), 'soft', (v) => ({ opacity: o01(v), transform: `translateY(${12 * (1 - v)}px)` })); tween(planEl, [{ opacity: 0 }, { opacity: 1 }], 140); $('#piano-back').focus({ preventScroll: true }); }
  try { history.replaceState(null, '', `#${P.hash}`); } catch (e) { /* senza cronologia va bene lo stesso */ }
  planBar(k);
  if (PLAN.loaded === k) { planLight(); planGo(hash); return; }
  PLAN.which = k; PLAN.loaded = null;
  const wait = $('.piano-wait', planEl); wait.hidden = false; wait.textContent = P.wait;
  fetch(P.src).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))).then((html) => {
    if (PLAN.which !== k) return;   /* nel frattempo si è chiesta l'altra pagina */
    planFrame.addEventListener('load', () => {
      if (PLAN.which !== k) return;
      PLAN.loaded = k; wait.hidden = true; planLight(); planGo(hash);
      /* in una cornice scritta a mano i link «#parte» punterebbero alla pagina di fuori: li si tiene dentro */
      const d = planDoc(); if (d) d.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href^="#"]'); if (a) { e.preventDefault(); planGo(a.getAttribute('href').slice(1)); } }, true);
    }, { once: true });
    planFrame.srcdoc = html.replace(/<html(?=[\s>])/, `<html data-theme="${isDark() ? 'dark' : 'light'}"`);
  }).catch(() => {
    if (PLAN.which !== k) return;
    wait.innerHTML = P.original ? `Qui il piano non si è caricato. <a href="${P.original}" target="_blank" rel="noopener">Aprilo nella sua pagina</a>.` : 'Qui i piani non si sono caricati. Ricarica la pagina e riprova.';
  });
}
function closePlan() {
  if (planEl.hidden) return;
  root.classList.remove('piano-open');
  done(tween(planEl, [{ opacity: 1 }, { opacity: 0 }], 140, undefined, { fill: 'forwards' }), () => { planEl.hidden = true; planEl.getAnimations().forEach((a) => a.cancel()); });
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* idem */ }
  if (PLAN.back && PLAN.back.isConnected) PLAN.back.focus({ preventScroll: true });
}
$('#piano-back').addEventListener('click', closePlan);
planEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePlan(); } });
addEventListener('hashchange', () => { const k = planOf(location.hash); if (k) planOpen(k); else if (!planEl.hidden && !location.hash) closePlan(); });
themeWatch.push(() => { if (PLAN.loaded && !planEl.hidden) planLight(); });
