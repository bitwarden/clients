import { execFile } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { app, BrowserWindow, dialog, ipcMain, IpcMainInvokeEvent } from "electron";

interface AutoBackupFileEntry {
  idOrPath: string;
  fileName: string;
  createdAtMs: number;
}

interface SftpProviderConfig {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  remotePath: string;
}

const BACKUP_FILE_PATTERN = /^bw-backup-\d{8}-\d{6}\.(json|zip)$/;

export interface AutoBackupSaveRequest {
  targetPath: string;
  fileName: string;
  data: string | Uint8Array;
}

export class AutoBackupMain {
  init(): void {
    ipcMain.handle("autoBackup.pickFolder", (event: IpcMainInvokeEvent) =>
      this.pickFolder(BrowserWindow.fromWebContents(event.sender)),
    );

    ipcMain.handle(
      "autoBackup.saveFile",
      (_event: IpcMainInvokeEvent, req: AutoBackupSaveRequest) => this.saveFile(req),
    );

    ipcMain.handle("autoBackup.listFiles", (_event: IpcMainInvokeEvent, targetPath: string) =>
      this.listFiles(targetPath),
    );

    ipcMain.handle("autoBackup.deleteFile", (_event: IpcMainInvokeEvent, filePath: string) =>
      this.deleteFile(filePath),
    );

    ipcMain.handle(
      "autoBackup.sftpSave",
      (
        _event: IpcMainInvokeEvent,
        req: { config: SftpProviderConfig; fileName: string; data: string | Uint8Array },
      ) => this.sftpSave(req),
    );

    ipcMain.handle(
      "autoBackup.sftpList",
      (_event: IpcMainInvokeEvent, config: SftpProviderConfig) => this.sftpList(config),
    );

    ipcMain.handle(
      "autoBackup.sftpDelete",
      (_event: IpcMainInvokeEvent, req: { config: SftpProviderConfig; filePath: string }) =>
        this.sftpDelete(req),
    );
  }

  async pickFolder(window: BrowserWindow | null): Promise<string | null> {
    const options: Electron.OpenDialogOptions = {
      properties: ["openDirectory", "createDirectory"],
    };
    const result =
      window != null
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  }

  async saveFile(req: AutoBackupSaveRequest): Promise<void> {
    if (!req?.fileName || path.basename(req.fileName) !== req.fileName) {
      throw new Error("Invalid backup file name.");
    }
    if (!BACKUP_FILE_PATTERN.test(req.fileName)) {
      throw new Error("Unexpected backup file name format.");
    }

    const dir = this.resolveDir(req.targetPath);
    await fs.promises.mkdir(dir, { recursive: true });
    const fullPath = path.join(dir, req.fileName);

    const payload = typeof req.data === "string" ? req.data : Buffer.from(req.data);
    await fs.promises.writeFile(fullPath, payload, { mode: 0o600 });
  }

