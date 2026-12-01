/* ——— l'audio e il video: il lettore nel pannello, la figura nella nota, il registratore ———
   Rifà player-view.ts (editors/media), recorder.ts, recorder-part.ts, recorder-store.ts e recorder-surface.ts, coi tipi di
   media-types.ts e la pelle skin/media.css. Come nell'app: mai partenza da sola, il file si legge solo quando la vista
   si apre, un file vuoto o un formato che il sistema non decodifica hanno il loro avviso con «Apri con un'altra app»,
   la registrazione finisce in un file accanto alla nota e la nota riceve il collegamento.
   Le differenze dall'app, ognuna col suo perché:
   · i comandi sono di Fub, uguali in audio e video (velocità e volume allo stesso posto), al posto di `controls` di
     <audio>/<video>: quelli nativi cambiano da sistema a sistema, non seguono il tema, e nel pannello stretto di WebKitGTK
     perdono il volume. Nell'app: un `.media-player` con gli stessi bottoni sopra l'elemento senza `controls`.
   · l'audio si vede: la forma d'onda è la barra della posizione, coi punti che le note citano sopra. Le cime qui sono
     inventate (un generatore con seme); nell'app le calcola l'host una volta, in un job, e le tiene in cache per hash.
   · un orologio solo per file: due pannelli e una figura dello stesso file vanno insieme, e un file che parte ferma
     l'altro. Nell'app ogni elemento suona per conto suo, e due pannelli sullo stesso file suonano sfasati.
   · se nessuna vista del file resta in vista (scheda cambiata, pannello chiuso) il suono si ferma e un avviso offre
     «Riprendi accanto». Nell'app continua in una scheda nascosta, senza un modo di vederlo.
   · i link a un istante: «Copia il link a questo punto» scrive [[nome#t=412|6:52]] (o il link Markdown, secondo
     l'impostazione «Nuovi link»); un clic su quel link in una nota fa partire il file da lì. È la sintassi dei Media
     Fragments: il risolutore dei link dell'app deve accettare #t= sui file audio e video.
   · in una nota il video è una locandina che si apre accanto: un video che parte dentro una pagina che scorre ruba il
     fuoco e pesa. L'audio invece suona nella sua figura, con la sua forma d'onda piccola.
   · gli stati: l'attesa (dopo 120 ms, con la sagoma), il formato che il sistema non decodifica (ProRes, con il perché e i
     rimedi) e il file vuoto. Nell'app sono una riga con MIME e byte (`media.player.undecodable`, `media.player.empty`).
   · le registrazioni sono audio: media-types.ts mappa .webm su video/webm, e una registrazione si apre come un video
     nero. Qui un .webm con la sola traccia audio è audio: l'host deve guardare le tracce, non l'estensione.
   · il registratore è una capsula in fondo al pannello, col livello del microfono, i segni (M), la pausa e ogni stato
     (permesso, nessun microfono, microfono staccato, salvataggio fallito con le bozze al sicuro). Nell'app
     recorder-surface.ts è una riga di bottoni a testo sopra la nota, senza pausa né segni.
   · il nome del file è leggibile: «Registrazione 2026-11-21 10.42.webm», nella cartella dell'impostazione «Cartella
     degli allegati» (con ./ segue la nota). I segni diventano link a un istante sotto il collegamento.
   · nella nota viva la registrazione entra come una scheda col collegamento Markdown sotto: l'editor del simulatore
     scrive [[…]] solo per le note che conosce. Nell'app onEmbed scrive ![[…]] e la figura è la stessa.
   · la scorciatoia nuova Ctrl Alt R (shell.recorder.toggle) apre il registratore; di nuovo, ferma e salva.
   · la scheda della barra destra si chiama «Dettagli» (era «Immagine»): serve a immagini, audio e video.
   · il simulatore non ha un file video: i fotogrammi sono le foto della mostra su una tela, con un lento Ken Burns e i
     sottotitoli inventati. Nell'app è il <video>, e i sottotitoli sono i .vtt o .srt accanto al file.
   · nel simulatore audio e video passano dalla porta delle immagini (view:'img'): albero, scambiatore e pannelli li
     trattano già come file. Nell'app sono la famiglia media di media-types.ts.
   Nomi: .avv-* (la vista), .ava-* (la parte dell'audio), .avf (la figura nella nota), .rec-* (il registratore).
   Niente style="…" nelle stringhe: le misure vanno con setProperty. */

Object.assign(I, {
  music: ['M9 17.25V6.5l10-1.75v10.5', 'M9 9.75l10-1.75', 'M9 17.25a2.25 2.25 0 1 1-4.5 0a2.25 2.25 0 0 1 4.5 0z', 'M19 15.25a2.25 2.25 0 1 1-4.5 0a2.25 2.25 0 0 1 4.5 0z'],
  video: ['M5.75 6.75h7.5a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2h-7.5a2 2 0 0 1-2-2v-6.5a2 2 0 0 1 2-2z', 'M15.25 10.5l5-2.75v8.5l-5-2.75'],
  mic: ['M12 3.75a2.75 2.75 0 0 1 2.75 2.75v5a2.75 2.75 0 0 1-5.5 0v-5A2.75 2.75 0 0 1 12 3.75z', 'M6.75 11.25a5.25 5.25 0 0 0 10.5 0', 'M12 16.5v3.75M9 20.25h6'],
  'mic-off': ['M12 3.75a2.75 2.75 0 0 1 2.75 2.75v5a2.75 2.75 0 0 1-5.5 0v-5A2.75 2.75 0 0 1 12 3.75z', 'M6.75 11.25a5.25 5.25 0 0 0 10.5 0', 'M12 16.5v3.75M9 20.25h6', 'M4.75 4.75l14.5 14.5'],
  vol: ['M4.75 9.5v5h2.75l4.25 3.5V6L7.5 9.5z', 'M15 9.25a3.9 3.9 0 0 1 0 5.5', 'M17.6 6.6a7.6 7.6 0 0 1 0 10.8'],
  'vol-low': ['M4.75 9.5v5h2.75l4.25 3.5V6L7.5 9.5z', 'M15 9.25a3.9 3.9 0 0 1 0 5.5'],
  'vol-off': ['M4.75 9.5v5h2.75l4.25 3.5V6L7.5 9.5z', 'M15.5 9.5l5 5M20.5 9.5l-5 5'],
  cc: ['M5.75 5.75h12.5a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2v-8.5a2 2 0 0 1 2-2z', 'M10.75 10.4a2 2 0 1 0 0 3.2', 'M16.25 10.4a2 2 0 1 0 0 3.2'],
  fullscreen: ['M4.75 9.25v-3.5a1 1 0 0 1 1-1h3.5', 'M14.75 4.75h3.5a1 1 0 0 1 1 1v3.5', 'M19.25 14.75v3.5a1 1 0 0 1-1 1h-3.5', 'M9.25 19.25h-3.5a1 1 0 0 1-1-1v-3.5'],
  'fs-exit': ['M9.25 4.75v3.5a1 1 0 0 1-1 1h-3.5', 'M19.25 9.25h-3.5a1 1 0 0 1-1-1v-3.5', 'M14.75 19.25v-3.5a1 1 0 0 1 1-1h3.5', 'M4.75 14.75h3.5a1 1 0 0 1 1 1v3.5'],
  'av-back': BACK,
});

/* i file del vault: ciò che l'host legge dal contenitore (formato, codifica, durata, tracce, tag) */
const AV = {
  'av-intervista': { name: 'Intervista alla curatrice.m4a', kind: 'audio', fmt: 'M4A', codec: 'AAC-LC', dur: 1122, kb: 17613, rate: '48 kHz', ch: 'mono', br: '128 kbit/s', seed: 7,
    tags: [['Titolo', 'Intervista alla curatrice'], ['Autrice', 'Sara Ferri'], ['Album', 'Mostra «Il porto e la luce»'], ['Data', '12 novembre 2026']] },
  'av-visita': { name: 'Visita alla mostra.mp4', kind: 'video', fmt: 'MP4', codec: 'H.264 · AAC', w: 1920, h: 1080, fps: 30, dur: 154, kb: 48128,
    subs: [['it', 'Italiano', 'Visita alla mostra.it.vtt'], ['en', 'English', 'Visita alla mostra.en.srt']] },
  'av-sala': { name: 'Ripresa della sala.mov', kind: 'video', fmt: 'MOV', codec: 'Apple ProRes 422', w: 3840, h: 2160, dur: 312, kb: 1887436, fail: 'codec' },
  'av-prova': { name: 'Prova microfono.webm', kind: 'audio', fmt: 'WEBM', kb: 0, empty: true },
};
const AV_HOLD = new Set();   /* il banco ferma il caricamento di questi, per fotografare l'attesa */
const AVS = {};              /* lo stato di riproduzione, uno per file: lo condividono le viste e le figure */
let AV_NOW = null;           /* il file che suona (uno alla volta) */
const avS = (id) => AVS[id] || (AVS[id] = { t: 0, on: false, rate: 1, vol: 0.8, muted: false, cc: null, ended: false });
const avOk = (id) => !!AV[id] && !AV[id].fail && !AV[id].empty;
const avT = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const avSize = (kb) => (kb === 0 ? '0 byte' : kb < 1000 ? `${kb} kB` : kb < 1e6 ? `${(kb / 1024).toFixed(1).replace('.', ',')} MB` : `${(kb / 1048576).toFixed(1).replace('.', ',')} GB`);
const avRateT = (r) => `${String(r).replace('.', ',')}×`;
const avMeta = (id) => { const m = AV[id]; return [m.fmt, m.w ? `${m.w} × ${m.h}` : '', m.dur ? avT(m.dur) : '', avSize(m.kb)].filter(Boolean).join(' · '); };
for (const id in AV) if (N[id]) N[id].info = avMeta(id);
const avPathOf = (id) => [...(N[id].path || []), AV[id].name].join('/');
/* il link a un istante, nella forma dell'impostazione «Nuovi link» */
const avLinkAt = (id, t) => { const m = AV[id], s = Math.round(t); return setGet('files.link-style') === 'markdown' ? `[${avT(s)}](${encodeURI(avPathOf(id))}#t=${s})` : `[[${m.name}#t=${s}|${avT(s)}]]`; };
const avLink = (id) => (setGet('files.link-style') === 'markdown' ? `![${AV[id].name}](${encodeURI(avPathOf(id))})` : `![[${AV[id].name}]]`);
function avCopy(text, said) {
  try { navigator.clipboard.writeText(text).catch(() => {}); } catch (e) { /* il banco non ha gli appunti: l'avviso basta */ }
  toast(`${said}: <code>${esc(text)}</code>`);
}

