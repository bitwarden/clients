import { Command } from "commander";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AccessRulesService } from "@bitwarden/bit-common/pam/rules";
import { PamSdkService } from "@bitwarden/bit-common/pam/shared/pam-sdk.service";
import {
  PAM_TEST_ORGANIZATION_ID,
  PAM_TEST_USER_ID,
  pamTestAccountService,
  pamTestOrganization,
} from "@bitwarden/bit-common/pam/shared/testing/pam-test-helpers";
import { BaseProgram } from "@bitwarden/cli/base-program";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";

import type { ServiceContainer } from "../../service-container";

import { RuleOperations, ungovernedWarning } from "./rule-operations";
import { RuleProgram } from "./rule.program";

jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  is_valid_cidr: (v: string) => v === "10.0.0.0/8",
}));

describe("RuleProgram", () => {
  const container = mock<ServiceContainer>();
  const organizationService = mock<OrganizationService>();
  const configService = mock<ConfigService>();
  let stdout: jest.SpyInstance;
  let stderr: jest.SpyInstance;
  let organization = pamTestOrganization({ type: OrganizationUserType.User });

  const run = async (...args: string[]) => {
    const program = new Command("pam")
      .exitOverride()
      .addCommand(new RuleProgram(container).command());
    await program.parseAsync(["rule", ...args], { from: "user" });
  };
  const org = ["--organizationid", PAM_TEST_ORGANIZATION_ID];

  beforeEach(() => {
    jest.resetAllMocks();
    process.exitCode = undefined;
    delete process.env.BW_RESPONSE;
    Object.assign(container, {
      organizationService,
      configService,
      accountService: pamTestAccountService(),
    });
    configService.getFeatureFlag$.mockReturnValue(of(true));
    organization = pamTestOrganization({ type: OrganizationUserType.User });
    organizationService.organizations$.mockImplementation((() => of([organization])) as never);
    jest
      .spyOn(
        BaseProgram.prototype as unknown as { exitIfLocked: () => Promise<void> },
        "exitIfLocked",
      )
      .mockResolvedValue(undefined);
    jest.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    stdout = jest.spyOn(process.stdout, "write").mockReturnValue(true);
    stderr = jest.spyOn(process.stderr, "write").mockReturnValue(true);
  });

  afterEach(() => jest.restoreAllMocks());

  it("refuses a write from a plain member before reading any input", async () => {
    await expect(run("create", "{}", ...org)).rejects.toThrow("exit 1");
    expect(stderr).toHaveBeenCalledWith(
      expect.stringContaining("permission to manage access rules"),
    );
  });

  it("refuses a write when the organization does not use PAM", async () => {
    organization = pamTestOrganization({ type: OrganizationUserType.Admin, usePam: false });
    await expect(run("enable", "x", ...org)).rejects.toThrow("exit 1");
  });

  describe("reads in an organization that cannot use Privileged Controls", () => {
    const RULE_ID = "44444444-4444-4444-8444-444444444444";
    const NOT_USED = "This organization does not use Privileged Controls.";
    const NOT_A_MEMBER = "Organization not found, or you are not a member of it.";
    const reads = [["list"], ["get", RULE_ID]];
    let list: jest.SpyInstance;
    let get: jest.SpyInstance;

    beforeEach(() => {
      list = jest.spyOn(AccessRulesService.prototype, "list");
      get = jest.spyOn(AccessRulesService.prototype, "get");
    });

    const expectNoSdkCall = () => {
      expect(list).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
    };

    it.each(reads)("refuses `%s` when the organization does not use PAM", async (...args) => {
      organization = pamTestOrganization({ type: OrganizationUserType.Owner, usePam: false });
      await expect(run(...args, ...org)).rejects.toThrow("exit 1");
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining(NOT_USED));
      expectNoSdkCall();
    });

    it.each(reads)("refuses `%s` for a provider user", async (...args) => {
      organization = pamTestOrganization({ isProviderUser: true });
      await expect(run(...args, ...org)).rejects.toThrow("exit 1");
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining("provider users"));
      expectNoSdkCall();
    });

    it.each(reads)("refuses `%s` for an organization the user is not in", async (...args) => {
      await expect(
        run(...args, "--organizationid", "99999999-9999-4999-8999-999999999999"),
      ).rejects.toThrow("exit 1");
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining(NOT_A_MEMBER));
      expectNoSdkCall();
    });

    it("refuseIfCannotRead passes a plain member of a PAM organization", async () => {
      const operations = new RuleOperations(container);
      await expect(
        operations.refuseIfCannotRead(PAM_TEST_USER_ID, PAM_TEST_ORGANIZATION_ID),
      ).resolves.toBeUndefined();
    });
  });

  it("does not gate reads on admin rights", async () => {
    // Passes the guard, then fails on the id (not on permission).
    await run("get", "not-a-guid", ...org);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("valid rule id"));
    expect(process.exitCode).toBe(1);
  });

  it("requires --yes for disable and delete, after the permission check", async () => {
    organization = pamTestOrganization({ type: OrganizationUserType.Admin });
    for (const verb of ["disable", "delete"]) {
      await run(verb, "44444444-4444-4444-8444-444444444444", ...org);
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining("--yes"));
    }
  });

  describe("update", () => {
    const RULE_ID = "44444444-4444-4444-8444-444444444444";
    const C1 = "33333333-3333-4333-8333-333333333333";
    const rule = (overrides: Record<string, unknown> = {}) =>
      JSON.stringify({
        name: "r",
        enabled: true,
        conditions: [{ kind: "human_approval" }],
        singleActiveLease: false,
        allowsExtensions: false,
        collections: [C1],
        ...overrides,
      });
    const current = {
      id: RULE_ID,
      organizationId: PAM_TEST_ORGANIZATION_ID,
      name: "r",
      enabled: true,
      conditions: [{ kind: "human_approval" }],
      singleActiveLease: false,
      allowsExtensions: false,
      collections: [C1],
    };
    // The only SDK call left unmocked is the write itself, so this is the write spy.
    let write: jest.SpyInstance;

    beforeEach(() => {
      organization = pamTestOrganization({ type: OrganizationUserType.Admin });
      jest.spyOn(AccessRulesService.prototype, "get").mockResolvedValue(current as never);
      jest.spyOn(AccessRulesService.prototype, "list").mockResolvedValue([]);
      write = jest.spyOn(PamSdkService.prototype, "run").mockResolvedValue({
        ...current,
        collections: [],
      } as never);
    });

    it("refuses a weakening update without --yes and writes nothing", async () => {
      await run("update", RULE_ID, rule({ collections: [] }), ...org);
      expect(process.exitCode).toBe(1);
      expect(stderr.mock.calls.join("")).toContain("--yes");
      expect(stderr.mock.calls.join("")).toContain(C1);
      expect(write).not.toHaveBeenCalled();
    });

    it("allows a weakening update with --yes and warns with the ungoverned collections", async () => {
      await run("update", RULE_ID, rule({ collections: [] }), ...org, "--yes");
      expect(process.exitCode).not.toBe(1);
      expect(write).toHaveBeenCalled();
      expect(stderr.mock.calls.join("")).toContain("no longer governed");
      expect(stderr.mock.calls.join("")).toContain(C1);
    });

    it("needs no --yes for a non-weakening update", async () => {
      await run("update", RULE_ID, rule({ name: "renamed" }), ...org);
      expect(process.exitCode).not.toBe(1);
      expect(write).toHaveBeenCalled();
    });
  });

  describe("disable and delete with --yes", () => {
    const RULE_ID = "44444444-4444-4444-8444-444444444444";
    const C1 = "33333333-3333-4333-8333-333333333333";
    const view = (enabled: boolean) => ({
      id: RULE_ID,
      organizationId: PAM_TEST_ORGANIZATION_ID,
      name: "r",
      enabled,
      conditions: [],
      singleActiveLease: false,
      allowsExtensions: false,
      collections: [C1],
    });
    let write: jest.SpyInstance;

    beforeEach(() => {
      organization = pamTestOrganization({ type: OrganizationUserType.Admin });
    });

    it("disables the rule and warns which collections are no longer governed", async () => {
      jest.spyOn(AccessRulesService.prototype, "get").mockResolvedValue(view(true) as never);
      write = jest.spyOn(PamSdkService.prototype, "run").mockResolvedValue(view(false) as never);
      await run("disable", RULE_ID, ...org, "--yes");
      expect(process.exitCode).not.toBe(1);
      expect(write).toHaveBeenCalled();
      expect(stderr.mock.calls.join("")).toContain(C1);
      expect(stdout.mock.calls.join("")).toContain("pam-rule");
    });

    it("does not warn when the rule was already disabled", async () => {
      jest.spyOn(AccessRulesService.prototype, "get").mockResolvedValue(view(false) as never);
      write = jest.spyOn(PamSdkService.prototype, "run");
      await run("disable", RULE_ID, ...org, "--yes");
      expect(write).not.toHaveBeenCalled();
      expect(stderr).not.toHaveBeenCalled();
    });

    it("deletes the rule and reports the collections it stops governing", async () => {
      jest.spyOn(AccessRulesService.prototype, "get").mockResolvedValue(view(true) as never);
      write = jest.spyOn(PamSdkService.prototype, "run").mockResolvedValue(undefined as never);
      await run("delete", RULE_ID, ...org, "--yes");
      expect(write).toHaveBeenCalled();
      expect(stdout.mock.calls.join("")).toContain("pam-rule-deleted");
      expect(stdout.mock.calls.join("")).toContain(C1);
      expect(stderr.mock.calls.join("")).toContain("no longer governed");
    });
  });

  describe("reads and plain writes", () => {
    const RULE_ID = "44444444-4444-4444-8444-444444444444";
    const C1 = "33333333-3333-4333-8333-333333333333";
    const view = (enabled = true) =>
      ({
        id: RULE_ID,
        organizationId: PAM_TEST_ORGANIZATION_ID,
        name: "Prod\u001b[31m rule",
        enabled,
        conditions: [{ kind: "human_approval" }, { kind: "ip_allowlist", cidrs: ["10.0.0.0/8"] }],
        singleActiveLease: true,
        allowsExtensions: false,
        collections: [C1],
      }) as never;
    const json = () => JSON.parse(stdout.mock.calls.join("")).data;

    beforeEach(() => {
      process.env.BW_RESPONSE = "true";
    });

    afterEach(() => {
      delete process.env.BW_RESPONSE;
    });

    it("lists rules as flat pam-rule objects for a plain member", async () => {
      const list = jest.spyOn(AccessRulesService.prototype, "list").mockResolvedValue([view()]);
      await run("list", ...org);
      expect(list).toHaveBeenCalledWith(expect.anything(), PAM_TEST_ORGANIZATION_ID);
      expect(json().data[0]).toMatchObject({
        object: "pam-rule",
        id: RULE_ID,
        enabled: true,
        requiresHumanApproval: true,
        ipAllowlist: ["10.0.0.0/8"],
        collectionIds: [C1],
      });
      expect(json().data[0].name).not.toContain("\u001b");
      expect(process.exitCode).not.toBe(1);
    });

    it("gets one rule", async () => {
      const get = jest.spyOn(AccessRulesService.prototype, "get").mockResolvedValue(view());
      await run("get", RULE_ID, ...org);
      expect(get).toHaveBeenCalledWith(expect.anything(), PAM_TEST_ORGANIZATION_ID, RULE_ID);
      expect(json()).toMatchObject({ object: "pam-rule", id: RULE_ID, singleActiveLease: true });
    });

    it("creates a rule from inline JSON and prints it", async () => {
      organization = pamTestOrganization({ type: OrganizationUserType.Admin });
      const create = jest.spyOn(AccessRulesService.prototype, "create").mockResolvedValue(view());
      await run(
        "create",
        JSON.stringify({
          name: "r",
          enabled: true,
          conditions: [{ kind: "human_approval" }],
          singleActiveLease: false,
          allowsExtensions: false,
          collections: [C1],
        }),
        ...org,
      );
      expect(create).toHaveBeenCalledWith(
        expect.anything(),
        PAM_TEST_ORGANIZATION_ID,
        expect.objectContaining({ name: "r" }),
      );
      expect(json()).toMatchObject({ object: "pam-rule", id: RULE_ID });
      expect(process.exitCode).not.toBe(1);
    });

    it("refuses to create from malformed JSON and writes nothing", async () => {
      organization = pamTestOrganization({ type: OrganizationUserType.Admin });
      const create = jest.spyOn(AccessRulesService.prototype, "create");
      await run("create", "{not json", ...org);
      expect(create).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    });

    it("enables a rule", async () => {
      organization = pamTestOrganization({ type: OrganizationUserType.Admin });
      const enable = jest
        .spyOn(AccessRulesService.prototype, "enable")
        .mockResolvedValue(view(true));
      await run("enable", RULE_ID, ...org);
      expect(enable).toHaveBeenCalledWith(expect.anything(), PAM_TEST_ORGANIZATION_ID, RULE_ID);
      expect(json()).toMatchObject({ object: "pam-rule", enabled: true });
    });
  });

  it("requires --organizationid", async () => {
    await expect(run("list")).rejects.toThrow();
  });

  it("prints the template as JSON", async () => {
    await run("template");
    expect(stdout.mock.calls.join("")).toContain('"conditions"');
  });

  it("validate-cidr succeeds for valid values and fails for invalid ones", async () => {
    await run("validate-cidr", "10.0.0.0/8");
    expect(process.exitCode).not.toBe(1);
    await run("validate-cidr", "10.0.0.0/8", "bad");
    expect(process.exitCode).toBe(1);
    expect(stderr.mock.calls.join("")).toContain("bad");
  });
});

describe("ungovernedWarning", () => {
  it("lists ids only and is silent when nothing is left ungoverned", () => {
    expect(ungovernedWarning("disabled", ["a", "b", "a"])).toContain("a, b.");
    expect(ungovernedWarning("deleted", ["c"])).toContain("no longer governed");
    expect(ungovernedWarning("updated", [])).toBeUndefined();
  });
});
