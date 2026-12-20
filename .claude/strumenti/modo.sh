#!/bin/bash
# modo.sh [cluster | local]: dove gira il lavoro pesante degli agenti.
#
#   modo.sh            il modo di adesso, e se il local mode è pronto
#   modo.sh local      tutto su questa macchina: le corsie di cl.sh (prove,
#                      .deb, app vera, simulatore) nei cloni di
#                      ~/fub-cluster, dentro i tetti di memoria e di
#                      processore della conf del local mode; il giro che costruisce
#                      main (aggiorna-pc.sh) e la notte (notte.sh) coi loro
#                      timer qui; il portatile che scarica l'app da qui
#   modo.sh cluster    di nuovo sul PC delle prove: i timer di qui si
#                      spengono, il portatile torna a scaricare dal cluster
#
# I valori del local mode stanno in $FUB_CONF_LOCAL, accanto alla conf
# della macchina (installa.sh ne mostra lo schema): comune.sh li legge sopra
# quelli del cluster quando $FUB_STATO/modo dice «local». Il passaggio
# prepara ciò che manca (i cloni, la copia dei node_modules la fa cl.sh) e
# controlla che systemd --user metta i tetti; se qualcosa non va, il modo
# resta quello di prima. Il custode e l'avviso del lavoro fermo leggono il
# modo a ogni giro: non serve riaccenderli.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
set -o pipefail

# I cloni delle corsie, su questa macchina: superficiali, da GitHub come
# quelli del cluster (le prove li portano al commit col fetch di uno sha).
prepara_cloni() {
  local url c d
  url=$(git -C "$FUB_REPO" remote get-url origin) || return 1
  for c in "$FUB_CLUSTER_CLONE" "${FUB_CLUSTER_CLONE_LEGGERO:-}" "${FUB_CLUSTER_CLONE_LUNGO:-}"; do
    [ -n "$c" ] || continue
    d=${c/#\~\//$HOME/}; d=${d/#\$HOME\//$HOME/}
    [ -d "$d/.git" ] && continue
    echo "clone $d"
    mkdir -p "$(dirname "$d")" && git clone -q --depth 1 "$url" "$d" || { echo "clone di $d non riuscito"; return 1; }
    # La corsia pesante usa i node_modules della cartella principale, come le
    # cartelle dei rami; le altre ne fanno una copia a link fisici (cl.sh).
    [ "$c" = "$FUB_CLUSTER_CLONE" ] && ln -sfn "$FUB_REPO/apps/client/node_modules" "$d/apps/client/node_modules"
  done
}

# I timer dei giri a tempo, qui o sul cluster: un errore non ferma il cambio.
timer() { # installa | spegni
  local s
  for s in aggiorna-pc notte; do
    if [ "$1" = installa ]; then
      out=$("$FUB_DIR/$s.sh" --installa 2>&1) && echo "$s: ${out##*$'\n'}" || echo "$s: non installato ($(tail -n 1 <<<"$out"))"
    else
      systemctl --user disable --now "fub-${s/aggiorna-pc/aggiorna}.timer" > /dev/null 2>&1 && echo "$s: timer di questa macchina spento"
    fi
  done
}

portatile() {
  [ -n "${FUB_LAPTOP:-}" ] || return 0
  if out=$("$FUB_DIR/aggiorna-laptop.sh" --installa 2>&1); then
    echo "portatile: scarica l'app da $1"
  else
    echo "portatile: da ripuntare ($(tail -n 1 <<<"$out")); quando è acceso: fub aggiorna-laptop --installa"
    echo "$1" > "$FUB_STATO/portatile-da-ripuntare"; return 0
  fi
  rm -f "$FUB_STATO/portatile-da-ripuntare"
}

mostra() {
  echo "modo: $FUB_MODO"
  if [ "$FUB_MODO" = local ]; then
    echo "corsie qui: pesante ${FUB_LIMITI_PESANTE:-senza tetti}; leggera ${FUB_LIMITI_LEGGERA:-senza tetti}; Vitest ${FUB_VITEST_WORKERS:-8} processi"
    systemd-run --user --scope -q --collect true > /dev/null 2>&1 || echo "ATTENZIONE: systemd --user non risponde, i lavori girano senza tetti"
  else
    echo "cluster: $FUB_CLUSTER"
  fi
  [ -f "$FUB_CONF_LOCAL" ] || echo "local mode non configurato: manca $FUB_CONF_LOCAL (schema in installa.sh)"
  [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null)" = yes ] ||
    echo "nota: senza «linger» i timer utente e i tetti si fermano quando l'ultima sessione si chiude (loginctl enable-linger $(id -un))"
  [ -f "$FUB_STATO/portatile-da-ripuntare" ] && echo "portatile ancora da ripuntare su $(cat "$FUB_STATO/portatile-da-ripuntare"): fub aggiorna-laptop --installa"
  return 0
}

case ${1:-} in
  "") mostra ;;
  local)
    [ -f "$FUB_CONF_LOCAL" ] || { echo "manca $FUB_CONF_LOCAL: scrivilo con lo schema di installa.sh"; exit 2; }
    # I valori del local mode, anche se il modo scritto è ancora l'altro.
    # shellcheck disable=SC1090
    . "$FUB_CONF_LOCAL"
    systemd-run --user --scope -q --collect true > /dev/null 2>&1 ||
      { echo "systemd --user non risponde: i tetti delle corsie non si possono mettere; il modo resta $FUB_MODO"; exit 1; }
    prepara_cloni || { echo "il modo resta $FUB_MODO"; exit 1; }
    mkdir -p "${FUB_CLUSTER_TMP/#\$HOME/$HOME}" 2>/dev/null
    echo local > "$FUB_STATO/modo"; FUB_MODO=local; FUB_CLUSTER=local
    evento "local mode: il lavoro pesante gira su questa macchina"
    timer installa
    portatile "${FUB_CLUSTER_INDIRIZZO:-questa macchina}"
    mostra ;;
  cluster)
    [ -n "${FUB_CLUSTER:-}" ] && [ "$FUB_CLUSTER" != local ] || [ "$FUB_MODO" = local ] ||
      { echo "nessun cluster in $FUB_CONF"; exit 2; }
    rm -f "$FUB_STATO/modo"
    # Dopo il cambio, comune.sh rilegge la conf senza i valori locali.
    exec bash -c '. "$1/comune.sh"; echo "modo cluster: il lavoro pesante torna su $FUB_CLUSTER"
      evento "modo cluster: il lavoro pesante torna su $FUB_CLUSTER"
      for t in fub-aggiorna fub-notte; do systemctl --user disable --now "$t.timer" > /dev/null 2>&1 && echo "$t: timer di questa macchina spento"; done
      timeout 20 ssh -o ConnectTimeout=8 -o BatchMode=yes "$FUB_CLUSTER" true 2>/dev/null || echo "ATTENZIONE: $FUB_CLUSTER non risponde: le prove aspetteranno che si accenda"
      "$1/modo.sh" --portatile "$FUB_CLUSTER"; "$1/modo.sh"' _ "$FUB_DIR" ;;
  --portatile) portatile "$2" ;;
  *) echo "uso: modo.sh [cluster | local]"; exit 2 ;;
esac
