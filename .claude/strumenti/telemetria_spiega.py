"""telemetria_spiega.py: da dove viene ogni numero. `telemetria.sh spiega` elenca
le misure, `telemetria.sh spiega <misura>` dice fonte, calcolo, casi e limiti."""
from telemetria_assetti import ATTESA, CASI, MISURE, SOGLIA, TARATURA, Fatti
from telemetria_base import ORA, leggi

_PR = "GitHub, PR chiuse (pr.jsonl, dal 15/12/2026)"
_CI = "GitHub Actions, corse finite (ci.jsonl)"
_LAV = _PR + ", eventi degli strumenti (eventi.log), git"
_SUB = "registri dei subagenti di Claude Code (<sessione>/subagents, subagenti.json)"

# misura: (fonte, come si calcola, limiti). Le prime sono quelle del confronto.
SPIEGA = {
    "ciclo": (_LAV, "dalla creazione del ramo (fub nuovo) all'unione",
              "per i rami di prima del 23/12/2026 l'inizio è ricostruito: il primo commit o il primo subagente sul ramo; comprende pause e notti"),
    "aperta": (_PR, "dall'apertura all'unione", "una PR rimasta in coda prima di aprirsi sembra più corta"),
    "correzioni": (_LAV, "dal primo invio all'ultima approvazione (fub approva)", "comprende la CI; senza un invio annotato vale l'apertura della PR"),
    "ci": (_CI, "durata delle corse verdi al primo tentativo sulle PR", "cambia col tipo di PR, perché la CI salta ciò che il diff non tocca: per questo si confronta a parità di tipo"),
    "corse": (_CI, "corse della CI fra apertura e unione, per PR unita", "un'unione di main nel ramo conta come le altre"),
    "annullate": (_CI, "corse annullate su tutte quelle delle PR unite", "non distingue un invio nuovo da un annullamento a mano"),
    "fila": ("cl.sh (cluster.jsonl)", "dal lancio al lucchetto della corsia preso, per corsia", "non conta chi rinuncia a lanciare perché la fila è lunga"),
    "subagente": (_SUB, "tempo fra righe del registro lontane meno di 10 minuti, per ruolo", "una prova più lunga di 10 minuti aspettata in silenzio non conta"),
    "token": (_SUB, "ingresso, cache letta, cache scritta e uscita, per ruolo", "la cache letta pesa molto e costa meno: misura il lavoro, non la spesa"),
    "contesto": ("registri di Claude Code di chi guida (agente-ore.json)", "cache riletta per chiamata, ora per ora, con almeno 10 chiamate", "cresce con la lunghezza della sessione, non solo col metodo"),
    "rossa": (_CI + ", prove rosse (rossi.jsonl)", "PR la cui prima corsa finita ha un job rosso non a caso", "a caso vuol dire verde poi sullo stesso commit: uno mai rilanciato conta come vero"),
    "main": (_CI + ", " + _PR, "PR la cui unione è provata da una corsa di main rossa non a caso", "una corsa di main può provare più unioni: il rosso conta per tutte"),
    "sfuggiti": ("git blame sulle correzioni unite (riparazioni.json)", "PR di cui una PR fix o revert, unita entro 2 giorni (7 nel rapporto), toglie o cambia righe, almeno un decimo di quelle che ripara",
                 "una riga ritoccata non è sempre un difetto; un difetto riparato altrove non si vede; contano solo le PR unite da oltre 2 giorni"),
    # Le altre voci del rapporto.
    "cluster": ("cl.sh (cluster.jsonl)", "lavori, ore, attesa e lavoro mediani per corsia", "un lavoro riuscito in 0 secondi era uno script vuoto: sta a parte e non conta fra i riusciti"),
    "job": (_CI, "mediana di ogni job e dei passi dei job da 10 minuti in su, nelle corse verdi", "i tempi di una corsa annullata si tengono ma qui non entrano"),
    "rossi": ("registri dei job caduti (rossi.jsonl)", "prove rosse lette dal registro; a caso se lo stesso job poi è verde sullo stesso commit", "al più 40 registri a raccolta"),
    "tempo-pr": (_CI + ", eventi.log", "ogni minuto di una PR aperta va a una voce sola: scelta del manutentore, CI, attesa di chi lavora, resto", "l'attesa di chi lavora parte dall'avviso DA VEDERE, non da quando l'ha letto"),
    "incroci": (_CI + ", " + _PR, "PR unite in main fra l'inizio dell'ultima corsa di un'altra e la sua unione", "stessa parte del repo non vuol dire stesso codice"),
    "avvisi": ("eventi.log", "righe DA VEDERE per genere", "un avviso conta anche se non chiedeva niente"),
    "notte": ("notte.sh sul cluster (notte.jsonl)", "ogni misura contro la mediana delle notti prima; confermata se lenta due notti di fila", "il carico della macchina di notte non è sempre lo stesso"),
    "agente": ("registri di Claude Code di chi guida (agente.json)", "chiamate e token per giorno, senza subagenti", "i subagenti stanno in «subagente» e «token»"),
    "riempimento": ("registri di Claude Code (contesto.json)", "caratteri dei comandi Bash e Read e delle loro uscite", "caratteri, non token: circa 4 per token"),
    "difetti": ("fub telemetria difetto (difetti.jsonl)", "una riga per difetto, con chi l'ha trovato e se metteva a rischio i dati", "si scrivono a mano: zero annotati non vuol dire zero trovati"),
    "condizioni": ("registri di Claude Code di chi guida e dei subagenti (condizioni.json), cluster.jsonl, ci.jsonl",
                   "di ogni agente i tratti di lavoro, attesa e pausa; di un fatto la media sul suo intervallo: agenti attivi, quanti in attesa, prove e CI insieme, macchina, metodo",
                   "dal giorno della prima raccolta; ciò che non si sa è «sconosciuto» e resta fuori dai confronti; chi scrive e chi rilegge si capisce da ciò che fa nel worktree"),
    "assetto": ("git, impostazioni della macchina, registri di Claude Code, fub telemetria cambio (cambi.jsonl)",
                "un cambio apre un assetto; un fatto è di quello in cui comincia, e chi è a cavallo di un cambio resta fuori dal confronto", "prima del 23/12/2026 i cambi sono ricostruiti, e quelli della conf hanno solo il giorno"),
}
# Dall'uscita di `telemetria.sh taratura`: «meglio» e «peggio» falsi sui confronti possibili.
SBAGLIA = {"ciclo": "nello 0,5% dei casi (tutti «meglio»)", "aperta": "nel 3,6% (tutti «meglio»)",
           "correzioni": "nel 4,3% (0,7 «meglio», 3,6 «peggio»)", "ci": "nello 0,2% (tutti «meglio»)", "corse": "nell'1,4% (tutti «meglio»)",
           "annullate": "nel 2,3% (1,4 «meglio», 0,9 «peggio»)", "contesto": "nel 4,0% (1,6 «meglio», 2,4 «peggio»)",
           "rossa": "nel 3,5% (3,3 «meglio», 0,2 «peggio»)", "main": "nell'1,4% (tutti «peggio»)"}
