import { AutoBackupFileEntry, AutoBackupStorageAdapter } from "@bitwarden/vault-export-core";

export class BrowserAutoBackupStorageAdapter implements AutoBackupStorageAdapter {
  async saveBackup(fileName: string, content: string | Blob, targetPath: string): Promise<void> {
    const subfolder = this.sanitizeSubfolder(targetPath);
    const filename = subfolder ? `${subfolder}/${fileName}` : fileName;
    const url = await this.toDownloadUrl(content);

    await new Promise<void>((resolve, reject) => {
      chrome.downloads.download(
        {
          url,
          filename,
          saveAs: false,
          conflictAction: "uniquify",
        },
        (downloadId) => {
          const err = chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message));
            return;
          }
          if (downloadId == null) {
            reject(new Error("Browser failed to start backup download."));
            return;
          }
          resolve();
        },
      );
    });
  }

  async listBackups(targetPath: string): Promise<AutoBackupFileEntry[]> {
    const subfolder = this.sanitizeSubfolder(targetPath);
    const items = await new Promise<chrome.downloads.DownloadItem[]>((resolve, reject) => {
      chrome.downloads.search({ exists: true }, (results) => {
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message));
          return;
        }
        resolve(results ?? []);
      });
    });

    const entries: AutoBackupFileEntry[] = [];
    for (const item of items) {
      const normalized = item.filename.replace(/\\/g, "/");
      const parts = normalized.split("/");
      const fileName = parts[parts.length - 1] ?? "";
      if (!/^bw-backup-\d{8}-\d{6}\.(json|zip)$/.test(fileName)) {
        continue;
      }
      if (subfolder && !normalized.includes(`/${subfolder}/${fileName}`)) {
        continue;
      }
      const createdAtMs = item.startTime ? Date.parse(item.startTime) : Date.now();
      entries.push({
        idOrPath: String(item.id),
        fileName,
        createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
      });
    }
    return entries;
  }

  async deleteBackup(idOrPath: string): Promise<void> {
    const downloadId = Number(idOrPath);
    if (!Number.isFinite(downloadId)) {
      return;
    }

    await new Promise<void>((resolve) => {
      chrome.downloads.removeFile(downloadId, () => {
        // Ignore errors if the file was already moved/deleted by the user.
        void chrome.runtime.lastError;
        resolve();
      });
    });

    await new Promise<void>((resolve) => {
      chrome.downloads.erase({ id: downloadId }, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    });
  }

  private sanitizeSubfolder(targetPath: string): string {
    return (targetPath ?? "")
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "")
      .replace(/\.\./g, "");
  }

  private async toDownloadUrl(content: string | Blob): Promise<string> {
    if (typeof content === "string") {
      const bytes = new TextEncoder().encode(content);
      return `data:application/json;base64,${this.bytesToBase64(bytes)}`;
    }
    const bytes = new Uint8Array(await content.arrayBuffer());
    const mime = content.type || "application/zip";
    return `data:${mime};base64,${this.bytesToBase64(bytes)}`;
  }

  private bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...chunk);
    }
    return btoa(binary);
  }
}
