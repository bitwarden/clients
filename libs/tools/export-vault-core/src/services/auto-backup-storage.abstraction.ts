import { AutoBackupProviderSecrets, AutoBackupProviderType } from "../types/auto-backup.types";

export interface AutoBackupFileEntry {
  idOrPath: string;
  fileName: string;
  createdAtMs: number;
}

export interface AutoBackupStorageContext {
  targetPath: string;
  providerSecrets: AutoBackupProviderSecrets;
}

export abstract class AutoBackupStorageAdapter {
  abstract saveBackup(
    fileName: string,
    content: string | Blob,
    targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<void>;

  abstract listBackups(
    targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<AutoBackupFileEntry[]>;

  abstract deleteBackup(idOrPath: string, context?: AutoBackupStorageContext): Promise<void>;

  pickTargetPath?(): Promise<string | null>;
}

export class AutoBackupStorageRegistry {
  private readonly adapters = new Map<AutoBackupProviderType, AutoBackupStorageAdapter>();

  register(provider: AutoBackupProviderType, adapter: AutoBackupStorageAdapter): this {
    this.adapters.set(provider, adapter);
    return this;
  }

  has(provider: AutoBackupProviderType): boolean {
    return this.adapters.has(provider);
  }

  listSupportedProviders(): AutoBackupProviderType[] {
    return Array.from(this.adapters.keys());
  }

  get(provider: AutoBackupProviderType): AutoBackupStorageAdapter {
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      throw new Error(`Backup storage provider "${provider}" is not supported on this client.`);
    }
    return adapter;
  }
}
