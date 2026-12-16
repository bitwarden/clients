import { mock, MockProxy } from "jest-mock-extended";
import { EMPTY, of } from "rxjs";

import { AccountServiceImplementation } from "@bitwarden/common/auth/services/account.service";
import { DefaultActiveUserAccessor } from "@bitwarden/common/auth/services/default-active-user.accessor";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  AbstractStorageService,
  ObservableStorageService,
} from "@bitwarden/common/platform/abstractions/storage.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
import { makeSymmetricCryptoKey, mockAccountInfoWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherService } from "@bitwarden/common/vault/services/cipher.service";
import { ENCRYPTED_CIPHERS } from "@bitwarden/common/vault/services/key-state/ciphers.state";
// eslint-disable-next-line no-restricted-imports -- LocalBackedSessionStorageService takes these
import {
  EncryptService,
  EncString,
  KeyGenerationService,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";
import { CipherListView } from "@bitwarden/sdk-internal";
import {
  DefaultActiveUserStateProvider,
  DefaultGlobalStateProvider,
  DefaultSingleUserStateProvider,
  DefaultStateEventRegistrarService,
  DefaultStateProvider,
  InlineDerivedStateProvider,
} from "@bitwarden/state-internal";

import { Channel, Context, FakeExtension } from "../../../spec/fake-extension.spec-util";
import MainBackground from "../../background/main.background";
import RuntimeBackground from "../../background/runtime.background";
// eslint-disable-next-line no-restricted-imports -- the background's sender, as in main.background.ts
import { ChromeMessageSender } from "../../platform/messaging/chrome-message.sender";
import BrowserLocalStorageService from "../../platform/services/browser-local-storage.service";
import BrowserMemoryStorageService from "../../platform/services/browser-memory-storage.service";
import { LocalBackedSessionStorageService } from "../../platform/services/local-backed-session-storage.service";
import { BrowserStorageServiceProvider } from "../../platform/storage/browser-storage-service.provider";
import { ForegroundMemoryStorageService } from "../../platform/storage/foreground-memory-storage.service";
import { fromChromeRuntimeMessaging } from "../../platform/utils/from-chrome-runtime-messaging";
import { ListViewsAnnouncerService } from "../background/list-views-announcer.service";

import { ForegroundCipherService } from "./foreground-cipher.service";

/**
 * Background `CipherService` and popup `ForegroundCipherService` built like the extension builds
 * them, talking through a fake `chrome` (messages, storage ports, storage areas). Only decryption,
 * keys and services unrelated to list views are mocked.
 *
 *   popup                                        background
 *   ForegroundCipherService ── getCipherListViews ──▶ RuntimeBackground ──▶ CipherService
 *          ▲                                                                    │
 *          └──────────── cipherListViewsChanged ◀── ListViewsAnnouncerService ◀─┘
 *   ForegroundMemoryStorageService ── session port ──▶ LocalBackedSessionStorageService
 */
const USER_ID = "8a2c39a4-6f7e-4d4b-9a5b-1c2d3e4f5a6b" as UserId;
const CIPHER_ID = "cipher-id";
const FIRST = "2026-01-01T00:00:00.000Z";
const SECOND = "2026-02-01T00:00:00.000Z";
// Constructor parameter positions of `RuntimeBackground` and `CipherService`.
const RuntimeArg = Object.freeze({
  Main: 0,
  LogService: 6,
  MessageListener: 8,
  Count: 18,
} as const);
const CipherArg = Object.freeze({
  KeyService: 0,
  StateProvider: 9,
  AccountService: 10,
  LogService: 11,
  CipherEncryptionService: 12,
  Count: 14,
} as const);

describe("ForegroundCipherService with the background over chrome messaging", () => {
  let extension: FakeExtension;
  let originalChrome: typeof chrome;
  let background: Awaited<ReturnType<typeof startBackground>>;
  let popup: ForegroundCipherService;
  let emitted: (CipherListView[] | null)[];

  // The list view name carries the cipher's revision date, to tell vault versions apart.
  const names = () => emitted.at(-1)?.map((view) => view.name) ?? null;

  beforeEach(async () => {
    originalChrome = global.chrome;
    extension = new FakeExtension();
    global.chrome = extension.chrome as unknown as typeof chrome;

    background = await extension.run(Context.Background, () => startBackground());
    await extension.run(Context.Background, () => background.saveCipher(FIRST));
    popup = extension.run(Context.Popup, () => startPopup());

    emitted = [];
    extension.run(Context.Popup, () =>
      popup.cipherListViewsIncludingRestricted$(USER_ID).subscribe((views) => emitted.push(views)),
    );
    await extension.settle();
  });

  afterEach(() => {
    global.chrome = originalChrome;
  });

  it("shows the list views the background decrypted", () => {
    expect(names()).toEqual([FIRST]);
  });

  it("fetches again when the background's vault changes", async () => {
    await extension.run(Context.Background, () => background.saveCipher(SECOND));
    await extension.settle();

    expect(names()).toEqual([SECOND]);
  });

  it("drops its list views when the cache is cleared", async () => {
    await extension.run(Context.Popup, () => popup.clearCache(USER_ID));
    await extension.settle();

    expect(emitted.at(-1)).toBeNull();
  });

  it("keeps list views fetched while the cache is being cleared", async () => {
    // Given the popup's clear waits on its session-storage port, e.g. a busy background
    extension.hold(Channel.ToBackground);
    const clearing = extension.run(Context.Popup, () => popup.clearCache(USER_ID));

    // When the background's vault changes and the popup fetches it meanwhile
    await extension.run(Context.Background, () => background.saveCipher(SECOND));
    await extension.settle();
    expect(names()).toEqual([SECOND]);

    extension.release(Channel.ToBackground);
    await clearing;
    await extension.settle();

    // Then the popup keeps the fetched list views
    expect(names()).toEqual([SECOND]);
  });

  // Accepted: on lock, `reloadProcess` wipes the popup's memory.
  it("keeps a list views reply that arrives after the cache was cleared", async () => {
    extension.hold(Channel.Response);
    await extension.run(Context.Background, () => background.saveCipher(SECOND));
    await extension.settle();

    await extension.run(Context.Popup, () => popup.clearCache(USER_ID));
    await extension.settle();
    expect(emitted.at(-1)).toBeNull();

    extension.release(Channel.Response);
    await extension.settle();

    expect(names()).toEqual([SECOND]);
  });
});

/** The background's storage, state and cipher services, announcer and message handler. */
async function startBackground() {
  const logService = logs();
  const disk = new BrowserLocalStorageService(logService);
  const largeObjects = new LocalBackedSessionStorageService(
    new BrowserMemoryStorageService(),
    disk,
    sessionKeys(),
    fakeEncryptService(),
    mock(),
    logService,
  );
  const state = stateStack(disk, largeObjects, logService);
  const cipherService = cipherServiceWith(CipherService, state, logService);

  await state.accountService.addAccount(USER_ID, mockAccountInfoWith());
  await state.accountService.switchAccount(USER_ID);

  new ListViewsAnnouncerService(
    state.accountService,
    cipherService,
    new ChromeMessageSender(logService),
  ).init();

  const runtimeArgs = Array.from({ length: RuntimeArg.Count }, () => mock<any>());
  // A plain object: `mock()` walks its defaults deeply, and the service graph is cyclic.
  runtimeArgs[RuntimeArg.Main] = { cipherService } as unknown as MainBackground;
  runtimeArgs[RuntimeArg.LogService] = logService;
  runtimeArgs[RuntimeArg.MessageListener] = new MessageListener(EMPTY);
  await new (RuntimeBackground as any)(...runtimeArgs).init();

  return {
    saveCipher: async (revisionDate: string) => {
      const cipher = Object.assign(new CipherData(), {
        id: CIPHER_ID,
        type: CipherType.SecureNote,
        revisionDate,
        secureNote: { type: 0 },
      });
      await state.stateProvider.setUserState(ENCRYPTED_CIPHERS, { [CIPHER_ID]: cipher }, USER_ID);
    },
  };
}

/** The popup's storage, state and cipher services. */
function startPopup() {
  const logService = logs();
  const state = stateStack(
    new BrowserLocalStorageService(logService),
    new ForegroundMemoryStorageService(),
    logService,
  );
  return cipherServiceWith(
    ForegroundCipherService.bind(null, new MessageListener(fromChromeRuntimeMessaging())),
    state,
    logService,
  );
}

/** The state providers both contexts build in `main.background.ts` and `services.module.ts`. */
function stateStack(
  disk: AbstractStorageService & ObservableStorageService,
  largeObjects: AbstractStorageService & ObservableStorageService,
  logService: LogService,
) {
  const storage = new BrowserStorageServiceProvider(
    disk,
    new BrowserMemoryStorageService(),
    largeObjects,
    disk,
  );
  const globalState = new DefaultGlobalStateProvider(storage, logService);
  const singleUserState = new DefaultSingleUserStateProvider(
    storage,
    new DefaultStateEventRegistrarService(globalState, storage),
    logService,
  );
  const accountService = new AccountServiceImplementation(globalState, singleUserState);
  const stateProvider = new DefaultStateProvider(
    new DefaultActiveUserStateProvider(
      new DefaultActiveUserAccessor(accountService),
      singleUserState,
    ),
    singleUserState,
    globalState,
    new InlineDerivedStateProvider(),
  );
  return { accountService, stateProvider };
}

/** A cipher service on real state; the SDK "decrypts" a cipher to its revision date. */
function cipherServiceWith<T extends CipherService>(
  type: new (...args: ConstructorParameters<typeof CipherService>) => T,
  state: ReturnType<typeof stateStack>,
  logService: LogService,
): T {
  const args = Array.from({ length: CipherArg.Count }, () => mock<any>());
  args[CipherArg.KeyService].cipherDecryptionKeys$.mockReturnValue(of({ orgKeys: {} }));
  args[CipherArg.StateProvider] = state.stateProvider;
  args[CipherArg.AccountService] = state.accountService;
  args[CipherArg.LogService] = logService;
  args[CipherArg.CipherEncryptionService].decryptManyWithFailures.mockImplementation(
    async (ciphers: Cipher[]) => [
      ciphers.map((cipher) => ({ id: cipher.id, name: cipher.revisionDate.toISOString() })),
      [],
    ],
  );
  return new type(...(args as ConstructorParameters<typeof CipherService>));
}

function logs(): MockProxy<LogService> {
  const logService = mock<LogService>();
  logService.startMeasurement.mockReturnValue(mock());
  return logService;
}

function sessionKeys(): MockProxy<KeyGenerationService> {
  const keyGenerationService = mock<KeyGenerationService>();
  keyGenerationService.createKeyWithPurpose.mockResolvedValue({
    derivedKey: makeSymmetricCryptoKey(64),
  } as any);
  return keyGenerationService;
}

/** Encrypts to an opaque token; decrypting with any other key throws, like AES-CBC-HMAC. */
function fakeEncryptService(): MockProxy<EncryptService> {
  const service = mock<EncryptService>();
  const sealed = new Map<string, { key: string; value: string }>();
  const keyId = (key: SymmetricCryptoKey) => JSON.stringify(key.toJSON());

  service.encryptString.mockImplementation(async (value, key) => {
    const token = `2.${sealed.size}|${sealed.size}|${sealed.size}`;
    sealed.set(token, { key: keyId(key), value });
    return new EncString(token);
  });
  service.decryptString.mockImplementation(async (encString, key) => {
    const entry = sealed.get(encString.encryptedString);
    if (entry == null || entry.key !== keyId(key)) {
      throw new Error("MAC comparison failed");
    }
    return entry.value;
  });
  return service;
}
