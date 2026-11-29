// Prova del motore del grafo da solo, senza browser: node sim-test.mjs [tenuta|estremi|caso|velocita|fasi|tutto] [file del motore]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const S = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(process.argv[3] || `${S}/src/graph-sim.js`, 'utf8');
const E = new Function(`${src}; return { organic, PRESETS, worldMake, worldPrep, worldSeed, worldStep, worldSettle, worldShake, worldShock, worldCanRest, worldLand, worldWake, alive, G_DT };`)();
const rnd = (seed) => () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const world = (n, ed) => { ed = ed.filter(([a, b]) => a !== b); const w = E.worldMake(n, ed.length); ed.forEach(([a, b], e) => { w.ea[e] = a; w.eb[e] = b; }); return w; };
/* un vault finto: gruppi con un centro, qualche ponte fra gruppi, un decimo di note isolate */
function fake(n, seed = 7) {
  const r = rnd(seed), edges = [], hubs = Math.max(1, Math.round(n / 14));
  for (let i = hubs; i < n; i++) { if (r() < 0.1) continue; const h = Math.floor(r() * hubs); edges.push([i, r() < 0.7 ? h : hubs + Math.floor(r() * (i - hubs + 1))]); if (r() < 0.12) edges.push([i, Math.floor(r() * n)]); }
  for (let h = 1; h < hubs; h++) if (r() < 0.6) edges.push([h, Math.floor(r() * h)]);
  return world(n, edges);
}
/* le forme cattive: una stella (uno snodo con tutti i legami), una cricca (tutti con tutti), una catena, una griglia */
const SHAPES = {
  vault: (n, seed) => fake(n, seed),
  stella: (n) => world(n, Array.from({ length: n - 1 }, (_, i) => [0, i + 1])),
  cricca: (n) => { const m = Math.min(n, 40), ed = []; for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) ed.push([i, j]); for (let i = m; i < n; i++) ed.push([i, i % m]); return world(n, ed); },
  catena: (n) => world(n, Array.from({ length: n - 1 }, (_, i) => [i, i + 1])),
  griglia: (n) => { const s = Math.floor(Math.sqrt(n)), ed = []; for (let i = 0; i < s * s; i++) { if (i % s < s - 1) ed.push([i, i + 1]); if (i + s < s * s) ed.push([i, i + s]); } return world(n, ed); },
};
function ready(w, P, seed = 3) { E.worldPrep(w, P); for (let i = 0; i < w.n; i++) w.r[i] = 4 + Math.min(9, Math.sqrt(w.deg[i]) * 1.7); E.worldPrep(w, P); E.worldSeed(w, P, rnd(seed), null); return w; }
const stat = (w) => { let mx = 0, bad = 0, far = 0, v2 = 0; for (let i = 0; i < w.n; i++) { if (!Number.isFinite(w.x[i]) || !Number.isFinite(w.y[i])) bad++; const d = Math.hypot(w.x[i], w.y[i]); if (d > far) far = d; const s = Math.hypot(w.vx[i], w.vy[i]); if (s > mx) mx = s; v2 += s * s; } return { bad, far: Math.round(far), vmax: Math.round(mx), vrms: Math.round(Math.sqrt(v2 / w.n)) }; };
/* fa girare un mondo e misura il tremore: da `from` in poi, quante volte per passo un nodo inverte la marcia e a che velocità va */
function shake(w, P, steps, from, onStep) {
  const n = w.n, px = new Float32Array(n), py = new Float32Array(n), dx = new Float32Array(n), dy = new Float32Array(n);
  let rest = -1, flips = 0, count = 0, v2 = 0, vm = 0, bad = 0;
  for (let s = 0; s < steps; s++) {
    if (E.worldCanRest(w, P)) { rest = s; break; }
    px.set(w.x); py.set(w.y); if (onStep) onStep(s); E.worldStep(w, P);
    for (let i = 0; i < n; i++) { const ax = w.x[i] - px[i], ay = w.y[i] - py[i]; if (!Number.isFinite(ax + ay)) bad++; if (s >= from) { if (ax * dx[i] + ay * dy[i] < 0 && ax * ax + ay * ay > 1e-4) flips++; count++; const sp = Math.hypot(ax, ay) * 60; v2 += sp * sp; if (sp > vm) vm = sp; } dx[i] = ax; dy[i] = ay; }
  }
  return { rest, flips: count ? flips / count : 0, vrms: count ? Math.sqrt(v2 / count) : 0, vmax: vm, bad };
}
const what = process.argv[2] || 'tutto';
if (what === 'tenuta' || what === 'tutto') {
  console.log('— i preset: in quanto si fermano, e se restano fermi dopo una spinta');
  for (const n of [36, 300, 2000]) for (const k of Object.keys(E.PRESETS)) {
    const P = E.PRESETS[k](), w = ready(fake(n, 11), P); w.alpha = 1; let steps = 0;
    for (; steps < 3600; steps++) { if (E.worldCanRest(w, P)) { while (!E.worldLand(w)) steps++; break; } E.worldStep(w, P); }
    E.worldWake(w, 0.3); w.vx[1] += 600; let again = 0; for (; again < 3600; again++) { if (E.worldCanRest(w, P)) { while (!E.worldLand(w)) again++; break; } E.worldStep(w, P); }
    const a = Array.from(w.x.slice(0, 8)).join(); for (let i = 0; i < 30; i++) if (!E.worldCanRest(w, P)) E.worldStep(w, P);
    console.log(String(n).padStart(5), k.padEnd(10), steps >= 3600 ? 'non si ferma in 60 s' : `fermo dopo ${(steps / 60).toFixed(1).padStart(4)} s`, `· dopo una spinta: ${(again / 60).toFixed(1).padStart(4)} s · resta fermo: ${a === Array.from(w.x.slice(0, 8)).join()} ·`, JSON.stringify(stat(w)));
  }
}
if (what === 'estremi' || what === 'tutto') {
  console.log('— ogni manopola ai due estremi, una alla volta e a coppie con la rigidità al massimo (36 e 300 nodi): dopo 6 s');
  const ends = { repulsion: [100, 20000], baseLength: [30, 400], spread: [0.5, 2.5], springStiffness: [0.002, 1], springDamping: [0, 1], gravity: [0, 0.2], friction: [0.5, 0.999], maxSpeed: [100, 4000], degreeWeight: [0, 3], bounce: [0, 1], cooling: [0.9, 0.999] };
  let worst = { flips: 0 }, fast = { vrms: 0 }, slow = { rest: 0 }, never = 0, bad = 0, tot = 0;
  const one = (name, over, n, shape = 'vault') => { const P = { ...E.organic(), ...over }, w = ready(SHAPES[shape](n, 11), P); w.alpha = 1; const r = shake(w, P, 1500, 360); tot++; if (r.bad) bad++; if (r.rest < 0 && P.cooling < 0.99) never++; if (r.flips > worst.flips) worst = { ...r, name, n, shape }; if (r.vrms > fast.vrms) fast = { ...r, name, n, shape }; if (r.rest > slow.rest && P.cooling < 0.99) slow = { ...r, name, n, shape }; return r; };
  for (const n of [36, 300]) for (const shape of Object.keys(SHAPES)) {
    for (const [k, [lo, hi]] of Object.entries(ends)) for (const v of [lo, hi]) { one(`${k}=${v}`, { [k]: v }, n, shape); if (k !== 'springStiffness') one(`rigidità 1, ${k}=${v}`, { springStiffness: 1, [k]: v }, n, shape); }
    one('rigidità 1, smorzamento 1, peso 0', { springStiffness: 1, springDamping: 1, degreeWeight: 0 }, n, shape);
    one('rigidità 1, smorzamento 1, peso 0, legami 30', { springStiffness: 1, springDamping: 1, degreeWeight: 0, baseLength: 30, spread: 0.5 }, n, shape);
    one('richiamo max, repulsione min', { gravity: 0.2, repulsion: 100 }, n, shape);
    one('richiamo max, repulsione min, rigidità 1', { gravity: 0.2, repulsion: 100, springStiffness: 1, spread: 0.5 }, n, shape);
  }
  console.log(`  ${tot} prove · con numeri non finiti: ${bad} · mai ferme in 25 s: ${never}`);
  console.log(`  più inversioni: ${(100 * worst.flips).toFixed(0)}% dei passi a ${worst.vrms.toFixed(1)} px/s medi («${worst.name}», ${worst.shape} ${worst.n})`);
  console.log(`  più veloce dopo 6 s: ${fast.vrms.toFixed(1)} px/s medi, ${fast.vmax.toFixed(0)} di punta («${fast.name}», ${fast.shape} ${fast.n})`);
  console.log(`  più lenta a fermarsi: ${(slow.rest / 60).toFixed(1)} s («${slow.name}», ${slow.shape} ${slow.n})`);
  { const r1 = one('rigidità 1, baseLength=30', { springStiffness: 1, baseLength: 30 }, 36, 'cricca'), r2 = one('richiamo max, repulsione min', { gravity: 0.2, repulsion: 100 }, 300, 'vault'); console.log(`  i due mucchi stretti: cricca coi legami corti e rigidi → inversioni ${(100 * r1.flips).toFixed(0)}%, ${r1.vrms.toFixed(2)} px/s medi, ferma a ${(r1.rest / 60).toFixed(1)} s · richiamo al massimo senza repulsione → ${(100 * r2.flips).toFixed(0)}%, ${r2.vrms.toFixed(2)} px/s, ferma a ${(r2.rest / 60).toFixed(1)} s`); }
  console.log('— una stella con uno snodo da 2 000 legami, rigidità e smorzamento al massimo, massa 1');
  { const P = { ...E.organic(), springStiffness: 1, springDamping: 1, degreeWeight: 0 }, w = ready(SHAPES.stella(2001), P); w.alpha = 1; const r = shake(w, P, 900, 300); console.log(`  inversioni ${(100 * r.flips).toFixed(0)}% · ${r.vrms.toFixed(1)} px/s medi · non finiti ${r.bad} · ${JSON.stringify(stat(w))}`); }
}
if (what === 'caso' || what === 'tutto') {
  console.log('— manopole a caso (600 giri da 500 passi, con agitazione, vortice, strumenti, un nodo trascinato lontano, scosse): niente deve esplodere');
  const r = rnd(99), U = (a, b) => a + (b - a) * r(); let w0 = { far: 0 }, nbad = 0, hot = { vrms: 0 };
  for (let t = 0; t < 600; t++) {
    const P = { ...E.organic(), repulsion: U(100, 20000), baseLength: U(30, 400), spread: U(0.5, 2.5), springStiffness: r() < 0.4 ? 1 : U(0.002, 1), springDamping: r() < 0.3 ? 1 : U(0, 1), gravity: r() < 0.2 ? 0 : U(0, 0.2), friction: U(0.5, 0.999), maxSpeed: U(100, 4000), degreeWeight: r() < 0.3 ? 0 : U(0, 3), collisions: r() < 0.7, theta: U(0.5, 1.4), bounce: U(0, 1), temperature: r() < 0.5 ? 0 : U(0, 900), swirl: r() < 0.7 ? 0 : U(-2, 2) };
    const n = [36, 120, 700][t % 3], shape = Object.keys(SHAPES)[t % 5], w = ready(SHAPES[shape](n, t), P, t); w.alpha = 1;
    if (t % 5 === 0) { w.drag = 3; w.px = 4000; w.py = -3000; } if (t % 7 === 0) w.tool = { kind: ['magnet', 'blow', 'stir', 'heat', 'ice'][t % 5], x: 0, y: 0, r: 300, k: 9000 };
    for (let i = 0; i < 500; i++) { E.worldStep(w, P); if (i === 200) { E.worldShake(w, 3000); E.worldShock(w, 10, 10, 300, 4000); w.drag = -1; } }
    const s = stat(w); if (s.bad) nbad++; if (s.far > w0.far) w0 = { ...s, t, shape, g: P.gravity, T: P.temperature }; if (s.vrms > hot.vrms) hot = { ...s, T: P.temperature, cap: P.maxSpeed };
  }
  console.log(`  giri con numeri non finiti: ${nbad} · il più lontano: ${w0.far} px (${w0.shape}, richiamo ${w0.g.toFixed(3)}, agitazione ${Math.round(w0.T)}) · il più veloce: ${hot.vrms} px/s medi (agitazione ${Math.round(hot.T)}, tetto ${Math.round(hot.cap)})`);
}
if (what === 'velocita' || what === 'tutto') {
  console.log('— quanto costa un passo (ms), a grafo caldo');
  for (const n of [36, 400, 2000, 6000, 20000]) {
    const row = [String(n).padStart(6)];
    for (const [name, mk] of [['organico', E.PRESETS.organico], ['rigido', () => ({ ...E.organic(), springStiffness: 1, springDamping: 1 })], ['agitato', () => ({ ...E.organic(), temperature: 400, friction: 0.99 })]]) {
      const P = mk(), w = ready(fake(n, 5), P); w.alpha = 1; const warm = n > 6000 ? 40 : 120, reps = n > 6000 ? 12 : 60; for (let i = 0; i < warm; i++) E.worldStep(w, P);
      const t0 = performance.now(); for (let i = 0; i < reps; i++) E.worldStep(w, P); row.push(`${name} ${((performance.now() - t0) / reps).toFixed(n < 2000 ? 3 : 2)}`);
    }
    console.log(row.join('   '));
  }
}
/* gli stati vengono fuori da soli? Per ogni agitazione: quanto si allontana ogni nodo dal suo posto medio (in passi fra vicini) */
if (what === 'fasi' || what === 'tutto') {
  console.log('— 120 nodi, 20 s: agitazione → quanto si muove ogni nodo attorno al suo posto (0 = fermo; in distanze fra vicini)');
  const lind = (P, n = 120) => {
    const w = ready(fake(n, 21), P); w.alpha = 1; for (let i = 0; i < 600; i++) E.worldStep(w, P);
    const mx = Float32Array.from(w.x), my = Float32Array.from(w.y), beta = 1 / 72; let acc = 0, cnt = 0;
    for (let s = 0; s < 600; s++) { E.worldStep(w, P); let cx = 0, cy = 0, ax = 0, ay = 0; for (let i = 0; i < n; i++) { mx[i] += (w.x[i] - mx[i]) * beta; my[i] += (w.y[i] - my[i]) * beta; cx += w.x[i]; cy += w.y[i]; ax += mx[i]; ay += my[i]; } cx /= n; cy /= n; ax /= n; ay /= n; if (s >= 200) { let u = 0; for (let i = 0; i < n; i++) u += (w.x[i] - cx - mx[i] + ax) ** 2 + (w.y[i] - cy - my[i] + ay) ** 2; acc += u / n; cnt++; } }
    let sx = 0, sy = 0, qx = 0, qy = 0; for (let i = 0; i < n; i++) { sx += w.x[i]; sy += w.y[i]; } sx /= n; sy /= n; for (let i = 0; i < n; i++) { qx += (w.x[i] - sx) ** 2; qy += (w.y[i] - sy) ** 2; }
    const a = Math.sqrt(4.8 * 4.8 * Math.sqrt(qx / n) * Math.sqrt(qy / n) / n); return { d: Math.sqrt(acc / cnt) / a, a, v: stat(w).vrms, far: stat(w).far };
  };
  for (const [name, over] of [['legami di serie', {}], ['legami rigidi (1)', { springStiffness: 1 }], ['legami sciolti (0,002)', { springStiffness: 0.002 }], ['sciolti, attrito basso (0,995)', { springStiffness: 0.002, friction: 0.995 }]]) {
    const row = []; for (const T of [0, 30, 80, 160, 300, 500, 900]) { const r = lind({ ...E.organic(), ...over, temperature: T }); row.push(`${String(T).padStart(3)}: ${r.d.toFixed(2)} (${String(r.v).padStart(3)} px/s, raggio ${String(r.far).padStart(4)})`); }
    console.log(' ', name.padEnd(30), row.join('  '));
  }
}