ARCHIVIO = {"cluster": "cluster", "job": "ci", "rossi": "rossi", "tempo-pr": "pr", "incroci": "pr", "notte": "notte", "difetti": "difetti", "assetto": "cambi"}


def spiega(a):
    if not a or a[0] not in SPIEGA:
        if a:
            print(f"nessuna misura «{a[0]}»")
        for k in SPIEGA:
            print(f"{k}: {MISURE[k][0] + ' (' + MISURE[k][1] + ')' if k in MISURE else SPIEGA[k][1]}")
        return 2 if a else 0
    k = a[0]
    fonte, calcolo, limiti = SPIEGA[k]
    print(f"{k}" + (f": {MISURE[k][0]}, misura di {MISURE[k][1]}, meglio {MISURE[k][2]}" if k in MISURE else ""))
    print(f"  fonte: {fonte}\n  calcolo: {calcolo}\n  limiti: {limiti}")
    if k in MISURE:
        fs = Fatti(ORA - 21 * 86400)[k]
        sett = [f for f in fs if f[0] >= ORA - 7 * 86400]
        gruppi = {}
        for f in sett:
            gruppi[f[2]] = gruppi.get(f[2], 0) + 1
        print(f"  casi: {len(sett)} negli ultimi 7 giorni (" + (", ".join(f"{g} {n}" for g, n in sorted(gruppi.items(), key=lambda x: -x[1])) or "nessuno")
              + f"), {len(fs)} in 21")
        print(f"  confronto: a parità di gruppo, almeno {CASI} casi per parte e una differenza del {SOGLIA:.0%}; "
              "sotto, o con altri cambi insieme, «non si può dire». Ogni caso si guarda per "
              f"{ATTESA[k]} ore dal suo inizio: uno non finito conta come lungo, di una quota non finita non si sa e resta fuori")
        z, ore = TARATURA[k]
        print("  quanto sbaglia: " + (
            "non ha ancora abbastanza dati per una soglia sicura, quindi non dà verdetti" if ore is None else
            f"coi cambi finti messi a caso sui dati fino al 22/12/2026 (telemetria.sh taratura) un verdetto falso {SBAGLIA[k]}, "
            f"con soglia {z:g}" + (f" e almeno {ore} ore per parte" if ore else "")
            + "; il conto è sugli stessi giorni da cui viene la soglia, e una misura che cambia da sé di settimana in settimana può sbagliare di più"))
    elif k in ARCHIVIO:
        print(f"  casi: {len(leggi(ARCHIVIO[k], ORA - 7 * 86400))} negli ultimi 7 giorni")
    return 0
