#!/bin/bash
# aggiorna-pc.sh: tiene l'app Fub del cluster (il PC Debian del manutentore)
# allineata a `main`, senza sudo.
#
#   aggiorna-pc.sh --installa   (da questa macchina) copia lo script sul
#                               cluster e accende il timer utente che lo lancia
#   aggiorna-pc.sh --stato      (da questa macchina) versione installata, timer
#                               e ultime righe del registro
#   aggiorna-pc.sh --spegni     (da questa macchina) ferma il timer
#   aggiorna-pc.sh              (sul cluster, dal timer) un giro: se `main` è
#                               cambiato costruisce l'app e la installa
#
# Dove installa: l'eseguibile in ~/.local/opt/fub/fub-<commit> (tiene le
# ultime tre versioni), il collegamento ~/.local/bin/fub, e una voce di menu
# ~/.local/share/applications/Fub.desktop che lancia proprio quello (la voce
# di sistema del pacchetto dice `fub` e basta, e quale `fub` parta dipende dal
# PATH). Il pacchetto .deb costruito va anche in $FUB_DEB_DIR, come `deb.sh`.
# Un Fub già aperto continua con la versione vecchia; la nuova parte alla
# prossima apertura, e un avviso del desktop lo dice.
#
# Nel local mode (`fub modo local`) il giro gira su questa macchina, dove
# ~/.local/bin/fub è il comando degli strumenti: lì niente collegamento né
# voce di menu (FUB_COLLEGA=0), solo gli eseguibili in ~/.local/opt/fub, che
# servono al portatile (aggiorna-laptop.sh), e la guardia della reattività.
# I tetti di memoria della corsia pesante (FUB_LIMITI_PESANTE) valgono anche
# per il servizio del timer.
#
# Il giro prende lo stesso lucchetto dei lavori degli agenti (`cl.sh`), quindi
# non si sovrappone mai a una prova: aspetta il suo turno.
set -u

if [ "${1:-}" = "--installa" ] || [ "${1:-}" = "--stato" ] || [ "${1:-}" = "--spegni" ]; then
  . "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
  case "$1" in
    --installa)
      conf=$(mktemp)
      trap 'rm -f "$conf"' EXIT
      {
        printf 'FUB_CLONE=%q\n' "${FUB_CLUSTER_CLONE:-~/fub-cluster/Fub-release}"
        printf 'FUB_ENV=%q\n' "${FUB_CLUSTER_PRELUDIO:+$FUB_CLUSTER_PRELUDIO; }${FUB_CLUSTER_ENV:-}"
        printf 'FUB_DEB_DIR=%q\nFUB_DEB_NOME=%q\n' "${FUB_DEB_DIR:-~/Fub-build}" "${FUB_DEB_NOME:-}"
        printf 'FUB_OGNI=%q\n' "${FUB_AGGIORNA_OGNI:-10min}"
        cluster_qui && printf 'FUB_COLLEGA=0\nFUB_LIMITI=%q\n' "${FUB_LIMITI_PESANTE:-}"
      } > "$conf"
      sul_cluster 'mkdir -p ~/.local/bin ~/.config/fub-aggiorna' || exit 1
      # Su un nome provvisorio, poi al suo posto: un giro che sta leggendo lo
      # script non se lo vede cambiare sotto.
      al_cluster "$(readlink -f "$0")" .local/bin/.fub-aggiorna.nuovo || exit 1
      al_cluster "$conf" .config/fub-aggiorna/.conf.nuovo || exit 1
      sul_cluster 'chmod +x ~/.local/bin/.fub-aggiorna.nuovo && mv -f ~/.local/bin/.fub-aggiorna.nuovo ~/.local/bin/fub-aggiorna && mv -f ~/.config/fub-aggiorna/.conf.nuovo ~/.config/fub-aggiorna/conf && ~/.local/bin/fub-aggiorna --accendi'
      exit $?
      ;;
    --stato)
      sul_cluster '~/.local/bin/fub-aggiorna --mostra'; exit $?
      ;;
    --spegni)
      sul_cluster 'systemctl --user disable --now fub-aggiorna.timer && echo "timer spento"'; exit $?
      ;;
  esac
fi

