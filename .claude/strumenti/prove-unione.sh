#!/bin/bash
# prove-unione.sh: le prove di ciò che decide «è già in main» e di chi unisce:
# innesta (comune.sh), unisci, pulisci, allinea, custode, stato, leggi. Gira gli
# strumenti di questa cartella su un repo finto, con un `gh` finto che unisce
# come GitHub (un commit solo, base vera, nessun driver), in una cartella e una
# HOME temporanee: mai il repo vero, lo stato vero, GitHub o il cluster. Da
# lanciare a mano prima di inviare una modifica a questi strumenti.
qui=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
T=$(mktemp -d) || exit 1
trap 'rm -rf "$T"' EXIT
export HOME=$T/casa TMPDIR=$T/tmp PATH=$T/bin:$PATH
export FUB_STRUMENTI_CONF=$T/conf GIT_CONFIG_NOSYSTEM=1
unset FUB_REPO FUB_LOG FUB_STATO FUB_PATH FUB_CLUSTER FUB_CLUSTER_CLONE GIT_DIR GIT_WORK_TREE GIT_REPLACE_REF_BASE XDG_CONFIG_HOME
mkdir -p "$HOME" "$TMPDIR" "$T/bin" "$T/pr" "$T/stato" "$T/log"
R=$T/repo; O=$T/origin.git; rosse=0
cat > "$T/conf" <<CONF
FUB_REPO=$R
FUB_LOG=$T/log
FUB_STATO=$T/stato
FUB_ARCHIVIO=$T/archivio
FUB_TELEMETRIA=0
FUB_PULIZIA=0
FUB_NOTTE=0
CONF
git config --global user.name Prova; git config --global user.email prova@example.invalid
git config --global init.defaultBranch main; git config --global advice.detachedHead false

