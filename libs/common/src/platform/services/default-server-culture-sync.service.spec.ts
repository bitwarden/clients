import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Subscription } from "rxjs";

import { FakeAccountService, FakeStateProvider, mockAccountServiceWith } from "../../../spec";
import { ApiService } from "../../abstractions/api.service";
import { AuthService } from "../../auth/abstractions/auth.service";
import { AuthenticationStatus } from "../../auth/enums/authentication-status";
import { FeatureFlag } from "../../enums/feature-flag.enum";
import { UserId } from "../../types/guid";
import { ConfigService } from "../abstractions/config/config.service";
import { I18nService } from "../abstractions/i18n.service";
import { LogService } from "../abstractions/log.service";

import {
  DefaultServerCultureSyncService,
  SERVER_CULTURE,
} from "./default-server-culture-sync.service";

describe("DefaultServerCultureSyncService", () => {
  const userId = "user-id" as UserId;

  let accountService: FakeAccountService;
  let stateProvider: FakeStateProvider;
  let authService: MockProxy<AuthService>;
  let i18nService: MockProxy<I18nService>;
  let configService: MockProxy<ConfigService>;
  let apiService: MockProxy<ApiService>;
  let logService: MockProxy<LogService>;

  let authStatus$: BehaviorSubject<AuthenticationStatus>;
  let locale$: BehaviorSubject<string>;
  let flag$: BehaviorSubject<boolean>;
  let subscription: Subscription;

  beforeEach(() => {
    accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);
    authService = mock<AuthService>();
    i18nService = mock<I18nService>();
    configService = mock<ConfigService>();
    apiService = mock<ApiService>();
    logService = mock<LogService>();

    authStatus$ = new BehaviorSubject<AuthenticationStatus>(AuthenticationStatus.Unlocked);
    locale$ = new BehaviorSubject("es");
    flag$ = new BehaviorSubject(true);

    authService.authStatusFor$.mockReturnValue(authStatus$);
    i18nService.locale$ = locale$;
    configService.getFeatureFlag$.mockImplementation((key: FeatureFlag) =>
      key === FeatureFlag.LocalizedMailerEmails
        ? (flag$ as any)
        : (new BehaviorSubject(false) as any),
    );
    apiService.send.mockResolvedValue(undefined);
  });

  afterEach(() => {
    subscription?.unsubscribe();
  });

  function startSync() {
    const service = new DefaultServerCultureSyncService(
      accountService,
      authService,
      i18nService,
      configService,
      apiService,
      stateProvider,
      logService,
    );
    subscription = service.startSync();
  }

  async function flush() {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it("sends the locale to the server when unlocked and stores it", async () => {
    startSync();
    await flush();

    expect(apiService.send).toHaveBeenCalledWith(
      "PUT",
      "/accounts/culture",
      { culture: "es" },
      userId,
      false,
    );
    expect(await firstValueFrom(stateProvider.getUser(userId, SERVER_CULTURE).state$)).toBe("es");
  });

  it("does not send when the server already has the locale", async () => {
    await stateProvider.setUserState(SERVER_CULTURE, "es", userId);

    startSync();
    await flush();

    expect(apiService.send).not.toHaveBeenCalled();
  });

  it("sends again when the locale changes", async () => {
    startSync();
    await flush();

    locale$.next("pt-BR");
    await flush();

    expect(apiService.send).toHaveBeenCalledTimes(2);
    expect(apiService.send).toHaveBeenLastCalledWith(
      "PUT",
      "/accounts/culture",
      { culture: "pt-BR" },
      userId,
      false,
    );
  });

  it("does nothing while the feature flag is off", async () => {
    flag$.next(false);

    startSync();
    await flush();

    expect(apiService.send).not.toHaveBeenCalled();
  });

  it("waits until the account is unlocked", async () => {
    authStatus$.next(AuthenticationStatus.Locked);

    startSync();
    await flush();
    expect(apiService.send).not.toHaveBeenCalled();

    authStatus$.next(AuthenticationStatus.Unlocked);
    await flush();
    expect(apiService.send).toHaveBeenCalledTimes(1);
  });

  it("logs and does not store the locale when the request fails", async () => {
    apiService.send.mockRejectedValue(new Error("network"));

    startSync();
    await flush();

    expect(logService.warning).toHaveBeenCalled();
    expect(await firstValueFrom(stateProvider.getUser(userId, SERVER_CULTURE).state$)).toBeFalsy();
  });
});
