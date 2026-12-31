import { map, Observable, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  AUTOFILL_SETTINGS_DISK,
  StateProvider,
  UserKeyDefinition,
} from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";

const SHOW_INLINE_MENU_WHEN_LOCKED = new UserKeyDefinition<boolean>(
  AUTOFILL_SETTINGS_DISK,
  "showInlineMenuWhenLocked",
  {
    deserializer: (value) => value ?? false,
    clearOn: [],
  },
);

/**
 * The per-user setting that lists matching logins in the inline menu while the vault is locked.
 * Turning it on keeps an unencrypted copy of each login's name, username, website URIs and
 * whether it has a TOTP secret on this device, so the list can be shown without the user key.
 * Choosing a login unlocks with biometrics and fills it.
 */
export class LockedInlineMenuSettingsService {
  /** The setting for whichever user is active, `false` while no user is. */
  readonly activeUserEnabled$: Observable<boolean>;

  constructor(
    private readonly stateProvider: StateProvider,
    accountService: AccountService,
  ) {
    this.activeUserEnabled$ = accountService.activeAccount$.pipe(
      switchMap((account) => (account ? this.enabled$(account.id) : of(false))),
    );
  }

  /**
   * The setting for one user.
   *
   * @param userId - The user to read the setting for
   */
  enabled$(userId: UserId): Observable<boolean> {
    return this.stateProvider
      .getUser(userId, SHOW_INLINE_MENU_WHEN_LOCKED)
      .state$.pipe(map((enabled) => enabled ?? false));
  }

  /**
   * Turns the setting on or off for one user.
   *
   * @param userId - The user to change the setting for
   * @param enabled - Whether to list logins while the vault is locked
   */
  async setEnabled(userId: UserId, enabled: boolean): Promise<void> {
    await this.stateProvider.getUser(userId, SHOW_INLINE_MENU_WHEN_LOCKED).update(() => enabled);
  }
}
