import { S3ProviderConfig } from "../../types/auto-backup.types";
import {
  AutoBackupFileEntry,
  AutoBackupStorageAdapter,
  AutoBackupStorageContext,
} from "../auto-backup-storage.abstraction";

export class S3AutoBackupStorageAdapter implements AutoBackupStorageAdapter {
  async saveBackup(
    fileName: string,
    content: string | Blob,
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<void> {
    const cfg = this.requireConfig(context);
    const key = this.buildObjectKey(cfg.prefix, fileName);
    const body =
      typeof content === "string"
        ? new TextEncoder().encode(content)
        : new Uint8Array(await content.arrayBuffer());
    const contentType = fileName.endsWith(".zip") ? "application/zip" : "application/json";

    const response = await this.signedFetch(cfg, "PUT", `/${cfg.bucket}/${key}`, "", body, {
      "content-type": contentType,
    });
    if (!response.ok) {
      throw new Error(`S3 upload failed (${response.status}): ${await response.text()}`);
    }
  }

  async listBackups(
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<AutoBackupFileEntry[]> {
    const cfg = this.requireConfig(context);
    const prefix = this.normalizePrefix(cfg.prefix);
    const query = `list-type=2&prefix=${encodeURIComponent(prefix)}`;
    const response = await this.signedFetch(cfg, "GET", `/${cfg.bucket}`, query, new Uint8Array(0));
    if (!response.ok) {
      throw new Error(`S3 list failed (${response.status}): ${await response.text()}`);
    }

    const xml = await response.text();
    const entries: AutoBackupFileEntry[] = [];
    const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
    let match: RegExpExecArray | null;
    while ((match = contentsRegex.exec(xml)) !== null) {
      const block = match[1];
      const keyMatch = /<Key>([^<]+)<\/Key>/.exec(block);
      const modifiedMatch = /<LastModified>([^<]+)<\/LastModified>/.exec(block);
      if (!keyMatch) {
        continue;
      }
      const key = keyMatch[1];
      const fileName = key.split("/").pop() ?? key;
      const createdAtMs = modifiedMatch ? Date.parse(modifiedMatch[1]) : Date.now();
      entries.push({
        idOrPath: key,
        fileName,
        createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
      });
    }
    return entries;
  }

  async deleteBackup(idOrPath: string, context?: AutoBackupStorageContext): Promise<void> {
    const cfg = this.requireConfig(context);
    const response = await this.signedFetch(
      cfg,
      "DELETE",
      `/${cfg.bucket}/${idOrPath}`,
      "",
      new Uint8Array(0),
    );
    if (!response.ok && response.status !== 404) {
      throw new Error(`S3 delete failed (${response.status}): ${await response.text()}`);
    }
  }

  private requireConfig(context?: AutoBackupStorageContext): S3ProviderConfig {
    const cfg = context?.providerSecrets?.s3;
    if (!cfg || !cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) {
      throw new Error("S3 configuration is incomplete.");
    }
    return cfg;
  }

  private normalizePrefix(prefix?: string): string {
    const trimmed = (prefix ?? "").trim().replace(/^\/+|\/+$/g, "");
    return trimmed ? `${trimmed}/` : "";
  }

  private buildObjectKey(prefix: string | undefined, fileName: string): string {
    return `${this.normalizePrefix(prefix)}${fileName}`;
  }

  private async signedFetch(
    cfg: S3ProviderConfig,
    method: string,
    rawPath: string,
    query: string,
    body: Uint8Array,
    extraHeaders: Record<string, string> = {},
  ): Promise<Response> {
    const baseUrl = cfg.endpoint.replace(/\/+$/, "");
    const url = new URL(`${baseUrl}${rawPath}${query ? `?${query}` : ""}`);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const region = cfg.region || "us-east-1";
    const service = "s3";

    const payloadHash = await this.sha256Hex(body);
    const headers: Record<string, string> = {
      host: url.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      ...extraHeaders,
    };

    const sortedKeys = Object.keys(headers)
      .map((k) => k.toLowerCase())
      .sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k].trim()}\n`).join("");
    const signedHeaders = sortedKeys.join(";");
    const canonicalUri = url.pathname
      .split("/")
      .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
      .join("/");
    const canonicalQuery = query.split("&").filter(Boolean).sort().join("&");

    const canonicalRequest = [
      method,
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const scope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      await this.sha256Hex(new TextEncoder().encode(canonicalRequest)),
    ].join("\n");

    const kDate = await this.hmac(
      new TextEncoder().encode(`AWS4${cfg.secretAccessKey}`),
      dateStamp,
    );
    const kRegion = await this.hmac(kDate, region);
    const kService = await this.hmac(kRegion, service);
    const kSigning = await this.hmac(kService, "aws4_request");
    const signature = this.toHex(await this.hmac(kSigning, stringToSign));

    headers.authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    delete headers.host;

    return fetch(url.toString(), {
      method,
      headers,
      body: method === "GET" || method === "DELETE" ? undefined : (body as BodyInit),
    });
  }

  private async sha256Hex(data: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", data as BufferSource);
    return this.toHex(new Uint8Array(digest));
  }

  private async hmac(key: Uint8Array, message: string): Promise<Uint8Array> {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      key as BufferSource,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = await crypto.subtle.sign(
      "HMAC",
      cryptoKey,
      new TextEncoder().encode(message) as BufferSource,
    );
    return new Uint8Array(sig);
  }

  private toHex(bytes: Uint8Array): string {
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
}
