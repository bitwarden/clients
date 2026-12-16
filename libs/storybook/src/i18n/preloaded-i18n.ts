import {
  EnvironmentProviders,
  makeEnvironmentProviders,
  provideAppInitializer,
} from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { LocaleMessages, PreloadedI18nService } from "./preloaded-i18n.service";

export type { LocaleMessages } from "./preloaded-i18n.service";

/**
 * Provides an English `I18nService` preloaded with `messages`, for Storybook.
 * A later `I18nService` provider in the same injector (e.g. a story's own) takes precedence.
 */
export function providePreloadedI18n(messages: LocaleMessages): EnvironmentProviders {
  const service = new PreloadedI18nService(messages);
  return makeEnvironmentProviders([
    { provide: I18nService, useValue: service },
    provideAppInitializer(() => service.init()),
  ]);
}