/* ——— le cime: un parlato inventato, frasi e pause, con un seme per file (l'host le calcolerebbe dal file) ——— */
function avPeaks(id) {
  const m = AV[id]; if (m.peaks) return m.peaks;
  let s = (m.seed || 3) * 7919; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const n = 1200, out = new Float32Array(n); let i = 0;
  while (i < n) {
    const phrase = 14 + Math.floor(rnd() * 46), gap = 2 + Math.floor(rnd() * 9), loud = 0.42 + rnd() * 0.52;
    for (let k = 0; k < phrase && i < n; k++, i++) out[i] = Math.min(1, loud * Math.sin(Math.PI * (k + 0.5) / phrase) ** 0.55 * (0.4 + 0.6 * rnd()) + 0.05);
    for (let k = 0; k < gap && i < n; k++, i++) out[i] = 0.03 + rnd() * 0.05;
  }
  return (m.peaks = out);
}
function avBars(id, n) {
  const P = avPeaks(id), out = [];
  for (let b = 0; b < n; b++) { const a = Math.floor(b * P.length / n), z = Math.max(a + 1, Math.floor((b + 1) * P.length / n)); let mx = 0; for (let k = a; k < z; k++) mx = Math.max(mx, P[k]); out.push(mx); }
  return out;
}
/* un tratto per barra, coi capi tondi: la stessa forma per il riposo, il passaggio del puntatore e la parte suonata */
const avWavePath = (bars, W, H, pitch) => bars.map((v, i) => { const x = (i * pitch + pitch / 2).toFixed(1), h = Math.max(1, v * (H / 2 - 2)); return `M${x} ${(H / 2 - h).toFixed(1)}V${(H / 2 + h).toFixed(1)}`; }).join('');

/* ——— l'orologio: un rAF solo per il file che suona. Il tempo segue l'orologio, non i fotogrammi: un file vero non
   rallenta se lo schermo perde colpi, e continua anche con la finestra nascosta ——— */
let avRaf = 0, avLast = 0, avSeenT = 0;
function avPlay(id) {
  if (!avOk(id)) return;
  if (AV_NOW && AV_NOW !== id) avPause(AV_NOW);
  const s = avS(id), m = AV[id];
  if (s.ended || s.t >= m.dur - 0.05) { s.t = 0; s.ended = false; }
  s.on = true; AV_NOW = id; avLast = performance.now(); avSeenT = avLast;
  if (!avRaf) avRaf = requestAnimationFrame(avTick);
  avPaintAll(id);
}
function avPause(id) { const s = avS(id); if (!s.on) return; s.on = false; if (AV_NOW === id) AV_NOW = null; avPaintAll(id); }
const avToggle = (id) => (avS(id).on ? avPause(id) : avPlay(id));
function avSeek(id, t) { const s = avS(id), m = AV[id]; s.t = clamp(t, 0, m.dur); s.ended = false; avPaintAll(id); }
function avTick(now) {
  avRaf = 0; const id = AV_NOW; if (!id) return;
  const s = AVS[id], m = AV[id];
  const dt = Math.max(0, (now - avLast) / 1000); avLast = Math.max(avLast, now);
  s.t = Math.min(m.dur, s.t + dt * s.rate);
  if (s.t >= m.dur) { s.on = false; s.ended = true; AV_NOW = null; avPaintAll(id); return; }
  if (now - avSeenT > 400) { avSeenT = now; if (!avSeenAny(id)) { avLostSight(id); return; } }
  avPaintAll(id, true);
  avRaf = requestAnimationFrame(avTick);
}
/* in vista vuol dire mostrato da qualche parte: una vista nel pannello, il tutto schermo, una figura in una nota aperta
   (anche scorsa fuori dal foglio: chi ascolta mentre legge non va interrotto) */
const avShown = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
function avSeenAny(id) {
  if (AV_FS && AV_FS.v.id === id) return true;
  for (const v of avLive) if (v.id === id && avShown(v.host)) return true;
  return $$(`.avf[data-av="${id}"]`).some(avShown);
}
function avLostSight(id) {
  const s = avS(id); avPause(id);
  toast(`«${esc(AV[id].name)}» si è fermato a ${avT(s.t)}: non era più in vista.`, { action: 'Riprendi accanto', run: () => { openBeside(id); avPlay(id); }, valid: () => !!N[id] && !N[id].gone });
}
function avPaintAll(id, tick) {
  for (const v of avLive) if (v.id === id) avPaint(v, tick);
  for (const f of $$(`.avf[data-av="${id}"]`)) avFigPaint(f, id, tick);
}

/* ——— i comandi condivisi: velocità e volume, uguali in audio e video ——— */
const AV_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const avRateHTML = (s) => `<button type="button" class="avv-rate" data-avc="rate" aria-haspopup="menu" aria-expanded="false" aria-label="Velocità: ${avRateT(s.rate)}" data-tip="Velocità|&lt; &gt;">${avRateT(s.rate)}</button>`;
const avVolIcon = (s) => (s.muted || s.vol === 0 ? 'vol-off' : s.vol < 0.5 ? 'vol-low' : 'vol');
const avVolHTML = (s) => `<span class="avv-vol"><button type="button" class="gb" data-avc="mute" aria-pressed="${s.muted}" aria-label="Disattiva l'audio" aria-keyshortcuts="M" data-tip="Disattiva l'audio|M">${ic(avVolIcon(s))}</button>`
  + `<input type="range" class="avv-vr" min="0" max="100" step="5" value="${Math.round(s.vol * 100)}" aria-label="Volume" aria-valuetext="${s.muted ? 'muto' : Math.round(s.vol * 100) + ' per cento'}"></span>`;
function avRateMenu(id, btn, kb) {
  const s = avS(id);
  openMenu(btn, () => [{ h: 'Velocità' }, ...AV_RATES.map((r) => ({ t: avRateT(r), check: s.rate === r, run: () => { s.rate = r; avPaintAll(id); } }))], { keyboard: kb, label: 'Velocità', mark: true });
}
function avVol(id, vol, muted) { const s = avS(id); if (vol !== undefined) s.vol = clamp(vol, 0, 1); if (muted !== undefined) s.muted = muted; else if (vol !== undefined && vol > 0) s.muted = false; avPaintAll(id); }

/* ——— i sottotitoli della visita (il file accanto, .vtt e .srt) ——— */
const AV_SUBS = {
  it: [[2, 6.5, 'Benvenuti alla mostra «Il porto e la luce».'], [7.5, 13, 'Si comincia dalle barche: un olio del 1921.'], [14, 20, 'Arriva dal Museo Rossi, con la sua cassa di allora.'],
    [22, 28, 'Guardate la luce sull\'acqua: è dipinta in un solo pomeriggio.'], [31, 38, 'La cornice è l\'originale, restaurata quest\'anno.'], [42, 48, 'Nella teca, il ritratto di S.: carboncino, 1934.'],
    [50, 57, 'La carta è fragile: la luce qui non supera i cinquanta lux.'], [62, 70, 'Per questo la sala è più buia. Gli occhi si abituano in fretta.'], [82, 88, 'Ecco il porto, ad acquerello, nel 1910.'],
    [90, 97, 'È il punto di vista di chi arriva dal mare.'], [104, 112, 'Ogni opera guarda il porto da un punto diverso.'], [124, 131, 'La mostra è aperta fino al 15 marzo.'], [134, 140, 'Grazie della visita.']],
  en: [[2, 6.5, 'Welcome to the exhibition “The harbour and the light”.'], [7.5, 13, 'We begin with the boats: an oil painting from 1921.'], [14, 20, 'It comes from the Rossi Museum, in its original crate.'],
    [22, 28, 'Look at the light on the water: it was painted in a single afternoon.'], [31, 38, 'The frame is the original one, restored this year.'], [42, 48, 'In the case, the portrait of S.: charcoal, 1934.'],
    [50, 57, 'The paper is fragile: the light here stays under fifty lux.'], [62, 70, 'That is why the room is darker. Your eyes adjust quickly.'], [82, 88, 'Here is the harbour, in watercolour, from 1910.'],
    [90, 97, 'It is the view of someone arriving from the sea.'], [104, 112, 'Every work looks at the harbour from a different spot.'], [124, 131, 'The exhibition is open until 15 March.'], [134, 140, 'Thank you for visiting.']],
};
const avCue = (lang, t) => { const c = lang && AV_SUBS[lang] && AV_SUBS[lang].find((x) => t >= x[0] && t < x[1]); return c ? c[2] : ''; };

/* ——— i fotogrammi: le foto della mostra con un lento Ken Burns; nell'ultimo secondo di una scena entra la seguente.
   I colori qui sono il contenuto del video (il nero della pellicola, la carta del titolo), non l'interfaccia. ——— */
const AV_SCENES = [
  { t0: 0, t1: 40, img: 'img-barche', a: [1.04, 0.42, 0.56], b: [1.18, 0.6, 0.46] },
  { t0: 40, t1: 80, img: 'img-ritratto', a: [1.0, 0.5, 0.3], b: [1.14, 0.5, 0.4] },
  { t0: 80, t1: 120, img: 'img-porto', a: [1.12, 0.32, 0.5], b: [1.02, 0.62, 0.52] },
  { t0: 120, t1: 154, img: 'img-logo', paper: true, a: [0.94, 0.5, 0.5], b: [1.02, 0.5, 0.5] },
];
const AV_PIC = {};
function avPic(id) {
  if (!AV_PIC[id]) { const im = new Image(); im.src = IMG[id].src; im.decode().then(() => { for (const v of avLive) if (v.cv) avDraw(v); }, () => {}); AV_PIC[id] = im; }
  return AV_PIC[id];
}
function avScene(x, W, H, sc, u, alpha) {
  const im = avPic(sc.img); if (!im.complete || !im.naturalWidth) return;
  const e = clamp(u, 0, 1), k = e * e * (3 - 2 * e) * 0.35 + e * 0.65, L = (i) => sc.a[i] + (sc.b[i] - sc.a[i]) * k;
  const iw = im.naturalWidth, ih = im.naturalHeight; x.globalAlpha = alpha;
  if (sc.paper) {
    x.fillStyle = '#f4efe4'; x.fillRect(0, 0, W, H);
    const dw = W * 0.5 * L(0), dh = dw * ih / iw; x.drawImage(im, W / 2 - dw / 2, H / 2 - dh / 2, dw, dh);
  } else {
    const c = Math.max(W / iw, H / ih) * L(0), dw = iw * c, dh = ih * c;
    const dx = clamp(W / 2 - L(1) * dw, W - dw, 0), dy = clamp(H / 2 - L(2) * dh, H - dh, 0);
    x.drawImage(im, dx, dy, dw, dh);
  }
  x.globalAlpha = 1;
}
function avFrameAt(x, W, H, t) {
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  const i = Math.max(0, AV_SCENES.findIndex((s) => t < s.t1)), sc = AV_SCENES[i === -1 ? AV_SCENES.length - 1 : i], nx = AV_SCENES[i + 1];
  avScene(x, W, H, sc, (t - sc.t0) / (sc.t1 - sc.t0), 1);
  if (nx && t > sc.t1 - 1) avScene(x, W, H, nx, 0, t - (sc.t1 - 1));
}
function avDraw(v, t) {
  if (!v.cv || !v.cv.width) return;
  avFrameAt(v.cx, v.cv.width, v.cv.height, t === undefined ? avS(v.id).t : t);
}

