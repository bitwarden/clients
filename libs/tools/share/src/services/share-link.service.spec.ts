import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { PolicyData } from "@bitwarden/common/admin-console/models/data/policy.data";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { OrganizationId, CipherId, PolicyId } from "@bitwarden/common/types/guid";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { ShareLinkService } from "./share-link.service";

const organizationId = "org-1" as OrganizationId;

function cipher(overrides: Partial<CipherView> = {}): CipherView {
  return Object.assign(new CipherView(), {
    id: "cipher-1",
    name: "Item",
    type: CipherType.Login,
    collectionIds: [],
    ...overrides,
  });
}

function sendControlsPolicy(orgId: string, data: Record<string, unknown>): Policy {
  return new Policy({
    id: `policy-${orgId}` as PolicyId,
    organizationId: orgId,
    type: PolicyType.SendControls,
    data: data as PolicyData["data"],
    enabled: true,
    revisionDate: new Date().toISOString(),
  });
}

describe("ShareLinkService", () => {
  let policyService: MockProxy<PolicyService>;
  let organizationService: MockProxy<OrganizationService>;
  let revealedCipherService: MockProxy<RevealedCipherService>;
  let service: ShareLinkService;

  beforeEach(() => {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);

    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(true));

    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));

    organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(of([]));

    policyService = mock<PolicyService>();
    policyService.policiesByType$.mockReturnValue(of([]));

    const collectionService = mock<CollectionService>();
    collectionService.decryptedCollections$.mockReturnValue(of([]));

    revealedCipherService = mock<RevealedCipherService>();
    revealedCipherService.revealed$.mockReturnValue(of(new Map()));

    TestBed.configureTestingModule({
      providers: [
        ShareLinkService,
        { provide: AccountService, useValue: accountService },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: CollectionService, useValue: collectionService },
        { provide: ConfigService, useValue: configService },
        { provide: EnvironmentService, useValue: mock<EnvironmentService>() },
        { provide: I18nService, useValue: mock<I18nService>() },
        { provide: OrganizationService, useValue: organizationService },
        { provide: PolicyService, useValue: policyService },
        { provide: SendApiService, useValue: mock<SendApiService>() },
        { provide: RevealedCipherService, useValue: revealedCipherService },
        { provide: SendService, useValue: mock<SendService>() },
        { provide: FolderService, useValue: mock<FolderService>() },
      ],
    });

    service = TestBed.inject(ShareLinkService);
  });

  describe("cipherCanBeShared$", () => {
    it("allows an ordinary item", async () => {
      expect(await firstValueFrom(service.cipherCanBeShared$(cipher()))).toBe(true);
    });

    it("refuses a restricted item, which is read-only", async () => {
      expect(await firstValueFrom(service.cipherCanBeShared$(cipher({ partial: true })))).toBe(
        false,
      );
    });

    it("refuses a restricted item even where the user can edit every organization item", async () => {
      organizationService.organizations$.mockReturnValue(
        of([{ id: organizationId, canEditAllCiphers: true } as Organization]),
      );

      expect(
        await firstValueFrom(service.cipherCanBeShared$(cipher({ organizationId, partial: true }))),
      ).toBe(false);
    });

    it("refuses a restricted item while its full view is revealed", async () => {
      const revealedView = cipher();
      revealedCipherService.revealed$.mockReturnValue(
        of(new Map([[revealedView.id as CipherId, revealedView]])),
      );

      expect(await firstValueFrom(service.cipherCanBeShared$(revealedView))).toBe(false);
    });

    describe("with Send Controls policies requiring authentication", () => {
      const passwordPolicy = sendControlsPolicy("org-1", {
        whoCanAccess: WhoCanAccessType.PasswordProtected,
      });
      const emailPolicy = sendControlsPolicy("org-2", {
        whoCanAccess: WhoCanAccessType.SpecificPeople,
      });

      it("refuses an item when the only policy requires password protection", async () => {
        policyService.policiesByType$.mockReturnValue(of([passwordPolicy]));

        expect(await firstValueFrom(service.cipherCanBeShared$(cipher()))).toBe(false);
      });

      it.each([
        ["password first", [passwordPolicy, emailPolicy]],
        ["email first", [emailPolicy, passwordPolicy]],
      ])(
        "allows an item when another organization requires email verification (%s)",
        async (_, policies) => {
          policyService.policiesByType$.mockReturnValue(of(policies));

          expect(await firstValueFrom(service.cipherCanBeShared$(cipher()))).toBe(true);
        },
      );
    });
  });
});
