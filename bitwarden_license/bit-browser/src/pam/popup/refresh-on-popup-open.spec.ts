import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { MessageSender } from "@bitwarden/common/platform/messaging";
import { SyncService } from "@bitwarden/common/platform/sync";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import { PAM_REFRESH_LEASES } from "../lease-messages";

import { refreshOnPopupOpen } from "./refresh-on-popup-open";

describe("refreshOnPopupOpen", () => {
  const userId = "user-id" as UserId;

  let accountService: FakeAccountService;
  let organizationService: MockProxy<OrganizationService>;
  let configService: MockProxy<ConfigService>;
  let syncService: MockProxy<SyncService>;
  let messageSender: MockProxy<MessageSender>;
  let pamFlag$: BehaviorSubject<boolean>;
  let organizations: Organization[];

  const organization = (usePam: boolean, accessPam: boolean) =>
    ({ id: "org-id", usePam, accessPam }) as Organization;

  const run = () =>
    refreshOnPopupOpen(
      accountService,
      organizationService,
      configService,
      syncService,
      messageSender,
    );

  beforeEach(() => {
    accountService = mockAccountServiceWith(userId);
    organizationService = mock<OrganizationService>();
    configService = mock<ConfigService>();
    syncService = mock<SyncService>();
    messageSender = mock<MessageSender>();
    pamFlag$ = new BehaviorSubject(true);
    organizations = [];
    configService.userCachedFeatureFlag$.mockImplementation((flag) =>
      flag === FeatureFlag.Pam ? (pamFlag$ as any) : of(false),
    );
    organizationService.organizations$.mockImplementation(() => of(organizations));
    syncService.fullSync.mockResolvedValue(true);
  });

  // A revoked member still holds the seat locally, and a granted one is not licensed yet.
  it.each([
    ["holds privileged controls", true],
    ["lacks privileged controls", false],
  ])("checks the revision date for a member of a PAM organization who %s", async (_, accessPam) => {
    organizations = [organization(true, accessPam)];

    await run();

    expect(syncService.fullSync).toHaveBeenCalledWith(false);
    expect(messageSender.send).not.toHaveBeenCalled();
  });

  it("asks the background to refresh leases when no organization uses PAM", async () => {
    organizations = [organization(false, false)];

    await run();

    expect(syncService.fullSync).not.toHaveBeenCalled();
    expect(messageSender.send).toHaveBeenCalledWith(PAM_REFRESH_LEASES, { userId });
  });

  it("asks the background to refresh leases when the PAM flag is off", async () => {
    pamFlag$.next(false);
    organizations = [organization(true, true)];

    await run();

    expect(syncService.fullSync).not.toHaveBeenCalled();
    expect(messageSender.send).toHaveBeenCalledWith(PAM_REFRESH_LEASES, { userId });
  });

  it("does not wait for the sync to finish", async () => {
    organizations = [organization(true, true)];
    syncService.fullSync.mockReturnValue(new Promise(() => {}));

    await expect(run()).resolves.toBeUndefined();
  });

  it("does nothing without an active account", async () => {
    accountService.activeAccountSubject.next(null);

    await run();

    expect(syncService.fullSync).not.toHaveBeenCalled();
    expect(messageSender.send).not.toHaveBeenCalled();
  });
});
