// Il registratore audio (P07/F24): consenso, lifecycle, recovery.
//
// Il microfono e' un permesso esplicito (`fub:microphone`, gia' nel catalogo):
// ogni avvio chiede `getUserMedia`, mai riuso silenzioso di uno stream; la
// revoca a meta' diventa stato `denied` con errore che lo dice, non silenzio.
// Il lifecycle e' una macchina chiusa (`idle → requesting → recording →
// stopped | denied | failed`): nessun salto non elencato, ogni transizione
// notificata a chi ascolta. La registrazione vive in `MediaRecorder` a chunk
// da 1s; ogni chunk si appende subito nel deposito crash-safe (stessa durevole
// proprieta' delle bozze §15.2) sotto chiave `media.recordings.<id>` nello
// stato di vista della macchina — mai `localStorage` della webview, che muore
// col profilo. Alla ripartenza, `recoverableRecordings` elenca cio' che non e'
// stato finalizzato; `finalizeRecording` lo chiude in un Blob inseribile.
// L'embed non lega la durata del file alla presenza del link: il file resta
// anche se il link si cancella.

import { depositAttachment, type AttachmentDeposit } from "./attachment-target";
import { errorText } from "../../host/errors";
import { t } from "../../i18n/strings";
export type RecorderState = "idle" | "requesting" | "recording" | "stopped" | "denied" | "failed";

export interface RecordingMeta {
  readonly id: string;
  readonly startedAt: number;
  readonly mime: string;
  readonly bytes: number;
  readonly finalized: boolean;
}

