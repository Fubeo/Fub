#!/bin/bash
# app-vera.sh <ramo>: la prova del ramo nell'app Debian vera, sul cluster, in
# background: l'app di release del ramo e quella del suo punto di partenza su
# main, ciascuna con il giro dell'app (`bench/webview/giro.mjs`: avvio, nota in
# Scrittura e Lettura, documento, foglio, disegno, lavagna, PDF, Impostazioni,
# menu, in tutte e due le luci, nella WebKitGTK) e con gli scenari S1
# (digitazione), S2 (cambio di nota) e S6 (avvio) del banco WebView. Poi il
# confronto: le foto che cambiano (prima | dopo | differenza), le tappe che
# non arrivano più, gli errori nuovi della pagina e i numeri che peggiorano.
# L'esito va nella casella degli avvisi, le foto cambiate in
# $FUB_LOG/app-vera-<ramo>/. L'app e le misure di ogni commit restano nella
# cache del cluster (~/fub-cluster/app-vera/<commit>): la guardia della
# reattività di aggiorna-pc.sh ci mette quelle di main.
# Solo per i rami che toccano il client o l'app (apps/client, crates/fub-app);
# il segno è il patch-id del diff (segno_diff), che un'unione pulita di main
# non cambia.
# app-vera.sh --stato <ramo>: «fatta <esito>», «in corso», «da fare» o «non serve».
# FUB_APP_VERA=0 la spegne.
. "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
R=$FUB_STATO/app-vera; mkdir -p "$R"
stato=0; [ "${1:-}" = --stato ] && { stato=1; shift; }
b=$1; [ -n "$b" ] || { echo "uso: app-vera.sh [--stato] <ramo>"; exit 2; }
k=${b//\//_}
segno_diff "$b" || exit 1
tocca=$(git -C "$FUB_REPO" diff --name-only "$BASE" "$SHA" -- apps/client/src apps/client/index.html crates/fub-app | head -n 1)
if [ $stato = 1 ]; then
  if [ -z "$tocca" ] || [ -z "$SEGNO" ]; then echo "non serve"
  elif [ -f "$R/$k" ] && [ "$(head -n 1 "$R/$k")" = "$SEGNO" ]; then echo "fatta $(sed -n 2p "$R/$k")"
  elif [ -f "$R/$k.corre" ] && kill -0 "$(command cat "$R/$k.corre")" 2>/dev/null; then echo "in corso"
  else echo "da fare"; fi
  exit 0
fi
[ -n "$tocca" ] && [ -n "$SEGNO" ] || { echo "$b: non tocca il client né l'app, niente prova nell'app vera"; exit 0; }
[ -f "$R/$k" ] && [ "$(head -n 1 "$R/$k")" = "$SEGNO" ] && { echo "$b: già provato nell'app vera ($(sed -n 2p "$R/$k"))"; exit 0; }
[ -f "$R/$k.corre" ] && kill -0 "$(command cat "$R/$k.corre")" 2>/dev/null && { echo "$b: prova nell'app vera già in corso"; exit 0; }

d=$FUB_LOG/app-vera-$k; rm -rf "$d"; mkdir -p "$d"
# Il giro di main (o, prima che ci arrivi, quello accanto a questo script)
# serve ai rami che non lo hanno ancora.
git -C "$FUB_REPO" show origin/main:apps/client/bench/webview/giro.mjs > "$d/giro.mjs" 2>/dev/null ||
  command cat "$(dirname "$(readlink -f "$0")")/../../apps/client/bench/webview/giro.mjs" > "$d/giro.mjs" 2>/dev/null
[ -s "$d/giro.mjs" ] && al_cluster "$d/giro.mjs" /tmp/fub-giro.mjs
s=$d/remoto.sh
{
  printf '%s\n' "${FUB_CLUSTER_ENV:-}"
  printf 'cd %s || exit 1\nDOPO=%q\nPRIMA=%q\n' "$FUB_CLUSTER_CLONE" "$SHA" "$BASE"
  command cat <<'REMOTO'
CACHE=$HOME/fub-cluster/app-vera; mkdir -p "$CACHE"
# Come in aggiorna-pc.sh: mai sullo schermo vero di una sessione Wayland.
XVFB=(env -u WAYLAND_DISPLAY GDK_BACKEND=x11 xvfb-run -a -s "-screen 0 1280x800x24 -maxclients 2048 -noreset")
NATIVO=--native-driver=/usr/bin/WebKitWebDriver
# L'app di release di un commit, una volta sola (`cargo tauri build` di
# aggiorna-pc.sh e questo danno lo stesso eseguibile).
costruisci() {
  [ -x "$CACHE/$1/fub" ] && return 0
  git fetch -q --depth 1 origin "$1" && git checkout -qf --detach FETCH_HEAD || { echo "COSTRUZIONE $1: fetch fallito"; return 1; }
  (cd apps/client && npm run -s build > /tmp/app-vera-vite.log 2>&1) || { echo "COSTRUZIONE ${1:0:9}: vite build fallita"; tail -n 5 /tmp/app-vera-vite.log; return 1; }
  cargo build --release --locked -p fub-app --features tauri/custom-protocol > /tmp/app-vera-cargo.log 2>&1 ||
    { echo "COSTRUZIONE ${1:0:9}: cargo fallito"; grep -m 5 '^error' /tmp/app-vera-cargo.log; return 1; }
  mkdir -p "$CACHE/$1" && install -m 755 "${CARGO_TARGET_DIR:-target}/release/fub" "$CACHE/$1/fub"
}
# Il giro e gli scenari, col codice del banco del ramo (già estratto). Il
# lucchetto «misura» ferma la corsia leggera di cl.sh mentre si misurano i
# tempi: un Vitest accanto li sporcherebbe.
M=(flock -x /tmp/fub-strumenti-misura.lock)
misura() {
  local c=$CACHE/$1
  [ -f "$c/giro/giro.json" ] || "${M[@]}" timeout 1200 "${XVFB[@]}" node bench/webview/giro.mjs --app="$c/fub" --out="$c/giro" --commit="$1" "$NATIVO" > "$c/giro.log" 2>&1
  [ -f "$c/scenari/referto.json" ] || "${M[@]}" timeout 2400 "${XVFB[@]}" node bench/webview/run.mjs --app="$c/fub" --only=S1,S2,S6 --out="$c/scenari" "$NATIVO" > "$c/scenari.log" 2>&1
  tail -n 1 "$c/giro.log"
}
costruisci "$PRIMA" || exit 1
costruisci "$DOPO" || exit 1
# Il checkout resta al ramo: il suo banco misura le due app.
git fetch -q --depth 1 origin "$DOPO" && git checkout -qf --detach FETCH_HEAD || exit 1
cd apps/client || exit 1
git ls-files --error-unmatch bench/webview/giro.mjs >/dev/null 2>&1 || cp /tmp/fub-giro.mjs bench/webview/giro.mjs 2>/dev/null
echo "PRIMA ${PRIMA:0:9}: $(misura "$PRIMA")"
echo "DOPO ${DOPO:0:9}: $(misura "$DOPO")"
# I gesti con l'esito sul disco, solo sull'app del ramo; i rossi una volta
# ancora. Un ramo nato prima del banco non ce l'ha.
gesti() { "${M[@]}" timeout 900 "${XVFB[@]}" node bench/webview/gesti.mjs --app="$CACHE/$DOPO/fub" --out="$CACHE/$DOPO/$1" --commit="$DOPO" "$NATIVO" > "$CACHE/$DOPO/$1.log" 2>&1; }
if [ -f bench/webview/gesti.mjs ]; then
  g=gesti; gesti $g || { g=gesti-2; gesti $g; } || { grep -E '^(✗|errore della pagina)' "$CACHE/$DOPO/$g.log" || echo "✗ non sono arrivati in fondo"; } | sed 's/^/GESTI PEGGIORA /'
  echo "GESTI $(grep '^gesti: ' "$CACHE/$DOPO/$g.log" || echo "nessun conto ($CACHE/$DOPO/$g.log)")"
fi
CONF=$CACHE/confronti/${DOPO:0:12}-su-${PRIMA:0:12}; rm -rf "$CONF"
node bench/webview/giro.mjs --confronta="$CACHE/$PRIMA/giro" --con="$CACHE/$DOPO/giro" --out="$CONF" | sed 's/^/GIRO /'
node - "$CACHE/$PRIMA/scenari/referto.json" "$CACHE/$DOPO/scenari/referto.json" <<'NODE' | sed 's/^/NUMERI /'
const fs = require("node:fs");
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")).results ?? {}; } catch { return {}; } };
const [a, b] = process.argv.slice(2).map(read);
// Peggiora oltre una volta e un quarto e oltre il margine in ms: il rumore
// di una sola misura sotto Xvfb resta sotto.
const KEYS = { "S1.keyToPaint.p95": 15, "S2.noteSwitch.p95": 15, "S6.coldStart": 150 };
for (const [key, floor] of Object.entries(KEYS)) {
  const id = key.split(".")[0];
  const x = a[id]?.values?.[key], y = b[id]?.values?.[key];
  if (typeof x !== "number" || typeof y !== "number") { console.log(`${key}: manca (${a[id]?.error ?? b[id]?.error ?? "nessun valore"})`); continue; }
  const worse = y > x * 1.25 && y - x > floor;
  console.log(`${worse ? "PEGGIORA " : ""}${key}: ${Math.round(x)} → ${Math.round(y)} ms`);
}
NODE
echo "CARTELLA $CONF"
# La cache tiene le ultime venti app.
ls -dt "$CACHE"/[0-9a-f]*/ 2>/dev/null | tail -n +21 | xargs -r rm -rf
REMOTO
} > "$s"

pr=$(cd "$FUB_REPO" && gh pr list --head "$b" --json number -q '.[0].number' 2>/dev/null)
(
  out=$("$FUB_DIR/cl.sh" "app-vera-$k" "$s" 60); rc=$?
  echo "$out" > "$d/esito.txt"
  conf=$(sed -n 's/^CARTELLA //p' <<<"$out")
  [ -n "$conf" ] && dal_cluster "$conf/*" "$d/" 2>/dev/null
  cambi=$(grep -c '^GIRO .*: ' <<<"$out")
  peggio=$(grep -cE '^(NUMERI|GESTI) PEGGIORA' <<<"$out")
  if [ $rc != 0 ] || ! grep -q '^CARTELLA' <<<"$out"; then
    { echo "$(date '+%m-%d %H:%M') prova nell'app vera di $b${pr:+ (#$pr)} non riuscita: command cat $d/esito.txt"
      grep -E '^(COSTRUZIONE|error)' <<<"$out" | head -n 4; echo "--"; } >> "$FUB_STATO/casella"
    exit 0
  fi
  printf '%s\n%s foto o tappe cambiate, %s numeri peggiori, %s\n' "$SEGNO" "$cambi" "$peggio" "$d" > "$R/$k"
  if [ "$cambi" -gt 0 ] || [ "$peggio" -gt 0 ]; then
    { echo "$(date '+%m-%d %H:%M') app vera, $b${pr:+ (#$pr)}: $cambi cambi e $peggio numeri peggiori o gesti rossi da guardare (le foto prima | dopo | differenza in $d)"
      grep -E '^(GESTI|GIRO|NUMERI)' <<<"$out" | cut -c1-200 | head -n 14; echo "--"; } >> "$FUB_STATO/casella"
  else
    echo "$(date '+%m-%d %H:%M') app vera, $b: nessun cambio, numeri $(grep '^NUMERI' <<<"$out" | sed 's/^NUMERI //' | tr '\n' ';')" >> "$FUB_STATO/eventi.log"
  fi
  rm -f "$R/$k.corre"
) > /dev/null 2>&1 < /dev/null &
echo $! > "$R/$k.corre"
echo "$b: prova nell'app vera partita sul cluster (in background): l'esito arriva nella casella"
