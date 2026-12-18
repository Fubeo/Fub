#!/usr/bin/env python3
"""Driver di unione di git per docs/TODO.md (`.gitattributes`: merge=fub-todo).

L'elenco è fatto di righe indipendenti: una PR toglie la riga del lavoro che
finisce, un'altra aggiunge quella del lavoro arrivato. Due PR che toccano righe
vicine sono un conflitto per git, non per il senso. Qui, sul nostro lato si
tolgono le righe che il loro lato ha tolto dalla base (voci e titoli) e si
aggiungono quelle che ha aggiunto, dopo l'ultima riga che le precede sul loro
lato e che c'è ancora sul nostro (se il nostro ha tolto quella subito prima, la
riga nuova non finisce in fondo al file); le righe vuote si rifanno attorno ai
titoli. `installa.sh` lo configura nel repo della macchina;
senza (CI, GitHub) git usa l'unione normale.

uso: todo-unione.py <base> <nostro> <loro>  (git: %O %A %B); scrive in <nostro>.
"""
import sys


def leggi(p):
    with open(p, encoding="utf-8") as f:
        return f.read().split("\n")


def unisci(base, nostro, loro):
    b, lo = set(base), set(loro)
    tolte = {l for l in b if l.startswith(("- ", "#")) and l not in lo}
    out = [l for l in nostro if l not in tolte]
    prima = None
    for l in loro:
        if not l.strip():
            continue
        if l not in b and l not in out:
            i = max((k for k, x in enumerate(out) if x == prima), default=None) if prima else None
            if i is None:
                out += ["", l] if l.startswith("#") else [l]
            else:
                out.insert(i + 1, l)
        if l in out:
            prima = l
    return ordina(out)


def ordina(righe):
    out = []
    for l in righe:
        if not l.strip():
            if out and out[-1]:
                out.append("")
            continue
        if out and out[-1] and (l.startswith("#") or out[-1].startswith("#")):
            out.append("")
        out.append(l)
    while out and not out[-1]:
        out.pop()
    return "\n".join(out) + "\n"


def prova():
    """I casi che l'unione deve reggere: `todo-unione.py --prova`."""
    base = ["# Da fare", "", "## In coda", "", "- a", "- b", "", "## Vecchio", "", "- v", "", "## Dopo", ""]
    # Il nostro lato (il ramo) toglie «a», la riga del suo lavoro.
    nostro = ["# Da fare", "", "## In coda", "", "- b", "", "## Vecchio", "", "- v", "", "## Dopo", ""]
    # Il loro (main) toglie «b» e la sezione «Vecchio», aggiunge «c» dopo «a» e «d».
    loro = ["# Da fare", "", "## In coda", "", "- a", "- c", "", "## Dopo", "", "- d", ""]
    atteso = "# Da fare\n\n## In coda\n\n- c\n\n## Dopo\n\n- d\n"
    avuto = unisci(base, nostro, loro)
    assert avuto == atteso, repr(avuto)
    print("todo-unione: prova verde")


if __name__ == "__main__":
    if sys.argv[1:] == ["--prova"]:
        prova()
        sys.exit(0)
    if len(sys.argv) != 4:
        sys.exit("uso: todo-unione.py <base> <nostro> <loro>")
    testo = unisci(*(leggi(p) for p in sys.argv[1:4]))
    with open(sys.argv[2], "w", encoding="utf-8") as f:
        f.write(testo)
