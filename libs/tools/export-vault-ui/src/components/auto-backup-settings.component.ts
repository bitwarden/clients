import { CommonModule } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, filter, firstValueFrom, from, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserId } from "@bitwarden/common/types/guid";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  CheckboxModule,
  FormFieldModule,
  SelectModule,
  ToastService,
} from "@bitwarden/components";
import {
  AutoBackupFormat,
  AutoBackupProviderSecrets,
  AutoBackupProviderType,
  AutoBackupService,
  DEFAULT_AUTO_BACKUP_CONFIG,
} from "@bitwarden/vault-export-core";

const PROVIDER_LABELS: Record<AutoBackupProviderType, string> = {
  local: "Local folder / Downloads",
  s3: "S3-compatible (AWS S3, R2, B2, MinIO)",
  webdav: "WebDAV (Nextcloud, ownCloud, NAS)",
  google_drive: "Google Drive",
  dropbox: "Dropbox",
  sftp: "SFTP (SSH)",
};

@Component({
  selector: "tools-auto-backup-settings",
  templateUrl: "auto-backup-settings.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    CheckboxModule,
    FormFieldModule,
    SelectModule,
    ButtonModule,
    CalloutModule,
    AsyncActionsModule,
  ],
})
export class AutoBackupSettingsComponent implements OnInit {
  readonly canPickFolder = input<boolean>(false);
  readonly targetPathLabel = input<string>("Backup folder");
  readonly targetPathPlaceholder = input<string>("Default (Documents/Bitwarden Backups)");

  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly accountService = inject(AccountService);
  private readonly autoBackupService = inject(AutoBackupService);
  private readonly toastService = inject(ToastService);

  protected readonly hasStoredPassword = signal(false);
  protected readonly lastRunAt = signal<string | null>(null);
  protected readonly lastSuccessAt = signal<string | null>(null);
  protected readonly lastError = signal<string | null>(null);
  private readonly activeUserId = signal<UserId | null>(null);

  protected readonly providerOptions: Array<{ name: string; value: AutoBackupProviderType }> =
    this.autoBackupService.supportedProviders().map((p) => ({
      name: PROVIDER_LABELS[p] ?? p,
      value: p,
    }));

  protected readonly intervalOptions = [
    { name: "Every 6 hours", value: 6 },
    { name: "Every 12 hours", value: 12 },
    { name: "Every 24 hours (daily)", value: 24 },
    { name: "Every 7 days (weekly)", value: 168 },
  ];

  protected readonly formatOptions: Array<{ name: string; value: AutoBackupFormat }> = [
    { name: ".json (Password-protected, recommended)", value: "encrypted_json" },
    { name: ".zip (Includes attachments, unencrypted)", value: "zip" },
  ];

  protected readonly form = this.fb.nonNullable.group({
    enabled: [DEFAULT_AUTO_BACKUP_CONFIG.enabled],
    provider: [DEFAULT_AUTO_BACKUP_CONFIG.provider as AutoBackupProviderType],
    intervalHours: [DEFAULT_AUTO_BACKUP_CONFIG.intervalHours],
    retentionDays: [DEFAULT_AUTO_BACKUP_CONFIG.retentionDays],
    format: [DEFAULT_AUTO_BACKUP_CONFIG.format as AutoBackupFormat],
    targetPath: [DEFAULT_AUTO_BACKUP_CONFIG.targetPath],
    backupPassword: [""],
    // S3
    s3Endpoint: [""],
    s3Region: ["us-east-1"],
    s3Bucket: [""],
    s3Prefix: [""],
    s3AccessKeyId: [""],
    s3SecretAccessKey: [""],
    // WebDAV
    webdavUrl: [""],
    webdavUsername: [""],
    webdavPassword: [""],
    webdavBasePath: [""],
    // Google Drive
    googleDriveAccessToken: [""],
    googleDriveFolderId: [""],
    // Dropbox
    dropboxAccessToken: [""],
    dropboxFolderPath: [""],
    // SFTP
    sftpHost: [""],
    sftpPort: [22],
    sftpUsername: [""],
    sftpPrivateKey: [""],
    sftpRemotePath: [""],
  });

