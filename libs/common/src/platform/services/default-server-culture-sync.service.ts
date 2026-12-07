import {
  EMPTY,
  Subscription,
  combineLatest,
  concatMap,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  map,
  switchMap,
} from "rxjs";

import { ApiService } from "../../abstractions/api.service";
import { AccountService } from "../../auth/abstractions/account.service";
import { AuthService } from "../../auth/abstractions/auth.service";
import { AuthenticationStatus } from "../../auth/enums/authentication-status";
import { FeatureFlag } from "../../enums/feature-flag.enum";
import { UserId } from "../../types/guid";
import { ConfigService } from "../abstractions/config/config.service";
import { I18nService } from "../abstractions/i18n.service";
import { LogService } from "../abstractions/log.service";
import { ServerCultureSyncService } from "../abstractions/server-culture-sync.service";
import { StateProvider, TRANSLATION_DISK, UserKeyDefinition } from "../state";

/**
 * The last culture successfully sent to the server for a user, so the request is only made when it changes.
 */
export const SERVER_CULTURE = new UserKeyDefinition<string>(TRANSLATION_DISK, "serverCulture", {
  deserializer: (value) => value,
  clearOn: ["logout"],
});

export class DefaultServerCultureSyncService implements ServerCultureSyncService {
  constructor(
    private accountService: AccountService,
    private authService: AuthService,
    private i18nService: I18nService,
    private configService: ConfigService,
    private apiService: ApiService,
    private stateProvider: StateProvider,
    private logService: LogService,
  ) {}

  startSync(): Subscription {
    return this.accountService.activeAccount$
      .pipe(
        map((account) => account?.id ?? null),
        distinctUntilChanged(),
        switchMap((userId) => (userId == null ? EMPTY : this.localeChangesFor$(userId))),
      )
      .subscribe();
  }

  private localeChangesFor$(userId: UserId) {
    return combineLatest([
      this.authService.authStatusFor$(userId),
      // locale$ is the user's selected language, or the browser/OS language when none is selected.
      this.i18nService.locale$,
      this.configService.getFeatureFlag$(FeatureFlag.LocalizedMailerEmails),
    ]).pipe(
      filter(
        ([status, locale, enabled]) =>
          enabled && status === AuthenticationStatus.Unlocked && locale != null,
      ),
      map(([, locale]) => locale),
      distinctUntilChanged(),
      concatMap((locale) => this.syncCulture(userId, locale)),
    );
  }

  private async syncCulture(userId: UserId, locale: string): Promise<void> {
    const serverCultureState = this.stateProvider.getUser(userId, SERVER_CULTURE);
    if ((await firstValueFrom(serverCultureState.state$)) === locale) {
      return;
    }

    try {
      await this.apiService.send("PUT", "/accounts/culture", { culture: locale }, userId, false);
      await serverCultureState.update(() => locale);
    } catch (e) {
      // Not critical: emails fall back to the previous language. It is retried on the next change or unlock.
      this.logService.warning("Failed to update the account culture on the server.", e);
    }
  }
}
