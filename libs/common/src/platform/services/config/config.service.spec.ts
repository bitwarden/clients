/**
 * need to update test environment so structuredClone works appropriately
 * @jest-environment ../../libs/shared/test.environment.ts
 */

import { matches, mock } from "jest-mock-extended";
import { BehaviorSubject, Subject, bufferCount, firstValueFrom, of } from "rxjs";
import { SemVer } from "semver";

import {
  FakeGlobalState,
  FakeSingleUserState,
  FakeStateProvider,
  mockAccountServiceWith,
} from "../../../../spec";
import { Matrix } from "../../../../spec/matrix";
import { subscribeTo } from "../../../../spec/observable-tracker";
import { AuthService } from "../../../auth/abstractions/auth.service";
import { AuthenticationStatus } from "../../../auth/enums/authentication-status";
import { AllowedFeatureFlagTypes, FeatureFlag } from "../../../enums/feature-flag.enum";
import { UserId } from "../../../types/guid";
import { ConfigApiServiceAbstraction } from "../../abstractions/config/config-api.service.abstraction";
import { ServerConfig } from "../../abstractions/config/server-config";
import { Environment, EnvironmentService } from "../../abstractions/environment.service";
import { LogService } from "../../abstractions/log.service";
import { SdkClientUnavailableError, SdkService } from "../../abstractions/sdk/sdk.service";
import { Utils } from "../../misc/utils";
import { ServerConfigData } from "../../models/data/server-config.data";
import {
  EnvironmentServerConfigResponse,
  ServerConfigResponse,
  ThirdPartyServerConfigResponse,
} from "../../models/response/server-config.response";

import {
  ApiUrl,
  DefaultConfigService,
  RETRIEVAL_INTERVAL,
  GLOBAL_FEATURE_FLAG_OVERRIDES,
  GLOBAL_SERVER_CONFIGURATIONS,
  USER_SERVER_CONFIG,
  SLOW_EMISSION_GUARD,
  toSdkFeatureFlags,
} from "./default-config.service";

