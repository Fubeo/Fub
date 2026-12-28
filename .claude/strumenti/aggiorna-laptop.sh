#!/bin/bash
# aggiorna-laptop.sh: tiene l'app Fub di un portatile allineata a `main`
# senza costruirla lì. Il cluster la costruisce già a ogni versione
# (aggiorna-pc.sh); il portatile, quando è acceso, chiede al cluster se c'è
# una versione nuova e la scarica come differenza dalla sua (zstd
# --patch-from: di solito qualche centinaio di KB invece di 260 MB). Un
# portatile spento a lungo non perde niente: il cluster tiene da parte la
# versione che il portatile ha detto di avere, e se manca comunque si scarica
# l'eseguibile intero compresso (circa 60 MB).
#
#   aggiorna-laptop.sh --installa  (da questa macchina) prepara il portatile
#                                  $FUB_LAPTOP: chiave, script, timer; e sul
#                                  cluster la chiave che sa solo servire l'app
#   aggiorna-laptop.sh --stato     (da questa macchina) cosa ha il portatile,
#                                  o l'ultima volta che il cluster l'ha visto
#   aggiorna-laptop.sh --spegni    (da questa macchina) ferma il timer
#   aggiorna-laptop.sh             (sul portatile, dal timer) un giro
#   aggiorna-laptop.sh --ora       (sul portatile) un giro subito
#   aggiorna-laptop.sh --deb       (sul portatile) scarica il pacchetto .deb
#                                  di adesso in $FUB_DEB_DIR, per chi vuole
#                                  installarlo nel sistema
#   aggiorna-laptop.sh --servi     (sul cluster, comando forzato della chiave
#                                  del portatile) risponde a una richiesta
#
# Sul portatile installa come aggiorna-pc.sh sul cluster: l'eseguibile in
# ~/.local/opt/fub/fub-<commit> (le ultime tre versioni), il collegamento
# ~/.local/bin/fub, e la voce di menu con l'icona in ~/.local/share. Un Fub
# già aperto continua con la versione vecchia; la nuova parte alla prossima
# apertura, e un avviso del desktop lo dice.
#
# La chiave del portatile sul cluster ha `restrict` e un comando forzato:
# può solo chiedere la versione, l'eseguibile, la voce di menu e il .deb.
#
# Nel local mode (`fub modo local`) il «cluster» che serve il portatile è
# questa macchina: il portatile la raggiunge a FUB_CLUSTER_INDIRIZZO (nella
# conf del local mode), e ne riconosce la chiave dell'host di sshd.
# `fub modo` rifà --installa a ogni cambio di modo.
set -u

