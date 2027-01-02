import { openLifetime } from "../../ui/lifetime";
import type { AttachmentDeposit } from "./attachment-target";
import { commitRecording, createAudioRecorder, recoverableRecordings, type AudioRecorder, type CrashDeposit } from "./recorder";
import { t } from "../../i18n/strings";
import { errorText } from "../../host/errors";
import { formatBytes } from "./media-types";

export interface RecorderSurfaceDeps {
  staging: CrashDeposit;
  attachment: AttachmentDeposit;
  /** Caller inserts the relative audio embed into its live document buffer. */
  onEmbed(link: string): void;
  /** Riceve l'attesa dell'ultimo pezzo quando il riquadro si chiude registrando. */
  finishing(work: Promise<void>): void;
}

/** A mounted, disposable recorder with an explicit recovery action after restart. */
export function mountRecorderSurface(host: HTMLElement, deps: RecorderSurfaceDeps): () => void {
  const life = openLifetime();
  const root = document.createElement("section");
  root.className = "media-recorder";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const start = document.createElement("button");
  start.type = "button";
  start.textContent = t("pane.recorder.open");
  const stop = document.createElement("button");
  stop.type = "button";
  stop.textContent = t("media.recorder.stop");
  stop.disabled = true;
  const recovery = document.createElement("div");
  root.append(start, stop, status, recovery);
  host.append(root);
  let recorder: AudioRecorder | null = null;
  let working = false;

  /// I due pulsanti seguono la registrazione: non se ne avvia una mentre un'altra
  /// va, e finché va la si può fermare.
  function sync(): void {
    const state = recorder?.state;
    start.disabled = working || state === "recording" || state === "requesting";
    stop.disabled = working || state !== "recording";
  }

  function setWorking(next: boolean): void {
    working = next;
    if (!life.closed) sync();
  }

  async function save(id: string): Promise<void> {
    setWorking(true);
    status.textContent = t("media.recorder.saving");
    try {
      const saved = await commitRecording(deps.staging, id, deps.attachment);
      if (life.closed) return;
      try {
        deps.onEmbed(saved.link);
        status.textContent = t("media.recorder.saved", { id: saved.id });
      } catch (error) {
        status.textContent = t("media.recorder.saved_no_embed", { id: saved.id, reason: errorText(error) });
      }
      await showRecovery().catch((error) => {
        if (!life.closed) status.textContent = t("media.recorder.saved_no_recovery", { id: saved.id, reason: errorText(error) });
      });
    } catch (error) {
      if (!life.closed) status.textContent = t("media.recorder.staged", { reason: errorText(error) });
      await showRecovery().catch(() => {});
    } finally {
      setWorking(false);
    }
  }

  async function showRecovery(unreadable?: (error: unknown) => void): Promise<void> {
    const entries = await recoverableRecordings(deps.staging, unreadable);
    if (life.closed) return;
    recovery.replaceChildren();
    for (const entry of entries) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = t("media.recorder.recover", { size: formatBytes(entry.bytes) });
      life.listen(button, "click", () => { if (!working) void save(entry.id); });
      recovery.append(button);
    }
  }

  life.listen(start, "click", () => {
    if (working || recorder?.state === "recording") return;
    recorder?.destroy();
    const current = createAudioRecorder(deps.staging, {
      onState(state, reason) {
        if (life.closed || recorder !== current) return;
        status.textContent = reason ?? t(`media.recorder.state.${state}`);
        sync();
        // Ciò che si è acquisito si recupera subito, appena l'ultimo pezzo è scritto.
        if (state === "failed") void current.settled().then(() => showRecovery()).catch(() => {});
      },
    });
    recorder = current;
    setWorking(true);
    void current.start().catch((error) => {
      if (!life.closed) status.textContent = errorText(error);
    }).finally(() => setWorking(false));
  });
  life.listen(stop, "click", () => {
    if (working || recorder?.state !== "recording") return;
    const current = recorder;
    setWorking(true);
    void current.stop().then((meta) => save(meta.id)).catch((error) => {
      if (!life.closed) status.textContent = t("media.recorder.recoverable", { reason: errorText(error) });
    }).finally(() => setWorking(false));
  });
  const unavailable = (error: unknown): void => {
    if (!life.closed) status.textContent = t("media.recorder.recovery_unavailable", { reason: errorText(error) });
  };
  void showRecovery(unavailable).catch(unavailable);
  life.add(() => {
    if (recorder) {
      recorder.destroy();
      deps.finishing(recorder.settled());
    }
    root.remove();
  });
  return () => life.close();
}
