# Agent tools

Small Bash scripts that wrap the steps an agent repeats on every task (open a
branch, commit and push, read CI reds, wait for CI, merge, align, try on the
cluster), so none is forgotten and none is retyped. Each prints only what can
change the next decision; full logs go to `$FUB_LOG`. Comments and output are
in Italian, like the rest of the code.

## One command: `fub`

`fub <action> [arguments]` runs the script of that action with the same
arguments (`fub allinea x` is `allinea.sh x`); `fub` alone prints every action
on one screen, each with the hand-typed command it replaces. The scripts stay
separate files, but there is one name to remember: in one session of about
11,600 commands the agent had created worktrees by hand 95 times against 5
with `nuovo.sh`, rerun reds by hand 43 times against 0, merged `main` by hand
38 times against 2, because after each compaction the list of tools was no
longer in its context. Three guards keep it from happening again:

- `stato.sh --breve`, the SessionStart hook that also runs after every
  compaction, ends with the one-line list of actions;
- the PreToolUse guard (`hook-guardia.sh`) refuses the hand-typed commands
  that have an action, and says which one to use;
- a case an action does not cover makes the tool wider, not bypassed;
  `FUB_A_MANO=1` in front of the command, with the reason in its
  description, is the exception.

Actions that are not just the script's name: `fub apri <branch>` is
`nuovo.sh --apri`, `fub area aggiungi` is `area.sh --aggiungi`, and `fub
custode` with no arguments starts the guard detached (or says it is already
on), with the stall notice (`stallo.sh`); `fub custode ferma "<reason>"` stops
it on purpose: it waits for the end of the round, and from then on nothing
turns it back on, not even a session start, until `fub custode`.

## Install

```bash
.claude/strumenti/installa.sh              # from this checkout
.claude/strumenti/installa.sh origin/main  # from a commit, without checkout
```

It copies the scripts to `${FUB_STRUMENTI_DIR:-~/.cache/fub-strumenti}`, links
`fub` into `~/.local/bin` when that folder is in `PATH`, removes the installed
copies of scripts dropped from the repo and, only if missing, writes
`~/.config/fub-strumenti.conf`. It also replaces, only when they differ, the
copies that the timers of `aggiorna-pc.sh` and `notte.sh` run on the cluster
(here in local mode): the script alone, never its values or its timer, and
never a timer that isn't there. Machine facts live
there, never in the repo: `FUB_REPO` (required), `FUB_LOG`, `FUB_PATH` and
`FUB_ENV` (the toolchain, for every tool and for `fub env`),
`FUB_MAX_PR` (8), and for a build cluster `FUB_CLUSTER`
(ssh name), `FUB_CLUSTER_CLONE`, `FUB_CLUSTER_CLONE_LEGGERO` and
`FUB_CLUSTER_CLONE_LUNGO` (the light and long lanes, below), `FUB_CLUSTER_USA_E_GETTA`
(`~/fub-cluster/.usa-e-getta`, the throwaway folder), `FUB_CLUSTER_ENV`, `FUB_DEB_DIR`, `FUB_DEB_NOME`, and the switches
`FUB_PROVA_AUTO` (1: `invia.sh` starts an early cluster test), `FUB_SEGUI_MAIN`
(0: see the guard), `FUB_MAX_AREE` (3: branches in flight before `nuovo.sh`
refuses), `FUB_TELEMETRIA` (1) and the per-PR checks `FUB_APP_VERA`,
`FUB_SIMULATORE` (both 0, see `approva.sh`), and for the stall notice
`FUB_AVVISA_SU` (ssh names of the desktops; by default `FUB_CLUSTER` and
`FUB_LAPTOP`). Rerun the install
after changing a script here; the guard reinstalls from `main` by itself after
merging a PR that changes them. Each file is replaced with a rename, so a
running script (the guard) keeps reading its own version.

The `hook-*.sh` files are copies of the maintainer's Claude Code hooks,
installed as `~/.claude/hooks/fub-<name>.sh` and wired in
`.claude/settings.local.json`. The install never overwrites them; it only says
whether each pair differs.

- `hook-mai-aspettare-ci.sh` (Stop): blocks a turn that ends with commits not
  pushed, with warnings in the guard's inbox (`casella.sh`, also during a
  pause), or while CI is running on one's PRs; the CI part stays quiet during
  a pause (`pausa.sh`) and while the guard (`custode.sh`) runs, since the guard
  waits for CI and wakes the session. Outside the pause it also blocks while
  a line of «In coda» in `docs/TODO.md` on `main` has no branch marked by
  `area.sh`, guard or not: work does not stop between one area and the next. While the guard
  runs it also blocks until a `sveglia.sh` waits in background (also during a
  pause): a guard started detached wakes nobody, and its inbox notices would
  wait until the maintainer writes.
- `hook-guardia.sh` (PreToolUse on Bash): stops before it runs a commit, PR,
  issue or comment carrying an agent trailer or signature (also inside the
  body file passed with `-F`, `--body-file` or `body=@`), `npm install`, and
  a hand-typed command that has a `fub` action (`git worktree add`, a merge
  of `origin/main`, `gh run rerun`, `gh pr merge`, `gh pr create`, a PR body
  through `gh api`), naming the action;
  `FUB_A_MANO=1` lets one through. It looks only where a command starts: the
  same words inside a `grep` pattern or a string being written pass.
- `stato.sh --breve` as a SessionStart hook: after a start or a compaction the
  agent sees pause, guard, PRs and worktrees with something to say, and the
  list of `fub` actions, without asking, and «ISTRUZIONI VECCHIE» when the
  main checkout's instructions differ from `main`.
- `compatta.sh` as a PreCompact hook, wired straight from
  `~/.cache/fub-strumenti/` (not a `hook-*` copy): its text tells the
  compaction summary to keep the open work, the maintainer's standing
  instructions and the refused commands, and to leave out what
  `docs/TODO.md`, the PRs, git and the tools already hold. A short summary is
  less context reread on every call.

The project `.claude/settings.json` turns the harness attribution off
(`attribution` with empty strings): no trailer or signature is ever proposed.
It also denies the commands that are never allowed (installing npm packages
outside `npm ci`, `git reset --hard`, `git clean`, a bare `git stash`, a force
push, `gh pr merge --admin`), so the harness refuses them before any hook, and
turns off the built-in git instructions and git snapshot
(`includeGitInstructions`), which the repo's own rules replace.

## The scripts

