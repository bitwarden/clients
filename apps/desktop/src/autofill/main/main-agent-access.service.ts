import { stat } from "fs/promises";
import { dirname, join } from "path";

import { app, ipcMain } from "electron";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { agent_access } from "@bitwarden/desktop-napi";

import {
  isAppImage,
  isFlatpak,
  isMacAppStore,
  isSnapStore,
  isWindows,
} from "../../main/platform-utils.main";
import { WindowMain } from "../../main/window.main";
import { AgentClientSetup } from "../models/agent-client-setup";
import { AgentOutcome, AgentOutcomeStatus } from "../models/agent-request";
import { AGENT_ACCESS_IPC_CHANNELS } from "../models/ipc-channels";

import { AgentRequestBroker } from "./agent-request-broker";

/** Runs the local agent listener, hands each request to the renderer's gate, and locates `bw-access`. */
export class MainAgentAccessService {
  private agentState: agent_access.AgentAccessState | null = null;
  private broker: AgentRequestBroker<agent_access.AgentRequest, AgentOutcome>;

  constructor(
    private logService: LogService,
    messagingService: MessagingService,
    windowMain: WindowMain,
    showWindow: () => Promise<void>,
  ) {
    this.broker = new AgentRequestBroker<agent_access.AgentRequest, AgentOutcome>(
      AGENT_ACCESS_IPC_CHANNELS.REQUEST,
      messagingService,
      logService,
      () => windowMain.win != null && !windowMain.win.isDestroyed(),
      showWindow,
      { status: AgentOutcomeStatus.Timeout },
    );

    ipcMain.handle(AGENT_ACCESS_IPC_CHANNELS.INIT, () => this.init());
    ipcMain.handle(
      AGENT_ACCESS_IPC_CHANNELS.IS_LOADED,
      () => this.agentState?.isRunning() ?? false,
    );
    ipcMain.handle(AGENT_ACCESS_IPC_CHANNELS.STOP, () => {
      this.agentState?.stop();
      this.agentState = null;
      this.broker.settleAll({ status: AgentOutcomeStatus.Denied });
    });
    ipcMain.handle(AGENT_ACCESS_IPC_CHANNELS.READY, () => this.broker.rendererStarted());
    ipcMain.handle(
      AGENT_ACCESS_IPC_CHANNELS.RESPONSE,
      (_, { requestId, outcome }: { requestId: number; outcome: AgentOutcome }) =>
        this.broker.answer(requestId, outcome),
    );
    ipcMain.handle(AGENT_ACCESS_IPC_CHANNELS.CLIENT_SETUP, () => clientSetup());
  }

  readonly answer = async (request: agent_access.AgentRequest) =>
    toNative(await this.broker.request(request, request.deadline));

  /** Resolves to whether the listener is running, so the renderer can react to a failed start. */
  private async init(): Promise<boolean> {
    if (this.agentState?.isRunning()) {
      return true;
    }
    try {
      this.agentState = await agent_access.AgentAccessState.serve((_err, request) =>
        this.answer(request),
      );
      this.logService.info("Agent access listener started");
      return true;
    } catch (e: unknown) {
      this.logService.error("Agent access listener failed to start", e);
      return false;
    }
  }
}

/**
 * Looks for `bw-access` next to the app binary, which is where the app expects it at runtime; the
 * renderer shows the path to the user. An unpackaged run has Electron's binary there instead, so
 * `BITWARDEN_ACCESS_BIN` can point at a locally built one. Both it and `BITWARDEN_ACCESS_SOCK` are
 * read only when the app is unpackaged.
 *
 * Installs whose binary path is not stable (an AppImage is mounted at a new temporary path on each
 * launch, a Snap's path holds its revision, a Flatpak runs in a sandbox) are reported as
 * unsupported, since a path an agent saves would stop working.
 */
async function clientSetup(): Promise<AgentClientSetup> {
  if (isMacAppStore()) {
    return { status: "unsupported", reason: "macAppStore" };
  }
  if (app.isPackaged && (isAppImage() || isSnapStore() || isFlatpak())) {
    return { status: "unsupported", reason: "unstablePath" };
  }
  const windows = isWindows();
  const devBinary = app.isPackaged ? undefined : process.env.BITWARDEN_ACCESS_BIN || undefined;
  const path =
    devBinary ?? join(dirname(app.getPath("exe")), windows ? "bw-access.exe" : "bw-access");
  const found = await stat(path).then(
    (s) => s.isFile(),
    () => false,
  );
  // The pipe name on Windows is fixed; the override only exists for the Unix socket.
  const socketPath =
    windows || app.isPackaged ? undefined : process.env.BITWARDEN_ACCESS_SOCK || undefined;
  return { status: found ? "found" : "notFound", path, windows, socketPath };
}

/** Only an approved outcome carries a payload; the renderer's other answers never get one through. */
function toNative({ status, credential, resultJson }: AgentOutcome): agent_access.AgentOutcome {
  switch (status) {
    case AgentOutcomeStatus.Approved:
      return { status: agent_access.OutcomeStatus.Approved, credential, resultJson };
    case AgentOutcomeStatus.NotFound:
      return { status: agent_access.OutcomeStatus.NotFound };
    case AgentOutcomeStatus.Locked:
      return { status: agent_access.OutcomeStatus.Locked };
    case AgentOutcomeStatus.Timeout:
      return { status: agent_access.OutcomeStatus.Timeout };
    case AgentOutcomeStatus.Error:
      return { status: agent_access.OutcomeStatus.Error };
    case AgentOutcomeStatus.Disabled:
      return { status: agent_access.OutcomeStatus.Disabled };
    default:
      return { status: agent_access.OutcomeStatus.Denied };
  }
}
