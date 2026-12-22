// Il banco esce sempre quando ha finito, e ciò che ha avviato finisce con lui.
//
// Il 22 dicembre 2026 in CI R1 non è partita, il referto era scritto, e il
// processo è rimasto vivo cinque ore: un `WebKitNetworkProcess` rimasto dal
// driver di prima teneva aperta la pipe dello stderr. Qui un driver finto
// lascia un nipote così: ignora SIGTERM ed eredita lo stderr.
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const run = fileURLToPath(new URL("./run.mjs", import.meta.url));

/// Il driver finto. La prima sessione (il riscaldamento) si apre e risponde
/// `true` a tutto (`false` agli script asincroni: l'indice non gira più); le
/// altre fanno come dice `FINTO`: `appeso` non risponde mai, `errore` risponde
/// subito che l'app non c'è, `una-volta` si appende soltanto la prima. Ogni
/// sessione lascia un nipote, e ne scrive il PID.
const FAKE = `#!${process.execPath}
const { spawn } = require("node:child_process");
const { appendFileSync, readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
const seen = process.env.FINTO_REGISTRO;
appendFileSync(seen + "-driver", process.pid + "\\n");
const lines = () => { try { return readFileSync(seen, "utf8").split("\\n").filter(Boolean).length; } catch { return 0; } };
createServer((request, response) => {
  const answer = (status, value) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify({ value })); };
  if (request.method !== "POST" || request.url !== "/session") return answer(200, !request.url.endsWith("/async"));
  const child = spawn("/bin/sh", ["-c", "trap '' TERM; exec sleep 120"], { stdio: ["ignore", "ignore", "inherit"] });
  const before = lines();
  appendFileSync(seen, child.pid + "\\n");
  if (before === 0) return answer(200, { sessionId: "prima" });
  if (process.env.FINTO === "errore") return answer(500, { error: "session not created", message: "finta" });
  if (process.env.FINTO === "una-volta" && before > 1) return answer(200, { sessionId: "seconda" });
}).listen(port, "127.0.0.1");
`;

let dir;
let registry;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fub-chiusura-"));
  registry = join(dir, "nipoti");
  mkdirSync(join(dir, "tmp"));
  writeFileSync(join(dir, "driver.cjs"), FAKE);
  chmodSync(join(dir, "driver.cjs"), 0o755);
});
const pids = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number) : []);
const grandchildren = () => pids(registry);
const drivers = () => pids(`${registry}-driver`);
/// Vivo e non zombie: chi è morto e aspetta solo di essere raccolto è finito.
const alive = (pid) => {
  try {
    return !/\) [ZX] /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
};
afterEach(() => {
  for (const pid of [...drivers(), ...grandchildren()]) if (alive(pid)) process.kill(pid, "SIGKILL");
  rmSync(dir, { recursive: true, force: true });
});

/// Lancia il banco col driver finto. `within`: entro quanti ms deve uscire;
/// oltre lo si uccide, e `code` resta `null`.
function bench(mode, { within = 30_000, onOutput = () => {}, driver = join(dir, "driver.cjs") } = {}) {
  const port = 20_000 + Math.floor(Math.random() * 10_000);
  const env = { ...process.env, FINTO: mode, FINTO_REGISTRO: registry, TMPDIR: join(dir, "tmp") };
  delete env.WAYLAND_DISPLAY;
  delete env.DISPLAY;
  const child = spawn(process.execPath, [run, "--only=L1", "--app=/nonexistent/fub", `--driver=${driver}`,
    `--out=${join(dir, "out")}`, `--port=${port}`, "--start-timeout=1", "--exit-timeout=1", "--stop-timeout=1"], { env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => {
      output += chunk;
      onOutput(output, child);
    });
  }
  return new Promise((done) => {
    const late = setTimeout(() => child.kill("SIGKILL"), within);
    child.once("exit", (code, signal) => {
      clearTimeout(late);
      done({ code, signal, output });
    });
  });
}

const report = () => JSON.parse(readFileSync(join(dir, "out/referto.json"), "utf8"));

/// Niente resta: né i nipoti né la cartella temporanea del banco.
function expectNothingLeft(sessions) {
  expect(grandchildren()).toHaveLength(sessions);
  expect([...drivers(), ...grandchildren()].filter(alive)).toEqual([]);
  expect(readdirSync(join(dir, "tmp")).filter((name) => name.startsWith("fub-webview-"))).toEqual([]);
}

// I processi si leggono da `/proc`, e la CI fa girare il banco su Linux.
describe.runIf(process.platform === "linux")("la chiusura del banco", () => {
  it("esce col suo codice anche se un nipote ignora SIGTERM e tiene la pipe", async () => {
    const { code, output } = await bench("errore");
    expect(output).toContain("Il referto:");
    expect(code).toBe(1);
    expect(output).toContain("SIGKILL");
    // La chiusura basta da sola: la rete finale non è servita.
    expect(output).not.toContain("tiene vivo node");
    // Un errore dato subito non è un avvio appeso: nessun nuovo tentativo.
    expect(report().results.L1.error).toContain("session not created");
    expect(report().retries).toEqual([]);
    expectNothingLeft(2);
  }, 40_000);

  it("un'app che non risponde si riprova una volta, poi lo scenario è rosso", async () => {
    const { code, output } = await bench("appeso");
    expect(code).toBe(1);
    expect(output).toContain("⚠ L1: ");
    expect(report().results.L1.error).toContain("l'app non è partita");
    expect(report().retries).toHaveLength(1);
    expect(report().retries[0]).toContain("L1");
    expectNothingLeft(3);
  }, 40_000);

  it("un avvio appeso una volta sola: lo scenario parte, e il referto lo dice", async () => {
    await bench("una-volta");
    expect(report().results.L1.error ?? "").not.toContain("l'app non è partita");
    expect(report().retries).toHaveLength(1);
    expectNothingLeft(3);
  }, 40_000);

  it("un driver che manca si dice subito, senza lasciare la cartella", async () => {
    const { code, output } = await bench("errore", { driver: "/nonexistent/tauri-driver" });
    expect(code).toBe(1);
    expect(output).toContain("/nonexistent/tauri-driver");
    expectNothingLeft(0);
  }, 40_000);

  it("fermato con SIGTERM, porta via i processi e la cartella", async () => {
    let sent = false;
    const { code } = await bench("appeso", {
      onOutput: (output, child) => {
        if (sent || !/riscaldamento|vault indicizzato/.test(output)) return;
        sent = true;
        child.kill("SIGTERM");
      },
    });
    expect(sent).toBe(true);
    expect(code).toBe(143);
    expectNothingLeft(grandchildren().length);
  }, 40_000);
});
