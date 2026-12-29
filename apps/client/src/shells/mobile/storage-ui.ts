import type { Lifetime } from "../../ui/lifetime";
import { notify } from "../../ui/notify";
import { Race } from "../../ui/race";
import { declareVaultPicker } from "../../platform/vault-picker";
import type { MobileBridge, MobileTreeCopy, MobileTreeGrant } from "./bridge";
import {
  decideStorage,
  inspectSharedStorage,
  inspectStorageHealth,
  loadStorageChoice,
  mobileGrantStore,
  saveStorageChoice,
  registerPersistedGrant,
  type GrantStore,
  type MobileStorageHealth,
  type SharedStoragePorts,
  type StorageDecision,
} from "./storage";
import { t } from "../../i18n/strings";
import { errorText } from "../../host/errors";

export interface MobileStorageMountPorts extends SharedStoragePorts {
  store: GrantStore;
  mount: (decision: StorageDecision) => Promise<void>;
  /** Close the actual shared Host mount when a native OS permission is revoked. */
  unmountShared: () => Promise<void>;
  estimatePrivate?: () => Promise<{ quota?: number; usage?: number }>;
  requestTreeGrant?: () => Promise<MobileTreeGrant | null>;
}

/**
 * The private space alone. The backend resolves and verifies its path
 * (`open_vault` accepts only that one); a shared folder is a stated error,
 * never a silent fallback to the private space. Kept for a host without the
 * native bridge.
 */
export function privateStoragePorts(
  bridge: MobileBridge,
  open: (dir: string) => Promise<void>,
): MobileStorageMountPorts {
  return {
    store: mobileGrantStore(bridge),
    mount: async (decision) => {
      if (decision.choice !== "private" || decision.dir === null) {
        throw new Error(t("mobile.storage.shared_unavailable"));
      }
      await open(decision.dir);
    },
    // No shared mount is ever active, so there is nothing to close.
    unmountShared: () => Promise.resolve(),
    verifyGrant: () => Promise.resolve("unknown"),
    backendCas: () => Promise.resolve(false),
  };
}

/** What a copy did, said in one line: what came, what did not, where. */
export function copyReport(copy: MobileTreeCopy): { text: string; tone: "info" | "guasto" } {
  const folder = copy.folder.split("/").pop() ?? copy.folder;
  const files = String(copy.files);
  if (copy.truncated) return { text: t("mobile.storage.copied_truncated", { files, folder }), tone: "guasto" };
  if (copy.skipped.length > 0) {
    const shown = copy.skipped.slice(0, 5).join(", ") + (copy.skipped.length > 5 ? ", …" : "");
    return { text: t("mobile.storage.copied_partial", { files, folder, skipped: shown }), tone: "guasto" };
  }
  return { text: t("mobile.storage.copied", { files, folder }), tone: "info" };
}

/**
 * The ports with the native bridge (`tree_access.rs`). The OS answers: the
 * picker, today's permission, the path (iOS) or the copy (Android). The
 * backend decides the mount mode itself; `backendCas` here only mirrors the
 * platform rule for the panel and is not trusted by the backend.
 */
export function nativeStoragePorts(
  bridge: MobileBridge,
  open: (dir: string) => Promise<void>,
): MobileStorageMountPorts {
  return {
    store: mobileGrantStore(bridge),
    requestTreeGrant: () => bridge.pickTree(),
    verifyGrant: (grant) => bridge.verifyTree(grant),
    backendCas: (grant) => Promise.resolve(grant.platform === "ios"),
    mount: async (decision) => {
      if (decision.choice === "private") {
        if (decision.dir === null) throw new Error(t("mobile.storage.shared_unavailable"));
        await open(decision.dir);
        return;
      }
      if (!decision.grant) throw new Error(t("mobile.storage.shared_unavailable"));
      if (decision.mount === "copy_import") {
        const copy = await bridge.copyTree(decision.grant);
        await open(copy.vault);
        const report = copyReport(copy);
        notify(report.text, report.tone);
        return;
      }
      if (decision.mount === "read_write") {
        await open(await bridge.openSharedTree(decision.grant));
        return;
      }
      // Read-only: the kernel cannot read an SAF tree in place.
      throw new Error(t("mobile.storage.copy_only"));
    },
    unmountShared: async () => {
      await bridge.closeSharedTree();
    },
  };
}

