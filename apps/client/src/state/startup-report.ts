// L'avviso di un avvio lento: quale tratto è durato di più e, da copiare, i
// tempi di ogni tratto. La shell lo chiama una volta, a vault aperto.
import { resolvedLanguage, t, type Key } from "../i18n/strings";
import { writeClipboardText } from "../platform/clipboard";
import { notify } from "../ui/notify";
import { slowPhase, type StartupPhase, type StartupTimes } from "./startup-timing";

const STARTUP_PHASE: Record<StartupPhase, Key> = {
  page: "app.startup_phase.page",
  shell: "app.startup_phase.shell",
  vault: "app.startup_phase.vault",
};

/// Un avvio lento si dice, col tratto che è durato di più; i tempi di ogni
/// tratto si copiano per chi deve capire perché.
export function reportSlowStartup(times: StartupTimes): void {
  const slowest = slowPhase(times);
  if (!slowest) return;
  const format = new Intl.NumberFormat(resolvedLanguage(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const seconds = (ms: number) => format.format(ms / 1000);
  const report = [
    ...times.phases.map(({ phase, ms }) => `${t(STARTUP_PHASE[phase])}: ${seconds(ms)} s`),
    `${t("app.slow_startup.total")}: ${seconds(times.total)} s`,
  ].join("\n");
  notify(t("app.slow_startup", { seconds: seconds(times.total), phase: t(STARTUP_PHASE[slowest]) }), "info", {
    label: t("app.slow_startup.copy"),
    run: () => void writeClipboardText(report).then(
      () => notify(t("app.slow_startup.copied"), "info"),
      () => notify(t("tabmenu.copy_failed"), "guasto"),
    ),
  });
}
