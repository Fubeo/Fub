// Icone specifiche della Cronologia ad albero (T6), registrate solo se assenti.
import type { Teardown } from "../lib/disposable";
import { icon, registerIcon } from "./icons";

const COMPARE_PATHS = [
  "M12 4.5v15",
  "M4.75 8.5h4M4.75 12h4",
  "M15.25 12h4M15.25 15.5h4",
] as const;

const VERSION_RESTORE_PATHS = [
  "M4.75 12A7.25 7.25 0 1 0 12 4.75a7.85 7.85 0 0 0-5.43 2.2L4.75 8.75",
  "M4.75 4.75v4h4",
] as const;

export function registerHistoryIcons(): Teardown {
  const offs: Teardown[] = [];
  if (icon("compare") === "") {
    offs.push(registerIcon("compare", COMPARE_PATHS));
  }
  if (icon("version-restore") === "") {
    offs.push(registerIcon("version-restore", VERSION_RESTORE_PATHS));
  }
  return () => {
    for (const off of offs) off();
  };
}