describe("ConfigService", () => {
  const configApiService = mock<ConfigApiServiceAbstraction>();
  const environmentService = mock<EnvironmentService>();
  const logService = mock<LogService>();
  const authService = mock<AuthService>({
    authStatusFor$: (userId) => of(AuthenticationStatus.Unlocked),
  });
  const sdkService = mock<SdkService>();
  let stateProvider: FakeStateProvider;
  let globalState: FakeGlobalState<Record<ApiUrl, ServerConfig>>;
  let userState: FakeSingleUserState<ServerConfig>;
  const activeApiUrl = apiUrl(0);
  const userId = "userId" as UserId;
  const accountService = mockAccountServiceWith(userId);
  const tooOld = new Date(Date.now() - 1.1 * RETRIEVAL_INTERVAL);

  beforeEach(() => {
    stateProvider = new FakeStateProvider(accountService);
    globalState = stateProvider.global.getFake(GLOBAL_SERVER_CONFIGURATIONS);
    userState = stateProvider.singleUser.getFake(userId, USER_SERVER_CONFIG);
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  describe.each([null, userId])("active user: %s", (activeUserId) => {
    let sut: DefaultConfigService;

    const environmentSubject = new BehaviorSubject(environmentFactory(activeApiUrl));

    beforeAll(async () => {
      await accountService.switchAccount(activeUserId);
    });

    beforeEach(() => {
      Matrix.autoMockMethod(environmentService.getEnvironment$, () => environmentSubject);
      environmentService.globalEnvironment$ = environmentSubject;
      sut = new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );
    });

    describe("serverConfig$", () => {
      it.each([{}, null])("handles null stored state", async (globalTestState) => {
        globalState.stateSubject.next(globalTestState);
        userState.nextState(null);
        await expect(firstValueFrom(sut.serverConfig$)).resolves.not.toThrow();
      });

      describe.each(["stale", "missing"])("%s config", (configStateDescription) => {
        const userStored =
          configStateDescription === "missing"
            ? null
            : serverConfigFactory(activeApiUrl + userId, tooOld);
        const globalStored =
          configStateDescription === "missing"
            ? {
                [activeApiUrl]: null,
              }
            : {
                [activeApiUrl]: serverConfigFactory(activeApiUrl, tooOld),
                [activeApiUrl + "0"]: serverConfigFactory(activeApiUrl + userId, tooOld),
              };

        beforeEach(() => {
          globalState.stateSubject.next(globalStored);
          userState.nextState(userStored);
        });

        describe("fail to fetch", () => {
          beforeEach(() => {
            configApiService.get.mockRejectedValue(new Error("Unable to fetch"));
          });

          it("uses storage as fallback", async () => {
            const actual = await firstValueFrom(sut.serverConfig$);
            expect(actual).toEqual(activeUserId ? userStored : globalStored[activeApiUrl]);
            expect(configApiService.get).toHaveBeenCalledTimes(1);
          });

          it("does not error out when fetch fails", async () => {
            await expect(firstValueFrom(sut.serverConfig$)).resolves.not.toThrow();
            expect(configApiService.get).toHaveBeenCalledTimes(1);
          });

          it("logs an error when unable to fetch", async () => {
            await firstValueFrom(sut.serverConfig$);

            expect(logService.error).toHaveBeenCalledWith(
              `Unable to fetch ServerConfig from ${activeApiUrl}`,
              matches<Error>((e) => e.message === "Unable to fetch"),
            );
          });
        });

        describe("fetch success", () => {
          const response = serverConfigResponseFactory();
          const newConfig = new ServerConfig(new ServerConfigData(response));

          beforeEach(() => {
            configApiService.get.mockResolvedValue(response);
          });

          it("should be a new config", async () => {
            expect(newConfig).not.toEqual(activeUserId ? userStored : globalStored[activeApiUrl]);
          });

          it("fetches config from server when it's older than an hour", async () => {
            await firstValueFrom(sut.serverConfig$);

            expect(configApiService.get).toHaveBeenCalledTimes(1);
          });

          it("returns the updated config", async () => {
            const actual = await firstValueFrom(sut.serverConfig$);

            // This is the time the response is converted to a config
            expect(actual.utcDate).toAlmostEqual(newConfig.utcDate, 1000);
            delete actual.utcDate;
            delete newConfig.utcDate;

            expect(actual).toEqual(newConfig);
          });

          describe("feature flag push", () => {
            beforeEach(() => {
              configApiService.get.mockResolvedValue(
                serverConfigResponseFactory(undefined, undefined, {
                  boolFlag: true,
                  otherBoolFlag: false,
                  stringFlag: "on",
                }),
              );
            });

            if (activeUserId == null) {
              it("does not push flags for a global renewal", async () => {
                await firstValueFrom(sut.serverConfig$);

                expect(sdkService.setFlags).not.toHaveBeenCalled();
              });
            } else {
              it("pushes the fetched boolean flags to the SDK", async () => {
                await firstValueFrom(sut.serverConfig$);

                expect(sdkService.setFlags).toHaveBeenCalledTimes(1);
                expect(sdkService.setFlags).toHaveBeenCalledWith(
                  activeUserId,
                  new Map([
                    ["boolFlag", true],
                    ["otherBoolFlag", false],
                  ]),
                );
              });

              it("pushes the local overrides with the fetched flags", async () => {
                stateProvider.global
                  .getFake(GLOBAL_FEATURE_FLAG_OVERRIDES)
                  .stateSubject.next({ boolFlag: false, overriddenFlag: true } as unknown as Record<
                    FeatureFlag,
                    AllowedFeatureFlagTypes
                  >);

                await firstValueFrom(sut.serverConfig$);

                expect(sdkService.setFlags).toHaveBeenCalledWith(
                  activeUserId,
                  new Map([
                    ["boolFlag", false],
                    ["otherBoolFlag", false],
                    ["overriddenFlag", true],
                  ]),
                );
              });

              it("awaits the push before writing the user config", async () => {
                const events: string[] = [];
                sdkService.setFlags.mockImplementation(async () => {
                  await Promise.resolve();
                  events.push("setFlags resolved");
                });
                stateProvider.mock.setUserState.mockImplementation(async () => {
                  events.push("setUserState");
                  return [activeUserId, null];
                });

                await firstValueFrom(sut.serverConfig$);

                expect(stateProvider.mock.setUserState).toHaveBeenCalledWith(
                  USER_SERVER_CONFIG,
                  expect.anything(),
                  activeUserId,
                );
                expect(events).toEqual(["setFlags resolved", "setUserState"]);
              });

              it.each(["locked", "missing"] as const)(
                "logs and still saves the config when the SDK client is %s",
                async (reason) => {
                  sdkService.setFlags.mockRejectedValue(
                    new SdkClientUnavailableError(activeUserId, reason),
                  );

                  await firstValueFrom(sut.serverConfig$);

                  expect(logService.info).toHaveBeenCalledWith(
                    `Feature flags were not applied to the SDK client of user ${activeUserId}: ${reason}`,
                  );
                  expect(logService.error).not.toHaveBeenCalled();
                  expect(stateProvider.mock.setUserState).toHaveBeenCalledWith(
                    USER_SERVER_CONFIG,
                    expect.anything(),
                    activeUserId,
                  );
                },
              );

              it("logs an error and does not save the config when the push fails for another reason", async () => {
                const error = new Error("load flags failed");
                sdkService.setFlags.mockRejectedValue(error);

                await firstValueFrom(sut.serverConfig$);

                expect(logService.error).toHaveBeenCalledWith(
                  expect.stringContaining("Unable to fetch ServerConfig"),
                  error,
                );
                expect(stateProvider.mock.setUserState).not.toHaveBeenCalledWith(
                  USER_SERVER_CONFIG,
                  expect.anything(),
                  activeUserId,
                );
              });

              it("completes the push before the renewed config is observable", async () => {
                const emissions: ServerConfig[] = [];
                const subscription = sut.serverConfig$.subscribe((config) =>
                  emissions.push(config),
                );
                let emissionsDuringPush: number | undefined;
                sdkService.setFlags.mockImplementation(async () => {
                  emissionsDuringPush = emissions.length;
                });

                await firstValueFrom(sut.serverConfig$);
                subscription.unsubscribe();

                // Any config read on the push path would wait for an emission that only
                // happens after the push resolves.
                expect(emissionsDuringPush).toBe(0);
                expect(emissions.length).toBeGreaterThan(0);
              });
            }
          });

          describe("serverCommunicationConfig$", () => {
            it("emits direct bootstrap config when response has no communication config", async () => {
              await firstValueFrom(sut.serverConfig$);

              const result = await firstValueFrom(sut.serverCommunicationConfig$);

              expect(result).toEqual({ bootstrap: { type: "direct" } });
            });

            it("emits ssoCookieVendor config when response includes ssoCookieVendor bootstrap", async () => {
              const ssoResponse = serverConfigResponseFactory("hash", {
                type: "ssoCookieVendor",
                idpLoginUrl: "https://idp.example.com",
                cookieName: "auth_token",
                cookieDomain: ".example.com",
              });
              configApiService.get.mockResolvedValue(ssoResponse);

              await firstValueFrom(sut.serverConfig$);

              const result = await firstValueFrom(sut.serverCommunicationConfig$);

              expect(result).toEqual({
                bootstrap: {
                  type: "ssoCookieVendor",
                  idpLoginUrl: "https://idp.example.com",
                  cookieName: "auth_token",
                  cookieDomain: ".example.com",
                  vaultUrl: "vault.example.com",
                  cookieValue: undefined,
                },
              });
            });

            it("emits direct bootstrap config when ssoCookieVendor bootstrap has no vault URL", async () => {
              const ssoResponse = serverConfigResponseFactory("hash", {
                type: "ssoCookieVendor",
                idpLoginUrl: "https://idp.example.com",
                cookieName: "auth_token",
                cookieDomain: ".example.com",
              });
              // Remove the environment field so vaultUrl will be undefined
              ssoResponse.environment = undefined as any;
              configApiService.get.mockResolvedValue(ssoResponse);

              await firstValueFrom(sut.serverConfig$);

              const result = await firstValueFrom(sut.serverCommunicationConfig$);

              expect(result).toEqual({ bootstrap: { type: "direct" } });
            });

            it.each([
              ["cookieName", { cookieDomain: ".example.com" }],
              ["cookieDomain", { cookieName: "auth_token" }],
            ])(
              "emits direct bootstrap config when ssoCookieVendor bootstrap is missing %s",
              async (_missingField, presentFields) => {
                const ssoResponse = serverConfigResponseFactory("hash", {
                  type: "ssoCookieVendor",
                  idpLoginUrl: "https://idp.example.com",
                  ...presentFields,
                });
                configApiService.get.mockResolvedValue(ssoResponse);

                await firstValueFrom(sut.serverConfig$);

                const result = await firstValueFrom(sut.serverCommunicationConfig$);

                expect(result).toEqual({ bootstrap: { type: "direct" } });
                expect(logService.warning).toHaveBeenCalledWith(
                  "ssoCookieVendor bootstrap is missing required fields; falling back to direct",
                );
              },
            );

            it("emits ssoCookieVendor config when ssoCookieVendor bootstrap has no idpLoginUrl", async () => {
              const ssoResponse = serverConfigResponseFactory("hash", {
                type: "ssoCookieVendor",
                cookieName: "auth_token",
                cookieDomain: ".example.com",
              });
              configApiService.get.mockResolvedValue(ssoResponse);

              await firstValueFrom(sut.serverConfig$);

              const result = await firstValueFrom(sut.serverCommunicationConfig$);

              expect(result).toEqual({
                bootstrap: {
                  type: "ssoCookieVendor",
                  idpLoginUrl: undefined,
                  cookieName: "auth_token",
                  cookieDomain: ".example.com",
                  vaultUrl: "vault.example.com",
                  cookieValue: undefined,
                },
              });
              expect(logService.warning).not.toHaveBeenCalled();
            });
          });

          describe("checkServerMeetsVersionRequirement$", () => {
            it("returns true when the server version meets the requirement", async () => {
              const response = serverConfigResponseFactory("hash");
              response.version = "2024.2.0";
              configApiService.get.mockResolvedValue(response);

              await firstValueFrom(sut.serverConfig$);

              const result = await firstValueFrom(
                sut.checkServerMeetsVersionRequirement$(new SemVer("2024.1.0")),
              );

              expect(result).toBe(true);
            });

            it("returns false when the server config has no version", async () => {
              const response = serverConfigResponseFactory("hash");
              response.version = undefined;
              configApiService.get.mockResolvedValue(response);

              await firstValueFrom(sut.serverConfig$);

              const result = await firstValueFrom(
                sut.checkServerMeetsVersionRequirement$(new SemVer("2024.1.0")),
              );

              expect(result).toBe(false);
            });
          });
        });
      });

      describe("fresh configuration", () => {
        const userStored = serverConfigFactory(activeApiUrl + userId);
        const globalStored = {
          [activeApiUrl]: serverConfigFactory(activeApiUrl),
        };
        beforeEach(() => {
          globalState.stateSubject.next(globalStored);
          userState.nextState(userStored);
          Matrix.autoMockMethod(environmentService.getEnvironment$, () => environmentSubject);
        });
        it("does not fetch from server", async () => {
          await firstValueFrom(sut.serverConfig$);

          expect(configApiService.get).not.toHaveBeenCalled();
        });

        it("uses stored value", async () => {
          const actual = await firstValueFrom(sut.serverConfig$);
          expect(actual).toEqual(activeUserId ? userStored : globalStored[activeApiUrl]);
        });
      });
    });
  });

  it("gets global config when there is an locked active user", async () => {
    await accountService.switchAccount(userId);
    environmentService.globalEnvironment$ = of(environmentFactory(activeApiUrl));

    globalState.stateSubject.next({
      [activeApiUrl]: serverConfigFactory(activeApiUrl + "global"),
    });
    userState.nextState(serverConfigFactory(userId));

    const sut = new DefaultConfigService(
      configApiService,
      environmentService,
      logService,
      stateProvider,
      mock<AuthService>({
        authStatusFor$: () => of(AuthenticationStatus.Locked),
      }),
      sdkService,
    );

    const config = await firstValueFrom(sut.serverConfig$);

    expect(config.gitHash).toEqual(activeApiUrl + "global");
  });

  describe("environment change", () => {
    let sut: DefaultConfigService;
    let environmentSubject: Subject<Environment>;

    beforeAll(async () => {
      // updating environment with an active account is undefined behavior
      await accountService.switchAccount(null);
    });

    beforeEach(() => {
      environmentSubject = new Subject<Environment>();
      environmentService.globalEnvironment$ = environmentSubject;
      Matrix.autoMockMethod(environmentService.getEnvironment$, () => environmentSubject);
      sut = new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );
    });

    describe("serverConfig$", () => {
      it("emits a new config when the environment changes", async () => {
        const globalStored = {
          [apiUrl(0)]: serverConfigFactory(apiUrl(0)),
          [apiUrl(1)]: serverConfigFactory(apiUrl(1)),
        };
        globalState.stateSubject.next(globalStored);

        const spy = subscribeTo(sut.serverConfig$);

        environmentSubject.next(environmentFactory(apiUrl(0)));
        environmentSubject.next(environmentFactory(apiUrl(1)));

        const expected = [globalStored[apiUrl(0)], globalStored[apiUrl(1)]];

        const actual = await spy.pauseUntilReceived(2);
        expect(actual.length).toBe(2);

        // validate dates this is done separately because the dates are created when ServerConfig is initialized
        expect(actual[0].utcDate).toAlmostEqual(expected[0].utcDate, 1000);
        expect(actual[1].utcDate).toAlmostEqual(expected[1].utcDate, 1000);
        delete actual[0].utcDate;
        delete actual[1].utcDate;
        delete expected[0].utcDate;
        delete expected[1].utcDate;

        expect(actual).toEqual(expected);
        spy.unsubscribe();
      });
    });
  });

  describe("userCachedSdkFeatureFlags$", () => {
    const otherUserId = "otherUserId" as UserId;
    let sut: DefaultConfigService;
    let overrideState: FakeGlobalState<Record<string, AllowedFeatureFlagTypes>>;

    const configWithFlags = (featureStates: Record<string, AllowedFeatureFlagTypes>) =>
      new ServerConfig(new ServerConfigData({ featureStates }));

    beforeEach(() => {
      overrideState = stateProvider.global.getFake(GLOBAL_FEATURE_FLAG_OVERRIDES);
      overrideState.stateSubject.next(null);
      sut = new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );
    });

    it("emits the boolean flags of the config stored for each user", async () => {
      userState.nextState(configWithFlags({ "user-flag": true, "string-flag": "value" }));
      stateProvider.singleUser
        .getFake(otherUserId, USER_SERVER_CONFIG)
        .nextState(configWithFlags({ "other-user-flag": false }));

      await expect(firstValueFrom(sut.userCachedSdkFeatureFlags$(userId))).resolves.toEqual(
        new Map([["user-flag", true]]),
      );
      await expect(firstValueFrom(sut.userCachedSdkFeatureFlags$(otherUserId))).resolves.toEqual(
        new Map([["other-user-flag", false]]),
      );
    });

    it("applies the feature flag overrides over the stored flags", async () => {
      overrideState.stateSubject.next({ [FeatureFlag.FedRampGovRegion]: true });
      userState.nextState(
        configWithFlags({ [FeatureFlag.FedRampGovRegion]: false, "stored-flag": true }),
      );

      await expect(firstValueFrom(sut.userCachedSdkFeatureFlags$(userId))).resolves.toEqual(
        new Map([
          [FeatureFlag.FedRampGovRegion, true],
          ["stored-flag", true],
        ]),
      );
    });

    it("emits only the overrides without a stored config and does not fetch one", async () => {
      overrideState.stateSubject.next({ [FeatureFlag.FedRampGovRegion]: true });
      userState.nextState(null);

      await expect(firstValueFrom(sut.userCachedSdkFeatureFlags$(userId))).resolves.toEqual(
        new Map([[FeatureFlag.FedRampGovRegion, true]]),
      );
      expect(configApiService.get).not.toHaveBeenCalled();
    });
  });

  describe("userCachedFeatureFlag$", () => {
    it("maps saved user config to a feature flag", async () => {
      const updateFeature = (value: boolean) => {
        return new ServerConfig(
          new ServerConfigData({
            featureStates: {
              "test-feature": value,
            },
          }),
        );
      };

      const configService = new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );

      userState.nextState(null);

      const promise = firstValueFrom(
        configService
          .userCachedFeatureFlag$("test-feature" as FeatureFlag, userId)
          .pipe(bufferCount(3)),
      );

      userState.nextState(updateFeature(true));
      userState.nextState(updateFeature(false));

      const values = await promise;

      // We wouldn't normally expect this to be undefined, the logic
      // should normally return the feature flags default value but since
      // we are faking a feature flag key, undefined is expected
      expect(values[0]).toBe(undefined);
      expect(values[1]).toBe(true);
      expect(values[2]).toBe(false);
    });
  });

  describe("feature flag overrides", () => {
    let sut: DefaultConfigService;
    let overrideState: FakeGlobalState<Record<string, boolean | number | string>>;
    const environmentSubject = new BehaviorSubject(environmentFactory(activeApiUrl));

    beforeAll(async () => {
      await accountService.switchAccount(null);
    });

    beforeEach(() => {
      Matrix.autoMockMethod(environmentService.getEnvironment$, () => environmentSubject);
      environmentService.globalEnvironment$ = environmentSubject;

      // Provide a fresh server config so serverConfig$ resolves without fetching
      globalState.stateSubject.next({ [activeApiUrl]: serverConfigFactory(activeApiUrl) });

      overrideState = stateProvider.global.getFake(GLOBAL_FEATURE_FLAG_OVERRIDES);

      sut = new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );
    });

    it("returns the override value when one is present", async () => {
      overrideState.stateSubject.next({ [FeatureFlag.FedRampGovRegion]: true });

      const result = await firstValueFrom(sut.getFeatureFlag$(FeatureFlag.FedRampGovRegion));

      expect(result).toBe(true);
    });

    it("returns the override value for non-boolean types", async () => {
      overrideState.stateSubject.next({ [FeatureFlag.PM32180PremiumUpsellAccountAge]: 99 });

      const result = await firstValueFrom(
        sut.getFeatureFlag$(FeatureFlag.PM32180PremiumUpsellAccountAge),
      );

      expect(result).toBe(99);
    });

    it("applies the overrides to the SDK feature flags", async () => {
      globalState.stateSubject.next({
        [activeApiUrl]: new ServerConfig(
          new ServerConfigData({
            featureStates: { serverFlag: true, overriddenFlag: true },
          }),
        ),
      });
      overrideState.stateSubject.next({ overriddenFlag: false });

      const result = await firstValueFrom(sut.sdkFeatureFlags$);

      expect(result).toEqual(
        new Map([
          ["serverFlag", true],
          ["overriddenFlag", false],
        ]),
      );
    });

    it("falls through to the server config when the flag is not in the override map", async () => {
      overrideState.stateSubject.next({});
      const serverConfig = new ServerConfig(
        new ServerConfigData({
          featureStates: { [FeatureFlag.FedRampGovRegion]: true },
        }),
      );
      globalState.stateSubject.next({ [activeApiUrl]: serverConfig });

      const result = await firstValueFrom(sut.getFeatureFlag$(FeatureFlag.FedRampGovRegion));

      expect(result).toBe(true);
    });

    it("falls through to the default value when neither override nor server set the flag", async () => {
      overrideState.stateSubject.next({});

      const result = await firstValueFrom(sut.getFeatureFlag$(FeatureFlag.FedRampGovRegion));

      expect(result).toBe(false);
    });

    it("falls through to the default value when overrides state is null", async () => {
      overrideState.stateSubject.next(null);

      const result = await firstValueFrom(sut.getFeatureFlag$(FeatureFlag.FedRampGovRegion));

      expect(result).toBe(false);
    });

    it("userCachedFeatureFlag$ honors the override", async () => {
      overrideState.stateSubject.next({ [FeatureFlag.FedRampGovRegion]: true });
      userState.nextState(null);

      const result = await firstValueFrom(
        sut.userCachedFeatureFlag$(FeatureFlag.FedRampGovRegion, userId),
      );

      expect(result).toBe(true);
    });

    function configWithFlag(value: boolean) {
      const config = new ServerConfig(
        new ServerConfigData({ featureStates: { [FeatureFlag.FedRampGovRegion]: value } }),
      );
      config.utcDate = new Date();
      return config;
    }

    it("does not re-emit when a config refresh keeps the flag value", async () => {
      // Consumers restart their work on each emission, e.g. re-decrypting the whole vault.
      overrideState.stateSubject.next({});
      globalState.stateSubject.next({ [activeApiUrl]: configWithFlag(true) });

      const emitted: boolean[] = [];
      const subscription = sut
        .getFeatureFlag$(FeatureFlag.FedRampGovRegion)
        .subscribe((value) => emitted.push(value));
      await new Promise(process.nextTick);

      globalState.stateSubject.next({ [activeApiUrl]: configWithFlag(true) });
      await new Promise(process.nextTick);

      subscription.unsubscribe();
      expect(emitted).toEqual([true]);
    });

    it("re-emits when a config refresh changes the flag value", async () => {
      overrideState.stateSubject.next({});
      globalState.stateSubject.next({ [activeApiUrl]: configWithFlag(true) });

      const emitted: boolean[] = [];
      const subscription = sut
        .getFeatureFlag$(FeatureFlag.FedRampGovRegion)
        .subscribe((value) => emitted.push(value));
      await new Promise(process.nextTick);

      globalState.stateSubject.next({ [activeApiUrl]: configWithFlag(false) });
      await new Promise(process.nextTick);

      subscription.unsubscribe();
      expect(emitted).toEqual([true, false]);
    });
  });

  describe("flight recorder gate", () => {
    let sut: DefaultConfigService;
    let overrideState: FakeGlobalState<Record<string, boolean | number | string>>;
    const environmentSubject = new BehaviorSubject(environmentFactory(activeApiUrl));

    beforeAll(async () => {
      await accountService.switchAccount(null);
    });

    beforeEach(() => {
      Matrix.autoMockMethod(environmentService.getEnvironment$, () => environmentSubject);
      environmentService.globalEnvironment$ = environmentSubject;
      overrideState = stateProvider.global.getFake(GLOBAL_FEATURE_FLAG_OVERRIDES);
    });

    /** Builds the service over a fresh config carrying the given flag states. */
    const withConfig = async (featureStates: Record<string, AllowedFeatureFlagTypes>) => {
      const config = new ServerConfig(new ServerConfigData({ featureStates }));
      config.utcDate = new Date();
      globalState.stateSubject.next({ [activeApiUrl]: config });

      sut = new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );
      await firstValueFrom(sut.serverConfig$);
    };

    it("enables the recorder when the flag is on", async () => {
      await withConfig({ [FeatureFlag.PM30935_FlightRecorderTsLogging]: true });

      expect(logService.enableRecorder).toHaveBeenCalledWith(true);
    });

    it("disables the recorder when the flag is absent", async () => {
      await withConfig({});

      expect(logService.enableRecorder).toHaveBeenCalledWith(false);
    });

    it("honours a local override", async () => {
      overrideState.stateSubject.next({
        [FeatureFlag.PM30935_FlightRecorderTsLogging]: true,
      });

      await withConfig({ [FeatureFlag.PM30935_FlightRecorderTsLogging]: false });

      expect(logService.enableRecorder).toHaveBeenCalledWith(true);
    });

    it("waits for the fetched config rather than gating on a stale one", async () => {
      const stale = new ServerConfig(
        new ServerConfigData({
          featureStates: { [FeatureFlag.PM30935_FlightRecorderTsLogging]: false },
        }),
      );
      stale.utcDate = tooOld;
      globalState.stateSubject.next({ [activeApiUrl]: stale });
      configApiService.get.mockResolvedValue(
        new ServerConfigResponse({
          featureStates: { [FeatureFlag.PM30935_FlightRecorderTsLogging]: true },
        }),
      );

      sut = new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );
      await firstValueFrom(sut.serverConfig$);

      // Gating on the stale config would disable first and drop the startup queue.
      expect(logService.enableRecorder).not.toHaveBeenCalledWith(false);
      expect(logService.enableRecorder).toHaveBeenCalledWith(true);
    });

    it("does not read the flag when nothing subscribes", () => {
      new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );

      // The gate hangs off the existing pipeline, so a run that never reads config
      // never enables the recorder.
      expect(logService.enableRecorder).not.toHaveBeenCalled();
    });
  });

  describe("slow configuration", () => {
    const environmentSubject = new BehaviorSubject<Environment>(null);

    let sut: DefaultConfigService = null;

    beforeEach(async () => {
      const config = serverConfigFactory("existing-data", tooOld);
      environmentService.globalEnvironment$ = environmentSubject;
      Matrix.autoMockMethod(environmentService.getEnvironment$, () => environmentSubject);

      globalState.stateSubject.next({ [apiUrl(0)]: config });
      userState.stateSubject.next({
        syncValue: true,
        combinedState: [userId, config],
      });

      configApiService.get.mockImplementation(() => {
        return new Promise<ServerConfigResponse>((resolve) => {
          setTimeout(() => {
            resolve(serverConfigResponseFactory("slow-response"));
          }, SLOW_EMISSION_GUARD + 20);
        });
      });

      sut = new DefaultConfigService(
        configApiService,
        environmentService,
        logService,
        stateProvider,
        authService,
        sdkService,
      );
    });

    afterEach(() => {
      jest.resetAllMocks();
    });

    it("emits old configuration when the http call takes a long time", async () => {
      environmentSubject.next(environmentFactory(apiUrl(0)));

      const configs = await firstValueFrom(sut.serverConfig$.pipe(bufferCount(2)));

      expect(configs[0].gitHash).toBe("existing-data");
      expect(configs[1].gitHash).toBe("slow-response");
    });
  });
});

