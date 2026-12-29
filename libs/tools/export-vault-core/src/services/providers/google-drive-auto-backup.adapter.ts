import { GoogleDriveProviderConfig } from "../../types/auto-backup.types";
import {
  AutoBackupFileEntry,
  AutoBackupStorageAdapter,
  AutoBackupStorageContext,
} from "../auto-backup-storage.abstraction";

export class GoogleDriveAutoBackupStorageAdapter implements AutoBackupStorageAdapter {
  async saveBackup(
    fileName: string,
    content: string | Blob,
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<void> {
    const cfg = this.requireConfig(context);
    const mimeType = fileName.endsWith(".zip") ? "application/zip" : "application/json";
    const metadata: Record<string, unknown> = { name: fileName, mimeType };
    if (cfg.folderId?.trim()) {
      metadata.parents = [cfg.folderId.trim()];
    }

    const boundary = `bw_backup_${Date.now()}`;
    const payloadBytes =
      typeof content === "string"
        ? new TextEncoder().encode(content)
        : new Uint8Array(await content.arrayBuffer());

    const preamble = new TextEncoder().encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
        metadata,
      )}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    );
    const epilogue = new TextEncoder().encode(`\r\n--${boundary}--`);

    const body = new Uint8Array(preamble.length + payloadBytes.length + epilogue.length);
    body.set(preamble, 0);
    body.set(payloadBytes, preamble.length);
    body.set(epilogue, preamble.length + payloadBytes.length);

    const response = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${cfg.accessToken}`,
          "content-type": `multipart/related; boundary=${boundary}`,
        },
        body: body as BodyInit,
      },
    );
    if (!response.ok) {
      throw new Error(`Google Drive upload failed (${response.status}): ${await response.text()}`);
    }
  }

  async listBackups(
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<AutoBackupFileEntry[]> {
    const cfg = this.requireConfig(context);
    const qParts = ["trashed = false", "name contains 'bw-backup-'"];
    if (cfg.folderId?.trim()) {
      qParts.push(`'${cfg.folderId.trim().replace(/'/g, "\\'")}' in parents`);
    }
    const params = new URLSearchParams({
      q: qParts.join(" and "),
      fields: "files(id,name,createdTime)",
      pageSize: "200",
    });

    const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      method: "GET",
      headers: {
        authorization: `Bearer ${cfg.accessToken}`,
      },
    });
    if (!response.ok) {
      throw new Error(`Google Drive list failed (${response.status}): ${await response.text()}`);
    }

    const data = (await response.json()) as {
      files?: Array<{ id: string; name: string; createdTime?: string }>;
    };
    return (data.files ?? []).map((f) => ({
      idOrPath: f.id,
      fileName: f.name,
      createdAtMs: f.createdTime ? Date.parse(f.createdTime) : Date.now(),
    }));
  }

  async deleteBackup(idOrPath: string, context?: AutoBackupStorageContext): Promise<void> {
    const cfg = this.requireConfig(context);
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(idOrPath)}`,
      {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${cfg.accessToken}`,
        },
      },
    );
    if (!response.ok && response.status !== 404) {
      throw new Error(`Google Drive delete failed (${response.status}): ${await response.text()}`);
    }
  }

  private requireConfig(context?: AutoBackupStorageContext): GoogleDriveProviderConfig {
    const cfg = context?.providerSecrets?.googleDrive;
    if (!cfg || !cfg.accessToken) {
      throw new Error("Google Drive access token is required.");
    }
    return cfg;
  }
}
