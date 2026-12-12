import { NO_ERRORS_SCHEMA, signal, WritableSignal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, Params, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/policy/policy-api.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import {
  OrganizationUserType,
  PolicyType,
  RevocationReasonType,
} from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { OrganizationMetadataServiceAbstraction } from "@bitwarden/common/billing/abstractions/organization-metadata.service.abstraction";
import { OrganizationBillingMetadataResponse } from "@bitwarden/common/billing/models/response/organization-billing-metadata.response";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { Guid, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { type SortState, TableSelectionModel, ToastService } from "@bitwarden/components";
import { OrganizationUserStatusType } from "@bitwarden/sdk-internal";
import { BillingConstraintService } from "@bitwarden/web-vault/app/billing/members/billing-constraint/billing-constraint.service";

import { OrganizationUserView } from "../../core/views/organization-user.view";
import {
  MembersTableViewState,
  OrganizationTableStateService,
} from "../../manage/organization-table-state.service";
import { AccountRecoveryDialogResultType } from "../components/account-recovery";
import { MemberDialogResult, MemberDialogTab } from "../components/member-dialog";
import {
  MemberDialogManagerService,
  MemberExportService,
  NeedsConfirmationCountService,
  OrganizationMembersService,
} from "../services";
import { MemberActionsService } from "../services/member-actions/member-actions.service";

import {
  AccountRecoveryFilter,
  MemberFilters,
  MemberProductFilter,
  TwoFactorFilter,
} from "./members-filter";
import { MemberRowAction, MembersV2Component } from "./members-v2.component";

const ORG_ID = "org-1" as OrganizationId;
const USER_ID = "user-1" as UserId;

function member(overrides: Partial<OrganizationUserView> = {}): OrganizationUserView {
  return {
    id: "member",
    name: "Alice",
    email: "alice@example.com",
    status: OrganizationUserStatusType.Confirmed,
    type: OrganizationUserType.User,
    groups: [],
    collections: [],
    groupNames: [],
    collectionNames: [],
    accessSecretsManager: false,
    accessPam: false,
    ...overrides,
  } as OrganizationUserView;
}

describe("MembersV2Component", () => {
  let fixture: ComponentFixture<MembersV2Component>;
  let component: any;
  let memberService: MockProxy<OrganizationMembersService>;
  let i18nService: MockProxy<I18nService>;
  let memberActionsService: MockProxy<MemberActionsService>;
  let memberDialogManager: MockProxy<MemberDialogManagerService>;
  let billingConstraint: MockProxy<BillingConstraintService>;
  let toastService: MockProxy<ToastService>;
  let router: MockProxy<Router>;
  let memberExportService: MockProxy<MemberExportService>;
  let validationService: MockProxy<ValidationService>;
  let needsConfirmationCountService: MockProxy<NeedsConfirmationCountService>;
  let tableState: MockProxy<OrganizationTableStateService>;
  const billingMetadata = {} as OrganizationBillingMetadataResponse;

  async function setup(
    organization: Partial<Organization>,
    members: OrganizationUserView[],
    queryParams: Params = {},
    {
      accessNames = new Map<string, string>(),
      pamFlag = false,
      resetPasswordPolicyEnabled = false,
      storedView = {} as MembersTableViewState,
    } = {},
  ) {
    tableState = mock<OrganizationTableStateService>();
    tableState.state$.mockReturnValue(of(storedView));
    tableState.save.mockResolvedValue();

    memberService = mock<OrganizationMembersService>();
    memberService.loadMembers.mockResolvedValue({ users: members, accessNames });

    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((flag) =>
      of((flag === FeatureFlag.Pam && pamFlag) as any),
    );

    i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) => [key, ...args].join(" "));
    Object.defineProperty(i18nService, "collator", { value: new Intl.Collator("en") });

    memberActionsService = mock<MemberActionsService>();
    memberDialogManager = mock<MemberDialogManagerService>();
    billingConstraint = mock<BillingConstraintService>();
    billingConstraint.seatLimitReached.mockResolvedValue(false);
    toastService = mock<ToastService>();
    router = mock<Router>();
    router.navigate.mockResolvedValue(true);
    memberExportService = mock<MemberExportService>();
    validationService = mock<ValidationService>();
    needsConfirmationCountService = mock<NeedsConfirmationCountService>();

    const organizationMetadataService = mock<OrganizationMetadataServiceAbstraction>();
    organizationMetadataService.getOrganizationMetadata$.mockReturnValue(of(billingMetadata));
    const policyService = mock<PolicyService>();
    policyService.policies$.mockReturnValue(
      of([
        {
          type: PolicyType.ResetPassword,
          organizationId: ORG_ID,
          enabled: resetPasswordPolicyEnabled,
        } as Policy,
      ]),
    );
    const userNamePipe = mock<UserNamePipe>();
    userNamePipe.transform.mockReturnValue("Alice");

    const organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(
      of([{ id: ORG_ID, ...organization } as Organization]),
    );

    await TestBed.configureTestingModule({
      imports: [MembersV2Component],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            params: new BehaviorSubject({ organizationId: ORG_ID }),
            snapshot: { queryParams },
          },
        },
        { provide: Router, useValue: router },
        { provide: MemberExportService, useValue: memberExportService },
        { provide: ValidationService, useValue: validationService },
        { provide: AccountService, useValue: mockAccountServiceWith(USER_ID) },
        { provide: OrganizationService, useValue: organizationService },
        { provide: OrganizationMembersService, useValue: memberService },
        { provide: I18nService, useValue: i18nService },
        { provide: MemberActionsService, useValue: memberActionsService },
        { provide: MemberDialogManagerService, useValue: memberDialogManager },
        { provide: BillingConstraintService, useValue: billingConstraint },
        { provide: OrganizationMetadataServiceAbstraction, useValue: organizationMetadataService },
        { provide: PolicyService, useValue: policyService },
        { provide: PolicyApiServiceAbstraction, useValue: mock<PolicyApiServiceAbstraction>() },
        { provide: ToastService, useValue: toastService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: UserNamePipe, useValue: userNamePipe },
        { provide: ConfigService, useValue: configService },
        { provide: NeedsConfirmationCountService, useValue: needsConfirmationCountService },
        { provide: OrganizationTableStateService, useValue: tableState },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(MembersV2Component, { set: { imports: [], template: "<div></div>" } })
      .compileComponents();

    fixture = TestBed.createComponent(MembersV2Component);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it("loads the organization's members", async () => {
    const members = [member()];
    await setup({ canManageUsers: true, useGroups: true }, members);

    expect(memberService.loadMembers).toHaveBeenCalledWith(expect.objectContaining({ id: ORG_ID }));
    expect(component.members()).toEqual(members);
    expect(component.firstLoaded()).toBe(true);
  });

  it("sorts the loaded members by name, so the default view needs no sort", async () => {
    await setup({}, [
      member({ id: "c" as Guid, name: "Carol" }),
      member({ id: "a" as Guid, name: "Alice" }),
      member({ id: "b" as Guid, name: undefined, email: "bob@example.com" }),
    ]);

    expect(component.members().map((m: OrganizationUserView) => m.id)).toEqual(["a", "b", "c"]);
  });

  it("reports how many members need confirmation after each load", async () => {
    await setup({}, [
      member({ id: "a" as Guid, status: OrganizationUserStatusType.Accepted }),
      member({ id: "b" as Guid, status: OrganizationUserStatusType.Accepted }),
      member({ id: "c" as Guid }),
    ]);

    expect(needsConfirmationCountService.update).toHaveBeenLastCalledWith(ORG_ID, 2);

    memberService.loadMembers.mockResolvedValue({
      users: [member({ id: "c" as Guid })],
      accessNames: new Map(),
    });
    await component.load({ id: ORG_ID } as Organization);

    expect(needsConfirmationCountService.update).toHaveBeenLastCalledWith(ORG_ID, 0);
  });

  describe("displayedColumns", () => {
    it("shows Groups when the organization uses groups", async () => {
      await setup({ useGroups: true }, []);

      expect(component.displayedColumns()).toEqual(["name", "status", "type", "groupNames"]);
    });

    it("adds Options when the admin can manage users", async () => {
      await setup({ useGroups: true, canManageUsers: true }, []);

      expect(component.displayedColumns()).toEqual([
        "name",
        "status",
        "type",
        "groupNames",
        "options",
      ]);
    });

    it("adds Options when the admin can only recover accounts and a member can be recovered", async () => {
      const enrolled = member({ id: "enrolled" as Guid, resetPasswordEnrolled: true });
      const notEnrolled = member({ id: "not-enrolled" as Guid, resetPasswordEnrolled: false });
      await setup(
        { useGroups: true, canManageUsers: false, canManageUsersPassword: true },
        [enrolled, notEnrolled],
        {},
        { resetPasswordPolicyEnabled: true },
      );
      memberActionsService.allowResetPassword.mockImplementation(
        (user) => user.resetPasswordEnrolled,
      );

      expect(component.displayedColumns()).toEqual([
        "name",
        "status",
        "type",
        "groupNames",
        "options",
      ]);
    });

    it("leaves out Options when the admin can only recover accounts and no member can be recovered", async () => {
      const notEnrolled = member({ id: "not-enrolled" as Guid, resetPasswordEnrolled: false });
      await setup(
        { useGroups: true, canManageUsers: false, canManageUsersPassword: true },
        [notEnrolled],
        {},
        { resetPasswordPolicyEnabled: true },
      );
      memberActionsService.allowResetPassword.mockReturnValue(false);

      expect(component.displayedColumns()).toEqual(["name", "status", "type", "groupNames"]);
    });

    it("shows Collections when the organization doesn't use groups", async () => {
      await setup({ useGroups: false }, []);

      expect(component.displayedColumns()).toEqual(["name", "status", "type", "collectionNames"]);
    });
  });

  describe("selection", () => {
    it("is uncapped when the admin can manage users, so each bulk action applies its own limit", async () => {
      await setup({ canManageUsers: true }, []);

      expect(component.selection()).toEqual({ multiple: true });
    });

    it("is off when the admin can't manage users", async () => {
      await setup({ canManageUsers: false }, []);

      expect(component.selection()).toBeUndefined();
    });

    it("clears on reload, so the bulk actions bar doesn't keep the previous load's members", async () => {
      await setup({ canManageUsers: true }, [member({ id: "a" as Guid })]);
      const selectionModel = new TableSelectionModel<OrganizationUserView>({
        multiple: true,
        rows: component.members,
      });
      selectionModel.select(...component.members());
      component.membersTable = () => ({ selectionModel: signal(selectionModel) });

      await component.load({ id: ORG_ID } as Organization);

      expect(selectionModel.count()).toBe(0);
    });
  });

  describe("sorting", () => {
    beforeEach(async () => {
      await setup({}, []);
    });

    it("sorts by name, falling back to email when there's no name", () => {
      const rows = [
        member({ name: "Carol" }),
        member({ name: undefined, email: "bob@example.com" }),
        member({ name: "Alice" }),
      ];

      expect(rows.sort(component.sortByName).map((r) => r.name ?? r.email)).toEqual([
        "Alice",
        "bob@example.com",
        "Carol",
      ]);
    });

    it("sorts by status in badge order", () => {
      const rows = [
        OrganizationUserStatusType.Revoked,
        OrganizationUserStatusType.Confirmed,
        OrganizationUserStatusType.Accepted,
        OrganizationUserStatusType.Invited,
        OrganizationUserStatusType.Staged,
      ].map((status) => member({ status }));

      expect(rows.sort(component.sortByStatus).map((r) => r.status)).toEqual([
        OrganizationUserStatusType.Staged,
        OrganizationUserStatusType.Invited,
        OrganizationUserStatusType.Accepted,
        OrganizationUserStatusType.Confirmed,
        OrganizationUserStatusType.Revoked,
      ]);
    });

    it("sorts by role in filter order", () => {
      const rows = [
        OrganizationUserType.Custom,
        OrganizationUserType.Owner,
        OrganizationUserType.Admin,
        OrganizationUserType.User,
      ].map((type) => member({ type }));

      expect(rows.sort(component.sortByRole).map((r) => r.type)).toEqual([
        OrganizationUserType.User,
        OrganizationUserType.Admin,
        OrganizationUserType.Owner,
        OrganizationUserType.Custom,
      ]);
    });

    it("sorts groups by the first group, then by how many there are", () => {
      const rows = [
        member({ id: "b" as Guid, groupNames: ["Sales"] }),
        member({ id: "a2" as Guid, groupNames: ["Admins", "Sales"] }),
        member({ id: "none" as Guid, groupNames: [] }),
        member({ id: "a1" as Guid, groupNames: ["Admins"] }),
      ];

      expect(rows.sort(component.sortByGroups).map((r) => r.id)).toEqual(["none", "a1", "a2", "b"]);
    });
  });

  describe("needs confirmation first", () => {
    const members = [
      member({ id: "carol" as Guid, name: "Carol" }),
      member({ id: "zoe" as Guid, name: "Zoe", status: OrganizationUserStatusType.Accepted }),
      member({ id: "alice" as Guid, name: "Alice" }),
      member({ id: "bob" as Guid, name: "Bob", status: OrganizationUserStatusType.Accepted }),
    ];
    const ids = (rows: OrganizationUserView[]) => rows.map((r) => r.id);

    // The test template is empty, so stand in for the table's sort and filter state.
    let sort: WritableSignal<SortState>;
    let filterValues: WritableSignal<MemberFilters>;

    beforeEach(async () => {
      await setup({}, members);
      sort = signal<SortState>({ direction: "asc" });
      filterValues = signal<MemberFilters>({});
      component.membersTable = () => ({ sort, filterValues });
    });

    it("puts Accepted members first, each part by name, when there's no column sort", () => {
      expect(ids(component.tableRows())).toEqual(["bob", "zoe", "alice", "carol"]);
    });

    it("keeps the plain name order when a filter or search is set", () => {
      filterValues.set({ search: "o" });

      expect(ids(component.tableRows())).toEqual(["alice", "bob", "carol", "zoe"]);
    });

    it("puts Accepted members first again once filters are cleared", () => {
      filterValues.set({ role: [OrganizationUserType.Admin] });
      expect(ids(component.tableRows())).toEqual(["alice", "bob", "carol", "zoe"]);

      filterValues.set({ role: [] });
      expect(ids(component.tableRows())).toEqual(["bob", "zoe", "alice", "carol"]);
    });

    it("sorts Accepted members first by Name ascending", () => {
      sort.set({ column: "name", direction: "asc" });

      expect(ids([...members].sort(component.nameSortFn()))).toEqual([
        "bob",
        "zoe",
        "alice",
        "carol",
      ]);
    });

    it.each([
      ["Name descending", { column: "name", direction: "desc" } as const],
      ["another column", { column: "status", direction: "asc" } as const],
    ])("gives Accepted members no special place when sorted by %s", (_, state) => {
      sort.set(state);

      expect(component.nameSortFn()).toBe(component.sortByName);
      expect(ids(component.tableRows())).toEqual(["alice", "bob", "carol", "zoe"]);
    });

    it("uses the plain name sort when Name ascending is filtered", () => {
      sort.set({ column: "name", direction: "asc" });
      filterValues.set({ status: [OrganizationUserStatusType.Accepted] });

      expect(component.nameSortFn()).toBe(component.sortByName);
    });

    it("shows the status berry only for Accepted members", () => {
      expect(members.filter((m) => component.needsConfirmation(m)).map((m) => m.id)).toEqual([
        "zoe",
        "bob",
      ]);
    });
  });

  describe("groups filter", () => {
    const accessNames = new Map([
      ["g-sales", "Sales"],
      ["g-admins", "Admins"],
      ["g-admins-2", "Admins"],
      ["g-empty", "Empty"],
    ]);
    const members = [
      member({ id: "a" as Guid, groups: ["g-sales", "g-admins"] }),
      member({ id: "b" as Guid, groups: ["g-admins-2"] }),
      member({ id: "c" as Guid, groups: [] }),
    ];
    const ids = (filters: object) =>
      members.filter((m) => component.filter(m, filters)).map((m) => m.id);

    beforeEach(async () => {
      await setup({ useGroups: true }, members, {}, { accessNames });
    });

    it("offers every group in the organization by ID, sorted by name", () => {
      expect(component.accessOptions()).toEqual([
        { id: "g-admins", name: "Admins" },
        { id: "g-admins-2", name: "Admins" },
        { id: "g-empty", name: "Empty" },
        { id: "g-sales", name: "Sales" },
      ]);
    });

    it("builds a chip per group for each member, keyed by ID and sorted by name", () => {
      expect(component.accessChips().get(members[0])).toEqual([
        { id: "g-admins", label: "Admins", startIcon: "bwi-users" },
        { id: "g-sales", label: "Sales", startIcon: "bwi-users" },
      ]);
      expect(component.accessChips().get(members[2])).toEqual([]);
    });

    it("keeps every member when no group is checked", () => {
      expect(ids({})).toEqual(["a", "b", "c"]);
      expect(ids({ access: [] })).toEqual(["a", "b", "c"]);
    });

    it("keeps members in any checked group, telling apart groups that share a name", () => {
      expect(ids({ access: ["g-admins"] })).toEqual(["a"]);
      expect(ids({ access: ["g-admins", "g-admins-2"] })).toEqual(["a", "b"]);
    });
  });

  describe("collections filter", () => {
    const members = [
      member({ id: "a" as Guid, collections: [{ id: "c-1" }] as any }),
      member({ id: "b" as Guid, collections: [{ id: "c-2" }] as any }),
    ];

    beforeEach(async () => {
      await setup(
        { useGroups: false },
        members,
        {},
        { accessNames: new Map([["c-1", "Finance"]]) },
      );
    });

    it("keeps members who can access any checked collection", () => {
      expect(
        members.filter((m) => component.filter(m, { access: ["c-1"] })).map((m) => m.id),
      ).toEqual(["a"]);
    });

    it("builds collection chips", () => {
      expect(component.accessChips().get(members[0])).toEqual([
        { id: "c-1", label: "Finance", startIcon: "bwi-collection-shared" },
      ]);
    });
  });

  describe("hasNoAccessOptions", () => {
    it("is false when the organization has groups to filter by", async () => {
      await setup(
        { useGroups: true },
        [member()],
        {},
        {
          accessNames: new Map([["g-sales", "Sales"]]),
        },
      );

      expect(component.hasNoAccessOptions()).toBe(false);
    });

    it("is true when the organization has no groups, so the Groups filter chip is disabled", async () => {
      await setup({ useGroups: true }, [member()]);

      expect(component.accessOptions()).toEqual([]);
      expect(component.hasNoAccessOptions()).toBe(true);
    });

    it("is true when an organization without groups has no collections", async () => {
      await setup({ useGroups: false }, [member()]);

      expect(component.hasNoAccessOptions()).toBe(true);
    });

    it("is false before the first load, so the chip doesn't flash disabled", async () => {
      await setup({ useGroups: true }, [member()]);
      component.firstLoaded.set(false);

      expect(component.hasNoAccessOptions()).toBe(false);
    });
  });

  describe("role filter", () => {
    const members = [
      member({ id: "owner" as Guid, type: OrganizationUserType.Owner }),
      member({ id: "admin" as Guid, type: OrganizationUserType.Admin }),
      member({ id: "user" as Guid, type: OrganizationUserType.User }),
      member({ id: "custom" as Guid, type: OrganizationUserType.Custom }),
    ];

    beforeEach(async () => {
      await setup({}, members);
    });

    it("keeps only members with a checked role", () => {
      expect(
        members
          .filter((m) =>
            component.filter(m, {
              role: [OrganizationUserType.Owner, OrganizationUserType.Custom],
            }),
          )
          .map((m) => m.id),
      ).toEqual(["owner", "custom"]);
    });
  });

  describe("products filter", () => {
    const members = [
      member({ id: "sm" as Guid, accessSecretsManager: true }),
      member({ id: "pam" as Guid, accessPam: true }),
      member({ id: "none" as Guid }),
    ];
    const ids = (product: MemberProductFilter[]) =>
      members.filter((m) => component.filter(m, { product })).map((m) => m.id);

    it("keeps members with any checked product", async () => {
      await setup({}, members);

      expect(ids([MemberProductFilter.SecretsManager])).toEqual(["sm"]);
      expect(ids([MemberProductFilter.PrivilegedControls])).toEqual(["pam"]);
      expect(
        ids([MemberProductFilter.SecretsManager, MemberProductFilter.PrivilegedControls]),
      ).toEqual(["sm", "pam"]);
    });

    it("offers Secrets Manager when the organization has it", async () => {
      await setup({ useSecretsManager: true }, []);

      expect(component.canUseSecretsManager()).toBe(true);
      expect(component.canUsePrivilegedControls()).toBe(false);
    });

    it.each([
      [true, true, true],
      [true, false, false],
      [false, true, false],
    ])(
      "offers Privileged controls when usePam is %s and the flag is %s: %s",
      async (usePam, pamFlag, expected) => {
        await setup({ usePam }, [], {}, { pamFlag });

        expect(component.canUsePrivilegedControls()).toBe(expected);
      },
    );
  });

  describe("policies filter", () => {
    const members = [
      member({ id: "both" as Guid, resetPasswordEnrolled: true, twoFactorEnabled: true }),
      member({ id: "enrolled" as Guid, resetPasswordEnrolled: true }),
      member({ id: "two-step" as Guid, twoFactorEnabled: true }),
      member({ id: "neither" as Guid }),
    ];
    const ids = (policies: (AccountRecoveryFilter | TwoFactorFilter)[]) =>
      members.filter((m) => component.filter(m, { policies })).map((m) => m.id);

    it("narrows within a section and across sections", async () => {
      await setup({}, members);

      expect(ids([])).toEqual(["both", "enrolled", "two-step", "neither"]);
      expect(ids([AccountRecoveryFilter.Enrolled])).toEqual(["both", "enrolled"]);
      expect(ids([TwoFactorFilter.Inactive])).toEqual(["enrolled", "neither"]);
      expect(ids([AccountRecoveryFilter.Enrolled, TwoFactorFilter.Inactive])).toEqual(["enrolled"]);
    });

    it.each([
      [true, true, true],
      [true, false, false],
      [false, true, false],
    ])(
      "offers Account recovery when useResetPassword is %s and the policy is %s: %s",
      async (useResetPassword, resetPasswordPolicyEnabled, expected) => {
        await setup({ useResetPassword }, [], {}, { resetPasswordPolicyEnabled });

        expect(component.showAccountRecoverySection()).toBe(expected);
      },
    );

    it("offers Account recovery to admins who can't manage users", async () => {
      await setup(
        { useResetPassword: true, canManageUsers: false },
        [],
        {},
        { resetPasswordPolicyEnabled: true },
      );

      expect(component.showAccountRecoverySection()).toBe(true);
    });

    it("shows the key icon only for enrolled members when account recovery is on", async () => {
      await setup({ useResetPassword: true }, members, {}, { resetPasswordPolicyEnabled: true });

      expect(members.filter((m) => component.showEnrolledStatus(m)).map((m) => m.id)).toEqual([
        "both",
        "enrolled",
      ]);
    });

    it("hides the key icon when the account recovery policy is off", async () => {
      await setup({ useResetPassword: true }, members);

      expect(members.some((m) => component.showEnrolledStatus(m))).toBe(false);
    });
  });

  it("requires a member to match every filter and the search", async () => {
    const members = [
      member({
        id: "match" as Guid,
        name: "Alice",
        type: OrganizationUserType.Admin,
        groups: ["g-1"],
        accessSecretsManager: true,
      }),
      member({
        id: "wrong-role" as Guid,
        name: "Alice",
        type: OrganizationUserType.User,
        groups: ["g-1"],
        accessSecretsManager: true,
      }),
      member({
        id: "no-product" as Guid,
        name: "Alice",
        type: OrganizationUserType.Admin,
        groups: ["g-1"],
      }),
      member({
        id: "revoked" as Guid,
        name: "Alice",
        status: OrganizationUserStatusType.Revoked,
        type: OrganizationUserType.Admin,
        groups: ["g-1"],
        accessSecretsManager: true,
      }),
      member({
        id: "other-name" as Guid,
        name: "Bob",
        email: "bob@example.com",
        type: OrganizationUserType.Admin,
        groups: ["g-1"],
        accessSecretsManager: true,
      }),
    ];
    await setup({ useGroups: true }, members);

    const filters = {
      search: "ali",
      role: [OrganizationUserType.Admin],
      access: ["g-1"],
      product: [MemberProductFilter.SecretsManager],
    };

    expect(members.filter((m) => component.filter(m, filters)).map((m) => m.id)).toEqual(["match"]);
  });

  describe("search", () => {
    const members = [
      member({ id: "id-alice" as Guid, name: "Alice", email: "alice@example.com" }),
      member({ id: "id-bob" as Guid, name: undefined, email: "bob@example.com" }),
    ];

    beforeEach(async () => {
      await setup({}, members);
    });

    it.each([
      ["name", "ALI", ["id-alice"]],
      ["email", "bob@", ["id-bob"]],
      ["member ID", "id-b", ["id-bob"]],
      ["nothing", "nobody", []],
    ])("matches on %s", (_, search, ids) => {
      expect(members.filter((m) => component.filter(m, { search })).map((m) => m.id)).toEqual(ids);
    });

    it("keeps every member when the search is empty", () => {
      expect(members.filter((m) => component.filter(m, { search: "" }))).toEqual(members);
    });
  });

  describe("status filter", () => {
    const members = [
      member({ id: "confirmed" as Guid }),
      member({ id: "revoked" as Guid, status: OrganizationUserStatusType.Revoked }),
    ];

    beforeEach(async () => {
      await setup({}, members);
    });

    it("hides revoked members by default", () => {
      expect(members.filter((m) => component.filter(m, {})).map((m) => m.id)).toEqual([
        "confirmed",
      ]);
    });

    it("shows revoked members whose reason is checked", () => {
      expect(
        members.filter((m) => component.filter(m, { status: ["revoked-0"] })).map((m) => m.id),
      ).toEqual(["revoked"]);
    });

    it("hides the Staged option without staged members", () => {
      expect(component.hasStagedMembers()).toBe(false);
    });
  });

  describe("status tooltip", () => {
    beforeEach(async () => {
      await setup({}, []);
    });

    it("explains why a revoked member was revoked", () => {
      expect(
        component.statusTooltip(
          member({
            status: OrganizationUserStatusType.Revoked,
            revocationReason: RevocationReasonType.TwoFactorPolicyNonCompliance,
          }),
        ),
      ).toBe("revocationReasonTwoFactorNonCompliance");
    });

    it("falls back to the unknown reason when none is recorded", () => {
      expect(component.statusTooltip(member({ status: OrganizationUserStatusType.Revoked }))).toBe(
        "revocationReasonNotLogged",
      );
    });

    it("has no tooltip for members who aren't revoked", () => {
      expect(component.statusTooltip(member())).toBe("");
    });
  });

  it("shows the Staged option with staged members", async () => {
    await setup({}, [member({ status: OrganizationUserStatusType.Staged })]);

    expect(component.hasStagedMembers()).toBe(true);
  });

  describe("Event Logs deep link", () => {
    const confirmed = member({ id: "confirmed" as Guid });
    const invited = member({ id: "invited" as Guid, status: OrganizationUserStatusType.Invited });

    it("seeds the table's search from ?search=", async () => {
      await setup({}, [], { search: "alice" });

      expect(component.initialFilters()).toEqual({ search: "alice" });
    });

    it("seeds no search without ?search=", async () => {
      await setup({}, []);

      expect(component.initialFilters()).toEqual({});
    });

    it("opens the event log for a confirmed member, then drops the plain keys", async () => {
      await setup({}, [confirmed], { search: "alice", viewEvents: "confirmed" });

      expect(memberDialogManager.openEventsDialog).toHaveBeenCalledWith(
        confirmed,
        component.organization(),
      );
      expect(router.navigate).toHaveBeenCalledWith([], {
        relativeTo: expect.anything(),
        queryParams: { search: null, viewEvents: null },
        queryParamsHandling: "merge",
        replaceUrl: true,
      });
    });

    it("opens the event log for a member who isn't confirmed", async () => {
      await setup({}, [invited], { viewEvents: "invited" });

      expect(memberDialogManager.openEventsDialog).toHaveBeenCalledWith(
        invited,
        component.organization(),
      );
      expect(router.navigate).toHaveBeenCalledTimes(1);
    });

    it("doesn't open the event log for an unknown member", async () => {
      await setup({}, [confirmed], { viewEvents: "unknown" });

      expect(memberDialogManager.openEventsDialog).not.toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledTimes(1);
    });

    it("doesn't navigate without deep link keys", async () => {
      await setup({}, [confirmed]);

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("doesn't reopen the event log when the members reload", async () => {
      await setup({}, [confirmed], { viewEvents: "confirmed" });
      memberDialogManager.openEventsDialog.mockClear();

      await component.load(component.organization());

      expect(memberDialogManager.openEventsDialog).not.toHaveBeenCalled();
    });
  });

  describe("export Privileged Controls column", () => {
    const members = [member()];

    it.each([
      [true, true, true],
      [true, false, false],
      [false, true, false],
    ])(
      "passes the column choice when usePam is %s and the flag is %s: %s",
      async (usePam, pamFlag, expected) => {
        await setup({ canManageUsers: true, usePam }, members, {}, { pamFlag });
        memberExportService.getMemberExport.mockReturnValue({ success: true });

        component.exportMembers();

        expect(memberExportService.getMemberExport).toHaveBeenCalledWith(members, expected);
      },
    );
  });

  describe("toolbar actions", () => {
    const members = [member()];
    let organization: Organization;

    beforeEach(async () => {
      await setup({ canManageUsers: true }, members);
      organization = component.organization();
      memberService.loadMembers.mockClear();
    });

    it("exports every member and toasts the success", () => {
      memberExportService.getMemberExport.mockReturnValue({ success: true });

      component.exportMembers();

      expect(memberExportService.getMemberExport).toHaveBeenCalledWith(members, false);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "dataExportSuccess",
      });
    });

    it("shows the export error", () => {
      memberExportService.getMemberExport.mockReturnValue({
        success: false,
        error: { message: "noMembersToExport" },
      });

      component.exportMembers();

      expect(validationService.showError).toHaveBeenCalledWith("noMembersToExport");
    });

    it("opens the invite dialog with the members and reloads when saved", async () => {
      memberDialogManager.openInviteDialog.mockResolvedValue(MemberDialogResult.Saved);

      await component.invite(organization);

      expect(memberDialogManager.openInviteDialog).toHaveBeenCalledWith(
        organization,
        billingMetadata,
        members,
      );
      expect(memberService.loadMembers).toHaveBeenCalledTimes(1);
    });

    it("doesn't invite when the seat limit blocks it", async () => {
      billingConstraint.seatLimitReached.mockResolvedValue(true);

      await component.invite(organization);

      expect(memberDialogManager.openInviteDialog).not.toHaveBeenCalled();
    });
  });

  describe("noMatches", () => {
    it("is false when the organization has no members, so the empty state reads as none invited", async () => {
      await setup({ canManageUsers: true }, []);

      expect(component.noMatches()).toBe(false);
    });

    it("is true when the organization has members, so an empty table means filters hide them", async () => {
      await setup({ canManageUsers: true }, [member()]);

      expect(component.noMatches()).toBe(true);
    });
  });

  describe("rangeLabel", () => {
    beforeEach(async () => {
      await setup({}, []);
    });

    it("reads the page range and the total", () => {
      expect(component.rangeLabel({ start: 1, end: 10, total: 150 })).toBe(
        "memberRangeOfTotal 1 10 150",
      );
    });

    it("reads 0 members when there are none", () => {
      expect(component.rangeLabel({ start: 0, end: 0, total: 0 })).toBe("memberCount 0");
    });

    it("uses the singular for one member", () => {
      expect(component.rangeLabel({ start: 1, end: 1, total: 1 })).toBe("memberCountSingular");
    });
  });

  describe("row actions", () => {
    const user = member({ id: "member-1" as Guid });
    let organization: Organization;

    beforeEach(async () => {
      await setup({ canManageUsers: true, useGroups: true }, [user]);
      organization = component.organization();
      memberService.loadMembers.mockClear();
    });

    it("opens the edit dialog on the given tab", async () => {
      await component.edit(user, organization, MemberDialogTab.Groups);

      expect(memberDialogManager.openEditDialog).toHaveBeenCalledWith(
        user,
        organization,
        billingMetadata,
        MemberDialogTab.Groups,
      );
    });

    it("opens the edit dialog on the Details tab by default", async () => {
      await component.edit(user, organization);

      expect(memberDialogManager.openEditDialog).toHaveBeenCalledWith(
        user,
        organization,
        billingMetadata,
        MemberDialogTab.Details,
      );
    });

    it.each([
      MemberDialogResult.Saved,
      MemberDialogResult.Deleted,
      MemberDialogResult.Revoked,
      MemberDialogResult.Restored,
    ])("reloads after the edit dialog closes with %s", async (result) => {
      memberDialogManager.openEditDialog.mockResolvedValue(result);

      await component.edit(user, organization);

      expect(memberService.loadMembers).toHaveBeenCalledTimes(1);
    });

    it("doesn't reload when the edit dialog is dismissed", async () => {
      memberDialogManager.openEditDialog.mockResolvedValue(undefined);

      await component.edit(user, organization);

      expect(memberService.loadMembers).not.toHaveBeenCalled();
    });

    it.each(["revoke", "remove", "delete"] as const)(
      "asks to confirm %s in the single-member dialog",
      async (action) => {
        memberDialogManager.openMemberActionConfirm.mockResolvedValue(false);
        const handler = { revoke: "revoke", remove: "remove", delete: "deleteUser" }[action];

        await component[handler](user, organization);

        expect(memberDialogManager.openMemberActionConfirm).toHaveBeenCalledWith({
          action,
          members: [user],
          selfExcluded: false,
          organizationName: organization.name,
          single: true,
        });
      },
    );

    it("revokes after confirmation, toasts and reloads", async () => {
      memberDialogManager.openMemberActionConfirm.mockResolvedValue(true);
      memberActionsService.revokeUser.mockResolvedValue({ success: true });

      await component.revoke(user, organization);

      expect(memberActionsService.revokeUser).toHaveBeenCalledWith(organization, user.id);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "revokedUserId Alice",
      });
      expect(memberService.loadMembers).toHaveBeenCalledTimes(1);
    });

    it("does nothing when the revoke confirmation is cancelled", async () => {
      memberDialogManager.openMemberActionConfirm.mockResolvedValue(false);

      await component.revoke(user, organization);

      expect(memberActionsService.revokeUser).not.toHaveBeenCalled();
      expect(memberService.loadMembers).not.toHaveBeenCalled();
    });

    it("reloads after removing a member", async () => {
      memberDialogManager.openMemberActionConfirm.mockResolvedValue(true);
      memberActionsService.removeUser.mockResolvedValue({ success: true });

      await component.remove(user, organization);

      expect(memberService.loadMembers).toHaveBeenCalledTimes(1);
    });

    it("reloads after deleting a member", async () => {
      memberDialogManager.openMemberActionConfirm.mockResolvedValue(true);
      memberActionsService.deleteUser.mockResolvedValue({ success: true });

      await component.deleteUser(user, organization);

      expect(memberActionsService.deleteUser).toHaveBeenCalledWith(organization, user.id);
      expect(memberService.loadMembers).toHaveBeenCalledTimes(1);
    });

    it("toasts the error and doesn't reload when an action fails", async () => {
      memberActionsService.reinviteUser.mockReturnValue(of({ success: false, error: "Oops" }));

      await component.reinvite(user, organization);

      expect(toastService.showToast).toHaveBeenCalledWith({ variant: "error", message: "Oops" });
      expect(memberService.loadMembers).not.toHaveBeenCalled();
    });

    it("doesn't send an invite when the seat limit blocks it", async () => {
      billingConstraint.seatLimitReached.mockResolvedValue(true);

      await component.sendInvite(user, organization);

      expect(memberActionsService.sendInvite).not.toHaveBeenCalled();
    });

    it("checks the restore seat limit before restoring", async () => {
      memberActionsService.restoreUser.mockResolvedValue({ success: true });

      await component.restore(user, organization);

      expect(billingConstraint.seatLimitReached).toHaveBeenCalledWith(
        undefined,
        organization,
        "restore",
      );
      expect(memberActionsService.restoreUser).toHaveBeenCalledWith(organization, user.id);
      expect(memberService.loadMembers).toHaveBeenCalledTimes(1);
    });

    it("doesn't confirm when the member has no public key", async () => {
      memberActionsService.getPublicKeyForConfirm.mockResolvedValue(null);

      await component.confirm(user, organization);

      expect(memberActionsService.confirmUser).not.toHaveBeenCalled();
    });

    it("checks account recovery with the reset password policy", async () => {
      memberActionsService.allowResetPassword.mockReturnValue(true);

      expect(component.allowResetPassword(user, organization)).toBe(true);
      expect(memberActionsService.allowResetPassword).toHaveBeenCalledWith(
        user,
        organization,
        false,
      );
    });
  });

  describe("row menu", () => {
    const ADMIN_USER_ID = "admin-user" as UserId;

    /** A real view, so the row menu can call its `can*` methods. */
    function view(
      status: OrganizationUserStatusType,
      {
        type = OrganizationUserType.User,
        claimed = false,
        userId = `user-${status}` as UserId,
      }: { type?: OrganizationUserType; claimed?: boolean; userId?: UserId | null } = {},
    ): OrganizationUserView {
      return new OrganizationUserView({
        id: `member-${status}-${type}-${String(userId)}` as Guid,
        userId: userId as UserId,
        email: "member@example.com",
        type,
        revocationReason: RevocationReasonType.Unknown,
        status,
        permissions: new PermissionsApi(),
        avatarColor: "#175ddc",
        name: "Member",
        claimedByOrganization: claimed,
      });
    }

    async function menuFor(
      target: OrganizationUserView,
      organization: Partial<Organization> = {},
      recoverable = false,
    ): Promise<string[]> {
      await setup(
        {
          canManageUsers: true,
          useEvents: true,
          isOwner: true,
          type: OrganizationUserType.Owner,
          userId: ADMIN_USER_ID,
          ...organization,
        },
        [target],
      );
      memberActionsService.allowResetPassword.mockReturnValue(recoverable);
      return component.rowMenus().get(component.members()[0]);
    }

    it("orders an active claimed member's items", async () => {
      expect(
        await menuFor(view(OrganizationUserStatusType.Confirmed, { claimed: true }), {}, true),
      ).toEqual([
        MemberRowAction.Edit,
        MemberRowAction.EventLogs,
        MemberRowAction.RecoverAccount,
        MemberRowAction.Revoke,
        MemberRowAction.Delete,
      ]);
    });

    it.each([
      [
        OrganizationUserStatusType.Staged,
        [
          MemberRowAction.Invite,
          MemberRowAction.Edit,
          MemberRowAction.EventLogs,
          MemberRowAction.Revoke,
          MemberRowAction.Remove,
        ],
      ],
      [
        OrganizationUserStatusType.Invited,
        [
          MemberRowAction.ResendInvite,
          MemberRowAction.Edit,
          MemberRowAction.EventLogs,
          MemberRowAction.Revoke,
          MemberRowAction.Remove,
        ],
      ],
      [
        OrganizationUserStatusType.Accepted,
        [
          MemberRowAction.Confirm,
          MemberRowAction.Edit,
          MemberRowAction.EventLogs,
          MemberRowAction.Revoke,
          MemberRowAction.Remove,
        ],
      ],
      [
        OrganizationUserStatusType.Revoked,
        [
          MemberRowAction.Restore,
          MemberRowAction.Edit,
          MemberRowAction.EventLogs,
          MemberRowAction.Remove,
        ],
      ],
    ])("shows status %s its own actions first", async (status, expected) => {
      expect(await menuFor(view(status))).toEqual(expected);
    });

    it("never shows Member role, Groups or Collections", async () => {
      const items = await menuFor(view(OrganizationUserStatusType.Confirmed));

      expect(items).not.toContain("memberRole");
      expect(items).not.toContain("groups");
      expect(items).not.toContain("collections");
      expect(items).toContain(MemberRowAction.Edit);
    });

    it("hides Revoke, Remove and Delete on the admin's own row", async () => {
      expect(
        await menuFor(
          view(OrganizationUserStatusType.Confirmed, { claimed: true, userId: ADMIN_USER_ID }),
        ),
      ).toEqual([MemberRowAction.Edit, MemberRowAction.EventLogs]);
    });

    it("hides Restore, Revoke, Remove and Delete when an Admin opens an Owner's menu", async () => {
      const admin = { isOwner: false, type: OrganizationUserType.Admin };

      expect(
        await menuFor(
          view(OrganizationUserStatusType.Revoked, { type: OrganizationUserType.Owner }),
          admin,
        ),
      ).toEqual([MemberRowAction.Edit, MemberRowAction.EventLogs]);
    });

    it.each([OrganizationUserType.Admin, OrganizationUserType.Owner])(
      "hides Revoke, Remove and Delete when a Custom user opens a %s's menu",
      async (type) => {
        const custom = { isOwner: false, type: OrganizationUserType.Custom };

        expect(
          await menuFor(
            view(OrganizationUserStatusType.Confirmed, { type, claimed: true }),
            custom,
          ),
        ).toEqual([MemberRowAction.Edit, MemberRowAction.EventLogs]);
      },
    );

    it.each([OrganizationUserStatusType.Staged, OrganizationUserStatusType.Invited])(
      "hides Delete account for a claimed member with status %s",
      async (status) => {
        const items = await menuFor(view(status, { claimed: true, userId: null }));

        expect(items).not.toContain(MemberRowAction.Delete);
      },
    );

    it("hides View event logs when the organization doesn't use events", async () => {
      const items = await menuFor(view(OrganizationUserStatusType.Confirmed), {
        useEvents: false,
      });

      expect(items).not.toContain(MemberRowAction.EventLogs);
    });
  });

  describe("read-only admin who can recover accounts", () => {
    const enrolled = member({ id: "enrolled" as Guid, resetPasswordEnrolled: true });
    const notEnrolled = member({ id: "not-enrolled" as Guid, resetPasswordEnrolled: false });
    let organization: Organization;

    beforeEach(async () => {
      await setup(
        { canManageUsers: false, canManageUsersPassword: true, useResetPassword: true },
        [enrolled, notEnrolled],
        {},
        { resetPasswordPolicyEnabled: true },
      );
      organization = component.organization();
      memberActionsService.allowResetPassword.mockImplementation(
        (user) => user.resetPasswordEnrolled,
      );
      memberService.loadMembers.mockClear();
    });

    it("allows recovering a member who's enrolled in account recovery", () => {
      expect(component.allowResetPassword(enrolled, organization)).toBe(true);
      expect(memberActionsService.allowResetPassword).toHaveBeenCalledWith(
        enrolled,
        organization,
        true,
      );
    });

    it("doesn't allow recovering a member who isn't enrolled, so their row shows no action", () => {
      expect(component.allowResetPassword(notEnrolled, organization)).toBe(false);
    });

    it("has no selection, so no checkbox column", () => {
      expect(component.selection()).toBeUndefined();
    });

    it("opens the member dialog, which the dialog manager makes read-only", async () => {
      await component.edit(notEnrolled, organization);

      expect(memberDialogManager.openEditDialog).toHaveBeenCalledWith(
        notEnrolled,
        organization,
        billingMetadata,
        MemberDialogTab.Details,
      );
    });

    it("opens the account recovery dialog and reloads when it succeeds", async () => {
      memberDialogManager.openAccountRecoveryDialog.mockResolvedValue(
        AccountRecoveryDialogResultType.Ok,
      );

      await component.resetPassword(enrolled, organization);

      expect(memberDialogManager.openAccountRecoveryDialog).toHaveBeenCalledWith(
        enrolled,
        organization,
      );
      expect(memberService.loadMembers).toHaveBeenCalled();
    });

    it("doesn't reload when the account recovery dialog is dismissed", async () => {
      memberDialogManager.openAccountRecoveryDialog.mockResolvedValue(undefined);

      await component.resetPassword(enrolled, organization);

      expect(memberService.loadMembers).not.toHaveBeenCalled();
    });
  });
  describe("remembered view", () => {
    const storedView: MembersTableViewState = {
      filters: { search: "alice", status: [OrganizationUserStatusType.Invited] },
      sortColumn: "status",
      sortDirection: "desc",
      pageSize: 50,
    };

    it("reads this organization's remembered members view", async () => {
      await setup({}, [], {}, { storedView });

      expect(tableState.state$).toHaveBeenCalledWith(USER_ID, ORG_ID, "members");
    });

    it("seeds the table's search and filters from the remembered view", async () => {
      await setup({}, [], {}, { storedView });

      expect(component.initialFilters()).toEqual({
        search: "alice",
        status: [OrganizationUserStatusType.Invited],
      });
    });

    it("restores the remembered sort and page size", async () => {
      await setup({}, [], {}, { storedView });

      expect(component.sort()).toEqual({ column: "status", direction: "desc" });
      expect(component.pageSize()).toBe(50);
    });

    it("ignores a remembered sort on a column the table doesn't have", async () => {
      await setup({}, [], {}, { storedView: { sortColumn: "options", sortDirection: "desc" } });

      expect(component.sort()).toEqual({ direction: "asc" });
    });

    it.each([
      ["a members.* param", { "members.role": "2" }],
      ["an Event Logs deep link", { viewEvents: "confirmed" }],
    ])("doesn't layer the remembered view over a URL with %s", async (_, queryParams) => {
      await setup({}, [], queryParams, { storedView });

      expect(component.initialFilters()).toEqual({});
      expect(component.sort()).toEqual({ direction: "asc" });
      expect(component.pageSize()).toBe(10);
    });

    it("remembers the table's view when the page is left", async () => {
      await setup({}, []);
      component.lastFilterValues.set({ search: "bob", role: [OrganizationUserType.Admin] });
      component.sort.set({ column: "name", direction: "desc" });
      component.pageSize.set(25);

      fixture.destroy();

      expect(tableState.save).toHaveBeenCalledWith(USER_ID, ORG_ID, "members", {
        filters: { search: "bob", role: [OrganizationUserType.Admin] },
        sortColumn: "name",
        sortDirection: "desc",
        pageSize: 25,
      });
    });

    it("keeps the remembered search over one from an Event Logs deep link", async () => {
      await setup({}, [], { search: "carol" }, { storedView });
      component.lastFilterValues.set({ search: "carol" });

      fixture.destroy();

      expect(tableState.save).toHaveBeenCalledWith(
        USER_ID,
        ORG_ID,
        "members",
        expect.objectContaining({ filters: { search: "alice" } }),
      );
    });

    it("saves nothing if the table never rendered", async () => {
      await setup({}, []);

      fixture.destroy();

      expect(tableState.save).not.toHaveBeenCalled();
    });
  });
});
