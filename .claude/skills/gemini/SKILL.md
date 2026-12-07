---
name: gemini
description: How to delegate reading, search or one bounded implementation step to Gemini through the Antigravity CLI (`agy`), with Claude as the only coder and reviewer. Use only when the maintainer allowed Gemini for the task.
---

# Gemini as a helper

Claude decides, designs, writes the delicate code, reviews every line Gemini
produces, runs every check, commits, opens and merges PRs. Gemini works only on
a precise brief, one step at a time, and **never** commits, pushes, opens or
merges a PR.

Every brief also asks Gemini to batch independent reads and searches in one step and never poll in a loop.

Good uses: comparing the small files of a split prototype (`/tmp/sim-src/`) with the app's (exact list of missing icons, CSS/DOM diff table); mapping where something lives; reading an area of a prototype in full
and extracting its HTML/CSS; comparing two versions of a file; bisecting;
implementing one bounded function that Claude then reviews and tests.
Never a vague brief ("fix the graphics").

## Launch

Always `--model gemini-4-neon-high --effort high`, from a worktree of yours,
never the main checkout. One Gemini at a time per worktree; run long ones in
the background.

```bash
# reading and search: say in the brief that it must not modify files
agy -p "$(command cat "$BRIEF")" --model gemini-4-neon-high --effort high \
  --output-format json --print-timeout 900s > "$OUT"

# implementation: file edits allowed, shell commands needing permission are denied
agy -p "$(command cat "$BRIEF")" --model gemini-4-neon-high --effort high \
  --mode accept-edits --output-format json --print-timeout 1800s > "$OUT"

# next step in the same conversation
agy -p "<precise corrections>" -r <conversation_id> \
  --model gemini-4-neon-high --effort high --mode accept-edits --output-format json
```

Read only `jq -r .response` of the JSON, then your own `git diff`. The JSON gives `conversation_id`, `status`, `response` and maybe
`denied_actions`. Claude runs tests, builds and cluster jobs itself; if Gemini
really needs one command, allow only it with
`--settings '{"permissions":{"allow":["command(<cmd>)"]}}'`.
`--dangerously-skip-permissions` only in a throwaway worktree.

## The brief (one file in the scratchpad)

1. minimal context: repo, area, why;
2. files to read, files it may modify, what it must not touch;
3. the expected, checkable result (for UI: "move this HTML/CSS block of the
   prototype, lines X–Y, into the app, adapting only tokens, i18n and the
   component's DOM; list each difference with its reason");
4. prohibitions: no commit, push, PR, `npm install`, `sudo`, `git reset`,
   `git clean`, no edits outside the listed files;
5. answer format: files touched, what it did, what it could not do, doubts.

## After each delivery

Read `git status` and the whole `git diff`; then typecheck, tests and, for UI,
the code comparison with the prototype, screenshots and the Debian app. Give
precise corrections in the same conversation or fix it yourself. Only Claude
commits.