export interface CrashDeposit {
  append(key: string, chunk: Uint8Array): Promise<void>;
  read(key: string): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export type RecorderEvents = {
  onState(state: RecorderState, reason?: string): void;
  onLevel?(level: number): void;
};

const RECORDING_PREFIX = "media.recordings.";

function recordingKey(id: string): string {
  return `${RECORDING_PREFIX}${id}`;
}

/// Le registrazioni in corso, di ogni riquadro: finché una riceve pezzi, nessun
/// altro la recupera, la salva o la scarta (perderebbe quelli che mancano).
const live = new Set<string>();

function newRecordingId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `rec-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

/** I tipi che questo browser sa registrare, in ordine di preferenza. */
export function preferredMimeTypes(): string[] {
  if (typeof MediaRecorder === "undefined") return [];
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return candidates.filter((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

export interface AudioRecorder {
  readonly id: string;
  readonly state: RecorderState;
  start(): Promise<void>;
  stop(): Promise<RecordingMeta>;
  cancel(): Promise<void>;
  /// Si risolve quando non resta più niente da scrivere nel deposito.
  settled(): Promise<void>;
  destroy(): void;
}

/**
 * Crea un registratore col deposito crash-safe iniettato. `getUserMedia` e
 * `MediaRecorder` restano dietro i globali di piattaforma (test: finti):
 * nessuna dipendenza da iniettare oltre il deposito.
 */
export function createAudioRecorder(deposit: CrashDeposit, events: RecorderEvents): AudioRecorder {
  const id = newRecordingId();
  const key = recordingKey(id);
  let state: RecorderState = "idle";
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let mime = "";
  let bytes = 0;
  let startedAt = 0;
  let pendingWrite: Promise<void> = Promise.resolve();
  /// I pezzi arrivati mentre si scrive: vanno insieme nella scrittura dopo. Il
  /// deposito riscrive ogni volta tutta la registrazione, e uno alla volta, in
  /// una lunga, resterebbero sempre più indietro.
  let waiting: Blob[] = [];
  /// Il primo pezzo che il deposito ha rifiutato, e perché.
  let writeFailure: { readonly error: unknown } | null = null;
  /// Cresce a ogni avvio e a ogni annullamento: un permesso arrivato tardi si riconosce.
  let attempt = 0;
  let stopped: Promise<void> = Promise.resolve();
  let destroyed = false;

  function set(next: RecorderState, reason?: string): void {
    state = next;
    events.onState(next, reason);
  }

  // Lo stato puo' cambiare nei callback del recorder durante gli await di stop.
  function recordingActive(): boolean {
    return state === "recording";
  }

  function releaseStream(): void {
    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      stream = null;
    }
  }

  async function settled(): Promise<void> {
    await stopped;
    await pendingWrite;
    live.delete(id);
  }

  return {
    settled,
    get id() {
      return id;
    },
    get state() {
      return state;
    },
    async start(): Promise<void> {
      if (destroyed) throw new Error("recorder is destroyed");
      if (state !== "idle") throw new Error(`cannot start from ${state}`);
      const mine = ++attempt;
      bytes = 0;
      writeFailure = null;
      set("requesting");
      let media: MediaStream;
      try {
        media = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        if (mine !== attempt) return;
        // Lo stato porta il messaggio intero, per il registro; la frase per chi
        // legge dice la specie (vedi `errorText`).
        set("denied", errorText(error));
        throw new Error(t("errors.recorder.denied", { reason: errorText(error, "specie") }));
      }
      if (destroyed) {
        for (const track of media.getTracks()) track.stop();
        set("idle");
        throw new Error("recorder is destroyed");
      }
      // Annullato mentre si chiedeva il permesso: il microfono si lascia subito.
      if (mine !== attempt) {
        for (const track of media.getTracks()) track.stop();
        return;
      }
      stream = media;
      const supported = preferredMimeTypes();
      if (supported.length === 0) {
        releaseStream();
        set("failed", t("errors.recorder.unsupported"));
        throw new Error(t("errors.recorder.unsupported"));
      }
      startedAt = Date.now();
      let cause: unknown;
      for (const candidate of supported) {
        try {
          recorder = new MediaRecorder(stream, { mimeType: candidate });
          mime = candidate;
          break;
        } catch (error) {
          cause = error;
        }
      }
      if (!recorder) {
        releaseStream();
        set("failed", t("errors.recorder.no_encoder", { reason: errorText(cause) }));
        throw new Error(t("errors.recorder.no_encoder", { reason: errorText(cause, "specie") }));
      }
      stopped = new Promise<void>((resolve) => {
        recorder!.onstop = () => {
          releaseStream();
          resolve();
        };
      });
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size === 0) return;
        waiting.push(event.data);
        pendingWrite = pendingWrite.then(async () => {
          // Dopo un pezzo perso non se ne scrive un altro: l'audio avrebbe un buco.
          if (writeFailure || waiting.length === 0) return;
          const pieces = waiting;
          waiting = [];
          const chunk = new Uint8Array(await new Blob(pieces).arrayBuffer());
          await deposit.append(key, chunk);
          bytes += chunk.byteLength;
        }).catch((error: unknown) => {
          writeFailure = { error };
          if (!destroyed) set("failed", t("errors.recorder.staging", { reason: errorText(error) }));
          try {
            if (recorder?.state === "recording") recorder.stop();
          } catch {
            // The staged chunks remain recoverable; the failure is reported above.
          }
          releaseStream();
        });
      };
      recorder.onerror = () => {
        if (!destroyed) set("failed", t("errors.recorder.broken"));
        releaseStream();
      };
      // La revoca a meta': le tracce finite portano a `failed` con ragione,
      // e cio' che si e' acquisito resta recuperabile nel deposito.
      for (const track of stream.getTracks()) {
        track.onended = () => {
          if (state === "recording" && !destroyed) {
            set("failed", t("errors.recorder.revoked"));
            try {
              recorder?.stop();
            } catch {
              // lo stop su tracce finite e' best-effort
            }
          }
        };
      }
      try {
        recorder.start(1000);
      } catch (error) {
        // Mai partito: non ci sarà un `onstop` da aspettare.
        recorder = null;
        stopped = Promise.resolve();
        releaseStream();
        set("failed", t("errors.recorder.start", { reason: errorText(error) }));
        throw error;
      }
      live.add(id);
      // Fermata, guasta o chiusa col riquadro: si libera dopo l'ultimo pezzo.
      void settled();
      set("recording");
    },
    async stop(): Promise<RecordingMeta> {
      if (!recordingActive() || !recorder) throw new Error(`cannot stop from ${state}`);
      recorder.stop();
      await settled();
      releaseStream();
      if (writeFailure) throw new Error(t("errors.recorder.staging", { reason: errorText(writeFailure.error, "specie") }));
      if (destroyed || !recordingActive()) throw new Error(t("errors.recorder.stopped"));
      set("stopped");
      return { id, startedAt, mime, bytes, finalized: false };
    },
    async cancel(): Promise<void> {
      attempt += 1;
      try { recorder?.stop(); } catch { /* already stopped */ }
      await stopped;
      releaseStream();
      await pendingWrite;
      await deposit.remove(key);
      if (!destroyed) set("idle");
    },
    destroy(): void {
      destroyed = true;
      try {
        recorder?.stop();
      } catch {
        // best-effort
      }
      releaseStream();
    },
  };
}

/// Le registrazioni non finalizzate nel deposito: recuperabili dopo un crash.
/// Una che non si legge resta dov'è e va a `unreadable`, senza nascondere le altre.
export async function recoverableRecordings(
  deposit: CrashDeposit,
  unreadable?: (error: unknown) => void,
): Promise<RecordingMeta[]> {
  const keys = await deposit.list(RECORDING_PREFIX);
  const out: RecordingMeta[] = [];
  for (const key of keys) {
    if (live.has(key.slice(RECORDING_PREFIX.length))) continue;
    let bytes: Uint8Array | null;
    try {
      bytes = await deposit.read(key);
    } catch (error) {
      unreadable?.(error);
      continue;
    }
    if (!bytes || bytes.byteLength === 0) continue;
    out.push({
      id: key.slice(RECORDING_PREFIX.length),
      startedAt: 0,
      mime: sniffRecordingMime(bytes) ?? "application/octet-stream",
      bytes: bytes.byteLength,
      finalized: false,
    });
  }
  return out;
}

/** Legge la registrazione senza rimuoverla: solo il commit nel vault la consuma. */
export async function finalizeRecording(
  deposit: CrashDeposit,
  id: string,
): Promise<{ blob: Blob; meta: RecordingMeta }> {
  const bytes = await deposit.read(recordingKey(id));
  if (!bytes || bytes.byteLength === 0) {
    throw new Error(t("errors.recorder.empty", { id }));
  }
  const mime = sniffRecordingMime(bytes);
  if (!mime) throw new Error(t("errors.recorder.container", { id }));
  const blob = new Blob([bytes as BlobPart], { type: mime });
  return { blob, meta: { id, startedAt: 0, mime, bytes: bytes.byteLength, finalized: false } };
}


/** Commit first, then discard the staged audio; failure leaves it recoverable. */
export async function commitRecording(
  staging: CrashDeposit,
  id: string,
  deposit: AttachmentDeposit,
): Promise<{ id: string; link: string }> {
  if (live.has(id)) throw new Error(t("errors.recorder.live"));
  const { blob, meta } = await finalizeRecording(staging, id);
  const ext = meta.mime === "audio/mp4" ? "m4a" : meta.mime === "audio/ogg" ? "ogg" : "webm";
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { receipt, link } = await depositAttachment(deposit, `recording-${id}.${ext}`, bytes);
  await staging.remove(`media.recordings.${id}`);
  return { id: receipt.id, link };
}
function sniffRecordingMime(bytes: Uint8Array): string | null {
  if (bytes.byteLength >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return "audio/webm";
  }
  if (bytes.byteLength >= 8 && new TextDecoder().decode(bytes.slice(4, 8)) === "ftyp") {
    return "audio/mp4";
  }
  if (bytes.byteLength >= 4 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return "audio/ogg";
  }
  return null;
}
