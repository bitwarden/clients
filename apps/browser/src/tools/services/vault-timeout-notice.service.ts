import { firstValueFrom } from "rxjs";

import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { LogoutReason } from "@bitwarden/common/auth/logout";
import { UserId } from "@bitwarden/common/types/guid";
import {
  GlobalState,
  IMPORT_CONFIRMATION_MEMORY,
  KeyDefinition,
  StateProvider,
  VAULT_TIMEOUT_NOTICE_DISK,
} from "@bitwarden/state";
import { LockSource } from "@bitwarden/unlock";

import { BrowserApi } from "../../platform/browser/browser-api";

/** What the vault timeout did to the user. */
export type VaultTimeoutNoticeAction = "lock" | "logout";

export interface VaultTimeoutNotice {
  userId: UserId;
  action: VaultTimeoutNoticeAction;
  at: number;
}

/** The account the popup is showing. */
export interface VaultTimeoutNoticeViewer {
  userId: UserId | null;
  status: AuthenticationStatus | null;
}

// On disk because the extension reloads after a timeout lock. Holds no vault data.
export const VAULT_TIMEOUT_NOTICE = new KeyDefinition<VaultTimeoutNotice>(
  VAULT_TIMEOUT_NOTICE_DISK,
  "notice",
  { deserializer: (notice) => notice },
);

// In memory: it is only read when the timeout fires, before any reload. Shares the import definition.
export const IMPORT_OPEN = new KeyDefinition<UserId>(IMPORT_CONFIRMATION_MEMORY, "importOpen", {
  deserializer: (userId) => userId,
});

export const VAULT_TIMEOUT_NOTICE_TTL_MS = 60 * 60 * 1000;
const RECORD_TIMEOUT_MS = 1000;

/** Whether to show the notice to this viewer, and whether to keep it for a later viewer. */
export function decideNotice(
  notice: VaultTimeoutNotice | null,
  viewer: VaultTimeoutNoticeViewer,
  now: number,
): { show: VaultTimeoutNoticeAction | null; keep: boolean } {
  if (notice == null) {
    return { show: null, keep: false };
  }

  const age = now - notice.at;
  if (age < 0 || age > VAULT_TIMEOUT_NOTICE_TTL_MS) {
    return { show: null, keep: false };
  }

  if (notice.action === "lock") {
    if (viewer.userId !== notice.userId) {
      return { show: null, keep: true };
    }
    return {
      show: viewer.status === AuthenticationStatus.Unlocked ? null : "lock",
      keep: false,
    };
  }

  return { show: viewer.userId == null ? "logout" : null, keep: false };
}

/**
 * Remembers that the vault timeout locked or logged out a user, so the toolbar popup can tell them
 * the next time it opens.
 *
 * Added for the upgraded import experience, which runs in its own browser tab: the timeout can end
 * the session while the user is away from that tab, with the popup closed. A toast sent at that
 * moment has nowhere to render, and a lock normally reloads the extension, which discards memory
 * state. So the background records the event on disk (user id, action and time only, no vault data)
 * and the popup shows the toast once on its next start. `decideNotice` says who sees it and when.
 *
 * Only a user whose import was open is told: the import shell marks itself open for its user
 * (`importOpened` / `importClosed`), and the event is recorded only if that marker names the timed-out
 * user and an import tab still exists.
 *
 * Not Angular: the background constructs it too.
 */
export class VaultTimeoutNoticeService {
  private readonly state: GlobalState<VaultTimeoutNotice>;
  private readonly importOpen: GlobalState<UserId>;

  constructor(stateProvider: StateProvider) {
    this.state = stateProvider.getGlobal(VAULT_TIMEOUT_NOTICE);
    this.importOpen = stateProvider.getGlobal(IMPORT_OPEN);
  }

  async importOpened(userId: UserId): Promise<void> {
    await this.importOpen.update(() => userId);
  }

  /** Clears the marker only if it still names this user. */
  async importClosed(userId: UserId): Promise<void> {
    await this.importOpen.update(() => null, { shouldUpdate: (open) => open === userId });
  }

  async recordLock(userId: UserId, source: LockSource): Promise<void> {
    if (source === LockSource.VaultTimeout) {
      await this.record(userId, "lock");
    }
  }

  async recordLogout(userId: UserId, reason: LogoutReason): Promise<void> {
    if (reason === "vaultTimeout") {
      await this.record(userId, "logout");
    }
  }

  /** What to tell this viewer, clearing the notice unless a later viewer may still need it. */
  async take(
    viewer: VaultTimeoutNoticeViewer,
    now = Date.now(),
  ): Promise<VaultTimeoutNoticeAction | null> {
    let show: VaultTimeoutNoticeAction | null = null;
    await this.state.update(
      (notice) => {
        const decision = decideNotice(notice, viewer, now);
        show = decision.show;
        return decision.keep ? notice : null;
      },
      { shouldUpdate: (notice) => notice != null },
    );
    return show;
  }

  // Never throws and never waits long: a lost notice must not delay or abort a lock or logout.
  private async record(userId: UserId, action: VaultTimeoutNoticeAction): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.recordIfImporting(userId, action),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, RECORD_TIMEOUT_MS);
        }),
      ]);
    } catch {
      // Intentionally empty.
    } finally {
      clearTimeout(timer);
    }
  }

  private async recordIfImporting(userId: UserId, action: VaultTimeoutNoticeAction): Promise<void> {
    const importingUserId = await firstValueFrom(this.importOpen.state$);
    if (importingUserId !== userId || !(await BrowserApi.isExtensionTabOpen())) {
      return;
    }
    await this.state.update(() => ({ userId, action, at: Date.now() }));
  }
}