/* ——— la vista nel pannello ——— */
const avOf = new WeakMap(), avLive = new Set();
const AV_KEYS = { Spazio: 'Space', M: 'M', F: 'F', C: 'C', J: 'J', L: 'L' };
const avGb = (k, icon, label, key, o = {}) => `<button type="button" class="gb${o.cls ? ' ' + o.cls : ''}" data-avb="${k}"${o.pop ? ` aria-haspopup="${o.pop}" aria-expanded="false"` : ''} aria-label="${label}"${key && AV_KEYS[key] ? ` aria-keyshortcuts="${AV_KEYS[key]}"` : ''} data-tip="${label}${key ? '|' + key : ''}">${ic(icon)}</button>`;
/* i punti citati: i link a un istante nelle note, e i segni messi registrando */
function avMarks(id) {
  const out = [];
  for (const x of Object.keys(N)) {
    const n = N[x]; if (n.gone || n.view) continue;
    for (const h of n.p || []) for (const mm of h.matchAll(/<a [^>]*data-av="([^"]+)"[^>]*data-t="(\d+)"[^>]*data-l="([^"]*)"[^>]*>/g)) if (mm[1] === id) out.push({ t: +mm[2], l: mm[3], note: x });
  }
  (AV[id].flags || []).forEach((t, i) => out.push({ t, l: `Segno ${i + 1}`, note: AV[id].rec && AV[id].rec.note }));
  return out.sort((a, b) => a.t - b.t);
}
function avStageHTML(v) {
  const m = v.m, s = avS(v.id), id = v.id;
  const time = `<span class="avv-time"><b>${avT(s.t)}</b> / ${avT(m.dur || 0)}</span>`;
  if (m.kind === 'audio') {
    const tag = (k) => { const r = (m.tags || []).find((x) => x[0] === k); return r ? r[1] : ''; };
    const title = tag('Titolo') || m.name.replace(/\.[^.]+$/, '');
    const sub = m.rec ? `Registrata il ${m.rec.when} · ${m.codec} · ${m.ch}` : [tag('Autrice'), tag('Album'), tag('Data')].filter(Boolean).join(' · ');
    const mk = avMarks(id);
    return `<div class="ava"><div class="ava-head"><span class="ava-tile" aria-hidden="true">${ic(m.rec ? 'mic' : 'music', 26)}</span><div class="ava-id"><b class="ava-title">${esc(title)}</b><span class="ava-sub">${esc(sub)}</span></div></div>`
      + `<div class="avv-wave" role="slider" tabindex="0" aria-label="Posizione" aria-valuemin="0" aria-valuemax="${m.dur}" aria-valuenow="0" aria-valuetext="${avT(0)} di ${avT(m.dur)}" aria-keyshortcuts="ArrowLeft ArrowRight PageUp PageDown Home End">`
      + '<svg class="avv-w avv-w0" aria-hidden="true"></svg><svg class="avv-w avv-w1" aria-hidden="true"></svg><svg class="avv-w avv-w2" aria-hidden="true"></svg><i class="avv-head" aria-hidden="true"></i><span class="avv-hov" aria-hidden="true" hidden></span>'
      + mk.map((x) => `<button type="button" class="avv-mk" data-avc="mk" data-t="${x.t}" tabindex="-1" aria-label="${avT(x.t)} · ${esc(x.l)}" data-tip="${esc(x.l)}|${avT(x.t)}"></button>`).join('') + '</div>'
      + `<div class="avv-tr">${time}<div class="avv-mid"><button type="button" class="gb avv-skip" data-avc="back" aria-label="Indietro di 10 secondi" aria-keyshortcuts="J" data-tip="Indietro di 10 secondi|J">${ic('av-back')}<span aria-hidden="true">10</span></button>`
      + `<button type="button" class="avv-play" data-avc="play" aria-label="Riproduci" aria-keyshortcuts="Space K">${ic('play', 20)}</button>`
      + `<button type="button" class="gb avv-skip" data-avc="fwd" aria-label="Avanti di 10 secondi" aria-keyshortcuts="L" data-tip="Avanti di 10 secondi|L">${ic('rotate')}<span aria-hidden="true">10</span></button></div>`
      + `<div class="avv-right">${avRateHTML(s)}${avVolHTML(s)}</div></div>`
      + (mk.length ? `<div class="ava-marks"><span class="ava-marks-h">${mk.some((x) => x.l.startsWith('Segno')) && !mk.some((x) => !x.l.startsWith('Segno')) ? 'Segni' : 'Citati nelle note'}</span>`
        + mk.map((x) => `<button type="button" class="ava-mk" data-avc="mk" data-t="${x.t}"${x.note && N[x.note] ? ` data-tip="Nella nota ${esc(N[x.note].t)}"` : ''}><b>${avT(x.t)}</b><span>${esc(x.l)}</span></button>`).join('') + '</div>' : '')
      + '</div>';
  }
  return `<div class="avv-slot"><div class="avv-frame" data-paused="">`
    + '<canvas class="avv-cv" aria-hidden="true"></canvas><div class="avv-cue" hidden><span></span></div>'
    + `<button type="button" class="avv-big" data-avc="play" aria-label="Riproduci" aria-keyshortcuts="Space K">${ic('play', 26)}<span class="avv-big-t" hidden>Rivedi</span></button>`
    + '<div class="avv-ctl"><div class="avv-scrub" role="slider" tabindex="0" aria-label="Posizione" aria-valuemin="0" aria-valuemax="' + m.dur + `" aria-valuenow="0" aria-valuetext="${avT(0)} di ${avT(m.dur)}" aria-keyshortcuts="ArrowLeft ArrowRight PageUp PageDown Home End">`
    + '<i class="avv-track" aria-hidden="true"><i class="avv-hovf"></i><i class="avv-fill"></i></i><i class="avv-knob" aria-hidden="true"></i><span class="avv-prev" aria-hidden="true" hidden><canvas width="160" height="90"></canvas><span></span></span></div>'
    + `<div class="avv-row"><button type="button" class="gb avv-pp" data-avc="play" aria-label="Riproduci" aria-keyshortcuts="Space K" data-tip="Riproduci|Spazio">${ic('play')}</button>${avVolHTML(s)}${time}<span class="grow"></span>`
    + (m.subs ? `<button type="button" class="gb" data-avc="cc" aria-pressed="false" aria-label="Sottotitoli" aria-keyshortcuts="C" data-tip="Sottotitoli|C">${ic('cc')}</button>` : '')
    + `${avRateHTML(s)}<button type="button" class="gb" data-avc="fs" aria-label="A tutto schermo" aria-keyshortcuts="F" data-tip="A tutto schermo|F">${ic('fullscreen')}</button></div></div></div></div>`;
}
function avMake(p, id) {
  const m = AV[id], el = document.createElement('div');
  el.className = 'avv'; el.dataset.kind = m.kind;
  if (m.kind === 'video') for (const sc of AV_SCENES) avPic(sc.img);   /* l'anteprima della barra le chiede subito */
  el.innerHTML = `<div class="gbar avv-bar" role="toolbar" aria-label="${m.kind === 'video' ? 'Video' : 'Audio'}"><span class="imv-meta">${esc(avMeta(id))}</span><span class="grow"></span>`
    + avGb('link', 'link', 'Copia il link a questo punto', '') + avGb('more', 'more', 'Altro', '', { pop: 'menu' }) + '</div>'
    + `<div class="avv-body" data-status="loading"><div class="avv-stage" role="group" aria-label="${esc(m.name)}">${avOk(id) ? avStageHTML({ m, id }) : ''}</div><div class="pdv-state imv-state" hidden></div><span class="sr" aria-live="polite"></span></div>`;
  const v = { id, m, p, host: el, bar: $('.avv-bar', el), body: $('.avv-body', el), stage: $('.avv-stage', el), state: $('.imv-state', el), live: $('.sr', el), on: false, loaded: false, status: 'loading', seq: 0, w: 0, sec: -1 };
  v.wave = $('.avv-wave', el); v.frame = $('.avv-frame', el); v.slot = $('.avv-slot', el); v.scrub = $('.avv-scrub', el);
  v.cv = $('.avv-cv', el); v.cx = v.cv && v.cv.getContext('2d');
  v.ro = new ResizeObserver(() => avSized(v));
  el.addEventListener('click', (e) => avClick(v, e));
  el.addEventListener('keydown', (e) => { if (avKey(v, e)) { e.preventDefault(); e.stopPropagation(); } });
  el.addEventListener('input', (e) => { if (e.target.classList.contains('avv-vr')) avVol(id, e.target.value / 100); });
  el.addEventListener('contextmenu', (e) => { if (e.target.closest('.avv-bar')) return; e.preventDefault(); avMenu(v, null, { x: e.clientX, y: e.clientY }); });
  v.state.addEventListener('click', (e) => { const b = e.target.closest('[data-av-do]'); if (b) avAct(v, b.dataset.avDo); });
  if (v.wave) avWaveWire(v, v.wave);
  if (v.scrub) avWaveWire(v, v.scrub);
  if (v.frame) avFrameWire(v);
  return v;
}
function avMount(p, id) {
  let mm = avOf.get(p); if (!mm) avOf.set(p, (mm = new Map()));
  let v = mm.get(id); if (!v) mm.set(id, (v = avMake(p, id)));
  if (p.img) { imvOff(p.img); p.img = null; }   /* dalla foto al suono nello stesso pannello */
  if (p.av && p.av !== v) avOff(p.av);
  p.av = v; avOn(v); return v.host;
}
function avLeave(p) { if (p.av) { avOff(p.av); p.av = null; } }
function avDrop(p, id) {
  const mm = avOf.get(p); if (!mm) return;
  for (const [k, v] of mm) if (id === undefined || k === id) { avOff(v); if (p.av === v) p.av = null; mm.delete(k); }
}
function avOn(v) {
  if (v.on) return; v.on = true; avLive.add(v); v.ro.observe(v.stage);
  if (!v.loaded) { v.loaded = true; avLoad(v); }
  requestAnimationFrame(() => { if (v.on) { avSized(v); avPaint(v); avFocus(v); } });
}
function avOff(v) {
  if (!v.on) return; v.on = false; avLive.delete(v); v.ro.disconnect(); clearTimeout(v.idleT); clearTimeout(v.waitT);
  if (AV_FS && AV_FS.v === v) avFsExit(true);
}
/* il file si apre: dopo 120 ms senza risposta, la sagoma; poi il lettore, oppure l'avviso col suo perché */
function avLoad(v) {
  const seq = ++v.seq; avState(v, 'loading'); clearTimeout(v.waitT);
  v.waitT = setTimeout(() => { if (seq === v.seq && v.status === 'loading') avState(v, 'wait'); }, 120 * SLOW);
  if (AV_HOLD.has(v.id)) return;
  setTimeout(() => { if (seq !== v.seq) return; clearTimeout(v.waitT); avState(v, v.m.fail ? 'codec' : v.m.empty ? 'empty' : 'ready'); }, 60);
}
function avRelease(id) { AV_HOLD.delete(id); for (const v of avLive) if (v.id === id && v.status !== 'ready') avLoad(v); }
function avState(v, st) {
  const m = v.m, box = v.state, was = v.status;
  v.status = st; v.body.dataset.status = st === 'wait' ? 'loading' : st;
  if (st === 'loading' || st === 'ready') { box.hidden = true; box.replaceChildren(); if (st === 'ready') { avSized(v); avPaint(v); if (was === 'wait') fadeIn(v.stage); avFocus(v); } }
  else if (st === 'wait') {
    box.hidden = false;
    box.innerHTML = `<div class="imv-wait"><i class="imv-skel avv-skel" data-kind="${m.kind}"></i><span class="imv-wait-t"><i></i><span>Apro «${esc(m.name)}»…</span></span></div>`;
    fadeIn(box.firstElementChild);
  } else {
    const codec = st === 'codec';
    box.hidden = false;
    box.innerHTML = `<div class="pdv-fail imv-fail" data-kind="${st}">${ic(codec ? 'video' : m.kind === 'video' ? 'video' : 'music', 22)}`
      + (codec ? `<b>Fub non sa ancora riprodurre i video ${esc(m.codec.replace(/^Apple /, '').replace(/ \d+$/, ''))}.</b><p class="imv-why">Il file è intatto: è il formato delle cineprese, che il sistema non decodifica. Aprilo con un'altra app, oppure esportalo in MP4 da lì.</p><span>${esc(m.fmt)} · ${esc(m.codec)} · ${avSize(m.kb)}</span>`
        : `<b>Il file è vuoto.</b><p class="imv-why">Non contiene suoni: forse la registrazione si è fermata prima di cominciare.</p><span>${esc(m.fmt)} · ${avSize(m.kb)}</span>`)
      /* il file vuoto non si apre meglio altrove: resta solo il posto, dove la persona decide che farne */
      + `<div class="imv-acts">${codec ? `<button type="button" class="pbtn primary" data-av-do="open-with">${ic('open-with')}Apri con un'altra app</button>` : ''}`
      + `<button type="button" class="pbtn${codec ? '' : ' primary'}" data-av-do="reveal">${ic('reveal')}Mostra nell'albero</button></div></div>`;
    enter(box.firstElementChild, 6); avFocus(v);
  }
  avBarPaint(v);
}
/* il pannello a fuoco che apre il file dà il fuoco al lettore (Spazio fa partire), o al primo rimedio dell'avviso;
   mai se la persona sta già scrivendo o usando qualcos'altro */
