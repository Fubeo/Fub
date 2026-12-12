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
        printf 'FUB_ENV=%q\n' "${FUB_CLUSTER_ENV:-}"
        printf 'FUB_DEB_DIR=%q\nFUB_DEB_NOME=%q\n' "${FUB_DEB_DIR:-~/Fub-build}" "${FUB_DEB_NOME:-}"
        printf 'FUB_OGNI=%q\n' "${FUB_AGGIORNA_OGNI:-10min}"
      } > "$conf"
      ssh "$FUB_CLUSTER" 'mkdir -p ~/.local/bin ~/.config/fub-aggiorna' || exit 1
      # Su un nome provvisorio, poi al suo posto: un giro che sta leggendo lo
      # script non se lo vede cambiare sotto.
      scp -q "$(readlink -f "$0")" "$FUB_CLUSTER:.local/bin/.fub-aggiorna.nuovo" || exit 1
      scp -q "$conf" "$FUB_CLUSTER:.config/fub-aggiorna/.conf.nuovo" || exit 1
      ssh "$FUB_CLUSTER" 'chmod +x ~/.local/bin/.fub-aggiorna.nuovo && mv -f ~/.local/bin/.fub-aggiorna.nuovo ~/.local/bin/fub-aggiorna && mv -f ~/.config/fub-aggiorna/.conf.nuovo ~/.config/fub-aggiorna/conf && ~/.local/bin/fub-aggiorna --accendi'
      exit $?
      ;;
    --stato)
      exec ssh "$FUB_CLUSTER" '~/.local/bin/fub-aggiorna --mostra'
      ;;
    --spegni)
      exec ssh "$FUB_CLUSTER" 'systemctl --user disable --now fub-aggiorna.timer && echo "timer spento"'
      ;;
  esac
fi

# Da qui in giù gira sul cluster.
CONF=$HOME/.config/fub-aggiorna/conf
[ -f "$CONF" ] && . "$CONF"
# I percorsi restano testo: solo una `~` in testa diventa la casa.
FUB_CLONE=${FUB_CLONE:-~/fub-cluster/Fub-release}
FUB_CLONE=${FUB_CLONE/#\~/$HOME}
FUB_DEB_DIR=${FUB_DEB_DIR:-~/Fub-build}
FUB_DEB_DIR=${FUB_DEB_DIR/#\~/$HOME}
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
# Un giro bloccato (rete, sospensione) non tiene fermo il timer per sempre.
TimeoutStartSec=3h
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
if [ -f "$HOME/.local/bin/fub" ] && [ ! -L "$HOME/.local/bin/fub" ]; then
  mv "$HOME/.local/bin/fub" "$OPT/fub-precedente-a-mano"
  log "il vecchio ~/.local/bin/fub è ora $OPT/fub-precedente-a-mano"
fi
mkdir -p "$HOME/.local/bin"
{ ln -sfn "$OPT/fub-$corto" "$OPT/.attuale.nuovo" && mv -Tf "$OPT/.attuale.nuovo" "$OPT/fub-attuale" \
  && ln -sfn "$OPT/fub-attuale" "$HOME/.local/bin/fub"; } || { log "collegamenti non aggiornati: resta la versione di prima"; exit 1; }

menu=$HOME/.local/share/applications/Fub.desktop
if [ -f /usr/share/applications/Fub.desktop ] && [ ! -f "$menu" ]; then
  mkdir -p "$(dirname "$menu")"
  sed "s|^Exec=fub|Exec=$HOME/.local/bin/fub|" /usr/share/applications/Fub.desktop > "$menu"
fi

deb=$(ls -t "${CARGO_TARGET_DIR:-$FUB_CLONE/target}"/release/bundle/deb/*.deb 2>/dev/null | head -n 1)
[ -n "$deb" ] && mkdir -p "$FUB_DEB_DIR" && cp "$deb" "$FUB_DEB_DIR/${FUB_DEB_NOME:-$(basename "$deb")}"

# Scritta per intero o per niente: un disco pieno non lascia un file vuoto.
{ echo "$nuovo" > "$OPT/.versione.nuova" && mv -f "$OPT/.versione.nuova" "$OPT/versione"; } || { log "versione non registrata"; exit 1; }
[ -n "$blocco" ] && echo "$blocco" > "$OPT/lockfile"
rm -f "$OPT/fallito"
# Le ultime tre versioni bastano per tornare indietro a mano.
ls -t "$OPT"/fub-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f] 2>/dev/null | tail -n +4 | xargs -r rm -f
log "installata $corto"
avvisa "Fub aggiornato" "C'è la versione $corto: si usa dalla prossima apertura di Fub."
