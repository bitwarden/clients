import { mock } from "jest-mock-extended";
import { firstValueFrom, Subject } from "rxjs";

import { Message, MessageListener } from "@bitwarden/common/platform/messaging";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/services/cipher.service";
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

    jest.spyOn(Object.getPrototypeOf(ForegroundCipherService.prototype), "clearCache");
    Object.getPrototypeOf(ForegroundCipherService.prototype).clearCache.mockResolvedValue(
      undefined,
    );
    await service.clearCache(userId);

    expect(emitted.at(-1)).toBeNull();
  });

  // `super.clearCache()` awaits a session-storage round trip; the background can announce
  // new list views meanwhile, e.g. after a notification sync.
  it("keeps the list views fetched while the cache is being cleared", async () => {
    const emitted: (CipherListView[] | null)[] = [];
    service.cipherListViewsIncludingRestricted$(userId).subscribe((views) => emitted.push(views));
    await Promise.resolve();

    let finishBaseClear!: () => void;
    jest
      .spyOn(CipherService.prototype, "clearCache")
      .mockImplementation(() => new Promise<void>((resolve) => (finishBaseClear = resolve)));
    const clearing = service.clearCache(userId);

    sendMessageWithResponse.mockResolvedValue({ result: listViews("second") });
    messages$.next({ command: CIPHER_LIST_VIEWS_CHANGED });
    await Promise.resolve();
    await Promise.resolve();
    expect(emitted.at(-1)).toEqual(listViews("second"));

    finishBaseClear();
    await clearing;

    expect(emitted.at(-1)).toEqual(listViews("second"));
  });
});
