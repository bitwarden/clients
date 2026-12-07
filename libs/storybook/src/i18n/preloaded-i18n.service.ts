import { Observable, of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { TranslationService } from "@bitwarden/common/platform/services/translation.service";

/** The shape of a client's `messages.json`. */
export type LocaleMessages = Record<string, { message: string }>;

export class PreloadedI18nService extends TranslationService implements I18nService {
  translationLocale = "en";
  userSetLocale$: Observable<string | undefined> = of("en");
  locale$: Observable<string> = of("en");
  private ready?: Promise<void>;

  constructor(private readonly messages: LocaleMessages) {
    super("en", "", () => Promise.resolve(messages));
  }

  // Idempotent: one instance is reused across every story bootstrap.
  override init(): Promise<void> {
    return (this.ready ??= super.init());
  }

  override translate(
    id: string,
    p1?: string | number,
    p2?: string | number,
    p3?: string | number,
  ): string {
    // Throw so a missing key is reported instead of rendering blank.
    if (!Object.prototype.hasOwnProperty.call(this.messages, id)) {
      throw new Error(`Missing i18n key: ${id}`);
    }
    return super.translate(id, p1, p2, p3);
  }

  setLocale(): Promise<void> {
    throw new Error("Method not implemented.");
  }
}
