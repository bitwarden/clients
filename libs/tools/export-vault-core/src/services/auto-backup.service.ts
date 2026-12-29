import { combineLatest, firstValueFrom, map, Observable, of, Subscription, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { ScheduledTaskNames, TaskSchedulerService } from "@bitwarden/common/platform/scheduling";
import { StateProvider } from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { KeyService } from "@bitwarden/key-management";

import {
  AUTO_BACKUP_CONFIG_KEY,
  AUTO_BACKUP_PASSWORD_KEY,
  AUTO_BACKUP_PROVIDER_SECRETS_KEY,
  AutoBackupConfig,
  AutoBackupProviderSecrets,
  AutoBackupProviderType,
  DEFAULT_AUTO_BACKUP_CONFIG,
} from "../types/auto-backup.types";

import {
  AutoBackupStorageAdapter,
  AutoBackupStorageContext,
  AutoBackupStorageRegistry,
} from "./auto-backup-storage.abstraction";
import { VaultExportServiceAbstraction } from "./vault-export.service.abstraction";

const BACKUP_FILE_PATTERN = /^bw-backup-\d{8}-\d{6}\.(json|zip)$/;
const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export interface AutoBackupResult {
  success: boolean;
  skipped?: boolean;
  fileName?: string;
  prunedCount?: number;
  error?: string;
}

export class AutoBackupService {
  private scheduleSub?: Subscription;
  private activeConfigSub?: Subscription;
  private running = false;
  private readonly registry: AutoBackupStorageRegistry;

  constructor(
    private readonly stateProvider: StateProvider,
    private readonly accountService: AccountService,
    private readonly keyService: KeyService,
    private readonly sdkService: SdkService,
    private readonly vaultExportService: VaultExportServiceAbstraction,
    private readonly taskSchedulerService: TaskSchedulerService,
    storage: AutoBackupStorageAdapter | AutoBackupStorageRegistry,
    private readonly logService: LogService,
  ) {
    this.registry =
      storage instanceof AutoBackupStorageRegistry
        ? storage
        : new AutoBackupStorageRegistry().register("local", storage);
  }

  supportedProviders(): AutoBackupProviderType[] {
    return this.registry.listSupportedProviders();
  }

  init(): void {
    this.taskSchedulerService.registerTaskHandler(ScheduledTaskNames.autoBackupInterval, () => {
      void this.runBackupNow();
    });

    this.activeConfigSub?.unsubscribe();
    this.activeConfigSub = this.accountService.activeAccount$
      .pipe(
        switchMap((account) =>
          account ? combineLatest([of(account.id), this.config$(account.id)]) : of(null),
        ),
      )
      .subscribe((entry) => {
        this.applySchedule(entry?.[1] ?? null);
      });
  }

  destroy(): void {
    this.activeConfigSub?.unsubscribe();
    this.scheduleSub?.unsubscribe();
  }

  config$(userId: UserId): Observable<AutoBackupConfig> {
    return this.stateProvider
      .getUser(userId, AUTO_BACKUP_CONFIG_KEY)
      .state$.pipe(map((config) => ({ ...DEFAULT_AUTO_BACKUP_CONFIG, ...(config ?? {}) })));
  }

  hasBackupPassword$(userId: UserId): Observable<boolean> {
    return this.stateProvider
      .getUser(userId, AUTO_BACKUP_PASSWORD_KEY)
      .state$.pipe(map((encrypted) => typeof encrypted === "string" && encrypted.length > 0));
  }

  async updateConfig(userId: UserId, patch: Partial<AutoBackupConfig>): Promise<void> {
    await this.stateProvider.getUser(userId, AUTO_BACKUP_CONFIG_KEY).update((current) => ({
      ...DEFAULT_AUTO_BACKUP_CONFIG,
      ...(current ?? {}),
      ...patch,
    }));
  }

  async setBackupPassword(userId: UserId, password: string): Promise<void> {
    const trimmed = password ?? "";
    if (trimmed.length === 0) {
      await this.stateProvider.getUser(userId, AUTO_BACKUP_PASSWORD_KEY).update(() => null);
      return;
    }

    const userKey = await firstValueFrom(this.keyService.userKey$(userId));
    if (!userKey) {
      throw new Error("Vault must be unlocked to set a backup password.");
    }

    const encrypted = await this.sdkEncryptString(userId, trimmed);
    await this.stateProvider
      .getUser(userId, AUTO_BACKUP_PASSWORD_KEY)
      .update(() => encrypted ?? null);
  }

  async setProviderSecrets(userId: UserId, secrets: AutoBackupProviderSecrets): Promise<void> {
    const userKey = await firstValueFrom(this.keyService.userKey$(userId));
    if (!userKey) {
      throw new Error("Vault must be unlocked to save provider credentials.");
    }
    const existing = await this.getProviderSecrets(userId, userKey);
    const merged: AutoBackupProviderSecrets = { ...existing, ...secrets };
    const encrypted = await this.sdkEncryptString(userId, JSON.stringify(merged));
    await this.stateProvider
      .getUser(userId, AUTO_BACKUP_PROVIDER_SECRETS_KEY)
      .update(() => encrypted ?? null);
  }

  async getProviderSecrets(
    userId: UserId,
    providedUserKey?: NonNullable<Awaited<ReturnType<typeof firstValueFrom<any>>>>,
  ): Promise<AutoBackupProviderSecrets> {
    const userKey = providedUserKey ?? (await firstValueFrom(this.keyService.userKey$(userId)));
    if (!userKey) {
      return {};
    }
    const encrypted = await firstValueFrom(
      this.stateProvider.getUser(userId, AUTO_BACKUP_PROVIDER_SECRETS_KEY).state$,
    );
    if (!encrypted) {
      return {};
    }
    const json = await this.sdkDecryptString(userId, encrypted);
    if (!json) {
      return {};
    }
    return JSON.parse(json) as AutoBackupProviderSecrets;
  }

  async pickTargetPath(): Promise<string | null> {
    const localAdapter = this.registry.has("local") ? this.registry.get("local") : null;
    if (!localAdapter?.pickTargetPath) {
      return null;
    }
    return localAdapter.pickTargetPath();
  }

  async runBackupNow(userId?: UserId): Promise<AutoBackupResult> {
    if (this.running) {
      return { success: false, skipped: true };
    }
    this.running = true;

    try {
      const targetUserId = userId ?? (await firstValueFrom(this.accountService.activeAccount$))?.id;
      if (!targetUserId) {
        return { success: false, skipped: true };
      }

      const userKey = await firstValueFrom(this.keyService.userKey$(targetUserId));
      if (!userKey) {
        this.logService.debug("AutoBackup skipped: vault is locked.");
        return { success: false, skipped: true };
      }

      const config = await firstValueFrom(this.config$(targetUserId));
      const nowIso = new Date().toISOString();

      try {
        let password = "";
        if (config.format === "encrypted_json") {
          const encryptedPassword = await firstValueFrom(
            this.stateProvider.getUser(targetUserId, AUTO_BACKUP_PASSWORD_KEY).state$,
          );
          if (!encryptedPassword) {
            throw new Error("Backup password is required for encrypted JSON backups.");
          }
          password = await this.sdkDecryptString(targetUserId, encryptedPassword);
          if (!password) {
            throw new Error("Backup password could not be decrypted.");
          }
        }

        const exported = await this.vaultExportService.getExport(
          targetUserId,
          config.format,
          password,
        );
        const fileName = this.buildBackupFileName(config.format);
        const provider = config.provider ?? "local";
        const adapter = this.registry.get(provider);
        const providerSecrets =
          provider === "local" ? {} : await this.getProviderSecrets(targetUserId, userKey);
        const context: AutoBackupStorageContext = {
          targetPath: config.targetPath,
          providerSecrets,
        };

        await adapter.saveBackup(fileName, exported.data, config.targetPath, context);
        const prunedCount = await this.pruneExpiredBackups(
          config.targetPath,
          config.retentionDays,
          Date.now(),
          provider,
          context,
        );

        await this.updateConfig(targetUserId, {
          lastRunAt: nowIso,
          lastSuccessAt: nowIso,
          lastError: null,
        });

        return { success: true, fileName, prunedCount };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logService.error(`AutoBackup failed: ${message}`);
        await this.updateConfig(targetUserId, {
          lastRunAt: nowIso,
          lastError: message,
        });
        return { success: false, error: message };
      }
    } finally {
      this.running = false;
    }
  }

  async pruneExpiredBackups(
    targetPath: string,
    retentionDays: number,
    nowMs = Date.now(),
    provider: AutoBackupProviderType = "local",
    context?: AutoBackupStorageContext,
  ): Promise<number> {
    if (retentionDays <= 0) {
      return 0;
    }

    const adapter = this.registry.get(provider);
    const entries = await adapter.listBackups(targetPath, context);
    const maxAgeMs = retentionDays * MS_PER_DAY;
    let deleted = 0;

    for (const entry of entries) {
      if (!BACKUP_FILE_PATTERN.test(entry.fileName)) {
        continue;
      }
      if (nowMs - entry.createdAtMs > maxAgeMs) {
        await adapter.deleteBackup(entry.idOrPath, context);
        deleted++;
      }
    }

    return deleted;
  }

  private applySchedule(config: AutoBackupConfig | null): void {
    this.scheduleSub?.unsubscribe();
    this.scheduleSub = undefined;

    if (!config || !config.enabled) {
      return;
    }

    const intervalHours = Math.max(1, config.intervalHours || 24);
    const intervalMs = intervalHours * MS_PER_HOUR;
    this.scheduleSub = this.taskSchedulerService.setInterval(
      ScheduledTaskNames.autoBackupInterval,
      intervalMs,
      intervalMs,
    );
  }

  private buildBackupFileName(format: AutoBackupConfig["format"], now = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    const datePart = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}`;
    const timePart = `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
    const ext = format === "zip" ? "zip" : "json";
    return `bw-backup-${datePart}-${timePart}.${ext}`;
  }

  private async sdkEncryptString(userId: UserId, plaintext: string): Promise<string> {
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        map((sdk) => {
          if (!sdk) {
            throw new Error("SDK client is not available.");
          }
          using ref = sdk.take();
          return ref.value.crypto().encrypt_with_local_user_data_key(plaintext);
        }),
      ),
    );
  }

  private async sdkDecryptString(userId: UserId, ciphertext: string): Promise<string> {
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        map((sdk) => {
          if (!sdk) {
            throw new Error("SDK client is not available.");
          }
          using ref = sdk.take();
          return ref.value.crypto().decrypt_with_local_user_data_key(ciphertext);
        }),
      ),
    );
  }
}
