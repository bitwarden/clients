import { AutoBackupFileEntry, AutoBackupStorageAdapter } from "@bitwarden/vault-export-core";

export class DesktopAutoBackupStorageAdapter implements AutoBackupStorageAdapter {
  async saveBackup(fileName: string, content: string | Blob, targetPath: string): Promise<void> {
    const data =
      typeof content === "string" ? content : new Uint8Array(await content.arrayBuffer());
    await ipc.platform.autoBackup.saveFile({
      targetPath,
      fileName,
      data,
    });
  }

  async listBackups(targetPath: string): Promise<AutoBackupFileEntry[]> {
    return ipc.platform.autoBackup.listFiles(targetPath);
  }

  async deleteBackup(idOrPath: string): Promise<void> {
    await ipc.platform.autoBackup.deleteFile(idOrPath);
  }

  async pickTargetPath(): Promise<string | null> {
    return ipc.platform.autoBackup.pickFolder();
  }
}
