import { NO_ERRORS_SCHEMA } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, of } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { TreeNode } from "@bitwarden/common/vault/models/domain/tree-node";
import {
  RestrictedCipherType,
  RestrictedItemTypesService,
} from "@bitwarden/common/vault/services/restricted-item-types.service";
import { DialogService, ToastService } from "@bitwarden/components";
import { CipherListView, CipherListViewType } from "@bitwarden/sdk-internal";
import {
  ARCHIVE_NUDGE_OPTIONS,
  VaultFilterServiceAbstraction as VaultFilterService,
  CipherTypeFilter,
  ControlledAccessFilter,
  VaultFilter,
  VaultFilterSection,
  Vfo1TerminologyService,
} from "@bitwarden/vault";
import { OrganizationWarningsService } from "@bitwarden/web-vault/app/billing/organizations/warnings/services";

import {
  ControlledAccessFilterOption,
  VaultControlledAccessFilter,
} from "../../vault-controlled-access-filter.token";

import { VaultFilterComponent } from "./vault-filter.component";

const USER_ID = "user-1" as UserId;
const ORG_ID_1 = "org-1" as OrganizationId;
const ORG_ID_2 = "org-2" as OrganizationId;

function cipherStub(params: {
  type: CipherListViewType | CipherType;
  organizationId?: string;
  deletedDate?: string;
}): CipherListView {
  return {
    type: params.type,
    organizationId: params.organizationId ?? undefined,
    deletedDate: params.deletedDate ?? undefined,
  } as unknown as CipherListView;
}