describe("toSdkFeatureFlags", () => {
  it("keeps only the boolean feature states", () => {
    const config = new ServerConfig(
      new ServerConfigData({
        featureStates: {
          enabledFlag: true,
          disabledFlag: false,
          stringFlag: "on",
          numberFlag: 3,
        },
      }),
    );

    expect(toSdkFeatureFlags(config)).toEqual(
      new Map([
        ["enabledFlag", true],
        ["disabledFlag", false],
      ]),
    );
  });

  it("returns an empty map for an absent config", () => {
    expect(toSdkFeatureFlags(null)).toEqual(new Map());
  });

  it("applies the boolean overrides over the server flags", () => {
    const config = new ServerConfig(
      new ServerConfigData({ featureStates: { serverFlag: true, overriddenFlag: true } }),
    );

    expect(
      toSdkFeatureFlags(config, { overriddenFlag: false, localFlag: true } as Record<
        string,
        boolean
      >),
    ).toEqual(
      new Map([
        ["serverFlag", true],
        ["overriddenFlag", false],
        ["localFlag", true],
      ]),
    );
  });

  it("keeps the server flag when its override is not a boolean", () => {
    const config = new ServerConfig(new ServerConfigData({ featureStates: { serverFlag: true } }));

    expect(toSdkFeatureFlags(config, { serverFlag: "on" } as Record<string, string>)).toEqual(
      new Map([["serverFlag", true]]),
    );
  });
});