# Il `gh` finto: una PR è una cartella con ramo, titolo, stato.
cat > "$T/bin/gh" <<'GH'
#!/bin/bash
P=$FINTO/pr; O=$FINTO/origin.git
export GIT_NO_REPLACE_OBJECTS=1   # GitHub non ha innesti
testa() { git -C "$O" rev-parse -q --verify "refs/heads/$(cat "$P/$1/ramo")" 2>/dev/null || cat "$P/$1/testa"; }
una() { # la PR come JSON
  local s m=MERGEABLE; s=$(testa "$1")
  [ "$(cat "$P/$1/stato")" = OPEN ] && { git -C "$O" merge-tree --write-tree main "$s" > /dev/null 2>&1 || m=CONFLICTING; }
  jq -n --argjson n "$1" --arg r "$(cat "$P/$1/ramo")" --arg t "$(cat "$P/$1/titolo")" --arg st "$(cat "$P/$1/stato")" \
    --arg s "$s" --arg m "$m" --arg u "$(cat "$P/$1/unione" 2>/dev/null)" '{number: $n, headRefName: $r, title: $t, state: $st,
    headRefOid: $s, mergeable: $m, isDraft: false, author: {login: "io"}, labels: [], isCrossRepository: false,
    additions: 0, deletions: 0, changedFiles: 0, mergeCommit: {oid: $u},
    statusCheckRollup: [{__typename: "CheckRun", name: "tutto", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-01-01T00:00:00Z", completedAt: "2026-01-01T00:00:00Z", detailsUrl: ""}]}'
}
a=("$@"); q=""; dove=""; ramo=""
for ((i = 0; i < ${#a[@]}; i++)); do case ${a[i]} in -q|--jq) q=${a[i+1]} ;; --head) ramo=${a[i+1]} ;; --subject) sogg=${a[i+1]} ;; --body) corpo=${a[i+1]} ;; --match-head-commit) attesa=${a[i+1]} ;; esac; done
esci() { if [ -n "$q" ]; then jq -r "$q"; else cat; fi; }
echo "$*" | head -n 1 >> "$FINTO/gh.log"
case "$1 $2" in
  "api user") echo io ;;
  "pr view") una "$3" | esci ;;
  "pr list") for d in "$P"/*/; do n=$(basename "$d"); [ -f "$d/stato" ] && [ "$(cat "$d/stato")" = OPEN ] && { [ -z "$ramo" ] || [ "$(cat "$d/ramo")" = "$ramo" ]; } && una "$n"; done | jq -s . | esci ;;
  "pr checks") printf 'tutto\tpass\t1\tx\n' ;;
  "pr close") testa "$3" > "$P/$3/testa"; echo CLOSED > "$P/$3/stato" ;;
  "pr merge")
    case " $* " in *" --delete-branch "*) echo "toglierebbe il ramo locale" >&2; exit 1 ;; esac
    s=$(testa "$3"); [ "$s" = "$attesa" ] || { echo "head changed" >&2; exit 1; }
    albero=$(git -C "$O" merge-tree --write-tree main "$s" | head -n 1) || exit 1
    padri=(-p main)
    case " $* " in *" --squash "*) ;; *) padri+=(-p "$s"); sogg="Merge pull request #$3 from io/$(cat "$P/$3/ramo")"; corpo=$(cat "$P/$3/titolo") ;; esac
    [ -f "$FINTO/coautore" ] && corpo+=$'\n\nCo-authored-by: robot <robot@example.invalid>'
    [ -f "$FINTO/albero-diverso" ] && albero=$(git -C "$O" rev-parse 'main^{tree}')
    u=$(git -C "$O" commit-tree "$albero" "${padri[@]}" -m "$sogg" -m "$corpo"); git -C "$O" update-ref refs/heads/main "$u"
    git -C "$O" update-ref "refs/pull/$3/head" "$s"; git -C "$O" update-ref -d "refs/heads/$(cat "$P/$3/ramo")"
    echo "$s" > "$P/$3/testa"; echo "$u" > "$P/$3/unione"; echo MERGED > "$P/$3/stato" ;;
  "run list") case "$*" in *"--branch main"*) echo '[]' ;; *) echo '[{"status":"completed","conclusion":"success","createdAt":"2026-01-01T00:00:00Z"}]' ;; esac | esci ;;
  "api graphql") echo '{"data":{"repository":{"pullRequest":{"timelineItems":{"nodes":[]}}}}}' | esci ;;
  api\ *) case $2 in
    */pulls/*/commits*) n=${2#*pulls/}; n=${n%%/*}; git -C "$O" log --format=%s "main..$(testa "$n")" | jq -R '{commit: {message: .}}' | jq -s . | esci ;;
    */check-runs*) echo '{"check_runs":[]}' | esci ;;
    *) exit 1 ;; esac ;;
  *) echo "gh finto: $*" >&2; exit 1 ;;
esac
GH
printf '#!/bin/bash\nexit 1\n' > "$T/bin/ssh"; cp "$T/bin/ssh" "$T/bin/scp"; chmod +x "$T/bin/"*
export FINTO=$T

