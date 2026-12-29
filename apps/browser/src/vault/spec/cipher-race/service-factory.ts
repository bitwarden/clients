import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AccountServiceImplementation } from "@bitwarden/common/auth/services/account.service";
import { DefaultActiveUserAccessor } from "@bitwarden/common/auth/services/default-active-user.accessor";
import { KeyConnectorService } from "@bitwarden/common/key-management/key-connector/abstractions/key-connector.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import {
  AbstractStorageService,
  ObservableStorageService,
} from "@bitwarden/common/platform/abstractions/storage.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
// eslint-disable-next-line no-restricted-imports -- the background's sync service, as in main.background.ts
import { DefaultSyncService } from "@bitwarden/common/platform/sync/internal";
import { CipherService as CipherServiceAbstraction } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherService } from "@bitwarden/common/vault/services/cipher.service";
import { KeyService } from "@bitwarden/key-management";
import { StateProvider } from "@bitwarden/state";
import {
  DefaultActiveUserStateProvider,
  DefaultGlobalStateProvider,
  DefaultSingleUserStateProvider,
  DefaultStateEventRegistrarService,
  DefaultStateProvider,
  InlineDerivedStateProvider,
} from "@bitwarden/state-internal";

import { Backend } from "../../../../spec/fake-extension/fake-extension";
import RuntimeBackground from "../../../background/runtime.background";
// eslint-disable-next-line no-restricted-imports -- the sender both contexts use
import { ChromeMessageSender } from "../../../platform/messaging/chrome-message.sender";
import BrowserLocalStorageService from "../../../platform/services/browser-local-storage.service";
import BrowserMemoryStorageService from "../../../platform/services/browser-memory-storage.service";
import { LocalBackedSessionStorageService } from "../../../platform/services/local-backed-session-storage.service";
import { BackgroundMemoryStorageService } from "../../../platform/storage/background-memory-storage.service";
import { BrowserStorageServiceProvider } from "../../../platform/storage/browser-storage-service.provider";
import { ForegroundMemoryStorageService } from "../../../platform/storage/foreground-memory-storage.service";
import { ForegroundSyncService } from "../../../platform/sync/foreground-sync.service";
import { SyncServiceListener } from "../../../platform/sync/sync-service.listener";
import { fromChromeRuntimeMessaging } from "../../../platform/utils/from-chrome-runtime-messaging";
import { ListViewsAnnouncerService } from "../../background/list-views-announcer.service";
import { ForegroundCipherService } from "../../services/foreground-cipher.service";

import { ContextKeys, FakeCrypto } from "./fake-crypto";
import { FakeSdk } from "./fake-sdk";
import { FakeServer } from "./fake-server";
import { PausableStep } from "./pause";

type Storage = AbstractStorageService & ObservableStorageService;
type MemoryStorage = { memory: Storage; largeObjects: Storage };
type CipherServiceArguments = ConstructorParameters<typeof CipherService>;

/** What the popup and the background both have. */
type SharedServices = {
  accountService: AccountServiceImplementation;
  apiService: ApiService;
  authService: AuthService;
  keyService: KeyService;
  keys: ContextKeys;
  logService: LogService;
  messageListener: MessageListener;
  messageSender: ChromeMessageSender;
  stateProvider: StateProvider;
};

/** The services a test uses. */
export type ContextServices = {
  accountService: AccountServiceImplementation;
  cipherService: CipherService;
  keys: ContextKeys;
  syncService: DefaultSyncService | ForegroundSyncService;
};

/**
 * Builds the services of a context like `main.background.ts` and the popup's `services.module.ts`
 * do for the backend's manifest version. Call it inside the context.
 */
export class ServiceFactory {
  constructor(
    private readonly backend: Backend,
    private readonly server: FakeServer,
    private readonly crypto: FakeCrypto,
    private readonly writeStep: PausableStep,
  ) {}

  /**
   * `handlersAfterMs` delays the list view handler and announcer, which `MainBackground.bootstrap`
   * starts last.
   */
  createBackground(handlersAfterMs: number): ContextServices {
    const shared = this.createShared(this.createBackgroundMemory());
    const cipherService = new CipherService(...this.cipherServiceArguments(shared));
    const syncService = this.createBackgroundSync(shared, cipherService);

    new SyncServiceListener(
      syncService,
      shared.messageListener,
      shared.messageSender,
      shared.logService,
    )
      .listener$()
      .subscribe();
    if (handlersAfterMs > 0) {
      setTimeout(() => startListViewHandlers(shared, cipherService), handlersAfterMs);
    } else {
      startListViewHandlers(shared, cipherService);
    }

    const { accountService, keys } = shared;
    return { accountService, cipherService, keys, syncService };
  }

  createPopup(): ContextServices {
    const shared = this.createShared(this.createPopupMemory());
    const cipherService = new ForegroundCipherService(
      shared.messageListener,
      ...this.cipherServiceArguments(shared),
    );
    const syncService = new ForegroundSyncService(
      mock(),
      mock(),
      mock(),
      shared.messageSender,
      shared.logService,
      asAbstraction(cipherService),
      mock(),
      shared.apiService,
      shared.accountService,
      shared.authService,
      mock(),
      mock(),
      shared.messageListener,
      shared.stateProvider,
      mock(),
      mock(),
    );

    const { accountService, keys } = shared;
    return { accountService, cipherService, keys, syncService };
  }

