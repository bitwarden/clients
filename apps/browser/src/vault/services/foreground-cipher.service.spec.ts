import { mock } from "jest-mock-extended";
import { firstValueFrom, Subject } from "rxjs";

import { Message, MessageListener } from "@bitwarden/common/platform/messaging";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  CipherService,
  CLEARED_VIEWS_RECOVERY_MS,
} from "@bitwarden/common/vault/services/cipher.service";
import { CipherListView } from "@bitwarden/sdk-internal";

import { BrowserApi } from "../../platform/browser/browser-api";

import {
  CIPHER_LIST_VIEWS_CHANGED,
  ForegroundCipherService,
  GET_CIPHER_LIST_VIEWS,
} from "./foreground-cipher.service";

describe("ForegroundCipherService", () => {
  const userId = "user-id" as UserId;
  let messages$: Subject<Message<Record<string, unknown>>>;
  let sendMessageWithResponse: jest.SpyInstance;
  let service: ForegroundCipherService;

  const listViews = (name: string) => [{ id: "cipher-id", name }] as unknown as CipherListView[];

  beforeEach(() => {
    messages$ = new Subject();
    sendMessageWithResponse = jest
      .spyOn(BrowserApi, "sendMessageWithResponse")
      .mockResolvedValue({ result: listViews("first") });

    // Only the list-view stream is under test; the inherited dependencies stay mocks.
    const cipherServiceDeps = Array.from({ length: 14 }, () =>
      mock<any>(),
    ) as ConstructorParameters<typeof CipherService>;
    service = new ForegroundCipherService(new MessageListener(messages$), ...cipherServiceDeps);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("takes the list views from the background instead of decrypting them", async () => {
    const views = await firstValueFrom(service.cipherListViewsIncludingRestricted$(userId));

    expect(views).toEqual(listViews("first"));
    expect(sendMessageWithResponse).toHaveBeenCalledWith(GET_CIPHER_LIST_VIEWS, { userId });
  });

  it("fetches again when the background announces new list views", async () => {
    const emitted: (CipherListView[] | null)[] = [];
    service.cipherListViewsIncludingRestricted$(userId).subscribe((views) => emitted.push(views));
    await Promise.resolve();

    sendMessageWithResponse.mockResolvedValue({ result: listViews("second") });
    messages$.next({ command: CIPHER_LIST_VIEWS_CHANGED });
    await Promise.resolve();
    await Promise.resolve();

    expect(emitted.at(-1)).toEqual(listViews("second"));
    expect(sendMessageWithResponse).toHaveBeenCalledTimes(2);
  });

  it("ignores the overlay's updateOverlayCiphers, which nothing sends anymore", async () => {
    service.cipherListViewsIncludingRestricted$(userId).subscribe();
    await Promise.resolve();

    messages$.next({ command: "updateOverlayCiphers" });
    await Promise.resolve();

    expect(sendMessageWithResponse).toHaveBeenCalledTimes(1);
  });

  it("waits for the background's announcement when the background did not answer", async () => {
    // Chrome calls back without a response when no listener is registered yet.
    sendMessageWithResponse.mockResolvedValueOnce(undefined);
    const emitted: (CipherListView[] | null)[] = [];
    service.cipherListViewsIncludingRestricted$(userId).subscribe((views) => emitted.push(views));
    await Promise.resolve();
    expect(emitted).toEqual([null]);

    messages$.next({ command: CIPHER_LIST_VIEWS_CHANGED });
    await Promise.resolve();
    await Promise.resolve();

    expect(emitted.at(-1)).toEqual(listViews("first"));
  });

  it("drops its copy of the list views when the cache is cleared", async () => {
    const emitted: (CipherListView[] | null)[] = [];
    service.cipherListViewsIncludingRestricted$(userId).subscribe((views) => emitted.push(views));
    await Promise.resolve();

    jest.spyOn(CipherService.prototype, "clearCache").mockResolvedValue(undefined);
    await service.clearCache(userId);
    await Promise.resolve();

    expect(emitted).toEqual([listViews("first"), null]);
    expect(sendMessageWithResponse).toHaveBeenCalledTimes(1);
  });

  // The background announces the new list views after a successful save.
  it("does not fetch again after a save to the server succeeds", async () => {
    service.cipherListViewsIncludingRestricted$(userId).subscribe();
    await Promise.resolve();

    jest.spyOn(CipherService.prototype, "clearCache").mockResolvedValue(undefined);
    jest.spyOn(service["cipherSdkService"], "createWithServer").mockResolvedValue(new CipherView());
    await service.createWithServer(new CipherView(), userId);
    await Promise.resolve();

    expect(sendMessageWithResponse).toHaveBeenCalledTimes(1);
  });

  it("keeps list views the background announces while the base clear runs", async () => {
    const emitted: (CipherListView[] | null)[] = [];
    service.cipherListViewsIncludingRestricted$(userId).subscribe((views) => emitted.push(views));
    await Promise.resolve();

    let finishBaseClear: () => void = () => {};
    jest
      .spyOn(CipherService.prototype, "clearCache")
      .mockReturnValue(new Promise<void>((resolve) => (finishBaseClear = resolve)));
    const clearing = service.clearCache(userId);

    sendMessageWithResponse.mockResolvedValue({ result: listViews("second") });
    messages$.next({ command: CIPHER_LIST_VIEWS_CHANGED });
    await Promise.resolve();
    await Promise.resolve();
    finishBaseClear();
    await clearing;

    expect(emitted.at(-1)).toEqual(listViews("second"));
  });

  // A failed save writes nothing, so the background never announces new list views.
  it("keeps the list views after a save to the server fails", async () => {
    const emitted: (CipherListView[] | null)[] = [];
    service.cipherListViewsIncludingRestricted$(userId).subscribe((views) => emitted.push(views));
    await Promise.resolve();
    expect(emitted.at(-1)).toEqual(listViews("first"));

    jest.spyOn(CipherService.prototype, "clearCache").mockResolvedValue(undefined);
    jest
      .spyOn(service["cipherSdkService"], "createWithServer")
      .mockRejectedValue(new Error("Failed to fetch"));
    await expect(service.createWithServer(new CipherView(), userId)).rejects.toThrow();
    await Promise.resolve();

    expect(emitted.at(-1)).toEqual(listViews("first"));
  });

  describe("recovery of cleared list views", () => {
    let latest: CipherListView[] | null;

    beforeEach(async () => {
      jest.useFakeTimers();
      jest.spyOn(CipherService.prototype, "clearCache").mockResolvedValue(undefined);
      service.cipherListViewsIncludingRestricted$(userId).subscribe((views) => (latest = views));
      await jest.advanceTimersByTimeAsync(0);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    // E.g. a save that writes identical data: the background's list views do not change.
    it("fetches again when no announcement follows a clear", async () => {
      await service.clearCache(userId);
      expect(latest).toBeNull();

      await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS);

      expect(latest).toEqual(listViews("first"));
      expect(sendMessageWithResponse).toHaveBeenCalledTimes(2);
    });

    it("fetches once when an announcement follows a clear", async () => {
      await service.clearCache(userId);
      messages$.next({ command: CIPHER_LIST_VIEWS_CHANGED });

      await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS);

      expect(latest).toEqual(listViews("first"));
      expect(sendMessageWithResponse).toHaveBeenCalledTimes(2);
    });
  });
});