ok() { # <che cosa> <comando...>
  local c=$1; shift
  if "$@" > "$T/uscita" 2>&1; then echo "  ✓ $c"; else echo "  ✗ $c"; rosse=$((rosse + 1)); fi
}
no() { ! "$@"; }
g() { git -C "$R" "$@"; }
S() { local s=$1; shift; "$qui/$s.sh" "$@" > "$T/$s.out" 2>&1; }
c_e() { g rev-parse -q --verify "refs/heads/$1" > /dev/null; }
scrivi() { # <worktree> <file> <testo> [messaggio] [autore]
  mkdir -p "$(dirname "$1/$2")"; printf '%b' "$3" > "$1/$2"
  git -C "$1" add -A && git -C "$1" commit -q -m "${4:-feat: $2}" ${5:+--author "$5"}
}
ramo() { g fetch -q origin; g worktree add -q --no-track -b "$1" "$R/.claude/worktrees/${1##*/}" "${2:-origin/main}"; W=$R/.claude/worktrees/${1##*/}; }
pr() { # <n> <ramo> <titolo>
  g push -q -u origin "$2" 2>/dev/null; mkdir -p "$T/pr/$1"
  echo "$2" > "$T/pr/$1/ramo"; echo "$3" > "$T/pr/$1/titolo"; echo OPEN > "$T/pr/$1/stato"
}
su_main() { local W; ramo "tmp/su-main"; scrivi "$W" "$1" "$2" "${3:-chore: $1}"; g push -q origin tmp/su-main:main; g worktree remove --force "$W"; g branch -D -q tmp/su-main; g fetch -q origin; }
# Un giro del custode, con lo stato e il gh finti.
custode() { FUB_CUSTODE_MAX=1 FUB_CUSTODE_PASSO=2 S custode; }
approva() { mkdir -p "$T/stato/approvate"; printf '%s 1\n\n' "$(g rev-parse "$2")" > "$T/stato/approvate/$1"; }
file_main() { git -C "$O" show "main:$1" 2>/dev/null; }

git init -q --bare "$O"; git clone -q "$O" "$R" 2>/dev/null
printf 'node_modules\n' > "$R/.git/info/exclude"; echo .claude >> "$R/.git/info/exclude"
scrivi "$R" a.txt '1\n2\n3\n4\n5\n6\n7\n8\n9\n' 'inizio'; g push -q origin main

echo "un commit solo"
ramo feat/uno; scrivi "$W" uno.txt 'uno\n' 'feat: primo passo'; scrivi "$W" uno.txt 'uno\ndue\n' 'feat: secondo passo'
su_main x.txt 'x\n'; pr 11 feat/uno 'feat(prova): "uno" $e `due`'; testa=$(g rev-parse feat/uno)
S unisci 11; u=$(git -C "$O" rev-parse main)
ok "un genitore solo" [ "$(git -C "$O" log -1 --format=%P main | wc -w)" = 1 ]
ok "il titolo è quello della PR" [ "$(git -C "$O" log -1 --format=%s main)" = 'feat(prova): "uno" $e `due` (#11)' ]
ok "il corpo ha i commit, il ramo e la testa" [ "$(git -C "$O" log -1 --format=%b main)" = $'- feat: primo passo\n- feat: secondo passo\n\nRamo: feat/uno\nTesta del ramo: '"$testa" ]
ok "gli strumenti vedono il ramo in main" env GIT_REPLACE_REF_BASE=refs/fub/innesti/ git -C "$R" merge-base --is-ancestor "$testa" origin/main
ok "git a mano vede la storia com'è" no g merge-base --is-ancestor "$testa" origin/main
ok "tolti worktree e ramo" no c_e feat/uno
ok "tolta anche la cartella" [ ! -e "$W" ]
ok "la storia del ramo resta nel repo" g cat-file -e "$testa"

echo "foto del robot: due autori"
ramo foto/area; scrivi "$W" b.txt 'b\n' 'fix: b'; g push -q -u origin foto/area
ramo robot/tmp origin/foto/area; scrivi "$W" foto.png 'png\n' 'test(banco): baseline dal runner' 'robot <robot@example.invalid>'
g push -q origin robot/tmp:foto/area; g worktree remove --force "$W"; g branch -D -q robot/tmp; g update-ref refs/remotes/origin/foto/area foto/area
mkdir -p "$T/pr/12"; echo foto/area > "$T/pr/12/ramo"; echo 'fix: b' > "$T/pr/12/titolo"; echo OPEN > "$T/pr/12/stato"
S unisci 12; ok "senza averle guardate non si unisce" [ "$(cat "$T/pr/12/stato")" = OPEN ]
FOTO_VISTE=1 S unisci 12
ok "unita, foto comprese" [ "$(file_main foto.png)" = png ]
ok "nessun coautore" no grep -qi co-authored <<<"$(git -C "$O" log -1 --format=%B main)"
ok "il ramo locale, più indietro del robot, è tolto" no c_e foto/area
touch "$T/coautore"; ramo feat/coautore; scrivi "$W" c.txt 'c\n'; pr 13 feat/coautore 'feat: c'; S unisci 13; rm "$T/coautore"
ok "un coautore messo da GitHub si dice" grep -q '^ATTENZIONE: GitHub' "$T/unisci.out"

echo "un commit in più dopo l'unione"
ramo feat/oltre; scrivi "$W" d.txt 'd\n'; pr 14 feat/oltre 'feat: d'; scrivi "$W" d2.txt 'mai spinto\n'
S unisci 14
ok "unita" [ "$(cat "$T/pr/14/stato")" = MERGED ]
ok "il ramo e la cartella restano, e lo dice" grep -q '^ATTENZIONE: tengo il ramo locale' "$T/unisci.out"
ok "il commit c'è ancora" g cat-file -e feat/oltre:d2.txt
FUB_PULIZIA_GIORNI=-1 S pulisci --via   # -1: tutto è fermo da abbastanza
ok "pulisci non lo toglie" c_e feat/oltre
ok "e lo mette fra le cose da decidere" grep -q 'feat/oltre' "$T/stato/pulizia-da-decidere"
su_main altro.txt 'altro\n' 'feat: d2.txt'
FUB_PULIZIA_GIORNI=-1 S pulisci --via
ok "nemmeno se main ha un commit con lo stesso titolo" c_e feat/oltre
S allinea feat/oltre
ok "allinea gli porta main" [ "$(git -C "$W" diff --name-only origin/main HEAD)" = d2.txt ]

echo "pulisci: uniti nei due modi"
ramo feat/vecchio; scrivi "$W" e.txt 'e\n'; pr 15 feat/vecchio 'feat: e'; gh pr merge 15 --match-head-commit "$(g rev-parse feat/vecchio)"
ramo feat/nuovo; scrivi "$W" f.txt 'f\n'; scrivi "$W" f.txt 'f\nf\n' 'feat: f ancora'; pr 16 feat/nuovo 'feat: f'
gh pr merge 16 --squash --subject 'feat: f (#16)' --body "Testa del ramo: $(g rev-parse feat/nuovo)" --match-head-commit "$(g rev-parse feat/nuovo)"
ramo feat/a-mano; scrivi "$W" h.txt 'h\n'; scrivi "$W" h.txt 'h\nh\n' 'feat: h ancora'; pr 17 feat/a-mano 'feat: h'
gh pr merge 17 --squash --subject 'feat: h (#17)' --body '' --match-head-commit "$(g rev-parse feat/a-mano)"
S stato   # mai --breve, che accenderebbe un custode staccato
ok "stato li dice in main tutti e due" [ "$(grep -cE 'feat/(vecchio|nuovo).* in-main' "$T/stato.out")" = 2 ]
S pulisci --via
ok "tolto quello unito con due genitori" no c_e feat/vecchio
ok "tolto quello unito in un commit solo" no c_e feat/nuovo
ok "quello unito a mano, senza la testa scritta, resta" c_e feat/a-mano
g worktree remove --force "$R/.claude/worktrees/a-mano"; punta=$(g rev-parse feat/a-mano)
FUB_PULIZIA_GIORNI=-1 S pulisci --via
ok "dopo i giorni va via, perché main ha già tutto" no c_e feat/a-mano
ok "e il bundle lo riporta anche in un altro repo" bash -c "git clone -q '$O' '$T/altro' && git -C '$T/altro' fetch -q '$T'/archivio/*.bundle feat/a-mano:tornato && [ \"\$(git -C '$T/altro' rev-parse tornato)\" = $punta ]"

echo "pulisci: i rami su GitHub"
ramo feat/remoto; scrivi "$W" i.txt 'i\n'; pr 18 feat/remoto 'feat: i'; h=$(g rev-parse feat/remoto)
gh pr merge 18 --squash --subject 'feat: i (#18)' --body "Testa del ramo: $h" --match-head-commit "$h"
g push -q origin "$h:refs/heads/feat/remoto"; g worktree remove --force "$W"; g branch -D -q feat/remoto
ramo feat/altrove; scrivi "$W" l.txt 'l\n'; g push -q origin feat/altrove; g worktree remove --force "$W"; g branch -D -q feat/altrove
FUB_PULIZIA_GIORNI=-1 S pulisci --via
ok "tolto quello in main" no git -C "$O" rev-parse -q --verify refs/heads/feat/remoto
ok "resta quello che main non ha" git -C "$O" rev-parse -q --verify refs/heads/feat/altrove

echo "un ramo costruito su un altro"
ramo feat/sotto; scrivi "$W" a.txt '1\n2\n3\nSOTTO\n5\n6\n7\n8\n9\n' 'feat: sotto'; pr 21 feat/sotto 'feat: sotto'
# Quello sopra toglie la riga di quello sotto: con la base vecchia tornerebbe.
ramo feat/sopra feat/sotto; scrivi "$W" a.txt '1\n2\n3\n4\n5\n6\n7\n8\n9\n' 'feat: sopra'; scrivi "$W" m.txt 'm\n' 'feat: m'; pr 22 feat/sopra 'feat: sopra'
custode; ok "il custode lega la catena" [ "$(cat "$T/stato/dipende/22" 2>/dev/null)" = 21 ]
approva 21 feat/sotto; approva 22 feat/sopra
S unisci 21
S unisci 22
ok "unisci rifiuta quella sopra finché non ha main" grep -q 'porta i commit di una PR già unita' "$T/unisci.out"
S leggi 22; ok "leggi mostra solo il lavoro di quella sopra" grep -q '^-SOTTO' "$T/leggi.out"
custode
ok "il custode la riallinea" git -C "$O" merge-base --is-ancestor main feat/sopra
custode
ok "poi la unisce, senza chiedere un'altra lettura" [ "$(cat "$T/pr/22/stato")" = MERGED ]
ok "la riga tolta non è tornata" [ "$(file_main a.txt | tr -d '\n')" = 123456789 ]
ok "tolti i rami di tutte e due" bash -c "! git -C '$R' rev-parse -q --verify refs/heads/feat/sotto && ! git -C '$R' rev-parse -q --verify refs/heads/feat/sopra"

echo "un ramo costruito su uno la cui PR è nata dopo"
ramo feat/base; scrivi "$W" r.txt 'r\n' 'feat: base'
ramo feat/tetto feat/base; scrivi "$W" t.txt 't\n' 'feat: tetto'; pr 91 feat/tetto 'feat: tetto'
g push -q origin feat/base; pr 92 feat/base 'feat: base'
custode; ok "aspetta quella sopra, anche se il suo numero è più basso" [ "$(cat "$T/stato/dipende/91" 2>/dev/null)" = 92 ]
ok "e quella sotto non aspetta nessuno" [ ! -s "$T/stato/dipende/92" ]
echo CLOSED > "$T/pr/91/stato"; echo CLOSED > "$T/pr/92/stato"; rm -f "$T/stato/dipende/91"

echo "aperto prima del cambio, con main dentro"
ramo feat/aperto; scrivi "$W" n.txt 'n\n'; pr 23 feat/aperto 'feat: n'
ramo feat/due; scrivi "$W" o.txt 'o\n'; pr 24 feat/due 'feat: o'; gh pr merge 24 --match-head-commit "$(g rev-parse feat/due)"
S allinea feat/aperto; approva 23 feat/aperto
ramo feat/tre; scrivi "$W" p.txt 'p\n'; pr 25 feat/tre 'feat: p'; S unisci 25
S allinea feat/aperto; ok "allinea con un'unione vecchia e una nuova" grep -q 'feat/aperto: allineato' "$T/allinea.out"
custode
ok "la lettura vale ancora, e si unisce" [ "$(cat "$T/pr/23/stato")" = MERGED ]
ok "main ha tutto" [ "$(file_main n.txt)$(file_main o.txt)$(file_main p.txt)" = nop ]
ok "tolto" no c_e feat/aperto

echo "una PR già tutta in main"
ramo feat/doppia; scrivi "$W" q.txt 'q\n'; pr 26 feat/doppia 'feat: q'; su_main q.txt 'q\n' 'feat: q da un altro'
scrivi "$W" q2.txt 'mai spinto\n'; rm -f "$T/stato/main-visto"; custode
ok "il custode la chiude" [ "$(cat "$T/pr/26/stato")" = CLOSED ]
ok "ma tiene il commit mai spinto" g cat-file -e feat/doppia:q2.txt

echo "quando non si sa, non è unito"
touch "$T/albero-diverso"; ramo feat/diverso; scrivi "$W" r.txt 'r\n'; pr 27 feat/diverso 'feat: r'; S unisci 27; rm "$T/albero-diverso"
ok "un albero diverso non fa testo: il ramo resta" c_e feat/diverso
scrivi "$W" r2.txt 'r2\n'; S allinea feat/diverso
ok "e allinea si ferma" grep -q 'NON unito' "$T/allinea.out"
ramo feat/lontano; scrivi "$W" s.txt 's\n'; pr 28 feat/lontano 'feat: s'; h=$(g rev-parse feat/lontano)
rm -rf "$T/secondo"; git clone -q "$O" "$T/secondo"; mkdir -p "$T/stato2"
gh pr merge 28 --squash --subject 'feat: s (#28)' --body "Testa del ramo: $h" --match-head-commit "$h"
sed "s#^FUB_REPO=.*#FUB_REPO=$T/secondo#; s#^FUB_STATO=.*#FUB_STATO=$T/stato2#" "$T/conf" > "$T/conf2"
git -C "$O" update-ref -d refs/pull/28/head; git -C "$O" config uploadpack.allowAnySHA1InWant false
git -C "$T/secondo" fetch -q --prune origin
prova2() { FUB_STRUMENTI_CONF=$T/conf2 bash -c '. "$0/comune.sh"; innesta' "$qui"; }
if git -C "$T/secondo" cat-file -e "$h" 2>/dev/null; then git -C "$T/secondo" reflog expire --expire=now --all; git -C "$T/secondo" gc -q --prune=now; fi
ok "senza la testa l'innesto non si fa, e si riproverà" no prova2
ok "il segno non va avanti" [ ! -e "$T/stato2/innesti-visto" ]
git -C "$O" update-ref refs/pull/28/head "$h"
ok "quando GitHub la dà si fa" prova2

echo "il messaggio di main rosso"
v=$(git -C "$O" rev-parse main~4)
ok "nomina le PR unite nei due modi" [ "$(git -C "$O" log --first-parent --format=%s "$v..main" | sed -nE "$(grep -oE "s/\^Merge pull request.*/p" "$qui/custode.sh" | head -n 1)" | wc -l)" -ge 3 ]
urgente_in_casella() ( # le funzioni vere del custode, su uno stato finto
  S=$T/urgente; mkdir -p "$S"; : > "$S/avvisati"; prova=0; avvisi=(); ora() { date +%H:%M; }
  eval "$(sed -n '/^avviso() {/,/^}/p; /^urgente() {/p' "$qui/custode.sh")"
  avviso main-1 $'main rosso\n== un job'; avviso main-1 "di nuovo"
  [ ${#avvisi[@]} = 1 ] && grep -qx '== un job' "$S/casella" && [ "$(grep -cx -- '--' "$S/casella")" = 1 ]
)
ok "sveglia ed è intero nella casella, una volta" urgente_in_casella

if [ $rosse = 0 ]; then echo "prove-unione: tutte verdi"; else echo "prove-unione: $rosse ROSSE"; [ -n "${TIENI:-}" ] && { trap - EXIT; echo "cartella: $T"; }; exit 1; fi
