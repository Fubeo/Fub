#!/usr/bin/env python3
"""Driver di unione di git per docs/TODO.md (`.gitattributes`: merge=fub-todo).

L'elenco è fatto di righe indipendenti: una PR toglie la riga del lavoro che
finisce, un'altra aggiunge quella del lavoro arrivato. Due PR che toccano righe
vicine sono un conflitto per git, non per il senso. Qui le modifiche del loro
lato si rifanno sul nostro, riga per riga: ciò che ha tolto si toglie (voci,
titoli e prosa), ciò che ha aggiunto o spostato va dopo l'ultima riga che lo
precede da loro e che c'è ancora da noi; le righe vuote si rifanno attorno ai
titoli.

Quando il senso non si sa (la stessa voce riscritta dai due lati, o riscritta
da uno e tolta dall'altro; una riga che finirebbe sotto un altro titolo; righe
doppie) decide l'unione normale di git, con i suoi segni e il suo esito 1 se
c'è un conflitto. `installa.sh` configura il driver nel repo della macchina;
senza (CI, GitHub) git usa sempre l'unione normale.

uso: todo-unione.py <base> <nostro> <loro>  (git: %O %A %B); scrive in <nostro>.
"""
import subprocess
import sys
from difflib import SequenceMatcher


class Indeciso(Exception):
    """Il senso non basta a decidere: tocca all'unione normale di git."""


def leggi(p):
    with open(p, encoding="utf-8") as f:
        return f.read().split("\n")


def piene(righe):
    out = [l for l in righe if l.strip()]
    if len(set(out)) != len(out):
        raise Indeciso("righe doppie")
    return out


def sezioni(righe):
    """Il titolo sotto cui sta ogni riga; un titolo sta sotto sé stesso."""
    titolo, out = "", {}
    for l in righe:
        if l.startswith("#"):
            titolo = l
        out[l] = titolo
    return out


def tipo(l):
    return "#" if l.startswith("#") else "-" if l.startswith("- ") else ""


def riscritte(base, lato):
    """Le righe della base che il lato ha riscritto: vecchia → nuova."""
    tolte = [l for l in base if l not in lato]
    nuove = [l for l in lato if l not in base]
    out = {}
    for v in tolte:
        simili = [
            (SequenceMatcher(None, v.lstrip("-# "), n.lstrip("-# "), False).ratio(), n)
            for n in nuove
            if tipo(n) == tipo(v)
        ]
        somiglia, n = max(simili, default=(0, ""))
        if somiglia >= 0.6:
            out[v] = n
            nuove.remove(n)
    return out


def spostate(base, lato):
    """Le righe comuni che il lato ha portato sotto un altro titolo o in un altro ordine."""
    sb, sl = sezioni(base), sezioni(lato)
    titoli = [[l for l in r if l.startswith("#") and l in sb and l in sl] for r in (base, lato)]
    if titoli[0] != titoli[1]:
        raise Indeciso("titoli in un altro ordine")
    out = {l for l in base if l in sl and sb[l] != sl[l]}
    for t in titoli[0]:
        a, b = ([l for l in r if s[l] == t and l in sb and l in sl and l not in out] for r, s in ((base, sb), (lato, sl)))
        ferme = {l for m in SequenceMatcher(None, a, b, False).get_matching_blocks() for l in a[m.a : m.a + m.size]}
        out |= set(a) - ferme
    return out


def unisci(base, nostro, loro):
    base, nostro, loro = piene(base), piene(nostro), piene(loro)
    da_noi, da_loro = riscritte(base, nostro), riscritte(base, loro)
    for v in da_noi.keys() | da_loro.keys():
        if v not in nostro and v not in loro and da_noi.get(v) != da_loro.get(v):
            raise Indeciso(f"cambiata dai due lati: {v[:60]}")
    # Uno spostamento anche nostro resta come l'abbiamo messo noi.
    mosse = spostate(base, loro) - spostate(base, nostro)
    b, lo = set(base), set(loro)
    out = [l for l in nostro if l not in b or l in lo]
    messe, prima = set(), None
    for l in loro:
        nuova = l not in b and l not in out
        if nuova or (l in mosse and l in out):
            if not nuova:
                out.remove(l)
            out.insert(out.index(prima) + 1 if prima else 0, l)
            messe.add(l)
        if l in out:
            prima = l
    di_noi, di_loro = sezioni(nostro), sezioni(loro)
    for l, titolo in sezioni(out).items():
        if titolo != (di_loro if l in messe else di_noi)[l]:
            raise Indeciso(f"finirebbe sotto un altro titolo: {l[:60]}")
    return ordina(out)


