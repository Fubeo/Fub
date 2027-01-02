"""telemetria_prove.py: le prove dei moduli della telemetria, su dati finti in
una cartella temporanea (`telemetria.sh prova`; le lancia anche installa.sh).
Non toccano lo stato vero, GitHub o il cluster."""
import contextlib
import io
import json
import os
import random
import re
import shutil
import subprocess
import tempfile
import time
import unittest
from datetime import datetime, timezone

import telemetria_assetti as assetti
import telemetria_base as base
import telemetria_ci as ci
import telemetria_condizioni as cond
import telemetria_difetti as difetti
import telemetria_lavori as lavori
import telemetria_metodo as metodo
import telemetria_taratura as taratura

G = 86400
ORA = base.ORA


def muto(f, *a):
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return f(*a)


class Prova(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        for modulo in (base, assetti, lavori, metodo, cond):
            if hasattr(modulo, "STATO"):
                self.metti(modulo, "STATO", self.dir.name)
        self.metti(base, "T", os.path.join(self.dir.name, "telemetria"))
        self.metti(metodo, "LOG", self.dir.name)
        os.makedirs(base.T)

    def metti(self, modulo, nome, valore):
        prima = getattr(modulo, nome)
        setattr(modulo, nome, valore)
        self.addCleanup(setattr, modulo, nome, prima)

    def cambio(self, t, voci, **altro):
        assetti.scrivi([{"t": round(t), "testo": "prova", "pr": None, "voci": voci, **altro}])


class Assetti(Prova):
    def test_assetto_in_vigore(self):
        self.cambio(ORA - 9 * G, {"skill": "fub-coder", "FUB_MAX_AREE": "3"})
        self.cambio(ORA - 5 * G, {"skill": "fub-orchestrator", "agenti": 3})
        self.cambio(ORA - 2 * G, {"FUB_MAX_AREE": "5"})
        self.assertEqual(assetti.assetto(ORA - 6 * G)[1], {"skill": "fub-coder", "FUB_MAX_AREE": "3", "agenti": 0})
        da, st = assetti.assetto(ORA - 3 * G)
        self.assertEqual((da, st["agenti"], st["FUB_MAX_AREE"]), (round(ORA - 5 * G), 3, "3"))
        self.assertEqual(assetti.assetto(ORA - G)[1]["FUB_MAX_AREE"], "5")

    def test_skill_non_in_uso_e_ritocchi_non_aprono_un_assetto(self):
        self.cambio(ORA - 9 * G, {"skill": "fub-coder"})
        self.cambio(ORA - 8 * G, {"testo di fub-orchestrator": "abc"})
        self.cambio(ORA - 7 * G, {}, ritocco=True)
        self.assertEqual(len(assetti.cambi()), 1)
        self.assertEqual(len(assetti.cambi(tutti=True)), 3)

    def test_criterio_del_ritocco(self):
        r = assetti.ritocco
        self.assertTrue(r("a.sh", "x=1\n# prima\n", "# un altro commento\n\nx=1\n"))
        self.assertFalse(r("a.sh", "x=1\n", "x=2\n"))
        self.assertTrue(r("SKILL.md", "Read the reprot when it\nappears.", "Read the report when it appears."))
        self.assertFalse(r("SKILL.md", "At most 3 at once", "At most 5 at once"))
        self.assertFalse(r("SKILL.md", "Run it before the PR", "Never run it before the PR"))

    def test_a_cavallo_fuori_e_vicini_nominati(self):
        self.cambio(ORA - 4 * G, {"FUB_MAX_AREE": "5"})
        c, = assetti.cambi()
        fatti = {"fila": [(ORA - 5 * G, ORA - 5 * G + 60, "leggera", 1)] * 9 + [(ORA - 4.01 * G, ORA - 3.9 * G, "leggera", 9)] * 2
                 + [(ORA - 3 * G, ORA - 3 * G + 60, "leggera", 1)] * 9}
        prima, dopo, cavallo, altri, _ = assetti.finestre("fila", c, [c], fatti, ORA)
        self.assertEqual((len(prima), len(dopo), cavallo, altri), (9, 9, 2, []))
        self.cambio(ORA - 4 * G + 600, {"modo": "local"})
        tutti = assetti.cambi()
        altri = assetti.finestre("fila", tutti[0], tutti, fatti, ORA)[3]
        self.assertEqual([x["voci"] for x in altri], [{"modo": "local"}])

    def test_un_giro_rifatto_non_raddoppia_i_cambi(self):
        ore = {"skill": [[1000, "fub-coder"], [9000, "fub-orchestrator"]]}
        righe = lambda: [{"t": 5, "testo": "x", "pr": 7, "voci": {"scelta": "a"}}, *assetti.cambi_da_sessioni(ore)]  # noqa: E731
        self.assertEqual(len(assetti.scrivi(righe())), 3)
        self.assertEqual(assetti.scrivi(righe()), [])
        self.assertEqual(len(base.leggi("cambi")), 3)

    def test_modello_ed_effort_confermati_dopo(self):
        # La skill cambia nella stessa ora del modello, che si conferma solo con
        # la seconda ora piena; in mezzo ci sono ore da poche chiamate.
        inizio = ORA // 3600 * 3600 - 10 * 3600
        ore = {"skill": [[inizio + 7300, "fub-coder"]], "ore": {}}

        def ora(i, con, n=20):
            ore["ore"][str(int(inizio + i * 3600))] = {"chiamate": n, "riletti": 0, "uscita": 0, "con": {con: n}}

        def giro():
            return [list(c["voci"].items())[0] for c in assetti.scrivi(assetti.cambi_da_sessioni(ore))]
        ora(0, "claude-a high"), ora(1, "claude-a high"), ora(2, "claude-b low")
        self.assertEqual(giro(), [("skill", "fub-coder")])
        for i in (3, 4, 5):
            ora(i, "claude-b low", 3)
        self.assertEqual(giro(), [])
        ora(6, "claude-b low")
        self.assertEqual(giro(), [("modello", "claude-b"), ("effort", "low")])
        self.assertEqual(giro(), [])


class Archivio(Prova):
    def test_riga_tagliata(self):
        base.aggiungi("x", {"t": 1, "a": "è"})
        with open(os.path.join(base.T, "x.jsonl"), "ab") as f:
            f.write('{"t": 2, "a": "perché'.encode()[:-1])  # a metà della lettera accentata
        self.assertEqual(len(base.leggi("x")), 1)
        base.aggiungi("x", {"t": 3})
        self.assertEqual([r["t"] for r in base.leggi("x")], [1, 3])

    def test_un_json_rotto_si_mette_da_parte(self):
        with open(os.path.join(base.T, "y.json"), "w") as f:
            f.write('{"a": 1')
        self.assertEqual(muto(base.carica, "y.json", {}), {})
        self.assertTrue(any(n.startswith("y.json.rotto-") for n in os.listdir(base.T)))
        with open(os.path.join(self.dir.name, "eventi.log")) as f:
            self.assertIn("y.json illeggibile", f.read())

    def test_due_processi_non_scrivono_lo_stesso_provvisorio(self):
        visti, vera = [], os.replace
        self.addCleanup(setattr, os, "replace", vera)
        os.replace = lambda a, b: (visti.append(a), vera(a, b))
        base.salva("y.json", {"a": 1})
        self.assertIn(str(os.getpid()), os.path.basename(visti[0]))

    def test_una_raccolta_alla_volta(self):
        with base.lucchetto("raccogli") as uno, base.lucchetto("raccogli") as due:
            self.assertEqual((uno, due), (True, False))
        with base.lucchetto("raccogli") as tre:
            self.assertTrue(tre)

    def test_giro_interrotto(self):
        import telemetria
        salvati = []
        self.metti(telemetria, "raccogli_ci", lambda cur: cur.update(ci=1))

        def cade(cur):
            salvati.append(base.carica("cursore.json", {}))
            raise KeyboardInterrupt
        self.metti(telemetria, "raccogli_rossi", cade)
        with self.assertRaises(KeyboardInterrupt):
            telemetria.raccogli()
        self.assertEqual(salvati, [{"ci": 1}])  # la prima fonte era già al sicuro


class Osservazione(unittest.TestCase):
    """Senza nessun cambio una finestra corta non deve sembrare più veloce."""
    def test_dopo_corto(self):
        caso, esiti = random.Random(5), [0, 0, 0]
        for _ in range(150):
            fs = []
            for _ in range(400):
                da, dura = ORA - caso.uniform(0, 14 * G), 3600 * caso.lognormvariate(1.1, 1.2)
                finito = da + dura < ORA
                fs.append((da, da + dura if finito else assetti.APERTO, "x", dura if finito else assetti.APERTO))
            su = ORA - 26 * 3600
            _, _, d, z = assetti.prova(assetti.osserva("ciclo", fs, ORA - 13 * G, su), assetti.osserva("ciclo", fs, su, ORA), 60)
            esiti[0 if z <= -1.96 else 1 if z >= 1.96 else 2] += 1
        self.assertLessEqual(max(esiti[:2]), 9)  # il 2,5% per parte sarebbe circa 4

    def test_chi_e_ancora_aperto_conta_lungo(self):
        fs = [(ORA - 40 * 3600, assetti.APERTO, "x", assetti.APERTO), (ORA - 3600, ORA - 1800, "x", 1800.0),
              (ORA - 40 * 3600, ORA - 3600, "x", 39 * 3600.0)]
        self.assertEqual([f[3] for f in assetti.osserva("ciclo", fs, ORA - G * 3, ORA)], [assetti.APERTO] * 2)

    def test_la_taratura_vede_una_deriva(self):
        # Una misura che scende da sé: con la soglia dei libri i cambi finti danno
        # quasi sempre «meglio», e la ricerca la deve alzare o rinunciare.
        caso = random.Random(3)
        fs = [(ORA - g, ORA - g + 60, "x", 100 + g / G * 40 + caso.random() * 40) for g in (caso.uniform(0, 14 * G) for _ in range(600))]
        prove = taratura.finti("contesto", fs, 300, ORA)
        self.assertGreater(sum(taratura.errori(prove, 2.58, 0)[:2]), 0.15)
        z, ore = taratura.cerca(prove)
        self.assertTrue(ore is None or sum(taratura.errori(prove, z, ore)[:2]) <= taratura.ERRORE)


def fatti(valori, strato="Rust"):
    return [(0, 1, strato, v) for v in valori]


class Verdetti(unittest.TestCase):
    def verdetto(self, misura, a, b, altri=()):
        return assetti.verdetto(misura, a, b, list(altri))[0]

    def test_pochi_casi(self):
        self.assertEqual(self.verdetto("ci", fatti([600] * 7), fatti([60] * 7)), "non si può dire")

    def test_meglio_peggio_uguale(self):
        self.addCleanup(assetti.TARATURA.update, {"ci": assetti.TARATURA["ci"]})
        assetti.TARATURA["ci"] = (2.58, 0)
        lunghi, corti = [1000 + i for i in range(20)], [500 + i for i in range(20)]
        self.assertEqual(self.verdetto("ci", fatti(lunghi), fatti(corti)), "meglio")
        self.assertEqual(self.verdetto("ci", fatti(corti), fatti(lunghi)), "peggio")
        self.assertEqual(self.verdetto("ci", fatti(lunghi), fatti(lunghi)), "uguale")

    def test_finestra_corta_o_senza_taratura(self):
        a, b = fatti([0.0] * 60), fatti([5000.0 + i for i in range(60)])
        self.assertEqual(assetti.verdetto("correzioni", a, b, [], 30 * 3600)[0], "peggio")
        self.assertIn("almeno", assetti.verdetto("correzioni", a, b, [], 10 * 3600)[1])
        self.assertEqual(self.verdetto("fila", a, b), "non si può dire")

    def test_altri_cambi_insieme(self):
        self.assertEqual(self.verdetto("ci", fatti([1000] * 20), fatti([500] * 20), [{"id": "x"}]), "non si può dire")

    def test_tipi_diversi_non_si_confrontano(self):
        # Prima solo PR lunghe (Rust), dopo solo corte (documentazione): non è un miglioramento.
        self.assertEqual(self.verdetto("ci", fatti([1000 + i for i in range(20)]), fatti([100 + i for i in range(20)], "documentazione")), "non si può dire")

    def test_quota_rara_non_e_uguale_con_pochi_casi(self):
        prima, dopo = fatti([1.0] + [0.0] * 19), fatti([1.0] * 2 + [0.0] * 18)
        self.assertEqual(self.verdetto("main", prima, dopo), "non si può dire")

    def test_piu_veloce_con_piu_difetti(self):
        r = [{"misura": "ci", "verdetto": "meglio"}, {"misura": "rossa", "verdetto": "peggio"}]
        self.assertIn("non è un miglioramento", assetti.giudizio(r))
        r[1]["verdetto"] = "non si può dire"
        self.assertIn("non ancora un miglioramento", assetti.giudizio(r))


class CorseAppese(unittest.TestCase):
    def corsa(self, minuti, ramo="fix/x"):
        quando = datetime.fromtimestamp(ORA - minuti * 60).astimezone().isoformat()
        return {"id": 1, "name": "CI", "head_branch": ramo, "run_started_at": quando}

    def test_oltre_il_triplo(self):
        storia = [{"esito": "success", "tentativo": 1, "durata": 1200, "flusso": "CI", "ramo": "fix/y"}] * 6
        med = ci.mediane_corse(storia)
        self.assertEqual(ci.corse_appese([self.corsa(50)], med, ORA), [])
        self.assertEqual(len(ci.corse_appese([self.corsa(70)], med, ORA)), 1)
        # main non ha corse sue: senza una mediana vale il limite fisso.
        self.assertEqual(ci.corse_appese([self.corsa(70, "main")], med, ORA), [])
        self.assertEqual(len(ci.corse_appese([self.corsa(200, "main")], med, ORA)), 1)

    def test_main_fermo(self):
        commit = [(ORA - 3600, "c3"), (ORA - 3 * 3600, "c2"), (ORA - 9 * 3600, "c1")]
        self.assertEqual(ci.main_fermo([(ORA - 8 * 3600, "c1")], commit, ORA)[1:], ("c2", 2))
        self.assertIsNone(ci.main_fermo([(ORA - 1800, "c2")], commit, ORA))  # provato da poco
        self.assertIsNone(ci.main_fermo([(ORA - 8 * 3600, "c3")], commit, ORA))  # niente di nuovo
        # Un rilancio di c1 finito dopo la corsa di c3 non fa sembrare main fermo.
        self.assertIsNone(ci.main_fermo([(ORA - 8 * 3600, "c3"), (ORA - 7 * 3600, "c1")], commit, ORA))

    def test_un_controllo_caduto_non_toglie_l_altro(self):
        prima = ci.avvisi_appese, ci.avviso_main
        self.addCleanup(lambda: (setattr(ci, "avvisi_appese", prima[0]), setattr(ci, "avviso_main", prima[1])))

        def cade():
            raise RuntimeError("giù")
        ci.avvisi_appese, ci.avviso_main = cade, lambda: ["main"]
        self.assertEqual(muto(ci.appese), ["main"])


class Subagenti(Prova):
    def test_lettura(self):
        riga = lambda t, **k: json.dumps({"timestamp": f"2026-12-22T10:{t:02}:00.000Z", **k}, separators=(",", ":"))  # noqa: E731
        uso = lambda n: {"input_tokens": 1, "cache_read_input_tokens": 100, "cache_creation_input_tokens": 10, "output_tokens": n}  # noqa: E731
        cartella = os.path.join(self.dir.name, "p", "sessione", "subagents")
        os.makedirs(cartella)
        f = os.path.join(cartella, "agent-a1.jsonl")
        with open(f, "w") as o:
            o.write(riga(0, type="user", message={"role": "user", "content": "Lavori in /r/.claude/worktrees/foglio (ramo `fix/foglio`)."}) + "\n")
            for t, n in ((1, 5), (1, 9)):  # la stessa risposta su due righe
                o.write(riga(t, type="assistant", effort="medium", message={"id": "m1", "model": "claude-x", "usage": uso(n), "content": []}) + "\n")
            o.write(riga(31, type="assistant", message={"id": "m2", "model": "claude-x", "usage": uso(3),
                                                       "content": [{"type": "tool_use", "name": "Edit"}]}) + "\n")
        with open(f[:-6] + ".meta.json", "w") as o:
            json.dump({"description": "Correggi il foglio", "agentType": "general-purpose"}, o)
        self.metti(lavori, "ORA", base.iso("2026-12-22T12:00:00Z"))
        lavori.raccogli_subagenti(os.path.join(self.dir.name, "p"))
        r = base.carica("subagenti.json", {})["a1"]
        self.assertEqual((r["lavoro"], r["ramo"], r["ruolo"], r["effort"], r["modello"]), ("foglio", "fix/foglio", "scrittura", "medium", "claude-x"))
        self.assertEqual((r["chiamate"], r["uscita"], r["cache_lettura"]), (2, 12, 200))
        self.assertEqual(r["attivo"], 60)  # la mezz'ora di attesa non è lavoro
        # Il registro cresce: si legge solo il nuovo.
        with open(f, "a") as o:
            o.write(riga(32, type="assistant", message={"id": "m3", "model": "claude-x", "usage": uso(1), "content": []}) + "\n")
        lavori.raccogli_subagenti(os.path.join(self.dir.name, "p"))
        r = base.carica("subagenti.json", {})["a1"]
        self.assertEqual((r["chiamate"], r["uscita"], r["attivo"]), (3, 13, 120))

    def test_un_percorso_visto_dopo_non_e_il_lavoro(self):
        f = os.path.join(self.dir.name, "agent-b.jsonl")
        with open(f, "w") as o:
            for testo in ("Rileggi la telemetria.", [{"type": "tool_result", "content": "/r/.claude/worktrees/altro/a.ts"}]):
                o.write(json.dumps({"timestamp": "2026-12-22T10:00:00.000Z", "type": "user", "message": {"role": "user", "content": testo}},
                                   separators=(",", ":")) + "\n")
        self.assertNotIn("lavoro", lavori.leggi_subagente(f, {}))

    def test_ruolo(self):
        self.assertEqual(lavori.ruolo("Rilettura del foglio", "general-purpose", 1), "rilettura")
        self.assertEqual(lavori.ruolo("Cerca la causa", "Explore", 0), "ricerca")


class Sfuggiti(Prova):
    def git(self, *a):
        subprocess.run(["git", "-C", self.repo, "-c", "user.name=p", "-c", "user.email=p@p", *a], check=True, capture_output=True)

    def unisci(self, n, contenuto, file="a.py", solo=False):
        """Una PR finta: un ramo con un commit, unito in main con due genitori
        o, con `solo`, in un commit solo."""
        self.git("switch", "-q", "-c", f"r{n}")
        with open(os.path.join(self.repo, file), "w") as f:
            f.write(contenuto)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", f"pr {n}")
        self.git("switch", "-q", "main")
        if solo:
            self.git("merge", "-q", "--squash", f"r{n}")
            self.git("commit", "-q", "-m", f"pr {n} (#{n})", "-m", f"Testa del ramo: {base.git('rev-parse', f'r{n}').strip()}")
        else:
            self.git("merge", "-q", "--no-ff", f"r{n}", "-m", f"Merge pull request #{n} from x/r{n}")
        return base.git("rev-parse", "HEAD").strip()

    def test_il_numero_della_pr(self):
        self.assertEqual([base.pr_di(s) for s in ("Merge pull request #12 from x/r", "fix(a): b (#34)", "fix: vedi (#5) e poi", "docs: c")],
                         [12, 34, None, None])

    def test_chi_ripara_righe_altrui(self):
        for solo in (False, True):
            with self.subTest(solo=solo):
                self.chi_ripara(solo)

    def chi_ripara(self, solo):
        """La prima unione è sempre a due genitori: le due forme convivono."""
        shutil.rmtree(base.T); os.makedirs(base.T)
        self.repo = os.path.join(self.dir.name, f"repo{solo:d}")
        self.metti(base, "REPO", self.repo)
        os.makedirs(self.repo)
        self.git("init", "-q", "-b", "main")
        self.git("commit", "-q", "--allow-empty", "-m", "inizio")
        uno = "def somma(a, b):\n    return a - b\n"
        due = uno + "\n\ndef prodotto(a, b):\n    return a * b\n"
        unioni = [self.unisci(1, uno), self.unisci(2, due, solo=solo), self.unisci(3, due.replace("a - b", "a + b"), solo=solo)]
        self.assertEqual([base.senza_innesto(m) for m in unioni], [False, solo, solo])
        for i, (n, titolo) in enumerate(((1, "feat: somma"), (2, "feat: prodotto"), (3, "fix: la somma sottraeva"))):
            base.aggiungi("pr", {"t": round(ORA - (5 - i) * 3600), "n": n, "titolo": titolo, "unita": True, "ramo": f"r{n}",
                                 "merge": unioni[i], "file": ["a.py"]})
        difetti.raccogli_riparazioni({})
        esito = {x["n"]: (x["corr"], x["vicine"]) for x in difetti.sfuggiti(ORA - G, ORA, rossi=[])}
        self.assertEqual(esito, {1: ([3], []), 2: ([], [3]), 3: ([], [])})

    def test_un_rosso_a_caso_noto_non_e_un_difetto_sfuggito(self):
        self.metti(difetti, "instabili_noti", lambda: [("#588", re.compile("compito lungo"))])
        base.aggiungi("pr", {"t": round(ORA - 7200), "n": 1, "titolo": "feat: a", "unita": True, "ramo": "r1", "merge": "m1", "file": ["a.py"]})
        base.aggiungi("ci", {"t": round(ORA - 3600), "sha": "m1", "flusso": "CI", "ramo": "main", "evento": "push", "esito": "failure"})
        for prove, main, caso in ((["un compito lungo"], [], ["un compito lungo"]), (["un compito lungo", "vero"], ["vero"], []), ([], ["banco"], [])):
            with self.subTest(prove=prove):
                rosso = {"sha": "m1", "job": "banco", "ramo": "main", "evento": "push", "caso": False, "prove": prove}
                [x] = difetti.sfuggiti(ORA - G, ORA, rossi=[rosso])
                self.assertEqual((x["main"], x["main_caso"]), (main, caso))


class Metodo(Prova):
    def test_quando_si_fa_il_foglio(self):
        mezzodi = datetime.fromtimestamp(ORA).replace(hour=12).timestamp()
        fai = lambda **k: metodo.da_fare(**{"fogli": [], "risposte": [], "unite": [mezzodi - 60] * 5, "pausa": False, "adesso": mezzodi, **k})  # noqa: E731
        self.assertIsNone(fai())
        self.assertIn("pausa", fai(pausa=True))
        self.assertIn("poco lavoro", fai(unite=[mezzodi - 60] * 4))
        self.assertIn("recente", fai(fogli=[mezzodi - 3600]))
        self.assertIn("risposta", fai(fogli=[mezzodi - 11 * 3600]))
        self.assertIsNone(fai(fogli=[mezzodi - 11 * 3600], risposte=[mezzodi - 10 * 3600]))
        self.assertIn("due fogli", fai(fogli=[mezzodi - 11.5 * 3600, mezzodi - 10.5 * 3600], risposte=[mezzodi - 3600]))

    def test_risposta_ed_esperimenti(self):
        voci = ["--bene", "x", "--costo", "y", "--togli", "niente"]
        self.assertEqual(muto(metodo.analisi, voci[:4]), 2)
        self.assertEqual(muto(metodo.analisi, voci + ["--prova", "due rami", "--atteso", "ciclo giù"]), 0)
        e, = assetti.esperimenti()
        self.assertEqual(e["atteso"], {"misura": "ciclo", "verso": "giù"})
        # Uno alla volta per misura; una risposta rifiutata non scrive niente.
        self.assertEqual(muto(metodo.analisi, voci + ["--prova", "un altro", "--atteso", "ciclo giù"]), 2)
        self.assertEqual(len(base.leggi("analisi")), 1)
        self.assertEqual(muto(metodo.analisi, voci + ["--esito", e["id"], "togli", "--prova", "un altro", "--atteso", "ciclo giù"]), 0)
        self.assertEqual([x["testo"] for x in assetti.esperimenti()], ["un altro"])

    def test_proposta(self):
        e = {"atteso": {"misura": "ci", "verso": "giù"}}
        riga = lambda m, v: {"misura": m, "verdetto": v, "perche": "pochi casi"}  # noqa: E731
        self.assertEqual(metodo.proposta(e, [riga("ci", "meglio")])[0], "tieni")
        self.assertEqual(metodo.proposta(e, [riga("ci", "meglio"), riga("rossa", "peggio")])[0], "togli")
        self.assertEqual(metodo.proposta(e, [riga("ci", "uguale")])[0], "togli")
        self.assertEqual(metodo.proposta(e, [riga("ci", "non si può dire")])[0], "rinvia")
        su = {"atteso": {"misura": "ci", "verso": "su"}}
        self.assertEqual(metodo.proposta(su, [riga("ci", "peggio")])[0], "tieni")
        self.assertEqual(metodo.proposta(su, [riga("ci", "meglio")])[0], "togli")
        self.assertEqual(metodo.proposta({**e, "rinvii": 1}, [riga("ci", "non si può dire")])[0], "togli")

    def test_un_esperimento_vecchio_si_giudica(self):
        chiesti = []
        self.metti(metodo, "Fatti", lambda da: chiesti.append(da) or {m: [] for m in assetti.MISURE})
        self.metti(metodo, "lavori", lambda da: [])
        self.cambio(ORA - 33 * G, {"detto": "x"}, atteso={"misura": "ciclo", "verso": "giù"}, controllo=ORA - 60)
        metodo.foglio(ORA - G, [])
        self.assertLessEqual(chiesti[0], ORA - 47 * G)

    def test_niente_esperimenti_senza_verdetto(self):
        self.assertEqual(muto(assetti.cambio, ["x", "--atteso", "fila giù"]), 2)
        self.assertEqual(base.leggi("cambi"), [])

    def test_difetto(self):
        self.assertEqual(muto(difetti.difetto, ["fix/x", "perde la nota", "--chi", "rilettura", "--dati", "--da", "#12"]), 0)
        self.assertEqual(muto(difetti.difetto, ["fix/x", "perde la nota", "--chi", "nessuno"]), 2)
        r, = base.leggi("difetti")
        self.assertEqual((r["lavoro"], r["chi"], r["dati"], r["da"]), ("x", "rilettura", True, 12))


class Shell(unittest.TestCase):
    """comune.sh e custode.sh con un `gh` finto: `lista` sono le corse di main,
    `job` i job di ogni corsa (None: GitHub non li fa leggere)."""
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.d = d.name
        self.qui = os.path.dirname(os.path.realpath(__file__))
        os.makedirs(os.path.join(self.d, "bin"))
        subprocess.run(["git", "init", "-q", "-b", "main", os.path.join(self.d, "repo")], check=True)
        with open(os.path.join(self.d, "conf"), "w") as f:
            f.write(f"FUB_REPO={self.d}/repo\nFUB_STATO={self.d}/stato\nFUB_LOG={self.d}/log\nFUB_TELEMETRIA=0\nFUB_SEGUI_MAIN=0\n")

    def gh(self, lista, job, prima=""):
        rami = "".join(f'  *"runs/{c}/jobs"*) ' + ("exit 1" if j is None else f"printf '{j}'") + " ;;\n" for c, j in job.items())
        p = os.path.join(self.d, "bin", "gh")
        with open(p, "w") as f:
            f.write(f"#!/bin/bash\n{prima}\ncase \"$*\" in\n  *'run list'*databaseId*) printf '{lista}' ;;\n{rami}  *'pr list'*) echo '[]' ;;\n  *'user'*) echo io ;;\n  *) exit 1 ;;\nesac\n")
        os.chmod(p, 0o755)

    def bash(self, comando, **ambiente):
        env = {**os.environ, "PATH": f"{self.d}/bin:{os.environ['PATH']}", "FUB_STRUMENTI_CONF": f"{self.d}/conf", **ambiente}
        for k in ("FUB_REPO", "FUB_STATO", "FUB_LOG", "FUB_DIR", "FUB_CLUSTER"):
            env.pop(k, None)
        return subprocess.run(["bash", "-c", comando], cwd=self.d, env=env, capture_output=True, text=True, timeout=60)

    def corsa_main(self, **ambiente):
        return self.bash(f'. "{self.qui}/comune.sh"; corsa_main finita', **ambiente)

    def test_annullata_illeggibile_non_passa_a_quella_prima(self):
        lista = "3 completed cancelled ccc\\n2 completed failure bbb\\n1 completed success aaa\\n"
        self.gh(lista, {3: None})
        r = self.corsa_main()
        self.assertEqual((r.returncode, r.stdout), (1, ""))
        self.gh(lista, {3: ""})  # sostituita in coda: nessun job, conta quella prima
        self.assertEqual(self.corsa_main().stdout, "2 failure bbb aaa\n")

    def test_rilancia_main(self):
        lista = "3 completed cancelled ccc\\n2 completed success bbb\\n"
        rilancia = f'"{self.qui}/rilancia.sh" main'
        self.gh(lista, {3: None})
        r = self.bash(rilancia)
        self.assertEqual(r.returncode, 1)
        self.assertIn("non si legge", r.stdout)
        # Fermata a metà: si rilancia lei, non quella prima.
        self.gh(lista, {3: "9\\tun job\\tcancelled\\t315\\n"}, prima="""case "$*" in *"runs/3 -q"*) echo '1 completed'; exit ;; 'run rerun 3'*) exit ;; esac""")
        self.assertIn("corsa 3: rilanciati 1 job rossi", self.bash(rilancia).stdout)
        self.gh("2 completed failure bbb\\n", {2: None}, prima="""case "$*" in *"runs/2 -q"*) echo '1 completed'; exit ;; esac""")
        r = self.bash(rilancia)
        self.assertEqual((r.returncode, "non si legge" in r.stdout), (1, True))

    def test_github_muto_non_ferma_il_giro(self):
        self.gh("", {}, prima="sleep 20")
        inizio = time.time()
        self.assertEqual(self.corsa_main(FUB_GH_TEMPO="1").returncode, 1)
        self.assertLess(time.time() - inizio, 10)

    def test_custode_job_non_leggibili_non_sono_instabili(self):
        lista = "3 completed failure ccc\\n"
        for job in (None, ""):
            self.gh(lista, {3: job})
            r = self.bash(f'"{self.qui}/custode.sh" --prova')
            self.assertIn("lettura fallita", r.stdout)
            self.assertNotIn("instabili noti", r.stdout)
        self.gh(lista, {3: "9\\tun job\\ttimed_out\\t315\\n"})
        r = self.bash(f'"{self.qui}/custode.sh" --prova')
        self.assertIn("annullato o scaduto dopo 315 min", r.stdout)

    def test_custode_riprova_piu_tardi_e_poi_avvisa(self):
        r = self.bash(f"""S={self.d}; prova=0; avviso() {{ echo "AVVISO $1"; }}
eval "$(sed -n '/^main_da_leggere()/,/^}}/p' "{self.qui}/custode.sh")"
main_da_leggere && echo subito
for i in 1 2 3; do main_illeggibile main-3 x; echo "giro $i"; done
main_da_leggere || echo aspetta""")
        self.assertEqual(r.stdout.split("\n")[:-1], ["subito", "giro 1", "giro 2", "AVVISO main-3", "giro 3", "aspetta"])


class Condizioni(Prova):
    """Una sessione finta: chi guida apre un ramo, un agente scrive, un altro
    rilegge, il primo corregge. Nessun comando di telemetria a mano."""
    ALBERO = "/r/.claude/worktrees/foglio"

    def setUp(self):
        super().setUp()
        self.t0 = ORA - 6 * 3600
        self.p = os.path.join(self.dir.name, "p")
        self.sub = os.path.join(self.p, "s1", "subagents")
        os.makedirs(self.sub)
        self.n = 0
        base.salva("condizioni.json", {"dal": self.t0 - 3600, "fino": self.t0 - 3600, "registri": {}, "cartelle": {}, "giri": []})

    def riga(self, m, **k):
        """Una riga di registro, `m` minuti dopo l'inizio (None: senza ora)."""
        ora = {} if m is None else {"timestamp": datetime.fromtimestamp(self.t0 + m * 60, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")}
        return json.dumps({**ora, **k}, separators=(",", ":")) + "\n"

    def dice(self, m, testo, origine=None):
        return self.riga(m, type="user", message={"role": "user", "content": testo}, **({"origin": {"kind": origine}, "isMeta": True} if origine else {}))

    def fa(self, m, nome=None, stop="tool_use", mod="claude-x", **ingresso):
        """Una risposta: usa lo strumento `nome`, o finisce il turno."""
        self.n += 1
        c = [{"type": "tool_use", "id": f"t{self.n}", "name": nome, "input": ingresso}] if nome else [{"type": "text", "text": "ecco"}]
        uso = {"input_tokens": 1, "cache_read_input_tokens": 1000, "cache_creation_input_tokens": 10, "output_tokens": 5}
        return self.riga(m, type="assistant", effort="medium", message={"id": f"m{self.n}", "model": mod, "usage": uso, "content": c, "stop_reason": stop})

    def esito(self, m):
        return self.riga(m, type="user", message={"role": "user", "content": [{"type": "tool_result", "tool_use_id": f"t{self.n}", "content": "ok"}]})

    def scrivi(self, m, albero=None, righe=4):
        return self.fa(m, "Edit", file_path=(albero or self.ALBERO) + "/a.ts", old_string="x", new_string="\n".join("y" * righe)) + self.esito(m)

    def registro(self, chi, *righe, guida=False):
        with open(os.path.join(self.p if guida else self.sub, f"{chi}.jsonl" if guida else f"agent-{chi}.jsonl"), "a") as f:
            f.write("".join(righe))

    def leggi(self):
        cond.raccogli(self.p)
        return {k: [x for x in cond.tratti() if x["agente"] == k] for k in {x["agente"] for x in cond.tratti()}}

    def sessione(self):
        self.registro("s1", self.dice(0, "Vai"), self.fa(1, "Bash", command="fub nuovo fix/foglio"), self.esito(1),
                      self.fa(2, "Agent", prompt="…"), self.esito(2), self.fa(2, stop="end_turn"), guida=True)
        self.registro("a1", self.dice(3, "Leggi l'incarico."), self.scrivi(5), self.fa(6, "Bash", command="fub cl foglio-1 /tmp/x.sh"), self.esito(16),
                      self.fa(20, "SubagentHandback", message="fatto"),
                      # la correzione dopo la rilettura
                      self.dice(60, "La rilettura ha trovato due difetti", "coordinator"), self.scrivi(62, righe=7),
                      self.fa(70, "SubagentHandback", message="fatto"))
        self.registro("b2", self.dice(25, "Leggi l'incarico."), self.fa(26, "Read", file_path=self.ALBERO + "/a.ts"), self.esito(26),
                      self.fa(32, "Bash", command=f"git -C {self.ALBERO} diff > /dev/null"), self.esito(32), self.fa(35, "SubagentHandback", message="due difetti"))
        base.aggiungi("cluster", {"t": round(self.t0 + 16 * 60), "nome": "foglio-1", "corsia": "pesante", "rc": 0, "attesa": 240, "lavoro": 360,
                                  "modo": "cluster", "sessione": "s1"})
        base.aggiungi("pr", {"t": round(self.t0 + 120 * 60), "n": 7, "ramo": "fix/foglio", "titolo": "fix(x): foglio", "unita": True,
                             "aperta": round(self.t0 + 80 * 60), "ore": 1, "merge": "abc", "file": ["apps/client/a.ts"]})
        base.salva("pr-estesi.json", {"7": {"merge": "abc", "primo": None, "righe": 30}})
        with open(os.path.join(base.STATO, "eventi.log"), "w") as f:
            f.write(f"{datetime.fromtimestamp(self.t0 + 60):%m-%d %H:%M} ramo nuovo fix/foglio\n")

    def test_una_sessione_finta_da_tutte_le_voci(self):
        self.sessione()
        ag = self.leggi()
        a, b = ag["a1"], ag["b2"][0]
        self.assertEqual([x["ruolo"] for x in a + [b]], ["scrive", "scrive", "rilegge"])
        self.assertEqual([(x["lavoro"], x["modello"], x["effort"]) for x in a + [b]], [("foglio", "claude-x", "medium")] * 3)
        self.assertEqual([x["correzione"] for x in a], [False, True])
        self.assertEqual([round((y - x) / 60) for x, y in a[0]["attese"]], [10])
        self.assertEqual((a[0]["righe"], a[1]["righe"], a[0]["token"][1]), (4, 7, 3000))
        with self.adesso():
            w = cond.lavori_misurati(self.t0)[0]
            righe = cond.domande(self.t0)
        self.assertEqual((w["n"], w["tipo"], w["grande"], w["chi"], w["giri"], w["riletture"]), (7, "interfaccia", "piccola", "con subagenti", 1, 1))
        self.assertEqual(w["righe_dopo"], 7)
        self.assertEqual(w["condizioni"]["attivi"]["s"], "misurata")
        self.assertEqual(cond.prove()[0]["agente"], "a1")
        self.assertEqual([x[0] for x in righe[:7]], list("1234567"))

    @contextlib.contextmanager
    def adesso(self):
        """La raccolta è arrivata fin qui."""
        st = base.carica("condizioni.json", {})
        base.salva("condizioni.json", {**st, "fino": ORA})
        yield

    def test_media_degli_agenti_sull_intervallo_e_non_all_istante(self):
        self.sessione()
        self.leggi()
        with self.adesso():
            s = cond.scheda(self.t0 + 6 * 60, self.t0 + 30 * 60)
        # a1 lavora 4 minuti e ne aspetta 10, b2 lavora 5 minuti: su 24.
        self.assertAlmostEqual(s["lavorano"]["v"], 9 / 24, 1)
        self.assertAlmostEqual(s["aspettano"]["v"], 10 / 24, 1)

    def test_sconosciuto_non_e_zero(self):
        self.leggi()
        for da, a in ((self.t0 - 9 * 3600, self.t0), (self.t0, ORA + 3600)):  # prima dell'inizio, dopo l'ultima raccolta
            v = cond.scheda(da, a)["attivi"]
            self.assertEqual((v["v"], v["s"]), (None, "sconosciuta"))
        self.assertIsNone(cond.fascia(None))
        self.assertIn("non confrontabile", cond.confronto([{"g": "a", "v": 1, "s": None}] * 20 + [{"g": "b", "v": 1, "s": None}] * 20))

    def test_confronto_solo_fra_simili(self):
        f = lambda g, s, n: [{"g": g, "v": 60, "s": s}] * n  # noqa: E731
        self.assertIn("non confrontabile", cond.confronto(f("1", ("Rust",), 20) + f("2", ("CI",), 20)))
        self.assertIn("non confrontabile", cond.confronto(f("1", ("CI",), 20) + f("2", ("CI",), 3)))
        self.assertNotIn("non confrontabile", cond.confronto(f("1", ("CI",), 20) + f("2", ("CI",), 20)))

    def test_ore_mancanti(self):
        self.registro("c3", self.dice(None, "x"), self.scrivi(None), self.fa(None, "SubagentHandback", message=""))
        x = self.leggi()["c3"][0]
        self.assertIsNone(x["da"])
        self.assertEqual((x["ruolo"], x["chiamate"]), ("scrive", 2))
        self.assertLess(cond.completezza(self.t0)[0], 1)

    def test_registro_tagliato_a_meta(self):
        ultima = self.scrivi(9)
        self.registro("d4", self.dice(3, "x"), self.scrivi(5), '{"type":"assistant","rotta\n', ultima[:40])
        self.assertEqual(self.leggi()["d4"][0]["chiamate"], 1)
        self.registro("d4", ultima[40:])
        x = self.leggi()["d4"]
        self.assertEqual((len(x), x[0]["chiamate"], x[0]["righe"]), (1, 2, 8))

    def test_ripreso_dopo_ore(self):
        # Interrotto senza consegnare: un tratto nuovo, ma non una correzione.
        self.registro("e5", self.dice(0, "x"), self.scrivi(2), self.dice(200, "La pausa è finita", "coordinator"), self.scrivi(203))
        x = self.leggi()["e5"]
        self.assertEqual([(t["correzione"], round((t["a"] - t["da"]) / 60)) for t in x], [(False, 2), (False, 3)])

    def test_chi_ha_scritto_non_rilegge_il_suo(self):
        self.registro("m1", self.dice(0, "x"), self.scrivi(1), self.fa(2, "SubagentHandback", message=""))
        self.registro("n2", self.dice(3, "x"), self.scrivi(4), self.fa(5, "SubagentHandback", message=""))
        self.registro("m1", self.dice(6, "a che punto?", "coordinator"), self.fa(7, "Read", file_path=self.ALBERO + "/a.ts"), self.fa(8, "SubagentHandback", message=""))
        self.assertEqual([(t["ruolo"], t["correzione"]) for t in self.leggi()["m1"]], [("scrive", False), ("scrive", False)])

    def test_un_esperimento_si_giudica_solo_ad_agenti_pari(self):
        r = {"prima": [1] * 9, "dopo": [1] * 9}
        e = {"t": ORA - 3600, "controllo": ORA, "voci": {"detto": "x"}, "casi_minimi": 8, "agenti_veri": 3.0}
        for dopo, giudica in ((3.2, True), (1.0, False), (None, False)):
            self.metti(metodo, "agenti_veri", lambda da, a, v=dopo: v)
            self.assertEqual(metodo.simili(e, r) is None, giudica, dopo)
        self.assertIsNone(metodo.simili({**e, "voci": {"agenti": "4"}}, r))
        self.assertIn("casi", metodo.simili({**e, "casi_minimi": 10}, r))

    def test_un_incarico_nuovo_non_e_una_correzione(self):
        altro = self.ALBERO.replace("foglio", "altro")
        self.registro("l1", self.dice(0, "x"), self.scrivi(1), self.fa(2, "SubagentHandback", message=""), self.dice(3, "y", "coordinator"), self.scrivi(4, altro),
                      self.fa(5, "SubagentHandback", message=""), self.dice(6, "z", "coordinator"), self.scrivi(7, altro))
        self.assertEqual([(t["lavoro"], t["correzione"]) for t in self.leggi()["l1"]], [("foglio", False), ("altro", False), ("altro", True)])

    def test_un_avviso_dopo_una_prova_e_attesa(self):
        self.registro("f6", self.dice(0, "x"), self.scrivi(1), self.fa(2, stop="end_turn"),
                      self.dice(32, "[SYSTEM NOTIFICATION]", "task-notification"), self.fa(33, "SubagentHandback", message=""))
        x = self.leggi()["f6"]
        self.assertEqual((len(x), [round((b - a) / 60) for a, b in x[0]["attese"]]), (1, [30]))

    def test_due_agenti_su_un_worktree(self):
        self.registro("g7", self.dice(0, "x"), self.scrivi(5), self.fa(9, "SubagentHandback", message=""))
        self.registro("h8", self.dice(1, "x"), self.scrivi(6), self.fa(9, "SubagentHandback", message=""))
        ag = self.leggi()
        self.assertEqual([ag[k][0]["ruolo"] for k in ("g7", "h8")], ["scrive", "scrive"])
        with self.adesso():
            self.assertAlmostEqual(cond.scheda(self.t0 + 120, self.t0 + 480)["attivi"]["v"], 2, 1)

    def test_prova_ripetuta_senza_cambiamenti(self):
        cmd = lambda m: self.fa(m, "Bash", command="fub prova fix/foglio") + self.esito(m)  # noqa: E731
        self.registro("i9", self.dice(0, "x"), self.scrivi(1), cmd(2), cmd(4), self.scrivi(5), cmd(6))
        self.assertEqual([p["uguale"] for p in self.leggi()["i9"][0]["prove"]], [False, True, False])

    def test_avviso_se_la_quota_scende(self):
        giri = [{"t": ORA - 3600 * i, "quota": 0.9, "n": 50} for i in range(5, 0, -1)]
        self.assertIsNone(cond.avviso(giri + [{"t": ORA, "quota": 0.85, "n": 50}]))
        self.assertIn("scesa", cond.avviso(giri + [{"t": ORA, "quota": 0.5, "n": 50}]))
        self.assertIsNone(cond.avviso(giri + [{"t": ORA, "quota": 0.5, "n": 3}]))

    def test_una_raccolta_caduta_avvisa_una_volta(self):
        def cade(_):
            raise RuntimeError("giù")
        self.metti(cond, "raccogli", cade)
        for _ in range(2):
            with self.assertRaises(RuntimeError):
                cond.raccogli_e_avvisa(self.p)
        with open(os.path.join(base.STATO, "casella")) as f:
            self.assertEqual(f.read().count("condizioni"), 1)

    def test_scrive_solo_chi_scrive_nel_worktree(self):
        for c, atteso in ((f"cat > {self.ALBERO}/a.ts <<'E'\nuno\nE", "foglio"), (f"W={self.ALBERO}; sed -i s/a/b/ $W/a.ts", "foglio"),
                          (f"python3 - <<'E'\np='{self.ALBERO}/a'\nopen(p,'w').write(x)\nE", "foglio"), ("git -C .claude/worktrees/foglio commit -qm x", "foglio"),
                          (f"git -C {self.ALBERO} diff > /tmp/x 2>&1", None), (f"cp {self.ALBERO}/a.ts /tmp/b.ts && sed -i s/a/b/ /tmp/b.ts", None),
                          (f"grep -n '=> x' {self.ALBERO}/a.ts", None),
                          # Python: conta il bersaglio, non ciò che lo script legge.
                          (f"python3 - <<'E'\ns=open('{self.ALBERO}/a').read()\np='/tmp/x/a'\nopen(p,'w').write(s)\nE", None),
                          (f"S=/tmp/x; python3 - <<'E'\nr='{self.ALBERO}/a'\njson.dump(r,open(S+'x.json','w'))\nE", None),
                          (f"S=/tmp/s/x; python3 - <<'E'\nS='/tmp/s/x'\ns=open('{self.ALBERO}/a').read()\nopen(S+'/a','w').write(s)\nE", None),
                          (f"python3 - {self.ALBERO}/a /tmp/b <<'E'\nb=open(sys.argv[1]).read()\nopen(sys.argv[2],'w').write(b)\nE", None),
                          (f"python3 - <<'E'\nB='{self.ALBERO}/'\ndef sub(f):\n p=B+f\n open(p,'w').write(x)\nE", "foglio"),
                          (f"python3 - {self.ALBERO}/a <<'E'\nimport sys\np=sys.argv[1]\nopen(p,'w').write(x)\nE", "foglio"),
                          (f"W={self.ALBERO}; T=$W/src; python3 - $T/a <<'E'\nimport sys\np=sys.argv[1]\nopen(p,'w').write(x)\nE", "foglio"),
                          (f"cd {self.ALBERO}/src\npython3 - <<'E'\nfor p in ('a','b'):\n open(p,'w').write(x)\nE", "foglio")):
            self.assertEqual(cond.scritto("Bash", {"command": c})[0], atteso, c)


def lancia():
    esito = unittest.TextTestRunner(verbosity=1).run(unittest.defaultTestLoader.loadTestsFromName(__name__))
    return 0 if esito.wasSuccessful() else 1
