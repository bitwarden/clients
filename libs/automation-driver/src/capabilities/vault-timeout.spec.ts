import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout/abstractions/vault-timeout-settings.service";
import { VaultTimeoutAction } from "@bitwarden/common/key-management/vault-timeout/enums/vault-timeout-action.enum";
import { VaultTimeoutStringType } from "@bitwarden/common/key-management/vault-timeout/types/vault-timeout.type";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { UserId } from "@bitwarden/common/types/guid";

import { SystemEvent, VaultTimeoutCapability } from "./vault-timeout";

describe("VaultTimeoutCapability", () => {
  const userId = "11111111-1111-4111-8111-111111111111" as UserId;

  let vaultTimeoutSettingsService: MockProxy<VaultTimeoutSettingsService>;
  let messagingService: MockProxy<MessagingService>;
  let sut: VaultTimeoutCapability;

  beforeEach(() => {
    vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();
    messagingService = mock<MessagingService>();
    sut = new VaultTimeoutCapability(vaultTimeoutSettingsService, messagingService);
  });

  it("sets the timeout and keeps the action", async () => {
    vaultTimeoutSettingsService.getVaultTimeoutActionByUserId$.mockReturnValue(
      of(VaultTimeoutAction.LogOut),
    );

    await sut.set(userId, VaultTimeoutStringType.OnLocked);

    expect(vaultTimeoutSettingsService.setVaultTimeoutOptions).toHaveBeenCalledWith(
      userId,
      VaultTimeoutStringType.OnLocked,
      VaultTimeoutAction.LogOut,
    );
  });

  it("sets the action and keeps the timeout", async () => {
    vaultTimeoutSettingsService.getVaultTimeoutByUserId$.mockReturnValue(of(5));

    await sut.setAction(userId, VaultTimeoutAction.LogOut);

    expect(vaultTimeoutSettingsService.setVaultTimeoutOptions).toHaveBeenCalledWith(
      userId,
      5,
      VaultTimeoutAction.LogOut,
    );
  });

  it("sends a system event as a message", async () => {
    await sut.inject_system_event(SystemEvent.Lock);

    expect(messagingService.send).toHaveBeenCalledWith("systemLocked");
  });
});
