#!/bin/bash
# env.sh (`fub env [-C <cartella>] <comando> [argomenti]`): lancia un comando
# con gli strumenti di questa macchina, al posto di una riga `export PATH=…`
# scritta a mano in ogni comando: FUB_PATH davanti al PATH, poi FUB_ENV (una
# riga `export …` del file di configurazione, per RUSTUP_TOOLCHAIN,
# FONTCONFIG_FILE e simili). Con -C il comando parte in quella cartella; la
# shell di chi lo chiama resta dov'è.
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/comune.sh"
if [ "${1:-}" = -C ]; then
  [ -d "${2:-}" ] || { echo "fub env: cartella mancante: ${2:-}" >&2; exit 2; }
  cd "$2"; shift 2
fi
[ $# -gt 0 ] || { echo "uso: fub env [-C <cartella>] <comando> [argomenti]" >&2; exit 2; }
[ -n "${FUB_ENV:-}" ] && eval "$FUB_ENV"
unset GIT_REPLACE_REF_BASE   # la storia com'è, senza gli innesti (comune.sh)
exec "$@"
