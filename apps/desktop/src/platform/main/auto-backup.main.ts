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
    const match = /^bw-backup-(\d{8})-(\d{6})\.(json|zip)$/.exec(req?.fileName ?? "");
    if (!match || path.basename(req.fileName) !== req.fileName) {
      throw new Error("Invalid backup file name.");
    }
    const safeFileName = `bw-backup-${match[1]}-${match[2]}.${match[3]}`;

    const dir = this.resolveDir(req.targetPath);
    await fs.promises.mkdir(dir, { recursive: true });
    const fullPath = path.resolve(dir, safeFileName);
    if (!fullPath.startsWith(`${dir}${path.sep}`) || path.dirname(fullPath) !== dir) {
      throw new Error("Invalid backup destination path.");
    }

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
    if (!filePath || filePath.includes("\0")) {
      throw new Error("Invalid backup file path.");
    }
    const resolved = path.resolve(filePath);
    const base = path.basename(resolved);
    if (!BACKUP_FILE_PATTERN.test(base)) {
      throw new Error("Refusing to delete non-backup file.");
    }
    const stat = await fs.promises.lstat(resolved);
    if (!stat.isFile()) {
      throw new Error("Refusing to delete non-regular file.");
    }
    await fs.promises.unlink(resolved);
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
      const remoteDir = this.sanitizeRemotePath(req.config.remotePath || ".");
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
    const remoteDir = this.sanitizeRemotePath(config.remotePath || ".");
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
    const safePath = this.sanitizeRemotePath(req.filePath);
    const base = path.posix.basename(safePath);
    if (!BACKUP_FILE_PATTERN.test(base)) {
      throw new Error("Refusing to delete non-backup file.");
    }
    await this.runSftpBatch(req.config, [`rm "${safePath}"`]);
  }

  private sanitizeRemotePath(remotePath: string): string {
    const cleaned = (remotePath ?? "").trim().replace(/\/+$/, "");
    if (!cleaned || /["'`$\\\r\n\0]/.test(cleaned)) {
      throw new Error("Invalid SFTP remote path.");
    }
    if (cleaned.split("/").includes("..")) {
      throw new Error("SFTP remote path cannot contain parent directory traversal.");
    }
    return cleaned;
  }

  private validateSftpConfig(config: SftpProviderConfig): void {
    const host = config?.host?.trim() ?? "";
    const username = config?.username?.trim() ?? "";
    if (!host || !username) {
      throw new Error("SFTP host and username are required.");
    }
    if (host.startsWith("-") || !/^[a-zA-Z0-9._:[\]-]+$/.test(host)) {
      throw new Error("Invalid SFTP host.");
    }
    if (username.startsWith("-") || !/^[a-zA-Z0-9._-]+$/.test(username)) {
      throw new Error("Invalid SFTP username.");
    }
    const port = Number(config.port || 22);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Invalid SFTP port.");
    }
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
    this.validateSftpConfig(config);
    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "bw-sftp-key-"));
    const batchFile = path.join(tmpDir, "batch.txt");
    const usePasswordAuth = !config.privateKey?.trim() && Boolean(config.password);
    const args: string[] = [
      "-o",
      usePasswordAuth ? "BatchMode=no" : "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=accept-new",
      "-P",
      String(Number(config.port || 22)),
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
      args.push("--", `${config.username.trim()}@${config.host.trim()}`);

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
