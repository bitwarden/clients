import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { RotationConfigWithActions, RotationService } from "@bitwarden/bit-common/pam/rotation";
import { PamInputError } from "@bitwarden/bit-common/pam/shared";
import {
  pamTestAccountService,
  pamTestOrganization,
} from "@bitwarden/bit-common/pam/shared/testing/pam-test-helpers";
import { BaseProgram } from "@bitwarden/cli/base-program";
import { CliUtils } from "@bitwarden/cli/utils";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";

import type { ServiceContainer } from "../../service-container";

import { INLINE_IDENTITY_WARNING } from "./rotation-input";
import { RotationProgram } from "./rotation.program";

const ORG = "22222222-2222-4222-8222-222222222222";
const CONFIG = "55555555-5555-4555-8555-555555555555";

class ExitError extends Error {}

describe("RotationProgram", () => {
  const configService = mock<ConfigService>();
  const organizationService = mock<OrganizationService>();
  const container = mock<ServiceContainer>();
  let flags: Set<FeatureFlag>;
  let output: string[];
  let role: OrganizationUserType;
  let usePam: boolean;

  const run = async (...args: string[]) => {
    const command = new RotationProgram(container).command();
    command.exitOverride();
    await command.parseAsync(["node", "rotation", ...args]).catch((): void => undefined);
  };

  beforeEach(() => {
    jest.resetAllMocks();
    flags = new Set([FeatureFlag.Pam, FeatureFlag.PamAccessConnector]);
    role = OrganizationUserType.Admin;
    usePam = true;
    output = [];
    process.env.BW_RESPONSE = "true";
    delete process.env.BW_CLEANEXIT;
    Object.assign(container, {
      configService,
      organizationService,
      accountService: pamTestAccountService(),
    });
    configService.getFeatureFlag$.mockImplementation(((flag: FeatureFlag) =>
      of(flags.has(flag))) as never);
    organizationService.organizations$.mockImplementation((() =>
      of([pamTestOrganization({ id: ORG as never, type: role, usePam })])) as never);
    jest
      .spyOn(
        BaseProgram.prototype as unknown as { exitIfLocked: () => Promise<void> },
        "exitIfLocked",
      )
      .mockResolvedValue(undefined);
    jest.spyOn(process, "exit").mockImplementation((() => {
      throw new ExitError();
    }) as never);
    jest.spyOn(process.stdout, "write").mockImplementation(((text: string) => {
      output.push(text);
      return true;
    }) as never);
    jest.spyOn(process.stderr, "write").mockImplementation(((text: string) => {
      output.push(text);
      return true;
    }) as never);
  });

  afterEach(() => {
    delete process.env.BW_RESPONSE;
    jest.restoreAllMocks();
  });

  it("registers the documented verbs", () => {
    const names = new RotationProgram(container).command().commands.map((c) => c.name());
    expect(names).toEqual([
      "list",
      "get",
      "create",
      "update",
      "delete",
      "pause",
      "resume",
      "rotate",
      "record-manual",
      "actions",
      "schedule",
    ]);
  });

  it("is unavailable when the connector flag is off", async () => {
    flags.delete(FeatureFlag.PamAccessConnector);
    await run("list", "--organizationid", ORG);
    expect(output.join("")).toContain("temporarily unavailable");
  });

  it("refuses a member without rotation rights before any SDK call", async () => {
    role = OrganizationUserType.User;
    await run("list", "--organizationid", ORG);
    expect(output.join("")).toContain('"success":false');
  });

  it("refuses an organization that does not use PAM before any SDK call", async () => {
    usePam = false;
    const list = jest.spyOn(RotationService.prototype, "list");
    const get = jest.spyOn(RotationService.prototype, "get");

    await run("list", "--organizationid", ORG);
    await run("get", CONFIG, "--organizationid", ORG);

    const text = output.join("");
    expect(text.match(/This organization does not use Privileged Controls\./g)).toHaveLength(2);
    expect(list).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it("requires --yes to rotate and to delete", async () => {
    await run("rotate", CONFIG, "--organizationid", ORG);
    await run("delete", CONFIG, "--organizationid", ORG);
    const text = output.join("");
    expect(text).toContain("--yes");
    expect(text.match(/"success":false/g)).toHaveLength(2);
  });

  it("refuses a bad config id", async () => {
    await run("get", "nope", "--organizationid", ORG);
    expect(output.join("")).toContain("not a valid config id");
  });

  it("refuses a bad --jobs", async () => {
    await run("get", CONFIG, "--organizationid", ORG, "--jobs", "-3");
    expect(output.join("")).toContain("--jobs");
  });

  describe("success paths", () => {
    const SECRET = "top-secret-identity";
    const item = (): RotationConfigWithActions => ({
      config: {
        id: CONFIG,
        organizationId: ORG,
        cipherId: "66666666-6666-4666-8666-666666666666",
        targetSystemId: "77777777-7777-4777-8777-777777777777",
        targetSystemName: "Prod DB",
        targetSystemMethod: "automatic",
        sealed: { accountIdentity: SECRET, terminateSessions: false },
        scheduleCron: "0 0 3 * * ?",
        enabled: true,
        hasActiveJob: false,
        awaitingManualRotation: false,
        rotateOnAccessEnd: false,
        lastRotationAt: "2026-01-01T00:00:00Z",
      } as never,
      actions: {
        canRotateNow: true,
        canRecordManual: false,
        mutationsLocked: false,
        canPause: true,
        canResume: false,
      },
    });
    const data = () => JSON.parse(output.join("").trim().split("\n").pop() ?? "{}").data;
    const text = () => output.join("");

    it("lists configs as pam-rotation-config objects without the identity", async () => {
      const list = jest.spyOn(RotationService.prototype, "list").mockResolvedValue([item()]);
      await run("list", "--organizationid", ORG);
      expect(list).toHaveBeenCalledWith(expect.anything(), ORG);
      expect(data().data[0]).toMatchObject({
        object: "pam-rotation-config",
        id: CONFIG,
        targetSystemName: "Prod DB",
        accountIdentitySet: true,
        enabled: true,
      });
      expect(text()).not.toContain(SECRET);
    });

    it("gets a config with its jobs, defaulting to 5 and passing --jobs", async () => {
      const get = jest
        .spyOn(RotationService.prototype, "get")
        .mockResolvedValue({ ...item(), jobs: [] });
      await run("get", CONFIG, "--organizationid", ORG);
      await run("get", CONFIG, "--organizationid", ORG, "--jobs", "0");
      expect(get).toHaveBeenNthCalledWith(1, expect.anything(), ORG, CONFIG, 5);
      expect(get).toHaveBeenNthCalledWith(2, expect.anything(), ORG, CONFIG, 0);
      expect(text()).toContain('"jobs":[]');
      expect(text()).not.toContain(SECRET);
    });

    it("creates from --file and passes --schedule through", async () => {
      jest.spyOn(CliUtils, "readFile").mockResolvedValue('{"cipherId":"c"}');
      const create = jest
        .spyOn(RotationService.prototype, "create")
        .mockResolvedValue({ result: item() });
      await run("create", "--file", "r.json", "--organizationid", ORG, "--schedule", "weekly");
      expect(create).toHaveBeenCalledWith(expect.anything(), ORG, '{"cipherId":"c"}', "weekly");
      expect(data()).toMatchObject({ object: "pam-rotation-config", id: CONFIG });
      expect(text()).not.toContain(INLINE_IDENTITY_WARNING);
      expect(text()).not.toContain(SECRET);
    });

    it("refuses create when no request or several are given", async () => {
      const create = jest.spyOn(RotationService.prototype, "create");
      await run("create", "--organizationid", ORG);
      await run("create", "{}", "--stdin", "--organizationid", ORG);
      expect(create).not.toHaveBeenCalled();
      expect(text().match(/exactly one of/g)).toHaveLength(2);
    });

    it("warns on stderr when an inline request names the account identity", async () => {
      jest.spyOn(RotationService.prototype, "create").mockResolvedValue({ result: item() });
      await run("create", `{"accountIdentity":"${SECRET}"}`, "--organizationid", ORG);
      expect(text()).toContain(INLINE_IDENTITY_WARNING);
      // The warning never repeats the identity, and neither does the response.
      expect(text().split(SECRET).length - 1).toBe(0);
    });

    it("updates a config and rejects a bad config id before reading input", async () => {
      const update = jest
        .spyOn(RotationService.prototype, "update")
        .mockResolvedValue({ result: item() });
      await run("update", CONFIG, "{}", "--organizationid", ORG, "--schedule", "daily");
      expect(update).toHaveBeenCalledWith(expect.anything(), ORG, CONFIG, "{}", "daily");
      expect(data()).toMatchObject({ object: "pam-rotation-config" });

      update.mockClear();
      await run("update", "nope", "{}", "--organizationid", ORG);
      expect(update).not.toHaveBeenCalled();
      expect(text()).toContain("not a valid config id");
    });

    it("deletes only with --yes", async () => {
      const del = jest.spyOn(RotationService.prototype, "delete").mockResolvedValue(undefined);
      await run("delete", CONFIG, "--organizationid", ORG);
      expect(del).not.toHaveBeenCalled();
      output.length = 0;
      await run("delete", CONFIG, "--organizationid", ORG, "--yes");
      expect(del).toHaveBeenCalledWith(expect.anything(), ORG, CONFIG);
      expect(data()).toMatchObject({ object: "pam-rotation-action", action: "delete", done: true });
    });

    it.each([
      ["pause", [], "pause"],
      ["resume", [], "resume"],
      ["rotate", ["--yes"], "rotate"],
      ["record-manual", [], "record-manual"],
    ])("performs %s", async (verb, extra, action) => {
      const perform = jest.spyOn(RotationService.prototype, "perform").mockResolvedValue(undefined);
      await run(verb, CONFIG, "--organizationid", ORG, ...extra);
      expect(perform).toHaveBeenCalledWith(expect.anything(), ORG, CONFIG, action);
      expect(data()).toMatchObject({ object: "pam-rotation-action", action, configId: CONFIG });
    });

    it("surfaces a service refusal as a failure", async () => {
      jest
        .spyOn(RotationService.prototype, "perform")
        .mockRejectedValue(new PamInputError("This config is paused. Resume it before rotating."));
      await run("rotate", CONFIG, "--organizationid", ORG, "--yes");
      expect(text()).toContain('"success":false');
      expect(text()).toContain("This config is paused");
    });

    it("shows the actions of a config without fetching jobs", async () => {
      const get = jest.spyOn(RotationService.prototype, "get").mockResolvedValue({
        ...item(),
        jobs: [],
      });
      await run("actions", CONFIG, "--organizationid", ORG);
      expect(get).toHaveBeenCalledWith(expect.anything(), ORG, CONFIG, 0);
      expect(data()).toMatchObject({ canRotateNow: true, canPause: true, canResume: false });
    });

    it("resolves a schedule without an organization", async () => {
      jest.spyOn(RotationService.prototype, "resolveSchedule").mockResolvedValue({
        preset: "weekly",
        cron: "0 0 3 ? * MON",
        likelyQuartz: true,
      } as never);
      await run("schedule", "weekly");
      expect(data()).toMatchObject({
        object: "pam-rotation-schedule",
        preset: "weekly",
        scheduleCron: "0 0 3 ? * MON",
      });
    });
  });
});
