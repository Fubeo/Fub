#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { markdownUnder } from "./doc-files.mjs";

/// I documenti di `docs/`, contati come le guardie li leggono: senza le
/// cartelle nascoste, come i dati di un vault in `docs/.fub/` (P-35, #509).
export function countMarkdown(dir = path.join(process.cwd(), "docs")) {
  return markdownUnder(dir).length;
}

export function countWorkspaceCrates(cargo = path.join(process.cwd(), "Cargo.toml")) {
  const text = fs.readFileSync(cargo, "utf8");
  const members = text.match(/members\s*=\s*\[([\s\S]*?)\]/);
  if (!members) return 0;
  return [...members[1].matchAll(/"crates\/[^"]+"/g)].length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify({
    markdown: countMarkdown(),
    workspaceCrates: countWorkspaceCrates(),
  }, null, 2));
}