  ngOnInit(): void {
    this.accountService.activeAccount$
      .pipe(
        filter((account) => account != null),
        switchMap((account) => {
          this.activeUserId.set(account.id);
          return combineLatest([
            this.autoBackupService.config$(account.id),
            this.autoBackupService.hasBackupPassword$(account.id),
            from(this.autoBackupService.getProviderSecrets(account.id)),
          ]);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(([config, hasPassword, secrets]) => {
        this.hasStoredPassword.set(hasPassword);
        this.lastRunAt.set(config.lastRunAt);
        this.lastSuccessAt.set(config.lastSuccessAt);
        this.lastError.set(config.lastError);
        this.form.patchValue(
          {
            enabled: config.enabled,
            provider: config.provider ?? "local",
            intervalHours: config.intervalHours,
            retentionDays: config.retentionDays,
            format: config.format,
            targetPath: config.targetPath,
            s3Endpoint: secrets.s3?.endpoint ?? "",
            s3Region: secrets.s3?.region ?? "us-east-1",
            s3Bucket: secrets.s3?.bucket ?? "",
            s3Prefix: secrets.s3?.prefix ?? "",
            s3AccessKeyId: secrets.s3?.accessKeyId ?? "",
            s3SecretAccessKey: secrets.s3?.secretAccessKey ?? "",
            webdavUrl: secrets.webdav?.url ?? "",
            webdavUsername: secrets.webdav?.username ?? "",
            webdavPassword: secrets.webdav?.password ?? "",
            webdavBasePath: secrets.webdav?.basePath ?? "",
            googleDriveAccessToken: secrets.googleDrive?.accessToken ?? "",
            googleDriveFolderId: secrets.googleDrive?.folderId ?? "",
            dropboxAccessToken: secrets.dropbox?.accessToken ?? "",
            dropboxFolderPath: secrets.dropbox?.folderPath ?? "",
            sftpHost: secrets.sftp?.host ?? "",
            sftpPort: secrets.sftp?.port ?? 22,
            sftpUsername: secrets.sftp?.username ?? "",
            sftpPrivateKey: secrets.sftp?.privateKey ?? "",
            sftpRemotePath: secrets.sftp?.remotePath ?? "",
          },
          { emitEvent: false },
        );
      });
  }

  protected async browseFolder(): Promise<void> {
    const picked = await this.autoBackupService.pickTargetPath();
    if (picked) {
      this.form.controls.targetPath.setValue(picked);
    }
  }

  protected readonly save = async (): Promise<void> => {
    const userId =
      this.activeUserId() ?? (await firstValueFrom(this.accountService.activeAccount$))?.id;
    if (!userId) {
      return;
    }

    const raw = this.form.getRawValue();
    const retentionDays = Math.max(0, Number(raw.retentionDays) || 0);

    await this.autoBackupService.updateConfig(userId, {
      enabled: raw.enabled,
      provider: raw.provider,
      intervalHours: Number(raw.intervalHours) || 24,
      retentionDays,
      format: raw.format,
      targetPath: raw.targetPath.trim(),
    });

    const providerSecrets: AutoBackupProviderSecrets = {
      s3: {
        endpoint: raw.s3Endpoint.trim(),
        region: raw.s3Region.trim() || "us-east-1",
        bucket: raw.s3Bucket.trim(),
        prefix: raw.s3Prefix.trim(),
        accessKeyId: raw.s3AccessKeyId.trim(),
        secretAccessKey: raw.s3SecretAccessKey.trim(),
      },
      webdav: {
        url: raw.webdavUrl.trim(),
        username: raw.webdavUsername.trim(),
        password: raw.webdavPassword,
        basePath: raw.webdavBasePath.trim(),
      },
      googleDrive: {
        accessToken: raw.googleDriveAccessToken.trim(),
        folderId: raw.googleDriveFolderId.trim(),
      },
      dropbox: {
        accessToken: raw.dropboxAccessToken.trim(),
        folderPath: raw.dropboxFolderPath.trim(),
      },
      sftp: {
        host: raw.sftpHost.trim(),
        port: Number(raw.sftpPort) || 22,
        username: raw.sftpUsername.trim(),
        privateKey: raw.sftpPrivateKey,
        remotePath: raw.sftpRemotePath.trim(),
      },
    };
    await this.autoBackupService.setProviderSecrets(userId, providerSecrets);

    if (raw.backupPassword.trim().length > 0) {
      await this.autoBackupService.setBackupPassword(userId, raw.backupPassword);
      this.form.controls.backupPassword.setValue("");
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: "Auto-backup settings saved.",
    });
  };

  protected readonly backupNow = async (): Promise<void> => {
    await this.save();
    const result = await this.autoBackupService.runBackupNow(this.activeUserId() ?? undefined);
    if (result.success) {
      this.toastService.showToast({
        variant: "success",
        title: "",
        message: `Backup saved: ${result.fileName}`,
      });
    } else if (result.skipped) {
      this.toastService.showToast({
        variant: "warning",
        title: "",
        message: "Backup skipped because the vault is locked.",
      });
    } else {
      this.toastService.showToast({
        variant: "error",
        title: "",
        message: result.error || "Backup failed.",
      });
    }
  };
}
