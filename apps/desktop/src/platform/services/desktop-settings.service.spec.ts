import { firstValueFrom } from "rxjs";

import { FakeAccountService, FakeStateProvider } from "@bitwarden/common/spec";

import { AgentAccessPromptType } from "../../autofill/models/agent-access-setting";
import { isDev } from "../../utils";

import { DesktopSettingsService } from "./desktop-settings.service";

jest.mock("../../utils", () => ({
  isDev: jest.fn(),
}));

describe("DesktopSettingsService", () => {
  let stateProvider: FakeStateProvider;

  beforeEach(() => {
    jest.clearAllMocks();
    const accountService = new FakeAccountService({});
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
  });
});