# Da qui in giù gira sul cluster.
CONF=$HOME/.config/fub-aggiorna/conf
[ -f "$CONF" ] && . "$CONF"
# I percorsi restano testo, senza `eval`: solo `~` o `$HOME` in testa (da
# soli o prima di `/`) diventano la casa, come li scrivono gli altri strumenti.
casa() {
  case $1 in
    "~" | '$HOME') printf '%s' "$HOME" ;;
    "~/"*) printf '%s' "$HOME/${1#\~/}" ;;
    '$HOME/'*) printf '%s' "$HOME/${1#\$HOME/}" ;;
    *) printf '%s' "$1" ;;
  esac
}
FUB_CLONE=$(casa "${FUB_CLONE:-~/fub-cluster/Fub-release}")
FUB_DEB_DIR=$(casa "${FUB_DEB_DIR:-~/Fub-build}")
OPT=$HOME/.local/opt/fub
REG=$OPT/aggiorna.log
UNITA=$HOME/.config/systemd/user

case "${1:-}" in
  --accendi)
    mkdir -p "$UNITA" "$OPT"
    command cat > "$UNITA/fub-aggiorna.service" <<EOF
[Unit]
Description=Fub: costruisce e installa l'app quando main cambia

[Service]
Type=oneshot
Nice=10
# Un giro bloccato (rete, sospensione) non tiene fermo il timer per sempre;
# il limite sta sopra la somma delle attese dello script (lucchetto 2 h, rete,
# build, guardia della reattività fino a 1 h e 40 min).
TimeoutStartSec=6h
$(for x in ${FUB_LIMITI:-}; do echo "$x"; done)
# bash -l: il PATH di cargo e node è quello del login, come per cl.sh.
ExecStart=/bin/bash -lc '%h/.local/bin/fub-aggiorna'
EOF
    command cat > "$UNITA/fub-aggiorna.timer" <<EOF
[Unit]
Description=Fub: guarda main ogni ${FUB_OGNI:-10min}

[Timer]
OnBootSec=3min
OnUnitInactiveSec=${FUB_OGNI:-10min}

[Install]
WantedBy=timers.target
EOF
    systemctl --user daemon-reload && systemctl --user enable --now fub-aggiorna.timer >/dev/null 2>&1 \
      && echo "timer acceso: ogni ${FUB_OGNI:-10min} (il primo giro parte adesso)" || { echo "timer non acceso"; exit 1; }
    systemctl --user start --no-block fub-aggiorna.service
    exit 0
    ;;
  --mostra)
    echo "installata: $(command cat "$OPT/versione" 2>/dev/null || echo nessuna)"
    echo "main ora:   $(git ls-remote "$(git -C "$FUB_CLONE" remote get-url origin)" refs/heads/main 2>/dev/null | cut -c1-12)"
    echo "~/.local/bin/fub -> $(readlink -f "$HOME/.local/bin/fub" 2>/dev/null)"
    systemctl --user list-timers fub-aggiorna.timer --no-pager 2>/dev/null | sed -n 2p
    [ -f "$REG" ] && tail -n 6 "$REG"
    exit 0
    ;;
  "") ;;
  *)
    echo "uso: aggiorna-pc.sh [--installa|--stato|--spegni|--accendi|--mostra]" >&2
    exit 2
    ;;
esac

log() { echo "$(date '+%m-%d %H:%M') $*" >> "$REG"; }
avvisa() {
  # L'avviso del desktop, se c'è una sessione grafica; senza, resta il registro.
  DBUS_SESSION_BUS_ADDRESS=${DBUS_SESSION_BUS_ADDRESS:-unix:path=/run/user/$(id -u)/bus} \
    notify-send -a Fub -i fub "$1" "$2" >/dev/null 2>&1 || true
}
mkdir -p "$OPT"

origine=$(git -C "$FUB_CLONE" remote get-url origin) || { log "clone $FUB_CLONE non trovato"; exit 1; }
nuovo=$(timeout 120 git ls-remote "$origine" refs/heads/main | cut -f1)
[ -n "$nuovo" ] || { log "main non raggiungibile"; exit 1; }
[ "$nuovo" = "$(command cat "$OPT/versione" 2>/dev/null)" ] && exit 0
# Un commit che non si costruisce non si riprova a ogni giro: si aspetta il prossimo.
[ "$nuovo" = "$(command cat "$OPT/fallito" 2>/dev/null)" ] && exit 0

