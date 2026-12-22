import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogoutService } from "@bitwarden/common/auth/logout";
import {
  VaultTimeoutAction,
  VaultTimeoutService,
  VaultTimeoutSettingsService,
  VaultTimeoutStringType,
} from "@bitwarden/common/key-management/vault-timeout";
import { Message, MessageListener } from "@bitwarden/common/platform/messaging";
import { ServerNotificationsService } from "@bitwarden/common/platform/server-notifications";
import { UserId } from "@bitwarden/common/types/guid";
import { LockService, LockSource } from "@bitwarden/unlock";

import IdleBackground from "./idle.background";

describe("IdleBackground", () => {
  const userId = "11111111-1111-4111-8111-111111111111" as UserId;

  let messages: Subject<Message<Record<string, unknown>>>;
  let vaultTimeoutSettingsService: MockProxy<VaultTimeoutSettingsService>;
  let lockService: MockProxy<LockService>;
  let sut: IdleBackground;

  const originalIdle = (globalThis as any).chrome.idle;

  afterEach(() => {
    (globalThis as any).chrome.idle = originalIdle;
  });

  beforeEach(() => {
    (globalThis as any).chrome.idle = {
      onStateChanged: { addListener: jest.fn() },
      setDetectionInterval: jest.fn(),
      queryState: jest.fn(),
    };

    messages = new Subject();
    const accountService = mock<AccountService>();
    accountService.accounts$ = new BehaviorSubject({ [userId]: {} } as any);
    vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();
    vaultTimeoutSettingsService.isVaultTimeoutSuppressed.mockResolvedValue(false);
    vaultTimeoutSettingsService.getVaultTimeoutActionByUserId$.mockReturnValue(
      of(VaultTimeoutAction.Lock),
    );
    lockService = mock<LockService>();

    sut = new IdleBackground(
      mock<VaultTimeoutService>(),
      mock<ServerNotificationsService>(),
      accountService,
      vaultTimeoutSettingsService,
      lockService,
      mock<LogoutService>(),
      new MessageListener(messages),
    );
    sut.init();
  });

  it("locks a user whose timeout is on system lock when a system lock message arrives", async () => {
    vaultTimeoutSettingsService.getVaultTimeoutByUserId$.mockReturnValue(
      of(VaultTimeoutStringType.OnLocked),
    );

    messages.next({ command: "systemLocked" });

    await new Promise(process.nextTick);
    expect(lockService.lock).toHaveBeenCalledWith(userId, LockSource.VaultTimeout);
  });

  it("leaves a user with another timeout unlocked", async () => {
    vaultTimeoutSettingsService.getVaultTimeoutByUserId$.mockReturnValue(of(15));

    messages.next({ command: "systemLocked" });
    await new Promise(process.nextTick);

    expect(lockService.lock).not.toHaveBeenCalled();
  });
});
