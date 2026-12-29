import { DropboxProviderConfig } from "../../types/auto-backup.types";
import {
  AutoBackupFileEntry,
  AutoBackupStorageAdapter,
  AutoBackupStorageContext,
} from "../auto-backup-storage.abstraction";

export class DropboxAutoBackupStorageAdapter implements AutoBackupStorageAdapter {
  async saveBackup(
    fileName: string,
    content: string | Blob,
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<void> {
    const cfg = this.requireConfig(context);
    const path = this.buildPath(cfg.folderPath, fileName);
    const body =
      typeof content === "string"
        ? new TextEncoder().encode(content)
        : new Uint8Array(await content.arrayBuffer());

    const response = await fetch("https://content.dropboxapi.com/2/files/upload", {
      method: "POST",
      headers: {
        authorization: `Bearer ${cfg.accessToken}`,
        "content-type": "application/octet-stream",
        "dropbox-api-arg": JSON.stringify({
          path,
          mode: "add",
          autorename: true,
          mute: true,
        }),
      },
      body: body as BodyInit,
    });
    if (!response.ok) {
      throw new Error(`Dropbox upload failed (${response.status}): ${await response.text()}`);
    }
  }

  async listBackups(
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<AutoBackupFileEntry[]> {
    const cfg = this.requireConfig(context);
    const folderPath = this.normalizeFolder(cfg.folderPath);

    const response = await fetch("https://api.dropboxapi.com/2/files/list_folder", {
      method: "POST",
      headers: {
        authorization: `Bearer ${cfg.accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        path: folderPath,
        recursive: false,
      }),
    });
    if (!response.ok) {
      throw new Error(`Dropbox list failed (${response.status}): ${await response.text()}`);
    }

    const data = (await response.json()) as {
      entries?: Array<{
        ".tag": string;
        name: string;
        path_lower?: string;
        server_modified?: string;
      }>;
    };

    return (data.entries ?? [])
      .filter((e) => e[".tag"] === "file" && e.path_lower)
      .map((e) => ({
        idOrPath: e.path_lower!,
        fileName: e.name,
        createdAtMs: e.server_modified ? Date.parse(e.server_modified) : Date.now(),
      }));
  }

  async deleteBackup(idOrPath: string, context?: AutoBackupStorageContext): Promise<void> {
    const cfg = this.requireConfig(context);
    const response = await fetch("https://api.dropboxapi.com/2/files/delete_v2", {
      method: "POST",
      headers: {
        authorization: `Bearer ${cfg.accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ path: idOrPath }),
    });
    if (!response.ok) {
      throw new Error(`Dropbox delete failed (${response.status}): ${await response.text()}`);
    }
  }

  private requireConfig(context?: AutoBackupStorageContext): DropboxProviderConfig {
    const cfg = context?.providerSecrets?.dropbox;
    if (!cfg || !cfg.accessToken) {
      throw new Error("Dropbox access token is required.");
    }
    return cfg;
  }

  private normalizeFolder(folderPath?: string): string {
    const trimmed = (folderPath ?? "").trim().replace(/\/+$/, "");
    if (!trimmed) {
      return "";
    }
    return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  }

  private buildPath(folderPath: string | undefined, fileName: string): string {
    const folder = this.normalizeFolder(folderPath);
    return `${folder}/${fileName}`;
  }
}
