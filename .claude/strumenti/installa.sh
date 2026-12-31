#!/bin/bash
# installa.sh [ref]: copia gli strumenti in ${FUB_STRUMENTI_DIR:-~/.cache/fub-strumenti}
# (la cartella che CLAUDE_DEVICE.md nomina) e collega il comando unico `fub`
# in ~/.local/bin, se è nel PATH. Senza ref prende questa cartella;
# con un ref (es. origin/main) li prende da quel commit, senza checkout.
# Scrive ~/.config/fub-strumenti.conf solo se manca, con i valori da
# riempire. I ganci di Claude Code (hook-*.sh) non li tocca: dice solo se la
# copia nel repo è diversa da quella installata in ~/.claude/hooks/fub-*.sh.
# Ogni file si sostituisce con un mv, mai riscrivendolo: uno strumento in
# esecuzione (il custode) continua a leggere la sua versione fino alla fine.
set -e
src=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
dest=${FUB_STRUMENTI_DIR:-$HOME/.cache/fub-strumenti}
conf=${FUB_STRUMENTI_CONF:-$HOME/.config/fub-strumenti.conf}
mkdir -p "$dest"
if [ -n "${1:-}" ]; then
  # Dalla copia installata (il custode dopo un'unione) il repo è FUB_REPO.
  top=$(git -C "$src" rev-parse --show-toplevel 2>/dev/null || (. "$conf" && echo "$FUB_REPO")); tmp=$(mktemp -d)
  git -C "$top" archive "$1" .claude/strumenti | tar -x -C "$tmp"; src=$tmp/.claude/strumenti
elif [ "$src" = "$(cd "$dest" && pwd)" ]; then
  echo "questa è già la copia installata: installa.sh <ref> per prenderli da un commit"; exit 0