function avFocus(v) {
  if (!v.on || !v.p || FOCUS !== v.p || (document.activeElement && document.activeElement !== document.body)) return;
  const to = v.status === 'ready' ? $('[data-avc="play"]', v.stage) : $('button.primary', v.state) || $('button', v.state);
  if (to) to.focus({ preventScroll: true });
}
function avAct(v, k) {
  if (k === 'open-with') owMenu($('[data-av-do="open-with"]', v.state), v.m, v.m.kind === 'audio' ? 'audio' : 'video', { box: v.stage || v.body });
  else if (k === 'reveal') { if (AV_FS) avFsExit(); reveal(v.id); }
}
function avBarPaint(v) {
  const ok = v.status === 'ready', b = $('[data-avb="link"]', v.bar);
  if (b) { if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
}
const avSay = (v, t) => { v.live.textContent = t; };

/* la misura: l'onda segue la larghezza (una barra ogni 4 px), il video sta nel palco a 16:9 */
function avSized(v) {
  if (!v.on || v.status !== 'ready') return;
  if (v.wave) {
    const W = Math.round(v.wave.clientWidth), H = Math.round(v.wave.clientHeight); if (!W || !H) return;
    if (W === v.w && H === v.h) return; v.w = W; v.h = H;
    const n = Math.max(24, Math.floor(W / 4)), d = avWavePath(avBars(v.id, n), W, H, W / n);
    for (const svg of $$('.avv-w', v.wave)) { svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = `<path d="${d}"/>`; }
    for (const b of $$('.avv-mk', v.wave)) b.style.setProperty('--x', (+b.dataset.t / v.m.dur).toFixed(5));
  }
  if (v.frame) avFit(v);
}
function avFit(v) {
  const fs = AV_FS && AV_FS.v === v, box = fs ? AV_FS.box : v.stage, pad = fs ? 0 : 16;
  const W = box.clientWidth - pad * 2, H = box.clientHeight - pad * 2; if (W <= 0 || H <= 0) return;
  const w = Math.floor(Math.min(W, H * 16 / 9)), h = Math.floor(w * 9 / 16);
  v.frame.style.setProperty('--avv-w', `${w}px`); v.frame.style.setProperty('--avv-h', `${h}px`);
  const dpr = Math.min(2, devicePixelRatio || 1), cw = Math.round(w * dpr), ch = Math.round(h * dpr);
  if (v.cv.width !== cw || v.cv.height !== ch) { v.cv.width = cw; v.cv.height = ch; }
  if (w < 420) v.frame.dataset.narrow = ''; else delete v.frame.dataset.narrow;
  avDraw(v);
}
/* il dipinto: durante la riproduzione solo ciò che dipende dal tempo */
function avPaint(v, tick) {
  if (v.status !== 'ready') return;
  const s = avS(v.id), m = v.m, f = m.dur ? s.t / m.dur : 0, sec = Math.floor(s.t);
  for (const sl of [v.wave, v.scrub]) if (sl) sl.style.setProperty('--av-f', f.toFixed(5));
  if (sec !== v.sec || !tick) {
    v.sec = sec;
    for (const sl of [v.wave, v.scrub]) if (sl) { sl.setAttribute('aria-valuenow', String(sec)); sl.setAttribute('aria-valuetext', `${avT(sec)} di ${avT(m.dur)}`); }
    for (const b of $$('.avv-time b', v.host)) b.textContent = avT(sec);
  }
  if (v.cv) { avDraw(v); const c = $('.avv-cue', v.frame), txt = avCue(s.cc, s.t); if (c.hidden === !!txt || c.firstChild.textContent !== txt) { c.hidden = !txt; c.firstChild.textContent = txt; } }
  if (tick) return;
  const lab = s.on ? 'Pausa' : s.ended ? 'Rivedi' : 'Riproduci';
  for (const b of $$('[data-avc="play"]', v.host)) {
    const big = b.classList.contains('avv-big'), want = s.on ? 'pause' : 'play';
    if (b.dataset.ico !== want) { b.dataset.ico = want; b.firstElementChild.outerHTML = ic(want, big ? 26 : b.classList.contains('avv-play') ? 20 : 16); }
    b.setAttribute('aria-label', lab); if (b.dataset.tip) b.dataset.tip = `${lab}|Spazio`;
  }
  if (v.frame) {
    if (s.on) delete v.frame.dataset.paused; else v.frame.dataset.paused = '';
    const big = $('.avv-big', v.frame); $('.avv-big-t', big).hidden = !s.ended; big.dataset.ended = s.ended ? '' : undefined; if (!s.ended) delete big.dataset.ended;
    if (!s.on) { clearTimeout(v.idleT); delete v.frame.dataset.idle; } else avWake(v);
    const cc = $('[data-avc="cc"]', v.frame); if (cc) { cc.setAttribute('aria-pressed', String(!!s.cc)); cc.dataset.tip = s.cc ? `Sottotitoli: ${m.subs.find((x) => x[0] === s.cc)[1]}|C` : 'Sottotitoli|C'; }
  }
  for (const b of $$('.avv-rate', v.host)) { b.textContent = avRateT(s.rate); b.setAttribute('aria-label', `Velocità: ${avRateT(s.rate)}`); }
  for (const b of $$('[data-avc="mute"]', v.host)) { b.firstElementChild.outerHTML = ic(avVolIcon(s)); b.setAttribute('aria-pressed', String(s.muted)); const t = s.muted ? 'Riattiva l\'audio' : 'Disattiva l\'audio'; b.setAttribute('aria-label', t); b.dataset.tip = `${t}|M`; }
  for (const r of $$('.avv-vr', v.host)) { const val = s.muted ? 0 : Math.round(s.vol * 100); if (document.activeElement !== r) r.value = String(val); r.style.setProperty('--v', `${val}%`); r.setAttribute('aria-valuetext', s.muted ? 'muto' : `${val} per cento`); }
  v.host.dataset.playing = s.on ? '' : undefined; if (!s.on) delete v.host.dataset.playing;
}

/* ——— le barre della posizione (l'onda e la riga del video): passaggio, clic, trascinamento ——— */
function avWaveWire(v, el) {
  const frac = (e) => { const r = el.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const hov = (e) => {
    const f = frac(e), t = f * v.m.dur;
    el.style.setProperty('--av-h', f.toFixed(5)); el.dataset.hover = '';
    const tip = $('.avv-hov', el); if (tip) { tip.hidden = false; tip.textContent = avT(t); tip.style.setProperty('--x', f.toFixed(5)); }
    const pv = $('.avv-prev', el);
    if (pv) { pv.hidden = false; pv.style.setProperty('--x', f.toFixed(5)); pv.lastElementChild.textContent = avT(t); const c = pv.firstElementChild; avFrameAt(c.getContext('2d'), c.width, c.height, t); }
  };
  const out = () => { delete el.dataset.hover; for (const x of $$('.avv-hov, .avv-prev', el)) x.hidden = true; };
  el.addEventListener('pointermove', (e) => { if (v.status === 'ready') hov(e); });
  el.addEventListener('pointerleave', () => { if (!el.dataset.drag) out(); });
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || v.status !== 'ready' || e.target.closest('.avv-mk')) return;
    e.preventDefault(); el.focus({ preventScroll: true }); el.setPointerCapture(e.pointerId); el.dataset.drag = '';
    avSeek(v.id, frac(e) * v.m.dur); hov(e);
    const mv = (ev) => { avSeek(v.id, frac(ev) * v.m.dur); hov(ev); };
    const up = () => { delete el.dataset.drag; el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); if (!el.matches(':hover')) out(); avSay(v, `${avT(avS(v.id).t)} di ${avT(v.m.dur)}`); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
}
/* il video: un clic sull'immagine fa partire o ferma, il doppio clic va a tutto schermo; fermi i comandi restano,
   in riproduzione spariscono dopo 2 s senza movimenti (e tornano col puntatore o col fuoco) */
function avFrameWire(v) {
  const f = v.frame;
  f.addEventListener('pointermove', () => avWake(v));
  f.addEventListener('focusin', () => avWake(v));
  f.addEventListener('click', (e) => { if (e.target === v.cv || e.target === f) { avToggle(v.id); avWake(v); } });
  f.addEventListener('dblclick', (e) => { if (e.target === v.cv || e.target === f) { if (AV_FS) avFsExit(); else avFsEnter(v); } });
}
/* chi usa la tastiera tiene i comandi finché il fuoco è lì (il fuoco non si nasconde); dopo un clic si ritirano.
   Il modo si segue a mano: :focus-visible resta acceso anche dopo un clic, se prima il fuoco era venuto dal codice */
let avKbd = false;
document.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey) avKbd = true; }, true);
document.addEventListener('pointerdown', () => { avKbd = false; }, true);
function avWake(v) {
  if (!v.frame) return; delete v.frame.dataset.idle; clearTimeout(v.idleT);
  if (!avS(v.id).on) return;
  v.idleT = setTimeout(() => { if (avS(v.id).on && !(avKbd && v.frame.matches(':focus-within')) && !$('.avv-ctl', v.frame).matches(':hover')) v.frame.dataset.idle = ''; }, 2000);
}

