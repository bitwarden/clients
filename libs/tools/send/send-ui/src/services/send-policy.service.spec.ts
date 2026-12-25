import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { PolicyData } from "@bitwarden/common/admin-console/models/data/policy.data";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { SendDisabledReason } from "@bitwarden/common/tools/models/send-disabled-reason";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { OrganizationId, PolicyId, UserId } from "@bitwarden/common/types/guid";

import { SendPolicyService } from "..";

const userId = "test-user-id" as UserId;

function makePolicy(
  data: Record<string, unknown> | null,
  organizationId: string = "test-org-id",
): Policy {
  return new Policy({
    id: "test-policy-id" as PolicyId,
    organizationId,
    type: PolicyType.DisableSend,
    data: data as PolicyData["data"],
    enabled: true,
    revisionDate: new Date().toISOString(),
  });
}

describe("SendPolicyService", () => {
  let service: SendPolicyService;

  const policyServiceMock = mock<PolicyService>();
  const configServiceMock = mock<ConfigService>();
  const organizationServiceMock = mock<OrganizationService>();

  beforeEach(() => {
    const testBed = TestBed.configureTestingModule({
      providers: [
        { provide: PolicyService, useValue: policyServiceMock },
        { provide: ConfigService, useValue: configServiceMock },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: OrganizationService, useValue: organizationServiceMock },
        SendPolicyService,
      ],
    });
    service = testBed.inject(SendPolicyService);
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it("should be created", () => {
    expect(service).toBeTruthy();
  });

  describe("disableSend$", () => {
    it("emits true when SendControls policy has disableSend: true", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy({ disableSend: true })]));
      policyServiceMock.policyAppliesToUser$
        .calledWith(PolicyType.DisableSend, userId)
        .mockReturnValue(of(false));

      expect(await firstValueFrom(service.disableSend$)).toBe(true);
    });

    it("emits false when SendControls policy has disableSend: false and no legacy policy", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy({ disableSend: false })]));
      policyServiceMock.policyAppliesToUser$
        .calledWith(PolicyType.DisableSend, userId)
        .mockReturnValue(of(false));

      expect(await firstValueFrom(service.disableSend$)).toBe(false);
    });

    it("emits false when policy data is null and no legacy policy", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy(null)]));
      policyServiceMock.policyAppliesToUser$
        .calledWith(PolicyType.DisableSend, userId)
        .mockReturnValue(of(false));

      expect(await firstValueFrom(service.disableSend$)).toBe(false);
    });

    it("emits true when legacy DisableSend applies even if SendControls does not", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([]));
      policyServiceMock.policyAppliesToUser$
        .calledWith(PolicyType.DisableSend, userId)
        .mockReturnValue(of(true));

      expect(await firstValueFrom(service.disableSend$)).toBe(true);
    });

    it("emits true when Send Controls policies allow no common Send type", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(
          of([
            makePolicy({ allowedSendTypes: [SendType.Text] }),
            makePolicy({ allowedSendTypes: [SendType.File] }),
          ]),
        );
      policyServiceMock.policyAppliesToUser$
        .calledWith(PolicyType.DisableSend, userId)
        .mockReturnValue(of(false));

      expect(await firstValueFrom(service.disableSend$)).toBe(true);
    });

    it("emits false when Send Controls policies share an allowed Send type", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(
          of([
            makePolicy({ allowedSendTypes: [SendType.Text, SendType.File] }),
            makePolicy({ allowedSendTypes: [SendType.File] }),
          ]),
        );
      policyServiceMock.policyAppliesToUser$
        .calledWith(PolicyType.DisableSend, userId)
        .mockReturnValue(of(false));

      expect(await firstValueFrom(service.disableSend$)).toBe(false);
    });

    it("emits false when no Send Controls policy restricts Send types", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy({}), makePolicy({ allowedSendTypes: null })]));
      policyServiceMock.policyAppliesToUser$
        .calledWith(PolicyType.DisableSend, userId)
        .mockReturnValue(of(false));

      expect(await firstValueFrom(service.disableSend$)).toBe(false);
    });
  });

  describe("sendAuthRequired$", () => {
    it.each([
      [WhoCanAccessType.PasswordProtected, true],
      [WhoCanAccessType.SpecificPeople, true],
      [WhoCanAccessType.Any, false],
    ])("emits %s → %s", async (whoCanAccess, expected) => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy({ whoCanAccess })]));

      expect(await firstValueFrom(service.sendAuthRequired$)).toBe(expected);
    });

    it("emits false when no Send Controls policy sets who can access", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([]));

      expect(await firstValueFrom(service.sendAuthRequired$)).toBe(false);
    });
  });

  describe("disableHideEmail$", () => {
    it("emits true when SendControls policy has disableHideEmail: true", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy({ disableHideEmail: true })]));
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendOptions, userId)
        .mockReturnValue(of([]));

      expect(await firstValueFrom(service.disableHideEmail$)).toBe(true);
    });

    it("emits false when SendControls policy has disableHideEmail: false and no legacy policy", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy({ disableHideEmail: false })]));
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendOptions, userId)
        .mockReturnValue(of([]));

      expect(await firstValueFrom(service.disableHideEmail$)).toBe(false);
    });

    it("emits false when policy data is null and no legacy policy", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy(null)]));
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendOptions, userId)
        .mockReturnValue(of([]));

      expect(await firstValueFrom(service.disableHideEmail$)).toBe(false);
    });

    it("emits true when legacy SendOptions applies even if SendControls does not", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([]));
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendOptions, userId)
        .mockReturnValue(of([makePolicy({ disableHideEmail: true })]));

      expect(await firstValueFrom(service.disableHideEmail$)).toBe(true);
    });
  });

  describe("whoCanAccess$", () => {
    it("emits null when no Send Controls policy sets who can access", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy(null), makePolicy({})]));

      expect(await firstValueFrom(service.whoCanAccess$)).toBeNull();
    });

    it.each([
      [
        WhoCanAccessType.Any,
        WhoCanAccessType.PasswordProtected,
        WhoCanAccessType.PasswordProtected,
      ],
      [
        WhoCanAccessType.PasswordProtected,
        WhoCanAccessType.SpecificPeople,
        WhoCanAccessType.SpecificPeople,
      ],
      [WhoCanAccessType.Any, WhoCanAccessType.SpecificPeople, WhoCanAccessType.SpecificPeople],
    ])(
      "emits the most restrictive of %s and %s across organizations in either order",
      async (first, second, expected) => {
        const a = makePolicy({ whoCanAccess: first }, "org-1");
        const b = makePolicy({ whoCanAccess: second }, "org-2");

        policyServiceMock.policiesByType$
          .calledWith(PolicyType.SendControls, userId)
          .mockReturnValue(of([a, b]));
        expect(await firstValueFrom(service.whoCanAccess$)).toBe(expected);

        policyServiceMock.policiesByType$
          .calledWith(PolicyType.SendControls, userId)
          .mockReturnValue(of([b, a]));
        expect(await firstValueFrom(service.whoCanAccess$)).toBe(expected);
      },
    );
  });

  describe("allowedDomains$", () => {
    it("emits null when no Send Controls policy specifies domains", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy(null), makePolicy({ allowedDomains: " , " })]));

      expect(await firstValueFrom(service.allowedDomains$)).toBeNull();
    });

    it("emits the union of domains across organizations", async () => {
      policyServiceMock.policiesByType$.calledWith(PolicyType.SendControls, userId).mockReturnValue(
        of([
          makePolicy(
            {
              whoCanAccess: WhoCanAccessType.SpecificPeople,
              allowedDomains: "a.com, Shared.com",
            },
            "org-1",
          ),
          makePolicy({ allowedDomains: "shared.com,b.com" }, "org-2"),
        ]),
      );

      expect(await firstValueFrom(service.allowedDomains$)).toEqual([
        "a.com",
        "b.com",
        "shared.com",
      ]);
    });
  });

  describe("deletionDatePolicyInfo$", () => {
    it("emits null values when no Send Controls policy specifies deletion hours", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy(null)]));

      expect(await firstValueFrom(service.deletionDatePolicyInfo$)).toEqual({
        deletionHours: null,
        orgId: null,
      });
    });

    it("emits the shortest deletion hours and its organization in either order", async () => {
      const a = makePolicy({ deletionHours: 168 }, "org-1");
      const b = makePolicy({ deletionHours: 24 }, "org-2");
      const expected = { deletionHours: 24, orgId: "org-2" as OrganizationId };

      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([a, b]));
      expect(await firstValueFrom(service.deletionDatePolicyInfo$)).toEqual(expected);

      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([b, a]));
      expect(await firstValueFrom(service.deletionDatePolicyInfo$)).toEqual(expected);
    });
  });

  describe("allowedSendTypes$", () => {
    it("emits the types restricted by policy", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy({ allowedSendTypes: [SendType.Text] })]));

      expect(await firstValueFrom(service.allowedSendTypes$)).toEqual([SendType.Text]);
    });

    it("defaults to all Send types when no restrict-type policy applies", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([]));

      expect(await firstValueFrom(service.allowedSendTypes$)).toEqual([
        SendType.Text,
        SendType.File,
        SendType.Item,
      ]);
    });

    it("defaults to all Send types when the policy does not specify allowedSendTypes", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy({})]));

      expect(await firstValueFrom(service.allowedSendTypes$)).toEqual([
        SendType.Text,
        SendType.File,
        SendType.Item,
      ]);
    });

    it("defaults to all Send types when the policy data is null", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(of([makePolicy(null)]));

      expect(await firstValueFrom(service.allowedSendTypes$)).toEqual([
        SendType.Text,
        SendType.File,
        SendType.Item,
      ]);
    });

    it("applies the restricting organization's types when another organization doesn't restrict types", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(
          of([
            makePolicy({ allowedSendTypes: [SendType.Text] }),
            makePolicy({ disableSend: false }),
          ]),
        );

      expect(await firstValueFrom(service.allowedSendTypes$)).toEqual([SendType.Text]);
    });

    it("ignores a null allowedSendTypes alongside a restricting policy", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(
          of([
            makePolicy({ allowedSendTypes: null }),
            makePolicy({ allowedSendTypes: [SendType.File, SendType.Item] }),
          ]),
        );

      expect(await firstValueFrom(service.allowedSendTypes$)).toEqual([
        SendType.File,
        SendType.Item,
      ]);
    });

    it("emits only the types allowed by every organization when restrictions overlap", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(
          of([
            makePolicy({ allowedSendTypes: [SendType.Text, SendType.File] }),
            makePolicy({ allowedSendTypes: [SendType.File, SendType.Item] }),
          ]),
        );

      expect(await firstValueFrom(service.allowedSendTypes$)).toEqual([SendType.File]);
    });

    it("emits an empty list when restrictions don't overlap", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(
          of([
            makePolicy({ allowedSendTypes: [SendType.Text] }),
            makePolicy({ allowedSendTypes: [SendType.File] }),
          ]),
        );

      expect(await firstValueFrom(service.allowedSendTypes$)).toEqual([]);
    });
  });

  describe("sendDisabledReason", () => {
    it("returns RestrictedType for a disabled Send when restrictions don't overlap", async () => {
      policyServiceMock.policiesByType$
        .calledWith(PolicyType.SendControls, userId)
        .mockReturnValue(
          of([
            makePolicy({ allowedSendTypes: [SendType.Text] }),
            makePolicy({ allowedSendTypes: [SendType.File] }),
          ]),
        );
      const send = new SendView();
      send.type = SendType.Text;
      send.disabled = true;

      expect(await service.sendDisabledReason(send)).toBe(SendDisabledReason.RestrictedType);
    });
  });
});