  private createBackgroundMemory(): MemoryStorage {
    const logService = createLogs();
    if (this.backend === Backend.Firefox) {
      const memory = new BackgroundMemoryStorageService(logService);
      return { memory, largeObjects: memory };
    }

    const largeObjects = new LocalBackedSessionStorageService(
      new BrowserMemoryStorageService(),
      new BrowserLocalStorageService(logService),
      this.crypto.createSessionKeys(),
      this.crypto.createSessionEncryption(),
      mock(),
      logService,
    );
    return { memory: new BrowserMemoryStorageService(), largeObjects };
  }

  private createPopupMemory(): MemoryStorage {
    const largeObjects = new ForegroundMemoryStorageService();
    if (this.backend === Backend.Firefox) {
      return { memory: largeObjects, largeObjects };
    }

    return { memory: new BrowserMemoryStorageService(), largeObjects };
  }

  private createShared({ memory, largeObjects }: MemoryStorage): SharedServices {
    const logService = createLogs();
    const disk = new BrowserLocalStorageService(logService);
    const storage = new BrowserStorageServiceProvider(disk, memory, largeObjects, disk);
    const globalState = new DefaultGlobalStateProvider(storage, logService);
    const userState = new DefaultSingleUserStateProvider(
      storage,
      new DefaultStateEventRegistrarService(globalState, storage),
      logService,
    );
    const accountService = new AccountServiceImplementation(globalState, userState);
    const stateProvider = new DefaultStateProvider(
      new DefaultActiveUserStateProvider(new DefaultActiveUserAccessor(accountService), userState),
      userState,
      globalState,
      new InlineDerivedStateProvider(),
    );
    const keys = this.crypto.createKeys();

    return {
      accountService,
      apiService: this.server.createApi(accountService),
      authService: this.crypto.createAuthService(keys),
      keyService: this.crypto.createKeyService(keys),
      keys,
      logService,
      messageListener: new MessageListener(fromChromeRuntimeMessaging()),
      messageSender: new ChromeMessageSender(logService),
      stateProvider,
    };
  }

  private cipherServiceArguments(shared: SharedServices): CipherServiceArguments {
    const sdk = new FakeSdk(this.server, this.writeStep, shared.stateProvider);

    return [
      shared.keyService,
      mock(),
      mock(),
      shared.apiService,
      // Without a collator the service leaves the order alone.
      { collator: null } as unknown as CipherServiceArguments[4],
      mock(),
      mock(),
      mock(),
      mock(),
      shared.stateProvider,
      shared.accountService,
      shared.logService,
      this.crypto.createCipherEncryption(),
      sdk.createService(),
    ];
  }

  private createBackgroundSync(
    shared: SharedServices,
    cipherService: CipherService,
  ): DefaultSyncService {
    const keyConnectorService = mock<KeyConnectorService>();
    keyConnectorService.convertAccountRequired$ = of(false);
    const userDecryptionOptionsService = {
      userDecryptionOptionsById$: () => of({ hasMasterPassword: true }),
    } as unknown as ConstructorParameters<typeof DefaultSyncService>[17];

    return new DefaultSyncService(
      mock(),
      shared.accountService,
      shared.apiService,
      mock(),
      mock(),
      asAbstraction(cipherService),
      shared.keyService,
      mock(),
      shared.messageSender,
      mock(),
      mock(),
      shared.logService,
      keyConnectorService,
      mock(),
      mock(),
      mock(),
      mock(),
      userDecryptionOptionsService,
      mock(),
      async () => {},
      mock(),
      mock(),
      shared.authService,
      shared.stateProvider,
      mock(),
      createSdkForSync(),
    );
  }
}

/** Starts what answers the popup's requests for list views and announces new ones. */
function startListViewHandlers(shared: SharedServices, cipherService: CipherService): void {
  const runtimeBackground = new RuntimeBackground(
    // A plain object: `mock()` walks its defaults deeply, and the service graph is cyclic.
    { cipherService } as unknown as ConstructorParameters<typeof RuntimeBackground>[0],
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
    shared.logService,
    mock(),
    new MessageListener(of()),
    shared.accountService,
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
  );
  void runtimeBackground.init();

  new ListViewsAnnouncerService(
    shared.accountService,
    asAbstraction(cipherService),
    shared.messageSender,
  ).init();
}

/** `CipherService` does not match its abstraction under strict type checks. */
function asAbstraction(service: CipherService): CipherServiceAbstraction {
  return service as unknown as CipherServiceAbstraction;
}

function createLogs(): LogService {
  const logService = mock<LogService>();
  logService.startMeasurement.mockReturnValue(mock());
  return logService;
}

/** The SDK calls a full sync makes besides storing ciphers. */
function createSdkForSync(): SdkService {
  const client = {
    crypto_sync_handler: () => ({ on_sync: async () => {} }),
    sends: () => ({ retry_pending_deletions: async () => {} }),
  };
  const reference = {
    take: () => ({ value: client, [Symbol.dispose]: () => {} }),
  };

  return { userClient$: () => of(reference) } as unknown as SdkService;
}
