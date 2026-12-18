import { Observable, of } from "rxjs";

import { GlobalStateProvider } from "@bitwarden/common/platform/state";
import { I18nService } from "@bitwarden/web-vault/app/core/i18n.service";

/**
 * An I18nService that always resolves English messages, regardless of the user's locale.
 * Access Intelligence is not localized, so it is provided under its routes in place of the
 * app-wide I18nService.
 */
export class EnglishI18nService extends I18nService {
  private initialization: Promise<void> | undefined;

  constructor(localesDirectory: string, globalStateProvider: GlobalStateProvider) {
    super("en", localesDirectory, globalStateProvider);
  }

  override userSetLocale$: Observable<string | undefined> = of("en");
  override locale$: Observable<string> = of("en");

  /**
   * Loads the English messages. Safe to call repeatedly, for example from a route guard that runs
   * on every activation.
   */
  override init(): Promise<void> {
    this.initialization ??= super.init("en").catch((error: unknown) => {
      // Allow a later navigation to retry instead of caching the failure.
      this.initialization = undefined;
      this.inited = false;
      throw error;
    });
    return this.initialization;
  }

  override async setLocale(_locale: string | null): Promise<void> {
    // The locale is fixed to English and must not overwrite the user's stored locale.
  }
}