fi
n=0
for f in "$src"/*.sh "$src"/*.cjs "$src"/*.txt "$src"/*.py; do
  [ -e "$f" ] || continue   # un ref vecchio senza file di quel tipo
  b=$(basename "$f")
  case $b in hook-*) continue ;; esac
  cp "$f" "$dest/.$b.nuovo" && mv -f "$dest/.$b.nuovo" "$dest/$b"; n=$((n + 1))
done
chmod +x "$dest"/*.sh
# Gli strumenti tolti dal repo, perché una copia vecchia non resti a portata.
for b in aspetta.sh rilettura.sh termina.sh; do [ -e "$src/$b" ] || rm -f "$dest/$b"; done
echo "installati $n file in $dest"
# Il comando unico `fub`, nella cartella dei comandi dell'utente se è nel PATH.
bin=$HOME/.local/bin
if [ -d "$bin" ] && [[ ":$PATH:" == *":$bin:"* ]]; then
  if [ ! -e "$bin/fub" ] || [ -L "$bin/fub" ]; then ln -sfn "$dest/fub.sh" "$bin/fub"; echo "fub -> $dest/fub.sh"
  else echo "$bin/fub c'è già e non è un collegamento: lo lascio, fub si chiama $dest/fub.sh"; fi
else echo "$bin non è nel PATH: fub si chiama $dest/fub.sh"; fi
if [ ! -f "$conf" ]; then
  repo=$(dirname "$(git -C "$src" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo /percorso/di/Fub/.git)")
  mkdir -p "$(dirname "$conf")"
  cat > "$conf" <<CONF
# Strumenti dell'agente di Fub: i valori di questa macchina (README in .claude/strumenti).
FUB_REPO=$repo
# FUB_LOG=/tmp/fub-strumenti
# FUB_PATH=\$HOME/.cargo/bin:\$HOME/.local/opt/node/bin
# FUB_MAX_PR=8
# FUB_CLUSTER=<nome ssh del cluster>
# FUB_CLUSTER_CLONE=<clone sul cluster, es. ~/fub-cluster/Fub-release>
# FUB_CLUSTER_CLONE_LEGGERO=<secondo clone per la corsia leggera di cl.sh, es. ~/fub-cluster/Fub-leggero>
# FUB_CLUSTER_CLONE_LUNGO=<terzo clone per la corsia lunga di cl.sh, es. ~/fub-cluster/Fub-lungo>
# FUB_CLUSTER_ENV='export CARGO_TARGET_DIR=...'
# FUB_DEB_DIR='~/Fub-build'
# FUB_DEB_NOME=<nome fisso del .deb, vuoto = quello della build>
# FUB_ENV='export RUSTUP_TOOLCHAIN=1.95 FONTCONFIG_FILE=...'
#
# Il local mode (fub modo local) legge sopra questi i valori di
# fub-strumenti-local.conf, accanto a questo file: gli stessi FUB_CLUSTER_*
# (cloni e ambiente su questa macchina; FUB_CLUSTER_CLONE_LUNGO vuoto = i
# lavori lunghi nella corsia pesante), e in più
# FUB_CLUSTER_PRELUDIO='export PATH=...'      righe in testa a ogni lavoro
# FUB_CLUSTER_TMP=\$HOME/.cache/fub-cluster-tmp  TMPDIR delle corsie, fuori da /tmp
# FUB_LIMITI_PESANTE='MemoryHigh=6G MemoryMax=8G CPUWeight=40'  tetti systemd
# FUB_LIMITI_LEGGERA='MemoryHigh=3G MemoryMax=4G'               delle corsie
# FUB_VITEST_WORKERS=4                       processi di Vitest in fub prova
# FUB_CLUSTER_INDIRIZZO=<come il portatile raggiunge questa macchina>
CONF
  echo "scritto $conf: controlla i valori"
fi
# docs/TODO.md si unisce riga per riga (.gitattributes: merge=fub-todo): due
# PR che tolgono righe vicine non vanno in conflitto fra loro.
repo=$(. "$conf" && echo "$FUB_REPO")
# Prima la sua prova: un driver rotto riscriverebbe l'elenco a ogni unione.
if [ -d "$repo/.git" ] && python3 "$dest/todo-unione.py" --prova; then
  git -C "$repo" config merge.fub-todo.name "docs/TODO.md riga per riga"
  git -C "$repo" config merge.fub-todo.driver "python3 $dest/todo-unione.py %O %A %B"
fi
# Le copie che i timer eseguono sul PC delle prove (qui, nel local mode): lo
# script soltanto, mai i valori né il timer, che sono di `--installa`. Senza,
# una prova aggiunta a uno dei due non parte e nessuno se ne accorge.
aggiorna_timer() (
  . "$dest/comune.sh"
  [ -n "${FUB_CLUSTER:-}" ] || exit 0
  for c in aggiorna-pc.sh:fub-aggiorna notte.sh:fub-notte; do
    f=$dest/${c%%:*}; b=${c#*:}
    ora=$(sul_cluster "[ -f .local/bin/$b ] && sha256sum < .local/bin/$b || echo manca" 2> /dev/null) ||
      { echo "$b: il PC delle prove non risponde, la sua copia resta com'è"; continue; }
    case $ora in
      manca) ;;   # il timer non c'è: lo mette `--installa`
      "$(sha256sum < "$f")") ;;
      *)
        # Su un nome provvisorio, poi al suo posto: un giro in corso continua
        # a leggere la sua versione.
        if al_cluster "$f" ".local/bin/.$b.nuovo" && sul_cluster "chmod +x .local/bin/.$b.nuovo && mv -f .local/bin/.$b.nuovo .local/bin/$b"
        then echo "$b: aggiornato sul PC delle prove"; else echo "$b: copia non riuscita"; fi ;;
    esac
  done
)
aggiorna_timer || echo "copie dei timer: non controllate"
# Le prove della telemetria, su dati finti: meno di un secondo.
if ! prove=$("$dest/telemetria.sh" prova 2>&1); then echo "telemetria: prove ROSSE"; tail -n 15 <<<"$prove"; fi
for g in "$src"/hook-*.sh; do
  b=$(basename "$g"); h=$HOME/.claude/hooks/fub-${b#hook-}
  if [ ! -f "$h" ]; then echo "$b: non installato (si copia a mano in $h, vedi README)"
  elif cmp -s "$g" "$h"; then echo "$b: uguale alla copia nel repo"
  else echo "$b: DIVERSO dalla copia nel repo (non lo tocco: diff $g $h)"; fi
done
[ -n "${tmp:-}" ] && rm -rf "$tmp"
exit 0
