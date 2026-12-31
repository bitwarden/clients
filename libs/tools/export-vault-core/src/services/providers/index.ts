import { AutoBackupStorageRegistry } from "../auto-backup-storage.abstraction";

import { DropboxAutoBackupStorageAdapter } from "./dropbox-auto-backup.adapter";
import { GoogleDriveAutoBackupStorageAdapter } from "./google-drive-auto-backup.adapter";
import { S3AutoBackupStorageAdapter } from "./s3-auto-backup.adapter";
import { WebDavAutoBackupStorageAdapter } from "./webdav-auto-backup.adapter";

export * from "./dropbox-auto-backup.adapter";
export * from "./google-drive-auto-backup.adapter";
export * from "./s3-auto-backup.adapter";
export * from "./webdav-auto-backup.adapter";

export function registerRemoteAutoBackupAdapters(
  registry: AutoBackupStorageRegistry,
): AutoBackupStorageRegistry {
  return registry
    .register("s3", new S3AutoBackupStorageAdapter())
    .register("webdav", new WebDavAutoBackupStorageAdapter())
    .register("google_drive", new GoogleDriveAutoBackupStorageAdapter())
    .register("dropbox", new DropboxAutoBackupStorageAdapter());
}
