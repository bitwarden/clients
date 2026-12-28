import { mock } from "jest-mock-extended";
import { of, Subject, Subscription } from "rxjs";

import { AccessLeaseSdkService } from "@bitwarden/bit-pam";
import { BrowserTaskSchedulerService } from "@bitwarden/browser/platform/services/abstractions/browser-task-scheduler.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
import { ScheduledTaskNames } from "@bitwarden/common/platform/scheduling";
import { ServerNotificationsService } from "@bitwarden/common/platform/server-notifications";
import { SyncService } from "@bitwarden/common/platform/sync";
import { awaitAsync, FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";

import { BrowserPamLeaseRefreshService } from "./browser-pam-lease-refresh.service";

describe("BrowserPamLeaseRefreshService", () => {
  const userId = "user-id" as UserId;

  it("clears the expiry alarm an earlier worker left before scheduling", async () => {
    const authService = mock<AuthService>();
    authService.authStatuses$ = of({ [userId]: AuthenticationStatus.Unlocked });
    const configService = mock<ConfigService>();
    configService.userCachedFeatureFlag$.mockReturnValue(of(false));
    const organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(of([]));
    const cipherService = mock<CipherService>();
    cipherService.ciphers$.mockReturnValue(of({}));
    const serverNotificationsService = mock<ServerNotificationsService>();
    serverNotificationsService.notifications$ = new Subject();
    const syncService = mock<SyncService>();
    syncService.lastSync$.mockReturnValue(of(null));
    const taskSchedulerService = mock<BrowserTaskSchedulerService>();
    taskSchedulerService.clearScheduledAlarm.mockResolvedValue();
    taskSchedulerService.setTimeout.mockReturnValue(new Subscription());
    const service = new BrowserPamLeaseRefreshService(
      new FakeStateProvider(mockAccountServiceWith(userId)),
      authService,
      configService,
      organizationService,
      mock<AccessLeaseSdkService>(),
      cipherService,
      serverNotificationsService,
      syncService,
      new MessageListener(new Subject()),
      taskSchedulerService,
      mock<LogService>(),
    );

    const subscription = service.start();
    await awaitAsync();
    subscription.unsubscribe();

    expect(taskSchedulerService.clearScheduledAlarm).toHaveBeenCalledWith(
      ScheduledTaskNames.pamLeaseExpiry,
    );
  });
});
