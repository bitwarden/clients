import {
  AutoBackupFileEntry,
  AutoBackupStorageAdapter,
  AutoBackupStorageContext,
  SftpProviderConfig,
} from "@bitwarden/vault-export-core";

export class SftpAutoBackupStorageAdapter implements AutoBackupStorageAdapter {
  async saveBackup(
    fileName: string,
    content: string | Blob,
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<void> {
    const config = this.requireConfig(context);
    const data =
      typeof content === "string" ? content : new Uint8Array(await content.arrayBuffer());
    await ipc.platform.autoBackup.sftpSave({ config, fileName, data });
  }

  async listBackups(
    _targetPath: string,
    context?: AutoBackupStorageContext,
  ): Promise<AutoBackupFileEntry[]> {
    const config = this.requireConfig(context);
    return ipc.platform.autoBackup.sftpList(config);
  }

  async deleteBackup(idOrPath: string, context?: AutoBackupStorageContext): Promise<void> {
    const config = this.requireConfig(context);
    await ipc.platform.autoBackup.sftpDelete({ config, filePath: idOrPath });
  }

  private requireConfig(context?: AutoBackupStorageContext): SftpProviderConfig {
    const cfg = context?.providerSecrets?.sftp;
    if (!cfg || !cfg.host || !cfg.username || !cfg.remotePath) {
      throw new Error("SFTP configuration is incomplete.");
    }
    return cfg;
  }
}
