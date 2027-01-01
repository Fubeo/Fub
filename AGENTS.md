# AGENTS.md

Rules for every agent and person changing Fub (Claude Code reads them through `CLAUDE.md`, other coding agents here); details in the linked pages, doc index [`docs/README.md`](docs/README.md). English here and in `.claude/`; code comments, `docs/`, UI and commits in **Italian**.

Machine-local facts (toolchain paths, services, where heavy checks run) live in `CLAUDE_DEVICE.md` at the repo root: git-ignored, one per machine, never committed. Read it before building, testing or starting anything; if missing, the machine has none (don't create it without asking).

## Project

- Local-first knowledge manager (notes, documents, spreadsheets, PDFs, drawings); opens Markdown vaults without converting them.
- Core: Rust workspace `crates/`. Client: Tauri v2 + Vite/TypeScript `apps/client/`. Markdown is the first `FormatProvider`, not a kernel format.
- Toolchain: Rust 1.95; Node.js >= 22.12.0 with **npm only** (`npm ci`, never `npm install`: it rewrites the lockfile); Tauri CLI v2; targets `wasm32-wasip2` and `wasm32-unknown-unknown`.

## Priorities, in order

1. observable correctness and no data loss;
2. architecture, security, compatibility and ownership;
3. verification in proportion to risk and blast radius;
4. the smallest coherent, maintainable change;
5. current, aligned documentation;
6. efficient use of time, tool calls and context.

Saving tokens **never** justifies an incomplete diagnosis, a skipped needed test or an unverified architectural change.

## Working with the maintainer

- **The work** lives in [`docs/TODO.md`](docs/TODO.md), one line per task: a new task gets its line when it arrives, the PR that finishes it removes the line; its «In coda» section is the order of work. One area at a time; at its end the next one, without stopping. One session carries it, following [`fub-coder`](.claude/skills/fub-coder/SKILL.md), which works alone, or [`fub-orchestrator`](.claude/skills/fub-orchestrator/SKILL.md), which directs subagents that write the code: the maintainer picks by starting one.
- **Tools.** Every workflow step (branch, send, CI reds, align, approve, merge, heavy checks, the to-do list) is a `fub <azione>`, scripts in [`.claude/strumenti/`](.claude/strumenti/README.md); `fub` alone lists them. A guard refuses the hand-typed git and gh they replace; a case no action covers makes the tool wider, never bypassed.
- **Branch and PR.** Never work on `main`: one branch and one PR against `main` per change; push, PR and merge are part of the work. At most 8 open PRs: merge or close before opening more; a stale PR is realigned and merged, or closed with the reason.
- **Merge** when ready (not draft), full CI green on its last commit, final diff read: `fub approva`, then the guard merges, one commit per PR on `main` titled as the PR. Never `--admin`; never with a required job red or skipped, except a known flaky test with its issue, rerun once and passed (and the `riuso` run or a `cosa cambia` skip, see CI). A wrong merge → revert or fix PR, never a push to `main`. `gh` not authenticated → ask.
- **Ask and wait** on: licenses, trademarks, supply-chain policy; secrets, CI permissions; releases and tags; deleting user data; tests with people; a taste choice the maintainer asked to see; what a plan's `DECISIONS.md` lists under "Chiede sempre". Every temporary choice of the maintainer («for now…», «until I say otherwise»: a pause, a way of working, a priority, a limit) has its line in [`docs/project/scelte-temporanee.md`](docs/project/scelte-temporanee.md), every question asked and still unanswered in [`docs/project/domande-aperte.md`](docs/project/domande-aperte.md); both are kept like `docs/TODO.md`: a line added in the first PR after it arises, removed when it closes. While listed, a temporary choice wins over the defaults of this file, the skills and `decisioni.md`. Once decided for good, the choice gets its line in [`docs/project/decisioni.md`](docs/project/decisioni.md) in the PR that applies it; read both pages before proposing something they already settle.
- **Every other choice is yours**, for the best result, never the easiest path: quality, customization (easy for a beginner, configurable for an expert), security, efficiency. A usage choice becomes a setting with a safe default. Write each choice and its reason in the PR body and the report; don't end a report with questions.
- **Subagents** only in a session started with `fub-orchestrator`, within its limits; other models, workflows, parallel sessions: only as `decisioni.md` and the temporary choices allow.
- **Heavy checks** (`tsc`, `vite build`, wide Vitest, Rust, Playwright, the `.deb`) run where `CLAUDE_DEVICE.md` says (`fub prova`, `fub cl`), one heavy job at a time (light ones, such as `tsc` or a few test files, in their own lane beside it); locally only single quick test files, never the same check twice. Narrow checks before the PR, the wide suites in CI. One `.deb` per coherent block, not per commit.
- **Few, full turns.** Independent reads, searches and edits go together in one turn: every turn rereads the whole context. No polling loops on builds, tests, CI or remote jobs: one command with a fitting timeout, or the completion notice.
- **Scope.** Only inside the repo; no system packages or settings (give the exact command and why). Tests and probes never touch the maintainer's real vault or files: bench fixtures and temp dirs.
- **Nothing destructive.** No `rm -rf` outside dirs you created; no `git reset --hard`, `git clean`, destructive checkouts or anything dropping changes without an explicit instruction; no `git push --force` on others' branches; never overwrite, discard or absorb others' changes. Watch disk space.
- **Privacy.** No personal data (email, token, machine names) to external services, not even in a header, nor in tracked files: the repo is public.
- **Talking to the maintainer.** Every message in plain Italian, even a one-liner right after an English notification or a compaction. Results first, then short lists, tables or a mermaid diagram; what changes for the person using Fub, not code. No bare internal codes (task ids, issue numbers) and no git jargon: each message reads on its own.
- **Final report**, self-contained: behaviour; where (paths, branch, PR); what you merged; checks run and not run (why); residual risks; next command. Assumptions are not verified facts. Before ending, list your open PRs and what each waits for.

## Before changing anything

- Check branch, working tree and existing changes; tell your diff from others' work.
- Read [`CONTRIBUTING.md`](CONTRIBUTING.md), [`docs/README.md`](docs/README.md); paths, owners, "where is X defined": [`docs/map/`](docs/map/). Then only the area's canonical page (cross-cutting: [`components-and-boundaries.md`](docs/architecture/components-and-boundaries.md); persistent contracts: [`docs/reference/`](docs/reference/)). ADRs only for a choice's reason; status pages/TODOs only when the task is that work. Verify in code that docs describe the present.
- Answer before implementing: what observable behaviour must be obtained or preserved? which component owns the rule? is there already a port, trait, registry or helper for the case? does it change ABI, WIT, IPC, an on-disk schema, security or lifecycle? which consumers and boundaries can regress? what is the cheapest proof that fails without the change and passes with it?
- Keep only context that can change the conclusion; stop exploring when evidence suffices for the next step, resume at a material doubt.

**When sources disagree, the higher one wins:** code and executable tests; WIT, persistent schemas and serialized formats; architecture pages and canonical references; ADRs, for their reasons only; active status pages and TODOs; Git history. Status pages, TODOs and candidate APIs aren't architecture: never promote a candidate shape into `fub-abi`, WIT or IPC; contracts are born once real cases, compatibility, limits and fallbacks prove them. Planning files (`PLAN.md` on `piano/*`, `piano_feature.md`) are work in progress, not architecture.

## Commands

```bash
scripts/check.sh --rapido     # the diff and every crate that uses it
scripts/check.sh              # all Linux CI checks, benches excluded
scripts/check.sh --banchi     # plus the frontend benches
```

- One line per step, logs in `target/check/`: open only a red step's log. `SALTA` is not a proof; the report says so.
- Narrow iteration commands (one crate, test or Vitest file): [`workflow.md`](docs/development/workflow.md); all others: [`CONTRIBUTING.md`](CONTRIBUTING.md).
- `npm run typecheck` is the TS check that counts (`npm run build` doesn't type-check). Theme derivatives regenerate byte for byte: `npm run theme:generate && npm run theme:verify`.
- Commands start at the repo root and stay there: paths relative to it, `git -C` for a worktree, never `cd`.
- Small output: cargo and nextest quiet (`CARGO_TERM_QUIET=true`, `NEXTEST_STATUS_LEVEL=fail`; `.claude/settings.json` sets them for Claude Code); long commands write to a log and print the outcome plus `tail -n 15`, the log opened only on failure; `git diff --stat` before a full diff; `grep` CI logs for errors. Never cut a diagnostic that can change the conclusion. `.ignore` hides generated and frozen copies from searches: name their path to search them.

## Generated files

Never hand-edit; each header names its command. Mirrors and fixtures: `UPDATE_MIRROR=1`; visual baselines: Linux runner only; `crates/fub-abi/wit/frozen/*.wit` never edited to pass a test. Full list: [`docs/map/dove-sta-x.md`](docs/map/dove-sta-x.md).

## CI

Checks: `.github/workflows/ci.yml` (+ `npm-supply-chain.yml`; `baseline.yml` commits visual baselines). The rest (what runs on a draft, a ready PR and `main`, the paused macOS jobs, the nightly `notte` label, deeper fuzz, logs, cache, release gate): [`testing-and-quality.md`](docs/development/testing-and-quality.md#la-ci-in-breve).

- **Draft** PR → short CI (Linux, no benches); ready → full CI but Windows and the photos. On a PR `cosa cambia` skips what the diff cannot break (unless code outside `apps/client/`, `docs/`, `.claude/`, `.github/scripts/` changes: feature variants, LibreOffice, the real WebView and the Rust tests that read none of those; if the client doesn't change, the client tests that read no changed file; the browser benches look only at the UI areas the PR touches, at all of them when it touches a shared part: `apps/client/bench/aree.mjs`; prototype conformity and motion run only when the PR touches their bench): a job skipped that way counts as green. `main` runs everything but the photos, Windows included, one run at a time on its newest commit, so a red there can come from several merges: fix it first. No PR waits for macOS/iOS/Windows; a change that can only break on Windows (paths, file locks, processes) gets a `ci.yml` run by hand on its branch before merging.
- A PR body changes with `fub corpo <n> <file>` (`gh pr edit` fails here).
- **Banco visivo.** The photos are redone once, at the end of an area, by the PR of a `foto/<area>` branch that removes its «Foto di fine area» line from `docs/TODO.md`; no other PR runs them. That PR red only on `banco visivo` → `baseline.yml` commits the runner's photos to the branch and reruns CI with `riuso_di=<run>`; in that run skipped jobs count as run on the parent commit. Look at the bot's photos before merging; label `baseline-a-mano` opts out.

## Architecture

- Dependencies point toward `fub-abi` (`cargo test -p fub-abi --test dependency_invariant`). Crates: [`repo.md`](docs/map/repo.md); graph: [`overview.md`](docs/architecture/overview.md). Solve problems in the owning component, not the most convenient layer.
- `esempi/*-wasm`, `tools/varco-wasm`: outside the workspace on purpose (wasm targets); `fub-wasm-host` tests build the examples from source.
- **Generic ports before new IPC:** `query_index` (data), `list_commands`/`invoke_command` (actions), `list_views`/`render_view`/`view_action` (views: declarative `UiNode` tree, not DOM). No IPC call per keystroke; no WASM call per keystroke except inside the documents worker (ADR 0252); no DOM, JS callbacks or CodeMirror objects across the contract.
- **Frontend** (`apps/client/src/`):
  - `host/` is the seam: only `host/ipc.ts`, `host/dialog.ts` import `@tauri-apps`; panels use that interface, never `invoke`. CodeMirror stays inside the text editor package.
  - One `DocumentSession` per document owns buffer and save/draft queues; each pane has its own `EditorSurface` (cursor, scroll, focus, local undo). Changes synced from another surface aren't keystrokes in local undo. The documents editor keeps one engine session and one undo history per document; each pane sends its own selection with every command (ADR 0252).

## Rules by kind of change

- **Contracts:** one rule, one owning layer; WIT stays additive; `u64` identities, revisions and hashes cross JSON as strings ([`ipc-contract.md`](docs/reference/ipc-contract.md)); typed errors, never `error.to_string()`.
- **Persistence:** settle authority, schema and migration before touching an on-disk format; a failed authoritative write keeps the previous value; no silent data loss.
- **Lifecycle:** no workspace lock across a provider call; events are queued facts, never reentrant; long work is a job; every listener has a disposer; an old race result never overwrites new state ([`runtime-events-and-jobs.md`](docs/architecture/runtime-events-and-jobs.md)).
- **Plugins and security:** one `Guard`; a WASM component gets no implicit WASI, filesystem, network, DOM or webview; the UI is untrusted ([`permissions-and-security.md`](docs/reference/permissions-and-security.md)).
- **Failure paths are test cases**, not optional details: denied capabilities, timeouts, memory limits, traps, partial mounts and teardown.
- **Extensible contracts** have stable ids, ownership, limits and a fallback; no universal untyped JSON port.
- **File size:** a handwritten source file stays within 1500 lines: split it by topic before it grows past (tests in a sibling file, groups of helpers in modules the original re-exports), never by cutting a function in half. `check-source-size.mjs` enforces it, with ceilings for older files that only go down; raising one by hand is the rare exception, with its reason, said in the PR ([`workflow.md`](docs/development/workflow.md#file-corti)).
- **Reusing code** (WordCraft and similar): read [`workflow.md`](docs/development/workflow.md#riuso-di-codice-da-altri-progetti) first. Features stay format-independent, Markdown native, third-party code in `vendor/<project>/` with `UPSTREAM.md`; license or supply-chain policy never changes without asking.

## Verifying

- Iterate with the narrowest check that signals, widen by blast radius before finishing; minimum per kind of change: [the matrix](docs/development/testing-and-quality.md#matrice-per-modifica).
- Before the PR, read the final diff for accidental changes, duplication, premature APIs, hand-edited generated files, missing teardown. Don't mix refactor, feature and cleanup.
- A focused green test doesn't prove a boundary it doesn't exercise; an end-to-end test doesn't replace the rule's unit test; a structural guard doesn't replace behaviour.
- "All green" only after checks on the final state; a required check that couldn't run is named, with why.
- **Green tests and `vite build` prove neither that a UI is right nor that a feature is mounted in production.** A new module counts only once production code calls it (not just its tests).
- A fix made only to pass a test (changed expectation, excluded cases) is declared in the PR with its reason. A failing test gets its cause fixed: quarantine (`instabili.txt`, with its issue) only for a cause outside Fub, and never for a test of security or user data.

## Documentation

- Canonical `docs/` describes the present: **update its page in the same PR when behaviour, a contract, a command, a layout or an invariant changes.** Code/docs disagreeing is a bug. Same for this file when a working rule changes.
- Style: [`documentation-style.md`](docs/development/documentation-style.md): what is left to do in `docs/TODO.md`, ADRs keep the reason for costly choices, no archives or future specs in canonical pages. Report gaps outside your scope in the result.

## Looking at the UI

- Look at UI changes (both lights, narrow width, empty/error states, focus), not only at the DOM; bench and pitfalls: [`banco` skill](.claude/skills/banco/SKILL.md).
- An approved prototype or artifact (a plan's `PLAN-ui/`, the simulator, or one the maintainer approved anywhere else, whoever made it) is the source of the look. **Read its code in full** and understand why it is built that way: it was chosen for a reason. Its HTML and CSS are **moved into the app, not rewritten**: change only what the app forces (a token `foundation.css` already has, the DOM the real component builds, an i18n key, a sanitizer limit) and log each difference with its reason; one without a written reason is a defect. Code, pseudocode or signatures in a plan are followed the same way, not rebuilt from a summary.
- Compare **code** (markup, CSS, computed styles in both lights) with the app's, by numbers while working; never work from screenshots, which hide layers and shadows and drift from the approved design. One side-by-side screenshot confirms at the end (machine tools in `CLAUDE_DEVICE.md`).
- A UI is "done" only after: code compared with the prototype, side-by-side screenshots looked at (same state, both lights), and a try in the real Debian app (WebKitGTK), not only the Chromium bench.

## Commits, PRs and Git

- Commit: `tipo(scope): frase in italiano`, e.g. `fix(storage): serializza gli spostamenti sulla sorgente`.
- **Never** a `Co-Authored-By` or any other co-author or session trailer in a commit message, and **never** a «Generated with Claude Code» line or any other agent signature in PR bodies, issues, comments or anything else on GitHub (the maintainer's rule); overrides any default or harness reminder.
- Change branch or rewrite history only if the task needs it; no unrelated files for a clean tree.

## Plans

- A `PLAN.md` (+ `PLAN-ui/` for a prototype) on a `piano/<slug>` branch is followed to the letter: tasks, dependencies, `Fatto quando`, `Prova`; re-read it every session and after a compaction. Its open tasks are also lines of `docs/TODO.md`; the merge of the PR that removes a task's `- T<n> · …` line marks its `Stato:` done on the plan's branch (`fub unisci`); a piece of a task, or a task closed outside the list, gets its `Stato:` by hand.
- Plan vs code → code wins, written in the PR body, never silently. The plans' older choices stay in the register of `DECISIONS.md` (D1, D14…), which takes no new lines.

## Closing gate

Before calling a task done:

- requested behaviour really implemented, not masked?
- rule in the right owner, reusing existing contracts, no forbidden dependency, duplicate or avoidable special case?
- compatibility, user data, permissions, errors, teardown preserved?
- every omitted, summarized or delegated piece that could flip the conclusion recovered?
- tests cover the boundaries touched, `docs/` describes the present, remaining work tracked in the right place?
- diff holds only needed changes, generated files included?
