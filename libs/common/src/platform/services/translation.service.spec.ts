import { TranslationService } from "./translation.service";

type LocaleFile = Record<
  string,
  { message: string; placeholders?: Record<string, { content: string; example?: string }> }
>;

class TestTranslationService extends TranslationService {
  translationLocale = "";

  constructor(
    systemLanguage: string,
    localesDirectory: string | null,
    getLocalesJson: (formattedLocale: string) => Promise<LocaleFile>,
    supportedLocales: string[],
  ) {
    // The browser extension passes null; the base class doesn't type that yet.
    super(systemLanguage, localesDirectory as string, getLocalesJson);
    this.supportedTranslationLocales = supportedLocales;
  }
}

const SUPPORTED_LOCALES = ["en", "de", "pt-BR", "pt-PT", "zh-CN"];

const LOCALE_FILES: Record<string, LocaleFile> = {
  en: {
    greeting: { message: "Hello" },
    onlyInEnglish: { message: "Only in English" },
    emptyInGerman: { message: "Not empty in English" },
    itemsImported: {
      message: "$COUNT$ items were imported",
      placeholders: { count: { content: "$1", example: "5" } },
    },
    movedItem: {
      message: "Moved $ITEM$ to $FOLDER$",
      placeholders: {
        item: { content: "$1", example: "Login" },
        folder: { content: "$2", example: "Work" },
      },
    },
    appNameLine: {
      message: "Welcome to $APP$",
      placeholders: { app: { content: "Bitwarden" } },
    },
  },
  de: {
    greeting: { message: "Hallo" },
    emptyInGerman: { message: "" },
    itemsImported: {
      message: "$COUNT$ Einträge wurden importiert",
      placeholders: { count: { content: "$1", example: "5" } },
    },
  },
  pt_BR: {
    greeting: { message: "Olá" },
  },
};

describe("TranslationService", () => {
  let getLocalesJson: jest.Mock<Promise<LocaleFile>, [string]>;

  const createService = (
    systemLanguage: string,
    localesDirectory: string | null = "/locales/",
    supportedLocales: string[] = SUPPORTED_LOCALES,
  ) =>
    new TestTranslationService(systemLanguage, localesDirectory, getLocalesJson, supportedLocales);

  beforeEach(() => {
    getLocalesJson = jest.fn(
      async (formattedLocale: string) => LOCALE_FILES[formattedLocale] ?? {},
    );
  });

  describe("init", () => {
    it("throws when called twice", async () => {
      const sut = createService("en");
      await sut.init();

      await expect(sut.init()).rejects.toThrow("i18n already initialized.");
    });

    it("throws when no supported locales are set", async () => {
      const sut = createService("en", "/locales/", []);

      await expect(sut.init()).rejects.toThrow("supportedTranslationLocales not set.");
    });

    describe("choosing the locale", () => {
      it("uses the system language when it is supported", async () => {
        const sut = createService("de");
        await sut.init();

        expect(sut.translationLocale).toBe("de");
      });

      it("prefers an explicit locale over the system language", async () => {
        const sut = createService("de");
        await sut.init("pt-BR");

        expect(sut.translationLocale).toBe("pt-BR");
      });

      it("converts an underscore in the system language to a hyphen", async () => {
        const sut = createService("pt_BR");
        await sut.init();

        expect(sut.translationLocale).toBe("pt-BR");
      });

      it("falls back to the two-letter language when the region is not supported", async () => {
        const sut = createService("de-AT");
        await sut.init();

        expect(sut.translationLocale).toBe("de");
      });

      it("falls back to English when neither the locale nor its language is supported", async () => {
        const sut = createService("xx-YY");
        await sut.init();

        expect(sut.translationLocale).toBe("en");
      });
    });

    describe("loading messages", () => {
      it("loads the locale file with an underscore in its name when the locale has a region", async () => {
        const sut = createService("pt-BR");
        await sut.init();

        expect(getLocalesJson).toHaveBeenCalledWith("pt_BR");
      });

      it("also loads the English file when the locale is not English", async () => {
        const sut = createService("pt-BR");
        await sut.init();

        expect(getLocalesJson).toHaveBeenCalledTimes(2);
        expect(getLocalesJson).toHaveBeenCalledWith("en");
      });

      it("loads only the English file when the locale is English", async () => {
        const sut = createService("en");
        await sut.init();

        expect(getLocalesJson).toHaveBeenCalledTimes(1);
        expect(getLocalesJson).toHaveBeenCalledWith("en");
      });

      it("loads no files when there is no locales directory", async () => {
        const sut = createService("de", null);
        await sut.init();

        expect(getLocalesJson).not.toHaveBeenCalled();
      });
    });

    it("creates a collator for the locale", async () => {
      const sut = createService("de");
      await sut.init();

      expect(sut.collator).toBeInstanceOf(Intl.Collator);
      expect(sut.collator.resolvedOptions().locale).toBe("de");
    });
  });

  describe("translate", () => {
    it("returns the message in the current locale", async () => {
      const sut = createService("de");
      await sut.init();

      expect(sut.translate("greeting")).toBe("Hallo");
    });

    it("falls back to English when the key is missing in the current locale", async () => {
      const sut = createService("de");
      await sut.init();

      expect(sut.translate("onlyInEnglish")).toBe("Only in English");
    });

    it("falls back to English when the message in the current locale is empty", async () => {
      const sut = createService("de");
      await sut.init();

      expect(sut.translate("emptyInGerman")).toBe("Not empty in English");
    });

    it("returns an empty string for an unknown key", async () => {
      const sut = createService("de");
      await sut.init();

      expect(sut.translate("doesNotExist")).toBe("");
    });

    it("fills positional placeholders, including numbers", async () => {
      const sut = createService("de");
      await sut.init();

      expect(sut.translate("itemsImported", 5)).toBe("5 Einträge wurden importiert");
    });

    it("fills several placeholders in order", async () => {
      const sut = createService("en");
      await sut.init();

      expect(sut.translate("movedItem", "Login", "Work")).toBe("Moved Login to Work");
    });

    it("replaces a placeholder whose content is fixed text", async () => {
      const sut = createService("en");
      await sut.init();

      expect(sut.translate("appNameLine")).toBe("Welcome to Bitwarden");
    });

    it("is reachable through t()", async () => {
      const sut = createService("de");
      await sut.init();

      expect(sut.t("greeting")).toBe("Hallo");
    });
  });
});
