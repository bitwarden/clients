import { AccessLeaseSdkService, PamLeaseRefreshService } from "@bitwarden/bit-pam";
import { BrowserTaskSchedulerService } from "@bitwarden/browser/platform/services/abstractions/browser-task-scheduler.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
import { ScheduledTaskNames } from "@bitwarden/common/platform/scheduling";
import { ServerNotificationsService } from "@bitwarden/common/platform/server-notifications";
import { StateProvider } from "@bitwarden/common/platform/state";
import { SyncService } from "@bitwarden/common/platform/sync";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";

/** Clears the expiry alarm an earlier worker left, since `chrome.alarms` outlive the worker. */
export class BrowserPamLeaseRefreshService extends PamLeaseRefreshService {
  constructor(
    stateProvider: StateProvider,
    authService: AuthService,
    configService: ConfigService,
    organizationService: OrganizationService,
    accessLeaseSdkService: AccessLeaseSdkService,
    cipherService: CipherService,
    serverNotificationsService: ServerNotificationsService,
    syncService: SyncService,
    messageListener: MessageListener,
    private readonly browserTaskSchedulerService: BrowserTaskSchedulerService,
    logService: LogService,
  ) {
    super(
      stateProvider,
      authService,
      configService,
      organizationService,
      accessLeaseSdkService,
      cipherService,
      serverNotificationsService,
      syncService,
      messageListener,
      browserTaskSchedulerService,
      logService,
    );
  }

  protected override async clearStaleExpiryTimer(): Promise<void> {
    await this.browserTaskSchedulerService.clearScheduledAlarm(ScheduledTaskNames.pamLeaseExpiry);
  }
}