/** Mount callbacks are injected by the app; no path or grant becomes a vault implicitly. */
export function mountMobileStorageStatus(
  lifetime: Lifetime,
  bridge: MobileBridge,
  ports?: MobileStorageMountPorts,
): void {
  const region = document.createElement("details");
  region.className = "mobile-storage";
  const heading = document.createElement("summary");
  heading.textContent = t("mobile.storage.heading");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const privateButton = document.createElement("button");
  privateButton.type = "button";
  privateButton.textContent = t("mobile.storage.private");
  const sharedButton = document.createElement("button");
  sharedButton.type = "button";
  sharedButton.textContent = t("mobile.storage.shared");
  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.textContent = t("mobile.storage.copy");
  copyButton.hidden = true;
  region.append(heading, status, privateButton, sharedButton, copyButton);
  document.body.append(region);
  lifetime.add(() => region.remove());
  // "Open vault…" leads here: choosing between the private space and a shared
  // folder is explicit, and this panel makes that choice. The picker shows it
  // and never chooses on the person's behalf.
  lifetime.add(declareVaultPicker(() => {
    region.open = true;
    region.scrollIntoView({ block: "nearest" });
    (privateButton.disabled ? heading : privateButton).focus();
    return Promise.resolve(null);
  }));
  if (!ports) {
    privateButton.disabled = sharedButton.disabled = true;
    region.open = true;
    status.textContent = t("mobile.storage.not_connected");
    return;
  }

  let activeShared = false;
  let busy = false;
  let refreshAsked = false;
  const refreshRace = new Race();
  lifetime.add(() => refreshRace.cancel());
  async function inspect(choice: "private" | "shared", copyAccepted = false): Promise<StorageDecision> {
    if (choice === "shared") return inspectSharedStorage(bridge, ports!.store, ports!, copyAccepted);
    return decideStorage(await bridge.storageRoots(), "private");
  }
  function draw(decision: StorageDecision, health: MobileStorageHealth): void {
    const free = health.availableBytes === null ? "quota sconosciuta" : `${Math.floor(health.availableBytes / 1024 / 1024)} MiB disponibili`;
    status.textContent = `${decision.choice}: ${decision.mount} · ${decision.warning} · ${free} · ${health.online ? "online" : "offline"} · offline ${health.offlineAccess}`;
    copyButton.hidden = decision.mount !== "read_only" || decision.choice !== "shared";
  }
  async function render(decision: StorageDecision): Promise<void> {
    if (lifetime.closed) return;
    const health = await inspectStorageHealth(decision, navigator.onLine, ports!.estimatePrivate);
    if (lifetime.closed) return;
    draw(decision, health);
  }
  async function open(choice: "private" | "shared", copyAccepted = false): Promise<void> {
    if (busy || lifetime.closed) return;
    busy = true;
    refreshAsked = false;
    refreshRace.cancel();
    let keepOutcome = false;
    try {
      let decision = await inspect(choice, copyAccepted);
      if (lifetime.closed) return;
      if (decision.needsGrant && choice === "shared" && ports!.requestTreeGrant) {
        const grant = await ports!.requestTreeGrant();
        if (lifetime.closed) return;
        if (grant) {
          await registerPersistedGrant(bridge, ports!.store, grant);
          if (lifetime.closed) return;
          decision = await inspect(choice, copyAccepted);
          if (lifetime.closed) return;
        }
      }
      await render(decision);
      if (lifetime.closed) return;
      if (decision.needsGrant) {
        // Il selettore si è chiuso senza un permesso: il motivo resta scritto, il
        // ritorno del fuoco non lo copre con la scelta di prima.
        region.open = true;
        keepOutcome = true;
        return;
      }
      if (decision.choice === "shared" && decision.mount === "read_only") {
        // Sola lettura: `mount` rifiuta per far premere «Copia», l'esito disegnato resta valido.
        keepOutcome = true;
      }
      // A shared read-only mount is allowed; it cannot become a writer.
      if (activeShared && (choice !== "shared" || copyAccepted)) {
        await ports!.unmountShared();
        activeShared = false;
        if (lifetime.closed) return;
      }
      await ports!.mount(decision);
      activeShared = choice === "shared" && decision.mount !== "copy_import";
      await saveStorageChoice(ports!.store, decision.mount === "copy_import" ? "private" : choice);
      keepOutcome = true;
    } catch (error) {
      if (!lifetime.closed) notify(errorText(error), "guasto");
    } finally {
      busy = false;
      const rerun = refreshAsked && !keepOutcome;
      refreshAsked = false;
      if (rerun && !lifetime.closed) refresh();
    }
  }
  lifetime.listen(privateButton, "click", () => { void open("private"); });
  lifetime.listen(sharedButton, "click", () => { void open("shared"); });
  lifetime.listen(copyButton, "click", () => { void open("shared", true); });
  const refresh = () => {
    if (lifetime.closed) return;
    if (busy) {
      refreshAsked = true;
      return;
    }
    void refreshRace.last(async (expected) => {
      const choice = await expected(loadStorageChoice(ports.store));
      if (lifetime.closed) return;
      if (!choice) {
        status.textContent = t("mobile.storage.choose");
        region.open = true;
        return;
      }
      const decision = await expected(inspect(choice));
      if (activeShared && decision.needsGrant) {
        // Lo smontaggio sul sistema resta effettivo anche se il giro scade intanto.
        await expected(ports.unmountShared().then(() => { activeShared = false; }));
      }
      const health = await expected(
        inspectStorageHealth(decision, navigator.onLine, ports.estimatePrivate),
      );
      if (lifetime.closed) return;
      if (decision.needsGrant) region.open = true;
      draw(decision, health);
    }).catch((error: unknown) => {
      if (!lifetime.closed) notify(errorText(error), "guasto");
    });
  };
  lifetime.listen(window, "online", refresh);
  lifetime.listen(window, "offline", refresh);
  lifetime.listen(window, "focus", refresh);
  lifetime.listen(document, "visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });
  void bridge.onResumed(refresh).then((off) => lifetime.add(off))
    .catch((error: unknown) => {
      if (!lifetime.closed) notify(errorText(error), "guasto");
    });
  refresh();
}