OPT=$HOME/.local/opt/fub
esadecimale() { [[ $1 =~ ^[0-9a-f]{9}([0-9a-f]{31})?$ ]]; }
# La cartella del pacchetto: la scrive `--installa` (qui e in aggiorna-pc.sh)
# nella conf della macchina dove gira; `~` o `$HOME` in testa sono la casa.
cartella_deb() {
  local d; d=$(. "$HOME/.config/fub-aggiorna/conf" 2>/dev/null; printf '%s' "${FUB_DEB_DIR:-}")
  d=${d:-"~/Fub-build"}; d=${d/#\~\//$HOME/}; printf '%s' "${d/#\$HOME\//$HOME/}"
}

# --- Da questa macchina -----------------------------------------------------
if [ "${1:-}" = "--installa" ] || [ "${1:-}" = "--stato" ] || [ "${1:-}" = "--spegni" ]; then
  . "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
  [ -n "${FUB_LAPTOP:-}" ] || { echo "nessun portatile in $FUB_CONF (FUB_LAPTOP)" >&2; exit 2; }
  L=(ssh -T -o ConnectTimeout=15 -o BatchMode=yes "$FUB_LAPTOP")
  case "$1" in
    --installa)
      # Il portatile raggiunge il cluster allo stesso indirizzo di questa
      # macchina, e ne riconosce la chiave come la riconosce lei.
      if cluster_qui; then
        cl_host=${FUB_CLUSTER_INDIRIZZO:-}; cl_user=$(id -un)
        [ -n "$cl_host" ] || { echo "local mode: manca FUB_CLUSTER_INDIRIZZO (come il portatile raggiunge questa macchina) in $FUB_CONF_LOCAL" >&2; exit 2; }
        noti=$(for k in /etc/ssh/ssh_host_*_key.pub; do [ -r "$k" ] && printf '%s %s\n' "$cl_host" "$(cut -d' ' -f1,2 "$k")"; done)
        [ -n "$noti" ] || { echo "non leggo le chiavi dell'host di sshd di questa macchina (/etc/ssh)" >&2; exit 1; }
      else
        cl_host=$(ssh -G "$FUB_CLUSTER" | awk '$1 == "hostname" {print $2}')
        cl_user=$(ssh -G "$FUB_CLUSTER" | awk '$1 == "user" {print $2}')
        noti=$(ssh-keygen -F "$cl_host" 2>/dev/null | grep -v '^#')
        [ -n "$noti" ] || { echo "la chiave del cluster ($cl_host) non è in known_hosts di questa macchina" >&2; exit 1; }
      fi
      "${L[@]}" 'mkdir -p ~/.local/bin ~/.config/fub-aggiorna ~/.ssh && chmod 700 ~/.ssh &&
        { [ -f ~/.ssh/id_fub_aggiorna ] || ssh-keygen -q -t ed25519 -N "" -C fub-aggiorna-laptop -f ~/.ssh/id_fub_aggiorna; } &&
        cat ~/.ssh/id_fub_aggiorna.pub' > "${TMPDIR:-/tmp}/.fub-laptop.pub" || { echo "portatile $FUB_LAPTOP non raggiungibile" >&2; exit 1; }
      pub=$(command cat "${TMPDIR:-/tmp}/.fub-laptop.pub"); rm -f "${TMPDIR:-/tmp}/.fub-laptop.pub"
      [[ $pub =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+\ fub-aggiorna-laptop$ ]] || { echo "chiave del portatile inattesa: $pub" >&2; exit 1; }
      corpo=$(cut -d' ' -f2 <<<"$pub")
      # Sul cluster: lo script che serve, poi la chiave con il comando forzato
      # (una riga sola: quella vecchia della stessa chiave si toglie).
      sul_cluster 'mkdir -p ~/.local/bin ~/.ssh && chmod 700 ~/.ssh' || exit 1
      al_cluster "$(readlink -f "$0")" .local/bin/.fub-servi-laptop.nuovo || exit 1
      sul_cluster "chmod +x ~/.local/bin/.fub-servi-laptop.nuovo && mv -f ~/.local/bin/.fub-servi-laptop.nuovo ~/.local/bin/fub-servi-laptop &&
        touch ~/.ssh/authorized_keys && n=\$(mktemp ~/.ssh/.ak.XXXXXX) &&
        { grep -vF '$corpo' ~/.ssh/authorized_keys > \"\$n\" || [ \$? = 1 ]; } &&
        echo \"restrict,command=\\\"\$HOME/.local/bin/fub-servi-laptop --servi\\\" $pub\" >> \"\$n\" &&
        chmod 600 \"\$n\" && mv -f \"\$n\" ~/.ssh/authorized_keys" || { echo "chiave non registrata sul cluster" >&2; exit 1; }
      conf=$(mktemp); trap 'rm -f "$conf"' EXIT
      printf 'FUB_SERVITORE=%q\nFUB_OGNI=%q\nFUB_DEB_DIR=%q\n' "$cl_user@$cl_host" "${FUB_LAPTOP_OGNI:-15}" "${FUB_DEB_DIR:-~/Fub-build}" > "$conf"
      scp -q "$(readlink -f "$0")" "$FUB_LAPTOP:.local/bin/.fub-aggiorna.nuovo" || exit 1
      scp -q "$conf" "$FUB_LAPTOP:.config/fub-aggiorna/.conf.nuovo" || exit 1
      printf '%s\n' "$noti" | "${L[@]}" 'cat > ~/.config/fub-aggiorna/known_hosts &&
        chmod +x ~/.local/bin/.fub-aggiorna.nuovo && mv -f ~/.local/bin/.fub-aggiorna.nuovo ~/.local/bin/fub-aggiorna &&
        mv -f ~/.config/fub-aggiorna/.conf.nuovo ~/.config/fub-aggiorna/conf && ~/.local/bin/fub-aggiorna --accendi'
      exit $?
      ;;
    --stato)
      "${L[@]}" '~/.local/bin/fub-aggiorna --mostra' 2>/dev/null && exit 0
      echo "portatile $FUB_LAPTOP spento o non raggiungibile; dal cluster:"
      sul_cluster 'f=~/.local/opt/fub/tieni-laptop; echo "versione di main sul cluster: $(cut -c1-9 ~/.local/opt/fub/versione)";
        [ -f "$f" ] && echo "il portatile aveva $(cat "$f") il $(date -r "$f" "+%d/%m %H:%M")" || echo "il portatile non si è mai fatto vivo"'; exit $?
      ;;
    --spegni)
      exec "${L[@]}" 'systemctl --user disable --now fub-aggiorna.timer && echo "timer spento"'
      ;;
  esac
