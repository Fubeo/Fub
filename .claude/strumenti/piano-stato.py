#!/usr/bin/env python3
"""Segna fatto nel PLAN.md del suo piano il passo che una PR unita ha chiuso.

Un piano vive nel suo ramo `piano/<slug>`; i suoi passi aperti sono anche righe
di docs/TODO.md, `- T<n> · <titolo>`, nella sezione il cui titolo porta il link
al PLAN.md del piano. La PR che finisce il passo toglie la riga; qui, dopo
l'unione, la riga che manca nel TODO nuovo diventa `Stato: [x] fatto — #<pr>`
nel PLAN.md, con un commit spinto sul ramo del piano, così i due non si
contraddicono. Una riga spostata (ancora nel TODO nuovo, anche in un'altra
sezione) non conta; un passo già `[x]` resta com'è; i pezzi di un passo
(`T21c` in «In coda») non chiudono il passo e qui non si toccano.

uso: piano-stato.py <repo> <todo prima> <todo dopo> <pr>
     piano-stato.py --passi <todo prima> <todo dopo>   (solo l'elenco, per le prove)
"""
import os
import re
import subprocess
import sys
import tempfile

SEZIONE = re.compile(r"^## .*\(https://github\.com/[^)]*/blob/piano/([A-Za-z0-9._/-]+?)/PLAN\.md\)")
PASSO = re.compile(r"^- (T\d+) · ")


def leggi(p):
    with open(p, encoding="utf-8") as f:
        return f.read().split("\n")


def passi(prima, dopo):
    """I passi `(slug, Tn)` le cui righe c'erano in `prima` e non ci sono in `dopo`."""
    # Gli id si ripetono fra i piani: un passo è ancora lì se la sua riga c'è
    # ancora, in qualunque sezione, o se il suo piano ha ancora lo stesso id.
    righe = set(dopo)
    ancora, piano = set(), None
    for r in dopo:
        if r.startswith("## "):
            m = SEZIONE.match(r)
            piano = m.group(1) if m else None
        elif piano and (m := PASSO.match(r)):
            ancora.add((piano, m.group(1)))
    fuori, piano = [], None
    for r in prima:
        if r.startswith("## "):
            m = SEZIONE.match(r)
            piano = m.group(1) if m else None
            continue
        m = PASSO.match(r)
        if piano and m and r not in righe and (piano, m.group(1)) not in ancora:
            fuori.append((piano, m.group(1)))
    return fuori


def segna(testo, passo, pr):
    """Il PLAN.md con lo `Stato:` del passo fatto, o None se non serve o manca."""
    righe = testo.split("\n")
    dentro = False
    for i, r in enumerate(righe):
        if r.startswith("## "):
            dentro = r.startswith(f"## {passo} · ") or r.startswith(f"## {passo} ")
            continue
        if dentro and r.startswith("Stato:"):
            if r.startswith("Stato: [x]"):
                return None
            righe[i] = f"Stato: [x] fatto — #{pr}"
            return "\n".join(righe)
    return None


def git(*args, cwd=None):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)


def aggiorna(repo, slug, elenco, pr):
    """Un commit sul ramo del piano con i passi fatti; un secondo giro se il push trova il ramo mosso."""
    ramo = f"piano/{slug}"
    ultimo = ""
    for _ in range(2):
        if git("fetch", "-q", "origin", f"+refs/heads/{ramo}:refs/remotes/origin/{ramo}", cwd=repo).returncode:
            return f"{ramo}: non lo leggo da GitHub"
        cartella = tempfile.mkdtemp(prefix="fub-piano-")
        os.rmdir(cartella)
        if git("worktree", "add", "-q", "--detach", cartella, f"origin/{ramo}", cwd=repo).returncode:
            return f"{ramo}: worktree non creato"
        try:
            percorso = os.path.join(cartella, "PLAN.md")
            with open(percorso, encoding="utf-8") as f:
                testo = f.read()
            fatti = []
            for passo in elenco:
                nuovo = segna(testo, passo, pr)
                if nuovo is not None:
                    testo = nuovo
                    fatti.append(passo)
            if not fatti:
                return f"{ramo}: {', '.join(elenco)} già fatti o senza «Stato:», niente da segnare"
            with open(percorso, "w", encoding="utf-8") as f:
                f.write(testo)
            messaggio = f"docs(piano): {', '.join(fatti)} fatto con #{pr}"
            if git("commit", "-q", "-am", messaggio, cwd=cartella).returncode:
                return f"{ramo}: commit non riuscito"
            spinta = git("push", "-q", "origin", f"HEAD:refs/heads/{ramo}", cwd=cartella)
            if spinta.returncode == 0:
                return f"{ramo}: {messaggio}"
            ultimo = (spinta.stderr.strip().split("\n") or [""])[-1]
        finally:
            git("worktree", "remove", "--force", cartella, cwd=repo)
    return f"{ramo}: push rifiutato due volte ({ultimo}), segna a mano {', '.join(elenco)} fatto con #{pr}"


def main(argv):
    if len(argv) == 4 and argv[1] == "--passi":
        for slug, passo in passi(leggi(argv[2]), leggi(argv[3])):
            print(f"{slug}\t{passo}")
        return 0
    if len(argv) != 5:
        print(__doc__.strip().split("\n\n")[-1], file=sys.stderr)
        return 2
    repo, prima, dopo, pr = argv[1:]
    per_piano = {}
    for slug, passo in passi(leggi(prima), leggi(dopo)):
        per_piano.setdefault(slug, []).append(passo)
    for slug, elenco in per_piano.items():
        print(aggiorna(repo, slug, elenco, pr))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
