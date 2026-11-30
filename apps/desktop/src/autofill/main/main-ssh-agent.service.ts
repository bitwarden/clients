// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { ipcMain } from "electron";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { sshagent } from "@bitwarden/desktop-napi";

import { SSH_AGENT_IPC_CHANNELS } from "../models/ipc-channels";

import {
  classifySshAgentStartError,
  createSshAgentNativeBridge,
  SshAgentStartErrorCode,
} from "./ssh-agent-native";
import {
  createDefaultSshAgentSetupDeps,
  registerSshAgentSetupIpcHandlers,
  SshAgentSetupService,
} from "./ssh-agent-setup.main";

export class MainSshAgentService {
  // The napi callback requestSign() is awaited directly by the Rust agent,
  // so it must return a Promise that resolves with the user's decision.
  // The approval dialog lives in the renderer (a separate process), so bridging a callback
  // to a user decision requires a round-trip: main fires a message to the renderer, the
  // renderer responds via a separate IPC call. Because multiple SSH clients can connect
  // simultaneously, multiple callbacks can be in-flight at once. pendingRequests holds the
  // resolve function for each in-flight callback, keyed by requestId, so the IPC response
  // can be matched back to the correct waiting Promise. Electron has no native
  // main→renderer request-response mechanism, making this correlation map necessary.
  private pendingRequests = new Map<number, (accepted: boolean) => void>();
  private requestId = 0;
  private agentState: sshagent.SshAgentState;
  private startErrorCode: SshAgentStartErrorCode | undefined;
  private enabled = false;
  private starting: Promise<void> | undefined;

  constructor(
    private logService: LogService,
    private messagingService: MessagingService,
  ) {
    this.registerIpcHandlers();
    registerSshAgentSetupIpcHandlers(
      new SshAgentSetupService(
        createDefaultSshAgentSetupDeps(
          createSshAgentNativeBridge(),
          {
            isRunning: () => this.agentState?.isRunning() ?? false,
            isEnabled: () => this.enabled,
            startErrorCode: () => this.startErrorCode,
            restart: () => this.restart(),
          },
          this.logService,
        ),
      ),
    );
  }

  private registerIpcHandlers() {
    ipcMain.handle(SSH_AGENT_IPC_CHANNELS.INIT, async () => {
      await this.init();
    });

    ipcMain.handle(SSH_AGENT_IPC_CHANNELS.IS_LOADED, async () => {
      return this.agentState?.isRunning() ?? false;
    });

    ipcMain.handle(
      SSH_AGENT_IPC_CHANNELS.REPLACE,
      async (_, keys: { name: string; privateKey: string; cipherId: string }[]) => {
        if (this.agentState != null && this.agentState.isRunning()) {
          this.agentState.replace(keys);
        }
      },
    );

    ipcMain.handle(
      SSH_AGENT_IPC_CHANNELS.SIGN_REQUEST_RESPONSE,
      async (_, { requestId, accepted }: { requestId: number; accepted: boolean }) => {
        this.pendingRequests.get(requestId)?.(accepted);
        this.pendingRequests.delete(requestId);
      },
    );

    ipcMain.handle(SSH_AGENT_IPC_CHANNELS.STOP, async () => {
      await this.stop();
    });

    ipcMain.handle(
      SSH_AGENT_IPC_CHANNELS.LIST_KEYS_RESPONSE,
      async (_, { requestId, accepted }: { requestId: number; accepted: boolean }) => {
        this.pendingRequests.get(requestId)?.(accepted);
        this.pendingRequests.delete(requestId);
      },
    );
  }

  // Starts the Agent.
  // @pre: The agent must not be running. The caller may utilize `is_running()` and `stop()`.
  private init(): Promise<void> {
    // The renderer pipeline and the setup dialog can both ask for a start at the same moment.
    this.enabled = true;
    this.starting ??= this.start().finally(() => (this.starting = undefined));
    return this.starting;
  }

  private async start() {
    if (this.agentState?.isRunning()) {
      return;
    }
    const signCb = (_err: Error | null, data: sshagent.SignRequestData) => this.requestSign(data);
    const listCb = (_err: Error | null) => this.requestListKeys();
    try {
      this.agentState = await sshagent.SshAgentState.serve(signCb, listCb);
      this.startErrorCode = undefined;
      this.logService.info("SSH agent started");
    } catch (e: unknown) {
      // The raw error can contain a path, so it is only logged and never sent to the renderer.
      this.startErrorCode =
        typeof sshagent?.SshAgentState?.serve === "function"
          ? classifySshAgentStartError(e)
          : "bridge-failed";
      this.logService.error("SSH agent encountered an error: ", e);
    }
  }

  private async restart() {
    await this.stop();
    await this.init();
  }

  private async stop() {
    this.enabled = false;
    this.startErrorCode = undefined;
    // A start that is still pending would otherwise assign agentState after this call returns.
    await this.starting;
    if (this.enabled) {
      // A new init() arrived while waiting and owns the agent now.
      return;
    }
    if (this.agentState != null) {
      this.agentState.stop();
      this.agentState = null;
    }
  }

  private requestListKeys(): Promise<boolean> {
    const id = ++this.requestId;
    return new Promise((resolve) => {
      this.pendingRequests.set(id, resolve);
      this.messagingService.send(SSH_AGENT_IPC_CHANNELS.LIST_KEYS_REQUEST, { requestId: id });
    });
  }

  private requestSign(data: sshagent.SignRequestData): Promise<boolean> {
    const id = ++this.requestId;
    return new Promise((resolve) => {
      this.pendingRequests.set(id, resolve);
      this.messagingService.send(SSH_AGENT_IPC_CHANNELS.SIGN_REQUEST, {
        cipherId: data.cipherId,
        requestId: id,
        processName: data.signRequest.processName,
        isAgentForwarding: data.signRequest.isForwarding,
        namespace: data.signRequest.namespace,
        hostFingerprint: data.signRequest.hostFingerprint,
      });
    });
  }
}
