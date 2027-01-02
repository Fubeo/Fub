#!/bin/bash
# prove-invio.sh: le prove degli invii rimandati a fine CI (invia.sh), su un
# repo finto con un `gh` finto, in una cartella e una HOME temporanee: mai il
# repo vero, lo stato vero o GitHub. Da lanciare a mano prima di inviare una
# modifica a invia.sh; dura pochi secondi.
qui=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
T=$(mktemp -d) || exit 1
trap 'rm -rf "$T"' EXIT
export HOME=$T/casa TMPDIR=$T/tmp PATH=$T/bin:$PATH FINTO=$T
export FUB_STRUMENTI_CONF=$T/conf GIT_CONFIG_NOSYSTEM=1 FUB_RIMANDO_PASSO=0.2
unset FUB_REPO FUB_LOG FUB_STATO FUB_PATH FUB_CLUSTER GIT_DIR GIT_WORK_TREE SUBITO RIMANDATO
mkdir -p "$HOME" "$TMPDIR" "$T/bin" "$T/strumenti"
cp "$qui/invia.sh" "$qui/comune.sh" "$T/strumenti/"
printf '#!/bin/bash\necho giro >> %q\n[ ! -f %q ]\n' "$T/statici" "$T/statici-rossi" > "$T/strumenti/statici.sh"
# La corsa è in corso finché c'è il file; `watch` cade subito, come senza rete.
cat > "$T/bin/gh" <<'GH'
#!/bin/bash
stato=completed; [ -f "$FINTO/corre" ] && stato=in_progress
case "$1 $2 $*" in
  "run list "*) echo "7 $stato" ;;
  "run view "*jobs*) echo 0 ;;
  "run view "*) echo "$stato" ;;
  "run watch "*) exit 1 ;;
esac
GH
chmod +x "$T/bin/gh" "$T/strumenti/"*.sh
printf 'FUB_REPO=%s\nFUB_LOG=%s\nFUB_STATO=%s\n' "$T/repo" "$T/log" "$T/stato" > "$T/conf"
git config --global user.name Prova; git config --global user.email prova@example.invalid
git config --global init.defaultBranch main
rosse=0
prova() { local nome=$1; shift; if "$@"; then echo "ok  $nome"; else echo "NO  $nome"; rosse=$((rosse + 1)); fi; }
invia() { "$T/strumenti/invia.sh" "$T/repo" "$1" 2>&1; }
finche() { for _ in $(seq 60); do "$@" && return 0; sleep 0.1; done; return 1; }
titoli() { git -C "$T/origin.git" log --format=%s fix/a 2>/dev/null | paste -sd'|'; }
fermi() { ! pgrep -f "$T/strumenti/invia.sh" > /dev/null; }
da_capo() {
  finche fermi; rm -rf "$T/repo" "$T/origin.git" "$T/stato" "$T/log" "$T/corre" "$T/statici" "$T/statici-rossi"
  git init -q --bare "$T/origin.git"; git init -q "$T/repo"; git -C "$T/repo" remote add origin "$T/origin.git"
  echo 0 > "$T/repo/a"; echo 0 > "$T/repo/b"; git -C "$T/repo" add a b; git -C "$T/repo" commit -qm base
  git -C "$T/repo" switch -qc fix/a; git -C "$T/repo" push -q -u origin fix/a
  touch "$T/corre"
}
vuota() { [ ! -s "$T/stato/casella" ]; }

da_capo; echo 1 > "$T/repo/a"; invia "fix(a): uno" > /dev/null; sleep 0.6
prova "un watch caduto non spinge a CI in corso" [ "$(titoli)" = base ]
rm "$T/corre"; prova "a fine corsa spinge" finche eval '[ "$(titoli)" = "fix(a): uno|base" ]'
finche fermi; prova "senza altri controlli statici" [ "$(wc -l < "$T/statici")" = 1 ]
prova "e senza avvisi" vuota

da_capo; echo 1 > "$T/repo/a"; invia "fix(a): uno" > /dev/null; echo 2 > "$T/repo/b"; invia "fix(a): due" > /dev/null
rm "$T/corre"; finche fermi
prova "due invii in attesa: ne resta uno, con tutto" [ "$(titoli) $(git -C "$T/origin.git" show fix/a:a) $(git -C "$T/origin.git" show fix/a:b)" = "fix(a): due|base 1 2" ]
prova "e nessun errore" vuota

da_capo; echo 1 > "$T/repo/a"; invia "fix(a): uno" > /dev/null; SUBITO=1 invia "fix(a): subito" > /dev/null
echo 3 > "$T/repo/b"; git -C "$T/repo" add b; rm "$T/corre"; finche fermi
prova "SUBITO toglie quello in attesa" [ "$(titoli)" = "fix(a): subito|base" ]

da_capo; echo 1 > "$T/repo/a"; invia "fix(a): uno" > /dev/null; echo 9 > "$T/repo/b"; git -C "$T/repo" add b
touch "$T/statici-rossi"; rm "$T/corre"; finche fermi
prova "stage cambiato e statici rossi: non spinge" [ "$(titoli)" = base ]
prova "e lo dice nella casella" grep -q "statici rossi" "$T/stato/casella"

if [ $rosse = 0 ]; then echo "prove-invio: tutte verdi"; else echo "prove-invio: $rosse ROSSE"; exit 1; fi
