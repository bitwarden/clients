import { TranslationService } from "@bitwarden/common/platform/services/translation.service";

// Namespace import: this workspace does not enable `esModuleInterop`, so a default import of a
// JSON module does not resolve to the whole document.
import * as messages from "../../locales/en/messages.json";

/**
 * The storage card (`libs/subscription`) mocks `I18nService.t` in its own spec, so it cannot catch
 * a source string whose `$TOKEN$` is not declared in `placeholders`. Run the real translation
 * service against the web client's English locale to make sure the arguments are substituted.
 */
describe("storage card translations", () => {
  let i18nService: TranslationService;

  beforeEach(async () => {
    i18nService = new (class extends TranslationService {
      translationLocale = "en";
    })("en", "", () => Promise.resolve(messages));
    await i18nService.init("en");
  });

  it("fills in the available storage in storageFullDescription", () => {
    expect(i18nService.t("storageFullDescription", "5")).toBe(
      "You have used all 5 GB of your encrypted storage. To continue storing files, add more storage.",
    );
  });

  it("fills in used and available storage in storageUsedDescription", () => {
    expect(i18nService.t("storageUsedDescription", "1.5", "5")).toBe(
      "You have used 1.5 out of 5 GB of your encrypted file storage.",
    );
  });
});
