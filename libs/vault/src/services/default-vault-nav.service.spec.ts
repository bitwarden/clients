import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { buildTestOrganization } from "@bitwarden/common/spec";
import { CipherId, CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { getAvatarDefaultColor } from "@bitwarden/components";
import { newGuid } from "@bitwarden/guid";

import { VaultNavItemType } from "../models/vault-nav-view-model";

import { DefaultVaultNavService } from "./default-vault-nav.service";

/** Build the encrypted cipher record keyed by id, with just the fields the service reads. */
function makeCiphers(...ciphers: Partial<CipherData>[]): Record<CipherId, CipherData> {
  return Object.fromEntries(
    ciphers.map((cipher) => {
      const id = newGuid() as CipherId;
      return [id, { id, ...cipher } as CipherData];
    }),
  ) as Record<CipherId, CipherData>;
}

/** Build a minimal Organization with just the fields the service reads. */
function makeOrg(
  name: string,
  productTierType: ProductTierType,
  enabled: boolean = true,
): Organization {
  return buildTestOrganization({
    id: newGuid() as OrganizationId,
    name,
    productTierType,
    enabled,
  });
}

describe("DefaultVaultNavService", () => {
  const userId = newGuid() as UserId;

  let service: DefaultVaultNavService;
  let organizationService: MockProxy<OrganizationService>;
  let policyService: MockProxy<PolicyService>;
  let avatarService: MockProxy<AvatarService>;
  let collectionService: MockProxy<CollectionService>;
  let i18nService: MockProxy<I18nService>;
  let cipherService: MockProxy<CipherService>;

  let memberOrgs$: BehaviorSubject<Organization[]>;
  let dataOwnership$: BehaviorSubject<boolean>;
  let avatarColor$: BehaviorSubject<string | null>;
  let defaultCollection$: BehaviorSubject<CollectionView | undefined>;
  let ciphers$: BehaviorSubject<Record<CipherId, CipherData>>;

  beforeEach(() => {
    organizationService = mock<OrganizationService>();
    policyService = mock<PolicyService>();
    avatarService = mock<AvatarService>();
    collectionService = mock<CollectionService>();
    i18nService = mock<I18nService>();
    cipherService = mock<CipherService>();

    memberOrgs$ = new BehaviorSubject<Organization[]>([]);
    dataOwnership$ = new BehaviorSubject<boolean>(false);
    avatarColor$ = new BehaviorSubject<string | null>(null);
    defaultCollection$ = new BehaviorSubject<CollectionView | undefined>(undefined);
    ciphers$ = new BehaviorSubject<Record<CipherId, CipherData>>({});

    organizationService.memberOrganizations$.mockReturnValue(memberOrgs$);
    policyService.policyAppliesToUser$
      .calledWith(PolicyType.OrganizationDataOwnership, userId)
      .mockReturnValue(dataOwnership$);
    avatarService.getUserAvatarColor$.mockReturnValue(avatarColor$);
    collectionService.defaultUserCollection$.mockReturnValue(defaultCollection$);
    i18nService.t.mockImplementation((key: string) => key);
    cipherService.ciphers$.calledWith(userId).mockReturnValue(ciphers$);

    TestBed.configureTestingModule({
      providers: [
        DefaultVaultNavService,
        { provide: OrganizationService, useValue: organizationService },
        { provide: PolicyService, useValue: policyService },
        { provide: AvatarService, useValue: avatarService },
        { provide: CollectionService, useValue: collectionService },
        { provide: I18nService, useValue: i18nService },
        { provide: CipherService, useValue: cipherService },
      ],
    });

    service = TestBed.inject(DefaultVaultNavService);
  });

  describe("viewModel$", () => {
    it("orders the personal item first, then organizations alphabetically", async () => {
      const orgZ = makeOrg("Zeta Corp", ProductTierType.Teams);
      const orgA = makeOrg("Alpha LLC", ProductTierType.Enterprise);
      const orgM = makeOrg("Mid Org", ProductTierType.TeamsStarter);
      memberOrgs$.next([orgZ, orgA, orgM]);

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(vm.vaults.map((v) => v.label)).toEqual([
        "myVault",
        "Alpha LLC",
        "Mid Org",
        "Zeta Corp",
      ]);
    });

    it("types Teams and Enterprise organizations as Organization", async () => {
      const teamsOrg = makeOrg("Teams Org", ProductTierType.Teams);
      const enterpriseOrg = makeOrg("Enterprise Org", ProductTierType.Enterprise);
      memberOrgs$.next([teamsOrg, enterpriseOrg]);

      const vm = await firstValueFrom(service.viewModel$(userId));

      const orgItems = vm.vaults.filter((v) => v.type === VaultNavItemType.Organization);
      expect(orgItems).toHaveLength(2);
    });

    it("types Families and Free organizations as Family", async () => {
      const familiesOrg = makeOrg("Families Org", ProductTierType.Families);
      const freeOrg = makeOrg("Free Org", ProductTierType.Free);
      memberOrgs$.next([familiesOrg, freeOrg]);

      const vm = await firstValueFrom(service.viewModel$(userId));

      const familyItems = vm.vaults.filter((v) => v.type === VaultNavItemType.Family);
      expect(familyItems).toHaveLength(2);
    });

    it("carries each organization's suspended state through to its nav item", async () => {
      const suspended = makeOrg("Suspended Org", ProductTierType.Teams, false);
      const active = makeOrg("Active Org", ProductTierType.Teams);
      memberOrgs$.next([suspended, active]);

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(vm.vaults.map((v) => [v.label, v.enabled])).toEqual([
        ["myVault", true],
        ["Active Org", true],
        ["Suspended Org", false],
      ]);
    });

    it("leaves color unset on organization items", async () => {
      memberOrgs$.next([
        makeOrg("Families Org", ProductTierType.Families),
        makeOrg("Enterprise Org", ProductTierType.Enterprise),
      ]);

      const vm = await firstValueFrom(service.viewModel$(userId));

      const orgItems = vm.vaults.filter((v) => v.type !== VaultNavItemType.Personal);
      expect(orgItems).toHaveLength(2);
      expect(orgItems.every((v) => v.color === undefined)).toBe(true);
    });

    it("omits the personal item when OrganizationDataOwnership applies", async () => {
      const org = makeOrg("Policy Org", ProductTierType.Enterprise);
      memberOrgs$.next([org]);
      dataOwnership$.next(true);

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(vm.organizationDataOwnership).toBe(true);
      expect(vm.vaults).toHaveLength(1);
      expect(vm.vaults[0].id).toBe(org.id);
    });

    it("keeps the personal item under OrganizationDataOwnership while active personal items remain", async () => {
      const org = makeOrg("Policy Org", ProductTierType.Enterprise);
      memberOrgs$.next([org]);
      dataOwnership$.next(true);
      ciphers$.next(makeCiphers({ organizationId: org.id }, {}));

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(vm.organizationDataOwnership).toBe(true);
      expect(vm.vaults.map((v) => v.type)).toEqual([
        VaultNavItemType.Personal,
        VaultNavItemType.Organization,
      ]);
    });

    it("omits the personal item under OrganizationDataOwnership when its only items are trashed or archived", async () => {
      const org = makeOrg("Policy Org", ProductTierType.Enterprise);
      memberOrgs$.next([org]);
      dataOwnership$.next(true);
      ciphers$.next(
        makeCiphers(
          { deletedDate: "2026-01-01T00:00:00Z" },
          { archivedDate: "2026-01-01T00:00:00Z" },
        ),
      );

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(vm.vaults).toHaveLength(1);
      expect(vm.vaults[0].id).toBe(org.id);
    });

    it("drops the personal item once the last personal item is migrated", async () => {
      const org = makeOrg("Policy Org", ProductTierType.Enterprise);
      memberOrgs$.next([org]);
      dataOwnership$.next(true);
      ciphers$.next(makeCiphers({}));
      const vm$ = service.viewModel$(userId);

      expect((await firstValueFrom(vm$)).vaults).toHaveLength(2);

      ciphers$.next(makeCiphers({ organizationId: org.id }));

      expect((await firstValueFrom(vm$)).vaults).toHaveLength(1);
    });

    it("does not read ciphers when OrganizationDataOwnership does not apply", async () => {
      memberOrgs$.next([makeOrg("Org", ProductTierType.Enterprise)]);

      await firstValueFrom(service.viewModel$(userId));

      expect(cipherService.ciphers$).not.toHaveBeenCalled();
    });

    it("sets the org's default user collection as its My items under data ownership", async () => {
      const org = makeOrg("Policy Org", ProductTierType.Enterprise);
      memberOrgs$.next([org]);
      dataOwnership$.next(true);
      const collection = new CollectionView({
        id: "col-1" as CollectionId,
        organizationId: org.id,
        name: "My items",
      });
      defaultCollection$.next(collection);

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(collectionService.defaultUserCollection$).toHaveBeenCalledWith(userId, org.id);
      expect(vm.vaults[0].defaultUserCollectionId).toBe("col-1");
    });

    it("keeps the personal item when OrganizationDataOwnership applies with no member organizations", async () => {
      memberOrgs$.next([]);
      dataOwnership$.next(true);

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(vm.vaults).toHaveLength(1);
      expect(vm.vaults[0].type).toBe(VaultNavItemType.Personal);
      expect(vm.organizationDataOwnership).toBe(false);
    });

    it("colors the personal item with the shared default avatar color", async () => {
      memberOrgs$.next([]);

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(vm.vaults[0].color).toBe(getAvatarDefaultColor(userId));
    });

    it("colors the personal item with the user's custom avatar color when one is set", async () => {
      memberOrgs$.next([]);
      avatarColor$.next("#ff0000");

      const vm = await firstValueFrom(service.viewModel$(userId));

      expect(vm.vaults[0].color).toBe("#ff0000");
    });

    // The nav, the vault page, and the route guard all read this for the same user.
    it("shares one stream per user rather than rebuilding it per caller", () => {
      const otherUserId = newGuid() as UserId;

      expect(service.viewModel$(userId)).toBe(service.viewModel$(userId));
      expect(service.viewModel$(otherUserId)).not.toBe(service.viewModel$(userId));
    });
  });
});