/* ——— i clic dei comandi ——— */
function avClick(v, e) {
  const b = e.target.closest('[data-avb], [data-avc]'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
  const k = b.dataset.avb || b.dataset.avc, id = v.id, s = avS(id);
  if (k === 'more') return avMenu(v, b, null, e.detail === 0);
  if (k === 'link') return avCopy(avLinkAt(id, s.t), 'Link a questo punto copiato');
  if (v.status !== 'ready') return;
  if (k === 'play') avToggle(id);
  else if (k === 'back') avSeek(id, s.t - 10);
  else if (k === 'fwd') avSeek(id, s.t + 10);
  else if (k === 'mk') { avSeek(id, +b.dataset.t); avPlay(id); }
  else if (k === 'rate') avRateMenu(id, b, e.detail === 0);
  else if (k === 'mute') avVol(id, undefined, !s.muted);
  else if (k === 'cc') { s.cc = s.cc ? null : v.m.subs[0][0]; avPaintAll(id); avSay(v, s.cc ? `Sottotitoli: ${v.m.subs[0][1]}` : 'Sottotitoli spenti'); }
  else if (k === 'fs') { if (AV_FS) avFsExit(); else avFsEnter(v); }
}
function avMenuItems(v) {
  const id = v.id, s = avS(id), ok = v.status === 'ready', m = v.m;
  return [
    { t: s.on ? 'Pausa' : 'Riproduci', i: s.on ? 'pause' : 'play', hint: 'Spazio', off: !ok, run: () => avToggle(id) },
    { t: 'Copia il link a questo punto', d: ok ? avT(s.t) : '', i: 'link', off: !ok, run: () => avCopy(avLinkAt(id, s.t), 'Link a questo punto copiato') },
    { t: 'Copia il collegamento', i: 'copy', run: () => avCopy(avLink(id), 'Collegamento copiato') },
    ...(m.subs && ok ? ['-', { h: 'Sottotitoli' }, { t: 'Nessuno', check: !s.cc, run: () => { s.cc = null; avPaintAll(id); } }, ...m.subs.map(([k, l]) => ({ t: l, d: k === 'it' ? 'accanto, .vtt' : 'accanto, .srt', check: s.cc === k, run: () => { s.cc = k; avPaintAll(id); } }))] : []),
    ...(m.kind === 'video' && ok ? ['-', AV_FS ? { t: 'Esci da tutto schermo', i: 'fs-exit', hint: 'Esc', run: () => avFsExit() } : { t: 'A tutto schermo', i: 'fullscreen', hint: 'F', run: () => avFsEnter(v) }] : []),
    '-',
    { t: 'Apri con un\'altra app', i: 'open-with', run: () => avAct(v, 'open-with') },
    { t: 'Mostra nell\'albero', i: 'reveal', run: () => avAct(v, 'reveal') },
  ];
}
function avMenu(v, btn, at, kb) {
  if (!btn && !at) { const r = (v.frame || v.stage).getBoundingClientRect(); at = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  openMenu(btn, () => avMenuItems(v), { at: btn ? undefined : at, keyboard: kb, label: v.m.kind === 'video' ? 'Video' : 'Audio', mark: !!btn });
}

/* ——— i tasti: Spazio e K, J e L (10 s), le frecce (5 s), M muto, F tutto schermo, C sottotitoli, < > velocità,
   le cifre (0 = inizio, 5 = metà). Un bottone tiene Spazio e Invio, il volume tiene le sue frecce. ——— */
function avKey(v, e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  const k = e.key, t = e.target, id = v.id, s = avS(id), m = v.m;
  if ((e.shiftKey && k === 'F10') || k === 'ContextMenu') { avMenu(v, null, null, true); return true; }
  if (k === 'Escape' && AV_FS && AV_FS.v === v) { avFsExit(); return true; }
  if (v.status !== 'ready') return false;
  const onBtn = t.closest && t.closest('button'), onRange = t.classList && t.classList.contains('avv-vr'), onSlider = t.getAttribute && t.getAttribute('role') === 'slider';
  if (onBtn && (k === ' ' || k === 'Enter')) return false;
  if (onRange && k.startsWith('Arrow')) return false;
  const lk = k.length === 1 ? k.toLowerCase() : k;
  if (lk === ' ' || lk === 'k') { avToggle(id); return true; }
  if (lk === 'j') { avSeek(id, s.t - 10); return true; }
  if (lk === 'l') { avSeek(id, s.t + 10); return true; }
  if (k === 'ArrowLeft' || (onSlider && k === 'ArrowDown')) { avSeek(id, s.t - 5); return true; }
  if (k === 'ArrowRight' || (onSlider && k === 'ArrowUp')) { avSeek(id, s.t + 5); return true; }
  if (k === 'ArrowUp' || k === 'ArrowDown') { avVol(id, (s.muted ? 0 : s.vol) + (k === 'ArrowUp' ? 0.05 : -0.05)); avSay(v, `Volume ${Math.round(avS(id).vol * 100)} per cento`); return true; }
  if (onSlider && (k === 'PageUp' || k === 'PageDown')) { avSeek(id, s.t + (k === 'PageUp' ? 60 : -60)); return true; }
  if (k === 'Home') { avSeek(id, 0); return true; }
  if (k === 'End') { avSeek(id, m.dur); return true; }
  if (lk === 'm') { avVol(id, undefined, !s.muted); avSay(v, avS(id).muted ? 'Audio disattivato' : 'Audio riattivato'); return true; }
  if (lk === 'f' && m.kind === 'video') { if (AV_FS) avFsExit(); else avFsEnter(v); return true; }
  if (lk === 'c' && m.subs) { s.cc = s.cc ? null : m.subs[0][0]; avPaintAll(id); avSay(v, s.cc ? `Sottotitoli: ${m.subs[0][1]}` : 'Sottotitoli spenti'); return true; }
  if (k === '<' || k === '>') { const i = AV_RATES.indexOf(s.rate); s.rate = AV_RATES[clamp(i + (k === '>' ? 1 : -1), 0, AV_RATES.length - 1)]; avPaintAll(id); avSay(v, `Velocità ${avRateT(s.rate)}`); return true; }
  if (/^[0-9]$/.test(k)) { avSeek(id, m.dur * (+k) / 10); return true; }
  return false;
}

/* ——— il tutto schermo: la cornice del video si sposta in un dialogo sopra la finestra, con un FLIP ——— */
let AV_FS = null;
function avFsEnter(v) {
  if (AV_FS || !v.frame || v.status !== 'ready') return;
  closeMenu(); hideTip();
  const fr = v.frame, a = fr.getBoundingClientRect(), box = document.createElement('div');
  box.className = 'avv-fs'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', `${v.m.name}, a tutto schermo`);
  app.append(box); box.append(fr); app.dataset.avFs = '';
  AV_FS = { v, box, back: document.activeElement };
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { const l = $$('button:not([hidden]), input, [role="slider"]', box).filter((x) => x.offsetParent); const i = l.indexOf(document.activeElement); if (l.length) { e.preventDefault(); l[(i + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus(); } return; }
    if (avKey(v, e)) { e.preventDefault(); e.stopPropagation(); }
  });
  box.addEventListener('click', (e) => avClick(v, e));
  box.addEventListener('input', (e) => { if (e.target.classList.contains('avv-vr')) avVol(v.id, e.target.value / 100); });
  box.addEventListener('contextmenu', (e) => { e.preventDefault(); avMenu(v, null, { x: e.clientX, y: e.clientY }); });
  v.ro.observe(box); avFit(v); avFsButton(v, true);
  const b = fr.getBoundingClientRect();
  tween(box, [{ backgroundColor: 'transparent' }, {}], 200);
  spring(fr, 'soft', (k) => ({ transformOrigin: '0 0', transform: `translate(${(a.left - b.left) * (1 - k)}px, ${(a.top - b.top) * (1 - k)}px) scale(${1 + (a.width / b.width - 1) * (1 - k)})` }));
  $('[data-avc="fs"]', fr).focus({ preventScroll: true }); avWake(v);
}
function avFsExit(now) {
  if (!AV_FS) return;
  const { v, box } = AV_FS, fr = v.frame, a = fr.getBoundingClientRect();
  AV_FS = null; delete app.dataset.avFs; v.ro.unobserve(box);
  v.slot.append(fr); avFit(v); avFsButton(v, false);
  if (now) { box.remove(); return; }
  const b = fr.getBoundingClientRect();
  spring(fr, 'soft', (k) => ({ transformOrigin: '0 0', transform: `translate(${(a.left - b.left) * (1 - k)}px, ${(a.top - b.top) * (1 - k)}px) scale(${1 + (a.width / b.width - 1) * (1 - k)})` }));
  done(tween(box, [{}, { opacity: 0 }], 160, undefined, { fill: 'forwards' }), () => box.remove());
  const fsb = $('[data-avc="fs"]', fr); if (fsb && v.on) fsb.focus({ preventScroll: true });
}
function avFsButton(v, on) {
  const b = $('[data-avc="fs"]', v.frame); if (!b) return;
  const t = on ? 'Esci da tutto schermo' : 'A tutto schermo';
  b.firstElementChild.outerHTML = ic(on ? 'fs-exit' : 'fullscreen'); b.setAttribute('aria-label', t); b.dataset.tip = `${t}|${on ? 'Esc' : 'F'}`;
}

/* ——— il pannello: i suggerimenti in fondo, la miniatura dello scambiatore ——— */
const avHints = (p) => (AV[p.active].kind === 'video' ? '<kbd>Spazio</kbd> avvia · <kbd>←</kbd> <kbd>→</kbd> 5 s · <kbd>J</kbd> <kbd>L</kbd> 10 s · <kbd>F</kbd> tutto schermo · <kbd>C</kbd> sottotitoli · <kbd>M</kbd> muto'
  : '<kbd>Spazio</kbd> avvia · <kbd>←</kbd> <kbd>→</kbd> 5 s · <kbd>J</kbd> <kbd>L</kbd> 10 s · <kbd>&lt;</kbd> <kbd>&gt;</kbd> velocità · <kbd>M</kbd> muto');
function avSwThumb(id) {
  const m = AV[id];
  if (m.kind === 'video' && avOk(id)) return `<div class="sw-img avv-swv"><img src="${IMG['img-barche'].src}" alt="" draggable="false"><i aria-hidden="true">${ic('play')}</i></div>`;
  if (m.kind === 'audio' && avOk(id)) { const d = avWavePath(avBars(id, 40), 160, 60, 4); return `<div class="sw-img avv-swa"><svg viewBox="0 0 160 60" aria-hidden="true"><path d="${d}"/></svg></div>`; }
  return `<div class="sw-img" data-none>${ic(m.kind === 'video' ? 'video' : 'music', 26)}</div>`;
}

/* ——— la barra destra: Dettagli e Nelle note ——— */
function avBoxBody(v, p) {
  const id = p.active, m = AV[id], kv = (k, t, val, cls = '') => `<div class="tree-row quiet xl-kv imv-kv${cls}" data-k="img-info-${k}"><span class="row-name">${esc(t)}</span><span class="row-count">${val}</span></div>`;
  if (v === 'img-dove') {
    const rows = [];
    for (const x of Object.keys(N)) {
      const n = N[x]; if (n.gone || n.view) continue;
      const at = []; let fig = n.fig === id;
      for (const h of n.p || []) for (const mm of h.matchAll(/data-av="([^"]+)"[^>]*data-t="(\d+)"/g)) if (mm[1] === id) at.push(+mm[2]);
      for (const e of n.extra || []) if (e.t === 'av' && e.av === id) { fig = true; (AV[id].flags || []).forEach((t) => at.push(t)); }
      if (x === LIVE_ID && typeof win !== 'undefined' && $(`#blocks .avf[data-av="${id}"]`, win)) fig = true;
      if (fig || at.length) rows.push([x, [fig ? 'Incorporato' : '', at.length ? at.sort((a, b) => a - b).map(avT).join(' · ') : ''].filter(Boolean).join(' · ')]);
    }
    if (!rows.length) return [0, vuoto('img-dove-0', 'Ancora in nessuna nota.', `Scrivi <code>${esc(avLink(id))}</code> in una nota, oppure copia il link a un punto dal menu ⋯.`)];
    return [rows.length, rows.map(([x, small]) => `<div class="tree-row two" data-k="img-dove-${x}" data-nid="${x}" role="link" tabindex="0">${rowIcon(x)}<span class="row-two"><b>${esc(N[x].t)}</b><small>${esc(small)}</small></span></div>`).join('')];
  }
  let h = subHead('img-info', 'file', 'File') + kv('f', 'Formato', esc(m.fmt));
  if (m.codec) h += kv('cod', 'Codifica', esc(m.codec));
  if (m.dur) h += kv('dur', 'Durata', avT(m.dur));
  if (m.w) h += kv('m', 'Misure', `${m.w} × ${m.h}${m.fps ? ` · ${m.fps} fps` : ''}`);
  if (m.rate) h += kv('hz', 'Frequenza', `${esc(m.rate)} · ${esc(m.ch)}`);
  if (m.br) h += kv('br', 'Bit rate', esc(m.br));
  h += kv('p', 'Peso', avSize(m.kb)) + kv('c', 'Cartella', esc((N[id].path || []).join(' › ') || 'Vault'));
  if (m.fail || m.empty) return ['', h + `<p class="imv-side-note">${m.fail ? 'Il sistema non decodifica questa codifica: i dati vengono dall\'intestazione del file.' : 'Il file non contiene dati: nessuna traccia da leggere.'}</p>`];
  if (m.rec) {
    h += subHead('img-info', 'rec', 'Registrazione') + kv('rw', 'Registrata', esc(m.rec.when));
    h += kv('rs', 'Segni', m.flags && m.flags.length ? m.flags.map(avT).join(' · ') : 'nessuno');
    if (m.rec.note && N[m.rec.note]) h += kv('rn', 'Nella nota', esc(N[m.rec.note].t));
  } else if (m.tags) {
    h += subHead('img-info', 'tag', 'Tag') + m.tags.map(([k, val], i) => kv(`t${i}`, k, esc(val))).join('');
    h += '<p class="imv-side-note">Sono scritti nel file; qui si leggono soltanto.</p>';
  }
  if (m.subs) {
    h += subHead('img-info', 'subs', 'Sottotitoli', m.subs.length) + m.subs.map(([k, l, f]) => kv(`s-${k}`, l, esc(f))).join('');
    h += '<p class="imv-side-note">Fub li trova accanto al video, con lo stesso nome.</p>';
  }
  return ['', h];
}

/* ——— la figura nella nota: l'audio suona lì, il video è una locandina che si apre accanto ——— */
function avFigInner(id, o = {}) {
  const m = AV[id], s = avS(id);
  if (m.kind === 'video') {
    if (!avOk(id)) return `<span class="imv-fig-miss">${ic('video')}${esc(m.name)}: Fub non sa ancora riprodurre questo video.</span>`;
    return `<button type="button" class="avf-poster" data-avf="side-play" aria-label="Guarda «${esc(m.name)}» accanto"><img src="${IMG['img-barche'].src}" alt="" draggable="false"><i class="avf-pp" aria-hidden="true">${ic('play', 20)}</i><span class="avf-dur">${avT(m.dur)}</span></button>`
      + `<figcaption class="avf-cap">${ic('video')}<span>${esc(m.name)}</span><small>${esc(m.fmt)} · ${m.w} × ${m.h}${m.subs ? ' · sottotitoli' : ''}</small></figcaption>`;
  }
  if (!avOk(id)) return `<span class="imv-fig-miss">${ic('music')}${esc(m.name)}: il file è vuoto.</span>`;
  const d = avWavePath(avBars(id, 96), 384, 32, 4), f = m.dur ? s.t / m.dur : 0;
  const marks = o.marks || [];
  return `<button type="button" class="avf-play" data-avf="play" aria-label="${s.on ? 'Pausa' : 'Riproduci'} «${esc(m.name)}»" data-ico="${s.on ? 'pause' : 'play'}">${ic(s.on ? 'pause' : 'play', 18)}</button>`
    + `<div class="avf-main"><div class="avf-top"><span class="avf-name">${esc(m.name)}</span><span class="avf-time"><b>${avT(s.t)}</b> / ${avT(m.dur)}</span></div>`
    + `<div class="avf-wave" role="slider" tabindex="0" aria-label="Posizione in «${esc(m.name)}»" aria-valuemin="0" aria-valuemax="${m.dur}" aria-valuenow="${Math.floor(s.t)}" aria-valuetext="${avT(s.t)} di ${avT(m.dur)}" data-f="${f.toFixed(5)}">`
    + `<svg class="avf-w0" viewBox="0 0 384 32" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg><svg class="avf-w2" viewBox="0 0 384 32" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg></div></div>`
    + `<button type="button" class="gb avf-side" data-avf="side" aria-label="Apri accanto" data-tip="Apri accanto">${ic('split')}</button>`
    + (marks.length ? `<div class="avf-marks">${marks.map((t, i) => `<button type="button" class="avf-mk" data-avf="mk" data-t="${t}">${ic('flag')}<b>${avT(t)}</b><span>Segno ${i + 1}</span></button>`).join('')}</div>` : '');
}
function avFigBlk(id, o = {}) {
  const m = AV[id]; if (!m) return '';
  return `<div class="blk" data-t="av" data-av="${id}"${o.got ? ' data-got' : ''}><div class="bc"><figure class="avf" data-av="${id}" data-kind="${m.kind}">${avFigInner(id, { marks: o.got ? m.flags : null })}</figure></div></div>`;
}
/* le figure nascono in HTML: la parte suonata la mettono qui, appena il foglio le mostra */
function avFigPaint(f, id, tick) {
  const w = $('.avf-wave', f); if (!w) return;
  const s = avS(id), m = AV[id], sec = Math.floor(s.t);
  w.style.setProperty('--av-f', (m.dur ? s.t / m.dur : 0).toFixed(5));
  const b = $('.avf-time b', f); if (b && b.textContent !== avT(sec)) { b.textContent = avT(sec); w.setAttribute('aria-valuenow', String(sec)); w.setAttribute('aria-valuetext', `${avT(sec)} di ${avT(m.dur)}`); }
  if (tick) return;
  const pb = $('.avf-play', f), want = s.on ? 'pause' : 'play';
  if (pb && pb.dataset.ico !== want) { pb.dataset.ico = want; pb.firstElementChild.outerHTML = ic(want, 18); pb.setAttribute('aria-label', `${s.on ? 'Pausa' : 'Riproduci'} «${m.name}»`); }
  f.dataset.playing = s.on ? '' : undefined; if (!s.on) delete f.dataset.playing;
}
new MutationObserver((recs) => {
  for (const r of recs) for (const n of r.addedNodes) {
    if (n.nodeType !== 1) continue;
    for (const w of n.matches('.avf-wave[data-f]') ? [n] : n.querySelectorAll('.avf-wave[data-f]')) { w.style.setProperty('--av-f', w.dataset.f); w.removeAttribute('data-f'); }
  }
}).observe(document.body, { childList: true, subtree: true });

/* il salto a un istante: la vista aperta e in vista, se no la figura in vista, se no il file si apre accanto */
function avJump(id, t, from) {
  const v = [...avLive].find((x) => x.id === id && avShown(x.host) && x.status === 'ready');
  if (t !== null && t !== undefined) avSeek(id, t);
  if (v) { avPlay(id); if (v.p && FOCUS !== v.p) focusPane(v.p, false); return; }
  if (AV[id].kind === 'audio' && $$(`.avf[data-av="${id}"]`).some(avShown)) { avPlay(id); return; }
  openBeside(id, from); avPlay(id);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('.avf [data-avf], a.av-at, a.av-file'); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const f = t.closest('.avf'), id = f ? f.dataset.av : t.dataset.av, from = PANES.find((p) => p.el.contains(t)) || FOCUS;
  if (!AV[id] || !N[id] || N[id].gone) { toast('Il file non c\'è più nel vault.'); return; }
  const k = t.dataset.avf;
  if (k === 'play') avToggle(id);
  else if (k === 'side') openBeside(id, from);
  else if (k === 'side-play') { openBeside(id, from); avPlay(id); }
  else if (k === 'mk') { avSeek(id, +t.dataset.t); avPlay(id); }
  else if (t.matches('a.av-at')) avJump(id, +t.dataset.t, from);
  else if (e.ctrlKey || e.metaKey) openBeside(id, from); else show(id, { pane: from });
}, true);
document.addEventListener('pointerdown', (e) => {
  const w = e.target.closest && e.target.closest('.avf-wave'); if (!w || e.button !== 0) return;
  const id = w.closest('.avf').dataset.av; e.preventDefault(); e.stopPropagation(); w.focus({ preventScroll: true });
  const at = (ev) => { const r = w.getBoundingClientRect(); avSeek(id, clamp((ev.clientX - r.left) / r.width, 0, 1) * AV[id].dur); };
  at(e); w.setPointerCapture(e.pointerId);
  const up = () => { w.removeEventListener('pointermove', at); w.removeEventListener('pointerup', up); w.removeEventListener('pointercancel', up); };
  w.addEventListener('pointermove', at); w.addEventListener('pointerup', up); w.addEventListener('pointercancel', up);
}, true);
document.addEventListener('keydown', (e) => {
  const w = e.target.closest && e.target.closest('.avf-wave'); if (!w || e.ctrlKey || e.altKey || e.metaKey) return;
  const id = w.closest('.avf').dataset.av, s = avS(id), d = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -60, PageUp: 60 }[e.key];
  if (d) avSeek(id, s.t + d); else if (e.key === 'Home') avSeek(id, 0); else if (e.key === 'End') avSeek(id, AV[id].dur); else if (e.key === ' ' || e.key.toLowerCase() === 'k') avToggle(id); else return;
  e.preventDefault(); e.stopPropagation();
}, true);
/* il Markdown della nota: i link a un istante nella forma dell'impostazione */
const avMd = (h) => h.replace(/<a [^>]*class="lnk av-at"[^>]*data-av="([^"]+)"[^>]*data-t="(\d+)"[^>]*>(.*?)<\/a>/g, (all, id, t) => (AV[id] ? avLinkAt(id, +t) : all));

