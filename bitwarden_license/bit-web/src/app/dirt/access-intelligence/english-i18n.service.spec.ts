import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { GlobalStateProvider } from "@bitwarden/common/platform/state";

import { EnglishI18nService } from "./english-i18n.service";

describe("EnglishI18nService", () => {
  const globalStateProvider = mock<GlobalStateProvider>();
  const update = jest.fn();
  let fetchMock: jest.Mock;
  let service: EnglishI18nService;

  beforeEach(() => {
    update.mockReset();
    globalStateProvider.get.mockReturnValue({
      state$: of("fr"),
      update,
    } as any);
    fetchMock = jest.fn().mockResolvedValue({
      json: () => Promise.resolve({ accessIntelligence: { message: "Access Intelligence" } }),
    });
    global.fetch = fetchMock as any;
    service = new EnglishI18nService("/locales", globalStateProvider);
  });

  it("initialises with English and loads only the English messages", async () => {
    await service.init();

    expect(service.translationLocale).toBe("en");
    expect(service.t("accessIntelligence")).toBe("Access Intelligence");
    expect(fetchMock.mock.calls.every(([url]) => (url as string).includes("/en/"))).toBe(true);
  });

  it("can be initialised more than once without error", async () => {
    await service.init();
    await expect(service.init()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries after a failed load instead of caching the failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("network"));

    await expect(service.init()).rejects.toThrow("network");
    await service.init();

    expect(service.t("accessIntelligence")).toBe("Access Intelligence");
  });

  it("emits English locales", async () => {
    expect(await firstValueFrom(service.locale$)).toBe("en");
    expect(await firstValueFrom(service.userSetLocale$)).toBe("en");
  });

  it("does not change the stored locale", async () => {
    await service.setLocale("fr");
    expect(update).not.toHaveBeenCalled();
  });
});