# Lo stesso lucchetto di `cl.sh`: mai insieme a una prova degli agenti.
exec 9>/tmp/fub-strumenti-cluster.lock
flock -w 7200 9 || { log "lucchetto occupato da due ore: riprovo al prossimo giro"; exit 0; }

# Come in cl.sh e deb.sh, l'ambiente si legge senza `set -u`.
set +u; eval "${FUB_ENV:-}"; set -u
cd "$FUB_CLONE" || exit 1
timeout 600 git fetch -q --depth 1 origin main && git checkout -qf --detach FETCH_HEAD || { log "fetch fallito"; exit 1; }
# Durante l'attesa del lucchetto main può essere andato avanti: vale ciò che
# si costruisce davvero.
nuovo=$(git rev-parse HEAD)
[ "$nuovo" = "$(command cat "$OPT/versione" 2>/dev/null)" ] && exit 0
[ "$nuovo" = "$(command cat "$OPT/fallito" 2>/dev/null)" ] && exit 0
corto=$(git rev-parse --short=9 HEAD)
# Le dipendenze npm del clone non si reinstallano qui (sono condivise con le
# prove degli agenti): se il lockfile è cambiato dall'ultima build, il
# registro lo dice, perché una build fallita si capisca subito.
blocco=$(sha256sum apps/client/package-lock.json 2>/dev/null | cut -c1-16)
[ -n "$blocco" ] && [ -f "$OPT/lockfile" ] && [ "$blocco" != "$(command cat "$OPT/lockfile")" ] \
  && log "apps/client/package-lock.json è cambiato: se la build fallisce, serve npm ci nel clone"
log "costruisco $corto: $(git log -1 --format=%s | cut -c1-80)"
if ! cargo tauri build --config crates/fub-app/tauri.conf.json --bundles deb > "$OPT/build.log" 2>&1; then
  echo "$nuovo" > "$OPT/fallito"
  log "build di $corto fallita (registro: $OPT/build.log)"
  avvisa "Fub non aggiornato" "La versione $corto non si è costruita: resta quella di prima."
  exit 1
fi
bin=${CARGO_TARGET_DIR:-$FUB_CLONE/target}/release/fub
install -m 755 "$bin" "$OPT/.fub-$corto.nuovo" && mv -f "$OPT/.fub-$corto.nuovo" "$OPT/fub-$corto" || { log "copia fallita"; exit 1; }

# Il vecchio eseguibile messo a mano in ~/.local/bin si tiene da parte, una volta.
if [ "${FUB_COLLEGA:-1}" = 0 ]; then
  { ln -sfn "$OPT/fub-$corto" "$OPT/.attuale.nuovo" && mv -Tf "$OPT/.attuale.nuovo" "$OPT/fub-attuale"; } ||
    { log "collegamento non aggiornato: resta la versione di prima"; exit 1; }
else
  if [ -f "$HOME/.local/bin/fub" ] && [ ! -L "$HOME/.local/bin/fub" ]; then
    mv "$HOME/.local/bin/fub" "$OPT/fub-precedente-a-mano"
    log "il vecchio ~/.local/bin/fub è ora $OPT/fub-precedente-a-mano"
  fi
  mkdir -p "$HOME/.local/bin"
  { ln -sfn "$OPT/fub-$corto" "$OPT/.attuale.nuovo" && mv -Tf "$OPT/.attuale.nuovo" "$OPT/fub-attuale" \
    && ln -sfn "$OPT/fub-attuale" "$HOME/.local/bin/fub"; } || { log "collegamenti non aggiornati: resta la versione di prima"; exit 1; }
fi

menu=$HOME/.local/share/applications/Fub.desktop
if [ "${FUB_COLLEGA:-1}" != 0 ] && [ -f /usr/share/applications/Fub.desktop ] && [ ! -f "$menu" ]; then
  mkdir -p "$(dirname "$menu")"
  sed "s|^Exec=fub|Exec=$HOME/.local/bin/fub|" /usr/share/applications/Fub.desktop > "$menu"
fi

