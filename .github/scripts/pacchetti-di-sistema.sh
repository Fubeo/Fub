#!/usr/bin/env bash
# pacchetti-di-sistema.sh [--opzione-di-apt]... <pacchetto>...: installa i
# pacchetti di sistema sul runner Linux della CI, anche quando lo specchio di
# Ubuntu è lento o si ferma.
#
# apt cambia specchio davanti a un errore, non davanti alla lentezza: il 24
# dicembre 2026 `azure.archive.ubuntu.com` dava 26 kB/s, e due job sono arrivati
# al loro limite dopo 40 minuti di scarico, senza provare niente di Fub.
#
# Qui lo scarico è separato dall'installazione e ha un tempo massimo. Finito
# quello si riprova da `archive.ubuntu.com`, l'archivio ufficiale: i pacchetti
# già arrivati restano, e uno a metà riprende da dov'era. Il limite vale solo
# finché si scarica: un dpkg interrotto lascerebbe il sistema a metà, quindi
# l'installazione non ha limite e non tocca la rete (`--no-download`). Le firme
# si verificano sempre, da qualunque specchio.
#
# Prova, senza rete e senza root: `node --test
# .github/scripts/pacchetti-di-sistema.test.mjs`. L'ambiente qui sotto serve
# soltanto a lei.
set -uo pipefail

apt_dir=${PACCHETTI_APT_DIR:-/etc/apt}
limite_indici=${PACCHETTI_LIMITE_INDICI:-90}
limite_scarico=${PACCHETTI_LIMITE_SCARICO:-180}
tentativi=3

[ $# -gt 0 ] || { echo "uso: $0 [--opzione-di-apt]... <pacchetto>..." >&2; exit 2; }

# Una connessione muta si lascia dopo 20 secondi: il «Timeout» di apt conta il
# silenzio, non la durata. apt riprova dallo stesso specchio, un pacchetto alla
# volta: poche riprove, a cambiare specchio pensa il tentativo dopo.
rete=(-o Acquire::http::Timeout=20 -o Acquire::https::Timeout=20 -o Acquire::Retries=2)

# `timeout` sta dentro `sudo`: da fuori, senza essere root, non potrebbe
# fermare apt. Il segnale arriva a tutto il gruppo, compresi i processi che
# scaricano, e i lucchetti di apt cadono con lui.
a_tempo() { sudo timeout --kill-after=10 "$@"; }
scaduto() { [ "$1" = 124 ] || [ "$1" = 137 ]; }

# I repository di Microsoft dell'immagine non servono a Fub: uno guasto
# farebbe cadere l'aggiornamento degli indici.
sudo grep -rlZ packages.microsoft.com "$apt_dir/sources.list.d/" | xargs -0 -r sudo rm -f || true

# L'immagine nomina lo specchio in `apt-mirrors.txt` o nelle sorgenti.
archivio_ufficiale() {
  sudo find "$apt_dir" -maxdepth 2 -type f \
    \( -name 'apt-mirrors.txt' -o -name '*.list' -o -name '*.sources' \) \
    -exec sed -i 's/azure\.archive\.ubuntu\.com/archive.ubuntu.com/g' {} +
}

# 0: i pacchetti ci sono tutti; 1: colpa dello specchio; 2: colpa dell'elenco.
scarica() {
  local esito indici=0
  a_tempo "$limite_indici" apt-get "${rete[@]}" -o APT::Update::Error-Mode=any update || indici=$?
  if scaduto "$indici"; then
    echo "Indici non arrivati in $limite_indici secondi."
    return 1
  fi
  # Con indici in parte falliti si prova lo stesso: può mancarne uno che non serve.
  a_tempo "$limite_scarico" apt-get "${rete[@]}" install -y --download-only "$@" && return 0
  esito=$?
  if scaduto "$esito"; then
    echo "Pacchetti non arrivati in $limite_scarico secondi."
    return 1
  fi
  # Con gli indici buoni, un elenco che non si risolve nemmeno senza scaricare
  # ha un nome sbagliato o un conflitto: riprovare non serve.
  if [ "$indici" = 0 ] && ! sudo apt-get install --simulate "$@" > /dev/null 2>&1; then
    return 2
  fi
  echo "apt non è riuscito a scaricare (uscita $esito)."
  return 1
}

for ((n = 1; n <= tentativi; n++)); do
  scarica "$@"
  case $? in
    0) exec sudo apt-get install -y --no-download "$@" ;;
    2)
      echo "::error title=Pacchetti di sistema::apt non può installare questo elenco (nome sbagliato o conflitto, il motivo è qui sopra): $*"
      exit 1
      ;;
  esac
  if [ "$n" -lt "$tentativi" ]; then
    echo "::warning title=Specchio di Ubuntu lento o guasto::Tentativo $n di $tentativi fallito: riprovo da archive.ubuntu.com, tenendo ciò che è già arrivato."
    archivio_ufficiale
  fi
done
echo "::error title=Specchio di Ubuntu lento o guasto::I pacchetti di sistema non sono arrivati in $tentativi tentativi. La causa è lo specchio di Ubuntu, non il codice di Fub: rilancia il job più tardi."
exit 1
