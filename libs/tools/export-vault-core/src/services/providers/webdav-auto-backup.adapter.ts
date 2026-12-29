import { WebDavProviderConfig } from "../../types/auto-backup.types";
import {
  AutoBackupFileEntry,
  AutoBackupStorageAdapter,
  AutoBackupStorageContext,
} from "../auto-backup-storage.abstraction";

export class WebDavAutoBackupStorageAdapter implements AutoBackupStorageAdapter {
  async saveBackup(
    fileName: string,
    content: string | Blob,
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<void> {
    const cfg = this.requireConfig(context);
    const url = this.buildFileUrl(cfg, fileName);
    const body =
      typeof content === "string"
        ? new TextEncoder().encode(content)
        : new Uint8Array(await content.arrayBuffer());

    const response = await fetch(url, {
      method: "PUT",
      headers: {
        authorization: this.authHeader(cfg),
        "content-type": fileName.endsWith(".zip") ? "application/zip" : "application/json",
      },
      body: body as BodyInit,
    });
    if (!response.ok) {
      throw new Error(`WebDAV upload failed (${response.status}): ${await response.text()}`);
    }
  }

  async listBackups(
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<AutoBackupFileEntry[]> {
    const cfg = this.requireConfig(context);
    const dirUrl = this.buildDirUrl(cfg);
    const response = await fetch(dirUrl, {
      method: "PROPFIND",
      headers: {
        authorization: this.authHeader(cfg),
        depth: "1",
        "content-type": "application/xml; charset=utf-8",
      },
      body: `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:getlastmodified/></d:prop></d:propfind>`,
    });
    if (!response.ok) {
      throw new Error(`WebDAV list failed (${response.status}): ${await response.text()}`);
    }

    const xml = await response.text();
    const entries: AutoBackupFileEntry[] = [];
    const responseRegex = /<(?:\w+:)?response\b[^>]*>([\s\S]*?)<\/(?:\w+:)?response>/gi;
    let match: RegExpExecArray | null;
    while ((match = responseRegex.exec(xml)) !== null) {
      const block = match[1];
      const hrefMatch = /<(?:\w+:)?href\b[^>]*>([^<]+)<\/(?:\w+:)?href>/i.exec(block);
      const modifiedMatch =
        /<(?:\w+:)?getlastmodified\b[^>]*>([^<]+)<\/(?:\w+:)?getlastmodified>/i.exec(block);
      if (!hrefMatch) {
        continue;
      }
      const href = decodeURIComponent(hrefMatch[1].trim());
      if (href.endsWith("/")) {
        continue;
      }
      const fileName = href.split("/").pop() ?? href;
      const createdAtMs = modifiedMatch ? Date.parse(modifiedMatch[1].trim()) : Date.now();
      entries.push({
        idOrPath: fileName,
        fileName,
        createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
      });
    }
    return entries;
  }

  async deleteBackup(idOrPath: string, context?: AutoBackupStorageContext): Promise<void> {
    const cfg = this.requireConfig(context);
    const url = this.buildFileUrl(cfg, idOrPath);
    const response = await fetch(url, {
      method: "DELETE",
      headers: {
        authorization: this.authHeader(cfg),
      },
    });
    if (!response.ok && response.status !== 404) {
      throw new Error(`WebDAV delete failed (${response.status}): ${await response.text()}`);
    }
  }

  private requireConfig(context?: AutoBackupStorageContext): WebDavProviderConfig {
    const cfg = context?.providerSecrets?.webdav;
    if (!cfg || !cfg.url || !cfg.username || !cfg.password) {
      throw new Error("WebDAV configuration is incomplete.");
    }
    return cfg;
  }

  private authHeader(cfg: WebDavProviderConfig): string {
    const bytes = new TextEncoder().encode(`${cfg.username}:${cfg.password}`);
    let binary = "";
    for (const b of bytes) {
      binary += String.fromCharCode(b);
    }
    return `Basic ${btoa(binary)}`;
  }

  private buildDirUrl(cfg: WebDavProviderConfig): string {
    const base = cfg.url.replace(/\/+$/, "");
    const sub = (cfg.basePath ?? "").trim().replace(/^\/+|\/+$/g, "");
    return sub ? `${base}/${sub}/` : `${base}/`;
  }

  private buildFileUrl(cfg: WebDavProviderConfig, fileName: string): string {
    return `${this.buildDirUrl(cfg)}${encodeURIComponent(fileName)}`;
  }
}