deb=$(ls -t "${CARGO_TARGET_DIR:-$FUB_CLONE/target}"/release/bundle/deb/*.deb 2>/dev/null | head -n 1)
[ -n "$deb" ] && mkdir -p "$FUB_DEB_DIR" && cp "$deb" "$FUB_DEB_DIR/${FUB_DEB_NOME:-$(basename "$deb")}"

# Scritta per intero o per niente: un disco pieno non lascia un file vuoto.
{ echo "$nuovo" > "$OPT/.versione.nuova" && mv -f "$OPT/.versione.nuova" "$OPT/versione"; } || { log "versione non registrata"; exit 1; }
[ -n "$blocco" ] && echo "$blocco" > "$OPT/lockfile"
rm -f "$OPT/fallito"
# Le ultime tre versioni bastano per tornare indietro a mano; resta anche
# quella che il portatile ha detto di avere (aggiorna-laptop.sh), da cui parte
# la sua prossima differenza.
tieni=$(command cat "$OPT/tieni-laptop" 2>/dev/null)
ls -t "$OPT"/fub-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f] 2>/dev/null \
  | grep -vx "$OPT/fub-${tieni:-nessuna}" | tail -n +4 | xargs -r rm -f
log "installata $corto"
avvisa "Fub aggiornato" "C'è la versione $corto: si usa dalla prossima apertura di Fub."

# La guardia della reattività: sulla versione appena installata, il giro
# dell'app vera (`bench/webview/giro.mjs`) e gli scenari S1 (digitazione), S2
# (cambio di nota) e S6 (avvio) del banco WebView, sotto Xvfb, ancora col
# lucchetto. I numeri si confrontano con la mediana delle ultime cinque
# versioni di main: oltre una volta e un quarto (e oltre un margine in ms) si
# rimisura una volta a PC scarico, e se peggiora ancora va una riga in $OPT/allarmi, che il
# custode dell'agente legge. Anche una tappa del giro che non arriva più o un
# errore nuovo della pagina. L'app e le misure vanno nella cache di
# `app-vera.sh` (~/fub-cluster/app-vera/<commit>), che le riusa come punto di
# partenza delle PR. FUB_GUARDIA=0 la spegne.
[ "${FUB_GUARDIA:-1}" = 0 ] && exit 0
CACHE=$HOME/fub-cluster/app-vera; G=$CACHE/$nuovo
mkdir -p "$G" && install -m 755 "$OPT/fub-$corto" "$G/fub" || exit 0
# Il timer eredita l'ambiente della sessione grafica del PC: con qualcuno
# collegato (niri, Wayland) c'è WAYLAND_DISPLAY, e GTK aprirebbe l'app sullo
# schermo vero invece che in Xvfb (il banco degli scenari si rifiuta di
# partire, il giro no). Senza quella variabile e con GTK in X11 tutto resta
# nello schermo finto, come quando lo lancia ssh.
X=(env -u WAYLAND_DISPLAY GDK_BACKEND=x11 xvfb-run -a -s "-screen 0 1280x800x24 -maxclients 2048 -noreset")
cd "$FUB_CLONE/apps/client" || exit 0
# Il lucchetto «misura» ferma la corsia leggera di cl.sh mentre si misurano
# i tempi: un Vitest accanto li sporcherebbe.
M=(flock -x /tmp/fub-strumenti-misura.lock)
scenari() { "${M[@]}" timeout 2400 "${X[@]}" node bench/webview/run.mjs --app="$G/fub" --only=S1,S2,S6 --out="$1" --native-driver=/usr/bin/WebKitWebDriver > "$1.log" 2>&1; }
[ -f "$G/giro/giro.json" ] || "${M[@]}" timeout 1200 "${X[@]}" node bench/webview/giro.mjs --app="$G/fub" --out="$G/giro" --commit="$nuovo" --native-driver=/usr/bin/WebKitWebDriver > "$G/giro.log" 2>&1
[ -f "$G/scenari/referto.json" ] || scenari "$G/scenari"
# I gesti dell'app vera (`bench/webview/gesti.mjs`): scrivere, rinominare,
# cestinare, riaprire, con l'esito letto sul disco. Quelli rossi si rifanno una
# volta: un gesto perso sotto carico non è un difetto, due volte di fila sì.
gesti() { "${M[@]}" timeout 900 "${X[@]}" node bench/webview/gesti.mjs --app="$G/fub" --out="$1" --commit="$nuovo" --native-driver=/usr/bin/WebKitWebDriver > "$1.log" 2>&1; }
rossi_gesti=
if [ -f bench/webview/gesti.mjs ] && [ ! -f "$G/gesti/gesti.json" ] && ! gesti "$G/gesti" && ! gesti "$G/gesti-2"; then
  rossi_gesti=$(grep -E '^(✗|errore della pagina)' "$G/gesti-2.log" || echo "✗ i gesti non sono arrivati in fondo ($G/gesti-2.log)")
fi
prima=$(grep -v "^$nuovo$" "$CACHE/main.txt" 2>/dev/null | tail -n 5)
echo "$nuovo" >> "$CACHE/main.txt"
confronta() { # <referti di adesso>: le righe dei numeri, «PEGGIORA» davanti
  node - "$CACHE" "$*" $prima <<'NODE'
const fs = require("node:fs");
const [cache, now, ...before] = process.argv.slice(2);
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")).results ?? {}; } catch { return {}; } };
const value = (r, key) => r[key.split(".")[0]]?.values?.[key];
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const nows = now.split(" ").map(read);
const past = before.map((c) => read(`${cache}/${c}/scenari/referto.json`));
const KEYS = { "S1.keyToPaint.p95": 15, "S2.noteSwitch.p95": 15, "S6.coldStart": 150 };
for (const [key, floor] of Object.entries(KEYS)) {
  // Rimisurato: vale la misura migliore, il rumore va solo in su.
  const ys = nows.map((r) => value(r, key)).filter((v) => typeof v === "number");
  const xs = past.map((r) => value(r, key)).filter((v) => typeof v === "number");
  if (!ys.length) { console.log(`PEGGIORA ${key}: nessuna misura (${Object.values(nows[0])[0]?.error ?? "il banco non è arrivato in fondo"})`); continue; }
  const y = Math.min(...ys), x = median(xs);
  if (x === null) { console.log(`${key}: ${Math.round(y)} ms (nessuna versione di prima)`); continue; }
  console.log(`${y > x * 1.25 && y - x > floor ? "PEGGIORA " : ""}${key}: ${Math.round(y)} ms, mediana delle ultime ${xs.length} versioni ${Math.round(x)} ms`);
}
NODE
}
righe=$(confronta "$G/scenari/referto.json")
if grep -q '^PEGGIORA' <<<"$righe"; then
  # Un programma pesante accanto rallenta anche la rimisura: si aspetta che il
  # PC si calmi (carico sotto un quarto dei core), al più dieci minuti.
  for _ in $(seq 1 60); do
    awk -v c="$(nproc)" '{ exit !($1 < c / 4) }' /proc/loadavg && break
    sleep 10
  done
  carico=$(cut -d' ' -f1 /proc/loadavg)
  rm -rf "$G/scenari-2"; scenari "$G/scenari-2"
  righe=$(confronta "$G/scenari/referto.json" "$G/scenari-2/referto.json")
fi
precedente=$(tail -n 1 <<<"$prima")
if [ -n "$precedente" ] && [ -f "$CACHE/$precedente/giro/giro.json" ]; then
  # Le foto di main cambiano con le PR unite: contano solo le tappe perse e
  # gli errori nuovi della pagina.
  giro=$(node bench/webview/giro.mjs --confronta="$CACHE/$precedente/giro" --con="$G/giro" --out="$CACHE/confronti/main-$corto" | grep -E '^(tappa|errore)')
fi
log "guardia $corto: $(tr '\n' ';' <<<"$righe")"
titolo=$(git -C "$FUB_CLONE" log -1 --format=%s | cut -c1-60)
{ grep '^PEGGIORA' <<<"$righe" | while IFS= read -r r; do echo "main $corto ($titolo) è più lento nell'app vera: ${r#PEGGIORA } (carico del PC alla rimisura: ${carico:-?} su $(nproc) core)"; done
  [ -n "$rossi_gesti" ] && while IFS= read -r r; do echo "main $corto, gesto nell'app vera: $(cut -c1-300 <<<"$r")"; done <<<"$rossi_gesti"
  [ -n "${giro:-}" ] && while IFS= read -r r; do echo "main $corto, giro dell'app vera: $r"; done <<<"$giro"
} >> "$OPT/allarmi"
ls -dt "$CACHE"/[0-9a-f]*/ 2>/dev/null | tail -n +21 | xargs -r rm -rf
