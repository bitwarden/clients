import { firstValueFrom } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { ToastService } from "@bitwarden/components";
import { LockService, LockSource } from "@bitwarden/unlock";

import {
  AgentOperation,
  AgentOperationArgumentError,
  AgentOperationRefusedError,
  untilCancelled,
} from "./agent-operation";

export type SessionOperationDeps = {
  authService: AuthService;
  syncService: SyncService;
  lockService: LockService;
  vaultTimeoutSettingsService: VaultTimeoutSettingsService;
  toastService: ToastService;
  i18nService: I18nService;
};

/** A sync contacts the server and decrypts nothing, but an agent in a loop should not hammer it. */
export const SYNC_MIN_INTERVAL_MS = 30_000;

function takesNoArguments(name: string) {
  return (args: Record<string, unknown>) => {
    if (Object.keys(args).length > 0) {
      throw new AgentOperationArgumentError(`${name} takes no arguments`);
    }
  };
}

export function sessionOperations({
  authService,
  syncService,
  lockService,
  vaultTimeoutSettingsService,
  toastService,
  i18nService,
}: SessionOperationDeps): AgentOperation[] {
  const status: AgentOperation<void> = {
    name: "status",
    tier: "session",
    requiresUnlock: false,
    validate: takesNoArguments("status"),
    execute: async (_, { userId }) => {
      const state = await firstValueFrom(authService.activeAccountStatus$);
      const lastSync = userId == null ? null : await firstValueFrom(syncService.lastSync$(userId));
      return {
        locked: state !== AuthenticationStatus.Unlocked,
        lastSync: lastSync?.toISOString() ?? null,
      };
    },
  };

  const lock: AgentOperation<void> = {
    name: "lock",
    tier: "session",
    requiresUnlock: false,
    validate: takesNoArguments("lock"),
    execute: async (_, { userId, afterReply }) => {
      const state = await firstValueFrom(authService.activeAccountStatus$);
      if (userId == null || state === AuthenticationStatus.LoggedOut) {
        return { locked: true, loggedOut: true };
      }
      if (state !== AuthenticationStatus.Unlocked) {
        return { locked: true };
      }
      // The lock service logs the user out when the account cannot lock. An agent must not be
      // able to end the session, so that case is refused.
      if (!(await vaultTimeoutSettingsService.canLock(userId))) {
        throw new AgentOperationRefusedError("the account cannot be locked");
      }
      // Locking the only account reloads the renderer, and a reload mid-answer drops the answer.
      // The lock runs after the answer has reached the main process.
      afterReply(async () => {
        // Locking needs no approval, so say that an app did it. The toast comes first because
        // lock() awaits the process reload, which tears the renderer down when this is the last
        // unlocked account.
        toastService.showToast({
          variant: "info",
          message: i18nService.t("agentAccessVaultLocked"),
        });
        try {
          await lockService.lock(userId, LockSource.Manual);
        } catch (e) {
          // The agent was told the vault is locked and the toast above says so, so the user must
          // learn that it is not. The caller logs the rethrown error.
          toastService.showToast({
            variant: "error",
            message: i18nService.t("agentAccessVaultLockFailed"),
          });
          throw e;
        }
      });
      return { locked: true };
    },
  };

  // The slot is taken just before the call, so two requests cannot both pass the check while the
  // first is still running. It is shared by every requester and account and is not reset on lock
  // or account switch: the limit protects the server, not one agent's share of it.
  let lastSyncStartedAt = Number.NEGATIVE_INFINITY;
  const syncRateLimited = () => Date.now() - lastSyncStartedAt < SYNC_MIN_INTERVAL_MS;
  const sync: AgentOperation<void> = {
    name: "sync",
    tier: "session",
    requiresUnlock: true,
    unlockMessages: {
      required: "agentAccessSyncUnlockRequired",
      timeout: "agentAccessSyncUnlockTimeout",
    },
    // A limited request is answered at once, so it does not pull the user to an unlock prompt.
    answersWithoutUnlock: syncRateLimited,
    validate: takesNoArguments("sync"),
    execute: async (_, { signal, deadline }) => {
      if (syncRateLimited()) {
        return { synced: false, rateLimited: true };
      }
      // A request that skipped the unlock wait can get here with the vault locked, because the
      // limit lapsed since it arrived. The gate gives it the active account either way, so the
      // account id does not say whether the vault is unlocked.
      if (
        (await firstValueFrom(authService.activeAccountStatus$)) !== AuthenticationStatus.Unlocked
      ) {
        throw new AgentOperationRefusedError("the vault is locked");
      }
      // The status read yielded, so another request may have taken the slot meanwhile.
      if (syncRateLimited()) {
        return { synced: false, rateLimited: true };
      }
      lastSyncStartedAt = Date.now();
      // The gate runs one request at a time, so a sync that never returns would block them all.
      return { synced: await untilCancelled(syncService.fullSync(true), { signal, deadline }) };
    },
  };

  // The gate has already focused the window and waited for the unlock; reaching execute means the
  // vault is unlocked. The password is typed into the app, never into the agent's session.
  const unlock: AgentOperation<void> = {
    name: "unlock",
    tier: "session",
    requiresUnlock: true,
    unlockMessages: {
      required: "agentAccessUnlockOperationRequired",
      timeout: "agentAccessUnlockOperationTimeout",
    },
    validate: takesNoArguments("unlock"),
    // The gate's unlock wait and the exclusive queue both yield, so the vault can lock again
    // before this runs.
    execute: async () => {
      if (
        (await firstValueFrom(authService.activeAccountStatus$)) !== AuthenticationStatus.Unlocked
      ) {
        throw new AgentOperationRefusedError("the vault is locked");
      }
      return { locked: false };
    },
  };

  return [
    status as AgentOperation,
    lock as AgentOperation,
    sync as AgentOperation,
    unlock as AgentOperation,
  ];
}