fi

# --- Sul cluster: il comando forzato della chiave del portatile -------------
if [ "${1:-}" = "--servi" ]; then
  # Solo parole note e commit esadecimali: il resto si rifiuta.
  read -r -a r <<<"${SSH_ORIGINAL_COMMAND:-}"
  CACHE=$OPT/laptop; mkdir -p "$CACHE"
  attuale=$(command cat "$OPT/versione" 2>/dev/null); a=${attuale:0:9}
  [ -n "$a" ] && [ -f "$OPT/fub-$a" ] || { echo "nessuna versione installata sul cluster" >&2; exit 3; }
  case "${r[0]:-}" in
    versione) # versione [<la mia>]: «<commit> <sha256>» di quella di adesso
      if [ -n "${r[1]:-}" ] && esadecimale "${r[1]}"; then
        # Si tiene da parte, perché la prossima differenza parta da lì.
        echo "${r[1]:0:9}" > "$OPT/.tieni-laptop.nuovo" && mv -f "$OPT/.tieni-laptop.nuovo" "$OPT/tieni-laptop"
      fi
      [ -f "$OPT/fub-$a.sha256" ] ||
        { t=$(mktemp "$OPT/.sha.XXXXXX") && sha256sum "$OPT/fub-$a" | cut -d' ' -f1 > "$t" && [ -s "$t" ] && mv -f "$t" "$OPT/fub-$a.sha256"; }
      echo "$attuale $(command cat "$OPT/fub-$a.sha256")"
      ;;
    binario) # binario <da>|- <a>: la differenza da <da>, o l'intero con «-»
      da=${r[1]:-}; [ "${r[2]:-}" = "$a" ] || exit 4
      if [ "$da" = - ]; then out=$CACHE/intero-$a.zst; arg=(--long=27)
      else
        esadecimale "$da" && [ -f "$OPT/fub-$da" ] || exit 3
        out=$CACHE/$da-$a.zst; arg=(--long=31 "--patch-from=$OPT/fub-$da")
      fi
      if [ ! -f "$out" ]; then
        nice -n 10 zstd -q -19 -T4 "${arg[@]}" "$OPT/fub-$a" -o "$out.$$" && mv -f "$out.$$" "$out" || { rm -f "$out.$$"; exit 5; }
      fi
      command cat "$out"
      # La cache tiene solo le differenze verso la versione di adesso.
      find "$CACHE" -name '*.zst' ! -name "*-$a.zst" -delete 2>/dev/null
      for f in "$OPT"/fub-*.sha256; do [ -f "${f%.sha256}" ] || rm -f "$f"; done
      ;;
    menu) # le icone e la voce di menu del .deb di adesso, come tar
      deb=$(ls -t "$(cartella_deb)"/*.deb 2>/dev/null | head -n 1); [ -n "$deb" ] || exit 3
      t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
      dpkg-deb --fsys-tarfile "$deb" | tar -x -C "$t" --exclude='*usr/bin*'
      tar -c -C "$t/usr/share" .
      ;;
    deb) deb=$(ls -t "$(cartella_deb)"/*.deb 2>/dev/null | head -n 1); [ -n "$deb" ] || exit 3; command cat "$deb" ;;
    *) echo "richiesta sconosciuta" >&2; exit 2 ;;
  esac
  exit $?
fi

# --- Sul portatile ----------------------------------------------------------
CFG=$HOME/.config/fub-aggiorna
[ -f "$CFG/conf" ] && . "$CFG/conf"
REG=$OPT/aggiorna.log
UNITA=$HOME/.config/systemd/user
S=(ssh -i "$HOME/.ssh/id_fub_aggiorna" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20
   -o ServerAliveInterval=15 -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$CFG/known_hosts" "${FUB_SERVITORE:-}")
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$REG"; }
avvisa() {
  DBUS_SESSION_BUS_ADDRESS=${DBUS_SESSION_BUS_ADDRESS:-unix:path=/run/user/$(id -u)/bus} \
    notify-send -a Fub -i fub "$1" "$2" >/dev/null 2>&1 || true
}
mkdir -p "$OPT"

case "${1:-}" in
  --accendi)
    mkdir -p "$UNITA"
    command cat > "$UNITA/fub-aggiorna.service" <<EOF
[Unit]
Description=Fub: scarica dal cluster l'app di main quando cambia
After=network-online.target

[Service]
Type=oneshot
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=1h
ExecStart=%h/.local/bin/fub-aggiorna
EOF
    # Ore del calendario e Persistent: un giro saltato mentre il portatile
    # dormiva o era spento parte subito al risveglio o all'accensione.
    command cat > "$UNITA/fub-aggiorna.timer" <<EOF
[Unit]
Description=Fub: chiede al cluster ogni ${FUB_OGNI:-15} minuti se main è cambiato

[Timer]
OnCalendar=*:0/${FUB_OGNI:-15}
Persistent=true
OnStartupSec=1min
RandomizedDelaySec=30s

[Install]
WantedBy=timers.target
EOF
    systemctl --user daemon-reload && systemctl --user enable --now fub-aggiorna.timer >/dev/null 2>&1 \
      && echo "timer acceso sul portatile: ogni ${FUB_OGNI:-15} minuti e all'accensione (il primo giro parte adesso)" \
      || { echo "timer non acceso"; exit 1; }
    command -v zstd >/dev/null || echo "manca zstd: sudo apt install zstd"
    systemctl --user start --no-block fub-aggiorna.service
    exit 0
    ;;
  --mostra)
    v=$(command cat "$OPT/versione" 2>/dev/null)
    [ -n "$v" ] || v=nessuna
    echo "installata sul portatile: ${v:0:9}"
    [ -L "$HOME/.local/bin/fub" ] && echo "~/.local/bin/fub -> $(readlink -f "$HOME/.local/bin/fub")"
    systemctl --user list-timers fub-aggiorna.timer --no-pager 2>/dev/null | sed -n 2p
    [ -f "$REG" ] && tail -n 6 "$REG"
    exit 0
    ;;
  --deb)
    d=$(cartella_deb); mkdir -p "$d"
    timeout 3600 "${S[@]}" deb > "$d/.Fub.deb.parziale" && dpkg-deb -f "$d/.Fub.deb.parziale" Version >/dev/null \
      && mv -f "$d/.Fub.deb.parziale" "$d/Fub_amd64.deb" \
      && echo "scaricato $d/Fub_amd64.deb: sudo apt install $d/Fub_amd64.deb" \
      || { rm -f "$d/.Fub.deb.parziale"; echo "pacchetto non scaricato"; exit 1; }
    exit 0
    ;;
  --ora | "") ;;
  *) echo "uso: aggiorna-laptop.sh [--installa|--stato|--spegni|--ora|--deb|--mostra|--accendi]" >&2; exit 2 ;;
esac

# Un giro alla volta: il timer e un --ora a mano non si pestano.
exec 9>"$OPT/.lucchetto"
flock -n 9 || exit 0
command -v zstd >/dev/null || { log "manca zstd (sudo apt install zstd)"; exit 1; }
mia=$(command cat "$OPT/versione" 2>/dev/null); miacorto=${mia:0:9}
if ! risposta=$(timeout 90 "${S[@]}" versione "${miacorto:--}" 2>/dev/null); then
  # Fuori casa senza rete, o il cluster spento: si riprova al prossimo giro,
  # e il registro lo dice una volta sola.
  tail -n 1 "$REG" 2>/dev/null | grep -q 'cluster non raggiungibile' || log "cluster non raggiungibile: riprovo ai prossimi giri"
  exit 0
fi
read -r nuovo sha <<<"$risposta"
esadecimale "$nuovo" && [[ $sha =~ ^[0-9a-f]{64}$ ]] || { log "risposta inattesa dal cluster: ${risposta:0:80}"; exit 1; }
[ "$nuovo" = "$mia" ] && exit 0
corto=${nuovo:0:9}
p=$OPT/.fub-$corto.parziale
rm -f "$p" "$p.zst"
modo=differenza
# Già scaricata a un giro di prima che non è arrivato in fondo (per esempio
# per le librerie mancanti): non si riscarica.
if [ -f "$OPT/fub-$corto" ] && [ "$(sha256sum "$OPT/fub-$corto" | cut -d' ' -f1)" = "$sha" ]; then
  cp "$OPT/fub-$corto" "$p"; : > "$p.zst"; modo="già scaricata"
elif ! { [ -f "$OPT/fub-$miacorto" ] && timeout 1800 "${S[@]}" binario "$miacorto" "$corto" > "$p.zst" \
       && zstd -q -d --long=31 --patch-from="$OPT/fub-$miacorto" "$p.zst" -o "$p"; }; then
  rm -f "$p" "$p.zst"; modo=intero
  timeout 3600 "${S[@]}" binario - "$corto" > "$p.zst" && zstd -q -d --long=27 "$p.zst" -o "$p" \
    || { rm -f "$p" "$p.zst"; log "scaricamento di $corto non riuscito: riprovo al prossimo giro"; exit 1; }
fi
peso=$(du -k "$p.zst" | cut -f1); rm -f "$p.zst"
[ "$(sha256sum "$p" | cut -d' ' -f1)" = "$sha" ] || { rm -f "$p"; log "$corto scaricata ma diversa da quella del cluster: scartata"; exit 1; }
chmod 755 "$p" && mv -f "$p" "$OPT/fub-$corto" || { log "copia fallita"; exit 1; }

# Le librerie di sistema che l'app vuole (quelle del .deb: WebKitGTK e GTK).
manca=$(ldd "$OPT/fub-$corto" 2>/dev/null | awk '/not found/ {print $1}' | tr '\n' ' ')
if [ -n "$manca" ]; then
  # Detto una volta per versione, non a ogni giro.
  riga="a $corto mancano librerie di sistema: $manca(sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0)"
  tail -n 1 "$REG" 2>/dev/null | grep -qF -- "$riga" && exit 1
  log "$riga"
  avvisa "Fub non aggiornato" "Mancano librerie di sistema: sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0"
  exit 1
fi

if [ -f "$HOME/.local/bin/fub" ] && [ ! -L "$HOME/.local/bin/fub" ]; then
  mv "$HOME/.local/bin/fub" "$OPT/fub-precedente-a-mano"
  log "il vecchio ~/.local/bin/fub è ora $OPT/fub-precedente-a-mano"
fi
mkdir -p "$HOME/.local/bin"
{ ln -sfn "$OPT/fub-$corto" "$OPT/.attuale.nuovo" && mv -Tf "$OPT/.attuale.nuovo" "$OPT/fub-attuale" \
  && ln -sfn "$OPT/fub-attuale" "$HOME/.local/bin/fub"; } || { log "collegamenti non aggiornati: resta la versione di prima"; exit 1; }

# La voce di menu e le icone, una volta (dal .deb del cluster).
menu=$HOME/.local/share/applications/Fub.desktop
if [ ! -f "$menu" ]; then
  t=$(mktemp -d)
  if timeout 300 "${S[@]}" menu | tar -x -C "$t" 2>/dev/null && [ -f "$t/applications/Fub.desktop" ]; then
    mkdir -p "$HOME/.local/share/applications" && cp -r "$t/icons" "$HOME/.local/share/" 2>/dev/null
    sed "s|^Exec=fub|Exec=$HOME/.local/bin/fub|" "$t/applications/Fub.desktop" > "$menu"
    update-desktop-database -q "$HOME/.local/share/applications" 2>/dev/null || true
  fi
  rm -rf "$t"
fi

{ echo "$nuovo" > "$OPT/.versione.nuova" && mv -f "$OPT/.versione.nuova" "$OPT/versione"; } || { log "versione non registrata"; exit 1; }
ls -t "$OPT"/fub-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f] 2>/dev/null | tail -n +4 | xargs -r rm -f
log "installata $corto ($modo, ${peso} KB scaricati)"
avvisa "Fub aggiornato" "C'è la versione $corto: si usa dalla prossima apertura di Fub."
