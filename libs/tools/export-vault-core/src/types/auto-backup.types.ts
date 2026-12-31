import { AUTO_BACKUP_DISK, UserKeyDefinition } from "@bitwarden/common/platform/state";

export type AutoBackupFormat = "encrypted_json" | "zip";
export type AutoBackupProviderType =
  "local" | "s3" | "webdav" | "google_drive" | "dropbox" | "sftp";

export interface S3ProviderConfig {
  endpoint: string;
  region: string;
  bucket: string;
  prefix?: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface WebDavProviderConfig {
  url: string;
  username: string;
  password: string;
  basePath?: string;
}

export interface GoogleDriveProviderConfig {
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  folderId?: string;
}

export interface DropboxProviderConfig {
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  folderPath?: string;
}

export interface SftpProviderConfig {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  remotePath: string;
}

export interface AutoBackupProviderSecrets {
  s3?: S3ProviderConfig;
  webdav?: WebDavProviderConfig;
  googleDrive?: GoogleDriveProviderConfig;
  dropbox?: DropboxProviderConfig;
  sftp?: SftpProviderConfig;
}

export interface AutoBackupConfig {
  enabled: boolean;
  provider: AutoBackupProviderType;
  intervalHours: number;
  retentionDays: number;
  format: AutoBackupFormat;
  targetPath: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export const DEFAULT_AUTO_BACKUP_CONFIG: AutoBackupConfig = {
  enabled: false,
  provider: "local",
  intervalHours: 24,
  retentionDays: 30,
  format: "encrypted_json",
  targetPath: "",
  lastRunAt: null,
  lastSuccessAt: null,
  lastError: null,
};

export const AUTO_BACKUP_CONFIG_KEY = new UserKeyDefinition<AutoBackupConfig>(
  AUTO_BACKUP_DISK,
  "config",
  {
    deserializer: (value) => ({
      ...DEFAULT_AUTO_BACKUP_CONFIG,
      ...(value ?? {}),
    }),
    clearOn: ["logout"],
  },
);

export const AUTO_BACKUP_PASSWORD_KEY = new UserKeyDefinition<string | null>(
  AUTO_BACKUP_DISK,
  "encryptedPassword",
  {
    deserializer: (value) => (typeof value === "string" ? value : null),
    clearOn: ["logout"],
  },
);

export const AUTO_BACKUP_PROVIDER_SECRETS_KEY = new UserKeyDefinition<string | null>(
  AUTO_BACKUP_DISK,
  "encryptedProviderSecrets",
  {
    deserializer: (value) => (typeof value === "string" ? value : null),
    clearOn: ["logout"],
  },
);
