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

    const response = await this.authorizedFetch(
      cfg,
      "https://content.dropboxapi.com/2/files/upload",
      {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "dropbox-api-arg": JSON.stringify({
            path,
            mode: "add",
            autorename: true,
            mute: true,
          }),
        },
        body: body as BodyInit,
      },
    );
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

    const response = await this.authorizedFetch(
      cfg,
      "https://api.dropboxapi.com/2/files/list_folder",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          path: folderPath,
          recursive: false,
        }),
      },
    );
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
    const response = await this.authorizedFetch(
      cfg,
      "https://api.dropboxapi.com/2/files/delete_v2",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ path: idOrPath }),
      },
    );
    if (!response.ok) {
      throw new Error(`Dropbox delete failed (${response.status}): ${await response.text()}`);
    }
  }

  private requireConfig(context?: AutoBackupStorageContext): DropboxProviderConfig {
    const cfg = context?.providerSecrets?.dropbox;
    const hasAccessToken = Boolean(cfg?.accessToken);
    const hasRefresh = Boolean(cfg?.refreshToken && cfg?.clientId);
    const hasValidCredentials = hasAccessToken || hasRefresh;
    if (!cfg || !hasValidCredentials) {
      throw new Error(
        "Dropbox requires an access token or refresh token with OAuth app key (client ID).",
      );
    }
    return cfg;
  }

  private async authorizedFetch(
    cfg: DropboxProviderConfig,
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    let token = cfg.accessToken?.trim();
    if (!token) {
      token = await this.refreshAccessToken(cfg);
    }
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${token}`);
    const response = await fetch(url, { ...init, headers });
    if (response.status === 401 && cfg.refreshToken && cfg.clientId) {
      const refreshed = await this.refreshAccessToken(cfg);
      const retryHeaders = new Headers(init.headers);
      retryHeaders.set("authorization", `Bearer ${refreshed}`);
      return fetch(url, { ...init, headers: retryHeaders });
    }
    return response;
  }

  private async refreshAccessToken(cfg: DropboxProviderConfig): Promise<string> {
    if (!cfg.refreshToken || !cfg.clientId) {
      throw new Error("Dropbox refresh token and client ID are required to refresh auth.");
    }
    const params = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: cfg.refreshToken,
      client_id: cfg.clientId,
    });
    if (cfg.clientSecret) {
      params.set("client_secret", cfg.clientSecret);
    }
    const response = await fetch("https://api.dropboxapi.com/oauth2/token", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });
    if (!response.ok) {
      throw new Error(
        `Dropbox token refresh failed (${response.status}): ${await response.text()}`,
      );
    }
    const data = (await response.json()) as { access_token?: string };
    if (!data.access_token) {
      throw new Error("Dropbox token refresh response did not include an access_token.");
    }
    return data.access_token;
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