def ordina(righe):
    out = []
    for l in righe:
        if out and (l.startswith("#") or out[-1].startswith("#")):
            out.append("")
        out.append(l)
    return "\n".join(out) + "\n"


def prova():
    """I casi che l'unione deve reggere: `todo-unione.py --prova`."""
    testa = ["# Da fare", "", "Una riga di prosa che spiega l'elenco.", "", "## In coda", ""]
    base = testa + ["- a", "- b", "- voce lunga da riscrivere", "", "## Vecchio", "", "- x", "", "## Dopo", "", "- z"]

    def cambia(*coppie):
        t = "\n".join(base)
        for da, a in coppie:
            assert da in t, da
            t = t.replace(da, a)
        return t.split("\n")

    def uguale(nostro, loro, atteso):
        avuto = unisci(base, nostro, loro)
        assert avuto == ordina([l for l in atteso if l.strip()]), avuto

    def indeciso(nostro, loro):
        try:
            avuto = unisci(base, nostro, loro)
        except Indeciso:
            return
        raise AssertionError(f"doveva fermarsi:\n{avuto}")

    # Noi togliamo «a»; loro «b» e la sezione «Vecchio», e aggiungono «c» e «d».
    uguale(
        cambia(("- a\n", "")),
        cambia(("- b\n", "- c\n"), ("## Vecchio\n\n- x\n\n", ""), ("- z", "- z\n- d")),
        cambia(("- a\n- b\n", "- c\n"), ("## Vecchio\n\n- x\n\n", ""), ("- z", "- z\n- d")),
    )
    # Una voce spostata da loro, sotto un altro titolo o più su, si sposta.
    uguale(cambia(("- a\n", "")), cambia(("- b\n", ""), ("- z", "- z\n- b")), cambia(("- a\n- b\n", ""), ("- z", "- z\n- b")))
    uguale(cambia(("- x", "- x\n- w")), cambia(("- a\n- b", "- b\n- a")), cambia(("- a\n- b", "- b\n- a"), ("- x", "- x\n- w")))
    # La prosa riscritta o tolta da loro non resta anche com'era.
    prosa = "Una riga di prosa che spiega l'elenco."
    for nuova in ("Una riga di prosa che spiega meglio l'elenco.", ""):
        uguale(cambia(("- a\n", "")), cambia((prosa, nuova)), cambia(("- a\n", ""), (prosa, nuova)))
    # La stessa voce riscritta dai due lati, o tolta da uno: decide una persona.
    voce = "- voce lunga da riscrivere"
    indeciso(cambia((voce, voce + " oggi")), cambia((voce, voce + " domani")))
    indeciso(cambia((voce + "\n", "")), cambia((voce, voce + " domani")))
    indeciso(cambia((voce, voce + " oggi")), cambia((voce + "\n", "")))
    # Riscritta uguale dai due lati è una voce sola.
    uguale(cambia((voce, voce + " oggi")), cambia((voce, voce + " oggi")), cambia((voce, voce + " oggi")))
    # Una voce nostra in una sezione che loro hanno tolto non cambia titolo.
    indeciso(cambia(("- x", "- x\n- w")), cambia(("## Vecchio\n\n- x\n\n", "")))
    print("todo-unione: prova verde")


if __name__ == "__main__":
    if sys.argv[1:] == ["--prova"]:
        prova()
        sys.exit(0)
    if len(sys.argv) != 4:
        sys.exit("uso: todo-unione.py <base> <nostro> <loro>")
    base, nostro, loro = sys.argv[1:4]
    try:
        testo = unisci(*(leggi(p) for p in (base, nostro, loro)))
    except Indeciso as e:
        print(f"docs/TODO.md: {e}; decide l'unione normale di git", file=sys.stderr)
        sys.exit(1 if subprocess.run(["git", "merge-file", "-q", nostro, base, loro]).returncode else 0)
    with open(nostro, "w", encoding="utf-8") as f:
        f.write(testo)