| Script | What it does |
|---|---|
| `stato.sh [--breve]` | Whole picture: pause, guard on or off and its last facts, PRs and queue, worktrees (unsaved, unpushed, merged), cluster busy or free, disk. Start of a session or after a compaction. Says when the session hangs from a bare ssh connection, which would take it down with it. `--breve`: restarts the guard if it is off, unless it was stopped on purpose; no cluster, only worktrees with something to say, and other sessions' clean `agent-*` worktrees as one count (the SessionStart hook). Also says when the main checkout's instructions differ from `main` and which sends wait for the end of a CI run. |
| `nuovo.sh <branch> [dir]` | New worktree from fresh `origin/main`, no upstream, `node_modules` linked. Refuses an existing branch; during a pause, any new branch; and any new branch while `FUB_MAX_AREE` (3) are in flight and not yet approved (my open non-draft PRs plus the queue, minus those marked by `approva.sh`, which only wait for CI and the guard): few areas at a time finish sooner than many half-done ones fighting for CI and the cluster. `FORZA=1` for a fix that unblocks the others. `--apri <branch> [dir]` (`fub apri`): the worktree of a branch that already exists, here or only on origin (a PR to fix after its worktree was removed), with its upstream and `node_modules`; prints the path if it already has one. |
| `statici.sh [worktree]` | CI's light Node checks (list read from `ci.yml`), in parallel, plus `rustfmt` on changed `.rs` (with one under `vendor/` changed, CI's own `cargo fmt --all --check`, ~20 s: it covers the engine copies the workspace depends on) and the theme check when the theme changed; with a change under `crates/`, also the structure tests of `fub-abi` (`--test tutti`: dependencies, declared rules), which build that crate alone. Only reds. |
| `invia.sh [--aggiungi <file>]... <wt> "<msg>" [body.md "<title>"]` | Commit and push with the repo's rules (message form, no trailers or signatures, no stray files: a new file enters only when named with `--aggiungi`, path relative to the worktree; statics green); opens the PR below `FUB_MAX_PR`. When the push brings a new commit that touches the client, starts `prova.sh --relativi` on the cluster's light lane in background; the guard reports its outcome. With a PR body it also starts the per-PR checks the machine turns on (off by default, see `approva.sh`). A push while the PR's CI is still running with no red job would cancel it: the changes stay staged and a detached copy of `invia.sh` commits and pushes them when the run ends (one waits per branch: a later send takes its place and carries both; if the staged changes differ by then, the statics run again; if it cannot go on it says so in the inbox); `SUBITO=1` pushes at once. `stato.sh` lists the deferred ones. |
| `pr.sh` | One line per open PR: ok / pending / red counts, red names, draft, conflict, `PRONTA` when mine and all green, `LETTA` when approved, `aspetta #n` when it depends on another PR. |
| `custode.sh [--prova]` | The guard, run in background (one per machine). Every 3 minutes, one GitHub call for all PRs; handles alone what has a sure rule (below); what needs judgement goes to the inbox (`casella.sh`) without waking the agent; it ends, waking the agent, only for the urgent (`main` red, disk, npm lock, main checkout stuck), and the urgent warnings of 10 minutes (`FUB_CUSTODE_RACCOLTA`) come out together, and are in the inbox too. `--prova`: one round, prints what it would do. |
| `casella.sh [--conta]` | The guard's inbox: the warnings that need judgement but can wait for the end of the agent's step (a real red with its error lines, a cluster test red, a real conflict, a green PR to read, the bot's photos), plus the urgent ones in full. Prints them and moves them to `casella.letta`; `--conta` only counts. |
| `approva.sh <pr \| branch> [--foto] [--app-vera] [TODO line]` | Marks the head commit as read (after `leggi.sh`, and `foto.sh` with `--foto`): the guard merges it once all green, also after clean merges of `main`. On a queued branch the mark passes to the PR the guard opens. With `--app-vera` (the PR that closes a UI area) it is refused until the real-app check of the current diff is done (`app-vera.sh`; starts it if missing). The full simulator comparison (`simulatore.sh`) is asked only when the machine turns it on (`FUB_SIMULATORE=1`; `FUB_APP_VERA=1` asks the real-app check on every PR): off by default since 2026-12-15, because in three days of more than 200 runs the simulator found nothing and the real app flagged only tour photos that change by themselves, while they kept the cluster busy. `SENZA_*=1` skips one, said in the report. The narrow comparison of the area that changed (`cmp-area.mjs --diff`) stays part of every UI area. |
| `app-vera.sh [--stato] <branch>` | For a branch that touches `apps/client/src` or `crates/fub-app`: on the cluster, in background, the release app of the branch and of its base on `main` (cached per commit), each with the real-app tour and the S1, S2, S6 scenarios; then the photos that change (before \| after \| difference, copied to `$FUB_LOG/app-vera-<branch>/`), lost tour steps, new page errors, numbers more than 1.25× worse and the real-app gestures (`bench/webview/gesti.mjs`, on the branch's app only) that stay red after a second try. Outcome to the inbox. `approva.sh --app-vera` waits for it, once per UI area (`SENZA_APP_VERA=1` with the cluster off, said in the report); `FUB_APP_VERA=1` asks it on every PR. The tour and the scenarios take the «misura» lock, so the light lane does not disturb the timings. |
| `simulatore.sh [--stato] <branch>` | For a branch that touches the client: on the cluster, in background, the Vite bench of the branch and of its base on `main` go through the same simulator comparison (the maintainer's script and simulator, outside the repo: `FUB_SIM`, `FUB_SIM_CMP`, optional `FUB_SIM_AREE` in the machine config), area by area in both lights; only the lines that differ between the two are reported (`+` a difference from the simulator the branch adds, `-` one it removes). Outcome to the inbox. On only with `FUB_SIMULATORE=1`: then `approva.sh` waits for it and `invia.sh` starts it. Not configured → «non serve». |
| `dipende.sh <pr> <from-pr>...` | The PR waits for others (a red another PR fixes, or a chain: it is built on their branch): the guard keeps quiet about it, then aligns it with `main` once they are merged. In a chain the guard brings the lower PR's head into the upper one only once the lower one is all green, and links by itself the chains nobody marked; never merge a lower branch into an upper one by hand. `dipende.sh <pr> --via` removes the links, and the guard does not put them back. `dipende.sh <pr> --manutentore "<what>"` marks a PR stopped on a choice that is the maintainer's (licenses, dependencies, a ceiling to raise), `--deciso` when made: a mark for `pr.sh` («aspetta il manutentore») and two lines in `eventi.log` for the telemetry. |
| `coda.sh <branch> "<title>" <body.md> [--anche-in-pausa]` | Queues the PR of a pushed branch; the guard opens queued PRs in order when there is room (not during a pause unless flagged). `invia.sh` queues by itself at the limit. `coda.sh <branch> --primo` moves it to the front (a fix that unblocks other PRs). |
| `sveglia.sh` | Run in background before ending a turn: ends, waking the agent, when the guard's inbox has notices (after collecting for `FUB_CUSTODE_RACCOLTA`, 10 min), when the guard stops, or after 8 hours. Local files only, one check a minute. Each wake-up leaves a telemetry line with its reason. The Stop hook blocks the end of a turn while the guard runs without a waiter. |
| `stallo.sh [--avvia \| --stato \| --prova]` | Tells the maintainer that the work has stopped and nobody noticed: a small loop of its own, outside the agent's session (a dead session can warn no one: on 2026-12-18 one died with its ssh connection and the work stood still for six and a half hours). Every 5 minutes it reads the last line written in the repo's Claude Code conversations; after `FUB_STALLO_MIN` (45) minutes of silence with open PRs or free lines of «In coda», outside a pause and unless the guard was stopped on purpose, one desktop notice per silence on the maintainer's machines (a machine that is off gets it when it comes back). While a waiter waits on an empty inbox the limit is four times longer. It starts with the guard and never restarts a session. `--stato` says what it sees now, `--prova` sends a test notice. |
| `rossi.sh <pr \| main> [lines]` | For each red job (of the PR, or with `main` of the last finished CI run on `main`, skipping the waiting and the replaced ones, but not one cancelled or timed out with jobs started: its unfinished jobs are listed with how long they ran): GitHub annotations, then the log's error lines, deduplicated, and the issue when it is a known flaky test. |
| `rilancia.sh <pr \| main> [--dopo]` | Reruns the red jobs of a finished run, once: failed, cancelled or timed out (the PR's, or with `main` the last finished CI run on `main`, unless a newer one runs or waits there: it would take its place in the queue): a run already rerun must be understood instead. With `--dopo`, run in background, a run still going is watched (one check a minute) and rerun when it ends, if it has red jobs. |
| `prova.sh <branch> [--relativi \| vitest files]` | On the light lane (cluster or local mode): `tsc` and the Vitest files (all if none); `--relativi` runs the tests related to the client files the branch changes (`vitest related`), only `tsc` past 80 files. Warns when a requested file did not run. With `PROVA_STATO=1` it leaves the outcome to the guard. |
| `cl.sh [--leggero \| --lungo] [--max <min>] [--con <file>]... <name> <script> [lines] [-- <args>]` | Runs a bash, node or Python script on the cluster, leaving nothing there (see «Throwaway files»), in one of three lanes, one job at a time each, within a time limit (see «The cluster lanes»); the script finds its clone in `$FUB_CLONE`, and its cargo target in `$FUB_TARGET`. Prints the last lines, the outcome, the time spent queued and the time spent working, and leaves a telemetry line. An empty script is refused (it would pass in 0 seconds and look like a proof). |
| `deb.sh [branch]` | Debian package of a pushed branch, built on the cluster. |
| `modo.sh [cluster \| local]` | Where the heavy work runs: the test PC, or this machine within memory limits (see «Two modes»). Alone, the mode and whether local mode is ready. |
| `aggiorna-pc.sh --installa` / `--stato` / `--spegni` | Keeps the Fub app on the cluster (the maintainer's Debian PC) on `main`: a user systemd timer builds and installs it into `~/.local` when `main` changes, under the same lock as `cl.sh`; no sudo. After each install the reactivity guard runs the real-app tour (`bench/webview/giro.mjs`) and the S1, S2, S6 WebView scenarios, compares them with the median of the last five `main` versions, measures again once when worse (waiting up to 10 minutes for a quiet machine), and writes what stays worse with the machine's load (or a tour step lost, a new page error, a gesture of `bench/webview/gesti.mjs` red twice in a row) to `~/.local/opt/fub/allarmi`, which the guard of this machine reads every 20 minutes; `FUB_GUARDIA=0` turns it off. |
| `aggiorna-laptop.sh --installa` / `--stato` / `--spegni` | Keeps the Fub app of a laptop (`FUB_LAPTOP`, often off) on `main` without building there: a user systemd timer on the laptop (every 15 min, `FUB_LAPTOP_OGNI`, and at once after boot or wake) asks the cluster for the version `aggiorna-pc.sh` built and downloads it as a `zstd --patch-from` delta from its own (about 100 KB; the whole binary, about 60 MB, only the first time or when its base is gone), checks the sha256, installs it like the cluster (`~/.local/opt/fub`, `~/.local/bin/fub`, menu entry and icons) and checks the system libraries with `ldd`. The laptop's key on the cluster is `restrict` with a forced command (`--servi`) that can only serve the version, the binary, the menu entry and the `.deb`; the cluster keeps the laptop's last version out of its pruning. On the laptop, `fub-aggiorna --ora` runs a round and `fub-aggiorna --deb` downloads the current `.deb` to `~/Fub-build`. |
| `notte.sh --installa` / `--ora` / `--stato` / `--spegni` | The night on `main`, on the cluster: a user systemd timer (02:30, `FUB_NOTTE_ORA`; a PC asleep at that hour does it at the next start), when `main` changed since the last night, takes the heavy lane's lock and runs the frontend timing benches on `main`'s head (large drawings, tree, grid gestures, interaction, graph at 2,000 nodes; under the measuring lock) and the simulator comparison of every area in both lights (`FUB_SIM`, `FUB_SIM_CMP`, `FUB_SIM_AREE`, copied by `--installa` and again by the guard every hour when they change, `--sincronizza`). The numbers go flat into `~/fub-cluster/notte/<commit>/numeri.json` (the large bench: what it judges, the slowest step of each run, the long tasks outside the steps, the opening; the interaction bench: typing and cursor median and 90th percentile, palette, opening and layout times per test; the others: their time and quantile leaves, without samples, limits, environment, the bench's own duration or its self-test) and are compared with the median of the five nights before on the same PC (`macchina` in `numeri.json`: processor, cores, memory, graphics card, never its name; the telemetry trend too keeps only the nights of the last one's PC): a number slower by more than 1.3× and 5 ms on two nights in a row, a new difference from the simulator since the night before, or a bench that does not finish goes to `~/.local/opt/fub/allarmi`, which the guard brings into the inbox; one night alone stays in `notte.log`. Then the long real-app run: the memory scenario R1 of the WebView bench with `FUB_NOTTE_GIRI` rounds (120, about an hour of opening one file per mode and closing all, against the PRs' 15; `0` skips it), on an app built there with `bench-gc` (only `fub-app` changes against `aggiorna-pc.sh`'s build); memory growing more than 2 MiB a round, or the page keeping at least one element more a round with all tabs closed, goes to the alarms the night it starts. Then the CI's random reds of the last week (`telemetria.sh da-riprodurre`: the red tests of jobs that passed alone, of a kind the night can redo: photo, a11y, motion, Vitest, large bench; not yet redone after their last fall; copied by `--sincronizza`) run twenty times on `main`'s head (the large bench five, whole as CI runs it: with `--elements` it measures and does not judge), pinned to four cores like GitHub's runner with four busy loops on the same cores; a run is red when `telemetria.py prove-rosse`, the reader of the CI logs, finds the same test in its log (the loop is `.github/scripts/ripeti-rossi.sh`, shared with the workflow below). When the list changes, `--sincronizza` also dispatches `rossi-a-caso.yml`, which redoes the same tests twenty times on GitHub's `ubuntu-24.04` runner, where they were born and where the cluster often cannot make them fall again: one job per test, red when the test falls again, the table in the run summary. Reproduced, or red every time, goes to the alarms with the red runs' logs. Last thirty nights kept. `FUB_NOTTE=0` keeps it off at install. |
| `allinea.sh [--lascia] [--da <rev>] <branch>...` | Merges `origin/main` (or `<rev>`: in a chain, the guard brings the lower PR's green head) into each branch's worktree, regenerates theme derivatives (skin, sample sheets, `theme/author/README.md` and `contract.json`), pushes (with `-u`, so a branch never pushed gets its upstream); a conflict only on bench baseline photos takes `main`'s (the robot reshoots them, the agent looks); stops on a real conflict, or with `--lascia` leaves it in the worktree to resolve by hand (`git add` the files; the same call again commits the merge and pushes). Exits non-zero when a branch stops on a conflict or its push fails. |
| `foto.sh <pr> [ultima \| <run>]` | Downloads the visual-bench artifact behind the bot's baseline commit (or, with `ultima` or no bot commit, of the PR's last run) and photographs only the scenes that differ from the baseline, to look at before merging. |
| `corpo.sh <pr> <file> ["<title>"]` | The PR body becomes the file, and the title the one given (`gh pr edit` fails here), without agent signature lines. |
| `env.sh [-C <dir>] <command>` | Runs a command with the machine's toolchain (`FUB_PATH`, then `FUB_ENV`), in `<dir>` with `-C`, instead of an `export PATH=…` line in every command. |
| `chi-tocca.sh <path>...` | Which open PRs and queued branches already change those files or folders, with the lines changed (counted on the file as in their base with `main`): run it before editing a page or file another branch may hold, so two branches don't rewrite the same paragraph. |
| `leggi.sh <pr \| branch> [lines]` | The diff to read before merging, photos and generated files counted, not shown. Past the line limit (400) it says how many lines were cut and the command for all of them. A branch with an open PR is read as that PR; a queued branch (no PR yet) the same way from git, its header giving the queue title, the file and line counts and whether it merges into `main` without conflicts (`git merge-tree`). |
| `unisci.sh <pr> [TODO line]` | Merges only a ready PR on the checked commit, as **one commit** on `main` (see «One commit per PR»); with bot photos, or photos the visual bench flags under the threshold (an annotation), only after `FOTO_VISTE=1`; checks that the `docs/TODO.md` lines the PR closes (marked by `area.sh` with its branch, or given) left `main` with it, and says so if not; removes worktree and local branch, only when `main` has all their commits and nothing is unsaved (else it keeps them and says so: the guard puts that in the inbox). Refuses a branch built on a PR merged in the meantime until `allinea.sh` has run. Run by hand, it ends with the open PRs and the free disk, for the report (the guard sets `FUB_CUSTODE=1` and skips them; this replaced `termina.sh`). |
| `area.sh ["<line text>" <branch>]` | The areas are the lines of [`docs/TODO.md`](../../docs/TODO.md), everything left to do; its «In coda» section is the order of work. Without arguments lists the lines of «In coda» on `main` with no branch (the Stop hook blocks while one is left, outside the pause). With a text and a branch marks the line as that branch's (machine state, `$FUB_STATO/aree/`) and removes it from the branch's `docs/TODO.md`, so the PR that finishes the work takes it off the list; `unisci.sh` then checks it left `main`. `--aggiungi "<text>" [section]` (`fub area aggiungi`): work that arrives gets a line at the end of the section («In coda» by default) on the `docs/todo` branch, committed, pushed, queued as a PR and approved; refuses text already in a line. `--conta`: the count the Stop hook uses. `--aggiungi` refuses a text starting with «-» and a `docs/todo` left on GitHub without a PR or a place in the queue: its lines may be done already, so it shows them. |
| `todo-unione.py <base> <ours> <theirs>` | Git merge driver for `docs/TODO.md` (`merge=fub-todo` in `.gitattributes`, configured in the machine's repo by `installa.sh`): replays on our side what the other side changed, line by line (removed, added, moved, reworded), so two PRs that take off neighbouring lines do not conflict; when the lines alone cannot tell (the same item reworded on both sides, or reworded on one and removed on the other, a line that would land under another heading) git's normal merge decides, exit 1 on a conflict; `--prova` runs its self-test, which `installa.sh` runs before configuring it. Without it (CI, GitHub) git merges as usual. |
| `prove-invio.sh` | Tests of the deferred sends of `invia.sh` on a fake repo and a fake `gh`, a few seconds: run it before sending a change to that tool. |
| `prove-installa.sh` | Tests of the timers' copies in `installa.sh` and of what `area.sh --aggiungi` refuses, on a fake repo and HOME with a fake `gh`, a few seconds: run it before sending a change to them. |
| `prove-unione.sh` | Tests of everything that decides «already in `main`» or merges (`innesta` in `comune.sh`, `unisci`, `pulisci`, `allinea`, `custode`, `stato`, `leggi`), about 15 seconds: the tools of its own folder on a throwaway repo, HOME and state, with a fake `gh` that merges like GitHub. Run it by hand before sending a change to them; `TIENI=1` keeps the folder of a red run. |
| `piano-stato.py <repo> <TODO before> <TODO after> <pr>` | Called by `unisci.sh` after a merge: the plan steps whose `- T<n> · …` line left `docs/TODO.md` get `Stato: [x] fatto — #<pr>` in their plan's `PLAN.md`, one commit pushed to `piano/<slug>` (refetched and retried once if the branch moved). `--passi <before> <after>` only lists them. |
| `pulisci.sh [--via]` | Worktrees and branches no longer needed, here and on GitHub; lists them, removes them only with `--via`. Removes only what is already all in `main` (ancestor of `main`, a branch merged as one commit included; or merging it now would not change `main`; or no merge commits and every extra commit with the same patch as one of `main`; an equal title is not enough): a clean worktree not locked by a live process, whose branch is not on GitHub (at once after its merge, else after `FUB_PULIZIA_GIORNI` days without activity, default 7); a local branch without worktree or remote; a GitHub branch without an open PR that is an ancestor of `main` (`FUB_PULIZIA_GITHUB=0` turns that off). Local branches go into a bundle in `FUB_ARCHIVIO` (default `~/.cache/fub-archivio-rami`, kept 90 days) first. What still carries commits `main` lacks, finished plans included, is only listed in `$FUB_STATO/pulizia-da-decidere`, which `stato.sh` counts. Never touched: `main`, `FUB_PULIZIA_TIENI` (default `anteprima/*`), branches with an open PR, plan branches on GitHub, worktrees with changes. |
| `pausa.sh [on "reason" \| off]` | The maintainer paused new work: `nuovo.sh` refuses, `stato.sh` shows it. The guard goes on with the open PRs: `fub custode ferma` stops it too. |
| `telemetria.sh rapporto [days] \| breve \| confronto [id] \| cambio \| spiega [measure] \| difetto \| foglio \| analisi \| prova \| taratura \| registra \| raccogli \| giornaliero \| appese` | Passive watchers of the workflow (see «Telemetry»): records cluster jobs and wake-ups, collects CI runs, red jobs, PRs, agent calls and `main`'s real-app timings, writes the report with «where to act». Never blocks or wakes anyone. |

A typical task: `fub nuovo` → work → `fub invia` (with the PR body; queued at
the limit) → `fub leggi` on the final diff → `fub approva` → next task. The guard,
started once in background, does the waiting; when it wakes the agent, the
output already holds the red job's error lines or the photos to look at:
`rossi.sh` is rarely needed, a fix goes back through `invia.sh` and
`approva.sh`.

## The guard

`custode.sh` replaces polling and the chores around CI. Each round it:

- counts a PR as green only when the latest full `ci.yml` run on its head
  finished green (`ci_intera` in `comune.sh`; `unisci.sh` checks it too): in
  the first minutes after a push only the npm check exists. When GitHub leaves
  a PR's check list empty (the baseline robot's pushes), it reads the checks
  from the commit;
- merges, through `unisci.sh`, an all-green PR whose head was read with
  `approva.sh`, also when the only commits after the read are clean merges of
  `main` (two parents, the second in `main`, the tree that `git merge-tree`
  derives by itself); before merging, a PR that changes visual baselines and
  was tested before other baselines entered `main` (first-parent commits on
  `apps/client/bench/baseline` after its CI run started) is aligned first,
  so the two sets of photos are tested together;
- reruns the failed jobs once when every red line belongs to a known flaky
  test listed in `instabili.txt` (`<issue><TAB><regex>`, see CLAUDE.md on
  flaky tests) or to a GitHub infrastructure failure (the `infra` line: a
  runner shut down, a 5xx, a network reset); a second fall wakes the agent;
  a known flaky test that falls three times in 24 hours (PRs and `main`
  together) wakes it too, to find the cause instead of rerunning; `main` red
  only for known flaky tests is rerun once, unless a newer run already goes or
  waits there;
- `main` runs one CI at a time on its newest commit (a waiting run replaced by
  a newer one ends `cancelled`, with no jobs): the guard judges the last
  finished run (one cancelled or timed out with jobs started counts as red:
  a job over its `timeout-minutes` ends `cancelled`), and its `main` red notice names the PRs merged since the last
  green one, any of which can be the cause;
- leaves the baseline robot alone when the visual bench is the only red, and
  prepares with `foto.sh` the photos it commits;
- aligns with `main` (`allinea.sh`) a branch in conflict, and the branches
  whose awaited PRs (`dipende.sh`) were merged, so their CI restarts; an
  upper PR that already holds the last head of the lower ones is not
  aligned again when they merge with a two-parent merge (its CI already tried
  those commits); after a one-commit merge it always is, before being merged;
- in a chain of PRs (one built on the branch of another still open, marked
  with `dipende.sh` or found by itself: two of the agent's open PRs that
  share commits `main` lacks, the newer one waiting for the older one)
  brings the lower PR's head into the upper one only when the lower one is
  all green (`allinea.sh --da <sha>`), once per head: a fix pushed below
  no longer restarts, and then cancels, the CI of every PR above;
- opens queued PRs (`coda.sh`) when there is room and no pause;
- reports the early cluster tests that `invia.sh` started: a red wakes the
  agent before CI does, an outcome for a superseded commit is dropped;
- closes, with its branch and clean worktree, one of its own PRs that would no
  longer change `main` (all its content came in with another PR);
- after merging a PR that changes `.claude/strumenti`, reinstalls the tools
  from `main` (the next start of the guard runs the new one);
- with `FUB_SEGUI_MAIN=1`, fast-forwards the main checkout to `main` when it
  is on `main` and has no tracked change (Claude Code reads CLAUDE.md,
  AGENTS.md, skills and project settings from there; the live preview has a
  folder of its own), and warns when the npm lockfile
  changed;
- deletes old photos and logs from `$FUB_LOG` when its disk runs low, and
  removes merged worktrees (`pulisci.sh --via`, at most hourly) when the
  repo's disk does;
- once a day starts `pulisci.sh --via`, detached and niced, so worktrees and
  branches already in `main` don't pile up (`FUB_PULIZIA=0` turns it off);
- once an hour starts `telemetria.sh giornaliero`, detached and niced: it
  collects the telemetry and, after 7:00, writes the day's report once; at
  most twice a day it also prepares the method sheet (see «Telemetry»);
- a red run of `main` whose jobs GitHub does not let it read is neither green
  nor flaky: it tries again after 5 minutes, then ever later, and says so at the
  third failure;
- every 15 minutes (`telemetria.sh appese`) puts in the inbox a CI run going on
  for over three times the median of its kind (over 3 hours with fewer than 5
  past runs; never under 30 minutes), with the jobs still running, and `main`
  without a finished run for over 2 hours while it has new commits.

It ends, waking the agent, on: a real red (with its error lines), a red early
cluster test, a real conflict, a green PR still to read, bot photos to look at, `main` red for a
test that is not a known flaky one, a full disk, or after 8 hours. Every fact
goes to `$FUB_STATO/eventi.log` (`~/.local/state/fub-strumenti`); the same
warning never comes twice for the same commit. Variables:
`FUB_CUSTODE_PASSO` (180 s), `FUB_CUSTODE_MAX` (8 h), `FUB_LOG_MIN_MB` (3000).

## One commit per PR

Since 2026-12-23 `unisci.sh` squashes: `main` gets one commit per PR, titled
«<PR title> (#n)», whose body lists the titles of the branch's commits and ends
with `Ramo: <branch>` and `Testa del ramo: <head sha>`. Title and body are always
passed, so GitHub does not write its own message; the merged commit is read
back, and a co-author line in it goes to the inbox.

A squashed branch is no ancestor of `main`, so plain git calls its work
missing. `innesta` (`comune.sh`), called after every fetch of `main`, turns each
new `Testa del ramo:` line into a local graft: the same commit with the
branch's head as second parent, in `refs/fub/innesti/<commit>`, read by git in
place of the real one only where `GIT_REPLACE_REF_BASE` says so, that is inside
these tools. Every ancestry question, diff base and merge then works as with the
older two-parent merges, also on a branch that has both behind it.

- By hand, in `fub env` and on GitHub history is the plain one.
- A graft is made only if merging that head into the commit's parent gives
  exactly the commit's tree. Otherwise (`$FUB_STATO/innesti-no`), or for a PR
  squashed by hand without the line, the branch counts as **not** merged. A
  head this repo lacks is fetched from `refs/pull/<n>/head`.
- The refs keep the branches' own commits in the local repo; GitHub keeps them
  in `refs/pull/`. Deleting `refs/fub/innesti/*` and `$FUB_STATO/innesti-visto`
  is safe: the next call makes them again. After a rewrite of `main`, delete
  them and `innesti-no` too.
- A branch built on another PR's branch, or continued after its own merge, must
  take `main` through `allinea.sh` before merging: GitHub would merge it from a
  base too old, and a line the lower PR added and this one removes would come
  back with no conflict. `unisci.sh` refuses it, the guard aligns it by itself.

## The cluster lanes

`cl.sh` runs each job in one of three lanes, each one job at a time:

- **heavy** (default): app builds, cargo, wide Playwright, the real-app check,
  the simulator comparison, the `.deb`. It works in `FUB_CLUSTER_CLONE` and
  shares its lock with `aggiorna-pc.sh`. Before the job, with less than
  `FUB_CLUSTER_DISCO_MIN_GB` (80) GB free, it empties the debug part of the
  shared cargo target (`FUB_CLUSTER_TARGET`, `~/fub-cluster/target`): every
  branch tried there adds to it, and a full disk once failed three jobs.
- **light** (`--leggero`): `tsc`, a few Vitest files, one conformity map
  (`prova.sh` uses it). It works in `FUB_CLUSTER_CLONE_LEGGERO`, a second
  clone with its own `node_modules` (a hard-link copy of the shared ones,
  remade when their lockfile changes, so Vite's cache is not shared), its
  own `TMPDIR` and bench port 1451 (before each job it closes whatever a previous job left listening there). It never runs cargo (the target belongs to
  the heavy lane): a script that calls it, or names the heavy clone, is
  refused. It waits while the real-app timings run (`flock` «misura» taken by
  `app-vera.sh` and `aggiorna-pc.sh`), so a Vitest next to them does not
  disturb them. Since the lane holds that lock shared for the whole job, a
  script that takes it itself (a real-app probe, a timing) would wait on
  itself forever and stop both lanes: it is refused, and goes to the heavy
  lane.
- **long** (`--lungo`): jobs long by nature, such as a bisection or a probe
  of hours, beside the other two instead of in front of them. It works in
  `FUB_CLUSTER_CLONE_LUNGO`, with its own `node_modules` as the light lane,
  its own cargo target (`FUB_CLUSTER_TARGET_LUNGO`,
  `~/fub-cluster/target-lungo`: in the heavy one it would rewrite the
  binaries a `.deb` or the real-app check is using), its own `TMPDIR` and
  bench port 1461 (cleared the same way before each job), at low priority (`nice`, `ionice`) so it weighs little on
  the timings. A script that names the other clones or the heavy target is
  refused.

Every job has a time limit, counted from when it takes its lane: 20 minutes
in the light lane, 60 in the heavy one, 240 in the long one, or `--max`.
Past it the job stops with all its processes (`timeout`, exit 124): a stuck
job no longer holds a lane for hours. On 2026-12-16 a 142-minute probe in
the light lane held the timings lock, and the heavy lane, waiting on it,
stood still too. The conformity check has its own limit per view (180 s,
`LIMITE_VISTA_MS` in `bench/conformita/verifica.mjs`): a scene that never
settles turns that view red, and the others are still read.

**Throwaway files.** `cl.sh` is the only way to put a probe on the cluster: the
guard hook refuses a hand-typed `scp` or `rsync` to it. Each job gets its own
hidden folder, `$FUB_LAVORO`, in `FUB_CLUSTER_USA_E_GETTA`; a `.mjs`, `.cjs`,
`.js` or `.py` script and the `--con` files and folders land there, next to
links to the clone's `bench`, `src` and `node_modules` (so a probe imports
`./bench/scene.mjs` or `playwright`). What the script writes in
`$FUB_LAVORO/esiti` comes back to `$FUB_LOG/cl-<name>.esiti`; then the folder
is removed, after a failure or a timeout too. If the connection drops, a
cleanup on the cluster, where set up (`systemd-tmpfiles`, files untouched for
2 days), takes what is left.

Before, one lock served all: a 30-second `tsc` waited behind a 40-minute app
build. Setting up the light and long clones once, on the cluster:

```bash
for c in Fub-leggero Fub-lungo; do
  git clone -q ~/fub-cluster/Fub-release ~/fub-cluster/$c
  git -C ~/fub-cluster/$c remote set-url origin https://github.com/Fubeo/Fub.git
done
```

then `FUB_CLUSTER_CLONE_LEGGERO='~/fub-cluster/Fub-leggero'` and
`FUB_CLUSTER_CLONE_LUNGO='~/fub-cluster/Fub-lungo'` in the machine config.
Without them the light jobs go to the heavy lane, and the long ones too,
with the long lane's time limit.

## Two modes: cluster and local

`modo.sh` (`fub modo [cluster | local]`) says where the heavy work runs; the
maintainer picks it by what is on hand at the moment. The mode lives in
`$FUB_STATO/modo` (no file: `cluster`), and every tool reads it when it
starts; the guard and the stall warning read it on every round
(`cluster_qui` in `comune.sh`), so a switch needs no restart.

- **cluster**: the lanes, the `main` build and the night on the faster test
  PC (`FUB_CLUSTER`), reached over ssh. What this README says elsewhere.
- **local** (local mode): the same lanes, with the same locks and limits,
  on this machine. `comune.sh` reads `fub-strumenti-local.conf` (next to the
  machine config) over the base values and sets `FUB_CLUSTER=local`; the
  helpers `sul_cluster`, `al_cluster` and `dal_cluster` then run `bash` and
  `cp` here instead of `ssh` and `scp`, so the scripts carry no two
  transports. The clones are local (`~/fub-cluster/...`), the cargo target
  of the heavy lane apart from the worktrees' one (two trees sharing it
  overwrite each other's artifacts), `FUB_CLUSTER_TMP` keeps the lanes'
  temporary files off a `/tmp` tmpfs that would take RAM.

  A machine that also hosts the agent session and the preview has less room
  than a dedicated PC: each lane runs inside a systemd user scope with the
  limits of `FUB_LIMITI_PESANTE` / `FUB_LIMITI_LEGGERA` / `FUB_LIMITI_LUNGA`
  (`MemoryHigh`, `MemoryMax`, `CPUWeight`, ...), so a heavy build is slowed
  and, at worst, killed alone, never the session; the scope is stopped at
  the end of the job, taking any leftover process with it. The job's line
  gives its memory peak, a kill by the memory limit is named, and the
  telemetry records both (`memoria`, `oom`). `FUB_VITEST_WORKERS` bounds
  Vitest in `prova.sh`. The timers of `aggiorna-pc.sh` and `notte.sh` carry
  the heavy limits too; `aggiorna-pc.sh` here never links `~/.local/bin/fub`
  (it is the tools' command), and the laptop downloads from this machine
  (`FUB_CLUSTER_INDIRIZZO`).

`fub modo local` checks that systemd user scopes work, clones what is
missing, installs the two timers here and repoints the laptop (when it is
off, `fub modo` reminds to rerun `fub aggiorna-laptop --installa`); on any
failure the mode stays as it was. `fub modo cluster` turns the local timers
off and repoints the laptop. Without lingering (`loginctl enable-linger`),
user timers stop when the last session closes: `fub modo` says so.

## Telemetry

Passive watchers that measure how long each operation takes and what the
automatic checks yield, to see where the workflow can go faster without losing
quality. They never block or wake anyone; data in `$FUB_STATO/telemetria/`
(JSON lines), reports in `$FUB_LOG/telemetria-<date>.md`.

- **Recorded as it happens:** each cluster job (`cl.sh`: name, lane, time
  queued, time working, outcome, the session that asked for it), each wake-up of the agent (`sveglia.sh`:
  reason), and in `eventi.log` a branch put in the queue (`coda.sh`: «in coda
  <branch>»), a PR read and approved (`approva.sh`: «letta #N»), a PR waiting
  for others (`dipende.sh`: «dipende #N aspetta #M») and a PR stopped on a
  maintainer's choice (`dipende.sh --manutentore` / `--deciso`).
- **Collected hourly by the guard** (`telemetria.sh giornaliero`): the
  GitHub Actions runs (queue, duration, outcome, attempt, each job's time, and
  the steps of jobs of 10 minutes or more), the red ledger (`rossi.jsonl`:
  for each failed CI job, the red tests read from its log: nextest and cargo
  test, Vitest, Playwright, the motion, visual and a11y benches, the large
  benches, conformity pieces, `tsc`, rustfmt, doc size; else the first error
  line with numbers masked, else the failed step; at most 40 logs per
  collection), the closed PRs (hours open, CI runs, the bot's photo commits,
  merge commit, changed files, other branches merged into it), the Claude
  Code transcripts of the repo (calls and tokens a day, i.e. how much context
  each call rereads; and, in `telemetria_contesto.py`, for each Bash or Read
  call the characters of the command and of its output, which stays in the
  context: by kind of command, the text that repeats and can go (a `cd` to
  the repo or into a worktree, the repo's absolute path, `export PATH=…`, a
  PR body by hand), the largest outputs and the same pieces read again), `main`'s real-app timings (S1 typing, S2 note
  switch, S6 start) that `aggiorna-pc.sh` measures on the cluster, the
  nights on `main` (`notte.sh`: the timing benches' numbers, which ones got
  slower or faster, the simulator differences, the random reds redone under
  load, the long real-app run; the report shows the last night, the trend of the large drawing's
  opening, selection, stroke and undo over the last two weeks, and the
  redone reds with how often they fell again, and the long run's memory and
  page elements per round), and the
  quality of `main`'s checks read from the job logs of each run (a few KB
  each): the visual bench's red photos, those under the threshold (different
  from the baseline but not enough to fail) and those that needed a second
  shot, and the a11y jobs' clean scenes and reds.
- **Read from the guard's files:** how many runs of each automatic check found
  something (simulator, real app, early cluster test), reruns of known flaky
  tests, the notices to look at by kind, `main` reds.
- **Setups** (`telemetria_assetti.py`, `cambi.jsonl`): a setup is the set of
  working settings at a moment: skill in use, subagents and open work allowed,
  model and effort, cluster or local mode and its lanes, the `FUB_*` values
  that matter (a fixed list, never secrets or machine names), versions of
  tools, skills, `AGENTS.md`, `ci.yml` and the maintainer's workflow choices.
  The hourly collection opens a new one by itself when something changes; what
  no file says goes in with `telemetria.sh cambio "<what>" [voce=value]…`. A
  touch-up does not open one: in scripts and `ci.yml` a change of comments,
  blanks or step names only; in the skills and `AGENTS.md` at most 6 words
  changed, none of them a number or a word that turns a rule (not, never,
  only, most…); the tools outside the work loop (telemetry, night, install)
  and the skill not in use never do. What came before 2026-12-23 is rebuilt
  from git, the config's dated comments and the transcripts, and marked
  «ricostruito». A fact belongs to the setup it starts in; one across a change
  stays out of the comparisons.
- **Conditions and the seven questions** (`telemetria_condizioni.py`,
  `condizioni.json`): from the transcripts alone, reading only what is new, the
  stretches of every agent, the one that directs included: when it worked, when
  it waited for a job, which worktree, model, effort, tokens, jobs asked for. A
  message after a delivery, or a pause over ten minutes, opens a new stretch.
  The role comes from behaviour: who wrote in the worktree writes, who only read
  a work another agent wrote reviews. A fact's conditions (agents active and
  waiting on average over its interval, jobs and CI runs beside it, machine,
  method) are «misurata», «ricostruita» or «sconosciuta»; unknown is never zero
  and stays out of the comparisons, which are made only between works alike in
  type, size and agents active, with at least 8 cases a side, else «non
  confrontabile» and why. It starts at the first collection's midnight: older
  data has no conditions. The report and the sheet open with one line per
  question: how many agents, alone or with subagents, model by role, the brief,
  the separate review, the checks before sending, where time and context go.
  Nobody notes anything by hand; what no source tells is listed as not
  collected. Each collection measures the share of facts with full conditions,
  and a notice goes to the inbox if it drops or the collection fails or stalls.
- **Before and after** (`telemetria.sh confronto [id | #pr]`): for each change,
  the measures it can move, before and after, within the same kind of PR, lane
  or role: median, quartiles, cases, and a verdict: better, worse, equal or
  «non si può dire», the answer with under 8 cases a side, with a difference
  inside the spread, or with other changes in the same window, which it names.
  Facts are chosen by their start and all watched for the same time; one still
  open then counts as long, so a short «after» does not look faster. Facts close
  in time resemble each other, so the thresholds are calibrated on the real data
  with fake changes at random moments (`telemetria.sh taratura [--cerca]`): at
  most about 5% of false verdicts, and a measure that cannot get there gives none.
  These comparisons do not know the conditions above, and say so.
  It never speaks of causes. Speed always stands beside quality: faster with
  more defects is not an improvement. `telemetria.sh spiega <measure>`: source,
  calculation, cases and limits of a number.
- **Work and subagents** (`telemetria_lavori.py`): each work's stages (branch
  created, first send, approval, merge), its queue time on the cluster, its
  subagents by role with time and tokens, apart from the session that directs
  them. Defects found before sending are written by hand: `telemetria.sh
  difetto <branch> "<what>" --chi prove|orchestratore|rilettura|manutentore|main
  [--dati] [--da <pr>]` (`--dati`: data was at risk; `--da`: the PR it came from).
- **The method sheet** (`telemetria_metodo.py`): at most twice a day, 10 hours
  apart, with at least 5 PRs merged since the last one, the last one answered
  (or a day old) and no pause, the guard writes `$FUB_LOG/metodo-<date>.md` (60
  lines at most: setup, changes, comparisons, the three largest time losses,
  open experiments) and a notice in the inbox. `telemetria.sh foglio` shows it,
  `telemetria.sh analisi --bene … --costo … --togli … [--prova "<change>"
  --atteso "<measure> giù" --controllo <days>] [--esito <id> tieni|togli|rinvia]`
  answers. A change to try is an experiment, one at a time per measure, which
  records the real average of active agents and the minimum cases; with a
  different number of agents after, it is «non confrontabile». At its
  date it comes back in the sheet with a proposal, and one that gave nothing is
  proposed for removal.
- `telemetria.sh prova` runs the self-tests on made-up data, and `installa.sh`
  runs it too.
- **The report** (`telemetria.sh rapporto [days]`): the seven questions, the setup, its changes and
  verdicts, work and subagents, cluster load per lane and
  per job kind, CI time and cancellations, the slowest jobs and the slowest
  steps inside them, the reds (how many were at random: the same job passed
  on the same commit, or on `main` passed at the next run with no fix or
  revert merged in between; the minutes of jobs to redo, which are in
  `instabili.txt`, which tests are red on several branches), PR cycle and
  where a merged PR's time goes (queued before opening, then minute by minute:
  stopped on a maintainer's choice, CI running, waiting for the agent from a
  DA VEDERE notice to its answer, the rest), chains, crossings and waits (PRs
  that waited for another or carried its branch against PRs alone: CI runs,
  cancelled runs, hours open; PRs merged into `main` between the start of a
  PR's last CI run and its merge, how many touch the same part of the repo,
  and `main` red not at random after such a crossing; the time stopped on a
  maintainer's choice; per kind of PR, by the parts it touches (interface,
  Rust, tools, CI, docs only, mixed): the green run's duration and the jobs
  run and skipped), check yield, quality (`main` reds, real reds, `main`'s timings,
  escaped defects: `main` red not at random in the run that proved a PR's
  merge, its own or the next finished one when it had none (one that
  turns green at the next run is listed apart, as probably random), and a
  fix or revert merged within 7 days that repairs lines the PR wrote (`git
  blame` on the lines the fix removes, at least a tenth of them; one that only
  touches the same files is counted apart), against the window before), the agent's cost and the context its commands
  fill, then «Dove intervenire»:
  the lines over a threshold (a test red at random twice and not in
  `instabili.txt`, a test red on three branches, random reds costing more than
  90 minutes of jobs a day, steps over 10 minutes, PRs waiting on the agent
  over 25% of their open time or on nothing over 40%, `main` red right after a
  merge, two `main` reds after a crossing, chained PRs with two CI runs more
  than PRs alone, more than 2 hours stopped on maintainer's choices, docs- or
  tools-only PRs whose green CI takes over 15 minutes,
  more than 30% of merged PRs fixed within 7 days, CI cancelled by
  new pushes, many runs per PR, long queues on a lane, a check that never
  finds anything, a flaky test rerun three times, jobs over 25 minutes,
  `main` red often, a large context per call, avoidable text in the commands
  (`cd`, absolute paths, `export PATH=…`, a PR body by hand), three outputs
  of 20,000 characters or more, a piece read four times, many wake-ups, `main` slower at
  its last measure, the same photos under the threshold in consecutive `main`
  runs (stale baselines that show up in every PR), photos needing a second
  shot in several runs, reds that come back on `main`). `stato.sh --breve` shows three lines of the last 24
  hours.
