#!/bin/bash
# deb.sh [ramo]: costruisce sul cluster il pacchetto Debian del ramo già
# spinto (main se non dato) e lo mette in $FUB_DEB_DIR sul cluster.
. "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
r=${1:-main}; s=$FUB_LOG/deb-${r//\//_}.sh
{
  printf 'cd %s || exit 1\nRAMO=%q\n%s\n' "$FUB_CLUSTER_CLONE" "$r" "${FUB_CLUSTER_ENV:-}"
  printf 'DEST=%s\nNOME=%q\n' "${FUB_DEB_DIR:-~/Fub-build}" "${FUB_DEB_NOME:-}"
  command cat <<'REMOTO'
git fetch -q --depth 1 origin "$RAMO" && git checkout -qf --detach FETCH_HEAD || exit 1
git log --oneline -1 | cut -c1-70
cargo tauri build --config crates/fub-app/tauri.conf.json --bundles deb > /tmp/deb.log 2>&1; rc=$?; echo "deb=$rc"; tail -n 3 /tmp/deb.log
[ $rc = 0 ] || exit $rc
d=$(ls -t "${CARGO_TARGET_DIR:-target}"/release/bundle/deb/*.deb | head -n 1)
mkdir -p "$DEST" && cp "$d" "$DEST/${NOME:-$(basename "$d")}" && ls -la "$DEST/${NOME:-$(basename "$d")}"
REMOTO
} > "$s"
exec "$FUB_DIR/cl.sh" "deb-${r//\//_}" "$s" 8