  async listFiles(targetPath: string): Promise<AutoBackupFileEntry[]> {
    const dir = this.resolveDir(targetPath);
    try {
      const names = await fs.promises.readdir(dir);
      const entries: AutoBackupFileEntry[] = [];
      for (const name of names) {
        if (!BACKUP_FILE_PATTERN.test(name)) {
          continue;
        }
        const fullPath = path.join(dir, name);
        const stat = await fs.promises.stat(fullPath);
        if (stat.isFile()) {
          entries.push({
            idOrPath: fullPath,
            fileName: name,
            createdAtMs: stat.mtimeMs,
          });
        }
      }
      return entries;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        return [];
      }
      throw error;
    }
  }

  async deleteFile(filePath: string): Promise<void> {
    const base = path.basename(filePath);
    if (!BACKUP_FILE_PATTERN.test(base)) {
      throw new Error("Refusing to delete non-backup file.");
    }
    await fs.promises.unlink(filePath);
  }

  private resolveDir(targetPath: string): string {
    const trimmed = (targetPath ?? "").trim();
    if (trimmed.length > 0) {
      return path.resolve(trimmed);
    }
    return path.join(app.getPath("documents"), "Bitwarden Backups");
  }

  async sftpSave(req: {
    config: SftpProviderConfig;
    fileName: string;
    data: string | Uint8Array;
  }): Promise<void> {
    if (!req?.fileName || !BACKUP_FILE_PATTERN.test(req.fileName)) {
      throw new Error("Unexpected backup file name format.");
    }
    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "bw-sftp-"));
    const localFile = path.join(tmpDir, req.fileName);
    try {
      const payload = typeof req.data === "string" ? req.data : Buffer.from(req.data);
      await fs.promises.writeFile(localFile, payload, { mode: 0o600 });
      const remoteDir = (req.config.remotePath || ".").replace(/\/+$/, "");
      const remoteFile = `${remoteDir}/${req.fileName}`;
      await this.runSftpBatch(req.config, [
        `-mkdir "${remoteDir}"`,
        `put "${localFile}" "${remoteFile}"`,
      ]);
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
    }
  }

  async sftpList(config: SftpProviderConfig): Promise<AutoBackupFileEntry[]> {
    const remoteDir = (config.remotePath || ".").replace(/\/+$/, "");
    const stdout = await this.runSftpBatch(config, [`ls -1 "${remoteDir}"`]);
    const entries: AutoBackupFileEntry[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      const fileName = path.posix.basename(trimmed);
      if (!BACKUP_FILE_PATTERN.test(fileName)) {
        continue;
      }
      entries.push({
        idOrPath: `${remoteDir}/${fileName}`,
        fileName,
        createdAtMs: this.parseBackupTimestamp(fileName),
      });
    }
    return entries;
  }

  async sftpDelete(req: { config: SftpProviderConfig; filePath: string }): Promise<void> {
    const base = path.posix.basename(req.filePath);
    if (!BACKUP_FILE_PATTERN.test(base)) {
      throw new Error("Refusing to delete non-backup file.");
    }
    await this.runSftpBatch(req.config, [`rm "${req.filePath}"`]);
  }

  private parseBackupTimestamp(fileName: string): number {
    const match = /^bw-backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\./.exec(fileName);
    if (!match) {
      return Date.now();
    }
    const [, y, m, d, hh, mm, ss] = match;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));
  }

  private async runSftpBatch(config: SftpProviderConfig, commands: string[]): Promise<string> {
    if (!config?.host || !config?.username) {
      throw new Error("SFTP host and username are required.");
    }
    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "bw-sftp-key-"));
    const batchFile = path.join(tmpDir, "batch.txt");
    const usePasswordAuth = !config.privateKey?.trim() && Boolean(config.password);
    const args: string[] = [
      "-o",
      usePasswordAuth ? "BatchMode=no" : "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=accept-new",
      "-P",
      String(config.port || 22),
      "-b",
      batchFile,
    ];

    try {
      await fs.promises.writeFile(batchFile, `${commands.join("\n")}\n`, { mode: 0o600 });
      const env: NodeJS.ProcessEnv = { ...process.env };
      if (config.privateKey?.trim()) {
        const keyFile = path.join(tmpDir, "id_key");
        await fs.promises.writeFile(keyFile, `${config.privateKey.trim()}\n`, { mode: 0o600 });
        args.push("-i", keyFile);
      } else if (usePasswordAuth && config.password) {
        if (process.platform === "win32") {
          throw new Error(
            "SFTP password authentication is not supported on Windows. Use an SSH key instead.",
          );
        }
        const askPassScript = path.join(tmpDir, "askpass.sh");
        await fs.promises.writeFile(
          askPassScript,
          "#!/bin/sh\nprintf '%s\\n' \"$BW_SFTP_PASSWORD\"\n",
          {
            mode: 0o700,
          },
        );
        args.push("-o", "PubkeyAuthentication=no", "-o", "NumberOfPasswordPrompts=1");
        env.SSH_ASKPASS = askPassScript;
        env.SSH_ASKPASS_REQUIRE = "force";
        env.DISPLAY = env.DISPLAY || "1";
        env.BW_SFTP_PASSWORD = config.password;
      }
      args.push(`${config.username}@${config.host}`);

      return await new Promise<string>((resolve, reject) => {
        execFile("sftp", args, { timeout: 60_000, env }, (error, stdout, stderr) => {
          if (error) {
            reject(new Error(`SFTP error: ${stderr?.trim() || error.message}`));
            return;
          }
          resolve(stdout);
        });
      });
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
    }
  }
}
