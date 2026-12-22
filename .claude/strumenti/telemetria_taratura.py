"""telemetria_taratura.py: quanto spesso il confronto si sbaglia. Mette sui dati
veri dei cambi finti a istanti a caso, dove non è cambiato niente di preciso, e
conta i verdetti: ognuno è falso. `telemetria.sh taratura` prova i valori di
TARATURA; con `--cerca` propone la soglia e la durata più piccole che tengono
l'errore sotto ERRORE. Sola lettura, con un seme fisso: si ripete uguale."""
import random

from telemetria_assetti import ATTESA, CASI, MINIMO, MISURE, SOGLIA, SOGLIA_QUOTA, TARATURA, Fatti, osserva, prova
from telemetria_base import ORA

ERRORE = 0.05     # i verdetti falsi, tutti insieme
LATO = 0.035      # e per verso: «meglio» e «peggio» devono sbagliare allo stesso modo
DURATE = (0, 12, 24, 48, 72, 120)  # ore di finestra per parte, tolta l'attesa
Z = [2.58 + 0.25 * i for i in range(30)]
GIRI = 1500


def finti(misura, fs, giri, adesso, seme=1):
    """I confronti di `giri` cambi finti: (ore della finestra più corta, z col
    segno di «peggio», differenza). Le finestre sono quelle che capitano: fino al
    cambio vicino, cioè da poche ore a due settimane, diverse prima e dopo."""
    caso = random.Random(f"{seme} {misura}")
    h = ATTESA[misura] * 3600
    if not fs:
        return []
    inizio, out = min(f[0] for f in fs), []
    for _ in range(giri):
        su = caso.uniform(inizio + h, adesso - h)
        lati = []
        for massimo in (su - inizio - h, adesso - su - h):
            lati.append(min(max(massimo, 0), 3600 * 8 * (14 * 3) ** caso.random()))  # da 8 ore a 14 giorni, in scala
        prima, dopo = osserva(misura, fs, su - h - lati[0], su), osserva(misura, fs, su, su + h + lati[1])
        na, nb, d, z = prova(prima, dopo, MINIMO.get(MISURE[misura][3], 0.0))
        if min(na, nb) < CASI or d is None or abs(d) < (SOGLIA_QUOTA if MISURE[misura][3] == "quota" else SOGLIA) or (d > 0) != (z > 0):
            z = 0.0
        out.append((min(lati) / 3600, z if MISURE[misura][2] == "giù" else -z, min(na, nb) >= CASI and d is not None))
    return out


def errori(prove, soglia, minima):
    """(quota di «meglio», quota di «peggio», confronti possibili) fra i cambi
    finti con abbastanza casi e una finestra abbastanza lunga."""
    xs = [z for ore, z, si in prove if si and minima is not None and ore >= minima]
    n = max(1, len(xs))
    return sum(z <= -soglia for z in xs) / n, sum(z >= soglia for z in xs) / n, len(xs)


def cerca(prove, parte=0.15):
    """La soglia e la durata che lasciano giudicare più cambi restando sotto
    l'errore; (soglia, None) se non ce n'è. Se i cambi finti giudicabili sono meno
    di `parte`, vengono tutti dagli stessi pochi giorni e non dicono niente."""
    minimo = parte * len(prove) or 1
    migliore = None
    for ore in DURATE:
        for z in Z:
            meglio, peggio, n = errori(prove, z, ore)
            if n < minimo:
                break
            # Anche fra le sole finestre corte, che sono le più frequenti.
            corti = [x for x in prove if x[0] < max(48, ore * 2)]
            m2, p2, n2 = errori(corti, z, ore)
            if max(meglio + peggio, m2 + p2 if n2 >= minimo else 0) <= ERRORE and max(meglio, peggio) <= LATO:
                if migliore is None or z < migliore[0] - 1:  # una finestra più lunga solo se rende molto
                    migliore = (z, ore)
                break
    return migliore or (Z[0], None)


def taratura(a):
    fatti, sbagliate = Fatti(0), 0
    print(f"{GIRI} cambi finti per misura, a istanti a caso; ogni verdetto è falso (al più {ERRORE:.0%})")
    for m in MISURE:
        prove = finti(m, fatti[m], GIRI, ORA)
        z, ore = cerca(prove) if "--cerca" in a else TARATURA[m]
        if ore is None:
            print(f'    "{m}": ({z:.2f}, None),  # nessun verdetto: non ci si arriva coi dati che ci sono')
            continue
        # Un secondo giro con altri istanti: la soglia non deve valere solo per quelli scelti.
        meglio, peggio, n = errori(finti(m, fatti[m], GIRI, ORA, seme=2), z, ore)
        male = meglio + peggio > ERRORE * 1.5
        sbagliate += male
        print(f'    "{m}": ({z:.2f}, {ore}),  # meglio {meglio:.1%}, peggio {peggio:.1%} su {n}' + (" TROPPO" if male else ""))
    return 1 if sbagliate else 0
