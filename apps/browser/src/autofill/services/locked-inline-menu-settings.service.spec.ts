import { firstValueFrom } from "rxjs";

import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import { LockedInlineMenuSettingsService } from "./locked-inline-menu-settings.service";

describe("LockedInlineMenuSettingsService", () => {
  const userId = "user-1" as UserId;
  const otherUserId = "user-2" as UserId;

  let service: LockedInlineMenuSettingsService;

  beforeEach(() => {
    const accountService = mockAccountServiceWith(userId);
    service = new LockedInlineMenuSettingsService(
      new FakeStateProvider(accountService),
      accountService,
    );
  });

  it("is off by default", async () => {
    expect(await firstValueFrom(service.enabled$(userId))).toBe(false);
    expect(await firstValueFrom(service.activeUserEnabled$)).toBe(false);
  });

  it("stores the setting per user", async () => {
    await service.setEnabled(userId, true);

    expect(await firstValueFrom(service.enabled$(userId))).toBe(true);
    expect(await firstValueFrom(service.activeUserEnabled$)).toBe(true);
    expect(await firstValueFrom(service.enabled$(otherUserId))).toBe(false);
  });
});
