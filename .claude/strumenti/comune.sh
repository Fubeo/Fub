# comune.sh: letto da ogni strumento con `. comune.sh`. Le cose di una
# macchina (dov'è il repo, il cluster, le cartelle) stanno in
# ~/.config/fub-strumenti.conf, fuori dal repo: installa.sh lo prepara.
FUB_CONF=${FUB_STRUMENTI_CONF:-$HOME/.config/fub-strumenti.conf}
# shellcheck disable=SC1090
[ -f "$FUB_CONF" ] && . "$FUB_CONF"
[ -d "${FUB_REPO:-}/.git" ] || { echo "FUB_REPO non indica il repo di Fub: correggi $FUB_CONF" >&2; exit 2; }
FUB_DIR=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
FUB_LOG=${FUB_LOG:-${TMPDIR:-/tmp}/fub-strumenti}
FUB_STATO=${FUB_STATO:-$HOME/.local/state/fub-strumenti}
FUB_MAX_PR=${FUB_MAX_PR:-8}
mkdir -p "$FUB_LOG" "$FUB_STATO"
[ -n "${FUB_PATH:-}" ] && export PATH="$FUB_PATH:$PATH"

# Il worktree che tiene un ramo, se c'è.
worktree_di() {
  git -C "$FUB_REPO" worktree list --porcelain |
    awk -v b="refs/heads/$1" '/^worktree /{w = substr($0, 10)} $0 == "branch " b {print w}'
}

# Ferma lo strumento se questa macchina non ha un cluster.
serve_cluster() {
  [ -n "${FUB_CLUSTER:-}" ] && [ -n "${FUB_CLUSTER_CLONE:-}" ] ||
    { echo "nessun cluster in $FUB_CONF (FUB_CLUSTER, FUB_CLUSTER_CLONE)" >&2; exit 2; }
}

# Quante PR aperte ho.
mie_pr() { (cd "$FUB_REPO" && gh pr list --author @me --json number -q length); }

# La pausa del lavoro nuovo (pausa.sh): stampa il motivo, se c'è.
in_pausa() { [ -f "$FUB_STATO/pausa" ] && cat "$FUB_STATO/pausa"; }