function apiUrl(count: number) {
  return `https://api${count}.test.com`;
}

function serverConfigFactory(hash: string, date: Date = new Date()) {
  const config = new ServerConfig(serverConfigDataFactory(hash));
  config.utcDate = date;
  return config;
}

function serverConfigDataFactory(hash?: string) {
  return new ServerConfigData(serverConfigResponseFactory(hash));
}

function serverConfigResponseFactory(
  hash?: string,
  bootstrap?: { type: string; idpLoginUrl?: string; cookieName?: string; cookieDomain?: string },
  featureStates: Record<string, AllowedFeatureFlagTypes> = {
    feat1: "off",
    feat2: "on",
    feat3: "off",
  },
) {
  return new ServerConfigResponse({
    version: "myConfigVersion",
    gitHash: hash ?? Utils.newGuid(), // Use optional git hash to store uniqueness value
    server: new ThirdPartyServerConfigResponse({
      name: "myThirdPartyServer",
      url: "www.example.com",
    }),
    environment: new EnvironmentServerConfigResponse({
      vault: "vault.example.com",
    }),
    featureStates,
    ...(bootstrap != null ? { communication: { bootstrap } } : {}),
  });
}

function environmentFactory(apiUrl: string, isCloud: boolean = true) {
  return {
    getApiUrl: () => apiUrl,
    isCloud: () => isCloud,
  } as Environment;
}