/* ——— il registratore: una capsula in fondo al pannello ———
   ask → rec ⇄ pause → saving → (salvata) ; denied, nomic (prima di cominciare), lost (il microfono si stacca), crash
   (la cartella non si scrive: la registrazione resta nelle bozze, come il deposito di recorder-store.ts). */
const REC = { st: 'off', p: null, note: null, acc: 0, t0: 0, marks: [], el: null, raf: 0, seq: 0, lvlT: 0, from: null };
let REC_SIM = null;   /* il banco: 'deny', 'nomic', 'crash' restano finché non si chiede 'ok' */
const recNow = () => REC.acc + (REC.st === 'rec' ? (performance.now() - REC.t0) / 1000 : 0);
const recNoteOf = (p) => (p && (p.kind === 'live' || p.kind === 'static' || p.kind === 'mirror') && !p.view && N[p.active] && !N[p.active].view ? p.active : null);
function avRecToggle(p = FOCUS) {
  if (REC.st === 'off') recOpen(p);
  else if (REC.st === 'rec' || REC.st === 'pause' || REC.st === 'lost') recStop();
  else if (REC.st === 'ask' || REC.st === 'denied' || REC.st === 'nomic') recClose();
  else if (REC.el) $('button', REC.el).focus();
}
function recOpen(p) {
  REC.p = p; REC.note = recNoteOf(p); REC.acc = 0; REC.marks = [];
  /* dove si scriveva: chiuso il registratore (anche con un clic su Salva), il fuoco e il cursore tornano lì */
  const a = document.activeElement, sel = getSelection();
  REC.from = a && a !== document.body && p.el.contains(a) ? { el: a, range: sel.rangeCount && a.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null } : null;
  const wrap = document.createElement('div'); wrap.className = 'rec-wrap';
  wrap.innerHTML = '<div class="rec" role="region" aria-label="Registratore"></div><span class="sr" aria-live="polite"></span>';
  p.sheet.append(wrap); p.sheet.dataset.rec = ''; REC.el = wrap;
  wrap.addEventListener('click', recClick);
  wrap.addEventListener('keydown', recKey);
  recSet('ask'); if (REC.kb) { $('button', wrap).focus({ preventScroll: true }); REC.kb = false; }
  spring($('.rec', wrap), 'soft', (k) => ({ opacity: o01(k * 1.4), transform: `translateY(${16 * (1 - k)}px) scale(${0.96 + 0.04 * k})` }));
  setTimeout(() => {
    if (REC.st !== 'ask') return;
    if (REC_SIM === 'deny') recSet('denied'); else if (REC_SIM === 'nomic') recSet('nomic'); else recStart();
  }, 650 * SLOW);
}
function recStart() { REC.t0 = performance.now(); recSet('rec'); recLoop(); }
function recLoop() {
  cancelAnimationFrame(REC.raf);
  const step = (now) => {
    if (REC.st !== 'rec' && REC.st !== 'pause') return;
    if (REC.el && !REC.el.isConnected) { const q = PANES.includes(REC.p) ? REC.p : FOCUS; q.sheet.append(REC.el); q.sheet.dataset.rec = ''; REC.p = q; }
    const t = $('.rec-time', REC.el); if (t) t.textContent = avT(recNow());
    if (REC.st === 'rec' && now - REC.lvlT > 70) { REC.lvlT = now; recLevel(now); }
    REC.raf = requestAnimationFrame(step);
  };
  REC.raf = requestAnimationFrame(step);
}
/* il livello del microfono: un parlato inventato, come le cime (l'app legge un AnalyserNode) */
function recLevel(now) {
  const bars = $$('.rec-lvl i', REC.el), P = avPeaks('av-intervista'), base = Math.floor(now / 70);
  bars.forEach((b, i) => { const v = P[(base + i * 3) % P.length]; b.style.setProperty('--l', (0.12 + 0.88 * v * (0.75 + 0.25 * Math.sin(now / 90 + i))).toFixed(3)); });
}
const recBtn = (k, icon, label, o = {}) => `<button type="button" class="${o.cls || 'gb'}" data-rec="${k}" aria-label="${label}"${o.key ? ` aria-keyshortcuts="${o.key}"` : ''}${o.off ? ' aria-disabled="true"' : ''} data-tip="${label}${o.tip ? '|' + o.tip : ''}"${o.text ? ' data-tip-solo' : ''}>${ic(icon)}${o.text ? `<span>${o.text}</span>` : ''}</button>`;
function recSet(st) {
  REC.st = st; const box = $('.rec', REC.el), dir = recDirLabel(); box.dataset.st = st;
  const to = REC.note ? `<span class="rec-to">in ${esc(N[REC.note].t)}</span>` : `<span class="rec-to">in ${esc(dir)}</span>`;
  const msg = (icon, b, small) => `<span class="rec-ico" aria-hidden="true">${ic(icon)}</span><span class="rec-msg"><b>${b}</b><span>${small}</span></span>`;
  const lvl = `<span class="rec-lvl" aria-hidden="true">${'<i></i>'.repeat(14)}</span>`;
  const had = REC.el.contains(document.activeElement);   /* il fuoco resta dov'è: chi registra di solito sta scrivendo */
  const flag = recBtn('mark', 'flag', 'Segna questo punto', { key: 'M', tip: 'M', off: st !== 'rec' }).replace('</button>', REC.marks.length ? `<em class="rec-n">${REC.marks.length}</em></button>` : '</button>');
  if (st === 'ask') box.innerHTML = `<span class="rec-spin" aria-hidden="true"></span><span class="rec-msg"><b>Chiedo il microfono…</b><span>Il sistema può chiederti il permesso.</span></span>${recBtn('close', 'close', 'Annulla')}`;
  else if (st === 'rec' || st === 'pause') box.innerHTML = `<span class="rec-dot" aria-hidden="true"></span><span class="rec-time" role="timer" aria-label="Durata">${avT(recNow())}</span>${st === 'rec' ? lvl : '<span class="rec-paused">In pausa</span>'}${to}<i class="rec-sep" aria-hidden="true"></i>`
    + flag + (st === 'rec' ? recBtn('pause', 'pause', 'Pausa', { key: 'Space', tip: 'Spazio' }) : recBtn('resume', 'mic', 'Riprendi', { key: 'Space', tip: 'Spazio' }))
    + recBtn('stop', 'stop', 'Ferma e salva', { cls: 'rec-save', text: 'Salva', key: 'Control+Alt+R' }) + recBtn('discard', 'trash', 'Scarta');
  else if (st === 'denied') box.innerHTML = msg('mic-off', 'Il microfono è bloccato.', 'Consentilo nelle impostazioni del sistema, poi riprova.') + recBtn('retry', 'rotate', 'Riprova', { cls: 'rec-save', text: 'Riprova' }) + recBtn('close', 'close', 'Chiudi');
  else if (st === 'nomic') box.innerHTML = msg('mic-off', 'Nessun microfono collegato.', 'Collegane uno, poi riprova.') + recBtn('retry', 'rotate', 'Riprova', { cls: 'rec-save', text: 'Riprova' }) + recBtn('close', 'close', 'Chiudi');
  else if (st === 'lost') box.innerHTML = msg('mic-off', `Il microfono si è staccato a ${avT(recNow())}.`, 'Quello registrato finora è al sicuro.') + recBtn('stop', 'stop', 'Salva', { cls: 'rec-save', text: 'Salva' }) + recBtn('discard', 'trash', 'Scarta');
  else if (st === 'saving') box.innerHTML = `<span class="rec-spin" aria-hidden="true"></span><span class="rec-msg"><b>Salvo la registrazione…</b><span>${avT(recNow())} · in ${esc(dir)}</span></span>`;
  else if (st === 'crash') box.innerHTML = msg('warn', `Non riesco a scrivere in ${esc(dir)}.`, 'La registrazione resta nelle bozze di Fub finché non la salvi.') + recBtn('stop', 'rotate', 'Riprova', { cls: 'rec-save', text: 'Riprova' }) + recBtn('root', 'folder', 'Salva nella radice del vault', { cls: 'pbtn rec-alt', text: 'Nella radice' }) + recBtn('discard', 'trash', 'Scarta');
  const say = { rec: 'Registrazione in corso', pause: 'Registrazione in pausa', denied: 'Il microfono è bloccato', nomic: 'Nessun microfono collegato', lost: 'Il microfono si è staccato', crash: 'Salvataggio non riuscito' }[st];
  if (say) $('.sr', REC.el).textContent = say;
  if (st === 'rec' || st === 'pause') recLoop();
  const f = $('button:not([aria-disabled="true"])' + (st === 'rec' ? '[data-rec="pause"]' : st === 'pause' ? '[data-rec="resume"]' : ''), box) || $('button', box);
  if (had) { if (f) f.focus({ preventScroll: true }); else { box.tabIndex = -1; box.focus({ preventScroll: true }); } }   /* «Salvo…» non ha bottoni: il fuoco aspetta nella capsula, non cade sulla pagina */
  if (st !== 'ask') enter(box.firstElementChild, 4);
}
function recAttDir() {
  const att = String(setGet('files.attachments') || 'Allegati').trim(), rel = att.startsWith('./');
  const parts = att.replace(/^\.\//, '').split('/').filter((s) => s && s !== '.');
  return rel ? [...(REC.note ? N[REC.note].path || [] : []), ...parts] : parts.length ? parts : ['Allegati'];
}
const recDirLabel = () => recAttDir().join(' › ') || 'Vault';
function recClick(e) {
  const b = e.target.closest('[data-rec]'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
  const k = b.dataset.rec;
  if (k === 'close') recClose();
  else if (k === 'retry') { recSet('ask'); setTimeout(() => { if (REC.st !== 'ask') return; if (REC_SIM === 'deny') recSet('denied'); else if (REC_SIM === 'nomic') recSet('nomic'); else recStart(); }, 650 * SLOW); }
  else if (k === 'pause') recPause();
  else if (k === 'resume') { REC.t0 = performance.now(); recSet('rec'); }
  else if (k === 'mark') recMark();
  else if (k === 'stop') recStop();
  else if (k === 'root') recStop([]);
  else if (k === 'discard') recDiscard();
}
function recKey(e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const onBtn = e.target.closest('button');
  if (e.key.toLowerCase() === 'm' && REC.st === 'rec') { recMark(); e.preventDefault(); e.stopPropagation(); }
  else if (e.key === ' ' && !onBtn && (REC.st === 'rec' || REC.st === 'pause')) { if (REC.st === 'rec') recPause(); else { REC.t0 = performance.now(); recSet('rec'); } e.preventDefault(); e.stopPropagation(); }
}
/* il microfono si stacca a metà (nell'app: la traccia finisce da sola, `ended`): quello registrato resta */
function recLost() { if (REC.st !== 'rec' && REC.st !== 'pause') return; REC.acc = recNow(); cancelAnimationFrame(REC.raf); recSet('lost'); }
function recPause() { if (REC.st !== 'rec') return; REC.acc = recNow(); recSet('pause'); }
function recMark() {
  if (REC.st !== 'rec') return; const t = Math.round(recNow()); REC.marks.push(t);
  const b = $('[data-rec="mark"]', REC.el); let n = $('.rec-n', b); if (!n) { n = document.createElement('em'); n.className = 'rec-n'; b.append(n); }
  n.textContent = String(REC.marks.length); spring(n, 'snap', (k) => ({ transform: `scale(${0.6 + 0.4 * k})` }));
  $('.sr', REC.el).textContent = `Segno ${REC.marks.length} a ${avT(t)}`;
}
function recStop(dir) {
  if (REC.st === 'rec') REC.acc = recNow();
  cancelAnimationFrame(REC.raf); recSet('saving');
  setTimeout(() => { if (REC.st !== 'saving') return; if (REC_SIM === 'crash' && !dir) recSet('crash'); else recSave(dir); }, 520 * SLOW);
}
function recClose() {
  cancelAnimationFrame(REC.raf);
  const el = REC.el, p = REC.p, from = REC.from; REC.st = 'off'; REC.el = null; REC.from = null;
  if (p && p.sheet) delete p.sheet.dataset.rec;
  if (!el) return;
  const box = $('.rec', el);
  done(spring(box, 'soft', (k) => ({ opacity: o01(1 - k * 1.3), transform: `translateY(${12 * k}px) scale(${1 - 0.04 * k})` }), { fill: 'forwards' }), () => el.remove());
  if (!el.contains(document.activeElement) || !p) return;
  if (from && from.el.isConnected && PANES.includes(p) && p.el.contains(from.el)) {   /* torna dove si scriveva, col cursore dov'era */
    from.el.focus({ preventScroll: true });
    if (from.range && from.range.startContainer.isConnected) { const s = getSelection(); s.removeAllRanges(); s.addRange(from.range); }
  } else { const s = scrollOf(p); if (s) s.focus({ preventScroll: true }); }
}
function recDiscard() {
  const snap = { acc: recNow(), marks: REC.marks.slice(), p: REC.p, note: REC.note };
  recClose();
  toast(`Registrazione di ${avT(snap.acc)} scartata.`, { action: 'Annulla', valid: () => REC.st === 'off' && PANES.includes(snap.p), run: () => { recOpen(snap.p); REC.st = 'pause'; REC.acc = snap.acc; REC.marks = snap.marks; REC.note = snap.note; recSet('pause'); } });
}
function recSave(dirOver) {
  const dur = Math.max(1, Math.round(REC.acc)), d = new Date(), hh = String(d.getHours()).padStart(2, '0'), mi = String(d.getMinutes()).padStart(2, '0');
  const path = dirOver || recAttDir(), base = `Registrazione ${TODAY} ${hh}.${mi}`, taken = (nm) => Object.keys(N).some((x) => !N[x].gone && N[x].t === nm && (N[x].path || []).join('/') === path.join('/'));
  let name = `${base}.webm`; for (let k = 2; taken(name); k++) name = `${base} (${k}).webm`;
  const id = `av-rec${++REC.seq}`, note = REC.note;
  AV[id] = { name, kind: 'audio', fmt: 'WEBM', codec: 'Opus', dur, kb: dur * 4, rate: '48 kHz', ch: 'mono', br: '32 kbit/s', seed: 11 + REC.seq, rec: { when: `${TODAY.split('-').reverse().join('/')}, ${hh}.${mi}`, note }, flags: REC.marks.slice() };
  exFolderMake(path);
  N[id] = { t: name, view: 'img', ico: 'music', av: 'audio', path, dir: path[0] || '', info: avMeta(id) };
  const dd = path.length && findDir(dirKey(path)); if (dd) dd[2].push(id); else ROOT.push(id);
  recClose(); renderSide(true);
  if (note) recInsert(id, note);
  const where = path.join(' › ') || 'nella radice del vault';
  toast(`Salvata ${path.length ? `in ${esc(where)}` : where}: «${esc(name)}»${note ? `, con il collegamento in ${esc(N[note].t)}` : ''}.`, { action: 'Apri accanto', run: () => openBeside(id), valid: () => !!N[id] && !N[id].gone, more: [['Mostra nell\'albero', () => reveal(id), () => !!N[id] && !N[id].gone]] });
}
/* il collegamento entra nella nota: nella nota viva come un blocco dopo quello in cui si scrive; in una nota ferma in fondo */
function recInsert(id, note) {
  const m = AV[id], href = encodeURI(avPathOf(id));
  if (note === LIVE_ID && $('#blocks', win)) {
    const box = $('#blocks', win), b = document.createElement('div'), cur = $(':scope > .blk.cur', box);
    b.className = 'blk avf-blk'; b.dataset.t = 'p'; b.dataset.av = id;
    b.innerHTML = `<figure class="avf" data-av="${id}" data-kind="audio" contenteditable="false">${avFigInner(id, {})}</figure>`
      + `<div class="bc" contenteditable="${win.dataset.mode === 'scrittura'}"><a class="lnk av-file" data-av="${id}" href="${href}">${esc(m.name)}</a>`
      + m.flags.map((t) => ` · <a class="lnk av-at" data-av="${id}" data-t="${t}" href="${href}#t=${t}">${avT(t)}</a>`).join('') + '</div>';
    if (cur) cur.after(b); else box.append(b);
    $(':scope > .bc', b).dispatchEvent(new InputEvent('input', { bubbles: true })); citeFlash(b);
    return;
  }
  const n = N[note];
  const md = `!<span class="l">${esc(avLink(id).slice(1))}</span>${m.flags.length ? `\n${m.flags.map((t) => `<span class="l">${esc(avLinkAt(id, t))}</span>`).join(' · ')}` : ''}`;
  n.extra = n.extra || []; n.extra.push({ t: 'av', av: id, md });
  for (const q of citeStaticPanes(note)) { staticBack(q); citeFlash($(`.blk[data-av="${id}"]`, q.scroll)); q.bar.ask(); }
}