describe("VaultFilterComponent", () => {
  let component: VaultFilterComponent;
  let vaultFilterService: MockProxy<VaultFilterService>;
  let cipherService: MockProxy<CipherService>;
  let restrictedSubject: BehaviorSubject<RestrictedCipherType[]>;
  let policyService: MockProxy<PolicyService>;
  let vfo1Enabled: jest.Mock<boolean, []>;
  let upgradePathsFlag: boolean;

  beforeEach(async () => {
    vaultFilterService = mock<VaultFilterService>();
    vaultFilterService.buildTypeTree.mockImplementation((head, array) => {
      const headNode = new TreeNode<CipherTypeFilter>(head, null);
      array?.forEach((filter: CipherTypeFilter) => {
        const node = new TreeNode<CipherTypeFilter>(filter, headNode, filter.name);
        headNode.children.push(node);
      });
      return of(headNode);
    });
    vaultFilterService.cipherTypeFilters$ = of([
      {
        id: "favorites",
        name: "favorites",
        type: "favorites" as CipherTypeFilter["type"],
        icon: "bwi-star",
      },
      { id: "login", name: "typeLogin", type: CipherType.Login, icon: "bwi-globe" },
      { id: "card", name: "typeCard", type: CipherType.Card, icon: "bwi-credit-card" },
      { id: "identity", name: "typeIdentity", type: CipherType.Identity, icon: "bwi-id-card" },
      { id: "note", name: "typeSecureNote", type: CipherType.SecureNote, icon: "bwi-sticky-note" },
      { id: "sshKey", name: "typeSshKey", type: CipherType.SshKey, icon: "bwi-key" },
    ]);

    policyService = mock<PolicyService>();
    policyService.policyAppliesToUser$.mockReturnValue(of(false));
    policyService.policiesByType$.mockReturnValue(of([]));

    vfo1Enabled = jest.fn<boolean, []>().mockReturnValue(false);

    upgradePathsFlag = false;
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation(
      (flag) =>
        of(
          flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? upgradePathsFlag : false,
        ) as never,
    );

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    cipherService = mock<CipherService>();
    cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(of([]));

    restrictedSubject = new BehaviorSubject<RestrictedCipherType[]>([]);

    const accountService = mockAccountServiceWith(USER_ID);

    await TestBed.configureTestingModule({
      declarations: [VaultFilterComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: VaultFilterService, useValue: vaultFilterService },
        { provide: PolicyService, useValue: policyService },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: BillingApiServiceAbstraction, useValue: mock<BillingApiServiceAbstraction>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: AccountService, useValue: accountService },
        {
          provide: RestrictedItemTypesService,
          useValue: { restricted$: restrictedSubject.asObservable() },
        },
        { provide: CipherService, useValue: cipherService },
        { provide: CipherArchiveService, useValue: mock<CipherArchiveService>() },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
        { provide: PremiumUpgradeNudgeService, useValue: mock<PremiumUpgradeNudgeService>() },
        { provide: ConfigService, useValue: configService },
        { provide: OrganizationWarningsService, useValue: mock<OrganizationWarningsService>() },
        { provide: Vfo1TerminologyService, useValue: { enabled: vfo1Enabled } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(VaultFilterComponent);
    component = fixture.componentInstance;
  });

  describe("addTypeFilter", () => {
    async function getTypeFilterIds(section: VaultFilterSection) {
      const tree = await firstValueFrom(section.data$);
      return tree.children.map((c) => c.node.id);
    }

    describe("when there are no restrictions", () => {
      it("shows all type filters", async () => {
        restrictedSubject.next([]);
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(of([]));

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).toEqual(
          expect.arrayContaining(["favorites", "login", "card", "identity", "note", "sshKey"]),
        );
      });
    });

    describe("when a type is restricted by all orgs (allowViewOrgIds is empty)", () => {
      beforeEach(() => {
        restrictedSubject.next([{ cipherType: CipherType.Card, allowViewOrgIds: [] }]);
      });

      it("hides the restricted type even with CipherListView ciphers present", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: { card: { brand: "" } }, organizationId: ORG_ID_1 })]),
        );

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).not.toContain("card");
        expect(ids).toContain("login");
      });

      it("hides the restricted type even with CipherView ciphers present", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: CipherType.Card, organizationId: ORG_ID_1 })]),
        );

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).not.toContain("card");
      });
    });

    describe("when a type is restricted but some orgs allow it", () => {
      beforeEach(() => {
        restrictedSubject.next([
          { cipherType: CipherType.Card, allowViewOrgIds: [ORG_ID_1 as string] },
        ]);
      });

      it("shows the type when a CipherListView cipher exists in an allowed org", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: { card: { brand: "Visa" } }, organizationId: ORG_ID_1 })]),
        );

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).toContain("card");
      });

      it("shows the type when a CipherView cipher exists in an allowed org", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: CipherType.Card, organizationId: ORG_ID_1 })]),
        );

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).toContain("card");
      });

      it("hides the type when a CipherListView cipher exists but in a non-allowed org", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: { card: { brand: "" } }, organizationId: ORG_ID_2 })]),
        );

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).not.toContain("card");
      });

      it("hides the type when there are no ciphers of that type", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: { login: {} } as CipherListViewType, organizationId: ORG_ID_1 })]),
        );

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).not.toContain("card");
        expect(ids).toContain("login");
      });

      it("hides the type when a matching cipher exists but is deleted", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([
            cipherStub({
              type: { card: { brand: "" } },
              organizationId: ORG_ID_1,
              deletedDate: "2025-06-01T00:00:00Z",
            }),
          ]),
        );

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).not.toContain("card");
      });

      it("hides the type when a matching cipher has no organizationId", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: { card: { brand: "" } } })]),
        );

        const section = await component.addTypeFilter();
        const ids = await getTypeFilterIds(section);

        expect(ids).not.toContain("card");
      });
    });

    describe("with organizationId filter parameter", () => {
      beforeEach(() => {
        restrictedSubject.next([
          {
            cipherType: CipherType.Card,
            allowViewOrgIds: [ORG_ID_1 as string, ORG_ID_2 as string],
          },
        ]);
      });

      it("shows the type when a cipher belongs to the filtered org", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: { card: { brand: "" } }, organizationId: ORG_ID_1 })]),
        );

        const section = await component.addTypeFilter([], ORG_ID_1 as string);
        const ids = await getTypeFilterIds(section);

        expect(ids).toContain("card");
      });

      it("hides the type when a cipher exists but belongs to a different org than filtered", async () => {
        cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(
          of([cipherStub({ type: { card: { brand: "" } }, organizationId: ORG_ID_2 })]),
        );

        const section = await component.addTypeFilter([], ORG_ID_1 as string);
        const ids = await getTypeFilterIds(section);

        expect(ids).not.toContain("card");
      });
    });
  });

  describe("addOrganizationFilter", () => {
    describe("add label", () => {
      it('uses "newOrganization" when the VFO1 flag is off', async () => {
        const section = await component.addOrganizationFilter();

        expect(section.add?.text).toBe("newOrganization");
      });

      it('uses "newVault" when the VFO1 flag is on', async () => {
        vfo1Enabled.mockReturnValue(true);

        const section = await component.addOrganizationFilter();

        expect(section.add?.text).toBe("newVault");
      });

      it("omits the add action when the SingleOrg policy applies", async () => {
        policyService.policyAppliesToUser$.mockReturnValue(of(true));

        const section = await component.addOrganizationFilter();

        expect(section.add).toBeUndefined();
      });
    });
  });
  describe("addControlledAccessFilter", () => {
    function providerWith(options: ControlledAccessFilterOption[]): VaultControlledAccessFilter {
      return { options$: of(options), narrow$: jest.fn() } as VaultControlledAccessFilter;
    }

    it("builds one child per option offered, under a translatable group heading", async () => {
      const section = component.addControlledAccessFilter(
        providerWith([{ id: "privileged", name: "Privileged", icon: "bwi-key" }]),
      );

      const tree = await firstValueFrom(section.data$);

      expect(tree.node.name).toBe("controlledAccess");
      expect(tree.children.map((c) => ({ id: c.node.id, name: c.node.name }))).toEqual([
        { id: "privileged", name: "Privileged" },
      ]);
    });

    it("emits no children when the host offers none, which is how the group stays hidden", async () => {
      const section = component.addControlledAccessFilter(providerWith([]));

      const tree = await firstValueFrom(section.data$);

      expect(tree.children).toEqual([]);
    });

    it("is omitted entirely when no host fills the seam", async () => {
      const cipherArchiveService = TestBed.inject(
        CipherArchiveService,
      ) as MockProxy<CipherArchiveService>;
      cipherArchiveService.archivedCiphers$.mockReturnValue(of([]));
      cipherArchiveService.userHasPremium$.mockReturnValue(of(true));

      const filters = await component.buildAllFilters();

      expect(filters.controlledAccessFilter).toBeUndefined();
    });

    it("is added when a host fills the seam", async () => {
      const cipherArchiveService = TestBed.inject(
        CipherArchiveService,
      ) as MockProxy<CipherArchiveService>;
      cipherArchiveService.archivedCiphers$.mockReturnValue(of([]));
      cipherArchiveService.userHasPremium$.mockReturnValue(of(true));
      (component as any).controlledAccessFilter = providerWith([
        { id: "privileged", name: "Privileged", icon: "bwi-key" },
      ]);

      const filters = await component.buildAllFilters();

      expect(filters.controlledAccessFilter).toBeDefined();
    });
  });

  describe("addArchiveFilter", () => {
    let cipherArchiveService: MockProxy<CipherArchiveService>;
    let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
    let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;

    const premiumOptions = async () =>
      (await component["addArchiveFilter"](USER_ID)).premiumOptions;

    beforeEach(() => {
      cipherArchiveService = TestBed.inject(
        CipherArchiveService,
      ) as MockProxy<CipherArchiveService>;
      cipherArchiveService.archivedCiphers$.mockReturnValue(of([]));
      cipherArchiveService.userHasPremium$.mockReturnValue(of(false));
      premiumUpgradeNudgeService = TestBed.inject(
        PremiumUpgradeNudgeService,
      ) as MockProxy<PremiumUpgradeNudgeService>;
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);
      premiumUpgradePromptService = TestBed.inject(
        PremiumUpgradePromptService,
      ) as MockProxy<PremiumUpgradePromptService>;
    });

    describe("with feature-based upgrade paths off", () => {
      it("blocks the filter with today's upgrade prompt for a user with an empty archive", async () => {
        await (await premiumOptions()).blockFilterAction();

        expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      });

      it("leaves the badge to its own click", async () => {
        expect((await premiumOptions()).badgeAction).toBeUndefined();
      });
    });

    describe("with feature-based upgrade paths on", () => {
      beforeEach(() => {
        upgradePathsFlag = true;
      });

      it("blocks the filter with the archive nudge for a user with an empty archive", async () => {
        await (await premiumOptions()).blockFilterAction();

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
          ARCHIVE_NUDGE_OPTIONS,
        );
        expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
      });

      it("does not block the filter for a user with archived items", async () => {
        cipherArchiveService.archivedCiphers$.mockReturnValue(of([{}] as never));

        expect((await premiumOptions()).blockFilterAction).toBeUndefined();
      });

      it("does not block the filter for a Premium user", async () => {
        cipherArchiveService.userHasPremium$.mockReturnValue(of(true));

        expect((await premiumOptions()).blockFilterAction).toBeUndefined();
      });

      it("opens the archive nudge from the badge for a user with an empty archive", async () => {
        await (await premiumOptions()).badgeAction();

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
          ARCHIVE_NUDGE_OPTIONS,
        );
      });

      it("opens the archive nudge from the badge for a user with archived items", async () => {
        cipherArchiveService.archivedCiphers$.mockReturnValue(of([{}] as never));

        await (await premiumOptions()).badgeAction();

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
          ARCHIVE_NUDGE_OPTIONS,
        );
        expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
      });
    });
  });

  describe("applyControlledAccessFilter", () => {
    it("clears the other filters before selecting the node", async () => {
      const node = new TreeNode<ControlledAccessFilter>(
        { id: "privileged", name: "Privileged" },
        null,
      );
      const resetFilter = jest.fn();
      component.activeFilter = { resetFilter } as unknown as VaultFilter;

      await component.applyControlledAccessFilter(node);

      expect(resetFilter).toHaveBeenCalled();
      expect(component.activeFilter.selectedControlledAccessNode).toBe(node);
    });
  });
});
