// Polyfill Symbol.dispose for explicit resource management (used by SDK client)
if (!Symbol.dispose) {
  Object.defineProperty(Symbol, "dispose", { value: Symbol("Symbol.dispose") });
}

import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Subscription } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { ScheduledTaskNames, TaskSchedulerService } from "@bitwarden/common/platform/scheduling";
import {
  FakeAccountService,
  FakeStateProvider,
  mockAccountServiceWith,
} from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { KeyService } from "@bitwarden/key-management";

import {
  AUTO_BACKUP_CONFIG_KEY,
  AUTO_BACKUP_PASSWORD_KEY,
  DEFAULT_AUTO_BACKUP_CONFIG,
} from "../types/auto-backup.types";

import { AutoBackupStorageAdapter } from "./auto-backup-storage.abstraction";
import { AutoBackupService } from "./auto-backup.service";
import { VaultExportServiceAbstraction } from "./vault-export.service.abstraction";

describe("AutoBackupService", () => {
  const userId = "user-1" as UserId;
  let stateProvider: FakeStateProvider;
  let accountService: FakeAccountService;
  let keyService: MockProxy<KeyService>;
  let sdkService: MockProxy<SdkService>;
  let mockCrypto: {
    encrypt_with_local_user_data_key: jest.Mock;
    decrypt_with_local_user_data_key: jest.Mock;
  };
  let vaultExportService: MockProxy<VaultExportServiceAbstraction>;
  let taskSchedulerService: MockProxy<TaskSchedulerService>;
  let storageAdapter: MockProxy<AutoBackupStorageAdapter>;
  let logService: MockProxy<LogService>;
  let userKey$: BehaviorSubject<UserKey | null>;
  let service: AutoBackupService;

  beforeEach(() => {
    accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);
    keyService = mock<KeyService>();
    sdkService = mock<SdkService>();
    mockCrypto = {
      encrypt_with_local_user_data_key: jest.fn(),
      decrypt_with_local_user_data_key: jest.fn(),
    };
    const mockSdkClient = {
      take: () => ({
        value: { crypto: () => mockCrypto },
        [Symbol.dispose]: jest.fn(),
      }),
    };
    sdkService.userClient$.mockReturnValue(new BehaviorSubject(mockSdkClient as any));
    vaultExportService = mock<VaultExportServiceAbstraction>();
    taskSchedulerService = mock<TaskSchedulerService>();
    storageAdapter = mock<AutoBackupStorageAdapter>();
    logService = mock<LogService>();

    userKey$ = new BehaviorSubject<UserKey | null>({} as UserKey);
    keyService.userKey$.mockReturnValue(userKey$.asObservable());
    taskSchedulerService.setInterval.mockReturnValue(new Subscription());

    service = new AutoBackupService(
      stateProvider,
      accountService as unknown as AccountService,
      keyService,
      sdkService,
      vaultExportService,
      taskSchedulerService,
      storageAdapter,
      logService,
    );
  });

  it("skips backup when vault is locked", async () => {
    userKey$.next(null);

    const result = await service.runBackupNow(userId);

    expect(result).toEqual({ success: false, skipped: true });
    expect(vaultExportService.getExport).not.toHaveBeenCalled();
  });

  it("exports encrypted_json, saves backup, and prunes expired files", async () => {
    await stateProvider.getUser(userId, AUTO_BACKUP_CONFIG_KEY).update(() => ({
      ...DEFAULT_AUTO_BACKUP_CONFIG,
      enabled: true,
      format: "encrypted_json",
      targetPath: "/tmp/backups",
      retentionDays: 7,
    }));
    await stateProvider.getUser(userId, AUTO_BACKUP_PASSWORD_KEY).update(() => "2.iv|ct|mac");

    mockCrypto.decrypt_with_local_user_data_key.mockReturnValue("backup-secret");
    vaultExportService.getExport.mockResolvedValue({
      type: "text/plain",
      data: '{"encrypted":true}',
      fileName: "ignored.json",
    });
    const now = Date.now();
    storageAdapter.listBackups.mockResolvedValue([
      {
        idOrPath: "/tmp/backups/bw-backup-20200101-000000.json",
        fileName: "bw-backup-20200101-000000.json",
        createdAtMs: now - 10 * 24 * 60 * 60 * 1000,
      },
      {
        idOrPath: "/tmp/backups/bw-backup-20261228-000000.json",
        fileName: "bw-backup-20261228-000000.json",
        createdAtMs: now - 1 * 24 * 60 * 60 * 1000,
      },
      {
        idOrPath: "/tmp/backups/unrelated.txt",
        fileName: "unrelated.txt",
        createdAtMs: now - 30 * 24 * 60 * 60 * 1000,
      },
    ]);

    const result = await service.runBackupNow(userId);

    expect(result.success).toBe(true);
    expect(result.fileName).toMatch(/^bw-backup-\d{8}-\d{6}\.json$/);
    expect(result.prunedCount).toBe(1);
    expect(mockCrypto.decrypt_with_local_user_data_key).toHaveBeenCalledWith("2.iv|ct|mac");
    expect(vaultExportService.getExport).toHaveBeenCalledWith(
      userId,
      "encrypted_json",
      "backup-secret",
    );
    expect(storageAdapter.saveBackup).toHaveBeenCalledWith(
      result.fileName,
      '{"encrypted":true}',
      "/tmp/backups",
      expect.objectContaining({ targetPath: "/tmp/backups" }),
    );
    expect(storageAdapter.deleteBackup).toHaveBeenCalledTimes(1);
    expect(storageAdapter.deleteBackup).toHaveBeenCalledWith(
      "/tmp/backups/bw-backup-20200101-000000.json",
      expect.objectContaining({ targetPath: "/tmp/backups" }),
    );
  });

  it("routes backup to configured remote provider with decrypted secrets", async () => {
    const { AutoBackupStorageRegistry } = await import("./auto-backup-storage.abstraction");
    const s3Adapter = mock<AutoBackupStorageAdapter>();
    s3Adapter.listBackups.mockResolvedValue([]);
    const registry = new AutoBackupStorageRegistry()
      .register("local", storageAdapter)
      .register("s3", s3Adapter);

    const multiService = new AutoBackupService(
      stateProvider,
      accountService as unknown as AccountService,
      keyService,
      sdkService,
      vaultExportService,
      taskSchedulerService,
      registry,
      logService,
    );

    await stateProvider.getUser(userId, AUTO_BACKUP_CONFIG_KEY).update(() => ({
      ...DEFAULT_AUTO_BACKUP_CONFIG,
      enabled: true,
      provider: "s3",
      format: "zip",
    }));
    mockCrypto.encrypt_with_local_user_data_key.mockReturnValue("2.iv|secrets|mac");
    mockCrypto.decrypt_with_local_user_data_key.mockReturnValue(
      JSON.stringify({
        s3: {
          endpoint: "https://s3.example.com",
          region: "us-east-1",
          bucket: "bw-backups",
          accessKeyId: "AKIA",
          secretAccessKey: "SECRET",
        },
      }),
    );
    await multiService.setProviderSecrets(userId, {
      s3: {
        endpoint: "https://s3.example.com",
        region: "us-east-1",
        bucket: "bw-backups",
        accessKeyId: "AKIA",
        secretAccessKey: "SECRET",
      },
    });
    vaultExportService.getExport.mockResolvedValue({
      type: "application/zip",
      data: new Blob(["zip"]),
      fileName: "ignored.zip",
    });

    const result = await multiService.runBackupNow(userId);

    expect(result.success).toBe(true);
    expect(multiService.supportedProviders()).toEqual(["local", "s3"]);
    expect(s3Adapter.saveBackup).toHaveBeenCalledWith(
      expect.stringMatching(/^bw-backup-\d{8}-\d{6}\.zip$/),
      expect.any(Blob),
      "",
      expect.objectContaining({
        providerSecrets: expect.objectContaining({
          s3: expect.objectContaining({ bucket: "bw-backups" }),
        }),
      }),
    );
    expect(storageAdapter.saveBackup).not.toHaveBeenCalled();
  });

  it("records lastError when export fails", async () => {
    await stateProvider.getUser(userId, AUTO_BACKUP_CONFIG_KEY).update(() => ({
      ...DEFAULT_AUTO_BACKUP_CONFIG,
      format: "encrypted_json",
    }));

    const result = await service.runBackupNow(userId);

    expect(result.success).toBe(false);
    expect(result.error).toContain("Backup password is required");
  });

  it("schedules interval when enabled via init()", async () => {
    await stateProvider.getUser(userId, AUTO_BACKUP_CONFIG_KEY).update(() => ({
      ...DEFAULT_AUTO_BACKUP_CONFIG,
      enabled: true,
      intervalHours: 12,
    }));

    service.init();

    expect(taskSchedulerService.registerTaskHandler).toHaveBeenCalledWith(
      ScheduledTaskNames.autoBackupInterval,
      expect.any(Function),
    );
    expect(taskSchedulerService.setInterval).toHaveBeenCalledWith(
      ScheduledTaskNames.autoBackupInterval,
      12 * 60 * 60 * 1000,
      12 * 60 * 60 * 1000,
    );
    service.destroy();
  });
});
