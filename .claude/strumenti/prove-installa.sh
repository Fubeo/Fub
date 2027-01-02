#!/bin/bash
# prove-installa.sh: le prove delle copie dei timer (installa.sh) e dei rifiuti
# di `area.sh --aggiungi`, su un repo e un `gh` finti, in una cartella e una
# HOME temporanee: mai il repo vero, lo stato vero o GitHub. Da lanciare a mano
# prima di inviare una modifica a uno dei due; dura pochi secondi.
qui=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
T=$(mktemp -d) || exit 1
trap 'rm -rf "$T"' EXIT
export HOME=$T/casa TMPDIR=$T/tmp PATH=$T/bin:$PATH FINTO=$T
export FUB_STRUMENTI_CONF=$T/conf FUB_STRUMENTI_DIR=$T/installati GIT_CONFIG_NOSYSTEM=1
unset FUB_REPO FUB_LOG FUB_STATO FUB_PATH FUB_CLUSTER GIT_DIR GIT_WORK_TREE
mkdir -p "$HOME/.local/bin" "$TMPDIR" "$T/bin" "$T/stato/coda" "$T/repo/docs"
# Le PR aperte del ramo: quante ne dice il file. Niente ssh da nessuna parte.
printf '#!/bin/bash\n[ "$1 $2" = "pr list" ] && cat "$FINTO/aperte"\n' > "$T/bin/gh"
printf '#!/bin/bash\necho ssh >> "$FINTO/ssh"; exit 255\n' > "$T/bin/ssh"
chmod +x "$T/bin/gh" "$T/bin/ssh"
printf 'FUB_REPO=%s\nFUB_LOG=%s\nFUB_STATO=%s\n' "$T/repo" "$T/log" "$T/stato" > "$T/conf"
git config --global user.name Prova; git config --global user.email prova@example.invalid
git config --global init.defaultBranch main
rosse=0
vale() { if [ "$2" = "$3" ]; then echo "✓ $1"; else echo "✗ $1: atteso «$3», trovato «$2»"; rosse=$((rosse + 1)); fi; }
contiene() { case $2 in *"$3"*) echo "✓ $1" ;; *) echo "✗ $1: manca «$3» in «$2»"; rosse=$((rosse + 1)) ;; esac; }

git -C "$T/repo" init -q
printf '# Lavoro\n\n## In coda\n\n- Una riga di main\n' > "$T/repo/docs/TODO.md"
git -C "$T/repo" add -A; git -C "$T/repo" commit -qm inizio
git init -q --bare "$T/remoto"
git -C "$T/repo" remote add origin "$T/remoto"; git -C "$T/repo" push -q origin main

# --- installa.sh: le copie dei timer
echo local > "$T/stato/modo"
timer=$HOME/.local/bin
"$qui/installa.sh" > "$T/uscita" 2>&1
vale "senza timer non ne nasce uno" "$(ls "$timer" | grep -c -E '^fub-(aggiorna|notte)$')" 0
echo vecchio > "$timer/fub-aggiorna"; cp "$qui/notte.sh" "$timer/fub-notte"
prima=$(stat -c %i "$timer/fub-notte"); tenuto=$(stat -c %i "$timer/fub-aggiorna")
exec 9< "$timer/fub-aggiorna"
fuori=$("$qui/installa.sh" 2>&1)
contiene "la copia vecchia si aggiorna" "$fuori" "fub-aggiorna: aggiornato"
vale "è quella del repo" "$(cmp "$qui/aggiorna-pc.sh" "$timer/fub-aggiorna" && echo uguale)" uguale
vale "si può eseguire" "$([ -x "$timer/fub-aggiorna" ] && echo sì)" sì
vale "un giro in corso legge ancora la sua" "$(command cat <&9)" vecchio
exec 9<&-
vale "la copia già uguale non si tocca" "$(stat -c %i "$timer/fub-notte")" "$prima"
vale "nessun provvisorio resta" "$(ls -A "$timer" | grep -c nuovo)" 0
[ "$tenuto" != "$(stat -c %i "$timer/fub-aggiorna")" ]; vale "la sostituzione è un file nuovo" $? 0
vale "nel local mode niente ssh" "$([ -e "$T/ssh" ] && echo ssh)" ""
rm "$T/stato/modo"; echo 'FUB_CLUSTER=pc-finto' >> "$T/conf"
fuori=$("$qui/installa.sh" 2>&1); esito=$?
contiene "il PC che non risponde si dice" "$fuori" "fub-notte: il PC delle prove non risponde"
vale "e l'installazione riesce lo stesso" $esito 0

# --- area.sh --aggiungi: i rifiuti, prima di toccare il ramo
area() { "$T/installati/area.sh" --aggiungi "$@" 2>&1; }
echo 0 > "$T/aperte"
fuori=$(area --help); vale "un'opzione non è un lavoro" $? 2
contiene "e dice l'uso" "$fuori" "uso: area.sh"
git -C "$T/repo" switch -qc docs/todo
echo '- Una riga già fatta' >> "$T/repo/docs/TODO.md"; git -C "$T/repo" commit -qam vecchia
git -C "$T/repo" push -q origin docs/todo; git -C "$T/repo" switch -q main
fuori=$(area "Un lavoro nuovo"); vale "un docs/todo rimasto senza PR ferma" $? 1
contiene "e mostra le sue righe" "$fuori" "Una riga già fatta"
vale "il ramo è com'era" "$(git -C "$T/remoto" log -1 --format=%s docs/todo)" vecchia

if [ $rosse = 0 ]; then echo "prove-installa: tutte verdi"; else echo "prove-installa: $rosse ROSSE"; exit 1; fi
