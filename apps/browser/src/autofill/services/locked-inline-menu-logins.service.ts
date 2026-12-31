import {
  combineLatest,
  concatMap,
  distinctUntilChanged,
  EMPTY,
  firstValueFrom,
  map,
  of,
  Subscription,
  switchMap,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { AutofillOverlayVisibility } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { UriMatchStrategySetting } from "@bitwarden/common/models/domain/domain-service";
import {
  AUTOFILL_SETTINGS_DISK_LOCAL,
  StateProvider,
  UserKeyDefinition,
} from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { LogService } from "@bitwarden/logging";

import { LockedInlineMenuSettingsService } from "./locked-inline-menu-settings.service";

/**
 * The parts of a login the inline menu needs to list it while the vault is locked. Holds no
 * secrets: no password, TOTP seed, notes, custom fields or passkeys.
 */
export type LockedInlineMenuLogin = {
  id: string;
  name: string;
  username?: string;
  uris: { uri: string; match?: UriMatchStrategySetting }[];
  favorite: boolean;
  lastUsedDate?: number;
  /** Whether the login has a TOTP secret, so it can be offered on verification code fields. */
  hasTotp: boolean;
};

/**
 * Stands in for the TOTP secret on a stored login that has one. It is never a real secret and
 * cannot produce a code: the inline menu shows the code masked until the vault is unlocked.
 */
export const LOCKED_INLINE_MENU_TOTP_PLACEHOLDER = "locked-inline-menu-totp";

/**
 * Stored unencrypted on purpose: the list has to be readable without the user key. Only written
 * while the user has turned on {@link LockedInlineMenuSettingsService} and the inline menu is on,
 * and removed when either is turned off, or the user logs out.
 */
export const LOCKED_INLINE_MENU_LOGINS = new UserKeyDefinition<LockedInlineMenuLogin[]>(
  AUTOFILL_SETTINGS_DISK_LOCAL,
  "lockedInlineMenuLogins",
  {
    deserializer: (logins) => logins ?? [],
    clearOn: ["logout"],
  },
);

/**
 * Keeps an unencrypted list of the active user's logins, without their secrets, so the inline menu
 * can offer them while the vault is locked.
 */
export class LockedInlineMenuLoginsService {
  private subscription: Subscription | undefined;

  constructor(
    private readonly stateProvider: StateProvider,
    private readonly accountService: AccountService,
    private readonly authService: AuthService,
    private readonly cipherService: CipherService,
    private readonly lockedInlineMenuSettingsService: LockedInlineMenuSettingsService,
    private readonly autofillSettingsService: AutofillSettingsServiceAbstraction,
    private readonly logService: LogService,
  ) {}

  /**
   * Starts refreshing the stored list from the decrypted vault while the setting and the inline
   * menu are on and the vault is unlocked, and clears it when either is turned off.
   */
  init() {
    if (this.subscription) {
      return;
    }

    this.subscription = this.accountService.activeAccount$
      .pipe(
        map((account) => account?.id ?? null),
        distinctUntilChanged(),
        switchMap((userId) => {
          if (!userId) {
            return EMPTY;
          }

          return combineLatest([
            this.isEnabledFor$(userId),
            this.authService.authStatusFor$(userId),
          ]).pipe(
            switchMap(([enabled, authStatus]) => {
              if (!enabled) {
                return of({ userId, logins: [] as LockedInlineMenuLogin[] });
              }

              if (authStatus !== AuthenticationStatus.Unlocked) {
                return EMPTY;
              }

              return this.cipherService.cipherListViews$(userId).pipe(
                map((ciphers) => ({
                  userId,
                  logins: ciphers == null ? null : this.toLockedInlineMenuLogins(ciphers),
                })),
              );
            }),
          );
        }),
        concatMap(async ({ userId, logins }) => {
          if (logins == null) {
            return;
          }

          try {
            await this.stateProvider
              .getUser(userId, LOCKED_INLINE_MENU_LOGINS)
              .update(() => logins, {
                shouldUpdate: (current) => JSON.stringify(current ?? []) !== JSON.stringify(logins),
              });
          } catch (error) {
            this.logService.error(error);
          }
        }),
      )
      .subscribe();
  }

  /**
   * Whether stored logins should be offered for a user: the setting is on and the inline menu is
   * not turned off.
   *
   * @param userId - The user to check
   */
  async isEnabled(userId: UserId): Promise<boolean> {
    return await firstValueFrom(this.isEnabledFor$(userId));
  }

  private isEnabledFor$(userId: UserId) {
    return combineLatest([
      this.lockedInlineMenuSettingsService.enabled$(userId),
      this.autofillSettingsService.inlineMenuVisibility$,
    ]).pipe(
      map(
        ([enabled, inlineMenuVisibility]) =>
          enabled && inlineMenuVisibility !== AutofillOverlayVisibility.Off,
      ),
      distinctUntilChanged(),
    );
  }

  /**
   * The stored logins as minimal cipher views, which can be matched against a URL with
   * {@link CipherService.filterCiphersForUrl} and shown in the inline menu. They cannot be filled:
   * the vault must be unlocked and the real cipher decrypted first. A login with a TOTP secret has
   * {@link LOCKED_INLINE_MENU_TOTP_PLACEHOLDER} in its place.
   *
   * @param userId - The user whose stored logins to read
   */
  async getCipherViews(userId: UserId): Promise<CipherView[]> {
    const logins = await firstValueFrom(
      this.stateProvider.getUser(userId, LOCKED_INLINE_MENU_LOGINS).state$,
    );

    return (logins ?? []).map((login) => this.toCipherView(login));
  }

  /**
   * Keeps only the logins that could be offered on a page, minus the ones whose use needs more
   * than a biometric unlock (master password re-prompt).
   */
  private toLockedInlineMenuLogins(ciphers: CipherViewLike[]): LockedInlineMenuLogin[] {
    const logins: LockedInlineMenuLogin[] = [];

    for (const cipher of ciphers) {
      const id = CipherViewLikeUtils.getId(cipher);
      const login = CipherViewLikeUtils.getLogin(cipher);
      if (
        !id ||
        !login ||
        CipherViewLikeUtils.getType(cipher) !== CipherType.Login ||
        CipherViewLikeUtils.isDeleted(cipher) ||
        CipherViewLikeUtils.isArchived(cipher) ||
        CipherViewLikeUtils.isRestricted(cipher) ||
        CipherViewLikeUtils.decryptionFailure(cipher) ||
        cipher.reprompt !== CipherRepromptType.None
      ) {
        continue;
      }

      const uris = (login.uris ?? [])
        .filter((uri) => !!uri.uri)
        .map((uri) => ({ uri: uri.uri as string, match: uri.match ?? undefined }));
      if (!uris.length) {
        continue;
      }

      logins.push({
        id,
        name: cipher.name,
        username: login.username ?? undefined,
        uris,
        favorite: cipher.favorite,
        lastUsedDate: this.getLastUsedDate(cipher),
        hasTotp: !!login.totp,
      });
    }

    return logins;
  }

  private getLastUsedDate(cipher: CipherViewLike): number | undefined {
    const lastUsedDate = cipher.localData?.lastUsedDate;
    if (lastUsedDate == null) {
      return undefined;
    }

    if (typeof lastUsedDate === "number") {
      return lastUsedDate;
    }

    const parsed = Date.parse(lastUsedDate);
    return Number.isNaN(parsed) ? undefined : parsed;
  }

  private toCipherView(login: LockedInlineMenuLogin): CipherView {
    const cipher = new CipherView();
    cipher.id = login.id;
    cipher.name = login.name;
    cipher.type = CipherType.Login;
    cipher.favorite = login.favorite;
    cipher.reprompt = CipherRepromptType.None;
    if (login.lastUsedDate != null) {
      cipher.localData = { lastUsedDate: login.lastUsedDate };
    }

    cipher.login = new LoginView();
    cipher.login.username = login.username;
    if (login.hasTotp) {
      cipher.login.totp = LOCKED_INLINE_MENU_TOTP_PLACEHOLDER;
    }
    cipher.login.uris = login.uris.map(({ uri, match }) => {
      const uriView = new LoginUriView();
      uriView.uri = uri;
      uriView.match = match;
      return uriView;
    });

    return cipher;
  }
}
