import { firstValueFrom } from "rxjs";

import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout/abstractions/vault-timeout-settings.service";
import { VaultTimeoutAction } from "@bitwarden/common/key-management/vault-timeout/enums/vault-timeout-action.enum";
import { VaultTimeout } from "@bitwarden/common/key-management/vault-timeout/types/vault-timeout.type";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { UserId } from "@bitwarden/common/types/guid";

import { AutomationCapability } from "../automation-capability";

/**
 * OS events a client's vault timeout reacts to. Values are the messages the desktop main process
 * sends (apps/desktop/src/main/power-monitor.main.ts).
 */
export const SystemEvent = Object.freeze({
  /** Screen locked or screensaver started. */
  Lock: "systemLocked",
  /** System went to sleep. */
  Sleep: "systemSuspended",
  /** System passed its idle threshold. */
  Idle: "systemIdle",
} as const);
export type SystemEvent = (typeof SystemEvent)[keyof typeof SystemEvent];

/** Sets a user's vault timeout and action, and reports system events to the client. */
export class VaultTimeoutCapability extends AutomationCapability {
  readonly automationName = "vaultTimeout";

  constructor(
    private vaultTimeoutSettingsService: VaultTimeoutSettingsService,
    private messagingService: MessagingService,
  ) {
    super();
  }

  /** Sets the user's vault timeout: minutes, or a type such as "onLocked" or "never". Keeps the action. */
  async set(userId: UserId, timeout: VaultTimeout): Promise<void> {
    const action = await firstValueFrom(
      this.vaultTimeoutSettingsService.getVaultTimeoutActionByUserId$(userId),
    );
    await this.vaultTimeoutSettingsService.setVaultTimeoutOptions(userId, timeout, action);
  }

  /** Sets what the vault timeout does: lock or log out. Keeps the timeout. */
  async setAction(userId: UserId, action: VaultTimeoutAction): Promise<void> {
    const timeout = await firstValueFrom(
      this.vaultTimeoutSettingsService.getVaultTimeoutByUserId$(userId),
    );
    await this.vaultTimeoutSettingsService.setVaultTimeoutOptions(userId, timeout, action);
  }

  /**
   * Reports a system event to this client, as the OS would. Desktop reacts to every event, the
   * extension to {@link SystemEvent.Lock}, web to none.
   */
  async inject_system_event(event: SystemEvent): Promise<void> {
    this.messagingService.send(event);
  }
}
