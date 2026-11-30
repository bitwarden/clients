import { PreloadedI18nService } from "./preloaded-i18n.service";

describe("PreloadedI18nService", () => {
  const messages = {
    hello: { message: "Hello" },
    greet: {
      message: "Hi $NAME$",
      placeholders: { name: { content: "$1" } },
    },
  };

  let service: PreloadedI18nService;

  beforeEach(async () => {
    service = new PreloadedI18nService(messages);
    await service.init();
  });

  it("translates known keys", () => {
    expect(service.t("hello")).toBe("Hello");
  });

  it("fills placeholders", () => {
    expect(service.t("greet", "Ada")).toBe("Hi Ada");
  });

  it("marks missing keys", () => {
    expect(service.t("nope")).toBe("⚠ nope");
  });

  it("does not treat inherited object properties as keys", () => {
    expect(service.t("constructor")).toBe("⚠ constructor");
  });

  it("can be initialized more than once", async () => {
    await expect(service.init()).resolves.toBeUndefined();
  });
});
