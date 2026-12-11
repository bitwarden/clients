import { stat } from "fs/promises";
import { dirname, join } from "path";

import { app, ipcMain } from "electron";

import {
  isAppImage,
  isFlatpak,
  isMacAppStore,
  isSnapStore,
  isWindows,
} from "../../main/platform-utils.main";
import { AgentClientSetup } from "../models/agent-client-setup";
import { AGENT_ACCESS_IPC_CHANNELS } from "../models/ipc-channels";

/** Answers the renderer's questions about where the agent tool `bw-access` is installed. */
export class MainAgentAccessService {
  constructor() {
    ipcMain.handle(AGENT_ACCESS_IPC_CHANNELS.CLIENT_SETUP, () => clientSetup());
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
