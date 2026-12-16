import { firstValueFrom } from "rxjs";

import { FakeAccountService, FakeStateProvider } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import { AgentAccessPromptType } from "../../autofill/models/agent-access-setting";
import { isDev } from "../../utils";

import { DesktopSettingsService } from "./desktop-settings.service";

jest.mock("../../utils", () => ({
  isDev: jest.fn(),
}));

describe("DesktopSettingsService", () => {
  let stateProvider: FakeStateProvider;
  let accountService: FakeAccountService;

  beforeEach(() => {
    jest.clearAllMocks();
    accountService = new FakeAccountService({});
    stateProvider = new FakeStateProvider(accountService);
  });

  describe("openAtLogin$", () => {
    it("emits false for unset state on Mac App Store builds", async () => {
      const service = new DesktopSettingsService(stateProvider, true);

      expect(await firstValueFrom(service.openAtLogin$)).toBe(false);
    });

    it("emits true for unset state when not a Mac App Store build and not in development", async () => {
      (isDev as jest.Mock).mockReturnValue(false);
      const service = new DesktopSettingsService(stateProvider, false);

      expect(await firstValueFrom(service.openAtLogin$)).toBe(true);
    });

    it.each([
      { isMacAppStore: true, stored: true },
      { isMacAppStore: false, stored: true },
      { isMacAppStore: true, stored: false },
      { isMacAppStore: false, stored: false },
    ])(
      "returns the stored value ($stored) as-is when isMacAppStore is $isMacAppStore",
      async ({ isMacAppStore, stored }) => {
        const service = new DesktopSettingsService(stateProvider, isMacAppStore);
        await service.setOpenAtLogin(stored);

        expect(await firstValueFrom(service.openAtLogin$)).toBe(stored);
      },
    );
  });

  describe("agent access", () => {
    let service: DesktopSettingsService;

    beforeEach(() => {
      service = new DesktopSettingsService(stateProvider, false);
    });

    it("defaults to off and Always", async () => {
      expect(await firstValueFrom(service.agentAccessEnabled$)).toBe(false);
      expect(await firstValueFrom(service.agentAccessPromptBehavior$)).toBe(
        AgentAccessPromptType.Always,
      );
    });

    it("stores the switch globally and the prompt behavior per active user", () => {
      const getGlobal = jest.spyOn(stateProvider, "getGlobal");
      const getActive = jest.spyOn(stateProvider, "getActive");

      new DesktopSettingsService(stateProvider, false);

      expect(getGlobal.mock.calls.map(([key]) => key.key)).toContain("agentAccessEnabled");
      expect(getActive.mock.calls.map(([key]) => key.key)).toContain("agentAccessPromptBehavior");
      expect(getGlobal.mock.calls.map(([key]) => key.key)).not.toContain(
        "agentAccessPromptBehavior",
      );
      expect(getActive.mock.calls.map(([key]) => key.key)).not.toContain("agentAccessEnabled");
    });

    it("persists the switch and the prompt behavior", async () => {
      await service.setAgentAccessEnabled(true);
      await service.setAgentAccessPromptBehavior(AgentAccessPromptType.RememberUntilLock);

      expect(await firstValueFrom(service.agentAccessEnabled$)).toBe(true);
      expect(await firstValueFrom(service.agentAccessPromptBehavior$)).toBe(
        AgentAccessPromptType.RememberUntilLock,
      );
    });

    it("defaults to every capability off, so a read asks each time", async () => {
      expect(await firstValueFrom(service.agentAccessCapabilities$)).toEqual({
        read: false,
        write: false,
        delete: false,
        sends: false,
      });
    });

    it("stores the capabilities against the active user", async () => {
      const alice = "alice" as UserId;
      await accountService.addAccount(alice, {
        email: "a@example.com",
        emailVerified: true,
        name: "A",
      });
      await accountService.switchAccount(alice);
      const getActive = jest.spyOn(stateProvider, "getActive");
      const scoped = new DesktopSettingsService(stateProvider, false);

      await scoped.setAgentAccessCapability("write", true);

      const [definition] = getActive.mock.calls
        .map(([key]) => key)
        .filter((key) => key.key === "agentAccessCapabilities");
      const [userId, stored] = await firstValueFrom(
        stateProvider.activeUser.get(definition).combinedState$,
      );
      expect(userId).toBe(alice);
      expect(stored).toEqual({ write: true });
    });

    it("falls back to the defaults for stored values of the wrong type", async () => {
      await service.setAgentAccessEnabled("true" as unknown as boolean);
      await service.setAgentAccessPromptBehavior("sometimes" as unknown as AgentAccessPromptType);
      await service.setAgentAccessCapability("read", "yes" as unknown as boolean);
      await service.setAgentAccessCapability("write", "yes" as unknown as boolean);
      await service.setAgentAccessCapability("delete", true);

      expect(await firstValueFrom(service.agentAccessEnabled$)).toBe(false);
      expect(await firstValueFrom(service.agentAccessPromptBehavior$)).toBe(
        AgentAccessPromptType.Always,
      );
      expect(await firstValueFrom(service.agentAccessCapabilities$)).toEqual({
        read: false,
        write: false,
        delete: true,
        sends: false,
      });
    });

    it("changes one capability and leaves the others alone", async () => {
      await service.setAgentAccessCapability("write", true);
      await service.setAgentAccessCapability("read", true);

      expect(await firstValueFrom(service.agentAccessCapabilities$)).toEqual({
        read: true,
        write: true,
        delete: false,
        sends: false,
      });
    });
  });
});
